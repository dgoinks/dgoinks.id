CREATE TABLE `activity_logs` (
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
CREATE INDEX `activity_logs_created_idx` ON `activity_logs` (`created_at`);--> statement-breakpoint
CREATE INDEX `activity_logs_user_idx` ON `activity_logs` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `activity_logs_type_idx` ON `activity_logs` (`activity_type`);--> statement-breakpoint
CREATE TABLE `administrative_notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`category` text NOT NULL,
	`title` text NOT NULL,
	`message` text NOT NULL,
	`severity` text DEFAULT 'info' NOT NULL,
	`target_entity` text,
	`target_id` text,
	`created_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `admin_notifications_created_idx` ON `administrative_notifications` (`created_at`);--> statement-breakpoint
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
CREATE INDEX `auth_conn_diag_created_idx` ON `auth_connection_diagnostics` (`created_at`);--> statement-breakpoint
CREATE INDEX `auth_conn_diag_status_idx` ON `auth_connection_diagnostics` (`status`,`error_category`);--> statement-breakpoint
CREATE TABLE `commission_policies` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL,
	`policy_status` text DEFAULT 'disabled_pending_approval' NOT NULL,
	`mlm_prohibited` integer DEFAULT true NOT NULL,
	`applicable_partner_tier` text DEFAULT 'all' NOT NULL,
	`applicable_transaction_type` text DEFAULT 'all_verified_sales' NOT NULL,
	`calculation_basis` text DEFAULT 'subtotal_excluding_shipping' NOT NULL,
	`commission_type` text DEFAULT 'percentage' NOT NULL,
	`commission_rate_bps` integer,
	`fixed_amount` integer,
	`min_order_amount` integer DEFAULT 0 NOT NULL,
	`max_limit_amount` integer,
	`effective_start_at` text,
	`effective_end_at` text,
	`active_version` integer DEFAULT 1 NOT NULL,
	`rules_json` text,
	`created_by_user_id` text,
	`approved_by_user_id` text,
	`approved_at` text,
	`updated_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `commission_policies_code_unique` ON `commission_policies` (`code`);--> statement-breakpoint
CREATE TABLE `commission_policy_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`policy_id` text NOT NULL,
	`version_number` integer NOT NULL,
	`snapshot_json` text NOT NULL,
	`change_summary` text,
	`created_by_user_id` text,
	`approved_by_user_id` text,
	`approved_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`policy_id`) REFERENCES `commission_policies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `commission_policy_versions_uidx` ON `commission_policy_versions` (`policy_id`,`version_number`);--> statement-breakpoint
CREATE TABLE `commission_records` (
	`id` text PRIMARY KEY NOT NULL,
	`commission_number` text NOT NULL,
	`partner_id` text NOT NULL,
	`partner_user_id` text NOT NULL,
	`partner_tier` text NOT NULL,
	`source_order_id` text NOT NULL,
	`source_order_number` text NOT NULL,
	`source_payment_id` text,
	`policy_id` text NOT NULL,
	`policy_version_id` text,
	`referral_relationship_id` text,
	`commission_type` text NOT NULL,
	`calculation_basis` text NOT NULL,
	`eligible_base_amount` integer NOT NULL,
	`rate_bps_applied` integer,
	`fixed_amount_applied` integer,
	`commission_amount` integer NOT NULL,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`idempotency_key` text NOT NULL,
	`status` text DEFAULT 'pending_review' NOT NULL,
	`calculated_at` text DEFAULT (datetime('now')) NOT NULL,
	`reviewed_by_user_id` text,
	`reviewed_at` text,
	`approved_by_user_id` text,
	`approved_at` text,
	`credited_ledger_id` text,
	`decision_notes` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`partner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`policy_id`) REFERENCES `commission_policies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`referral_relationship_id`) REFERENCES `referral_relationships`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `commission_records_commission_number_unique` ON `commission_records` (`commission_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `commission_records_idempotency_key_unique` ON `commission_records` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `commission_records_partner_idx` ON `commission_records` (`partner_id`,`status`);--> statement-breakpoint
CREATE INDEX `commission_records_order_idx` ON `commission_records` (`source_order_id`);--> statement-breakpoint
CREATE TABLE `commission_status_history` (
	`id` text PRIMARY KEY NOT NULL,
	`commission_id` text NOT NULL,
	`from_status` text,
	`to_status` text NOT NULL,
	`actor_user_id` text,
	`reason` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`commission_id`) REFERENCES `commission_records`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `commission_status_history_cid_idx` ON `commission_status_history` (`commission_id`);--> statement-breakpoint
CREATE TABLE `communication_consents` (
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
CREATE INDEX `comm_consents_user_chan_idx` ON `communication_consents` (`user_id`,`channel`,`consent_type`);--> statement-breakpoint
CREATE TABLE `communication_integrations` (
	`id` text PRIMARY KEY NOT NULL,
	`provider_key` text NOT NULL,
	`provider_name` text NOT NULL,
	`is_enabled` integer DEFAULT false NOT NULL,
	`config_json` text DEFAULT '{}' NOT NULL,
	`verification_status` text DEFAULT 'NOT_CONFIGURED' NOT NULL,
	`last_health_check_at` text,
	`last_error` text,
	`updated_by_user_id` text,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `communication_integrations_provider_key_unique` ON `communication_integrations` (`provider_key`);--> statement-breakpoint
CREATE TABLE `finance_module_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`module_key` text NOT NULL,
	`display_name` text NOT NULL,
	`status` text DEFAULT 'under_development' NOT NULL,
	`settlement_mode` text DEFAULT 'disabled_pending_policy' NOT NULL,
	`notes` text,
	`updated_by_user_id` text,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `finance_module_settings_module_key_unique` ON `finance_module_settings` (`module_key`);--> statement-breakpoint
CREATE TABLE `financial_audit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_user_id` text,
	`actor_role` text,
	`event_type` text NOT NULL,
	`action` text NOT NULL,
	`target_table` text NOT NULL,
	`target_id` text,
	`amount` integer,
	`currency` text,
	`details_json` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `financial_audit_logs_created_idx` ON `financial_audit_logs` (`created_at`);--> statement-breakpoint
CREATE TABLE `financial_reconciliation` (
	`id` text PRIMARY KEY NOT NULL,
	`reconciliation_number` text NOT NULL,
	`period_label` text NOT NULL,
	`partner_id` text,
	`total_verified_sales` integer DEFAULT 0 NOT NULL,
	`total_eligible_commissions` integer DEFAULT 0 NOT NULL,
	`total_wallet_credits` integer DEFAULT 0 NOT NULL,
	`total_wallet_debits` integer DEFAULT 0 NOT NULL,
	`total_settlement_reserved` integer DEFAULT 0 NOT NULL,
	`total_settlement_paid` integer DEFAULT 0 NOT NULL,
	`ledger_sum_available` integer DEFAULT 0 NOT NULL,
	`wallet_reported_available` integer DEFAULT 0 NOT NULL,
	`variance_amount` integer DEFAULT 0 NOT NULL,
	`mismatch_count` integer DEFAULT 0 NOT NULL,
	`mismatch_details_json` text,
	`status` text DEFAULT 'matched' NOT NULL,
	`reconciled_by_user_id` text,
	`notes` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `financial_reconciliation_reconciliation_number_unique` ON `financial_reconciliation` (`reconciliation_number`);--> statement-breakpoint
CREATE TABLE `hub_goods_receipt_items` (
	`id` text PRIMARY KEY NOT NULL,
	`goods_receipt_id` text NOT NULL,
	`procurement_item_id` text,
	`product_id` text NOT NULL,
	`variant_id` text,
	`variant_key` text DEFAULT '__BASE__' NOT NULL,
	`product_name_snapshot` text NOT NULL,
	`quantity_expected` integer NOT NULL,
	`quantity_received_good` integer NOT NULL,
	`quantity_damaged` integer DEFAULT 0 NOT NULL,
	`discrepancy_qty` integer DEFAULT 0 NOT NULL,
	`condition_notes` text,
	FOREIGN KEY (`goods_receipt_id`) REFERENCES `hub_goods_receipts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`procurement_item_id`) REFERENCES `hub_procurement_items`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `hub_grn_items_grn_idx` ON `hub_goods_receipt_items` (`goods_receipt_id`);--> statement-breakpoint
CREATE TABLE `hub_goods_receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`receipt_number` text NOT NULL,
	`idempotency_key` text,
	`hub_partner_id` text NOT NULL,
	`hub_warehouse_id` text NOT NULL,
	`procurement_order_id` text,
	`stock_transfer_id` text,
	`source_label` text NOT NULL,
	`status` text DEFAULT 'confirmed' NOT NULL,
	`has_discrepancy` integer DEFAULT false NOT NULL,
	`discrepancy_status` text DEFAULT 'none' NOT NULL,
	`resolution_notes` text,
	`received_by_user_id` text,
	`notes` text,
	`received_at` text DEFAULT (datetime('now')) NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`hub_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`hub_warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`procurement_order_id`) REFERENCES `hub_procurement_orders`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`stock_transfer_id`) REFERENCES `stock_transfers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`received_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hub_goods_receipts_receipt_number_unique` ON `hub_goods_receipts` (`receipt_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `hub_goods_receipts_idempotency_key_unique` ON `hub_goods_receipts` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `hub_grn_hub_idx` ON `hub_goods_receipts` (`hub_partner_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `hub_operational_costs` (
	`id` text PRIMARY KEY NOT NULL,
	`hub_partner_id` text NOT NULL,
	`cost_category` text DEFAULT 'logistics' NOT NULL,
	`description` text NOT NULL,
	`amount` integer NOT NULL,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`incurred_date` text NOT NULL,
	`reference_number` text,
	`recorded_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`hub_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `hub_op_costs_hub_date_idx` ON `hub_operational_costs` (`hub_partner_id`,`incurred_date`);--> statement-breakpoint
CREATE TABLE `hub_pickup_records` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`hub_partner_id` text NOT NULL,
	`warehouse_id` text NOT NULL,
	`pickup_code` text NOT NULL,
	`qr_payload` text NOT NULL,
	`status` text DEFAULT 'ALLOCATED' NOT NULL,
	`ready_at` text,
	`picked_up_at` text,
	`handed_over_by_user_id` text,
	`recipient_verification_note` text,
	`proof_image_url` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`hub_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`handed_over_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hub_pickup_records_order_id_unique` ON `hub_pickup_records` (`order_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `hub_pickup_records_pickup_code_unique` ON `hub_pickup_records` (`pickup_code`);--> statement-breakpoint
CREATE INDEX `hub_pickup_hub_status_idx` ON `hub_pickup_records` (`hub_partner_id`,`status`);--> statement-breakpoint
CREATE INDEX `hub_pickup_code_idx` ON `hub_pickup_records` (`pickup_code`);--> statement-breakpoint
CREATE TABLE `hub_pos_items` (
	`id` text PRIMARY KEY NOT NULL,
	`pos_transaction_id` text NOT NULL,
	`product_id` text NOT NULL,
	`variant_id` text,
	`variant_key` text DEFAULT '__BASE__' NOT NULL,
	`sku_snapshot` text,
	`product_name_snapshot` text NOT NULL,
	`variant_name_snapshot` text,
	`unit_price_snapshot` integer NOT NULL,
	`quantity` integer NOT NULL,
	`line_total_amount` integer NOT NULL,
	FOREIGN KEY (`pos_transaction_id`) REFERENCES `hub_pos_transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `hub_pos_items_tx_idx` ON `hub_pos_items` (`pos_transaction_id`);--> statement-breakpoint
CREATE TABLE `hub_pos_transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`receipt_number` text NOT NULL,
	`order_id` text NOT NULL,
	`hub_partner_id` text NOT NULL,
	`warehouse_id` text NOT NULL,
	`cashier_user_id` text NOT NULL,
	`buyer_type` text NOT NULL,
	`fulfillment_kind` text DEFAULT 'direct_sale' NOT NULL,
	`buyer_user_id` text,
	`buyer_member_id_snapshot` text,
	`buyer_name` text NOT NULL,
	`buyer_phone` text,
	`buyer_partner_id` text,
	`payment_method` text DEFAULT 'qris_manual' NOT NULL,
	`payment_status` text DEFAULT 'PAID' NOT NULL,
	`cash_received_by_user_id` text,
	`cash_amount_received` integer,
	`change_amount` integer DEFAULT 0 NOT NULL,
	`authorized_promo_code` text,
	`subtotal_amount` integer DEFAULT 0 NOT NULL,
	`discount_amount` integer DEFAULT 0 NOT NULL,
	`total_amount` integer DEFAULT 0 NOT NULL,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`status` text DEFAULT 'completed' NOT NULL,
	`notes` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`hub_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cashier_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`buyer_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`buyer_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`cash_received_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hub_pos_transactions_receipt_number_unique` ON `hub_pos_transactions` (`receipt_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `hub_pos_transactions_order_id_unique` ON `hub_pos_transactions` (`order_id`);--> statement-breakpoint
CREATE INDEX `hub_pos_hub_created_idx` ON `hub_pos_transactions` (`hub_partner_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `hub_pos_buyer_type_idx` ON `hub_pos_transactions` (`hub_partner_id`,`buyer_type`);--> statement-breakpoint
CREATE TABLE `hub_procurement_items` (
	`id` text PRIMARY KEY NOT NULL,
	`procurement_order_id` text NOT NULL,
	`product_id` text NOT NULL,
	`variant_id` text,
	`variant_key` text DEFAULT '__BASE__' NOT NULL,
	`product_name_snapshot` text NOT NULL,
	`variant_name_snapshot` text,
	`sku_snapshot` text,
	`unit_price_snapshot` integer NOT NULL,
	`quantity_ordered` integer NOT NULL,
	`quantity_received` integer DEFAULT 0 NOT NULL,
	`line_total_amount` integer NOT NULL,
	FOREIGN KEY (`procurement_order_id`) REFERENCES `hub_procurement_orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `hub_proc_items_po_idx` ON `hub_procurement_items` (`procurement_order_id`);--> statement-breakpoint
CREATE TABLE `hub_procurement_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`po_number` text NOT NULL,
	`hub_partner_id` text NOT NULL,
	`hub_user_id` text NOT NULL,
	`hub_warehouse_id` text NOT NULL,
	`source_type` text DEFAULT 'hq' NOT NULL,
	`source_warehouse_id` text,
	`source_partner_id` text,
	`source_supplier_id` text,
	`source_label_snapshot` text NOT NULL,
	`status` text DEFAULT 'submitted' NOT NULL,
	`admin_approval_required` integer DEFAULT true NOT NULL,
	`approved_by_user_id` text,
	`approved_at` text,
	`payment_method` text DEFAULT 'bank_transfer' NOT NULL,
	`payment_terms` text DEFAULT 'prepaid' NOT NULL,
	`payment_status` text DEFAULT 'UNPAID' NOT NULL,
	`payment_reference` text,
	`paid_at` text,
	`courier_name` text,
	`tracking_number` text,
	`dispatched_at` text,
	`subtotal_amount` integer DEFAULT 0 NOT NULL,
	`shipping_cost_amount` integer DEFAULT 0 NOT NULL,
	`total_amount` integer DEFAULT 0 NOT NULL,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`notes` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`hub_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`hub_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`hub_warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`source_warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`source_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`source_supplier_id`) REFERENCES `suppliers`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`approved_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hub_procurement_orders_po_number_unique` ON `hub_procurement_orders` (`po_number`);--> statement-breakpoint
CREATE INDEX `hub_proc_orders_hub_idx` ON `hub_procurement_orders` (`hub_partner_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `hub_proc_orders_status_idx` ON `hub_procurement_orders` (`status`,`payment_status`);--> statement-breakpoint
CREATE TABLE `hub_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`partner_profile_id` text NOT NULL,
	`user_id` text NOT NULL,
	`operational_status` text DEFAULT 'APPROVED' NOT NULL,
	`service_area` text,
	`street_address` text,
	`district` text,
	`postal_code` text,
	`operational_phone` text,
	`storage_capacity_note` text,
	`documents_json` text,
	`operating_hours_json` text,
	`pickup_enabled` integer DEFAULT true NOT NULL,
	`dropship_enabled` integer DEFAULT true NOT NULL,
	`pos_enabled` integer DEFAULT true NOT NULL,
	`reseller_stock_sale_enabled` integer DEFAULT true NOT NULL,
	`cash_payment_enabled` integer DEFAULT false NOT NULL,
	`training_center_enabled` integer DEFAULT false NOT NULL,
	`permissions_json` text,
	`setup_completed_at` text,
	`activated_by_user_id` text,
	`activated_at` text,
	`suspended_at` text,
	`terminated_at` text,
	`status_reason` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`partner_profile_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`activated_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hub_profiles_partner_profile_id_unique` ON `hub_profiles` (`partner_profile_id`);--> statement-breakpoint
CREATE INDEX `hub_profiles_user_idx` ON `hub_profiles` (`user_id`);--> statement-breakpoint
CREATE INDEX `hub_profiles_op_status_idx` ON `hub_profiles` (`operational_status`);--> statement-breakpoint
CREATE TABLE `hub_stock_corrections` (
	`id` text PRIMARY KEY NOT NULL,
	`correction_number` text NOT NULL,
	`hub_partner_id` text NOT NULL,
	`warehouse_id` text NOT NULL,
	`opname_id` text,
	`product_id` text NOT NULL,
	`variant_id` text,
	`variant_key` text DEFAULT '__BASE__' NOT NULL,
	`delta_qty` integer NOT NULL,
	`target_bucket` text DEFAULT 'available' NOT NULL,
	`reason` text NOT NULL,
	`status` text DEFAULT 'pending_admin' NOT NULL,
	`requested_by_user_id` text,
	`reviewed_by_user_id` text,
	`review_notes` text,
	`reviewed_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`hub_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`opname_id`) REFERENCES `hub_stock_opnames`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`requested_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`reviewed_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hub_stock_corrections_correction_number_unique` ON `hub_stock_corrections` (`correction_number`);--> statement-breakpoint
CREATE INDEX `hub_corrections_partner_idx` ON `hub_stock_corrections` (`hub_partner_id`,`status`);--> statement-breakpoint
CREATE TABLE `hub_stock_extensions` (
	`id` text PRIMARY KEY NOT NULL,
	`warehouse_id` text NOT NULL,
	`product_id` text NOT NULL,
	`variant_id` text,
	`variant_key` text DEFAULT '__BASE__' NOT NULL,
	`quantity_unsellable` integer DEFAULT 0 NOT NULL,
	`min_stock_threshold` integer DEFAULT 5 NOT NULL,
	`updated_by_user_id` text,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hub_stock_ext_uidx` ON `hub_stock_extensions` (`warehouse_id`,`product_id`,`variant_key`);--> statement-breakpoint
CREATE TABLE `hub_stock_opnames` (
	`id` text PRIMARY KEY NOT NULL,
	`opname_number` text NOT NULL,
	`hub_partner_id` text NOT NULL,
	`warehouse_id` text NOT NULL,
	`product_id` text NOT NULL,
	`variant_id` text,
	`variant_key` text DEFAULT '__BASE__' NOT NULL,
	`system_available_qty` integer NOT NULL,
	`physical_counted_qty` integer NOT NULL,
	`variance_qty` integer NOT NULL,
	`notes` text,
	`status` text DEFAULT 'recorded' NOT NULL,
	`recorded_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`hub_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hub_stock_opnames_opname_number_unique` ON `hub_stock_opnames` (`opname_number`);--> statement-breakpoint
CREATE INDEX `hub_opnames_partner_idx` ON `hub_stock_opnames` (`hub_partner_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `hub_training_events` (
	`id` text PRIMARY KEY NOT NULL,
	`hub_partner_id` text NOT NULL,
	`title` text NOT NULL,
	`topic` text NOT NULL,
	`description` text,
	`trainer_name` text,
	`location_detail` text,
	`scheduled_start_at` text NOT NULL,
	`scheduled_end_at` text,
	`max_participants` integer,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`created_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`hub_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `hub_training_events_hub_idx` ON `hub_training_events` (`hub_partner_id`,`scheduled_start_at`);--> statement-breakpoint
CREATE TABLE `hub_training_registrations` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`hub_partner_id` text NOT NULL,
	`participant_user_id` text,
	`participant_member_id` text,
	`participant_name` text NOT NULL,
	`participant_phone` text,
	`attendance_status` text DEFAULT 'registered' NOT NULL,
	`notes` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `hub_training_events`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`hub_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`participant_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `hub_training_regs_event_idx` ON `hub_training_registrations` (`event_id`,`attendance_status`);--> statement-breakpoint
CREATE TABLE `media_assets` (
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
CREATE INDEX `media_assets_entity_idx` ON `media_assets` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `media_assets_owner_idx` ON `media_assets` (`owner_user_id`);--> statement-breakpoint
CREATE TABLE `notification_delivery_logs` (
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
CREATE INDEX `delivery_logs_queue_idx` ON `notification_delivery_logs` (`queue_id`);--> statement-breakpoint
CREATE INDEX `delivery_logs_created_idx` ON `notification_delivery_logs` (`created_at`);--> statement-breakpoint
CREATE TABLE `notification_preferences` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`in_app_enabled` integer DEFAULT true NOT NULL,
	`email_enabled` integer DEFAULT true NOT NULL,
	`whatsapp_enabled` integer DEFAULT false NOT NULL,
	`transactional_enabled` integer DEFAULT true NOT NULL,
	`security_enabled` integer DEFAULT true NOT NULL,
	`marketing_enabled` integer DEFAULT false NOT NULL,
	`quiet_hours_json` text,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_preferences_user_id_unique` ON `notification_preferences` (`user_id`);--> statement-breakpoint
CREATE TABLE `notification_queue` (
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
CREATE UNIQUE INDEX `notification_queue_idempotency_key_unique` ON `notification_queue` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `notification_queue_status_next_idx` ON `notification_queue` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE INDEX `notification_queue_recipient_idx` ON `notification_queue` (`recipient_user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `notification_queue_provider_msg_idx` ON `notification_queue` (`provider_message_id`);--> statement-breakpoint
CREATE TABLE `notification_recipients` (
	`id` text PRIMARY KEY NOT NULL,
	`notification_id` text NOT NULL,
	`recipient_user_id` text NOT NULL,
	`is_read` integer DEFAULT false NOT NULL,
	`read_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`notification_id`) REFERENCES `administrative_notifications`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recipient_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_recipients_unique` ON `notification_recipients` (`notification_id`,`recipient_user_id`);--> statement-breakpoint
CREATE INDEX `notification_recipients_user_read_idx` ON `notification_recipients` (`recipient_user_id`,`is_read`);--> statement-breakpoint
CREATE TABLE `notification_templates` (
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
	`is_active` integer DEFAULT true NOT NULL,
	`updated_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_templates_key_chan_uidx` ON `notification_templates` (`template_key`,`channel`);--> statement-breakpoint
CREATE TABLE `notifications` (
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
	`is_read` integer DEFAULT false NOT NULL,
	`read_at` text,
	`idempotency_key` text,
	`metadata_json` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`recipient_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_idempotency_key_unique` ON `notifications` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `notifications_recipient_created_idx` ON `notifications` (`recipient_user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `notifications_recipient_read_idx` ON `notifications` (`recipient_user_id`,`is_read`);--> statement-breakpoint
CREATE INDEX `notifications_category_idx` ON `notifications` (`category`);--> statement-breakpoint
CREATE TABLE `organization_scopes` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`scope_type` text DEFAULT 'hq' NOT NULL,
	`parent_scope_id` text,
	`description` text,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `organization_scopes_code_unique` ON `organization_scopes` (`code`);--> statement-breakpoint
CREATE TABLE `partner_wallets` (
	`id` text PRIMARY KEY NOT NULL,
	`partner_id` text NOT NULL,
	`user_id` text NOT NULL,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`available_balance` integer DEFAULT 0 NOT NULL,
	`pending_balance` integer DEFAULT 0 NOT NULL,
	`reserved_balance` integer DEFAULT 0 NOT NULL,
	`total_credited` integer DEFAULT 0 NOT NULL,
	`total_debited` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`last_ledger_entry_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `partner_wallets_partner_id_unique` ON `partner_wallets` (`partner_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `partner_wallets_user_id_unique` ON `partner_wallets` (`user_id`);--> statement-breakpoint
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
CREATE INDEX `recon_finding_history_fid_idx` ON `reconciliation_finding_history` (`finding_id`);--> statement-breakpoint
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
CREATE UNIQUE INDEX `reconciliation_findings_finding_number_unique` ON `reconciliation_findings` (`finding_number`);--> statement-breakpoint
CREATE INDEX `recon_findings_status_idx` ON `reconciliation_findings` (`inspection_status`,`discrepancy_type`);--> statement-breakpoint
CREATE INDEX `recon_findings_ref_idx` ON `reconciliation_findings` (`reference_number`);--> statement-breakpoint
CREATE TABLE `referral_relationships` (
	`id` text PRIMARY KEY NOT NULL,
	`referrer_user_id` text NOT NULL,
	`referrer_member_id` text NOT NULL,
	`referred_user_id` text NOT NULL,
	`referred_member_id` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`attribution_source` text DEFAULT 'registration' NOT NULL,
	`notes` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`referrer_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`referred_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `referral_relationships_referred_uidx` ON `referral_relationships` (`referred_user_id`);--> statement-breakpoint
CREATE INDEX `referral_relationships_referrer_idx` ON `referral_relationships` (`referrer_user_id`);--> statement-breakpoint
CREATE TABLE `reseller_customers` (
	`id` text PRIMARY KEY NOT NULL,
	`reseller_partner_id` text NOT NULL,
	`full_name` text NOT NULL,
	`phone_whatsapp` text NOT NULL,
	`email` text,
	`street_line` text NOT NULL,
	`district` text,
	`city` text NOT NULL,
	`province` text NOT NULL,
	`postal_code` text,
	`notes` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`reseller_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `reseller_customers_partner_idx` ON `reseller_customers` (`reseller_partner_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `reseller_package_items` (
	`id` text PRIMARY KEY NOT NULL,
	`package_id` text NOT NULL,
	`product_id` text NOT NULL,
	`variant_id` text,
	`variant_key` text DEFAULT '__BASE__' NOT NULL,
	`quantity` integer NOT NULL,
	`product_name_snapshot` text,
	`variant_name_snapshot` text,
	`sku_snapshot` text,
	`unit_hpp_snapshot` integer,
	`unit_retail_price_snapshot` integer,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`package_id`) REFERENCES `reseller_packages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reseller_package_items_uidx` ON `reseller_package_items` (`package_id`,`product_id`,`variant_key`);--> statement-breakpoint
CREATE INDEX `reseller_package_items_pkg_idx` ON `reseller_package_items` (`package_id`);--> statement-breakpoint
CREATE TABLE `reseller_package_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`order_number` text NOT NULL,
	`idempotency_key` text,
	`user_id` text NOT NULL,
	`member_id_snapshot` text NOT NULL,
	`application_id` text,
	`package_id` text NOT NULL,
	`source_warehouse_id` text NOT NULL,
	`target_reseller_warehouse_id` text,
	`package_name_snapshot` text NOT NULL,
	`package_code_snapshot` text NOT NULL,
	`package_terms_snapshot` text,
	`items_snapshot_json` text NOT NULL,
	`package_fee_snapshot` integer DEFAULT 0 NOT NULL,
	`product_value_snapshot` integer DEFAULT 0 NOT NULL,
	`hpp_total_snapshot` integer DEFAULT 0 NOT NULL,
	`packaging_cost_snapshot` integer DEFAULT 0 NOT NULL,
	`preparation_cost_snapshot` integer DEFAULT 0 NOT NULL,
	`payment_fee_snapshot` integer DEFAULT 0 NOT NULL,
	`shipping_cost_snapshot` integer DEFAULT 0 NOT NULL,
	`reserve_cost_snapshot` integer DEFAULT 0 NOT NULL,
	`margin_snapshot` integer DEFAULT 0 NOT NULL,
	`other_fees_snapshot` integer DEFAULT 0 NOT NULL,
	`additional_stock_snapshot` integer DEFAULT 0 NOT NULL,
	`total_amount_snapshot` integer NOT NULL,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`payment_status` text DEFAULT 'UNPAID' NOT NULL,
	`fulfillment_status` text DEFAULT 'PENDING_PAYMENT' NOT NULL,
	`shipping_address_json` text,
	`courier_name` text,
	`tracking_number` text,
	`paid_at` text,
	`dispatched_at` text,
	`received_at` text,
	`receipt_confirmed_by_user_id` text,
	`cancelled_at` text,
	`notes` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`application_id`) REFERENCES `partner_applications`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`package_id`) REFERENCES `reseller_packages`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`source_warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`target_reseller_warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`receipt_confirmed_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reseller_package_orders_order_number_unique` ON `reseller_package_orders` (`order_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `reseller_package_orders_idempotency_key_unique` ON `reseller_package_orders` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `reseller_pkg_orders_user_idx` ON `reseller_package_orders` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `reseller_pkg_orders_status_idx` ON `reseller_package_orders` (`payment_status`,`fulfillment_status`);--> statement-breakpoint
CREATE INDEX `reseller_pkg_orders_pkg_idx` ON `reseller_package_orders` (`package_id`);--> statement-breakpoint
CREATE TABLE `reseller_package_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`package_order_id` text NOT NULL,
	`user_id` text NOT NULL,
	`payment_reference` text NOT NULL,
	`external_transaction_id` text,
	`payment_method` text DEFAULT 'bank_transfer' NOT NULL,
	`provider_key` text DEFAULT 'manual_transfer' NOT NULL,
	`amount_expected` integer NOT NULL,
	`amount_paid` integer DEFAULT 0 NOT NULL,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`status` text DEFAULT 'UNPAID' NOT NULL,
	`proof_reference` text,
	`proof_image_url` text,
	`provider_payload_json` text,
	`verified_by_user_id` text,
	`verified_at` text,
	`expires_at` text,
	`notes` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`package_order_id`) REFERENCES `reseller_package_orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`verified_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reseller_package_payments_payment_reference_unique` ON `reseller_package_payments` (`payment_reference`);--> statement-breakpoint
CREATE UNIQUE INDEX `reseller_package_payments_external_transaction_id_unique` ON `reseller_package_payments` (`external_transaction_id`);--> statement-breakpoint
CREATE INDEX `reseller_pkg_payments_order_idx` ON `reseller_package_payments` (`package_order_id`);--> statement-breakpoint
CREATE INDEX `reseller_pkg_payments_status_idx` ON `reseller_package_payments` (`status`);--> statement-breakpoint
CREATE TABLE `reseller_package_stock_reservations` (
	`id` text PRIMARY KEY NOT NULL,
	`package_order_id` text NOT NULL,
	`warehouse_id` text NOT NULL,
	`product_id` text NOT NULL,
	`variant_id` text,
	`variant_key` text DEFAULT '__BASE__' NOT NULL,
	`quantity_reserved` integer NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`package_order_id`) REFERENCES `reseller_package_orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `reseller_pkg_res_order_idx` ON `reseller_package_stock_reservations` (`package_order_id`);--> statement-breakpoint
CREATE INDEX `reseller_pkg_res_wh_idx` ON `reseller_package_stock_reservations` (`warehouse_id`,`status`);--> statement-breakpoint
CREATE TABLE `reseller_packages` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`image_url` text,
	`is_active` integer DEFAULT false NOT NULL,
	`is_published` integer DEFAULT false NOT NULL,
	`is_mandatory` integer DEFAULT true NOT NULL,
	`max_purchases_per_user` integer DEFAULT 1 NOT NULL,
	`shipping_rule` text DEFAULT 'flat_configured' NOT NULL,
	`is_renewable` integer DEFAULT false NOT NULL,
	`validity_days` integer,
	`source_warehouse_id` text,
	`hpp_total_amount` integer,
	`packaging_cost_amount` integer DEFAULT 0 NOT NULL,
	`preparation_cost_amount` integer DEFAULT 0 NOT NULL,
	`payment_fee_amount` integer DEFAULT 0 NOT NULL,
	`shipping_cost_amount` integer DEFAULT 0 NOT NULL,
	`reserve_cost_amount` integer DEFAULT 0 NOT NULL,
	`margin_amount` integer DEFAULT 0 NOT NULL,
	`package_price_amount` integer,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`benefits_text` text,
	`terms_text` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_by_user_id` text,
	`updated_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`source_warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reseller_packages_code_unique` ON `reseller_packages` (`code`);--> statement-breakpoint
CREATE INDEX `reseller_packages_active_idx` ON `reseller_packages` (`is_active`,`is_published`,`sort_order`);--> statement-breakpoint
CREATE TABLE `reseller_pricing_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`variant_id` text,
	`variant_key` text DEFAULT '__BASE__' NOT NULL,
	`company_base_price` integer,
	`reseller_special_price` integer,
	`recommended_retail_price` integer,
	`min_selling_price` integer,
	`max_selling_price` integer,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`updated_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reseller_pricing_rules_uidx` ON `reseller_pricing_rules` (`product_id`,`variant_key`);--> statement-breakpoint
CREATE TABLE `reseller_stock_order_items` (
	`id` text PRIMARY KEY NOT NULL,
	`stock_order_id` text NOT NULL,
	`product_id` text NOT NULL,
	`variant_id` text,
	`variant_key` text DEFAULT '__BASE__' NOT NULL,
	`product_name_snapshot` text NOT NULL,
	`variant_name_snapshot` text,
	`sku_snapshot` text,
	`company_base_price_snapshot` integer,
	`reseller_price_snapshot` integer NOT NULL,
	`quantity_ordered` integer NOT NULL,
	`quantity_received` integer DEFAULT 0 NOT NULL,
	`line_total_amount` integer NOT NULL,
	FOREIGN KEY (`stock_order_id`) REFERENCES `reseller_stock_orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `reseller_stock_order_items_po_idx` ON `reseller_stock_order_items` (`stock_order_id`);--> statement-breakpoint
CREATE TABLE `reseller_stock_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`po_number` text NOT NULL,
	`reseller_partner_id` text NOT NULL,
	`reseller_user_id` text NOT NULL,
	`source_warehouse_id` text NOT NULL,
	`source_partner_id` text,
	`source_tier` text DEFAULT 'hq' NOT NULL,
	`target_reseller_warehouse_id` text NOT NULL,
	`status` text DEFAULT 'pending_payment' NOT NULL,
	`payment_method` text DEFAULT 'bank_transfer' NOT NULL,
	`payment_reference` text,
	`payment_status` text DEFAULT 'unpaid' NOT NULL,
	`subtotal_amount` integer DEFAULT 0 NOT NULL,
	`shipping_cost_amount` integer DEFAULT 0 NOT NULL,
	`total_amount` integer DEFAULT 0 NOT NULL,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`courier_name` text,
	`tracking_number` text,
	`notes` text,
	`paid_at` text,
	`dispatched_at` text,
	`received_at` text,
	`confirmed_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`reseller_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reseller_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`source_partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`target_reseller_warehouse_id`) REFERENCES `warehouses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`confirmed_by_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reseller_stock_orders_po_number_unique` ON `reseller_stock_orders` (`po_number`);--> statement-breakpoint
CREATE INDEX `reseller_stock_orders_partner_idx` ON `reseller_stock_orders` (`reseller_partner_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `reseller_stock_orders_status_idx` ON `reseller_stock_orders` (`status`,`payment_status`);--> statement-breakpoint
CREATE TABLE `role_permissions` (
	`id` text PRIMARY KEY NOT NULL,
	`role_id` text NOT NULL,
	`module_key` text NOT NULL,
	`action_key` text NOT NULL,
	`data_scope` text DEFAULT 'all' NOT NULL,
	`org_scope_id` text,
	`granted_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`org_scope_id`) REFERENCES `organization_scopes`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `role_permissions_unique` ON `role_permissions` (`role_id`,`module_key`,`action_key`,`data_scope`);--> statement-breakpoint
CREATE INDEX `role_permissions_role_idx` ON `role_permissions` (`role_id`);--> statement-breakpoint
CREATE TABLE `settlement_batches` (
	`id` text PRIMARY KEY NOT NULL,
	`batch_number` text NOT NULL,
	`partner_id` text NOT NULL,
	`wallet_id` text NOT NULL,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`total_amount` integer NOT NULL,
	`payout_channel_label` text,
	`external_reference` text,
	`execution_mode` text DEFAULT 'manual_preparation_only' NOT NULL,
	`status` text DEFAULT 'DRAFT' NOT NULL,
	`created_by_user_id` text NOT NULL,
	`submitted_at` text,
	`approved_by_user_id` text,
	`approved_at` text,
	`processed_at` text,
	`paid_at` text,
	`reconciled_at` text,
	`notes` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`wallet_id`) REFERENCES `partner_wallets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `settlement_batches_batch_number_unique` ON `settlement_batches` (`batch_number`);--> statement-breakpoint
CREATE INDEX `settlement_batches_partner_idx` ON `settlement_batches` (`partner_id`,`status`);--> statement-breakpoint
CREATE TABLE `settlement_items` (
	`id` text PRIMARY KEY NOT NULL,
	`batch_id` text NOT NULL,
	`commission_id` text,
	`description` text NOT NULL,
	`amount` integer NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`batch_id`) REFERENCES `settlement_batches`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`commission_id`) REFERENCES `commission_records`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `settlement_items_batch_idx` ON `settlement_items` (`batch_id`);--> statement-breakpoint
CREATE TABLE `settlement_status_history` (
	`id` text PRIMARY KEY NOT NULL,
	`batch_id` text NOT NULL,
	`from_status` text,
	`to_status` text NOT NULL,
	`actor_user_id` text,
	`reason` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`batch_id`) REFERENCES `settlement_batches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `settlement_status_history_bid_idx` ON `settlement_status_history` (`batch_id`);--> statement-breakpoint
CREATE TABLE `system_settings` (
	`id` text PRIMARY KEY NOT NULL,
	`setting_group` text NOT NULL,
	`setting_key` text NOT NULL,
	`value_json` text NOT NULL,
	`is_sensitive` integer DEFAULT false NOT NULL,
	`updated_by_user_id` text,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `system_settings_setting_key_unique` ON `system_settings` (`setting_key`);--> statement-breakpoint
CREATE TABLE `wallet_adjustments` (
	`id` text PRIMARY KEY NOT NULL,
	`adjustment_number` text NOT NULL,
	`wallet_id` text NOT NULL,
	`partner_id` text NOT NULL,
	`adjustment_type` text NOT NULL,
	`amount` integer NOT NULL,
	`currency` text DEFAULT 'IDR' NOT NULL,
	`reason` text NOT NULL,
	`supporting_reference` text,
	`status` text DEFAULT 'pending_approval' NOT NULL,
	`requested_by_user_id` text NOT NULL,
	`approved_by_user_id` text,
	`approved_at` text,
	`decision_notes` text,
	`ledger_entry_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`wallet_id`) REFERENCES `partner_wallets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wallet_adjustments_adjustment_number_unique` ON `wallet_adjustments` (`adjustment_number`);--> statement-breakpoint
CREATE INDEX `wallet_adjustments_partner_idx` ON `wallet_adjustments` (`partner_id`,`status`);--> statement-breakpoint
CREATE TABLE `wallet_ledger` (
	`id` text PRIMARY KEY NOT NULL,
	`wallet_id` text NOT NULL,
	`partner_id` text NOT NULL,
	`entry_number` text NOT NULL,
	`transaction_type` text NOT NULL,
	`direction` text NOT NULL,
	`amount` integer NOT NULL,
	`balance_before_available` integer NOT NULL,
	`balance_after_available` integer NOT NULL,
	`balance_before_reserved` integer DEFAULT 0 NOT NULL,
	`balance_after_reserved` integer DEFAULT 0 NOT NULL,
	`reference_type` text,
	`reference_id` text,
	`idempotency_key` text NOT NULL,
	`description` text NOT NULL,
	`created_by_user_id` text,
	`approved_by_user_id` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`wallet_id`) REFERENCES `partner_wallets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`partner_id`) REFERENCES `partner_profiles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wallet_ledger_entry_number_unique` ON `wallet_ledger` (`entry_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `wallet_ledger_idempotency_key_unique` ON `wallet_ledger` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `wallet_ledger_wallet_idx` ON `wallet_ledger` (`wallet_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `webhook_events` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`external_event_id` text NOT NULL,
	`signature_verified` integer DEFAULT false NOT NULL,
	`payload_hash` text NOT NULL,
	`event_timestamp` text,
	`processing_status` text DEFAULT 'processed' NOT NULL,
	`related_message_id` text,
	`raw_summary_json` text,
	`received_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `webhook_events_prov_eid_uidx` ON `webhook_events` (`provider`,`external_event_id`);--> statement-breakpoint
CREATE TABLE `wishlist_items` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`product_id` text NOT NULL,
	`variant_id` text,
	`variant_key` text DEFAULT '__BASE__' NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`variant_id`) REFERENCES `product_variants`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wishlist_user_product_variant_uidx` ON `wishlist_items` (`user_id`,`product_id`,`variant_key`);--> statement-breakpoint
CREATE INDEX `wishlist_user_idx` ON `wishlist_items` (`user_id`);--> statement-breakpoint
ALTER TABLE `audit_logs` ADD `actor_role` text;--> statement-breakpoint
ALTER TABLE `audit_logs` ADD `event_type` text;--> statement-breakpoint
ALTER TABLE `audit_logs` ADD `org_scope_id` text;--> statement-breakpoint
CREATE INDEX `audit_logs_created_idx` ON `audit_logs` (`created_at`);--> statement-breakpoint
ALTER TABLE `inventory_movements` ADD `stock_owner_type` text;--> statement-breakpoint
ALTER TABLE `inventory_movements` ADD `stock_owner_partner_id` text;--> statement-breakpoint
ALTER TABLE `order_items` ADD `fulfillment_source_type` text;--> statement-breakpoint
ALTER TABLE `order_items` ADD `fulfillment_warehouse_id` text;--> statement-breakpoint
ALTER TABLE `order_items` ADD `fulfillment_partner_id` text;--> statement-breakpoint
ALTER TABLE `order_items` ADD `fulfillment_source_label` text;--> statement-breakpoint
ALTER TABLE `order_items` ADD `company_base_price_snapshot` integer;--> statement-breakpoint
ALTER TABLE `order_items` ADD `reseller_price_snapshot` integer;--> statement-breakpoint
ALTER TABLE `order_items` ADD `actual_selling_price_snapshot` integer;--> statement-breakpoint
ALTER TABLE `order_items` ADD `estimated_gross_profit` integer;--> statement-breakpoint
ALTER TABLE `order_items` ADD `shipping_cost_share` integer;--> statement-breakpoint
ALTER TABLE `order_items` ADD `fulfillment_status` text;--> statement-breakpoint
ALTER TABLE `order_items` ADD `courier_name` text;--> statement-breakpoint
ALTER TABLE `order_items` ADD `tracking_number` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `reseller_partner_id` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `reseller_customer_id` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `fulfillment_mode` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `estimated_gross_profit` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `source_confirmation_note` text;--> statement-breakpoint
ALTER TABLE `partner_applications` ADD `package_id` text;--> statement-breakpoint
ALTER TABLE `partner_applications` ADD `package_order_id` text;--> statement-breakpoint
ALTER TABLE `partner_applications` ADD `suspended_at` text;--> statement-breakpoint
ALTER TABLE `partner_applications` ADD `terminated_at` text;--> statement-breakpoint
ALTER TABLE `partner_applications` ADD `status_reason` text;--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `bank_name` text;--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `bank_account_number` text;--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `bank_account_holder` text;--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `active_package_id` text;--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `active_package_order_id` text;--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `package_name_snapshot` text;--> statement-breakpoint
ALTER TABLE `partner_profiles` ADD `package_expires_at` text;