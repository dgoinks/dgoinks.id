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
    acceptedTermsAt: text('accepted_terms_at'),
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

export const products = sqliteTable('products', {
  id: text('id').primaryKey(),
  categoryId: text('category_id').references(() => productCategories.id),
  slug: text('slug').notNull().unique(),
  sku: text('sku').unique(),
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
  priceAmount: integer('price_amount'),
  currency: text('currency').notNull().default('IDR'),
  imageUrl: text('image_url'),
  galleryImagesJson: text('gallery_images_json'),
  status: text('status').notNull().default('active'), // active | draft | inactive | archived
  isFeatured: integer('is_featured', { mode: 'boolean' }).notNull().default(false),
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
  warehouseType: text('warehouse_type').notNull().default('main'), // main | distributor | dgoinks_hub | other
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
  discountAmount: integer('discount_amount').notNull().default(0),
  totalAmount: integer('total_amount').notNull().default(0),
  currency: text('currency').notNull().default('IDR'),
  idempotencyKey: text('idempotency_key').unique(),
  notes: text('notes'),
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
    rateBpsApplied: integer('rate_bps_applied'),
    fixedAmountApplied: integer('fixed_amount_applied'),
    commissionAmount: integer('commission_amount').notNull(),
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
    creditedLedgerId: text('credited_ledger_id'),
    decisionNotes: text('decision_notes'),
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
// DGOINKS Digital Store (Independent Business Unit: Digiflazz + Midtrans)
// Zero partner commission, zero physical warehouse inventory, zero wallet credit
// ---------------------------------------------------------------------------

export const digitalProductCategories = sqliteTable('digital_product_categories', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(), // pulsa | data | pln | game
  name: text('name').notNull(),
  description: text('description'),
  iconKey: text('icon_key').notNull().default('smartphone'),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const digitalMarkupSettings = sqliteTable('digital_markup_settings', {
  id: text('id').primaryKey(),
  settingKey: text('setting_key').notNull().unique(), // default_unit_markup
  categorySlug: text('category_slug'),
  markupAmount: integer('markup_amount').notNull().default(500),
  currency: text('currency').notNull().default('IDR'),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  notes: text('notes'),
  updatedByUserId: text('updated_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text('updated_at')
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const digitalCatalogSyncLogs = sqliteTable(
  'digital_catalog_sync_logs',
  {
    id: text('id').primaryKey(),
    triggerType: text('trigger_type').notNull().default('manual'), // manual | scheduled
    triggeredByUserId: text('triggered_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    status: text('status').notNull().default('STARTED'), // STARTED | SUCCESS | FAILED | NOT_CONFIGURED
    totalFetched: integer('total_fetched').notNull().default(0),
    upsertedCount: integer('upserted_count').notNull().default(0),
    disabledCount: integer('disabled_count').notNull().default(0),
    cutoffCount: integer('cutoff_count').notNull().default(0),
    errorMessage: text('error_message'),
    durationMs: integer('duration_ms'),
    startedAt: text('started_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    completedAt: text('completed_at'),
  },
  (table) => [index('digital_sync_logs_started_idx').on(table.startedAt)]
);

export const digitalProducts = sqliteTable(
  'digital_products',
  {
    id: text('id').primaryKey(),
    categoryId: text('category_id')
      .notNull()
      .references(() => digitalProductCategories.id, { onDelete: 'restrict' }),
    categorySlug: text('category_slug').notNull(), // pulsa | data | pln | game
    buyerSkuCode: text('buyer_sku_code').notNull().unique(),
    productName: text('product_name').notNull(),
    brand: text('brand').notNull(),
    typeName: text('type_name'),
    sellerName: text('seller_name'),
    basePrice: integer('base_price').notNull(),
    markupAmount: integer('markup_amount').notNull().default(500),
    sellingPrice: integer('selling_price').notNull(),
    buyerProductStatus: integer('buyer_product_status', { mode: 'boolean' }).notNull().default(true),
    sellerProductStatus: integer('seller_product_status', { mode: 'boolean' })
      .notNull()
      .default(true),
    isAdminEnabled: integer('is_admin_enabled', { mode: 'boolean' }).notNull().default(true),
    unlimitedStock: integer('unlimited_stock', { mode: 'boolean' }).notNull().default(true),
    stock: integer('stock'),
    multi: integer('multi', { mode: 'boolean' }).notNull().default(false),
    startCutOff: text('start_cut_off'),
    endCutOff: text('end_cut_off'),
    description: text('description'),
    requiresZoneId: integer('requires_zone_id', { mode: 'boolean' }).notNull().default(false),
    inputSchemaJson: text('input_schema_json'),
    lastSyncedAt: text('last_synced_at'),
    rawHash: text('raw_hash'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('digital_products_cat_brand_idx').on(table.categorySlug, table.brand),
    index('digital_products_active_idx').on(
      table.isAdminEnabled,
      table.buyerProductStatus,
      table.sellerProductStatus
    ),
  ]
);

export const digitalProductPriceSnapshots = sqliteTable(
  'digital_product_price_snapshots',
  {
    id: text('id').primaryKey(),
    digitalProductId: text('digital_product_id')
      .notNull()
      .references(() => digitalProducts.id, { onDelete: 'cascade' }),
    buyerSkuCode: text('buyer_sku_code').notNull(),
    basePrice: integer('base_price').notNull(),
    markupAmount: integer('markup_amount').notNull(),
    sellingPrice: integer('selling_price').notNull(),
    buyerProductStatus: integer('buyer_product_status', { mode: 'boolean' }).notNull().default(true),
    sellerProductStatus: integer('seller_product_status', { mode: 'boolean' })
      .notNull()
      .default(true),
    syncLogId: text('sync_log_id').references(() => digitalCatalogSyncLogs.id, {
      onDelete: 'set null',
    }),
    capturedAt: text('captured_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('digital_price_snapshots_prod_idx').on(table.digitalProductId, table.capturedAt)]
);

export const digitalOrders = sqliteTable(
  'digital_orders',
  {
    id: text('id').primaryKey(),
    orderNumber: text('order_number').notNull().unique(),
    idempotencyKey: text('idempotency_key').unique(),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    buyerRoleCode: text('buyer_role_code').notNull().default('guest_customer'),
    isGuest: integer('is_guest', { mode: 'boolean' }).notNull().default(true),
    guestEmail: text('guest_email'),
    guestPhone: text('guest_phone'),
    categorySlug: text('category_slug').notNull(),
    digitalProductId: text('digital_product_id')
      .notNull()
      .references(() => digitalProducts.id, { onDelete: 'restrict' }),
    buyerSkuCode: text('buyer_sku_code').notNull(),
    productName: text('product_name').notNull(),
    brand: text('brand').notNull(),
    customerNo: text('customer_no').notNull(),
    customerNoMasked: text('customer_no_masked').notNull(),
    customerInputJson: text('customer_input_json').notNull().default('{}'),
    quantity: integer('quantity').notNull().default(1),
    unitBasePrice: integer('unit_base_price').notNull(),
    unitMarkupAmount: integer('unit_markup_amount').notNull().default(500),
    unitSellingPrice: integer('unit_selling_price').notNull(),
    totalBaseCost: integer('total_base_cost').notNull(),
    totalMarkupAmount: integer('total_markup_amount').notNull(),
    grossAmount: integer('gross_amount').notNull(),
    paymentGatewayFee: integer('payment_gateway_fee').notNull().default(0),
    netMarginAmount: integer('net_margin_amount').notNull().default(0),
    currency: text('currency').notNull().default('IDR'),
    status: text('status').notNull().default('CREATED'),
    paymentStatus: text('payment_status').notNull().default('UNPAID'),
    fulfillmentStatus: text('fulfillment_status').notNull().default('PENDING'),
    midtransOrderId: text('midtrans_order_id').notNull().unique(),
    digiflazzRefId: text('digiflazz_ref_id').notNull().unique(),
    serialNumber: text('serial_number'),
    failureReason: text('failure_reason'),
    reconciledAt: text('reconciled_at'),
    claimedByUserId: text('claimed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    claimedAt: text('claimed_at'),
    expiresAt: text('expires_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('digital_orders_user_created_idx').on(table.userId, table.createdAt),
    index('digital_orders_status_idx').on(table.status, table.paymentStatus, table.fulfillmentStatus),
    index('digital_orders_cat_idx').on(table.categorySlug, table.createdAt),
  ]
);

export const digitalOrderStatusHistory = sqliteTable(
  'digital_order_status_history',
  {
    id: text('id').primaryKey(),
    digitalOrderId: text('digital_order_id')
      .notNull()
      .references(() => digitalOrders.id, { onDelete: 'cascade' }),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    actorType: text('actor_type').notNull().default('system'),
    actorId: text('actor_id'),
    notes: text('notes'),
    metadataJson: text('metadata_json'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('digital_status_hist_order_idx').on(table.digitalOrderId, table.createdAt)]
);

export const digitalPaymentRecords = sqliteTable(
  'digital_payment_records',
  {
    id: text('id').primaryKey(),
    digitalOrderId: text('digital_order_id')
      .notNull()
      .references(() => digitalOrders.id, { onDelete: 'cascade' }),
    midtransOrderId: text('midtrans_order_id').notNull().unique(),
    midtransTransactionId: text('midtrans_transaction_id'),
    snapToken: text('snap_token'),
    snapRedirectUrl: text('snap_redirect_url'),
    isProduction: integer('is_production', { mode: 'boolean' }).notNull().default(false),
    grossAmount: integer('gross_amount').notNull(),
    gatewayFeeAmount: integer('gateway_fee_amount').notNull().default(0),
    paymentType: text('payment_type'),
    transactionStatus: text('transaction_status').notNull().default('pending'),
    fraudStatus: text('fraud_status'),
    statusCode: text('status_code'),
    settlementTime: text('settlement_time'),
    expiryTime: text('expiry_time'),
    verifiedByWebhook: integer('verified_by_webhook', { mode: 'boolean' }).notNull().default(false),
    verifiedByStatusApi: integer('verified_by_status_api', { mode: 'boolean' })
      .notNull()
      .default(false),
    rawResponseJson: text('raw_response_json'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('digital_payment_records_ord_idx').on(table.digitalOrderId)]
);

export const digiflazzTransactions = sqliteTable(
  'digiflazz_transactions',
  {
    id: text('id').primaryKey(),
    digitalOrderId: text('digital_order_id')
      .notNull()
      .unique()
      .references(() => digitalOrders.id, { onDelete: 'cascade' }),
    refId: text('ref_id').notNull().unique(),
    buyerSkuCode: text('buyer_sku_code').notNull(),
    customerNo: text('customer_no').notNull(),
    requestCount: integer('request_count').notNull().default(1),
    providerStatus: text('provider_status').notNull().default('PENDING'), // PENDING | SUCCESS | FAILED | TIMEOUT | NOT_CONFIGURED
    rc: text('rc'),
    message: text('message'),
    serialNumber: text('serial_number'),
    providerPrice: integer('provider_price'),
    buyerLastSaldo: integer('buyer_last_saldo'),
    lastStatusCheckAt: text('last_status_check_at'),
    lastError: text('last_error'),
    rawRequestSummaryJson: text('raw_request_summary_json'),
    rawResponseJson: text('raw_response_json'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('digiflazz_tx_status_idx').on(table.providerStatus, table.createdAt)]
);

export const digiflazzWebhookEvents = sqliteTable(
  'digiflazz_webhook_events',
  {
    id: text('id').primaryKey(),
    externalEventId: text('external_event_id').notNull().unique(),
    refId: text('ref_id').notNull(),
    signatureVerified: integer('signature_verified', { mode: 'boolean' }).notNull().default(false),
    payloadHash: text('payload_hash').notNull(),
    providerStatus: text('provider_status'),
    rc: text('rc'),
    processingStatus: text('processing_status').notNull().default('processed'),
    rawSummaryJson: text('raw_summary_json'),
    receivedAt: text('received_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('digiflazz_webhook_ref_idx').on(table.refId)]
);

export const midtransWebhookEvents = sqliteTable(
  'midtrans_webhook_events',
  {
    id: text('id').primaryKey(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    midtransOrderId: text('midtrans_order_id').notNull(),
    transactionId: text('transaction_id'),
    transactionStatus: text('transaction_status'),
    fraudStatus: text('fraud_status'),
    grossAmount: text('gross_amount'),
    signatureVerified: integer('signature_verified', { mode: 'boolean' }).notNull().default(false),
    payloadHash: text('payload_hash').notNull(),
    processingStatus: text('processing_status').notNull().default('processed'),
    rawSummaryJson: text('raw_summary_json'),
    receivedAt: text('received_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('midtrans_webhook_ord_idx').on(table.midtransOrderId)]
);

export const digitalRefundRecords = sqliteTable(
  'digital_refund_records',
  {
    id: text('id').primaryKey(),
    digitalOrderId: text('digital_order_id')
      .notNull()
      .references(() => digitalOrders.id, { onDelete: 'cascade' }),
    refundReason: text('refund_reason').notNull(),
    refundAmount: integer('refund_amount').notNull(),
    status: text('status').notNull().default('REFUND_PENDING'), // REFUND_PENDING | REFUNDED | MANUAL_REJECTED
    refundChannel: text('refund_channel').notNull().default('manual_transfer'),
    providerRefundRef: text('provider_refund_ref'),
    requestedByUserId: text('requested_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    processedByUserId: text('processed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    notes: text('notes'),
    requestedAt: text('requested_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    processedAt: text('processed_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
    updatedAt: text('updated_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('digital_refunds_ord_idx').on(table.digitalOrderId, table.status)]
);

export const digitalTransactionAuditLogs = sqliteTable(
  'digital_transaction_audit_logs',
  {
    id: text('id').primaryKey(),
    digitalOrderId: text('digital_order_id').references(() => digitalOrders.id, {
      onDelete: 'set null',
    }),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    action: text('action').notNull(),
    actorUserId: text('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorRole: text('actor_role'),
    beforeJson: text('before_json'),
    afterJson: text('after_json'),
    notes: text('notes'),
    ipAddress: text('ip_address'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    index('digital_audit_ord_idx').on(table.digitalOrderId, table.createdAt),
    index('digital_audit_entity_idx').on(table.entityType, table.entityId),
  ]
);

export const guestTransactionAccess = sqliteTable(
  'guest_transaction_access',
  {
    id: text('id').primaryKey(),
    digitalOrderId: text('digital_order_id')
      .notNull()
      .unique()
      .references(() => digitalOrders.id, { onDelete: 'cascade' }),
    orderNumber: text('order_number').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: text('expires_at').notNull(),
    claimedUserId: text('claimed_user_id').references(() => users.id, { onDelete: 'set null' }),
    claimedAt: text('claimed_at'),
    createdAt: text('created_at')
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [index('guest_tx_access_ordnum_idx').on(table.orderNumber)]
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
