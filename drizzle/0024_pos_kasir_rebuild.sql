-- Prompt POS Kasir Rebuild: Cashier Sessions, Cash Movements, Persistent Receipts,
-- Print Logs, Payment Verification Logs, Printer Settings, Idempotency & Partial Refunds.
-- Strictly additive & non-destructive to existing DGOINKS Hub data.

CREATE TABLE IF NOT EXISTS `pos_sessions` (
  `id` text PRIMARY KEY NOT NULL,
  `hub_partner_id` text NOT NULL REFERENCES `partner_profiles`(`id`) ON DELETE CASCADE,
  `warehouse_id` text NOT NULL REFERENCES `warehouses`(`id`),
  `cashier_user_id` text NOT NULL REFERENCES `users`(`id`),
  `session_number` text NOT NULL UNIQUE,
  `status` text DEFAULT 'OPEN' NOT NULL,
  `opening_cash_amount` integer DEFAULT 0 NOT NULL,
  `expected_cash_amount` integer,
  `actual_cash_amount` integer,
  `cash_variance_amount` integer,
  `variance_note` text,
  `opened_at` text DEFAULT (datetime('now')) NOT NULL,
  `closed_at` text,
  `closed_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
  `notes` text,
  `summary_snapshot_json` text
);
CREATE INDEX IF NOT EXISTS `pos_sessions_hub_status_idx` ON `pos_sessions`(`hub_partner_id`, `status`, `opened_at`);

CREATE TABLE IF NOT EXISTS `pos_cash_movements` (
  `id` text PRIMARY KEY NOT NULL,
  `pos_session_id` text NOT NULL REFERENCES `pos_sessions`(`id`) ON DELETE CASCADE,
  `hub_partner_id` text NOT NULL REFERENCES `partner_profiles`(`id`) ON DELETE CASCADE,
  `movement_type` text NOT NULL,
  `amount` integer NOT NULL,
  `reason` text NOT NULL,
  `reference_number` text,
  `recorded_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
  `created_at` text DEFAULT (datetime('now')) NOT NULL
);
CREATE INDEX IF NOT EXISTS `pos_cash_movements_session_idx` ON `pos_cash_movements`(`pos_session_id`, `created_at`);

CREATE TABLE IF NOT EXISTS `pos_receipts` (
  `id` text PRIMARY KEY NOT NULL,
  `receipt_number` text NOT NULL UNIQUE,
  `pos_transaction_id` text NOT NULL UNIQUE REFERENCES `hub_pos_transactions`(`id`) ON DELETE CASCADE,
  `order_id` text NOT NULL UNIQUE REFERENCES `orders`(`id`) ON DELETE CASCADE,
  `hub_partner_id` text NOT NULL REFERENCES `partner_profiles`(`id`) ON DELETE CASCADE,
  `cashier_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
  `buyer_name` text NOT NULL,
  `buyer_member_id` text,
  `buyer_phone` text,
  `receipt_snapshot_json` text NOT NULL,
  `reprint_count` integer DEFAULT 0 NOT NULL,
  `last_printed_at` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  `updated_at` text DEFAULT (datetime('now')) NOT NULL
);
CREATE INDEX IF NOT EXISTS `pos_receipts_hub_created_idx` ON `pos_receipts`(`hub_partner_id`, `created_at`);

CREATE TABLE IF NOT EXISTS `receipt_print_logs` (
  `id` text PRIMARY KEY NOT NULL,
  `pos_receipt_id` text NOT NULL REFERENCES `pos_receipts`(`id`) ON DELETE CASCADE,
  `pos_transaction_id` text NOT NULL REFERENCES `hub_pos_transactions`(`id`) ON DELETE CASCADE,
  `hub_partner_id` text NOT NULL REFERENCES `partner_profiles`(`id`) ON DELETE CASCADE,
  `printed_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
  `print_action` text DEFAULT 'INITIAL_PRINT' NOT NULL,
  `is_copy_watermark` integer DEFAULT 0 NOT NULL,
  `paper_width` text DEFAULT '80mm' NOT NULL,
  `printer_type` text DEFAULT 'browser' NOT NULL,
  `copies` integer DEFAULT 1 NOT NULL,
  `status` text DEFAULT 'COMPLETED' NOT NULL,
  `notes` text,
  `printed_at` text DEFAULT (datetime('now')) NOT NULL
);
CREATE INDEX IF NOT EXISTS `receipt_print_logs_receipt_idx` ON `receipt_print_logs`(`pos_receipt_id`, `printed_at`);

