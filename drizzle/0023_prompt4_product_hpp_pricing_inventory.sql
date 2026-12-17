-- Prompt 04: DGOINKS Product, Brand, HPP, Pricing, Shared Promo & Multi-Location Inventory Extensions
-- Strictly additive & idempotent (never drops tables or alters/wipes historical rows).

CREATE TABLE IF NOT EXISTS `product_brands` (
  `id` text PRIMARY KEY NOT NULL,
  `code` text NOT NULL UNIQUE,
  `slug` text NOT NULL UNIQUE,
  `name` text NOT NULL,
  `description` text,
  `logo_url` text,
  `is_own_brand` integer DEFAULT 0 NOT NULL,
  `status` text DEFAULT 'active' NOT NULL,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  `updated_at` text DEFAULT (datetime('now')) NOT NULL
);

ALTER TABLE `products` ADD COLUMN `brand_id` text;
ALTER TABLE `products` ADD COLUMN `brand_name` text;
ALTER TABLE `products` ADD COLUMN `product_kind` text DEFAULT 'physical' NOT NULL;
ALTER TABLE `products` ADD COLUMN `affiliate_ineligible_reason` text;
ALTER TABLE `products` ADD COLUMN `consignment_partner_name` text;
ALTER TABLE `products` ADD COLUMN `consignment_commission_bps` integer;
ALTER TABLE `products` ADD COLUMN `consignment_settlement_days` integer;
ALTER TABLE `products` ADD COLUMN `consignment_terms_json` text;

ALTER TABLE `inventory_balances` ADD COLUMN `quantity_damaged` integer DEFAULT 0 NOT NULL;
ALTER TABLE `inventory_balances` ADD COLUMN `quantity_expired` integer DEFAULT 0 NOT NULL;

ALTER TABLE `product_hpp_profiles` ADD COLUMN `hpp_detail_status` text DEFAULT 'SUDAH_DIHITUNG' NOT NULL;
ALTER TABLE `product_hpp_profiles` ADD COLUMN `cost_allocation_method` text DEFAULT 'equal_unit' NOT NULL;
ALTER TABLE `product_hpp_profiles` ADD COLUMN `consignment_share_bps` integer;
ALTER TABLE `product_hpp_profiles` ADD COLUMN `consignment_payout_amount` integer;

ALTER TABLE `pricing_promotions` ADD COLUMN `company_share_pct` integer DEFAULT 100 NOT NULL;
ALTER TABLE `pricing_promotions` ADD COLUMN `hub_share_pct` integer DEFAULT 0 NOT NULL;

CREATE TABLE IF NOT EXISTS `stock_opnames` (
  `id` text PRIMARY KEY NOT NULL,
  `opname_number` text NOT NULL UNIQUE,
  `location_scope` text DEFAULT 'central' NOT NULL,
  `warehouse_id` text NOT NULL REFERENCES `warehouses`(`id`) ON DELETE CASCADE,
  `hub_partner_id` text REFERENCES `partner_profiles`(`id`) ON DELETE SET NULL,
  `status` text DEFAULT 'draft' NOT NULL,
  `notes` text,
  `counted_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
  `reviewed_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
  `review_notes` text,
  `counted_at` text DEFAULT (datetime('now')) NOT NULL,
  `submitted_at` text,
  `reviewed_at` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  `updated_at` text DEFAULT (datetime('now')) NOT NULL
);

CREATE INDEX IF NOT EXISTS `stock_opnames_wh_status_idx` ON `stock_opnames`(`warehouse_id`, `status`);
CREATE INDEX IF NOT EXISTS `stock_opnames_scope_idx` ON `stock_opnames`(`location_scope`, `created_at`);

CREATE TABLE IF NOT EXISTS `stock_opname_items` (
  `id` text PRIMARY KEY NOT NULL,
  `opname_id` text NOT NULL REFERENCES `stock_opnames`(`id`) ON DELETE CASCADE,
  `product_id` text NOT NULL REFERENCES `products`(`id`) ON DELETE CASCADE,
  `variant_id` text REFERENCES `product_variants`(`id`) ON DELETE SET NULL,
  `variant_key` text DEFAULT '__BASE__' NOT NULL,
  `system_qty` integer DEFAULT 0 NOT NULL,
  `physical_qty` integer DEFAULT 0 NOT NULL,
  `variance_qty` integer DEFAULT 0 NOT NULL,
  `damaged_qty` integer DEFAULT 0 NOT NULL,
  `expired_qty` integer DEFAULT 0 NOT NULL,
  `reason` text,
  `updated_at` text DEFAULT (datetime('now')) NOT NULL
);

CREATE INDEX IF NOT EXISTS `stock_opname_items_opname_idx` ON `stock_opname_items`(`opname_id`);
CREATE UNIQUE INDEX IF NOT EXISTS `stock_opname_item_uidx` ON `stock_opname_items`(`opname_id`, `product_id`, `variant_key`);
