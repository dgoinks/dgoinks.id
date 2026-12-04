import { AlertTriangle, Boxes, CheckCircle2, ClipboardCheck, PackagePlus, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatCurrencyAmount } from '../../../shared/ecosystem';
import { apiFetch } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { StatusBadge } from '../../ui/StatusBadge';

export function HubInventoryPanel({ onRefreshDashboard }: { onRefreshDashboard: () => Promise<void> }) {
  const [items, setItems] = useState<any[]>([]);
  const [opnames, setOpnames] = useState<any[]>([]);
  const [corrections, setCorrections] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Stock opname form
  const [selectedProductId, setSelectedProductId] = useState('');
  const [physicalQty, setPhysicalQty] = useState('0');
  const [opnameNotes, setOpnameNotes] = useState('');
  const [requestCorrection, setRequestCorrection] = useState(true);

  // Manual correction request form
  const [corrProductId, setCorrProductId] = useState('');
  const [corrDelta, setCorrDelta] = useState('0');
  const [corrBucket, setCorrBucket] = useState<'available' | 'unsellable'>('available');
  const [corrReason, setCorrReason] = useState('');

  // Threshold edit map
  const [thresholdDrafts, setThresholdDrafts] = useState<Record<string, string>>({});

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
              Pantau stok tersedia, dicadangkan (reserved), rusak/karantina, serta atur batas stok minimum.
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
            Belum ada saldo stok di gudang Hub ini. Buat Pengadaan Stok dan konfirmasi Penerimaan Barang terlebih dahulu.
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
              {opnames.slice(0, 5).map((o) => (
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
              {corrections.slice(0, 5).map((c) => (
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
    </div>
  );
}

export function HubProcurementPanel({ onRefreshDashboard }: { onRefreshDashboard: () => Promise<void> }) {
  const [sources, setSources] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [selectedSourceKey, setSelectedSourceKey] = useState('');
  const [selectedProdId, setSelectedProdId] = useState('');
  const [qty, setQty] = useState('10');
  const [payTerms, setPayTerms] = useState<'prepaid' | 'credit_terms'>('prepaid');
  const [notes, setNotes] = useState('');
  const [payRefDrafts, setPayRefDrafts] = useState<Record<string, string>>({});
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
      setSelectedSourceKey(`${srcs[0].sourceType}::${srcs[0].warehouseId ?? srcs[0].supplierId ?? 'hq'}`);
    }
    if (cats.length > 0 && !selectedProdId) {
      setSelectedProdId(cats[0].id);
    }
  }, [selectedSourceKey, selectedProdId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmitPo = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const chosen =
      sources.find(
        (s) => `${s.sourceType}::${s.warehouseId ?? s.supplierId ?? 'hq'}` === selectedSourceKey
      ) ?? sources[0];
    if (!chosen) return;

    const res = await apiFetch('/api/hub/procurement', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        sourceType: chosen.sourceType,
        sourceWarehouseId: chosen.warehouseId,
        sourcePartnerId: chosen.partnerId,
        sourceSupplierId: chosen.supplierId,
        paymentMethod: 'bank_transfer',
        paymentTerms: payTerms,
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
          <PackagePlus className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
          <span>Pengadaan Stok Resmi Hub (PO ke Pusat / Distributor / Supplier)</span>
        </h3>
        <p className="mt-0.5 text-xs text-[#68716B]">
          Setiap pesanan pengadaan stok diverifikasi Admin sebelum dikirim ke gudang Hub Anda.
        </p>

        <form onSubmit={handleSubmitPo} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="lg:col-span-2">
            <label htmlFor="hub-po-source" className="block font-semibold text-[#171A18]">
              Sumber Pasokan Resmi *
            </label>
            <select
              id="hub-po-source"
              value={selectedSourceKey}
              onChange={(e) => setSelectedSourceKey(e.target.value)}
              className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
            >
              {sources.map((s) => {
                const k = `${s.sourceType}::${s.warehouseId ?? s.supplierId ?? 'hq'}`;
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
              {catalog.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({formatCurrencyAmount(p.pricing?.hubPrice ?? p.priceAmount ?? 0, 'IDR')})
                </option>
              ))}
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
          <div className="lg:col-span-2">
            <label htmlFor="hub-po-notes" className="block font-semibold text-[#171A18]">
              Catatan Pengadaan
            </label>
            <input
              id="hub-po-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Kebutuhan stok mingguan Hub..."
              className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
            />
          </div>
          <div className="flex items-end">
            <Button type="submit" variant="primary" size="sm" className="w-full" disabled={!selectedProdId}>
              Kirim Pengadaan Stok
            </Button>
          </div>
        </form>
      </Card>

      <Card padding="lg">
        <h4 className="font-display text-base font-bold text-[#171A18]">Daftar Pengadaan Stok Hub</h4>
        {orders.length === 0 ? (
          <p className="mt-3 text-xs text-[#68716B]">Belum ada pengadaan stok.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {orders.map((po) => (
              <div key={po.id} className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-bold text-[#171A18]">{po.poNumber}</span> ·{' '}
                    <span className="text-[#68716B]">{po.sourceLabelSnapshot}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge
                      tone={po.status === 'received' ? 'success' : po.status === 'rejected' ? 'error' : 'warning'}
                      label={`${po.status} (${po.paymentStatus})`}
                    />
                    <span className="font-bold tabular-nums text-[#174B3D]">
                      {formatCurrencyAmount(po.totalAmount, po.currency)}
                    </span>
                  </div>
                </div>
                {po.courierName || po.trackingNumber ? (
                  <p className="text-[#174B3D]">
                    Pengiriman: {po.courierName || '-'} · Resi: <span className="font-mono">{po.trackingNumber || '-'}</span>
                  </p>
                ) : null}
                {po.paymentStatus !== 'PAID' && po.status !== 'rejected' ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={payRefDrafts[po.id] ?? po.paymentReference ?? ''}
                      onChange={(e) => setPayRefDrafts((p) => ({ ...p, [po.id]: e.target.value }))}
                      placeholder="Masukkan No. Referensi Pembayaran..."
                      className="h-8 flex-1 min-w-[200px] rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                    />
                    <Button type="button" variant="outline" size="sm" onClick={() => handleSendPayRef(po.id)}>
                      Kirim Ref. Bayar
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

export function HubGoodsReceivingPanel({ onRefreshDashboard }: { onRefreshDashboard: () => Promise<void> }) {
  const [procOrders, setProcOrders] = useState<any[]>([]);
  const [receipts, setReceipts] = useState<any[]>([]);
  const [selectedPoId, setSelectedPoId] = useState('');
  const [goodQtys, setGoodQtys] = useState<Record<string, string>>({});
  const [damagedQtys, setDamagedQtys] = useState<Record<string, string>>({});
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
    const receivable = allPos.filter((p: any) => ['dispatched', 'partially_received'].includes(p.status));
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
        const remaining = Math.max(0, it.quantityOrdered - it.quantityReceived);
        const good = Number(goodQtys[it.id] ?? remaining);
        const damaged = Number(damagedQtys[it.id] ?? 0);
        return {
          procurementItemId: it.id,
          productId: it.productId,
          variantId: it.variantId ?? null,
          quantityExpected: remaining,
          quantityReceivedGood: good,
          quantityDamaged: damaged,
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
            Tidak ada pengadaan berstatus dikirim (dispatched) yang menunggu penerimaan saat ini.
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
                    {p.poNumber} · {p.sourceLabelSnapshot} ({p.status})
                  </option>
                ))}
              </select>
            </div>

            {selectedPo ? (
              <div className="space-y-2">
                {(selectedPo.items ?? []).map((it: any) => {
                  const remaining = Math.max(0, it.quantityOrdered - it.quantityReceived);
                  return (
                    <div
                      key={it.id}
                      className="grid gap-3 sm:grid-cols-4 items-center rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-3"
                    >
                      <div className="sm:col-span-2">
                        <p className="font-semibold text-[#171A18]">{it.productNameSnapshot}</p>
                        <p className="text-[#68716B]">Sisa diharapkan: {remaining} unit</p>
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
        Riwayat mutasi stok tidak dapat diubah secara manual: penerimaan barang, penjualan POS, dropship, pembatalan, dan koreksi disetujui Admin.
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