CREATE TABLE IF NOT EXISTS `payment_verification_logs` (
  `id` text PRIMARY KEY NOT NULL,
  `payment_id` text NOT NULL REFERENCES `payments`(`id`) ON DELETE CASCADE,
  `order_id` text NOT NULL REFERENCES `orders`(`id`) ON DELETE CASCADE,
  `pos_transaction_id` text REFERENCES `hub_pos_transactions`(`id`) ON DELETE SET NULL,
  `hub_partner_id` text NOT NULL REFERENCES `partner_profiles`(`id`) ON DELETE CASCADE,
  `payment_method` text NOT NULL,
  `action` text NOT NULL,
  `verified_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
  `amount` integer NOT NULL,
  `reference_number` text,
  `proof_url` text,
  `notes` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL
);
CREATE INDEX IF NOT EXISTS `pay_verif_logs_hub_idx` ON `payment_verification_logs`(`hub_partner_id`, `created_at`);
CREATE INDEX IF NOT EXISTS `pay_verif_logs_order_idx` ON `payment_verification_logs`(`order_id`);

CREATE TABLE IF NOT EXISTS `pos_printer_settings` (
  `id` text PRIMARY KEY NOT NULL,
  `hub_partner_id` text NOT NULL UNIQUE REFERENCES `partner_profiles`(`id`) ON DELETE CASCADE,
  `printer_type` text DEFAULT 'browser' NOT NULL,
  `paper_width` text DEFAULT '80mm' NOT NULL,
  `margin_mm` integer DEFAULT 4 NOT NULL,
  `font_size` text DEFAULT 'normal' NOT NULL,
  `copies` integer DEFAULT 1 NOT NULL,
  `auto_print` integer DEFAULT 0 NOT NULL,
  `show_logo` integer DEFAULT 1 NOT NULL,
  `show_sku` integer DEFAULT 1 NOT NULL,
  `show_cashier` integer DEFAULT 1 NOT NULL,
  `show_customer` integer DEFAULT 1 NOT NULL,
  `closing_message` text DEFAULT 'Terima kasih telah berbelanja di DGOINKS — Natural Goodness.' NOT NULL,
  `hub_contact_note` text,
  `updated_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
  `updated_at` text DEFAULT (datetime('now')) NOT NULL
);

ALTER TABLE `hub_pos_transactions` ADD COLUMN `pos_session_id` text;
ALTER TABLE `hub_pos_transactions` ADD COLUMN `idempotency_key` text;
ALTER TABLE `hub_pos_transactions` ADD COLUMN `cashier_name_snapshot` text;
ALTER TABLE `hub_pos_transactions` ADD COLUMN `fee_amount` integer DEFAULT 0 NOT NULL;
ALTER TABLE `hub_pos_transactions` ADD COLUMN `fee_label` text;
ALTER TABLE `hub_pos_transactions` ADD COLUMN `refunded_amount` integer DEFAULT 0 NOT NULL;
ALTER TABLE `hub_pos_transactions` ADD COLUMN `cancelled_at` text;
ALTER TABLE `hub_pos_transactions` ADD COLUMN `cancelled_by_user_id` text;
ALTER TABLE `hub_pos_transactions` ADD COLUMN `cancel_reason` text;
ALTER TABLE `hub_pos_transactions` ADD COLUMN `stock_restored_at` text;
ALTER TABLE `hub_pos_transactions` ADD COLUMN `stock_deducted_at` text;
ALTER TABLE `hub_pos_transactions` ADD COLUMN `payment_reference` text;
ALTER TABLE `hub_pos_transactions` ADD COLUMN `payment_verified_by_user_id` text;
ALTER TABLE `hub_pos_transactions` ADD COLUMN `payment_verified_at` text;

CREATE UNIQUE INDEX IF NOT EXISTS `hub_pos_hub_idempotency_uidx` ON `hub_pos_transactions`(`hub_partner_id`, `idempotency_key`);
CREATE INDEX IF NOT EXISTS `hub_pos_session_idx` ON `hub_pos_transactions`(`pos_session_id`);

ALTER TABLE `hub_pos_items` ADD COLUMN `promo_discount_share` integer DEFAULT 0 NOT NULL;
ALTER TABLE `hub_pos_items` ADD COLUMN `refunded_quantity` integer DEFAULT 0 NOT NULL;
