import type { RoleCode } from './ecosystem';

export const ENTERPRISE_MODULES = [
  'dashboard',
  'users',
  'customers',
  'partners',
  'partnership_management',
  'affiliate_center',
  'distributors',
  'hubs',
  'resellers',
  'reseller_packages',
  'suppliers',
  'products',
  'categories',
  'pricing_management',
  'inventory',
  'warehouses',
  'transfers',
  'purchase_orders',
  'orders',
  'fulfillment',
  'returns',
  'commissions',
  'finance',
  'reconciliation',
  'bi_analytics',
  'reports',
  'roles',
  'audit_logs',
  'activity_logs',
  'notifications',
  'communications',
  'website_content',
  'settings',
] as const;
export type EnterpriseModuleKey = (typeof ENTERPRISE_MODULES)[number];

export const ENTERPRISE_ACTIONS = [
  'view',
  'create',
  'update',
  'delete',
  'approve',
  'reject',
  'export',
  'manage',
] as const;
export type EnterpriseActionKey = (typeof ENTERPRISE_ACTIONS)[number];

export type DataScopeType = 'all' | 'org' | 'own';

export interface RolePermissionGrant {
  id: string;
  roleId: string;
  roleCode: string;
  moduleKey: EnterpriseModuleKey;
  actionKey: EnterpriseActionKey;
  dataScope: DataScopeType;
  orgScopeId: string | null;
}

export interface ModuleDefinition {
  key: EnterpriseModuleKey;
  label: string;
  group:
    | 'DASHBOARD'
    | 'PRODUCT & PRICING MANAGEMENT'
    | 'PARTNERSHIP MANAGEMENT'
    | 'GENERAL MANAGEMENT'
    | 'PRODUCT & OPERATIONS'
    | 'FINANCE & PERFORMANCE'
    | 'SYSTEM MANAGEMENT';
  description: string;
  comingSoon?: boolean;
  actions: EnterpriseActionKey[];
}

export const ENTERPRISE_MODULE_DEFINITIONS: ModuleDefinition[] = [
  {
    key: 'dashboard',
    label: 'Overview',
    group: 'DASHBOARD',
    description: 'Real-time enterprise KPIs, verified sales analytics, and priority alerts.',
    actions: ['view'],
  },
  {
    key: 'bi_analytics',
    label: 'Business Intelligence',
    group: 'DASHBOARD',
    description: 'Customer, Partner, Sales, Product, Inventory, and Commission & Wallet intelligence backed by Turso.',
    actions: ['view', 'export'],
  },
  {
    key: 'users',
    label: 'Users',
    group: 'GENERAL MANAGEMENT',
    description: 'Centralized account directory, activation, suspension, and permitted role assignment.',
    actions: ['view', 'update', 'manage'],
  },
  {
    key: 'customers',
    label: 'Customers',
    group: 'GENERAL MANAGEMENT',
    description: 'Registered customer profiles, Member ID lookup, referral attribution, and orders.',
    actions: ['view', 'export'],
  },
  {
    key: 'partners',
    label: 'Partners',
    group: 'GENERAL MANAGEMENT',
    description: 'Approved partner directory, status lifecycle, and history.',
    actions: ['view', 'update', 'approve', 'reject', 'manage'],
  },
  {
    key: 'partnership_management',
    label: 'Partnership Management',
    group: 'PARTNERSHIP MANAGEMENT',
    description:
      'Centralized application verification, Rp50.000 Affiliate payment approval, partner activation, and audit trail across all tiers.',
    actions: ['view', 'create', 'update', 'approve', 'reject', 'export', 'manage'],
  },
  {
    key: 'affiliate_center',
    label: 'Pusat Pengawasan Affiliate',
    group: 'PARTNERSHIP MANAGEMENT',
    description:
      'Unified 18-menu Super Admin Affiliate oversight console: registration, Rp50k payments, activation, 8-stage traceability, wallets, payouts, fraud & DB audit.',
    actions: ['view', 'create', 'update', 'approve', 'reject', 'export', 'manage'],
  },
  {
    key: 'distributors',
    label: 'Legacy Distributors (Archive)',
    group: 'GENERAL MANAGEMENT',
    description: 'Read-only historical distributor records preserved for administrative audit (role retired).',
    actions: ['view'],
  },
  {
    key: 'hubs',
    label: 'DGOINKS Hubs',
    group: 'GENERAL MANAGEMENT',
    description: 'Local Hub service points, verified coordinates, inventory, and reseller links.',
    actions: ['view', 'update', 'manage'],
  },
  {
    key: 'resellers',
    label: 'Resellers',
    group: 'GENERAL MANAGEMENT',
    description: 'Approved reseller directory, contact verification, and order history.',
    actions: ['view', 'update'],
  },
  {
    key: 'reseller_packages',
    label: 'Package Management',
    group: 'GENERAL MANAGEMENT',
    description: 'Manage reseller partnership packages, HPP-based pricing, SKU composition, payments, and package dispatch.',
    actions: ['view', 'create', 'update', 'delete', 'approve', 'export', 'manage'],
  },
  {
    key: 'suppliers',
    label: 'Suppliers',
    group: 'GENERAL MANAGEMENT',
    description: 'Verified raw material and finished goods supplier accounts.',
    actions: ['view', 'create', 'update', 'manage'],
  },
  {
    key: 'products',
    label: 'Products',
    group: 'PRODUCT & OPERATIONS',
    description: 'Catalog SKUs, variants, tier pricing, descriptions, and publication status.',
    actions: ['view', 'create', 'update', 'delete', 'manage'],
  },
  {
    key: 'categories',
    label: 'Categories',
    group: 'PRODUCT & OPERATIONS',
    description: 'Product taxonomy and catalog category organization.',
    actions: ['view', 'create', 'update', 'delete'],
  },
  {
    key: 'pricing_management',
    label: 'Product & Pricing Management',
    group: 'PRODUCT & PRICING MANAGEMENT',
    description:
      'Centralized control of Master Products, 10-line HPP COGS, Hub procurement pricing, official retail prices, promotions, bundles, margins, and multi-stage approval.',
    actions: ['view', 'create', 'update', 'approve', 'reject', 'export', 'manage'],
  },
  {
    key: 'inventory',
    label: 'Inventory',
    group: 'PRODUCT & OPERATIONS',
    description: 'Multi-warehouse stock balances, movements ledger, and adjustments.',
    actions: ['view', 'update', 'manage'],
  },
  {
    key: 'warehouses',
    label: 'Warehouses',
    group: 'PRODUCT & OPERATIONS',
    description: 'Main and DGOINKS Hub warehouse registry and operators (plus read-only legacy warehouse records).',
    actions: ['view', 'create', 'update', 'manage'],
  },
  {
    key: 'transfers',
    label: 'Stock Transfers',
    group: 'PRODUCT & OPERATIONS',
    description: 'Inter-warehouse transfer requests, approvals, dispatch, and receiving.',
    actions: ['view', 'create', 'approve', 'reject', 'manage'],
  },
  {
    key: 'purchase_orders',
    label: 'Purchase Orders',
    group: 'PRODUCT & OPERATIONS',
    description: 'Supplier procurement workflow and goods receipts.',
    actions: ['view', 'create', 'approve', 'reject', 'manage'],
  },
  {
    key: 'orders',
    label: 'Customer Orders',
    group: 'PRODUCT & OPERATIONS',
    description: 'Centralized order administration, payment verification, and status control.',
    actions: ['view', 'update', 'approve', 'manage'],
  },
  {
    key: 'fulfillment',
    label: 'Fulfillment',
    group: 'PRODUCT & OPERATIONS',
    description: 'Warehouse picking, packing, courier dispatch, and delivery tracking.',
    actions: ['view', 'update', 'manage'],
  },
  {
    key: 'returns',
    label: 'Returns',
    group: 'PRODUCT & OPERATIONS',
    description: 'Return requests, physical inspection, and restock disposition.',
    actions: ['view', 'approve', 'reject', 'manage'],
  },
  {
    key: 'commissions',
    label: 'Manajemen Komisi',
    group: 'FINANCE & PERFORMANCE',
    description: 'Kebijakan komisi terverifikasi, antrean pemeriksaan, dan riwayat persetujuan (MLM dilarang).',
    actions: ['view', 'create', 'update', 'approve', 'reject', 'export', 'manage'],
  },
  {
    key: 'finance',
    label: 'Keuangan & Dompet Mitra',
    group: 'FINANCE & PERFORMANCE',
    description: 'Dompet mitra berbasis ledger, penyesuaian saldo, persiapan settlement, dan rekonsiliasi.',
    actions: ['view', 'create', 'update', 'approve', 'reject', 'export', 'manage'],
  },
  {
    key: 'reconciliation',
    label: 'Pusat Rekonsiliasi Keuangan',
    group: 'FINANCE & PERFORMANCE',
    description: 'Pemeriksaan otomatis keterkaitan pesanan, pembayaran, komisi, dompet ledger, dan settlement.',
    actions: ['view', 'create', 'update', 'approve', 'export'],
  },
  {
    key: 'reports',
    label: 'Reports & Analytics',
    group: 'FINANCE & PERFORMANCE',
    description: 'Database-backed operational & sales reports with CSV and PDF export.',
    actions: ['view', 'export'],
  },
  {
    key: 'roles',
    label: 'Roles & Permissions',
    group: 'SYSTEM MANAGEMENT',
    description: 'Centralized server-enforced RBAC matrix by module, action, and scope.',
    actions: ['view', 'create', 'update', 'manage'],
  },
  {
    key: 'audit_logs',
    label: 'Audit Trail',
    group: 'SYSTEM MANAGEMENT',
    description: 'Immutable record of administrative, catalog, inventory, and RBAC actions.',
    actions: ['view', 'export'],
  },
  {
    key: 'activity_logs',
    label: 'Activity Monitoring',
    group: 'SYSTEM MANAGEMENT',
    description: 'Security & business activity log tracking logins, edits, exports, and integration actions.',
    actions: ['view', 'export'],
  },
  {
    key: 'notifications',
    label: 'Notifications',
    group: 'SYSTEM MANAGEMENT',
    description: 'Operational alerts and unified user notification center inbox.',
    actions: ['view', 'update'],
  },
  {
    key: 'communications',
    label: 'Communication Center',
    group: 'SYSTEM MANAGEMENT',
    description: 'Email/WhatsApp Business settings, templates, delivery logs, retry queue, consents, and Cloudinary media health.',
    actions: ['view', 'create', 'update', 'manage'],
  },
  {
    key: 'website_content',
    label: 'Website & Public Catalog CMS',
    group: 'SYSTEM MANAGEMENT',
    description: 'Manage public homepage banners, informational/legal pages, catalog categories, featured flags, FAQs, contact info, and SEO tags.',
    actions: ['view', 'create', 'update', 'delete', 'manage'],
  },
  {
    key: 'settings',
    label: 'System Settings',
    group: 'SYSTEM MANAGEMENT',
    description: 'Protected configuration for company profile, catalog, orders, and security.',
    actions: ['view', 'update', 'manage'],
  },
];

