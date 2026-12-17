-- CreateTable
CREATE TABLE "staff_profile" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "full_name" TEXT,
    "id_card" TEXT,
    "phone" TEXT,
    "job_title" TEXT,
    "hired_on" TEXT,
    "left_on" TEXT,
    "pay_account" TEXT,
    "monthly_cents" BIGINT NOT NULL DEFAULT 0,
    "per_shift_cents" BIGINT NOT NULL DEFAULT 0,
    "per_hour_cents" BIGINT NOT NULL DEFAULT 0,
    "commission_bp" BIGINT NOT NULL DEFAULT 0,
    "commission_base" TEXT NOT NULL DEFAULT 'SHIFT_SALES',
    "active" BIGINT NOT NULL DEFAULT 1,
    "notes" TEXT,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "staff_profile_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "staff_attendance" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "location_id" TEXT,
    "check_in" BIGINT NOT NULL,
    "check_out" BIGINT,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "staff_attendance_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "staff_charge" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "cash_session_id" TEXT,
    "document_id" TEXT,
    "amount_cents" BIGINT NOT NULL,
    "remaining_cents" BIGINT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL,
    "payroll_id" TEXT,
    "created_by" TEXT,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "staff_charge_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "staff_advance" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "amount_cents" BIGINT NOT NULL,
    "remaining_cents" BIGINT NOT NULL,
    "method" TEXT NOT NULL,
    "cash_session_id" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL,
    "payroll_id" TEXT,
    "created_by" TEXT,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "staff_advance_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "payroll" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "number" BIGINT NOT NULL,
    "period_from" BIGINT NOT NULL,
    "period_to" BIGINT NOT NULL,
    "status" TEXT NOT NULL,
    "gross_cents" BIGINT NOT NULL DEFAULT 0,
    "deductions_cents" BIGINT NOT NULL DEFAULT 0,
    "net_cents" BIGINT NOT NULL DEFAULT 0,
    "notes" TEXT,
    "created_by" TEXT,
    "approved_by" TEXT,
    "approved_at" BIGINT,
    "paid_at" BIGINT,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "payroll_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateTable
CREATE TABLE "payroll_line" (
    "business_id" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "payroll_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "shifts" BIGINT NOT NULL DEFAULT 0,
    "hours_milli" BIGINT NOT NULL DEFAULT 0,
    "sales_cents" BIGINT NOT NULL DEFAULT 0,
    "fixed_cents" BIGINT NOT NULL DEFAULT 0,
    "shift_pay_cents" BIGINT NOT NULL DEFAULT 0,
    "hour_pay_cents" BIGINT NOT NULL DEFAULT 0,
    "commission_cents" BIGINT NOT NULL DEFAULT 0,
    "bonus_cents" BIGINT NOT NULL DEFAULT 0,
    "gross_cents" BIGINT NOT NULL DEFAULT 0,
    "legal_cents" BIGINT NOT NULL DEFAULT 0,
    "legal_detail" TEXT,
    "advances_cents" BIGINT NOT NULL DEFAULT 0,
    "charges_cents" BIGINT NOT NULL DEFAULT 0,
    "net_cents" BIGINT NOT NULL DEFAULT 0,
    "notes" TEXT,
    "created_at" BIGINT NOT NULL,
    "updated_at" BIGINT NOT NULL,
    "origin_device" TEXT NOT NULL,
    "sync_seq" BIGINT NOT NULL,

    CONSTRAINT "payroll_line_pkey" PRIMARY KEY ("business_id","id")
);

-- CreateIndex
CREATE INDEX "staff_profile_business_id_sync_seq_idx" ON "staff_profile"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "staff_attendance_business_id_sync_seq_idx" ON "staff_attendance"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "staff_charge_business_id_sync_seq_idx" ON "staff_charge"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "staff_advance_business_id_sync_seq_idx" ON "staff_advance"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "payroll_business_id_sync_seq_idx" ON "payroll"("business_id", "sync_seq");

-- CreateIndex
CREATE INDEX "payroll_line_business_id_sync_seq_idx" ON "payroll_line"("business_id", "sync_seq");

