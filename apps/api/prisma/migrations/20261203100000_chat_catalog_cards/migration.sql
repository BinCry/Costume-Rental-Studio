BEGIN;

ALTER TABLE "chat_messages" ADD COLUMN "catalog_model_id" UUID;

ALTER TABLE "chat_messages"
    ADD CONSTRAINT "chat_messages_catalog_model_id_fkey"
        FOREIGN KEY ("catalog_model_id") REFERENCES "costume_models"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    ADD CONSTRAINT "chat_messages_catalog_staff_check"
        CHECK ("catalog_model_id" IS NULL OR "sender_role" = 'STAFF');

CREATE INDEX "chat_messages_catalog_model_id_idx" ON "chat_messages"("catalog_model_id");

COMMIT;
