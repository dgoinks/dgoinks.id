ALTER TABLE `commission_policies` ADD COLUMN `applicable_partner_tier` text DEFAULT 'all' NOT NULL;--> statement-breakpoint
ALTER TABLE `commission_policies` ADD COLUMN `applicable_transaction_type` text DEFAULT 'all_verified_sales' NOT NULL;--> statement-breakpoint
ALTER TABLE `commission_policies` ADD COLUMN `calculation_basis` text DEFAULT 'subtotal_excluding_shipping' NOT NULL;--> statement-breakpoint
ALTER TABLE `commission_policies` ADD COLUMN `commission_type` text DEFAULT 'percentage' NOT NULL;--> statement-breakpoint
ALTER TABLE `commission_policies` ADD COLUMN `commission_rate_bps` integer;--> statement-breakpoint
ALTER TABLE `commission_policies` ADD COLUMN `fixed_amount` integer;--> statement-breakpoint
ALTER TABLE `commission_policies` ADD COLUMN `min_order_amount` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `commission_policies` ADD COLUMN `max_limit_amount` integer;--> statement-breakpoint
ALTER TABLE `commission_policies` ADD COLUMN `effective_start_at` text;--> statement-breakpoint
ALTER TABLE `commission_policies` ADD COLUMN `effective_end_at` text;--> statement-breakpoint
ALTER TABLE `commission_policies` ADD COLUMN `active_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `commission_policies` ADD COLUMN `created_by_user_id` text;--> statement-breakpoint
ALTER TABLE `commission_policies` ADD COLUMN `approved_by_user_id` text;--> statement-breakpoint
ALTER TABLE `commission_policies` ADD COLUMN `approved_at` text;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `commission_policy_versions` (
  `id` text PRIMARY KEY NOT NULL,
  `policy_id` text NOT NULL,
  `version_number` integer NOT NULL,
  `snapshot_json` text NOT NULL,
  `change_summary` text,
  `created_by_user_id` text,
  `approved_by_user_id` text,
  `approved_at` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  FOREIGN KEY (`policy_id`) REFERENCES `commission_policies`(`id`) ON DELETE cascade
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `commission_policy_versions_uidx` ON `commission_policy_versions` (`policy_id`, `version_number`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `referral_relationships` (
  `id` text PRIMARY KEY NOT NULL,
  `referrer_user_id` text NOT NULL,
  `referrer_member_id` text NOT NULL,
  `referred_user_id` text NOT NULL,
  `referred_member_id` text NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `attribution_source` text DEFAULT 'registration' NOT NULL,
  `notes` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  `updated_at` text DEFAULT (datetime('now')) NOT NULL,
  CHECK (`referrer_user_id` <> `referred_user_id`),
  FOREIGN KEY (`referrer_user_id`) REFERENCES `users`(`id`) ON DELETE cascade,
  FOREIGN KEY (`referred_user_id`) REFERENCES `users`(`id`) ON DELETE cascade
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `referral_relationships_referred_uidx` ON `referral_relationships` (`referred_user_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `referral_relationships_referrer_idx` ON `referral_relationships` (`referrer_user_id`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `commission_records` (
  `id` text PRIMARY KEY NOT NULL,
  `commission_number` text NOT NULL,
  `partner_id` text NOT NULL,
  `partner_user_id` text NOT NULL,
  `partner_tier` text NOT NULL,
  `source_order_id` text NOT NULL,
  `source_order_number` text NOT NULL,
  `source_payment_id` text,
  `policy_id` text NOT NULL,
  `policy_version_id` text,
  `referral_relationship_id` text,
  `commission_type` text NOT NULL,
  `calculation_basis` text NOT NULL,
  `eligible_base_amount` integer NOT NULL,
  `rate_bps_applied` integer,
  `fixed_amount_applied` integer,
  `commission_amount` integer NOT NULL,
  `currency` text DEFAULT 'IDR' NOT NULL,
  `idempotency_key` text NOT NULL,
  `status` text DEFAULT 'pending_review' NOT NULL,
  `calculated_at` text DEFAULT (datetime('now')) NOT NULL,
  `reviewed_by_user_id` text,
  `reviewed_at` text,
  `approved_by_user_id` text,
  `approved_at` text,
  `credited_ledger_id` text,
  `decision_notes` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  `updated_at` text DEFAULT (datetime('now')) NOT NULL,
  FOREIGN KEY (`partner_id`) REFERENCES `partner_profiles`(`id`) ON DELETE cascade,
  FOREIGN KEY (`partner_user_id`) REFERENCES `users`(`id`) ON DELETE cascade,
  FOREIGN KEY (`source_order_id`) REFERENCES `orders`(`id`) ON DELETE cascade,
  FOREIGN KEY (`policy_id`) REFERENCES `commission_policies`(`id`),
  FOREIGN KEY (`referral_relationship_id`) REFERENCES `referral_relationships`(`id`) ON DELETE set null
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `commission_records_number_uidx` ON `commission_records` (`commission_number`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `commission_records_idempotency_uidx` ON `commission_records` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `commission_records_partner_idx` ON `commission_records` (`partner_id`, `status`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `commission_records_order_idx` ON `commission_records` (`source_order_id`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `commission_status_history` (
  `id` text PRIMARY KEY NOT NULL,
  `commission_id` text NOT NULL,
  `from_status` text,
  `to_status` text NOT NULL,
  `actor_user_id` text,
  `reason` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  FOREIGN KEY (`commission_id`) REFERENCES `commission_records`(`id`) ON DELETE cascade
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `commission_status_history_cid_idx` ON `commission_status_history` (`commission_id`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `partner_wallets` (
  `id` text PRIMARY KEY NOT NULL,
  `partner_id` text NOT NULL,
  `user_id` text NOT NULL,
  `currency` text DEFAULT 'IDR' NOT NULL,
  `available_balance` integer DEFAULT 0 NOT NULL,
  `pending_balance` integer DEFAULT 0 NOT NULL,
  `reserved_balance` integer DEFAULT 0 NOT NULL,
  `total_credited` integer DEFAULT 0 NOT NULL,
  `total_debited` integer DEFAULT 0 NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `last_ledger_entry_at` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  `updated_at` text DEFAULT (datetime('now')) NOT NULL,
  FOREIGN KEY (`partner_id`) REFERENCES `partner_profiles`(`id`) ON DELETE cascade,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `partner_wallets_partner_uidx` ON `partner_wallets` (`partner_id`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `partner_wallets_user_uidx` ON `partner_wallets` (`user_id`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `wallet_ledger` (
  `id` text PRIMARY KEY NOT NULL,
  `wallet_id` text NOT NULL,
  `partner_id` text NOT NULL,
  `entry_number` text NOT NULL,
  `transaction_type` text NOT NULL,
  `direction` text NOT NULL,
  `amount` integer NOT NULL,
  `balance_before_available` integer NOT NULL,
  `balance_after_available` integer NOT NULL,
  `balance_before_reserved` integer DEFAULT 0 NOT NULL,
  `balance_after_reserved` integer DEFAULT 0 NOT NULL,
  `reference_type` text,
  `reference_id` text,
  `idempotency_key` text NOT NULL,
  `description` text NOT NULL,
  `created_by_user_id` text,
  `approved_by_user_id` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  FOREIGN KEY (`wallet_id`) REFERENCES `partner_wallets`(`id`) ON DELETE cascade,
  FOREIGN KEY (`partner_id`) REFERENCES `partner_profiles`(`id`) ON DELETE cascade
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `wallet_ledger_entry_uidx` ON `wallet_ledger` (`entry_number`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `wallet_ledger_idempotency_uidx` ON `wallet_ledger` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `wallet_ledger_wallet_idx` ON `wallet_ledger` (`wallet_id`, `created_at`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `wallet_adjustments` (
  `id` text PRIMARY KEY NOT NULL,
  `adjustment_number` text NOT NULL,
  `wallet_id` text NOT NULL,
  `partner_id` text NOT NULL,
  `adjustment_type` text NOT NULL,
  `amount` integer NOT NULL,
  `currency` text DEFAULT 'IDR' NOT NULL,
  `reason` text NOT NULL,
  `supporting_reference` text,
  `status` text DEFAULT 'pending_approval' NOT NULL,
  `requested_by_user_id` text NOT NULL,
  `approved_by_user_id` text,
  `approved_at` text,
  `decision_notes` text,
  `ledger_entry_id` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  `updated_at` text DEFAULT (datetime('now')) NOT NULL,
  FOREIGN KEY (`wallet_id`) REFERENCES `partner_wallets`(`id`) ON DELETE cascade,
  FOREIGN KEY (`partner_id`) REFERENCES `partner_profiles`(`id`) ON DELETE cascade
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `wallet_adjustments_number_uidx` ON `wallet_adjustments` (`adjustment_number`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `wallet_adjustments_partner_idx` ON `wallet_adjustments` (`partner_id`, `status`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `settlement_batches` (
  `id` text PRIMARY KEY NOT NULL,
  `batch_number` text NOT NULL,
  `partner_id` text NOT NULL,
  `wallet_id` text NOT NULL,
  `currency` text DEFAULT 'IDR' NOT NULL,
  `total_amount` integer NOT NULL,
  `payout_channel_label` text,
  `external_reference` text,
  `execution_mode` text DEFAULT 'manual_preparation_only' NOT NULL,
  `status` text DEFAULT 'DRAFT' NOT NULL,
  `created_by_user_id` text NOT NULL,
  `submitted_at` text,
  `approved_by_user_id` text,
  `approved_at` text,
  `processed_at` text,
  `paid_at` text,
  `reconciled_at` text,
  `notes` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  `updated_at` text DEFAULT (datetime('now')) NOT NULL,
  FOREIGN KEY (`partner_id`) REFERENCES `partner_profiles`(`id`) ON DELETE cascade,
  FOREIGN KEY (`wallet_id`) REFERENCES `partner_wallets`(`id`) ON DELETE cascade
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `settlement_batches_number_uidx` ON `settlement_batches` (`batch_number`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `settlement_batches_partner_idx` ON `settlement_batches` (`partner_id`, `status`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `settlement_items` (
  `id` text PRIMARY KEY NOT NULL,
  `batch_id` text NOT NULL,
  `commission_id` text,
  `description` text NOT NULL,
  `amount` integer NOT NULL,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  FOREIGN KEY (`batch_id`) REFERENCES `settlement_batches`(`id`) ON DELETE cascade,
  FOREIGN KEY (`commission_id`) REFERENCES `commission_records`(`id`) ON DELETE set null
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `settlement_items_batch_idx` ON `settlement_items` (`batch_id`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `settlement_status_history` (
  `id` text PRIMARY KEY NOT NULL,
  `batch_id` text NOT NULL,
  `from_status` text,
  `to_status` text NOT NULL,
  `actor_user_id` text,
  `reason` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  FOREIGN KEY (`batch_id`) REFERENCES `settlement_batches`(`id`) ON DELETE cascade
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `settlement_status_history_bid_idx` ON `settlement_status_history` (`batch_id`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `financial_reconciliation` (
  `id` text PRIMARY KEY NOT NULL,
  `reconciliation_number` text NOT NULL,
  `period_label` text NOT NULL,
  `partner_id` text,
  `total_verified_sales` integer DEFAULT 0 NOT NULL,
  `total_eligible_commissions` integer DEFAULT 0 NOT NULL,
  `total_wallet_credits` integer DEFAULT 0 NOT NULL,
  `total_wallet_debits` integer DEFAULT 0 NOT NULL,
  `total_settlement_reserved` integer DEFAULT 0 NOT NULL,
  `total_settlement_paid` integer DEFAULT 0 NOT NULL,
  `ledger_sum_available` integer DEFAULT 0 NOT NULL,
  `wallet_reported_available` integer DEFAULT 0 NOT NULL,
  `variance_amount` integer DEFAULT 0 NOT NULL,
  `mismatch_count` integer DEFAULT 0 NOT NULL,
  `mismatch_details_json` text,
  `status` text DEFAULT 'matched' NOT NULL,
  `reconciled_by_user_id` text,
  `notes` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  FOREIGN KEY (`partner_id`) REFERENCES `partner_profiles`(`id`) ON DELETE set null
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `financial_reconciliation_number_uidx` ON `financial_reconciliation` (`reconciliation_number`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `financial_audit_logs` (
  `id` text PRIMARY KEY NOT NULL,
  `actor_user_id` text,
  `actor_role` text,
  `event_type` text NOT NULL,
  `action` text NOT NULL,
  `target_table` text NOT NULL,
  `target_id` text,
  `amount` integer,
  `currency` text,
  `details_json` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE set null
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `financial_audit_logs_created_idx` ON `financial_audit_logs` (`created_at`);
