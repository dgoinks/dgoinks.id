import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Package,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Truck,
  XCircle,
} from 'lucide-react';
import { useMemo, useState, useEffect } from 'react';
import {
  buildOrderTrackingSteps,
  canBuyerCancelOrder,
  formatOrderStatusLabel,
  formatPaymentMethodLabel,
  formatPaymentStatusLabel,
  isActiveOrderStatus,
  orderStatusTone,
  paymentStatusTone,
  type OrderRecord,
} from '../../shared/commerce';
import { formatCurrencyAmount, type AppRoute } from '../../shared/ecosystem';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { OrderInvoiceModal } from '../commerce/OrderInvoiceSection';

interface MemberOrdersPanelProps {
  onNavigate: (route: AppRoute) => void;
  onPublicDataChanged: () => Promise<void>;
}

type OrderTrackingFilter = 'all' | 'active' | 'completed' | 'cancelled';

export function MemberOrdersPanel({
  onNavigate,
  onPublicDataChanged,
}: MemberOrdersPanelProps) {
  const { language, bi } = useLocalizedCopy();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterTab, setFilterTab] = useState<OrderTrackingFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedTimelineId, setExpandedTimelineId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [refInputs, setRefInputs] = useState<Record<string, string>>({});
  const [proofUrlInputs, setProofUrlInputs] = useState<Record<string, string>>({});
  const [proofNoteInputs, setProofNoteInputs] = useState<Record<string, string>>({});
  const [returnOpenId, setReturnOpenId] = useState<string | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [invoiceOrder, setInvoiceOrder] = useState<OrderRecord | null>(null);

  const loadOrders = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/orders/mine', { credentials: 'same-origin' });
      const data = await res.json();
      setOrders(Array.isArray(data.items) ? data.items : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrders();
  }, []);

  const summaryCounts = useMemo(() => {
    let active = 0;
    let completed = 0;
    let cancelled = 0;
    for (const o of orders) {
      if (o.orderStatus === 'completed') completed += 1;
      else if (o.orderStatus === 'cancelled' || o.orderStatus === 'returned') cancelled += 1;
      else active += 1;
    }
    return { total: orders.length, active, completed, cancelled };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((order) => {
      if (filterTab === 'active' && !isActiveOrderStatus(order.orderStatus)) return false;
      if (filterTab === 'completed' && order.orderStatus !== 'completed') return false;
      if (
        filterTab === 'cancelled' &&
        order.orderStatus !== 'cancelled' &&
        order.orderStatus !== 'returned'
      ) {
        return false;
      }
      if (!q) return true;
      const trackingNumbers = (order.fulfillments ?? [])
        .map((f) => `${f.trackingNumber ?? ''} ${f.courierName ?? ''}`)
        .join(' ');
      const itemNames = order.items.map((i) => i.productNameSnapshot).join(' ');
      return `${order.orderNumber} ${order.fulfillmentLocationLabel} ${trackingNumbers} ${itemNames}`
        .toLowerCase()
        .includes(q);
    });
  }, [orders, filterTab, searchQuery]);

  const handleSubmitPaymentRef = async (orderId: string) => {
    const refVal = (refInputs[orderId] ?? '').trim();
    if (refVal.length < 3) {
      setFeedback(
        bi(
          'Masukkan kode referensi pembayaran yang valid (minimal 3 karakter).',
          'Enter a valid payment reference (at least 3 characters).'
        )
      );
      return;
    }
    setBusyId(orderId);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/orders/${orderId}/payment-reference`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          paymentReference: refVal,
          proofImageUrl: (proofUrlInputs[orderId] ?? '').trim() || undefined,
          proofNotes: (proofNoteInputs[orderId] ?? '').trim() || undefined,
        }),
      });
      const data = await res.json();
      setFeedback(data.message ?? bi('Referensi pembayaran disimpan.', 'Payment reference saved.'));
      if (res.ok) {
        await loadOrders();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    setBusyId(orderId);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = await res.json();
      setFeedback(data.message ?? bi('Status pesanan diperbarui.', 'Updated.'));
      if (res.ok) {
        await loadOrders();
        await onPublicDataChanged();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitReturnRequest = async (orderId: string) => {
    if (returnReason.trim().length < 5) {
      setFeedback(
        bi(
          'Tuliskan alasan pengembalian dengan jelas (minimal 5 karakter).',
          'Provide a clear return reason (at least 5 characters).'
        )
      );
      return;
    }
    setBusyId(orderId);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/orders/${orderId}/returns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ reason: returnReason }),
      });
      const data = await res.json();
      setFeedback(data.message ?? bi('Pengajuan retur dikirim.', 'Return submitted.'));
      if (res.ok) {
        setReturnOpenId(null);
        setReturnReason('');
        await loadOrders();
        await onPublicDataChanged();
      }
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return <LoadingState rows={3} />;
  }

  return (
    <div className="space-y-5">
      {feedback ? (
        <div
          role="status"
          className="rounded-[12px] border border-[#B9DBA0] bg-[#DDF2C5] px-4 py-3 text-xs font-medium text-[#28643B]"
        >
          {feedback}
        </div>
      ) : null}

      {/* Order Tracking KPI Summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card padding="sm">
          <p className="text-[11px] font-medium text-[#5A695E]">{bi('Total Pesanan', 'Total Orders')}</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#17211B]">
            {summaryCounts.total}
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-[11px] font-medium text-[#5A695E]">{bi('Sedang Berjalan', 'Current / Active')}</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#28643B]">
            {summaryCounts.active}
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-[11px] font-medium text-[#5A695E]">{bi('Selesai', 'Past Completed')}</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#2E7D32]">
            {summaryCounts.completed}
          </p>
        </Card>
        <Card padding="sm">
          <p className="text-[11px] font-medium text-[#5A695E]">{bi('Batal / Retur', 'Cancelled / Returned')}</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#8F5810]">
            {summaryCounts.cancelled}
          </p>
        </Card>
      </div>

      <Card padding="lg">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-lg font-bold text-[#17211B]">
              {bi('Pelacakan & Riwayat Pesanan', 'Order Tracking & History')}
            </h2>
            <p className="mt-0.5 text-xs text-[#5A695E]">
              {bi(
                'Pantau tahapan pemenuhan pesanan, nomor resi kurir, verifikasi pembayaran, dan riwayat transaksi akun Anda.',
                'Follow real-time fulfillment milestones, courier tracking numbers, payment verification, and order history tied to your account.'
              )}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 self-start">
            <Button variant="outline" size="sm" onClick={loadOrders}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{bi('Muat Ulang', 'Refresh')}</span>
            </Button>
            <Button variant="primary" size="sm" onClick={() => onNavigate('products')}>
              {bi('Pesan Produk', 'Order Products')}
            </Button>
          </div>
        </div>

        {/* Filter & Search Bar */}
        {orders.length > 0 ? (
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div
              role="group"
              aria-label={bi('Filter daftar pesanan', 'Filter tracked orders')}
              className="flex flex-wrap items-center gap-1 rounded-[10px] bg-[#F1F3F2] p-1"
            >
              {(
                [
                  { id: 'all', label: bi(`Semua (${summaryCounts.total})`, `All (${summaryCounts.total})`) },
                  { id: 'active', label: bi(`Berjalan (${summaryCounts.active})`, `Active (${summaryCounts.active})`) },
                  { id: 'completed', label: bi(`Selesai (${summaryCounts.completed})`, `Completed (${summaryCounts.completed})`) },
                  { id: 'cancelled', label: bi(`Batal/Retur (${summaryCounts.cancelled})`, `Cancelled (${summaryCounts.cancelled})`) },
                ] as { id: OrderTrackingFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  aria-pressed={filterTab === tab.id}
                  className={`min-h-[34px] rounded-[8px] px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    filterTab === tab.id
                      ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                      : 'text-[#5A695E] hover:text-[#17211B]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:max-w-xs">
              <label htmlFor="member-order-search" className="sr-only">
                {bi('Cari pesanan', 'Search orders')}
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7F8D82]"
                aria-hidden="true"
              />
              <input
                id="member-order-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={bi('Cari No. Pesanan, resi, produk...', 'Search Order #, tracking #, product...')}
                className="h-10 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] pl-8 pr-3 text-xs text-[#17211B] placeholder:text-[#7F8D82] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B]"
              />
            </div>
          </div>
        ) : null}

        <div className="mt-5">
          {orders.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Pesanan', 'No Orders Placed Yet')}
              description={bi(
                'Setelah Anda melakukan checkout saat login, struk resmi, status pengiriman, dan riwayat pesanan akan muncul di sini.',
                'Once you place an order through Checkout while signed in, your official receipt, live shipment progress, and status timeline will appear here.'
              )}
              action={
                <Button variant="outline" size="sm" onClick={() => onNavigate('products')}>
                  {bi('Lihat Katalog', 'Browse Catalog')}
                </Button>
              }
            />
          ) : filteredOrders.length === 0 ? (
            <EmptyState
              title={bi('Pesanan Tidak Ditemukan', 'No Matching Orders')}
              description={bi(
                'Coba ubah tab filter atau hapus kata kunci pencarian.',
                'Try switching the filter tab or clearing your search query.'
              )}
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setFilterTab('all');
                    setSearchQuery('');
                  }}
                >
                  {bi('Tampilkan Semua Pesanan', 'Show All Orders')}
                </Button>
              }
            />
          ) : (
            <div className="space-y-4">
              {filteredOrders.map((order) => {
                const pay = order.payment;
                const trackingSteps = buildOrderTrackingSteps(order, language);
                const latestFulfillment = order.fulfillments?.[0] ?? null;
                const timelineOpen = expandedTimelineId === order.id;
                const needsPayRef =
                  order.orderStatus !== 'cancelled' &&
                  pay &&
                  pay.paymentMethod !== 'cod' &&
                  pay.paymentStatus !== 'paid';
                const canRequestReturn =
                  order.orderStatus === 'shipped' || order.orderStatus === 'completed';

                return (
                  <div
                    key={order.id}
                    className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-3.5"
                  >
                    {/* Header Row */}
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <Receipt className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                          <span className="font-display text-sm font-bold tabular-nums text-[#17211B]">
                            {order.orderNumber}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#5A695E]">
                          {order.createdAt.slice(0, 16).replace('T', ' ')} ·{' '}
                          {order.fulfillmentLocationLabel}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge
                          tone={orderStatusTone(order.orderStatus)}
                          label={formatOrderStatusLabel(order.orderStatus, language)}
                        />
                        {pay ? (
                          <StatusBadge
                            tone={paymentStatusTone(pay.paymentStatus)}
                            label={formatPaymentStatusLabel(pay.paymentStatus, language)}
                          />
                        ) : null}
                      </div>
                    </div>

                    {/* Visual Order Tracking Stepper */}
                    <div
                      aria-label={bi(`Progres pelacakan untuk ${order.orderNumber}`, `Tracking progress for ${order.orderNumber}`)}
                      className="rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] p-3.5"
                    >
                      <div className="grid gap-3 sm:grid-cols-5">
                        {trackingSteps.map((step) => {
                          const isCompleted = step.state === 'completed';
                          const isCurrent = step.state === 'current';
                          const isCancelled = step.state === 'cancelled';

                          return (
                            <div key={step.key} className="flex items-start gap-2 sm:flex-col sm:gap-1.5">
                              <div className="flex items-center gap-1.5">
                                <span
                                  aria-hidden="true"
                                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold ${
                                    isCompleted
                                      ? 'border-[#28643B] bg-[#DDF2C5] text-[#28643B]'
                                      : isCurrent
                                        ? 'border-[#A8D92F] bg-[#A8D92F] text-[#101A13]'
                                        : isCancelled
                                          ? 'border-[#F2CDD2] bg-[#FCEEEF] text-[#9F303F]'
                                          : 'border-[#DCE8D0] bg-[#FAFFF4] text-[#7F8D82]'
                                  }`}
                                >
                                  {isCompleted ? (
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  ) : isCancelled ? (
                                    <XCircle className="h-3.5 w-3.5" />
                                  ) : isCurrent ? (
                                    <Clock className="h-3.5 w-3.5" />
                                  ) : (
                                    <Package className="h-3 w-3" />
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
                              <div className="pl-0.5 text-[11px] text-[#5A695E]">
                                {step.timestamp ? (
                                  <span className="block tabular-nums">
                                    {step.timestamp.slice(0, 16).replace('T', ' ')}
                                  </span>
                                ) : null}
                                {step.detail ? (
                                  <span className="block truncate text-[#5A695E]" title={step.detail}>
                                    {step.detail}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {latestFulfillment ? (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE8D0] pt-2.5 text-xs">
                          <div className="flex items-center gap-2 text-[#28643B]">
                            <Truck className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>
                              {bi('Pemenuhan', 'Fulfillment')}{' '}
                              <strong className="font-mono">
                                {latestFulfillment.fulfillmentNumber}
                              </strong>
                              {latestFulfillment.warehouseName
                                ? ` · ${latestFulfillment.warehouseName}`
                                : ''}
                            </span>
                          </div>
                          <div className="text-[#5A695E]">
                            {latestFulfillment.courierName ? (
                              <span>
                                {bi('Kurir:', 'Courier:')}{' '}
                                <strong className="text-[#17211B]">{latestFulfillment.courierName}</strong>
                              </span>
                            ) : null}
                            {latestFulfillment.trackingNumber ? (
                              <span className="ml-2 font-mono font-semibold text-[#28643B]">
                                {bi('Resi:', 'Tracking:')} {latestFulfillment.trackingNumber}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                    </div>

                    {/* Items */}
                    <div className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3 space-y-1.5 text-xs">
                      {order.items.map((item) => (
                        <div key={item.id} className="flex items-center justify-between gap-3">
                          <span className="text-[#17211B]">
                            {item.quantity} × {item.productNameSnapshot}
                            {item.variantNameSnapshot ? ` (${item.variantNameSnapshot})` : ''}
                          </span>
                          <span className="font-medium tabular-nums text-[#17211B] shrink-0">
                            {formatCurrencyAmount(item.lineTotalAmount, order.currency)}
                          </span>
                        </div>
                      ))}
                      <div className="flex items-center justify-between gap-3 border-t border-[#DCE8D0] pt-2 font-bold text-[#17211B]">
                        <span>Total ({formatPaymentMethodLabel(pay?.paymentMethod, language)})</span>
                        <span className="tabular-nums text-[#28643B] shrink-0">
                          {formatCurrencyAmount(order.totalAmount, order.currency)}
                        </span>
                      </div>
                    </div>

                    {order.shippingSnapshot ? (
                      <p className="text-xs text-[#5A695E]">
                        <span className="font-semibold text-[#17211B]">
                          {order.shippingSnapshot.deliveryMode === 'pickup'
                            ? bi('Ambil di Hub: ', 'Hub Pickup: ')
                            : bi('Kirim ke: ', 'Delivery to: ')}
                        </span>
                        {order.shippingSnapshot.recipientName} · {order.shippingSnapshot.streetLine}
                        , {order.shippingSnapshot.city}, {order.shippingSnapshot.province}
                      </p>
                    ) : null}

                    {/* Chronological Status Log Disclosure */}
                    {order.statusHistory && order.statusHistory.length > 0 ? (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTimelineId(timelineOpen ? null : order.id)
                          }
                          aria-expanded={timelineOpen}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#28643B] hover:underline cursor-pointer"
                        >
                          {timelineOpen ? (
                            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>
                            {timelineOpen
                              ? bi('Sembunyikan Riwayat Status', 'Hide Status History')
                              : bi(
                                  `Lihat Riwayat Status (${order.statusHistory.length})`,
                                  `View Status History (${order.statusHistory.length})`
                                )}
                          </span>
                        </button>

                        {timelineOpen ? (
                          <ol className="mt-2 space-y-1.5 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3 text-xs">
                            {order.statusHistory.map((evt) => (
                              <li
                                key={evt.id}
                                className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F1F3F2] pb-1.5 last:border-b-0 last:pb-0"
                              >
                                <span className="text-[#17211B]">
                                  <strong>{formatOrderStatusLabel(evt.toStatus, language)}</strong>
                                  {evt.reason ? (
                                    <span className="text-[#5A695E]"> — {evt.reason}</span>
                                  ) : null}
                                </span>
                                <span className="font-mono text-[11px] tabular-nums text-[#7F8D82]">
                                  {evt.createdAt.slice(0, 19).replace('T', ' ')}
                                </span>
                              </li>
                            ))}
                          </ol>
                        ) : null}
                      </div>
                    ) : null}

                    {/* Hub Payment Recipient & Refund Summary */}
                    {pay?.recipientType === 'dgoinks_hub' ? (
                      <div className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3 text-xs space-y-1">
                        <p className="font-semibold text-[#28643B]">
                          {bi('Pembayaran ke Hub:', 'Payment to Hub:')}{' '}
                          {pay.recipientLabelSnapshot || order.fulfillmentLocationLabel}
                        </p>
                        {pay.recipientBankName ? (
                          <p className="font-mono text-[11px] text-[#17211B]">
                            {pay.recipientBankName} · {pay.recipientAccountNumber || '-'} · a.n.{' '}
                            {pay.recipientAccountHolder || '-'}
                          </p>
                        ) : null}
                        {pay.recipientQrisMerchantId ? (
                          <p className="font-mono text-[11px] text-[#5A695E]">
                            QRIS ID: {pay.recipientQrisMerchantId}
                          </p>
                        ) : null}
                        {order.stockReservationExpiresAt &&
                        pay.paymentStatus !== 'paid' &&
                        order.orderStatus !== 'cancelled' ? (
                          <p className="text-[11px] text-[#6B4A08]">
                            {bi('Batas Reservasi Stok:', 'Stock Reservation Deadline:')}{' '}
                            <span className="font-mono font-semibold">
                              {order.stockReservationExpiresAt.slice(0, 16).replace('T', ' ')} UTC
                            </span>
                          </p>
                        ) : null}
                        {pay.rejectedReason ? (
                          <p className="text-[11px] font-medium text-[#9F303F]">
                            {bi('Alasan Penolakan Bukti:', 'Rejected Reason:')} {pay.rejectedReason}
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {order.refundStatus ? (
                      <div className="rounded-[10px] border border-[#E7CFA2] bg-[#FDF4D9] p-3 text-xs text-[#6B4A08] space-y-0.5">
                        <p className="font-semibold">
                          Refund ({order.refundStatus}):{' '}
                          {order.refundAmount != null
                            ? formatCurrencyAmount(order.refundAmount, order.currency)
                            : '-'}
                        </p>
                        {order.refundReference || order.refundReason ? (
                          <p className="text-[11px]">
                            {order.refundMethod ? `${order.refundMethod} · ` : ''}
                            {order.refundReference ? `Ref: ${order.refundReference} · ` : ''}
                            {order.refundReason ?? ''}
                          </p>
                        ) : null}
                      </div>
                    ) : null}

                    {/* Payment Reference Submission */}
                    {needsPayRef ? (
                      <div className="space-y-2 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                          <label htmlFor={`payref-${order.id}`} className="sr-only">
                            {bi(`Referensi pembayaran untuk ${order.orderNumber}`, `Payment reference for ${order.orderNumber}`)}
                          </label>
                          <input
                            id={`payref-${order.id}`}
                            type="text"
                            value={refInputs[order.id] ?? pay.paymentReference ?? ''}
                            onChange={(e) =>
                              setRefInputs((prev) => ({ ...prev, [order.id]: e.target.value }))
                            }
                            placeholder={bi(
                              'Masukkan referensi transfer Bank / QRIS (cth: BCA-99812)',
                              'Enter Bank / QRIS transfer reference (e.g. BCA-99812)'
                            )}
                            className="h-10 flex-1 rounded-[8px] border border-[#DCE8D0] px-3 text-xs text-[#17211B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B]"
                          />
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={busyId === order.id}
                            onClick={() => handleSubmitPaymentRef(order.id)}
                          >
                            <Send className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {pay.paymentReference
                                ? bi('Perbarui Referensi', 'Update Reference')
                                : bi('Kirim Referensi', 'Submit Reference')}
                            </span>
                          </Button>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input
                            type="url"
                            value={proofUrlInputs[order.id] ?? pay.proofImageUrl ?? ''}
                            onChange={(e) =>
                              setProofUrlInputs((prev) => ({ ...prev, [order.id]: e.target.value }))
                            }
                            placeholder={bi('URL foto bukti bayar (opsional)', 'Payment proof image URL (optional)')}
                            className="h-8 rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 text-[11px] text-[#17211B]"
                          />
                          <input
                            type="text"
                            value={proofNoteInputs[order.id] ?? pay.proofNotes ?? ''}
                            onChange={(e) =>
                              setProofNoteInputs((prev) => ({ ...prev, [order.id]: e.target.value }))
                            }
                            placeholder={bi('Catatan pengirim / rekening asal (opsional)', 'Sender note (optional)')}
                            className="h-8 rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 text-[11px] text-[#17211B]"
                          />
                        </div>
                      </div>
                    ) : null}

                    {/* Return Request Box */}
                    {canRequestReturn && returnOpenId === order.id ? (
                      <div className="flex flex-col gap-2 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3 sm:flex-row sm:items-center">
                        <input
                          type="text"
                          value={returnReason}
                          onChange={(e) => setReturnReason(e.target.value)}
                          placeholder={bi(
                            'Alasan pengembalian (cth: segel kemasan rusak saat diterima)...',
                            'Reason for return (e.g. damaged seal upon delivery)...'
                          )}
                          className="h-10 flex-1 rounded-[8px] border border-[#DCE8D0] px-3 text-xs text-[#17211B]"
                        />
                        <div className="flex items-center gap-2">
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={busyId === order.id}
                            onClick={() => handleSubmitReturnRequest(order.id)}
                          >
                            {bi('Kirim Retur', 'Submit Return')}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setReturnOpenId(null)}
                          >
                            {bi('Batal', 'Cancel')}
                          </Button>
                        </div>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setInvoiceOrder(order)}
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{bi('Struk & Invoice', 'Receipt & Invoice')}</span>
                      </Button>

                      {canRequestReturn && returnOpenId !== order.id ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setReturnOpenId(order.id);
                            setReturnReason('');
                          }}
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{bi('Ajukan Retur', 'Request Return')}</span>
                        </Button>
                      ) : null}

                      {canBuyerCancelOrder(order.orderStatus) ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busyId === order.id}
                          onClick={() => handleCancelOrder(order.id)}
                          className="text-[#9F303F] hover:bg-[#FCEEEF]"
                        >
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{bi('Batalkan Pesanan & Lepas Stok', 'Cancel Order & Release Stock')}</span>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      <OrderInvoiceModal
        open={Boolean(invoiceOrder)}
        order={invoiceOrder}
        defaultMode="invoice"
        onClose={() => setInvoiceOrder(null)}
      />
    </div>
  );
}
