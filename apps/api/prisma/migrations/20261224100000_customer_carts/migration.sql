CREATE TABLE "carts" (
    "customer_user_id" UUID NOT NULL,
    "pickup_branch_id" UUID,
    "planned_start_at" TIMESTAMPTZ(6),
    "planned_due_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "carts_pkey" PRIMARY KEY ("customer_user_id"),
    CONSTRAINT "carts_customer_user_id_fkey" FOREIGN KEY ("customer_user_id") REFERENCES "customers"("user_id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "carts_pickup_branch_id_fkey" FOREIGN KEY ("pickup_branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "cart_items" (
    "customer_user_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "cart_items_pkey" PRIMARY KEY ("customer_user_id", "variant_id"),
    CONSTRAINT "cart_items_quantity_check" CHECK ("quantity" BETWEEN 1 AND 50),
    CONSTRAINT "cart_items_customer_user_id_fkey" FOREIGN KEY ("customer_user_id") REFERENCES "carts"("customer_user_id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "cart_items_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "costume_variants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "cart_items_variant_id_idx" ON "cart_items"("variant_id");
