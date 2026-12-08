import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Package,
  QrCode,
  ShoppingBag,
  Store,
  Truck,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatCurrencyAmount, type AppRoute, type AuthenticatedUser } from '../../../shared/ecosystem';
import {
  formatHubOperationalStatusLabel,
  parseHubDeliveryCoverageAreas,
} from '../../../shared/dgoinksHub';
import { apiFetch } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { StatusBadge } from '../../ui/StatusBadge';
import { DigitalMemberCard } from '../DigitalMemberCard';

export function HubDashboardPanel({
  dashboard,
  onSelectMenu,
}: {
  dashboard: any;
  onSelectMenu: (menu: string) => void;
}) {
  const kpis = dashboard?.kpis ?? {};
  const identity = dashboard?.identity ?? {};
  const initialPackage = dashboard?.initialPackage ?? null;
  const alerts: any[] = Array.isArray(dashboard?.lowStockAlerts) ? dashboard.lowStockAlerts : [];
  const recentOrders: any[] = Array.isArray(dashboard?.recentOrders) ? dashboard.recentOrders : [];

  const payProfile = dashboard?.paymentProfile ?? null;

  const operationalCards = [
    { label: 'Total Pesanan Hari Ini', val: String(kpis.ordersToday ?? 0), accent: 'text-[#174B3D]', tab: 'incoming_orders' },
    { label: 'Menunggu Pemrosesan', val: String(kpis.ordersAwaitingProcessing ?? 0), accent: 'text-[#8F5810]', tab: 'incoming_orders' },
    { label: 'Pesanan Siap Diambil', val: String(kpis.ordersReadyForPickup ?? 0), accent: 'text-[#174B3D]', tab: 'pickup_point' },
    { label: 'Pengiriman & Dropship', val: String(kpis.dropshipOrdersToProcess ?? 0), accent: 'text-[#2D5AB8]', tab: 'delivery_orders' },
    { label: 'Total Stok Hub (Unit)', val: String(kpis.totalHubStock ?? 0), accent: 'text-[#174B3D]', tab: 'inventory' },
    { label: 'Produk Stok Rendah', val: String(kpis.lowStockProductsCount ?? 0), accent: (kpis.lowStockProductsCount ?? 0) > 0 ? 'text-[#9F303F]' : 'text-[#171A18]', tab: 'inventory' },
    { label: 'Total Transaksi POS', val: String(kpis.posTransactionsCount ?? 0), accent: 'text-[#174B3D]', tab: 'pos' },
    { label: 'Pesanan Dikirim / Selesai', val: String(kpis.shippedOrdersCount ?? 0), accent: 'text-[#174B3D]', tab: 'delivery_orders' },
    { label: 'Pelanggan & Reseller', val: String(kpis.resellersServedCount ?? 0), accent: 'text-[#174B3D]', tab: 'customers' },
    { label: 'PO Pengadaan Aktif', val: String(kpis.activeProcurementOrdersCount ?? 0), accent: 'text-[#2D5AB8]', tab: 'stock_procurement' },
  ];

  const financeCards = [
    { label: 'Total Penjualan Hub', val: formatCurrencyAmount(kpis.totalHubSales ?? 0, 'IDR'), sub: `Web: ${formatCurrencyAmount(kpis.websiteSalesTotal ?? 0, 'IDR')} · POS: ${formatCurrencyAmount(kpis.posSalesTotal ?? 0, 'IDR')}`, accent: 'text-[#174B3D]', tab: 'reports' },
    { label: 'Bayar Masuk Terverifikasi', val: formatCurrencyAmount(kpis.verifiedCustomerPaymentsAmount ?? 0, 'IDR'), sub: 'Masuk langsung ke rekening/QRIS Hub', accent: 'text-[#174B3D]', tab: 'incoming_orders' },
    { label: 'Menunggu Verifikasi Bayar', val: `${kpis.paymentsPendingVerificationCount ?? 0} order`, sub: formatCurrencyAmount(kpis.paymentsPendingVerificationAmount ?? 0, 'IDR'), accent: (kpis.paymentsPendingVerificationCount ?? 0) > 0 ? 'text-[#8F5810]' : 'text-[#171A18]', tab: 'incoming_orders' },
    { label: 'Pembelian Stok ke Pusat', val: formatCurrencyAmount(kpis.hqProcurementPaymentsTotal ?? 0, 'IDR'), sub: 'Pembayaran pengadaan Hub → Pusat', accent: 'text-[#171A18]', tab: 'purchase_order_history' },
    { label: 'HPP (COGS) & Margin Kotor', val: kpis.cogsBasisAvailable ? formatCurrencyAmount(kpis.verifiedGrossMarginTotal ?? 0, 'IDR') : 'Belum Ada COGS', sub: kpis.cogsBasisAvailable ? `HPP: ${formatCurrencyAmount(kpis.verifiedCogsTotal ?? 0, 'IDR')}` : 'Menunggu transaksi lunas ber-HPP', accent: 'text-[#174B3D]', tab: 'reports' },
    { label: 'Biaya Operasional Hub', val: formatCurrencyAmount(kpis.operationalExpensesTotal ?? 0, 'IDR'), sub: 'Tercatat pada laporan Hub', accent: 'text-[#9F303F]', tab: 'reports' },
    { label: 'Total Refund Pelanggan', val: formatCurrencyAmount(kpis.refundsTotalAmount ?? 0, 'IDR'), sub: `${kpis.refundsCount ?? 0} transaksi refund Hub`, accent: (kpis.refundsCount ?? 0) > 0 ? 'text-[#9F303F]' : 'text-[#68716B]', tab: 'incoming_orders' },
    { label: 'Penjualan Ber-Affiliate', val: formatCurrencyAmount(kpis.affiliateAttributedSalesTotal ?? 0, 'IDR'), sub: `Komisi Pusat: ${formatCurrencyAmount(kpis.affiliateCommissionsCoveredByHqTotal ?? 0, 'IDR')} (Potong Hub: Rp 0)`, accent: 'text-[#28643B]', tab: 'reports' },
  ];

  return (
    <div className="space-y-6" data-testid="hub-dashboard-kpis">
      {payProfile ? (
        <div
          className={`rounded-[16px] border p-4 flex flex-wrap items-center justify-between gap-3 text-xs ${
            payProfile.verificationStatus === 'VERIFIED'
              ? 'border-[#B9DBA0] bg-[#EAF6E5]/70 text-[#174B3D]'
              : 'border-[#E7CFA2] bg-[#FDF4D9] text-[#6B4A08]'
          }`}
        >
          <div>
            <p className="font-semibold">
              Status Rekening & QRIS Penerimaan Pembayaran Hub: {payProfile.verificationStatus}
            </p>
            <p className="mt-0.5 text-[11px]">
              {payProfile.verificationStatus === 'VERIFIED'
                ? `${payProfile.bankName || '-'} · ${payProfile.accountNumber || '-'} (a.n. ${payProfile.accountHolder || '-'}) siap menerima pembayaran langsung pelanggan.`
                : 'Lengkapi rekening/QRIS di menu Profil Hub agar pembayaran transfer & QRIS pelanggan aktif.'}
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => onSelectMenu('hub_profile')}>
            Kelola Rekening & QRIS Hub
          </Button>
        </div>
      ) : null}

      <div className="space-y-3">
        <p className="text-xs font-bold uppercase tracking-wide text-[#68716B]">
          Ringkasan Operasional & Stok Hub (10 KPI)
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {operationalCards.map((c) => (
            <button
              key={c.label}
              type="button"
              onClick={() => onSelectMenu(c.tab)}
              className="text-left rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 transition-colors hover:border-[#8FD85B] cursor-pointer"
            >
              <p className="text-[11px] font-medium text-[#68716B]">{c.label}</p>
              <p className={`mt-1.5 font-display text-xl font-bold tabular-nums ${c.accent}`}>
                {c.val}
              </p>
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <p className="text-xs font-bold uppercase tracking-wide text-[#68716B]">
          Arus Pembayaran Langsung, HPP & Komisi Pusat (8 KPI)
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {financeCards.map((c) => (
            <button
              key={c.label}
              type="button"
              onClick={() => onSelectMenu(c.tab)}
              className="text-left rounded-[16px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 transition-colors hover:border-[#8FD85B] cursor-pointer"
            >
              <p className="text-[11px] font-medium text-[#5A695E]">{c.label}</p>
              <p className={`mt-1.5 font-display text-lg font-bold tabular-nums ${c.accent}`}>
                {c.val}
              </p>
              <p className="mt-1 text-[11px] text-[#68716B]">{c.sub}</p>
            </button>
          ))}
        </div>
      </div>

      {initialPackage ? (
        <Card padding="lg" className="border-[#DCE8D0] bg-[#FAFFF4] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#28643B] flex items-center gap-1.5">
                <Package className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {initialPackage.packageName || 'DGOINKS HUB PARTNER'} · {initialPackage.orderNumber}
                </span>
              </p>
              <p className="text-xs text-[#5A695E] mt-0.5">
                Wilayah Operasional: <strong className="text-[#171A18]">{identity.serviceArea || identity.cityProvince || '-'}</strong> · Member ID:{' '}
                <span className="font-mono font-bold text-[#174B3D]">{identity.memberId || '-'}</span>
              </p>
            </div>
            <div className="text-right tabular-nums">
              <p className="font-display text-sm font-bold text-[#174B3D]">
                {formatCurrencyAmount(initialPackage.productValueAmount ?? 500000, 'IDR')}
              </p>
              <p className="text-[11px] text-[#5A695E]">
                {initialPackage.fulfillmentStatus} · {initialPackage.paymentStatus}
              </p>
            </div>
          </div>

          {Array.isArray(initialPackage.items) && initialPackage.items.length > 0 ? (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              {initialPackage.items.map((it: any, idx: number) => (
                <div
                  key={`${it.productId || idx}`}
                  className="flex items-center justify-between rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2"
                >
                  <span className="truncate pr-2 text-[#171A18]">
                    {it.productNameSnapshot || it.productId} ({it.quantity}x)
                  </span>
                  <span className="font-mono font-semibold text-[#174B3D] tabular-nums shrink-0">
                    {formatCurrencyAmount(it.lineTotalValue ?? 0, 'IDR')}
                  </span>
                </div>
              ))}
            </div>
          ) : null}

          {initialPackage.deliveredAt ? (
            <p className="text-[11px] text-[#28643B]">
              Bukti Serah Terima: {initialPackage.courierName || '-'}
              {initialPackage.trackingNumber ? ` · Resi ${initialPackage.trackingNumber}` : ''}
              {initialPackage.deliveryProofNotes ? ` — ${initialPackage.deliveryProofNotes}` : ''}
            </p>
          ) : null}
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card padding="lg" className="lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-[#171A18] flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-[#8F5810]" aria-hidden="true" />
              <span>Peringatan Stok Minimum Hub</span>
            </h3>
            <Button variant="outline" size="sm" onClick={() => onSelectMenu('stock_procurement')}>
              Pengadaan
            </Button>
          </div>
          {alerts.length === 0 ? (
            <p className="mt-4 text-xs text-[#68716B]">
              Semua SKU tersedia aman di atas batas stok minimum gudang Hub.
            </p>
          ) : (
            <ul className="mt-4 space-y-2 text-xs">
              {alerts.map((a) => (
                <li
                  key={a.id}
                  className="flex items-center justify-between rounded-[12px] border border-[#E7CB97] bg-[#FFF8EB] px-3 py-2"
                >
                  <span className="font-medium text-[#171A18]">{a.productName}</span>
                  <span className="font-mono font-bold tabular-nums text-[#9F303F]">
                    {a.quantityAvailable} / min {a.reorderThreshold}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card padding="lg" className="lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-[#171A18] flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
              <span>Pesanan Hub Terbaru</span>
            </h3>
            <Button variant="outline" size="sm" onClick={() => onSelectMenu('incoming_orders')}>
              Lihat Semua
            </Button>
          </div>
          {recentOrders.length === 0 ? (
            <p className="mt-4 text-xs text-[#68716B]">Belum ada pesanan masuk pada DGOINKS Hub ini.</p>
          ) : (
            <div className="mt-4 divide-y divide-[#E7EBE8]">
              {recentOrders.map((o) => (
                <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                  <div>
                    <p className="font-mono font-bold text-[#171A18]">{o.orderNumber}</p>
                    <p className="text-[#68716B]">
                      {o.guestName || 'Member DGOINKS'} · {o.orderChannel}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-semibold text-[#174B3D]">
                      {formatCurrencyAmount(o.totalAmount ?? 0, o.currency ?? 'IDR')}
                    </p>
                    <p className="text-[11px] text-[#68716B]">{o.orderStatus}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

export function HubProfilePanel({
  statusData,
  onSaved,
}: {
  statusData: any;
  onSaved: () => Promise<void>;
}) {
  const hp = statusData?.hubProfile ?? {};
  const pp = statusData?.partnerProfile ?? {};
  const parsedHours = (() => {
    try {
      const obj = hp.operatingHoursJson ? JSON.parse(hp.operatingHoursJson) : null;
      return obj?.schedule || pp.operatingHours || 'Senin - Sabtu 08:30 - 17:00 WIB';
    } catch {
      return pp.operatingHours || 'Senin - Sabtu 08:30 - 17:00 WIB';
    }
  })();

  const coverageAreas = parseHubDeliveryCoverageAreas(
    hp.deliveryCoverageAreasJson,
    hp.serviceArea
  );
  const tariffMode = String(hp.deliveryTariffMode ?? 'unconfigured').toLowerCase();

  const [streetAddress, setStreetAddress] = useState(hp.streetAddress || pp.publicAddress || '');
  const [district, setDistrict] = useState(hp.district || '');
  const [cityProvince, setCityProvince] = useState(pp.cityProvince || '');
  const [postalCode, setPostalCode] = useState(hp.postalCode || '');
  const [operationalPhone, setOperationalPhone] = useState(hp.operationalPhone || pp.phoneWhatsapp || '');
  const [serviceArea, setServiceArea] = useState(hp.serviceArea || pp.cityProvince || '');
  const [operatingHours, setOperatingHours] = useState(parsedHours);
  const [storageCapacityNote, setStorageCapacityNote] = useState(hp.storageCapacityNote || '');
  const [isPublicListed, setIsPublicListed] = useState(Boolean(pp.isPublicListed));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Official Hub Payment Profile state
  const [payLoading, setPayLoading] = useState(true);
  const [payProfile, setPayProfile] = useState<any | null>(null);
  const [payHistory, setPayHistory] = useState<any[]>([]);
  const [paymentBankName, setPaymentBankName] = useState('');
  const [paymentAccountNumber, setPaymentAccountNumber] = useState('');
  const [paymentAccountHolder, setPaymentAccountHolder] = useState('');
  const [paymentQrisMerchantId, setPaymentQrisMerchantId] = useState('');
  const [paymentQrisImageUrl, setPaymentQrisImageUrl] = useState('');
  const [paymentQrisPayload, setPaymentQrisPayload] = useState('');
  const [paymentIsPersonalAccount, setPaymentIsPersonalAccount] = useState(false);
  const [paymentMethods, setPaymentMethods] = useState<string[]>(['bank_transfer', 'qris_manual', 'cod', 'cash']);
  const [paySaving, setPaySaving] = useState(false);
  const [payFeedback, setPayFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const loadPaymentProfile = async () => {
    setPayLoading(true);
    try {
      const res = await apiFetch('/api/hub/payment-profile', { credentials: 'same-origin' });
      const json = await res.json();
      if (res.ok && json.profile) {
        const p = json.profile;
        setPayProfile(p);
        setPayHistory(Array.isArray(json.history) ? json.history : []);
        setPaymentBankName(p.bankName || '');
        setPaymentAccountNumber(p.accountNumber || '');
        setPaymentAccountHolder(p.accountHolder || '');
        setPaymentQrisMerchantId(p.qrisMerchantId || '');
        setPaymentQrisImageUrl(p.qrisImageUrl || '');
        setPaymentQrisPayload(p.qrisPayload || '');
        setPaymentIsPersonalAccount(Boolean(p.isPersonalAccount));
        setPaymentMethods(Array.isArray(p.activeMethods) ? p.activeMethods : ['bank_transfer', 'qris_manual', 'cod', 'cash']);
      }
    } finally {
      setPayLoading(false);
    }
  };

  useEffect(() => {
    loadPaymentProfile();
  }, []);

  const toggleMethod = (code: string) => {
    setPaymentMethods((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleSavePaymentProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setPaySaving(true);
    setPayFeedback(null);
    try {
      const res = await apiFetch('/api/hub/payment-profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          paymentBankName,
          paymentAccountNumber,
          paymentAccountHolder,
          paymentQrisMerchantId,
          paymentQrisImageUrl,
          paymentQrisPayload,
          paymentIsPersonalAccount,
          paymentMethods,
        }),
      });
      const json = await res.json();
      setPayFeedback({
        type: res.ok ? 'success' : 'error',
        message: json.message ?? 'Profil pembayaran Hub diperbarui.',
      });
      if (res.ok) {
        await loadPaymentProfile();
        await onSaved();
      }
    } finally {
      setPaySaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/hub/setup', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          streetAddress,
          district,
          cityProvince,
          postalCode,
          operationalPhone,
          serviceArea,
          operatingHours,
          storageCapacityNote,
          isPublicListed,
        }),
      });
      const json = await res.json();
      setFeedback({ type: res.ok ? 'success' : 'error', message: json.message ?? 'Tersimpan.' });
      if (res.ok) await onSaved();
    } finally {
      setSaving(false);
    }
  };

  const payStatus = payProfile?.verificationStatus ?? 'UNCONFIGURED';

  return (
    <div className="space-y-6">
      <Card padding="lg">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E7EBE8] pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-[#171A18]">Profil & Konfigurasi DGOINKS Hub</h3>
            <p className="mt-0.5 text-xs text-[#68716B]">
              Alamat lokasi fisik, jam layanan pickup, kapasitas mini warehouse, dan kontak operasional resmi.
            </p>
          </div>
          <StatusBadge
            tone={statusData?.operationalStatus === 'ACTIVE' ? 'success' : 'warning'}
            label={formatHubOperationalStatusLabel(statusData?.operationalStatus)}
          />
        </div>

        <form onSubmit={handleSave} className="mt-5 grid gap-4 sm:grid-cols-2 text-xs">
          <div className="sm:col-span-2">
            <label htmlFor="hub-prof-street" className="block font-semibold text-[#171A18]">
              Alamat Lengkap Lokasi Hub *
            </label>
            <input
              id="hub-prof-street"
              type="text"
              required
              value={streetAddress}
              onChange={(e) => setStreetAddress(e.target.value)}
              className="mt-1 h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hub-prof-city" className="block font-semibold text-[#171A18]">
              Kota & Provinsi *
            </label>
            <input
              id="hub-prof-city"
              type="text"
              required
              value={cityProvince}
              onChange={(e) => setCityProvince(e.target.value)}
              className="mt-1 h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hub-prof-district" className="block font-semibold text-[#171A18]">
              Kecamatan / Wilayah
            </label>
            <input
              id="hub-prof-district"
              type="text"
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              className="mt-1 h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hub-prof-phone" className="block font-semibold text-[#171A18]">
              Kontak Operasional (HP/WA) *
            </label>
            <input
              id="hub-prof-phone"
              type="text"
              required
              value={operationalPhone}
              onChange={(e) => setOperationalPhone(e.target.value)}
              className="mt-1 h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hub-prof-postal" className="block font-semibold text-[#171A18]">
              Kode Pos
            </label>
            <input
              id="hub-prof-postal"
              type="text"
              value={postalCode}
              onChange={(e) => setPostalCode(e.target.value)}
              className="mt-1 h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hub-prof-hours" className="block font-semibold text-[#171A18]">
              Jam Operasional & Pickup *
            </label>
            <input
              id="hub-prof-hours"
              type="text"
              required
              value={operatingHours}
              onChange={(e) => setOperatingHours(e.target.value)}
              className="mt-1 h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hub-prof-area" className="block font-semibold text-[#171A18]">
              Area Layanan Pengiriman & Pickup *
            </label>
            <input
              id="hub-prof-area"
              type="text"
              required
              value={serviceArea}
              onChange={(e) => setServiceArea(e.target.value)}
              className="mt-1 h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="hub-prof-cap" className="block font-semibold text-[#171A18]">
              Kapasitas Mini Warehouse & Fasilitas Penyimpanan
            </label>
            <input
              id="hub-prof-cap"
              type="text"
              value={storageCapacityNote}
              onChange={(e) => setStorageCapacityNote(e.target.value)}
              placeholder="Contoh: Gudang berpendingin 24m², rak palet kering, meja pickup & konsultasi"
              className="mt-1 h-10 w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-sm"
            />
          </div>
          <label className="sm:col-span-2 flex items-center gap-2 rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 font-medium text-[#171A18] cursor-pointer">
            <input
              type="checkbox"
              checked={isPublicListed}
              onChange={(e) => setIsPublicListed(e.target.checked)}
              className="accent-[#174B3D]"
            />
            <span>Tampilkan alamat DGOINKS Hub pada Direktori Lokasi & Pickup Point Publik</span>
          </label>

          {feedback ? (
            <div
              className={`sm:col-span-2 rounded-[10px] border px-3.5 py-2.5 text-xs ${
                feedback.type === 'success'
                  ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                  : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
              }`}
            >
              {feedback.message}
            </div>
          ) : null}

          <div className="sm:col-span-2">
            <Button type="submit" variant="primary" disabled={saving}>
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Konfigurasi Operasional Hub'}</span>
            </Button>
          </div>
        </form>
      </Card>

      {/* Official Hub Payment Profile (Bank & QRIS) */}
      <Card padding="lg" className="border-[#B9DBA0]" data-testid="hub-payment-profile-card">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCE8D0] pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-[#171A18]">
              Profil Rekening & QRIS Resmi DGOINKS Hub
            </h3>
            <p className="mt-0.5 text-xs text-[#68716B]">
              Seluruh pembayaran pelanggan (Website & POS) masuk langsung ke rekening atau QRIS Hub ini setelah diverifikasi Admin.
            </p>
          </div>
          <StatusBadge
            tone={
              payStatus === 'VERIFIED'
                ? 'success'
                : payStatus === 'REJECTED'
                  ? 'error'
                  : 'warning'
            }
            label={payStatus}
          />
        </div>

        {payStatus === 'VERIFIED' ? (
          <div className="mt-4 rounded-[10px] border border-[#E7CFA2] bg-[#FDF4D9]/70 px-3.5 py-2.5 text-xs text-[#6B4A08]">
            <strong>Catatan Keamanan:</strong> Mengubah nama bank, nomor rekening, nama pemilik rekening, QRIS, atau status rekening pribadi akan otomatis mereset status verifikasi kembali ke <strong>PENDING_VERIFICATION</strong> hingga disetujui ulang oleh Admin.
          </div>
        ) : null}

        {payStatus === 'REJECTED' && payProfile?.rejectedReason ? (
          <div className="mt-4 rounded-[10px] border border-[#F4CCD1] bg-[#FCEEEF] px-3.5 py-2.5 text-xs text-[#9F303F]">
            <strong>Profil Pembayaran Ditolak Admin:</strong> {payProfile.rejectedReason}
          </div>
        ) : null}

        {payLoading ? (
          <p className="mt-4 text-xs text-[#68716B]">Memuat profil rekening & QRIS Hub...</p>
        ) : (
          <form onSubmit={handleSavePaymentProfile} className="mt-4 grid gap-3 sm:grid-cols-2 text-xs">
            <div>
              <label htmlFor="hub-pay-bank" className="block font-semibold text-[#171A18]">
                Nama Bank *
              </label>
              <input
                id="hub-pay-bank"
                type="text"
                value={paymentBankName}
                onChange={(e) => setPaymentBankName(e.target.value)}
                placeholder="BCA / Mandiri / BRI / BSI"
                className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-3"
              />
            </div>
            <div>
              <label htmlFor="hub-pay-accno" className="block font-semibold text-[#171A18]">
                Nomor Rekening Hub *
              </label>
              <input
                id="hub-pay-accno"
                type="text"
                value={paymentAccountNumber}
                onChange={(e) => setPaymentAccountNumber(e.target.value)}
                placeholder="1234567890"
                className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 font-mono"
              />
            </div>
            <div>
              <label htmlFor="hub-pay-holder" className="block font-semibold text-[#171A18]">
                Nama Pemilik Rekening *
              </label>
              <input
                id="hub-pay-holder"
                type="text"
                value={paymentAccountHolder}
                onChange={(e) => setPaymentAccountHolder(e.target.value)}
                placeholder="Nama Badan Usaha Hub atau Pemilik Terdaftar"
                className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-3"
              />
            </div>
            <div>
              <label htmlFor="hub-pay-qris-id" className="block font-semibold text-[#171A18]">
                QRIS Merchant ID / NMID (Opsional)
              </label>
              <input
                id="hub-pay-qris-id"
                type="text"
                value={paymentQrisMerchantId}
                onChange={(e) => setPaymentQrisMerchantId(e.target.value)}
                placeholder="ID1020304050"
                className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 font-mono"
              />
            </div>
            <div>
              <label htmlFor="hub-pay-qris-url" className="block font-semibold text-[#171A18]">
                URL Gambar QRIS Resmi (Opsional)
              </label>
              <input
                id="hub-pay-qris-url"
                type="url"
                value={paymentQrisImageUrl}
                onChange={(e) => setPaymentQrisImageUrl(e.target.value)}
                placeholder="https://..."
                className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-3"
              />
            </div>
            <div>
              <label htmlFor="hub-pay-qris-payload" className="block font-semibold text-[#171A18]">
                Payload QRIS String (Opsional)
              </label>
              <input
                id="hub-pay-qris-payload"
                type="text"
                value={paymentQrisPayload}
                onChange={(e) => setPaymentQrisPayload(e.target.value)}
                placeholder="00020101..."
                className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 font-mono"
              />
            </div>

            <div className="sm:col-span-2 space-y-2 pt-1">
              <p className="font-semibold text-[#171A18]">Metode Pembayaran Aktif di Hub:</p>
              <div className="grid gap-2 sm:grid-cols-4">
                {[
                  ['bank_transfer', 'Transfer Bank'],
                  ['qris_manual', 'QRIS Resmi Hub'],
                  ['cod', 'COD / Bayar di Tempat'],
                  ['cash', 'Tunai Kasir POS'],
                ].map(([code, label]) => (
                  <label
                    key={code}
                    className="flex items-center gap-2 rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 py-2 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={paymentMethods.includes(code)}
                      onChange={() => toggleMethod(code)}
                      className="accent-[#174B3D]"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>

            <label className="sm:col-span-2 flex items-start gap-2 rounded-[10px] border border-[#DCE8D0] bg-[#F8FAF8] p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={paymentIsPersonalAccount}
                onChange={(e) => setPaymentIsPersonalAccount(e.target.checked)}
                className="mt-0.5 accent-[#174B3D]"
              />
              <span>
                <strong>Rekening atas nama pribadi penanggung jawab Hub</strong> — Memerlukan persetujuan kebijakan eksplisit Admin Pusat saat verifikasi profil pembayaran.
              </span>
            </label>

            {payFeedback ? (
              <div
                className={`sm:col-span-2 rounded-[10px] border px-3.5 py-2.5 text-xs ${
                  payFeedback.type === 'success'
                    ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                    : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                }`}
              >
                {payFeedback.message}
              </div>
            ) : null}

            <div className="sm:col-span-2">
              <Button type="submit" variant="primary" disabled={paySaving}>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>{paySaving ? 'Menyimpan...' : 'Simpan & Ajukan Verifikasi Rekening / QRIS Hub'}</span>
              </Button>
            </div>
          </form>
        )}

        {payHistory.length > 0 ? (
          <div className="mt-5 border-t border-[#DCE8D0] pt-4">
            <p className="text-xs font-bold text-[#171A18]">Riwayat Perubahan Profil Pembayaran</p>
            <div className="mt-2 space-y-1.5 text-[11px] text-[#5A695E]">
              {payHistory.slice(0, 6).map((h) => (
                <div key={h.id} className="flex flex-wrap justify-between gap-2 rounded-[8px] border border-[#E7EBE8] bg-[#FAFFF4] px-2.5 py-1.5">
                  <span>
                    <strong className="text-[#171A18]">{h.actionType}</strong> ({h.previousVerificationStatus || '-'} →{' '}
                    <strong className="text-[#174B3D]">{h.nextVerificationStatus}</strong>)
                    {h.reason ? ` — ${h.reason}` : ''}
                  </span>
                  <span className="font-mono tabular-nums">{String(h.createdAt).slice(0, 16).replace('T', ' ')}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </Card>

      <Card padding="lg" className="border-[#E7EBE8] bg-[#F8FAF8]">
        <h4 className="font-display text-sm font-bold text-[#171A18]">
          Ketentuan Pengiriman & Kapasitas (Ditetapkan Perusahaan Pusat)
        </h4>
        <p className="mt-0.5 text-xs text-[#68716B]">
          Tarif pengiriman dan jangkauan area Hub dikendalikan secara terpusat oleh Administrator PT AINK JAYA SEJAHTERA.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs tabular-nums">
          <div className="rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] p-3">
            <span className="text-[#68716B]">Layanan Pickup / Delivery</span>
            <p className="mt-1 font-semibold text-[#171A18]">
              Pickup: {hp.pickupEnabled ? 'Aktif' : 'Nonaktif'} · Kirim: {hp.deliveryEnabled ? 'Aktif' : 'Nonaktif'}
            </p>
          </div>
          <div className="rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] p-3">
            <span className="text-[#68716B]">Tarif Pengiriman Resmi</span>
            <p className="mt-1 font-semibold text-[#174B3D]">
              {tariffMode === 'free'
                ? 'Gratis Ongkir Hub'
                : tariffMode === 'flat' && hp.deliveryFlatFeeAmount != null
                  ? `Flat ${formatCurrencyAmount(hp.deliveryFlatFeeAmount, 'IDR')}`
                  : 'Belum Ditetapkan Admin'}
            </p>
          </div>
          <div className="rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] p-3">
            <span className="text-[#68716B]">Batas Order / Kapasitas</span>
            <p className="mt-1 font-semibold text-[#171A18]">
              {hp.maxDailyOrders ? `${hp.maxDailyOrders} order/hari` : 'Tanpa batas harian'} ·{' '}
              {hp.maxStockCapacityUnits ? `${hp.maxStockCapacityUnits} unit` : 'Kapasitas fleksibel'}
            </p>
          </div>
          <div className="rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] p-3">
            <span className="text-[#68716B]">Area Cakupan Terdaftar</span>
            <p className="mt-1 font-medium text-[#171A18]">
              {coverageAreas.length > 0 ? coverageAreas.join(', ') : hp.serviceArea || '-'}
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}

export function HubMemberCardPanel({
  user,
  statusData,
  onNavigate,
}: {
  user: AuthenticatedUser;
  statusData: any;
  onNavigate: (route: AppRoute) => void;
}) {
  return (
    <div className="space-y-6">
      <Card padding="lg" className="border-[#B9DBA0] bg-[#EAF6E5]/55">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#174B3D]">
              IDENTITAS OPERASIONAL RESMI PT AINK JAYA SEJAHTERA
            </p>
            <h3 className="font-display text-xl font-bold text-[#171A18]">
              {statusData?.partnerProfile?.businessName || user.partnerProfile?.businessName}
            </h3>
            <p className="text-xs text-[#68716B]">
              Member ID Tunggal: <strong className="font-mono text-[#171A18]">{user.memberId}</strong> ·
              Kode Hub: <strong className="font-mono text-[#174B3D]">{statusData?.partnerProfile?.partnerCode}</strong> ·
              Gudang: <strong className="font-mono">{statusData?.warehouse?.code || '-'}</strong>
            </p>
          </div>
          <StatusBadge
            tone={statusData?.operationalStatus === 'ACTIVE' ? 'success' : 'warning'}
            label={formatHubOperationalStatusLabel(statusData?.operationalStatus)}
          />
        </div>
      </Card>
      <DigitalMemberCard user={user} onNavigate={onNavigate} />
    </div>
  );
}

export function HubCatalogPanel() {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    apiFetch('/api/hub/catalog', { credentials: 'same-origin' })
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
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E7EBE8] pb-4">
        <div>
          <h3 className="font-display text-lg font-bold text-[#171A18]">
            Katalog Produk Fisik & Harga Resmi Perusahaan
          </h3>
          <p className="mt-0.5 text-xs text-[#68716B]">
            Referensi harga resmi Retail, Member, Reseller, dan Pengadaan Hub langsung dari PT AINK JAYA SEJAHTERA.
          </p>
        </div>
      </div>

      {loading ? (
        <p className="mt-4 text-xs text-[#68716B]">Memuat katalog produk resmi...</p>
      ) : items.length === 0 ? (
        <p className="mt-4 text-xs text-[#68716B]">Belum ada produk fisik aktif dalam katalog.</p>
      ) : (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {items.map((p) => {
            const hubConfigured = Boolean(p.pricing?.hubPriceConfigured && p.pricing?.hubPrice != null);
            return (
              <div key={p.id} className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 text-xs space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-[11px] text-[#174B3D]">{p.sku}</p>
                    <p className="font-display text-sm font-bold text-[#171A18]">{p.name}</p>
                    <p className="text-[#68716B]">
                      {p.categoryName || 'Produk Alami'} · {p.unitLabel || 'Unit'}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <span className="inline-block rounded-[8px] border border-[#B9DBA0] bg-[#EAF6E5] px-2 py-1 font-bold text-[#174B3D]">
                      Stok: {p.hubStock?.available ?? 0}
                    </span>
                    <p className="mt-1 text-[11px] text-[#68716B]">
                      Cadangan: {p.hubStock?.reserved ?? 0} · Rusak: {p.hubStock?.unsellable ?? 0}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] p-2.5 tabular-nums">
                  <div>
                    <span className="text-[#68716B]">Harga Retail:</span>
                    <p className="font-semibold text-[#171A18]">
                      {p.pricing?.retailPrice != null ? formatCurrencyAmount(p.pricing.retailPrice, 'IDR') : '-'}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#68716B]">Harga Member:</span>
                    <p className="font-semibold text-[#171A18]">
                      {p.pricing?.memberPrice != null ? formatCurrencyAmount(p.pricing.memberPrice, 'IDR') : '-'}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#68716B]">Harga Reseller:</span>
                    <p className="font-semibold text-[#174B3D]">
                      {p.pricing?.resellerPrice != null ? formatCurrencyAmount(p.pricing.resellerPrice, 'IDR') : '-'}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#68716B]">Harga Beli Hub (Pusat):</span>
                    <p className={`font-semibold ${hubConfigured ? 'text-[#174B3D]' : 'text-[#9F303F]'}`}>
                      {hubConfigured
                        ? formatCurrencyAmount(p.pricing.hubPrice, 'IDR')
                        : 'Belum Ditetapkan Admin'}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

export { Boxes, Package, QrCode, ShoppingBag, Store, Truck, Users };
