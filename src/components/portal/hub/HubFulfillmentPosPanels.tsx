import {
  CheckCircle2,
  ChevronRight,
  Clock,
  QrCode,
  Search,
  Truck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatCurrencyAmount } from '../../../shared/ecosystem';
import {
  classifyHubOrderUnifiedStatus,
  computeHubOrderFulfillmentProgress,
  getHubOrderUnifiedLabel,
  matchesHubOrderDateFilter,
  matchesHubOrderFilter,
  type HubOrderDateRangeFilter,
  type HubOrderUnifiedFilter,
} from '../../../shared/hubMobileDashboard';
import { apiFetch } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { StatusBadge } from '../../ui/StatusBadge';
import { HubProductThumb, HubResponsiveSheet } from './HubUiPrimitives';
export { HubPosCashierView as HubPosPanel } from './HubPosCashierView';
export { HubTransactionsHistoryPanel as HubTransactionsPanel } from './HubTransactionsHistoryPanel';

const ORDER_DATE_FILTER_OPTIONS: Array<{ key: HubOrderDateRangeFilter; label: string }> = [
  { key: 'all', label: 'Semua Tanggal' },
  { key: 'today', label: 'Hari ini' },
  { key: 'week', label: 'Minggu ini' },
  { key: 'month', label: 'Bulan ini' },
];

const ORDER_FILTER_OPTIONS: Array<{ key: HubOrderUnifiedFilter; label: string }> = [
  { key: 'all', label: 'Semua' },
  { key: 'awaiting_payment', label: 'Menunggu Pembayaran' },
  { key: 'awaiting_verification', label: 'Menunggu Verifikasi' },
  { key: 'paid', label: 'Sudah Dibayar' },
  { key: 'processing', label: 'Diproses' },
  { key: 'ready_for_pickup', label: 'Siap Diambil' },
  { key: 'in_delivery', label: 'Dalam Pengiriman' },
  { key: 'completed', label: 'Selesai' },
  { key: 'cancelled_returned', label: 'Dibatalkan / Dikembalikan' },
];

