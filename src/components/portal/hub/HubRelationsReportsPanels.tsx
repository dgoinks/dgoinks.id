import { BarChart3, Bell, GraduationCap, HelpCircle, Search, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatCurrencyAmount } from '../../../shared/ecosystem';
import { apiFetch } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { StatusBadge } from '../../ui/StatusBadge';

export function HubCustomersPanel() {
  const [tab, setTab] = useState<'customers' | 'resellers'>('customers');
  const [items, setItems] = useState<any[]>([]);
  const [resellers, setResellers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch('/api/hub/customers', { credentials: 'same-origin' }).then((r) => r.json()),
      apiFetch('/api/hub/resellers', { credentials: 'same-origin' }).then((r) => r.json()),
    ])
      .then(([cData, rData]) => {
        if (!active) return;
        setItems(Array.isArray(cData?.items) ? cData.items : []);
        setResellers(Array.isArray(rData?.items) ? rData.items : []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const q = search.trim().toLowerCase();
  const filteredCustomers = items.filter(
    (c) =>
      !q ||
      String(c.name ?? '').toLowerCase().includes(q) ||
      String(c.memberId ?? '').toLowerCase().includes(q) ||
      String(c.phone ?? '').toLowerCase().includes(q)
  );
  const filteredResellers = resellers.filter(
    (r) =>
      !q ||
      String(r.businessName ?? '').toLowerCase().includes(q) ||
      String(r.partnerCode ?? '').toLowerCase().includes(q) ||
      String(r.memberId ?? '').toLowerCase().includes(q)
  );

  return (
    <Card padding="lg" className="border-[#E7EBE8]">
      <div className="flex flex-col gap-3 border-b border-[#E7EBE8] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h3 className="font-display text-lg font-bold text-[#171A18] flex items-center gap-2">
            <Users className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
            <span>Pelanggan & Reseller Terlayani Hub</span>
          </h3>
          <p className="mt-0.5 text-xs text-[#68716B]">
            Pelanggan Member & Guest (POS / Pickup / Kirim Hub) serta Affiliate Reseller terhubung.
          </p>
        </div>

        <div className="inline-flex rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-1 text-xs">
          <button
            type="button"
            onClick={() => setTab('customers')}
            className={`min-h-[38px] rounded-[9px] px-3 font-semibold cursor-pointer ${
              tab === 'customers' ? 'bg-[#FFFFFF] text-[#174B3D] shadow-xs' : 'text-[#68716B]'
            }`}
          >
            Pelanggan Hub ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('resellers')}
            className={`min-h-[38px] rounded-[9px] px-3 font-semibold cursor-pointer ${
              tab === 'resellers' ? 'bg-[#FFFFFF] text-[#174B3D] shadow-xs' : 'text-[#68716B]'
            }`}
          >
            Reseller Dilayani ({resellers.length})
          </button>
        </div>
      </div>

      <div className="mt-4 relative max-w-sm">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]"
          aria-hidden="true"
        />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama / Member ID / kode..."
          className="min-h-[44px] w-full rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] pl-9 pr-3 text-xs"
        />
      </div>

      {loading ? (
        <p className="mt-4 text-xs text-[#68716B]">Memuat data pelanggan Hub...</p>
      ) : tab === 'customers' ? (
        filteredCustomers.length === 0 ? (
          <p className="mt-4 text-xs text-[#68716B]">Belum ada pelanggan tercatat di Hub ini.</p>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="mt-4 space-y-2.5 md:hidden">
              {filteredCustomers.map((c) => (
                <div
                  key={c.key}
                  className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 text-xs space-y-1"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-[#171A18] truncate">{c.name}</p>
                      <p className="font-mono text-[11px] text-[#174B3D]">
                        {c.memberId || 'Guest'} · {c.phone || '-'}
                      </p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="font-bold text-[#174B3D]">
                        {formatCurrencyAmount(c.totalSpent ?? 0, 'IDR')}
                      </p>
                      <p className="text-[11px] text-[#68716B]">{c.ordersCount} transaksi</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="mt-4 hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Nama</th>
                    <th className="px-3 py-2 font-semibold">Member ID</th>
                    <th className="px-3 py-2 font-semibold">Kontak</th>
                    <th className="px-3 py-2 text-right font-semibold">Transaksi</th>
                    <th className="px-3 py-2 text-right font-semibold">Total Belanja</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7EBE8] tabular-nums">
                  {filteredCustomers.map((c) => (
                    <tr key={c.key}>
                      <td className="px-3 py-2 font-semibold text-[#171A18]">{c.name}</td>
                      <td className="px-3 py-2 font-mono text-[#174B3D]">
                        {c.memberId || 'Guest'}
                      </td>
                      <td className="px-3 py-2 text-[#68716B]">{c.phone || '-'}</td>
                      <td className="px-3 py-2 text-right">{c.ordersCount}</td>
                      <td className="px-3 py-2 text-right font-semibold text-[#174B3D]">
                        {formatCurrencyAmount(c.totalSpent ?? 0, 'IDR')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )
      ) : filteredResellers.length === 0 ? (
        <p className="mt-4 text-xs text-[#68716B]">
          Belum ada reseller yang bertransaksi di Hub ini.
        </p>
      ) : (
        <>
          <div className="mt-4 space-y-2.5 md:hidden">
            {filteredResellers.map((r) => (
              <div
                key={r.partnerId}
                className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 text-xs space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-[#171A18] truncate">{r.businessName}</p>
                    <p className="font-mono text-[11px] text-[#174B3D]">
                      {r.partnerCode} · {r.memberId}
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] text-[#68716B]">{r.cityProvince}</span>
                </div>
                <div className="flex gap-4 text-[11px] tabular-nums">
                  <span>
                    Beli Stok: <strong>{r.ownStockOrdersCount}</strong>
                  </span>
                  <span className="text-[#2D5AB8]">
                    Dropship: <strong>{r.dropshipOrdersCount}</strong>
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Reseller & Kode</th>
                  <th className="px-3 py-2 font-semibold">Member ID</th>
                  <th className="px-3 py-2 font-semibold">Wilayah</th>
                  <th className="px-3 py-2 text-right font-semibold">Beli Stok</th>
                  <th className="px-3 py-2 text-right font-semibold">Dropship</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7EBE8] tabular-nums">
                {filteredResellers.map((r) => (
                  <tr key={r.partnerId}>
                    <td className="px-3 py-2">
                      <p className="font-semibold text-[#171A18]">{r.businessName}</p>
                      <p className="font-mono text-[11px] text-[#68716B]">{r.partnerCode}</p>
                    </td>
                    <td className="px-3 py-2 font-mono text-[#174B3D]">{r.memberId}</td>
                    <td className="px-3 py-2 text-[#68716B]">{r.cityProvince}</td>
                    <td className="px-3 py-2 text-right font-semibold">{r.ownStockOrdersCount}</td>
                    <td className="px-3 py-2 text-right font-semibold text-[#2D5AB8]">
                      {r.dropshipOrdersCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}

export function HubResellersServedPanel() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiFetch('/api/hub/resellers', { credentials: 'same-origin' })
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
    <Card padding="lg" className="border-[#E7EBE8]">
      <h3 className="font-display text-lg font-bold text-[#171A18]">
        Reseller yang Dilayani DGOINKS Hub
      </h3>
      <p className="mt-0.5 text-xs text-[#68716B]">
        Reseller yang membeli stok atau memproses pesanan melalui Hub ini.
      </p>
      {loading ? (
        <p className="mt-3 text-xs text-[#68716B]">Memuat daftar reseller...</p>
      ) : items.length === 0 ? (
        <p className="mt-3 text-xs text-[#68716B]">
          Belum ada reseller yang bertransaksi di Hub ini.
        </p>
      ) : (
        <>
          <div className="mt-4 space-y-2.5 md:hidden">
            {items.map((r) => (
              <div
                key={r.partnerId}
                className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 text-xs space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-[#171A18] truncate">{r.businessName}</p>
                    <p className="font-mono text-[11px] text-[#174B3D]">
                      {r.partnerCode} · {r.memberId}
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] text-[#68716B]">{r.cityProvince}</span>
                </div>
                <div className="flex gap-4 text-[11px] tabular-nums">
                  <span>
                    Beli Stok: <strong>{r.ownStockOrdersCount}</strong>
                  </span>
                  <span className="text-[#2D5AB8]">
                    Dropship: <strong>{r.dropshipOrdersCount}</strong>
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Reseller & Kode</th>
                  <th className="px-3 py-2 font-semibold">Member ID</th>
                  <th className="px-3 py-2 font-semibold">Wilayah</th>
                  <th className="px-3 py-2 text-right font-semibold">Beli Stok</th>
                  <th className="px-3 py-2 text-right font-semibold">Dropship</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7EBE8] tabular-nums">
                {items.map((r) => (
                  <tr key={r.partnerId}>
                    <td className="px-3 py-2">
                      <p className="font-semibold text-[#171A18]">{r.businessName}</p>
                      <p className="font-mono text-[11px] text-[#68716B]">{r.partnerCode}</p>
                    </td>
                    <td className="px-3 py-2 font-mono text-[#174B3D]">{r.memberId}</td>
                    <td className="px-3 py-2 text-[#68716B]">{r.cityProvince}</td>
                    <td className="px-3 py-2 text-right font-semibold">{r.ownStockOrdersCount}</td>
                    <td className="px-3 py-2 text-right font-semibold text-[#2D5AB8]">
                      {r.dropshipOrdersCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}

export function HubReportsPanel() {
  const [summary, setSummary] = useState<any | null>(null);
  const [costs, setCosts] = useState<any[]>([]);
  const [costCategory, setCostCategory] = useState('logistics');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const res = await apiFetch('/api/hub/reports', { credentials: 'same-origin' });
    const json = await res.json();
    setSummary(json.summary ?? null);
    setCosts(Array.isArray(json.operationalCosts) ? json.operationalCosts : []);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAddCost = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await apiFetch('/api/hub/operational-costs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        costCategory,
        description,
        amount: Number(amount),
      }),
    });
    const json = await res.json();
    if (res.ok) {
      setDescription('');
      setAmount('');
      await loadData();
    }
    setFeedback(json.message ?? 'Tersimpan.');
  };

  return (
    <div className="space-y-5">
      <Card padding="lg" className="border-[#E7EBE8]">
        <h3 className="font-display text-lg font-bold text-[#171A18] flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
          <span>Laporan Operasional & Keuangan Terpisah Hub</span>
        </h3>
        <p className="mt-0.5 text-xs text-[#68716B]">
          Setiap pos penjualan, pengadaan Pusat, biaya operasional, ongkos kirim, dan komisi resmi dipisahkan secara jujur.
        </p>

        {summary ? (
          <div className="mt-4 space-y-3 text-xs tabular-nums">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5">
                <span className="text-[#68716B]">Total Penjualan Hub</span>
                <p className="mt-1 font-display text-base font-bold text-[#174B3D]">
                  {formatCurrencyAmount(summary.salesTotal ?? 0, 'IDR')}
                </p>
                <p className="mt-0.5 text-[11px] text-[#68716B]">
                  Online/Pickup: {formatCurrencyAmount(summary.onlineAndPickupSalesTotal ?? 0, 'IDR')} · POS:{' '}
                  {formatCurrencyAmount(summary.posSalesTotal ?? 0, 'IDR')}
                </p>
              </div>
              <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5">
                <span className="text-[#68716B]">HPP (COGS) & Beli Stok Pusat</span>
                <p className="mt-1 font-display text-base font-bold text-[#171A18]">
                  {summary.verifiedCogsTotal != null
                    ? formatCurrencyAmount(summary.verifiedCogsTotal, 'IDR')
                    : formatCurrencyAmount(summary.stockPurchaseTotal ?? 0, 'IDR')}
                </p>
                <p className="mt-0.5 text-[11px] text-[#68716B]">
                  Bayar Pengadaan ke Pusat:{' '}
                  {formatCurrencyAmount(
                    summary.hqProcurementPaidTotal ?? summary.stockPurchaseTotal ?? 0,
                    'IDR'
                  )}
                </p>
              </div>
              <div className="rounded-[14px] border border-[#B9DBA0] bg-[#EAF6E5]/65 p-3.5">
                <span className="text-[#174B3D] font-semibold">Margin Kotor Hub</span>
                <p className="mt-1 font-display text-base font-bold text-[#174B3D]">
                  {summary.grossMarginAmount != null
                    ? `${formatCurrencyAmount(summary.grossMarginAmount, 'IDR')}${summary.grossMarginPercent != null ? ` (${summary.grossMarginPercent}%)` : ''}`
                    : 'Basis HPP Belum Tersedia'}
                </p>
                <p className="mt-0.5 text-[11px] text-[#174B3D]">
                  Masuk Rekening Hub:{' '}
                  {formatCurrencyAmount(summary.verifiedCustomerPaymentsTotal ?? 0, 'IDR')}
                </p>
              </div>
              <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5">
                <span className="text-[#68716B]">Biaya Ops, Menunggu & Refund</span>
                <p className="mt-1 font-display text-base font-bold text-[#9F303F]">
                  {formatCurrencyAmount(summary.operationalCostTotal ?? 0, 'IDR')}
                </p>
                <p className="mt-0.5 text-[11px] text-[#68716B]">
                  Pending: {formatCurrencyAmount(summary.pendingVerificationPaymentsTotal ?? 0, 'IDR')} · Refund:{' '}
                  {formatCurrencyAmount(summary.refundedTotal ?? 0, 'IDR')}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[#B9DBA0] bg-[#FFFFFF] p-3.5">
              <div>
                <p className="font-semibold text-[#174B3D]">
                  Komisi Affiliate atas Transaksi Hub (Ditanggung 100% PT AINK JAYA SEJAHTERA)
                </p>
                <p className="text-[11px] text-[#68716B]">
                  Komisi Reseller tidak pernah memotong margin penjualan atau rekening DGOINKS Hub.
                </p>
              </div>
              <div className="text-right">
                <p className="font-display font-bold text-[#174B3D]">
                  Dibayar Pusat:{' '}
                  {formatCurrencyAmount(summary.affiliateCommissionsCoveredByHqTotal ?? 0, 'IDR')}
                </p>
                <p className="text-[11px] font-semibold text-[#28643B]">
                  Potongan dari Margin Hub:{' '}
                  {formatCurrencyAmount(summary.affiliateCommissionDeductedFromHubTotal ?? 0, 'IDR')}
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3 rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5">
              <div>
                <span className="text-[#68716B]">Stok Tersedia Gudang Hub</span>
                <p className="mt-1 font-display text-base font-bold text-[#171A18]">
                  {summary.inventoryTotalUnits ?? 0} unit
                </p>
                {Number(summary.inventoryUnpricedSkuCount ?? 0) > 0 ? (
                  <p className="mt-0.5 text-[10px] text-[#68716B]">
                    {summary.inventoryUnpricedSkuCount} SKU belum memiliki harga beli Hub
                  </p>
                ) : null}
              </div>
              <div>
                <span className="text-[#68716B]">Valuasi Modal Stok (Harga Beli Hub)</span>
                <p className="mt-1 font-display text-base font-bold text-[#174B3D]">
                  {formatCurrencyAmount(summary.inventoryValuationCost ?? 0, 'IDR')}
                </p>
              </div>
              <div>
                <span className="text-[#68716B]">Estimasi Nilai Jual Retail</span>
                <p className="mt-1 font-display text-base font-bold text-[#171A18]">
                  {formatCurrencyAmount(summary.inventoryValuationRetail ?? 0, 'IDR')}
                </p>
              </div>
            </div>
          </div>
        ) : null}
      </Card>

      <Card padding="lg" className="border-[#E7EBE8]">
        <h4 className="font-display text-base font-bold text-[#171A18]">
          Catat Biaya Operasional Hub
        </h4>
        <form onSubmit={handleAddCost} className="mt-3 grid gap-3 sm:grid-cols-4 text-xs">
          <select
            aria-label="Kategori biaya operasional"
            value={costCategory}
            onChange={(e) => setCostCategory(e.target.value)}
            className="min-h-[44px] rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
          >
            <option value="logistics">Logistik & Kemasan</option>
            <option value="utilities">Listrik & Utilitas Gudang</option>
            <option value="handling">Penanganan & Kebersihan</option>
            <option value="other">Lainnya</option>
          </select>
          <input
            type="text"
            required
            placeholder="Deskripsi biaya..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="min-h-[44px] rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 sm:col-span-2"
          />
          <div className="flex gap-2">
            <input
              type="number"
              min={1}
              required
              placeholder="Nominal (IDR)"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="min-h-[44px] flex-1 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 tabular-nums"
            />
            <Button type="submit" variant="primary" className="min-h-[44px]">
              Catat
            </Button>
          </div>
        </form>
        {feedback ? <p className="mt-2 text-xs text-[#174B3D]">{feedback}</p> : null}

        {costs.length > 0 ? (
          <div className="mt-4 divide-y divide-[#E7EBE8] text-xs tabular-nums">
            {costs.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="font-semibold text-[#171A18] truncate">{c.description}</p>
                  <p className="text-[11px] text-[#68716B]">
                    {c.incurredDate} · {c.costCategory}
                  </p>
                </div>
                <span className="shrink-0 font-bold text-[#9F303F]">
                  {formatCurrencyAmount(c.amount, 'IDR')}
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </Card>
    </div>
  );
}

export function HubNotificationsPanel({
  onUnreadChange,
}: {
  onUnreadChange?: (count: number) => void;
}) {
  const [items, setItems] = useState<any[]>([]);

  const loadData = useCallback(async () => {
    const res = await apiFetch('/api/hub/notifications', { credentials: 'same-origin' });
    const json = await res.json();
    const list = Array.isArray(json.items) ? json.items : [];
    setItems(list);
    onUnreadChange?.(list.filter((n: any) => !n.isRead).length);
  }, [onUnreadChange]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const markRead = async (id: string) => {
    await apiFetch(`/api/hub/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
      credentials: 'same-origin',
    });
    await loadData();
  };

  return (
    <Card padding="lg" className="border-[#E7EBE8]">
      <h3 className="font-display text-lg font-bold text-[#171A18] flex items-center gap-2">
        <Bell className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
        <span>Notifikasi Operasional Hub</span>
      </h3>
      {items.length === 0 ? (
        <p className="mt-3 text-xs text-[#68716B]">Belum ada notifikasi Hub.</p>
      ) : (
        <div className="mt-4 space-y-2.5 text-xs">
          {items.map((n) => (
            <div
              key={n.id}
              className={`flex flex-wrap items-start justify-between gap-2.5 rounded-[14px] border p-3.5 ${
                n.isRead ? 'border-[#E7EBE8] bg-[#FFFFFF]' : 'border-[#B9DBA0] bg-[#EAF6E5]/55'
              }`}
            >
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-[#171A18]">{n.title}</p>
                <p className="mt-0.5 text-[#68716B]">{n.message}</p>
              </div>
              {!n.isRead ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[40px]"
                  onClick={() => void markRead(n.id)}
                >
                  Tandai Dibaca
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export function HubHelpCenterPanel() {
  const [trainingEnabled, setTrainingEnabled] = useState(false);
  const [guides, setGuides] = useState<any[]>([]);
  const [events, setEvents] = useState<any[]>([]);
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [startAt, setStartAt] = useState('');
  const [partName, setPartName] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const res = await apiFetch('/api/hub/help-center', { credentials: 'same-origin' });
    const json = await res.json();
    setGuides(Array.isArray(json.guides) ? json.guides : []);
    const enabled = Boolean(json.trainingCenterEnabled);
    setTrainingEnabled(enabled);
    if (enabled) {
      const tr = await apiFetch('/api/hub/training', { credentials: 'same-origin' });
      const trJson = await tr.json();
      setEvents(Array.isArray(trJson.events) ? trJson.events : []);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/hub/training/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ title, topic, scheduledStartAt: startAt }),
    });
    const json = await res.json();
    setFeedback(json.message ?? 'Tersimpan.');
    if (res.ok) {
      setTitle('');
      setTopic('');
      setStartAt('');
      await loadData();
    }
  };

  const handleAddParticipant = async (eventId: string) => {
    const name = partName[eventId] ?? '';
    if (!name.trim()) return;
    const res = await apiFetch(
      `/api/hub/training/events/${encodeURIComponent(eventId)}/registrations`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ participantName: name }),
      }
    );
    if (res.ok) {
      setPartName((p) => ({ ...p, [eventId]: '' }));
      await loadData();
    }
  };

  return (
    <div className="space-y-5">
      <Card padding="lg" className="border-[#E7EBE8]">
        <h3 className="font-display text-lg font-bold text-[#171A18] flex items-center gap-2">
          <HelpCircle className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
          <span>Pusat Bantuan & SOP Resmi DGOINKS Hub</span>
        </h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 text-xs">
          {guides.map((g) => (
            <div
              key={g.code}
              className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-1"
            >
              <p className="font-mono text-[11px] font-bold text-[#174B3D]">{g.code}</p>
              <p className="font-semibold text-[#171A18]">{g.title}</p>
              <p className="text-[#68716B] leading-relaxed">{g.summary}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card padding="lg" className="border-[#E7EBE8]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-display text-base font-bold text-[#171A18] flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
            <span>Training Center Mitra (Kebijakan Perusahaan)</span>
          </h4>
          <StatusBadge
            tone={trainingEnabled ? 'success' : 'neutral'}
            label={trainingEnabled ? 'Diaktifkan Perusahaan' : 'Belum Diaktifkan Admin'}
          />
        </div>

        {!trainingEnabled ? (
          <p className="mt-3 text-xs text-[#68716B]">
            Fungsi Training Center tampil apabila Administrator PT AINK JAYA SEJAHTERA mengaktifkannya untuk DGOINKS Hub ini.
          </p>
        ) : (
          <div className="mt-4 space-y-4 text-xs">
            <form onSubmit={handleCreateEvent} className="grid gap-2.5 sm:grid-cols-4">
              <input
                type="text"
                required
                placeholder="Judul Pelatihan *"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="min-h-[44px] rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
              />
              <input
                type="text"
                required
                placeholder="Topik Produk / Bisnis *"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="min-h-[44px] rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
              />
              <input
                type="datetime-local"
                required
                aria-label="Jadwal mulai pelatihan"
                value={startAt}
                onChange={(e) => setStartAt(e.target.value)}
                className="min-h-[44px] rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
              />
              <Button type="submit" variant="primary" className="min-h-[44px]">
                Buat Jadwal
              </Button>
            </form>
            {feedback ? <p className="text-[#174B3D]">{feedback}</p> : null}

            <div className="space-y-3">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap justify-between gap-2">
                    <p className="font-semibold text-[#171A18]">
                      {ev.title} · {ev.topic}
                    </p>
                    <span className="font-mono text-[#68716B]">{ev.scheduledStartAt}</span>
                  </div>
                  <p className="text-[#68716B]">
                    Peserta terdaftar: {(ev.registrations ?? []).length}
                  </p>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      placeholder="Nama peserta baru..."
                      value={partName[ev.id] ?? ''}
                      onChange={(e) => setPartName((p) => ({ ...p, [ev.id]: e.target.value }))}
                      className="min-h-[40px] flex-1 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-h-[40px]"
                      onClick={() => void handleAddParticipant(ev.id)}
                    >
                      Daftarkan Peserta
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
