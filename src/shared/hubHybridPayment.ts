import crypto from 'node:crypto';

export type HubPaymentVerificationStatus =
  | 'UNCONFIGURED'
  | 'PENDING_VERIFICATION'
  | 'VERIFIED'
  | 'REJECTED';

export interface HubActivePaymentMethods {
  cash: boolean;
  qris_manual: boolean;
  bank_transfer: boolean;
  cod: boolean;
}

export interface HubPaymentProfileSnapshot {
  bankName: string | null;
  accountNumber: string | null;
  accountHolder: string | null;
  qrisMerchantId: string | null;
  qrisPayload: string | null;
  qrisImageUrl: string | null;
  isPersonalAccount: boolean;
  methods: HubActivePaymentMethods;
}

export function maskBankAccountNumber(raw: string | null | undefined): string | null {
  const cleaned = String(raw ?? '').trim();
  if (!cleaned) return null;
  if (cleaned.length <= 4) return '****';
  const last4 = cleaned.slice(-4);
  return `${'*'.repeat(Math.min(10, cleaned.length - 4))}${last4}`;
}

export function normalizeHubPaymentVerificationStatus(
  raw: string | null | undefined
): HubPaymentVerificationStatus {
  const upper = String(raw ?? 'UNCONFIGURED').trim().toUpperCase();
  if (
    upper === 'UNCONFIGURED' ||
    upper === 'PENDING_VERIFICATION' ||
    upper === 'VERIFIED' ||
    upper === 'REJECTED'
  ) {
    return upper;
  }
  return 'UNCONFIGURED';
}

export function parseHubPaymentMethods(
  rawJson: string | null | undefined,
  cashPaymentEnabled = false
): HubActivePaymentMethods {
  const defaults: HubActivePaymentMethods = {
    cash: Boolean(cashPaymentEnabled),
    qris_manual: true,
    bank_transfer: true,
    cod: true,
  };
  if (!rawJson) return defaults;
  try {
    const parsed = JSON.parse(rawJson) as Partial<Record<keyof HubActivePaymentMethods, unknown>>;
    return {
      cash: parsed.cash !== undefined ? Boolean(parsed.cash) : defaults.cash,
      qris_manual:
        parsed.qris_manual !== undefined ? Boolean(parsed.qris_manual) : defaults.qris_manual,
      bank_transfer:
        parsed.bank_transfer !== undefined
          ? Boolean(parsed.bank_transfer)
          : defaults.bank_transfer,
      cod: parsed.cod !== undefined ? Boolean(parsed.cod) : defaults.cod,
    };
  } catch {
    return defaults;
  }
}

