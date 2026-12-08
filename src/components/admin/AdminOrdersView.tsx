import { CheckCircle2, Eye, FileText, Search, ShieldCheck, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatOrderStatusLabel,
  formatPaymentStatusLabel,
  getAllowedNextOrderStatuses,
  orderStatusTone,
  paymentStatusTone,
  type OrderRecord,
  type OrderStatus,
} from '../../shared/commerce';
import { formatCurrencyAmount } from '../../shared/ecosystem';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { OrderInvoiceModal } from '../commerce/OrderInvoiceSection';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface EnterpriseOrderRow {
  id: string;
  orderNumber: string;
  buyerDisplayName: string;
  buyerDisplayEmail: string | null;
  buyerMemberId: string | null;
  fulfillmentLocationLabel: string | null;
  fulfillmentStatus: string;
  orderChannel: string;
  orderStatus: OrderStatus;
  paymentStatus: string;
  paymentMethod: string;
  paymentReference: string | null;
  recipientType?: string | null;
  recipientLabelSnapshot?: string | null;
  recipientBankName?: string | null;
  recipientAccountNumber?: string | null;
  proofImageUrl?: string | null;
  stockReservationExpiresAt?: string | null;
  refundStatus?: string | null;
  refundAmount?: number | null;
  totalUnits: number;
  totalAmount: number;
  currency: string;
  createdAt: string;
}

interface AdminOrdersViewProps {
  canManageOrders: boolean;
  canVerifyPayments: boolean;
  onPublicDataChanged: () => Promise<void>;
}

