-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Business" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "ownerId" TEXT,
    "syncSecret" TEXT NOT NULL,
    "hubCode" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Business_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Device" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT,
    "licenseSerial" TEXT,
    "licenseExpires" TEXT,
    "modules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "receivedSeq" BIGINT NOT NULL DEFAULT 0,
    "lastContact" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Backup" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "seq" BIGINT NOT NULL,
    "rows" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'daily',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Backup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "device" (
    "business_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "number" BIGINT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "device_pkey" PRIMARY KEY ("business_id","code")
);

-- CreateTable
CREATE TABLE "setting" (
    "business_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "setting_pkey" PRIMARY KEY ("business_id","key")
);

-- CreateTable
CREATE TABLE "currency" (
    "business_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "is_base" BIGINT NOT NULL DEFAULT 0,
    "active" BIGINT NOT NULL DEFAULT 1,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "currency_pkey" PRIMARY KEY ("business_id","code")
);

-- CreateTable
CREATE TABLE "location" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "active" BIGINT NOT NULL DEFAULT 1,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "deleted_at" BIGINT,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "location_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "category" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parent_id" TEXT,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "deleted_at" BIGINT,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "category_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "unit" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "abbreviation" TEXT NOT NULL,
    "allows_decimals" BIGINT NOT NULL DEFAULT 0,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "deleted_at" BIGINT,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "unit_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "adjustment_reason" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "active" BIGINT NOT NULL DEFAULT 1,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "deleted_at" BIGINT,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "adjustment_reason_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "app_user" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "pin_hash" TEXT NOT NULL,
    "pin_salt" TEXT NOT NULL,
    "active" BIGINT NOT NULL DEFAULT 1,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "deleted_at" BIGINT,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "app_user_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "party" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "tax_id" TEXT,
    "notes" TEXT,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "deleted_at" BIGINT,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "party_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "product" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category_id" TEXT,
    "unit_id" TEXT NOT NULL,
    "barcode" TEXT,
    "cost_cents" BIGINT NOT NULL DEFAULT 0,
    "price_cents" BIGINT NOT NULL,
    "min_stock_milli" BIGINT NOT NULL DEFAULT 0,
    "max_stock_milli" BIGINT,
    "favorite" BIGINT NOT NULL DEFAULT 0,
    "image_path" TEXT,
    "active" BIGINT NOT NULL DEFAULT 1,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "deleted_at" BIGINT,
    "origin_device" TEXT NOT NULL,
    "unbundle_into_id" TEXT,
    "unbundle_qty_milli" BIGINT,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "product_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "recipe" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "yield_milli" BIGINT NOT NULL,
    "labor_cents" BIGINT NOT NULL DEFAULT 0,
    "energy_cents" BIGINT NOT NULL DEFAULT 0,
    "other_cents" BIGINT NOT NULL DEFAULT 0,
    "margin_bp" BIGINT NOT NULL DEFAULT 0,
    "notes" TEXT,
    "active" BIGINT NOT NULL DEFAULT 1,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "recipe_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "recipe_line" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "recipe_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "qty_milli" BIGINT NOT NULL,
    "deleted_at" BIGINT,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "recipe_line_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "purchase_order" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "number" BIGINT NOT NULL,
    "supplier_id" TEXT,
    "location_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "expected_on" TEXT,
    "notes" TEXT,
    "user_id" TEXT NOT NULL,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "deleted_at" BIGINT,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "purchase_order_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "purchase_order_line" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "line_no" BIGINT NOT NULL,
    "product_id" TEXT NOT NULL,
    "qty_milli" BIGINT NOT NULL,
    "unit_cost_cents" BIGINT NOT NULL DEFAULT 0,
    "received_milli" BIGINT NOT NULL DEFAULT 0,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "purchase_order_line_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "exchange_rate" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "currency_code" TEXT NOT NULL,
    "rate_micro" BIGINT NOT NULL,
    "user_id" TEXT,
    "created_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "exchange_rate_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "cash_session" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "opened_at" BIGINT NOT NULL,
    "opening_cents" BIGINT NOT NULL DEFAULT 0,
    "closed_at" BIGINT,
    "expected_cents" BIGINT,
    "counted_cents" BIGINT,
    "notes" TEXT,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "closed_by" TEXT,
    "closing_stock" TEXT,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "cash_session_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "document" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "number" BIGINT NOT NULL,
    "status" TEXT NOT NULL,
    "location_from_id" TEXT,
    "location_to_id" TEXT,
    "party_id" TEXT,
    "user_id" TEXT NOT NULL,
    "cash_session_id" TEXT,
    "related_document_id" TEXT,
    "reason" TEXT,
    "notes" TEXT,
    "subtotal_cents" BIGINT NOT NULL DEFAULT 0,
    "discount_cents" BIGINT NOT NULL DEFAULT 0,
    "total_cents" BIGINT NOT NULL DEFAULT 0,
    "confirmed_at" BIGINT,
    "cancelled_at" BIGINT,
    "cancelled_by" TEXT,
    "cancel_reason" TEXT,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "deleted_at" BIGINT,
    "origin_device" TEXT NOT NULL,
    "surcharge_cents" BIGINT NOT NULL DEFAULT 0,
    "reason_id" TEXT,
    "purchase_order_id" TEXT,
    "currency_code" TEXT,
    "exchange_rate_micro" BIGINT,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "document_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "document_line" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "line_no" BIGINT NOT NULL,
    "product_id" TEXT NOT NULL,
    "qty_milli" BIGINT NOT NULL,
    "unit_price_cents" BIGINT NOT NULL DEFAULT 0,
    "unit_cost_cents" BIGINT NOT NULL DEFAULT 0,
    "discount_cents" BIGINT NOT NULL DEFAULT 0,
    "total_cents" BIGINT NOT NULL DEFAULT 0,
    "created_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "expires_on" TEXT,
    "planned_qty_milli" BIGINT,
    "foreign_cost_cents" BIGINT,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "document_line_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "supply_request" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "number" BIGINT NOT NULL,
    "location_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "notes" TEXT,
    "user_id" TEXT NOT NULL,
    "answered_by" TEXT,
    "answered_at" BIGINT,
    "answer" TEXT,
    "document_id" TEXT,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "supply_request_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "supply_request_line" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "line_no" BIGINT NOT NULL,
    "product_id" TEXT NOT NULL,
    "qty_milli" BIGINT NOT NULL,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "supply_request_line_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "payment" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "amount_cents" BIGINT NOT NULL,
    "received_cents" BIGINT,
    "change_cents" BIGINT,
    "reference" TEXT,
    "created_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "currency_code" TEXT,
    "rate_micro" BIGINT,
    "amount_currency_cents" BIGINT,
    "surcharge_cents" BIGINT NOT NULL DEFAULT 0,
    "payer_phone" TEXT,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "payment_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "cost_change" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "document_id" TEXT,
    "qty_milli" BIGINT NOT NULL,
    "purchase_cost_cents" BIGINT NOT NULL,
    "cost_before_cents" BIGINT NOT NULL,
    "cost_after_cents" BIGINT NOT NULL,
    "stock_before_milli" BIGINT NOT NULL,
    "method" TEXT NOT NULL,
    "user_id" TEXT,
    "created_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "cost_change_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "inventory_movement" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "document_line_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "qty_delta_milli" BIGINT NOT NULL,
    "balance_after_milli" BIGINT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "inventory_movement_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "currency_purchase" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "cash_session_id" TEXT,
    "user_id" TEXT NOT NULL,
    "currency_code" TEXT NOT NULL,
    "amount_currency_cents" BIGINT NOT NULL,
    "rate_micro" BIGINT NOT NULL,
    "base_cents" BIGINT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
    "cancelled_at" BIGINT,
    "cancelled_by" TEXT,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "currency_purchase_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "customer_payment" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "party_id" TEXT NOT NULL,
    "location_id" TEXT,
    "cash_session_id" TEXT,
    "user_id" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "amount_cents" BIGINT NOT NULL,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "reference" TEXT,
    "payer_phone" TEXT,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "customer_payment_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "stock_count" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "document_id" TEXT,
    "notes" TEXT,
    "user_id" TEXT NOT NULL,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "closed_at" BIGINT,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "stock_count_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "stock_count_line" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "count_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "system_milli" BIGINT NOT NULL,
    "counted_milli" BIGINT,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "stock_count_line_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "at" BIGINT NOT NULL,
    "user_id" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT,
    "entity_id" TEXT,
    "details" TEXT,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "user_permission" (
    "business_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "permission" TEXT NOT NULL,

    CONSTRAINT "user_permission_pkey" PRIMARY KEY ("business_id","user_id","permission")
);

