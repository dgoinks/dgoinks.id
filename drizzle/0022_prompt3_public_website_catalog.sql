CREATE TABLE IF NOT EXISTS `homepage_banners` (
  `id` text PRIMARY KEY NOT NULL,
  `title` text NOT NULL,
  `subtitle` text,
  `eyebrow` text,
  `cta_label` text,
  `cta_href` text,
  `image_url` text,
  `placement` text NOT NULL DEFAULT 'hero',
  `sort_order` integer NOT NULL DEFAULT 0,
  `is_active` integer NOT NULL DEFAULT 1,
  `starts_at` text,
  `ends_at` text,
  `updated_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
  `created_at` text NOT NULL DEFAULT (datetime('now')),
  `updated_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `homepage_banners_active_sort_idx` ON `homepage_banners` (`is_active`, `sort_order`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `public_pages` (
  `id` text PRIMARY KEY NOT NULL,
  `slug` text NOT NULL UNIQUE,
  `title` text NOT NULL,
  `subtitle` text,
  `meta_title` text,
  `meta_description` text,
  `summary` text,
  `content_body` text NOT NULL,
  `hero_image_url` text,
  `is_published` integer NOT NULL DEFAULT 1,
  `updated_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
  `created_at` text NOT NULL DEFAULT (datetime('now')),
  `updated_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `carts` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text REFERENCES `users`(`id`) ON DELETE CASCADE,
  `guest_token_hash` text UNIQUE,
  `status` text NOT NULL DEFAULT 'active',
  `affiliate_code` text,
  `currency` text NOT NULL DEFAULT 'IDR',
  `expires_at` text,
  `created_at` text NOT NULL DEFAULT (datetime('now')),
  `updated_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `carts_user_status_idx` ON `carts` (`user_id`, `status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `cart_items` (
  `id` text PRIMARY KEY NOT NULL,
  `cart_id` text NOT NULL REFERENCES `carts`(`id`) ON DELETE CASCADE,
  `product_id` text NOT NULL REFERENCES `products`(`id`) ON DELETE CASCADE,
  `variant_id` text REFERENCES `product_variants`(`id`) ON DELETE SET NULL,
  `variant_key` text NOT NULL DEFAULT '__BASE__',
  `quantity` integer NOT NULL DEFAULT 1,
  `unit_price_snapshot` integer NOT NULL DEFAULT 0,
  `price_tier_snapshot` text NOT NULL DEFAULT 'retail',
  `currency` text NOT NULL DEFAULT 'IDR',
  `added_at` text NOT NULL DEFAULT (datetime('now')),
  `updated_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `cart_items_cart_prod_var_uidx` ON `cart_items` (`cart_id`, `product_id`, `variant_key`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `cart_items_cart_idx` ON `cart_items` (`cart_id`);
