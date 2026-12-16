ALTER TABLE users ADD COLUMN phone_verified INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE users ADD COLUMN accepted_privacy_at TEXT;
--> statement-breakpoint
ALTER TABLE user_profiles ADD COLUMN street_address TEXT;
--> statement-breakpoint
ALTER TABLE user_profiles ADD COLUMN district TEXT;
--> statement-breakpoint
ALTER TABLE user_profiles ADD COLUMN postal_code TEXT;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `account_verifications` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE CASCADE,
  `channel` text NOT NULL,
  `target_value` text NOT NULL,
  `token_digest` text,
  `status` text NOT NULL DEFAULT 'pending_provider_configuration',
  `provider_configured` integer NOT NULL DEFAULT 0,
  `expires_at` text,
  `verified_at` text,
  `created_at` text NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `account_verifs_user_channel_idx` ON `account_verifications` (`user_id`, `channel`, `status`);