-- CreateTable
CREATE TABLE "user_location" (
    "business_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,

    CONSTRAINT "user_location_pkey" PRIMARY KEY ("business_id","user_id","location_id")
);

-- CreateTable
CREATE TABLE "stock" (
    "business_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "qty_milli" BIGINT NOT NULL DEFAULT 0,
    "updated_at" BIGINT NOT NULL,

    CONSTRAINT "stock_pkey" PRIMARY KEY ("business_id","product_id","location_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Account_email_key" ON "Account"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Device_businessId_code_key" ON "Device"("businessId", "code");

-- CreateIndex
CREATE INDEX "Backup_businessId_createdAt_idx" ON "Backup"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "device_business_id_sync_seq_idx" ON "device"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "setting_business_id_sync_seq_idx" ON "setting"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "currency_business_id_sync_seq_idx" ON "currency"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "location_business_id_sync_seq_idx" ON "location"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "category_business_id_sync_seq_idx" ON "category"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "unit_business_id_sync_seq_idx" ON "unit"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "adjustment_reason_business_id_sync_seq_idx" ON "adjustment_reason"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "app_user_business_id_sync_seq_idx" ON "app_user"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "party_business_id_sync_seq_idx" ON "party"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "product_business_id_sync_seq_idx" ON "product"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "recipe_business_id_sync_seq_idx" ON "recipe"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "recipe_line_business_id_sync_seq_idx" ON "recipe_line"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "purchase_order_business_id_sync_seq_idx" ON "purchase_order"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "purchase_order_line_business_id_sync_seq_idx" ON "purchase_order_line"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "exchange_rate_business_id_sync_seq_idx" ON "exchange_rate"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "cash_session_business_id_sync_seq_idx" ON "cash_session"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "cash_session_business_id_location_id_idx" ON "cash_session"("business_id", "location_id");

-- CreateIndex
CREATE INDEX "document_business_id_sync_seq_idx" ON "document"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "document_business_id_type_created_at_idx" ON "document"("business_id", "type", "created_at");

-- CreateIndex
CREATE INDEX "document_line_business_id_sync_seq_idx" ON "document_line"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "document_line_business_id_document_id_idx" ON "document_line"("business_id", "document_id");

-- CreateIndex
CREATE INDEX "supply_request_business_id_sync_seq_idx" ON "supply_request"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "supply_request_line_business_id_sync_seq_idx" ON "supply_request_line"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "payment_business_id_sync_seq_idx" ON "payment"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "payment_business_id_document_id_idx" ON "payment"("business_id", "document_id");

-- CreateIndex
CREATE INDEX "cost_change_business_id_sync_seq_idx" ON "cost_change"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "cost_change_business_id_product_id_idx" ON "cost_change"("business_id", "product_id");

-- CreateIndex
CREATE INDEX "inventory_movement_business_id_sync_seq_idx" ON "inventory_movement"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "inventory_movement_business_id_product_id_location_id_idx" ON "inventory_movement"("business_id", "product_id", "location_id");

-- CreateIndex
CREATE INDEX "inventory_movement_business_id_document_id_idx" ON "inventory_movement"("business_id", "document_id");

-- CreateIndex
CREATE INDEX "currency_purchase_business_id_sync_seq_idx" ON "currency_purchase"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "customer_payment_business_id_sync_seq_idx" ON "customer_payment"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "customer_payment_business_id_party_id_idx" ON "customer_payment"("business_id", "party_id");

-- CreateIndex
CREATE INDEX "stock_count_business_id_sync_seq_idx" ON "stock_count"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "stock_count_line_business_id_sync_seq_idx" ON "stock_count_line"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "audit_log_business_id_sync_seq_idx" ON "audit_log"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "audit_log_business_id_at_idx" ON "audit_log"("business_id", "at");

-- AddForeignKey
ALTER TABLE "Business" ADD CONSTRAINT "Business_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Backup" ADD CONSTRAINT "Backup_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Número de cambio de las filas de los negocios: crece con cada cambio guardado en la nube
CREATE SEQUENCE IF NOT EXISTS "sync_seq";
