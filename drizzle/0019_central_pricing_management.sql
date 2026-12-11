ALTER TABLE products ADD COLUMN barcode TEXT;
--> statement-breakpoint
ALTER TABLE products ADD COLUMN sales_start_date TEXT;
--> statement-breakpoint
ALTER TABLE products ADD COLUMN shelf_life_info TEXT;
--> statement-breakpoint
ALTER TABLE product_prices ADD COLUMN region_code TEXT;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN promo_code TEXT;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN promo_id TEXT;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN promo_burden_bearer TEXT;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN company_discount_amount INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN hub_discount_amount INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE orders ADD COLUMN bundle_id TEXT;
--> statement-breakpoint
ALTER TABLE order_items ADD COLUMN retail_price_snapshot INTEGER;
--> statement-breakpoint
ALTER TABLE order_items ADD COLUMN hpp_snapshot INTEGER;
--> statement-breakpoint
ALTER TABLE order_items ADD COLUMN promo_discount_share INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE hub_pos_transactions ADD COLUMN promo_id TEXT;
--> statement-breakpoint
ALTER TABLE hub_pos_transactions ADD COLUMN promo_burden_bearer TEXT;
--> statement-breakpoint
ALTER TABLE hub_pos_transactions ADD COLUMN company_discount_amount INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE hub_pos_transactions ADD COLUMN hub_discount_amount INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE hub_pos_transactions ADD COLUMN bundle_id TEXT;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS product_hpp_profiles (
  id TEXT PRIMARY KEY NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id TEXT REFERENCES product_variants(id) ON DELETE CASCADE,
  variant_key TEXT NOT NULL DEFAULT '__BASE__',
  raw_material_main_cost INTEGER NOT NULL DEFAULT 0,
  raw_material_aux_cost INTEGER NOT NULL DEFAULT 0,
  packaging_primary_cost INTEGER NOT NULL DEFAULT 0,
  packaging_secondary_label_cost INTEGER NOT NULL DEFAULT 0,
  direct_labor_cost INTEGER NOT NULL DEFAULT 0,
  production_utilities_cost INTEGER NOT NULL DEFAULT 0,
  equipment_depreciation_cost INTEGER NOT NULL DEFAULT 0,
  quality_control_cost INTEGER NOT NULL DEFAULT 0,
  production_waste_cost INTEGER NOT NULL DEFAULT 0,
  other_production_cost INTEGER NOT NULL DEFAULT 0,
  batch_output_units INTEGER NOT NULL DEFAULT 1,
  sellable_units INTEGER NOT NULL DEFAULT 1,
  total_production_cost INTEGER NOT NULL DEFAULT 0,
  unit_hpp_amount INTEGER NOT NULL DEFAULT 0,
  company_ops_cost_per_unit INTEGER NOT NULL DEFAULT 0,
  hub_distribution_cost_per_unit INTEGER NOT NULL DEFAULT 0,
  tax_and_transaction_fee_per_unit INTEGER NOT NULL DEFAULT 0,
  effective_from TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  verified_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS product_hpp_prod_status_idx ON product_hpp_profiles(product_id, variant_key, status);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS product_price_schedules (
  id TEXT PRIMARY KEY NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id TEXT REFERENCES product_variants(id) ON DELETE CASCADE,
  variant_key TEXT NOT NULL DEFAULT '__BASE__',
  price_type TEXT NOT NULL,
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'IDR',
  min_qty INTEGER NOT NULL DEFAULT 1,
  region_code TEXT,
  valid_from TEXT NOT NULL,
  valid_until TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  proposal_id TEXT,
  approved_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS product_price_sched_lookup_idx ON product_price_schedules(product_id, price_type, is_active, valid_from);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS pricing_promotions (
  id TEXT PRIMARY KEY NOT NULL,
  code TEXT UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  promo_type TEXT NOT NULL DEFAULT 'percentage',
  discount_value INTEGER NOT NULL,
  max_discount_amount INTEGER,
  min_purchase_amount INTEGER NOT NULL DEFAULT 0,
  scope_type TEXT NOT NULL DEFAULT 'all',
  target_category_id TEXT REFERENCES product_categories(id) ON DELETE SET NULL,
  target_product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  channel_scope TEXT NOT NULL DEFAULT 'all',
  starts_at TEXT,
  ends_at TEXT,
  max_quota INTEGER,
  used_quota INTEGER NOT NULL DEFAULT 0,
  per_user_limit INTEGER,
  burden_bearer TEXT NOT NULL DEFAULT 'company',
  affiliate_commission_rule TEXT NOT NULL DEFAULT 'after_promo_net',
  status TEXT NOT NULL DEFAULT 'draft',
  allow_below_min_margin_override INTEGER NOT NULL DEFAULT 0,
  override_reason TEXT,
  simulated_worst_contribution INTEGER,
  created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pricing_promos_status_idx ON pricing_promotions(status, channel_scope);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS pricing_promotion_usages (
  id TEXT PRIMARY KEY NOT NULL,
  promotion_id TEXT NOT NULL REFERENCES pricing_promotions(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  customer_key TEXT,
  discount_amount INTEGER NOT NULL DEFAULT 0,
  company_borne_discount INTEGER NOT NULL DEFAULT 0,
  hub_borne_discount INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pricing_promo_usage_idx ON pricing_promotion_usages(promotion_id, user_id);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS pricing_promo_order_uidx ON pricing_promotion_usages(promotion_id, order_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS pricing_bundles (
  id TEXT PRIMARY KEY NOT NULL,
  bundle_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  channel_scope TEXT NOT NULL DEFAULT 'all',
  normal_total_retail_price INTEGER NOT NULL DEFAULT 0,
  bundle_retail_price INTEGER NOT NULL DEFAULT 0,
  bundle_hub_price INTEGER NOT NULL DEFAULT 0,
  bundle_hpp_total INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT,
  ends_at TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pricing_bundles_status_idx ON pricing_bundles(status);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS pricing_bundle_items (
  id TEXT PRIMARY KEY NOT NULL,
  bundle_id TEXT NOT NULL REFERENCES pricing_bundles(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id TEXT REFERENCES product_variants(id) ON DELETE SET NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_retail_snapshot INTEGER NOT NULL DEFAULT 0,
  unit_hpp_snapshot INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pricing_bundle_items_bundle_idx ON pricing_bundle_items(bundle_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS pricing_change_proposals (
  id TEXT PRIMARY KEY NOT NULL,
  proposal_number TEXT NOT NULL UNIQUE,
  proposal_type TEXT NOT NULL,
  product_id TEXT REFERENCES products(id) ON DELETE CASCADE,
  variant_id TEXT REFERENCES product_variants(id) ON DELETE SET NULL,
  variant_key TEXT NOT NULL DEFAULT '__BASE__',
  target_price_type TEXT,
  region_code TEXT,
  old_amount INTEGER,
  proposed_amount INTEGER NOT NULL,
  old_value_json TEXT,
  new_value_json TEXT NOT NULL,
  simulation_snapshot_json TEXT,
  effective_from TEXT NOT NULL,
  effective_until TEXT,
  change_reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING_FINANCE_REVIEW',
  proposed_by_user_id TEXT NOT NULL REFERENCES users(id),
  proposed_by_role TEXT NOT NULL,
  finance_reviewed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  finance_reviewed_at TEXT,
  finance_notes TEXT,
  approved_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT,
  rejected_reason TEXT,
  applied_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pricing_proposals_status_idx ON pricing_change_proposals(status, created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pricing_proposals_prod_idx ON pricing_change_proposals(product_id, status);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS pricing_change_logs (
  id TEXT PRIMARY KEY NOT NULL,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  variant_id TEXT REFERENCES product_variants(id) ON DELETE SET NULL,
  change_category TEXT NOT NULL,
  previous_amount INTEGER,
  new_amount INTEGER,
  previous_json TEXT,
  new_json TEXT,
  effective_from TEXT,
  change_reason TEXT NOT NULL,
  proposal_id TEXT,
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_email TEXT,
  actor_role TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pricing_logs_prod_idx ON pricing_change_logs(product_id, created_at);
