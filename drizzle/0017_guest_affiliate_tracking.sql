ALTER TABLE `orders` ADD COLUMN `affiliate_click_id` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `affiliate_attribution_source` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `customer_type` text;
--> statement-breakpoint
ALTER TABLE `commission_records` ADD COLUMN `affiliate_code` text;
--> statement-breakpoint
ALTER TABLE `commission_records` ADD COLUMN `affiliate_link_id` text;
--> statement-breakpoint
ALTER TABLE `commission_records` ADD COLUMN `affiliate_click_id` text;
--> statement-breakpoint
ALTER TABLE `commission_records` ADD COLUMN `affiliate_attribution_source` text;
--> statement-breakpoint
ALTER TABLE `commission_records` ADD COLUMN `customer_type` text;
--> statement-breakpoint
ALTER TABLE `commission_records` ADD COLUMN `refunded_amount` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `affiliate_click_events` ADD COLUMN `session_id` text;
--> statement-breakpoint
ALTER TABLE `affiliate_click_events` ADD COLUMN `cookie_token_hash` text;
--> statement-breakpoint
ALTER TABLE `affiliate_click_events` ADD COLUMN `expires_at` text;
--> statement-breakpoint
ALTER TABLE `affiliate_click_events` ADD COLUMN `attributed_user_id` text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `orders_affiliate_user_idx` ON `orders` (`affiliate_user_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `commission_records_cust_type_idx` ON `commission_records` (`customer_type`, `status`);