export function HubIncomingOrdersPanel({
  onRefreshDashboard,
  fulfillmentOnly = false,
}: {
  onRefreshDashboard: () => Promise<void>;
  fulfillmentOnly?: boolean;
}) {
  const [orders, setOrders] = useState<any[]>([]);
  const [resellerPos, setResellerPos] = useState<any[]>([]);
  const [hubReturns, setHubReturns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<HubOrderUnifiedFilter>(
    fulfillmentOnly ? 'processing' : 'all'
  );
  const [dateFilter, setDateFilter] = useState<HubOrderDateRangeFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  const [courierDraft, setCourierDraft] = useState<Record<string, string>>({});
  const [resiDraft, setResiDraft] = useState<Record<string, string>>({});
  const [proofNotesDraft, setProofNotesDraft] = useState<Record<string, string>>({});
  const [proofUrlDraft, setProofUrlDraft] = useState<Record<string, string>>({});
  const [rejectOrderId, setRejectOrderId] = useState<string | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState('');
  const [refundOrderId, setRefundOrderId] = useState<string | null>(null);
  const [refundAmountInput, setRefundAmountInput] = useState('');
  const [refundMethodInput, setRefundMethodInput] = useState('bank_transfer');
  const [refundRefInput, setRefundRefInput] = useState('');
  const [refundReasonInput, setRefundReasonInput] = useState('');
  const [returnNoteDraft, setReturnNoteDraft] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [ordRes, retRes] = await Promise.all([
        apiFetch('/api/hub/orders', { credentials: 'same-origin' }),
        apiFetch('/api/hub/returns', { credentials: 'same-origin' }).catch(() => null),
      ]);
      const json = await ordRes.json();
      setOrders(Array.isArray(json.items) ? json.items : []);
      setResellerPos(Array.isArray(json.resellerStockOrders) ? json.resellerStockOrders : []);
      if (retRes && retRes.ok) {
        const retJson = await retRes.json();
        setHubReturns(Array.isArray(retJson.items) ? retJson.items : []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleVerifyPayment = async (orderId: string, decision: 'verify' | 'reject') => {
    setFeedback(null);
    setBusyId(`pay-${orderId}`);
    try {
      const res = await apiFetch(`/api/hub/orders/${encodeURIComponent(orderId)}/verify-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          decision,
          reason: decision === 'reject' ? rejectReasonInput.trim() : undefined,
        }),
      });
      const json = await res.json();
      setFeedback({
        type: res.ok ? 'success' : 'error',
        message: json.message ?? 'Verifikasi pembayaran diproses.',
      });
      if (res.ok) {
        setRejectOrderId(null);
        setRejectReasonInput('');
        await loadData();
        await onRefreshDashboard();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleProcessRefund = async (orderId: string) => {
    setFeedback(null);
    setBusyId(`refund-${orderId}`);
    try {
      const res = await apiFetch(`/api/hub/orders/${encodeURIComponent(orderId)}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          refundAmount: Number(refundAmountInput),
          refundMethod: refundMethodInput,
          refundReference: refundRefInput.trim(),
          refundReason: refundReasonInput.trim(),
        }),
      });
      const json = await res.json();
      setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'Refund diproses.' });
      if (res.ok) {
        setRefundOrderId(null);
        setRefundAmountInput('');
        setRefundRefInput('');
        setRefundReasonInput('');
        await loadData();
        await onRefreshDashboard();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleProcessReturn = async (
    retId: string,
    decision: 'approve_restock' | 'approve_damaged' | 'reject' | 'complete_refund'
  ) => {
    setFeedback(null);
    setBusyId(`ret-${retId}`);
    try {
      const res = await apiFetch(`/api/hub/returns/${encodeURIComponent(retId)}/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          decision,
          inspectionNotes: (returnNoteDraft[retId] ?? '').trim() || undefined,
        }),
      });
      const json = await res.json();
      setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'Retur diproses.' });
      if (res.ok) {
        await loadData();
        await onRefreshDashboard();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleOrderStatus = async (orderId: string, status: string) => {
    setFeedback(null);
    setBusyId(`st-${orderId}`);
    try {
      const res = await apiFetch(`/api/hub/orders/${encodeURIComponent(orderId)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          status,
          courierName: courierDraft[orderId] || undefined,
          trackingNumber: resiDraft[orderId] || undefined,
          deliveryProofNotes: proofNotesDraft[orderId]?.trim() || undefined,
          deliveryProofUrl: proofUrlDraft[orderId]?.trim() || undefined,
        }),
      });
      const json = await res.json();
      setFeedback({
        type: res.ok ? 'success' : 'error',
        message: json.message ?? 'Status diperbarui.',
      });
      if (res.ok) {
        await loadData();
        await onRefreshDashboard();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleResellerPoStatus = async (poId: string, status: string) => {
    setFeedback(null);
    const res = await apiFetch(`/api/hub/reseller-stock-orders/${encodeURIComponent(poId)}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        status,
        courierName: courierDraft[poId] || undefined,
        trackingNumber: resiDraft[poId] || undefined,
      }),
    });
    const json = await res.json();
    setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'PO diperbarui.' });
    if (res.ok) {
      await loadData();
      await onRefreshDashboard();
    }
  };

  const dateMatchedOrders = orders.filter((o) => matchesHubOrderDateFilter(o.createdAt, dateFilter));

  const filteredOrders = dateMatchedOrders.filter((o) => {
    if (!matchesHubOrderFilter(o, statusFilter)) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      String(o.orderNumber ?? '').toLowerCase().includes(q) ||
      String(o.buyerName ?? o.guestName ?? '').toLowerCase().includes(q) ||
      String(o.affiliateCode ?? '').toLowerCase().includes(q)
    );
  });

  const selectedOrder = orders.find((o) => o.id === selectedOrderId) ?? null;

  return (
    <div className="space-y-5">
      {feedback ? (
        <div
          className={`rounded-[12px] border px-4 py-3 text-xs ${
            feedback.type === 'success'
              ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
              : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      <Card padding="lg" className="border-[#E7EBE8]">
        <div className="flex flex-col gap-3 border-b border-[#E7EBE8] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-display text-lg font-bold text-[#171A18]">
              {fulfillmentOnly
                ? 'Fulfillment & Pemenuhan Pesanan Hub'
                : 'Pesanan Masuk, Verifikasi Bayar & Refund'}
            </h3>
            <p className="mt-0.5 text-xs text-[#68716B]">
              Pembayaran pelanggan masuk langsung ke rekening/QRIS Hub. Verifikasi lunas untuk memicu kemas, pickup/kirim, dan komisi affiliate Pusat.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari no. order / pembeli..."
              className="min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] pl-9 pr-3 text-xs"
            />
          </div>
        </div>

        {/* Date Range Filter Chips */}
        <div
          className="mt-3 flex flex-wrap gap-1.5"
          role="group"
          aria-label="Filter rentang waktu pesanan Hub"
        >
          {ORDER_DATE_FILTER_OPTIONS.map((opt) => {
            const active = dateFilter === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setDateFilter(opt.key)}
                className={`inline-flex min-h-[36px] items-center rounded-[10px] border px-3 text-[11px] font-semibold cursor-pointer transition-colors ${
                  active
                    ? 'border-[#174B3D] bg-[#EAF6E5] text-[#174B3D]'
                    : 'border-[#E7EBE8] bg-[#FFFFFF] text-[#68716B] hover:border-[#8FD85B]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* 8 Status Filter Chips */}
        <div
          className="mt-2.5 flex gap-1.5 overflow-x-auto pb-1.5"
          role="tablist"
          aria-label="Filter status pesanan Hub"
        >
          {ORDER_FILTER_OPTIONS.map((opt) => {
            const count =
              opt.key === 'all'
                ? dateMatchedOrders.length
                : dateMatchedOrders.filter((o) => matchesHubOrderFilter(o, opt.key)).length;
            const active = statusFilter === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStatusFilter(opt.key)}
                className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-[12px] border px-3 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                    : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18] hover:border-[#8FD85B]'
                }`}
              >
                <span>{opt.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                    active ? 'bg-[#8FD85B] text-[#174B3D]' : 'bg-[#FFFFFF] text-[#68716B]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {loading ? (
          <p className="mt-4 text-xs text-[#68716B]">Memuat antrean pesanan Hub...</p>
        ) : filteredOrders.length === 0 ? (
          <div className="mt-4 rounded-[14px] border border-dashed border-[#E7EBE8] bg-[#F8FAF8] p-5 text-center text-xs text-[#68716B]">
            <p className="font-semibold text-[#171A18]">
              Tidak ada pesanan untuk filter status ini.
            </p>
            <p className="mt-1">
              Pesanan dari Website maupun POS Hub akan muncul di sini sesuai status pemenuhannya.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3 text-xs">
            {filteredOrders.map((o) => {
              const pay = o.payment;
              const category = classifyHubOrderUnifiedStatus(o);
              const unifiedLabel = getHubOrderUnifiedLabel(category);
              const progress = computeHubOrderFulfillmentProgress(o);
              const items: any[] = Array.isArray(o.items) ? o.items : [];
              const firstItem = items[0];

              return (
                <div
                  key={o.id}
                  className="rounded-[18px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 sm:p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-sm font-bold text-[#171A18]">
                          {o.orderNumber}
                        </span>
                        <span className="rounded-[6px] border border-[#E7EBE8] bg-[#FFFFFF] px-1.5 py-0.5 text-[10px] font-semibold text-[#68716B]">
                          {o.orderChannel}
                        </span>
                        {o.affiliateCode ? (
                          <span className="rounded-[6px] border border-[#B9DBA0] bg-[#EAF6E5] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#174B3D]">
                            AFF: {o.affiliateCode}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs text-[#68716B] truncate">
                        {o.buyerName || o.guestName || 'Member DGOINKS'} · Bayar:{' '}
                        <strong className="text-[#171A18]">
                          {pay?.paymentMethod || '-'} ({pay?.paymentStatus ?? 'unpaid'})
                        </strong>
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#68716B] truncate tabular-nums">
                        {String(o.createdAt ?? '').slice(0, 16).replace('T', ' ')} ·{' '}
                        {o.fulfillmentMethod || (o.orderChannel === 'hub_pickup' ? 'PICKUP' : 'DELIVERY')}
                        {Number(o.discountAmount ?? 0) > 0
                          ? ` · Diskon -${formatCurrencyAmount(o.discountAmount, o.currency ?? 'IDR')}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className="font-display text-sm font-bold tabular-nums text-[#174B3D]">
                        {formatCurrencyAmount(o.totalAmount ?? 0, o.currency ?? 'IDR')}
                      </span>
                      <StatusBadge tone={unifiedLabel.tone} label={unifiedLabel.labelId} />
                    </div>
                  </div>

                  {/* 4-Step Segmented Progress Bar */}
                  {!progress.isCancelled ? (
                    <div className="space-y-1">
                      <div className="grid grid-cols-4 gap-1">
                        {progress.steps.map((stepName, idx) => {
                          const done = idx <= progress.stepIndex;
                          return (
                            <div key={stepName} className="space-y-1">
                              <div
                                className={`h-1.5 rounded-full ${
                                  done ? 'bg-[#174B3D]' : 'bg-[#E7EBE8]'
                                }`}
                              />
                              <p
                                className={`text-[10px] truncate text-center ${
                                  done ? 'font-bold text-[#174B3D]' : 'text-[#68716B]'
                                }`}
                              >
                                {stepName}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  {/* Compact Items Preview + Detail Drawer Trigger */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <HubProductThumb
                        src={firstItem?.productImageUrl}
                        name={firstItem?.productNameSnapshot || 'Produk DGOINKS'}
                        size="xs"
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-[#171A18] truncate">
                          {firstItem?.productNameSnapshot || 'Item Pesanan'}
                          {items.length > 1 ? ` +${items.length - 1} produk lainnya` : ''}
                        </p>
                        <p className="text-[11px] text-[#68716B] tabular-nums">
                          Total {items.reduce((s, x) => s + Number(x.quantity ?? 0), 0)} unit
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedOrderId(o.id)}
                      className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-[10px] bg-[#EAF6E5] px-3 text-xs font-bold text-[#174B3D] hover:bg-[#DDF2C5] cursor-pointer"
                    >
                      <span>Detail & Aksi</span>
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Order Detail & Full Actions Bottom Sheet / Modal */}
      <HubResponsiveSheet
        open={Boolean(selectedOrder)}
        title={selectedOrder ? `Pesanan ${selectedOrder.orderNumber}` : 'Detail Pesanan'}
        subtitle={
          selectedOrder
            ? `${selectedOrder.buyerName || selectedOrder.guestName || 'Member DGOINKS'} · ${selectedOrder.orderChannel}`
            : undefined
        }
        onClose={() => setSelectedOrderId(null)}
      >
        {selectedOrder ? (
          <div className="space-y-4 text-xs">
            {(() => {
              const o = selectedOrder;
              const pay = o.payment;
              const isPaid = pay?.paymentStatus === 'paid';
              const isRefunded = o.refundStatus === 'completed' || pay?.paymentStatus === 'refunded';
              const isCancelledOrReturned =
                o.orderStatus === 'cancelled' || o.orderStatus === 'returned';
              const canVerifyPay = pay && !isPaid && !isRefunded && !isCancelledOrReturned;
              const canRefund = isPaid && !isRefunded;
              const category = classifyHubOrderUnifiedStatus(o);
              const badge = getHubOrderUnifiedLabel(category);

              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5">
                    <div>
                      <p className="text-[11px] text-[#68716B]">Total Pembayaran</p>
                      <p className="font-display text-xl font-bold tabular-nums text-[#174B3D]">
                        {formatCurrencyAmount(o.totalAmount ?? 0, o.currency ?? 'IDR')}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#68716B] tabular-nums">
                        {String(o.createdAt ?? '').slice(0, 16).replace('T', ' ')} ·{' '}
                        {o.fulfillmentLocationLabel || 'DGOINKS Hub'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge tone={badge.tone} label={badge.labelId} />
                      {isRefunded ? (
                        <StatusBadge
                          tone="error"
                          label={`REFUND ${formatCurrencyAmount(o.refundAmount ?? o.totalAmount ?? 0, o.currency ?? 'IDR')}`}
                        />
                      ) : null}
                    </div>
                  </div>

                  {/* Breakdown: Subtotal, Diskon, Ongkir, dan Atribusi Affiliate */}
                  <div className="grid grid-cols-2 gap-2 rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF] p-3 text-[11px] tabular-nums sm:grid-cols-4">
                    <div>
                      <span className="text-[#68716B]">Subtotal Produk</span>
                      <p className="font-bold text-[#171A18]">
                        {formatCurrencyAmount(o.subtotalAmount ?? o.totalAmount ?? 0, o.currency ?? 'IDR')}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#68716B]">Diskon</span>
                      <p className="font-bold text-[#174B3D]">
                        {Number(o.discountAmount ?? 0) > 0
                          ? `-${formatCurrencyAmount(o.discountAmount, o.currency ?? 'IDR')}`
                          : 'Rp 0'}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#68716B]">Ongkir / Metode</span>
                      <p className="font-bold text-[#171A18]">
                        {formatCurrencyAmount(o.shippingCostAmount ?? 0, o.currency ?? 'IDR')} ·{' '}
                        {o.fulfillmentMethod || (o.orderChannel === 'hub_pickup' ? 'PICKUP' : 'DELIVERY')}
                      </p>
                    </div>
                    <div>
                      <span className="text-[#68716B]">Atribusi Affiliate</span>
                      <p className="font-mono font-bold text-[#174B3D]">
                        {o.affiliateCode ? `${o.affiliateCode} (Pusat)` : '-'}
                      </p>
                    </div>
                  </div>

                  {/* Line Items */}
                  <div className="space-y-2">
                    <p className="font-bold text-[#171A18]">Rincian Produk Pesanan</p>
                    <div className="divide-y divide-[#E7EBE8] rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF] px-3">
                      {(o.items ?? []).map((it: any) => (
                        <div key={it.id} className="flex items-center justify-between gap-2.5 py-2.5">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <HubProductThumb
                              src={it.productImageUrl}
                              name={it.productNameSnapshot || 'Produk'}
                              size="xs"
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-[#171A18] truncate">
                                {it.productNameSnapshot}
                                {it.variantNameSnapshot ? ` (${it.variantNameSnapshot})` : ''}
                              </p>
                              <p className="text-[11px] text-[#68716B] tabular-nums">
                                {it.quantity} ×{' '}
                                {formatCurrencyAmount(
                                  Number(it.unitPriceAmount ?? it.unitPrice ?? 0),
                                  o.currency ?? 'IDR'
                                )}
                              </p>
                            </div>
                          </div>
                          <span className="shrink-0 font-mono font-bold text-[#174B3D] tabular-nums">
                            {formatCurrencyAmount(
                              Number(
                                it.lineTotalAmount ??
                                  it.lineTotal ??
                                  Number(it.quantity ?? 0) *
                                    Number(it.unitPriceAmount ?? it.unitPrice ?? 0)
                              ),
                              o.currency ?? 'IDR'
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Buyer Payment Proof & Recipient Metadata */}
                  {pay ? (
                    <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-1.5">
                      <p className="font-bold text-[#171A18]">Bukti & Tujuan Pembayaran Hub</p>
                      <p className="text-[#5A695E]">
                        Metode: <strong className="text-[#171A18]">{pay.paymentMethod}</strong> · Status:{' '}
                        <strong className="text-[#174B3D]">{pay.paymentStatus}</strong>
                      </p>
                      {pay.recipientBankName ? (
                        <p className="text-[#5A695E]">
                          Tujuan Rekening Hub: {pay.recipientBankName} ({pay.recipientAccountNumber || '-'})
                        </p>
                      ) : null}
                      {pay.paymentReference ? (
                        <p className="font-mono text-[#171A18]">Ref Bukti: {pay.paymentReference}</p>
                      ) : null}
                      {pay.proofNotes ? (
                        <p className="text-[#171A18]">Catatan Pembeli: {pay.proofNotes}</p>
                      ) : null}
                      {pay.proofImageUrl ? (
                        <div className="pt-1">
                          <a
                            href={pay.proofImageUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-[36px] items-center rounded-[10px] border border-[#B9DBA0] bg-[#EAF6E5] px-3 font-semibold text-[#174B3D]"
                          >
                            Lihat Foto Bukti Transfer
                          </a>
                        </div>
                      ) : null}
                      {pay.rejectedReason ? (
                        <p className="font-medium text-[#9F303F]">
                          Ditolak Sebelumnya: {pay.rejectedReason}
                        </p>
                      ) : null}
                      {o.stockReservationExpiresAt && !isPaid && !isCancelledOrReturned ? (
                        <p className="text-[#6B4A08]">
                          Batas Reservasi Stok:{' '}
                          <span className="font-mono">
                            {o.stockReservationExpiresAt.slice(0, 16).replace('T', ' ')} UTC
                          </span>
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Verify / Reject Payment Proof Actions */}
                  {canVerifyPay ? (
                    <div className="space-y-2 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-3.5">
                      <p className="font-bold text-[#174B3D]">Konfirmasi Penerimaan Pembayaran Hub</p>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Button
                          type="button"
                          variant="primary"
                          className="w-full sm:w-auto min-h-[44px]"
                          disabled={busyId === `pay-${o.id}`}
                          onClick={() => void handleVerifyPayment(o.id, 'verify')}
                        >
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          <span>Verifikasi Lunas (Hub)</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          className="w-full sm:w-auto min-h-[44px]"
                          onClick={() => {
                            setRejectOrderId(rejectOrderId === o.id ? null : o.id);
                            setRejectReasonInput('');
                          }}
                        >
                          Tolak Bukti
                        </Button>
                      </div>
                      {rejectOrderId === o.id ? (
                        <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                          <input
                            type="text"
                            value={rejectReasonInput}
                            onChange={(e) => setRejectReasonInput(e.target.value)}
                            placeholder="Alasan penolakan (min. 3 karakter)..."
                            className="min-h-[44px] flex-1 rounded-[10px] border border-[#F4CCD1] bg-[#FFFFFF] px-3"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            className="min-h-[44px]"
                            disabled={
                              busyId === `pay-${o.id}` || rejectReasonInput.trim().length < 3
                            }
                            onClick={() => void handleVerifyPayment(o.id, 'reject')}
                          >
                            Kirim Penolakan
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Fulfillment Controls */}
                  {o.orderStatus !== 'completed' && !isCancelledOrReturned ? (
                    <div className="space-y-2.5 rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5">
                      <p className="font-bold text-[#171A18]">Proses Kemas & Pengiriman</p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          placeholder="Nama Kurir (opsional)"
                          value={courierDraft[o.id] ?? ''}
                          onChange={(e) =>
                            setCourierDraft((p) => ({ ...p, [o.id]: e.target.value }))
                          }
                          className="min-h-[44px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                        />
                        <input
                          type="text"
                          placeholder="No. Resi (opsional)"
                          value={resiDraft[o.id] ?? ''}
                          onChange={(e) => setResiDraft((p) => ({ ...p, [o.id]: e.target.value }))}
                          className="min-h-[44px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                        />
                        <input
                          type="text"
                          placeholder="Catatan bukti serah terima (opsional)"
                          value={proofNotesDraft[o.id] ?? ''}
                          onChange={(e) =>
                            setProofNotesDraft((p) => ({ ...p, [o.id]: e.target.value }))
                          }
                          className="min-h-[44px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                        />
                        <input
                          type="url"
                          placeholder="URL foto bukti kirim/terima (opsional)"
                          value={proofUrlDraft[o.id] ?? ''}
                          onChange={(e) =>
                            setProofUrlDraft((p) => ({ ...p, [o.id]: e.target.value }))
                          }
                          className="min-h-[44px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                        />
                      </div>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Button
                          type="button"
                          variant="outline"
                          className="w-full sm:w-auto min-h-[44px]"
                          disabled={busyId === `st-${o.id}`}
                          onClick={() => void handleOrderStatus(o.id, 'packed')}
                        >
                          Dikemas
                        </Button>
                        <Button
                          type="button"
                          variant="primary"
                          className="w-full sm:w-auto min-h-[44px]"
                          disabled={busyId === `st-${o.id}`}
                          onClick={() => void handleOrderStatus(o.id, 'shipped')}
                        >
                          Kirim Sekarang
                        </Button>
                        {o.orderStatus === 'shipped' ? (
                          <Button
                            type="button"
                            variant="primary"
                            className="w-full sm:w-auto min-h-[44px]"
                            disabled={busyId === `st-${o.id}`}
                            onClick={() => void handleOrderStatus(o.id, 'completed')}
                          >
                            Selesai Terkirim
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  {/* Direct Hub Refund Form */}
                  {canRefund ? (
                    <div className="rounded-[14px] border border-[#F4CCD1] bg-[#FCEEEF]/40 p-3.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (refundOrderId === o.id) {
                            setRefundOrderId(null);
                          } else {
                            setRefundOrderId(o.id);
                            setRefundAmountInput(String(o.totalAmount ?? 0));
                            setRefundRefInput('');
                            setRefundReasonInput('');
                          }
                        }}
                        className="min-h-[40px] text-xs font-bold text-[#9F303F] hover:underline cursor-pointer"
                      >
                        {refundOrderId === o.id
                          ? 'Tutup Form Refund Hub'
                          : 'Proses Pengembalian Dana (Refund Hub)'}
                      </button>

                      {refundOrderId === o.id ? (
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          <input
                            type="number"
                            min={1}
                            max={o.totalAmount}
                            value={refundAmountInput}
                            onChange={(e) => setRefundAmountInput(e.target.value)}
                            placeholder="Nominal Refund (IDR)"
                            className="min-h-[44px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 tabular-nums"
                          />
                          <select
                            value={refundMethodInput}
                            onChange={(e) => setRefundMethodInput(e.target.value)}
                            className="min-h-[44px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                          >
                            <option value="bank_transfer">Transfer Bank Hub</option>
                            <option value="cash">Tunai di Hub</option>
                            <option value="qris">QRIS / E-Wallet</option>
                          </select>
                          <input
                            type="text"
                            value={refundRefInput}
                            onChange={(e) => setRefundRefInput(e.target.value)}
                            placeholder="No. Referensi Transfer Refund *"
                            className="min-h-[44px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                          />
                          <input
                            type="text"
                            value={refundReasonInput}
                            onChange={(e) => setRefundReasonInput(e.target.value)}
                            placeholder="Alasan Refund *"
                            className="min-h-[44px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                          />
                          <div className="sm:col-span-2 flex justify-end gap-2 pt-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setRefundOrderId(null)}
                            >
                              Batal
                            </Button>
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              disabled={busyId === `refund-${o.id}`}
                              onClick={() => void handleProcessRefund(o.id)}
                            >
                              Konfirmasi Refund Selesai
                            </Button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Timeline Status History */}
                  {Array.isArray(o.statusHistory) && o.statusHistory.length > 0 ? (
                    <div className="space-y-2 rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF] p-3.5">
                      <p className="font-bold text-[#171A18] flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-[#174B3D]" aria-hidden="true" />
                        <span>Riwayat Perubahan Status</span>
                      </p>
                      <div className="space-y-2">
                        {o.statusHistory.map((h: any) => (
                          <div
                            key={h.id}
                            className="flex flex-wrap items-start justify-between gap-2 border-l-2 border-[#8FD85B] pl-2.5 text-[11px]"
                          >
                            <div>
                              <p className="font-semibold text-[#171A18]">{h.toStatus}</p>
                              {h.notes ? <p className="text-[#68716B]">{h.notes}</p> : null}
                            </div>
                            <span className="font-mono text-[#68716B] tabular-nums">
                              {String(h.createdAt ?? '').slice(0, 16).replace('T', ' ')}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </>
              );
            })()}
          </div>
        ) : null}
      </HubResponsiveSheet>

      {!fulfillmentOnly ? (
        <>
          {/* Hub Returns & Quarantine Card */}
          <Card padding="lg" className="border-[#E7EBE8]">
            <h4 className="font-display text-base font-bold text-[#171A18]">
              Retur Pelanggan & Karantina Barang Rusak
            </h4>
            <p className="mt-0.5 text-xs text-[#68716B]">
              Barang retur kondisi baik dikembalikan ke stok tersedia, sedangkan barang rusak masuk stok karantina.
            </p>
            {hubReturns.length === 0 ? (
              <p className="mt-3 text-xs text-[#68716B]">
                Belum ada pengajuan retur pelanggan pada DGOINKS Hub ini.
              </p>
            ) : (
              <div className="mt-3 space-y-3 text-xs">
                {hubReturns.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold text-[#171A18]">{r.returnNumber}</span> ·{' '}
                        <span className="font-mono text-[#174B3D]">{r.orderNumber}</span>
                      </div>
                      <StatusBadge
                        tone={
                          r.status === 'restocked'
                            ? 'success'
                            : r.status === 'rejected'
                              ? 'error'
                              : 'warning'
                        }
                        label={String(r.status).toUpperCase()}
                      />
                    </div>
                    <p className="text-[#5A695E]">Alasan Pelanggan: {r.reason}</p>
                    {r.inspectionNotes ? (
                      <p className="text-[#174B3D]">Catatan Inspeksi: {r.inspectionNotes}</p>
                    ) : null}
                    {r.status === 'requested' || r.status === 'approved' ? (
                      <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:flex-wrap sm:items-center">
                        <input
                          type="text"
                          value={returnNoteDraft[r.id] ?? ''}
                          onChange={(e) =>
                            setReturnNoteDraft((p) => ({ ...p, [r.id]: e.target.value }))
                          }
                          placeholder="Catatan inspeksi barang retur..."
                          className="min-h-[40px] w-full flex-1 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 sm:min-w-[180px]"
                        />
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          className="min-h-[40px]"
                          disabled={busyId === `ret-${r.id}`}
                          onClick={() => void handleProcessReturn(r.id, 'approve_restock')}
                        >
                          Lolos (Restock Baik)
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="min-h-[40px]"
                          disabled={busyId === `ret-${r.id}`}
                          onClick={() => void handleProcessReturn(r.id, 'approve_damaged')}
                        >
                          Rusak (Karantina)
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="min-h-[40px]"
                          disabled={busyId === `ret-${r.id}`}
                          onClick={() => void handleProcessReturn(r.id, 'reject')}
                        >
                          Tolak Retur
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card padding="lg" className="border-[#E7EBE8]">
            <h4 className="font-display text-base font-bold text-[#171A18]">
              Pesanan Pembelian Stok Reseller (Own Stock ke Hub)
            </h4>
            {resellerPos.length === 0 ? (
              <p className="mt-3 text-xs text-[#68716B]">
                Belum ada PO Own-Stock reseller menuju Hub ini.
              </p>
            ) : (
              <div className="mt-3 space-y-3 text-xs">
                {resellerPos.map((po) => (
                  <div
                    key={po.id}
                    className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#171A18]">{po.poNumber}</span>
                      <div className="flex items-center gap-2">
                        <StatusBadge
                          tone={
                            po.status === 'received'
                              ? 'success'
                              : po.status === 'cancelled'
                                ? 'error'
                                : 'warning'
                          }
                          label={`${po.status} (${po.paymentStatus})`}
                        />
                        <span className="font-bold tabular-nums text-[#174B3D]">
                          {formatCurrencyAmount(po.totalAmount, po.currency)}
                        </span>
                      </div>
                    </div>
                    {po.status !== 'received' && po.status !== 'cancelled' ? (
                      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                        {po.paymentStatus !== 'paid' ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="min-h-[40px]"
                            onClick={() => void handleResellerPoStatus(po.id, 'paid_verified')}
                          >
                            Verifikasi Pembayaran
                          </Button>
                        ) : null}
                        {po.paymentStatus === 'paid' && po.status !== 'dispatched' ? (
                          <>
                            <input
                              type="text"
                              placeholder="Kurir"
                              value={courierDraft[po.id] ?? ''}
                              onChange={(e) =>
                                setCourierDraft((p) => ({ ...p, [po.id]: e.target.value }))
                              }
                              className="min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                            />
                            <input
                              type="text"
                              placeholder="No. Resi"
                              value={resiDraft[po.id] ?? ''}
                              onChange={(e) =>
                                setResiDraft((p) => ({ ...p, [po.id]: e.target.value }))
                              }
                              className="min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                            />
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              className="min-h-[40px]"
                              onClick={() => void handleResellerPoStatus(po.id, 'dispatched')}
                            >
                              Kirim PO ke Reseller
                            </Button>
                          </>
                        ) : null}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="min-h-[40px]"
                          onClick={() => void handleResellerPoStatus(po.id, 'cancelled')}
                        >
                          Batalkan
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}

export function HubDropshipOrdersPanel({
  onRefreshDashboard,
}: {
  onRefreshDashboard: () => Promise<void>;
}) {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [courierDraft, setCourierDraft] = useState<Record<string, string>>({});
  const [resiDraft, setResiDraft] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/hub/dropship-orders', { credentials: 'same-origin' });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', message: json.message ?? 'Layanan Dropship tidak tersedia.' });
      }
      setItems(Array.isArray(json.items) ? json.items : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleTransition = async (orderId: string, nextStatus: string) => {
    setFeedback(null);
    const res = await apiFetch(`/api/hub/dropship-orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        status: nextStatus,
        courierName: courierDraft[orderId] || undefined,
        trackingNumber: resiDraft[orderId] || undefined,
      }),
    });
    const json = await res.json();
    setFeedback({
      type: res.ok ? 'success' : 'error',
      message: json.message ?? 'Status Dropship diperbarui.',
    });
    if (res.ok) {
      await loadData();
      await onRefreshDashboard();
    }
  };

  return (
    <Card padding="lg" className="border-[#E7EBE8]">
      <div className="border-b border-[#E7EBE8] pb-4">
        <h3 className="font-display text-lg font-bold text-[#171A18] flex items-center gap-2">
          <Truck className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
          <span>Pemenuhan Pesanan Dropship Reseller</span>
        </h3>
        <p className="mt-0.5 text-xs text-[#68716B]">
          Hub memproses stok fisik dari gudang Hub atas pesanan reseller. Barang baru dikirim setelah pembayaran terverifikasi PAID.
        </p>
      </div>

      {feedback ? (
        <div
          className={`mt-4 rounded-[12px] border px-4 py-3 text-xs ${
            feedback.type === 'success'
              ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
              : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      {loading ? (
        <p className="mt-4 text-xs text-[#68716B]">Memuat antrean Dropship Hub...</p>
      ) : items.length === 0 ? (
        <p className="mt-4 text-xs text-[#68716B]">
          Belum ada pesanan Dropship yang masuk ke Hub ini.
        </p>
      ) : (
        <div className="mt-4 space-y-3 text-xs">
          {items.map((o) => {
            const ds = o.dropshipStatus || 'NEW_ORDER';
            const paid = o.payment?.paymentStatus === 'paid';
            return (
              <div
                key={o.id}
                className="rounded-[16px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-mono text-sm font-bold text-[#171A18]">
                      {o.orderNumber}
                    </span>
                    <p className="text-[#68716B] truncate">
                      Penerima:{' '}
                      <strong className="text-[#171A18]">
                        {o.shippingSnapshot?.recipientName || o.guestName || '-'}
                      </strong>{' '}
                      · {o.shippingSnapshot?.city || '-'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      tone={paid ? 'success' : 'warning'}
                      label={paid ? 'PAID' : `BAYAR: ${o.payment?.paymentStatus ?? 'unpaid'}`}
                    />
                    <StatusBadge
                      tone={
                        ds === 'DELIVERED' ? 'success' : ds === 'CANCELLED' ? 'error' : 'info'
                      }
                      label={ds}
                    />
                  </div>
                </div>

                <ul className="space-y-1 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] p-2.5">
                  {(o.items ?? []).map((it: any) => (
                    <li key={it.id} className="flex justify-between gap-2">
                      <span className="truncate">
                        {it.productNameSnapshot}
                        {it.variantNameSnapshot ? ` (${it.variantNameSnapshot})` : ''}
                      </span>
                      <span className="shrink-0 font-mono font-bold text-[#174B3D]">
                        {it.quantity} unit
                      </span>
                    </li>
                  ))}
                </ul>

                {!['DELIVERED', 'CANCELLED'].includes(ds) ? (
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                    <input
                      type="text"
                      placeholder="Nama Kurir"
                      value={courierDraft[o.id] ?? ''}
                      onChange={(e) => setCourierDraft((p) => ({ ...p, [o.id]: e.target.value }))}
                      className="min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                    />
                    <input
                      type="text"
                      placeholder="No. Resi"
                      value={resiDraft[o.id] ?? ''}
                      onChange={(e) => setResiDraft((p) => ({ ...p, [o.id]: e.target.value }))}
                      className="min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                    />
                    {['NEW_ORDER', 'RESERVED'].includes(ds) ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-[40px]"
                        onClick={() => void handleTransition(o.id, 'PROCESSING')}
                      >
                        Proses
                      </Button>
                    ) : null}
                    {ds === 'PROCESSING' ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-[40px]"
                        onClick={() => void handleTransition(o.id, 'PACKING')}
                      >
                        Kemas
                      </Button>
                    ) : null}
                    {ds === 'PACKING' ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-[40px]"
                        onClick={() => void handleTransition(o.id, 'READY_TO_SHIP')}
                      >
                        Siap Kirim
                      </Button>
                    ) : null}
                    {['READY_TO_SHIP', 'PACKING', 'PROCESSING'].includes(ds) ? (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        className="min-h-[40px]"
                        onClick={() => void handleTransition(o.id, 'SHIPPED')}
                      >
                        Kirim (SHIPPED)
                      </Button>
                    ) : null}
                    {ds === 'SHIPPED' ? (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        className="min-h-[40px]"
                        onClick={() => void handleTransition(o.id, 'DELIVERED')}
                      >
                        Selesai Terkirim
                      </Button>
                    ) : null}
                    {!['SHIPPED', 'DELIVERED'].includes(ds) ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-[40px]"
                        onClick={() => void handleTransition(o.id, 'CANCELLED')}
                      >
                        Batalkan
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

export function HubPickupPointPanel({
  onRefreshDashboard,
}: {
  onRefreshDashboard: () => Promise<void>;
}) {
  const [items, setItems] = useState<any[]>([]);
  const [pickupCodeInput, setPickupCodeInput] = useState('');
  const [verifyNote, setVerifyNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/hub/pickups', { credentials: 'same-origin' });
      const json = await res.json();
      setItems(Array.isArray(json.items) ? json.items : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleMarkReady = async (orderId: string) => {
    setFeedback(null);
    const res = await apiFetch(`/api/hub/pickups/${encodeURIComponent(orderId)}/ready`, {
      method: 'POST',
      credentials: 'same-origin',
    });
    const json = await res.json();
    setFeedback({
      type: res.ok ? 'success' : 'error',
      message: json.message ?? 'Pickup diperbarui.',
    });
    if (res.ok) {
      await loadData();
      await onRefreshDashboard();
    }
  };

  const handleVerifyComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await apiFetch('/api/hub/pickups/verify-complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        pickupCode: pickupCodeInput,
        recipientVerificationNote: verifyNote || undefined,
      }),
    });
    const json = await res.json();
    setFeedback({
      type: res.ok ? 'success' : 'error',
      message: json.message ?? 'Serah terima dicatat.',
    });
    if (res.ok) {
      setPickupCodeInput('');
      setVerifyNote('');
      await loadData();
      await onRefreshDashboard();
    }
  };

  return (
    <div className="space-y-5">
      {feedback ? (
        <div
          className={`rounded-[12px] border px-4 py-3 text-xs ${
            feedback.type === 'success'
              ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
              : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      <Card padding="lg" className="border-[#E7EBE8]">
        <h3 className="font-display text-lg font-bold text-[#171A18] flex items-center gap-2">
          <QrCode className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
          <span>Verifikasi Kode Pickup Point (PKP)</span>
        </h3>
        <p className="mt-0.5 text-xs text-[#68716B]">
          Verifikasi kode unik / QR pelanggan saat serah terima barang di DGOINKS Hub.
        </p>

        <form onSubmit={handleVerifyComplete} className="mt-4 grid gap-3 sm:grid-cols-3 text-xs">
          <div>
            <label htmlFor="hub-pickup-code-input" className="block font-semibold text-[#171A18]">
              Kode Pickup (PKP-XXXXXXXX) *
            </label>
            <input
              id="hub-pickup-code-input"
              type="text"
              required
              value={pickupCodeInput}
              onChange={(e) => setPickupCodeInput(e.target.value.toUpperCase())}
              placeholder="PKP-..."
              className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono font-bold uppercase"
            />
          </div>
          <div>
            <label htmlFor="hub-pickup-note" className="block font-semibold text-[#171A18]">
              Catatan Verifikasi Penerima
            </label>
            <input
              id="hub-pickup-note"
              type="text"
              value={verifyNote}
              onChange={(e) => setVerifyNote(e.target.value)}
              placeholder="Diambil langsung pemesan"
              className="mt-1 min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
            />
          </div>
          <div className="flex items-end">
            <Button type="submit" variant="primary" className="w-full min-h-[44px]">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>Verifikasi & Selesaikan</span>
            </Button>
          </div>
        </form>
      </Card>

      <Card padding="lg" className="border-[#E7EBE8]">
        <h4 className="font-display text-base font-bold text-[#171A18]">
          Daftar Pesanan Pickup Point
        </h4>
        {loading ? (
          <p className="mt-3 text-xs text-[#68716B]">Memuat daftar pesanan pickup...</p>
        ) : items.length === 0 ? (
          <p className="mt-3 text-xs text-[#68716B]">Belum ada pesanan Ambil di Hub.</p>
        ) : (
          <div className="mt-4 space-y-3 text-xs">
            {items.map((item) => (
              <div
                key={item.orderId}
                className="flex flex-col gap-3 rounded-[16px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[#171A18]">{item.orderNumber}</span>
                    <StatusBadge
                      tone={
                        item.pickup?.status === 'PICKED_UP'
                          ? 'success'
                          : item.pickup?.status === 'READY_FOR_PICKUP'
                            ? 'info'
                            : 'warning'
                      }
                      label={item.pickup?.status ?? 'ALLOCATED'}
                    />
                  </div>
                  <p className="text-[#68716B] truncate">
                    Pemesan: <strong className="text-[#171A18]">{item.buyerName}</strong> ({item.buyerPhone}) ·{' '}
                    <span className="tabular-nums font-semibold text-[#174B3D]">
                      {formatCurrencyAmount(item.totalAmount, item.currency)}
                    </span>
                  </p>
                  {item.pickup?.pickupCode ? (
                    <p className="font-mono font-bold text-[#174B3D]">
                      Kode Pickup: {item.pickup.pickupCode}
                    </p>
                  ) : null}
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {item.pickup?.qrSvg ? (
                    <div
                      className="h-20 w-20 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] p-1 [&>svg]:h-full [&>svg]:w-full"
                      dangerouslySetInnerHTML={{ __html: item.pickup.qrSvg }}
                    />
                  ) : null}
                  {item.pickup?.status !== 'READY_FOR_PICKUP' &&
                  item.pickup?.status !== 'PICKED_UP' ? (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      className="min-h-[44px]"
                      onClick={() => void handleMarkReady(item.orderId)}
                    >
                      Siap Diambil
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}


export function HubDeliveryOrdersPanel({
  deliveryEnabled,
  dropshipEnabled,
  onRefreshDashboard,
}: {
  deliveryEnabled: boolean;
  dropshipEnabled: boolean;
  onRefreshDashboard: () => Promise<void>;
}) {
  const [shippingOrders, setShippingOrders] = useState<any[]>([]);
  const [dropshipOrders, setDropshipOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [courierDraft, setCourierDraft] = useState<Record<string, string>>({});
  const [resiDraft, setResiDraft] = useState<Record<string, string>>({});
  const [proofNotesDraft, setProofNotesDraft] = useState<Record<string, string>>({});
  const [proofUrlDraft, setProofUrlDraft] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [shipRes, dsRes] = await Promise.all([
        apiFetch('/api/hub/shipping', { credentials: 'same-origin' }),
        dropshipEnabled
          ? apiFetch('/api/hub/dropship-orders', { credentials: 'same-origin' })
          : Promise.resolve(null),
      ]);
      const shipJson = await shipRes.json();
      setShippingOrders(Array.isArray(shipJson.items) ? shipJson.items : []);
      if (dsRes) {
        const dsJson = await dsRes.json();
        setDropshipOrders(Array.isArray(dsJson.items) ? dsJson.items : []);
      } else {
        setDropshipOrders([]);
      }
    } finally {
      setLoading(false);
    }
  }, [dropshipEnabled]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleOrderStatus = async (orderId: string, status: string) => {
    setFeedback(null);
    const res = await apiFetch(`/api/hub/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        status,
        courierName: courierDraft[orderId] || undefined,
        trackingNumber: resiDraft[orderId] || undefined,
        deliveryProofNotes: proofNotesDraft[orderId]?.trim() || undefined,
        deliveryProofUrl: proofUrlDraft[orderId]?.trim() || undefined,
      }),
    });
    const json = await res.json();
    setFeedback({
      type: res.ok ? 'success' : 'error',
      message: json.message ?? 'Pengiriman Hub diperbarui.',
    });
    if (res.ok) {
      await loadData();
      await onRefreshDashboard();
    }
  };

  const handleDropshipStatus = async (orderId: string, status: string) => {
    setFeedback(null);
    const res = await apiFetch(`/api/hub/dropship-orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        status,
        courierName: courierDraft[orderId] || undefined,
        trackingNumber: resiDraft[orderId] || undefined,
        deliveryProofNotes: proofNotesDraft[orderId]?.trim() || undefined,
        deliveryProofUrl: proofUrlDraft[orderId]?.trim() || undefined,
      }),
    });
    const json = await res.json();
    setFeedback({
      type: res.ok ? 'success' : 'error',
      message: json.message ?? 'Status Dropship diperbarui.',
    });
    if (res.ok) {
      await loadData();
      await onRefreshDashboard();
    }
  };

  const dsIds = new Set(dropshipOrders.map((d) => d.id));
  const directDeliveries = shippingOrders.filter((s) => !dsIds.has(s.orderId) && !s.isDropship);

  return (
    <div className="space-y-5">
      {feedback ? (
        <div
          className={`rounded-[12px] border px-4 py-3 text-xs ${
            feedback.type === 'success'
              ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
              : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      <Card padding="lg" className="border-[#E7EBE8]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7EBE8] pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-[#171A18] flex items-center gap-2">
              <Truck className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
              <span>Manajemen Pengiriman & Resi Hub</span>
            </h3>
            <p className="mt-0.5 text-xs text-[#68716B]">
              Pengemasan, input kurir/nomor resi, dan penyelesaian pengantaran pesanan Guest & Member.
            </p>
          </div>
          <StatusBadge
            tone={deliveryEnabled ? 'success' : 'warning'}
            label={deliveryEnabled ? 'Layanan Delivery Aktif' : 'Delivery Dinonaktifkan Admin'}
          />
        </div>

        {loading ? (
          <p className="mt-4 text-xs text-[#68716B]">Memuat antrean pengiriman Hub...</p>
        ) : directDeliveries.length === 0 ? (
          <p className="mt-4 text-xs text-[#68716B]">
            Belum ada pesanan pengiriman reguler pada Hub ini.
          </p>
        ) : (
          <div className="mt-4 space-y-3 text-xs">
            {directDeliveries.map((s) => {
              const latestFul = s.fulfillments?.[0];
              return (
                <div
                  key={s.orderId}
                  className="rounded-[16px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-[#171A18]">{s.orderNumber}</span>
                      <p className="text-[#68716B] truncate">Penerima: {s.recipientName || '-'}</p>
                    </div>
                    <StatusBadge
                      tone={
                        s.orderStatus === 'completed'
                          ? 'success'
                          : s.orderStatus === 'cancelled'
                            ? 'error'
                            : 'info'
                      }
                      label={`${s.orderStatus}${latestFul?.trackingNumber ? ` · ${latestFul.courierName || 'Kurir'} ${latestFul.trackingNumber}` : ''}`}
                    />
                  </div>
                  {latestFul?.notes ? (
                    <p className="text-[11px] text-[#174B3D]">Catatan/Bukti: {latestFul.notes}</p>
                  ) : null}
                  {s.orderStatus !== 'completed' && s.orderStatus !== 'cancelled' ? (
                    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                      <input
                        type="text"
                        placeholder="Nama Kurir"
                        value={courierDraft[s.orderId] ?? latestFul?.courierName ?? ''}
                        onChange={(e) =>
                          setCourierDraft((p) => ({ ...p, [s.orderId]: e.target.value }))
                        }
                        className="min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                      />
                      <input
                        type="text"
                        placeholder="No. Resi"
                        value={resiDraft[s.orderId] ?? latestFul?.trackingNumber ?? ''}
                        onChange={(e) =>
                          setResiDraft((p) => ({ ...p, [s.orderId]: e.target.value }))
                        }
                        className="min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                      />
                      <input
                        type="text"
                        placeholder="Catatan bukti serah terima"
                        value={proofNotesDraft[s.orderId] ?? ''}
                        onChange={(e) =>
                          setProofNotesDraft((p) => ({ ...p, [s.orderId]: e.target.value }))
                        }
                        className="min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                      />
                      <input
                        type="url"
                        placeholder="URL bukti kirim (opsional)"
                        value={proofUrlDraft[s.orderId] ?? ''}
                        onChange={(e) =>
                          setProofUrlDraft((p) => ({ ...p, [s.orderId]: e.target.value }))
                        }
                        className="min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-[40px]"
                        onClick={() => void handleOrderStatus(s.orderId, 'packed')}
                      >
                        Kemas
                      </Button>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        className="min-h-[40px]"
                        onClick={() => void handleOrderStatus(s.orderId, 'shipped')}
                      >
                        Kirim
                      </Button>
                      {s.orderStatus === 'shipped' ? (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          className="min-h-[40px]"
                          onClick={() => void handleOrderStatus(s.orderId, 'completed')}
                        >
                          Selesai Terkirim
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {dropshipEnabled && dropshipOrders.length > 0 ? (
        <Card padding="lg" className="border-[#E7EBE8]">
          <h4 className="font-display text-base font-bold text-[#171A18]">
            Pesanan Dropship Reseller
          </h4>
          <div className="mt-4 space-y-3 text-xs">
            {dropshipOrders.map((o) => {
              const ds = o.dropshipStatus || 'NEW_ORDER';
              const paid = o.payment?.paymentStatus === 'paid';
              return (
                <div
                  key={o.id}
                  className="rounded-[16px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-[#171A18]">{o.orderNumber}</span>
                      <p className="text-[#68716B] truncate">
                        Penerima: {o.shippingSnapshot?.recipientName || o.guestName || '-'} (
                        {o.shippingSnapshot?.city || '-'})
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <StatusBadge
                        tone={paid ? 'success' : 'warning'}
                        label={paid ? 'PAID' : `BAYAR: ${o.payment?.paymentStatus ?? 'unpaid'}`}
                      />
                      <StatusBadge
                        tone={
                          ds === 'DELIVERED' ? 'success' : ds === 'CANCELLED' ? 'error' : 'info'
                        }
                        label={ds}
                      />
                    </div>
                  </div>
                  {!['DELIVERED', 'CANCELLED'].includes(ds) ? (
                    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                      <input
                        type="text"
                        placeholder="Kurir"
                        value={courierDraft[o.id] ?? ''}
                        onChange={(e) => setCourierDraft((p) => ({ ...p, [o.id]: e.target.value }))}
                        className="min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                      />
                      <input
                        type="text"
                        placeholder="No. Resi"
                        value={resiDraft[o.id] ?? ''}
                        onChange={(e) => setResiDraft((p) => ({ ...p, [o.id]: e.target.value }))}
                        className="min-h-[40px] rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                      />
                      {['NEW_ORDER', 'RESERVED'].includes(ds) ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="min-h-[40px]"
                          onClick={() => void handleDropshipStatus(o.id, 'PROCESSING')}
                        >
                          Proses
                        </Button>
                      ) : null}
                      {['READY_TO_SHIP', 'PACKING', 'PROCESSING'].includes(ds) ? (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          className="min-h-[40px]"
                          onClick={() => void handleDropshipStatus(o.id, 'SHIPPED')}
                        >
                          Kirim (SHIPPED)
                        </Button>
                      ) : null}
                      {ds === 'SHIPPED' ? (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          className="min-h-[40px]"
                          onClick={() => void handleDropshipStatus(o.id, 'DELIVERED')}
                        >
                          Selesai Terkirim
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}
    </div>
  );
}

export function HubShippingPanel() {
  return (
    <HubDeliveryOrdersPanel
      deliveryEnabled={true}
      dropshipEnabled={true}
      onRefreshDashboard={async () => {}}
    />
  );
}