export interface EnterpriseNavItem {
  id: string;
  label: string;
  group: ModuleDefinition['group'];
  moduleKey: EnterpriseModuleKey;
  comingSoon?: boolean;
}

export const ENTERPRISE_SIDEBAR_ITEMS: EnterpriseNavItem[] = [
  { id: 'overview', label: 'Overview', group: 'DASHBOARD', moduleKey: 'dashboard' },
  { id: 'bi_analytics', label: 'Business Intelligence', group: 'DASHBOARD', moduleKey: 'bi_analytics' },
  { id: 'pm_all', label: 'All Applications', group: 'PARTNERSHIP MANAGEMENT', moduleKey: 'partnership_management' },
  { id: 'pm_resellers', label: 'Affiliate Reseller Applications', group: 'PARTNERSHIP MANAGEMENT', moduleKey: 'partnership_management' },
  { id: 'pm_hubs', label: 'Hub Applications', group: 'PARTNERSHIP MANAGEMENT', moduleKey: 'partnership_management' },
  { id: 'pm_distributors', label: 'Legacy Distributor Archive', group: 'PARTNERSHIP MANAGEMENT', moduleKey: 'partnership_management' },
  { id: 'pm_suppliers', label: 'Supplier Applications', group: 'PARTNERSHIP MANAGEMENT', moduleKey: 'partnership_management' },
  { id: 'pm_pending', label: 'Pending Review', group: 'PARTNERSHIP MANAGEMENT', moduleKey: 'partnership_management' },
  { id: 'pm_revisions', label: 'Revision Requests', group: 'PARTNERSHIP MANAGEMENT', moduleKey: 'partnership_management' },
  { id: 'pm_approved', label: 'Approved Applications', group: 'PARTNERSHIP MANAGEMENT', moduleKey: 'partnership_management' },
  { id: 'pm_rejected', label: 'Rejected Applications', group: 'PARTNERSHIP MANAGEMENT', moduleKey: 'partnership_management' },
  { id: 'pm_payments', label: 'Payment Verification', group: 'PARTNERSHIP MANAGEMENT', moduleKey: 'partnership_management' },
  { id: 'pm_activation', label: 'Partner Activation', group: 'PARTNERSHIP MANAGEMENT', moduleKey: 'partnership_management' },
  { id: 'pm_history', label: 'Partner History', group: 'PARTNERSHIP MANAGEMENT', moduleKey: 'partnership_management' },
  { id: 'pm_audit_logs', label: 'Audit Logs', group: 'PARTNERSHIP MANAGEMENT', moduleKey: 'partnership_management' },
  { id: 'affiliate_center', label: 'Pusat Pengawasan Affiliate', group: 'PARTNERSHIP MANAGEMENT', moduleKey: 'affiliate_center' },
  { id: 'users', label: 'Users', group: 'GENERAL MANAGEMENT', moduleKey: 'users' },
  { id: 'customers', label: 'Customers', group: 'GENERAL MANAGEMENT', moduleKey: 'customers' },
  { id: 'partners', label: 'Partners', group: 'GENERAL MANAGEMENT', moduleKey: 'partners' },
  { id: 'distributors', label: 'Legacy Distributors (Archive)', group: 'GENERAL MANAGEMENT', moduleKey: 'distributors' },
  { id: 'hubs', label: 'DGOINKS Hubs', group: 'GENERAL MANAGEMENT', moduleKey: 'hubs' },
  { id: 'resellers', label: 'Affiliate Resellers', group: 'GENERAL MANAGEMENT', moduleKey: 'resellers' },
  { id: 'hub_package_settings', label: 'Pengaturan Paket DGOINKS HUB', group: 'PARTNERSHIP MANAGEMENT', moduleKey: 'reseller_packages' },
  { id: 'suppliers', label: 'Suppliers', group: 'GENERAL MANAGEMENT', moduleKey: 'suppliers' },
  { id: 'pricing_overview', label: 'Ringkasan Produk', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_master', label: 'Daftar Produk', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_wizard', label: 'Tambah Produk', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_categories', label: 'Kategori Produk', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_brands', label: 'Merek dan Pemasok', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_sources', label: 'Sumber Produk', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_suppliers', label: 'Data Pemasok dan UMKM', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_hpp', label: 'HPP dan Biaya Modal', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_retail', label: 'Pengaturan Harga', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_hub', label: 'Harga Pengadaan Hub', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_central_stock', label: 'Persediaan Pusat', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_hub_stock', label: 'Persediaan DGOINKS HUB', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_stock_ledger', label: 'Mutasi Stok', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_stock_opname', label: 'Stok Opname', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_promos', label: 'Promosi dan Diskon', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_margins', label: 'Analisis Margin', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_calculator', label: 'Kalkulator Harga', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_bundles', label: 'Paket dan Bundling Produk', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_feasibility', label: 'Pemeriksaan Kelayakan Harga', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_history', label: 'Riwayat Perubahan', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_approvals', label: 'Persetujuan Harga', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'pricing_policy', label: 'Pengaturan Kebijakan Harga', group: 'PRODUCT & PRICING MANAGEMENT', moduleKey: 'pricing_management' },
  { id: 'products', label: 'Products', group: 'PRODUCT & OPERATIONS', moduleKey: 'products' },
  { id: 'categories', label: 'Categories', group: 'PRODUCT & OPERATIONS', moduleKey: 'categories' },
  { id: 'inventory', label: 'Inventory', group: 'PRODUCT & OPERATIONS', moduleKey: 'inventory' },
  { id: 'warehouses', label: 'Warehouses', group: 'PRODUCT & OPERATIONS', moduleKey: 'warehouses' },
  { id: 'transfers', label: 'Stock Transfers', group: 'PRODUCT & OPERATIONS', moduleKey: 'transfers' },
  { id: 'purchase_orders', label: 'Purchase Orders', group: 'PRODUCT & OPERATIONS', moduleKey: 'purchase_orders' },
  { id: 'orders', label: 'Customer Orders', group: 'PRODUCT & OPERATIONS', moduleKey: 'orders' },
  { id: 'fulfillment', label: 'Fulfillment', group: 'PRODUCT & OPERATIONS', moduleKey: 'fulfillment' },
  { id: 'returns', label: 'Returns', group: 'PRODUCT & OPERATIONS', moduleKey: 'returns' },
  { id: 'commissions', label: 'Manajemen Komisi', group: 'FINANCE & PERFORMANCE', moduleKey: 'commissions' },
  { id: 'partner_wallet', label: 'Dompet Mitra', group: 'FINANCE & PERFORMANCE', moduleKey: 'finance' },
  { id: 'finance', label: 'Ringkasan Keuangan', group: 'FINANCE & PERFORMANCE', moduleKey: 'finance' },
  { id: 'settlements', label: 'Settlement & Rekonsiliasi', group: 'FINANCE & PERFORMANCE', moduleKey: 'finance' },
  { id: 'reconciliation', label: 'Pusat Rekonsiliasi', group: 'FINANCE & PERFORMANCE', moduleKey: 'reconciliation' },
  { id: 'reports', label: 'Reports & Analytics', group: 'FINANCE & PERFORMANCE', moduleKey: 'reports' },
  { id: 'roles', label: 'Roles & Permissions', group: 'SYSTEM MANAGEMENT', moduleKey: 'roles' },
  { id: 'audit_logs', label: 'Audit Trail', group: 'SYSTEM MANAGEMENT', moduleKey: 'audit_logs' },
  { id: 'activity_logs', label: 'Activity Monitoring', group: 'SYSTEM MANAGEMENT', moduleKey: 'activity_logs' },
  { id: 'notifications', label: 'Notifications', group: 'SYSTEM MANAGEMENT', moduleKey: 'notifications' },
  { id: 'communications', label: 'Communication Center', group: 'SYSTEM MANAGEMENT', moduleKey: 'communications' },
  { id: 'website_content', label: 'Website & Katalog Publik', group: 'SYSTEM MANAGEMENT', moduleKey: 'website_content' },
  { id: 'settings', label: 'System Settings', group: 'SYSTEM MANAGEMENT', moduleKey: 'settings' },
];

