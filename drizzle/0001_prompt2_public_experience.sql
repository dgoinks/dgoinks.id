CREATE TABLE `faqs` (
	`id` text PRIMARY KEY NOT NULL,
	`category` text DEFAULT 'general' NOT NULL,
	`question` text NOT NULL,
	`answer` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`is_published` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `site_contents` (
	`id` text PRIMARY KEY NOT NULL,
	`section_key` text NOT NULL,
	`title` text,
	`subtitle` text,
	`body_json` text,
	`is_published` integer DEFAULT true NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `site_contents_section_key_unique` ON `site_contents` (`section_key`);--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `is_public_listed` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `public_address` text;--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `public_contact` text;--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `operating_hours` text;--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `latitude` text;--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `longitude` text;--> statement-breakpoint
ALTER TABLE `products` ADD `nutrition_info` text;--> statement-breakpoint
ALTER TABLE `products` ADD `verified_benefits` text;--> statement-breakpoint
ALTER TABLE `products` ADD `intended_use` text;--> statement-breakpoint
ALTER TABLE `products` ADD `packaging_info` text;--> statement-breakpoint
ALTER TABLE `products` ADD `storage_instructions` text;--> statement-breakpoint
ALTER TABLE `products` ADD `origin_info` text;--> statement-breakpoint
ALTER TABLE `products` ADD `gallery_images_json` text;