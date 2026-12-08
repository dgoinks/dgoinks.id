import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  MapPin,
  Package,
  QrCode,
  Search,
  Truck,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { OrderInvoiceContent } from '../components/commerce/OrderInvoiceSection';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/StateViews';
import { StatusBadge } from '../components/ui/StatusBadge';
import {
  buildOrderTrackingSteps,
  canBuyerCancelOrder,
  formatDeliveryModeLabel,
  formatOrderStatusLabel,
  formatPaymentMethodLabel,
  formatPaymentStatusLabel,
  orderStatusTone,
  paymentStatusTone,
  type OrderRecord,
} from '../shared/commerce';
import {
  formatCurrencyAmount,
  type AppRoute,
  type AuthenticatedUser,
} from '../shared/ecosystem';
import { useLocalizedCopy } from '../utils/languageContext';
import { apiFetch } from '../utils/sessionClient';

interface TrackOrderPageProps {
  authUser: AuthenticatedUser | null;
  onNavigate: (route: AppRoute) => void;
}

export function TrackOrderPage({ authUser, onNavigate }: TrackOrderPageProps) {
  const { language, bi } = useLocalizedCopy();
  const [orderNumber, setOrderNumber] = useState('');
  const [contact, setContact] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [trackedOrder, setTrackedOrder] = useState<OrderRecord | null>(null);
  const [payRefInput, setPayRefInput] = useState('');
  const [proofUrlInput, setProofUrlInput] = useState('');
  const [proofNotesInput, setProofNotesInput] = useState('');
  const [payRefSubmitting, setPayRefSubmitting] = useState(false);
  const [payRefFeedback, setPayRefFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [cancelFeedback, setCancelFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const handleCancelOrder = async () => {
    if (!trackedOrder) return;
    setCancelFeedback(null);
    setCancellingOrder(true);
    try {
      const res = await apiFetch('/api/orders/track/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          orderNumber: trackedOrder.orderNumber,
          contact: contact.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setCancelFeedback({
          type: 'error',
          text: json.message ?? bi('Gagal membatalkan pesanan.', 'Unable to cancel order.'),
        });
        return;
      }
      setTrackedOrder((prev) =>
        prev
          ? {
              ...prev,
              orderStatus: 'cancelled',
              fulfillmentStatus: 'cancelled',
              pickupRecord: prev.pickupRecord
                ? { ...prev.pickupRecord, status: 'CANCELLED' }
                : prev.pickupRecord,
            }
          : prev
      );
      setCancelFeedback({
        type: 'success',
        text:
          json.message ??
          bi('Pesanan berhasil dibatalkan dan reservasi stok dikembalikan.', 'Order cancelled and stock released.'),
      });
    } catch {
      setCancelFeedback({
        type: 'error',
        text: bi('Gangguan jaringan saat membatalkan pesanan.', 'Network error cancelling order.'),
      });
    } finally {
      setCancellingOrder(false);
    }
  };

  const handleSubmitPaymentReference = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trackedOrder) return;
    setPayRefFeedback(null);
    const cleanRef = payRefInput.trim();
    if (cleanRef.length < 3) {
      setPayRefFeedback({
        type: 'error',
        text: bi(
          'Masukkan kode atau referensi bukti transfer minimal 3 karakter.',
          'Please enter a payment reference of at least 3 characters.'
        ),
      });
      return;
    }

    setPayRefSubmitting(true);
    try {
      const res = await apiFetch('/api/orders/track/payment-reference', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          orderNumber: trackedOrder.orderNumber,
          contact: contact.trim(),
          paymentReference: cleanRef,
          proofImageUrl: proofUrlInput.trim() || undefined,
          proofNotes: proofNotesInput.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setPayRefFeedback({
          type: 'error',
          text:
            json.message ??
            bi('Gagal mengirim referensi pembayaran.', 'Unable to submit payment reference.'),
        });
        return;
      }

      setTrackedOrder((prev) =>
        prev && prev.payment
          ? {
              ...prev,
              payment: {
                ...prev.payment,
                paymentReference: json.paymentReference || cleanRef,
                proofImageUrl: json.proofImageUrl ?? (proofUrlInput.trim() || prev.payment.proofImageUrl),
                proofNotes: json.proofNotes ?? (proofNotesInput.trim() || prev.payment.proofNotes),
                rejectedReason: null,
                paymentStatus: json.paymentStatus || 'pending_verification',
              },
            }
          : prev
      );
      setPayRefFeedback({
        type: 'success',
        text:
          json.message ??
          bi(
            'Bukti/referensi pembayaran berhasil dikirim dan menunggu verifikasi Hub.',
            'Payment proof submitted and awaiting Hub verification.'
          ),
      });
      setPayRefInput('');
      setProofUrlInput('');
      setProofNotesInput('');
    } catch {
      setPayRefFeedback({
        type: 'error',
        text: bi(
          'Gangguan jaringan saat mengirim referensi pembayaran.',
          'Network error submitting payment reference.'
        ),
      });
    } finally {
      setPayRefSubmitting(false);
    }
  };

  const handleTrackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanOrd = orderNumber.trim();
    const cleanContact = contact.trim();

    if (cleanOrd.length < 6) {
      setErrorMsg(
        bi(
          'Masukkan Nomor Pesanan lengkap Anda (contoh: DGO-20261124-ABC123).',
          'Please enter your complete Order Number (e.g. DGO-20261124-ABC123).'
        )
      );
      return;
    }

    if (!authUser && cleanContact.length < 4) {
      setErrorMsg(
        bi(
          'Masukkan No. HP / WhatsApp atau Email yang digunakan saat checkout untuk verifikasi keamanan.',
          'Please enter the Phone / WhatsApp number or Email used at checkout for verification.'
        )
      );
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch('/api/orders/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          orderNumber: cleanOrd,
          contact: cleanContact,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.order) {
        setTrackedOrder(null);
        setErrorMsg(
          json.message ??
            bi(
              'Pesanan tidak ditemukan atau kontak verifikasi belum sesuai.',
              'Order was not found or the verification contact did not match.'
            )
        );
        return;
      }
      setTrackedOrder(json.order);
      setPayRefFeedback(null);
      setCancelFeedback(null);
      setPayRefInput(json.order.payment?.paymentReference || '');
      setProofUrlInput(json.order.payment?.proofImageUrl || '');
      setProofNotesInput(json.order.payment?.proofNotes || '');
    } catch {
      setErrorMsg(
        bi(
          'Gagal menghubungi server pelacakan pesanan. Coba lagi sebentar lagi.',
          'Unable to reach order tracking service. Please try again.'
        )
      );
    } finally {
      setLoading(false);
    }
  };

  const howToSteps = [
    {
      num: '01',
      title: bi('Siapkan Nomor Pesanan & Kontak', 'Prepare Order Number & Contact'),
      detail: bi(
        'Catat kode pesanan (diawali DGO-...) dari halaman selesai checkout atau struk Anda, serta nomor WhatsApp atau email yang didaftarkan.',
        'Keep your DGO-... order code from checkout confirmation together with the phone/WhatsApp or email used during purchase.'
      ),
    },
    {
      num: '02',
      title: bi('Cek Langsung atau Masuk Portal', 'Search Directly or Sign In to Portal'),
      detail: bi(
        'Pelanggan tamu cukup mengisi formulir Cek Pesanan di bawah ini tanpa harus login. Member terdaftar juga dapat membuka Portal untuk seluruh riwayat.',
        'Guest buyers can look up any order below without signing in. Signed-in members can also view all orders at once in the Portal.'
      ),
    },
    {
      num: '03',
      title: bi('Pantau Resi & Cetak Invoice', 'Track Courier & Print Invoice'),
      detail: bi(
        'Setelah terverifikasi, Anda dapat memantau 5 tahap pemenuhan gudang/hub, nomor resi kurir, serta mencetak Struk dan Invoice Resmi lengkap.',
        'Once verified, view 5 live fulfillment milestones, courier tracking numbers, and print your full Official Invoice or Transaction Receipt.'
      ),
    },
  ];

  const trackingSteps = trackedOrder
    ? buildOrderTrackingSteps(trackedOrder, language)
    : [];
  const latestFulfillment = trackedOrder?.fulfillments?.[0] ?? null;

  return (
    <div className="bg-[#FAFFF4] min-h-[75vh] py-8 sm:py-14">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Page Header + Panduan Cara Cek Pesanan */}
        <section className="no-print space-y-6">
          <div className="rounded-[24px] border border-[#63C6E8]/45 bg-gradient-to-br from-[#ECF9FE] via-[#FFFFFF] to-[#DDF2C5]/40 p-5 sm:p-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="max-w-2xl">
              <p className="inline-block rounded-[8px] bg-[#63C6E8]/30 px-2.5 py-1 text-xs font-bold text-[#0E5A75]">
                {bi('Layanan Pelacakan & Dokumen Transaksi', 'Order Tracking & Transaction Documents')}
              </p>
              <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-[#17211B] sm:text-3xl">
                {bi('Cara Cek Pesanan & Cetak Struk / Invoice', 'How to Track Your Order & Print Invoice')}
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[#5A695E]">
                {bi(
                  'Pantau status pembayaran, proses gudang atau DGOINKS Hub, nomor resi pengiriman, serta unduh Invoice Resmi PT AINK JAYA SEJAHTERA secara mandiri.',
                  'Check live payment verification, warehouse or DGOINKS Hub processing, courier tracking numbers, and print your official PT AINK JAYA SEJAHTERA invoice.'
                )}
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5 shrink-0">
              {authUser ? (
                <Button variant="deep" size="sm" onClick={() => onNavigate('portal')}>
                  <span>{bi('Buka Daftar Pesanan di Portal', 'Open Portal Orders')}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              ) : (
                <Button variant="deep" size="sm" onClick={() => onNavigate('login')}>
                  <span>{bi('Masuk Akun Member', 'Member Login')}</span>
                </Button>
              )}
              <Button variant="secondary" size="sm" onClick={() => onNavigate('products')}>
                <span>{bi('Lihat Katalog', 'Browse Catalog')}</span>
              </Button>
            </div>
          </div>

          {/* 3-Step Panduan Cara Cek Pesanan */}
          <div className="grid gap-4 md:grid-cols-3">
            {howToSteps.map((step, idx) => (
              <Card
                key={step.num}
                padding="md"
                surface={idx === 1 ? 'sky' : idx === 2 ? 'warm-cream' : 'white'}
              >
                <p className="font-mono text-xs font-bold text-[#28643B]">{step.num}</p>
                <h2 className="mt-1.5 font-display text-base font-bold text-[#17211B]">
                  {step.title}
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-[#5A695E]">{step.detail}</p>
              </Card>
            ))}
          </div>
        </section>

        {/* Interactive Lookup Form */}
        <section className="no-print">
          <Card padding="lg">
            <form onSubmit={handleTrackSubmit} className="space-y-4">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#17211B]">
                    {bi('Formulir Cek Status Pesanan', 'Order Status Lookup Form')}
                  </h2>
                  <p className="text-xs text-[#5A695E]">
                    {authUser
                      ? bi(
                          'Anda masuk sebagai akun terdaftar. Masukkan Nomor Pesanan Anda, atau masukkan kontak pemesan untuk pesanan tamu.',
                          'Signed in. Enter your Order Number directly, or provide checkout contact details for guest orders.'
                        )
                      : bi(
                          'Masukkan Nomor Pesanan beserta No. HP / WhatsApp atau Email yang digunakan saat checkout.',
                          'Enter your Order Number and the Phone / WhatsApp number or Email entered at checkout.'
                        )}
                  </p>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-12 md:items-end">
                <div className="md:col-span-5">
                  <label
                    htmlFor="track-order-number"
                    className="mb-1.5 block text-xs font-semibold text-[#17211B]"
                  >
                    {bi('Nomor Pesanan', 'Order Number')} <span className="text-[#9F303F]">*</span>
                  </label>
                  <input
                    id="track-order-number"
                    type="text"
                    value={orderNumber}
                    onChange={(e) => setOrderNumber(e.target.value)}
                    placeholder={bi('Contoh: DGO-20261124-A1B2C3', 'e.g. DGO-20261124-A1B2C3')}
                    className="h-11 w-full rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] px-3.5 font-mono text-sm text-[#17211B] placeholder:font-sans placeholder:text-[#7F8D82] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B]"
                  />
                </div>

                <div className="md:col-span-5">
                  <label
                    htmlFor="track-order-contact"
                    className="mb-1.5 block text-xs font-semibold text-[#17211B]"
                  >
                    {bi('No. HP / WhatsApp atau Email Pembeli', 'Buyer Phone / WhatsApp or Email')}
                    {!authUser ? <span className="text-[#9F303F]"> *</span> : null}
                  </label>
                  <input
                    id="track-order-contact"
                    type="text"
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    placeholder={bi('Contoh: 081234567890 atau nama@email.com', 'e.g. 081234567890 or name@email.com')}
                    className="h-11 w-full rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] px-3.5 text-sm text-[#17211B] placeholder:text-[#7F8D82] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B]"
                  />
                </div>

                <div className="md:col-span-2">
                  <Button
                    type="submit"
                    variant="primary"
                    fullWidth
                    disabled={loading}
                    className="h-11"
                  >
                    <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{loading ? bi('Mencari...', 'Searching...') : bi('Cek Pesanan', 'Track Order')}</span>
                  </Button>
                </div>
              </div>

              {errorMsg ? (
                <div
                  role="alert"
                  className="rounded-[12px] border border-[#F2CDD2] bg-[#FDF2F2] px-4 py-3 text-xs font-medium text-[#9F303F]"
                >
                  {errorMsg}
                </div>
              ) : null}
            </form>
          </Card>
        </section>

        {/* Tracked Result Section */}
        {trackedOrder ? (
          <div className="space-y-6">
            {/* Live Tracking Summary Card (Hidden on Print when Invoice/Receipt Isolated) */}
            <Card padding="lg" className="no-print space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#DCE8D0] pb-4">
                <div>
                  <p className="text-xs font-semibold text-[#28643B]">
                    {bi('Status Pesanan Terverifikasi', 'Verified Order Status')}
                  </p>
                  <h2 className="mt-0.5 font-display text-2xl font-bold tabular-nums text-[#17211B]">
                    {trackedOrder.orderNumber}
                  </h2>
                  <p className="mt-1 text-xs text-[#5A695E]">
                    {trackedOrder.createdAt.slice(0, 16).replace('T', ' ')} ·{' '}
                    {trackedOrder.fulfillmentLocationLabel} ·{' '}
                    {formatDeliveryModeLabel(trackedOrder.shippingSnapshot?.deliveryMode, language)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge
                    tone={orderStatusTone(trackedOrder.orderStatus)}
                    label={formatOrderStatusLabel(trackedOrder.orderStatus, language)}
                  />
                  {trackedOrder.payment ? (
                    <StatusBadge
                      tone={paymentStatusTone(trackedOrder.payment.paymentStatus)}
                      label={formatPaymentStatusLabel(trackedOrder.payment.paymentStatus, language)}
                    />
                  ) : null}
                  {trackedOrder.refundStatus ? (
                    <StatusBadge
                      tone={trackedOrder.refundStatus === 'refund_completed' ? 'success' : 'warning'}
                      label={
                        trackedOrder.refundStatus === 'refund_completed'
                          ? bi('Refund Selesai', 'Refund Completed')
                          : trackedOrder.refundStatus === 'partial_refund'
                            ? bi('Refund Sebagian', 'Partial Refund')
                            : bi('Menunggu Refund', 'Refund Pending')
                      }
                    />
                  ) : null}
                </div>
              </div>

              {/* 5-Stage Tracking Stepper */}
              <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4">
                <div className="grid gap-4 sm:grid-cols-5">
                  {trackingSteps.map((step) => {
                    const isCompleted = step.state === 'completed';
                    const isCurrent = step.state === 'current';
                    const isCancelled = step.state === 'cancelled';

                    return (
                      <div key={step.key} className="min-w-0 flex items-start gap-2.5 sm:flex-col sm:gap-1.5">
                        <div className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${
                              isCompleted
                                ? 'border-[#28643B] bg-[#DDF2C5] text-[#28643B]'
                                : isCurrent
                                  ? 'border-[#A8D92F] bg-[#A8D92F] text-[#101A13]'
                                  : isCancelled
                                    ? 'border-[#F2CDD2] bg-[#FCEEEF] text-[#9F303F]'
                                    : 'border-[#DCE8D0] bg-[#FFFFFF] text-[#7F8D82]'
                            }`}
                          >
                            {isCompleted ? (
                              <CheckCircle2 className="h-4 w-4" />
                            ) : isCancelled ? (
                              <XCircle className="h-4 w-4" />
                            ) : isCurrent ? (
                              <Clock className="h-4 w-4" />
                            ) : (
                              <Package className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <span
                            className={`text-xs font-semibold ${
                              isCancelled
                                ? 'text-[#9F303F]'
                                : isCompleted || isCurrent
                                  ? 'text-[#17211B]'
                                  : 'text-[#7F8D82]'
                            }`}
                          >
                            {step.label}
                          </span>
                        </div>
                        <div className="min-w-0 flex-1 pl-0.5 text-[11px] text-[#5A695E] break-words">
                          {step.timestamp ? (
                            <span className="block tabular-nums">
                              {step.timestamp.slice(0, 16).replace('T', ' ')}
                            </span>
                          ) : null}
                          {step.detail ? (
                            <span className="block text-[#5A695E]">{step.detail}</span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {latestFulfillment || trackedOrder.deliveryCourier || trackedOrder.deliveryTrackingNumber ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE8D0] pt-3 text-xs">
                    <div className="flex items-center gap-2 text-[#28643B]">
                      <Truck className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        {bi('Pemenuhan', 'Fulfillment')}{' '}
                        {latestFulfillment ? (
                          <strong className="font-mono">{latestFulfillment.fulfillmentNumber}</strong>
                        ) : (
                          <strong>{trackedOrder.fulfillmentLocationLabel}</strong>
                        )}
                        {latestFulfillment?.warehouseName
                          ? ` · ${latestFulfillment.warehouseName}`
                          : ''}
                      </span>
                    </div>
                    <div className="text-[#5A695E]">
                      {latestFulfillment?.courierName || trackedOrder.deliveryCourier ? (
                        <span>
                          {bi('Kurir:', 'Courier:')}{' '}
                          <strong className="text-[#17211B]">
                            {latestFulfillment?.courierName || trackedOrder.deliveryCourier}
                          </strong>
                        </span>
                      ) : null}
                      {latestFulfillment?.trackingNumber || trackedOrder.deliveryTrackingNumber ? (
                        <span className="ml-2 font-mono font-semibold text-[#28643B]">
                          {bi('Nomor Resi:', 'Tracking #:')}{' '}
                          {latestFulfillment?.trackingNumber || trackedOrder.deliveryTrackingNumber}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {trackedOrder.pickupRecord ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#B9DBA0] bg-[#EAF6E5]/70 px-3.5 py-2.5 text-xs text-[#174B3D]">
                    <div className="flex items-center gap-2">
                      <QrCode className="h-4 w-4 shrink-0 text-[#28643B]" aria-hidden="true" />
                      <div>
                        <p className="font-semibold">
                          {bi('Kode Pengambilan Hub:', 'Hub Pickup Code:')}{' '}
                          <span className="font-mono text-[#28643B]">{trackedOrder.pickupRecord.pickupCode}</span>
                        </p>
                        <p className="text-[11px] text-[#5A695E] flex items-center gap-1 mt-0.5">
                          <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>{trackedOrder.fulfillmentLocationLabel}</span>
                        </p>
                      </div>
                    </div>
                    <StatusBadge
                      tone={trackedOrder.pickupRecord.status === 'PICKED_UP' ? 'success' : trackedOrder.pickupRecord.status === 'CANCELLED' ? 'error' : 'info'}
                      label={trackedOrder.pickupRecord.status}
                    />
                  </div>
                ) : null}
              </div>

              {/* Payment & Quick Summary Row */}
              <div className="grid gap-4 sm:grid-cols-2 text-xs">
                <div className="min-w-0 rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] p-3.5 space-y-2">
                  <p className="font-semibold text-[#17211B]">
                    {bi('Ringkasan Pembayaran', 'Payment Summary')}
                  </p>
                  <p className="text-[#5A695E]">
                    {formatPaymentMethodLabel(trackedOrder.payment?.paymentMethod, language)}
                  </p>
                  <p className="font-bold tabular-nums text-sm text-[#28643B]">
                    {formatCurrencyAmount(trackedOrder.totalAmount, trackedOrder.currency)}
                  </p>
                  {trackedOrder.payment?.recipientType === 'dgoinks_hub' ? (
                    <div className="rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-2.5 text-[11px] space-y-1">
                      <p className="font-semibold text-[#28643B]">
                        {bi('Tujuan Pembayaran Hub:', 'Hub Payment Destination:')}{' '}
                        {trackedOrder.payment.recipientLabelSnapshot || trackedOrder.fulfillmentLocationLabel}
                      </p>
                      {trackedOrder.payment.recipientBankName ? (
                        <p className="font-mono text-[#17211B]">
                          {trackedOrder.payment.recipientBankName} · {trackedOrder.payment.recipientAccountNumber || '-'} · a.n.{' '}
                          {trackedOrder.payment.recipientAccountHolder || '-'}
                        </p>
                      ) : null}
                      {trackedOrder.payment.recipientQrisMerchantId ? (
                        <p className="font-mono text-[#5A695E]">
                          QRIS ID: {trackedOrder.payment.recipientQrisMerchantId}
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  {(trackedOrder.stockReservationExpiresAt || trackedOrder.payment?.expiresAt) &&
                  trackedOrder.payment?.paymentStatus !== 'paid' &&
                  trackedOrder.orderStatus !== 'cancelled' ? (
                    <p className="text-[11px] font-medium text-[#6B4A08]">
                      {bi('Batas Reservasi Stok / Bayar:', 'Stock Reservation Deadline:')}{' '}
                      <span className="font-mono font-bold">
                        {(trackedOrder.stockReservationExpiresAt || trackedOrder.payment?.expiresAt || '').slice(0, 16).replace('T', ' ')} UTC
                      </span>
                    </p>
                  ) : null}

                  {trackedOrder.payment?.rejectedReason ? (
                    <div
                      role="alert"
                      className="rounded-[10px] border border-[#F2CDD2] bg-[#FCEEEF] p-2.5 text-[11px] text-[#9F303F]"
                    >
                      <strong>{bi('Bukti Pembayaran Ditolak:', 'Payment Proof Rejected:')}</strong>{' '}
                      {trackedOrder.payment.rejectedReason}
                    </div>
                  ) : null}

                  {trackedOrder.payment?.paymentReference ? (
                    <p className="text-[11px] text-[#5A695E]">
                      {bi('Ref Pembayaran:', 'Payment Ref:')}{' '}
                      <span className="font-mono font-semibold text-[#17211B]">
                        {trackedOrder.payment.paymentReference}
                      </span>
                    </p>
                  ) : null}

                  {trackedOrder.refundStatus ? (
                    <div className="rounded-[10px] border border-[#E7CFA2] bg-[#FDF4D9] p-2.5 text-[11px] text-[#6B4A08] space-y-0.5">
                      <p className="font-semibold">
                        {bi('Informasi Pengembalian Dana (Refund):', 'Refund Details:')}{' '}
                        {trackedOrder.refundAmount != null
                          ? formatCurrencyAmount(trackedOrder.refundAmount, trackedOrder.currency)
                          : '-'}
                      </p>
                      {trackedOrder.refundMethod || trackedOrder.refundReference ? (
                        <p>
                          {trackedOrder.refundMethod ? `${trackedOrder.refundMethod}` : ''}
                          {trackedOrder.refundReference ? ` · Ref: ${trackedOrder.refundReference}` : ''}
                        </p>
                      ) : null}
                      {trackedOrder.refundReason ? <p>{trackedOrder.refundReason}</p> : null}
                    </div>
                  ) : null}

                  {trackedOrder.orderStatus !== 'cancelled' &&
                  trackedOrder.payment &&
                  trackedOrder.payment.paymentStatus !== 'paid' &&
                  trackedOrder.payment.paymentMethod !== 'cod' ? (
                    <form onSubmit={handleSubmitPaymentReference} className="pt-2 border-t border-[#DCE8D0] space-y-2">
                      <label
                        htmlFor="track-payment-reference"
                        className="block text-[11px] font-semibold text-[#17211B]"
                      >
                        {bi(
                          'Kirim Bukti / Referensi Transfer Pembayaran',
                          'Submit Transfer / Payment Reference'
                        )}
                      </label>
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-2">
                          <input
                            id="track-payment-reference"
                            type="text"
                            value={payRefInput}
                            onChange={(e) => setPayRefInput(e.target.value)}
                            placeholder={bi('Misal: TRF-BCA-998877', 'e.g. TRF-BCA-998877')}
                            className="h-9 flex-1 min-w-[160px] rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 font-mono text-xs text-[#17211B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B]"
                          />
                          <Button
                            type="submit"
                            size="sm"
                            variant="primary"
                            disabled={payRefSubmitting}
                          >
                            {payRefSubmitting
                              ? bi('Mengirim...', 'Submitting...')
                              : bi('Kirim Bukti', 'Submit Ref')}
                          </Button>
                        </div>
                        <input
                          type="url"
                          value={proofUrlInput}
                          onChange={(e) => setProofUrlInput(e.target.value)}
                          placeholder={bi('Tautan URL gambar bukti transfer (opsional)', 'Payment proof image URL (optional)')}
                          className="h-8 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 text-[11px] text-[#17211B]"
                        />
                        <input
                          type="text"
                          value={proofNotesInput}
                          onChange={(e) => setProofNotesInput(e.target.value)}
                          placeholder={bi('Catatan pengirim / nama bank pengirim (opsional)', 'Sender bank / transfer note (optional)')}
                          className="h-8 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 text-[11px] text-[#17211B]"
                        />
                      </div>
                      {payRefFeedback ? (
                        <p
                          role={payRefFeedback.type === 'error' ? 'alert' : 'status'}
                          className={`text-[11px] font-medium ${
                            payRefFeedback.type === 'success' ? 'text-[#28643B]' : 'text-[#9F303F]'
                          }`}
                        >
                          {payRefFeedback.text}
                        </p>
                      ) : null}
                    </form>
                  ) : null}

                  {canBuyerCancelOrder(trackedOrder.orderStatus) &&
                  trackedOrder.payment?.paymentStatus !== 'paid' ? (
                    <div className="pt-2 border-t border-[#DCE8D0] space-y-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={cancellingOrder}
                        onClick={handleCancelOrder}
                      >
                        <XCircle className="h-3.5 w-3.5 text-[#9F303F]" aria-hidden="true" />
                        <span>
                          {cancellingOrder
                            ? bi('Membatalkan...', 'Cancelling...')
                            : bi('Batalkan Pesanan (Pra-Bayar)', 'Cancel Order (Pre-Payment)')}
                        </span>
                      </Button>
                      {cancelFeedback ? (
                        <p
                          role={cancelFeedback.type === 'error' ? 'alert' : 'status'}
                          className={`text-[11px] font-medium ${
                            cancelFeedback.type === 'success' ? 'text-[#28643B]' : 'text-[#9F303F]'
                          }`}
                        >
                          {cancelFeedback.text}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {trackedOrder.statusHistory && trackedOrder.statusHistory.length > 0 ? (
                  <div className="min-w-0 rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] p-3.5 space-y-1.5">
                    <p className="font-semibold text-[#17211B]">
                      {bi('Riwayat Status Terkini', 'Recent Status Updates')}
                    </p>
                    <ol className="space-y-1 text-[11px] text-[#5A695E]">
                      {trackedOrder.statusHistory.slice(-3).map((evt) => (
                        <li key={evt.id} className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                          <span className="min-w-0 flex-1 break-words text-[#17211B]">
                            <strong>{formatOrderStatusLabel(evt.toStatus, language)}</strong>
                            {evt.reason ? ` — ${evt.reason}` : ''}
                          </span>
                          <span className="font-mono tabular-nums shrink-0 text-[#7F8D82]">
                            {evt.createdAt.slice(0, 16).replace('T', ' ')}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                ) : null}
              </div>
            </Card>

            {/* Full Struk & Invoice Section */}
            <section className="space-y-3">
              <div className="no-print flex items-center gap-2">
                <FileText className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                <h2 className="font-display text-lg font-bold text-[#17211B]">
                  {bi('Struk & Invoice Lengkap', 'Full Transaction Receipt & Official Invoice')}
                </h2>
              </div>
              <OrderInvoiceContent order={trackedOrder} defaultMode="invoice" />
            </section>
          </div>
        ) : (
          <div className="no-print">
            <EmptyState
              icon={<ClipboardList className="h-6 w-6" aria-hidden="true" />}
              title={bi('Masukkan Nomor Pesanan Anda', 'Enter Your Order Number Above')}
              description={bi(
                'Setelah Anda memasukkan Nomor Pesanan dan kontak verifikasi, progres pengiriman beserta Struk & Invoice Lengkap siap dicetak akan muncul otomatis di halaman ini.',
                'Once you submit your Order Number and verification contact, live tracking milestones along with your printable Full Receipt & Official Invoice will appear here.'
              )}
            />
          </div>
        )}
      </div>
    </div>
  );
}
