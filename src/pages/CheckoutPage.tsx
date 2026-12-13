import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  MapPin,
  Phone,
  Plus,
  ShoppingBag,
  Store,
  Truck,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  canLocationFulfillCart,
  formatOrderStatusLabel,
  getLocalizedPaymentMethodOptions,
  orderStatusTone,
  type CartItem,
  type DeliveryMode,
  type FulfillmentLocationOption,
  type OrderRecord,
  type PaymentMethod,
} from '../shared/commerce';
import { resolveHubDeliveryTariff } from '../shared/dgoinksHub';
import {
  formatCurrencyAmount,
  validateAddressInput,
  type AddressRecord,
  type AppRoute,
  type AuthenticatedUser,
} from '../shared/ecosystem';
import { OrderInvoiceContent } from '../components/commerce/OrderInvoiceSection';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { TextAreaField, TextField } from '../components/ui/FormFields';
import { EmptyState, LoadingState } from '../components/ui/StateViews';
import { StatusBadge } from '../components/ui/StatusBadge';
import { evaluateOfflineTransactionGuard } from '../shared/pwa';
import { useLocalizedCopy } from '../utils/languageContext';
import { useOnlineStatus } from '../utils/pwaClient';
import { apiFetch } from '../utils/sessionClient';

interface CheckoutPageProps {
  items: CartItem[];
  authUser: AuthenticatedUser | null;
  onNavigate: (route: AppRoute) => void;
  onRequireAuth: (route: 'login' | 'register') => void;
  onClearCart: () => void;
  onOrderCompleted: () => Promise<void>;
}

