import { AlertTriangle, Boxes, CheckCircle2, ClipboardCheck, PackagePlus, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { normalizeHubProcurementStatus } from '../../../shared/dgoinksHub';
import { formatCurrencyAmount } from '../../../shared/ecosystem';
import { apiFetch } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { StatusBadge } from '../../ui/StatusBadge';

export function HubInventoryPanel({ onRefreshDashboard }: { onRefreshDashboard: () => Promise<void> }) {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [thresholdDrafts, setThresholdDrafts] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const invRes = await apiFetch('/api/hub/inventory', { credentials: 'same-origin' });
      const invJson = await invRes.json();
      setItems(Array.isArray(invJson.items) ? invJson.items : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveThreshold = async (item: any) => {
    const val = Number(thresholdDrafts[item.id] ?? item.minStockThreshold);
    const res = await apiFetch('/api/hub/inventory/threshold', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        productId: item.productId,
        variantId: item.variantId ?? null,
        minStockThreshold: val,
      }),
    });
    const json = await res.json();
    setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'Tersimpan.' });
    if (res.ok) {
      await loadAll();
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
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7EBE8] pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-[#171A18] flex items-center gap-2">
              <Boxes className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
              <span>Inventaris Mini Warehouse Hub</span>
            </h3>
            <p className="mt-0.5 text-xs text-[#68716B]">
              Saldo stok tersedia, dicadangkan (reserved), rusak/karantina, batch/kedaluwarsa, dan batas minimum.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={loadAll}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Muat Ulang</span>
          </Button>
        </div>

        {loading ? (
          <p className="mt-4 text-xs text-[#68716B]">Memuat saldo inventaris Hub...</p>
        ) : items.length === 0 ? (
          <p className="mt-4 text-xs text-[#68716B]">
            Belum ada saldo stok di gudang Hub ini. Buat Pengadaan Stok ke Pusat dan konfirmasi Penerimaan Barang terlebih dahulu.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAF8] border-b border-[#E7EBE8] text-[#68716B]">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Produk & SKU</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Tersedia</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Dicadangkan</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Rusak</th>
                  <th className="px-3 py-2.5 font-semibold">Batch / Expiry</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Min. Stok</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7EBE8] tabular-nums">
                {items.map((it) => (
                  <tr key={it.id}>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-[#171A18]">{it.productName}</p>
                      <p className="font-mono text-[11px] text-[#68716B]">
                        {it.variantSku || it.productSku}
                        {it.variantName ? ` · ${it.variantName}` : ''}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold text-[#174B3D]">
                      {it.quantityAvailable}
                    </td>
                    <td className="px-3 py-2.5 text-right text-[#68716B]">{it.quantityReserved}</td>
                    <td className="px-3 py-2.5 text-right text-[#9F303F]">{it.quantityUnsellable}</td>
                    <td className="px-3 py-2.5 text-[#68716B]">
                      {it.batchCode || it.expiryDate
                        ? `${it.batchCode || '-'} · ${it.expiryDate || '-'}`
                        : '-'}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Batas minimum stok ${it.productName}`}
                          value={thresholdDrafts[it.id] ?? String(it.minStockThreshold)}
                          onChange={(e) =>
                            setThresholdDrafts((prev) => ({ ...prev, [it.id]: e.target.value }))
                          }
                          className="w-16 rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2 py-1 text-right text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveThreshold(it)}
                          className="rounded-[8px] border border-[#E7EBE8] px-2 py-1 text-[11px] font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                        >
                          Simpan
                        </button>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <StatusBadge
                        tone={it.isLowStock ? 'error' : 'success'}
                        label={it.isLowStock ? 'Stok Rendah' : 'Aman'}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export function HubStockOpnamePanel({ onRefreshDashboard }: { onRefreshDashboard: () => Promise<void> }) {
  const [items, setItems] = useState<any[]>([]);
  const [opnames, setOpnames] = useState<any[]>([]);
  const [corrections, setCorrections] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [selectedProductId, setSelectedProductId] = useState('');
  const [physicalQty, setPhysicalQty] = useState('0');
  const [opnameNotes, setOpnameNotes] = useState('');
  const [requestCorrection, setRequestCorrection] = useState(true);

  const [corrProductId, setCorrProductId] = useState('');
  const [corrDelta, setCorrDelta] = useState('0');
  const [corrBucket, setCorrBucket] = useState<'available' | 'unsellable'>('available');
  const [corrReason, setCorrReason] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [invRes, opnRes, corRes] = await Promise.all([
        apiFetch('/api/hub/inventory', { credentials: 'same-origin' }),
        apiFetch('/api/hub/stock-opnames', { credentials: 'same-origin' }),
        apiFetch('/api/hub/stock-corrections', { credentials: 'same-origin' }),
      ]);
      const [invJson, opnJson, corJson] = await Promise.all([
        invRes.json(),
        opnRes.json(),
        corRes.json(),
      ]);
      const invList = Array.isArray(invJson.items) ? invJson.items : [];
      setItems(invList);
      setOpnames(Array.isArray(opnJson.items) ? opnJson.items : []);
      setCorrections(Array.isArray(corJson.items) ? corJson.items : []);
      if (invList.length > 0) {
        setSelectedProductId((p) => p || invList[0].productId);
        setCorrProductId((p) => p || invList[0].productId);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRecordOpname = async (e: React.FormEvent) => {
    e.preventDefault();
    const matched = items.find((i) => i.productId === selectedProductId);
    const res = await apiFetch('/api/hub/stock-opnames', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        productId: selectedProductId,
        variantId: matched?.variantId ?? null,
        physicalCountedQty: Number(physicalQty),
        notes: opnameNotes,
        requestCorrection,
      }),
    });
    const json = await res.json();
    setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'Stock opname dicatat.' });
    if (res.ok) {
      setOpnameNotes('');
      await loadAll();
      await onRefreshDashboard();
    }
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    const matched = items.find((i) => i.productId === corrProductId);
    const res = await apiFetch('/api/hub/stock-corrections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        productId: corrProductId,
        variantId: matched?.variantId ?? null,
        deltaQty: Number(corrDelta),
        targetBucket: corrBucket,
        reason: corrReason,
      }),
    });
    const json = await res.json();
    setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'Pengajuan dikirim.' });
    if (res.ok) {
      setCorrReason('');
      setCorrDelta('0');
      await loadAll();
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

      {loading ? (
        <Card padding="lg">
          <p className="text-xs text-[#68716B]">Memuat data Stock Opname Hub...</p>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card padding="lg">
            <h4 className="font-display text-base font-bold text-[#171A18] flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
              <span>Stock Opname Berkala Hub</span>
            </h4>
            <p className="mt-0.5 text-xs text-[#68716B]">
              Bandingkan stok fisik rak dengan stok sistem. Jika ada selisih, sistem mengirim pengajuan koreksi ke Admin.
            </p>
            <form onSubmit={handleRecordOpname} className="mt-4 space-y-3 text-xs">
              <div>
                <label htmlFor="opname-prod" className="block font-semibold text-[#171A18]">
                  Pilih Produk
                </label>
                <select
                  id="opname-prod"
                  value={selectedProductId}
                  onChange={(e) => setSelectedProductId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                >
                  {items.map((it) => (
                    <option key={it.id} value={it.productId}>
                      {it.productName} (Sistem: {it.quantityAvailable})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="opname-qty" className="block font-semibold text-[#171A18]">
                  Jumlah Hitung Fisik
                </label>
                <input
                  id="opname-qty"
                  type="number"
                  min={0}
                  required
                  value={physicalQty}
                  onChange={(e) => setPhysicalQty(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                />
              </div>
              <div>
                <label htmlFor="opname-notes" className="block font-semibold text-[#171A18]">
                  Catatan Opname
                </label>
                <input
                  id="opname-notes"
                  type="text"
                  value={opnameNotes}
                  onChange={(e) => setOpnameNotes(e.target.value)}
                  placeholder="Nomor rak atau keterangan selisih..."
                  className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requestCorrection}
                  onChange={(e) => setRequestCorrection(e.target.checked)}
                  className="accent-[#174B3D]"
                />
                <span>Ajukan permintaan koreksi stok ke Admin jika terdapat selisih</span>
              </label>
              <Button type="submit" variant="primary" size="sm" disabled={items.length === 0}>
                Catat Stock Opname
              </Button>
            </form>

            {opnames.length > 0 ? (
              <div className="mt-4 divide-y divide-[#E7EBE8] border-t border-[#E7EBE8] pt-3 text-xs">
                {opnames.slice(0, 8).map((o) => (
                  <div key={o.id} className="flex items-center justify-between py-2">
                    <div>
                      <p className="font-mono font-bold text-[#171A18]">{o.opnameNumber}</p>
                      <p className="text-[#68716B]">{o.productName}</p>
                    </div>
                    <div className="text-right tabular-nums">
                      <p>
                        Fisik {o.physicalCountedQty} vs Sistem {o.systemAvailableQty} (
                        <strong>{o.varianceQty >= 0 ? `+${o.varianceQty}` : o.varianceQty}</strong>)
                      </p>
                      <p className="text-[11px] text-[#68716B]">{o.status}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </Card>

          <Card padding="lg">
            <h4 className="font-display text-base font-bold text-[#171A18] flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-[#8F5810]" aria-hidden="true" />
              <span>Ajukan Koreksi Stok (Perlu Persetujuan Admin)</span>
            </h4>
            <p className="mt-0.5 text-xs text-[#68716B]">
              Hub tidak dapat mengubah saldo stok secara sepihak. Semua penyesuaian menunggu persetujuan Administrator.
            </p>
            <form onSubmit={handleSubmitCorrection} className="mt-4 space-y-3 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="corr-prod" className="block font-semibold text-[#171A18]">
                    Produk
                  </label>
                  <select
                    id="corr-prod"
                    value={corrProductId}
                    onChange={(e) => setCorrProductId(e.target.value)}
                    className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                  >
                    {items.map((it) => (
                      <option key={it.id} value={it.productId}>
                        {it.productName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="corr-bucket" className="block font-semibold text-[#171A18]">
                    Kategori Stok
                  </label>
                  <select
                    id="corr-bucket"
                    value={corrBucket}
                    onChange={(e) => setCorrBucket(e.target.value as 'available' | 'unsellable')}
                    className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                  >
                    <option value="available">Stok Siap Jual (Available)</option>
                    <option value="unsellable">Stok Rusak / Karantina</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="corr-delta" className="block font-semibold text-[#171A18]">
                  Selisih Penyesuaian (misal -2 atau +5)
                </label>
                <input
                  id="corr-delta"
                  type="number"
                  required
                  value={corrDelta}
                  onChange={(e) => setCorrDelta(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                />
              </div>
              <div>
                <label htmlFor="corr-reason" className="block font-semibold text-[#171A18]">
                  Alasan Resmi Penyesuaian (Min 5 karakter) *
                </label>
                <input
                  id="corr-reason"
                  type="text"
                  required
                  value={corrReason}
                  onChange={(e) => setCorrReason(e.target.value)}
                  placeholder="Contoh: Kemasan bocor saat penanganan di rak gudang Hub"
                  className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                />
              </div>
              <Button type="submit" variant="outline" size="sm" disabled={items.length === 0}>
                Kirim Permintaan Koreksi ke Admin
              </Button>
            </form>

            {corrections.length > 0 ? (
              <div className="mt-4 divide-y divide-[#E7EBE8] border-t border-[#E7EBE8] pt-3 text-xs">
                {corrections.slice(0, 8).map((c) => (
                  <div key={c.id} className="flex items-center justify-between py-2">
                    <div>
                      <p className="font-mono font-bold text-[#171A18]">
                        {c.correctionNumber} · {c.productName}
                      </p>
                      <p className="text-[#68716B]">{c.reason}</p>
                    </div>
                    <StatusBadge
                      tone={
                        c.status === 'approved_applied'
                          ? 'success'
                          : c.status === 'rejected'
                            ? 'error'
                            : 'warning'
                      }
                      label={`${c.deltaQty >= 0 ? `+${c.deltaQty}` : c.deltaQty} · ${c.status}`}
                    />
                  </div>
                ))}
              </div>
            ) : null}
          </Card>
        </div>
      )}
    </div>
  );
}

const CANCELLABLE_PO_STAGES = new Set([
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'REVISION_REQUIRED',
  'APPROVED',
  'PAYMENT_PENDING',
  'PAYMENT_VERIFIED',
  'PROCESSING',
  'READY_TO_SHIP',
]);

export function HubProcurementPanel({
  mode = 'procure',
  onRefreshDashboard,
}: {
  mode?: 'procure' | 'history';
  onRefreshDashboard: () => Promise<void>;
}) {
  const [sources, setSources] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [selectedSourceKey, setSelectedSourceKey] = useState('');
  const [selectedProdId, setSelectedProdId] = useState('');
  const [qty, setQty] = useState('10');
  const [payTerms, setPayTerms] = useState<'prepaid' | 'credit_terms'>('prepaid');
  const [notes, setNotes] = useState('');
  const [payRefDrafts, setPayRefDrafts] = useState<Record<string, string>>({});
  const [revisionNoteDrafts, setRevisionNoteDrafts] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const loadData = useCallback(async () => {
    const [srcRes, catRes, poRes] = await Promise.all([
      apiFetch('/api/hub/procurement/sources', { credentials: 'same-origin' }),
      apiFetch('/api/hub/catalog', { credentials: 'same-origin' }),
      apiFetch('/api/hub/procurement', { credentials: 'same-origin' }),
    ]);
    const [srcJson, catJson, poJson] = await Promise.all([
      srcRes.json(),
      catRes.json(),
      poRes.json(),
    ]);
    const srcs = Array.isArray(srcJson.sources) ? srcJson.sources : [];
    const cats = Array.isArray(catJson.items) ? catJson.items : [];
    setSources(srcs);
    setCatalog(cats);
    setOrders(Array.isArray(poJson.items) ? poJson.items : []);
    if (srcs.length > 0 && !selectedSourceKey) {
      setSelectedSourceKey(`${srcs[0].sourceType}::${srcs[0].sourceWarehouseId ?? srcs[0].warehouseId ?? 'wh-main-central'}`);
    }
    if (cats.length > 0 && !selectedProdId) {
      const firstConfigured = cats.find((p: any) => p.pricing?.hubPriceConfigured && p.pricing?.hubPrice > 0);
      setSelectedProdId(firstConfigured?.id ?? cats[0].id);
    }
  }, [selectedSourceKey, selectedProdId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedProduct = catalog.find((p) => p.id === selectedProdId) ?? null;
  const selectedProductHasHubPrice = Boolean(
    selectedProduct?.pricing?.hubPriceConfigured && selectedProduct?.pricing?.hubPrice > 0
  );

  const handleSubmitPo = async (saveAsDraft: boolean) => {
    setFeedback(null);
    const chosen =
      sources.find(
        (s) =>
          `${s.sourceType}::${s.sourceWarehouseId ?? s.warehouseId ?? 'wh-main-central'}` ===
          selectedSourceKey
      ) ?? sources[0];
    if (!chosen) {
      setFeedback({ type: 'error', message: 'Sumber pasokan Gudang Pusat belum tersedia.' });
      return;
    }
    if (!selectedProductHasHubPrice) {
      setFeedback({
        type: 'error',
        message: 'Harga beli khusus DGOINKS Hub untuk produk ini belum ditetapkan oleh Admin Perusahaan.',
      });
      return;
    }

    const res = await apiFetch('/api/hub/procurement', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        sourceType: 'hq',
        sourceWarehouseId: chosen.sourceWarehouseId ?? chosen.warehouseId ?? 'wh-main-central',
        paymentMethod: 'bank_transfer',
        paymentTerms: payTerms,
        saveAsDraft,
        notes,
        items: [{ productId: selectedProdId, quantity: Number(qty) }],
      }),
    });
    const json = await res.json();
    setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'Pengadaan dikirim.' });
    if (res.ok) {
      setNotes('');
      await loadData();
      await onRefreshDashboard();
    }
  };

  const handleResubmitPo = async (poId: string) => {
    setFeedback(null);
    const res = await apiFetch(`/api/hub/procurement/${encodeURIComponent(poId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        submit: true,
        notes: revisionNoteDrafts[poId] !== undefined ? revisionNoteDrafts[poId] : undefined,
      }),
    });
    const json = await res.json();
    setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'PO dikirim ulang.' });
    if (res.ok) {
      await loadData();
      await onRefreshDashboard();
    }
  };

  const handleCancelPo = async (poId: string) => {
    setFeedback(null);
    const res = await apiFetch(`/api/hub/procurement/${encodeURIComponent(poId)}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ reason: 'Dibatalkan oleh DGOINKS Hub sebelum pengiriman' }),
    });
    const json = await res.json();
    setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'PO dibatalkan.' });
    if (res.ok) {
      await loadData();
      await onRefreshDashboard();
    }
  };

  const handleSendPayRef = async (poId: string) => {
    const ref = payRefDrafts[poId] ?? '';
    const res = await apiFetch(`/api/hub/procurement/${encodeURIComponent(poId)}/payment-reference`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ paymentReference: ref }),
    });
    const json = await res.json();
    setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'Tersimpan.' });
    if (res.ok) await loadData();
  };

  const getStatusTone = (st: string) => {
    if (['RECEIVED', 'COMPLETED'].includes(st)) return 'success' as const;
    if (['REJECTED', 'CANCELLED', 'REVISION_REQUIRED'].includes(st)) return 'error' as const;
    if (['SHIPPED', 'PARTIALLY_RECEIVED', 'PAYMENT_VERIFIED', 'APPROVED'].includes(st)) return 'info' as const;
    return 'warning' as const;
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

      {mode === 'procure' ? (
        <Card padding="lg">
          <h3 className="font-display text-lg font-bold text-[#171A18] flex items-center gap-2">
            <PackagePlus className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
            <span>Pengadaan Stok Resmi Hub (Langsung ke Pusat PT AINK JAYA SEJAHTERA)</span>
          </h3>
          <p className="mt-0.5 text-xs text-[#68716B]">
            Sesuai kebijakan resmi DGOINKS, seluruh pengadaan stok Hub bersumber langsung dari Perusahaan Pusat menggunakan Harga Beli Hub resmi.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSubmitPo(false);
            }}
            className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs"
          >
            <div className="lg:col-span-2">
              <label htmlFor="hub-po-source" className="block font-semibold text-[#171A18]">
                Sumber Pasokan Resmi (Pusat) *
              </label>
              <select
                id="hub-po-source"
                value={selectedSourceKey}
                onChange={(e) => setSelectedSourceKey(e.target.value)}
                className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
              >
                {sources.map((s) => {
                  const k = `${s.sourceType}::${s.sourceWarehouseId ?? s.warehouseId ?? 'wh-main-central'}`;
                  return (
                    <option key={k} value={k}>
                      {s.label}
                    </option>
                  );
                })}
              </select>
            </div>
            <div>
              <label htmlFor="hub-po-prod" className="block font-semibold text-[#171A18]">
                Produk *
              </label>
              <select
                id="hub-po-prod"
                value={selectedProdId}
                onChange={(e) => setSelectedProdId(e.target.value)}
                className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
              >
                {catalog.map((p) => {
                  const hasHub = Boolean(p.pricing?.hubPriceConfigured && p.pricing?.hubPrice > 0);
                  return (
                    <option key={p.id} value={p.id}>
                      {p.name}{' '}
                      {hasHub
                        ? `(${formatCurrencyAmount(p.pricing.hubPrice, 'IDR')})`
                        : '(Harga Hub Belum Ditetapkan)'}
                    </option>
                  );
                })}
              </select>
            </div>
            <div>
              <label htmlFor="hub-po-qty" className="block font-semibold text-[#171A18]">
                Kuantitas (Unit) *
              </label>
              <input
                id="hub-po-qty"
                type="number"
                min={1}
                required
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
              />
            </div>
            <div>
              <label htmlFor="hub-po-terms" className="block font-semibold text-[#171A18]">
                Skema Pembayaran
              </label>
              <select
                id="hub-po-terms"
                value={payTerms}
                onChange={(e) => setPayTerms(e.target.value as 'prepaid' | 'credit_terms')}
                className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
              >
                <option value="prepaid">Prepaid (Lunas Sebelum Kirim)</option>
                <option value="credit_terms">Termin Perusahaan (Persetujuan Admin)</option>
              </select>
            </div>
            <div className="lg:col-span-3">
              <label htmlFor="hub-po-notes" className="block font-semibold text-[#171A18]">
                Catatan Pengadaan
              </label>
              <input
                id="hub-po-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Kebutuhan restock mingguan Hub..."
                className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
              />
            </div>

            {selectedProduct && !selectedProductHasHubPrice ? (
              <div className="sm:col-span-2 lg:col-span-4 rounded-[10px] border border-[#F4CCD1] bg-[#FCEEEF] px-3 py-2 text-[#9F303F]">
                Produk <strong>{selectedProduct.name}</strong> belum memiliki harga resmi pengadaan Hub (tier hub). Silakan pilih produk lain atau hubungi Administrator Pusat.
              </div>
            ) : null}

            <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap gap-2">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={!selectedProdId || !selectedProductHasHubPrice}
              >
                Kirim Pengadaan ke Pusat
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!selectedProdId || !selectedProductHasHubPrice}
                onClick={() => handleSubmitPo(true)}
              >
                Simpan sebagai Draft PO
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      <Card padding="lg">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-display text-base font-bold text-[#171A18]">
              {mode === 'history' ? 'Riwayat & Status 15-Tahap Purchase Order Hub' : 'Daftar Pengadaan Stok Hub Terbaru'}
            </h4>
            <p className="text-xs text-[#68716B]">
              Pantau pengajuan, revisi, verifikasi pembayaran, pengiriman Pusat, dan nomor resi.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={loadData}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Segarkan</span>
          </Button>
        </div>

        {orders.length === 0 ? (
          <p className="mt-3 text-xs text-[#68716B]">Belum ada dokumen Purchase Order pengadaan stok Hub.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {orders.map((po) => {
              const st = normalizeHubProcurementStatus(po.status);
              const canEditOrResubmit = st === 'DRAFT' || st === 'REVISION_REQUIRED';
              const canCancel = CANCELLABLE_PO_STAGES.has(st);
              return (
                <div key={po.id} className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 text-xs space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-[#171A18]">{po.poNumber}</span> ·{' '}
                      <span className="text-[#68716B]">{po.sourceLabelSnapshot}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge tone={getStatusTone(st)} label={`${st} (${po.paymentStatus})`} />
                      <span className="font-bold tabular-nums text-[#174B3D]">
                        {formatCurrencyAmount(po.totalAmount, po.currency)}
                      </span>
                    </div>
                  </div>

                  {Array.isArray(po.items) && po.items.length > 0 ? (
                    <div className="rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] p-2 space-y-1 tabular-nums">
                      {po.items.map((it: any) => (
                        <div key={it.id} className="flex flex-wrap justify-between gap-2">
                          <span className="font-medium text-[#171A18]">{it.productNameSnapshot}</span>
                          <span className="text-[#68716B]">
                            Dipesan: <strong>{it.quantityOrdered}</strong> · Dikirim: <strong>{it.quantityShipped ?? 0}</strong> · Diterima:{' '}
                            <strong>{it.quantityReceived ?? 0}</strong>
                            {it.batchCode ? ` · Batch ${it.batchCode}` : ''}
                            {it.expiryDate ? ` · Exp ${it.expiryDate}` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {po.revisionNotes ? (
                    <p className="rounded-[8px] border border-[#F4CCD1] bg-[#FCEEEF] px-2.5 py-1.5 text-[#9F303F]">
                      Catatan Revisi Admin: {po.revisionNotes}
                    </p>
                  ) : null}

                  {po.courierName || po.trackingNumber ? (
                    <p className="text-[#174B3D]">
                      Pengiriman Pusat: {po.courierName || '-'} · Resi:{' '}
                      <span className="font-mono font-semibold">{po.trackingNumber || '-'}</span>
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {canEditOrResubmit ? (
                      <>
                        <input
                          type="text"
                          value={revisionNoteDrafts[po.id] ?? po.notes ?? ''}
                          onChange={(e) => setRevisionNoteDrafts((p) => ({ ...p, [po.id]: e.target.value }))}
                          placeholder="Catatan revisi / pembaruan..."
                          className="h-8 flex-1 min-w-[180px] rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                        />
                        <Button type="button" variant="primary" size="sm" onClick={() => handleResubmitPo(po.id)}>
                          {st === 'DRAFT' ? 'Ajukan ke Pusat' : 'Kirim Ulang Revisi'}
                        </Button>
                      </>
                    ) : null}

                    {po.paymentStatus !== 'PAID' && !['REJECTED', 'CANCELLED', 'COMPLETED'].includes(st) ? (
                      <>
                        <input
                          type="text"
                          value={payRefDrafts[po.id] ?? po.paymentReference ?? ''}
                          onChange={(e) => setPayRefDrafts((p) => ({ ...p, [po.id]: e.target.value }))}
                          placeholder="No. Referensi Pembayaran..."
                          className="h-8 flex-1 min-w-[180px] rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                        />
                        <Button type="button" variant="outline" size="sm" onClick={() => handleSendPayRef(po.id)}>
                          Kirim Ref. Bayar
                        </Button>
                      </>
                    ) : null}

                    {canCancel ? (
                      <Button type="button" variant="outline" size="sm" onClick={() => handleCancelPo(po.id)}>
                        Batalkan PO
                      </Button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

export function HubGoodsReceivingPanel({ onRefreshDashboard }: { onRefreshDashboard: () => Promise<void> }) {
  const [procOrders, setProcOrders] = useState<any[]>([]);
  const [receipts, setReceipts] = useState<any[]>([]);
  const [selectedPoId, setSelectedPoId] = useState('');
  const [goodQtys, setGoodQtys] = useState<Record<string, string>>({});
  const [damagedQtys, setDamagedQtys] = useState<Record<string, string>>({});
  const [batchCodes, setBatchCodes] = useState<Record<string, string>>({});
  const [expiryDates, setExpiryDates] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    const [poRes, grnRes] = await Promise.all([
      apiFetch('/api/hub/procurement', { credentials: 'same-origin' }),
      apiFetch('/api/hub/goods-receipts', { credentials: 'same-origin' }),
    ]);
    const [poJson, grnJson] = await Promise.all([poRes.json(), grnRes.json()]);
    const allPos = Array.isArray(poJson.items) ? poJson.items : [];
    const receivable = allPos.filter((p: any) =>
      ['SHIPPED', 'PARTIALLY_RECEIVED'].includes(normalizeHubProcurementStatus(p.status))
    );
    setProcOrders(receivable);
    setReceipts(Array.isArray(grnJson.items) ? grnJson.items : []);
    if (receivable.length > 0 && !receivable.some((p: any) => p.id === selectedPoId)) {
      setSelectedPoId(receivable[0].id);
    }
  }, [selectedPoId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedPo = procOrders.find((p) => p.id === selectedPoId) ?? null;

  const handleConfirmGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPo) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const lines = (selectedPo.items ?? []).map((it: any) => {
        const ceiling = it.quantityShipped > 0 ? it.quantityShipped : it.quantityOrdered;
        const remaining = Math.max(0, ceiling - (it.quantityReceived ?? 0));
        const good = Number(goodQtys[it.id] ?? remaining);
        const damaged = Number(damagedQtys[it.id] ?? 0);
        return {
          procurementItemId: it.id,
          productId: it.productId,
          variantId: it.variantId ?? null,
          quantityExpected: remaining,
          quantityReceivedGood: good,
          quantityDamaged: damaged,
          batchCode: batchCodes[it.id] ?? it.batchCode ?? null,
          expiryDate: expiryDates[it.id] ?? it.expiryDate ?? null,
        };
      });

      const res = await apiFetch('/api/hub/goods-receipts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          procurementOrderId: selectedPo.id,
          idempotencyKey: `grn-${selectedPo.id}-${Date.now()}`,
          notes,
          items: lines,
        }),
      });
      const json = await res.json();
      setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'Penerimaan dicatat.' });
      if (res.ok) {
        setNotes('');
        await loadData();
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

      <Card padding="lg">
        <h3 className="font-display text-lg font-bold text-[#171A18]">
          Konfirmasi Penerimaan Barang Hub (Goods Receiving)
        </h3>
        <p className="mt-0.5 text-xs text-[#68716B]">
          Stok baru masuk ke saldo tersedia Hub setelah penerimaan dikonfirmasi. Barang rusak dicatat terpisah dan selisih dilaporkan ke Admin.
        </p>

        {procOrders.length === 0 ? (
          <p className="mt-4 text-xs text-[#68716B]">
            Tidak ada dokumen pengadaan berstatus SHIPPED atau PARTIALLY_RECEIVED yang menunggu penerimaan saat ini.
          </p>
        ) : (
          <form onSubmit={handleConfirmGrn} className="mt-4 space-y-4 text-xs">
            <div>
              <label htmlFor="grn-po-select" className="block font-semibold text-[#171A18]">
                Pilih Dokumen Pengadaan Dikirim
              </label>
              <select
                id="grn-po-select"
                value={selectedPoId}
                onChange={(e) => setSelectedPoId(e.target.value)}
                className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
              >
                {procOrders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.poNumber} · {p.sourceLabelSnapshot} ({normalizeHubProcurementStatus(p.status)})
                  </option>
                ))}
              </select>
            </div>

            {selectedPo ? (
              <div className="space-y-2">
                {(selectedPo.items ?? []).map((it: any) => {
                  const ceiling = it.quantityShipped > 0 ? it.quantityShipped : it.quantityOrdered;
                  const remaining = Math.max(0, ceiling - (it.quantityReceived ?? 0));
                  return (
                    <div
                      key={it.id}
                      className="grid gap-3 sm:grid-cols-6 items-center rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-3"
                    >
                      <div className="sm:col-span-2">
                        <p className="font-semibold text-[#171A18]">{it.productNameSnapshot}</p>
                        <p className="text-[#68716B]">
                          Dikirim: {ceiling} · Sudah diterima: {it.quantityReceived ?? 0} · Sisa: {remaining} unit
                        </p>
                      </div>
                      <div>
                        <label htmlFor={`grn-good-${it.id}`} className="block text-[11px] font-semibold">
                          Diterima Baik
                        </label>
                        <input
                          id={`grn-good-${it.id}`}
                          type="number"
                          min={0}
                          max={remaining}
                          value={goodQtys[it.id] ?? String(remaining)}
                          onChange={(e) => setGoodQtys((p) => ({ ...p, [it.id]: e.target.value }))}
                          className="mt-0.5 h-8 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2"
                        />
                      </div>
                      <div>
                        <label htmlFor={`grn-dmg-${it.id}`} className="block text-[11px] font-semibold text-[#9F303F]">
                          Rusak / Cacat
                        </label>
                        <input
                          id={`grn-dmg-${it.id}`}
                          type="number"
                          min={0}
                          max={remaining}
                          value={damagedQtys[it.id] ?? '0'}
                          onChange={(e) => setDamagedQtys((p) => ({ ...p, [it.id]: e.target.value }))}
                          className="mt-0.5 h-8 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2"
                        />
                      </div>
                      <div>
                        <label htmlFor={`grn-batch-${it.id}`} className="block text-[11px] font-semibold">
                          Kode Batch
                        </label>
                        <input
                          id={`grn-batch-${it.id}`}
                          type="text"
                          value={batchCodes[it.id] ?? it.batchCode ?? ''}
                          onChange={(e) => setBatchCodes((p) => ({ ...p, [it.id]: e.target.value }))}
                          placeholder="BATCH-01"
                          className="mt-0.5 h-8 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2"
                        />
                      </div>
                      <div>
                        <label htmlFor={`grn-exp-${it.id}`} className="block text-[11px] font-semibold">
                          Kedaluwarsa
                        </label>
                        <input
                          id={`grn-exp-${it.id}`}
                          type="date"
                          value={expiryDates[it.id] ?? it.expiryDate ?? ''}
                          onChange={(e) => setExpiryDates((p) => ({ ...p, [it.id]: e.target.value }))}
                          className="mt-0.5 h-8 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}

            <div>
              <label htmlFor="grn-notes" className="block font-semibold text-[#171A18]">
                Catatan Pemeriksaan Barang
              </label>
              <input
                id="grn-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Kondisi segel kemasan, keterangan selisih bila ada..."
                className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
              />
            </div>

            <Button type="submit" variant="primary" size="sm" disabled={submitting}>
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>{submitting ? 'Memproses...' : 'Konfirmasi Penerimaan & Tambah Stok Hub'}</span>
            </Button>
          </form>
        )}
      </Card>

      <Card padding="lg">
        <h4 className="font-display text-base font-bold text-[#171A18]">Riwayat Penerimaan Barang (GRN)</h4>
        {receipts.length === 0 ? (
          <p className="mt-3 text-xs text-[#68716B]">Belum ada dokumen penerimaan barang.</p>
        ) : (
          <div className="mt-3 space-y-2.5 text-xs">
            {receipts.map((r) => (
              <div key={r.id} className="rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 flex flex-wrap justify-between gap-2">
                <div>
                  <p className="font-mono font-bold text-[#171A18]">{r.receiptNumber}</p>
                  <p className="text-[#68716B]">{r.sourceLabel}</p>
                </div>
                <StatusBadge
                  tone={r.hasDiscrepancy ? 'warning' : 'success'}
                  label={r.hasDiscrepancy ? `Selisih (${r.discrepancyStatus})` : 'Sesuai & Masuk Stok'}
                />
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

export function HubStockMovementsPanel() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiFetch('/api/hub/stock-movements', { credentials: 'same-origin' })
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
      <h3 className="font-display text-lg font-bold text-[#171A18]">
        Mutasi Stok Mini Warehouse Hub (Audit Trail)
      </h3>
      <p className="mt-0.5 text-xs text-[#68716B]">
        Riwayat mutasi stok tidak dapat diubah secara manual: penerimaan barang, penjualan POS, pengiriman Hub, pembatalan, dan koreksi disetujui Admin.
      </p>

      {loading ? (
        <p className="mt-4 text-xs text-[#68716B]">Memuat log mutasi stok...</p>
      ) : items.length === 0 ? (
        <p className="mt-4 text-xs text-[#68716B]">Belum ada mutasi stok tercatat.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAF8] border-b border-[#E7EBE8] text-[#68716B]">
              <tr>
                <th className="px-3 py-2 font-semibold">Waktu</th>
                <th className="px-3 py-2 font-semibold">Produk</th>
                <th className="px-3 py-2 font-semibold">Jenis</th>
                <th className="px-3 py-2 font-semibold text-right">Delta</th>
                <th className="px-3 py-2 font-semibold text-right">Saldo</th>
                <th className="px-3 py-2 font-semibold">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7EBE8] tabular-nums">
              {items.map((m) => (
                <tr key={m.id}>
                  <td className="px-3 py-2 font-mono text-[11px] text-[#68716B] whitespace-nowrap">
                    {String(m.createdAt ?? '').slice(0, 16).replace('T', ' ')}
                  </td>
                  <td className="px-3 py-2 font-semibold text-[#171A18]">{m.productName}</td>
                  <td className="px-3 py-2 text-[#68716B]">{m.movementType}</td>
                  <td className={`px-3 py-2 text-right font-bold ${m.quantityDelta >= 0 ? 'text-[#174B3D]' : 'text-[#9F303F]'}`}>
                    {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                  </td>
                  <td className="px-3 py-2 text-right text-[#68716B]">
                    {m.quantityBefore} → <strong className="text-[#171A18]">{m.quantityAfter}</strong>
                  </td>
                  <td className="px-3 py-2 text-[#68716B]">{m.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
