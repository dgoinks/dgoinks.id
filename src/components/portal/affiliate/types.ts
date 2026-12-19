import type { ProductRecord } from '../../../shared/ecosystem';

export interface AffiliateProfileSummary {
  id: string;
  affiliateCode: string;
  activationStatus: string;
  totalClicks: number;
  totalOrders: number;
  totalAttributedSales: number;
  conversionRatePct?: number;
  totalCommissionEarned: number;
  availableForPayout: number;
  pendingCommissionBalance?: number;
  approvedCommissionBalance?: number;
  paidCommissionBalance?: number;
  guestOrdersCount?: number;
  memberOrdersCount?: number;
  totalPaidOut: number;
  committedPayouts: number;
  activeReservedPayouts?: number;
  defaultChannel: string | null;
  bio: string | null;
  activatedAt: string | null;
}

export interface AffiliateWalletLedgerItem {
  id: string;
  entryType?: string;
  transactionType?: string;
  direction?: 'credit' | 'debit' | string;
  amount: number;
  balanceAfter?: number;
  balanceAfterAvailable?: number;
  referenceType: string | null;
  referenceId: string | null;
  description: string | null;
  createdAt: string;
}

export interface AffiliateWalletSummary {
  walletNumber: string | null;
  availableBalance: number;
  pendingBalance: number;
  reservedBalance: number;
  totalCredited: number;
  totalPaidOut: number;
  ledgerEntries: AffiliateWalletLedgerItem[];
}

export interface AffiliateBankProfile {
  bankName: string;
  bankAccountNumber: string;
  bankAccountHolder: string;
  verificationStatus?: 'UNSET' | 'PENDING' | 'VERIFIED' | 'REJECTED' | string;
  verifiedAt?: string | null;
  verificationNote?: string | null;
}

export interface AffiliateLinkItem {
  id: string;
  productId: string | null;
  linkCode: string;
  linkType: string;
  title: string;
  targetPath: string;
  sharePath: string;
  qrDataUrl: string | null;
  clicksCount: number;
  ordersCount: number;
  attributedSalesAmount: number;
  conversionRatePct?: number;
  isActive: boolean;
  createdAt: string;
}

export interface AffiliateClickItem {
  id: string;
  linkCode: string;
  productId?: string | null;
  linkTitle?: string;
  ipHash: string | null;
  referer: string | null;
  targetPath: string;
  createdAt: string;
}

export interface AffiliateOrderItem {
  id: string;
  orderNumber: string;
  orderStatus: string;
  fulfillmentStatus?: string | null;
  paymentStatus: string;
  customerType?: 'guest' | 'member';
  subtotalAmount: number;
  discountAmount?: number | null;
  shippingCostAmount?: number | null;
  totalAmount: number;
  affiliateCode: string | null;
  cityLabel: string;
  itemsCount?: number;
  totalQuantity?: number;
  productsSummary?: string;
  primaryProductId?: string | null;
  commissionStatus?: string | null;
  commissionAmount?: number | null;
  commissionBaseAmount?: number | null;
  commissionRateBps?: number | null;
  createdAt: string;
}

export interface AffiliateCommissionItem {
  id: string;
  commissionNumber: string;
  sourceOrderNumber: string;
  customerType?: 'guest' | 'member';
  eligibleBaseAmount: number;
  excludedAmount?: number | null;
  refundedAmount?: number | null;
  rateBpsApplied?: number | null;
  calculationBasis?: string | null;
  breakdownJson?: string | null;
  commissionAmount: number;
  status: string;
  canonicalStatus?: string | null;
  paidAt?: string | null;
  payoutRequestId?: string | null;
  calculatedAt: string;
}

export interface AffiliatePayoutItem {
  id: string;
  payoutNumber: string;
  requestedAmount: number;
  bankName: string;
  bankAccountNumber: string;
  bankAccountHolder: string;
  status: string;
  paymentReference?: string | null;
  notes: string | null;
  createdAt: string;
  paidAt: string | null;
  processedAt?: string | null;
}