export function validateHubPaymentProfileInput(input: {
  paymentBankName?: string | null;
  paymentAccountNumber?: string | null;
  paymentAccountHolder?: string | null;
  paymentQrisMerchantId?: string | null;
  paymentQrisPayload?: string | null;
  paymentQrisImageUrl?: string | null;
  paymentMethods?: Partial<HubActivePaymentMethods>;
  paymentIsPersonalAccount?: boolean;
}): {
  valid: boolean;
  message?: string;
  normalized: {
    paymentBankName: string | null;
    paymentAccountNumber: string | null;
    paymentAccountHolder: string | null;
    paymentQrisMerchantId: string | null;
    paymentQrisPayload: string | null;
    paymentQrisImageUrl: string | null;
    paymentMethods: HubActivePaymentMethods;
    paymentIsPersonalAccount: boolean;
  };
} {
  const bankName = String(input.paymentBankName ?? '').trim() || null;
  const acctNumRaw = String(input.paymentAccountNumber ?? '').replace(/\s+/g, '').trim();
  const acctHolder = String(input.paymentAccountHolder ?? '').trim() || null;
  const qrisMerchantId = String(input.paymentQrisMerchantId ?? '').trim() || null;
  const qrisPayload = String(input.paymentQrisPayload ?? '').trim() || null;
  const qrisImageUrl = String(input.paymentQrisImageUrl ?? '').trim() || null;
  const isPersonal = Boolean(input.paymentIsPersonalAccount);

  const methods: HubActivePaymentMethods = {
    cash: Boolean(input.paymentMethods?.cash ?? false),
    qris_manual:
      input.paymentMethods?.qris_manual !== undefined
        ? Boolean(input.paymentMethods.qris_manual)
        : Boolean(qrisMerchantId || qrisPayload || qrisImageUrl),
    bank_transfer:
      input.paymentMethods?.bank_transfer !== undefined
        ? Boolean(input.paymentMethods.bank_transfer)
        : Boolean(bankName && acctNumRaw),
    cod: input.paymentMethods?.cod !== undefined ? Boolean(input.paymentMethods.cod) : true,
  };

  if (methods.bank_transfer) {
    if (!bankName || bankName.length < 2) {
      return {
        valid: false,
        message: 'Nama bank resmi Hub wajib diisi saat metode Transfer Bank diaktifkan.',
        normalized: {
          paymentBankName: bankName,
          paymentAccountNumber: acctNumRaw || null,
          paymentAccountHolder: acctHolder,
          paymentQrisMerchantId: qrisMerchantId,
          paymentQrisPayload: qrisPayload,
          paymentQrisImageUrl: qrisImageUrl,
          paymentMethods: methods,
          paymentIsPersonalAccount: isPersonal,
        },
      };
    }
    if (!/^[0-9]{6,24}$/.test(acctNumRaw)) {
      return {
        valid: false,
        message: 'Nomor rekening Hub harus berupa 6–24 digit angka yang valid.',
        normalized: {
          paymentBankName: bankName,
          paymentAccountNumber: acctNumRaw || null,
          paymentAccountHolder: acctHolder,
          paymentQrisMerchantId: qrisMerchantId,
          paymentQrisPayload: qrisPayload,
          paymentQrisImageUrl: qrisImageUrl,
          paymentMethods: methods,
          paymentIsPersonalAccount: isPersonal,
        },
      };
    }
    if (!acctHolder || acctHolder.length < 3) {
      return {
        valid: false,
        message: 'Nama pemilik rekening resmi Hub wajib diisi (minimal 3 karakter).',
        normalized: {
          paymentBankName: bankName,
          paymentAccountNumber: acctNumRaw || null,
          paymentAccountHolder: acctHolder,
          paymentQrisMerchantId: qrisMerchantId,
          paymentQrisPayload: qrisPayload,
          paymentQrisImageUrl: qrisImageUrl,
          paymentMethods: methods,
          paymentIsPersonalAccount: isPersonal,
        },
      };
    }
  }

  if (methods.qris_manual && !qrisMerchantId && !qrisPayload && !qrisImageUrl) {
    return {
      valid: false,
      message: 'ID Merchant QRIS atau tautan gambar/payload QRIS Hub wajib diisi bila QRIS aktif.',
      normalized: {
        paymentBankName: bankName,
        paymentAccountNumber: acctNumRaw || null,
        paymentAccountHolder: acctHolder,
        paymentQrisMerchantId: qrisMerchantId,
        paymentQrisPayload: qrisPayload,
        paymentQrisImageUrl: qrisImageUrl,
        paymentMethods: methods,
        paymentIsPersonalAccount: isPersonal,
      },
    };
  }

  if (!methods.bank_transfer && !methods.qris_manual && !methods.cod && !methods.cash) {
    return {
      valid: false,
      message: 'Minimal satu metode pembayaran Hub harus diaktifkan.',
      normalized: {
        paymentBankName: bankName,
        paymentAccountNumber: acctNumRaw || null,
        paymentAccountHolder: acctHolder,
        paymentQrisMerchantId: qrisMerchantId,
        paymentQrisPayload: qrisPayload,
        paymentQrisImageUrl: qrisImageUrl,
        paymentMethods: methods,
        paymentIsPersonalAccount: isPersonal,
      },
    };
  }

  if (qrisImageUrl && !/^https?:\/\//i.test(qrisImageUrl) && !qrisImageUrl.startsWith('/')) {
    return {
      valid: false,
      message: 'URL gambar QRIS harus diawali dengan https://, http://, atau /.',
      normalized: {
        paymentBankName: bankName,
        paymentAccountNumber: acctNumRaw || null,
        paymentAccountHolder: acctHolder,
        paymentQrisMerchantId: qrisMerchantId,
        paymentQrisPayload: qrisPayload,
        paymentQrisImageUrl: qrisImageUrl,
        paymentMethods: methods,
        paymentIsPersonalAccount: isPersonal,
      },
    };
  }

  return {
    valid: true,
    normalized: {
      paymentBankName: bankName,
      paymentAccountNumber: acctNumRaw || null,
      paymentAccountHolder: acctHolder,
      paymentQrisMerchantId: qrisMerchantId,
      paymentQrisPayload: qrisPayload,
      paymentQrisImageUrl: qrisImageUrl,
      paymentMethods: methods,
      paymentIsPersonalAccount: isPersonal,
    },
  };
}

