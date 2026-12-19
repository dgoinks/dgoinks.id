import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

/**
 * DGOINKS Full Business Ecosystem Schema — PT AINK JAYA SEJAHTERA
 *
 * Covers:
 * - Access & Governance: roles, users, audit_logs
 * - Customer & Partner Ecosystem: customer_profiles, partner_profiles, partner_applications, addresses
 * - Product & Supply Chain: product_categories, products, inventory_stocks
 * - Transactions (Stage 2+): orders, order_items, payments
 * - Communications & CMS Preparation: contact_inquiries, site_contents, faqs
 */

export const roles = sqliteTable('roles', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  displayName: text('display_name').notNull(),
  description: text('description').notNull(),
  requiresAdminApproval: integer('requires_admin_approval', { mode: 'boolean' })
    .notNull()
    .default(false),
  isPublicRegistrable: integer('is_public_registrable', { mode: 'boolean' })
    .notNull()
    .default(false),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    memberId: text('member_id'),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    phoneWhatsapp: text('phone_whatsapp'),
    passwordHash: text('password_hash'),
    roleId: text('role_id')
      .notNull()
      .references(() => roles.id),
    referredByMemberId: text('referred_by_member_id'),
    emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
    phoneVerified: integer('phone_verified', { mode: 'boolean' }).notNull().default(false),
    acceptedTermsAt: text('accepted_terms_at'),
    acceptedPrivacyAt: text('accepted_privacy_at'),
    profilePhotoUrl: text('profile_photo_url'),
    accountStatus: text('account_status').notNull().default('pending_verification'),
    lastLoginAt: text('last_login_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [uniqueIndex('users_member_id_unique').on(table.memberId)]
);

export const memberSequences = sqliteTable('member_sequences', {
  name: text('name').primaryKey(),
  lastValue: integer('last_value').notNull().default(0),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const memberVerificationTokens = sqliteTable('member_verification_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  verificationToken: text('verification_token').notNull().unique(),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  rotatedAt: text('rotated_at'),
});

export const passwordResetTokens = sqliteTable('password_reset_tokens', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: text('expires_at').notNull(),
  usedAt: text('used_at'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const permissions = sqliteTable('permissions', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  description: text('description').notNull(),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const userRoles = sqliteTable(
  'user_roles',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleId: text('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    assignedByUserId: text('assigned_by_user_id'),
    assignedAt: text('assigned_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [uniqueIndex('user_roles_user_role_unique').on(table.userId, table.roleId)]
);

export const userSessions = sqliteTable('user_sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: text('expires_at').notNull(),
  userAgent: text('user_agent'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const customerProfiles = sqliteTable('customer_profiles', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  preferredCity: text('preferred_city'),
  preferredHubId: text('preferred_hub_id'),
  notes: text('notes'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const partnerProfiles = sqliteTable('partner_profiles', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  partnerCode: text('partner_code').notNull().unique(),
  partnerTier: text('partner_tier').notNull(), // reseller | dgoinks_hub | distributor | strategic_partner
  businessName: text('business_name').notNull(),
  contactPerson: text('contact_person').notNull(),
  phoneWhatsapp: text('phone_whatsapp').notNull(),
  cityProvince: text('city_province').notNull(),
  parentPartnerId: text('parent_partner_id'), // links Reseller -> DGOINKS Hub -> Distributor
  verificationStatus: text('verification_status').notNull().default('pending_review'),
  // Public directory opt-in fields (only displayed when verificationStatus='approved' AND isPublicListed=true)
  isPublicListed: integer('is_public_listed', { mode: 'boolean' }).notNull().default(false),
  publicAddress: text('public_address'),
  publicContact: text('public_contact'),
  operatingHours: text('operating_hours'),
  latitude: text('latitude'),
  longitude: text('longitude'),
  approvedByUserId: text('approved_by_user_id'),
  approvedAt: text('approved_at'),
  bankName: text('bank_name'),
  bankAccountNumber: text('bank_account_number'),
  bankAccountHolder: text('bank_account_holder'),
  activePackageId: text('active_package_id'),
  activePackageOrderId: text('active_package_order_id'),
  packageNameSnapshot: text('package_name_snapshot'),
  packageExpiresAt: text('package_expires_at'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const partnerApplications = sqliteTable('partner_applications', {
  id: text('id').primaryKey(),
  userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
  applicantMemberId: text('applicant_member_id'),
  applicantName: text('applicant_name').notNull(),
  companyOrStoreName: text('company_or_store_name').notNull(),
  email: text('email').notNull(),
  phoneWhatsapp: text('phone_whatsapp').notNull(),
  cityProvince: text('city_province').notNull(),
  district: text('district'),
  partnershipTier: text('partnership_tier').notNull(),
  businessSummary: text('business_summary').notNull(),
  businessDetailsJson: text('business_details_json'),
  acceptedTermsAt: text('accepted_terms_at'),
  reviewStatus: text('review_status').notNull().default('pending_review'),
  reviewNotes: text('review_notes'),
  reviewedByUserId: text('reviewed_by_user_id'),
  reviewedAt: text('reviewed_at'),
  packageId: text('package_id'),
  packageOrderId: text('package_order_id'),
  applicationNumber: text('application_number'),
  organizationId: text('organization_id'),
  partnerTierMembershipId: text('partner_tier_membership_id'),
  applicationStatus: text('application_status').notNull().default('SUBMITTED'), // DRAFT | SUBMITTED | UNDER_REVIEW | REVISION_REQUIRED | APPROVED | REJECTED | CANCELLED
  paymentStatus: text('payment_status').notNull().default('NOT_REQUIRED'), // NOT_REQUIRED | UNPAID | PENDING | PAID | FAILED | REFUNDED
  activationStatus: text('activation_status').notNull().default('INACTIVE'), // INACTIVE | PENDING_ACTIVATION | ACTIVE | SUSPENDED | REVOKED
  currentStep: integer('current_step').notNull().default(1),
  submittedAt: text('submitted_at'),
  approvedAt: text('approved_at'),
  activatedAt: text('activated_at'),
  paymentDueAt: text('payment_due_at'),
  reminderDay7SentAt: text('reminder_day7_sent_at'),
  reminderDay14SentAt: text('reminder_day14_sent_at'),
  expiredAt: text('expired_at'),
  hubPackagePaymentVerifiedAt: text('hub_package_payment_verified_at'),
  cancelledAt: text('cancelled_at'),
  suspendedAt: text('suspended_at'),
  terminatedAt: text('terminated_at'),
  statusReason: text('status_reason'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const partnerApprovalHistory = sqliteTable('partner_approval_history', {
  id: text('id').primaryKey(),
  applicationId: text('application_id')
    .notNull()
    .references(() => partnerApplications.id, { onDelete: 'cascade' }),
  fromStatus: text('from_status'),
  toStatus: text('to_status').notNull(),
  decisionReason: text('decision_reason'),
  actorUserId: text('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const productCategories = sqliteTable('product_categories', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
  imageUrl: text('image_url'),
  status: text('status').notNull().default('active'),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const productBrands = sqliteTable('product_brands', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
  logoUrl: text('logo_url'),
  isOwnBrand: integer('is_own_brand', { mode: 'boolean' }).notNull().default(false),
  status: text('status').notNull().default('active'), // active | inactive
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const products = sqliteTable('products', {
  id: text('id').primaryKey(),
  categoryId: text('category_id').references(() => productCategories.id),
  brandId: text('brand_id').references(() => productBrands.id, { onDelete: 'set null' }),
  brandName: text('brand_name'),
  productKind: text('product_kind').notNull().default('physical'), // physical only (digital prohibited)
  slug: text('slug').notNull().unique(),
  sku: text('sku').unique(),
  barcode: text('barcode'),
  name: text('name').notNull(),
  shortDescription: text('short_description'),
  description: text('description'),
  naturalIngredients: text('natural_ingredients'),
  nutritionInfo: text('nutrition_info'),
  verifiedBenefits: text('verified_benefits'),
  intendedUse: text('intended_use'),
  packagingInfo: text('packaging_info'),
  storageInstructions: text('storage_instructions'),
  originInfo: text('origin_info'),
  halalReference: text('halal_reference'),
  unitLabel: text('unit_label'),
  weightVolumeLabel: text('weight_volume_label'),
  salesStartDate: text('sales_start_date'),
  shelfLifeInfo: text('shelf_life_info'),
  priceAmount: integer('price_amount'),
  currency: text('currency').notNull().default('IDR'),
  imageUrl: text('image_url'),
  galleryImagesJson: text('gallery_images_json'),
  status: text('status').notNull().default('active'), // active | draft | inactive | archived
  isFeatured: integer('is_featured', { mode: 'boolean' }).notNull().default(false),
  affiliateEligible: integer('affiliate_eligible', { mode: 'boolean' }).notNull().default(false),
  commissionRateBps: integer('commission_rate_bps'), // nullable: uses corporate default 500 bps (5%) when approved
  commissionCalculationBasis: text('commission_calculation_basis')
    .notNull()
    .default('net_eligible_product_sales'),
  commissionEligibilityStatus: text('commission_eligibility_status')
    .notNull()
    .default('not_configured'), // not_configured | eligible | ineligible
  affiliateIneligibleReason: text('affiliate_ineligible_reason'),
  verifiedHppAmount: integer('verified_hpp_amount'),
  sourceType: text('source_type').notNull().default('SELF_PRODUCED'), // SELF_PRODUCED | SUPPLIER_PURCHASED | UMKM_LOCAL | CONSIGNMENT
  supplierId: text('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
  supplierOrUmkmName: text('supplier_or_umkm_name'),
  consignmentPartnerName: text('consignment_partner_name'),
  consignmentCommissionBps: integer('consignment_commission_bps'),
  consignmentSettlementDays: integer('consignment_settlement_days'),
  consignmentTermsJson: text('consignment_terms_json'),
  hppCompletenessStatus: text('hpp_completeness_status').notNull().default('BELUM_DIISI'), // BELUM_DIISI | PROVISIONAL | VERIFIED | NEEDS_UPDATE
  pricingEligibilityStatus: text('pricing_eligibility_status').notNull().default('TIDAK_LAYAK'), // LAYAK | PERLU_TINJAUAN | TIDAK_LAYAK
  marginReviewedByUserId: text('margin_reviewed_by_user_id'),
  marginReviewedAt: text('margin_reviewed_at'),
  archivedAt: text('archived_at'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const productVariants = sqliteTable('product_variants', {
  id: text('id').primaryKey(),
  productId: text('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  sku: text('sku').notNull().unique(),
  barcode: text('barcode'),
  variantName: text('variant_name').notNull(),
  optionType: text('option_type'), // Size | Volume | Packaging | Flavor
  optionValue: text('option_value'),
  weightVolumeLabel: text('weight_volume_label'),
  status: text('status').notNull().default('active'), // active | inactive | archived
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const productImages = sqliteTable('product_images', {
  id: text('id').primaryKey(),
  productId: text('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
  imageUrl: text('image_url').notNull(),
  storagePath: text('storage_path'),
  mimeType: text('mime_type'),
  fileSizeBytes: integer('file_size_bytes'),
  altText: text('alt_text'),
  isPrimary: integer('is_primary', { mode: 'boolean' }).notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const productPrices = sqliteTable(
  'product_prices',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'cascade' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    priceType: text('price_type').notNull(), // retail | member | reseller | hub | distributor | institutional
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('IDR'),
    minQty: integer('min_qty').notNull().default(1),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    validFrom: text('valid_from'),
    validUntil: text('valid_until'),
    regionCode: text('region_code'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('product_prices_tier_unique').on(
      table.productId,
      table.variantKey,
      table.priceType,
      table.minQty
    ),
  ]
);

export const suppliers = sqliteTable('suppliers', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  contactPerson: text('contact_person').notNull(),
  phone: text('phone').notNull(),
  email: text('email'),
  address: text('address'),
  cityProvince: text('city_province').notNull(),
  notes: text('notes'),
  partnerKind: text('partner_kind').notNull().default('pemasok'), // pemasok | umkm | produsen
  bankAccountInfo: text('bank_account_info'),
  userId: text('user_id'),
  organizationId: text('organization_id'),
  verificationStatus: text('verification_status').notNull().default('approved'), // pending_review | revision_required | approved | rejected | suspended
  approvedByUserId: text('approved_by_user_id'),
  approvedAt: text('approved_at'),
  status: text('status').notNull().default('active'), // active | inactive
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const warehouses = sqliteTable('warehouses', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  warehouseType: text('warehouse_type').notNull().default('main'), // main | distributor | dgoinks_hub | reseller | other
  partnerProfileId: text('partner_profile_id').references(() => partnerProfiles.id, {
    onDelete: 'set null',
  }),
  address: text('address').notNull(),
  cityProvince: text('city_province').notNull(),
  contactPerson: text('contact_person'),
  phone: text('phone'),
  status: text('status').notNull().default('active'), // active | inactive
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const warehouseUsers = sqliteTable(
  'warehouse_users',
  {
    id: text('id').primaryKey(),
    warehouseId: text('warehouse_id')
      .notNull()
      .references(() => warehouses.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleLabel: text('role_label').notNull().default('Operator'),
    assignedByUserId: text('assigned_by_user_id'),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    assignedAt: text('assigned_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [uniqueIndex('warehouse_users_unique').on(table.warehouseId, table.userId)]
);

export const inventoryBalances = sqliteTable(
  'inventory_balances',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'cascade' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    warehouseId: text('warehouse_id')
      .notNull()
      .references(() => warehouses.id, { onDelete: 'cascade' }),
    quantityAvailable: integer('quantity_available').notNull().default(0),
    quantityReserved: integer('quantity_reserved').notNull().default(0),
    quantityIncoming: integer('quantity_incoming').notNull().default(0),
    quantityOutgoing: integer('quantity_outgoing').notNull().default(0),
    quantityDamaged: integer('quantity_damaged').notNull().default(0),
    quantityExpired: integer('quantity_expired').notNull().default(0),
    reorderThreshold: integer('reorder_threshold').notNull().default(10),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('inventory_balances_unique').on(
      table.productId,
      table.variantKey,
      table.warehouseId
    ),
  ]
);

export const inventoryMovements = sqliteTable('inventory_movements', {
  id: text('id').primaryKey(),
  productId: text('product_id')
    .notNull()
    .references(() => products.id, { onDelete: 'cascade' }),
  variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
  warehouseId: text('warehouse_id')
    .notNull()
    .references(() => warehouses.id, { onDelete: 'cascade' }),
  movementType: text('movement_type').notNull(), // purchase_receipt | sales_deduction | transfer_out | transfer_in | adjustment_increase | adjustment_decrease | customer_return | supplier_return | damage_expiry
  quantityDelta: integer('quantity_delta').notNull(),
  quantityBefore: integer('quantity_before').notNull(),
  quantityAfter: integer('quantity_after').notNull(),
  referenceType: text('reference_type'), // purchase_order | goods_receipt | stock_transfer | order | return | manual_adjustment
  referenceId: text('reference_id'),
  idempotencyKey: text('idempotency_key').unique(),
  stockOwnerType: text('stock_owner_type'), // company | distributor | dgoinks_hub | reseller
  stockOwnerPartnerId: text('stock_owner_partner_id'),
  reason: text('reason').notNull(),
  actorUserId: text('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const stockTransfers = sqliteTable('stock_transfers', {
  id: text('id').primaryKey(),
  transferNumber: text('transfer_number').notNull().unique(),
  sourceWarehouseId: text('source_warehouse_id')
    .notNull()
    .references(() => warehouses.id),
  targetWarehouseId: text('target_warehouse_id')
    .notNull()
    .references(() => warehouses.id),
  status: text('status').notNull().default('requested'), // requested | under_review | approved | dispatched | completed | rejected | cancelled
  requestedByUserId: text('requested_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  reviewedByUserId: text('reviewed_by_user_id'),
  approvedByUserId: text('approved_by_user_id'),
  dispatchedByUserId: text('dispatched_by_user_id'),
  receivedByUserId: text('received_by_user_id'),
  notes: text('notes'),
  trackingReference: text('tracking_reference'),
  requestedAt: text('requested_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  approvedAt: text('approved_at'),
  dispatchedAt: text('dispatched_at'),
  receivedAt: text('received_at'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const stockTransferItems = sqliteTable('stock_transfer_items', {
  id: text('id').primaryKey(),
  transferId: text('transfer_id')
    .notNull()
    .references(() => stockTransfers.id, { onDelete: 'cascade' }),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
  quantityRequested: integer('quantity_requested').notNull(),
  quantityDispatched: integer('quantity_dispatched').notNull().default(0),
  quantityReceived: integer('quantity_received').notNull().default(0),
});

export const purchaseOrders = sqliteTable('purchase_orders', {
  id: text('id').primaryKey(),
  poNumber: text('po_number').notNull().unique(),
  supplierId: text('supplier_id')
    .notNull()
    .references(() => suppliers.id),
  targetWarehouseId: text('target_warehouse_id')
    .notNull()
    .references(() => warehouses.id),
  status: text('status').notNull().default('draft'), // draft | pending_approval | approved | ordered | partially_received | received | closed | cancelled
  orderedAt: text('ordered_at'),
  expectedDeliveryAt: text('expected_delivery_at'),
  approvedByUserId: text('approved_by_user_id'),
  createdByUserId: text('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  subtotalAmount: integer('subtotal_amount').notNull().default(0),
  totalAmount: integer('total_amount').notNull().default(0),
  currency: text('currency').notNull().default('IDR'),
  notes: text('notes'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const purchaseOrderItems = sqliteTable('purchase_order_items', {
  id: text('id').primaryKey(),
  purchaseOrderId: text('purchase_order_id')
    .notNull()
    .references(() => purchaseOrders.id, { onDelete: 'cascade' }),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
  productNameSnapshot: text('product_name_snapshot').notNull(),
  skuSnapshot: text('sku_snapshot'),
  quantityOrdered: integer('quantity_ordered').notNull(),
  quantityReceived: integer('quantity_received').notNull().default(0),
  unitCostAmount: integer('unit_cost_amount').notNull().default(0),
  lineTotalAmount: integer('line_total_amount').notNull().default(0),
});

export const goodsReceipts = sqliteTable('goods_receipts', {
  id: text('id').primaryKey(),
  receiptNumber: text('receipt_number').notNull().unique(),
  purchaseOrderId: text('purchase_order_id')
    .notNull()
    .references(() => purchaseOrders.id, { onDelete: 'cascade' }),
  warehouseId: text('warehouse_id')
    .notNull()
    .references(() => warehouses.id),
  receivedByUserId: text('received_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  idempotencyKey: text('idempotency_key').unique(),
  notes: text('notes'),
  receivedAt: text('received_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const goodsReceiptItems = sqliteTable('goods_receipt_items', {
  id: text('id').primaryKey(),
  goodsReceiptId: text('goods_receipt_id')
    .notNull()
    .references(() => goodsReceipts.id, { onDelete: 'cascade' }),
  poItemId: text('po_item_id')
    .notNull()
    .references(() => purchaseOrderItems.id),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
  quantityReceived: integer('quantity_received').notNull(),
  conditionNotes: text('condition_notes'),
});

export const inventoryStocks = sqliteTable(
  'inventory_stocks',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    partnerProfileId: text('partner_profile_id').references(() => partnerProfiles.id, {
      onDelete: 'cascade',
    }), // NULL represents PT AINK JAYA SEJAHTERA central warehouse
    locationLabel: text('location_label').notNull().default('Central Warehouse'),
    quantityAvailable: integer('quantity_available').notNull().default(0),
    quantityReserved: integer('quantity_reserved').notNull().default(0),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('inventory_product_location_idx').on(table.productId, table.locationLabel),
  ]
);

export const addresses = sqliteTable('addresses', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  recipientName: text('recipient_name').notNull(),
  phoneWhatsapp: text('phone_whatsapp').notNull(),
  streetLine: text('street_line').notNull(),
  district: text('district'),
  city: text('city').notNull(),
  province: text('province').notNull(),
  postalCode: text('postal_code'),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const orders = sqliteTable('orders', {
  id: text('id').primaryKey(),
  orderNumber: text('order_number').notNull().unique(),
  buyerUserId: text('buyer_user_id').references(() => users.id),
  guestName: text('guest_name'),
  guestEmail: text('guest_email'),
  guestPhone: text('guest_phone'),
  warehouseId: text('warehouse_id').references(() => warehouses.id),
  fulfillmentPartnerId: text('fulfillment_partner_id').references(() => partnerProfiles.id),
  fulfillmentLocationLabel: text('fulfillment_location_label'),
  fulfillmentStatus: text('fulfillment_status').notNull().default('pending'),
  shippingAddressId: text('shipping_address_id').references(() => addresses.id),
  shippingSnapshotJson: text('shipping_snapshot_json'),
  orderChannel: text('order_channel').notNull().default('direct'),
  orderStatus: text('order_status').notNull().default('pending'),
  priceTierSnapshot: text('price_tier_snapshot'),
  subtotalAmount: integer('subtotal_amount').notNull().default(0),
  shippingCostAmount: integer('shipping_cost_amount').notNull().default(0),
  taxAmount: integer('tax_amount').notNull().default(0),
  serviceFeeAmount: integer('service_fee_amount').notNull().default(0),
  transactionFeeAmount: integer('transaction_fee_amount').notNull().default(0),
  discountAmount: integer('discount_amount').notNull().default(0),
  totalAmount: integer('total_amount').notNull().default(0),
  currency: text('currency').notNull().default('IDR'),
  idempotencyKey: text('idempotency_key').unique(),
  notes: text('notes'),
  resellerPartnerId: text('reseller_partner_id'),
  resellerCustomerId: text('reseller_customer_id'),
  fulfillmentMode: text('fulfillment_mode'), // standard | own_stock | dropship | hybrid
  estimatedGrossProfit: integer('estimated_gross_profit'),
  sourceConfirmationNote: text('source_confirmation_note'),
  affiliateCode: text('affiliate_code'),
  affiliateUserId: text('affiliate_user_id'),
  affiliateLinkId: text('affiliate_link_id'),
  affiliateClickId: text('affiliate_click_id'),
  affiliateAttributionSource: text('affiliate_attribution_source'),
  customerType: text('customer_type'), // guest | member
  affiliateAttributedAt: text('affiliate_attributed_at'),
  fulfillmentMethod: text('fulfillment_method'), // PICKUP | DELIVERY
  pickupReadyAt: text('pickup_ready_at'),
  pickedUpAt: text('picked_up_at'),
  deliveryCourier: text('delivery_courier'),
  deliveryTrackingNumber: text('delivery_tracking_number'),
  shippedAt: text('shipped_at'),
  deliveredAt: text('delivered_at'),
  refundStatus: text('refund_status'),
  refundedAt: text('refunded_at'),
  stockReservationExpiresAt: text('stock_reservation_expires_at'),
  refundAmount: integer('refund_amount'),
  refundMethod: text('refund_method'),
  refundReference: text('refund_reference'),
  refundProofUrl: text('refund_proof_url'),
  refundReason: text('refund_reason'),
  refundInitiatedByUserId: text('refund_initiated_by_user_id'),
  refundCompletedByUserId: text('refund_completed_by_user_id'),
  promoCode: text('promo_code'),
  promoId: text('promo_id'),
  promoBurdenBearer: text('promo_burden_bearer'),
  companyDiscountAmount: integer('company_discount_amount').notNull().default(0),
  hubDiscountAmount: integer('hub_discount_amount').notNull().default(0),
  bundleId: text('bundle_id'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const orderItems = sqliteTable('order_items', {
  id: text('id').primaryKey(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
  skuSnapshot: text('sku_snapshot'),
  variantNameSnapshot: text('variant_name_snapshot'),
  productNameSnapshot: text('product_name_snapshot').notNull(),
  unitPriceAmount: integer('unit_price_amount').notNull(),
  quantity: integer('quantity').notNull(),
  lineTotalAmount: integer('line_total_amount').notNull(),
  affiliateEligibleSnapshot: integer('affiliate_eligible_snapshot', { mode: 'boolean' }),
  commissionRateBpsSnapshot: integer('commission_rate_bps_snapshot'),
  eligibleLineAmountSnapshot: integer('eligible_line_amount_snapshot'),
  fulfillmentSourceType: text('fulfillment_source_type'), // reseller_own_stock | dropship_hub | dropship_central
  fulfillmentWarehouseId: text('fulfillment_warehouse_id'),
  fulfillmentPartnerId: text('fulfillment_partner_id'),
  fulfillmentSourceLabel: text('fulfillment_source_label'),
  companyBasePriceSnapshot: integer('company_base_price_snapshot'),
  resellerPriceSnapshot: integer('reseller_price_snapshot'),
  actualSellingPriceSnapshot: integer('actual_selling_price_snapshot'),
  estimatedGrossProfit: integer('estimated_gross_profit'),
  shippingCostShare: integer('shipping_cost_share'),
  fulfillmentStatus: text('fulfillment_status'),
  courierName: text('courier_name'),
  trackingNumber: text('tracking_number'),
  hubPurchaseCostSnapshot: integer('hub_purchase_cost_snapshot'),
  hubGrossMarginSnapshot: integer('hub_gross_margin_snapshot'),
  retailPriceSnapshot: integer('retail_price_snapshot'),
  hppSnapshot: integer('hpp_snapshot'),
  promoDiscountShare: integer('promo_discount_share').notNull().default(0),
});

export const orderStatusHistory = sqliteTable('order_status_history', {
  id: text('id').primaryKey(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  fromStatus: text('from_status'),
  toStatus: text('to_status').notNull(),
  changedByUserId: text('changed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  reason: text('reason'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const stockReservations = sqliteTable('stock_reservations', {
  id: text('id').primaryKey(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  warehouseId: text('warehouse_id')
    .notNull()
    .references(() => warehouses.id),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
  quantityReserved: integer('quantity_reserved').notNull(),
  status: text('status').notNull().default('active'), // active | committed | released
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const fulfillments = sqliteTable('fulfillments', {
  id: text('id').primaryKey(),
  fulfillmentNumber: text('fulfillment_number').notNull().unique(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  warehouseId: text('warehouse_id')
    .notNull()
    .references(() => warehouses.id),
  status: text('status').notNull().default('pending'), // pending | picking | packing | ready_to_ship | shipped | delivered | cancelled
  courierName: text('courier_name'),
  trackingNumber: text('tracking_number'),
  pickedByUserId: text('picked_by_user_id'),
  packedByUserId: text('packed_by_user_id'),
  dispatchedAt: text('dispatched_at'),
  deliveredAt: text('delivered_at'),
  notes: text('notes'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const returns = sqliteTable('returns', {
  id: text('id').primaryKey(),
  returnNumber: text('return_number').notNull().unique(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id),
  warehouseId: text('warehouse_id')
    .notNull()
    .references(() => warehouses.id),
  requestedByUserId: text('requested_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  status: text('status').notNull().default('requested'), // requested | under_inspection | approved_restock | approved_damaged | rejected | completed
  reason: text('reason').notNull(),
  inspectionNotes: text('inspection_notes'),
  inspectedByUserId: text('inspected_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  refundPrepStatus: text('refund_prep_status').notNull().default('none'), // none | pending_finance | ready_for_manual_settlement
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const returnItems = sqliteTable('return_items', {
  id: text('id').primaryKey(),
  returnId: text('return_id')
    .notNull()
    .references(() => returns.id, { onDelete: 'cascade' }),
  orderItemId: text('order_item_id')
    .notNull()
    .references(() => orderItems.id),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
  quantityRequested: integer('quantity_requested').notNull(),
  quantityApprovedRestock: integer('quantity_approved_restock').notNull().default(0),
  quantityDamaged: integer('quantity_damaged').notNull().default(0),
  conditionStatus: text('condition_status').notNull().default('pending_inspection'),
});

export const payments = sqliteTable('payments', {
  id: text('id').primaryKey(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  paymentMethod: text('payment_method').notNull(),
  paymentReference: text('payment_reference'),
  amountPaid: integer('amount_paid').notNull().default(0),
  currency: text('currency').notNull().default('IDR'),
  paymentStatus: text('payment_status').notNull().default('unpaid'),
  paidAt: text('paid_at'),
  recipientType: text('recipient_type').notNull().default('dgoinks_hub'), // dgoinks_hub | hq
  recipientPartnerId: text('recipient_partner_id'),
  recipientLabelSnapshot: text('recipient_label_snapshot'),
  recipientBankName: text('recipient_bank_name'),
  recipientAccountNumber: text('recipient_account_number'),
  recipientAccountHolder: text('recipient_account_holder'),
  recipientQrisMerchantId: text('recipient_qris_merchant_id'),
  recipientQrisImageUrl: text('recipient_qris_image_url'),
  proofImageUrl: text('proof_image_url'),
  proofNotes: text('proof_notes'),
  verifiedByUserId: text('verified_by_user_id'),
  verifiedAt: text('verified_at'),
  rejectedByUserId: text('rejected_by_user_id'),
  rejectedReason: text('rejected_reason'),
  externalTransactionId: text('external_transaction_id'),
  idempotencyKey: text('idempotency_key'),
  providerKey: text('provider_key'),
  providerPayloadJson: text('provider_payload_json'),
  expiresAt: text('expires_at'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const contactInquiries = sqliteTable('contact_inquiries', {
  id: text('id').primaryKey(),
  senderName: text('sender_name').notNull(),
  senderEmail: text('sender_email').notNull(),
  organization: text('organization'),
  subject: text('subject').notNull(),
  message: text('message').notNull(),
  status: text('status').notNull().default('new'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const siteContents = sqliteTable('site_contents', {
  id: text('id').primaryKey(),
  sectionKey: text('section_key').notNull().unique(), // e.g. homepage_hero, company_profile, contact_settings
  title: text('title'),
  subtitle: text('subtitle'),
  bodyJson: text('body_json'),
  isPublished: integer('is_published', { mode: 'boolean' }).notNull().default(true),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const faqs = sqliteTable('faqs', {
  id: text('id').primaryKey(),
  category: text('category').notNull().default('general'),
  question: text('question').notNull(),
  answer: text('answer').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  isPublished: integer('is_published', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    actorUserId: text('actor_user_id').references(() => users.id),
    actorRole: text('actor_role'),
    eventType: text('event_type'),
    action: text('action').notNull(),
    targetTable: text('target_table').notNull(),
    targetId: text('target_id'),
    orgScopeId: text('org_scope_id'),
    detailsJson: text('details_json'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('audit_logs_created_idx').on(table.createdAt)]
);

export const organizationScopes = sqliteTable('organization_scopes', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  scopeType: text('scope_type').notNull().default('hq'), // hq | region | distributor | hub
  parentScopeId: text('parent_scope_id'),
  description: text('description'),
  status: text('status').notNull().default('active'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const rolePermissions = sqliteTable(
  'role_permissions',
  {
    id: text('id').primaryKey(),
    roleId: text('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    moduleKey: text('module_key').notNull(),
    actionKey: text('action_key').notNull(),
    dataScope: text('data_scope').notNull().default('all'), // all | org | own
    orgScopeId: text('org_scope_id').references(() => organizationScopes.id, {
      onDelete: 'set null',
    }),
    grantedByUserId: text('granted_by_user_id'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('role_permissions_unique').on(
      table.roleId,
      table.moduleKey,
      table.actionKey,
      table.dataScope
    ),
    index('role_permissions_role_idx').on(table.roleId),
  ]
);

export const administrativeNotifications = sqliteTable(
  'administrative_notifications',
  {
    id: text('id').primaryKey(),
    category: text('category').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    severity: text('severity').notNull().default('info'), // info | warning | critical
    targetEntity: text('target_entity'),
    targetId: text('target_id'),
    createdByUserId: text('created_by_user_id'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('admin_notifications_created_idx').on(table.createdAt)]
);

export const notificationRecipients = sqliteTable(
  'notification_recipients',
  {
    id: text('id').primaryKey(),
    notificationId: text('notification_id')
      .notNull()
      .references(() => administrativeNotifications.id, { onDelete: 'cascade' }),
    recipientUserId: text('recipient_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    isRead: integer('is_read', { mode: 'boolean' }).notNull().default(false),
    readAt: text('read_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('notification_recipients_unique').on(table.notificationId, table.recipientUserId),
    index('notification_recipients_user_read_idx').on(table.recipientUserId, table.isRead),
  ]
);

export const systemSettings = sqliteTable('system_settings', {
  id: text('id').primaryKey(),
  settingGroup: text('setting_group').notNull(),
  settingKey: text('setting_key').notNull().unique(),
  valueJson: text('value_json').notNull(),
  isSensitive: integer('is_sensitive', { mode: 'boolean' }).notNull().default(false),
  updatedByUserId: text('updated_by_user_id'),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const commissionPolicies = sqliteTable('commission_policies', {
  id: text('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  policyStatus: text('policy_status').notNull().default('disabled_pending_approval'),
  mlmProhibited: integer('mlm_prohibited', { mode: 'boolean' }).notNull().default(true),
  applicablePartnerTier: text('applicable_partner_tier').notNull().default('all'),
  applicableTransactionType: text('applicable_transaction_type')
    .notNull()
    .default('all_verified_sales'),
  calculationBasis: text('calculation_basis')
    .notNull()
    .default('subtotal_excluding_shipping'),
  commissionType: text('commission_type').notNull().default('percentage'),
  commissionRateBps: integer('commission_rate_bps'),
  fixedAmount: integer('fixed_amount'),
  minOrderAmount: integer('min_order_amount').notNull().default(0),
  maxLimitAmount: integer('max_limit_amount'),
  effectiveStartAt: text('effective_start_at'),
  effectiveEndAt: text('effective_end_at'),
  activeVersion: integer('active_version').notNull().default(1),
  rulesJson: text('rules_json'),
  createdByUserId: text('created_by_user_id'),
  approvedByUserId: text('approved_by_user_id'),
  approvedAt: text('approved_at'),
  updatedByUserId: text('updated_by_user_id'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const commissionPolicyVersions = sqliteTable(
  'commission_policy_versions',
  {
    id: text('id').primaryKey(),
    policyId: text('policy_id')
      .notNull()
      .references(() => commissionPolicies.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    snapshotJson: text('snapshot_json').notNull(),
    changeSummary: text('change_summary'),
    createdByUserId: text('created_by_user_id'),
    approvedByUserId: text('approved_by_user_id'),
    approvedAt: text('approved_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('commission_policy_versions_uidx').on(table.policyId, table.versionNumber),
  ]
);

export const referralRelationships = sqliteTable(
  'referral_relationships',
  {
    id: text('id').primaryKey(),
    referrerUserId: text('referrer_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    referrerMemberId: text('referrer_member_id').notNull(),
    referredUserId: text('referred_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    referredMemberId: text('referred_member_id').notNull(),
    status: text('status').notNull().default('active'),
    attributionSource: text('attribution_source').notNull().default('registration'),
    notes: text('notes'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('referral_relationships_referred_uidx').on(table.referredUserId),
    index('referral_relationships_referrer_idx').on(table.referrerUserId),
  ]
);

export const commissionRecords = sqliteTable(
  'commission_records',
  {
    id: text('id').primaryKey(),
    commissionNumber: text('commission_number').notNull().unique(),
    partnerId: text('partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    partnerUserId: text('partner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    partnerTier: text('partner_tier').notNull(),
    sourceOrderId: text('source_order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    sourceOrderNumber: text('source_order_number').notNull(),
    sourcePaymentId: text('source_payment_id'),
    policyId: text('policy_id')
      .notNull()
      .references(() => commissionPolicies.id),
    policyVersionId: text('policy_version_id'),
    referralRelationshipId: text('referral_relationship_id').references(
      () => referralRelationships.id,
      { onDelete: 'set null' }
    ),
    commissionType: text('commission_type').notNull(),
    calculationBasis: text('calculation_basis').notNull(),
    eligibleBaseAmount: integer('eligible_base_amount').notNull(),
    excludedAmount: integer('excluded_amount').notNull().default(0),
    rateBpsApplied: integer('rate_bps_applied'),
    fixedAmountApplied: integer('fixed_amount_applied'),
    commissionAmount: integer('commission_amount').notNull(),
    breakdownJson: text('breakdown_json'),
    currency: text('currency').notNull().default('IDR'),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    status: text('status').notNull().default('pending_review'),
    calculatedAt: text('calculated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    reviewedByUserId: text('reviewed_by_user_id'),
    reviewedAt: text('reviewed_at'),
    approvedByUserId: text('approved_by_user_id'),
    approvedAt: text('approved_at'),
    paidAt: text('paid_at'),
    payoutRequestId: text('payout_request_id'),
    creditedLedgerId: text('credited_ledger_id'),
    decisionNotes: text('decision_notes'),
    affiliateCode: text('affiliate_code'),
    affiliateLinkId: text('affiliate_link_id'),
    affiliateClickId: text('affiliate_click_id'),
    affiliateAttributionSource: text('affiliate_attribution_source'),
    customerType: text('customer_type'),
    refundedAmount: integer('refunded_amount').notNull().default(0),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('commission_records_partner_idx').on(table.partnerId, table.status),
    index('commission_records_order_idx').on(table.sourceOrderId),
  ]
);

export const commissionStatusHistory = sqliteTable(
  'commission_status_history',
  {
    id: text('id').primaryKey(),
    commissionId: text('commission_id')
      .notNull()
      .references(() => commissionRecords.id, { onDelete: 'cascade' }),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    actorUserId: text('actor_user_id'),
    reason: text('reason'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('commission_status_history_cid_idx').on(table.commissionId)]
);

export const partnerWallets = sqliteTable('partner_wallets', {
  id: text('id').primaryKey(),
  partnerId: text('partner_id')
    .notNull()
    .unique()
    .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
  userId: text('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  currency: text('currency').notNull().default('IDR'),
  availableBalance: integer('available_balance').notNull().default(0),
  pendingBalance: integer('pending_balance').notNull().default(0),
  reservedBalance: integer('reserved_balance').notNull().default(0),
  totalCredited: integer('total_credited').notNull().default(0),
  totalDebited: integer('total_debited').notNull().default(0),
  status: text('status').notNull().default('active'),
  lastLedgerEntryAt: text('last_ledger_entry_at'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const walletLedger = sqliteTable(
  'wallet_ledger',
  {
    id: text('id').primaryKey(),
    walletId: text('wallet_id')
      .notNull()
      .references(() => partnerWallets.id, { onDelete: 'cascade' }),
    partnerId: text('partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    entryNumber: text('entry_number').notNull().unique(),
    transactionType: text('transaction_type').notNull(),
    direction: text('direction').notNull(),
    amount: integer('amount').notNull(),
    balanceBeforeAvailable: integer('balance_before_available').notNull(),
    balanceAfterAvailable: integer('balance_after_available').notNull(),
    balanceBeforeReserved: integer('balance_before_reserved').notNull().default(0),
    balanceAfterReserved: integer('balance_after_reserved').notNull().default(0),
    referenceType: text('reference_type'),
    referenceId: text('reference_id'),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    description: text('description').notNull(),
    createdByUserId: text('created_by_user_id'),
    approvedByUserId: text('approved_by_user_id'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('wallet_ledger_wallet_idx').on(table.walletId, table.createdAt)]
);

export const walletAdjustments = sqliteTable(
  'wallet_adjustments',
  {
    id: text('id').primaryKey(),
    adjustmentNumber: text('adjustment_number').notNull().unique(),
    walletId: text('wallet_id')
      .notNull()
      .references(() => partnerWallets.id, { onDelete: 'cascade' }),
    partnerId: text('partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    adjustmentType: text('adjustment_type').notNull(),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('IDR'),
    reason: text('reason').notNull(),
    supportingReference: text('supporting_reference'),
    status: text('status').notNull().default('pending_approval'),
    requestedByUserId: text('requested_by_user_id').notNull(),
    approvedByUserId: text('approved_by_user_id'),
    approvedAt: text('approved_at'),
    decisionNotes: text('decision_notes'),
    ledgerEntryId: text('ledger_entry_id'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('wallet_adjustments_partner_idx').on(table.partnerId, table.status)]
);

export const settlementBatches = sqliteTable(
  'settlement_batches',
  {
    id: text('id').primaryKey(),
    batchNumber: text('batch_number').notNull().unique(),
    partnerId: text('partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    walletId: text('wallet_id')
      .notNull()
      .references(() => partnerWallets.id, { onDelete: 'cascade' }),
    currency: text('currency').notNull().default('IDR'),
    totalAmount: integer('total_amount').notNull(),
    payoutChannelLabel: text('payout_channel_label'),
    externalReference: text('external_reference'),
    executionMode: text('execution_mode').notNull().default('manual_preparation_only'),
    status: text('status').notNull().default('DRAFT'),
    createdByUserId: text('created_by_user_id').notNull(),
    submittedAt: text('submitted_at'),
    approvedByUserId: text('approved_by_user_id'),
    approvedAt: text('approved_at'),
    processedAt: text('processed_at'),
    paidAt: text('paid_at'),
    reconciledAt: text('reconciled_at'),
    notes: text('notes'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('settlement_batches_partner_idx').on(table.partnerId, table.status)]
);

export const settlementItems = sqliteTable(
  'settlement_items',
  {
    id: text('id').primaryKey(),
    batchId: text('batch_id')
      .notNull()
      .references(() => settlementBatches.id, { onDelete: 'cascade' }),
    commissionId: text('commission_id').references(() => commissionRecords.id, {
      onDelete: 'set null',
    }),
    description: text('description').notNull(),
    amount: integer('amount').notNull(),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('settlement_items_batch_idx').on(table.batchId)]
);

export const settlementStatusHistory = sqliteTable(
  'settlement_status_history',
  {
    id: text('id').primaryKey(),
    batchId: text('batch_id')
      .notNull()
      .references(() => settlementBatches.id, { onDelete: 'cascade' }),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    actorUserId: text('actor_user_id'),
    reason: text('reason'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('settlement_status_history_bid_idx').on(table.batchId)]
);

export const financialReconciliation = sqliteTable('financial_reconciliation', {
  id: text('id').primaryKey(),
  reconciliationNumber: text('reconciliation_number').notNull().unique(),
  periodLabel: text('period_label').notNull(),
  partnerId: text('partner_id').references(() => partnerProfiles.id, { onDelete: 'set null' }),
  totalVerifiedSales: integer('total_verified_sales').notNull().default(0),
  totalEligibleCommissions: integer('total_eligible_commissions').notNull().default(0),
  totalWalletCredits: integer('total_wallet_credits').notNull().default(0),
  totalWalletDebits: integer('total_wallet_debits').notNull().default(0),
  totalSettlementReserved: integer('total_settlement_reserved').notNull().default(0),
  totalSettlementPaid: integer('total_settlement_paid').notNull().default(0),
  ledgerSumAvailable: integer('ledger_sum_available').notNull().default(0),
  walletReportedAvailable: integer('wallet_reported_available').notNull().default(0),
  varianceAmount: integer('variance_amount').notNull().default(0),
  mismatchCount: integer('mismatch_count').notNull().default(0),
  mismatchDetailsJson: text('mismatch_details_json'),
  status: text('status').notNull().default('matched'),
  reconciledByUserId: text('reconciled_by_user_id'),
  notes: text('notes'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const financialAuditLogs = sqliteTable(
  'financial_audit_logs',
  {
    id: text('id').primaryKey(),
    actorUserId: text('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorRole: text('actor_role'),
    eventType: text('event_type').notNull(),
    action: text('action').notNull(),
    targetTable: text('target_table').notNull(),
    targetId: text('target_id'),
    amount: integer('amount'),
    currency: text('currency'),
    detailsJson: text('details_json'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('financial_audit_logs_created_idx').on(table.createdAt)]
);

export const financeModuleSettings = sqliteTable('finance_module_settings', {
  id: text('id').primaryKey(),
  moduleKey: text('module_key').notNull().unique(),
  displayName: text('display_name').notNull(),
  status: text('status').notNull().default('under_development'),
  settlementMode: text('settlement_mode').notNull().default('disabled_pending_policy'),
  notes: text('notes'),
  updatedByUserId: text('updated_by_user_id'),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const wishlistItems = sqliteTable(
  'wishlist_items',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('wishlist_user_product_variant_uidx').on(
      table.userId,
      table.productId,
      table.variantKey
    ),
    index('wishlist_user_idx').on(table.userId),
  ]
);

export const reconciliationFindings = sqliteTable(
  'reconciliation_findings',
  {
    id: text('id').primaryKey(),
    findingNumber: text('finding_number').notNull().unique(),
    reconciliationId: text('reconciliation_id').references(() => financialReconciliation.id, {
      onDelete: 'set null',
    }),
    referenceType: text('reference_type').notNull(), // order | payment | commission | wallet_ledger | settlement_batch | settlement_item | system
    referenceId: text('reference_id'),
    referenceNumber: text('reference_number').notNull(),
    discrepancyType: text('discrepancy_type').notNull(), // order_without_payment | orphan_payment | payment_amount_mismatch | unverified_payment | commission_policy_mismatch | commission_missing_source | commission_wallet_mismatch | unreconciled_settlement | duplicate_transaction | settlement_amount_mismatch | matched_verification
    discrepancyLabel: text('discrepancy_label').notNull(),
    severity: text('severity').notNull().default('warning'), // info | warning | critical
    nominalAmount: integer('nominal_amount'),
    currency: text('currency').notNull().default('IDR'),
    transactionDate: text('transaction_date'),
    inspectionStatus: text('inspection_status').notNull().default('DISCREPANCY'), // MATCHED | UNMATCHED | DISCREPANCY | UNDER_REVIEW | RESOLVED
    dataSource: text('data_source').notNull(),
    relatedOrderId: text('related_order_id'),
    relatedPaymentId: text('related_payment_id'),
    relatedCommissionId: text('related_commission_id'),
    relatedWalletId: text('related_wallet_id'),
    relatedBatchId: text('related_batch_id'),
    inspectedByUserId: text('inspected_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    inspectedAt: text('inspected_at'),
    followUpNotes: text('follow_up_notes'),
    detailsJson: text('details_json'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('recon_findings_status_idx').on(table.inspectionStatus, table.discrepancyType),
    index('recon_findings_ref_idx').on(table.referenceNumber),
  ]
);

export const reconciliationFindingHistory = sqliteTable(
  'reconciliation_finding_history',
  {
    id: text('id').primaryKey(),
    findingId: text('finding_id')
      .notNull()
      .references(() => reconciliationFindings.id, { onDelete: 'cascade' }),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    actorUserId: text('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    notes: text('notes'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('recon_finding_history_fid_idx').on(table.findingId)]
);

// ---------------------------------------------------------------------------
// Prompt 8: Notification Center, Communication Engine, Integrations,
// Activity Monitoring & Cloudinary Media Asset Registry
// ---------------------------------------------------------------------------

export const notifications = sqliteTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    recipientUserId: text('recipient_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    category: text('category').notNull(), // transactional | order | payment | partner | inventory | commission | wallet | settlement | security | system | marketing
    notificationType: text('notification_type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    relatedEntityType: text('related_entity_type'),
    relatedRecordId: text('related_record_id'),
    channel: text('channel').notNull().default('in_app'), // in_app | email | whatsapp
    priority: text('priority').notNull().default('normal'), // low | normal | high | critical
    deliveryStatus: text('delivery_status').notNull().default('DELIVERED'), // QUEUED | PROCESSING | SENT | DELIVERED | READ | FAILED | CANCELLED
    isRead: integer('is_read', { mode: 'boolean' }).notNull().default(false),
    readAt: text('read_at'),
    idempotencyKey: text('idempotency_key').unique(),
    metadataJson: text('metadata_json'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('notifications_recipient_created_idx').on(table.recipientUserId, table.createdAt),
    index('notifications_recipient_read_idx').on(table.recipientUserId, table.isRead),
    index('notifications_category_idx').on(table.category),
  ]
);

export const notificationPreferences = sqliteTable('notification_preferences', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  inAppEnabled: integer('in_app_enabled', { mode: 'boolean' }).notNull().default(true),
  emailEnabled: integer('email_enabled', { mode: 'boolean' }).notNull().default(true),
  whatsappEnabled: integer('whatsapp_enabled', { mode: 'boolean' }).notNull().default(false),
  transactionalEnabled: integer('transactional_enabled', { mode: 'boolean' }).notNull().default(true),
  securityEnabled: integer('security_enabled', { mode: 'boolean' }).notNull().default(true),
  marketingEnabled: integer('marketing_enabled', { mode: 'boolean' }).notNull().default(false),
  quietHoursJson: text('quiet_hours_json'),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const notificationTemplates = sqliteTable(
  'notification_templates',
  {
    id: text('id').primaryKey(),
    templateKey: text('template_key').notNull(),
    channel: text('channel').notNull(), // email | whatsapp
    category: text('category').notNull(), // transactional | security | operational | marketing
    name: text('name').notNull(),
    subject: text('subject'),
    bodyText: text('body_text').notNull(),
    bodyHtml: text('body_html'),
    providerTemplateId: text('provider_template_id'),
    providerTemplateName: text('provider_template_name'),
    languageCode: text('language_code').notNull().default('id'),
    approvalStatus: text('approval_status').notNull().default('NOT_CONFIGURED'), // APPROVED | PENDING_APPROVAL | NOT_CONFIGURED | DRAFT
    variablesJson: text('variables_json'),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    updatedByUserId: text('updated_by_user_id'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [uniqueIndex('notification_templates_key_chan_uidx').on(table.templateKey, table.channel)]
);

export const notificationQueue = sqliteTable(
  'notification_queue',
  {
    id: text('id').primaryKey(),
    notificationId: text('notification_id').references(() => notifications.id, { onDelete: 'set null' }),
    recipientUserId: text('recipient_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull(), // email | whatsapp
    category: text('category').notNull(),
    templateKey: text('template_key').notNull(),
    recipientAddress: text('recipient_address').notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    payloadJson: text('payload_json').notNull(),
    status: text('status').notNull().default('QUEUED'), // QUEUED | PROCESSING | SENT | DELIVERED | READ | FAILED | CANCELLED
    attemptCount: integer('attempt_count').notNull().default(0),
    maxRetries: integer('max_retries').notNull().default(3),
    nextAttemptAt: text('next_attempt_at'),
    lastAttemptAt: text('last_attempt_at'),
    failureReason: text('failure_reason'),
    providerName: text('provider_name'),
    providerMessageId: text('provider_message_id'),
    deliveredAt: text('delivered_at'),
    readAt: text('read_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('notification_queue_status_next_idx').on(table.status, table.nextAttemptAt),
    index('notification_queue_recipient_idx').on(table.recipientUserId, table.createdAt),
    index('notification_queue_provider_msg_idx').on(table.providerMessageId),
  ]
);

export const notificationDeliveryLogs = sqliteTable(
  'notification_delivery_logs',
  {
    id: text('id').primaryKey(),
    queueId: text('queue_id')
      .notNull()
      .references(() => notificationQueue.id, { onDelete: 'cascade' }),
    notificationId: text('notification_id'),
    recipientUserId: text('recipient_user_id').notNull(),
    channel: text('channel').notNull(),
    provider: text('provider').notNull(),
    attemptNumber: integer('attempt_number').notNull().default(1),
    status: text('status').notNull(),
    providerMessageId: text('provider_message_id'),
    httpStatus: integer('http_status'),
    errorMessage: text('error_message'),
    responseSummary: text('response_summary'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('delivery_logs_queue_idx').on(table.queueId),
    index('delivery_logs_created_idx').on(table.createdAt),
  ]
);

export const communicationConsents = sqliteTable(
  'communication_consents',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull(), // email | whatsapp
    consentType: text('consent_type').notNull(), // transactional | marketing
    status: text('status').notNull(), // opted_in | opted_out
    source: text('source').notNull().default('user_settings'), // user_settings | registration | webhook | admin
    ipAddress: text('ip_address'),
    notes: text('notes'),
    recordedAt: text('recorded_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('comm_consents_user_chan_idx').on(table.userId, table.channel, table.consentType)]
);

export const communicationIntegrations = sqliteTable('communication_integrations', {
  id: text('id').primaryKey(),
  providerKey: text('provider_key').notNull().unique(), // email | whatsapp | cloudinary
  providerName: text('provider_name').notNull(),
  isEnabled: integer('is_enabled', { mode: 'boolean' }).notNull().default(false),
  configJson: text('config_json').notNull().default('{}'),
  verificationStatus: text('verification_status').notNull().default('NOT_CONFIGURED'), // NOT_CONFIGURED | CONFIGURED | FAILED
  lastHealthCheckAt: text('last_health_check_at'),
  lastError: text('last_error'),
  updatedByUserId: text('updated_by_user_id'),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const activityLogs = sqliteTable(
  'activity_logs',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email'),
    actorRole: text('actor_role'),
    activityType: text('activity_type').notNull(),
    category: text('category').notNull().default('operations'), // auth | profile | rbac | partner | catalog | inventory | commerce | finance | communication | media | reporting | security
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    result: text('result').notNull().default('success'), // success | failure | blocked
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    metadataJson: text('metadata_json'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('activity_logs_created_idx').on(table.createdAt),
    index('activity_logs_user_idx').on(table.userId, table.createdAt),
    index('activity_logs_type_idx').on(table.activityType),
  ]
);

export const webhookEvents = sqliteTable(
  'webhook_events',
  {
    id: text('id').primaryKey(),
    provider: text('provider').notNull(), // whatsapp | email
    externalEventId: text('external_event_id').notNull(),
    signatureVerified: integer('signature_verified', { mode: 'boolean' }).notNull().default(false),
    payloadHash: text('payload_hash').notNull(),
    eventTimestamp: text('event_timestamp'),
    processingStatus: text('processing_status').notNull().default('processed'), // processed | ignored_duplicate | rejected_signature | rejected_replay
    relatedMessageId: text('related_message_id'),
    rawSummaryJson: text('raw_summary_json'),
    receivedAt: text('received_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [uniqueIndex('webhook_events_prov_eid_uidx').on(table.provider, table.externalEventId)]
);

export const mediaAssets = sqliteTable(
  'media_assets',
  {
    id: text('id').primaryKey(),
    ownerUserId: text('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
    entityType: text('entity_type').notNull().default('general'), // product | category | profile | partner | general
    entityId: text('entity_id'),
    resourceType: text('resource_type').notNull().default('image'), // image | video | raw
    storageProvider: text('storage_provider').notNull().default('cloudinary'), // cloudinary | local
    publicId: text('public_id'),
    secureUrl: text('secure_url').notNull(),
    originalFilename: text('original_filename'),
    mimeType: text('mime_type'),
    bytes: integer('bytes'),
    width: integer('width'),
    height: integer('height'),
    durationSeconds: integer('duration_seconds'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('media_assets_entity_idx').on(table.entityType, table.entityId),
    index('media_assets_owner_idx').on(table.ownerUserId),
  ]
);

// ---------------------------------------------------------------------------
// DGOINKS Hybrid Reseller Pricing, Customers & Own-Stock Procurement
// ---------------------------------------------------------------------------

export const resellerPricingRules = sqliteTable(
  'reseller_pricing_rules',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'cascade' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    companyBasePrice: integer('company_base_price'),
    resellerSpecialPrice: integer('reseller_special_price'),
    recommendedRetailPrice: integer('recommended_retail_price'),
    minSellingPrice: integer('min_selling_price'),
    maxSellingPrice: integer('max_selling_price'),
    currency: text('currency').notNull().default('IDR'),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    updatedByUserId: text('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [uniqueIndex('reseller_pricing_rules_uidx').on(table.productId, table.variantKey)]
);

export const resellerCustomers = sqliteTable(
  'reseller_customers',
  {
    id: text('id').primaryKey(),
    resellerPartnerId: text('reseller_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    fullName: text('full_name').notNull(),
    phoneWhatsapp: text('phone_whatsapp').notNull(),
    email: text('email'),
    streetLine: text('street_line').notNull(),
    district: text('district'),
    city: text('city').notNull(),
    province: text('province').notNull(),
    postalCode: text('postal_code'),
    notes: text('notes'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('reseller_customers_partner_idx').on(table.resellerPartnerId, table.createdAt)]
);

export const resellerStockOrders = sqliteTable(
  'reseller_stock_orders',
  {
    id: text('id').primaryKey(),
    poNumber: text('po_number').notNull().unique(),
    resellerPartnerId: text('reseller_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    resellerUserId: text('reseller_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sourceWarehouseId: text('source_warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    sourcePartnerId: text('source_partner_id').references(() => partnerProfiles.id, {
      onDelete: 'set null',
    }),
    sourceTier: text('source_tier').notNull().default('hq'), // hq | distributor | dgoinks_hub
    targetResellerWarehouseId: text('target_reseller_warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    status: text('status').notNull().default('pending_payment'), // pending_payment | payment_pending_verification | paid_verified | dispatched | received | cancelled
    paymentMethod: text('payment_method').notNull().default('bank_transfer'),
    paymentReference: text('payment_reference'),
    paymentStatus: text('payment_status').notNull().default('unpaid'), // unpaid | pending_verification | paid
    subtotalAmount: integer('subtotal_amount').notNull().default(0),
    shippingCostAmount: integer('shipping_cost_amount').notNull().default(0),
    totalAmount: integer('total_amount').notNull().default(0),
    currency: text('currency').notNull().default('IDR'),
    courierName: text('courier_name'),
    trackingNumber: text('tracking_number'),
    notes: text('notes'),
    paidAt: text('paid_at'),
    dispatchedAt: text('dispatched_at'),
    receivedAt: text('received_at'),
    confirmedByUserId: text('confirmed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('reseller_stock_orders_partner_idx').on(table.resellerPartnerId, table.createdAt),
    index('reseller_stock_orders_status_idx').on(table.status, table.paymentStatus),
  ]
);

export const resellerStockOrderItems = sqliteTable(
  'reseller_stock_order_items',
  {
    id: text('id').primaryKey(),
    stockOrderId: text('stock_order_id')
      .notNull()
      .references(() => resellerStockOrders.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    productNameSnapshot: text('product_name_snapshot').notNull(),
    variantNameSnapshot: text('variant_name_snapshot'),
    skuSnapshot: text('sku_snapshot'),
    companyBasePriceSnapshot: integer('company_base_price_snapshot'),
    resellerPriceSnapshot: integer('reseller_price_snapshot').notNull(),
    quantityOrdered: integer('quantity_ordered').notNull(),
    quantityReceived: integer('quantity_received').notNull().default(0),
    lineTotalAmount: integer('line_total_amount').notNull(),
  },
  (table) => [index('reseller_stock_order_items_po_idx').on(table.stockOrderId)]
);

export const authConnectionDiagnostics = sqliteTable(
  'auth_connection_diagnostics',
  {
    id: text('id').primaryKey(),
    source: text('source').notNull().default('auth_flow'),
    status: text('status').notNull(), // connected | degraded | error | not_configured
    errorCategory: text('error_category').notNull().default('none'),
    errorCode: text('error_code'),
    diagnosticMessage: text('diagnostic_message').notNull(),
    latencyMs: integer('latency_ms'),
    urlScheme: text('url_scheme'),
    tableCount: integer('table_count').notNull().default(0),
    missingTablesJson: text('missing_tables_json'),
    runtimeEnv: text('runtime_env').notNull().default('node'),
    clientIp: text('client_ip'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('auth_conn_diag_created_idx').on(table.createdAt),
    index('auth_conn_diag_status_idx').on(table.status, table.errorCategory),
  ]
);

// ---------------------------------------------------------------------------
// Reseller Partnership Packages, Orders, Payments & Atomic Stock Reservations
// ---------------------------------------------------------------------------

export const resellerPackages = sqliteTable(
  'reseller_packages',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    description: text('description'),
    imageUrl: text('image_url'),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(false),
    isPublished: integer('is_published', { mode: 'boolean' }).notNull().default(false),
    isMandatory: integer('is_mandatory', { mode: 'boolean' }).notNull().default(true),
    maxPurchasesPerUser: integer('max_purchases_per_user').notNull().default(1),
    shippingRule: text('shipping_rule').notNull().default('flat_configured'),
    isRenewable: integer('is_renewable', { mode: 'boolean' }).notNull().default(false),
    validityDays: integer('validity_days'),
    sourceWarehouseId: text('source_warehouse_id').references(() => warehouses.id, {
      onDelete: 'set null',
    }),
    hppTotalAmount: integer('hpp_total_amount'),
    packagingCostAmount: integer('packaging_cost_amount').notNull().default(0),
    preparationCostAmount: integer('preparation_cost_amount').notNull().default(0),
    paymentFeeAmount: integer('payment_fee_amount').notNull().default(0),
    shippingCostAmount: integer('shipping_cost_amount').notNull().default(0),
    reserveCostAmount: integer('reserve_cost_amount').notNull().default(0),
    marginAmount: integer('margin_amount').notNull().default(0),
    packagePriceAmount: integer('package_price_amount'),
    currency: text('currency').notNull().default('IDR'),
    benefitsText: text('benefits_text'),
    termsText: text('terms_text'),
    partnerTier: text('partner_tier').notNull().default('reseller'), // reseller | dgoinks_hub
    effectiveStartAt: text('effective_start_at'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdByUserId: text('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    updatedByUserId: text('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('reseller_packages_active_idx').on(table.isActive, table.isPublished, table.sortOrder)]
);

export const resellerPackageItems = sqliteTable(
  'reseller_package_items',
  {
    id: text('id').primaryKey(),
    packageId: text('package_id')
      .notNull()
      .references(() => resellerPackages.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    quantity: integer('quantity').notNull(),
    productNameSnapshot: text('product_name_snapshot'),
    variantNameSnapshot: text('variant_name_snapshot'),
    skuSnapshot: text('sku_snapshot'),
    unitHppSnapshot: integer('unit_hpp_snapshot'),
    unitRetailPriceSnapshot: integer('unit_retail_price_snapshot'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('reseller_package_items_uidx').on(table.packageId, table.productId, table.variantKey),
    index('reseller_package_items_pkg_idx').on(table.packageId),
  ]
);

export const resellerPackageOrders = sqliteTable(
  'reseller_package_orders',
  {
    id: text('id').primaryKey(),
    orderNumber: text('order_number').notNull().unique(),
    idempotencyKey: text('idempotency_key').unique(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    memberIdSnapshot: text('member_id_snapshot').notNull(),
    applicationId: text('application_id').references(() => partnerApplications.id, {
      onDelete: 'set null',
    }),
    packageId: text('package_id')
      .notNull()
      .references(() => resellerPackages.id),
    sourceWarehouseId: text('source_warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    targetResellerWarehouseId: text('target_reseller_warehouse_id').references(() => warehouses.id, {
      onDelete: 'set null',
    }),
    packageNameSnapshot: text('package_name_snapshot').notNull(),
    packageCodeSnapshot: text('package_code_snapshot').notNull(),
    packageTermsSnapshot: text('package_terms_snapshot'),
    itemsSnapshotJson: text('items_snapshot_json').notNull(),
    packageFeeSnapshot: integer('package_fee_snapshot').notNull().default(0),
    productValueSnapshot: integer('product_value_snapshot').notNull().default(0),
    hppTotalSnapshot: integer('hpp_total_snapshot').notNull().default(0),
    packagingCostSnapshot: integer('packaging_cost_snapshot').notNull().default(0),
    preparationCostSnapshot: integer('preparation_cost_snapshot').notNull().default(0),
    paymentFeeSnapshot: integer('payment_fee_snapshot').notNull().default(0),
    shippingCostSnapshot: integer('shipping_cost_snapshot').notNull().default(0),
    reserveCostSnapshot: integer('reserve_cost_snapshot').notNull().default(0),
    marginSnapshot: integer('margin_snapshot').notNull().default(0),
    otherFeesSnapshot: integer('other_fees_snapshot').notNull().default(0),
    additionalStockSnapshot: integer('additional_stock_snapshot').notNull().default(0),
    totalAmountSnapshot: integer('total_amount_snapshot').notNull(),
    currency: text('currency').notNull().default('IDR'),
    paymentStatus: text('payment_status').notNull().default('UNPAID'), // UNPAID | PENDING | PAID | FAILED | EXPIRED | REFUND_PENDING | REFUNDED
    fulfillmentStatus: text('fulfillment_status').notNull().default('PENDING_PAYMENT'), // PENDING_PAYMENT | READY_FOR_DISPATCH | DISPATCHED | RECEIVED | CANCELLED | REFUNDED
    shippingAddressJson: text('shipping_address_json'),
    courierName: text('courier_name'),
    trackingNumber: text('tracking_number'),
    partnerTierSnapshot: text('partner_tier_snapshot').default('reseller'),
    deliveryProofUrl: text('delivery_proof_url'),
    deliveryProofNotes: text('delivery_proof_notes'),
    preparedAt: text('prepared_at'),
    deliveredAt: text('delivered_at'),
    deliveredByUserId: text('delivered_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    paidAt: text('paid_at'),
    dispatchedAt: text('dispatched_at'),
    receivedAt: text('received_at'),
    receiptConfirmedByUserId: text('receipt_confirmed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    cancelledAt: text('cancelled_at'),
    notes: text('notes'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('reseller_pkg_orders_user_idx').on(table.userId, table.createdAt),
    index('reseller_pkg_orders_status_idx').on(table.paymentStatus, table.fulfillmentStatus),
    index('reseller_pkg_orders_pkg_idx').on(table.packageId),
  ]
);

export const resellerPackagePayments = sqliteTable(
  'reseller_package_payments',
  {
    id: text('id').primaryKey(),
    packageOrderId: text('package_order_id')
      .notNull()
      .references(() => resellerPackageOrders.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    paymentReference: text('payment_reference').notNull().unique(),
    externalTransactionId: text('external_transaction_id').unique(),
    paymentMethod: text('payment_method').notNull().default('bank_transfer'),
    providerKey: text('provider_key').notNull().default('manual_transfer'),
    amountExpected: integer('amount_expected').notNull(),
    amountPaid: integer('amount_paid').notNull().default(0),
    currency: text('currency').notNull().default('IDR'),
    status: text('status').notNull().default('UNPAID'), // UNPAID | PENDING | PAID | FAILED | EXPIRED | REFUND_PENDING | REFUNDED
    proofReference: text('proof_reference'),
    proofImageUrl: text('proof_image_url'),
    providerPayloadJson: text('provider_payload_json'),
    verifiedByUserId: text('verified_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    verifiedAt: text('verified_at'),
    expiresAt: text('expires_at'),
    notes: text('notes'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('reseller_pkg_payments_order_idx').on(table.packageOrderId),
    index('reseller_pkg_payments_status_idx').on(table.status),
  ]
);

export const resellerPackageStockReservations = sqliteTable(
  'reseller_package_stock_reservations',
  {
    id: text('id').primaryKey(),
    packageOrderId: text('package_order_id')
      .notNull()
      .references(() => resellerPackageOrders.id, { onDelete: 'cascade' }),
    warehouseId: text('warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    quantityReserved: integer('quantity_reserved').notNull(),
    status: text('status').notNull().default('active'), // active | committed | released
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('reseller_pkg_res_order_idx').on(table.packageOrderId),
    index('reseller_pkg_res_wh_idx').on(table.warehouseId, table.status),
  ]
);

// ---------------------------------------------------------------------------
// DGOINKS Hub Operations, Mini Warehouse, Procurement, Pickup, POS & Training
// ---------------------------------------------------------------------------

export const hubProfiles = sqliteTable(
  'hub_profiles',
  {
    id: text('id').primaryKey(),
    partnerProfileId: text('partner_profile_id')
      .notNull()
      .unique()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    operationalStatus: text('operational_status').notNull().default('APPROVED'), // CUSTOMER | APPLICATION_SUBMITTED | UNDER_REVIEW | REVISION_REQUIRED | APPROVED | ACTIVE | SUSPENDED | TERMINATED
    serviceArea: text('service_area'),
    streetAddress: text('street_address'),
    district: text('district'),
    postalCode: text('postal_code'),
    operationalPhone: text('operational_phone'),
    storageCapacityNote: text('storage_capacity_note'),
    documentsJson: text('documents_json'),
    operatingHoursJson: text('operating_hours_json'),
    pickupEnabled: integer('pickup_enabled', { mode: 'boolean' }).notNull().default(true),
    deliveryEnabled: integer('delivery_enabled', { mode: 'boolean' }).notNull().default(true),
    deliveryCoverageAreasJson: text('delivery_coverage_areas_json'),
    deliveryTariffMode: text('delivery_tariff_mode').notNull().default('unconfigured'), // unconfigured | free | flat
    deliveryFlatFeeAmount: integer('delivery_flat_fee_amount'),
    maxDailyOrders: integer('max_daily_orders'),
    maxStockCapacityUnits: integer('max_stock_capacity_units'),
    dropshipEnabled: integer('dropship_enabled', { mode: 'boolean' }).notNull().default(true),
    posEnabled: integer('pos_enabled', { mode: 'boolean' }).notNull().default(true),
    resellerStockSaleEnabled: integer('reseller_stock_sale_enabled', { mode: 'boolean' })
      .notNull()
      .default(true),
    cashPaymentEnabled: integer('cash_payment_enabled', { mode: 'boolean' })
      .notNull()
      .default(false),
    trainingCenterEnabled: integer('training_center_enabled', { mode: 'boolean' })
      .notNull()
      .default(false),
    permissionsJson: text('permissions_json'),
    setupCompletedAt: text('setup_completed_at'),
    activatedByUserId: text('activated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    activatedAt: text('activated_at'),
    suspendedAt: text('suspended_at'),
    terminatedAt: text('terminated_at'),
    statusReason: text('status_reason'),
    paymentBankName: text('payment_bank_name'),
    paymentAccountNumber: text('payment_account_number'),
    paymentAccountHolder: text('payment_account_holder'),
    paymentQrisMerchantId: text('payment_qris_merchant_id'),
    paymentQrisPayload: text('payment_qris_payload'),
    paymentQrisImageUrl: text('payment_qris_image_url'),
    paymentMethodsJson: text('payment_methods_json'),
    paymentVerificationStatus: text('payment_verification_status').notNull().default('UNCONFIGURED'), // UNCONFIGURED | PENDING_VERIFICATION | VERIFIED | REJECTED
    paymentVerifiedAt: text('payment_verified_at'),
    paymentVerifiedByUserId: text('payment_verified_by_user_id'),
    paymentRejectedReason: text('payment_rejected_reason'),
    paymentIsPersonalAccount: integer('payment_is_personal_account', { mode: 'boolean' })
      .notNull()
      .default(false),
    paymentPersonalAccountApprovedByUserId: text('payment_personal_account_approved_by_user_id'),
    paymentPersonalAccountPolicyNote: text('payment_personal_account_policy_note'),
    paymentProfileUpdatedAt: text('payment_profile_updated_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('hub_profiles_user_idx').on(table.userId),
    index('hub_profiles_op_status_idx').on(table.operationalStatus),
  ]
);

export const hubPaymentProfileHistory = sqliteTable(
  'hub_payment_profile_history',
  {
    id: text('id').primaryKey(),
    hubPartnerId: text('hub_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    changedByUserId: text('changed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    actorRole: text('actor_role'),
    actionType: text('action_type').notNull(), // created | updated | verified | rejected | policy_override
    previousSnapshotJson: text('previous_snapshot_json'),
    newSnapshotJson: text('new_snapshot_json'),
    previousVerificationStatus: text('previous_verification_status'),
    nextVerificationStatus: text('next_verification_status'),
    reason: text('reason'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('hub_pay_hist_partner_idx').on(table.hubPartnerId, table.createdAt),
  ]
);

export const hubStockExtensions = sqliteTable(
  'hub_stock_extensions',
  {
    id: text('id').primaryKey(),
    warehouseId: text('warehouse_id')
      .notNull()
      .references(() => warehouses.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'cascade' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    quantityUnsellable: integer('quantity_unsellable').notNull().default(0),
    minStockThreshold: integer('min_stock_threshold').notNull().default(5),
    batchCode: text('batch_code'),
    expiryDate: text('expiry_date'),
    updatedByUserId: text('updated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('hub_stock_ext_uidx').on(table.warehouseId, table.productId, table.variantKey),
  ]
);

export const hubStockOpnames = sqliteTable(
  'hub_stock_opnames',
  {
    id: text('id').primaryKey(),
    opnameNumber: text('opname_number').notNull().unique(),
    hubPartnerId: text('hub_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    warehouseId: text('warehouse_id')
      .notNull()
      .references(() => warehouses.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    systemAvailableQty: integer('system_available_qty').notNull(),
    physicalCountedQty: integer('physical_counted_qty').notNull(),
    varianceQty: integer('variance_qty').notNull(),
    notes: text('notes'),
    status: text('status').notNull().default('recorded'), // recorded | correction_requested | applied
    recordedByUserId: text('recorded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('hub_opnames_partner_idx').on(table.hubPartnerId, table.createdAt)]
);

export const hubStockCorrections = sqliteTable(
  'hub_stock_corrections',
  {
    id: text('id').primaryKey(),
    correctionNumber: text('correction_number').notNull().unique(),
    hubPartnerId: text('hub_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    warehouseId: text('warehouse_id')
      .notNull()
      .references(() => warehouses.id, { onDelete: 'cascade' }),
    opnameId: text('opname_id').references(() => hubStockOpnames.id, { onDelete: 'set null' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    deltaQty: integer('delta_qty').notNull(),
    targetBucket: text('target_bucket').notNull().default('available'), // available | unsellable
    reason: text('reason').notNull(),
    status: text('status').notNull().default('pending_admin'), // pending_admin | approved_applied | rejected
    requestedByUserId: text('requested_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedByUserId: text('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewNotes: text('review_notes'),
    reviewedAt: text('reviewed_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('hub_corrections_partner_idx').on(table.hubPartnerId, table.status)]
);

export const hubProcurementOrders = sqliteTable(
  'hub_procurement_orders',
  {
    id: text('id').primaryKey(),
    poNumber: text('po_number').notNull().unique(),
    hubPartnerId: text('hub_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    hubUserId: text('hub_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    hubWarehouseId: text('hub_warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    sourceType: text('source_type').notNull().default('hq'), // hq | distributor | supplier
    sourceWarehouseId: text('source_warehouse_id').references(() => warehouses.id, {
      onDelete: 'set null',
    }),
    sourcePartnerId: text('source_partner_id').references(() => partnerProfiles.id, {
      onDelete: 'set null',
    }),
    sourceSupplierId: text('source_supplier_id').references(() => suppliers.id, {
      onDelete: 'set null',
    }),
    sourceLabelSnapshot: text('source_label_snapshot').notNull(),
    status: text('status').notNull().default('SUBMITTED'), // DRAFT | SUBMITTED | UNDER_REVIEW | REVISION_REQUIRED | APPROVED | PAYMENT_PENDING | PAYMENT_VERIFIED | PROCESSING | READY_TO_SHIP | SHIPPED | PARTIALLY_RECEIVED | RECEIVED | COMPLETED | REJECTED | CANCELLED
    adminApprovalRequired: integer('admin_approval_required', { mode: 'boolean' })
      .notNull()
      .default(true),
    approvedByUserId: text('approved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedAt: text('approved_at'),
    underReviewAt: text('under_review_at'),
    revisionNotes: text('revision_notes'),
    paymentMethod: text('payment_method').notNull().default('bank_transfer'),
    paymentTerms: text('payment_terms').notNull().default('prepaid'),
    paymentStatus: text('payment_status').notNull().default('UNPAID'), // UNPAID | PENDING | PAID | TERMS_APPROVED
    paymentReference: text('payment_reference'),
    paidAt: text('paid_at'),
    courierName: text('courier_name'),
    trackingNumber: text('tracking_number'),
    dispatchedAt: text('dispatched_at'),
    shippedQtyTotal: integer('shipped_qty_total').notNull().default(0),
    receivedQtyTotal: integer('received_qty_total').notNull().default(0),
    completedAt: text('completed_at'),
    centralStockReserved: integer('central_stock_reserved', { mode: 'boolean' })
      .notNull()
      .default(false),
    companyOverrideApproved: integer('company_override_approved', { mode: 'boolean' })
      .notNull()
      .default(false),
    approvedOverrideReason: text('approved_override_reason'),
    subtotalAmount: integer('subtotal_amount').notNull().default(0),
    shippingCostAmount: integer('shipping_cost_amount').notNull().default(0),
    totalAmount: integer('total_amount').notNull().default(0),
    currency: text('currency').notNull().default('IDR'),
    notes: text('notes'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('hub_proc_orders_hub_idx').on(table.hubPartnerId, table.createdAt),
    index('hub_proc_orders_status_idx').on(table.status, table.paymentStatus),
  ]
);

export const hubProcurementItems = sqliteTable(
  'hub_procurement_items',
  {
    id: text('id').primaryKey(),
    procurementOrderId: text('procurement_order_id')
      .notNull()
      .references(() => hubProcurementOrders.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    productNameSnapshot: text('product_name_snapshot').notNull(),
    variantNameSnapshot: text('variant_name_snapshot'),
    skuSnapshot: text('sku_snapshot'),
    unitPriceSnapshot: integer('unit_price_snapshot').notNull(),
    quantityOrdered: integer('quantity_ordered').notNull(),
    quantityShipped: integer('quantity_shipped').notNull().default(0),
    quantityReceived: integer('quantity_received').notNull().default(0),
    batchCode: text('batch_code'),
    expiryDate: text('expiry_date'),
    lineTotalAmount: integer('line_total_amount').notNull(),
  },
  (table) => [index('hub_proc_items_po_idx').on(table.procurementOrderId)]
);

export const hubGoodsReceipts = sqliteTable(
  'hub_goods_receipts',
  {
    id: text('id').primaryKey(),
    receiptNumber: text('receipt_number').notNull().unique(),
    idempotencyKey: text('idempotency_key').unique(),
    hubPartnerId: text('hub_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    hubWarehouseId: text('hub_warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    procurementOrderId: text('procurement_order_id').references(() => hubProcurementOrders.id, {
      onDelete: 'set null',
    }),
    stockTransferId: text('stock_transfer_id').references(() => stockTransfers.id, {
      onDelete: 'set null',
    }),
    sourceLabel: text('source_label').notNull(),
    status: text('status').notNull().default('confirmed'), // confirmed | confirmed_with_discrepancy
    hasDiscrepancy: integer('has_discrepancy', { mode: 'boolean' }).notNull().default(false),
    discrepancyStatus: text('discrepancy_status').notNull().default('none'), // none | pending_review | resolved
    resolutionNotes: text('resolution_notes'),
    receivedByUserId: text('received_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    notes: text('notes'),
    receivedAt: text('received_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('hub_grn_hub_idx').on(table.hubPartnerId, table.createdAt)]
);

export const hubGoodsReceiptItems = sqliteTable(
  'hub_goods_receipt_items',
  {
    id: text('id').primaryKey(),
    goodsReceiptId: text('goods_receipt_id')
      .notNull()
      .references(() => hubGoodsReceipts.id, { onDelete: 'cascade' }),
    procurementItemId: text('procurement_item_id').references(() => hubProcurementItems.id, {
      onDelete: 'set null',
    }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    productNameSnapshot: text('product_name_snapshot').notNull(),
    quantityExpected: integer('quantity_expected').notNull(),
    quantityReceivedGood: integer('quantity_received_good').notNull(),
    quantityDamaged: integer('quantity_damaged').notNull().default(0),
    discrepancyQty: integer('discrepancy_qty').notNull().default(0),
    conditionNotes: text('condition_notes'),
  },
  (table) => [index('hub_grn_items_grn_idx').on(table.goodsReceiptId)]
);

export const hubPickupRecords = sqliteTable(
  'hub_pickup_records',
  {
    id: text('id').primaryKey(),
    orderId: text('order_id')
      .notNull()
      .unique()
      .references(() => orders.id, { onDelete: 'cascade' }),
    hubPartnerId: text('hub_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    warehouseId: text('warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    pickupCode: text('pickup_code').notNull().unique(),
    qrPayload: text('qr_payload').notNull(),
    status: text('status').notNull().default('ALLOCATED'), // ALLOCATED | PREPARING | READY_FOR_PICKUP | PICKED_UP | CANCELLED
    readyAt: text('ready_at'),
    pickedUpAt: text('picked_up_at'),
    handedOverByUserId: text('handed_over_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    recipientVerificationNote: text('recipient_verification_note'),
    proofImageUrl: text('proof_image_url'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('hub_pickup_hub_status_idx').on(table.hubPartnerId, table.status),
    index('hub_pickup_code_idx').on(table.pickupCode),
  ]
);

export const hubPosTransactions = sqliteTable(
  'hub_pos_transactions',
  {
    id: text('id').primaryKey(),
    receiptNumber: text('receipt_number').notNull().unique(),
    orderId: text('order_id')
      .notNull()
      .unique()
      .references(() => orders.id, { onDelete: 'cascade' }),
    hubPartnerId: text('hub_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    warehouseId: text('warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    cashierUserId: text('cashier_user_id')
      .notNull()
      .references(() => users.id),
    buyerType: text('buyer_type').notNull(), // guest_customer | registered_customer | reseller | partner_hub
    fulfillmentKind: text('fulfillment_kind').notNull().default('direct_sale'), // direct_sale | reseller_stock | pickup | shipping
    buyerUserId: text('buyer_user_id').references(() => users.id, { onDelete: 'set null' }),
    buyerMemberIdSnapshot: text('buyer_member_id_snapshot'),
    buyerName: text('buyer_name').notNull(),
    buyerPhone: text('buyer_phone'),
    buyerPartnerId: text('buyer_partner_id').references(() => partnerProfiles.id, {
      onDelete: 'set null',
    }),
    paymentMethod: text('payment_method').notNull().default('qris_manual'), // cash | qris_manual | bank_transfer
    paymentStatus: text('payment_status').notNull().default('PAID'), // PAID | PENDING | UNPAID
    cashReceivedByUserId: text('cash_received_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    cashAmountReceived: integer('cash_amount_received'),
    changeAmount: integer('change_amount').notNull().default(0),
    authorizedPromoCode: text('authorized_promo_code'),
    promoId: text('promo_id'),
    promoBurdenBearer: text('promo_burden_bearer'),
    companyDiscountAmount: integer('company_discount_amount').notNull().default(0),
    hubDiscountAmount: integer('hub_discount_amount').notNull().default(0),
    bundleId: text('bundle_id'),
    subtotalAmount: integer('subtotal_amount').notNull().default(0),
    discountAmount: integer('discount_amount').notNull().default(0),
    totalAmount: integer('total_amount').notNull().default(0),
    currency: text('currency').notNull().default('IDR'),
    status: text('status').notNull().default('completed'), // completed | pending_payment | cancelled | refunded
    affiliateCode: text('affiliate_code'),
    affiliateUserId: text('affiliate_user_id'),
    affiliateClickId: text('affiliate_click_id'),
    posSessionId: text('pos_session_id'),
    idempotencyKey: text('idempotency_key'),
    cashierNameSnapshot: text('cashier_name_snapshot'),
    feeAmount: integer('fee_amount').notNull().default(0),
    feeLabel: text('fee_label'),
    refundedAmount: integer('refunded_amount').notNull().default(0),
    cancelledAt: text('cancelled_at'),
    cancelledByUserId: text('cancelled_by_user_id'),
    cancelReason: text('cancel_reason'),
    stockRestoredAt: text('stock_restored_at'),
    stockDeductedAt: text('stock_deducted_at'),
    paymentReference: text('payment_reference'),
    paymentVerifiedByUserId: text('payment_verified_by_user_id'),
    paymentVerifiedAt: text('payment_verified_at'),
    notes: text('notes'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('hub_pos_hub_created_idx').on(table.hubPartnerId, table.createdAt),
    index('hub_pos_buyer_type_idx').on(table.hubPartnerId, table.buyerType),
    uniqueIndex('hub_pos_hub_idempotency_uidx').on(table.hubPartnerId, table.idempotencyKey),
    index('hub_pos_session_idx').on(table.posSessionId),
  ]
);

export const hubPosItems = sqliteTable(
  'hub_pos_items',
  {
    id: text('id').primaryKey(),
    posTransactionId: text('pos_transaction_id')
      .notNull()
      .references(() => hubPosTransactions.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    skuSnapshot: text('sku_snapshot'),
    productNameSnapshot: text('product_name_snapshot').notNull(),
    variantNameSnapshot: text('variant_name_snapshot'),
    unitPriceSnapshot: integer('unit_price_snapshot').notNull(),
    quantity: integer('quantity').notNull(),
    lineTotalAmount: integer('line_total_amount').notNull(),
    hubPurchaseCostSnapshot: integer('hub_purchase_cost_snapshot'),
    hubGrossMarginSnapshot: integer('hub_gross_margin_snapshot'),
    promoDiscountShare: integer('promo_discount_share').notNull().default(0),
    refundedQuantity: integer('refunded_quantity').notNull().default(0),
  },
  (table) => [index('hub_pos_items_tx_idx').on(table.posTransactionId)]
);

export const hubOperationalCosts = sqliteTable(
  'hub_operational_costs',
  {
    id: text('id').primaryKey(),
    hubPartnerId: text('hub_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    costCategory: text('cost_category').notNull().default('logistics'), // logistics | packaging | utilities | staffing | other
    description: text('description').notNull(),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('IDR'),
    incurredDate: text('incurred_date').notNull(),
    referenceNumber: text('reference_number'),
    recordedByUserId: text('recorded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('hub_op_costs_hub_date_idx').on(table.hubPartnerId, table.incurredDate)]
);

export const hubTrainingEvents = sqliteTable(
  'hub_training_events',
  {
    id: text('id').primaryKey(),
    hubPartnerId: text('hub_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    topic: text('topic').notNull(),
    description: text('description'),
    trainerName: text('trainer_name'),
    locationDetail: text('location_detail'),
    scheduledStartAt: text('scheduled_start_at').notNull(),
    scheduledEndAt: text('scheduled_end_at'),
    maxParticipants: integer('max_participants'),
    status: text('status').notNull().default('scheduled'), // scheduled | ongoing | completed | cancelled
    createdByUserId: text('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('hub_training_events_hub_idx').on(table.hubPartnerId, table.scheduledStartAt)]
);

export const hubTrainingRegistrations = sqliteTable(
  'hub_training_registrations',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id')
      .notNull()
      .references(() => hubTrainingEvents.id, { onDelete: 'cascade' }),
    hubPartnerId: text('hub_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    participantUserId: text('participant_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    participantMemberId: text('participant_member_id'),
    participantName: text('participant_name').notNull(),
    participantPhone: text('participant_phone'),
    attendanceStatus: text('attendance_status').notNull().default('registered'), // registered | attended | absent | cancelled
    notes: text('notes'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('hub_training_regs_event_idx').on(table.eventId, table.attendanceStatus)]
);

// ============================================================
// UNIFIED ACCOUNT, PARTNERSHIP, AFFILIATE RESELLER & SUPPLIER
// ============================================================

export const userProfiles = sqliteTable('user_profiles', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  nationalIdNumber: text('national_id_number'),
  streetAddress: text('street_address'),
  district: text('district'),
  city: text('city'),
  province: text('province'),
  postalCode: text('postal_code'),
  bio: text('bio'),
  avatarUrl: text('avatar_url'),
  preferredLanguage: text('preferred_language').notNull().default('id'),
  bankName: text('bank_name'),
  bankAccountNumber: text('bank_account_number'),
  bankAccountHolder: text('bank_account_holder'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const organizations = sqliteTable(
  'organizations',
  {
    id: text('id').primaryKey(),
    ownerUserId: text('owner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    entityType: text('entity_type').notNull().default('individual'), // individual | cv | pt | koperasi | umkm
    nibNumber: text('nib_number'),
    npwpNumber: text('npwp_number'),
    address: text('address'),
    district: text('district'),
    cityProvince: text('city_province'),
    postalCode: text('postal_code'),
    phone: text('phone'),
    email: text('email'),
    status: text('status').notNull().default('active'), // active | inactive | archived
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('organizations_owner_idx').on(table.ownerUserId)]
);

export const organizationMembers = sqliteTable(
  'organization_members',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    memberRole: text('member_role').notNull().default('owner'), // owner | manager | operator
    isPrimary: integer('is_primary', { mode: 'boolean' }).notNull().default(true),
    status: text('status').notNull().default('active'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [uniqueIndex('org_members_unique').on(table.organizationId, table.userId)]
);

export const partnerTierMemberships = sqliteTable(
  'partner_tier_memberships',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id').references(() => organizations.id, {
      onDelete: 'set null',
    }),
    applicationId: text('application_id').references(() => partnerApplications.id, {
      onDelete: 'set null',
    }),
    partnerTier: text('partner_tier').notNull(), // reseller | dgoinks_hub | distributor | supplier
    partnerCode: text('partner_code').notNull().unique(),
    businessName: text('business_name').notNull(),
    cityProvince: text('city_province').notNull(),
    activationStatus: text('activation_status').notNull().default('INACTIVE'), // INACTIVE | PENDING_ACTIVATION | ACTIVE | SUSPENDED | REVOKED
    approvedByUserId: text('approved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedAt: text('approved_at'),
    activatedByUserId: text('activated_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    activatedAt: text('activated_at'),
    suspendedAt: text('suspended_at'),
    revokedAt: text('revoked_at'),
    statusReason: text('status_reason'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('partner_tier_memberships_user_tier_uniq').on(table.userId, table.partnerTier),
    index('partner_tier_memberships_status_idx').on(table.partnerTier, table.activationStatus),
  ]
);

export const partnerApplicationDocuments = sqliteTable(
  'partner_application_documents',
  {
    id: text('id').primaryKey(),
    applicationId: text('application_id')
      .notNull()
      .references(() => partnerApplications.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    docType: text('doc_type').notNull(), // identity_ktp | nib_siup | store_photo | halal_certificate | quality_certificate | tax_npwp | other
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull().default(0),
    storagePath: text('storage_path').notNull(),
    verificationStatus: text('verification_status').notNull().default('pending'), // pending | verified | revision_required | rejected
    reviewNotes: text('review_notes'),
    uploadedAt: text('uploaded_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('partner_app_docs_app_idx').on(table.applicationId)]
);

export const partnerAgreements = sqliteTable(
  'partner_agreements',
  {
    id: text('id').primaryKey(),
    applicationId: text('application_id')
      .notNull()
      .references(() => partnerApplications.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    partnershipTier: text('partnership_tier').notNull(),
    agreementVersion: text('agreement_version').notNull().default('2026.1'),
    acceptedIpHash: text('accepted_ip_hash'),
    acceptedUserAgent: text('accepted_user_agent'),
    signatureText: text('signature_text').notNull(),
    acceptedAt: text('accepted_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('partner_agreements_app_idx').on(table.applicationId)]
);

export const partnerPayments = sqliteTable(
  'partner_payments',
  {
    id: text('id').primaryKey(),
    paymentNumber: text('payment_number').notNull().unique(),
    applicationId: text('application_id')
      .notNull()
      .references(() => partnerApplications.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    partnershipTier: text('partnership_tier').notNull(),
    amount: integer('amount').notNull().default(50000),
    currency: text('currency').notNull().default('IDR'),
    paymentMethod: text('payment_method').notNull().default('bank_transfer'),
    paymentChannel: text('payment_channel').notNull().default('manual_transfer'),
    paymentStatus: text('payment_status').notNull().default('UNPAID'), // UNPAID | PENDING | PAID | FAILED | REFUNDED
    gatewayReference: text('gateway_reference'),
    proofImageUrl: text('proof_image_url'),
    proofNotes: text('proof_notes'),
    verifiedByUserId: text('verified_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    verifiedAt: text('verified_at'),
    paidAt: text('paid_at'),
    expiresAt: text('expires_at'),
    rejectionReason: text('rejection_reason'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('partner_payments_app_idx').on(table.applicationId, table.paymentStatus),
    index('partner_payments_user_idx').on(table.userId),
  ]
);

export const affiliateProfiles = sqliteTable(
  'affiliate_profiles',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    partnerTierMembershipId: text('partner_tier_membership_id').references(
      () => partnerTierMemberships.id,
      { onDelete: 'set null' }
    ),
    affiliateCode: text('affiliate_code').notNull().unique(),
    activationStatus: text('activation_status').notNull().default('ACTIVE'), // INACTIVE | PENDING_ACTIVATION | ACTIVE | SUSPENDED | REVOKED
    totalClicks: integer('total_clicks').notNull().default(0),
    totalOrders: integer('total_orders').notNull().default(0),
    totalAttributedSales: integer('total_attributed_sales').notNull().default(0),
    totalCommissionEarned: integer('total_commission_earned').notNull().default(0),
    totalCommissionPaid: integer('total_commission_paid').notNull().default(0),
    bankName: text('bank_name'),
    bankAccountNumber: text('bank_account_number'),
    bankAccountHolder: text('bank_account_holder'),
    bankVerificationStatus: text('bank_verification_status').notNull().default('UNSET'), // UNSET | PENDING | VERIFIED | REJECTED
    bankVerifiedAt: text('bank_verified_at'),
    bankVerifiedByUserId: text('bank_verified_by_user_id'),
    bankVerificationNote: text('bank_verification_note'),
    activatedAt: text('activated_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('affiliate_profiles_code_idx').on(table.affiliateCode)]
);

export const affiliateLinks = sqliteTable(
  'affiliate_links',
  {
    id: text('id').primaryKey(),
    affiliateProfileId: text('affiliate_profile_id')
      .notNull()
      .references(() => affiliateProfiles.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    productId: text('product_id').references(() => products.id, { onDelete: 'set null' }),
    linkCode: text('link_code').notNull().unique(),
    linkType: text('link_type').notNull().default('storefront'), // storefront | product | campaign
    title: text('title').notNull(),
    targetPath: text('target_path').notNull(),
    clicksCount: integer('clicks_count').notNull().default(0),
    ordersCount: integer('orders_count').notNull().default(0),
    attributedSalesAmount: integer('attributed_sales_amount').notNull().default(0),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('affiliate_links_profile_idx').on(table.affiliateProfileId),
    index('affiliate_links_code_idx').on(table.linkCode),
  ]
);

export const affiliateClickEvents = sqliteTable(
  'affiliate_click_events',
  {
    id: text('id').primaryKey(),
    affiliateLinkId: text('affiliate_link_id')
      .notNull()
      .references(() => affiliateLinks.id, { onDelete: 'cascade' }),
    affiliateProfileId: text('affiliate_profile_id')
      .notNull()
      .references(() => affiliateProfiles.id, { onDelete: 'cascade' }),
    linkCode: text('link_code').notNull(),
    ipHash: text('ip_hash'),
    userAgent: text('user_agent'),
    refererUrl: text('referer_url'),
    sessionFingerprint: text('session_fingerprint'),
    sessionId: text('session_id'),
    cookieTokenHash: text('cookie_token_hash'),
    expiresAt: text('expires_at'),
    attributedUserId: text('attributed_user_id'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('affiliate_clicks_profile_idx').on(table.affiliateProfileId, table.createdAt)]
);

export const affiliatePayoutRequests = sqliteTable(
  'affiliate_payout_requests',
  {
    id: text('id').primaryKey(),
    payoutNumber: text('payout_number').notNull().unique(),
    affiliateProfileId: text('affiliate_profile_id')
      .notNull()
      .references(() => affiliateProfiles.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    requestedAmount: integer('requested_amount').notNull(),
    currency: text('currency').notNull().default('IDR'),
    bankName: text('bank_name').notNull(),
    bankAccountNumber: text('bank_account_number').notNull(),
    bankAccountHolder: text('bank_account_holder').notNull(),
    status: text('status').notNull().default('requested'), // requested | approved | paid | rejected
    notes: text('notes'),
    processedByUserId: text('processed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    processedAt: text('processed_at'),
    paymentReference: text('payment_reference'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('affiliate_payouts_profile_idx').on(table.affiliateProfileId, table.status)]
);

export const supplierProductProposals = sqliteTable(
  'supplier_product_proposals',
  {
    id: text('id').primaryKey(),
    proposalNumber: text('proposal_number').notNull().unique(),
    supplierId: text('supplier_id')
      .notNull()
      .references(() => suppliers.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id').references(() => organizations.id, {
      onDelete: 'set null',
    }),
    categoryId: text('category_id').references(() => productCategories.id, {
      onDelete: 'set null',
    }),
    productName: text('product_name').notNull(),
    proposedSku: text('proposed_sku'),
    unitLabel: text('unit_label').notNull(),
    naturalIngredients: text('natural_ingredients').notNull(),
    halalReference: text('halal_reference'),
    originInfo: text('origin_info'),
    proposedHppAmount: integer('proposed_hpp_amount').notNull(),
    proposedRetailPriceAmount: integer('proposed_retail_price_amount').notNull(),
    description: text('description').notNull(),
    imageUrl: text('image_url'),
    documentsJson: text('documents_json'),
    status: text('status').notNull().default('pending_review'), // pending_review | revision_required | approved | rejected
    publishedProductId: text('published_product_id').references(() => products.id, {
      onDelete: 'set null',
    }),
    reviewNotes: text('review_notes'),
    reviewedByUserId: text('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedAt: text('reviewed_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('supplier_proposals_supplier_idx').on(table.supplierId, table.status)]
);

export const productHppProfiles = sqliteTable(
  'product_hpp_profiles',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'cascade' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    rawMaterialMainCost: integer('raw_material_main_cost').notNull().default(0),
    rawMaterialAuxCost: integer('raw_material_aux_cost').notNull().default(0),
    packagingPrimaryCost: integer('packaging_primary_cost').notNull().default(0),
    packagingSecondaryLabelCost: integer('packaging_secondary_label_cost').notNull().default(0),
    directLaborCost: integer('direct_labor_cost').notNull().default(0),
    productionUtilitiesCost: integer('production_utilities_cost').notNull().default(0),
    equipmentDepreciationCost: integer('equipment_depreciation_cost').notNull().default(0),
    qualityControlCost: integer('quality_control_cost').notNull().default(0),
    productionWasteCost: integer('production_waste_cost').notNull().default(0),
    otherProductionCost: integer('other_production_cost').notNull().default(0),
    batchOutputUnits: integer('batch_output_units').notNull().default(1),
    sellableUnits: integer('sellable_units').notNull().default(1),
    totalProductionCost: integer('total_production_cost').notNull().default(0),
    unitHppAmount: integer('unit_hpp_amount').notNull().default(0),
    companyOpsCostPerUnit: integer('company_ops_cost_per_unit').notNull().default(0),
    hubDistributionCostPerUnit: integer('hub_distribution_cost_per_unit').notNull().default(0),
    taxAndTransactionFeePerUnit: integer('tax_and_transaction_fee_per_unit').notNull().default(0),
    sourceType: text('source_type').notNull().default('SELF_PRODUCED'), // SELF_PRODUCED | SUPPLIER_PURCHASED | UMKM_LOCAL | CONSIGNMENT
    hppCompletenessStatus: text('hpp_completeness_status').notNull().default('VERIFIED'), // BELUM_DIISI | PROVISIONAL | VERIFIED | NEEDS_UPDATE
    hppDetailStatus: text('hpp_detail_status').notNull().default('SUDAH_DIHITUNG'), // BELUM_TERPERINCI | SUDAH_DIHITUNG
    costAllocationMethod: text('cost_allocation_method').notNull().default('equal_unit'), // equal_unit | weighted_value | manual_unit
    consignmentShareBps: integer('consignment_share_bps'),
    consignmentPayoutAmount: integer('consignment_payout_amount'),
    supplierId: text('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
    supplierOrUmkmName: text('supplier_or_umkm_name'),
    purchaseUnitLabel: text('purchase_unit_label'),
    unitsPerPurchasePack: integer('units_per_purchase_pack').notNull().default(1),
    purchasePricePerUnit: integer('purchase_price_per_unit').notNull().default(0),
    purchaseQty: integer('purchase_qty').notNull().default(1),
    purchaseDiscountAmount: integer('purchase_discount_amount').notNull().default(0),
    freightCost: integer('freight_cost'),
    repackagingCost: integer('repackaging_cost'),
    handlingCost: integer('handling_cost'),
    otherDirectCost: integer('other_direct_cost'),
    purchaseDate: text('purchase_date'),
    proofUrl: text('proof_url'),
    agreementNotes: text('agreement_notes'),
    unknownCostFieldsJson: text('unknown_cost_fields_json'),
    effectiveFrom: text('effective_from').notNull(),
    notes: text('notes'),
    status: text('status').notNull().default('active'), // draft | pending_approval | active | superseded | rejected
    createdByUserId: text('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    verifiedByUserId: text('verified_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    approvedByUserId: text('approved_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: text('approved_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('product_hpp_prod_status_idx').on(table.productId, table.variantKey, table.status),
  ]
);

export const productPriceSchedules = sqliteTable(
  'product_price_schedules',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'cascade' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    priceType: text('price_type').notNull(), // retail | member | reseller | hub
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('IDR'),
    minQty: integer('min_qty').notNull().default(1),
    regionCode: text('region_code'),
    validFrom: text('valid_from').notNull(),
    validUntil: text('valid_until'),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    proposalId: text('proposal_id'),
    approvedByUserId: text('approved_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('product_price_sched_lookup_idx').on(
      table.productId,
      table.priceType,
      table.isActive,
      table.validFrom
    ),
  ]
);

export const pricingPromotions = sqliteTable(
  'pricing_promotions',
  {
    id: text('id').primaryKey(),
    code: text('code').unique(),
    name: text('name').notNull(),
    description: text('description'),
    promoType: text('promo_type').notNull().default('percentage'), // percentage | fixed | period_special | bundle
    discountValue: integer('discount_value').notNull(),
    maxDiscountAmount: integer('max_discount_amount'),
    minPurchaseAmount: integer('min_purchase_amount').notNull().default(0),
    scopeType: text('scope_type').notNull().default('all'), // all | category | product
    targetCategoryId: text('target_category_id').references(() => productCategories.id, {
      onDelete: 'set null',
    }),
    targetProductId: text('target_product_id').references(() => products.id, {
      onDelete: 'set null',
    }),
    channelScope: text('channel_scope').notNull().default('all'), // all | website | hub_pos
    startsAt: text('starts_at'),
    endsAt: text('ends_at'),
    maxQuota: integer('max_quota'),
    usedQuota: integer('used_quota').notNull().default(0),
    perUserLimit: integer('per_user_limit'),
    burdenBearer: text('burden_bearer').notNull().default('company'), // company | hub | shared
    companySharePct: integer('company_share_pct').notNull().default(100),
    hubSharePct: integer('hub_share_pct').notNull().default(0),
    affiliateCommissionRule: text('affiliate_commission_rule').notNull().default('after_promo_net'),
    status: text('status').notNull().default('draft'), // draft | pending_approval | active | paused | ended | rejected
    allowBelowMinMarginOverride: integer('allow_below_min_margin_override', { mode: 'boolean' })
      .notNull()
      .default(false),
    overrideReason: text('override_reason'),
    simulatedWorstContribution: integer('simulated_worst_contribution'),
    createdByUserId: text('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    approvedByUserId: text('approved_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: text('approved_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('pricing_promos_status_idx').on(table.status, table.channelScope)]
);

export const pricingPromotionUsages = sqliteTable(
  'pricing_promotion_usages',
  {
    id: text('id').primaryKey(),
    promotionId: text('promotion_id')
      .notNull()
      .references(() => pricingPromotions.id, { onDelete: 'cascade' }),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    customerKey: text('customer_key'),
    discountAmount: integer('discount_amount').notNull().default(0),
    companyBorneDiscount: integer('company_borne_discount').notNull().default(0),
    hubBorneDiscount: integer('hub_borne_discount').notNull().default(0),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('pricing_promo_usage_idx').on(table.promotionId, table.userId),
    uniqueIndex('pricing_promo_order_uidx').on(table.promotionId, table.orderId),
  ]
);

export const pricingBundles = sqliteTable(
  'pricing_bundles',
  {
    id: text('id').primaryKey(),
    bundleCode: text('bundle_code').notNull().unique(),
    name: text('name').notNull(),
    description: text('description'),
    channelScope: text('channel_scope').notNull().default('all'), // all | website | hub_pos
    normalTotalRetailPrice: integer('normal_total_retail_price').notNull().default(0),
    bundleRetailPrice: integer('bundle_retail_price').notNull().default(0),
    bundleHubPrice: integer('bundle_hub_price').notNull().default(0),
    bundleHppTotal: integer('bundle_hpp_total').notNull().default(0),
    startsAt: text('starts_at'),
    endsAt: text('ends_at'),
    status: text('status').notNull().default('draft'), // draft | active | inactive
    createdByUserId: text('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    approvedByUserId: text('approved_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: text('approved_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('pricing_bundles_status_idx').on(table.status)]
);

export const pricingBundleItems = sqliteTable(
  'pricing_bundle_items',
  {
    id: text('id').primaryKey(),
    bundleId: text('bundle_id')
      .notNull()
      .references(() => pricingBundles.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    quantity: integer('quantity').notNull().default(1),
    unitRetailSnapshot: integer('unit_retail_snapshot').notNull().default(0),
    unitHppSnapshot: integer('unit_hpp_snapshot').notNull().default(0),
  },
  (table) => [index('pricing_bundle_items_bundle_idx').on(table.bundleId)]
);

export const pricingChangeProposals = sqliteTable(
  'pricing_change_proposals',
  {
    id: text('id').primaryKey(),
    proposalNumber: text('proposal_number').notNull().unique(),
    proposalType: text('proposal_type').notNull(), // hpp | hub_price | retail_price | bundle_price | promo_campaign
    productId: text('product_id').references(() => products.id, { onDelete: 'cascade' }),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    targetPriceType: text('target_price_type'), // retail | member | reseller | hub | hpp
    regionCode: text('region_code'),
    oldAmount: integer('old_amount'),
    proposedAmount: integer('proposed_amount').notNull(),
    oldValueJson: text('old_value_json'),
    newValueJson: text('new_value_json').notNull(),
    simulationSnapshotJson: text('simulation_snapshot_json'),
    effectiveFrom: text('effective_from').notNull(),
    effectiveUntil: text('effective_until'),
    changeReason: text('change_reason').notNull(),
    status: text('status').notNull().default('PENDING_FINANCE_REVIEW'), // DRAFT | PENDING_FINANCE_REVIEW | PENDING_SUPER_ADMIN_APPROVAL | REVISION_REQUIRED | APPROVED | REJECTED | SCHEDULED | APPLIED
    proposedByUserId: text('proposed_by_user_id')
      .notNull()
      .references(() => users.id),
    proposedByRole: text('proposed_by_role').notNull(),
    financeReviewedByUserId: text('finance_reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    financeReviewedAt: text('finance_reviewed_at'),
    financeNotes: text('finance_notes'),
    approvedByUserId: text('approved_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: text('approved_at'),
    rejectedReason: text('rejected_reason'),
    appliedAt: text('applied_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('pricing_proposals_status_idx').on(table.status, table.createdAt),
    index('pricing_proposals_prod_idx').on(table.productId, table.status),
  ]
);

export const pricingChangeLogs = sqliteTable(
  'pricing_change_logs',
  {
    id: text('id').primaryKey(),
    productId: text('product_id').references(() => products.id, { onDelete: 'set null' }),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    changeCategory: text('change_category').notNull(), // hpp | retail | member | reseller | hub | promotion | bundle | policy
    previousAmount: integer('previous_amount'),
    newAmount: integer('new_amount'),
    previousJson: text('previous_json'),
    newJson: text('new_json'),
    effectiveFrom: text('effective_from'),
    changeReason: text('change_reason').notNull(),
    proposalId: text('proposal_id'),
    actorUserId: text('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email'),
    actorRole: text('actor_role'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('pricing_logs_prod_idx').on(table.productId, table.createdAt)]
);

// ---------------------------------------------------------------------------
// PWA Web Push Subscriptions (User & Device Bound, Revoked on Logout)
// ---------------------------------------------------------------------------

export const webPushSubscriptions = sqliteTable(
  'web_push_subscriptions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull().unique(),
    p256dhKey: text('p256dh_key').notNull(),
    authKey: text('auth_key').notNull(),
    userAgent: text('user_agent'),
    deviceLabel: text('device_label'),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    revokedAt: text('revoked_at'),
    lastDispatchedAt: text('last_dispatched_at'),
    lastFailureReason: text('last_failure_reason'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('web_push_subs_user_active_idx').on(table.userId, table.isActive),
  ]
);

// ---------------------------------------------------------------------------
// Account Verifications (Email / WhatsApp honest verification tracking)
// ---------------------------------------------------------------------------

export const accountVerifications = sqliteTable(
  'account_verifications',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull(), // 'email' | 'whatsapp'
    targetValue: text('target_value').notNull(),
    tokenDigest: text('token_digest'),
    status: text('status').notNull().default('pending_provider_configuration'), // 'pending_provider_configuration' | 'queued' | 'verified' | 'expired' | 'revoked'
    providerConfigured: integer('provider_configured', { mode: 'boolean' }).notNull().default(false),
    expiresAt: text('expires_at'),
    verifiedAt: text('verified_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('account_verifs_user_channel_idx').on(table.userId, table.channel, table.status),
  ]
);

// ---------------------------------------------------------------------------
// Prompt 03: Public Website CMS, Banners, Public Pages & Server-Backed Cart
// ---------------------------------------------------------------------------

export const homepageBanners = sqliteTable(
  'homepage_banners',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    subtitle: text('subtitle'),
    eyebrow: text('eyebrow'),
    ctaLabel: text('cta_label'),
    ctaHref: text('cta_href'),
    imageUrl: text('image_url'),
    placement: text('placement').notNull().default('hero'), // hero | promo_strip
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    startsAt: text('starts_at'),
    endsAt: text('ends_at'),
    updatedByUserId: text('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('homepage_banners_active_sort_idx').on(table.isActive, table.sortOrder),
  ]
);

export const publicPages = sqliteTable('public_pages', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(), // about | commitment | privacy | terms | shipping-policy | return-policy
  title: text('title').notNull(),
  subtitle: text('subtitle'),
  metaTitle: text('meta_title'),
  metaDescription: text('meta_description'),
  summary: text('summary'),
  contentBody: text('content_body').notNull(),
  heroImageUrl: text('hero_image_url'),
  isPublished: integer('is_published', { mode: 'boolean' }).notNull().default(true),
  updatedByUserId: text('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const carts = sqliteTable(
  'carts',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
    guestTokenHash: text('guest_token_hash').unique(),
    status: text('status').notNull().default('active'), // active | converted | abandoned
    affiliateCode: text('affiliate_code'),
    currency: text('currency').notNull().default('IDR'),
    expiresAt: text('expires_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('carts_user_status_idx').on(table.userId, table.status),
  ]
);

export const cartItems = sqliteTable(
  'cart_items',
  {
    id: text('id').primaryKey(),
    cartId: text('cart_id')
      .notNull()
      .references(() => carts.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    quantity: integer('quantity').notNull().default(1),
    unitPriceSnapshot: integer('unit_price_snapshot').notNull().default(0),
    priceTierSnapshot: text('price_tier_snapshot').notNull().default('retail'),
    currency: text('currency').notNull().default('IDR'),
    addedAt: text('added_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('cart_items_cart_prod_var_uidx').on(table.cartId, table.productId, table.variantKey),
    index('cart_items_cart_idx').on(table.cartId),
  ]
);

// ---------------------------------------------------------------------------
// Prompt 04: Unified Central & Hub Stok Opname Workflow
// ---------------------------------------------------------------------------

export const stockOpnames = sqliteTable(
  'stock_opnames',
  {
    id: text('id').primaryKey(),
    opnameNumber: text('opname_number').notNull().unique(),
    locationScope: text('location_scope').notNull().default('central'), // central | hub
    warehouseId: text('warehouse_id')
      .notNull()
      .references(() => warehouses.id, { onDelete: 'cascade' }),
    hubPartnerId: text('hub_partner_id').references(() => partnerProfiles.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('draft'), // draft | submitted | approved | rejected
    notes: text('notes'),
    countedByUserId: text('counted_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    reviewedByUserId: text('reviewed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    reviewNotes: text('review_notes'),
    countedAt: text('counted_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    submittedAt: text('submitted_at'),
    reviewedAt: text('reviewed_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('stock_opnames_wh_status_idx').on(table.warehouseId, table.status),
    index('stock_opnames_scope_idx').on(table.locationScope, table.createdAt),
  ]
);

export const stockOpnameItems = sqliteTable(
  'stock_opname_items',
  {
    id: text('id').primaryKey(),
    opnameId: text('opname_id')
      .notNull()
      .references(() => stockOpnames.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    variantId: text('variant_id').references(() => productVariants.id, { onDelete: 'set null' }),
    variantKey: text('variant_key').notNull().default('__BASE__'),
    systemQty: integer('system_qty').notNull().default(0),
    physicalQty: integer('physical_qty').notNull().default(0),
    varianceQty: integer('variance_qty').notNull().default(0),
    damagedQty: integer('damaged_qty').notNull().default(0),
    expiredQty: integer('expired_qty').notNull().default(0),
    reason: text('reason'),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('stock_opname_items_opname_idx').on(table.opnameId),
    uniqueIndex('stock_opname_item_uidx').on(table.opnameId, table.productId, table.variantKey),
  ]
);

// ---------------------------------------------------------------------------
// POS Kasir DGOINKS HUB Rebuild Tables
// ---------------------------------------------------------------------------

export const posSessions = sqliteTable(
  'pos_sessions',
  {
    id: text('id').primaryKey(),
    hubPartnerId: text('hub_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    warehouseId: text('warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    cashierUserId: text('cashier_user_id')
      .notNull()
      .references(() => users.id),
    sessionNumber: text('session_number').notNull().unique(),
    status: text('status').notNull().default('OPEN'), // OPEN | CLOSED
    openingCashAmount: integer('opening_cash_amount').notNull().default(0),
    expectedCashAmount: integer('expected_cash_amount'),
    actualCashAmount: integer('actual_cash_amount'),
    cashVarianceAmount: integer('cash_variance_amount'),
    varianceNote: text('variance_note'),
    openedAt: text('opened_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    closedAt: text('closed_at'),
    closedByUserId: text('closed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    notes: text('notes'),
    summarySnapshotJson: text('summary_snapshot_json'),
  },
  (table) => [
    index('pos_sessions_hub_status_idx').on(table.hubPartnerId, table.status, table.openedAt),
  ]
);

export const posCashMovements = sqliteTable(
  'pos_cash_movements',
  {
    id: text('id').primaryKey(),
    posSessionId: text('pos_session_id')
      .notNull()
      .references(() => posSessions.id, { onDelete: 'cascade' }),
    hubPartnerId: text('hub_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    movementType: text('movement_type').notNull(), // expense | cash_in | cash_refund
    amount: integer('amount').notNull(),
    reason: text('reason').notNull(),
    referenceNumber: text('reference_number'),
    recordedByUserId: text('recorded_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('pos_cash_movements_session_idx').on(table.posSessionId, table.createdAt)]
);

export const posReceipts = sqliteTable(
  'pos_receipts',
  {
    id: text('id').primaryKey(),
    receiptNumber: text('receipt_number').notNull().unique(),
    posTransactionId: text('pos_transaction_id')
      .notNull()
      .unique()
      .references(() => hubPosTransactions.id, { onDelete: 'cascade' }),
    orderId: text('order_id')
      .notNull()
      .unique()
      .references(() => orders.id, { onDelete: 'cascade' }),
    hubPartnerId: text('hub_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    cashierUserId: text('cashier_user_id').references(() => users.id, { onDelete: 'set null' }),
    buyerName: text('buyer_name').notNull(),
    buyerMemberId: text('buyer_member_id'),
    buyerPhone: text('buyer_phone'),
    receiptSnapshotJson: text('receipt_snapshot_json').notNull(),
    reprintCount: integer('reprint_count').notNull().default(0),
    lastPrintedAt: text('last_printed_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('pos_receipts_hub_created_idx').on(table.hubPartnerId, table.createdAt)]
);

export const receiptPrintLogs = sqliteTable(
  'receipt_print_logs',
  {
    id: text('id').primaryKey(),
    posReceiptId: text('pos_receipt_id')
      .notNull()
      .references(() => posReceipts.id, { onDelete: 'cascade' }),
    posTransactionId: text('pos_transaction_id')
      .notNull()
      .references(() => hubPosTransactions.id, { onDelete: 'cascade' }),
    hubPartnerId: text('hub_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    printedByUserId: text('printed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    printAction: text('print_action').notNull().default('INITIAL_PRINT'),
    isCopyWatermark: integer('is_copy_watermark', { mode: 'boolean' }).notNull().default(false),
    paperWidth: text('paper_width').notNull().default('80mm'),
    printerType: text('printer_type').notNull().default('browser'),
    copies: integer('copies').notNull().default(1),
    status: text('status').notNull().default('COMPLETED'),
    notes: text('notes'),
    printedAt: text('printed_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('receipt_print_logs_receipt_idx').on(table.posReceiptId, table.printedAt)]
);

export const paymentVerificationLogs = sqliteTable(
  'payment_verification_logs',
  {
    id: text('id').primaryKey(),
    paymentId: text('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'cascade' }),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    posTransactionId: text('pos_transaction_id').references(() => hubPosTransactions.id, {
      onDelete: 'set null',
    }),
    hubPartnerId: text('hub_partner_id')
      .notNull()
      .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
    paymentMethod: text('payment_method').notNull(),
    action: text('action').notNull(), // VERIFY_PAID | REJECT | WEBHOOK_SETTLED | EXPIRED
    verifiedByUserId: text('verified_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    amount: integer('amount').notNull(),
    referenceNumber: text('reference_number'),
    proofUrl: text('proof_url'),
    notes: text('notes'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('pay_verif_logs_hub_idx').on(table.hubPartnerId, table.createdAt),
    index('pay_verif_logs_order_idx').on(table.orderId),
  ]
);

export const posPrinterSettings = sqliteTable('pos_printer_settings', {
  id: text('id').primaryKey(),
  hubPartnerId: text('hub_partner_id')
    .notNull()
    .unique()
    .references(() => partnerProfiles.id, { onDelete: 'cascade' }),
  printerType: text('printer_type').notNull().default('browser'), // browser | thermal_bluetooth | thermal_usb
  paperWidth: text('paper_width').notNull().default('80mm'), // 58mm | 80mm | A4
  marginMm: integer('margin_mm').notNull().default(4),
  fontSize: text('font_size').notNull().default('normal'), // compact | normal | large
  copies: integer('copies').notNull().default(1),
  autoPrint: integer('auto_print', { mode: 'boolean' }).notNull().default(false),
  showLogo: integer('show_logo', { mode: 'boolean' }).notNull().default(true),
  showSku: integer('show_sku', { mode: 'boolean' }).notNull().default(true),
  showCashier: integer('show_cashier', { mode: 'boolean' }).notNull().default(true),
  showCustomer: integer('show_customer', { mode: 'boolean' }).notNull().default(true),
  closingMessage: text('closing_message')
    .notNull()
    .default('Terima kasih telah berbelanja di DGOINKS — Natural Goodness.'),
  hubContactNote: text('hub_contact_note'),
  updatedByUserId: text('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});







