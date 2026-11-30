-- Additive, non-destructive migration for DGOINKS Reseller Packages, Payments, Stock Reservations & Partner Lifecycle
-- Preserves all existing records and never invents prices or alters historical snapshots.

ALTER TABLE `partner_profiles` ADD `active_package_id` text;
--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `active_package_order_id` text;
--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `package_name_snapshot` text;
--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `package_expires_at` text;
--> statement-breakpoint
ALTER TABLE `partner_applications` ADD `package_id` text;
--> statement-breakpoint
ALTER TABLE `partner_applications` ADD `package_order_id` text;
--> statement-breakpoint
ALTER TABLE `partner_applications` ADD `suspended_at` text;
--> statement-breakpoint
ALTER TABLE `partner_applications` ADD `terminated_at` text;
--> statement-breakpoint
ALTER TABLE `partner_applications` ADD `status_reason` text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reseller_packages` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`image_url` text,
	`is_active` integer DEFAULT false NOT NULL,
	`is_published` integer DEFAULT false NOT NULL,
	`is_mandatory` integer DEFAULT true NOT NULL,
	`max_purchases_per_user` integer DEFAULT 1 NOT NULL,
	`shipping_rule` text DEFAULT 'flat_configured' NOT NULL,
	`is_renewable` integer DEFAULT false NOT NULL,
	`validity_days` integer,
	`source_warehouse_id` text,
	`hpp_total_amount` integer,
	`packaging_cost_amount` integer DEFAULT 0 NOT NULL,
	`preparation_cost_amount` integer DEFAULT 0 NOT NULL,
	`payment_fee_amount` integer DEFAULT 0 NOT NULL,
	`shipping_cost_amount` integer DEFAULT 0 NOT NULL,
	`reserve_cost_amount` integer DEFAULT 0 NOT NULL,
	`margin_amount` integer DEFAULT 0 NOT NULL,
	`package_price_amount` integer,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`benefits_text` text,
	`terms_text` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_by_user_id` text,
	`updated_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`source_warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `reseller_packages_code_unique` ON `reseller_packages` (`code`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reseller_packages_active_idx` ON `reseller_packages` (`is_active`,`is_published`,`sort_order`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reseller_package_items` (
	`id` text PRIMARY KEY NOT NULL,
	`package_id` text NOT NULL,
	`product_id` text NOT NULL,
	`variant_id` text,
	`variant_key` text DEFAULT '__BASE__' NOT NULL,
	`quantity` integer NOT NULL,
	`product_name_snapshot` text,
	`variant_name_snapshot` text,
	`sku_snapshot` text,
	`unit_hpp_snapshot` integer,
	`unit_retail_price_snapshot` integer,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`package_id`) REFERENCES `reseller_packages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `reseller_package_items_uidx` ON `reseller_package_items` (`package_id`,`product_id`,`variant_key`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reseller_package_items_pkg_idx` ON `reseller_package_items` (`package_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reseller_package_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`order_number` text NOT NULL,
	`idempotency_key` text,
	`user_id` text NOT NULL,
	`member_id_snapshot` text NOT NULL,
	`application_id` text,
	`package_id` text NOT NULL,
	`source_warehouse_id` text NOT NULL,
	`target_reseller_warehouse_id` text,
	`package_name_snapshot` text NOT NULL,
	`package_code_snapshot` text NOT NULL,
	`package_terms_snapshot` text,
	`items_snapshot_json` text NOT NULL,
	`package_fee_snapshot` integer DEFAULT 0 NOT NULL,
	`product_value_snapshot` integer DEFAULT 0 NOT NULL,
	`hpp_total_snapshot` integer DEFAULT 0 NOT NULL,
	`packaging_cost_snapshot` integer DEFAULT 0 NOT NULL,
	`preparation_cost_snapshot` integer DEFAULT 0 NOT NULL,
	`payment_fee_snapshot` integer DEFAULT 0 NOT NULL,
	`shipping_cost_snapshot` integer DEFAULT 0 NOT NULL,
	`reserve_cost_snapshot` integer DEFAULT 0 NOT NULL,
	`margin_snapshot` integer DEFAULT 0 NOT NULL,
	`other_fees_snapshot` integer DEFAULT 0 NOT NULL,
	`additional_stock_snapshot` integer DEFAULT 0 NOT NULL,
	`total_amount_snapshot` integer NOT NULL,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`payment_status` text DEFAULT 'UNPAID' NOT NULL,
	`fulfillment_status` text DEFAULT 'PENDING_PAYMENT' NOT NULL,
	`shipping_address_json` text,
	`courier_name` text,
	`tracking_number` text,
	`paid_at` text,
	`dispatched_at` text,
	`received_at` text,
	`receipt_confirmed_by_user_id` text,
	`cancelled_at` text,
	`notes` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`application_id`) REFERENCES `partner_applications`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`package_id`) REFERENCES `reseller_packages`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`source_warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`target_reseller_warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`receipt_confirmed_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `reseller_package_orders_order_number_unique` ON `reseller_package_orders` (`order_number`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `reseller_package_orders_idempotency_key_unique` ON `reseller_package_orders` (`idempotency_key`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reseller_pkg_orders_user_idx` ON `reseller_package_orders` (`user_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reseller_pkg_orders_status_idx` ON `reseller_package_orders` (`payment_status`,`fulfillment_status`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reseller_pkg_orders_pkg_idx` ON `reseller_package_orders` (`package_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reseller_package_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`package_order_id` text NOT NULL,
	`user_id` text NOT NULL,
	`payment_reference` text NOT NULL,
	`external_transaction_id` text,
	`payment_method` text DEFAULT 'bank_transfer' NOT NULL,
	`provider_key` text DEFAULT 'manual_transfer' NOT NULL,
	`amount_expected` integer NOT NULL,
	`amount_paid` integer DEFAULT 0 NOT NULL,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`status` text DEFAULT 'UNPAID' NOT NULL,
	`proof_reference` text,
	`proof_image_url` text,
	`provider_payload_json` text,
	`verified_by_user_id` text,
	`verified_at` text,
	`expires_at` text,
	`notes` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`package_order_id`) REFERENCES `reseller_package_orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`verified_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `reseller_package_payments_payment_reference_unique` ON `reseller_package_payments` (`payment_reference`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `reseller_package_payments_external_transaction_id_unique` ON `reseller_package_payments` (`external_transaction_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reseller_pkg_payments_order_idx` ON `reseller_package_payments` (`package_order_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reseller_pkg_payments_status_idx` ON `reseller_package_payments` (`status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reseller_package_stock_reservations` (
	`id` text PRIMARY KEY NOT NULL,
	`package_order_id` text NOT NULL,
	`warehouse_id` text NOT NULL,
	`product_id` text NOT NULL,
	`variant_id` text,
	`variant_key` text DEFAULT '__BASE__' NOT NULL,
	`quantity_reserved` integer NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`package_order_id`) REFERENCES `reseller_package_orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reseller_pkg_res_order_idx` ON `reseller_package_stock_reservations` (`package_order_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reseller_pkg_res_wh_idx` ON `reseller_package_stock_reservations` (`warehouse_id`,`status`);