export function CheckoutPage({
  items,
  authUser,
  onNavigate,
  onRequireAuth,
  onClearCart,
  onOrderCompleted,
}: CheckoutPageProps) {
  const { language, bi } = useLocalizedCopy();
  const isOnline = useOnlineStatus();
  const offlineGuard = evaluateOfflineTransactionGuard({ isOnline, mode: 'checkout' });
  const paymentOptions = useMemo(() => getLocalizedPaymentMethodOptions(language), [language]);
  const [loading, setLoading] = useState(true);
  const [fulfillmentOptions, setFulfillmentOptions] = useState<FulfillmentLocationOption[]>([]);
  const [addresses, setAddresses] = useState<AddressRecord[]>([]);

  const [selectedPartnerId, setSelectedPartnerId] = useState<string>('central');
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('delivery');
  const [selectedAddressId, setSelectedAddressId] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('bank_transfer');
  const [notes, setNotes] = useState('');

  // Quick inline address creator
  const [showAddrForm, setShowAddrForm] = useState(false);
  const [addrLabel, setAddrLabel] = useState('');
  const [recipientName, setRecipientName] = useState(authUser?.fullName ?? '');
  const [addrPhone, setAddrPhone] = useState(authUser?.phoneWhatsapp ?? '');
  const [streetLine, setStreetLine] = useState('');
  const [district, setDistrict] = useState('');
  const [city, setCity] = useState('');
  const [province, setProvince] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [addrErrors, setAddrErrors] = useState<Record<string, string>>({});
  const [savingAddr, setSavingAddr] = useState(false);

  // Guest Customer Checkout contact & address state
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestStreet, setGuestStreet] = useState('');
  const [guestDistrict, setGuestDistrict] = useState('');
  const [guestCity, setGuestCity] = useState('');
  const [guestProvince, setGuestProvince] = useState('');
  const [guestPostalCode, setGuestPostalCode] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(
    () => `chk-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`
  );

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [placedOrder, setPlacedOrder] = useState<OrderRecord | null>(null);
  const [activePromos, setActivePromos] = useState<any[]>([]);
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [appliedPromoQuote, setAppliedPromoQuote] = useState<{
    code: string;
    name: string;
    discountAmount: number;
  } | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [checkingPromo, setCheckingPromo] = useState(false);
  const [attributionStatus, setAttributionStatus] = useState<{
    attributed: boolean;
    affiliateCode?: string;
    linkCode?: string;
    linkId?: string | null;
    clickId?: string | null;
    resellerBusinessName?: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        let storedRef = '';
        try {
          storedRef = window.localStorage.getItem('dgoinks_affiliate_ref') || '';
        } catch {
          storedRef = '';
        }
        const attrUrl = storedRef
          ? `/api/affiliate/attribution-status?ref=${encodeURIComponent(storedRef)}`
          : '/api/affiliate/attribution-status';

        const fulfillmentPromise = fetch('/api/commerce/fulfillment-options').then((r) => r.json());
        const overviewPromise = authUser
          ? apiFetch('/api/portal/overview', { credentials: 'same-origin' }).then((r) => r.json())
          : Promise.resolve(null);
        const attrPromise = apiFetch(attrUrl, { credentials: 'same-origin' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);
        const promoPromise = fetch('/api/pricing/active-promotions')
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);

        const [fulData, ovData, attrData, promoData] = await Promise.all([
          fulfillmentPromise,
          overviewPromise,
          attrPromise,
          promoPromise,
        ]);
        if (cancelled) return;

        if (promoData && Array.isArray(promoData.promotions)) {
          setActivePromos(
            promoData.promotions.filter(
              (p: any) => Boolean(p.code) && (p.channelScope === 'all' || p.channelScope === 'website')
            )
          );
        }

        if (attrData && attrData.ok) {
          setAttributionStatus(attrData);
          try {
            if (attrData.attributed) {
              const canon = attrData.linkCode || attrData.affiliateCode;
              if (canon) {
                window.localStorage.setItem('dgoinks_affiliate_ref', String(canon));
              }
              if (attrData.clickId) {
                window.localStorage.setItem('dgoinks_affiliate_click_id', String(attrData.clickId));
              }
            } else if (
              attrData.reason === 'inactive' ||
              attrData.reason === 'self_referral' ||
              attrData.reason === 'expired'
            ) {
              window.localStorage.removeItem('dgoinks_affiliate_ref');
              window.localStorage.removeItem('dgoinks_affiliate_click_id');
            }
          } catch {
            // Ignore storage error
          }
        }

        const opts: FulfillmentLocationOption[] = Array.isArray(fulData?.items)
          ? fulData.items
          : [];
        setFulfillmentOptions(opts);

        // Auto-select first eligible location
        const firstEligible = opts.find((o) => canLocationFulfillCart(o, items).eligible);
        if (firstEligible) {
          setSelectedPartnerId(firstEligible.partnerProfileId ?? 'central');
        }

        if (ovData && Array.isArray(ovData.addresses)) {
          setAddresses(ovData.addresses);
          const def = ovData.addresses.find((a: AddressRecord) => a.isDefault) ?? ovData.addresses[0];
          if (def) setSelectedAddressId(def.id);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [authUser?.id]);

  useEffect(() => {
    if (placedOrder) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [placedOrder]);

  const subtotal = useMemo(
    () => items.reduce((sum, item) => sum + item.priceAmount * item.quantity, 0),
    [items]
  );

  const selectedLocation = useMemo(
    () =>
      fulfillmentOptions.find((o) => (o.partnerProfileId ?? 'central') === selectedPartnerId) ??
      null,
    [fulfillmentOptions, selectedPartnerId]
  );

  const selectedLocationCheck = useMemo(() => {
    if (!selectedLocation) return { eligible: false, missingProducts: [] as string[] };
    return canLocationFulfillCart(selectedLocation, items);
  }, [selectedLocation, items]);

  const alternativeStockedLocations = useMemo(
    () =>
      fulfillmentOptions.filter(
        (loc) =>
          (loc.partnerProfileId ?? 'central') !== selectedPartnerId &&
          canLocationFulfillCart(loc, items).eligible
      ),
    [fulfillmentOptions, items, selectedPartnerId]
  );

  const selectedMemberAddress = useMemo(
    () => addresses.find((a) => a.id === selectedAddressId) ?? null,
    [addresses, selectedAddressId]
  );

  useEffect(() => {
    if (!selectedLocation) return;
    if (deliveryMode === 'pickup' && selectedLocation.pickupEnabled === false && selectedLocation.deliveryEnabled !== false) {
      setDeliveryMode('delivery');
    } else if (deliveryMode === 'delivery' && selectedLocation.deliveryEnabled === false && selectedLocation.pickupEnabled !== false) {
      setDeliveryMode('pickup');
    }
  }, [selectedLocation, deliveryMode]);

  const hubPaySummary = selectedLocation?.partnerTier === 'dgoinks_hub' ? selectedLocation.paymentProfileSummary ?? null : null;

  const hubVerifiedOnline = hubPaySummary?.verificationStatus === 'VERIFIED';

  const isPaymentMethodAvailable = (code: PaymentMethod): boolean => {
    if (!selectedLocation || selectedLocation.partnerTier !== 'dgoinks_hub' || !hubPaySummary) {
      return true;
    }
    if (code === 'cod') {
      return Boolean(hubPaySummary.codEnabled ?? hubPaySummary.cashEnabled);
    }
    if (code === 'bank_transfer') {
      return hubVerifiedOnline && Boolean(hubPaySummary.bankTransferEnabled);
    }
    if (code === 'qris_manual') {
      return hubVerifiedOnline && Boolean(hubPaySummary.qrisEnabled);
    }
    return false;
  };

  const anyPaymentMethodAvailable = paymentOptions.some((o) => isPaymentMethodAvailable(o.code));

  useEffect(() => {
    if (!selectedLocation || selectedLocation.partnerTier !== 'dgoinks_hub' || !hubPaySummary) return;
    const isAvail = (code: PaymentMethod) => {
      if (code === 'cod') return Boolean(hubPaySummary.codEnabled ?? hubPaySummary.cashEnabled);
      if (code === 'bank_transfer') return hubVerifiedOnline && Boolean(hubPaySummary.bankTransferEnabled);
      if (code === 'qris_manual') return hubVerifiedOnline && Boolean(hubPaySummary.qrisEnabled);
      return false;
    };
    if (!isAvail(paymentMethod)) {
      const next = paymentOptions.find((o) => isAvail(o.code));
      if (next) setPaymentMethod(next.code);
    }
  }, [selectedLocation, hubPaySummary, hubVerifiedOnline, paymentMethod, paymentOptions]);

  const deliveryTariffEvaluation = useMemo(() => {
    if (deliveryMode !== 'delivery' || !selectedLocation) {
      return {
        allowed: true,
        mode: 'free' as const,
        shippingFeeAmount: 0,
        coverageMatched: true,
        reason: undefined,
      };
    }
    if (selectedLocation.partnerTier !== 'dgoinks_hub') {
      return {
        allowed: true,
        mode: 'free' as const,
        shippingFeeAmount: 0,
        coverageMatched: true,
        reason: undefined,
      };
    }
    const customerCity = authUser ? selectedMemberAddress?.city : guestCity.trim();
    const customerDistrict = authUser ? selectedMemberAddress?.district : guestDistrict.trim();
    const customerProvince = authUser ? selectedMemberAddress?.province : guestProvince.trim();
    return resolveHubDeliveryTariff({
      deliveryEnabled: Boolean(selectedLocation.deliveryEnabled),
      tariffMode: selectedLocation.deliveryTariffMode ?? 'unconfigured',
      flatFeeAmount: selectedLocation.deliveryFlatFeeAmount ?? null,
      coverageAreas: selectedLocation.deliveryCoverageAreas ?? [],
      customerCity: customerCity || undefined,
      customerDistrict: customerDistrict || undefined,
      customerProvince: customerProvince || undefined,
    });
  }, [
    authUser,
    deliveryMode,
    guestCity,
    guestDistrict,
    guestProvince,
    selectedLocation,
    selectedMemberAddress,
  ]);

  const estimatedShippingCost = deliveryMode === 'delivery' && deliveryTariffEvaluation.allowed
    ? deliveryTariffEvaluation.shippingFeeAmount
    : 0;
  const promoDiscountAmount = appliedPromoQuote?.discountAmount ?? 0;
  const grandTotal = Math.max(0, subtotal - promoDiscountAmount) + estimatedShippingCost;

  const handleApplyPromoCode = async (overrideCode?: string) => {
    const code = (overrideCode ?? promoCodeInput).trim().toUpperCase();
    if (overrideCode !== undefined) setPromoCodeInput(code);
    if (!code) {
      setAppliedPromoQuote(null);
      setPromoError(null);
      return;
    }
    setCheckingPromo(true);
    setPromoError(null);
    try {
      const res = await apiFetch('/api/pricing/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          channel: 'website',
          promoCode: code,
          items: items.map((i) => ({
            productId: i.productId,
            variantId: i.variantId ?? null,
            quantity: i.quantity,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.appliedPromo) {
        setAppliedPromoQuote(null);
        setPromoError(json.message ?? bi('Kode promo tidak berlaku.', 'Promo code does not apply.'));
        return;
      }
      setAppliedPromoQuote({
        code: json.appliedPromo.code,
        name: json.appliedPromo.name,
        discountAmount: Number(json.discountAmount ?? 0),
      });
    } catch {
      setPromoError(bi('Gagal memverifikasi kode promo.', 'Failed to verify promo code.'));
    } finally {
      setCheckingPromo(false);
    }
  };

  const handleSaveInlineAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddrErrors({});
    const payload = {
      label: addrLabel,
      recipientName,
      phoneWhatsapp: addrPhone,
      streetLine,
      district,
      city,
      province,
      postalCode,
    };
    const check = validateAddressInput(payload);
    if (!check.valid) {
      setAddrErrors(check.errors as Record<string, string>);
      return;
    }

    setSavingAddr(true);
    try {
      const res = await apiFetch('/api/portal/addresses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.id) {
        const ovRes = await apiFetch('/api/portal/overview', { credentials: 'same-origin' });
        const ovData = await ovRes.json();
        if (Array.isArray(ovData.addresses)) {
          setAddresses(ovData.addresses);
        }
        setSelectedAddressId(data.id);
        setShowAddrForm(false);
        setAddrLabel('');
        setStreetLine('');
        setDistrict('');
        setCity('');
        setProvince('');
        setPostalCode('');
      } else if (data.errors) {
        setAddrErrors(data.errors);
      }
    } finally {
      setSavingAddr(false);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (!offlineGuard.allowed) {
      setSubmitError(
        language === 'en'
          ? offlineGuard.reasonEn || 'Internet connection required to place orders.'
          : offlineGuard.reasonId || 'Koneksi internet diperlukan untuk membuat pesanan.'
      );
      return;
    }

    if (!selectedLocationCheck.eligible) {
      setSubmitError(
        bi(
          'Silakan pilih gudang pusat atau DGOINKS Hub yang memiliki stok untuk semua produk di keranjang.',
          'Please select a fulfillment warehouse or Hub that holds stock for all items.'
        )
      );
      return;
    }

    if (deliveryMode === 'delivery' && !deliveryTariffEvaluation.allowed) {
      setSubmitError(
        deliveryTariffEvaluation.reason ??
          bi(
            'Pengiriman dari Hub ini belum tersedia atau tujuan di luar jangkauan.',
            'Delivery from this Hub is unavailable or destination is outside coverage.'
          )
      );
      return;
    }

    if (authUser) {
      if (deliveryMode === 'delivery' && !selectedAddressId) {
        setSubmitError(
          bi('Silakan pilih atau tambahkan alamat pengiriman.', 'Please select or add a delivery address.')
        );
        return;
      }
    } else {
      if (guestName.trim().length < 2 || guestPhone.replace(/[^0-9]/g, '').length < 8) {
        setSubmitError(
          bi(
            'Silakan isi nama lengkap dan nomor HP / WhatsApp yang valid.',
            'Please provide your full name and valid phone/WhatsApp number.'
          )
        );
        return;
      }
      if (
        deliveryMode === 'delivery' &&
        (guestStreet.trim().length < 5 ||
          guestCity.trim().length < 2 ||
          guestProvince.trim().length < 2)
      ) {
        setSubmitError(
          bi(
            'Silakan lengkapi alamat jalan, kota, dan provinsi untuk pengiriman.',
            'Please fill in complete street address, city, and province for delivery.'
          )
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      let affiliateCode: string | undefined;
      let affiliateClickId: string | undefined;
      try {
        if (attributionStatus?.attributed === false) {
          affiliateCode = undefined;
          affiliateClickId = undefined;
        } else {
          affiliateCode =
            attributionStatus?.linkCode ||
            attributionStatus?.affiliateCode ||
            window.localStorage.getItem('dgoinks_affiliate_ref') ||
            undefined;
          affiliateClickId =
            attributionStatus?.clickId ||
            window.localStorage.getItem('dgoinks_affiliate_click_id') ||
            undefined;
        }
      } catch {
        affiliateCode = undefined;
        affiliateClickId = undefined;
      }
      const res = await apiFetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          items: items.map((i) => ({
            productId: i.productId,
            variantId: i.variantId ?? null,
            quantity: i.quantity,
          })),
          fulfillmentPartnerId: selectedPartnerId === 'central' ? null : selectedPartnerId,
          deliveryMode,
          shippingAddressId: authUser && deliveryMode === 'delivery' ? selectedAddressId : null,
          guestShipping: !authUser
            ? {
                recipientName: guestName.trim(),
                phoneWhatsapp: guestPhone.trim(),
                email: guestEmail.trim() || undefined,
                streetLine: guestStreet.trim(),
                district: guestDistrict.trim() || undefined,
                city: guestCity.trim(),
                province: guestProvince.trim(),
                postalCode: guestPostalCode.trim() || undefined,
              }
            : null,
          paymentMethod,
          promoCode: appliedPromoQuote?.code || undefined,
          affiliateCode,
          affiliateClickId,
          notes,
          idempotencyKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSubmitError(data.message ?? bi('Checkout belum dapat diproses.', 'Unable to complete checkout.'));
        return;
      }

      setPlacedOrder(data.order);
      setIdempotencyKey(`chk-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`);
      onClearCart();
      await onOrderCompleted();
    } catch {
      setSubmitError(
        bi(
          'Terjadi gangguan jaringan saat menghubungi server pemesanan.',
          'Network error communicating with ordering server.'
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  // Post-Order Confirmation Receipt
  if (placedOrder) {
    const paymentOpt = paymentOptions.find(
      (p) => p.code === placedOrder.payment?.paymentMethod
    );
    const payRec = placedOrder.payment;
    const isHubRecipient = payRec?.recipientType === 'dgoinks_hub';
    const recipientTitle =
      payRec?.recipientLabelSnapshot || placedOrder.fulfillmentLocationLabel || 'DGOINKS Hub';
    const reservationDeadline =
      placedOrder.stockReservationExpiresAt || payRec?.expiresAt || null;

    const paymentInstructionText =
      payRec?.paymentMethod === 'bank_transfer'
        ? isHubRecipient
          ? bi(
              `Lakukan transfer langsung ke rekening resmi DGOINKS Hub (${recipientTitle}) dengan mencantumkan Nomor Pesanan, lalu unggah bukti/referensi transfer di halaman Lacak Pesanan.`,
              `Transfer directly to the serving DGOINKS Hub account (${recipientTitle}) with your Order Number, then submit your transfer proof/reference in Track Order.`
            )
          : bi(
              'Cantumkan Nomor Pesanan pada keterangan transfer, lalu kirim nomor referensi transfer di menu Lacak Pesanan untuk verifikasi.',
              'Include your Order Number in the transfer remark, then submit your bank transfer reference in Order Tracking for verification.'
            )
        : payRec?.paymentMethod === 'qris_manual'
          ? isHubRecipient
            ? bi(
                `Pindai QRIS resmi milik ${recipientTitle} dan kirim kode referensi pembayaran pada halaman Lacak Pesanan untuk verifikasi oleh Hub.`,
                `Scan the official QRIS of ${recipientTitle} and submit your payment reference on Track Order for Hub verification.`
              )
            : bi(
                'Pindai QRIS resmi PT AINK JAYA SEJAHTERA dan masukkan kode referensi pembayaran pada Portal untuk verifikasi.',
                'Scan the official PT AINK JAYA SEJAHTERA merchant QRIS issued at order confirmation and upload or enter the payment reference.'
              )
          : bi(
              'Siapkan pembayaran tunai sesuai nominal saat kurir tiba atau saat verifikasi pengambilan di DGOINKS Hub.',
              'Have exact payment ready when your DGOINKS Hub courier arrives or during Hub pickup verification.'
            );

    return (
      <div className="bg-[#FAFFF4] min-h-[75vh] py-10 sm:py-14">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 space-y-6">
          <Card padding="lg" className="no-print">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#DCE8D0] pb-5">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-[#DDF2C5] text-[#28643B]">
                  <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#28643B]">
                    {bi('Pesanan Berhasil Dicatat', 'Order Confirmed')}
                  </p>
                  <h1 className="mt-0.5 font-display text-2xl font-bold text-[#17211B] tabular-nums">
                    {placedOrder.orderNumber}
                  </h1>
                  <p className="mt-1 text-xs text-[#5A695E]">
                    {bi('Pemenuhan:', 'Fulfillment:')} {placedOrder.fulfillmentLocationLabel}
                  </p>
                </div>
              </div>
              <StatusBadge
                tone={orderStatusTone(placedOrder.orderStatus)}
                label={formatOrderStatusLabel(placedOrder.orderStatus, language)}
              />
            </div>

            {paymentOpt ? (
              <div className="mt-5 rounded-[14px] border border-[#B9DBA0] bg-[#DDF2C5]/75 p-4 text-xs text-[#174B3D] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-[#28643B]">
                    {bi('Metode Pembayaran:', 'Payment Method:')} {paymentOpt.label}
                  </p>
                  {isHubRecipient ? (
                    <span className="rounded-[6px] border border-[#8FD85B] bg-[#FFFFFF] px-2 py-0.5 font-semibold text-[#174B3D]">
                      {bi('Penerima Langsung: DGOINKS Hub', 'Direct Recipient: DGOINKS Hub')}
                    </span>
                  ) : null}
                </div>
                <p className="leading-relaxed text-[#28643B]">{paymentInstructionText}</p>
                {isHubRecipient && (payRec?.recipientBankName || payRec?.recipientQrisMerchantId || payRec?.recipientQrisImageUrl) ? (
                  <div className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3 text-[#17211B] space-y-1">
                    <p className="font-semibold text-[#28643B]">
                      {bi('Tujuan Pembayaran Resmi Hub:', 'Official Hub Payment Destination:')} {recipientTitle}
                    </p>
                    {payRec.paymentMethod === 'bank_transfer' && payRec.recipientBankName ? (
                      <p className="font-mono text-xs">
                        {payRec.recipientBankName} · {payRec.recipientAccountNumber || '-'} · a.n.{' '}
                        <span className="font-sans font-semibold">{payRec.recipientAccountHolder || '-'}</span>
                      </p>
                    ) : null}
                    {payRec.paymentMethod === 'qris_manual' && (payRec.recipientQrisMerchantId || payRec.recipientQrisImageUrl) ? (
                      <div className="space-y-1.5">
                        {payRec.recipientQrisMerchantId ? (
                          <p className="font-mono text-xs">
                            QRIS Merchant ID: <strong>{payRec.recipientQrisMerchantId}</strong>
                          </p>
                        ) : null}
                        {payRec.recipientQrisImageUrl ? (
                          <img
                            src={payRec.recipientQrisImageUrl}
                            alt={`QRIS ${recipientTitle}`}
                            className="h-36 w-36 rounded-[8px] border border-[#DCE8D0] object-contain bg-[#FFFFFF] p-1"
                          />
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {reservationDeadline ? (
                  <p className="text-[11px] font-medium text-[#6B4A08]">
                    {bi('Batas waktu pembayaran & reservasi stok:', 'Payment & stock reservation deadline:')}{' '}
                    <span className="font-mono font-bold">
                      {reservationDeadline.slice(0, 16).replace('T', ' ')} UTC
                    </span>
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="mt-6 flex flex-wrap gap-3">
              {authUser ? (
                <Button variant="primary" onClick={() => onNavigate('portal')}>
                  {bi('Lacak Pesanan & Pembayaran di Portal', 'Track Order & Payment in Portal')}
                </Button>
              ) : (
                <Button variant="primary" onClick={() => onNavigate('track')}>
                  {bi('Buka Halaman Cek Pesanan', 'Open Track Order Page')}
                </Button>
              )}
              {!authUser ? (
                <Button variant="outline" onClick={() => onRequireAuth('register')}>
                  {bi('Daftar Akun Member', 'Register Member Account')}
                </Button>
              ) : (
                <Button variant="outline" onClick={() => onNavigate('track')}>
                  {bi('Buka Halaman Cek Pesanan', 'Open Track Order Page')}
                </Button>
              )}
              <Button variant="outline" onClick={() => onNavigate('products')}>
                {bi('Lanjut Lihat Katalog', 'Continue Browsing Catalog')}
              </Button>
            </div>
          </Card>

          <div className="space-y-2">
            <p className="no-print font-display text-base font-bold text-[#17211B]">
              {bi('Struk & Invoice Lengkap Pesanan Anda', 'Your Full Receipt & Official Invoice')}
            </p>
            <OrderInvoiceContent order={placedOrder} defaultMode="receipt" />
          </div>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="bg-[#FAFFF4] min-h-[70vh] py-12">
        <div className="mx-auto max-w-2xl px-4">
          <EmptyState
            title={bi('Tas Belanja Anda Kosong', 'Your Shopping Bag is Empty')}
            description={bi(
              'Tambahkan produk DGOINKS berharga resmi dari katalog sebelum melanjutkan checkout.',
              'Add priced DGOINKS products from the catalog before proceeding to checkout.'
            )}
            action={
              <Button variant="primary" onClick={() => onNavigate('products')}>
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                <span>{bi('Jelajahi Produk', 'Explore Products')}</span>
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#FAFFF4] min-h-[78vh] py-10 sm:py-12">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onNavigate('products')}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#28643B] hover:underline cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{bi('Kembali ke Katalog', 'Back to Catalog')}</span>
        </button>

        <div className="mt-4">
          <p className="text-xs font-semibold text-[#28643B]">
            {bi('Pemesanan Resmi DGOINKS', 'DGOINKS Digital Commerce')}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-[#17211B] sm:text-3xl">
            {bi('Checkout & Pengiriman', 'Checkout & Fulfillment')}
          </h1>
        </div>

        {attributionStatus?.attributed && attributionStatus.affiliateCode ? (
          <div
            data-testid="checkout-affiliate-banner"
            className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#B9DBA0] bg-[#EAF6E5] px-4 py-3 text-xs text-[#174B3D]"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#28643B]" aria-hidden="true" />
              <span>
                <strong>{bi('Tautan Reseller Terhubung:', 'Reseller Link Connected:')}</strong>{' '}
                {attributionStatus.resellerBusinessName || bi('Reseller Resmi DGOINKS', 'Official DGOINKS Reseller')}{' '}
                <span className="font-mono font-semibold text-[#28643B]">
                  ({attributionStatus.affiliateCode})
                </span>
              </span>
            </div>
            <span className="text-[11px] font-medium text-[#28643B]">
              {bi('Berlaku untuk Pembeli Tamu & Member', 'Valid for Guest & Member Orders')}
            </span>
          </div>
        ) : null}

        {!authUser ? (
          <Card padding="sm" className="mt-5 border-[#B9DBA0] bg-[#DDF2C5]/55">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-semibold text-[#28643B]">
                  {bi(
                    'Checkout Tamu Tersedia (Masuk Member Opsional)',
                    'Guest Customer Checkout Ready (Optional Member Sign-In)'
                  )}
                </p>
                <p className="mt-0.5 text-xs text-[#5A695E]">
                  {bi(
                    'Selesaikan pesanan langsung di bawah tanpa mendaftar, atau masuk untuk menikmati harga jenjang member, alamat tersimpan, dan pelacakan di portal.',
                    'Complete your order directly below without registering, or sign in to access member tier pricing, saved addresses, and portal tracking.'
                  )}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => onRequireAuth('login')}>
                  {bi('Masuk Member', 'Member Sign In')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => onRequireAuth('register')}>
                  {bi('Daftar', 'Register')}
                </Button>
              </div>
            </div>
          </Card>
        ) : null}

        {loading ? (
          <div className="mt-6">
            <LoadingState rows={3} />
          </div>
        ) : (
          <form onSubmit={handlePlaceOrder} className="mt-6 grid gap-6 lg:grid-cols-12">
            {/* Left Checkout Steps */}
            <div className="min-w-0 lg:col-span-7 space-y-6">
              {/* Step 1: Fulfillment Source */}
              <Card padding="lg">
                <div className="flex items-start gap-3">
                  <Store className="mt-0.5 h-5 w-5 text-[#28643B] shrink-0" aria-hidden="true" />
                  <div>
                    <h2 className="font-display text-base font-bold text-[#17211B]">
                      {bi('1. Pilih Sumber Pengiriman & DGOINKS Hub', '1. Select Fulfillment Source & DGOINKS Hub')}
                    </h2>
                    <p className="mt-0.5 text-xs text-[#5A695E]">
                      {bi(
                        'Pilih Gudang Pusat atau DGOINKS Hub resmi dengan stok tersedia. Sistem tidak mengalihkan Hub pilihan Anda secara otomatis.',
                        'Choose Central Warehouse or an active DGOINKS Hub holding live stock. Your selected Hub will never be switched automatically.'
                      )}
                    </p>
                  </div>
                </div>

                <div className="mt-4 space-y-2.5">
                  {fulfillmentOptions.map((loc) => {
                    const key = loc.partnerProfileId ?? 'central';
                    const check = canLocationFulfillCart(loc, items);
                    const isSelected = selectedPartnerId === key;
                    const isHub = loc.partnerTier === 'dgoinks_hub';
                    const tariffLabel = !isHub
                      ? bi('Pengiriman Pusat Resmi', 'Official Central Fulfillment')
                      : loc.deliveryEnabled === false
                        ? bi('Khusus Pickup', 'Pickup Only')
                        : loc.deliveryTariffMode === 'free'
                          ? bi('Kirim Hub: Gratis', 'Hub Delivery: Free')
                          : loc.deliveryTariffMode === 'flat' && loc.deliveryFlatFeeAmount != null
                            ? bi(
                                `Kirim Hub: ${formatCurrencyAmount(loc.deliveryFlatFeeAmount, 'IDR')}`,
                                `Hub Delivery: ${formatCurrencyAmount(loc.deliveryFlatFeeAmount, 'IDR')}`
                              )
                            : bi('Tarif Kirim Belum Diatur Admin', 'Delivery Tariff Unconfigured');
                    return (
                      <label
                        key={key}
                        data-testid={`fulfillment-option-${key}`}
                        className={`flex flex-col gap-2.5 rounded-[12px] border p-3.5 text-xs transition-colors ${
                          !check.eligible
                            ? 'border-[#DCE8D0] bg-[#FAFFF4] opacity-70 cursor-pointer'
                            : isSelected
                              ? 'border-[#28643B] bg-[#DDF2C5]/55 cursor-pointer'
                              : 'border-[#DCE8D0] bg-[#FFFFFF] hover:border-[#C5D8BE] cursor-pointer'
                        }`}
                      >
                        <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <input
                              type="radio"
                              name="fulfillmentLocation"
                              value={key}
                              checked={isSelected}
                              onChange={() => setSelectedPartnerId(key)}
                              className="mt-0.5 h-4 w-4 accent-[#28643B] shrink-0"
                            />
                            <div className="min-w-0 space-y-1">
                              <p className="font-semibold text-[#17211B]">{loc.locationLabel}</p>
                              <p className="text-[#5A695E]">
                                {loc.publicAddress ? `${loc.publicAddress} · ` : ''}
                                {loc.cityProvince}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#5A695E]">
                                {loc.operatingHours ? (
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="h-3 w-3 text-[#28643B]" aria-hidden="true" />
                                    {loc.operatingHours}
                                  </span>
                                ) : null}
                                {loc.operationalPhone ? (
                                  <span className="inline-flex items-center gap-1">
                                    <Phone className="h-3 w-3 text-[#28643B]" aria-hidden="true" />
                                    {loc.operationalPhone}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </div>
                          <StatusBadge
                            tone={check.eligible ? 'success' : 'warning'}
                            label={
                              check.eligible
                                ? bi('Stok Tersedia', 'In Stock')
                                : bi('Stok Tidak Cukup', 'Insufficient Stock')
                            }
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pl-6 text-[11px]">
                          {loc.pickupEnabled !== false ? (
                            <span className="rounded-[6px] bg-[#EAF6E5] px-2 py-0.5 font-medium text-[#174B3D]">
                              {bi('Ambil di Hub', 'Pickup Ready')}
                            </span>
                          ) : null}
                          {loc.deliveryEnabled !== false ? (
                            <span
                              className={`rounded-[6px] px-2 py-0.5 font-medium ${
                                isHub && loc.deliveryTariffMode === 'unconfigured'
                                  ? 'bg-[#FDF4D9] text-[#7D570C]'
                                  : 'bg-[#ECF9FE] text-[#0E5A75]'
                              }`}
                            >
                              {tariffLabel}
                            </span>
                          ) : null}
                          {loc.deliveryCoverageAreas && loc.deliveryCoverageAreas.length > 0 ? (
                            <span className="text-[#5A695E]">
                              {bi('Jangkauan:', 'Coverage:')} {loc.deliveryCoverageAreas.join(', ')}
                            </span>
                          ) : null}
                        </div>

                        {items.length > 0 ? (
                          <div className="flex flex-wrap gap-2 pl-6 text-[11px] text-[#5A695E]">
                            {items.map((it) => {
                              const qtyAvail =
                                it.variantId && loc.stockByVariantKey
                                  ? (loc.stockByVariantKey[`${it.productId}::${it.variantId}`] ??
                                    loc.stockByProductId[it.productId] ??
                                    0)
                                  : (loc.stockByProductId[it.productId] ?? 0);
                              return (
                                <span
                                  key={`${it.productId}::${it.variantId ?? 'b'}`}
                                  className={`rounded-[6px] border px-2 py-0.5 tabular-nums ${
                                    qtyAvail >= it.quantity
                                      ? 'border-[#DCE8D0] bg-[#FFFFFF] text-[#17211B]'
                                      : 'border-[#F2CDD2] bg-[#FCEEEF] text-[#9F303F]'
                                  }`}
                                >
                                  {it.name}
                                  {it.variantName ? ` (${it.variantName})` : ''}: {qtyAvail} {bi('tersedia', 'avail')}
                                </span>
                              );
                            })}
                          </div>
                        ) : null}
                      </label>
                    );
                  })}
                </div>

                {!selectedLocationCheck.eligible ? (
                  <div className="mt-4 rounded-[12px] border border-[#E7CFA2] bg-[#FDF4D9]/70 p-3.5 text-xs text-[#6B4A08] space-y-2">
                    <div className="flex items-start gap-2 font-semibold">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        {bi(
                          'Stok pada lokasi pilihan Anda tidak mencukupi untuk seluruh item di keranjang. Silakan pilih lokasi lain secara manual:',
                          'Selected location lacks sufficient stock for all items. Please manually pick an alternative stocked location:'
                        )}
                      </span>
                    </div>
                    {alternativeStockedLocations.length > 0 ? (
                      <div className="flex flex-wrap gap-2 pl-6">
                        {alternativeStockedLocations.map((alt) => {
                          const altKey = alt.partnerProfileId ?? 'central';
                          return (
                            <Button
                              key={altKey}
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setSelectedPartnerId(altKey)}
                            >
                              {alt.locationLabel}
                            </Button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="pl-6 text-[11px]">
                        {bi(
                          'Kurangi jumlah item atau hubungi admin untuk ketersediaan stok terbaru.',
                          'Reduce item quantities or contact support for restock availability.'
                        )}
                      </p>
                    )}
                  </div>
                ) : null}
              </Card>

              {/* Step 2: Delivery Mode & Address */}
              <Card padding="lg">
                <div className="flex items-start gap-3">
                  <Truck className="mt-0.5 h-5 w-5 text-[#28643B] shrink-0" aria-hidden="true" />
                  <div>
                    <h2 className="font-display text-base font-bold text-[#17211B]">
                      {bi('2. Metode Penerimaan', '2. Delivery Method')}
                    </h2>
                    <p className="mt-0.5 text-xs text-[#5A695E]">
                      {bi(
                        'Kirim dari Hub ke alamat Anda atau ambil langsung di Hub yang dipilih.',
                        'Deliver from the selected Hub to your address or pick up directly at the Hub.'
                      )}
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 rounded-[12px] bg-[#F1F3F2] p-1">
                  <button
                    type="button"
                    disabled={selectedLocation?.deliveryEnabled === false}
                    onClick={() => setDeliveryMode('delivery')}
                    className={`min-h-[40px] rounded-[9px] px-3 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      deliveryMode === 'delivery'
                        ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                        : 'text-[#5A695E] hover:text-[#17211B]'
                    }`}
                  >
                    {bi('Kirim dari Hub', 'Delivery from Hub')}
                  </button>
                  <button
                    type="button"
                    disabled={selectedLocation?.pickupEnabled === false}
                    onClick={() => setDeliveryMode('pickup')}
                    className={`min-h-[40px] rounded-[9px] px-3 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      deliveryMode === 'pickup'
                        ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                        : 'text-[#5A695E] hover:text-[#17211B]'
                    }`}
                  >
                    {bi('Ambil Sendiri di Hub', 'Pickup at Hub')}
                  </button>
                </div>

                {deliveryMode === 'delivery' && !deliveryTariffEvaluation.allowed ? (
                  <div
                    role="alert"
                    data-testid="checkout-tariff-warning"
                    className="mt-3 rounded-[12px] border border-[#E7CFA2] bg-[#FDF4D9] px-3.5 py-2.5 text-xs text-[#6B4A08]"
                  >
                    {deliveryTariffEvaluation.reason}
                  </div>
                ) : null}

                {!authUser ? (
                  <div className="mt-4 space-y-3">
                    <div className="grid gap-3 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:grid-cols-2">
                      <TextField
                        id="chk-guest-name"
                        label={bi('Nama Lengkap / Penerima', 'Full Name / Recipient')}
                        required
                        placeholder={bi('Contoh: Budi Santoso', 'e.g. Budi Santoso')}
                        value={guestName}
                        onChange={(e) => setGuestName(e.target.value)}
                      />
                      <TextField
                        id="chk-guest-phone"
                        label={bi('Nomor HP / WhatsApp', 'Phone / WhatsApp Number')}
                        required
                        placeholder="0812..."
                        value={guestPhone}
                        onChange={(e) => setGuestPhone(e.target.value)}
                      />
                      <div className="sm:col-span-2">
                        <TextField
                          id="chk-guest-email"
                          label={bi('Email (Opsional untuk Pembaruan Status)', 'Email (Optional for Order Updates)')}
                          type="email"
                          placeholder="nama@domain.com"
                          value={guestEmail}
                          onChange={(e) => setGuestEmail(e.target.value)}
                        />
                      </div>

                      {deliveryMode === 'delivery' ? (
                        <>
                          <div className="sm:col-span-2">
                            <TextField
                              id="chk-guest-street"
                              label={bi('Alamat Lengkap', 'Street Address')}
                              required
                              placeholder={bi('Nama jalan, nomor rumah, RT/RW', 'Street name, house number, RT/RW')}
                              value={guestStreet}
                              onChange={(e) => setGuestStreet(e.target.value)}
                            />
                          </div>
                          <TextField
                            id="chk-guest-district"
                            label={bi('Kecamatan', 'District / Kecamatan')}
                            value={guestDistrict}
                            onChange={(e) => setGuestDistrict(e.target.value)}
                          />
                          <TextField
                            id="chk-guest-city"
                            label={bi('Kota / Kabupaten', 'City')}
                            required
                            value={guestCity}
                            onChange={(e) => setGuestCity(e.target.value)}
                          />
                          <TextField
                            id="chk-guest-province"
                            label={bi('Provinsi', 'Province')}
                            required
                            value={guestProvince}
                            onChange={(e) => setGuestProvince(e.target.value)}
                          />
                          <TextField
                            id="chk-guest-postal"
                            label={bi('Kode Pos', 'Postal Code')}
                            value={guestPostalCode}
                            onChange={(e) => setGuestPostalCode(e.target.value)}
                          />
                        </>
                      ) : (
                        <div className="sm:col-span-2 rounded-[10px] border border-[#B9DBA0] bg-[#EAF6E5]/70 p-3 text-xs text-[#174B3D] space-y-1">
                          <div className="flex items-center gap-2 font-semibold">
                            <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>{selectedLocation?.locationLabel ?? bi('Hub Terpilih', 'Selected Hub')}</span>
                          </div>
                          <p>
                            {selectedLocation?.publicAddress || selectedLocation?.cityProvince || '-'}
                            {selectedLocation?.operatingHours ? ` · Jam Operasional: ${selectedLocation.operatingHours}` : ''}
                          </p>
                          <p className="text-[11px] text-[#5A695E]">
                            {bi(
                              'Kode Pickup unik diterbitkan setelah pesanan dibuat. Tunjukkan kode & identitas saat mengambil pesanan di meja Pickup Hub.',
                              'A unique Pickup Code is issued upon order confirmation. Present it at the Hub pickup desk.'
                            )}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                ) : deliveryMode === 'delivery' ? (
                  <div className="mt-4 space-y-3">
                    {addresses.length > 0 ? (
                      <div className="space-y-2">
                        {addresses.map((addr) => (
                          <label
                            key={addr.id}
                            className={`flex items-start gap-2.5 rounded-[12px] border p-3.5 text-xs cursor-pointer ${
                              selectedAddressId === addr.id
                                ? 'border-[#28643B] bg-[#DDF2C5]/50'
                                : 'border-[#DCE8D0] bg-[#FFFFFF]'
                            }`}
                          >
                            <input
                              type="radio"
                              name="shippingAddress"
                              value={addr.id}
                              checked={selectedAddressId === addr.id}
                              onChange={() => setSelectedAddressId(addr.id)}
                              className="mt-0.5 h-4 w-4 accent-[#28643B]"
                            />
                            <div>
                              <p className="font-semibold text-[#17211B]">
                                {addr.label} · {addr.recipientName} ({addr.phoneWhatsapp})
                              </p>
                              <p className="mt-0.5 text-[#5A695E]">
                                {addr.streetLine}
                                {addr.district ? `, ${addr.district}` : ''}, {addr.city},{' '}
                                {addr.province} {addr.postalCode ?? ''}
                              </p>
                            </div>
                          </label>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-[#5A695E]">
                        {bi(
                          'Belum ada alamat pengiriman tersimpan. Tambahkan alamat baru di bawah:',
                          'No saved delivery addresses yet. Add one below:'
                        )}
                      </p>
                    )}

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setShowAddrForm((prev) => !prev)}
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {showAddrForm
                          ? bi('Tutup Formulir Alamat', 'Close Address Form')
                          : bi('Tambah Alamat Pengiriman', 'Add Delivery Address')}
                      </span>
                    </Button>

                    {showAddrForm ? (
                      <div className="grid gap-3 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:grid-cols-2">
                        <TextField
                          id="chk-addr-label"
                          label={bi('Label Alamat', 'Address Label')}
                          placeholder={bi('Rumah / Kantor', 'Home / Office')}
                          value={addrLabel}
                          error={addrErrors.label}
                          onChange={(e) => setAddrLabel(e.target.value)}
                        />
                        <TextField
                          id="chk-addr-recipient"
                          label={bi('Nama Penerima', 'Recipient Name')}
                          value={recipientName}
                          error={addrErrors.recipientName}
                          onChange={(e) => setRecipientName(e.target.value)}
                        />
                        <TextField
                          id="chk-addr-phone"
                          label={bi('HP / WhatsApp', 'Phone / WhatsApp')}
                          value={addrPhone}
                          error={addrErrors.phoneWhatsapp}
                          onChange={(e) => setAddrPhone(e.target.value)}
                        />
                        <TextField
                          id="chk-addr-district"
                          label={bi('Kecamatan', 'District')}
                          value={district}
                          onChange={(e) => setDistrict(e.target.value)}
                        />
                        <div className="sm:col-span-2">
                          <TextField
                            id="chk-addr-street"
                            label={bi('Alamat Jalan', 'Street Address')}
                            value={streetLine}
                            error={addrErrors.streetLine}
                            onChange={(e) => setStreetLine(e.target.value)}
                          />
                        </div>
                        <TextField
                          id="chk-addr-city"
                          label={bi('Kota / Kabupaten', 'City')}
                          value={city}
                          error={addrErrors.city}
                          onChange={(e) => setCity(e.target.value)}
                        />
                        <TextField
                          id="chk-addr-province"
                          label={bi('Provinsi', 'Province')}
                          value={province}
                          error={addrErrors.province}
                          onChange={(e) => setProvince(e.target.value)}
                        />
                        <TextField
                          id="chk-addr-postal"
                          label={bi('Kode Pos', 'Postal Code')}
                          value={postalCode}
                          onChange={(e) => setPostalCode(e.target.value)}
                        />
                        <div className="flex items-end justify-end">
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            disabled={savingAddr}
                            onClick={handleSaveInlineAddress}
                          >
                            {savingAddr
                              ? bi('Menyimpan...', 'Saving...')
                              : bi('Simpan & Gunakan Alamat', 'Save & Use Address')}
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="mt-4 rounded-[12px] border border-[#B9DBA0] bg-[#EAF6E5]/70 p-3.5 text-xs text-[#174B3D] space-y-1">
                    <div className="flex items-center gap-2 font-semibold">
                      <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{selectedLocation?.locationLabel ?? bi('Hub Terpilih', 'Selected Hub')}</span>
                    </div>
                    <p>
                      {selectedLocation?.publicAddress || selectedLocation?.cityProvince || '-'}
                      {selectedLocation?.operatingHours ? ` · Jam Operasional: ${selectedLocation.operatingHours}` : ''}
                    </p>
                    <p className="text-[11px] text-[#5A695E]">
                      {bi(
                        'Kode Pickup unik & QR verifikasi diterbitkan setelah checkout dan dapat dilihat di Invoice serta menu Lacak Pesanan.',
                        'Your unique Pickup Code & verification QR will appear on the receipt and inside Order Tracking.'
                      )}
                    </p>
                  </div>
                )}
              </Card>

              {/* Step 3: Payment Method */}
              <Card padding="lg">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-start gap-3 min-w-0">
                    <CreditCard className="mt-0.5 h-5 w-5 text-[#28643B] shrink-0" aria-hidden="true" />
                    <div>
                      <h2 className="font-display text-base font-bold text-[#17211B]">
                        {bi('3. Metode Pembayaran & Catatan', '3. Payment Method & Notes')}
                      </h2>
                      <p className="mt-0.5 text-xs text-[#5A695E]">
                        {selectedLocation?.partnerTier === 'dgoinks_hub'
                          ? bi(
                              `Pembayaran masuk langsung ke rekening atau QRIS resmi ${selectedLocation.locationLabel}.`,
                              `Payments go directly to the verified bank account or QRIS of ${selectedLocation.locationLabel}.`
                            )
                          : bi(
                              'Seluruh transaksi tercatat langsung secara aman di bawah PT AINK JAYA SEJAHTERA.',
                              'All transactions are recorded securely under PT AINK JAYA SEJAHTERA.'
                            )}
                      </p>
                    </div>
                  </div>
                  {hubPaySummary ? (
                    <StatusBadge
                      tone={hubVerifiedOnline ? 'success' : 'warning'}
                      label={
                        hubVerifiedOnline
                          ? bi('Rekening & QRIS Hub Terverifikasi', 'Verified Hub Account')
                          : bi('Menunggu Verifikasi Pembayaran Hub', 'Hub Verification Pending')
                      }
                    />
                  ) : null}
                </div>

                {hubPaySummary ? (
                  <div
                    data-testid="checkout-hub-payment-summary"
                    className={`mt-3 rounded-[12px] border p-3 text-xs space-y-1 ${
                      hubVerifiedOnline
                        ? 'border-[#B9DBA0] bg-[#EAF6E5]/65 text-[#174B3D]'
                        : 'border-[#E7CFA2] bg-[#FDF4D9] text-[#6B4A08]'
                    }`}
                  >
                    {hubVerifiedOnline ? (
                      <>
                        <p className="font-semibold">
                          {bi('Penerima Pembayaran:', 'Payment Recipient:')} {selectedLocation?.locationLabel}
                        </p>
                        {hubPaySummary.bankName ? (
                          <p className="font-mono text-[11px]">
                            {hubPaySummary.bankName} · {hubPaySummary.accountNumberMasked || '-'} · a.n.{' '}
                            {hubPaySummary.accountHolder || '-'}
                          </p>
                        ) : null}
                        <p className="text-[11px]">
                          {hubPaySummary.qrisEnabled && (hubPaySummary.qrisMerchantId || hubPaySummary.qrisImageUrl)
                            ? bi('QRIS Resmi Hub siap digunakan (nomor rekening lengkap tampil setelah pesanan dibuat).', 'Official Hub QRIS ready (full bank number appears after order placement).')
                            : bi('Nomor rekening penuh ditampilkan setelah pesanan dikonfirmasi.', 'Full bank number appears right after order confirmation.')}
                        </p>
                      </>
                    ) : (
                      <p>
                        {(hubPaySummary.codEnabled ?? hubPaySummary.cashEnabled)
                          ? bi(
                              'Profil rekening & QRIS Hub ini belum diverifikasi Admin pusat. Saat ini hanya COD yang tersedia untuk Hub ini.',
                              'This Hub payment profile is awaiting Admin verification. Only COD is currently available.'
                            )
                          : bi(
                              'Profil pembayaran Hub ini belum terverifikasi. Pilih DGOINKS Hub lain atau Gudang Pusat untuk melanjutkan checkout.',
                              'This Hub payment profile is unverified. Please choose another verified Hub or Central Warehouse.'
                            )}
                      </p>
                    )}
                  </div>
                ) : null}

                <div className="mt-4 space-y-2.5">
                  {paymentOptions.map((opt) => {
                    const available = isPaymentMethodAvailable(opt.code);
                    const disabledDesc =
                      selectedLocation?.partnerTier === 'dgoinks_hub' && !available
                        ? opt.code === 'cod'
                          ? bi('COD tidak diaktifkan untuk DGOINKS Hub ini.', 'COD is disabled for this DGOINKS Hub.')
                          : bi(
                              'Memerlukan verifikasi rekening/QRIS Hub oleh Admin sebelum dapat dipilih.',
                              'Requires Hub bank/QRIS verification by Admin before selection.'
                            )
                        : opt.description;
                    return (
                      <label
                        key={opt.code}
                        data-testid={`payment-method-${opt.code}`}
                        className={`flex items-start gap-2.5 rounded-[12px] border p-3.5 text-xs ${
                          !available
                            ? 'border-[#DCE8D0] bg-[#F8FAF8] opacity-55 cursor-not-allowed'
                            : paymentMethod === opt.code
                              ? 'border-[#28643B] bg-[#DDF2C5]/50 cursor-pointer'
                              : 'border-[#DCE8D0] bg-[#FFFFFF] cursor-pointer'
                        }`}
                      >
                        <input
                          type="radio"
                          name="paymentMethod"
                          value={opt.code}
                          disabled={!available}
                          checked={paymentMethod === opt.code}
                          onChange={() => available && setPaymentMethod(opt.code)}
                          className="mt-0.5 h-4 w-4 accent-[#28643B]"
                        />
                        <div>
                          <p className="font-semibold text-[#17211B]">{opt.label}</p>
                          <p className="mt-0.5 text-[#5A695E]">{disabledDesc}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>

                <div className="mt-4">
                  <TextAreaField
                    id="checkout-notes"
                    label={bi('Catatan Pengiriman atau Pesanan (Opsional)', 'Delivery or Order Notes (Optional)')}
                    rows={2}
                    placeholder={bi(
                      'Catatan pengemasan, jadwal ambil, atau pesan untuk kurir...',
                      'Packaging note, pickup schedule, or courier instruction...'
                    )}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>
              </Card>
            </div>

            {/* Right Sticky Order Summary */}
            <div className="min-w-0 lg:col-span-5">
              <Card padding="lg" className="lg:sticky lg:top-24">
                <h2 className="font-display text-lg font-bold text-[#17211B]">
                  {bi('Ringkasan Pesanan', 'Order Summary')}
                </h2>
                <p className="mt-0.5 text-xs text-[#5A695E]">
                  {items.reduce((s, i) => s + i.quantity, 0)} {bi('total unit', 'total units')}
                </p>

                <div className="mt-4 divide-y divide-[#DCE8D0] border-y border-[#DCE8D0]">
                  {items.map((item) => (
                    <div
                      key={`${item.productId}::${item.variantId ?? 'base'}`}
                      className="flex items-center justify-between gap-3 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#17211B]">
                          {item.name}
                          {item.variantName ? ` · ${item.variantName}` : ''}
                        </p>
                        <p className="text-[#5A695E] tabular-nums">
                          {item.quantity} × {formatCurrencyAmount(item.priceAmount, item.currency)}
                        </p>
                      </div>
                      <span className="font-semibold tabular-nums text-[#17211B] shrink-0">
                        {formatCurrencyAmount(item.priceAmount * item.quantity, item.currency)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="mt-4 space-y-2 text-xs">
                  <div className="flex justify-between gap-3 text-[#5A695E]">
                    <span>{bi('Lokasi Pemenuhan', 'Fulfillment')}</span>
                    <span className="font-medium text-[#17211B] text-right">
                      {selectedLocation?.locationLabel ?? '-'}
                    </span>
                  </div>
                  <div className="rounded-[12px] border border-[#DCE8D0] bg-[#F8FAF8] p-3 space-y-2">
                    <label htmlFor="chk-promo-input" className="block font-semibold text-[#17211B]">
                      {bi('Kode Promo Resmi DGOINKS (Opsional)', 'Official Promo Code (Optional)')}
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="chk-promo-input"
                        type="text"
                        value={promoCodeInput}
                        onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                        placeholder={bi('Masukkan kode promo...', 'Enter promo code...')}
                        className="min-h-[38px] flex-1 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 font-mono text-xs"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={checkingPromo || items.length === 0}
                        onClick={() => void handleApplyPromoCode()}
                      >
                        {checkingPromo ? '...' : bi('Gunakan', 'Apply')}
                      </Button>
                    </div>
                    {activePromos.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        <span className="text-[#5A695E]">{bi('Promo aktif:', 'Active promos:')}</span>
                        {activePromos.slice(0, 4).map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => void handleApplyPromoCode(String(p.code))}
                            className="rounded-[8px] border border-[#B9DBA0] bg-[#EAF6E5] px-2 py-0.5 font-mono font-semibold text-[#174B3D] cursor-pointer"
                          >
                            {p.code}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {promoError ? <p className="text-[11px] font-medium text-[#9F303F]">{promoError}</p> : null}
                    {appliedPromoQuote ? (
                      <div className="flex items-center justify-between text-[11px] font-semibold text-[#174B3D]">
                        <span>
                          {appliedPromoQuote.name} ({appliedPromoQuote.code})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setPromoCodeInput('');
                            setAppliedPromoQuote(null);
                            setPromoError(null);
                          }}
                          className="text-[#9F303F] hover:underline cursor-pointer"
                        >
                          {bi('Hapus', 'Remove')}
                        </button>
                      </div>
                    ) : null}
                  </div>

                  <div className="flex justify-between text-[#5A695E]">
                    <span>Subtotal</span>
                    <span className="tabular-nums text-[#17211B]">
                      {formatCurrencyAmount(subtotal, 'IDR')}
                    </span>
                  </div>
                  {promoDiscountAmount > 0 ? (
                    <div className="flex justify-between text-[#174B3D] font-semibold">
                      <span>{bi('Diskon Promo', 'Promo Discount')}</span>
                      <span className="tabular-nums">
                        -{formatCurrencyAmount(promoDiscountAmount, 'IDR')}
                      </span>
                    </div>
                  ) : null}
                  <div className="flex justify-between text-[#5A695E]">
                    <span>
                      {deliveryMode === 'pickup'
                        ? bi('Pengambilan di Hub', 'Hub Pickup')
                        : bi('Ongkos Kirim Hub', 'Hub Delivery Fee')}
                    </span>
                    <span className="tabular-nums text-[#17211B]">
                      {deliveryMode === 'pickup'
                        ? bi('Gratis (Ambil di Hub)', 'Free (Pickup)')
                        : deliveryTariffEvaluation.allowed
                          ? estimatedShippingCost === 0
                            ? bi('Gratis', 'Free')
                            : formatCurrencyAmount(estimatedShippingCost, 'IDR')
                          : bi('Belum Tersedia', 'Unavailable')}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-[#DCE8D0] pt-3 text-base font-bold text-[#17211B]">
                    <span>{bi('Total Tagihan', 'Total Amount')}</span>
                    <span className="font-display tabular-nums text-[#28643B]">
                      {formatCurrencyAmount(grandTotal, 'IDR')}
                    </span>
                  </div>
                </div>

                {!offlineGuard.allowed ? (
                  <div
                    role="alert"
                    data-testid="checkout-offline-guard"
                    className="mt-4 rounded-[12px] border border-[#E7CFA2] bg-[#FDF4D9] px-3.5 py-2.5 text-xs text-[#6B4A08]"
                  >
                    {language === 'en' ? offlineGuard.reasonEn : offlineGuard.reasonId}
                  </div>
                ) : null}

                {submitError ? (
                  <div
                    role="alert"
                    className="mt-4 rounded-[12px] border border-[#F4CCD1] bg-[#FCEEEF] px-3.5 py-2.5 text-xs text-[#9F303F]"
                  >
                    {submitError}
                  </div>
                ) : null}

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  className="mt-5"
                  disabled={
                    !offlineGuard.allowed ||
                    submitting ||
                    !selectedLocationCheck.eligible ||
                    !anyPaymentMethodAvailable ||
                    !isPaymentMethodAvailable(paymentMethod) ||
                    (deliveryMode === 'delivery' && !deliveryTariffEvaluation.allowed)
                  }
                >
                  {submitting
                    ? bi('Mengonfirmasi Pesanan...', 'Confirming Order...')
                    : bi('Buat Pesanan Sekarang', 'Place Order')}
                </Button>
              </Card>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
