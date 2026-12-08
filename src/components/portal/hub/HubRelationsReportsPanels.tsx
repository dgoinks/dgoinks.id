import { BarChart3, Bell, GraduationCap, HelpCircle, Users } from 'lucide-react';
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

  return (
    <Card padding="lg">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-lg font-bold text-[#171A18] flex items-center gap-2">
            <Users className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
            <span>Pelanggan & Reseller Terlayani di DGOINKS Hub</span>
          </h3>
          <p className="mt-0.5 text-xs text-[#68716B]">
            Menampilkan pelanggan Member & Guest (POS / Pickup / Pengiriman Hub) serta Reseller yang dilayani Hub ini.
          </p>
        </div>
        <div className="inline-flex rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-1 text-xs">
          <button
            type="button"
            onClick={() => setTab('customers')}
            className={`rounded-[8px] px-3 py-1 font-semibold cursor-pointer ${
              tab === 'customers' ? 'bg-[#FFFFFF] text-[#174B3D] shadow-xs' : 'text-[#68716B]'
            }`}
          >
            Pelanggan Hub ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('resellers')}
            className={`rounded-[8px] px-3 py-1 font-semibold cursor-pointer ${
              tab === 'resellers' ? 'bg-[#FFFFFF] text-[#174B3D] shadow-xs' : 'text-[#68716B]'
            }`}
          >
            Reseller Dilayani ({resellers.length})
          </button>
        </div>
      </div>

      {loading ? (
        <p className="mt-3 text-xs text-[#68716B]">Memuat data pelanggan Hub...</p>
      ) : tab === 'customers' ? (
        items.length === 0 ? (
          <p className="mt-3 text-xs text-[#68716B]">Belum ada pelanggan tercatat di Hub ini.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAF8] border-b border-[#E7EBE8] text-[#68716B]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Nama</th>
                  <th className="px-3 py-2 font-semibold">Member ID</th>
                  <th className="px-3 py-2 font-semibold">Kontak</th>
                  <th className="px-3 py-2 font-semibold text-right">Transaksi</th>
                  <th className="px-3 py-2 font-semibold text-right">Total Belanja</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7EBE8] tabular-nums">
                {items.map((c) => (
                  <tr key={c.key}>
                    <td className="px-3 py-2 font-semibold text-[#171A18]">{c.name}</td>
                    <td className="px-3 py-2 font-mono text-[#174B3D]">{c.memberId || 'Guest'}</td>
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
        )
      ) : resellers.length === 0 ? (
        <p className="mt-3 text-xs text-[#68716B]">Belum ada reseller yang bertransaksi di Hub ini.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAF8] border-b border-[#E7EBE8] text-[#68716B]">
              <tr>
                <th className="px-3 py-2 font-semibold">Reseller & Kode</th>
                <th className="px-3 py-2 font-semibold">Member ID</th>
                <th className="px-3 py-2 font-semibold">Wilayah</th>
                <th className="px-3 py-2 font-semibold text-right">Beli Stok</th>
                <th className="px-3 py-2 font-semibold text-right">Dropship</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7EBE8] tabular-nums">
              {resellers.map((r) => (
                <tr key={r.partnerId}>
                  <td className="px-3 py-2">
                    <p className="font-semibold text-[#171A18]">{r.businessName}</p>
                    <p className="font-mono text-[11px] text-[#68716B]">{r.partnerCode}</p>
                  </td>
                  <td className="px-3 py-2 font-mono text-[#174B3D]">{r.memberId}</td>
                  <td className="px-3 py-2 text-[#68716B]">{r.cityProvince}</td>
                  <td className="px-3 py-2 text-right font-semibold">{r.ownStockOrdersCount}</td>
                  <td className="px-3 py-2 text-right font-semibold text-[#2D5AB8]">{r.dropshipOrdersCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
    <Card padding="lg">
      <h3 className="font-display text-lg font-bold text-[#171A18]">Reseller yang Dilayani DGOINKS Hub</h3>
      <p className="mt-0.5 text-xs text-[#68716B]">
        Reseller yang membeli stok Own Stock atau memproses pesanan Dropship melalui Hub ini.
      </p>
      {loading ? (
        <p className="mt-3 text-xs text-[#68716B]">Memuat daftar reseller...</p>
      ) : items.length === 0 ? (
        <p className="mt-3 text-xs text-[#68716B]">Belum ada reseller yang bertransaksi di Hub ini.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAF8] border-b border-[#E7EBE8] text-[#68716B]">
              <tr>
                <th className="px-3 py-2 font-semibold">Reseller & Kode</th>
                <th className="px-3 py-2 font-semibold">Member ID</th>
                <th className="px-3 py-2 font-semibold">Wilayah</th>
                <th className="px-3 py-2 font-semibold text-right">Beli Stok</th>
                <th className="px-3 py-2 font-semibold text-right">Dropship</th>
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
                  <td className="px-3 py-2 text-right font-semibold text-[#2D5AB8]">{r.dropshipOrdersCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
    loadData();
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
    <div className="space-y-6">
      <Card padding="lg">
        <h3 className="font-display text-lg font-bold text-[#171A18] flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
          <span>Laporan Operasional & Keuangan Terpisah DGOINKS Hub</span>
        </h3>
        <p className="mt-0.5 text-xs text-[#68716B]">
          Setiap pos penjualan, pembelian stok ke Pusat, biaya operasional, ongkos kirim, dan komisi resmi disetujui dipisahkan secara jujur.
        </p>

        {summary ? (
          <div className="mt-4 space-y-3 text-xs tabular-nums">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
                <span className="text-[#68716B]">Total Penjualan Hub</span>
                <p className="mt-1 font-display text-base font-bold text-[#174B3D]">
                  {formatCurrencyAmount(summary.salesTotal ?? 0, 'IDR')}
                </p>
                <p className="mt-0.5 text-[11px] text-[#68716B]">
                  Online/Pickup: {formatCurrencyAmount(summary.onlineAndPickupSalesTotal ?? 0, 'IDR')} · POS:{' '}
                  {formatCurrencyAmount(summary.posSalesTotal ?? 0, 'IDR')} · Reseller:{' '}
                  {formatCurrencyAmount(summary.resellerStockSalesTotal ?? 0, 'IDR')}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
                <span className="text-[#68716B]">HPP (COGS) & Beli Stok Pusat</span>
                <p className="mt-1 font-display text-base font-bold text-[#171A18]">
                  {summary.verifiedCogsTotal != null
                    ? formatCurrencyAmount(summary.verifiedCogsTotal, 'IDR')
                    : formatCurrencyAmount(summary.stockPurchaseTotal ?? 0, 'IDR')}
                </p>
                <p className="mt-0.5 text-[11px] text-[#68716B]">
                  Bayar Pengadaan ke Pusat: {formatCurrencyAmount(summary.hqProcurementPaidTotal ?? summary.stockPurchaseTotal ?? 0, 'IDR')}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#B9DBA0] bg-[#EAF6E5]/65 p-3">
                <span className="text-[#174B3D] font-semibold">Margin Kotor Hub (Gross Margin)</span>
                <p className="mt-1 font-display text-base font-bold text-[#174B3D]">
                  {summary.grossMarginAmount != null
                    ? `${formatCurrencyAmount(summary.grossMarginAmount, 'IDR')}${summary.grossMarginPercent != null ? ` (${summary.grossMarginPercent}%)` : ''}`
                    : 'Basis HPP Belum Tersedia'}
                </p>
                <p className="mt-0.5 text-[11px] text-[#174B3D]">
                  Terverifikasi Masuk Hub: {formatCurrencyAmount(summary.verifiedCustomerPaymentsTotal ?? 0, 'IDR')}
                </p>
              </div>
              <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
                <span className="text-[#68716B]">Biaya Ops, Menunggu & Refund</span>
                <p className="mt-1 font-display text-base font-bold text-[#9F303F]">
                  {formatCurrencyAmount(summary.operationalCostTotal ?? 0, 'IDR')}
                </p>
                <p className="mt-0.5 text-[11px] text-[#68716B]">
                  Pending Bayar: {formatCurrencyAmount(summary.pendingVerificationPaymentsTotal ?? 0, 'IDR')} · Refund:{' '}
                  {formatCurrencyAmount(summary.refundedTotal ?? 0, 'IDR')}
                </p>
              </div>
            </div>

            <div className="rounded-[12px] border border-[#B9DBA0] bg-[#FFFFFF] p-3 flex flex-wrap items-center justify-between gap-2">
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
                  Dibayar Pusat: {formatCurrencyAmount(summary.affiliateCommissionsCoveredByHqTotal ?? 0, 'IDR')}
                </p>
                <p className="text-[11px] font-semibold text-[#28643B]">
                  Potongan dari Margin Hub: {formatCurrencyAmount(summary.affiliateCommissionDeductedFromHubTotal ?? 0, 'IDR')}
                </p>
              </div>
            </div>
          </div>
        ) : null}
      </Card>

      <Card padding="lg">
        <h4 className="font-display text-base font-bold text-[#171A18]">Catat Biaya Operasional Hub</h4>
        <form onSubmit={handleAddCost} className="mt-3 grid gap-3 sm:grid-cols-4 text-xs">
          <select
            aria-label="Kategori biaya operasional"
            value={costCategory}
            onChange={(e) => setCostCategory(e.target.value)}
            className="h-9 rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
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
            className="h-9 rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 sm:col-span-2"
          />
          <div className="flex gap-2">
            <input
              type="number"
              min={1}
              required
              placeholder="Nominal (IDR)"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="h-9 flex-1 rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 tabular-nums"
            />
            <Button type="submit" variant="primary" size="sm">Catat</Button>
          </div>
        </form>
        {feedback ? <p className="mt-2 text-xs text-[#174B3D]">{feedback}</p> : null}

        {costs.length > 0 ? (
          <div className="mt-4 divide-y divide-[#E7EBE8] text-xs tabular-nums">
            {costs.map((c) => (
              <div key={c.id} className="flex items-center justify-between py-2">
                <div>
                  <p className="font-semibold text-[#171A18]">{c.description}</p>
                  <p className="text-[11px] text-[#68716B]">{c.incurredDate} · {c.costCategory}</p>
                </div>
                <span className="font-bold text-[#9F303F]">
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

export function HubNotificationsPanel() {
  const [items, setItems] = useState<any[]>([]);

  const loadData = useCallback(async () => {
    const res = await apiFetch('/api/hub/notifications', { credentials: 'same-origin' });
    const json = await res.json();
    setItems(Array.isArray(json.items) ? json.items : []);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const markRead = async (id: string) => {
    await apiFetch(`/api/hub/notifications/${encodeURIComponent(id)}/read`, {
      method: 'PATCH',
      credentials: 'same-origin',
    });
    await loadData();
  };

  return (
    <Card padding="lg">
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
              className={`rounded-[12px] border p-3 flex flex-wrap items-start justify-between gap-2 ${
                n.isRead ? 'border-[#E7EBE8] bg-[#FFFFFF]' : 'border-[#B9DBA0] bg-[#EAF6E5]/55'
              }`}
            >
              <div>
                <p className="font-semibold text-[#171A18]">{n.title}</p>
                <p className="mt-0.5 text-[#68716B]">{n.message}</p>
              </div>
              {!n.isRead ? (
                <Button type="button" variant="outline" size="sm" onClick={() => markRead(n.id)}>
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
    loadData();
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
    const res = await apiFetch(`/api/hub/training/events/${encodeURIComponent(eventId)}/registrations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ participantName: name }),
    });
    if (res.ok) {
      setPartName((p) => ({ ...p, [eventId]: '' }));
      await loadData();
    }
  };

  return (
    <div className="space-y-6">
      <Card padding="lg">
        <h3 className="font-display text-lg font-bold text-[#171A18] flex items-center gap-2">
          <HelpCircle className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
          <span>Pusat Bantuan & SOP Resmi DGOINKS Hub</span>
        </h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 text-xs">
          {guides.map((g) => (
            <div key={g.code} className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-1">
              <p className="font-mono text-[11px] font-bold text-[#174B3D]">{g.code}</p>
              <p className="font-semibold text-[#171A18]">{g.title}</p>
              <p className="text-[#68716B] leading-relaxed">{g.summary}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card padding="lg">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-display text-base font-bold text-[#171A18] flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
            <span>Training Center Mitra (Opsional Kebijakan Perusahaan)</span>
          </h4>
          <StatusBadge
            tone={trainingEnabled ? 'success' : 'neutral'}
            label={trainingEnabled ? 'Diaktifkan Perusahaan' : 'Belum Diaktifkan Admin'}
          />
        </div>

        {!trainingEnabled ? (
          <p className="mt-3 text-xs text-[#68716B]">
            Fungsi Training Center hanya tampil dan dapat digunakan apabila Administrator PT AINK JAYA SEJAHTERA mengaktifkannya untuk DGOINKS Hub ini.
          </p>
        ) : (
          <div className="mt-4 space-y-4 text-xs">
            <form onSubmit={handleCreateEvent} className="grid gap-2 sm:grid-cols-4">
              <input
                type="text"
                required
                placeholder="Judul Pelatihan *"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-9 rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
              />
              <input
                type="text"
                required
                placeholder="Topik Produk / Bisnis *"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="h-9 rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
              />
              <input
                type="datetime-local"
                required
                aria-label="Jadwal mulai pelatihan"
                value={startAt}
                onChange={(e) => setStartAt(e.target.value)}
                className="h-9 rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
              />
              <Button type="submit" variant="primary" size="sm">Buat Jadwal</Button>
            </form>
            {feedback ? <p className="text-[#174B3D]">{feedback}</p> : null}

            <div className="space-y-3">
              {events.map((ev) => (
                <div key={ev.id} className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 space-y-2">
                  <div className="flex flex-wrap justify-between gap-2">
                    <p className="font-semibold text-[#171A18]">{ev.title} · {ev.topic}</p>
                    <span className="font-mono text-[#68716B]">{ev.scheduledStartAt}</span>
                  </div>
                  <p className="text-[#68716B]">Peserta terdaftar: {(ev.registrations ?? []).length}</p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Nama peserta baru..."
                      value={partName[ev.id] ?? ''}
                      onChange={(e) => setPartName((p) => ({ ...p, [ev.id]: e.target.value }))}
                      className="h-8 flex-1 rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                    />
                    <Button type="button" variant="outline" size="sm" onClick={() => handleAddParticipant(ev.id)}>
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