export interface BaselineRoleGrantSpec {
  roleCode: RoleCode;
  grants: Array<{ moduleKey: EnterpriseModuleKey; actionKey: EnterpriseActionKey; dataScope?: DataScopeType }>;
}

const ALL_MODULE_VIEW: Array<{ moduleKey: EnterpriseModuleKey; actionKey: EnterpriseActionKey }> =
  ENTERPRISE_MODULE_DEFINITIONS.map((m) => ({ moduleKey: m.key, actionKey: 'view' }));

/**
 * Baseline least-privilege RBAC seed for seeded enterprise roles.
 * Newly created custom roles NEVER receive grants automatically.
 */
export const BASELINE_ROLE_GRANTS: BaselineRoleGrantSpec[] = [
  {
    roleCode: 'super_admin',
    grants: ENTERPRISE_MODULE_DEFINITIONS.flatMap((m) =>
      m.actions.map((actionKey) => ({ moduleKey: m.key, actionKey, dataScope: 'all' as DataScopeType }))
    ),
  },
  {
    roleCode: 'admin',
    grants: ENTERPRISE_MODULE_DEFINITIONS.flatMap((m) =>
      m.actions
        .filter((a) => {
          // Only Super Admin may manage role-permission matrix or security settings or delete core items
          if (m.key === 'roles') return a === 'view';
          if (m.key === 'settings') return a === 'view' || a === 'update';
          return true;
        })
        .map((actionKey) => ({ moduleKey: m.key, actionKey, dataScope: 'all' as DataScopeType }))
    ),
  },
  {
    roleCode: 'inventory_manager',
    grants: [
      { moduleKey: 'dashboard', actionKey: 'view' },
      { moduleKey: 'bi_analytics', actionKey: 'view' },
      { moduleKey: 'products', actionKey: 'view' },
      { moduleKey: 'products', actionKey: 'create' },
      { moduleKey: 'products', actionKey: 'update' },
      { moduleKey: 'products', actionKey: 'manage' },
      { moduleKey: 'categories', actionKey: 'view' },
      { moduleKey: 'categories', actionKey: 'create' },
      { moduleKey: 'pricing_management', actionKey: 'view' },
      { moduleKey: 'pricing_management', actionKey: 'create' },
      { moduleKey: 'pricing_management', actionKey: 'update' },
      { moduleKey: 'inventory', actionKey: 'view' },
      { moduleKey: 'inventory', actionKey: 'update' },
      { moduleKey: 'inventory', actionKey: 'manage' },
      { moduleKey: 'warehouses', actionKey: 'view' },
      { moduleKey: 'warehouses', actionKey: 'create' },
      { moduleKey: 'warehouses', actionKey: 'update' },
      { moduleKey: 'warehouses', actionKey: 'manage' },
      { moduleKey: 'transfers', actionKey: 'view' },
      { moduleKey: 'transfers', actionKey: 'create' },
      { moduleKey: 'transfers', actionKey: 'approve' },
      { moduleKey: 'transfers', actionKey: 'reject' },
      { moduleKey: 'transfers', actionKey: 'manage' },
      { moduleKey: 'reports', actionKey: 'view' },
      { moduleKey: 'notifications', actionKey: 'view' },
      { moduleKey: 'notifications', actionKey: 'update' },
    ],
  },
  {
    roleCode: 'warehouse_manager',
    grants: [
      { moduleKey: 'dashboard', actionKey: 'view' },
      { moduleKey: 'bi_analytics', actionKey: 'view' },
      { moduleKey: 'inventory', actionKey: 'view' },
      { moduleKey: 'inventory', actionKey: 'update' },
      { moduleKey: 'warehouses', actionKey: 'view', dataScope: 'org' },
      { moduleKey: 'transfers', actionKey: 'view' },
      { moduleKey: 'transfers', actionKey: 'create' },
      { moduleKey: 'transfers', actionKey: 'manage' },
      { moduleKey: 'fulfillment', actionKey: 'view' },
      { moduleKey: 'fulfillment', actionKey: 'update' },
      { moduleKey: 'fulfillment', actionKey: 'manage' },
      { moduleKey: 'returns', actionKey: 'view' },
      { moduleKey: 'returns', actionKey: 'approve' },
      { moduleKey: 'returns', actionKey: 'reject' },
      { moduleKey: 'reports', actionKey: 'view' },
      { moduleKey: 'notifications', actionKey: 'view' },
      { moduleKey: 'notifications', actionKey: 'update' },
    ],
  },
  {
    roleCode: 'procurement_officer',
    grants: [
      { moduleKey: 'dashboard', actionKey: 'view' },
      { moduleKey: 'bi_analytics', actionKey: 'view' },
      { moduleKey: 'suppliers', actionKey: 'view' },
      { moduleKey: 'suppliers', actionKey: 'create' },
      { moduleKey: 'suppliers', actionKey: 'update' },
      { moduleKey: 'suppliers', actionKey: 'manage' },
      { moduleKey: 'purchase_orders', actionKey: 'view' },
      { moduleKey: 'purchase_orders', actionKey: 'create' },
      { moduleKey: 'purchase_orders', actionKey: 'approve' },
      { moduleKey: 'purchase_orders', actionKey: 'manage' },
      { moduleKey: 'products', actionKey: 'view' },
      { moduleKey: 'warehouses', actionKey: 'view' },
      { moduleKey: 'reports', actionKey: 'view' },
      { moduleKey: 'notifications', actionKey: 'view' },
      { moduleKey: 'notifications', actionKey: 'update' },
    ],
  },
  {
    roleCode: 'order_manager',
    grants: [
      { moduleKey: 'dashboard', actionKey: 'view' },
      { moduleKey: 'bi_analytics', actionKey: 'view' },
      { moduleKey: 'orders', actionKey: 'view' },
      { moduleKey: 'orders', actionKey: 'update' },
      { moduleKey: 'orders', actionKey: 'manage' },
      { moduleKey: 'reseller_packages', actionKey: 'view' },
      { moduleKey: 'reseller_packages', actionKey: 'update' },
      { moduleKey: 'fulfillment', actionKey: 'view' },
      { moduleKey: 'fulfillment', actionKey: 'update' },
      { moduleKey: 'fulfillment', actionKey: 'manage' },
      { moduleKey: 'returns', actionKey: 'view' },
      { moduleKey: 'returns', actionKey: 'approve' },
      { moduleKey: 'returns', actionKey: 'reject' },
      { moduleKey: 'returns', actionKey: 'manage' },
      { moduleKey: 'customers', actionKey: 'view' },
      { moduleKey: 'reports', actionKey: 'view' },
      { moduleKey: 'notifications', actionKey: 'view' },
      { moduleKey: 'notifications', actionKey: 'update' },
    ],
  },
  {
    roleCode: 'finance_officer',
    grants: [
      { moduleKey: 'dashboard', actionKey: 'view' },
      { moduleKey: 'bi_analytics', actionKey: 'view' },
      { moduleKey: 'bi_analytics', actionKey: 'export' },
      { moduleKey: 'orders', actionKey: 'view' },
      { moduleKey: 'orders', actionKey: 'approve' }, // authorized to verify payments
      { moduleKey: 'reseller_packages', actionKey: 'view' },
      { moduleKey: 'reseller_packages', actionKey: 'approve' },
      { moduleKey: 'reseller_packages', actionKey: 'export' },
      { moduleKey: 'partnership_management', actionKey: 'view' },
      { moduleKey: 'partnership_management', actionKey: 'approve' },
      { moduleKey: 'partnership_management', actionKey: 'export' },
      { moduleKey: 'affiliate_center', actionKey: 'view' },
      { moduleKey: 'affiliate_center', actionKey: 'update' },
      { moduleKey: 'affiliate_center', actionKey: 'approve' },
      { moduleKey: 'affiliate_center', actionKey: 'reject' },
      { moduleKey: 'affiliate_center', actionKey: 'export' },
      { moduleKey: 'finance', actionKey: 'view' },
      { moduleKey: 'finance', actionKey: 'create' },
      { moduleKey: 'finance', actionKey: 'update' },
      { moduleKey: 'finance', actionKey: 'approve' },
      { moduleKey: 'finance', actionKey: 'reject' },
      { moduleKey: 'finance', actionKey: 'export' },
      { moduleKey: 'commissions', actionKey: 'view' },
      { moduleKey: 'commissions', actionKey: 'create' },
      { moduleKey: 'commissions', actionKey: 'update' },
      { moduleKey: 'commissions', actionKey: 'approve' },
      { moduleKey: 'commissions', actionKey: 'reject' },
      { moduleKey: 'commissions', actionKey: 'export' },
      { moduleKey: 'reconciliation', actionKey: 'view' },
      { moduleKey: 'reconciliation', actionKey: 'create' },
      { moduleKey: 'reconciliation', actionKey: 'update' },
      { moduleKey: 'reconciliation', actionKey: 'approve' },
      { moduleKey: 'reconciliation', actionKey: 'export' },
      { moduleKey: 'pricing_management', actionKey: 'view' },
      { moduleKey: 'pricing_management', actionKey: 'update' },
      { moduleKey: 'pricing_management', actionKey: 'approve' },
      { moduleKey: 'pricing_management', actionKey: 'reject' },
      { moduleKey: 'pricing_management', actionKey: 'export' },
      { moduleKey: 'audit_logs', actionKey: 'view' },
      { moduleKey: 'reports', actionKey: 'view' },
      { moduleKey: 'reports', actionKey: 'export' },
      { moduleKey: 'notifications', actionKey: 'view' },
      { moduleKey: 'notifications', actionKey: 'update' },
    ],
  },
  {
    roleCode: 'reporting_officer',
    grants: [
      { moduleKey: 'dashboard', actionKey: 'view' },
      { moduleKey: 'bi_analytics', actionKey: 'view' },
      { moduleKey: 'bi_analytics', actionKey: 'export' },
      { moduleKey: 'reconciliation', actionKey: 'view' },
      { moduleKey: 'reports', actionKey: 'view' },
      { moduleKey: 'reports', actionKey: 'export' },
      { moduleKey: 'products', actionKey: 'view' },
      { moduleKey: 'inventory', actionKey: 'view' },
      { moduleKey: 'orders', actionKey: 'view' },
      { moduleKey: 'partners', actionKey: 'view' },
      { moduleKey: 'distributors', actionKey: 'view' },
      { moduleKey: 'hubs', actionKey: 'view' },
      { moduleKey: 'resellers', actionKey: 'view' },
    ],
  },
  {
    roleCode: 'director',
    grants: [
      { moduleKey: 'dashboard', actionKey: 'view' },
      { moduleKey: 'bi_analytics', actionKey: 'view' },
      { moduleKey: 'bi_analytics', actionKey: 'export' },
      { moduleKey: 'reconciliation', actionKey: 'view' },
      { moduleKey: 'reconciliation', actionKey: 'export' },
      { moduleKey: 'reports', actionKey: 'view' },
      { moduleKey: 'reports', actionKey: 'export' },
      { moduleKey: 'customers', actionKey: 'view' },
      { moduleKey: 'partners', actionKey: 'view' },
      { moduleKey: 'partnership_management', actionKey: 'view' },
      { moduleKey: 'affiliate_center', actionKey: 'view' },
      { moduleKey: 'distributors', actionKey: 'view' },
      { moduleKey: 'hubs', actionKey: 'view' },
      { moduleKey: 'resellers', actionKey: 'view' },
      { moduleKey: 'reseller_packages', actionKey: 'view' },
      { moduleKey: 'suppliers', actionKey: 'view' },
      { moduleKey: 'products', actionKey: 'view' },
      { moduleKey: 'inventory', actionKey: 'view' },
      { moduleKey: 'purchase_orders', actionKey: 'view' },
      { moduleKey: 'orders', actionKey: 'view' },
      { moduleKey: 'commissions', actionKey: 'view' },
      { moduleKey: 'finance', actionKey: 'view' },
      { moduleKey: 'audit_logs', actionKey: 'view' },
      { moduleKey: 'activity_logs', actionKey: 'view' },
      { moduleKey: 'notifications', actionKey: 'view' },
      { moduleKey: 'communications', actionKey: 'view' },
      { moduleKey: 'website_content', actionKey: 'view' },
    ],
  },
  {
    roleCode: 'ceo',
    grants: ENTERPRISE_MODULE_DEFINITIONS.flatMap(
      (m): Array<{ moduleKey: EnterpriseModuleKey; actionKey: EnterpriseActionKey; dataScope: DataScopeType }> => {
        if (m.key === 'roles' || m.key === 'settings') {
          return [{ moduleKey: m.key, actionKey: 'view', dataScope: 'all' }];
        }
        return m.actions
          .filter((a) => a === 'view' || a === 'export' || a === 'approve' || a === 'reject')
          .map((actionKey) => ({ moduleKey: m.key, actionKey, dataScope: 'all' }));
      }
    ),
  },
];