export function AdminOrdersView({
  canManageOrders,
  canVerifyPayments,
  onPublicDataChanged,
}: AdminOrdersViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [query, setQuery] = useState('');
  const [orderStatus, setOrderStatus] = useState('all');
  const [paymentStatus, setPaymentStatus] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<EnterpriseOrderRow[]>([]);
  const [total, setTotal] = useState(0);

  // Order detail drawer
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<any>(null);
  const [paymentRefInput, setPaymentRefInput] = useState('');
  const [statusReason, setStatusReason] = useState('');
  const [invoiceOrder, setInvoiceOrder] = useState<OrderRecord | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        orderStatus,
        paymentStatus,
      });
      if (query.trim()) params.set('q', query.trim());
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);

      const res = await apiFetch(`/api/enterprise/orders?${params.toString()}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal memuat daftar pesanan pelanggan.', 'Unable to load customer orders.'));
        return;
      }
      setItems(Array.isArray(json.items) ? json.items : []);
      setTotal(Number(json.total ?? 0));
    } catch {
      setError(bi('Tidak dapat terhubung ke layanan pesanan.', 'Unable to reach enterprise orders API.'));
    } finally {
      setLoading(false);
    }
  }, [page, orderStatus, paymentStatus, query, dateFrom, dateTo, language]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const openOrderDetail = async (id: string) => {
    setSelectedOrderId(id);
    setDetailLoading(true);
    setDetail(null);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/enterprise/orders/${encodeURIComponent(id)}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (res.ok && json.order) {
        setDetail(json.order);
        setPaymentRefInput(json.order.payment?.paymentReference ?? '');
      }
    } finally {
      setDetailLoading(false);
    }
  };

  const handleVerifyPayment = async () => {
    if (!selectedOrderId) return;
    setFeedback(null);
    const res = await apiFetch(
      `/api/enterprise/orders/${encodeURIComponent(selectedOrderId)}/verify-payment`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ paymentReference: paymentRefInput }),
      }
    );
    const json = await res.json();
    setFeedback({
      type: res.ok ? 'success' : 'error',
      message:
        json.message ??
        (res.ok
          ? bi('Pembayaran berhasil diverifikasi.', 'Payment verified.')
          : bi('Gagal memverifikasi pembayaran.', 'Unable to verify payment.')),
    });
    if (res.ok) {
      await loadOrders();
      await openOrderDetail(selectedOrderId);
      await onPublicDataChanged();
    }
  };

  const handleStatusTransition = async (nextStatus: OrderStatus) => {
    if (!selectedOrderId) return;
    setFeedback(null);
    const res = await apiFetch(
      `/api/operations/orders/${encodeURIComponent(selectedOrderId)}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          orderStatus: nextStatus,
          reason: statusReason || undefined,
        }),
      }
    );
    const json = await res.json();
    setFeedback({
      type: res.ok ? 'success' : 'error',
      message:
        json.message ??
        (res.ok
          ? bi('Status pesanan diperbarui.', 'Order status updated.')
          : bi('Gagal mengubah status pesanan.', 'Status update failed.')),
    });
    if (res.ok) {
      setStatusReason('');
      await loadOrders();
      await openOrderDetail(selectedOrderId);
      await onPublicDataChanged();
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#17211B]">
            {bi('Administrasi Pesanan Terpusat', 'Centralized Order Administration')}
          </h2>
          <p className="mt-0.5 text-sm text-[#5A695E]">
            {bi(
              'Cari pesanan pelanggan & mitra, periksa bukti pembayaran, dan verifikasi pembayaran secara tertib.',
              'Search customer & partner orders, inspect payment proofs, and verify manual settlements cleanly.'
            )}
          </p>
        </div>
        <span className="self-start sm:self-auto rounded-[10px] border border-[#B9DBA0] bg-[#DDF2C5] px-3 py-2 text-xs font-semibold text-[#28643B]">
          {bi('Pesanan Ditemukan:', 'Orders Matched:')} <span className="font-mono tabular-nums">{total}</span>
        </span>
      </div>

      {/* Filters */}
      <Card padding="sm">
        <div className="grid gap-3 md:grid-cols-5">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A695E]" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder={bi('No. Pesanan, Pembeli, ID Member, Ref...', 'Order #, Buyer Name, Member ID, Ref...')}
              className="w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] py-2 pl-9 pr-3 text-sm focus:border-[#28643B] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <select
            value={orderStatus}
            onChange={(e) => {
              setOrderStatus(e.target.value);
              setPage(1);
            }}
            aria-label={bi('Filter status pesanan', 'Filter order status')}
            className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm"
          >
            <option value="all">{bi('Semua Status Pesanan', 'All Order Statuses')}</option>
            <option value="pending_payment">{formatOrderStatusLabel('pending_payment', language)}</option>
            <option value="payment_pending_verification">{formatOrderStatusLabel('payment_pending_verification', language)}</option>
            <option value="paid">{formatOrderStatusLabel('paid', language)}</option>
            <option value="confirmed">{formatOrderStatusLabel('confirmed', language)}</option>
            <option value="processing">{formatOrderStatusLabel('processing', language)}</option>
            <option value="shipped">{formatOrderStatusLabel('shipped', language)}</option>
            <option value="completed">{formatOrderStatusLabel('completed', language)}</option>
            <option value="cancelled">{formatOrderStatusLabel('cancelled', language)}</option>
            <option value="returned">{formatOrderStatusLabel('returned', language)}</option>
          </select>

          <select
            value={paymentStatus}
            onChange={(e) => {
              setPaymentStatus(e.target.value);
              setPage(1);
            }}
            aria-label={bi('Filter status pembayaran', 'Filter payment status')}
            className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm"
          >
            <option value="all">{bi('Semua Status Pembayaran', 'All Payment Statuses')}</option>
            <option value="paid">{formatPaymentStatusLabel('paid', language)}</option>
            <option value="unpaid">{formatPaymentStatusLabel('unpaid', language)}</option>
            <option value="pending_verification">{formatPaymentStatusLabel('pending_verification', language)}</option>
          </select>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              aria-label={bi('Dari tanggal', 'From date')}
              className="w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2 py-2 text-xs"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              aria-label={bi('Sampai tanggal', 'To date')}
              className="w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2 py-2 text-xs"
            />
          </div>
        </div>
      </Card>

      <Card padding="none" className="overflow-hidden">
        {loading ? (
          <div className="p-6">
            <LoadingState rows={5} />
          </div>
        ) : error ? (
          <div className="p-6">
            <ErrorState message={error} onRetry={loadOrders} />
          </div>
        ) : items.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title={bi('Pesanan tidak ditemukan', 'No orders matched')}
              description={bi('Sesuaikan kata kunci atau rentang tanggal.', 'Adjust search or date criteria.')}
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#28643B] text-[#FFFFFF]">
                  <tr>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide whitespace-nowrap">
                      {bi('No. Pesanan', 'Order #')}
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">
                      {bi('Pembeli & ID Member', 'Buyer & Member ID')}
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">
                      {bi('Pembayaran', 'Payment')}
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide whitespace-nowrap">
                      {bi('Status Pesanan', 'Order Status')}
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">
                      {bi('Total', 'Total')}
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">
                      {bi('Rincian', 'Detail')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE8D0] bg-[#FFFFFF]">
                  {items.map((ord) => (
                    <tr key={ord.id} className="hover:bg-[#FAFFF4]">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <p className="font-mono text-xs font-bold text-[#28643B]">
                          {ord.orderNumber}
                        </p>
                        <p className="text-[11px] text-[#5A695E]">
                          {ord.createdAt.slice(0, 10)} · {ord.totalUnits} {bi('unit', 'unit(s)')}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#17211B]">{ord.buyerDisplayName}</p>
                        <p className="text-xs text-[#5A695E]">
                          {ord.buyerMemberId ?? bi('Tamu', 'Guest')} · {ord.orderChannel}
                        </p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="space-y-1">
                          <StatusBadge
                            tone={paymentStatusTone(ord.paymentStatus)}
                            label={formatPaymentStatusLabel(ord.paymentStatus, language)}
                          />
                          {ord.recipientLabelSnapshot || ord.recipientType ? (
                            <p className="text-[11px] text-[#5A695E]">
                              {ord.recipientType === 'hq' ? 'Pusat' : 'Direct Hub'} ·{' '}
                              {ord.recipientLabelSnapshot || ord.fulfillmentLocationLabel || '-'}
                            </p>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusBadge
                          tone={orderStatusTone(ord.orderStatus)}
                          label={formatOrderStatusLabel(ord.orderStatus, language)}
                        />
                      </td>
                      <td className="px-4 py-3 font-semibold tabular-nums text-[#17211B] whitespace-nowrap">
                        {formatCurrencyAmount(ord.totalAmount, ord.currency)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openOrderDetail(ord.id)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>{bi('Periksa', 'Inspect')}</span>
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE8D0] bg-[#FAFFF4] px-4 py-3 text-xs text-[#5A695E]">
              <span>
                {bi(`Halaman ${page} dari ${totalPages}`, `Page ${page} of ${totalPages}`)}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {bi('Sebelumnya', 'Previous')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  {bi('Berikutnya', 'Next')}
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {/* Order Detail & Verification Drawer */}
      {selectedOrderId ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]">
          <div className="h-full w-full max-w-lg overflow-y-auto bg-[#FFFFFF] p-4 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#DCE8D0] pb-4">
              <h3 className="font-display text-lg font-bold text-[#17211B]">
                {bi('Verifikasi & Alur Status Pesanan', 'Order Verification & Lifecycle')}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedOrderId(null)}
                aria-label={bi('Tutup rincian pesanan', 'Close order detail')}
                className="rounded-lg p-1.5 text-[#5A695E] hover:bg-[#FAFFF4] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {feedback ? (
              <div
                className={`mt-4 rounded-[10px] border px-3 py-2 text-xs ${
                  feedback.type === 'success'
                    ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#28643B]'
                    : 'border-[#F5C5C5] bg-[#FDF2F2] text-[#9F1F1F]'
                }`}
              >
                {feedback.message}
              </div>
            ) : null}

            {detailLoading ? (
              <div className="mt-6">
                <LoadingState rows={4} />
              </div>
            ) : detail ? (
              <div className="mt-5 space-y-5 text-sm">
                <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-bold text-[#28643B]">
                      {detail.orderNumber}
                    </span>
                    <StatusBadge
                      tone={orderStatusTone(detail.orderStatus)}
                      label={formatOrderStatusLabel(detail.orderStatus, language)}
                    />
                  </div>
                  <p className="text-xs text-[#5A695E]">
                    {bi('Pembeli:', 'Buyer:')} {detail.buyerName ?? detail.guestName ?? bi('Tamu', 'Guest')} (
                    {detail.buyerMemberId ?? bi('Tamu', 'Guest')})
                  </p>
                  <p className="text-xs font-semibold text-[#17211B]">
                    {bi('Total:', 'Total:')} {formatCurrencyAmount(detail.totalAmount, detail.currency)} ·{' '}
                    {bi('Pembayaran:', 'Payment:')}{' '}
                    {formatPaymentStatusLabel(detail.payment?.paymentStatus ?? 'unpaid', language)}
                  </p>
                  {detail.payment ? (
                    <div className="mt-2 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-2.5 text-xs space-y-1">
                      <p className="font-semibold text-[#28643B]">
                        {detail.payment.recipientType === 'hq'
                          ? bi('Penerima Pembayaran: Perusahaan Pusat', 'Payment Recipient: Company HQ')
                          : bi('Penerima Pembayaran Langsung: DGOINKS Hub', 'Direct Payment Recipient: DGOINKS Hub')}
                        {detail.payment.recipientLabelSnapshot
                          ? ` — ${detail.payment.recipientLabelSnapshot}`
                          : ''}
                      </p>
                      {detail.payment.recipientBankName || detail.payment.recipientAccountNumber ? (
                        <p className="text-[#17211B] font-mono">
                          {detail.payment.recipientBankName || '-'} · {detail.payment.recipientAccountNumber || '-'}{' '}
                          {detail.payment.recipientAccountHolder ? `(${detail.payment.recipientAccountHolder})` : ''}
                        </p>
                      ) : null}
                      {detail.payment.recipientQrisMerchantId ? (
                        <p className="text-[#17211B] font-mono">
                          QRIS Hub: {detail.payment.recipientQrisMerchantId}
                        </p>
                      ) : null}
                      {detail.stockReservationExpiresAt && detail.payment.paymentStatus !== 'paid' ? (
                        <p className="text-[#8F5810]">
                          {bi('Batas Reservasi Stok:', 'Stock Reservation Deadline:')}{' '}
                          {String(detail.stockReservationExpiresAt).slice(0, 16).replace('T', ' ')}
                        </p>
                      ) : null}
                      {detail.payment.paymentReference || detail.payment.proofImageUrl || detail.payment.proofNotes ? (
                        <div className="pt-1 border-t border-[#E7EBE8] text-[#5A695E] space-y-0.5">
                          {detail.payment.paymentReference ? (
                            <p>Ref Pembeli: <span className="font-mono text-[#17211B]">{detail.payment.paymentReference}</span></p>
                          ) : null}
                          {detail.payment.proofImageUrl ? (
                            <p>
                              Bukti Bayar:{' '}
                              <a
                                href={detail.payment.proofImageUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[#28643B] underline"
                              >
                                {detail.payment.proofImageUrl}
                              </a>
                            </p>
                          ) : null}
                          {detail.payment.proofNotes ? <p>Catatan Pembeli: {detail.payment.proofNotes}</p> : null}
                        </div>
                      ) : null}
                      {detail.payment.rejectedReason ? (
                        <p className="text-[#9F1F1F] font-medium">
                          {bi('Alasan Penolakan Bukti:', 'Rejected Reason:')} {detail.payment.rejectedReason}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  {detail.refundStatus ? (
                    <div className="mt-2 rounded-[10px] border border-[#F4DF9B] bg-[#FEF7E0] p-2.5 text-xs text-[#5C3A06] space-y-0.5">
                      <p className="font-bold">
                        {bi('Refund Pelanggan oleh Hub:', 'Hub Customer Refund:')} {String(detail.refundStatus).toUpperCase()}{' '}
                        {detail.refundAmount != null
                          ? `(${formatCurrencyAmount(detail.refundAmount, detail.currency)})`
                          : ''}
                      </p>
                      <p>
                        {detail.refundMethod || '-'} {detail.refundReference ? `· Ref: ${detail.refundReference}` : ''}
                      </p>
                      {detail.refundReason ? <p>{detail.refundReason}</p> : null}
                    </div>
                  ) : null}
                  <div className="pt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setInvoiceOrder(detail as OrderRecord)}
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{bi('Lihat Struk & Invoice Lengkap', 'View Full Receipt & Invoice')}</span>
                    </Button>
                  </div>
                </div>

                {/* Items */}
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wide text-[#5A695E]">
                    {bi('Item Pesanan', 'Order Line Items')}
                  </h4>
                  <div className="mt-2 divide-y divide-[#DCE8D0] rounded-[12px] border border-[#DCE8D0]">
                    {(detail.items ?? []).map((it: any) => (
                      <div key={it.id} className="flex items-center justify-between px-3 py-2 text-xs">
                        <div>
                          <p className="font-semibold text-[#17211B]">{it.productNameSnapshot}</p>
                          <p className="text-[#5A695E]">
                            {it.quantity} × {formatCurrencyAmount(it.unitPriceAmount, detail.currency)}
                          </p>
                        </div>
                        <span className="font-bold tabular-nums text-[#17211B]">
                          {formatCurrencyAmount(it.lineTotalAmount, detail.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Payment Verification Block */}
                {canVerifyPayments &&
                detail.payment?.paymentStatus !== 'paid' &&
                detail.orderStatus !== 'cancelled' &&
                detail.orderStatus !== 'returned' ? (
                  <div className="rounded-[12px] border border-[#B9DBA0] bg-[#DDF2C5]/60 p-4 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#28643B]">
                      <ShieldCheck className="h-4 w-4" />
                      {bi('Verifikasi Pembayaran Manual', 'Manual Payment Verification')}
                    </div>
                    <input
                      type="text"
                      value={paymentRefInput}
                      onChange={(e) => setPaymentRefInput(e.target.value)}
                      placeholder={bi('Referensi transfer bank / bukti bayar', 'Bank transfer / settlement reference')}
                      className="w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs"
                    />
                    <Button variant="primary" size="sm" fullWidth onClick={handleVerifyPayment}>
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{bi('Verifikasi & Tandai Lunas', 'Verify Payment & Mark Paid')}</span>
                    </Button>
                  </div>
                ) : null}

                {/* Status Transition Block */}
                {canManageOrders ? (
                  <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-3">
                    <p className="text-xs font-bold uppercase tracking-wide text-[#5A695E]">
                      {bi('Ubah Status Pesanan', 'Transition Order Status')}
                    </p>
                    <input
                      type="text"
                      value={statusReason}
                      onChange={(e) => setStatusReason(e.target.value)}
                      placeholder={bi('Catatan admin opsional untuk riwayat', 'Optional administrative note for timeline')}
                      className="w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs"
                    />
                    <div className="flex flex-wrap gap-2">
                      {getAllowedNextOrderStatuses(detail.orderStatus, 'admin').map((st) => (
                        <Button
                          key={st}
                          variant={st === 'cancelled' ? 'outline' : 'secondary'}
                          size="sm"
                          onClick={() => handleStatusTransition(st)}
                        >
                          {bi(`Ubah ke ${formatOrderStatusLabel(st, language)}`, `Move to ${formatOrderStatusLabel(st, language)}`)}
                        </Button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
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