export function detectCriticalPaymentProfileChange(
  prev: {
    paymentBankName: string | null;
    paymentAccountNumber: string | null;
    paymentAccountHolder: string | null;
    paymentQrisMerchantId: string | null;
    paymentQrisPayload: string | null;
    paymentQrisImageUrl: string | null;
    paymentIsPersonalAccount?: boolean;
  },
  next: {
    paymentBankName: string | null;
    paymentAccountNumber: string | null;
    paymentAccountHolder: string | null;
    paymentQrisMerchantId: string | null;
    paymentQrisPayload: string | null;
    paymentQrisImageUrl: string | null;
    paymentIsPersonalAccount?: boolean;
  }
): boolean {
  return (
    (prev.paymentBankName ?? null) !== (next.paymentBankName ?? null) ||
    (prev.paymentAccountNumber ?? null) !== (next.paymentAccountNumber ?? null) ||
    (prev.paymentAccountHolder ?? null) !== (next.paymentAccountHolder ?? null) ||
    (prev.paymentQrisMerchantId ?? null) !== (next.paymentQrisMerchantId ?? null) ||
    (prev.paymentQrisPayload ?? null) !== (next.paymentQrisPayload ?? null) ||
    (prev.paymentQrisImageUrl ?? null) !== (next.paymentQrisImageUrl ?? null) ||
    Boolean(prev.paymentIsPersonalAccount) !== Boolean(next.paymentIsPersonalAccount)
  );
}

export function redactHubPaymentProfileForPublic(profile: {
  paymentBankName?: string | null;
  paymentAccountNumber?: string | null;
  paymentAccountHolder?: string | null;
  paymentQrisMerchantId?: string | null;
  paymentQrisImageUrl?: string | null;
  paymentMethodsJson?: string | null;
  cashPaymentEnabled?: boolean;
  paymentVerificationStatus?: string | null;
}) {
  const status = normalizeHubPaymentVerificationStatus(profile.paymentVerificationStatus);
  const methods = parseHubPaymentMethods(profile.paymentMethodsJson, Boolean(profile.cashPaymentEnabled));
  const verified = status === 'VERIFIED';
  return {
    paymentVerificationStatus: status,
    verifiedForOnlinePayment: verified,
    bankName: verified ? (profile.paymentBankName ?? null) : null,
    accountHolder: verified ? (profile.paymentAccountHolder ?? null) : null,
    maskedAccountNumber: verified ? maskBankAccountNumber(profile.paymentAccountNumber) : null,
    qrisAvailable: verified && methods.qris_manual && Boolean(profile.paymentQrisMerchantId || profile.paymentQrisImageUrl),
    activeMethods: {
      bank_transfer: verified && methods.bank_transfer && Boolean(profile.paymentAccountNumber),
      qris_manual: verified && methods.qris_manual && Boolean(profile.paymentQrisMerchantId || profile.paymentQrisImageUrl),
      cod: methods.cod,
      cash: methods.cash,
    },
  };
}