export const ALL_STAFF_ACCESSIBLE_MODULES = ALL_MODULE_VIEW;

export function isEnterpriseConsoleRole(
  roleCode: string | null | undefined,
  secondaryRoles?: string[]
): boolean {
  const allowed = new Set([
    'super_admin',
    'admin',
    'ceo',
    'director',
    'inventory_manager',
    'warehouse_manager',
    'procurement_officer',
    'order_manager',
    'finance_officer',
    'reporting_officer',
  ]);
  if (roleCode && allowed.has(roleCode)) return true;
  return Array.isArray(secondaryRoles) && secondaryRoles.some((r) => allowed.has(r));
}

export function evaluatePermissionFromGrants(
  roleCodes: string[],
  grants: Array<{ roleCode: string; moduleKey: string; actionKey: string }>,
  moduleKey: EnterpriseModuleKey,
  actionKey: EnterpriseActionKey
): boolean {
  if (roleCodes.includes('super_admin')) {
    return true;
  }
  const roleSet = new Set(roleCodes);
  return grants.some(
    (g) =>
      roleSet.has(g.roleCode) &&
      g.moduleKey === moduleKey &&
      (g.actionKey === actionKey || g.actionKey === 'manage')
  );
}

/**
 * Checks whether an actor is allowed to modify target user's status or role.
 * Enforces anti-privilege-escalation and self-suspension protections.
 */
