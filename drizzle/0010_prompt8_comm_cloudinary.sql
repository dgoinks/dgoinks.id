CREATE TABLE IF NOT EXISTS `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`recipient_user_id` text NOT NULL,
	`category` text NOT NULL,
	`notification_type` text NOT NULL,
	`title` text NOT NULL,
	`message` text NOT NULL,
	`related_entity_type` text,
	`related_record_id` text,
	`channel` text DEFAULT 'in_app' NOT NULL,
	`priority` text DEFAULT 'normal' NOT NULL,
	`delivery_status` text DEFAULT 'DELIVERED' NOT NULL,
	`is_read` integer DEFAULT 0 NOT NULL,
	`read_at` text,
	`idempotency_key` text,
	`metadata_json` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`recipient_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `notifications_idempotency_key_unique` ON `notifications` (`idempotency_key`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notifications_recipient_created_idx` ON `notifications` (`recipient_user_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notifications_recipient_read_idx` ON `notifications` (`recipient_user_id`, `is_read`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notifications_category_idx` ON `notifications` (`category`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `notification_preferences` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`in_app_enabled` integer DEFAULT 1 NOT NULL,
	`email_enabled` integer DEFAULT 1 NOT NULL,
	`whatsapp_enabled` integer DEFAULT 0 NOT NULL,
	`transactional_enabled` integer DEFAULT 1 NOT NULL,
	`security_enabled` integer DEFAULT 1 NOT NULL,
	`marketing_enabled` integer DEFAULT 0 NOT NULL,
	`quiet_hours_json` text,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `notification_preferences_user_id_unique` ON `notification_preferences` (`user_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `notification_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`template_key` text NOT NULL,
	`channel` text NOT NULL,
	`category` text NOT NULL,
	`name` text NOT NULL,
	`subject` text,
	`body_text` text NOT NULL,
	`body_html` text,
	`provider_template_id` text,
	`provider_template_name` text,
	`language_code` text DEFAULT 'id' NOT NULL,
	`approval_status` text DEFAULT 'NOT_CONFIGURED' NOT NULL,
	`variables_json` text,
	`is_active` integer DEFAULT 1 NOT NULL,
	`updated_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `notification_templates_key_chan_uidx` ON `notification_templates` (`template_key`, `channel`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `notification_queue` (
	`id` text PRIMARY KEY NOT NULL,
	`notification_id` text,
	`recipient_user_id` text NOT NULL,
	`channel` text NOT NULL,
	`category` text NOT NULL,
	`template_key` text NOT NULL,
	`recipient_address` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`payload_json` text NOT NULL,
	`status` text DEFAULT 'QUEUED' NOT NULL,
	`attempt_count` integer DEFAULT 0 NOT NULL,
	`max_retries` integer DEFAULT 3 NOT NULL,
	`next_attempt_at` text,
	`last_attempt_at` text,
	`failure_reason` text,
	`provider_name` text,
	`provider_message_id` text,
	`delivered_at` text,
	`read_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`notification_id`) REFERENCES `notifications`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`recipient_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `notification_queue_idempotency_key_unique` ON `notification_queue` (`idempotency_key`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notification_queue_status_next_idx` ON `notification_queue` (`status`, `next_attempt_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notification_queue_recipient_idx` ON `notification_queue` (`recipient_user_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notification_queue_provider_msg_idx` ON `notification_queue` (`provider_message_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `notification_delivery_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`queue_id` text NOT NULL,
	`notification_id` text,
	`recipient_user_id` text NOT NULL,
	`channel` text NOT NULL,
	`provider` text NOT NULL,
	`attempt_number` integer DEFAULT 1 NOT NULL,
	`status` text NOT NULL,
	`provider_message_id` text,
	`http_status` integer,
	`error_message` text,
	`response_summary` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`queue_id`) REFERENCES `notification_queue`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `delivery_logs_queue_idx` ON `notification_delivery_logs` (`queue_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `delivery_logs_created_idx` ON `notification_delivery_logs` (`created_at`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `communication_consents` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`channel` text NOT NULL,
	`consent_type` text NOT NULL,
	`status` text NOT NULL,
	`source` text DEFAULT 'user_settings' NOT NULL,
	`ip_address` text,
	`notes` text,
	`recorded_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `comm_consents_user_chan_idx` ON `communication_consents` (`user_id`, `channel`, `consent_type`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `communication_integrations` (
	`id` text PRIMARY KEY NOT NULL,
	`provider_key` text NOT NULL,
	`provider_name` text NOT NULL,
	`is_enabled` integer DEFAULT 0 NOT NULL,
	`config_json` text DEFAULT '{}' NOT NULL,
	`verification_status` text DEFAULT 'NOT_CONFIGURED' NOT NULL,
	`last_health_check_at` text,
	`last_error` text,
	`updated_by_user_id` text,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `communication_integrations_provider_key_unique` ON `communication_integrations` (`provider_key`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `activity_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`actor_email` text,
	`actor_role` text,
	`activity_type` text NOT NULL,
	`category` text DEFAULT 'operations' NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text,
	`result` text DEFAULT 'success' NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`metadata_json` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `activity_logs_created_idx` ON `activity_logs` (`created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `activity_logs_user_idx` ON `activity_logs` (`user_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `activity_logs_type_idx` ON `activity_logs` (`activity_type`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `webhook_events` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`external_event_id` text NOT NULL,
	`signature_verified` integer DEFAULT 0 NOT NULL,
	`payload_hash` text NOT NULL,
	`event_timestamp` text,
	`processing_status` text DEFAULT 'processed' NOT NULL,
	`related_message_id` text,
	`raw_summary_json` text,
	`received_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `webhook_events_prov_eid_uidx` ON `webhook_events` (`provider`, `external_event_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `media_assets` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text,
	`entity_type` text DEFAULT 'general' NOT NULL,
	`entity_id` text,
	`resource_type` text DEFAULT 'image' NOT NULL,
	`storage_provider` text DEFAULT 'cloudinary' NOT NULL,
	`public_id` text,
	`secure_url` text NOT NULL,
	`original_filename` text,
	`mime_type` text,
	`bytes` integer,
	`width` integer,
	`height` integer,
	`duration_seconds` integer,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `media_assets_entity_idx` ON `media_assets` (`entity_type`, `entity_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `media_assets_owner_idx` ON `media_assets` (`owner_user_id`);
