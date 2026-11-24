ALTER TABLE `audit_logs` ADD COLUMN `event_type` text;--> statement-breakpoint
ALTER TABLE `audit_logs` ADD COLUMN `actor_role` text;--> statement-breakpoint
ALTER TABLE `audit_logs` ADD COLUMN `org_scope_id` text;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `organization_scopes` (
  `id` text PRIMARY KEY NOT NULL,
  `code` text NOT NULL,
  `name` text NOT NULL,
  `scope_type` text DEFAULT 'hq' NOT NULL,
  `parent_scope_id` text,
  `description` text,
  `status` text DEFAULT 'active' NOT NULL,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  `updated_at` text DEFAULT (datetime('now')) NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `organization_scopes_code_unique` ON `organization_scopes` (`code`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `role_permissions` (
  `id` text PRIMARY KEY NOT NULL,
  `role_id` text NOT NULL,
  `module_key` text NOT NULL,
  `action_key` text NOT NULL,
  `data_scope` text DEFAULT 'all' NOT NULL,
  `org_scope_id` text,
  `granted_by_user_id` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON DELETE cascade,
  FOREIGN KEY (`org_scope_id`) REFERENCES `organization_scopes`(`id`) ON DELETE set null
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `role_permissions_unique` ON `role_permissions` (`role_id`, `module_key`, `action_key`, `data_scope`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `role_permissions_role_idx` ON `role_permissions` (`role_id`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `administrative_notifications` (
  `id` text PRIMARY KEY NOT NULL,
  `category` text NOT NULL,
  `title` text NOT NULL,
  `message` text NOT NULL,
  `severity` text DEFAULT 'info' NOT NULL,
  `target_entity` text,
  `target_id` text,
  `created_by_user_id` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `admin_notifications_created_idx` ON `administrative_notifications` (`created_at`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `notification_recipients` (
  `id` text PRIMARY KEY NOT NULL,
  `notification_id` text NOT NULL,
  `recipient_user_id` text NOT NULL,
  `is_read` integer DEFAULT false NOT NULL,
  `read_at` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  FOREIGN KEY (`notification_id`) REFERENCES `administrative_notifications`(`id`) ON DELETE cascade,
  FOREIGN KEY (`recipient_user_id`) REFERENCES `users`(`id`) ON DELETE cascade
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `notification_recipients_unique` ON `notification_recipients` (`notification_id`, `recipient_user_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notification_recipients_user_read_idx` ON `notification_recipients` (`recipient_user_id`, `is_read`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `system_settings` (
  `id` text PRIMARY KEY NOT NULL,
  `setting_group` text NOT NULL,
  `setting_key` text NOT NULL,
  `value_json` text NOT NULL,
  `is_sensitive` integer DEFAULT false NOT NULL,
  `updated_by_user_id` text,
  `updated_at` text DEFAULT (datetime('now')) NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `system_settings_key_unique` ON `system_settings` (`setting_key`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `commission_policies` (
  `id` text PRIMARY KEY NOT NULL,
  `code` text NOT NULL,
  `name` text NOT NULL,
  `description` text NOT NULL,
  `policy_status` text DEFAULT 'disabled_pending_approval' NOT NULL,
  `mlm_prohibited` integer DEFAULT true NOT NULL,
  `rules_json` text,
  `updated_by_user_id` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  `updated_at` text DEFAULT (datetime('now')) NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `commission_policies_code_unique` ON `commission_policies` (`code`);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `finance_module_settings` (
  `id` text PRIMARY KEY NOT NULL,
  `module_key` text NOT NULL,
  `display_name` text NOT NULL,
  `status` text DEFAULT 'under_development' NOT NULL,
  `settlement_mode` text DEFAULT 'disabled_pending_policy' NOT NULL,
  `notes` text,
  `updated_by_user_id` text,
  `updated_at` text DEFAULT (datetime('now')) NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `finance_module_settings_key_unique` ON `finance_module_settings` (`module_key`);--> statement-breakpoint

CREATE INDEX IF NOT EXISTS `audit_logs_created_idx` ON `audit_logs` (`created_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `orders_created_status_idx` ON `orders` (`created_at`, `order_status`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `users_status_role_idx` ON `users` (`account_status`, `role_id`);