export function evaluateUserManagementAction(params: {
  actorUserId: string;
  actorRoleCode: string;
  targetUserId: string;
  targetCurrentRoleCode: string;
  nextRoleCode?: string | null;
  nextStatus?: string | null;
}): { allowed: boolean; reason?: string } {
  const {
    actorUserId,
    actorRoleCode,
    targetUserId,
    targetCurrentRoleCode,
    nextRoleCode,
    nextStatus,
  } = params;

  const isActorSuper = actorRoleCode === 'super_admin';
  const isActorAdmin = actorRoleCode === 'admin' || isActorSuper;

  if (!isActorAdmin) {
    return {
      allowed: false,
      reason: 'Only authorized administrators may manage user accounts.',
    };
  }

  if (actorUserId === targetUserId && nextStatus === 'suspended') {
    return {
      allowed: false,
      reason: 'You cannot suspend your own active session.',
    };
  }

  if (!isActorSuper && targetCurrentRoleCode === 'super_admin') {
    return {
      allowed: false,
      reason: 'Admins cannot modify or suspend a Super Admin account.',
    };
  }

  if (nextRoleCode) {
    if (!isActorSuper && (nextRoleCode === 'super_admin' || nextRoleCode === 'admin')) {
      return {
        allowed: false,
        reason: 'Only Super Admin may assign Admin or Super Admin roles.',
      };
    }
  }

  if (nextStatus === 'suspended' && !isActorSuper) {
    return {
      allowed: false,
      reason: 'Only Super Admin may suspend user accounts.',
    };
  }

  return { allowed: true };
}

export type SalesPeriodPreset = 'today' | 'week' | 'month' | 'year' | 'custom';

export interface DateWindowBounds {
  preset: SalesPeriodPreset;
  startIso: string;
  endIso: string;
  label: string;
}

