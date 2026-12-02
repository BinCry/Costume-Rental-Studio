BEGIN;

-- Stop writes to the old conversation layout during the merge.
LOCK TABLE "chat_conversations", "chat_read_receipts" IN ACCESS EXCLUSIVE MODE;

ALTER TABLE "chat_messages" ADD COLUMN "order_id" UUID;

UPDATE "chat_messages" AS message
SET "order_id" = conversation."order_id"
FROM "chat_conversations" AS conversation
WHERE message."conversation_id" = conversation."id" AND conversation."order_id" IS NOT NULL;

-- Keep the branch conversation ID when one already exists.
CREATE TEMP TABLE chat_branch_merge ON COMMIT DROP AS
SELECT source_id, target_id, customer_user_id, awaiting_reply
FROM (
    SELECT "id" AS source_id, "customer_user_id", "awaiting_reply",
        first_value("id") OVER (
            PARTITION BY "customer_user_id", "branch_id" ORDER BY ("order_id" IS NOT NULL), "id"
        ) AS target_id,
        count(*) OVER (PARTITION BY "customer_user_id", "branch_id") AS conversation_count
    FROM "chat_conversations"
) AS groups
WHERE conversation_count > 1;

CREATE TEMP TABLE chat_branch_messages ON COMMIT DROP AS
SELECT message."id", merged.source_id, merged.target_id, message."sender_role",
    message."sequence" AS old_sequence, message."created_at",
    (row_number() OVER (
        PARTITION BY merged.target_id
        ORDER BY message."created_at", merged.source_id, message."sequence"
    ))::integer AS new_sequence,
    CASE WHEN row_number() OVER (
        PARTITION BY merged.target_id, message."sender_user_id", message."client_message_id"
        ORDER BY (merged.source_id <> merged.target_id), message."created_at", message."id"
    ) = 1 THEN message."client_message_id" ELSE gen_random_uuid() END AS client_message_id
FROM "chat_messages" AS message
JOIN chat_branch_merge AS merged ON merged.source_id = message."conversation_id";

-- A merged read cursor stops before the first unread message from the other side.
CREATE TEMP TABLE chat_branch_receipts ON COMMIT DROP AS
WITH readers AS (
    SELECT DISTINCT merged.target_id, merged.customer_user_id, receipt."user_id"
    FROM chat_branch_merge AS merged
    JOIN "chat_read_receipts" AS receipt ON receipt."conversation_id" = merged.source_id
)
SELECT readers.target_id, readers."user_id",
    COALESCE(
        min(message.new_sequence) FILTER (
            WHERE message."sender_role" = CASE WHEN readers."user_id" = readers.customer_user_id
                THEN 'STAFF'::"chat_sender_role" ELSE 'CUSTOMER'::"chat_sender_role" END
            AND message.old_sequence > COALESCE(receipt."last_read_sequence", 0)
        ) - 1,
        max(message.new_sequence),
        0
    ) AS last_read_sequence
FROM readers
LEFT JOIN chat_branch_messages AS message ON message.target_id = readers.target_id
LEFT JOIN "chat_read_receipts" AS receipt
    ON receipt."conversation_id" = message.source_id AND receipt."user_id" = readers."user_id"
GROUP BY readers.target_id, readers."user_id";

DROP INDEX "chat_messages_conversation_id_sequence_key";
DROP INDEX "chat_messages_conversation_id_sender_user_id_client_message_key";

UPDATE "chat_messages" AS message
SET "conversation_id" = merged.target_id, "sequence" = merged.new_sequence,
    "client_message_id" = merged.client_message_id
FROM chat_branch_messages AS merged
WHERE message."id" = merged."id";

CREATE UNIQUE INDEX "chat_messages_conversation_id_sequence_key"
    ON "chat_messages"("conversation_id", "sequence");
CREATE UNIQUE INDEX "chat_messages_conversation_id_sender_user_id_client_message_key"
    ON "chat_messages"("conversation_id", "sender_user_id", "client_message_id");

UPDATE "chat_conversations" AS conversation
SET "last_sequence" = summary.last_sequence,
    "last_message_at" = summary.last_message_at,
    "last_customer_sequence" = summary.last_customer_sequence,
    "last_staff_sequence" = summary.last_staff_sequence
FROM (
    SELECT target_id, max(new_sequence) AS last_sequence, max("created_at") AS last_message_at,
        COALESCE(max(new_sequence) FILTER (WHERE "sender_role" = 'CUSTOMER'), 0) AS last_customer_sequence,
        COALESCE(max(new_sequence) FILTER (WHERE "sender_role" = 'STAFF'), 0) AS last_staff_sequence
    FROM chat_branch_messages GROUP BY target_id
) AS summary
WHERE conversation."id" = summary.target_id;

UPDATE "chat_conversations" AS conversation
SET "awaiting_reply" = merged.awaiting_reply
FROM (
    SELECT target_id, bool_or(awaiting_reply) AS awaiting_reply
    FROM chat_branch_merge GROUP BY target_id
) AS merged
WHERE conversation."id" = merged.target_id;

DELETE FROM "chat_read_receipts" AS receipt
USING chat_branch_merge AS merged
WHERE receipt."conversation_id" = merged.source_id;

INSERT INTO "chat_read_receipts" ("conversation_id", "user_id", "last_read_sequence")
SELECT target_id, "user_id", last_read_sequence FROM chat_branch_receipts;

DELETE FROM "chat_conversations" AS conversation
USING chat_branch_merge AS merged
WHERE conversation."id" = merged.source_id AND merged.source_id <> merged.target_id;

ALTER TABLE "chat_conversations" DROP COLUMN "context_key", DROP COLUMN "order_id";

CREATE UNIQUE INDEX "chat_conversations_customer_user_id_branch_id_key"
    ON "chat_conversations"("customer_user_id", "branch_id");
CREATE INDEX "chat_messages_order_id_idx" ON "chat_messages"("order_id");
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_order_id_fkey"
    FOREIGN KEY ("order_id") REFERENCES "rental_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
