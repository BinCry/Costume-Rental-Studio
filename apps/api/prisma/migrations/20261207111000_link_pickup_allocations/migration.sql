ALTER TABLE "payments"
ADD CONSTRAINT "payments_pickup_checkout_id_fkey"
FOREIGN KEY ("pickup_checkout_id") REFERENCES "payments"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payments" DROP CONSTRAINT "ck_payment_method_metadata";

ALTER TABLE "payments"
ADD CONSTRAINT "ck_payment_method_metadata"
CHECK (
  (
    method = 'PAYMENT_GATEWAY'
    AND provider IS NOT NULL
    AND (
      provider_order_code IS NOT NULL
      OR provider_payment_id IS NOT NULL
      OR (provider = 'PAYOS' AND pickup_checkout_id IS NOT NULL AND pickup_checkout_id <> id)
    )
  )
  OR (method IN ('CASH', 'BANK_TRANSFER') AND recorded_by IS NOT NULL)
),
ADD CONSTRAINT "ck_pickup_checkout_allocation"
CHECK (
  pickup_checkout_id IS NULL
  OR (
    method = 'PAYMENT_GATEWAY'
    AND provider IS NOT NULL
    AND provider = 'PAYOS'
    AND recorded_by IS NOT NULL
    AND purpose IN ('RENTAL', 'DEPOSIT')
    AND (
      (pickup_checkout_id = id AND provider_order_code IS NOT NULL)
      OR (pickup_checkout_id <> id AND provider_order_code IS NULL AND provider_payment_id IS NULL)
    )
  )
);