export function resolveDateRangeWindow(
  presetRaw: string | undefined,
  customFrom?: string,
  customTo?: string,
  nowDate: Date = new Date()
): DateWindowBounds {
  const preset: SalesPeriodPreset =
    presetRaw === 'today' ||
    presetRaw === 'week' ||
    presetRaw === 'month' ||
    presetRaw === 'year' ||
    presetRaw === 'custom'
      ? presetRaw
      : 'month';

  const endOfToday = new Date(
    Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate(), 23, 59, 59, 999)
  );

  if (preset === 'custom' && customFrom && customTo) {
    const startMs = Date.parse(`${customFrom.slice(0, 10)}T00:00:00.000Z`);
    const endMs = Date.parse(`${customTo.slice(0, 10)}T23:59:59.999Z`);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && startMs <= endMs) {
      return {
        preset: 'custom',
        startIso: new Date(startMs).toISOString(),
        endIso: new Date(endMs).toISOString(),
        label: `${customFrom.slice(0, 10)} to ${customTo.slice(0, 10)}`,
      };
    }
  }

  if (preset === 'today') {
    const startToday = new Date(
      Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate(), 0, 0, 0, 0)
    );
    return {
      preset: 'today',
      startIso: startToday.toISOString(),
      endIso: endOfToday.toISOString(),
      label: 'Today',
    };
  }

  if (preset === 'week') {
    const startWeek = new Date(endOfToday.getTime() - 6 * 24 * 60 * 60 * 1000);
    startWeek.setUTCHours(0, 0, 0, 0);
    return {
      preset: 'week',
      startIso: startWeek.toISOString(),
      endIso: endOfToday.toISOString(),
      label: 'Last 7 Days',
    };
  }

  if (preset === 'year') {
    const startYear = new Date(Date.UTC(nowDate.getUTCFullYear(), 0, 1, 0, 0, 0, 0));
    return {
      preset: 'year',
      startIso: startYear.toISOString(),
      endIso: endOfToday.toISOString(),
      label: 'This Year',
    };
  }

  const startMonth = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), 1, 0, 0, 0, 0));
  return {
    preset: 'month',
    startIso: startMonth.toISOString(),
    endIso: endOfToday.toISOString(),
    label: 'This Month',
  };
}

export interface OrderFinanceInput {
  id: string;
  orderNumber: string;
  orderStatus: string;
  totalAmount: number;
  currency: string;
  buyerUserId: string | null;
  orderChannel: string;
  createdAt: string;
}

export interface PaymentFinanceInput {
  orderId: string;
  paymentStatus: string;
  amountPaid: number;
}

export interface SalesPerformanceSummary {
  periodLabel: string;
  ordersCount: number;
  verifiedPaidOrdersCount: number;
  pendingPaymentOrdersCount: number;
  cancelledOrReturnedCount: number;
  grossOrderValue: number;
  verifiedRevenue: number;
  pendingPaymentValue: number;
  cancelledOrderValue: number;
  currency: string;
  dailySeries: Array<{
    date: string;
    ordersCount: number;
    grossAmount: number;
    verifiedRevenue: number;
  }>;
  statusBreakdown: Array<{
    status: string;
    count: number;
    amount: number;
  }>;
}

/**
 * Pure financial accuracy calculator:
 * - Gross Order Value excludes cancelled & returned orders.
 * - Verified Revenue ONLY includes orders that are NOT cancelled/returned AND have paymentStatus === 'paid'.
 * - Deduplicates payments by taking the verified paid status per orderId so transactions are never double-counted.
 */
export function computeEnterpriseSalesMetrics(
  orderRows: OrderFinanceInput[],
  paymentRows: PaymentFinanceInput[],
  periodLabel: string
): SalesPerformanceSummary {
  const paymentMap = new Map<string, { isPaid: boolean; amountPaid: number }>();
  for (const pay of paymentRows) {
    const existing = paymentMap.get(pay.orderId);
    const paidThisRow = pay.paymentStatus === 'paid';
    const nextAmount = paidThisRow ? Math.max(0, Number(pay.amountPaid || 0)) : 0;
    if (!existing) {
      paymentMap.set(pay.orderId, { isPaid: paidThisRow, amountPaid: nextAmount });
    } else {
      paymentMap.set(pay.orderId, {
        isPaid: existing.isPaid || paidThisRow,
        amountPaid: Math.max(existing.amountPaid, nextAmount),
      });
    }
  }

  let grossOrderValue = 0;
  let verifiedRevenue = 0;
  let pendingPaymentValue = 0;
  let cancelledOrderValue = 0;
  let verifiedPaidOrdersCount = 0;
  let pendingPaymentOrdersCount = 0;
  let cancelledOrReturnedCount = 0;

  const dailyMap = new Map<
    string,
    { date: string; ordersCount: number; grossAmount: number; verifiedRevenue: number }
  >();
  const statusMap = new Map<string, { status: string; count: number; amount: number }>();

  for (const ord of orderRows) {
    const total = Math.max(0, Number(ord.totalAmount || 0));
    const isExcluded = ord.orderStatus === 'cancelled' || ord.orderStatus === 'returned';
    const payInfo = paymentMap.get(ord.id);
    const isPaid = !isExcluded && Boolean(payInfo?.isPaid);
    const verifiedOrderAmount = isPaid
      ? payInfo!.amountPaid > 0
        ? Math.min(total, payInfo!.amountPaid)
        : total
      : 0;

    const statusEntry = statusMap.get(ord.orderStatus) ?? {
      status: ord.orderStatus,
      count: 0,
      amount: 0,
    };
    statusEntry.count += 1;
    statusEntry.amount += total;
    statusMap.set(ord.orderStatus, statusEntry);

    if (isExcluded) {
      cancelledOrReturnedCount += 1;
      cancelledOrderValue += total;
    } else {
      grossOrderValue += total;
      if (isPaid) {
        verifiedPaidOrdersCount += 1;
        verifiedRevenue += verifiedOrderAmount;
      } else {
        pendingPaymentOrdersCount += 1;
        pendingPaymentValue += total;
      }
    }

    const dayKey = ord.createdAt.slice(0, 10);
    const dayEntry = dailyMap.get(dayKey) ?? {
      date: dayKey,
      ordersCount: 0,
      grossAmount: 0,
      verifiedRevenue: 0,
    };
    dayEntry.ordersCount += 1;
    if (!isExcluded) {
      dayEntry.grossAmount += total;
      dayEntry.verifiedRevenue += verifiedOrderAmount;
    }
    dailyMap.set(dayKey, dayEntry);
  }

  const dailySeries = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
  const statusBreakdown = Array.from(statusMap.values()).sort((a, b) => b.count - a.count);

  return {
    periodLabel,
    ordersCount: orderRows.length,
    verifiedPaidOrdersCount,
    pendingPaymentOrdersCount,
    cancelledOrReturnedCount,
    grossOrderValue,
    verifiedRevenue,
    pendingPaymentValue,
    cancelledOrderValue,
    currency: orderRows[0]?.currency || 'IDR',
    dailySeries,
    statusBreakdown,
  };
}

/**
 * Formula-injection safe CSV serializer (RFC 4180 compliant + prefixes =,+,-,@,\t,\r).
 */
