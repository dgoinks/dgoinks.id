import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  FileText,
  Package,
  RotateCcw,
  Search,
  ShoppingCart,
  Truck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatOrderStatusLabel,
  formatPaymentMethodLabel,
  formatPaymentStatusLabel,
  getAllowedNextOrderStatuses,
  orderStatusTone,
  paymentStatusTone,
  type FulfillmentRecord,
  type OrderRecord,
  type OrderStatus,
} from '../../shared/commerce';
import { formatCurrencyAmount } from '../../shared/ecosystem';
import {
  formatFulfillmentStatusLabel,
  formatPriceTierLabel,
  formatReturnStatusLabel,
  type ReturnStatus,
} from '../../shared/operations';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { OrderInvoiceModal } from '../commerce/OrderInvoiceSection';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { TextField } from '../ui/FormFields';
import { formatFulfillmentSourceLabel } from '../../shared/resellerHybrid';
import { EmptyState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';
import { ResellerStockOrdersQueuePanel } from './ResellerStockOrdersQueuePanel';

interface ReturnRow {
  id: string;
  returnNumber: string;
  orderId: string;
  orderNumber: string;
  warehouseId: string;
  status: ReturnStatus;
  reason: string;
  inspectionNotes: string | null;
  refundPrepStatus: string;
  createdAt: string;
  items: {
    id: string;
    productId: string;
    quantityRequested: number;
    quantityApprovedRestock: number;
    quantityDamaged: number;
    conditionStatus: string;
  }[];
}

interface OrderCounts {
  total: number;
  pending: number;
  processing: number;
  completed: number;
  cancelled: number;
}

interface OrderOperationsPanelProps {
  canManageOrders: boolean;
  canVerifyPayments: boolean;
  canManageFulfillment: boolean;
  canManageReturns: boolean;
  onPublicDataChanged: () => Promise<void>;
}

const FULFILLMENT_FLOW: Record<string, string[]> = {
  pending: ['picking', 'packing', 'ready_to_ship'],
  picking: ['packing', 'ready_to_ship'],
  packing: ['ready_to_ship', 'shipped'],
  ready_to_ship: ['shipped', 'delivered'],
  shipped: ['delivered'],
  delivered: [],
};

export function OrderOperationsPanel({
  canManageOrders,
  canVerifyPayments,
  canManageFulfillment,
  canManageReturns,
  onPublicDataChanged,
}: OrderOperationsPanelProps) {
  const { language, bi } = useLocalizedCopy();
  const [section, setSection] = useState<'orders' | 'returns' | 'reseller_pos'>('orders');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [invoiceOrder, setInvoiceOrder] = useState<OrderRecord | null>(null);
  const [counts, setCounts] = useState<OrderCounts>({
    total: 0,
    pending: 0,
    processing: 0,
    completed: 0,
    cancelled: 0,
  });
  const [returnsList, setReturnsList] = useState<ReturnRow[]>([]);

  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQ, setSearchQ] = useState('');

  // Inspector Drawer/Modal
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [courierName, setCourierName] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [fulfillmentNotes, setFulfillmentNotes] = useState('');
  const [inspectionNotes, setInspectionNotes] = useState<Record<string, string>>({});

  const loadOrdersAndReturns = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (searchQ.trim()) qs.set('q', searchQ.trim());

      const [ordRes, retRes] = await Promise.all([
        apiFetch(`/api/operations/orders?${qs.toString()}`, { credentials: 'same-origin' }),
        apiFetch('/api/operations/returns', { credentials: 'same-origin' }),
      ]);
      const [ordData, retData] = await Promise.all([ordRes.json(), retRes.json()]);
      setOrders(Array.isArray(ordData.items) ? ordData.items : []);
      if (ordData.counts) setCounts(ordData.counts);
      setReturnsList(Array.isArray(retData.items) ? retData.items : []);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, searchQ]);

  useEffect(() => {
    loadOrdersAndReturns();
  }, [loadOrdersAndReturns]);

  const activeOrder = orders.find((o) => o.id === selectedOrderId) ?? null;

  const handleStatusUpdate = async (
    orderId: string,
    payload: { orderStatus?: OrderStatus; paymentStatus?: string; reason?: string }
  ) => {
    setFeedback(null);
    const res = await apiFetch(`/api/operations/orders/${orderId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message ?? bi('Pesanan diperbarui.', 'Order updated.') });
    if (res.ok) {
      await loadOrdersAndReturns();
      await onPublicDataChanged();
    }
  };

  const handleCreateFulfillment = async (e: React.FormEvent, order: OrderRecord) => {
    e.preventDefault();
    setFeedback(null);
    const res = await apiFetch(`/api/operations/orders/${order.id}/fulfillments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        warehouseId: order.warehouseId ?? 'wh-main-central',
        courierName,
        trackingNumber,
        status: trackingNumber.trim() ? 'shipped' : 'picking',
        notes: fulfillmentNotes,
      }),
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message ?? bi('Pemenuhan pesanan dicatat.', 'Fulfillment recorded.') });
    if (res.ok) {
      setCourierName('');
      setTrackingNumber('');
      setFulfillmentNotes('');
      await loadOrdersAndReturns();
      await onPublicDataChanged();
    }
  };

  const handleAdvanceFulfillment = async (ful: FulfillmentRecord, nextStatus: string) => {
    setFeedback(null);
    const res = await apiFetch(`/api/operations/fulfillments/${ful.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ status: nextStatus }),
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message ?? bi('Status pengiriman diperbarui.', 'Updated fulfillment.') });
    if (res.ok) {
      await loadOrdersAndReturns();
      await onPublicDataChanged();
    }
  };

  const handleInspectReturn = async (retId: string, status: ReturnStatus) => {
    setFeedback(null);
    const res = await apiFetch(`/api/operations/returns/${retId}/inspect`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        status,
        inspectionNotes: inspectionNotes[retId] ?? '',
      }),
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message ?? bi('Status retur diperbarui.', 'Return updated.') });
    if (res.ok) {
      await loadOrdersAndReturns();
      await onPublicDataChanged();
    }
  };

  return (
    <div className="space-y-6">
      {feedback ? (
        <div
          role="status"
          className={`rounded-[12px] border px-4 py-3 text-xs font-medium ${
            feedback.tone === 'ok'
              ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#28643B]'
              : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {/* Top 4 Order KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card padding="sm">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-[#5A695E]">{bi('Total Pesanan', 'Total Orders')}</p>
            <ShoppingCart className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[#17211B]">
            {counts.total}
          </p>
          <p className="mt-0.5 text-[11px] text-[#5A695E]">{bi('Tercatat di sistem', 'Recorded in database')}</p>
        </Card>
        <Card padding="sm">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-[#5A695E]">{bi('Menunggu Pembayaran', 'Pending / Payment')}</p>
            <Clock className="h-4 w-4 text-[#8F5810]" aria-hidden="true" />
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[#8F5810]">
            {counts.pending}
          </p>
          <p className="mt-0.5 text-[11px] text-[#5A695E]">{bi('Perlu bayar / verifikasi', 'Awaiting payment / verify')}</p>
        </Card>
        <Card padding="sm">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-[#5A695E]">{bi('Diproses & Dikirim', 'Processing & Shipped')}</p>
            <Truck className="h-4 w-4 text-[#2D5AB8]" aria-hidden="true" />
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[#2D5AB8]">
            {counts.processing}
          </p>
          <p className="mt-0.5 text-[11px] text-[#5A695E]">{bi('Antrean pemenuhan aktif', 'Active fulfillment queue')}</p>
        </Card>
        <Card padding="sm">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-medium text-[#5A695E]">{bi('Selesai', 'Completed')}</p>
            <CheckCircle2 className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[#28643B]">
            {counts.completed}
          </p>
          <p className="mt-0.5 text-[11px] text-[#5A695E]">
            {counts.cancelled} {bi('dibatalkan / retur', 'cancelled / returned')}
          </p>
        </Card>
      </div>

      {/* Mode Switch: Orders vs Returns Inspection */}
      <Card padding="sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex max-w-full overflow-x-auto rounded-[10px] bg-[#F1F3F2] p-1 text-xs">
            <button
              type="button"
              onClick={() => setSection('orders')}
              className={`whitespace-nowrap rounded-[8px] px-3 py-1.5 font-semibold cursor-pointer ${
                section === 'orders'
                  ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                  : 'text-[#5A695E]'
              }`}
            >
              {bi('Pesanan Pelanggan & Mitra', 'Customer & Partner Orders')} ({counts.total})
            </button>
            <button
              type="button"
              onClick={() => setSection('returns')}
              className={`whitespace-nowrap inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 font-semibold cursor-pointer ${
                section === 'returns'
                  ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                  : 'text-[#5A695E]'
              }`}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{bi('Retur & Pemeriksaan', 'Returns & Inspection')} ({returnsList.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSection('reseller_pos')}
              className={`whitespace-nowrap inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 font-semibold cursor-pointer ${
                section === 'reseller_pos'
                  ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                  : 'text-[#5A695E]'
              }`}
            >
              <Package className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{bi('PO Stok Reseller', 'Reseller Stock POs')}</span>
            </button>
          </div>
        </div>
      </Card>

      {loading ? <LoadingState rows={4} /> : null}

      {/* Orders Table Card */}
      {!loading && section === 'orders' ? (
        <Card padding="lg">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="inline-flex max-w-full overflow-x-auto rounded-[10px] bg-[#F1F3F2] p-1 text-xs">
              {(
                [
                  ['all', bi('Semua Pesanan', 'All Orders')],
                  ['pending', bi('Menunggu', 'Pending')],
                  ['processing', bi('Diproses', 'Processing')],
                  ['shipped', bi('Dikirim', 'Shipped')],
                  ['completed', bi('Selesai', 'Completed')],
                  ['cancelled', bi('Dibatalkan / Retur', 'Cancelled / Returns')],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`whitespace-nowrap rounded-[8px] px-3 py-1.5 font-semibold cursor-pointer ${
                    statusFilter === key
                      ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                      : 'text-[#5A695E] hover:text-[#17211B]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative w-full lg:w-72">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7F8D82]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder={bi('Cari no. pesanan, pembeli, HP, SKU...', 'Search order #, buyer, phone, SKU...')}
                className="h-9 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] pl-8 pr-3 text-xs text-[#17211B]"
              />
            </div>
          </div>

          <div className="mt-4">
            {orders.length === 0 ? (
              <EmptyState
                title={bi('Pesanan Tidak Ditemukan', 'No Orders Found')}
                description={bi(
                  'Pesanan dari Pelanggan Tamu, Member, dan Mitra muncul di sini secara real-time.',
                  'Orders submitted by Guest Customers, Members, and Partners appear here in real time.'
                )}
              />
            ) : (
              <div className="overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAFFF4] text-[#5A695E]">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">{bi('No. Pesanan', 'Order #')}</th>
                      <th className="px-4 py-2.5 font-semibold">{bi('Pembeli & Lokasi', 'Buyer & Channel')}</th>
                      <th className="px-4 py-2.5 font-semibold">{bi('Tanggal', 'Date')}</th>
                      <th className="px-4 py-2.5 font-semibold text-right">{bi('Total', 'Total')}</th>
                      <th className="px-4 py-2.5 font-semibold">{bi('Pembayaran', 'Payment')}</th>
                      <th className="px-4 py-2.5 font-semibold">{bi('Status Pesanan', 'Order Status')}</th>
                      <th className="px-4 py-2.5 font-semibold text-right">{bi('Kelola', 'Inspect')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE8D0]">
                    {orders.map((ord) => (
                      <tr key={ord.id} className="hover:bg-[#FAFFF4]/60">
                        <td className="px-4 py-3 font-mono font-bold text-[#17211B]">
                          {ord.orderNumber}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#17211B]">
                            {ord.buyerName ?? ord.guestName ?? bi('Pelanggan Tamu', 'Guest Customer')}
                            {!ord.buyerUserId ? (
                              <span className="ml-1.5 rounded bg-[#F1F3F2] px-1.5 py-0.5 text-[10px] font-medium text-[#5A695E]">
                                {bi('Tamu', 'Guest')}
                              </span>
                            ) : null}
                          </p>
                          <p className="text-[11px] text-[#5A695E]">
                            {ord.fulfillmentLocationLabel}
                          </p>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap tabular-nums text-[#5A695E]">
                          {ord.createdAt.slice(0, 10)}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-[#28643B]">
                          {formatCurrencyAmount(ord.totalAmount, ord.currency)}
                        </td>
                        <td className="px-4 py-3">
                          {ord.payment ? (
                            <StatusBadge
                              tone={paymentStatusTone(ord.payment.paymentStatus)}
                              label={formatPaymentStatusLabel(ord.payment.paymentStatus, language)}
                            />
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge
                            tone={orderStatusTone(ord.orderStatus)}
                            label={formatOrderStatusLabel(ord.orderStatus, language)}
                          />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setSelectedOrderId(ord.id)}
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{bi('Kelola', 'Manage')}</span>
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Card>
      ) : null}

      {/* Returns & Inspection Panel */}
      {!loading && section === 'returns' ? (
        <Card padding="lg">
          <h2 className="font-display text-lg font-bold text-[#17211B]">
            {bi('Antrean Retur & Pemeriksaan Gudang', 'Returns & Warehouse Inspection Queue')}
          </h2>
          <p className="text-xs text-[#5A695E]">
            {bi(
              'Barang retur tidak pernah langsung masuk stok kembali atau direfund sebelum pemeriksaan fisik gudang mengonfirmasi kondisinya.',
              'Returned items are never automatically restocked or refunded until warehouse inspection confirms condition.'
            )}
          </p>

          <div className="mt-4">
            {returnsList.length === 0 ? (
              <EmptyState
                title={bi('Belum Ada Permintaan Retur', 'No Return Requests Recorded')}
                description={bi(
                  'Pengajuan retur dari pelanggan dan mitra untuk pesanan terkirim atau selesai muncul di sini untuk diperiksa.',
                  'Customer and partner return requests for shipped or completed orders appear here for warehouse inspection.'
                )}
              />
            ) : (
              <div className="space-y-4">
                {returnsList.map((ret) => (
                  <div
                    key={ret.id}
                    className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-mono text-sm font-bold text-[#17211B]">
                          {ret.returnNumber} · {bi('Pesanan', 'Order')} {ret.orderNumber}
                        </p>
                        <p className="text-xs text-[#5A695E]">
                          {bi('Alasan:', 'Reason:')} {ret.reason}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge
                          tone={
                            ret.status === 'approved_restock' || ret.status === 'completed'
                              ? 'success'
                              : ret.status === 'rejected' || ret.status === 'approved_damaged'
                                ? 'error'
                                : 'warning'
                          }
                          label={formatReturnStatusLabel(ret.status, language)}
                        />
                        <span className="text-[11px] font-medium text-[#5A695E]">
                          {bi('Persiapan Refund:', 'Refund Prep:')} {ret.refundPrepStatus}
                        </span>
                      </div>
                    </div>

                    {canManageReturns &&
                    (ret.status === 'requested' || ret.status === 'under_inspection') ? (
                      <div className="space-y-2 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3">
                        <input
                          type="text"
                          value={inspectionNotes[ret.id] ?? ret.inspectionNotes ?? ''}
                          onChange={(e) =>
                            setInspectionNotes((p) => ({ ...p, [ret.id]: e.target.value }))
                          }
                          placeholder={bi('Masukkan catatan hasil pemeriksaan gudang...', 'Enter warehouse inspection notes...')}
                          className="h-9 w-full rounded-[8px] border border-[#DCE8D0] px-3 text-xs"
                        />
                        <div className="flex flex-wrap justify-end gap-2">
                          {ret.status === 'requested' ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleInspectReturn(ret.id, 'under_inspection')}
                            >
                              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{bi('Mulai Pemeriksaan', 'Start Inspection')}</span>
                            </Button>
                          ) : null}
                          {ret.status === 'under_inspection' ? (
                            <>
                              <Button
                                variant="primary"
                                size="sm"
                                onClick={() => handleInspectReturn(ret.id, 'approved_restock')}
                              >
                                {bi('Setujui & Kembalikan ke Stok', 'Approve & Restock Stock')}
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleInspectReturn(ret.id, 'approved_damaged')}
                              >
                                {bi('Tandai Rusak (Tidak Masuk Stok)', 'Mark Damaged (No Restock)')}
                              </Button>
                            </>
                          ) : null}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleInspectReturn(ret.id, 'rejected')}
                            className="text-[#9F303F]"
                          >
                            {bi('Tolak', 'Reject')}
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      ) : null}

      {!loading && section === 'reseller_pos' ? (
        <ResellerStockOrdersQueuePanel onPublicDataChanged={onPublicDataChanged} />
      ) : null}

      {/* Modal: Order Operations & Fulfillment Inspector */}
      {activeOrder ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#17211B]/45 p-3 sm:p-4 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${bi('Pesanan', 'Order')} ${activeOrder.orderNumber}`}
            className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-[18px] border border-[#DCE8D0] bg-[#FFFFFF] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#DCE8D0] px-4 sm:px-6 py-3.5 sm:py-4">
              <div className="min-w-0 pr-2">
                <h3 className="font-display text-base sm:text-lg font-bold text-[#17211B] tabular-nums">
                  {activeOrder.orderNumber}
                </h3>
                <p className="truncate text-xs text-[#5A695E]">
                  {activeOrder.buyerName ?? bi('Tamu', 'Guest')} · {bi('Tingkatan:', 'Tier:')}{' '}
                  {formatPriceTierLabel(activeOrder.priceTierSnapshot ?? 'retail', language)} ·{' '}
                  {activeOrder.fulfillmentLocationLabel}
                </p>
              </div>
              <button
                type="button"
                aria-label={bi('Tutup detail pesanan', 'Close order modal')}
                onClick={() => setSelectedOrderId(null)}
                className="rounded p-1.5 text-[#5A695E] hover:bg-[#FAFFF4] cursor-pointer shrink-0"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-xs">
              {/* Items & Totals */}
              <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-2">
                {activeOrder.items.map((it) => (
                  <div key={it.id} className="flex items-start justify-between gap-2">
                    <div>
                      <span>
                        <strong>{it.quantity}×</strong> {it.productNameSnapshot}{' '}
                        {it.variantNameSnapshot ? `(${it.variantNameSnapshot})` : ''}
                        {it.skuSnapshot ? ` · ${it.skuSnapshot}` : ''}
                      </span>
                      {it.fulfillmentSourceType ? (
                        <p className="text-[11px] text-[#28643B]">
                          {formatFulfillmentSourceLabel(it.fulfillmentSourceType, language)}
                          {it.fulfillmentSourceLabel ? ` · ${it.fulfillmentSourceLabel}` : ''}
                        </p>
                      ) : null}
                    </div>
                    <span className="font-semibold tabular-nums shrink-0">
                      {formatCurrencyAmount(it.lineTotalAmount, activeOrder.currency)}
                    </span>
                  </div>
                ))}
                <div className="flex justify-between border-t border-[#DCE8D0] pt-2 text-sm font-bold text-[#28643B]">
                  <span>Total ({formatPaymentMethodLabel(activeOrder.payment?.paymentMethod, language)})</span>
                  <span className="tabular-nums">
                    {formatCurrencyAmount(activeOrder.totalAmount, activeOrder.currency)}
                  </span>
                </div>
                <div className="pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setInvoiceOrder(activeOrder)}
                  >
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{bi('Cetak Struk & Invoice Lengkap', 'Print Full Receipt & Invoice')}</span>
                  </Button>
                </div>
              </div>

              {/* Payment & Order Status Transitions */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-[12px] border border-[#DCE8D0] p-4 space-y-2.5">
                  <p className="font-semibold text-[#17211B]">{bi('Verifikasi Pembayaran', 'Payment Verification')}</p>
                  <p className="text-[#5A695E]">
                    Status:{' '}
                    <strong className="text-[#17211B]">
                      {formatPaymentStatusLabel(activeOrder.payment?.paymentStatus ?? 'unpaid', language)}
                    </strong>
                  </p>
                  <p className="font-mono text-[#5A695E]">
                    {bi('Ref:', 'Ref:')} {activeOrder.payment?.paymentReference ?? bi('Belum dicantumkan', 'Not provided')}
                  </p>
                  {canVerifyPayments &&
                  activeOrder.orderStatus !== 'cancelled' &&
                  activeOrder.payment?.paymentStatus !== 'paid' ? (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => handleStatusUpdate(activeOrder.id, { paymentStatus: 'paid' })}
                    >
                      {bi('Verifikasi Pembayaran Lunas', 'Verify Payment Paid')}
                    </Button>
                  ) : null}
                </div>

                <div className="rounded-[12px] border border-[#DCE8D0] p-4 space-y-2.5">
                  <p className="font-semibold text-[#17211B]">{bi('Tindakan Status Pesanan', 'Order Lifecycle Actions')}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {canManageOrders
                      ? getAllowedNextOrderStatuses(activeOrder.orderStatus, 'admin').map((next) => (
                          <Button
                            key={next}
                            variant={next === 'cancelled' ? 'ghost' : 'outline'}
                            size="sm"
                            onClick={() => handleStatusUpdate(activeOrder.id, { orderStatus: next })}
                            className={next === 'cancelled' ? 'text-[#9F303F]' : undefined}
                          >
                            {formatOrderStatusLabel(next, language)}
                          </Button>
                        ))
                      : null}
                  </div>
                </div>
              </div>

              {/* Fulfillment Dispatch */}
              {canManageFulfillment ? (
                <div className="rounded-[12px] border border-[#DCE8D0] p-4 space-y-3">
                  <p className="font-semibold text-[#17211B]">{bi('Pemenuhan & Pengiriman Kurir', 'Fulfillment & Courier Dispatch')}</p>
                  {activeOrder.fulfillments && activeOrder.fulfillments.length > 0 ? (
                    <div className="space-y-2">
                      {activeOrder.fulfillments.map((f) => (
                        <div
                          key={f.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-3"
                        >
                          <div>
                            <p className="font-mono font-semibold text-[#17211B]">
                              {f.fulfillmentNumber} · {formatFulfillmentStatusLabel(f.status, language)}
                            </p>
                            <p className="text-[#5A695E]">
                              {f.courierName ?? bi('Kurir Standar', 'Standard Courier')} · {bi('Resi:', 'Tracking:')} {f.trackingNumber ?? '-'}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {(FULFILLMENT_FLOW[f.status] ?? []).map((nx) => (
                              <Button
                                key={nx}
                                variant="primary"
                                size="sm"
                                onClick={() => handleAdvanceFulfillment(f, nx)}
                              >
                                {bi('Tandai ', 'Mark ')}
                                {formatFulfillmentStatusLabel(nx, language)}
                              </Button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => handleCreateFulfillment(e, activeOrder)}
                      className="grid gap-2.5 sm:grid-cols-2"
                    >
                      <TextField
                        id="ful-courier"
                        label={bi('Jasa Kurir', 'Courier Service')}
                        placeholder={bi('JNE / SiCepat / Kurir Hub', 'JNE / SiCepat / Hub Driver')}
                        value={courierName}
                        onChange={(e) => setCourierName(e.target.value)}
                      />
                      <TextField
                        id="ful-tracking"
                        label={bi('Nomor Resi (Opsional)', 'Tracking / Resi Number (Optional)')}
                        placeholder={bi('Kosongkan untuk mulai ambil barang', 'Leave blank to start Picking')}
                        value={trackingNumber}
                        onChange={(e) => setTrackingNumber(e.target.value)}
                      />
                      <div className="sm:col-span-2 flex flex-wrap justify-between items-center gap-2 pt-1">
                        <span className="text-[11px] text-[#5A695E]">
                          {bi(
                            'Mengisi resi langsung menandai Dikirim; kosong berarti mulai Pengambilan Barang.',
                            'Entering tracking starts Shipped; blank starts Picking cleanly.'
                          )}
                        </span>
                        <Button type="submit" variant="primary" size="sm">
                          <Package className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{bi('Buat Pengiriman', 'Create Fulfillment')}</span>
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              ) : null}

              {/* Status Audit History */}
              {activeOrder.statusHistory && activeOrder.statusHistory.length > 0 ? (
                <div className="rounded-[12px] border border-[#DCE8D0] p-4 space-y-2">
                  <p className="font-semibold text-[#17211B]">{bi('Riwayat Perubahan Status Pesanan', 'Order Status History')}</p>
                  <div className="divide-y divide-[#DCE8D0]">
                    {activeOrder.statusHistory.map((h) => (
                      <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-[11px]">
                        <span>
                          {h.fromStatus ? formatOrderStatusLabel(h.fromStatus, language) : bi('Awal', 'Init')} →{' '}
                          <strong>{formatOrderStatusLabel(h.toStatus, language)}</strong>
                          {h.reason ? ` (${h.reason})` : ''}
                        </span>
                        <span className="tabular-nums text-[#5A695E]">
                          {h.createdAt.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <OrderInvoiceModal
        open={Boolean(invoiceOrder)}
        order={invoiceOrder}
        defaultMode="invoice"
        onClose={() => setInvoiceOrder(null)}
      />
    </div>
  );
}
