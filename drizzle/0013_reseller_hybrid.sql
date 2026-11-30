-- Additive, non-destructive migration for DGOINKS Hybrid Reseller Model & 3-Tier Controlled Pricing
-- Preserves all existing tables and historical records untouched.

ALTER TABLE `partner_profiles` ADD `bank_name` text;
--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `bank_account_number` text;
--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `bank_account_holder` text;
--> statement-breakpoint
ALTER TABLE `inventory_movements` ADD `stock_owner_type` text;
--> statement-breakpoint
ALTER TABLE `inventory_movements` ADD `stock_owner_partner_id` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD `reseller_partner_id` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD `reseller_customer_id` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD `fulfillment_mode` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD `estimated_gross_profit` integer;
--> statement-breakpoint
ALTER TABLE `orders` ADD `source_confirmation_note` text;
--> statement-breakpoint
ALTER TABLE `order_items` ADD `fulfillment_source_type` text;
--> statement-breakpoint
ALTER TABLE `order_items` ADD `fulfillment_warehouse_id` text;
--> statement-breakpoint
ALTER TABLE `order_items` ADD `fulfillment_partner_id` text;
--> statement-breakpoint
ALTER TABLE `order_items` ADD `fulfillment_source_label` text;
--> statement-breakpoint
ALTER TABLE `order_items` ADD `company_base_price_snapshot` integer;
--> statement-breakpoint
ALTER TABLE `order_items` ADD `reseller_price_snapshot` integer;
--> statement-breakpoint
ALTER TABLE `order_items` ADD `actual_selling_price_snapshot` integer;
--> statement-breakpoint
ALTER TABLE `order_items` ADD `estimated_gross_profit` integer;
--> statement-breakpoint
ALTER TABLE `order_items` ADD `shipping_cost_share` integer;
--> statement-breakpoint
ALTER TABLE `order_items` ADD `fulfillment_status` text;
--> statement-breakpoint
ALTER TABLE `order_items` ADD `courier_name` text;
--> statement-breakpoint
ALTER TABLE `order_items` ADD `tracking_number` text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reseller_pricing_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`variant_id` text,
	`variant_key` text DEFAULT '__BASE__' NOT NULL,
	`company_base_price` integer,
	`reseller_special_price` integer,
	`recommended_retail_price` integer,
	`min_selling_price` integer,
	`max_selling_price` integer,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`updated_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `reseller_pricing_rules_uidx` ON `reseller_pricing_rules` (`product_id`,`variant_key`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reseller_customers` (
	`id` text PRIMARY KEY NOT NULL,
	`reseller_partner_id` text NOT NULL,
	`full_name` text NOT NULL,
	`phone_whatsapp` text NOT NULL,
	`email` text,
	`street_line` text NOT NULL,
	`district` text,
	`city` text NOT NULL,
	`province` text NOT NULL,
	`postal_code` text,
	`notes` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`reseller_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reseller_customers_partner_idx` ON `reseller_customers` (`reseller_partner_id`,`created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reseller_stock_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`po_number` text NOT NULL,
	`reseller_partner_id` text NOT NULL,
	`reseller_user_id` text NOT NULL,
	`source_warehouse_id` text NOT NULL,
	`source_partner_id` text,
	`source_tier` text DEFAULT 'hq' NOT NULL,
	`target_reseller_warehouse_id` text NOT NULL,
	`status` text DEFAULT 'pending_payment' NOT NULL,
	`payment_method` text DEFAULT 'bank_transfer' NOT NULL,
	`payment_reference` text,
	`payment_status` text DEFAULT 'unpaid' NOT NULL,
	`subtotal_amount` integer DEFAULT 0 NOT NULL,
	`shipping_cost_amount` integer DEFAULT 0 NOT NULL,
	`total_amount` integer DEFAULT 0 NOT NULL,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`courier_name` text,
	`tracking_number` text,
	`notes` text,
	`paid_at` text,
	`dispatched_at` text,
	`received_at` text,
	`confirmed_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`reseller_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reseller_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`source_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`target_reseller_warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`confirmed_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `reseller_stock_orders_po_number_unique` ON `reseller_stock_orders` (`po_number`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reseller_stock_orders_partner_idx` ON `reseller_stock_orders` (`reseller_partner_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reseller_stock_orders_status_idx` ON `reseller_stock_orders` (`status`,`payment_status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `reseller_stock_order_items` (
	`id` text PRIMARY KEY NOT NULL,
	`stock_order_id` text NOT NULL,
	`product_id` text NOT NULL,
	`variant_id` text,
	`variant_key` text DEFAULT '__BASE__' NOT NULL,
	`product_name_snapshot` text NOT NULL,
	`variant_name_snapshot` text,
	`sku_snapshot` text,
	`company_base_price_snapshot` integer,
	`reseller_price_snapshot` integer NOT NULL,
	`quantity_ordered` integer NOT NULL,
	`quantity_received` integer DEFAULT 0 NOT NULL,
	`line_total_amount` integer NOT NULL,
	FOREIGN KEY (`stock_order_id`) REFERENCES `reseller_stock_orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reseller_stock_order_items_po_idx` ON `reseller_stock_order_items` (`stock_order_id`);
