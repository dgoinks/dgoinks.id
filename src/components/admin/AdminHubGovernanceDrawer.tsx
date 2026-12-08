import { CheckCircle2, ShieldAlert, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  HUB_MENU_DEFINITIONS,
  buildDefaultHubPermissions,
  formatHubOperationalStatusLabel,
  type HubMenuKey,
  type HubMenuPermissions,
} from '../../shared/dgoinksHub';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/StatusBadge';

export function AdminHubGovernanceDrawer({
  partnerId,
  canManage,
  onClose,
  onChanged,
}: {
  partnerId: string;
  canManage: boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  // Lifecycle Action Reason
  const [reasonDraft, setReasonDraft] = useState('');

  // Hub Payment Profile Verification (Admin verifies only; never edits Hub account)
  const [paymentVerifyReason, setPaymentVerifyReason] = useState('');
  const [approvePersonalAccount, setApprovePersonalAccount] = useState(false);

  // Config & Flags
  const [pickupEnabled, setPickupEnabled] = useState(true);
  const [deliveryEnabled, setDeliveryEnabled] = useState(true);
  const [dropshipEnabled, setDropshipEnabled] = useState(true);
  const [posEnabled, setPosEnabled] = useState(true);
  const [resellerStockSaleEnabled, setResellerStockSaleEnabled] = useState(true);
  const [cashPaymentEnabled, setCashPaymentEnabled] = useState(false);
  const [trainingCenterEnabled, setTrainingCenterEnabled] = useState(false);
  const [isPublicListed, setIsPublicListed] = useState(true);
  const [deliveryCoverageAreasText, setDeliveryCoverageAreasText] = useState('');
  const [deliveryTariffMode, setDeliveryTariffMode] = useState<'unconfigured' | 'free' | 'flat'>('unconfigured');
  const [deliveryFlatFeeAmount, setDeliveryFlatFeeAmount] = useState('');
  const [maxDailyOrders, setMaxDailyOrders] = useState('');
  const [maxStockCapacityUnits, setMaxStockCapacityUnits] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [serviceArea, setServiceArea] = useState('');
  const [operatingHours, setOperatingHours] = useState('');
  const [operationalPhone, setOperationalPhone] = useState('');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [permissions, setPermissions] = useState<HubMenuPermissions>(buildDefaultHubPermissions());

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch(`/api/enterprise/hubs/${encodeURIComponent(partnerId)}/overview`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', message: json.message ?? 'Gagal memuat detail Hub.' });
        return;
      }
      setData(json);
      const hp = json.hubProfile ?? {};
      const pp = json.partner ?? {};
      setPickupEnabled(Boolean(hp.pickupEnabled));
      setDeliveryEnabled(hp.deliveryEnabled !== false);
      setDropshipEnabled(Boolean(hp.dropshipEnabled));
      setPosEnabled(Boolean(hp.posEnabled));
      setResellerStockSaleEnabled(Boolean(hp.resellerStockSaleEnabled));
      setCashPaymentEnabled(Boolean(hp.cashPaymentEnabled));
      setTrainingCenterEnabled(Boolean(hp.trainingCenterEnabled));
      setIsPublicListed(Boolean(pp.isPublicListed));
      const coverageList = Array.isArray(hp.deliveryCoverageAreas) ? hp.deliveryCoverageAreas : [];
      setDeliveryCoverageAreasText(coverageList.join(', '));
      const tMode = String(hp.deliveryTariffMode ?? 'unconfigured').toLowerCase();
      setDeliveryTariffMode(
        tMode === 'free' || tMode === 'flat' ? tMode : 'unconfigured'
      );
      setDeliveryFlatFeeAmount(
        hp.deliveryFlatFeeAmount !== null && hp.deliveryFlatFeeAmount !== undefined
          ? String(hp.deliveryFlatFeeAmount)
          : ''
      );
      setMaxDailyOrders(
        hp.maxDailyOrders !== null && hp.maxDailyOrders !== undefined ? String(hp.maxDailyOrders) : ''
      );
      setMaxStockCapacityUnits(
        hp.maxStockCapacityUnits !== null && hp.maxStockCapacityUnits !== undefined
          ? String(hp.maxStockCapacityUnits)
          : ''
      );
      setStreetAddress(hp.streetAddress || pp.publicAddress || '');
      setServiceArea(hp.serviceArea || pp.cityProvince || '');
      setOperatingHours(pp.operatingHours || '');
      setOperationalPhone(hp.operationalPhone || pp.phoneWhatsapp || '');
      setLatitude(pp.latitude || '');
      setLongitude(pp.longitude || '');
      setPermissions(json.permissions ?? buildDefaultHubPermissions());
      setApprovePersonalAccount(Boolean(json.paymentProfile?.personalAccountApprovedByUserId));
    } finally {
      setLoading(false);
    }
  }, [partnerId]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleLifecycle = async (action: 'activate' | 'suspend' | 'terminate') => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch(
        `/api/enterprise/hubs/${encodeURIComponent(partnerId)}/${action}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ reason: reasonDraft.trim() || undefined }),
        }
      );
      const json = await res.json();
      setFeedback({
        type: res.ok ? 'success' : 'error',
        message: json.message ?? 'Status diperbarui.',
      });
      if (res.ok) {
        setReasonDraft('');
        await loadOverview();
        await onChanged();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyPaymentProfile = async (decision: 'VERIFIED' | 'REJECTED') => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch(
        `/api/enterprise/hubs/${encodeURIComponent(partnerId)}/payment-profile/verify`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            decision,
            reason: paymentVerifyReason.trim() || undefined,
            approvePersonalAccount,
          }),
        }
      );
      const json = await res.json();
      setFeedback({
        type: res.ok ? 'success' : 'error',
        message: json.message ?? 'Status profil pembayaran Hub diperbarui.',
      });
      if (res.ok) {
        setPaymentVerifyReason('');
        await loadOverview();
        await onChanged();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch(
        `/api/enterprise/hubs/${encodeURIComponent(partnerId)}/config`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            pickupEnabled,
            deliveryEnabled,
            dropshipEnabled,
            posEnabled,
            resellerStockSaleEnabled,
            cashPaymentEnabled,
            trainingCenterEnabled,
            isPublicListed,
            deliveryCoverageAreas: deliveryCoverageAreasText
              .split(/[,;\n]+/)
              .map((s) => s.trim())
              .filter(Boolean),
            deliveryTariffMode,
            deliveryFlatFeeAmount:
              deliveryTariffMode === 'flat'
                ? deliveryFlatFeeAmount === ''
                  ? null
                  : Number(deliveryFlatFeeAmount)
                : deliveryTariffMode === 'free'
                  ? 0
                  : null,
            maxDailyOrders: maxDailyOrders.trim() === '' ? null : Number(maxDailyOrders),
            maxStockCapacityUnits:
              maxStockCapacityUnits.trim() === '' ? null : Number(maxStockCapacityUnits),
            streetAddress,
            serviceArea,
            operatingHours,
            operationalPhone,
            latitude,
            longitude,
            permissions,
          }),
        }
      );
      const json = await res.json();
      setFeedback({
        type: res.ok ? 'success' : 'error',
        message: json.message ?? 'Konfigurasi tersimpan.',
      });
      if (res.ok) {
        await loadOverview();
        await onChanged();
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleAllMenus = (enabled: boolean) => {
    const next = { ...permissions };
    for (const def of HUB_MENU_DEFINITIONS) {
      next[def.key] = enabled;
    }
    setPermissions(next);
  };

  const toggleMenu = (key: HubMenuKey) => {
    setPermissions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const opStatus = data?.hubProfile?.operationalStatus ?? 'APPROVED';

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]">
      <div
        className="h-full w-full max-w-2xl overflow-y-auto bg-[#FFFFFF] p-4 sm:p-6 shadow-2xl space-y-5"
        data-testid="admin-hub-governance-drawer"
      >
        <div className="flex items-start justify-between border-b border-[#E7EBE8] pb-4">
          <div>
            <p className="font-mono text-xs font-bold text-[#174B3D]">
              {data?.partner?.partnerCode || partnerId} · {data?.owner?.memberId || '-'}
            </p>
            <h3 className="mt-0.5 font-display text-lg font-bold text-[#171A18]">
              {data?.partner?.businessName || 'Kelola Operasional DGOINKS Hub'}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {data ? (
              <StatusBadge
                tone={opStatus === 'ACTIVE' ? 'success' : ['SUSPENDED', 'TERMINATED'].includes(opStatus) ? 'error' : 'warning'}
                label={formatHubOperationalStatusLabel(opStatus)}
              />
            ) : null}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup panel Hub"
              className="rounded-lg p-1.5 text-[#68716B] hover:bg-[#F8FAF8] cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {feedback ? (
          <div
            className={`rounded-[10px] border px-3.5 py-2.5 text-xs ${
              feedback.type === 'success'
                ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
            }`}
          >
            {feedback.message}
          </div>
        ) : null}

        {loading ? (
          <p className="text-xs text-[#68716B]">Memuat data operasional DGOINKS Hub...</p>
        ) : (
          <>
            {/* 1. Operational Status Lifecycle */}
            <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-3 text-xs">
              <p className="font-display text-sm font-bold text-[#171A18] flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                <span>Aktivasi & Status Operasional Hub</span>
              </p>
              <input
                type="text"
                value={reasonDraft}
                onChange={(e) => setReasonDraft(e.target.value)}
                placeholder="Alasan audit (wajib saat Suspend atau Terminate)..."
                className="h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
              />
              {canManage ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={saving || opStatus === 'TERMINATED'}
                    onClick={() => handleLifecycle('activate')}
                  >
                    Aktifkan Hub (ACTIVE)
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saving || opStatus === 'TERMINATED'}
                    onClick={() => handleLifecycle('suspend')}
                  >
                    Nonaktifkan Sementara (SUSPEND)
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saving || opStatus === 'TERMINATED'}
                    onClick={() => handleLifecycle('terminate')}
                  >
                    Hentikan Permanen (TERMINATE)
                  </Button>
                </div>
              ) : null}
            </div>

            {/* 1b. Read-Only Hub Payment Profile Verification (Never Overwrites Hub Account) */}
            <div
              className="rounded-[14px] border border-[#DCE8D0] bg-[#FFFFFF] p-4 space-y-3 text-xs"
              data-testid="admin-hub-payment-verify-card"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-display text-sm font-bold text-[#171A18]">
                    Verifikasi Rekening Bank & QRIS Resmi DGOINKS Hub
                  </p>
                  <p className="text-[11px] text-[#68716B]">
                    Pembayaran pelanggan masuk langsung ke rekening/QRIS ini. Admin hanya meninjau & memverifikasi (tidak dapat mengubah nomor rekening Hub).
                  </p>
                </div>
                <StatusBadge
                  tone={
                    data?.paymentProfile?.verificationStatus === 'VERIFIED'
                      ? 'success'
                      : data?.paymentProfile?.verificationStatus === 'REJECTED'
                        ? 'error'
                        : 'warning'
                  }
                  label={String(data?.paymentProfile?.verificationStatus ?? 'UNCONFIGURED')}
                />
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2 rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
                <div>
                  <p className="text-[11px] text-[#68716B]">Bank Resmi Hub</p>
                  <p className="font-semibold text-[#171A18]">
                    {data?.paymentProfile?.bankName || 'Belum diisi'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#68716B]">No. Rekening / Atas Nama</p>
                  <p className="font-mono font-semibold text-[#171A18]">
                    {data?.paymentProfile?.accountNumber || '-'}
                  </p>
                  <p className="text-[11px] text-[#355E51]">
                    {data?.paymentProfile?.accountHolder || '-'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#68716B]">QRIS Merchant ID</p>
                  <p className="font-mono font-semibold text-[#171A18]">
                    {data?.paymentProfile?.qrisMerchantId || 'Belum diisi'}
                  </p>
                  {data?.paymentProfile?.qrisImageUrl ? (
                    <a
                      href={data.paymentProfile.qrisImageUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-[#174B3D] underline"
                    >
                      Lihat Gambar QRIS Hub
                    </a>
                  ) : null}
                </div>
                <div>
                  <p className="text-[11px] text-[#68716B]">Metode Aktif & Kategori Rekening</p>
                  <p className="font-medium text-[#171A18]">
                    {[
                      data?.paymentProfile?.methods?.bank_transfer ? 'Transfer Bank' : null,
                      data?.paymentProfile?.methods?.qris_manual ? 'QRIS' : null,
                      data?.paymentProfile?.methods?.cod ? 'COD' : null,
                      data?.paymentProfile?.methods?.cash ? 'Tunai POS' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || '-'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#68716B]">
                    {data?.paymentProfile?.isPersonalAccount
                      ? data?.paymentProfile?.personalAccountApprovedByUserId
                        ? 'Rekening Pribadi (Pengecualian Disetujui Admin)'
                        : 'Rekening Pribadi (Perlu Persetujuan Kebijakan)'
                      : 'Rekening Usaha / Operasional Hub'}
                  </p>
                </div>
              </div>

              {data?.paymentProfile?.rejectedReason ? (
                <div className="rounded-[8px] border border-[#F4CCD1] bg-[#FCEEEF] px-3 py-2 text-[11px] text-[#9F303F]">
                  Catatan Penolakan Terakhir: {data.paymentProfile.rejectedReason}
                </div>
              ) : null}

              {canManage ? (
                <div className="space-y-2.5 pt-1">
                  {data?.paymentProfile?.isPersonalAccount ? (
                    <label className="flex items-center gap-2 rounded-[8px] border border-[#F4DF9B] bg-[#FEF7E0] px-3 py-2 cursor-pointer text-[#5C3A06]">
                      <input
                        type="checkbox"
                        checked={approvePersonalAccount}
                        onChange={(e) => setApprovePersonalAccount(e.target.checked)}
                        className="accent-[#174B3D]"
                      />
                      <span>
                        Setujui pengecualian kebijakan penggunaan rekening pribadi untuk Hub ini
                      </span>
                    </label>
                  ) : null}
                  <input
                    type="text"
                    value={paymentVerifyReason}
                    onChange={(e) => setPaymentVerifyReason(e.target.value)}
                    placeholder="Catatan verifikasi atau alasan penolakan (min. 5 karakter saat menolak)..."
                    className="h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-3"
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={saving}
                      onClick={() => handleVerifyPaymentProfile('VERIFIED')}
                    >
                      Verifikasi Sah (VERIFIED)
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={saving}
                      onClick={() => handleVerifyPaymentProfile('REJECTED')}
                    >
                      Tolak Profil (REJECTED)
                    </Button>
                  </div>
                </div>
              ) : null}

              {Array.isArray(data?.paymentProfileHistory) && data.paymentProfileHistory.length > 0 ? (
                <div className="pt-2 border-t border-[#E7EBE8]">
                  <p className="font-semibold text-[#171A18] mb-1.5">
                    Riwayat Perubahan & Verifikasi Profil Pembayaran
                  </p>
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {data.paymentProfileHistory.slice(0, 8).map((hist: any) => (
                      <div
                        key={hist.id}
                        className="flex items-start justify-between gap-2 rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 py-1.5 text-[11px]"
                      >
                        <div>
                          <span className="font-semibold text-[#174B3D]">{hist.actionType}</span>{' '}
                          <span className="text-[#68716B]">
                            ({hist.previousVerificationStatus || '-'} → {hist.nextVerificationStatus})
                          </span>
                          {hist.reason ? <p className="text-[#171A18]">{hist.reason}</p> : null}
                        </div>
                        <span className="shrink-0 font-mono text-[#68716B]">
                          {String(hist.createdAt ?? '').slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            {/* 2. Service Flags, Location & 19 Menu Permissions */}
            <form onSubmit={handleSaveConfig} className="space-y-4 text-xs">
              <div className="rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3">
                <p className="font-display text-sm font-bold text-[#171A18]">
                  Flag Layanan & Visibilitas Direktori Hub
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {[
                    ['pickupEnabled', 'Pickup Point Aktif', pickupEnabled, setPickupEnabled],
                    ['deliveryEnabled', 'Pengiriman Hub Aktif', deliveryEnabled, setDeliveryEnabled],
                    ['dropshipEnabled', 'Layanan Dropship Reseller', dropshipEnabled, setDropshipEnabled],
                    ['posEnabled', 'POS / Penjualan Langsung Hub', posEnabled, setPosEnabled],
                    ['resellerStockSaleEnabled', 'Penjualan Stok ke Reseller', resellerStockSaleEnabled, setResellerStockSaleEnabled],
                    ['cashPaymentEnabled', 'Izinkan Pembayaran Tunai di POS', cashPaymentEnabled, setCashPaymentEnabled],
                    ['trainingCenterEnabled', 'Aktifkan Training Center Mitra', trainingCenterEnabled, setTrainingCenterEnabled],
                    ['isPublicListed', 'Tampil di Direktori Lokasi Publik', isPublicListed, setIsPublicListed],
                  ].map(([id, label, checked, setter]) => (
                    <label
                      key={String(id)}
                      className="flex items-center gap-2 rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(checked)}
                        onChange={(e) => (setter as (v: boolean) => void)(e.target.checked)}
                        className="accent-[#174B3D]"
                      />
                      <span className="font-medium text-[#171A18]">{String(label)}</span>
                    </label>
                  ))}
                </div>

                {/* Delivery Tariff, Coverage & Capacity Governance */}
                <div className="rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 space-y-3">
                  <p className="font-semibold text-[#174B3D]">
                    Aturan Pengiriman Hub, Cakupan Area & Kapasitas Operasional
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-[#171A18]">
                        Area Cakupan Pengiriman (pisahkan koma)
                      </label>
                      <input
                        type="text"
                        value={deliveryCoverageAreasText}
                        onChange={(e) => setDeliveryCoverageAreasText(e.target.value)}
                        placeholder="Jakarta Selatan, Depok, Bekasi"
                        className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#171A18]">Mode Tarif Pengiriman</label>
                      <select
                        value={deliveryTariffMode}
                        onChange={(e) =>
                          setDeliveryTariffMode(e.target.value as 'unconfigured' | 'free' | 'flat')
                        }
                        aria-label="Mode tarif pengiriman Hub"
                        className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5"
                      >
                        <option value="unconfigured">Belum Dikonfigurasi Admin (Blokir Delivery)</option>
                        <option value="free">Gratis Ongkir dari Hub (Rp 0)</option>
                        <option value="flat">Tarif Flat per Pesanan</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-[#171A18]">Nominal Tarif Flat (IDR)</label>
                      <input
                        type="number"
                        min={0}
                        disabled={deliveryTariffMode !== 'flat'}
                        value={deliveryTariffMode === 'free' ? '0' : deliveryFlatFeeAmount}
                        onChange={(e) => setDeliveryFlatFeeAmount(e.target.value)}
                        placeholder={deliveryTariffMode === 'flat' ? '15000' : 'Khusus mode tarif flat'}
                        className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 tabular-nums disabled:bg-[#F1F3F2]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#171A18]">Batas Order Harian Hub (Opsional)</label>
                      <input
                        type="number"
                        min={1}
                        value={maxDailyOrders}
                        onChange={(e) => setMaxDailyOrders(e.target.value)}
                        placeholder="Kosongkan jika tanpa batas"
                        className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#171A18]">Kapasitas Maks. Stok Unit (Opsional)</label>
                      <input
                        type="number"
                        min={1}
                        value={maxStockCapacityUnits}
                        onChange={(e) => setMaxStockCapacityUnits(e.target.value)}
                        placeholder="Kosongkan jika tanpa batas"
                        className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 tabular-nums"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 pt-2">
                  <div>
                    <label className="block font-semibold text-[#171A18]">Alamat Lokasi</label>
                    <input
                      type="text"
                      value={streetAddress}
                      onChange={(e) => setStreetAddress(e.target.value)}
                      className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#171A18]">Area Layanan</label>
                    <input
                      type="text"
                      value={serviceArea}
                      onChange={(e) => setServiceArea(e.target.value)}
                      className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#171A18]">Jam Operasional</label>
                    <input
                      type="text"
                      value={operatingHours}
                      onChange={(e) => setOperatingHours(e.target.value)}
                      className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#171A18]">Telepon Operasional</label>
                    <input
                      type="text"
                      value={operationalPhone}
                      onChange={(e) => setOperationalPhone(e.target.value)}
                      className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#171A18]">Latitude</label>
                    <input
                      type="text"
                      value={latitude}
                      onChange={(e) => setLatitude(e.target.value)}
                      className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#171A18]">Longitude</label>
                    <input
                      type="text"
                      value={longitude}
                      onChange={(e) => setLongitude(e.target.value)}
                      className="mt-1 h-9 w-full rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-display text-sm font-bold text-[#171A18]">
                    Hak Akses 19 Menu Workspace DGOINKS Hub
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => toggleAllMenus(true)}
                      className="rounded-[6px] border border-[#E7EBE8] px-2 py-1 text-[11px] font-semibold text-[#174B3D] cursor-pointer"
                    >
                      Aktifkan Semua
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleAllMenus(false)}
                      className="rounded-[6px] border border-[#E7EBE8] px-2 py-1 text-[11px] font-semibold text-[#9F303F] cursor-pointer"
                    >
                      Matikan Semua
                    </button>
                  </div>
                </div>

                <div className="grid gap-1.5 sm:grid-cols-2">
                  {HUB_MENU_DEFINITIONS.map((m) => (
                    <label
                      key={m.key}
                      className="flex items-center gap-2 rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 py-1.5 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={permissions[m.key] !== false}
                        onChange={() => toggleMenu(m.key)}
                        className="accent-[#174B3D]"
                      />
                      <span className="text-[#171A18]">{m.labelId}</span>
                    </label>
                  ))}
                </div>
              </div>

              <Button type="submit" variant="primary" fullWidth disabled={saving}>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>{saving ? 'Menyimpan...' : 'Simpan Konfigurasi & Izin Menu Hub'}</span>
              </Button>
            </form>

            {/* 3. Warehouse Inventory & Central Supply Comparison */}
            <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-2 text-xs">
              <p className="font-display text-sm font-bold text-[#171A18]">
                Perbandingan Stok Gudang Pusat vs Mini Warehouse Hub ({data?.warehouse?.code || '-'})
              </p>
              {!data?.inventory?.length && !data?.centralInventory?.length ? (
                <p className="text-[#68716B]">Belum ada saldo stok di gudang Pusat maupun Hub ini.</p>
              ) : (
                <div className="overflow-x-auto rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF]">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="border-b border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Produk</th>
                        <th className="px-3 py-2 text-right font-semibold">Pusat (Tersedia)</th>
                        <th className="px-3 py-2 text-right font-semibold">Hub Tersedia</th>
                        <th className="px-3 py-2 text-right font-semibold">Cadangan / Rusak</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E7EBE8]">
                      {(data?.centralInventory?.length ? data.centralInventory : data?.inventory ?? []).map(
                        (row: any) => {
                          const hubMatch = (data?.inventory ?? []).find(
                            (h: any) =>
                              h.productId === row.productId &&
                              String(h.variantKey ?? 'default') === String(row.variantKey ?? 'default')
                          );
                          const centralMatch = (data?.centralInventory ?? []).find(
                            (c: any) =>
                              c.productId === row.productId &&
                              String(c.variantKey ?? 'default') === String(row.variantKey ?? 'default')
                          );
                          return (
                            <tr key={`${row.productId}-${row.variantKey}`}>
                              <td className="px-3 py-2 font-medium text-[#171A18]">
                                {row.productName}
                                {row.variantName ? ` · ${row.variantName}` : ''}
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-[#171A18]">
                                {centralMatch?.quantityAvailable ?? 0}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-semibold text-[#174B3D]">
                                {hubMatch?.quantityAvailable ?? 0}
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-[#68716B]">
                                {hubMatch?.quantityReserved ?? 0} / {hubMatch?.quantityUnsellable ?? 0}
                              </td>
                            </tr>
                          );
                        }
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
