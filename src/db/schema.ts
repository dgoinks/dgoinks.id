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
