CREATE TABLE `digital_product_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`icon_key` text DEFAULT 'smartphone' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `digital_product_categories_slug_unique` ON `digital_product_categories` (`slug`);
--> statement-breakpoint
CREATE TABLE `digital_markup_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`setting_key` text NOT NULL,
	`category_slug` text,
	`markup_amount` integer DEFAULT 500 NOT NULL,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`notes` text,
	`updated_by_user_id` text REFERENCES `users`(`id`) ON DELETE set null,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `digital_markup_settings_setting_key_unique` ON `digital_markup_settings` (`setting_key`);
--> statement-breakpoint
CREATE TABLE `digital_catalog_sync_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`trigger_type` text DEFAULT 'manual' NOT NULL,
	`triggered_by_user_id` text REFERENCES `users`(`id`) ON DELETE set null,
	`status` text DEFAULT 'STARTED' NOT NULL,
	`total_fetched` integer DEFAULT 0 NOT NULL,
	`upserted_count` integer DEFAULT 0 NOT NULL,
	`disabled_count` integer DEFAULT 0 NOT NULL,
	`cutoff_count` integer DEFAULT 0 NOT NULL,
	`error_message` text,
	`duration_ms` integer,
	`started_at` text DEFAULT (datetime('now')) NOT NULL,
	`completed_at` text
);
--> statement-breakpoint
CREATE INDEX `digital_sync_logs_started_idx` ON `digital_catalog_sync_logs` (`started_at`);
--> statement-breakpoint
CREATE TABLE `digital_products` (
	`id` text PRIMARY KEY NOT NULL,
	`category_id` text NOT NULL REFERENCES `digital_product_categories`(`id`) ON DELETE restrict,
	`category_slug` text NOT NULL,
	`buyer_sku_code` text NOT NULL,
	`product_name` text NOT NULL,
	`brand` text NOT NULL,
	`type_name` text,
	`seller_name` text,
	`base_price` integer NOT NULL,
	`markup_amount` integer DEFAULT 500 NOT NULL,
	`selling_price` integer NOT NULL,
	`buyer_product_status` integer DEFAULT true NOT NULL,
	`seller_product_status` integer DEFAULT true NOT NULL,
	`is_admin_enabled` integer DEFAULT true NOT NULL,
	`unlimited_stock` integer DEFAULT true NOT NULL,
	`stock` integer,
	`multi` integer DEFAULT false NOT NULL,
	`start_cut_off` text,
	`end_cut_off` text,
	`description` text,
	`requires_zone_id` integer DEFAULT false NOT NULL,
	`input_schema_json` text,
	`last_synced_at` text,
	`raw_hash` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `digital_products_buyer_sku_code_unique` ON `digital_products` (`buyer_sku_code`);
--> statement-breakpoint
CREATE INDEX `digital_products_cat_brand_idx` ON `digital_products` (`category_slug`, `brand`);
--> statement-breakpoint
CREATE INDEX `digital_products_active_idx` ON `digital_products` (`is_admin_enabled`, `buyer_product_status`, `seller_product_status`);
--> statement-breakpoint
CREATE TABLE `digital_product_price_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`digital_product_id` text NOT NULL REFERENCES `digital_products`(`id`) ON DELETE cascade,
	`buyer_sku_code` text NOT NULL,
	`base_price` integer NOT NULL,
	`markup_amount` integer NOT NULL,
	`selling_price` integer NOT NULL,
	`buyer_product_status` integer DEFAULT true NOT NULL,
	`seller_product_status` integer DEFAULT true NOT NULL,
	`sync_log_id` text REFERENCES `digital_catalog_sync_logs`(`id`) ON DELETE set null,
	`captured_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `digital_price_snapshots_prod_idx` ON `digital_product_price_snapshots` (`digital_product_id`, `captured_at`);
--> statement-breakpoint
CREATE TABLE `digital_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`order_number` text NOT NULL,
	`idempotency_key` text,
	`user_id` text REFERENCES `users`(`id`) ON DELETE set null,
	`buyer_role_code` text DEFAULT 'guest_customer' NOT NULL,
	`is_guest` integer DEFAULT true NOT NULL,
	`guest_email` text,
	`guest_phone` text,
	`category_slug` text NOT NULL,
	`digital_product_id` text NOT NULL REFERENCES `digital_products`(`id`) ON DELETE restrict,
	`buyer_sku_code` text NOT NULL,
	`product_name` text NOT NULL,
	`brand` text NOT NULL,
	`customer_no` text NOT NULL,
	`customer_no_masked` text NOT NULL,
	`customer_input_json` text DEFAULT '{}' NOT NULL,
	`quantity` integer DEFAULT 1 NOT NULL,
	`unit_base_price` integer NOT NULL,
	`unit_markup_amount` integer DEFAULT 500 NOT NULL,
	`unit_selling_price` integer NOT NULL,
	`total_base_cost` integer NOT NULL,
	`total_markup_amount` integer NOT NULL,
	`gross_amount` integer NOT NULL,
	`payment_gateway_fee` integer DEFAULT 0 NOT NULL,
	`net_margin_amount` integer DEFAULT 0 NOT NULL,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`status` text DEFAULT 'CREATED' NOT NULL,
	`payment_status` text DEFAULT 'UNPAID' NOT NULL,
	`fulfillment_status` text DEFAULT 'PENDING' NOT NULL,
	`midtrans_order_id` text NOT NULL,
	`digiflazz_ref_id` text NOT NULL,
	`serial_number` text,
	`failure_reason` text,
	`reconciled_at` text,
	`claimed_by_user_id` text REFERENCES `users`(`id`) ON DELETE set null,
	`claimed_at` text,
	`expires_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `digital_orders_order_number_unique` ON `digital_orders` (`order_number`);
--> statement-breakpoint
CREATE UNIQUE INDEX `digital_orders_idempotency_key_unique` ON `digital_orders` (`idempotency_key`);
--> statement-breakpoint
CREATE UNIQUE INDEX `digital_orders_midtrans_order_id_unique` ON `digital_orders` (`midtrans_order_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `digital_orders_digiflazz_ref_id_unique` ON `digital_orders` (`digiflazz_ref_id`);
--> statement-breakpoint
CREATE INDEX `digital_orders_user_created_idx` ON `digital_orders` (`user_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX `digital_orders_status_idx` ON `digital_orders` (`status`, `payment_status`, `fulfillment_status`);
--> statement-breakpoint
CREATE INDEX `digital_orders_cat_idx` ON `digital_orders` (`category_slug`, `created_at`);
--> statement-breakpoint
CREATE TABLE `digital_order_status_history` (
	`id` text PRIMARY KEY NOT NULL,
	`digital_order_id` text NOT NULL REFERENCES `digital_orders`(`id`) ON DELETE cascade,
	`from_status` text,
	`to_status` text NOT NULL,
	`actor_type` text DEFAULT 'system' NOT NULL,
	`actor_id` text,
	`notes` text,
	`metadata_json` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `digital_status_hist_order_idx` ON `digital_order_status_history` (`digital_order_id`, `created_at`);
--> statement-breakpoint
CREATE TABLE `digital_payment_records` (
	`id` text PRIMARY KEY NOT NULL,
	`digital_order_id` text NOT NULL REFERENCES `digital_orders`(`id`) ON DELETE cascade,
	`midtrans_order_id` text NOT NULL,
	`midtrans_transaction_id` text,
	`snap_token` text,
	`snap_redirect_url` text,
	`is_production` integer DEFAULT false NOT NULL,
	`gross_amount` integer NOT NULL,
	`gateway_fee_amount` integer DEFAULT 0 NOT NULL,
	`payment_type` text,
	`transaction_status` text DEFAULT 'pending' NOT NULL,
	`fraud_status` text,
	`status_code` text,
	`settlement_time` text,
	`expiry_time` text,
	`verified_by_webhook` integer DEFAULT false NOT NULL,
	`verified_by_status_api` integer DEFAULT false NOT NULL,
	`raw_response_json` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `digital_payment_records_midtrans_order_id_unique` ON `digital_payment_records` (`midtrans_order_id`);
--> statement-breakpoint
CREATE INDEX `digital_payment_records_ord_idx` ON `digital_payment_records` (`digital_order_id`);
--> statement-breakpoint
CREATE TABLE `digiflazz_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`digital_order_id` text NOT NULL REFERENCES `digital_orders`(`id`) ON DELETE cascade,
	`ref_id` text NOT NULL,
	`buyer_sku_code` text NOT NULL,
	`customer_no` text NOT NULL,
	`request_count` integer DEFAULT 1 NOT NULL,
	`provider_status` text DEFAULT 'PENDING' NOT NULL,
	`rc` text,
	`message` text,
	`serial_number` text,
	`provider_price` integer,
	`buyer_last_saldo` integer,
	`last_status_check_at` text,
	`last_error` text,
	`raw_request_summary_json` text,
	`raw_response_json` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `digiflazz_transactions_digital_order_id_unique` ON `digiflazz_transactions` (`digital_order_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `digiflazz_transactions_ref_id_unique` ON `digiflazz_transactions` (`ref_id`);
--> statement-breakpoint
CREATE INDEX `digiflazz_tx_status_idx` ON `digiflazz_transactions` (`provider_status`, `created_at`);
--> statement-breakpoint
CREATE TABLE `digiflazz_webhook_events` (
	`id` text PRIMARY KEY NOT NULL,
	`external_event_id` text NOT NULL,
	`ref_id` text NOT NULL,
	`signature_verified` integer DEFAULT false NOT NULL,
	`payload_hash` text NOT NULL,
	`provider_status` text,
	`rc` text,
	`processing_status` text DEFAULT 'processed' NOT NULL,
	`raw_summary_json` text,
	`received_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `digiflazz_webhook_events_external_event_id_unique` ON `digiflazz_webhook_events` (`external_event_id`);
--> statement-breakpoint
CREATE INDEX `digiflazz_webhook_ref_idx` ON `digiflazz_webhook_events` (`ref_id`);
--> statement-breakpoint
CREATE TABLE `midtrans_webhook_events` (
	`id` text PRIMARY KEY NOT NULL,
	`idempotency_key` text NOT NULL,
	`midtrans_order_id` text NOT NULL,
	`transaction_id` text,
	`transaction_status` text,
	`fraud_status` text,
	`gross_amount` text,
	`signature_verified` integer DEFAULT false NOT NULL,
	`payload_hash` text NOT NULL,
	`processing_status` text DEFAULT 'processed' NOT NULL,
	`raw_summary_json` text,
	`received_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `midtrans_webhook_events_idempotency_key_unique` ON `midtrans_webhook_events` (`idempotency_key`);
--> statement-breakpoint
CREATE INDEX `midtrans_webhook_ord_idx` ON `midtrans_webhook_events` (`midtrans_order_id`);
--> statement-breakpoint
CREATE TABLE `digital_refund_records` (
	`id` text PRIMARY KEY NOT NULL,
	`digital_order_id` text NOT NULL REFERENCES `digital_orders`(`id`) ON DELETE cascade,
	`refund_reason` text NOT NULL,
	`refund_amount` integer NOT NULL,
	`status` text DEFAULT 'REFUND_PENDING' NOT NULL,
	`refund_channel` text DEFAULT 'manual_transfer' NOT NULL,
	`provider_refund_ref` text,
	`requested_by_user_id` text REFERENCES `users`(`id`) ON DELETE set null,
	`processed_by_user_id` text REFERENCES `users`(`id`) ON DELETE set null,
	`notes` text,
	`requested_at` text DEFAULT (datetime('now')) NOT NULL,
	`processed_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `digital_refunds_ord_idx` ON `digital_refund_records` (`digital_order_id`, `status`);
--> statement-breakpoint
CREATE TABLE `digital_transaction_audit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`digital_order_id` text REFERENCES `digital_orders`(`id`) ON DELETE set null,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`action` text NOT NULL,
	`actor_user_id` text REFERENCES `users`(`id`) ON DELETE set null,
	`actor_role` text,
	`before_json` text,
	`after_json` text,
	`notes` text,
	`ip_address` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `digital_audit_ord_idx` ON `digital_transaction_audit_logs` (`digital_order_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX `digital_audit_entity_idx` ON `digital_transaction_audit_logs` (`entity_type`, `entity_id`);
--> statement-breakpoint
CREATE TABLE `guest_transaction_access` (
	`id` text PRIMARY KEY NOT NULL,
	`digital_order_id` text NOT NULL REFERENCES `digital_orders`(`id`) ON DELETE cascade,
	`order_number` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` text NOT NULL,
	`claimed_user_id` text REFERENCES `users`(`id`) ON DELETE set null,
	`claimed_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `guest_transaction_access_digital_order_id_unique` ON `guest_transaction_access` (`digital_order_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `guest_transaction_access_token_hash_unique` ON `guest_transaction_access` (`token_hash`);
--> statement-breakpoint
CREATE INDEX `guest_tx_access_ordnum_idx` ON `guest_transaction_access` (`order_number`);