export function validateCustomerPaymentRouting(input: {
  requestedRecipientType?: string | null;
  fulfillmentPartnerId: string | null;
  activeHubCountInSystem: number;
  paymentMethod: 'bank_transfer' | 'qris_manual' | 'cod' | 'cash';
  hubOperationalStatus?: string | null;
  hubPaymentProfile?: {
    paymentVerificationStatus?: string | null;
    paymentBankName?: string | null;
    paymentAccountNumber?: string | null;
    paymentAccountHolder?: string | null;
    paymentQrisMerchantId?: string | null;
    paymentQrisPayload?: string | null;
    paymentQrisImageUrl?: string | null;
    paymentMethodsJson?: string | null;
    cashPaymentEnabled?: boolean;
    paymentIsPersonalAccount?: boolean;
    paymentPersonalAccountApprovedByUserId?: string | null;
  } | null;
}): { allowed: boolean; code?: string; message?: string; recipientType: 'dgoinks_hub' | 'hq' } {
  const requestedRecipient = String(input.requestedRecipientType ?? '').trim().toLowerCase();
  if (requestedRecipient === 'hq' || requestedRecipient === 'company_account') {
    return {
      allowed: false,
      code: 'HQ_PAYMENT_FORBIDDEN_FOR_HUB_SALES',
      message:
        'Pembayaran pesanan pelanggan reguler DGOINKS tidak dapat diarahkan ke rekening Perusahaan Pusat. Pembayaran wajib masuk langsung ke rekening/QRIS resmi DGOINKS Hub yang melayani pesanan.',
      recipientType: 'dgoinks_hub',
    };
  }

  if (!input.fulfillmentPartnerId) {
    if (input.activeHubCountInSystem > 0) {
      return {
        allowed: false,
        code: 'HUB_REQUIRED_FOR_CUSTOMER_ORDER',
        message:
          'Seluruh penjualan produk reguler pelanggan wajib dilayani oleh DGOINKS Hub aktif dengan pembayaran langsung ke rekening/QRIS resmi Hub tersebut.',
        recipientType: 'dgoinks_hub',
      };
    }
    return { allowed: true, recipientType: 'hq' };
  }

  if (input.hubOperationalStatus && input.hubOperationalStatus !== 'ACTIVE') {
    return {
      allowed: false,
      code: 'HUB_NOT_ACTIVE',
      message: 'DGOINKS Hub yang dipilih tidak berstatus ACTIVE.',
      recipientType: 'dgoinks_hub',
    };
  }

  const hp = input.hubPaymentProfile;
  const verStatus = normalizeHubPaymentVerificationStatus(hp?.paymentVerificationStatus);
  const methods = parseHubPaymentMethods(hp?.paymentMethodsJson, Boolean(hp?.cashPaymentEnabled));

  if (input.paymentMethod === 'cod') {
    if (!methods.cod) {
      return {
        allowed: false,
        code: 'HUB_PAYMENT_METHOD_DISABLED',
        message: 'Metode bayar di tempat / di Hub (COD) sedang dinonaktifkan oleh DGOINKS Hub ini.',
        recipientType: 'dgoinks_hub',
      };
    }
    return { allowed: true, recipientType: 'dgoinks_hub' };
  }

  if (input.paymentMethod === 'cash') {
    if (!methods.cash && !hp?.cashPaymentEnabled) {
      return {
        allowed: false,
        code: 'HUB_CASH_DISABLED',
        message: 'Metode tunai kasir POS belum diaktifkan untuk DGOINKS Hub ini.',
        recipientType: 'dgoinks_hub',
      };
    }
    return { allowed: true, recipientType: 'dgoinks_hub' };
  }

  if (verStatus !== 'VERIFIED') {
    return {
      allowed: false,
      code: 'HUB_PAYMENT_PROFILE_UNVERIFIED',
      message:
        verStatus === 'PENDING_VERIFICATION'
          ? 'Rekening/QRIS DGOINKS Hub sedang menunggu verifikasi Admin dan belum dapat menerima transfer/QRIS online.'
          : verStatus === 'REJECTED'
            ? 'Profil pembayaran DGOINKS Hub ditolak. Hub perlu memperbarui rekening/QRIS sebelum menerima pembayaran non-tunai.'
            : 'DGOINKS Hub belum mengonfigurasi rekening/QRIS resmi yang terverifikasi.',
      recipientType: 'dgoinks_hub',
    };
  }

  if (hp?.paymentIsPersonalAccount && !hp.paymentPersonalAccountApprovedByUserId) {
    return {
      allowed: false,
      code: 'HUB_PERSONAL_ACCOUNT_UNAPPROVED',
      message:
        'Rekening pribadi memerlukan persetujuan kebijakan khusus Admin Perusahaan sebelum digunakan.',
      recipientType: 'dgoinks_hub',
    };
  }

  if (input.paymentMethod === 'bank_transfer') {
    if (!methods.bank_transfer || !hp?.paymentBankName || !hp?.paymentAccountNumber) {
      return {
        allowed: false,
        code: 'HUB_BANK_UNAVAILABLE',
        message: 'Metode Transfer Bank resmi Hub tidak tersedia untuk DGOINKS Hub ini.',
        recipientType: 'dgoinks_hub',
      };
    }
  }

  if (input.paymentMethod === 'qris_manual') {
    if (
      !methods.qris_manual ||
      (!hp?.paymentQrisMerchantId && !hp?.paymentQrisPayload && !hp?.paymentQrisImageUrl)
    ) {
      return {
        allowed: false,
        code: 'HUB_QRIS_UNAVAILABLE',
        message: 'Metode QRIS resmi Hub tidak tersedia untuk DGOINKS Hub ini.',
        recipientType: 'dgoinks_hub',
      };
    }
  }

  return { allowed: true, recipientType: 'dgoinks_hub' };
}

