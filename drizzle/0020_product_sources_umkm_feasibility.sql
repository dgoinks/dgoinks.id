ALTER TABLE suppliers ADD COLUMN partner_kind TEXT NOT NULL DEFAULT 'pemasok';
--> statement-breakpoint
ALTER TABLE suppliers ADD COLUMN bank_account_info TEXT;
--> statement-breakpoint
ALTER TABLE products ADD COLUMN source_type TEXT NOT NULL DEFAULT 'SELF_PRODUCED';
--> statement-breakpoint
ALTER TABLE products ADD COLUMN supplier_id TEXT REFERENCES suppliers(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE products ADD COLUMN supplier_or_umkm_name TEXT;
--> statement-breakpoint
ALTER TABLE products ADD COLUMN hpp_completeness_status TEXT NOT NULL DEFAULT 'BELUM_DIISI';
--> statement-breakpoint
ALTER TABLE products ADD COLUMN pricing_eligibility_status TEXT NOT NULL DEFAULT 'TIDAK_LAYAK';
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN source_type TEXT NOT NULL DEFAULT 'SELF_PRODUCED';
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN hpp_completeness_status TEXT NOT NULL DEFAULT 'VERIFIED';
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN supplier_id TEXT REFERENCES suppliers(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN supplier_or_umkm_name TEXT;
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN purchase_unit_label TEXT;
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN units_per_purchase_pack INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN purchase_price_per_unit INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN purchase_qty INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN purchase_discount_amount INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN freight_cost INTEGER;
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN repackaging_cost INTEGER;
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN handling_cost INTEGER;
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN other_direct_cost INTEGER;
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN purchase_date TEXT;
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN proof_url TEXT;
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN agreement_notes TEXT;
--> statement-breakpoint
ALTER TABLE product_hpp_profiles ADD COLUMN unknown_cost_fields_json TEXT;
