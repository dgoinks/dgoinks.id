import {
  CheckCircle2,
  Printer,
  QrCode,
  Receipt,
  Search,
  ShoppingCart,
  Trash2,
  Truck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatCurrencyAmount } from '../../../shared/ecosystem';
import type { HubPosBuyerType, HubPosFulfillmentKind } from '../../../shared/dgoinksHub';
import { apiFetch } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { StatusBadge } from '../../ui/StatusBadge';

export function HubIncomingOrdersPanel({ onRefreshDashboard }: { onRefreshDashboard: () => Promise<void> }) {
  const [orders, setOrders] = useState<any[]>([]);
  const [resellerPos, setResellerPos] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [courierDraft, setCourierDraft] = useState<Record<string, string>>({});
  const [resiDraft, setResiDraft] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/hub/orders', { credentials: 'same-origin' });
      const json = await res.json();
      setOrders(Array.isArray(json.items) ? json.items : []);
      setResellerPos(Array.isArray(json.resellerStockOrders) ? json.resellerStockOrders : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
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
      }),
    });
    const json = await res.json();
    setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'Status diperbarui.' });
    if (res.ok) {
      await loadData();
      await onRefreshDashboard();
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

  return (
    <div className="space-y-6">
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

      <Card padding="lg">
        <h3 className="font-display text-lg font-bold text-[#171A18]">
          Pesanan Masuk Pelanggan & Reseller (Hub Scoped)
        </h3>
        {loading ? (
          <p className="mt-4 text-xs text-[#68716B]">Memuat pesanan masuk Hub...</p>
        ) : orders.length === 0 ? (
          <p className="mt-4 text-xs text-[#68716B]">Belum ada pesanan masuk pada Hub ini.</p>
        ) : (
          <div className="mt-4 space-y-3 text-xs">
            {orders.map((o) => (
              <div key={o.id} className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-bold text-[#171A18]">{o.orderNumber}</span> ·{' '}
                    <span className="text-[#68716B]">{o.guestName || 'Member DGOINKS'}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge
                      tone={o.orderStatus === 'completed' ? 'success' : o.orderStatus === 'cancelled' ? 'error' : 'warning'}
                      label={`${o.orderStatus} · Bayar: ${o.payment?.paymentStatus ?? 'unpaid'}`}
                    />
                    <span className="font-bold tabular-nums text-[#174B3D]">
                      {formatCurrencyAmount(o.totalAmount ?? 0, o.currency ?? 'IDR')}
                    </span>
                  </div>
                </div>
                {o.orderStatus !== 'completed' && o.orderStatus !== 'cancelled' ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      placeholder="Kurir (opsional)"
                      value={courierDraft[o.id] ?? ''}
                      onChange={(e) => setCourierDraft((p) => ({ ...p, [o.id]: e.target.value }))}
                      className="h-8 rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                    />
                    <input
                      type="text"
                      placeholder="No. Resi (opsional)"
                      value={resiDraft[o.id] ?? ''}
                      onChange={(e) => setResiDraft((p) => ({ ...p, [o.id]: e.target.value }))}
                      className="h-8 rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                    />
                    <Button type="button" variant="outline" size="sm" onClick={() => handleOrderStatus(o.id, 'packed')}>
                      Dikemas
                    </Button>
                    <Button type="button" variant="primary" size="sm" onClick={() => handleOrderStatus(o.id, 'shipped')}>
                      Kirim
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card padding="lg">
        <h4 className="font-display text-base font-bold text-[#171A18]">
          Pesanan Pembelian Stok Reseller (Own Stock ke Hub)
        </h4>
        {resellerPos.length === 0 ? (
          <p className="mt-3 text-xs text-[#68716B]">Belum ada PO Own-Stock reseller menuju Hub ini.</p>
        ) : (
          <div className="mt-3 space-y-3 text-xs">
            {resellerPos.map((po) => (
              <div key={po.id} className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-bold text-[#171A18]">{po.poNumber}</span>
                  <div className="flex items-center gap-2">
                    <StatusBadge
                      tone={po.status === 'received' ? 'success' : po.status === 'cancelled' ? 'error' : 'warning'}
                      label={`${po.status} (${po.paymentStatus})`}
                    />
                    <span className="font-bold tabular-nums text-[#174B3D]">
                      {formatCurrencyAmount(po.totalAmount, po.currency)}
                    </span>
                  </div>
                </div>
                {po.status !== 'received' && po.status !== 'cancelled' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {po.paymentStatus !== 'paid' ? (
                      <Button type="button" variant="outline" size="sm" onClick={() => handleResellerPoStatus(po.id, 'paid_verified')}>
                        Verifikasi Pembayaran
                      </Button>
                    ) : null}
                    {po.paymentStatus === 'paid' && po.status !== 'dispatched' ? (
                      <>
                        <input
                          type="text"
                          placeholder="Kurir"
                          value={courierDraft[po.id] ?? ''}
                          onChange={(e) => setCourierDraft((p) => ({ ...p, [po.id]: e.target.value }))}
                          className="h-8 rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                        />
                        <input
                          type="text"
                          placeholder="No. Resi"
                          value={resiDraft[po.id] ?? ''}
                          onChange={(e) => setResiDraft((p) => ({ ...p, [po.id]: e.target.value }))}
                          className="h-8 rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                        />
                        <Button type="button" variant="primary" size="sm" onClick={() => handleResellerPoStatus(po.id, 'dispatched')}>
                          Kirim PO ke Reseller
                        </Button>
                      </>
                    ) : null}
                    <Button type="button" variant="outline" size="sm" onClick={() => handleResellerPoStatus(po.id, 'cancelled')}>
                      Batalkan
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

export function HubDropshipOrdersPanel({ onRefreshDashboard }: { onRefreshDashboard: () => Promise<void> }) {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [courierDraft, setCourierDraft] = useState<Record<string, string>>({});
  const [resiDraft, setResiDraft] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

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
    loadData();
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
    setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'Status Dropship diperbarui.' });
    if (res.ok) {
      await loadData();
      await onRefreshDashboard();
    }
  };

  return (
    <Card padding="lg">
      <div className="border-b border-[#E7EBE8] pb-4">
        <h3 className="font-display text-lg font-bold text-[#171A18] flex items-center gap-2">
          <Truck className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
          <span>Pemenuhan Pesanan Dropship Reseller</span>
        </h3>
        <p className="mt-0.5 text-xs text-[#68716B]">
          Hub memproses stok fisik dari gudang Hub atas pesanan reseller (tanpa menampilkan margin pribadi reseller). Barang baru dapat dikirim setelah pembayaran terverifikasi PAID.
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
        <p className="mt-4 text-xs text-[#68716B]">Belum ada pesanan Dropship yang masuk ke Hub ini.</p>
      ) : (
        <div className="mt-4 space-y-3 text-xs">
          {items.map((o) => {
            const ds = o.dropshipStatus || 'NEW_ORDER';
            const paid = o.payment?.paymentStatus === 'paid';
            return (
              <div key={o.id} className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-sm font-bold text-[#171A18]">{o.orderNumber}</span>
                    <p className="text-[#68716B]">
                      Penerima: <strong className="text-[#171A18]">{o.shippingSnapshot?.recipientName || o.guestName || '-'}</strong> ·{' '}
                      {o.shippingSnapshot?.city || '-'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={paid ? 'success' : 'warning'} label={paid ? 'PAID' : `BAYAR: ${o.payment?.paymentStatus ?? 'unpaid'}`} />
                    <StatusBadge tone={ds === 'DELIVERED' ? 'success' : ds === 'CANCELLED' ? 'error' : 'info'} label={ds} />
                  </div>
                </div>

                <ul className="space-y-1 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] p-2.5">
                  {(o.items ?? []).map((it: any) => (
                    <li key={it.id} className="flex justify-between">
                      <span>{it.productNameSnapshot}{it.variantNameSnapshot ? ` (${it.variantNameSnapshot})` : ''}</span>
                      <span className="font-mono font-bold text-[#174B3D]">{it.quantity} unit</span>
                    </li>
                  ))}
                </ul>

                {!['DELIVERED', 'CANCELLED'].includes(ds) ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      placeholder="Nama Kurir"
                      value={courierDraft[o.id] ?? ''}
                      onChange={(e) => setCourierDraft((p) => ({ ...p, [o.id]: e.target.value }))}
                      className="h-8 rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                    />
                    <input
                      type="text"
                      placeholder="No. Resi"
                      value={resiDraft[o.id] ?? ''}
                      onChange={(e) => setResiDraft((p) => ({ ...p, [o.id]: e.target.value }))}
                      className="h-8 rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                    />
                    {['NEW_ORDER', 'RESERVED'].includes(ds) ? (
                      <Button type="button" variant="outline" size="sm" onClick={() => handleTransition(o.id, 'PROCESSING')}>
                        Proses
                      </Button>
                    ) : null}
                    {ds === 'PROCESSING' ? (
                      <Button type="button" variant="outline" size="sm" onClick={() => handleTransition(o.id, 'PACKING')}>
                        Kemas
                      </Button>
                    ) : null}
                    {ds === 'PACKING' ? (
                      <Button type="button" variant="outline" size="sm" onClick={() => handleTransition(o.id, 'READY_TO_SHIP')}>
                        Siap Kirim
                      </Button>
                    ) : null}
                    {['READY_TO_SHIP', 'PACKING', 'PROCESSING'].includes(ds) ? (
                      <Button type="button" variant="primary" size="sm" onClick={() => handleTransition(o.id, 'SHIPPED')}>
                        Kirim (SHIPPED)
                      </Button>
                    ) : null}
                    {ds === 'SHIPPED' ? (
                      <Button type="button" variant="primary" size="sm" onClick={() => handleTransition(o.id, 'DELIVERED')}>
                        Selesai Terkirim
                      </Button>
                    ) : null}
                    {!['SHIPPED', 'DELIVERED'].includes(ds) ? (
                      <Button type="button" variant="outline" size="sm" onClick={() => handleTransition(o.id, 'CANCELLED')}>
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

export function HubPickupPointPanel({ onRefreshDashboard }: { onRefreshDashboard: () => Promise<void> }) {
  const [items, setItems] = useState<any[]>([]);
  const [pickupCodeInput, setPickupCodeInput] = useState('');
  const [verifyNote, setVerifyNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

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
    loadData();
  }, [loadData]);

  const handleMarkReady = async (orderId: string) => {
    setFeedback(null);
    const res = await apiFetch(`/api/hub/pickups/${encodeURIComponent(orderId)}/ready`, {
      method: 'POST',
      credentials: 'same-origin',
    });
    const json = await res.json();
    setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'Pickup diperbarui.' });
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
    setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'Serah terima dicatat.' });
    if (res.ok) {
      setPickupCodeInput('');
      setVerifyNote('');
      await loadData();
      await onRefreshDashboard();
    }
  };

  return (
    <div className="space-y-6">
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

      <Card padding="lg">
        <h3 className="font-display text-lg font-bold text-[#171A18] flex items-center gap-2">
          <QrCode className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
          <span>Verifikasi Kode Pickup Point (Serah Terima Pesanan)</span>
        </h3>
        <p className="mt-0.5 text-xs text-[#68716B]">
          Verifikasi kode unik / QR pelanggan saat pengambilan barang di Hub (tanpa sistem antrean otomatis).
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
              className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono font-bold uppercase"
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
              placeholder="Diambil langsung oleh pemesan / menunjukkan KTP"
              className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
            />
          </div>
          <div className="flex items-end">
            <Button type="submit" variant="primary" size="sm" className="w-full">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>Verifikasi & Selesaikan Pickup</span>
            </Button>
          </div>
        </form>
      </Card>

      <Card padding="lg">
        <h4 className="font-display text-base font-bold text-[#171A18]">Daftar Pesanan Pickup Point</h4>
        {loading ? (
          <p className="mt-3 text-xs text-[#68716B]">Memuat daftar pesanan pickup...</p>
        ) : items.length === 0 ? (
          <p className="mt-3 text-xs text-[#68716B]">Belum ada pesanan Ambil di Hub.</p>
        ) : (
          <div className="mt-4 space-y-3 text-xs">
            {items.map((item) => (
              <div
                key={item.orderId}
                className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[#171A18]">{item.orderNumber}</span>
                    <StatusBadge
                      tone={item.pickup?.status === 'PICKED_UP' ? 'success' : item.pickup?.status === 'READY_FOR_PICKUP' ? 'info' : 'warning'}
                      label={item.pickup?.status ?? 'ALLOCATED'}
                    />
                  </div>
                  <p className="text-[#68716B]">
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

                <div className="flex items-center gap-3">
                  {item.pickup?.qrSvg ? (
                    <div
                      className="h-20 w-20 rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] p-1 [&>svg]:h-full [&>svg]:w-full"
                      dangerouslySetInnerHTML={{ __html: item.pickup.qrSvg }}
                    />
                  ) : null}
                  {item.pickup?.status !== 'READY_FOR_PICKUP' && item.pickup?.status !== 'PICKED_UP' ? (
                    <Button type="button" variant="primary" size="sm" onClick={() => handleMarkReady(item.orderId)}>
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

export function HubPosPanel({
  cashPaymentEnabled,
  onRefreshDashboard,
}: {
  cashPaymentEnabled: boolean;
  onRefreshDashboard: () => Promise<void>;
}) {
  const [catalog, setCatalog] = useState<any[]>([]);
  const [buyerType, setBuyerType] = useState<HubPosBuyerType>('guest_customer');
  const [fulfillmentKind, setFulfillmentKind] = useState<HubPosFulfillmentKind>('direct_sale');
  const [memberLookupInput, setMemberLookupInput] = useState('');
  const [buyerName, setBuyerName] = useState('Pelanggan Walk-In');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [buyerMemberId, setBuyerMemberId] = useState('');
  const [skuSearch, setSkuSearch] = useState('');
  const [cart, setCart] = useState<Array<{ productId: string; variantId: string | null; name: string; sku: string; qty: number; unitPrice: number }>>([]);
  const [paymentMethod, setPaymentMethod] = useState(cashPaymentEnabled ? 'cash' : 'qris_manual');
  const [cashReceived, setCashReceived] = useState('');
  const [notes, setNotes] = useState('');
  const [lastReceipt, setLastReceipt] = useState<any | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!cashPaymentEnabled && paymentMethod === 'cash') {
      setPaymentMethod('qris_manual');
    }
  }, [cashPaymentEnabled, paymentMethod]);

  const loadCatalog = useCallback(async () => {
    const res = await apiFetch('/api/hub/catalog', { credentials: 'same-origin' });
    const json = await res.json();
    setCatalog(Array.isArray(json.items) ? json.items : []);
  }, []);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const resolvePriceForBuyer = (prod: any) => {
    if (buyerType === 'reseller' || fulfillmentKind === 'reseller_stock_purchase') {
      return prod.pricing?.resellerPrice ?? prod.pricing?.retailPrice ?? prod.priceAmount ?? 0;
    }
    if (buyerType === 'registered_customer') {
      return prod.pricing?.memberPrice ?? prod.pricing?.retailPrice ?? prod.priceAmount ?? 0;
    }
    if (buyerType === 'partner_hub') {
      return prod.pricing?.hubPrice ?? prod.pricing?.resellerPrice ?? prod.priceAmount ?? 0;
    }
    return prod.pricing?.retailPrice ?? prod.priceAmount ?? 0;
  };

  const handleLookupMember = async () => {
    if (!memberLookupInput.trim()) return;
    const res = await apiFetch(`/api/hub/pos/lookup-buyer?memberId=${encodeURIComponent(memberLookupInput.trim())}`, {
      credentials: 'same-origin',
    });
    const json = await res.json();
    if (!res.ok || !json.buyer) {
      setFeedback({ type: 'error', message: json.message ?? 'Member tidak ditemukan.' });
      return;
    }
    const b = json.buyer;
    const resolvedType = (b.suggestedBuyerType ?? b.buyerType ?? 'registered_customer') as HubPosBuyerType;
    setBuyerName(b.partnerProfile?.businessName || b.businessName || b.fullName);
    setBuyerPhone(b.phoneWhatsapp || '');
    setBuyerMemberId(b.memberId);
    setBuyerType(resolvedType);
    setFulfillmentKind(resolvedType === 'reseller' ? 'reseller_stock_purchase' : 'direct_sale');
    setFeedback({ type: 'success', message: `Member ditemukan: ${b.memberId} (${b.fullName} · ${resolvedType})` });
  };

  const handleAddProduct = (prod: any) => {
    const price = resolvePriceForBuyer(prod);
    if (price <= 0) {
      setFeedback({ type: 'error', message: `Harga resmi untuk ${prod.name} belum aktif.` });
      return;
    }
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.productId === prod.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1, unitPrice: price };
        return next;
      }
      return [...prev, { productId: prod.id, variantId: null, name: prod.name, sku: prod.sku || '-', qty: 1, unitPrice: price }];
    });
  };

  const handleScanSkuSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const term = skuSearch.trim().toLowerCase();
    if (!term) return;
    const match = catalog.find(
      (p) => String(p.sku ?? '').toLowerCase() === term || String(p.name ?? '').toLowerCase().includes(term)
    );
    if (match) {
      handleAddProduct(match);
      setSkuSearch('');
    } else {
      setFeedback({ type: 'error', message: `SKU/Produk "${skuSearch}" tidak ditemukan.` });
    }
  };

  const totalAmount = cart.reduce((s, c) => s + c.qty * c.unitPrice, 0);

  const handleCheckoutPos = async () => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const cashVal = paymentMethod === 'cash' ? Number(cashReceived || totalAmount) : null;
      const res = await apiFetch('/api/hub/pos/transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          buyerType,
          buyerName: buyerType === 'guest_customer' ? (buyerName.trim() || 'Pelanggan Walk-In') : buyerName,
          buyerPhone: buyerPhone.trim() || null,
          buyerMemberId: buyerMemberId.trim() || null,
          fulfillmentKind,
          paymentMethod,
          cashAmountReceived: cashVal,
          cashReceivedAmount: cashVal,
          notes: notes.trim() || null,
          items: cart.map((c) => ({ productId: c.productId, variantId: c.variantId, quantity: c.qty, unitPrice: c.unitPrice })),
        }),
      });
      const json = await res.json();
      setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'POS selesai.' });
      if (res.ok) {
        setLastReceipt(json.transaction);
        setCart([]);
        setCashReceived('');
        await loadCatalog();
        await onRefreshDashboard();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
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

      <div className="grid gap-6 lg:grid-cols-12">
        <Card padding="lg" className="lg:col-span-7 space-y-4">
          <div>
            <h3 className="font-display text-lg font-bold text-[#171A18] flex items-center gap-2">
              <ShoppingCart className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
              <span>POS Penjualan Langsung DGOINKS Hub</span>
            </h3>
            <p className="mt-0.5 text-xs text-[#68716B]">
              Mendukung pembeli tamu (tanpa akun), Member ID, dan Reseller dengan harga resmi perusahaan.
            </p>
          </div>

          <form onSubmit={handleScanSkuSubmit} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]" aria-hidden="true" />
              <input
                type="text"
                aria-label="Scan barcode atau ketik SKU produk"
                value={skuSearch}
                onChange={(e) => setSkuSearch(e.target.value)}
                placeholder="Scan barcode / ketik SKU atau nama produk lalu Enter..."
                className="h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] pl-9 pr-3 text-xs"
              />
            </div>
            <Button type="submit" variant="outline" size="sm">
              Tambah
            </Button>
          </form>

          <div className="grid gap-2.5 sm:grid-cols-2 max-h-96 overflow-y-auto pr-1 text-xs">
            {catalog.map((p) => {
              const price = resolvePriceForBuyer(p);
              const avail = p.hubStock?.available ?? 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={avail <= 0}
                  onClick={() => handleAddProduct(p)}
                  className="text-left rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] p-3 hover:border-[#8FD85B] disabled:opacity-50 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-mono text-[10px] text-[#68716B]">{p.sku}</span>
                    <span className="font-mono text-[10px] font-bold text-[#174B3D]">Stok: {avail}</span>
                  </div>
                  <p className="mt-1 font-semibold text-[#171A18]">{p.name}</p>
                  <p className="mt-1 font-bold tabular-nums text-[#174B3D]">
                    {formatCurrencyAmount(price, 'IDR')}
                  </p>
                </button>
              );
            })}
          </div>
        </Card>

        <Card padding="lg" className="lg:col-span-5 space-y-4 text-xs">
          <h4 className="font-display text-base font-bold text-[#171A18]">Keranjang & Pembayaran POS</h4>

          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor="pos-buyer-type" className="block font-semibold">Tipe Pembeli</label>
              <select
                id="pos-buyer-type"
                value={buyerType}
                onChange={(e) => setBuyerType(e.target.value as HubPosBuyerType)}
                className="mt-1 h-8 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2"
              >
                <option value="guest_customer">Pembeli Tamu (Walk-In)</option>
                <option value="registered_customer">Pelanggan Member ID</option>
                <option value="reseller">Reseller Resmi</option>
                <option value="partner_hub">Mitra / Hub</option>
              </select>
            </div>
            <div>
              <label htmlFor="pos-kind" className="block font-semibold">Kategori Transaksi</label>
              <select
                id="pos-kind"
                value={fulfillmentKind}
                onChange={(e) => setFulfillmentKind(e.target.value as HubPosFulfillmentKind)}
                className="mt-1 h-8 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2"
              >
                <option value="direct_sale">Penjualan Langsung</option>
                <option value="reseller_stock_purchase">Pembelian Stok Reseller</option>
                <option value="pickup_order">Pesanan Pickup</option>
                <option value="shipping_order">Pesanan Kirim</option>
              </select>
            </div>
          </div>

          {buyerType !== 'guest_customer' ? (
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Cari Member ID (mis. ID00002)"
                value={memberLookupInput}
                onChange={(e) => setMemberLookupInput(e.target.value.toUpperCase())}
                className="h-8 flex-1 rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 font-mono"
              />
              <Button type="button" variant="outline" size="sm" onClick={handleLookupMember}>
                Cek ID
              </Button>
            </div>
          ) : null}

          <div className="grid gap-2 sm:grid-cols-2">
            <input
              type="text"
              placeholder="Nama Pembeli"
              value={buyerName}
              onChange={(e) => setBuyerName(e.target.value)}
              className="h-8 rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
            />
            <input
              type="text"
              placeholder="No. HP (Opsional)"
              value={buyerPhone}
              onChange={(e) => setBuyerPhone(e.target.value)}
              className="h-8 rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
            />
          </div>

          <div className="divide-y divide-[#E7EBE8] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5">
            {cart.length === 0 ? (
              <p className="text-[#68716B] py-2">Klik produk di sebelah kiri untuk menambahkan ke transaksi POS.</p>
            ) : (
              cart.map((c) => (
                <div key={c.productId} className="flex items-center justify-between gap-2 py-1.5 tabular-nums">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#171A18] truncate">{c.name}</p>
                    <p className="text-[11px] text-[#68716B]">
                      {c.qty} × {formatCurrencyAmount(c.unitPrice, 'IDR')}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-[#174B3D]">
                      {formatCurrencyAmount(c.qty * c.unitPrice, 'IDR')}
                    </span>
                    <button
                      type="button"
                      aria-label={`Hapus ${c.name}`}
                      onClick={() => setCart((p) => p.filter((x) => x.productId !== c.productId))}
                      className="text-[#9F303F] p-1 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label htmlFor="pos-paymethod" className="block font-semibold">Metode Bayar</label>
              <select
                id="pos-paymethod"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="mt-1 h-8 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2"
              >
                {cashPaymentEnabled ? <option value="cash">Tunai (Cash di Hub)</option> : null}
                <option value="qris_manual">QRIS Resmi</option>
                <option value="bank_transfer">Transfer Bank</option>
              </select>
            </div>
            {paymentMethod === 'cash' && cashPaymentEnabled ? (
              <div>
                <label htmlFor="pos-cash" className="block font-semibold">Uang Diterima</label>
                <input
                  id="pos-cash"
                  type="number"
                  min={0}
                  value={cashReceived}
                  onChange={(e) => setCashReceived(e.target.value)}
                  placeholder={String(totalAmount)}
                  className="mt-1 h-8 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 tabular-nums"
                />
              </div>
            ) : null}
          </div>

          <input
            type="text"
            placeholder="Catatan struk (opsional)..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="h-8 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
          />

          <div className="flex items-center justify-between border-t border-[#E7EBE8] pt-3 text-sm font-bold tabular-nums">
            <span>Total Tagihan</span>
            <span className="text-[#174B3D]">{formatCurrencyAmount(totalAmount, 'IDR')}</span>
          </div>

          <Button
            type="button"
            variant="primary"
            className="w-full"
            disabled={submitting || cart.length === 0}
            onClick={handleCheckoutPos}
          >
            <Receipt className="h-4 w-4" aria-hidden="true" />
            <span>{submitting ? 'Memproses...' : 'Proses Transaksi POS & Cetak Struk'}</span>
          </Button>
        </Card>
      </div>

      {lastReceipt ? (
        <Card padding="lg" className="border-[#B9DBA0] bg-[#EAF6E5]/50">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE8D0] pb-3">
            <div>
              <p className="text-xs font-semibold text-[#174B3D]">STRUK RESMI POS DGOINKS HUB</p>
              <p className="font-mono text-base font-bold text-[#171A18]">{lastReceipt.receiptNumber}</p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cetak Struk</span>
            </Button>
          </div>
          <div className="mt-3 text-xs space-y-1 tabular-nums">
            <p>Hub: {lastReceipt.hubName} ({lastReceipt.hubCode})</p>
            <p>Pembeli: {lastReceipt.buyerName} {lastReceipt.buyerMemberId ? `(${lastReceipt.buyerMemberId})` : ''}</p>
            <p>Total: <strong>{formatCurrencyAmount(lastReceipt.totalAmount, 'IDR')}</strong> · Bayar: {lastReceipt.paymentMethod}</p>
            {lastReceipt.changeAmount > 0 ? (
              <p>Kembalian: {formatCurrencyAmount(lastReceipt.changeAmount, 'IDR')}</p>
            ) : null}
          </div>
        </Card>
      ) : null}
    </div>
  );
}

export function HubTransactionsPanel() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiFetch('/api/hub/transactions', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((d) => {
        if (active) setItems(Array.isArray(d.items) ? d.items : []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <Card padding="lg">
      <h3 className="font-display text-lg font-bold text-[#171A18]">Riwayat Transaksi Terpadu Hub</h3>
      {loading ? (
        <p className="mt-3 text-xs text-[#68716B]">Memuat riwayat transaksi Hub...</p>
      ) : items.length === 0 ? (
        <p className="mt-3 text-xs text-[#68716B]">Belum ada transaksi tercatat pada DGOINKS Hub ini.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAF8] border-b border-[#E7EBE8] text-[#68716B]">
              <tr>
                <th className="px-3 py-2 font-semibold">Nomor</th>
                <th className="px-3 py-2 font-semibold">Kategori</th>
                <th className="px-3 py-2 font-semibold">Pembeli</th>
                <th className="px-3 py-2 font-semibold">Metode</th>
                <th className="px-3 py-2 font-semibold text-right">Total</th>
                <th className="px-3 py-2 font-semibold text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7EBE8] tabular-nums">
              {items.map((t) => (
                <tr key={t.id}>
                  <td className="px-3 py-2 font-mono font-bold text-[#171A18]">{t.referenceNumber}</td>
                  <td className="px-3 py-2 text-[#68716B]">{t.category}</td>
                  <td className="px-3 py-2">{t.buyerName}</td>
                  <td className="px-3 py-2">{t.paymentMethod}</td>
                  <td className="px-3 py-2 text-right font-bold text-[#174B3D]">
                    {formatCurrencyAmount(t.totalAmount ?? 0, 'IDR')}
                  </td>
                  <td className="px-3 py-2 text-right">{t.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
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
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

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
    loadData();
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
      }),
    });
    const json = await res.json();
    setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'Pengiriman Hub diperbarui.' });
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
      }),
    });
    const json = await res.json();
    setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'Status Dropship diperbarui.' });
    if (res.ok) {
      await loadData();
      await onRefreshDashboard();
    }
  };

  const dsIds = new Set(dropshipOrders.map((d) => d.id));
  const directDeliveries = shippingOrders.filter((s) => !dsIds.has(s.orderId) && !s.isDropship);

  return (
    <div className="space-y-6">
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

      <Card padding="lg">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7EBE8] pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-[#171A18] flex items-center gap-2">
              <Truck className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
              <span>Manajemen Pengiriman & Resi DGOINKS Hub</span>
            </h3>
            <p className="mt-0.5 text-xs text-[#68716B]">
              Pengemasan, input kurir/nomor resi, dan penyelesaian pengantaran pesanan Guest & Member dari Hub ini.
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
          <p className="mt-4 text-xs text-[#68716B]">Belum ada pesanan pengiriman reguler pada Hub ini.</p>
        ) : (
          <div className="mt-4 space-y-3 text-xs">
            {directDeliveries.map((s) => {
              const latestFul = s.fulfillments?.[0];
              return (
                <div key={s.orderId} className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-[#171A18]">{s.orderNumber}</span> ·{' '}
                      <span className="text-[#68716B]">Penerima: {s.recipientName || '-'}</span>
                    </div>
                    <StatusBadge
                      tone={s.orderStatus === 'completed' ? 'success' : s.orderStatus === 'cancelled' ? 'error' : 'info'}
                      label={`${s.orderStatus}${latestFul?.trackingNumber ? ` · ${latestFul.courierName || 'Kurir'} ${latestFul.trackingNumber}` : ''}`}
                    />
                  </div>
                  {s.orderStatus !== 'completed' && s.orderStatus !== 'cancelled' ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        placeholder="Nama Kurir"
                        value={courierDraft[s.orderId] ?? latestFul?.courierName ?? ''}
                        onChange={(e) => setCourierDraft((p) => ({ ...p, [s.orderId]: e.target.value }))}
                        className="h-8 rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                      />
                      <input
                        type="text"
                        placeholder="No. Resi"
                        value={resiDraft[s.orderId] ?? latestFul?.trackingNumber ?? ''}
                        onChange={(e) => setResiDraft((p) => ({ ...p, [s.orderId]: e.target.value }))}
                        className="h-8 rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                      />
                      <Button type="button" variant="outline" size="sm" onClick={() => handleOrderStatus(s.orderId, 'packed')}>
                        Kemas
                      </Button>
                      <Button type="button" variant="primary" size="sm" onClick={() => handleOrderStatus(s.orderId, 'shipped')}>
                        Kirim
                      </Button>
                      {s.orderStatus === 'shipped' ? (
                        <Button type="button" variant="primary" size="sm" onClick={() => handleOrderStatus(s.orderId, 'completed')}>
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
        <Card padding="lg">
          <h4 className="font-display text-base font-bold text-[#171A18]">
            Pesanan Dropship Reseller (Tanpa Margin Pribadi Reseller)
          </h4>
          <div className="mt-4 space-y-3 text-xs">
            {dropshipOrders.map((o) => {
              const ds = o.dropshipStatus || 'NEW_ORDER';
              const paid = o.payment?.paymentStatus === 'paid';
              return (
                <div key={o.id} className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-[#171A18]">{o.orderNumber}</span> ·{' '}
                      <span className="text-[#68716B]">
                        Penerima: {o.shippingSnapshot?.recipientName || o.guestName || '-'} ({o.shippingSnapshot?.city || '-'})
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <StatusBadge tone={paid ? 'success' : 'warning'} label={paid ? 'PAID' : `BAYAR: ${o.payment?.paymentStatus ?? 'unpaid'}`} />
                      <StatusBadge tone={ds === 'DELIVERED' ? 'success' : ds === 'CANCELLED' ? 'error' : 'info'} label={ds} />
                    </div>
                  </div>
                  {!['DELIVERED', 'CANCELLED'].includes(ds) ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        placeholder="Kurir"
                        value={courierDraft[o.id] ?? ''}
                        onChange={(e) => setCourierDraft((p) => ({ ...p, [o.id]: e.target.value }))}
                        className="h-8 rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                      />
                      <input
                        type="text"
                        placeholder="No. Resi"
                        value={resiDraft[o.id] ?? ''}
                        onChange={(e) => setResiDraft((p) => ({ ...p, [o.id]: e.target.value }))}
                        className="h-8 rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                      />
                      {['NEW_ORDER', 'RESERVED'].includes(ds) ? (
                        <Button type="button" variant="outline" size="sm" onClick={() => handleDropshipStatus(o.id, 'PROCESSING')}>
                          Proses
                        </Button>
                      ) : null}
                      {['READY_TO_SHIP', 'PACKING', 'PROCESSING'].includes(ds) ? (
                        <Button type="button" variant="primary" size="sm" onClick={() => handleDropshipStatus(o.id, 'SHIPPED')}>
                          Kirim (SHIPPED)
                        </Button>
                      ) : null}
                      {ds === 'SHIPPED' ? (
                        <Button type="button" variant="primary" size="sm" onClick={() => handleDropshipStatus(o.id, 'DELIVERED')}>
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
  return <HubDeliveryOrdersPanel deliveryEnabled={true} dropshipEnabled={true} onRefreshDashboard={async () => {}} />;
}
