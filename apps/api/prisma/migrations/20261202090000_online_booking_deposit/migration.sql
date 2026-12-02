ALTER TYPE "order_status" ADD VALUE 'PENDING_DEPOSIT' AFTER 'PENDING_CONFIRMATION';

ALTER TABLE "rental_orders"
  ADD COLUMN "advance_deposit_vnd" BIGINT,
  ADD COLUMN "deposit_hold_until" TIMESTAMPTZ(6);

CREATE INDEX "rental_orders_status_deposit_hold_until_idx"
  ON "rental_orders"("status", "deposit_hold_until");
