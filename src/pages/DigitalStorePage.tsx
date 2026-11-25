import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Copy,
  CreditCard,
  Gamepad2,
  History,
  Info,
  Loader2,
  Lock,
  Search,
  ShieldCheck,
  Smartphone,
  Wifi,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AppRoute, AuthenticatedUser } from '../shared/ecosystem';
import {
  computeDigitalOrderPricing,
  DEFAULT_DIGITAL_MARKUP_IDR,
  detectIndonesianOperatorFromPhone,
  DIGITAL_STORE_CATEGORIES,
  formatDigitalCategoryName,
  formatDigitalStatusLabel,
  MAX_DIGITAL_ORDER_QUANTITY,
  resolveDigitalInputSchema,
  validateDigitalCustomerInput,
  type DigitalCategorySlug,
} from '../shared/digitalStore';
import { useLocalizedCopy } from '../utils/languageContext';
import { apiFetch } from '../utils/sessionClient';

interface DigitalStorePageProps {
  authUser: AuthenticatedUser | null;
  onNavigate: (route: AppRoute) => void;
}

interface CatalogProductItem {
  id: string;
  categorySlug: DigitalCategorySlug;
  buyerSkuCode: string;
  productName: string;
  brand: string;
  typeName: string | null;
  basePrice: number;
  markupAmount: number;
  sellingPrice: number;
  unlimitedStock: boolean;
  stock: number | null;
  multi: boolean;
  description: string | null;
  requiresZoneId: boolean;
}

interface StoreConfigState {
  configured: boolean;
  defaultMarkupAmount: number;
  lastSyncedAt: string | null;
  midtrans: {
    configured: boolean;
    environment: 'SANDBOX' | 'PRODUCTION';
    status: string;
    isProduction: boolean;
    clientKey: string | null;
    snapJsUrl: string;
    message: string;
  };
  digiflazz: {
    configured: boolean;
    status: string;
    testingMode: boolean;
    message: string;
  };
}

interface CreatedOrderResult {
  order: {
    id: string;
    orderNumber: string;
    midtransOrderId: string;
    productName: string;
    brand: string;
    categorySlug: DigitalCategorySlug;
    customerNoMasked: string;
    quantity: number;
    unitBasePrice: number;
    unitMarkupAmount: number;
    unitSellingPrice: number;
    grossAmount: number;
    status: string;
    paymentStatus: string;
  };
  payment: {
    ok: boolean;
    notConfigured?: boolean;
    snapToken: string | null;
    redirectUrl: string | null;
    clientKey: string | null;
    snapJsUrl: string;
    message: string;
  };
  guestAccessToken?: string;
}

const CATEGORY_ICONS: Record<DigitalCategorySlug, typeof Smartphone> = {
  pulsa: Smartphone,
  data: Wifi,
  pln: Zap,
  game: Gamepad2,
};

function formatIdr(amount: number): string {
  return `Rp${Math.round(amount).toLocaleString('id-ID')}`;
}

