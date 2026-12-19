import {
  AlertTriangle,
  Banknote,
  Bell,
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  Minus,
  Plus,
  QrCode,
  Receipt,
  ScanBarcode,
  Search,
  ShoppingCart,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { HubPosBuyerType, HubPosFulfillmentKind } from '../../../shared/dgoinksHub';
import { formatCurrencyAmount } from '../../../shared/ecosystem';
import {
  calculatePosTotals,
  computeShiftCloseVariance,
  evaluateWebThermalPrinterCapability,
  formatPosPaymentMethodLabel,
  type PosReceiptSnapshot,
} from '../../../shared/posKasir';
import { evaluateOfflineTransactionGuard } from '../../../shared/pwa';
import { useOnlineStatus } from '../../../utils/pwaClient';
import { apiFetch } from '../../../utils/sessionClient';
import { DGOINKS_LOGO_SRC } from '../../BrandMark';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { StatusBadge } from '../../ui/StatusBadge';
import { HubPosReceiptModal, type PosReceiptRecordMeta } from './HubPosReceiptModal';
import { HubProductThumb, HubResponsiveSheet } from './HubUiPrimitives';

interface CartLine {
  key: string;
  productId: string;
  variantId: string | null;
  variantName: string | null;
  name: string;
  sku: string;
  barcode?: string | null;
  imageUrl?: string | null;
  qty: number;
  unitPrice: number;
  maxStock: number;
}

interface PendingPaymentModalState {
  txId: string;
  receiptNumber: string;
  orderNumber: string;
  paymentMethod: string;
  totalAmount: number;
  paymentInstructions: {
    method: string;
    hubName: string;
    hubCode: string;
    bankName?: string | null;
    accountNumber?: string | null;
    accountHolder?: string | null;
    qrisMerchantId?: string | null;
    qrisImageUrl?: string | null;
    qrisPayload?: string | null;
    expiresAt?: string | null;
  } | null;
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pos-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function HubPosCashierView({
  cashPaymentEnabled,
  hubName,
  hubCode,
  cashierName,
  unreadNotificationsCount = 0,
  onOpenNotifications,
  onRefreshDashboard,
  onSelectMenu,
}: {
  cashPaymentEnabled: boolean;
  hubName?: string;
  hubCode?: string;
  cashierName?: string;
  unreadNotificationsCount?: number;
  onOpenNotifications?: () => void;
  onRefreshDashboard: () => Promise<void>;
  onSelectMenu?: (menu: string) => void;
}) {
  const [catalog, setCatalog] = useState<any[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [buyerType, setBuyerType] = useState<HubPosBuyerType>('guest_customer');
  const [fulfillmentKind, setFulfillmentKind] = useState<HubPosFulfillmentKind>('direct_sale');
  const [memberLookupInput, setMemberLookupInput] = useState('');
  const [lookupResults, setLookupResults] = useState<any[]>([]);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [buyerName, setBuyerName] = useState('Pelanggan Walk-In');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [buyerMemberId, setBuyerMemberId] = useState('');
  const [skuSearch, setSkuSearch] = useState('');
  const [variantPickerProduct, setVariantPickerProduct] = useState<any | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const [paymentMethod, setPaymentMethod] = useState(cashPaymentEnabled ? 'cash' : 'qris_manual');
  const [cashReceived, setCashReceived] = useState('');
  const [posPayRef, setPosPayRef] = useState('');
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [activePromos, setActivePromos] = useState<any[]>([]);
  const [promoQuote, setPromoQuote] = useState<{
    discountAmount: number;
    appliedPromoName?: string;
    error?: string;
  } | null>(null);
  const [affiliateCode, setAffiliateCode] = useState('');
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => makeUuid());

  const [hubPayProfile, setHubPayProfile] = useState<any | null>(null);
  const [nowClock, setNowClock] = useState(() => new Date());

  // Shift / Rekap Kasir State
  const [activeSession, setActiveSession] = useState<any | null>(null);
  const [activeRecap, setActiveRecap] = useState<any | null>(null);
  const [cashMovements, setCashMovements] = useState<any[]>([]);
  const [shiftModalMode, setShiftModalMode] = useState<'open' | 'movement' | 'close' | null>(null);
  const [openingCashInput, setOpeningCashInput] = useState('0');
  const [shiftNotesInput, setShiftNotesInput] = useState('');
  const [mvTypeInput, setMvTypeInput] = useState<'expense' | 'cash_in'>('expense');
  const [mvAmountInput, setMvAmountInput] = useState('');
  const [mvReasonInput, setMvReasonInput] = useState('');
  const [mvRefInput, setMvRefInput] = useState('');
  const [actualCashInput, setActualCashInput] = useState('');
  const [varianceNoteInput, setVarianceNoteInput] = useState('');
  const [shiftBusy, setShiftBusy] = useState(false);

  // Camera Barcode Scanner State
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerMessage, setScannerMessage] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hwCap = evaluateWebThermalPrinterCapability();

  // Pending Non-Cash Verification Modal
  const [pendingModal, setPendingModal] = useState<PendingPaymentModalState | null>(null);
  const [generatedQrisDataUrl, setGeneratedQrisDataUrl] = useState<string | null>(null);
  const [verifyRefInput, setVerifyRefInput] = useState('');
  const [verifyNotesInput, setVerifyNotesInput] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [countdownSec, setCountdownSec] = useState<number | null>(null);

  // Official Receipt Modal State
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [activeReceiptId, setActiveReceiptId] = useState<string | null>(null);
  const [activeReceiptSnapshot, setActiveReceiptSnapshot] = useState<PosReceiptSnapshot | null>(null);
  const [activeReceiptMeta, setActiveReceiptMeta] = useState<PosReceiptRecordMeta | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isOnline = useOnlineStatus();
  const offlineGuard = evaluateOfflineTransactionGuard({ isOnline, mode: 'pos' });
  const nonCashVerified = hubPayProfile?.verificationStatus === 'VERIFIED';

  // Live clock tick
  useEffect(() => {
    const id = window.setInterval(() => setNowClock(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!cashPaymentEnabled && paymentMethod === 'cash') {
      setPaymentMethod('qris_manual');
    }
  }, [cashPaymentEnabled, paymentMethod]);

  // Reset idempotency key when cart or payment method changes
  useEffect(() => {
    setIdempotencyKey(makeUuid());
  }, [cart, paymentMethod, buyerType, promoCodeInput]);

  // QRIS DataURL generator if payload present without uploaded image URL
  useEffect(() => {
    let active = true;
    const payload = pendingModal?.paymentInstructions?.qrisPayload;
    const imgUrl = pendingModal?.paymentInstructions?.qrisImageUrl;
    if (!pendingModal || imgUrl || !payload) {
      setGeneratedQrisDataUrl(null);
      return;
    }
    QRCode.toDataURL(payload, { width: 220, margin: 1 })
      .then((url) => {
        if (active) setGeneratedQrisDataUrl(url);
      })
      .catch(() => {
        if (active) setGeneratedQrisDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [pendingModal]);

  // Reservation countdown ticker
  useEffect(() => {
    const exp = pendingModal?.paymentInstructions?.expiresAt;
    if (!pendingModal || !exp) {
      setCountdownSec(null);
      return;
    }
    const updateTick = () => {
      const rem = Math.max(0, Math.floor((new Date(exp).getTime() - Date.now()) / 1000));
      setCountdownSec(rem);
    };
    updateTick();
    const timer = window.setInterval(updateTick, 1000);
    return () => window.clearInterval(timer);
  }, [pendingModal]);

  const loadSessionAndCatalog = useCallback(async () => {
    const [catRes, payRes, promoRes, sessRes] = await Promise.all([
      apiFetch('/api/hub/catalog', { credentials: 'same-origin' }),
      apiFetch('/api/hub/payment-profile', { credentials: 'same-origin' }).catch(() => null),
      apiFetch('/api/pricing/active-promotions', { credentials: 'same-origin' }).catch(() => null),
      apiFetch('/api/hub/pos/sessions/current', { credentials: 'same-origin' }).catch(() => null),
    ]);
    if (catRes.ok) {
      const json = await catRes.json();
      setCatalog(Array.isArray(json.items) ? json.items : []);
    }
    if (payRes && payRes.ok) {
      const pJson = await payRes.json();
      setHubPayProfile(pJson.profile ?? null);
    }
    if (promoRes && promoRes.ok) {
      const prJson = await promoRes.json();
      const list = Array.isArray(prJson.promotions) ? prJson.promotions : [];
      setActivePromos(list.filter((p: any) => p.channelScope === 'all' || p.channelScope === 'hub_pos'));
    }
    if (sessRes && sessRes.ok) {
      const sJson = await sessRes.json();
      setActiveSession(sJson.activeSession ?? null);
      setActiveRecap(sJson.activeRecap ?? null);
      setCashMovements(Array.isArray(sJson.cashMovements) ? sJson.cashMovements : []);
    }
  }, []);

  useEffect(() => {
    void loadSessionAndCatalog();
  }, [loadSessionAndCatalog]);

  // Promo quote preview
  useEffect(() => {
    const code = promoCodeInput.trim().toUpperCase();
    if (!code || cart.length === 0) {
      setPromoQuote(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiFetch('/api/pricing/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            channel: 'hub_pos',
            promoCode: code,
            buyerTier:
              buyerType === 'reseller'
                ? 'reseller'
                : buyerType === 'registered_customer'
                  ? 'member'
                  : 'retail',
            items: cart.map((c) => ({ productId: c.productId, variantId: c.variantId, quantity: c.qty })),
          }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (res.ok && data.ok) {
          setPromoQuote({
            discountAmount: Number(data.discountAmount ?? 0),
            appliedPromoName: data.appliedPromo?.name,
          });
        } else {
          setPromoQuote({ discountAmount: 0, error: data.message ?? 'Promo tidak berlaku.' });
        }
      } catch {
        if (!cancelled) setPromoQuote(null);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [promoCodeInput, cart, buyerType]);

  // Camera BarcodeDetector lifecycle
  useEffect(() => {
    if (!scannerOpen) return;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let stopped = false;

    const startScan = async () => {
      if (!hwCap.cameraBarcodeSupported || !navigator.mediaDevices?.getUserMedia) {
        setScannerMessage(
          'Pemindai kamera otomatis belum didukung pada browser ini. Gunakan scanner USB/Bluetooth (keyboard) atau ketik SKU/barcode di kolom pencarian.'
        );
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (stopped || !videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();

        const DetectorCtor = (window as unknown as { BarcodeDetector: new (opts?: unknown) => { detect: (el: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
        const detector = new DetectorCtor({ formats: ['ean_13', 'ean_8', 'code_128', 'qr_code', 'upc_a'] });

        const tick = async () => {
          if (stopped || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes.length > 0 && codes[0].rawValue) {
              const raw = codes[0].rawValue.trim();
              setSkuSearch(raw);
              addMatchedProductByCode(raw);
              setScannerOpen(false);
              return;
            }
          } catch {
            // continue polling frames
          }
          rafId = window.requestAnimationFrame(() => void tick());
        };
        rafId = window.requestAnimationFrame(() => void tick());
      } catch {
        setScannerMessage('Izin kamera ditolak atau kamera tidak tersedia.');
      }
    };

    void startScan();
    return () => {
      stopped = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (stream) {
        for (const t of stream.getTracks()) t.stop();
      }
    };
  }, [scannerOpen, hwCap.cameraBarcodeSupported]);

  const resolvePriceForBuyer = useCallback(
    (prod: any) => {
      if (buyerType === 'reseller') {
        return prod.pricing?.resellerPrice ?? prod.pricing?.retailPrice ?? prod.priceAmount ?? 0;
      }
      if (buyerType === 'registered_customer') {
        return prod.pricing?.memberPrice ?? prod.pricing?.retailPrice ?? prod.priceAmount ?? 0;
      }
      if (buyerType === 'partner_hub') {
        return prod.pricing?.hubPrice ?? prod.pricing?.resellerPrice ?? prod.priceAmount ?? 0;
      }
      return prod.pricing?.retailPrice ?? prod.priceAmount ?? 0;
    },
    [buyerType]
  );

  // Sync unit price in cart automatically if buyer tier changes
  useEffect(() => {
    if (catalog.length === 0 || cart.length === 0) return;
    setCart((prev) =>
      prev.map((line) => {
        const prod = catalog.find((p) => p.id === line.productId);
        if (!prod) return line;
        return { ...line, unitPrice: resolvePriceForBuyer(prod) };
      })
    );
  }, [buyerType, catalog, resolvePriceForBuyer]);

  const getCartQtyForProduct = (productId: string, variantId: string | null = null) =>
    cart.find((c) => c.productId === productId && c.variantId === variantId)?.qty ?? 0;

  const getTotalProductQty = (productId: string) =>
    cart.filter((c) => c.productId === productId).reduce((s, c) => s + c.qty, 0);

  const adjustCartQty = (prod: any, delta: number, variant: any | null = null) => {
    const price = resolvePriceForBuyer(prod);
    if (delta > 0 && price <= 0) {
      setFeedback({ type: 'error', message: `Harga resmi untuk ${prod.name} belum aktif.` });
      return;
    }
    const vId = variant?.id ?? null;
    const maxAvail =
      variant && variant.available != null
        ? Number(variant.available)
        : Number(prod.hubStock?.available ?? 0);
    const key = `${prod.id}::${vId || '__BASE__'}`;

    setCart((prev) => {
      const idx = prev.findIndex((c) => c.key === key);
      if (idx >= 0) {
        const nextQty = Math.min(maxAvail, prev[idx].qty + delta);
        if (nextQty <= 0) {
          return prev.filter((c) => c.key !== key);
        }
        const next = [...prev];
        next[idx] = { ...next[idx], qty: nextQty, unitPrice: price };
        return next;
      }
      if (delta <= 0 || maxAvail <= 0) return prev;
      return [
        ...prev,
        {
          key,
          productId: prod.id,
          variantId: vId,
          variantName: variant?.variantName || variant?.name || null,
          name: prod.name,
          sku: variant?.sku || prod.sku || '-',
          barcode: prod.barcode ?? null,
          imageUrl: prod.imageUrl ?? null,
          qty: 1,
          unitPrice: price,
          maxStock: maxAvail,
        },
      ];
    });
  };

  const handleProductPlusClick = (prod: any) => {
    const variants = Array.isArray(prod.variants) ? prod.variants : [];
    if (variants.length > 0) {
      setVariantPickerProduct(prod);
      return;
    }
    adjustCartQty(prod, 1, null);
  };

  const addMatchedProductByCode = (rawTerm: string) => {
    const term = rawTerm.trim().toLowerCase();
    if (!term) return false;
    const exactMatch = catalog.find(
      (p) =>
        String(p.sku ?? '').toLowerCase() === term ||
        String(p.barcode ?? '').toLowerCase() === term
    );
    const match =
      exactMatch ||
      catalog.find(
        (p) =>
          String(p.name ?? '').toLowerCase().includes(term) ||
          String(p.sku ?? '').toLowerCase().includes(term)
      );
    if (match) {
      handleProductPlusClick(match);
      setSkuSearch('');
      setFeedback({ type: 'success', message: `${match.name} ditambahkan ke keranjang.` });
      return true;
    }
    setFeedback({ type: 'error', message: `SKU / Barcode / Produk "${rawTerm}" tidak ditemukan.` });
    return false;
  };

  const handleLookupBuyer = async () => {
    const q = memberLookupInput.trim();
    if (q.length < 2) {
      setFeedback({ type: 'error', message: 'Masukkan minimal 2 karakter Nama, ID Member, atau No. WA.' });
      return;
    }
    setLookupLoading(true);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/hub/pos/lookup-buyer?q=${encodeURIComponent(q)}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok) {
        setLookupResults([]);
        setFeedback({ type: 'error', message: json.message ?? 'Pelanggan/Member tidak ditemukan.' });
        return;
      }
      const matches = Array.isArray(json.matches) ? json.matches : json.buyer ? [json.buyer] : [];
      if (matches.length === 0) {
        setLookupResults([]);
        setFeedback({ type: 'error', message: `Tidak ditemukan member cocok dengan "${q}".` });
        return;
      }
      if (matches.length === 1) {
        applySelectedBuyer(matches[0]);
        setLookupResults([]);
      } else {
        setLookupResults(matches);
      }
    } finally {
      setLookupLoading(false);
    }
  };

  const applySelectedBuyer = (b: any) => {
    const resolvedType = (b.suggestedBuyerType ?? b.buyerType ?? 'registered_customer') as HubPosBuyerType;
    setBuyerName(b.partnerProfile?.businessName || b.businessName || b.fullName);
    setBuyerPhone(b.phoneWhatsapp || '');
    setBuyerMemberId(b.memberId);
    setBuyerType(resolvedType);
    if (fulfillmentKind === ('reseller_stock_purchase' as unknown)) {
      setFulfillmentKind('direct_sale');
    }
    setLookupResults([]);
    setFeedback({
      type: 'success',
      message: `Pembeli dipilih: ${b.fullName} (${b.memberId})`,
    });
  };

  const resetWalkInBuyer = () => {
    setBuyerType('guest_customer');
    setBuyerMemberId('');
    setBuyerName('Pelanggan Walk-In');
    setBuyerPhone('');
    setMemberLookupInput('');
    setLookupResults([]);
  };

  const categories = useMemo(
    () => Array.from(new Set(catalog.map((p) => String(p.categoryName || 'Produk Alami')).filter(Boolean))),
    [catalog]
  );

  const visibleCatalog = useMemo(
    () =>
      catalog.filter((p) => {
        if (selectedCategory !== 'all' && String(p.categoryName || 'Produk Alami') !== selectedCategory) {
          return false;
        }
        const term = skuSearch.trim().toLowerCase();
        if (!term) return true;
        return (
          String(p.name ?? '').toLowerCase().includes(term) ||
          String(p.sku ?? '').toLowerCase().includes(term) ||
          String(p.barcode ?? '').toLowerCase().includes(term)
        );
      }),
    [catalog, selectedCategory, skuSearch]
  );

  const cartTotals = useMemo(
    () =>
      calculatePosTotals({
        lines: cart.map((c) => ({ unitPrice: c.unitPrice, quantity: c.qty })),
        discountAmount: promoQuote?.discountAmount ?? 0,
        approvedFeeAmount: 0,
      }),
    [cart, promoQuote]
  );

  const totalUnits = cart.reduce((s, c) => s + c.qty, 0);
  const cashParsed = cashReceived ? Math.round(Number(cashReceived)) : 0;
  const cashChangePreview =
    paymentMethod === 'cash' ? Math.max(0, cashParsed - cartTotals.totalAmount) : 0;

  // Shift actions
  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setShiftBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/hub/pos/sessions/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          openingCashAmount: Number(openingCashInput || 0),
          notes: shiftNotesInput.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setShiftModalMode(null);
        setShiftNotesInput('');
        setFeedback({ type: 'success', message: json.message });
        await loadSessionAndCatalog();
      } else {
        setFeedback({ type: 'error', message: json.message ?? 'Gagal membuka sesi kasir.' });
      }
    } finally {
      setShiftBusy(false);
    }
  };

  const handleCashMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession) return;
    setShiftBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/hub/pos/sessions/${encodeURIComponent(activeSession.id)}/cash-movement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          movementType: mvTypeInput,
          amount: Number(mvAmountInput || 0),
          reason: mvReasonInput.trim(),
          referenceNumber: mvRefInput.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setShiftModalMode(null);
        setMvAmountInput('');
        setMvReasonInput('');
        setMvRefInput('');
        setFeedback({ type: 'success', message: json.message });
        await loadSessionAndCatalog();
      } else {
        setFeedback({ type: 'error', message: json.message ?? 'Gagal mencatat mutasi kas.' });
      }
    } finally {
      setShiftBusy(false);
    }
  };

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession) return;
    setShiftBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/hub/pos/sessions/${encodeURIComponent(activeSession.id)}/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          actualCashAmount: Number(actualCashInput || 0),
          varianceNote: varianceNoteInput.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setShiftModalMode(null);
        setActualCashInput('');
        setVarianceNoteInput('');
        setFeedback({ type: 'success', message: json.message });
        await loadSessionAndCatalog();
      } else {
        setFeedback({ type: 'error', message: json.message ?? 'Gagal menutup sesi kasir.' });
      }
    } finally {
      setShiftBusy(false);
    }
  };

  const handleSubmitPosSale = async () => {
    if (!offlineGuard.allowed || cart.length === 0 || submitting) return;
    setFeedback(null);
    if (paymentMethod === 'cash' && cashParsed < cartTotals.totalAmount) {
      setFeedback({ type: 'error', message: 'Uang tunai yang diterima kurang dari total tagihan.' });
      return;
    }
    if (buyerType !== 'guest_customer' && !buyerMemberId) {
      setFeedback({
        type: 'error',
        message: 'Pilih member terlebih dahulu dari pencarian atau ubah ke Pelanggan Walk-In.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/hub/pos/transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          idempotencyKey,
          buyerType,
          fulfillmentKind,
          buyerMemberId: buyerType !== 'guest_customer' ? buyerMemberId : undefined,
          buyerName: buyerName.trim() || 'Pelanggan Walk-In',
          buyerPhone: buyerPhone.trim() || undefined,
          paymentMethod,
          cashAmountReceived: paymentMethod === 'cash' ? cashParsed : undefined,
          paymentReference: posPayRef.trim() || undefined,
          promoCode: promoCodeInput.trim().toUpperCase() || undefined,
          affiliateCode: affiliateCode.trim().toUpperCase() || undefined,
          notes: notes.trim() || undefined,
          items: cart.map((c) => ({
            productId: c.productId,
            variantId: c.variantId,
            quantity: c.qty,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', message: json.message ?? 'Gagal menyelesaikan transaksi POS.' });
        return;
      }

      // Reset cart cleanly
      setCart([]);
      setCashReceived('');
      setPosPayRef('');
      setPromoCodeInput('');
      setPromoQuote(null);
      setAffiliateCode('');
      setNotes('');
      setMobileCartOpen(false);
      setIdempotencyKey(makeUuid());

      await Promise.all([loadSessionAndCatalog(), onRefreshDashboard()]);

      if (json.requiresPaymentVerification) {
        setVerifyRefInput(json.transaction?.paymentReference || '');
        setVerifyNotesInput('');
        setPendingModal({
          txId: json.transaction.id,
          receiptNumber: json.transaction.receiptNumber,
          orderNumber: json.transaction.orderNumber,
          paymentMethod: json.transaction.paymentMethod,
          totalAmount: json.transaction.totalAmount,
          paymentInstructions: json.paymentInstructions ?? null,
        });
        setFeedback({
          type: 'success',
          message:
            json.message ??
            `Transaksi ${json.transaction.receiptNumber} menunggu verifikasi pembayaran.`,
        });
      } else {
        setActiveReceiptId(json.receipt?.receiptId || json.transaction.id);
        setActiveReceiptSnapshot(json.receiptSnapshot ?? null);
        setActiveReceiptMeta(
          json.receipt
            ? {
                id: json.receipt.receiptId,
                posTransactionId: json.transaction.id,
                receiptNumber: json.receipt.receiptNumber,
                reprintCount: 0,
              }
            : null
        );
        setReceiptModalOpen(true);
        setFeedback({
          type: 'success',
          message: json.message ?? `Transaksi POS ${json.transaction?.receiptNumber} berhasil.`,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePendingVerificationDecision = async (decision: 'verify' | 'reject' | 'cancel') => {
    if (!pendingModal || verifyBusy) return;
    setVerifyBusy(true);
    setFeedback(null);
    try {
      if (decision === 'cancel') {
        const reason = verifyNotesInput.trim() || 'Dibatalkan oleh kasir sebelum pembayaran lunas';
        const res = await apiFetch(`/api/hub/pos/transactions/${encodeURIComponent(pendingModal.txId)}/cancel`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ reason }),
        });
        const json = await res.json();
        if (!res.ok) {
          setFeedback({ type: 'error', message: json.message ?? 'Gagal membatalkan transaksi.' });
          return;
        }
        setPendingModal(null);
        setFeedback({ type: 'success', message: json.message });
        await Promise.all([loadSessionAndCatalog(), onRefreshDashboard()]);
        return;
      }

      if (decision === 'reject' && verifyNotesInput.trim().length < 3) {
        setFeedback({ type: 'error', message: 'Isi alasan penolakan pembayaran minimal 3 karakter.' });
        return;
      }

      const res = await apiFetch(
        `/api/hub/pos/transactions/${encodeURIComponent(pendingModal.txId)}/verify-payment`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            decision,
            paymentReference: verifyRefInput.trim() || undefined,
            notes: verifyNotesInput.trim() || undefined,
            cancelOrderOnReject: false,
          }),
        }
      );
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', message: json.message ?? 'Gagal memverifikasi pembayaran.' });
        return;
      }

      const txId = pendingModal.txId;
      setPendingModal(null);
      await Promise.all([loadSessionAndCatalog(), onRefreshDashboard()]);

      if (decision === 'verify') {
        setActiveReceiptId(json.receipt?.id || txId);
        setActiveReceiptSnapshot(json.receiptSnapshot ?? null);
        setActiveReceiptMeta(json.receipt ?? null);
        setReceiptModalOpen(true);
      }
      setFeedback({ type: 'success', message: json.message });
    } finally {
      setVerifyBusy(false);
    }
  };

  const renderCheckoutPanelContent = () => (
    <div className="space-y-4 text-xs">
      {/* Pembeli */}
      <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold text-[#171A18]">Data Pembeli & Layanan</span>
          {buyerType !== 'guest_customer' && buyerMemberId ? (
            <button
              type="button"
              onClick={resetWalkInBuyer}
              className="text-[11px] font-semibold text-[#174B3D] underline cursor-pointer"
            >
              Reset Walk-In
            </button>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { key: 'guest_customer', label: 'Walk-In / Tamu' },
              { key: 'registered_customer', label: 'Member DGOINKS' },
              { key: 'reseller', label: 'Affiliate Reseller' },
              { key: 'partner_hub', label: 'Mitra Hub' },
            ] as const
          ).map((bt) => (
            <button
              key={bt.key}
              type="button"
              onClick={() => setBuyerType(bt.key)}
              className={`min-h-[38px] rounded-[10px] border px-2 font-semibold transition-colors cursor-pointer ${
                buyerType === bt.key
                  ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                  : 'border-[#E7EBE8] bg-[#FFFFFF] text-[#171A18] hover:bg-[#EAF6E5]'
              }`}
            >
              {bt.label}
            </button>
          ))}
        </div>

        <div className="flex gap-1.5">
          <input
            type="text"
            value={memberLookupInput}
            onChange={(e) => setMemberLookupInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleLookupBuyer();
              }
            }}
            placeholder="Cari Nama, ID Member, atau No. WA..."
            aria-label="Cari Member berdasarkan Nama, ID Member, atau Nomor WhatsApp"
            className="min-h-[42px] min-w-0 flex-1 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-[42px] shrink-0"
            disabled={lookupLoading}
            onClick={() => void handleLookupBuyer()}
          >
            <UserCheck className="h-4 w-4" aria-hidden="true" />
            <span>{lookupLoading ? 'Cari...' : 'Cari'}</span>
          </Button>
        </div>

        {lookupResults.length > 0 ? (
          <div className="max-h-36 overflow-y-auto rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] divide-y divide-[#E7EBE8]">
            {lookupResults.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => applySelectedBuyer(m)}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[#EAF6E5] cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-[#171A18] truncate">{m.fullName}</p>
                  <p className="text-[11px] text-[#68716B]">
                    {m.memberId} · {m.phoneWhatsapp || '-'}
                  </p>
                </div>
                <span className="shrink-0 rounded-md bg-[#EAF6E5] px-2 py-0.5 text-[10px] font-bold text-[#174B3D]">
                  {m.suggestedBuyerType}
                </span>
              </button>
            ))}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-2">
          <div>
            <label className="block text-[11px] font-semibold text-[#68716B]">Nama Pembeli</label>
            <input
              type="text"
              value={buyerName}
              onChange={(e) => setBuyerName(e.target.value)}
              placeholder="Pelanggan Walk-In"
              className="mt-0.5 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#68716B]">No. WhatsApp (Opsional)</label>
            <input
              type="tel"
              value={buyerPhone}
              onChange={(e) => setBuyerPhone(e.target.value)}
              placeholder="0812..."
              className="mt-0.5 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[#68716B]">Jenis Layanan POS</label>
          <select
            value={fulfillmentKind}
            onChange={(e) => setFulfillmentKind(e.target.value as HubPosFulfillmentKind)}
            className="mt-0.5 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
          >
            <option value="direct_sale">Penjualan Langsung di Kasir Hub</option>
            <option value="pickup_order">Ambil di Hub (Pickup Point)</option>
            <option value="shipping_order">Dikirim dari Hub (Delivery)</option>
          </select>
        </div>
      </div>

      {/* Keranjang */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-bold text-[#171A18]">
            Keranjang Belanja ({totalUnits} pcs)
          </span>
          {cart.length > 0 ? (
            <button
              type="button"
              onClick={() => setCart([])}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#9F303F] hover:underline cursor-pointer"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              <span>Kosongkan</span>
            </button>
          ) : null}
        </div>

        {cart.length === 0 ? (
          <div className="rounded-[12px] border border-dashed border-[#D2DAD3] bg-[#F8FAF8] p-4 text-center text-[#68716B]">
            Pilih produk dari daftar di samping atau pindai barcode/SKU untuk mulai transaksi.
          </div>
        ) : (
          <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
            {cart.map((line) => (
              <div
                key={line.key}
                className="flex items-center justify-between gap-2 rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-[#171A18] truncate">
                    {line.name}
                    {line.variantName ? ` (${line.variantName})` : ''}
                  </p>
                  <p className="text-[11px] text-[#68716B] tabular-nums">
                    {formatCurrencyAmount(line.unitPrice, 'IDR')} × {line.qty} ={' '}
                    <strong className="text-[#174B3D]">
                      {formatCurrencyAmount(line.unitPrice * line.qty, 'IDR')}
                    </strong>
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={`Kurangi ${line.name}`}
                    onClick={() =>
                      adjustCartQty(
                        catalog.find((p) => p.id === line.productId) || { id: line.productId, name: line.name },
                        -1,
                        line.variantId ? { id: line.variantId, variantName: line.variantName, available: line.maxStock } : null
                      )
                    }
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E7EBE8] bg-[#F8FAF8] hover:bg-[#EAF6E5] cursor-pointer"
                  >
                    <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <span className="w-7 text-center font-bold tabular-nums">{line.qty}</span>
                  <button
                    type="button"
                    aria-label={`Tambah ${line.name}`}
                    disabled={line.qty >= line.maxStock}
                    onClick={() =>
                      adjustCartQty(
                        catalog.find((p) => p.id === line.productId) || { id: line.productId, name: line.name },
                        1,
                        line.variantId ? { id: line.variantId, variantName: line.variantName, available: line.maxStock } : null
                      )
                    }
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E7EBE8] bg-[#F8FAF8] hover:bg-[#EAF6E5] disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Promo & Affiliate */}
      <div className="space-y-2 rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
        <div className="grid grid-cols-1 gap-2">
          <div>
            <label className="block text-[11px] font-semibold text-[#68716B]">Kode Promo Resmi</label>
            <input
              type="text"
              value={promoCodeInput}
              onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
              placeholder="Contoh: HEMAT10"
              className="mt-0.5 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 font-mono uppercase"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[#68716B]">Kode Affiliate (Opsional)</label>
            <input
              type="text"
              value={affiliateCode}
              onChange={(e) => setAffiliateCode(e.target.value.toUpperCase())}
              placeholder="AFF-..."
              className="mt-0.5 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 font-mono uppercase"
            />
          </div>
        </div>

        {activePromos.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {activePromos.slice(0, 4).map((pr) => (
              <button
                key={pr.id}
                type="button"
                onClick={() => setPromoCodeInput(String(pr.promoCode || '').toUpperCase())}
                className="rounded-lg border border-[#DCE8D0] bg-[#EAF6E5] px-2 py-1 text-[10px] font-bold text-[#174B3D] hover:bg-[#8FD85B]/40 cursor-pointer"
              >
                {pr.promoCode}
              </button>
            ))}
          </div>
        ) : null}

        {promoQuote?.appliedPromoName ? (
          <p className="text-[11px] font-semibold text-[#174B3D]">
            Promo aktif: {promoQuote.appliedPromoName} (-{formatCurrencyAmount(promoQuote.discountAmount, 'IDR')})
          </p>
        ) : promoQuote?.error ? (
          <p className="text-[11px] font-semibold text-[#9F303F]">{promoQuote.error}</p>
        ) : null}

        <div>
          <label className="block text-[11px] font-semibold text-[#68716B]">Catatan Kasir (Opsional)</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Catatan pesanan / pengemasan..."
            className="mt-0.5 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
          />
        </div>
      </div>

      {/* Ringkasan & Pembayaran */}
      <div className="space-y-2.5 rounded-[14px] border border-[#DCE8D0] bg-[#FFFFFF] p-3">
        <div className="space-y-1 tabular-nums">
          <div className="flex justify-between text-[#68716B]">
            <span>Subtotal</span>
            <span>{formatCurrencyAmount(cartTotals.subtotalAmount, 'IDR')}</span>
          </div>
          {cartTotals.discountAmount > 0 ? (
            <div className="flex justify-between font-semibold text-[#174B3D]">
              <span>Diskon Promo</span>
              <span>-{formatCurrencyAmount(cartTotals.discountAmount, 'IDR')}</span>
            </div>
          ) : null}
          <div className="flex justify-between border-t border-[#E7EBE8] pt-1.5 text-sm font-extrabold text-[#171A18]">
            <span>Total Tagihan</span>
            <span className="text-[#174B3D]">{formatCurrencyAmount(cartTotals.totalAmount, 'IDR')}</span>
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="block text-[11px] font-bold text-[#171A18]">Pilih Metode Pembayaran</span>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              disabled={!cashPaymentEnabled}
              onClick={() => setPaymentMethod('cash')}
              className={`flex min-h-[44px] flex-col items-center justify-center rounded-[10px] border px-2 py-1.5 font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
                paymentMethod === 'cash'
                  ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                  : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18]'
              }`}
            >
              <Banknote className="h-4 w-4 mb-0.5" aria-hidden="true" />
              <span className="text-[11px]">Tunai</span>
            </button>
            <button
              type="button"
              disabled={!nonCashVerified}
              onClick={() => setPaymentMethod('qris_manual')}
              className={`flex min-h-[44px] flex-col items-center justify-center rounded-[10px] border px-2 py-1.5 font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
                paymentMethod === 'qris_manual'
                  ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                  : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18]'
              }`}
            >
              <QrCode className="h-4 w-4 mb-0.5" aria-hidden="true" />
              <span className="text-[11px]">QRIS</span>
            </button>
            <button
              type="button"
              disabled={!nonCashVerified}
              onClick={() => setPaymentMethod('bank_transfer')}
              className={`flex min-h-[44px] flex-col items-center justify-center rounded-[10px] border px-2 py-1.5 font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
                paymentMethod === 'bank_transfer'
                  ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                  : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18]'
              }`}
            >
              <CreditCard className="h-4 w-4 mb-0.5" aria-hidden="true" />
              <span className="text-[11px]">Transfer</span>
            </button>
          </div>
          {!nonCashVerified ? (
            <p className="text-[11px] text-[#664A12]">
              QRIS & Transfer Hub memerlukan verifikasi rekening/QRIS di menu Profil Hub.
            </p>
          ) : null}
        </div>

        {paymentMethod === 'cash' ? (
          <div className="space-y-2">
            <div>
              <label htmlFor="pos-cash-received" className="block text-[11px] font-semibold text-[#68716B]">
                Uang Tunai Diterima (Rp)
              </label>
              <input
                id="pos-cash-received"
                type="number"
                min={0}
                value={cashReceived}
                onChange={(e) => setCashReceived(e.target.value)}
                placeholder={String(cartTotals.totalAmount)}
                className="mt-0.5 min-h-[42px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono text-sm font-bold"
              />
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              <button
                type="button"
                onClick={() => setCashReceived(String(cartTotals.totalAmount))}
                className="min-h-[36px] rounded-lg border border-[#DCE8D0] bg-[#EAF6E5] px-1.5 text-[11px] font-bold text-[#174B3D] whitespace-nowrap cursor-pointer"
              >
                Uang Pas
              </button>
              {[50000, 100000, 200000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setCashReceived(String(amt))}
                  className="min-h-[36px] rounded-lg border border-[#E7EBE8] bg-[#F8FAF8] px-1.5 text-[11px] font-semibold text-[#171A18] hover:bg-[#EAF6E5] whitespace-nowrap cursor-pointer"
                >
                  {(amt / 1000).toFixed(0)}rb
                </button>
              ))}
            </div>
            {cashParsed >= cartTotals.totalAmount && cartTotals.totalAmount > 0 ? (
              <div className="flex justify-between rounded-[10px] bg-[#EAF6E5] px-3 py-2 font-bold text-[#174B3D] tabular-nums">
                <span>Kembalian</span>
                <span>{formatCurrencyAmount(cashChangePreview, 'IDR')}</span>
              </div>
            ) : null}
          </div>
        ) : (
          <div>
            <label htmlFor="pos-noncash-ref" className="block text-[11px] font-semibold text-[#68716B]">
              Nomor Referensi Awal / Bukti Mutasi (Opsional saat checkout)
            </label>
            <input
              id="pos-noncash-ref"
              type="text"
              value={posPayRef}
              onChange={(e) => setPosPayRef(e.target.value)}
              placeholder="Bisa diisi setelah pelanggan bayar QRIS/Transfer"
              className="mt-0.5 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
            />
          </div>
        )}

        <Button
          type="button"
          variant="primary"
          className="w-full min-h-[48px] text-sm font-bold"
          disabled={cart.length === 0 || submitting || !offlineGuard.allowed}
          onClick={() => void handleSubmitPosSale()}
        >
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          <span>
            {submitting
              ? 'Memproses Transaksi...'
              : paymentMethod === 'cash'
                ? 'Selesaikan Pembayaran Tunai'
                : `Buat Tagihan ${paymentMethod === 'qris_manual' ? 'QRIS' : 'Transfer'}`}
          </span>
        </Button>
      </div>
    </div>
  );

  const shiftVariancePreview =
    activeRecap && actualCashInput !== ''
      ? computeShiftCloseVariance(activeRecap.expectedCashAmount ?? 0, Number(actualCashInput || 0))
      : null;

  return (
    <div className="space-y-4 pb-44 lg:pb-6">
      {/* Top POS Bar */}
      <Card padding="md" className="border-[#E7EBE8] bg-[#FFFFFF]">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-start justify-between gap-2.5 min-w-0">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={DGOINKS_LOGO_SRC}
                alt="DGOINKS"
                className="h-10 w-10 shrink-0 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-1 object-contain"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="font-display text-base font-bold text-[#171A18] truncate sm:text-lg">
                    {hubName || 'POS Kasir DGOINKS HUB'}
                  </h2>
                  {hubCode ? (
                    <span className="rounded-md bg-[#EAF6E5] px-2 py-0.5 font-mono text-[11px] font-bold text-[#174B3D]">
                      {hubCode}
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-[#68716B] flex flex-wrap items-center gap-x-3 gap-y-0.5">
                  <span>Kasir: <strong className="text-[#171A18]">{cashierName || 'Operator Hub'}</strong></span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock className="h-3.5 w-3.5 text-[#174B3D]" aria-hidden="true" />
                    {nowClock.toLocaleDateString('id-ID', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}{' '}
                    {nowClock.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </p>
              </div>
            </div>

            {onOpenNotifications ? (
              <button
                type="button"
                onClick={onOpenNotifications}
                aria-label="Buka Notifikasi Hub"
                className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18] hover:bg-[#EAF6E5] cursor-pointer xl:hidden"
              >
                <Bell className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                {unreadNotificationsCount > 0 ? (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#174B3D] px-1 text-[10px] font-bold text-[#8FD85B]">
                    {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                  </span>
                ) : null}
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeSession ? (
              <>
                <StatusBadge
                  key="shift-badge-open"
                  tone="success"
                  label={`Shift Aktif · ${activeSession.sessionNumber}`}
                />
                <Button
                  key="shift-btn-movement"
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[40px]"
                  onClick={() => setShiftModalMode('movement')}
                >
                  <Wallet className="h-4 w-4" aria-hidden="true" />
                  <span>Mutasi Kas</span>
                </Button>
                <Button
                  key="shift-btn-close"
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[40px] border-[#174B3D] text-[#174B3D]"
                  onClick={() => {
                    setActualCashInput(String(activeRecap?.expectedCashAmount ?? 0));
                    setShiftModalMode('close');
                  }}
                >
                  <Receipt className="h-4 w-4" aria-hidden="true" />
                  <span>Rekap & Tutup Kasir</span>
                </Button>
              </>
            ) : (
              <>
                <StatusBadge key="shift-badge-closed" tone="warning" label="Sesi Kasir Belum Dibuka" />
                <Button
                  key="shift-btn-open"
                  type="button"
                  variant="primary"
                  size="sm"
                  className="min-h-[40px]"
                  onClick={() => setShiftModalMode('open')}
                >
                  <Wallet className="h-4 w-4" aria-hidden="true" />
                  <span>Buka Kasir</span>
                </Button>
              </>
            )}

            {onOpenNotifications ? (
              <button
                type="button"
                onClick={onOpenNotifications}
                aria-label="Buka Notifikasi Hub"
                className="relative hidden xl:inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18] hover:bg-[#EAF6E5] cursor-pointer"
              >
                <Bell className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                {unreadNotificationsCount > 0 ? (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#174B3D] px-1 text-[10px] font-bold text-[#8FD85B]">
                    {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                  </span>
                ) : null}
              </button>
            ) : null}
          </div>
        </div>
      </Card>

      {!offlineGuard.allowed ? (
        <div className="rounded-[12px] border border-[#E9D7AC] bg-[#FDF7E8] px-4 py-3 text-xs font-semibold text-[#664A12]">
          {offlineGuard.reasonId}
        </div>
      ) : null}

      {feedback ? (
        <div
          className={`rounded-[12px] border px-4 py-3 text-xs font-semibold ${
            feedback.type === 'success'
              ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
              : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      {/* Main Split: Left Product Catalog, Right Checkout (Desktop) */}
      <div className="grid gap-4 lg:grid-cols-12 lg:items-start">
        {/* Area Produk */}
        <div className="min-w-0 lg:col-span-7 space-y-3">
          <Card padding="md" className="border-[#E7EBE8]">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                addMatchedProductByCode(skuSearch);
              }}
              className="flex flex-col gap-2"
            >
              <div className="relative flex-1 min-w-0">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={skuSearch}
                  onChange={(e) => setSkuSearch(e.target.value)}
                  placeholder="Cari nama produk, SKU, atau pindai barcode (tekan Enter)..."
                  aria-label="Cari produk atau pindai barcode"
                  className="min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] pl-9 pr-3 text-xs"
                />
              </div>
              <div className="flex gap-2 shrink-0">
                <Button type="submit" variant="outline" size="sm" className="min-h-[44px]">
                  <ScanBarcode className="h-4 w-4" aria-hidden="true" />
                  <span>Tambah SKU</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[44px]"
                  onClick={() => {
                    setScannerMessage(null);
                    setScannerOpen(true);
                  }}
                >
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  <span>Kamera</span>
                </Button>
                {onSelectMenu ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-[44px]"
                    onClick={() => onSelectMenu('transactions')}
                  >
                    <Receipt className="h-4 w-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Riwayat</span>
                  </Button>
                ) : null}
              </div>
            </form>

            {/* Category Chips */}
            <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`min-h-[36px] shrink-0 rounded-full border px-3 text-xs font-semibold cursor-pointer ${
                  selectedCategory === 'all'
                    ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                    : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18] hover:bg-[#EAF6E5]'
                }`}
              >
                Semua ({catalog.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`min-h-[36px] shrink-0 rounded-full border px-3 text-xs font-semibold cursor-pointer ${
                    selectedCategory === cat
                      ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                      : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18] hover:bg-[#EAF6E5]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </Card>

          {/* Product Grid */}
          {visibleCatalog.length === 0 ? (
            <Card padding="lg" className="border-[#E7EBE8] text-center text-xs text-[#68716B]">
              Tidak ada produk Hub yang sesuai dengan pencarian/kategori saat ini.
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {visibleCatalog.map((prod) => {
                const avail = Number(prod.hubStock?.available ?? 0);
                const price = resolvePriceForBuyer(prod);
                const inCartQty = getTotalProductQty(prod.id);
                const variants = Array.isArray(prod.variants) ? prod.variants : [];
                const lowThreshold = Number(prod.hubStock?.reorderThreshold ?? 5);

                return (
                  <Card
                    key={prod.id}
                    padding="md"
                    className={`min-w-0 flex flex-col justify-between gap-3 overflow-hidden border transition-colors ${
                      inCartQty > 0 ? 'border-[#8FD85B] bg-[#EAF6E5]/35' : 'border-[#E7EBE8] bg-[#FFFFFF]'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <HubProductThumb src={prod.imageUrl} name={prod.name} size="md" />
                      <div className="min-w-0 flex-1">
                        <p className="font-display text-sm font-bold text-[#171A18] leading-snug line-clamp-2">
                          {prod.name}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-[#68716B] truncate">
                          {prod.sku || '-'}
                          {prod.barcode ? ` · ${prod.barcode}` : ''}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                              avail <= 0
                                ? 'bg-[#FCEEEF] text-[#9F303F]'
                                : avail <= lowThreshold
                                  ? 'bg-[#FDF7E8] text-[#664A12]'
                                  : 'bg-[#EAF6E5] text-[#174B3D]'
                            }`}
                          >
                            Stok: {avail}
                          </span>
                          {variants.length > 0 ? (
                            <span className="rounded-md bg-[#F8FAF8] border border-[#E7EBE8] px-1.5 py-0.5 text-[10px] font-semibold text-[#68716B]">
                              {variants.length} Varian
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E7EBE8] pt-2.5 min-w-0">
                      <span className="font-display text-sm font-extrabold text-[#174B3D] tabular-nums whitespace-nowrap">
                        {formatCurrencyAmount(price, 'IDR')}
                      </span>

                      {variants.length === 0 && inCartQty > 0 ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            aria-label={`Kurangi ${prod.name}`}
                            onClick={() => adjustCartQty(prod, -1, null)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] hover:bg-[#EAF6E5] cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <span className="min-w-[22px] text-center text-xs font-extrabold tabular-nums">
                            {inCartQty}
                          </span>
                          <button
                            type="button"
                            aria-label={`Tambah ${prod.name}`}
                            disabled={inCartQty >= avail}
                            onClick={() => adjustCartQty(prod, 1, null)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] bg-[#174B3D] text-[#FFFFFF] hover:bg-[#174B3D]/90 disabled:opacity-40 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          disabled={avail <= 0}
                          className="min-h-[38px] px-3 shrink-0"
                          onClick={() => handleProductPlusClick(prod)}
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                          <span>{variants.length > 0 ? 'Varian' : inCartQty > 0 ? `Tambah (${inCartQty})` : 'Tambah'}</span>
                        </Button>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop Right Cart Panel */}
        <div className="hidden lg:block lg:col-span-5 lg:sticky lg:top-4 min-w-0">
          <Card padding="md" className="border-[#DCE8D0] bg-[#FFFFFF]">
            {renderCheckoutPanelContent()}
          </Card>
        </div>
      </div>

      {/* Android Mobile Sticky Checkout Bar (floats cleanly above Hub 64px bottom nav) */}
      <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 border-t border-[#DCE8D0] bg-[#FFFFFF]/95 px-4 py-2.5 shadow-[0_-8px_24px_rgba(23,26,24,0.08)] backdrop-blur-sm lg:hidden">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[#68716B]">
              {totalUnits > 0 ? `${totalUnits} item · ${formatPosPaymentMethodLabel(paymentMethod)}` : 'Keranjang masih kosong'}
            </p>
            <p className="font-display text-base font-extrabold text-[#174B3D] tabular-nums">
              {formatCurrencyAmount(cartTotals.totalAmount, 'IDR')}
            </p>
          </div>
          <Button
            type="button"
            variant="primary"
            className="min-h-[46px] shrink-0 px-5"
            onClick={() => setMobileCartOpen(true)}
          >
            <ShoppingCart className="h-4 w-4" aria-hidden="true" />
            <span>Bayar ({totalUnits})</span>
          </Button>
        </div>
      </div>

      {/* Mobile Cart Sheet */}
      <HubResponsiveSheet
        open={mobileCartOpen}
        title={`Keranjang Kasir (${totalUnits} item)`}
        subtitle={`Total ${formatCurrencyAmount(cartTotals.totalAmount, 'IDR')}`}
        onClose={() => setMobileCartOpen(false)}
      >
        {renderCheckoutPanelContent()}
      </HubResponsiveSheet>

      {/* Variant Picker Sheet */}
      <HubResponsiveSheet
        open={Boolean(variantPickerProduct)}
        title={variantPickerProduct?.name || 'Pilih Varian Produk'}
        subtitle="Pilih ukuran/varian sesuai stok Hub yang tersedia"
        onClose={() => setVariantPickerProduct(null)}
      >
        {variantPickerProduct ? (
          <div className="space-y-2 text-xs">
            {(variantPickerProduct.variants || []).map((v: any) => {
              const vQty = getCartQtyForProduct(variantPickerProduct.id, v.id);
              const vAvail = Number(v.available ?? 0);
              return (
                <div
                  key={v.id}
                  className="flex items-center justify-between gap-3 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3"
                >
                  <div>
                    <p className="font-bold text-[#171A18]">{v.variantName || v.name}</p>
                    <p className="font-mono text-[11px] text-[#68716B]">
                      {v.sku || variantPickerProduct.sku} · Stok: {vAvail}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={vAvail <= vQty}
                      onClick={() => {
                        adjustCartQty(variantPickerProduct, 1, v);
                        setVariantPickerProduct(null);
                      }}
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>Tambah {vQty > 0 ? `(${vQty})` : ''}</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </HubResponsiveSheet>

      {/* Camera Barcode Scanner Sheet */}
      <HubResponsiveSheet
        open={scannerOpen}
        title="Pindai Barcode / QR Produk"
        subtitle="Arahkan kamera ke barcode kemasan produk DGOINKS"
        onClose={() => setScannerOpen(false)}
      >
        <div className="space-y-3 text-xs">
          {scannerMessage ? (
            <div className="rounded-[12px] border border-[#E9D7AC] bg-[#FDF7E8] p-3 text-[#664A12]">
              {scannerMessage}
            </div>
          ) : (
            <video
              ref={videoRef}
              muted
              playsInline
              className="aspect-video w-full rounded-[14px] border border-[#E7EBE8] bg-[#171A18] object-cover"
            />
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (addMatchedProductByCode(skuSearch)) setScannerOpen(false);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={skuSearch}
              onChange={(e) => setSkuSearch(e.target.value)}
              placeholder="Atau ketik SKU / Barcode manual..."
              className="min-h-[42px] flex-1 rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
            />
            <Button type="submit" variant="primary" size="sm">
              Tambahkan
            </Button>
          </form>
        </div>
      </HubResponsiveSheet>

      {/* Cashier Shift Modal (Open / Cash Movement / Rekap & Close) */}
      <HubResponsiveSheet
        open={Boolean(shiftModalMode)}
        title={
          shiftModalMode === 'open'
            ? 'Buka Sesi Kasir POS'
            : shiftModalMode === 'movement'
              ? 'Catat Mutasi Kas Laci'
              : `Rekap & Tutup Shift ${activeSession?.sessionNumber || ''}`
        }
        subtitle="Pencatatan kas laci terpisah dari pembayaran QRIS dan Transfer Bank"
        onClose={() => setShiftModalMode(null)}
      >
        {shiftModalMode === 'open' ? (
          <form onSubmit={handleOpenShift} className="space-y-3 text-xs">
            <div>
              <label htmlFor="pos-opening-cash" className="block font-semibold text-[#171A18]">
                Saldo Kas Awal di Laci (Rp) *
              </label>
              <input
                id="pos-opening-cash"
                type="number"
                min={0}
                required
                value={openingCashInput}
                onChange={(e) => setOpeningCashInput(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono text-sm font-bold"
              />
            </div>
            <div>
              <label htmlFor="pos-open-notes" className="block font-semibold text-[#171A18]">
                Catatan Pembukaan Shift (Opsional)
              </label>
              <input
                id="pos-open-notes"
                type="text"
                value={shiftNotesInput}
                onChange={(e) => setShiftNotesInput(e.target.value)}
                placeholder="Mis. Shift Pagi"
                className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setShiftModalMode(null)}>
                Batal
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={shiftBusy}>
                Buka Sesi Kasir Sekarang
              </Button>
            </div>
          </form>
        ) : shiftModalMode === 'movement' ? (
          <form onSubmit={handleCashMovement} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMvTypeInput('expense')}
                className={`min-h-[42px] rounded-[10px] border font-semibold cursor-pointer ${
                  mvTypeInput === 'expense'
                    ? 'border-[#9F303F] bg-[#FCEEEF] text-[#9F303F]'
                    : 'border-[#E7EBE8] bg-[#F8FAF8]'
                }`}
              >
                Pengeluaran Kas Kecil
              </button>
              <button
                type="button"
                onClick={() => setMvTypeInput('cash_in')}
                className={`min-h-[42px] rounded-[10px] border font-semibold cursor-pointer ${
                  mvTypeInput === 'cash_in'
                    ? 'border-[#174B3D] bg-[#EAF6E5] text-[#174B3D]'
                    : 'border-[#E7EBE8] bg-[#F8FAF8]'
                }`}
              >
                Tambah Modal Kas
              </button>
            </div>
            <div>
              <label className="block font-semibold text-[#171A18]">Nominal (Rp) *</label>
              <input
                type="number"
                min={1}
                required
                value={mvAmountInput}
                onChange={(e) => setMvAmountInput(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#171A18]">Alasan / Keperluan *</label>
              <input
                type="text"
                required
                minLength={3}
                value={mvReasonInput}
                onChange={(e) => setMvReasonInput(e.target.value)}
                placeholder="Mis. Beli plastik kemasan tambahan"
                className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#171A18]">No. Bukti / Nota (Opsional)</label>
              <input
                type="text"
                value={mvRefInput}
                onChange={(e) => setMvRefInput(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
              />
            </div>
            {cashMovements.length > 0 ? (
              <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5 space-y-1">
                <p className="font-bold text-[#171A18]">Mutasi Shift Berjalan:</p>
                {cashMovements.map((m) => (
                  <div key={m.id} className="flex justify-between gap-2 text-[11px]">
                    <span className="truncate">
                      {m.movementType === 'cash_in' ? '+' : '-'} {m.reason}
                    </span>
                    <span className="font-mono font-bold shrink-0">
                      {formatCurrencyAmount(m.amount, 'IDR')}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setShiftModalMode(null)}>
                Batal
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={shiftBusy}>
                Simpan Mutasi Kas
              </Button>
            </div>
          </form>
        ) : shiftModalMode === 'close' && activeRecap ? (
          <form onSubmit={handleCloseShift} className="space-y-3 text-xs tabular-nums">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5">
                <p className="text-[11px] text-[#68716B]">Kas Awal</p>
                <p className="font-bold text-[#171A18]">
                  {formatCurrencyAmount(activeRecap.openingCashAmount, 'IDR')}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5">
                <p className="text-[11px] text-[#68716B]">Penjualan Tunai</p>
                <p className="font-bold text-[#174B3D]">
                  {formatCurrencyAmount(activeRecap.cashSalesTotal, 'IDR')}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5">
                <p className="text-[11px] text-[#68716B]">QRIS + Transfer Hub</p>
                <p className="font-bold text-[#174B3D]">
                  {formatCurrencyAmount(
                    (activeRecap.qrisSalesTotal ?? 0) + (activeRecap.bankTransferSalesTotal ?? 0),
                    'IDR'
                  )}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5">
                <p className="text-[11px] text-[#68716B]">Kas Masuk / Keluar</p>
                <p className="font-bold text-[#171A18]">
                  +{formatCurrencyAmount(activeRecap.cashInTotal, 'IDR')} / -
                  {formatCurrencyAmount(activeRecap.cashExpensesTotal, 'IDR')}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5">
                <p className="text-[11px] text-[#68716B]">Refund Tunai</p>
                <p className="font-bold text-[#9F303F]">
                  -{formatCurrencyAmount(activeRecap.cashRefundsTotal, 'IDR')}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#DCE8D0] bg-[#EAF6E5] p-2.5">
                <p className="text-[11px] font-semibold text-[#174B3D]">Kas Seharusnya (Expected)</p>
                <p className="font-extrabold text-[#174B3D]">
                  {formatCurrencyAmount(activeRecap.expectedCashAmount, 'IDR')}
                </p>
              </div>
            </div>

            {Number(activeRecap.pendingTransactionCount ?? 0) > 0 ? (
              <div className="rounded-[10px] border border-[#E9D7AC] bg-[#FDF7E8] px-3 py-2 font-semibold text-[#664A12]">
                Catatan: Masih ada {activeRecap.pendingTransactionCount} transaksi non-tunai berstatus menunggu pembayaran.
              </div>
            ) : null}

            <div>
              <label htmlFor="pos-actual-cash" className="block font-semibold text-[#171A18]">
                Uang Tunai Fisik Dihitung di Laci (Rp) *
              </label>
              <input
                id="pos-actual-cash"
                type="number"
                min={0}
                required
                value={actualCashInput}
                onChange={(e) => setActualCashInput(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono text-sm font-bold"
              />
            </div>

            {shiftVariancePreview ? (
              <div
                className={`rounded-[12px] border px-3 py-2 font-semibold ${
                  shiftVariancePreview.varianceAmount === 0
                    ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                    : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                }`}
              >
                Selisih Kas: {shiftVariancePreview.varianceAmount > 0 ? '+' : ''}
                {formatCurrencyAmount(shiftVariancePreview.varianceAmount, 'IDR')} (
                {shiftVariancePreview.varianceStatus})
              </div>
            ) : null}

            {shiftVariancePreview && shiftVariancePreview.varianceAmount !== 0 ? (
              <div>
                <label htmlFor="pos-variance-note" className="block font-semibold text-[#9F303F]">
                  Alasan Selisih Kas (Wajib minimal 3 karakter) *
                </label>
                <input
                  id="pos-variance-note"
                  type="text"
                  required
                  minLength={3}
                  value={varianceNoteInput}
                  onChange={(e) => setVarianceNoteInput(e.target.value)}
                  placeholder="Jelaskan penyebab selisih laci kas..."
                  className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#F4CCD1] bg-[#FFFFFF] px-3"
                />
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setShiftModalMode(null)}>
                Kembali
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={shiftBusy}>
                Tutup Shift & Kunci Rekap
              </Button>
            </div>
          </form>
        ) : null}
      </HubResponsiveSheet>

      {/* Non-Cash 2-Step Verification Modal */}
      {pendingModal && typeof document !== 'undefined'
        ? createPortal(
            <div
              className="fixed inset-0 z-[135] flex items-end justify-center bg-[#171A18]/55 backdrop-blur-[2px] sm:items-center sm:p-4"
              role="dialog"
              aria-modal="true"
              aria-label="Verifikasi Pembayaran Non-Tunai POS"
            >
              <div className="fixed inset-0" onClick={() => setPendingModal(null)} aria-hidden="true" />
              <div className="relative z-10 flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-[24px] border border-[#E7EBE8] bg-[#FFFFFF] shadow-2xl sm:rounded-[20px]">
                <div className="flex items-start justify-between gap-3 border-b border-[#E7EBE8] bg-[#FDF7E8] px-4 py-3.5 sm:px-5">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#664A12]">
                      Menunggu Pembayaran · Stok Direservasi
                    </p>
                    <h3 className="font-display text-base font-bold text-[#171A18]">
                      {pendingModal.receiptNumber} ·{' '}
                      {formatCurrencyAmount(pendingModal.totalAmount, 'IDR')}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingModal(null)}
                    aria-label="Tutup modal verifikasi pembayaran"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#E7EBE8] bg-[#FFFFFF] cursor-pointer"
                  >
                    <X className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 text-xs">
                  {countdownSec !== null ? (
                    <div className="flex items-center justify-between rounded-[12px] border border-[#E9D7AC] bg-[#FDF7E8] px-3 py-2 font-semibold text-[#664A12] tabular-nums">
                      <span>Batas waktu reservasi stok</span>
                      <span>
                        {Math.floor(countdownSec / 60)}:
                        {String(countdownSec % 60).padStart(2, '0')}
                      </span>
                    </div>
                  ) : null}

                  {pendingModal.paymentMethod === 'qris_manual' ? (
                    <div className="rounded-[14px] border border-[#DCE8D0] bg-[#F8FAF8] p-3 text-center space-y-2">
                      <p className="font-bold text-[#171A18]">
                        QRIS Resmi {pendingModal.paymentInstructions?.hubName}
                      </p>
                      {pendingModal.paymentInstructions?.qrisImageUrl || generatedQrisDataUrl ? (
                        <img
                          src={pendingModal.paymentInstructions?.qrisImageUrl || generatedQrisDataUrl!}
                          alt="QRIS Pembayaran Hub"
                          className="mx-auto h-44 w-44 rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-2 object-contain"
                        />
                      ) : (
                        <p className="text-[#68716B]">
                          Merchant ID: <strong>{pendingModal.paymentInstructions?.qrisMerchantId || '-'}</strong>
                        </p>
                      )}
                      <p className="text-[11px] text-[#68716B]">
                        Pastikan dana sebesar{' '}
                        <strong className="text-[#174B3D]">
                          {formatCurrencyAmount(pendingModal.totalAmount, 'IDR')}
                        </strong>{' '}
                        benar-benar masuk ke rekening/QRIS Hub sebelum klik Verifikasi.
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-[14px] border border-[#DCE8D0] bg-[#F8FAF8] p-3 space-y-1">
                      <p className="font-bold text-[#171A18]">Transfer Rekening Resmi Hub</p>
                      <p>
                        Bank: <strong>{pendingModal.paymentInstructions?.bankName || '-'}</strong>
                      </p>
                      <p>
                        No. Rekening:{' '}
                        <strong className="font-mono text-sm text-[#174B3D]">
                          {pendingModal.paymentInstructions?.accountNumber || '-'}
                        </strong>
                      </p>
                      <p>
                        Atas Nama: <strong>{pendingModal.paymentInstructions?.accountHolder || '-'}</strong>
                      </p>
                    </div>
                  )}

                  <div>
                    <label className="block font-semibold text-[#171A18]">
                      Referensi Pembayaran / ID Mutasi Bank atau QRIS
                    </label>
                    <input
                      type="text"
                      value={verifyRefInput}
                      onChange={(e) => setVerifyRefInput(e.target.value)}
                      placeholder="Contoh: QRIS-20261218-8821"
                      className="mt-1 min-h-[42px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#171A18]">
                      Catatan Verifikasi / Alasan Batal (bila ditolak/batal)
                    </label>
                    <input
                      type="text"
                      value={verifyNotesInput}
                      onChange={(e) => setVerifyNotesInput(e.target.value)}
                      placeholder="Mutasi masuk sesuai nominal / alasan batal"
                      className="mt-1 min-h-[42px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
                    />
                  </div>

                  <div className="flex flex-col gap-2 pt-1">
                    <Button
                      type="button"
                      variant="primary"
                      className="w-full min-h-[46px]"
                      disabled={verifyBusy}
                      onClick={() => void handlePendingVerificationDecision('verify')}
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>Verifikasi Pembayaran (Lunas)</span>
                    </Button>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-[42px] border-[#F4CCD1] text-[#9F303F]"
                        disabled={verifyBusy}
                        onClick={() => void handlePendingVerificationDecision('reject')}
                      >
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Tandai Gagal</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-[42px]"
                        disabled={verifyBusy}
                        onClick={() => void handlePendingVerificationDecision('cancel')}
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Batalkan & Lepas Stok</span>
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}

      {/* Official Receipt Modal */}
      <HubPosReceiptModal
        open={receiptModalOpen}
        receiptIdOrTxId={activeReceiptId}
        initialSnapshot={activeReceiptSnapshot}
        initialReceiptMeta={activeReceiptMeta}
        onClose={() => setReceiptModalOpen(false)}
      />
    </div>
  );
}
