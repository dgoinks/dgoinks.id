-- DGOINKS Final Business Architecture: Centralized Supply & Direct Hub Procurement
-- Strictly additive, non-destructive columns preserving all historical records.

ALTER TABLE `hub_profiles` ADD COLUMN `delivery_enabled` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `hub_profiles` ADD COLUMN `delivery_coverage_areas_json` text;
--> statement-breakpoint
ALTER TABLE `hub_profiles` ADD COLUMN `delivery_tariff_mode` text DEFAULT 'unconfigured' NOT NULL;
--> statement-breakpoint
ALTER TABLE `hub_profiles` ADD COLUMN `delivery_flat_fee_amount` integer;
--> statement-breakpoint
ALTER TABLE `hub_profiles` ADD COLUMN `max_daily_orders` integer;
--> statement-breakpoint
ALTER TABLE `hub_profiles` ADD COLUMN `max_stock_capacity_units` integer;
--> statement-breakpoint
ALTER TABLE `hub_procurement_orders` ADD COLUMN `under_review_at` text;
--> statement-breakpoint
ALTER TABLE `hub_procurement_orders` ADD COLUMN `revision_notes` text;
--> statement-breakpoint
ALTER TABLE `hub_procurement_orders` ADD COLUMN `shipped_qty_total` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `hub_procurement_orders` ADD COLUMN `received_qty_total` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `hub_procurement_orders` ADD COLUMN `completed_at` text;
--> statement-breakpoint
ALTER TABLE `hub_procurement_orders` ADD COLUMN `central_stock_reserved` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `hub_procurement_orders` ADD COLUMN `company_override_approved` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `hub_procurement_orders` ADD COLUMN `approved_override_reason` text;
--> statement-breakpoint
ALTER TABLE `hub_procurement_items` ADD COLUMN `quantity_shipped` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `hub_procurement_items` ADD COLUMN `batch_code` text;
--> statement-breakpoint
ALTER TABLE `hub_procurement_items` ADD COLUMN `expiry_date` text;
--> statement-breakpoint
ALTER TABLE `hub_stock_extensions` ADD COLUMN `batch_code` text;
--> statement-breakpoint
ALTER TABLE `hub_stock_extensions` ADD COLUMN `expiry_date` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `fulfillment_method` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `pickup_ready_at` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `picked_up_at` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivery_courier` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivery_tracking_number` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `shipped_at` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `delivered_at` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `refund_status` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `refunded_at` text;
