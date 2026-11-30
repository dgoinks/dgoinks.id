import { CheckCircle2, PackageCheck, Truck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  formatOrderStatusLabel,
  formatPaymentMethodLabel,
  formatPaymentStatusLabel,
  getAllowedNextOrderStatuses,
  orderStatusTone,
  paymentStatusTone,
  type OrderRecord,
  type OrderStatus,
  type PaymentStatus,
} from '../../shared/commerce';
import { formatCurrencyAmount } from '../../shared/ecosystem';
import type { LanguageCode } from '../../shared/i18n';
import { useLocalizedCopy } from '../../utils/languageContext';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';
import { apiFetch } from '../../utils/sessionClient';
import { ResellerStockOrdersQueuePanel } from './ResellerStockOrdersQueuePanel';

type OrderFilter = 'all' | 'action' | 'in_progress' | 'completed' | 'cancelled';

interface FulfillmentOrdersPanelProps {
  isAdmin: boolean;
  onPublicDataChanged: () => Promise<void>;
}

function getLocalizedActionLabel(status: OrderStatus, language: LanguageCode): string {
  const idMap: Record<OrderStatus, string> = {
    draft: 'Draf',
    pending: 'Menunggu',
    awaiting_payment: 'Menunggu Pembayaran',
    pending_payment: 'Menunggu Pembayaran',
    payment_pending_verification: 'Verifikasi Pembayaran',
    paid: 'Tandai Lunas',
    confirmed: 'Konfirmasi Pesanan',
    processing: 'Mulai Siapkan',
    ready_for_fulfillment: 'Siap Dikemas',
    shipped: 'Tandai Dikirim / Siap',
    completed: 'Selesaikan Pesanan',
    cancelled: 'Batalkan & Kembalikan Stok',
    return_requested: 'Pengajuan Retur',
    returned: 'Diretur',
  };
  const enMap: Record<OrderStatus, string> = {
    draft: 'Draft',
    pending: 'Pending',
    awaiting_payment: 'Await Payment',
    pending_payment: 'Pending Payment',
    payment_pending_verification: 'Verify Payment',
    paid: 'Mark Paid',
    confirmed: 'Confirm Order',
    processing: 'Start Preparing',
    ready_for_fulfillment: 'Ready to Pack',
    shipped: 'Mark Shipped / Ready',
    completed: 'Complete Order',
    cancelled: 'Cancel & Restock',
    return_requested: 'Return Requested',
    returned: 'Returned',
  };
  return (language === 'id' ? idMap : enMap)[status];
}

