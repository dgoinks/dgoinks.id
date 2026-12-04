-- DGOINKS Unified Account Registration, Partnership Application, Affiliate Reseller & Supplier Onboarding
-- Non-destructive additive migration

ALTER TABLE `partner_applications` ADD COLUMN `application_number` text;
--> statement-breakpoint
ALTER TABLE `partner_applications` ADD COLUMN `organization_id` text;
--> statement-breakpoint
ALTER TABLE `partner_applications` ADD COLUMN `partner_tier_membership_id` text;
--> statement-breakpoint
ALTER TABLE `partner_applications` ADD COLUMN `application_status` text NOT NULL DEFAULT 'SUBMITTED';
--> statement-breakpoint
ALTER TABLE `partner_applications` ADD COLUMN `payment_status` text NOT NULL DEFAULT 'NOT_REQUIRED';
--> statement-breakpoint
ALTER TABLE `partner_applications` ADD COLUMN `activation_status` text NOT NULL DEFAULT 'INACTIVE';
--> statement-breakpoint
ALTER TABLE `partner_applications` ADD COLUMN `current_step` integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE `partner_applications` ADD COLUMN `submitted_at` text;
--> statement-breakpoint
ALTER TABLE `partner_applications` ADD COLUMN `approved_at` text;
--> statement-breakpoint
ALTER TABLE `partner_applications` ADD COLUMN `activated_at` text;
--> statement-breakpoint
ALTER TABLE `partner_applications` ADD COLUMN `cancelled_at` text;
--> statement-breakpoint
ALTER TABLE `suppliers` ADD COLUMN `user_id` text;
--> statement-breakpoint
ALTER TABLE `suppliers` ADD COLUMN `organization_id` text;
--> statement-breakpoint
ALTER TABLE `suppliers` ADD COLUMN `verification_status` text NOT NULL DEFAULT 'approved';
--> statement-breakpoint
ALTER TABLE `suppliers` ADD COLUMN `approved_by_user_id` text;
--> statement-breakpoint
ALTER TABLE `suppliers` ADD COLUMN `approved_at` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `affiliate_code` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `affiliate_user_id` text;
--> statement-breakpoint
ALTER TABLE `orders` ADD COLUMN `affiliate_link_id` text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `user_profiles` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL UNIQUE REFERENCES `users`(`id`) ON DELETE CASCADE,
  `national_id_number` text,
  `city` text,
  `province` text,
  `bio` text,
  `avatar_url` text,
  `preferred_language` text NOT NULL DEFAULT 'id',
  `bank_name` text,
  `bank_account_number` text,
  `bank_account_holder` text,
  `created_at` text NOT NULL DEFAULT (datetime('now')),
  `updated_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `organizations` (
  `id` text PRIMARY KEY NOT NULL,
  `owner_user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `name` text NOT NULL,
  `entity_type` text NOT NULL DEFAULT 'individual',
  `nib_number` text,
  `npwp_number` text,
  `address` text,
  `district` text,
  `city_province` text,
  `postal_code` text,
  `phone` text,
  `email` text,
  `status` text NOT NULL DEFAULT 'active',
  `created_at` text NOT NULL DEFAULT (datetime('now')),
  `updated_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `organization_members` (
  `id` text PRIMARY KEY NOT NULL,
  `organization_id` text NOT NULL REFERENCES `organizations`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `member_role` text NOT NULL DEFAULT 'owner',
  `is_primary` integer NOT NULL DEFAULT 1,
  `status` text NOT NULL DEFAULT 'active',
  `created_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `partner_tier_memberships` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `organization_id` text REFERENCES `organizations`(`id`) ON DELETE SET NULL,
  `application_id` text REFERENCES `partner_applications`(`id`) ON DELETE SET NULL,
  `partner_tier` text NOT NULL,
  `partner_code` text NOT NULL UNIQUE,
  `business_name` text NOT NULL,
  `city_province` text NOT NULL,
  `activation_status` text NOT NULL DEFAULT 'INACTIVE',
  `approved_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
  `approved_at` text,
  `activated_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
  `activated_at` text,
  `suspended_at` text,
  `revoked_at` text,
  `status_reason` text,
  `created_at` text NOT NULL DEFAULT (datetime('now')),
  `updated_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `partner_application_documents` (
  `id` text PRIMARY KEY NOT NULL,
  `application_id` text NOT NULL REFERENCES `partner_applications`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `doc_type` text NOT NULL,
  `file_name` text NOT NULL,
  `mime_type` text NOT NULL,
  `file_size_bytes` integer NOT NULL DEFAULT 0,
  `storage_path` text NOT NULL,
  `verification_status` text NOT NULL DEFAULT 'pending',
  `review_notes` text,
  `uploaded_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `partner_agreements` (
  `id` text PRIMARY KEY NOT NULL,
  `application_id` text NOT NULL REFERENCES `partner_applications`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `partnership_tier` text NOT NULL,
  `agreement_version` text NOT NULL DEFAULT '2026.1',
  `accepted_ip_hash` text,
  `accepted_user_agent` text,
  `signature_text` text NOT NULL,
  `accepted_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `partner_payments` (
  `id` text PRIMARY KEY NOT NULL,
  `payment_number` text NOT NULL UNIQUE,
  `application_id` text NOT NULL REFERENCES `partner_applications`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `partnership_tier` text NOT NULL,
  `amount` integer NOT NULL DEFAULT 50000,
  `currency` text NOT NULL DEFAULT 'IDR',
  `payment_method` text NOT NULL DEFAULT 'bank_transfer',
  `payment_channel` text NOT NULL DEFAULT 'manual_transfer',
  `payment_status` text NOT NULL DEFAULT 'UNPAID',
  `gateway_reference` text,
  `proof_image_url` text,
  `proof_notes` text,
  `verified_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
  `verified_at` text,
  `paid_at` text,
  `expires_at` text,
  `rejection_reason` text,
  `created_at` text NOT NULL DEFAULT (datetime('now')),
  `updated_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `affiliate_profiles` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL UNIQUE REFERENCES `users`(`id`) ON DELETE CASCADE,
  `partner_tier_membership_id` text REFERENCES `partner_tier_memberships`(`id`) ON DELETE SET NULL,
  `affiliate_code` text NOT NULL UNIQUE,
  `activation_status` text NOT NULL DEFAULT 'ACTIVE',
  `total_clicks` integer NOT NULL DEFAULT 0,
  `total_orders` integer NOT NULL DEFAULT 0,
  `total_attributed_sales` integer NOT NULL DEFAULT 0,
  `total_commission_earned` integer NOT NULL DEFAULT 0,
  `total_commission_paid` integer NOT NULL DEFAULT 0,
  `bank_name` text,
  `bank_account_number` text,
  `bank_account_holder` text,
  `activated_at` text,
  `created_at` text NOT NULL DEFAULT (datetime('now')),
  `updated_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `affiliate_links` (
  `id` text PRIMARY KEY NOT NULL,
  `affiliate_profile_id` text NOT NULL REFERENCES `affiliate_profiles`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `product_id` text REFERENCES `products`(`id`) ON DELETE SET NULL,
  `link_code` text NOT NULL UNIQUE,
  `link_type` text NOT NULL DEFAULT 'storefront',
  `title` text NOT NULL,
  `target_path` text NOT NULL,
  `clicks_count` integer NOT NULL DEFAULT 0,
  `orders_count` integer NOT NULL DEFAULT 0,
  `attributed_sales_amount` integer NOT NULL DEFAULT 0,
  `is_active` integer NOT NULL DEFAULT 1,
  `created_at` text NOT NULL DEFAULT (datetime('now')),
  `updated_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `affiliate_click_events` (
  `id` text PRIMARY KEY NOT NULL,
  `affiliate_link_id` text NOT NULL REFERENCES `affiliate_links`(`id`) ON DELETE CASCADE,
  `affiliate_profile_id` text NOT NULL REFERENCES `affiliate_profiles`(`id`) ON DELETE CASCADE,
  `link_code` text NOT NULL,
  `ip_hash` text,
  `user_agent` text,
  `referer_url` text,
  `session_fingerprint` text,
  `created_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `affiliate_payout_requests` (
  `id` text PRIMARY KEY NOT NULL,
  `payout_number` text NOT NULL UNIQUE,
  `affiliate_profile_id` text NOT NULL REFERENCES `affiliate_profiles`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `requested_amount` integer NOT NULL,
  `currency` text NOT NULL DEFAULT 'IDR',
  `bank_name` text NOT NULL,
  `bank_account_number` text NOT NULL,
  `bank_account_holder` text NOT NULL,
  `status` text NOT NULL DEFAULT 'requested',
  `notes` text,
  `processed_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
  `processed_at` text,
  `payment_reference` text,
  `created_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `supplier_product_proposals` (
  `id` text PRIMARY KEY NOT NULL,
  `proposal_number` text NOT NULL UNIQUE,
  `supplier_id` text NOT NULL REFERENCES `suppliers`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `organization_id` text REFERENCES `organizations`(`id`) ON DELETE SET NULL,
  `category_id` text REFERENCES `product_categories`(`id`) ON DELETE SET NULL,
  `product_name` text NOT NULL,
  `proposed_sku` text,
  `unit_label` text NOT NULL,
  `natural_ingredients` text NOT NULL,
  `halal_reference` text,
  `origin_info` text,
  `proposed_hpp_amount` integer NOT NULL,
  `proposed_retail_price_amount` integer NOT NULL,
  `description` text NOT NULL,
  `image_url` text,
  `documents_json` text,
  `status` text NOT NULL DEFAULT 'pending_review',
  `published_product_id` text REFERENCES `products`(`id`) ON DELETE SET NULL,
  `review_notes` text,
  `reviewed_by_user_id` text REFERENCES `users`(`id`) ON DELETE SET NULL,
  `reviewed_at` text,
  `created_at` text NOT NULL DEFAULT (datetime('now')),
  `updated_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `partner_applications_number_uniq` ON `partner_applications` (`application_number`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `partner_applications_unified_idx` ON `partner_applications` (`user_id`, `partnership_tier`, `application_status`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `organizations_owner_idx` ON `organizations` (`owner_user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `org_members_unique` ON `organization_members` (`organization_id`, `user_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `partner_tier_memberships_user_tier_uniq` ON `partner_tier_memberships` (`user_id`, `partner_tier`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `partner_tier_memberships_status_idx` ON `partner_tier_memberships` (`partner_tier`, `activation_status`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `partner_app_docs_app_idx` ON `partner_application_documents` (`application_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `partner_agreements_app_idx` ON `partner_agreements` (`application_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `partner_payments_app_idx` ON `partner_payments` (`application_id`, `payment_status`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `partner_payments_user_idx` ON `partner_payments` (`user_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `affiliate_profiles_code_idx` ON `affiliate_profiles` (`affiliate_code`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `affiliate_links_profile_idx` ON `affiliate_links` (`affiliate_profile_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `affiliate_links_code_idx` ON `affiliate_links` (`link_code`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `affiliate_clicks_profile_idx` ON `affiliate_click_events` (`affiliate_profile_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `affiliate_payouts_profile_idx` ON `affiliate_payout_requests` (`affiliate_profile_id`, `status`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `supplier_proposals_supplier_idx` ON `supplier_product_proposals` (`supplier_id`, `status`);
