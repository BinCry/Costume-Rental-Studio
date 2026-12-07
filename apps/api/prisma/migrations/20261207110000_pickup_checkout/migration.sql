ALTER TABLE "payments" ADD COLUMN "pickup_checkout_id" UUID;

CREATE UNIQUE INDEX "payments_pickup_checkout_id_purpose_key"
ON "payments"("pickup_checkout_id", "purpose");