export function FulfillmentOrdersPanel({
  isAdmin,
  onPublicDataChanged,
}: FulfillmentOrdersPanelProps) {
  const { language, bi } = useLocalizedCopy();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [queueMode, setQueueMode] = useState<'customer_orders' | 'reseller_pos'>('customer_orders');
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<OrderFilter>('all');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadQueue = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/fulfillment/orders', { credentials: 'same-origin' });
      const data = await res.json();
      setOrders(Array.isArray(data.items) ? data.items : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQueue();
  }, []);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (filter === 'all') return true;
      if (filter === 'action') {
        return o.orderStatus === 'pending' || o.orderStatus === 'awaiting_payment';
      }
      if (filter === 'in_progress') {
        return (
          o.orderStatus === 'confirmed' ||
          o.orderStatus === 'processing' ||
          o.orderStatus === 'shipped'
        );
      }
      return o.orderStatus === filter;
    });
  }, [orders, filter]);

  const handleUpdateOrder = async (
    orderId: string,
    payload: { orderStatus?: OrderStatus; paymentStatus?: PaymentStatus }
  ) => {
    setBusyId(orderId);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/fulfillment/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      setFeedback(data.message ?? bi('Diperbarui.', 'Updated.'));
      if (res.ok) {
        await loadQueue();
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
      <div className="inline-flex max-w-full overflow-x-auto rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] p-1 text-xs">
        <button
          type="button"
          onClick={() => setQueueMode('customer_orders')}
          className={`whitespace-nowrap rounded-[8px] px-3.5 py-2 font-semibold cursor-pointer ${
            queueMode === 'customer_orders'
              ? 'bg-[#DDF2C5] text-[#28643B]'
              : 'text-[#5A695E] hover:text-[#17211B]'
          }`}
        >
          {bi('Pesanan Pelanggan & Dropship', 'Customer & Dropship Orders')}
        </button>
        <button
          type="button"
          onClick={() => setQueueMode('reseller_pos')}
          className={`whitespace-nowrap rounded-[8px] px-3.5 py-2 font-semibold cursor-pointer ${
            queueMode === 'reseller_pos'
              ? 'bg-[#DDF2C5] text-[#28643B]'
              : 'text-[#5A695E] hover:text-[#17211B]'
          }`}
        >
          {bi('PO Stok Reseller (Own Stock)', 'Reseller Stock POs')}
        </button>
      </div>

      {queueMode === 'reseller_pos' ? (
        <ResellerStockOrdersQueuePanel
          onPublicDataChanged={async () => {
            await loadQueue();
            await onPublicDataChanged();
          }}
        />
      ) : (
        <>
      {feedback ? (
        <div
          role="status"
          className="rounded-[12px] border border-[#B9DBA0] bg-[#DDF2C5] px-4 py-3 text-xs font-medium text-[#28643B]"
        >
          {feedback}
        </div>
      ) : null}

      <Card padding="lg">
        <div className="flex flex-col gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#17211B]">
              {isAdmin
                ? bi('Pusat Pesanan, Pembayaran & Pemenuhan', 'Central Orders, Payments & Fulfillment')
                : bi('Antrean Pemenuhan Hub', 'Hub Fulfillment Queue')}
            </h2>
            <p className="mt-0.5 text-xs text-[#5A695E]">
              {isAdmin
                ? bi(
                    'Verifikasi referensi transfer pembeli, perbarui status pemenuhan, dan jaga sinkronisasi stok.',
                    'Verify buyer transfer references, advance fulfillment statuses, and keep inventory synchronized.'
                  )
                : bi(
                    'Kelola pesanan masuk yang ditugaskan ke lokasi DGOINKS Hub terverifikasi Anda.',
                    'Manage incoming orders assigned to your verified DGOINKS Hub location.'
                  )}
            </p>
          </div>

          <div className="inline-flex w-fit max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-[10px] bg-[#F1F3F2] p-1">
            {(
              [
                ['all', bi('Semua', 'All')],
                ['action', bi('Perlu Tindakan', 'Action Needed')],
                ['in_progress', bi('Sedang Diproses', 'In Progress')],
                ['completed', bi('Selesai', 'Completed')],
                ['cancelled', bi('Dibatalkan', 'Cancelled')],
              ] as [OrderFilter, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`whitespace-nowrap shrink-0 rounded-[8px] px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  filter === key
                    ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                    : 'text-[#5A695E] hover:text-[#17211B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5">
          {filteredOrders.length === 0 ? (
            <EmptyState
              title={bi('Tidak Ada Pesanan Sesuai Filter', 'No Orders Matching Filter')}
              description={bi(
                'Pesanan yang dibuat member melalui halaman Pembayaran akan muncul di sini secara otomatis.',
                'Orders placed by members through Checkout will populate here automatically.'
              )}
            />
          ) : (
            <div className="space-y-4">
              {filteredOrders.map((order) => {
                const pay = order.payment;
                const nextStatuses = getAllowedNextOrderStatuses(
                  order.orderStatus,
                  isAdmin ? 'admin' : 'partner'
                );

                return (
                  <div
                    key={order.id}
                    className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <PackageCheck className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                          <span className="font-display text-sm font-bold tabular-nums text-[#17211B]">
                            {order.orderNumber}
                          </span>
                          <span className="text-xs text-[#5A695E]">
                            · {order.buyerName ?? bi('Member', 'Member')} ({order.buyerEmail ?? '-'})
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#5A695E]">
                          {bi('Pemenuhan:', 'Fulfillment:')} {order.fulfillmentLocationLabel} ·{' '}
                          {order.createdAt.slice(0, 16).replace('T', ' ')}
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

                    {/* Items & Payment Reference */}
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3 text-xs space-y-1">
                        {order.items.map((item) => (
                          <div key={item.id} className="flex justify-between gap-2">
                            <span>
                              {item.quantity} × {item.productNameSnapshot}
                            </span>
                            <span className="shrink-0 font-medium tabular-nums">
                              {formatCurrencyAmount(item.lineTotalAmount, order.currency)}
                            </span>
                          </div>
                        ))}
                        <div className="flex justify-between border-t border-[#DCE8D0] pt-1.5 font-bold">
                          <span>{bi('Total Pesanan', 'Order Total')}</span>
                          <span className="tabular-nums text-[#28643B]">
                            {formatCurrencyAmount(order.totalAmount, order.currency)}
                          </span>
                        </div>
                      </div>

                      <div className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3 text-xs space-y-1 text-[#5A695E]">
                        <p>
                          <span className="font-semibold text-[#17211B]">
                            {bi('Metode:', 'Method:')}
                          </span>{' '}
                          {formatPaymentMethodLabel(pay?.paymentMethod, language)}
                        </p>
                        <p>
                          <span className="font-semibold text-[#17211B]">
                            {bi('Ref. Pembayaran:', 'Payment Ref:')}
                          </span>{' '}
                          <span className="font-mono break-all">
                            {pay?.paymentReference ?? bi('Belum dikirim', 'Not submitted')}
                          </span>
                        </p>
                        {order.shippingSnapshot ? (
                          <p>
                            <span className="font-semibold text-[#17211B]">
                              {order.shippingSnapshot.deliveryMode === 'pickup'
                                ? bi('Ambil di Lokasi:', 'Pickup:')
                                : bi('Kirim ke:', 'Ship to:')}
                            </span>{' '}
                            {order.shippingSnapshot.recipientName} ({order.shippingSnapshot.city})
                          </p>
                        ) : null}
                        {order.notes ? (
                          <p>
                            <span className="font-semibold text-[#17211B]">
                              {bi('Catatan:', 'Notes:')}
                            </span>{' '}
                            {order.notes}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap gap-2">
                        {pay &&
                        order.orderStatus !== 'cancelled' &&
                        pay.paymentStatus !== 'paid' ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busyId === order.id}
                            onClick={() => handleUpdateOrder(order.id, { paymentStatus: 'paid' })}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-[#28643B]" aria-hidden="true" />
                            <span>{bi('Tandai Pembayaran Lunas', 'Mark Payment Paid')}</span>
                          </Button>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {nextStatuses.map((nextStatus) => (
                          <Button
                            key={nextStatus}
                            variant={nextStatus === 'cancelled' ? 'ghost' : 'primary'}
                            size="sm"
                            disabled={busyId === order.id}
                            onClick={() =>
                              handleUpdateOrder(order.id, { orderStatus: nextStatus })
                            }
                            className={
                              nextStatus === 'cancelled'
                                ? 'text-[#9F303F] hover:bg-[#FCEEEF]'
                                : undefined
                            }
                          >
                            {nextStatus === 'shipped' ? (
                              <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : null}
                            <span>{getLocalizedActionLabel(nextStatus, language)}</span>
                          </Button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>
        </>
      )}
    </div>
  );
}
