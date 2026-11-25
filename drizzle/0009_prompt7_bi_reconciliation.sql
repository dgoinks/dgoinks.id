CREATE TABLE `reconciliation_findings` (
	`id` text PRIMARY KEY NOT NULL,
	`finding_number` text NOT NULL,
	`reconciliation_id` text,
	`reference_type` text NOT NULL,
	`reference_id` text,
	`reference_number` text NOT NULL,
	`discrepancy_type` text NOT NULL,
	`discrepancy_label` text NOT NULL,
	`severity` text DEFAULT 'warning' NOT NULL,
	`nominal_amount` integer,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`transaction_date` text,
	`inspection_status` text DEFAULT 'DISCREPANCY' NOT NULL,
	`data_source` text NOT NULL,
	`related_order_id` text,
	`related_payment_id` text,
	`related_commission_id` text,
	`related_wallet_id` text,
	`related_batch_id` text,
	`inspected_by_user_id` text,
	`inspected_at` text,
	`follow_up_notes` text,
	`details_json` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`reconciliation_id`) REFERENCES `financial_reconciliation`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`inspected_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reconciliation_findings_finding_number_unique` ON `reconciliation_findings` (`finding_number`);
--> statement-breakpoint
CREATE INDEX `recon_findings_status_idx` ON `reconciliation_findings` (`inspection_status`, `discrepancy_type`);
--> statement-breakpoint
CREATE INDEX `recon_findings_ref_idx` ON `reconciliation_findings` (`reference_number`);
--> statement-breakpoint
CREATE TABLE `reconciliation_finding_history` (
	`id` text PRIMARY KEY NOT NULL,
	`finding_id` text NOT NULL,
	`from_status` text,
	`to_status` text NOT NULL,
	`actor_user_id` text,
	`notes` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`finding_id`) REFERENCES `reconciliation_findings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `recon_finding_history_fid_idx` ON `reconciliation_finding_history` (`finding_id`);
--> statement-breakpoint
CREATE INDEX `orders_created_at_idx` ON `orders` (`created_at`);
--> statement-breakpoint
CREATE INDEX `orders_buyer_user_idx` ON `orders` (`buyer_user_id`);
--> statement-breakpoint
CREATE INDEX `orders_partner_fulfill_idx` ON `orders` (`fulfillment_partner_id`);
--> statement-breakpoint
CREATE INDEX `orders_status_idx` ON `orders` (`order_status`);
--> statement-breakpoint
CREATE INDEX `payments_order_status_idx` ON `payments` (`order_id`, `payment_status`);
--> statement-breakpoint
CREATE INDEX `inventory_movements_created_idx` ON `inventory_movements` (`created_at`);
--> statement-breakpoint
CREATE INDEX `inventory_movements_prod_wh_idx` ON `inventory_movements` (`product_id`, `warehouse_id`);
--> statement-breakpoint
CREATE INDEX `purchase_orders_created_idx` ON `purchase_orders` (`created_at`);
--> statement-breakpoint
CREATE INDEX `returns_order_idx` ON `returns` (`order_id`);
--> statement-breakpoint
CREATE INDEX `audit_logs_actor_created_idx` ON `audit_logs` (`actor_user_id`, `created_at`);