export function DigitalStorePage({ authUser, onNavigate }: DigitalStorePageProps) {
  const { language, bi } = useLocalizedCopy();

  const [config, setConfig] = useState<StoreConfigState | null>(null);
  const [products, setProducts] = useState<CatalogProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<DigitalCategorySlug>('pulsa');
  const [selectedBrand, setSelectedBrand] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<CatalogProductItem | null>(null);

  // Target inputs
  const [phoneInput, setPhoneInput] = useState('');
  const [plnInput, setPlnInput] = useState('');
  const [gameUserId, setGameUserId] = useState('');
  const [gameZoneId, setGameZoneId] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [quantity, setQuantity] = useState(1);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<CreatedOrderResult | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);

  const loadStore = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [cfgRes, catRes] = await Promise.all([
        apiFetch('/api/digital-store/config'),
        apiFetch('/api/digital-store/catalog'),
      ]);
      const cfgJson = await cfgRes.json();
      const catJson = await catRes.json();
      if (!cfgRes.ok || !catRes.ok) {
        throw new Error(cfgJson.message || catJson.message || 'Gagal memuat Digital Store.');
      }
      setConfig(cfgJson);
      setProducts(Array.isArray(catJson.items) ? catJson.items : []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Gagal terhubung ke server Digital Store.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStore();
  }, [loadStore]);

  // Auto-detect cellular operator brand when phone number typed on Pulsa/Data
  const detectedOperator = useMemo(() => {
    if (selectedCategory !== 'pulsa' && selectedCategory !== 'data') return null;
    return detectIndonesianOperatorFromPhone(phoneInput);
  }, [selectedCategory, phoneInput]);

  useEffect(() => {
    if (detectedOperator && (selectedCategory === 'pulsa' || selectedCategory === 'data')) {
      const available = products.some(
        (p) =>
          p.categorySlug === selectedCategory &&
          p.brand.toUpperCase().includes(detectedOperator)
      );
      if (available) {
        setSelectedBrand(detectedOperator);
      }
    }
  }, [detectedOperator, selectedCategory, products]);

  const categoryProducts = useMemo(
    () => products.filter((p) => p.categorySlug === selectedCategory),
    [products, selectedCategory]
  );

  const availableBrands = useMemo(() => {
    const set = new Set<string>();
    for (const p of categoryProducts) {
      set.add(p.brand);
    }
    return Array.from(set).sort();
  }, [categoryProducts]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return categoryProducts.filter((p) => {
      if (selectedBrand !== 'ALL' && p.brand.toUpperCase() !== selectedBrand.toUpperCase()) {
        return false;
      }
      if (q) {
        const hay = `${p.productName} ${p.brand} ${p.buyerSkuCode} ${p.description ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [categoryProducts, selectedBrand, searchQuery]);

  // Reset brand/product selection when changing category
  const handleSelectCategory = (slug: DigitalCategorySlug) => {
    setSelectedCategory(slug);
    setSelectedBrand('ALL');
    setSearchQuery('');
    setSelectedProduct(null);
    setQuantity(1);
    setSubmitError(null);
  };

  const activeSchema = useMemo(
    () =>
      resolveDigitalInputSchema(
        selectedCategory,
        selectedProduct?.brand ?? (selectedBrand !== 'ALL' ? selectedBrand : undefined),
        selectedProduct?.requiresZoneId,
        selectedProduct?.description
      ),
    [selectedCategory, selectedProduct, selectedBrand]
  );

  const liveInputValidation = useMemo(() => {
    return validateDigitalCustomerInput({
      categorySlug: selectedCategory,
      brand: selectedProduct?.brand,
      requiresZoneId: selectedProduct?.requiresZoneId,
      description: selectedProduct?.description,
      input: {
        phone: phoneInput,
        plnCustomerId: plnInput,
        gameUserId,
        gameZoneId,
      },
    });
  }, [
    selectedCategory,
    selectedProduct,
    phoneInput,
    plnInput,
    gameUserId,
    gameZoneId,
  ]);

  const pricingSummary = useMemo(() => {
    if (!selectedProduct) return null;
    try {
      return computeDigitalOrderPricing({
        unitBasePrice: selectedProduct.basePrice,
        unitMarkupAmount: selectedProduct.markupAmount,
        quantity,
      });
    } catch {
      return null;
    }
  }, [selectedProduct, quantity]);

  const handleTriggerMidtransSnap = useCallback(
    async (result: CreatedOrderResult) => {
      if (!result.payment.ok || !result.payment.snapToken) return;
      const win = window as unknown as {
        snap?: {
          pay: (
            token: string,
            callbacks: {
              onSuccess?: () => void;
              onPending?: () => void;
              onError?: () => void;
              onClose?: () => void;
            }
          ) => void;
        };
      };

      const ensureSnapLoaded = (): Promise<boolean> =>
        new Promise((resolve) => {
          if (win.snap) return resolve(true);
          if (!result.payment.clientKey) return resolve(false);
          const script = document.createElement('script');
          script.src = result.payment.snapJsUrl;
          script.setAttribute('data-client-key', result.payment.clientKey);
          script.async = true;
          script.onload = () => resolve(Boolean(win.snap));
          script.onerror = () => resolve(false);
          document.head.appendChild(script);
        });

      const loaded = await ensureSnapLoaded();
      if (loaded && win.snap) {
        const ordParam = encodeURIComponent(result.order.orderNumber);
        const guestParam = result.guestAccessToken
          ? `&accessToken=${encodeURIComponent(result.guestAccessToken)}`
          : '';
        win.snap.pay(result.payment.snapToken, {
          onSuccess: () => {
            window.location.hash = `digital-store/payment-pending?order_id=${ordParam}${guestParam}`;
          },
          onPending: () => {
            window.location.hash = `digital-store/payment-pending?order_id=${ordParam}${guestParam}`;
          },
          onError: () => {
            window.location.hash = `digital-store/payment-failed?order_id=${ordParam}${guestParam}`;
          },
          onClose: () => {
            // Customer closed popup cleanly; order stays tracked in CREATED/WAITING_PAYMENT
          },
        });
      }
    },
    []
  );

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) {
      setSubmitError(bi('Pilih nominal atau paket produk terlebih dahulu.', 'Please select a digital product first.'));
      return;
    }
    if (!liveInputValidation.valid) {
      setSubmitError(
        Object.values(liveInputValidation.errors)[0] ||
          bi('Periksa kembali nomor atau ID tujuan Anda.', 'Please check your target account input.')
      );
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `dgd-${crypto.randomUUID()}`
          : `dgd-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      const res = await apiFetch('/api/digital-store/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-idempotency-key': idempotencyKey,
        },
        body: JSON.stringify({
          buyerSkuCode: selectedProduct.buyerSkuCode,
          quantity,
          expectedUnitPrice: selectedProduct.sellingPrice,
          guestEmail: !authUser && guestEmail.trim() ? guestEmail.trim() : undefined,
          input: {
            phone: phoneInput,
            plnCustomerId: plnInput,
            gameUserId,
            gameZoneId,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.priceChanged) {
          await loadStore();
        }
        throw new Error(json.message || 'Gagal membuat transaksi digital.');
      }

      const resultPayload = json as CreatedOrderResult;
      setCreatedResult(resultPayload);

      // Save guest lookup receipt in tab sessionStorage safely as convenience helper
      if (resultPayload.guestAccessToken && typeof window !== 'undefined') {
        try {
          const prevRaw = window.sessionStorage.getItem('dgoinks_digital_guest_receipts_v1');
          const prevList = prevRaw ? JSON.parse(prevRaw) : [];
          const nextList = [
            {
              orderNumber: resultPayload.order.orderNumber,
              accessToken: resultPayload.guestAccessToken,
              productName: resultPayload.order.productName,
              grossAmount: resultPayload.order.grossAmount,
              createdAt: new Date().toISOString(),
            },
            ...(Array.isArray(prevList) ? prevList : []).slice(0, 9),
          ];
          window.sessionStorage.setItem(
            'dgoinks_digital_guest_receipts_v1',
            JSON.stringify(nextList)
          );
        } catch {
          // Ignore storage error in restricted iframe
        }
      }

      if (resultPayload.payment?.ok && resultPayload.payment?.snapToken) {
        await handleTriggerMidtransSnap(resultPayload);
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses checkout.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyGuestReceipt = async () => {
    if (!createdResult?.guestAccessToken) return;
    const text = `Nomor Pesanan: ${createdResult.order.orderNumber}\nKode Akses Tamu: ${createdResult.guestAccessToken}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const openGuestStatusPage = (orderNumber: string, guestToken?: string) => {
    const query = `order_id=${encodeURIComponent(orderNumber)}${
      guestToken ? `&accessToken=${encodeURIComponent(guestToken)}` : ''
    }`;
    window.location.hash = `digital-store/payment-pending?${query}`;
  };

  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#171A18]">
      {/* Compact Hero Section */}
      <section className="border-b border-[#E7EBE8] bg-[#F8FAF8]">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl space-y-2.5">
              <div className="inline-flex items-center gap-2 rounded-lg border border-[#E7EBE8] bg-[#EAF6E5] px-3 py-1 text-xs font-semibold text-[#174B3D]">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {bi(
                    'DGOINKS Digital Store — Layanan Publik Resmi PT AINK JAYA SEJAHTERA',
                    'DGOINKS Digital Store — Official Direct Public Service'
                  )}
                </span>
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#171A18] sm:text-3xl lg:text-[34px] lg:leading-tight">
                {bi(
                  'Semua Kebutuhan Digital dalam Satu Tempat.',
                  'All Your Digital Needs in One Place.'
                )}
              </h1>
              <p className="text-sm leading-relaxed text-[#68716B] sm:text-base">
                {bi(
                  'Isi ulang Pulsa, Paket Data, Token Listrik PLN, dan Voucher Game dengan harga seragam transparan untuk seluruh publik — tanpa komisi mitra maupun biaya tersembunyi.',
                  'Top up Mobile Airtime, Data Packages, PLN Prepaid Tokens, and Game Vouchers at transparent flat pricing for everyone.'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('digital-store-history')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E7EBE8] bg-[#FFFFFF] px-4 py-2 text-sm font-semibold text-[#174B3D] hover:bg-[#EAF6E5] transition-colors cursor-pointer"
              >
                <History className="h-4 w-4" aria-hidden="true" />
                <span>{bi('Riwayat & Cek Transaksi', 'History & Order Lookup')}</span>
              </button>
            </div>
          </div>

          {/* 4 Main Category Selector Cards */}
          <div className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
            {DIGITAL_STORE_CATEGORIES.map((cat) => {
              const Icon = CATEGORY_ICONS[cat.slug];
              const active = selectedCategory === cat.slug;
              const count = products.filter((p) => p.categorySlug === cat.slug).length;
              return (
                <button
                  key={cat.slug}
                  type="button"
                  onClick={() => handleSelectCategory(cat.slug)}
                  data-testid={`digital-cat-${cat.slug}`}
                  className={`flex min-h-[88px] flex-col items-start justify-between rounded-2xl border p-4 text-left transition-all cursor-pointer ${
                    active
                      ? 'border-[#174B3D] bg-[#EAF6E5] shadow-xs'
                      : 'border-[#E7EBE8] bg-[#FFFFFF] hover:border-[#8FD85B] hover:bg-[#F8FAF8]'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${
                        active
                          ? 'bg-[#174B3D] text-[#FFFFFF]'
                          : 'bg-[#F1F3F2] text-[#174B3D]'
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="text-[11px] font-semibold tabular-nums text-[#68716B]">
                      {count} SKU
                    </span>
                  </div>
                  <div className="mt-3">
                    <p className="font-display text-sm font-bold text-[#171A18]">
                      {cat.shortLabel}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#68716B] line-clamp-1">
                      {formatDigitalCategoryName(cat.slug, language)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Main Workspace */}
      <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
        {config && (!config.digiflazz.configured || !config.midtrans.configured) ? (
          <div className="mb-6 rounded-2xl border border-[#E7EBE8] bg-[#F8FAF8] p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#174B3D]" aria-hidden="true" />
                <div className="text-xs leading-relaxed text-[#68716B]">
                  <p className="font-semibold text-[#171A18]">
                    {bi('Status Kesiapan Gateway Pembayaran & Provider', 'Gateway & Provider Readiness')}
                  </p>
                  <p className="mt-1">
                    Digiflazz: <span className="font-semibold text-[#171A18]">{config.digiflazz.status}</span>
                    {' · '}
                    Midtrans: <span className="font-semibold text-[#171A18]">{config.midtrans.status}</span>
                  </p>
                  {!config.digiflazz.configured || !config.midtrans.configured ? (
                    <p className="mt-0.5">
                      {bi(
                        'Kredensial provider/payment gateway produksi belum disetel pada server. Produk hanya ditampilkan dari hasil sinkronisasi resmi Digiflazz di database.',
                        'Provider or payment gateway credentials are not yet configured on the server.'
                      )}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {loadError ? (
          <div className="rounded-2xl border border-[#E7EBE8] bg-[#F8FAF8] p-6 text-center">
            <AlertCircle className="mx-auto h-8 w-8 text-[#B42318]" />
            <p className="mt-2 text-sm font-semibold text-[#171A18]">{loadError}</p>
            <button
              type="button"
              onClick={loadStore}
              className="mt-4 inline-flex min-h-[40px] items-center rounded-xl bg-[#8FD85B] px-4 py-2 text-sm font-semibold text-[#171A18] cursor-pointer"
            >
              {bi('Muat Ulang', 'Reload')}
            </button>
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          {/* Left Column: Customer Target Form & Catalog Picker */}
          <div className="space-y-6 lg:col-span-7 xl:col-span-8">
            {/* Step 1: Dynamic Category Input */}
            <div className="rounded-2xl border border-[#E7EBE8] bg-[#FFFFFF] p-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#174B3D]">
                    {bi('Langkah 1 · Data Tujuan', 'Step 1 · Target Account')}
                  </p>
                  <h2 className="mt-0.5 font-display text-lg font-bold text-[#171A18]">
                    {formatDigitalCategoryName(selectedCategory, language)}
                  </h2>
                </div>
                {detectedOperator ? (
                  <span className="rounded-lg border border-[#E7EBE8] bg-[#EAF6E5] px-2.5 py-1 text-xs font-semibold text-[#174B3D]">
                    {detectedOperator}
                  </span>
                ) : null}
              </div>

              <div className="mt-4 space-y-4">
                {activeSchema.primaryFieldKey === 'phone' ? (
                  <div>
                    <label
                      htmlFor="digital-phone-input"
                      className="block text-xs font-semibold text-[#171A18]"
                    >
                      {activeSchema.primaryLabel}
                    </label>
                    <input
                      id="digital-phone-input"
                      type="tel"
                      inputMode="numeric"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder={activeSchema.primaryPlaceholder}
                      className="mt-1.5 w-full min-h-[46px] rounded-xl border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 text-sm font-medium tabular-nums text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
                    />
                    <p className="mt-1.5 text-xs text-[#68716B]">{activeSchema.primaryHelper}</p>
                    {phoneInput && liveInputValidation.errors.phone ? (
                      <p className="mt-1.5 text-xs font-medium text-[#B42318]">
                        {liveInputValidation.errors.phone}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {activeSchema.primaryFieldKey === 'plnCustomerId' ? (
                  <div>
                    <label
                      htmlFor="digital-pln-input"
                      className="block text-xs font-semibold text-[#171A18]"
                    >
                      {activeSchema.primaryLabel}
                    </label>
                    <input
                      id="digital-pln-input"
                      type="text"
                      inputMode="numeric"
                      value={plnInput}
                      onChange={(e) => setPlnInput(e.target.value)}
                      placeholder={activeSchema.primaryPlaceholder}
                      className="mt-1.5 w-full min-h-[46px] rounded-xl border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 text-sm font-medium tabular-nums text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
                    />
                    <p className="mt-1.5 text-xs text-[#68716B]">{activeSchema.primaryHelper}</p>
                    {plnInput && liveInputValidation.errors.plnCustomerId ? (
                      <p className="mt-1.5 text-xs font-medium text-[#B42318]">
                        {liveInputValidation.errors.plnCustomerId}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {activeSchema.primaryFieldKey === 'gameUserId' ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className={activeSchema.requiresZoneId ? '' : 'sm:col-span-2'}>
                      <label
                        htmlFor="digital-game-user-input"
                        className="block text-xs font-semibold text-[#171A18]"
                      >
                        {activeSchema.primaryLabel}
                      </label>
                      <input
                        id="digital-game-user-input"
                        type="text"
                        value={gameUserId}
                        onChange={(e) => setGameUserId(e.target.value)}
                        placeholder={activeSchema.primaryPlaceholder}
                        className="mt-1.5 w-full min-h-[46px] rounded-xl border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 text-sm font-medium text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
                      />
                      <p className="mt-1.5 text-xs text-[#68716B]">{activeSchema.primaryHelper}</p>
                      {gameUserId && liveInputValidation.errors.gameUserId ? (
                        <p className="mt-1.5 text-xs font-medium text-[#B42318]">
                          {liveInputValidation.errors.gameUserId}
                        </p>
                      ) : null}
                    </div>

                    {activeSchema.requiresZoneId ? (
                      <div>
                        <label
                          htmlFor="digital-game-zone-input"
                          className="block text-xs font-semibold text-[#171A18]"
                        >
                          {activeSchema.zoneLabel}
                        </label>
                        <input
                          id="digital-game-zone-input"
                          type="text"
                          value={gameZoneId}
                          onChange={(e) => setGameZoneId(e.target.value)}
                          placeholder={activeSchema.zonePlaceholder}
                          className="mt-1.5 w-full min-h-[46px] rounded-xl border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 text-sm font-medium text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
                        />
                        <p className="mt-1.5 text-xs text-[#68716B]">{activeSchema.zoneHelper}</p>
                        {liveInputValidation.errors.gameZoneId ? (
                          <p className="mt-1.5 text-xs font-medium text-[#B42318]">
                            {liveInputValidation.errors.gameZoneId}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>

            {/* Step 2: Catalog Nominal / SKU Grid */}
            <div className="rounded-2xl border border-[#E7EBE8] bg-[#FFFFFF] p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#174B3D]">
                    {bi('Langkah 2 · Pilih Produk & Nominal', 'Step 2 · Select SKU')}
                  </p>
                  <p className="mt-0.5 text-xs text-[#68716B]">
                    {bi(
                      'Hanya menampilkan produk Digiflazz aktif, tersedia, dan di luar jam cut-off.',
                      'Showing only active, in-stock, non-cutoff Digiflazz products.'
                    )}
                  </p>
                </div>
                <div className="relative w-full sm:w-56">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={bi('Cari nominal / SKU...', 'Search SKU...')}
                    className="w-full min-h-[40px] rounded-xl border border-[#E7EBE8] bg-[#F8FAF8] pl-9 pr-3 text-xs text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
                  />
                </div>
              </div>

              {availableBrands.length > 0 ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedBrand('ALL')}
                    className={`min-h-[34px] rounded-lg border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                      selectedBrand === 'ALL'
                        ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                        : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18] hover:bg-[#EAF6E5]'
                    }`}
                  >
                    {bi('Semua', 'All')}
                  </button>
                  {availableBrands.map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setSelectedBrand(b)}
                      className={`min-h-[34px] rounded-lg border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                        selectedBrand.toUpperCase() === b.toUpperCase()
                          ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                          : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18] hover:bg-[#EAF6E5]'
                      }`}
                    >
                      {b}
                    </button>
                  ))}
                </div>
              ) : null}

              {loading ? (
                <div className="mt-6 flex items-center justify-center py-12 text-sm text-[#68716B]">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#174B3D]" />
                  <span>{bi('Memuat katalog produk digital...', 'Loading digital catalog...')}</span>
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="mt-6 rounded-xl border border-[#E7EBE8] bg-[#F8FAF8] p-6 text-center">
                  <p className="text-sm font-semibold text-[#171A18]">
                    {bi(
                      'Belum ada produk aktif pada kategori ini.',
                      'No active products available in this category yet.'
                    )}
                  </p>
                  <p className="mt-1.5 text-xs text-[#68716B]">
                    {bi(
                      'Katalog Digital Store bersumber langsung dari sinkronisasi Digiflazz Buyer API. Pastikan kredensial Digiflazz telah dikonfigurasi dan sinkronisasi katalog telah dijalankan melalui Admin Console.',
                      'Digital Store products come strictly from Digiflazz Buyer API sync. Run catalog sync from Admin Console once Digiflazz credentials are configured.'
                    )}
                  </p>
                </div>
              ) : (
                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  {filteredProducts.map((item) => {
                    const isSelected = selectedProduct?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setSelectedProduct(item);
                          if (!item.multi) setQuantity(1);
                          setSubmitError(null);
                        }}
                        className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-all cursor-pointer ${
                          isSelected
                            ? 'border-[#174B3D] bg-[#EAF6E5] shadow-xs'
                            : 'border-[#E7EBE8] bg-[#F1F3F2]/65 hover:border-[#8FD85B] hover:bg-[#F8FAF8]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-[11px] font-bold uppercase tracking-wide text-[#174B3D]">
                              {item.brand}
                            </span>
                            <p className="mt-0.5 font-display text-sm font-bold text-[#171A18]">
                              {item.productName}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-md border border-[#E7EBE8] bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-semibold text-[#68716B]">
                            {item.buyerSkuCode}
                          </span>
                        </div>

                        {item.description ? (
                          <p className="mt-2 text-xs text-[#68716B] line-clamp-2">
                            {item.description}
                          </p>
                        ) : null}

                        <div className="mt-3 flex items-end justify-between border-t border-[#E7EBE8] pt-2.5">
                          <div>
                            <p className="text-[10px] text-[#68716B]">
                              {bi('Harga Publik', 'Public Price')}
                            </p>
                            <p className="font-display text-base font-bold tabular-nums text-[#171A18]">
                              {formatIdr(item.sellingPrice)}
                            </p>
                          </div>
                          <span className="text-[11px] font-medium text-[#68716B]">
                            {item.unlimitedStock
                              ? bi('Tersedia', 'Available')
                              : `${item.stock ?? 0} ${bi('unit', 'units')}`}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Order Confirmation & Midtrans Checkout Summary */}
          <div className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-24 space-y-4">
            <form
              onSubmit={handleCheckout}
              className="rounded-2xl border border-[#E7EBE8] bg-[#F8FAF8] p-5 space-y-4"
            >
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#174B3D]">
                  {bi('Langkah 3 · Konfirmasi & Bayar', 'Step 3 · Review & Pay')}
                </p>
                <h3 className="mt-0.5 font-display text-lg font-bold text-[#171A18]">
                  {bi('Ringkasan Pembelian', 'Checkout Summary')}
                </h3>
              </div>

              {selectedProduct && pricingSummary ? (
                <div className="space-y-3 rounded-xl border border-[#E7EBE8] bg-[#FFFFFF] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#174B3D]">
                        {selectedProduct.brand} · {selectedProduct.buyerSkuCode}
                      </p>
                      <p className="font-display text-sm font-bold text-[#171A18]">
                        {selectedProduct.productName}
                      </p>
                    </div>
                  </div>

                  {selectedProduct.multi ? (
                    <div className="flex items-center justify-between border-t border-[#E7EBE8] pt-3">
                      <span className="text-xs font-medium text-[#68716B]">
                        {bi('Jumlah Unit', 'Quantity')}
                      </span>
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                          className="h-8 w-8 rounded-lg border border-[#E7EBE8] bg-[#F8FAF8] text-sm font-bold text-[#171A18] cursor-pointer"
                        >
                          -
                        </button>
                        <span className="w-6 text-center text-sm font-bold tabular-nums">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setQuantity((q) => Math.min(MAX_DIGITAL_ORDER_QUANTITY, q + 1))
                          }
                          className="h-8 w-8 rounded-lg border border-[#E7EBE8] bg-[#F8FAF8] text-sm font-bold text-[#171A18] cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  ) : null}

                  <div className="space-y-1.5 border-t border-[#E7EBE8] pt-3 text-xs">
                    <div className="flex justify-between text-[#68716B]">
                      <span>{bi('Nomor / ID Tujuan', 'Target ID')}</span>
                      <span className="font-semibold tabular-nums text-[#171A18]">
                        {liveInputValidation.normalizedCustomerNo || '—'}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#68716B]">
                      <span>{bi('Harga Modal Provider', 'Provider Base Price')}</span>
                      <span className="tabular-nums text-[#171A18]">
                        {formatIdr(pricingSummary.totalBaseCost)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#68716B]">
                      <span>
                        {bi('Biaya Layanan DGOINKS', 'DGOINKS Service Fee')} (
                        {formatIdr(pricingSummary.unitMarkupAmount)}/unit)
                      </span>
                      <span className="tabular-nums text-[#171A18]">
                        {formatIdr(pricingSummary.totalMarkupAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-[#E7EBE8] pt-2 text-sm font-bold text-[#171A18]">
                      <span>{bi('Total Pembayaran', 'Total Due')}</span>
                      <span className="tabular-nums text-[#174B3D]">
                        {formatIdr(pricingSummary.grossAmount)}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-[#E7EBE8] bg-[#FFFFFF] p-4 text-center text-xs text-[#68716B]">
                  {bi(
                    'Pilih produk pada Langkah 2 untuk melihat rincian harga.',
                    'Choose a product in Step 2 to preview transparent pricing.'
                  )}
                </div>
              )}

              {!authUser ? (
                <div>
                  <label
                    htmlFor="digital-guest-email"
                    className="block text-xs font-semibold text-[#171A18]"
                  >
                    {bi('Email Kontak Tamu (Opsional)', 'Guest Contact Email (Optional)')}
                  </label>
                  <input
                    id="digital-guest-email"
                    type="email"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    placeholder="nama@email.com"
                    className="mt-1.5 w-full min-h-[42px] rounded-xl border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-xs text-[#171A18] focus:border-[#174B3D] focus:outline-none"
                  />
                </div>
              ) : (
                <div className="rounded-xl border border-[#E7EBE8] bg-[#FFFFFF] px-3.5 py-2.5 text-xs text-[#68716B]">
                  {bi('Masuk sebagai', 'Signed in as')}{' '}
                  <span className="font-semibold text-[#171A18]">{authUser.fullName}</span> (
                  {authUser.memberId}).{' '}
                  {bi(
                    'Harga seragam untuk semua kategori pengguna.',
                    'Flat public pricing applies equally.'
                  )}
                </div>
              )}

              {submitError ? (
                <div className="rounded-xl border border-[#F2B8B5] bg-[#FCEAEA] px-3.5 py-2.5 text-xs font-medium text-[#B42318]">
                  {submitError}
                </div>
              ) : null}

              <button
                type="submit"
                disabled={submitting || !selectedProduct}
                className="flex w-full min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#8FD85B] px-4 py-3 text-sm font-bold text-[#171A18] hover:bg-[#7FCB4C] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{bi('Memproses Tagihan...', 'Creating Payment...')}</span>
                  </>
                ) : (
                  <>
                    <CreditCard className="h-4 w-4" />
                    <span>{bi('Lanjut ke Pembayaran Midtrans', 'Proceed to Midtrans Payment')}</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>

              <p className="flex items-center justify-center gap-1.5 text-[11px] text-[#68716B]">
                <Lock className="h-3 w-3" aria-hidden="true" />
                <span>
                  {bi(
                    'Diproses otomatis setelah webhook Midtrans terverifikasi',
                    'Fulfilled automatically after verified Midtrans webhook'
                  )}
                </span>
              </p>
            </form>

            {/* Created Order / Guest Access Card */}
            {createdResult ? (
              <div className="rounded-2xl border border-[#174B3D]/30 bg-[#EAF6E5] p-5 space-y-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#174B3D]" />
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#174B3D]">
                      {bi('Tagihan Digital Dibuat', 'Digital Order Created')}
                    </p>
                    <p className="font-display text-base font-bold tabular-nums text-[#171A18]">
                      {createdResult.order.orderNumber}
                    </p>
                    <p className="mt-0.5 text-xs text-[#68716B]">
                      {createdResult.order.productName} ·{' '}
                      {formatIdr(createdResult.order.grossAmount)} ·{' '}
                      {formatDigitalStatusLabel(createdResult.order.status, language)}
                    </p>
                  </div>
                </div>

                {createdResult.guestAccessToken ? (
                  <div className="rounded-xl border border-[#E7EBE8] bg-[#FFFFFF] p-3 text-xs space-y-1.5">
                    <p className="font-semibold text-[#171A18]">
                      {bi('Kode Akses Transaksi Tamu (Wajib Disimpan)', 'Guest Access Token (Save Now)')}
                    </p>
                    <code className="block break-all rounded-lg bg-[#F1F3F2] px-2.5 py-1.5 font-mono text-[11px] text-[#171A18]">
                      {createdResult.guestAccessToken}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyGuestReceipt}
                      className="inline-flex items-center gap-1.5 font-semibold text-[#174B3D] hover:underline cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>
                        {copiedToken
                          ? bi('Tersalin ke clipboard', 'Copied to clipboard')
                          : bi('Salin Nomor & Kode Akses', 'Copy Order & Access Token')}
                      </span>
                    </button>
                  </div>
                ) : null}

                {createdResult.payment?.notConfigured ? (
                  <div className="rounded-xl border border-[#E7EBE8] bg-[#FFFFFF] p-3 text-xs text-[#68716B]">
                    {createdResult.payment.message}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {createdResult.payment.snapToken ? (
                      <button
                        type="button"
                        onClick={() => handleTriggerMidtransSnap(createdResult)}
                        className="min-h-[42px] rounded-xl bg-[#174B3D] px-4 py-2 text-xs font-bold text-[#FFFFFF] hover:bg-[#123B30] cursor-pointer"
                      >
                        {bi('Buka Popup Midtrans Snap', 'Open Midtrans Snap Popup')}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() =>
                        openGuestStatusPage(
                          createdResult.order.orderNumber,
                          createdResult.guestAccessToken
                        )
                      }
                      className="min-h-[40px] rounded-xl border border-[#E7EBE8] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#174B3D] hover:bg-[#F8FAF8] cursor-pointer"
                    >
                      {bi('Pantau Status Pembayaran & Pengisian', 'Track Payment & Fulfillment')}
                    </button>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}