export interface AffiliateCatalogProductItem {
  id: string;
  name: string;
  slug: string;
  sku: string | null;
  priceAmount: number | null;
  unitLabel: string | null;
  imageUrl: string | null;
  shortDescription: string | null;
  description?: string | null;
  naturalIngredients?: string | null;
  verifiedBenefits?: string | null;
  intendedUse?: string | null;
  originInfo?: string | null;
  halalReference: string | null;
  categoryName?: string | null;
  availableStock?: number | null;
  affiliateEligible?: boolean;
  commissionRateBps?: number | null;
  commissionCalculationBasis?: string | null;
  commissionEligibilityStatus?: string | null;
  effectiveCommissionRateBps?: number;
  estimatedCommissionAmount?: number;
  clicksCount?: number;
  ordersCount?: number;
  attributedSalesAmount?: number;
  conversionRatePct?: number;
}

export interface AffiliatePromoMaterialItem {
  id: string;
  title: string;
  channel: string;
  caption: string;
}

export interface AffiliateOverviewData {
  baseUrl?: string | null;
  defaultCommissionRateBps?: number;
  settings?: {
    defaultCommissionRateBps: number;
    minimumPayoutIdr: number | null;
    minimumPayoutConfigured: boolean;
  };
  profile: AffiliateProfileSummary;
  wallet?: AffiliateWalletSummary;
  bankProfile?: AffiliateBankProfile;
  links: AffiliateLinkItem[];
  recentClicks: AffiliateClickItem[];
  orders: AffiliateOrderItem[];
  sales?: AffiliateOrderItem[];
  commissions: AffiliateCommissionItem[];
  payouts: AffiliatePayoutItem[];
  catalogProducts: AffiliateCatalogProductItem[];
  promotionalMaterials: AffiliatePromoMaterialItem[];
}

export function formatRp(amount: number | null | undefined): string {
  const num = Math.round(Number(amount || 0));
  if (num === 0) return 'Rp0';
  return `Rp ${num.toLocaleString('id-ID')}`;
}

export function formatShortDate(iso: string | null | undefined, lang: 'id' | 'en'): string {
  if (!iso) return '-';
  const parsed = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  return parsed.toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function mergeCatalogProducts(
  apiCatalog: AffiliateCatalogProductItem[],
  publicProducts: ProductRecord[]
): AffiliateCatalogProductItem[] {
  const pubMap = new Map(publicProducts.map((p) => [p.id, p]));
  return apiCatalog.map((item) => {
    const pub = pubMap.get(item.id);
    return {
      ...item,
      imageUrl: item.imageUrl || pub?.imageUrl || null,
      categoryName: item.categoryName || pub?.categoryName || null,
      description: item.description || pub?.description || null,
      naturalIngredients: item.naturalIngredients || pub?.naturalIngredients || null,
      verifiedBenefits: item.verifiedBenefits || pub?.verifiedBenefits || null,
      intendedUse: item.intendedUse || pub?.intendedUse || null,
      originInfo: item.originInfo || pub?.originInfo || null,
      halalReference: item.halalReference || pub?.halalReference || null,
      affiliateEligible:
        typeof item.affiliateEligible === 'boolean'
          ? item.affiliateEligible
          : Boolean(pub?.affiliateEligible),
      commissionRateBps:
        item.commissionRateBps !== undefined ? item.commissionRateBps : pub?.commissionRateBps ?? null,
      commissionEligibilityStatus:
        item.commissionEligibilityStatus || pub?.commissionEligibilityStatus || null,
      availableStock:
        typeof item.availableStock === 'number'
          ? item.availableStock
          : typeof pub?.availableStock === 'number'
            ? pub.availableStock
            : null,
    };
  });
}

export async function shareAffiliateLink(params: {
  title: string;
  text: string;
  url: string;
  onFallbackCopy: () => void;
}): Promise<'shared' | 'copied'> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: params.title,
        text: params.text,
        url: params.url,
      });
      return 'shared';
    } catch {
      // User cancelled native share or browser refused -> fallback to clipboard
    }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    await navigator.clipboard.writeText(`${params.text} ${params.url}`.trim()).catch(() => undefined);
  }
  params.onFallbackCopy();
  return 'copied';
}
