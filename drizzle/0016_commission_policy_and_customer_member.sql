ALTER TABLE `products` ADD COLUMN `affiliate_eligible` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `products` ADD COLUMN `commission_rate_bps` integer;
--> statement-breakpoint
ALTER TABLE `products` ADD COLUMN `commission_calculation_basis` text DEFAULT 'net_eligible_product_sales' NOT NULL;
--> statement-breakpoint
ALTER TABLE `products` ADD COLUMN `commission_eligibility_status` text DEFAULT 'not_configured' NOT NULL;
--> statement-breakpoint
ALTER TABLE `products` ADD COLUMN `verified_hpp_amount` integer;
--> statement-breakpoint
ALTER TABLE `products` ADD COLUMN `margin_reviewed_by_user_id` text;
--> statement-breakpoint
ALTER TABLE `products` ADD COLUMN `margin_reviewed_at` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `tax_amount` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `service_fee_amount` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `transaction_fee_amount` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `affiliate_attributed_at` text;
--> statement-breakpoint
ALTER TABLE `order_items` ADD COLUMN `affiliate_eligible_snapshot` integer;
--> statement-breakpoint
ALTER TABLE `order_items` ADD COLUMN `commission_rate_bps_snapshot` integer;
--> statement-breakpoint
ALTER TABLE `order_items` ADD COLUMN `eligible_line_amount_snapshot` integer;
--> statement-breakpoint
ALTER TABLE `commission_records` ADD COLUMN `excluded_amount` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `commission_records` ADD COLUMN `breakdown_json` text;
--> statement-breakpoint
ALTER TABLE `commission_records` ADD COLUMN `paid_at` text;
--> statement-breakpoint
ALTER TABLE `commission_records` ADD COLUMN `payout_request_id` text;
