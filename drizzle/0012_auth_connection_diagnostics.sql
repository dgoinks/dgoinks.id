CREATE TABLE `auth_connection_diagnostics` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text DEFAULT 'auth_flow' NOT NULL,
	`status` text NOT NULL,
	`error_category` text DEFAULT 'none' NOT NULL,
	`error_code` text,
	`diagnostic_message` text NOT NULL,
	`latency_ms` integer,
	`url_scheme` text,
	`table_count` integer DEFAULT 0 NOT NULL,
	`missing_tables_json` text,
	`runtime_env` text DEFAULT 'node' NOT NULL,
	`client_ip` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `auth_conn_diag_created_idx` ON `auth_connection_diagnostics` (`created_at`);
--> statement-breakpoint
CREATE INDEX `auth_conn_diag_status_idx` ON `auth_connection_diagnostics` (`status`, `error_category`);