export function escapeCsvCell(raw: unknown): string {
  const str = raw == null ? '' : String(raw);
  const formulaSafe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

export function buildSafeCsvContent(
  headers: string[],
  rows: Array<Array<unknown>>
): string {
  const lines = [headers.map((h) => escapeCsvCell(h)).join(',')];
  for (const row of rows) {
    lines.push(row.map((cell) => escapeCsvCell(cell)).join(','));
  }
  return lines.join('\r\n');
}

export const SYSTEM_SETTING_GROUPS = [
  'company',
  'brand',
  'contact',
  'website',
  'catalog',
  'orders',
  'inventory',
  'notifications',
  'security',
] as const;
export type SystemSettingGroup = (typeof SYSTEM_SETTING_GROUPS)[number];

export interface DefaultSettingSpec {
  group: SystemSettingGroup;
  key: string;
  value: unknown;
  isSensitive: boolean;
}

export const DEFAULT_SYSTEM_SETTINGS: DefaultSettingSpec[] = [
  {
    group: 'company',
    key: 'company.legal_name',
    value: 'PT AINK JAYA SEJAHTERA',
    isSensitive: false,
  },
  {
    group: 'company',
    key: 'company.country',
    value: 'Indonesia',
    isSensitive: false,
  },
  {
    group: 'brand',
    key: 'brand.name',
    value: 'DGOINKS',
    isSensitive: false,
  },
  {
    group: 'brand',
    key: 'brand.tagline',
    value: 'Natural Goodness',
    isSensitive: false,
  },
  {
    group: 'contact',
    key: 'contact.support_status',
    value: 'Internal Portal Desk Active',
    isSensitive: false,
  },
  {
    group: 'website',
    key: 'website.default_language',
    value: 'id',
    isSensitive: false,
  },
  {
    group: 'catalog',
    key: 'catalog.require_sku_uniqueness',
    value: true,
    isSensitive: false,
  },
  {
    group: 'orders',
    key: 'orders.manual_payment_verification',
    value: true,
    isSensitive: false,
  },
  {
    group: 'inventory',
    key: 'inventory.default_reorder_threshold',
    value: 10,
    isSensitive: false,
  },
  {
    group: 'notifications',
    key: 'notifications.in_app_admin_alerts',
    value: true,
    isSensitive: false,
  },
  {
    group: 'security',
    key: 'security.session_ttl_days',
    value: 7,
    isSensitive: true,
  },
  {
    group: 'security',
    key: 'security.require_super_admin_for_rbac_edits',
    value: true,
    isSensitive: true,
  },
];

export function formatSidebarGroupLabel(group: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') return group;
  switch (group) {
    case 'DASHBOARD':
      return 'DASBOR';
    case 'PRODUCT & PRICING MANAGEMENT':
      return 'MANAJEMEN PRODUK & HARGA';
    case 'PARTNERSHIP MANAGEMENT':
      return 'MANAJEMEN KEMITRAAN';
    case 'GENERAL MANAGEMENT':
      return 'MANAJEMEN UMUM';
    case 'PRODUCT & OPERATIONS':
      return 'PRODUK & OPERASIONAL';
    case 'FINANCE & PERFORMANCE':
      return 'KEUANGAN & KINERJA';
    case 'SYSTEM MANAGEMENT':
      return 'MANAJEMEN SISTEM';
    default:
      return group;
  }
}

export function formatModuleLabel(
  idOrKey: string,
  fallback: string,
  lang: 'id' | 'en' = 'id'
): string {
  if (lang === 'en') {
    const mapEn: Record<string, string> = {
      bi_analytics: 'Business Intelligence',
      partnership_management: 'Partnership Management',
      affiliate_center: 'Affiliate Oversight Center',
      resellers: 'Affiliate Resellers',
      reconciliation: 'Financial Reconciliation',
      commissions: 'Commission Management',
      partner_wallet: 'Partner Wallets',
      finance: 'Finance Summary',
      settlements: 'Settlement & Reconciliation',
      activity_logs: 'Activity Monitoring',
      communications: 'Communication Center',
      hub_package_settings: 'DGOINKS HUB Package Settings',
      pricing_master: 'Products & Pricing',
      pricing_sources: 'Product Sources',
      pricing_suppliers: 'Suppliers & UMKM Partners',
      pricing_categories: 'Product Categories',
      pricing_hpp: 'COGS (HPP) & Product Costs',
      pricing_calculator: 'Price & Margin Calculator',
      pricing_hub: 'DGOINKS HUB Procurement Pricing',
      pricing_retail: 'Official Retail Pricing',
      pricing_promos: 'Promotions & Discounts',
      pricing_bundles: 'Packages & Bundles',
      pricing_feasibility: 'Pricing Feasibility Check',
      pricing_margins: 'Margin Analytics',
      pricing_history: 'Price Change History',
      pricing_approvals: 'Price Approvals',
      pricing_policy: 'Pricing Policy Settings',
    };
    return mapEn[idOrKey] ?? fallback;
  }
  const mapId: Record<string, string> = {
    overview: 'Beranda',
    dashboard: 'Beranda',
    bi_analytics: 'Business Intelligence',
    pricing_management: 'Produk dan Harga',
    pricing_overview: 'Ringkasan Produk',
    pricing_master: 'Daftar Produk',
    pricing_wizard: 'Tambah Produk',
    pricing_sources: 'Sumber Produk',
    pricing_brands: 'Merek dan Pemasok',
    pricing_suppliers: 'Data Pemasok dan UMKM',
    pricing_categories: 'Kategori Produk',
    pricing_hpp: 'HPP dan Biaya Modal',
    pricing_calculator: 'Kalkulator Harga',
    pricing_hub: 'Harga Pengadaan Hub',
    pricing_retail: 'Pengaturan Harga',
    pricing_central_stock: 'Persediaan Pusat',
    pricing_hub_stock: 'Persediaan DGOINKS HUB',
    pricing_stock_ledger: 'Mutasi Stok',
    pricing_stock_opname: 'Stok Opname',
    pricing_promos: 'Promosi dan Diskon',
    pricing_bundles: 'Paket dan Bundling Produk',
    pricing_feasibility: 'Pemeriksaan Kelayakan Harga',
    pricing_margins: 'Analisis Margin',
    pricing_history: 'Riwayat Perubahan',
    pricing_approvals: 'Persetujuan Harga',
    pricing_policy: 'Pengaturan Kebijakan Harga',
    partnership_management: 'Manajemen Kemitraan',
    pm_all: 'Semua Pengajuan',
    pm_resellers: 'Pengajuan Affiliate Reseller',
    pm_hubs: 'Pengajuan DGOINKS Hub',
    pm_distributors: 'Pengajuan Distributor',
    pm_suppliers: 'Pengajuan Supplier',
    pm_pending: 'Menunggu Tinjauan',
    pm_revisions: 'Permintaan Revisi',
    pm_approved: 'Pengajuan Disetujui',
    pm_rejected: 'Pengajuan Ditolak',
    pm_payments: 'Verifikasi Pembayaran',
    pm_activation: 'Aktivasi Mitra',
    pm_history: 'Riwayat Mitra',
    pm_audit_logs: 'Log Audit Kemitraan',
    affiliate_center: 'Pusat Pengawasan Affiliate',
    users: 'Pengguna',
    customers: 'Pelanggan',
    partners: 'Mitra',
    distributors: 'Distributor',
    hubs: 'DGOINKS Hub',
    resellers: 'Affiliate Reseller',
    reseller_packages: 'Arsip Paket Reseller Lama',
    hub_package_settings: 'Pengaturan Paket DGOINKS HUB',
    suppliers: 'Pemasok',
    products: 'Produk',
    categories: 'Kategori Produk',
    inventory: 'Inventaris',
    warehouses: 'Gudang',
    transfers: 'Transfer Stok',
    purchase_orders: 'Purchase Order (PO)',
    orders: 'Pesanan Pelanggan',
    fulfillment: 'Pemenuhan & Pengiriman',
    returns: 'Retur & Pengembalian',
    commissions: 'Manajemen Komisi',
    partner_wallet: 'Dompet Mitra',
    finance: 'Ringkasan Keuangan',
    settlements: 'Pencairan & Rekonsiliasi',
    reconciliation: 'Pusat Rekonsiliasi Keuangan',
    reports: 'Pusat Pelaporan Lanjutan',
    roles: 'Peran & Hak Akses',
    audit_logs: 'Jejak Audit',
    activity_logs: 'Monitoring Aktivitas',
    notifications: 'Pusat Notifikasi',
    communications: 'Pusat Komunikasi & Integrasi',
    website_content: 'Konten Website & Katalog Publik',
    settings: 'Pengaturan Sistem',
  };
  return mapId[idOrKey] ?? fallback;
}

export function formatModuleDescription(
  key: string,
  fallback: string,
  lang: 'id' | 'en' = 'id'
): string {
  if (lang === 'en') return fallback;
  const mapId: Record<string, string> = {
    dashboard: '17 KPI eksekutif terverifikasi, analitik penjualan, dan peringatan prioritas.',
    bi_analytics: 'Analitik Pelanggan, Mitra, Penjualan, Produk, Persediaan, serta Komisi & Dompet Mitra berbasis database.',
    partnership_management: 'Verifikasi pengajuan kemitraan terpadu, pembayaran biaya daftar Rp50.000 Affiliate Reseller, aktivasi peran ganda, dan jejak audit.',
    affiliate_center: 'Pusat pengawasan 18 menu Super Admin: pendaftaran Affiliate, pembayaran Rp50.000, aktivasi, pelacakan 8 tahap, komisi 5%, dompet, pencairan, anti-fraud & kesehatan DB.',
    users: 'Direktori akun terpusat, aktivasi, penangguhan, dan pengaturan peran yang diizinkan.',
    customers: 'Profil pelanggan terdaftar, pencarian ID Member, atribusi referral, dan riwayat pesanan.',
    partners: 'Pengajuan kemitraan terpadu, proses peninjauan, dan riwayat persetujuan.',
    distributors: 'Profil distributor regional, tautan Hub, gudang, dan volume pesanan.',
    hubs: 'Titik layanan Hub lokal, koordinat terverifikasi, stok, dan jaringan reseller.',
    resellers: 'Direktori Affiliate Reseller resmi tanpa stok, tautan promosi, dan komisi penjualan.',
    reseller_packages: 'Arsip historis paket reseller lama (model baru adalah Affiliate Reseller tanpa stok).',
    hub_package_settings: 'Pengaturan komposisi produk paket tunggal DGOINKS HUB PARTNER senilai tepat Rp500.000 oleh Administrator.',
    suppliers: 'Akun pemasok bahan baku alami dan barang jadi yang terverifikasi.',
    products: 'SKU katalog, varian, harga bertingkat, deskripsi, dan status publikasi.',
    categories: 'Taksonomi produk dan pengelompokan kategori katalog.',
    inventory: 'Saldo stok multi-gudang, buku besar pergerakan stok, dan penyesuaian.',
    warehouses: 'Daftar gudang utama, gudang distributor, DGOINKS Hub, beserta operatornya.',
    transfers: 'Permintaan transfer antargudang, persetujuan, pengiriman, dan penerimaan.',
    purchase_orders: 'Alur pengadaan ke pemasok dan pencatatan penerimaan barang.',
    orders: 'Administrasi pesanan terpusat, verifikasi pembayaran, dan kontrol status.',
    fulfillment: 'Pengambilan barang di gudang, pengemasan, pengiriman kurir, dan pelacakan.',
    returns: 'Pengajuan retur, pemeriksaan fisik barang, dan penentuan tindak lanjut stok.',
    commissions: 'Kebijakan komisi terverifikasi, antrean pemeriksaan, dan riwayat persetujuan (MLM dilarang).',
    finance: 'Dompet mitra berbasis ledger, penyesuaian saldo, persiapan pencairan, dan rekonsiliasi.',
    reconciliation: 'Pemeriksaan otomatis 10 aturan ketidaksesuaian antar pesanan, pembayaran, komisi, ledger, dan settlement.',
    reports: '17 laporan operasional & keuangan lengkap dengan filter terperinci, ekspor CSV aman, dan PDF resmi.',
    roles: 'Matriks kontrol akses (RBAC) terpusat di server berdasarkan modul, aksi, dan cakupan.',
    audit_logs: 'Catatan permanen aktivitas administrasi, katalog, inventaris, dan perubahan hak akses.',
    activity_logs: 'Catatan pemantauan aktivitas keamanan, autentikasi, bisnis, ekspor laporan, dan integrasi.',
    notifications: 'Pusat pemberitahuan resmi, filter kategori, status baca, dan preferensi notifikasi.',
    communications: 'Konfigurasi Email/WhatsApp Business, template, antrean pengiriman, log retry, consent, & Cloudinary.',
    website_content: 'Kelola banner beranda, halaman profil/komitmen/kebijakan publik, kategori katalog, produk unggulan, FAQ, kontak, dan SEO Google.',
    settings: 'Pengaturan terlindungi untuk profil perusahaan, katalog, pesanan, dan keamanan.',
  };
  return mapId[key] ?? fallback;
}

export function formatActionKeyLabel(action: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') return action;
  switch (action) {
    case 'view':
      return 'Lihat';
    case 'create':
      return 'Buat';
    case 'update':
      return 'Ubah';
    case 'delete':
      return 'Hapus';
    case 'approve':
      return 'Setujui';
    case 'reject':
      return 'Tolak';
    case 'export':
      return 'Ekspor';
    case 'manage':
      return 'Kelola';
    default:
      return action;
  }
}

export function formatDataScopeLabel(scope: string, lang: 'id' | 'en' = 'id'): string {
  if (lang === 'en') return scope;
  switch (scope) {
    case 'all':
      return 'Semua Data';
    case 'org':
      return 'Unit / Wilayah';
    case 'own':
      return 'Milik Sendiri';
    default:
      return scope;
  }
}

export function formatSalesPeriodLabel(
  preset: string,
  fallback: string,
  lang: 'id' | 'en' = 'id'
): string {
  if (lang === 'en') return fallback;
  switch (preset) {
    case 'today':
      return 'Hari Ini';
    case 'week':
      return '7 Hari Terakhir';
    case 'month':
      return 'Bulan Ini';
    case 'year':
      return 'Tahun Ini';
    case 'custom':
      return fallback.replace(' to ', ' s/d ');
    default:
      return fallback;
  }
}