export function canBuyerProofMarkPaid(): false {
  // Mandatory business integrity invariant: uploading buyer proof NEVER auto-marks payment as PAID.
  return false;
}

export function evaluateWebhookSignature(input: {
  rawBody: string;
  signatureHeader: string | null | undefined;
  secret: string | null | undefined;
}): { valid: boolean; reason?: string } {
  const secret = String(input.secret ?? '').trim();
  if (!secret) {
    return { valid: false, reason: 'Webhook secret tidak dikonfigurasi pada server.' };
  }
  const providedRaw = String(input.signatureHeader ?? '').trim();
  if (!providedRaw) {
    return { valid: false, reason: 'Header signature webhook tidak ditemukan.' };
  }
  const providedHex = providedRaw.replace(/^sha256=/i, '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(providedHex)) {
    return { valid: false, reason: 'Format signature HMAC-SHA256 tidak valid.' };
  }
  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(input.rawBody, 'utf8')
    .digest('hex')
    .toLowerCase();

  const providedBuf = Buffer.from(providedHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (providedBuf.length !== expectedBuf.length) {
    return { valid: false, reason: 'Signature webhook tidak cocok.' };
  }
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return { valid: false, reason: 'Signature webhook tidak cocok.' };
  }
  return { valid: true };
}

export function isOrderReservationExpired(
  order: {
    orderStatus: string;
    stockReservationExpiresAt?: string | null;
    paymentStatus?: string | null;
  },
  now: Date = new Date()
): boolean {
  if (!order.stockReservationExpiresAt) return false;
  if (
    !['pending', 'awaiting_payment', 'pending_payment', 'payment_pending_verification'].includes(
      order.orderStatus
    )
  ) {
    return false;
  }
  if (order.paymentStatus === 'paid') return false;
  const expMs = Date.parse(order.stockReservationExpiresAt);
  if (!Number.isFinite(expMs)) return false;
  return now.getTime() > expMs;
}

export function computeOrderLineMargin(input: {
  unitSellingPrice: number;
  hubUnitCost: number | null | undefined;
  quantity: number;
}): {
  sellingTotal: number;
  costTotal: number | null;
  grossMargin: number | null;
} {
  const qty = Math.max(0, Math.round(input.quantity));
  const sellingTotal = Math.max(0, Math.round(input.unitSellingPrice)) * qty;
  if (input.hubUnitCost == null || !Number.isFinite(input.hubUnitCost) || input.hubUnitCost < 0) {
    return { sellingTotal, costTotal: null, grossMargin: null };
  }
  const costTotal = Math.round(input.hubUnitCost) * qty;
  return {
    sellingTotal,
    costTotal,
    grossMargin: sellingTotal - costTotal,
  };
}

