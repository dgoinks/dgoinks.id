import { CheckCircle2, PackageCheck, Truck, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatCurrencyAmount } from '../../shared/ecosystem';
import { formatResellerStockPoStatusLabel } from '../../shared/resellerHybrid';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface ResellerStockPoItem {
  id: string;
  productNameSnapshot: string;
  variantNameSnapshot: string | null;
  skuSnapshot: string | null;
  resellerPriceSnapshot: number;
  quantityOrdered: number;
  quantityReceived: number;
  lineTotalAmount: number;
}

interface ResellerStockPoRow {
  id: string;
  poNumber: string;
  resellerBusinessName: string;
  resellerPartnerCode: string;
  sourceWarehouseName: string;
  sourceTier: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  paymentReference: string | null;
  courierName: string | null;
  trackingNumber: string | null;
  totalAmount: number;
  currency: string;
  createdAt: string;
  items: ResellerStockPoItem[];
}

interface ResellerStockOrdersQueuePanelProps {
  onPublicDataChanged?: () => Promise<void>;
}

export function ResellerStockOrdersQueuePanel({
  onPublicDataChanged,
}: ResellerStockOrdersQueuePanelProps) {
  const { language, bi } = useLocalizedCopy();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<ResellerStockPoRow[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [courierDrafts, setCourierDrafts] = useState<Record<string, string>>({});
  const [trackingDrafts, setTrackingDrafts] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const loadPos = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/operations/reseller-stock-orders', {
        credentials: 'same-origin',
      });
      const data = await res.json();
      setRows(Array.isArray(data.items) ? data.items : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPos();
  }, [loadPos]);

  const handleTransition = async (
    poId: string,
    status: 'paid_verified' | 'dispatched' | 'cancelled'
  ) => {
    setBusyId(poId);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/operations/reseller-stock-orders/${poId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          status,
          courierName: courierDrafts[poId]?.trim() || undefined,
          trackingNumber: trackingDrafts[poId]?.trim() || undefined,
        }),
      });
      const data = await res.json();
      setFeedback({
        tone: res.ok ? 'ok' : 'err',
        text: data.message ?? bi('Status PO stok reseller diperbarui.', 'Stock PO updated.'),
      });
      if (res.ok) {
        await loadPos();
        if (onPublicDataChanged) await onPublicDataChanged();
      }
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return <LoadingState rows={3} />;
  }

  return (
    <Card padding="lg">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold text-[#17211B]">
            {bi('Antrean PO Pembelian Stok Reseller (Own Stock)', 'Reseller Own-Stock Purchase Orders Queue')}
          </h2>
          <p className="mt-0.5 text-xs text-[#5A695E]">
            {bi(
              'Verifikasi pembayaran dan kirim barang ke reseller. Stok baru tercatat sebagai milik reseller setelah reseller mengonfirmasi penerimaan.',
              'Verify payment and dispatch stock to resellers. Stock only enters reseller ownership after reseller confirms receipt.'
            )}
          </p>
        </div>
      </div>

      {feedback ? (
        <div
          role="status"
          className={`mt-4 rounded-[12px] border px-4 py-3 text-xs font-medium ${
            feedback.tone === 'ok'
              ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#28643B]'
              : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      <div className="mt-4">
        {rows.length === 0 ? (
          <EmptyState
            title={bi('Belum Ada PO Pembelian Stok Reseller', 'No Reseller Stock POs Yet')}
            description={bi(
              'Pesanan pembelian Own Stock yang dibuat reseller dari gudang pusat, distributor, atau Hub akan tampil di sini.',
              'Own-Stock purchase orders placed by resellers against HQ, Distributor, or Hub warehouses appear here.'
            )}
          />
        ) : (
          <div className="space-y-4">
            {rows.map((po) => {
              const tone =
                po.status === 'received'
                  ? 'success'
                  : po.status === 'cancelled'
                    ? 'error'
                    : po.status === 'dispatched' || po.status === 'paid_verified'
                      ? 'info'
                      : 'warning';
              return (
                <div
                  key={po.id}
                  className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <PackageCheck className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                        <span className="font-mono text-sm font-bold text-[#17211B]">
                          {po.poNumber}
                        </span>
                        <span className="text-xs font-semibold text-[#28643B]">
                          {po.resellerBusinessName} ({po.resellerPartnerCode})
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#5A695E]">
                        {bi('Sumber:', 'Source:')} {po.sourceWarehouseName} · {po.createdAt.slice(0, 16).replace('T', ' ')}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-[#5A695E]">
                        {bi('Ref Bayar:', 'Pay Ref:')} {po.paymentReference ?? bi('Belum dikirim reseller', 'Not submitted')}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <StatusBadge
                        tone={tone}
                        label={formatResellerStockPoStatusLabel(po.status, language)}
                      />
                      <span className="font-display text-sm font-bold tabular-nums text-[#28643B]">
                        {formatCurrencyAmount(po.totalAmount, po.currency)}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3 text-xs space-y-1">
                    {po.items.map((it) => (
                      <div key={it.id} className="flex items-center justify-between gap-2">
                        <span>
                          <strong>{it.quantityOrdered}×</strong> {it.productNameSnapshot}
                          {it.variantNameSnapshot ? ` (${it.variantNameSnapshot})` : ''}
                        </span>
                        <span className="tabular-nums font-medium">
                          {formatCurrencyAmount(it.lineTotalAmount, po.currency)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {po.status !== 'received' && po.status !== 'cancelled' ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {po.paymentStatus === 'paid' && po.status === 'paid_verified' ? (
                        <div className="flex flex-wrap items-center gap-2 flex-1">
                          <input
                            type="text"
                            placeholder={bi('Jasa kurir / ambil di gudang', 'Courier / self-pickup')}
                            value={courierDrafts[po.id] ?? po.courierName ?? ''}
                            onChange={(e) =>
                              setCourierDrafts((p) => ({ ...p, [po.id]: e.target.value }))
                            }
                            className="h-9 rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                          />
                          <input
                            type="text"
                            placeholder={bi('Nomor resi / surat jalan', 'Tracking / handover ref')}
                            value={trackingDrafts[po.id] ?? po.trackingNumber ?? ''}
                            onChange={(e) =>
                              setTrackingDrafts((p) => ({ ...p, [po.id]: e.target.value }))
                            }
                            className="h-9 rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                          />
                        </div>
                      ) : (
                        <div />
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {po.paymentStatus !== 'paid' ? (
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={busyId === po.id}
                            onClick={() => handleTransition(po.id, 'paid_verified')}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{bi('Verifikasi Pembayaran', 'Verify Payment')}</span>
                          </Button>
                        ) : null}

                        {po.status === 'paid_verified' ? (
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={busyId === po.id}
                            onClick={() => handleTransition(po.id, 'dispatched')}
                          >
                            <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{bi('Kirim / Siap Diambil', 'Mark Dispatched / Ready')}</span>
                          </Button>
                        ) : null}

                        {po.status !== 'dispatched' ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busyId === po.id}
                            className="text-[#9F303F]"
                            onClick={() => handleTransition(po.id, 'cancelled')}
                          >
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{bi('Batalkan & Lepas Reservasi', 'Cancel & Release')}</span>
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  );
}