export function computeThreeGroupFinancialLedger(input: {
  hqProcurementPaidRevenue: number;
  hqProcurementPendingValue: number;
  hqPackagePaidRevenue: number;
  hubPaidCustomerGrossSales: number;
  hubPosPaidSales: number;
  hubOnlinePaidSales: number;
  hubRecordedCogs: number;
  hubTotalRefunds: number;
  affiliatePendingAmount: number;
  affiliateApprovedAmount: number;
  affiliatePaidOutAmount: number;
  affiliateBudgetCapIdr: number | null;
}) {
  const hqDirectRevenueTotal =
    Math.max(0, Math.round(input.hqProcurementPaidRevenue)) +
    Math.max(0, Math.round(input.hqPackagePaidRevenue));

  const hubGrossSalesTotal = Math.max(0, Math.round(input.hubPaidCustomerGrossSales));
  const hubNetSalesAfterRefund = Math.max(0, hubGrossSalesTotal - Math.max(0, Math.round(input.hubTotalRefunds)));
  const hubCogsTotal = Math.max(0, Math.round(input.hubRecordedCogs));
  // CRITICAL INVARIANT: Hub gross margin is NEVER reduced by HQ Affiliate commission liability!
  const hubGrossMargin = hubNetSalesAfterRefund - hubCogsTotal;

  const affiliateOutstandingLiability =
    Math.max(0, Math.round(input.affiliatePendingAmount)) +
    Math.max(0, Math.round(input.affiliateApprovedAmount));
  const affiliateTotalExposure =
    affiliateOutstandingLiability + Math.max(0, Math.round(input.affiliatePaidOutAmount));

  const budgetCap =
    input.affiliateBudgetCapIdr != null && input.affiliateBudgetCapIdr > 0
      ? Math.round(input.affiliateBudgetCapIdr)
      : null;
  const remainingAffiliateBudget =
    budgetCap != null ? budgetCap - affiliateTotalExposure : null;

  return {
    group1CompanyHqFinance: {
      hqProcurementPaidRevenue: Math.max(0, Math.round(input.hqProcurementPaidRevenue)),
      hqProcurementPendingValue: Math.max(0, Math.round(input.hqProcurementPendingValue)),
      hqPackagePaidRevenue: Math.max(0, Math.round(input.hqPackagePaidRevenue)),
      hqTotalVerifiedRevenue: hqDirectRevenueTotal,
      note: 'Penerimaan murni PT AINK JAYA SEJAHTERA (pengadaan stok Hub + paket kemitraan). TIDAK mencakup pembayaran pelanggan reguler Hub.',
    },
    group2HubDirectSales: {
      hubPosPaidSales: Math.max(0, Math.round(input.hubPosPaidSales)),
      hubOnlinePaidSales: Math.max(0, Math.round(input.hubOnlinePaidSales)),
      hubGrossSalesTotal,
      hubTotalRefunds: Math.max(0, Math.round(input.hubTotalRefunds)),
      hubNetSalesAfterRefund,
      hubCogsTotal,
      hubGrossMargin,
      note: 'Seluruh pembayaran pelanggan masuk langsung ke DGOINKS Hub. Komisi Affiliate perusahaan TIDAK pernah memotong margin kotor Hub.',
    },
    group3AffiliateLiability: {
      affiliatePendingAmount: Math.max(0, Math.round(input.affiliatePendingAmount)),
      affiliateApprovedAmount: Math.max(0, Math.round(input.affiliateApprovedAmount)),
      affiliatePaidOutAmount: Math.max(0, Math.round(input.affiliatePaidOutAmount)),
      affiliateOutstandingLiability,
      affiliateTotalExposure,
      affiliateBudgetCapIdr: budgetCap,
      remainingAffiliateBudgetIdr: remainingAffiliateBudget,
      budgetWithinCap: budgetCap == null ? true : remainingAffiliateBudget! >= 0,
      note: 'Beban perusahaan pusat 5% dari penjualan bersih produk eligible. Dihitung terpisah dari uang belanja stok Hub.',
    },
  };
}
