import { CalendarClock, Percent, Plus, Store, Tag, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  applyPriceRounding,
  formatPromoBurdenBearerLabel,
  simulateCentralPricing,
  type PromoBurdenBearer,
  type RoundingMode,
} from '../../../shared/centralPricing';
import { apiFetch } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import { formatPct, formatRp, type PricingWorkspacePayload } from './AdminPricingTypes';

interface ChannelPromoProps {
  mode: 'pricing_hub' | 'pricing_retail' | 'pricing_promos' | 'pricing_bundles';
  data: PricingWorkspacePayload;
  isSuperAdmin: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  onRefresh: () => Promise<void>;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

export function AdminPricingChannelPromoPanels({
  mode,
  data,
  isSuperAdmin,
  canCreate,
  canUpdate,
  onRefresh,
  onFeedback,
}: ChannelPromoProps) {
  // Price proposal form (used by both pricing_hub & pricing_retail)
  const [selectedProductId, setSelectedProductId] = useState(data.products[0]?.id ?? '');
  const [targetTier, setTargetTier] = useState<'hub' | 'retail' | 'member' | 'reseller'>(
    mode === 'pricing_hub' ? 'hub' : 'retail'
  );
  const [proposedAmount, setProposedAmount] = useState('');
  const [roundingMode, setRoundingMode] = useState<RoundingMode>(data.policy.roundingMode);
  const [effectiveFrom, setEffectiveFrom] = useState(() => new Date().toISOString().slice(0, 16));
  const [effectiveUntil, setEffectiveUntil] = useState('');
  const [regionCode, setRegionCode] = useState('');
  const [changeReason, setChangeReason] = useState('');
  const [submittingProp, setSubmittingProp] = useState(false);

  // Promo form
  const [promoName, setPromoName] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [promoType, setPromoType] = useState<'percentage' | 'fixed' | 'period_special'>('percentage');
  const [promoValue, setPromoValue] = useState('10');
  const [promoMaxDisc, setPromoMaxDisc] = useState('');
  const [promoMinBuy, setPromoMinBuy] = useState('0');
  const [promoScope, setPromoScope] = useState<'all' | 'category' | 'product'>('all');
  const [promoCatId, setPromoCatId] = useState('');
  const [promoProdId, setPromoProdId] = useState('');
  const [promoChannel, setPromoChannel] = useState<'all' | 'website' | 'hub_pos'>('all');
  const [promoStarts, setPromoStarts] = useState('');
  const [promoEnds, setPromoEnds] = useState('');
  const [promoQuota, setPromoQuota] = useState('');
  const [promoPerUser, setPromoPerUser] = useState('2');
  const [promoBurden, setPromoBurden] = useState<PromoBurdenBearer>('company');
  const [promoCompanyPct, setPromoCompanyPct] = useState('50');
  const [promoHubPct, setPromoHubPct] = useState('50');
  const [promoOverride, setPromoOverride] = useState(false);
  const [promoOverrideReason, setPromoOverrideReason] = useState('');
  const [savingPromo, setSavingPromo] = useState(false);

  // Bundle form
  const [bundleCode, setBundleCode] = useState('');
  const [bundleName, setBundleName] = useState('');
  const [bundleChannel, setBundleChannel] = useState<'all' | 'website' | 'hub_pos'>('all');
  const [bundleRetail, setBundleRetail] = useState('');
  const [bundleHub, setBundleHub] = useState('');
  const [bundleItems, setBundleItems] = useState<Array<{ productId: string; quantity: number }>>(() =>
    data.products[0] ? [{ productId: data.products[0].id, quantity: 1 }] : []
  );
  const [savingBundle, setSavingBundle] = useState(false);

  useEffect(() => {
    setTargetTier(mode === 'pricing_hub' ? 'hub' : 'retail');
  }, [mode]);

  useEffect(() => {
    if (!selectedProductId && data.products.length > 0) {
      setSelectedProductId(data.products[0].id);
    }
  }, [data.products, selectedProductId]);

  const currentProd = data.products.find((p) => p.id === selectedProductId) ?? null;

  const submitProposal = async (applyImmediately: boolean) => {
    if (!selectedProductId) return;
    setSubmittingProp(true);
    try {
      const res = await apiFetch('/api/admin/pricing/proposals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          productId: selectedProductId,
          targetPriceType: mode === 'pricing_hub' ? 'hub' : targetTier,
          proposedAmount: Number(proposedAmount),
          roundingMode,
          effectiveFrom: effectiveFrom ? new Date(effectiveFrom).toISOString() : new Date().toISOString(),
          effectiveUntil: effectiveUntil ? new Date(effectiveUntil).toISOString() : null,
          regionCode: data.policy.regionalPricingEnabled && regionCode.trim() ? regionCode.trim() : null,
          changeReason:
            changeReason.trim() ||
            `Penetapan ${(mode === 'pricing_hub' ? 'hub' : targetTier).toUpperCase()} terpusat`,
          applyImmediately: applyImmediately && isSuperAdmin,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onFeedback('error', json.message ?? 'Gagal memproses usulan harga.');
        return;
      }
      onFeedback('success', json.message ?? 'Perubahan harga tercatat.');
      setChangeReason('');
      await onRefresh();
    } finally {
      setSubmittingProp(false);
    }
  };

  if (mode === 'pricing_hub' || mode === 'pricing_retail') {
    const isHubMode = mode === 'pricing_hub';
    const marginRatio = Math.max(0.05, 1 - data.policy.defaultHubMarginTargetBps / 10000);

    const previewAmount = proposedAmount.trim()
      ? applyPriceRounding(Number(proposedAmount), roundingMode)
      : null;

    const liveSim = currentProd
      ? simulateCentralPricing({
          hppUnitAmount: currentProd.hppUnitAmount,
          retailPriceAmount: isHubMode
            ? currentProd.retailPrice
            : targetTier === 'retail' && previewAmount != null
              ? previewAmount
              : currentProd.retailPrice,
          hubPriceAmount: isHubMode && previewAmount != null ? previewAmount : currentProd.hubPrice,
          companyOpsCostPerUnit: currentProd.activeHppProfile?.companyOpsCostPerUnit ?? 0,
          hubDistributionCostPerUnit: currentProd.activeHppProfile?.hubDistributionCostPerUnit ?? 0,
          taxAndTransactionFeePerUnit: currentProd.activeHppProfile?.taxAndTransactionFeePerUnit ?? 0,
          hubMarginTargetBps: data.policy.defaultHubMarginTargetBps,
          affiliateCommissionBps:
            currentProd.commissionRateBps ?? data.policy.defaultAffiliateCommissionBps,
          roundingMode,
          minCentralContributionAmount: data.policy.minCentralContributionAmount,
        })
      : null;

    return (
      <div className="space-y-5 text-xs">
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-5 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3.5 self-start">
            <h3 className="font-display text-sm font-bold text-[#171A18] flex items-center gap-2 border-b border-[#E7EBE8] pb-2.5">
              {isHubMode ? (
                <Store className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
              ) : (
                <Tag className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
              )}
              <span>
                {isHubMode
                  ? 'Tetapkan / Jadwalkan Harga Pengadaan Hub'
                  : 'Tetapkan / Jadwalkan Harga Jual Resmi'}
              </span>
            </h3>

            <div>
              <label htmlFor="pr-prod" className="block font-semibold text-[#171A18]">
                Pilih SKU Produk
              </label>
              <select
                id="pr-prod"
                value={selectedProductId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedProductId(nextId);
                  const found = data.products.find((p) => p.id === nextId);
                  if (found) {
                    const currentVal = isHubMode
                      ? found.hubPrice
                      : targetTier === 'member'
                        ? found.memberPrice
                        : targetTier === 'reseller'
                          ? found.resellerPrice
                          : found.retailPrice;
                    setProposedAmount(currentVal != null ? String(currentVal) : '');
                  }
                }}
                className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
              >
                {data.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku || '-'} · {p.name}
                  </option>
                ))}
              </select>
            </div>

            {!isHubMode ? (
              <div>
                <label htmlFor="pr-tier" className="block font-semibold text-[#171A18]">
                  Kanal / Tingkatan Harga Pelanggan
                </label>
                <select
                  id="pr-tier"
                  value={targetTier}
                  onChange={(e) =>
                    setTargetTier(e.target.value as 'retail' | 'member' | 'reseller')
                  }
                  className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
                >
                  <option value="retail">Harga Jual Resmi Website & POS (Tamu / Retail)</option>
                  <option value="member">Harga Khusus Member ID</option>
                  <option value="reseller">Harga Khusus Affiliate Reseller</option>
                </select>
              </div>
            ) : null}

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <label htmlFor="pr-amount" className="block font-semibold text-[#171A18]">
                  Nominal Harga Baru (Rp)
                </label>
                <input
                  id="pr-amount"
                  type="number"
                  min={1}
                  value={proposedAmount}
                  onChange={(e) => setProposedAmount(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="pr-round" className="block font-semibold text-[#171A18]">
                  Pembulatan
                </label>
                <select
                  id="pr-round"
                  value={roundingMode}
                  onChange={(e) => setRoundingMode(e.target.value as RoundingMode)}
                  className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
                >
                  <option value="none">Tanpa Pembulatan</option>
                  <option value="nearest_100">Rp 100 Terdekat</option>
                  <option value="nearest_500">Rp 500 Terdekat</option>
                  <option value="nearest_1000">Rp 1.000 Terdekat</option>
                </select>
              </div>
            </div>

            {currentProd ? (
              <div className="flex flex-wrap gap-2">
                {isHubMode && currentProd.retailPrice ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setProposedAmount(
                        String(applyPriceRounding(currentProd.retailPrice! * marginRatio, roundingMode))
                      )
                    }
                  >
                    Terapkan Margin Hub {(data.policy.defaultHubMarginTargetBps / 100).toFixed(0)}% (
                    {formatRp(applyPriceRounding(currentProd.retailPrice * marginRatio, roundingMode))})
                  </Button>
                ) : null}
                {!isHubMode && currentProd.hubPrice ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setProposedAmount(
                        String(applyPriceRounding(currentProd.hubPrice! / marginRatio, roundingMode))
                      )
                    }
                  >
                    Hitung dari Harga Hub + Margin {(data.policy.defaultHubMarginTargetBps / 100).toFixed(0)}%
                  </Button>
                ) : null}
              </div>
            ) : null}

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <label htmlFor="pr-from" className="block text-[#68716B]">
                  Mulai Berlaku
                </label>
                <input
                  id="pr-from"
                  type="datetime-local"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                />
              </div>
              <div>
                <label htmlFor="pr-until" className="block text-[#68716B]">
                  Berakhir Pada (Opsional)
                </label>
                <input
                  id="pr-until"
                  type="datetime-local"
                  value={effectiveUntil}
                  onChange={(e) => setEffectiveUntil(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                />
              </div>
            </div>

            {data.policy.regionalPricingEnabled && isSuperAdmin ? (
              <div>
                <label htmlFor="pr-region" className="block font-semibold text-[#171A18]">
                  Kode Wilayah Opsional (Khusus Super Admin)
                </label>
                <input
                  id="pr-region"
                  value={regionCode}
                  onChange={(e) => setRegionCode(e.target.value.toUpperCase())}
                  placeholder="Kosongkan untuk harga nasional, atau isi mis. JATIM"
                  className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
                />
              </div>
            ) : null}

            <div>
              <label htmlFor="pr-reason" className="block font-semibold text-[#171A18]">
                Alasan Perubahan Harga *
              </label>
              <input
                id="pr-reason"
                value={changeReason}
                onChange={(e) => setChangeReason(e.target.value)}
                placeholder="Penyesuaian bahan baku / target margin 20%"
                className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
              />
            </div>

            {liveSim ? (
              <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 space-y-1 tabular-nums">
                <p className="font-semibold text-[#171A18]">Pratinjau Dampak Margin</p>
                <p className="text-[#68716B]">
                  HPP: <strong className="font-mono text-[#171A18]">{currentProd?.hppStatus === 'SET' ? formatRp(currentProd.hppUnitAmount) : 'BELUM DIISI'}</strong>
                  {' · '}Margin Hub:{' '}
                  <strong className={liveSim.hubMarginMeetsTarget ? 'text-[#174B3D]' : 'text-[#9F303F]'}>
                    {formatPct(liveSim.hubGrossMarginPct)}
                  </strong>
                </p>
                <p className="text-[#68716B]">
                  Kontribusi Bersih Pusat:{' '}
                  <strong className="font-mono text-[#171A18]">
                    {formatRp(liveSim.centralNetContributionAfterAllCosts)}
                  </strong>
                </p>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-2 justify-end pt-1">
              {canCreate ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={submittingProp}
                  onClick={() => void submitProposal(false)}
                >
                  Ajukan Persetujuan
                </Button>
              ) : null}
              {isSuperAdmin ? (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={submittingProp || currentProd?.hppStatus === 'BELUM DIISI'}
                  onClick={() => void submitProposal(true)}
                >
                  Terapkan Langsung (Super Admin)
                </Button>
              ) : null}
            </div>
          </div>

          {/* Right Table */}
          <div className="min-w-0 lg:col-span-7 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]">
                <tr>
                  <th className="px-3.5 py-2.5 font-semibold">SKU / Produk</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">HPP Pusat</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">Harga Hub</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">Retail Resmi</th>
                  {!isHubMode ? (
                    <th className="px-3.5 py-2.5 text-right font-semibold">Member / Reseller</th>
                  ) : null}
                  <th className="px-3.5 py-2.5 text-right font-semibold">Margin Hub</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7EBE8] tabular-nums">
                {data.products.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => {
                      setSelectedProductId(p.id);
                      const v = isHubMode ? p.hubPrice : p.retailPrice;
                      setProposedAmount(v != null ? String(v) : '');
                    }}
                    className={`cursor-pointer hover:bg-[#F8FAF8] ${
                      p.id === selectedProductId ? 'bg-[#EAF6E5]/50' : ''
                    }`}
                  >
                    <td className="px-3.5 py-2.5">
                      <p className="font-semibold text-[#171A18]">{p.name}</p>
                      <p className="font-mono text-[11px] text-[#68716B]">{p.sku || '-'}</p>
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono">
                      {p.hppStatus === 'BELUM DIISI' ? (
                        <span className="font-bold text-[#9F303F]">BELUM DIISI</span>
                      ) : (
                        formatRp(p.hppUnitAmount)
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-[#171A18]">
                      {formatRp(p.hubPrice)}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono font-bold text-[#174B3D]">
                      {formatRp(p.retailPrice)}
                    </td>
                    {!isHubMode ? (
                      <td className="px-3.5 py-2.5 text-right font-mono text-[11px] text-[#68716B]">
                        {formatRp(p.memberPrice)} / {formatRp(p.resellerPrice)}
                      </td>
                    ) : null}
                    <td className="px-3.5 py-2.5 text-right font-mono font-bold">
                      <span
                        className={
                          p.simulation.hubMarginMeetsTarget ? 'text-[#174B3D]' : 'text-[#9F303F]'
                        }
                      >
                        {formatPct(p.simulation.hubGrossMarginPct)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'pricing_promos') {
    const handleCreatePromo = async (e: React.FormEvent) => {
      e.preventDefault();
      setSavingPromo(true);
      try {
        const res = await apiFetch('/api/admin/pricing/promotions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            name: promoName.trim(),
            code: promoCode.trim().toUpperCase() || null,
            promoType,
            discountValue: Number(promoValue),
            maxDiscountAmount: promoMaxDisc.trim() ? Number(promoMaxDisc) : null,
            minPurchaseAmount: Number(promoMinBuy || 0),
            scopeType: promoScope,
            targetCategoryId: promoScope === 'category' ? promoCatId || null : null,
            targetProductId: promoScope === 'product' ? promoProdId || null : null,
            channelScope: promoChannel,
            startsAt: promoStarts ? new Date(promoStarts).toISOString() : null,
            endsAt: promoEnds ? new Date(promoEnds).toISOString() : null,
            maxQuota: promoQuota.trim() ? Number(promoQuota) : null,
            perUserLimit: promoPerUser.trim() ? Number(promoPerUser) : null,
            burdenBearer: promoBurden,
            companySharePct: promoBurden === 'shared' ? Number(promoCompanyPct || 50) : undefined,
            hubSharePct: promoBurden === 'shared' ? Number(promoHubPct || 50) : undefined,
            allowBelowMinMarginOverride: promoOverride && isSuperAdmin,
            overrideReason: promoOverride ? promoOverrideReason.trim() : null,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          onFeedback('error', json.message ?? 'Promo ditolak oleh Margin Guard.');
          return;
        }
        onFeedback('success', json.message ?? 'Kampanye promosi berhasil dibuat.');
        setPromoName('');
        setPromoCode('');
        setPromoOverride(false);
        setPromoOverrideReason('');
        await onRefresh();
      } finally {
        setSavingPromo(false);
      }
    };

    const handlePromoStatus = async (id: string, status: 'active' | 'paused' | 'ended') => {
      const res = await apiFetch(`/api/admin/pricing/promotions/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (!res.ok) {
        onFeedback('error', json.message ?? 'Gagal memperbarui status promo.');
        return;
      }
      onFeedback('success', json.message ?? 'Status promo diperbarui.');
      await onRefresh();
    };

    return (
      <div className="grid gap-5 lg:grid-cols-12 text-xs">
        <form
          onSubmit={handleCreatePromo}
          className="min-w-0 lg:col-span-5 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3 self-start"
        >
          <h3 className="font-display text-sm font-bold text-[#171A18] flex items-center gap-2 border-b border-[#E7EBE8] pb-2.5">
            <Percent className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
            <span>Buat Kampanye Promosi & Diskon Terpusat</span>
          </h3>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <div>
              <label htmlFor="pm-name" className="block font-semibold text-[#171A18]">
                Nama Promosi *
              </label>
              <input
                id="pm-name"
                required
                value={promoName}
                onChange={(e) => setPromoName(e.target.value)}
                placeholder="Promo Awal Bulan 10%"
                className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
              />
            </div>
            <div>
              <label htmlFor="pm-code" className="block font-semibold text-[#171A18]">
                Kode Promo
              </label>
              <input
                id="pm-code"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                placeholder="HEMAT10"
                className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
              />
            </div>
            <div>
              <label htmlFor="pm-type" className="block font-semibold text-[#171A18]">
                Tipe Diskon
              </label>
              <select
                id="pm-type"
                value={promoType}
                onChange={(e) => setPromoType(e.target.value as any)}
                className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
              >
                <option value="percentage">Persentase (%)</option>
                <option value="fixed">Nominal Rupiah (Rp)</option>
                <option value="period_special">Harga Spesial Periode (%)</option>
              </select>
            </div>
            <div>
              <label htmlFor="pm-val" className="block font-semibold text-[#171A18]">
                Nilai Diskon ({promoType === 'fixed' ? 'Rp' : '%'})
              </label>
              <input
                id="pm-val"
                type="number"
                required
                min={1}
                value={promoValue}
                onChange={(e) => setPromoValue(e.target.value)}
                className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
              />
            </div>
            <div>
              <label htmlFor="pm-max" className="block text-[#68716B]">
                Maks. Diskon (Rp, opsional)
              </label>
              <input
                id="pm-max"
                type="number"
                value={promoMaxDisc}
                onChange={(e) => setPromoMaxDisc(e.target.value)}
                className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
              />
            </div>
            <div>
              <label htmlFor="pm-min" className="block text-[#68716B]">
                Min. Belanja (Rp)
              </label>
              <input
                id="pm-min"
                type="number"
                value={promoMinBuy}
                onChange={(e) => setPromoMinBuy(e.target.value)}
                className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
              />
            </div>
            <div>
              <label htmlFor="pm-channel" className="block text-[#68716B]">
                Kanal Berlaku
              </label>
              <select
                id="pm-channel"
                value={promoChannel}
                onChange={(e) => setPromoChannel(e.target.value as any)}
                className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
              >
                <option value="all">Semua Kanal (Website & POS Hub)</option>
                <option value="website">Website DGOINKS Saja</option>
                <option value="hub_pos">POS DGOINKS HUB Saja</option>
              </select>
            </div>
            <div>
              <label htmlFor="pm-burden" className="block text-[#68716B]">
                Penanggung Biaya Promo
              </label>
              <select
                id="pm-burden"
                value={promoBurden}
                onChange={(e) => setPromoBurden(e.target.value as PromoBurdenBearer)}
                className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
              >
                <option value="company">PT AINK JAYA SEJAHTERA (100% Pusat)</option>
                <option value="hub">DGOINKS HUB (100% Subsidi Mitra)</option>
                <option value="shared">Skema bersama (PT AINK + DGOINKS HUB)</option>
              </select>
            </div>
            {promoBurden === 'shared' ? (
              <div className="sm:col-span-2 grid grid-cols-2 gap-2.5 rounded-[12px] border border-[#DCE8D0] bg-[#EAF6E5]/50 p-2.5">
                <div>
                  <label htmlFor="pm-comp-pct" className="block font-semibold text-[#174B3D]">
                    Porsi PT AINK (%)
                  </label>
                  <input
                    id="pm-comp-pct"
                    type="number"
                    min={0}
                    max={100}
                    value={promoCompanyPct}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(100, Number(e.target.value || 0)));
                      setPromoCompanyPct(String(val));
                      setPromoHubPct(String(100 - val));
                    }}
                    className="mt-1 min-h-[36px] w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="pm-hub-pct" className="block font-semibold text-[#174B3D]">
                    Porsi DGOINKS HUB (%)
                  </label>
                  <input
                    id="pm-hub-pct"
                    type="number"
                    min={0}
                    max={100}
                    value={promoHubPct}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(100, Number(e.target.value || 0)));
                      setPromoHubPct(String(val));
                      setPromoCompanyPct(String(100 - val));
                    }}
                    className="mt-1 min-h-[36px] w-full rounded-[8px] border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 font-mono"
                  />
                </div>
              </div>
            ) : null}
            <div>
              <label htmlFor="pm-scope" className="block text-[#68716B]">
                Cakupan Produk
              </label>
              <select
                id="pm-scope"
                value={promoScope}
                onChange={(e) => setPromoScope(e.target.value as any)}
                className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
              >
                <option value="all">Semua Produk Aktif</option>
                <option value="category">Kategori Tertentu</option>
                <option value="product">Produk Tertentu</option>
              </select>
            </div>
            {promoScope === 'category' ? (
              <div>
                <label htmlFor="pm-cat" className="block text-[#68716B]">
                  Kategori Target
                </label>
                <select
                  id="pm-cat"
                  value={promoCatId}
                  onChange={(e) => setPromoCatId(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                >
                  <option value="">-- Pilih Kategori --</option>
                  {data.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : promoScope === 'product' ? (
              <div>
                <label htmlFor="pm-prod" className="block text-[#68716B]">
                  Produk Target
                </label>
                <select
                  id="pm-prod"
                  value={promoProdId}
                  onChange={(e) => setPromoProdId(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                >
                  <option value="">-- Pilih Produk --</option>
                  {data.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="pm-quota" className="block text-[#68716B]">
                    Kuota Total
                  </label>
                  <input
                    id="pm-quota"
                    type="number"
                    value={promoQuota}
                    onChange={(e) => setPromoQuota(e.target.value)}
                    placeholder="Tanpa batas"
                    className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="pm-peruser" className="block text-[#68716B]">
                    Batas/User
                  </label>
                  <input
                    id="pm-peruser"
                    type="number"
                    value={promoPerUser}
                    onChange={(e) => setPromoPerUser(e.target.value)}
                    className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2 font-mono"
                  />
                </div>
              </div>
            )}
            <div>
              <label htmlFor="pm-s" className="block text-[#68716B]">
                Mulai (Opsional)
              </label>
              <input
                id="pm-s"
                type="datetime-local"
                value={promoStarts}
                onChange={(e) => setPromoStarts(e.target.value)}
                className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2"
              />
            </div>
            <div>
              <label htmlFor="pm-e" className="block text-[#68716B]">
                Selesai (Opsional)
              </label>
              <input
                id="pm-e"
                type="datetime-local"
                value={promoEnds}
                onChange={(e) => setPromoEnds(e.target.value)}
                className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2"
              />
            </div>
          </div>

          {isSuperAdmin ? (
            <div className="rounded-[12px] border border-[#E7CFA2] bg-[#FDF4D9]/70 p-3 space-y-2">
              <label className="flex items-center gap-2 font-semibold text-[#6B4A08] cursor-pointer">
                <input
                  type="checkbox"
                  checked={promoOverride}
                  onChange={(e) => setPromoOverride(e.target.checked)}
                  className="h-4 w-4 accent-[#174B3D]"
                />
                <span>Override Margin Guard (Khusus Super Admin dengan Alasan Wajib)</span>
              </label>
              {promoOverride ? (
                <input
                  type="text"
                  required
                  value={promoOverrideReason}
                  onChange={(e) => setPromoOverrideReason(e.target.value)}
                  placeholder="Alasan strategis override margin promo (min. 5 karakter)..."
                  className="min-h-[36px] w-full rounded-[8px] border border-[#E7CFA2] bg-[#FFFFFF] px-2.5"
                />
              ) : null}
            </div>
          ) : null}

          <Button type="submit" variant="primary" size="sm" fullWidth disabled={savingPromo || !canCreate}>
            {savingPromo ? 'Memvalidasi Margin...' : 'Simpan & Sinkronkan Promo'}
          </Button>
        </form>

        <div className="min-w-0 lg:col-span-7 space-y-3">
          {data.promotions.length === 0 ? (
            <div className="rounded-[16px] border border-dashed border-[#E7EBE8] bg-[#FFFFFF] p-6 text-center text-[#68716B]">
              Belum ada kampanye promosi terpusat.
            </div>
          ) : (
            data.promotions.map((pr) => (
              <div
                key={pr.id}
                className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 flex flex-wrap items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <p className="font-display text-sm font-bold text-[#171A18]">
                    {pr.name}{' '}
                    {pr.code ? <span className="font-mono text-[#174B3D]">({pr.code})</span> : null}
                  </p>
                  <p className="text-[11px] text-[#68716B] tabular-nums">
                    {pr.promoType === 'fixed' ? formatRp(pr.discountValue) : `${pr.discountValue}%`}
                    {' · '}Kanal: <strong className="text-[#171A18]">{pr.channelScope}</strong>
                    {' · '}Ditanggung:{' '}
                    <strong className="text-[#171A18]">
                      {formatPromoBurdenBearerLabel(pr.burdenBearer, pr.companySharePct, pr.hubSharePct)}
                    </strong>
                    {' · '}Kuota: {pr.usedQuota}/{pr.maxQuota ?? '∞'}
                  </p>
                  <p className="text-[11px] text-[#68716B] tabular-nums">
                    Status: <strong className="text-[#171A18]">{pr.status.toUpperCase()}</strong>
                    {pr.simulatedWorstContribution != null
                      ? ` · Kontribusi Terburuk: ${formatRp(pr.simulatedWorstContribution)}`
                      : ''}
                  </p>
                  {pr.overrideReason ? (
                    <p className="text-[11px] text-[#6B4A08]">Override: {pr.overrideReason}</p>
                  ) : null}
                </div>
                {isSuperAdmin && canUpdate ? (
                  <div className="flex flex-wrap gap-1.5">
                    {pr.status !== 'active' ? (
                      <Button type="button" variant="outline" size="sm" onClick={() => void handlePromoStatus(pr.id, 'active')}>
                        Aktifkan
                      </Button>
                    ) : (
                      <Button type="button" variant="outline" size="sm" onClick={() => void handlePromoStatus(pr.id, 'paused')}>
                        Jeda
                      </Button>
                    )}
                    {pr.status !== 'ended' ? (
                      <Button type="button" variant="outline" size="sm" onClick={() => void handlePromoStatus(pr.id, 'ended')}>
                        Akhiri
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  // pricing_bundles
  const prodMap = new Map(data.products.map((p) => [p.id, p]));
  const computedNormalRetail = bundleItems.reduce((s, it) => {
    const p = prodMap.get(it.productId);
    return s + Number(p?.retailPrice ?? p?.priceAmount ?? 0) * it.quantity;
  }, 0);
  const computedBundleHpp = bundleItems.reduce((s, it) => {
    const p = prodMap.get(it.productId);
    return s + Number(p?.hppUnitAmount ?? 0) * it.quantity;
  }, 0);

  const handleSaveBundle = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBundle(true);
    try {
      const res = await apiFetch('/api/admin/pricing/bundles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          bundleCode: bundleCode.trim().toUpperCase(),
          name: bundleName.trim(),
          channelScope: bundleChannel,
          bundleRetailPrice: Number(bundleRetail),
          bundleHubPrice: Number(bundleHub),
          items: bundleItems,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onFeedback('error', json.message ?? 'Gagal menyimpan paket bundle.');
        return;
      }
      onFeedback('success', json.message ?? 'Paket bundle berhasil dibuat.');
      setBundleCode('');
      setBundleName('');
      await onRefresh();
    } finally {
      setSavingBundle(false);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-12 text-xs">
      <form
        onSubmit={handleSaveBundle}
        className="min-w-0 lg:col-span-5 rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3.5 self-start"
      >
        <h3 className="font-display text-sm font-bold text-[#171A18] flex items-center gap-2 border-b border-[#E7EBE8] pb-2.5">
          <CalendarClock className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
          <span>Susun Paket & Bundling Produk Resmi</span>
        </h3>
        <div className="grid gap-2.5 sm:grid-cols-2">
          <div>
            <label htmlFor="bd-code" className="block font-semibold text-[#171A18]">
              Kode Paket *
            </label>
            <input
              id="bd-code"
              required
              value={bundleCode}
              onChange={(e) => setBundleCode(e.target.value.toUpperCase())}
              placeholder="BND-IMUN-01"
              className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
            />
          </div>
          <div>
            <label htmlFor="bd-channel" className="block font-semibold text-[#171A18]">
              Kanal Penjualan
            </label>
            <select
              id="bd-channel"
              value={bundleChannel}
              onChange={(e) => setBundleChannel(e.target.value as any)}
              className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
            >
              <option value="all">Website & POS Hub</option>
              <option value="website">Website Saja</option>
              <option value="hub_pos">POS Hub Saja</option>
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="bd-name" className="block font-semibold text-[#171A18]">
            Nama Paket Bundle *
          </label>
          <input
            id="bd-name"
            required
            value={bundleName}
            onChange={(e) => setBundleName(e.target.value)}
            placeholder="Paket Keluarga Sehat"
            className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
          />
        </div>

        <div className="space-y-2 border-t border-[#E7EBE8] pt-2.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#171A18]">Komposisi SKU Paket</span>
            <button
              type="button"
              onClick={() => {
                if (data.products[0]) {
                  setBundleItems((prev) => [...prev, { productId: data.products[0].id, quantity: 1 }]);
                }
              }}
              className="inline-flex items-center gap-1 rounded-[8px] border border-[#B9DBA0] bg-[#EAF6E5] px-2 py-1 font-semibold text-[#174B3D] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tambah Item</span>
            </button>
          </div>
          {bundleItems.map((it, idx) => (
            <div key={`${it.productId}-${idx}`} className="flex items-center gap-2">
              <select
                aria-label={`Item bundle ke-${idx + 1}`}
                value={it.productId}
                onChange={(e) =>
                  setBundleItems((prev) =>
                    prev.map((row, i) => (i === idx ? { ...row, productId: e.target.value } : row))
                  )
                }
                className="min-h-[36px] flex-1 rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2"
              >
                {data.products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku || '-'} · {p.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                aria-label={`Jumlah item ke-${idx + 1}`}
                value={it.quantity}
                onChange={(e) =>
                  setBundleItems((prev) =>
                    prev.map((row, i) =>
                      i === idx ? { ...row, quantity: Math.max(1, Number(e.target.value || 1)) } : row
                    )
                  )
                }
                className="min-h-[36px] w-16 rounded-[8px] border border-[#E7EBE8] bg-[#F8FAF8] px-2 text-center font-mono"
              />
              <button
                type="button"
                aria-label="Hapus item bundle"
                onClick={() => setBundleItems((prev) => prev.filter((_, i) => i !== idx))}
                className="p-1.5 text-[#9F303F] cursor-pointer"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>

        <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 space-y-1 tabular-nums">
          <div className="flex justify-between">
            <span className="text-[#68716B]">Total Retail Normal</span>
            <span className="font-mono font-semibold text-[#171A18]">{formatRp(computedNormalRetail)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#68716B]">Akumulasi HPP Paket</span>
            <span className="font-mono font-semibold text-[#174B3D]">{formatRp(computedBundleHpp)}</span>
          </div>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <div>
            <label htmlFor="bd-ret" className="block font-semibold text-[#171A18]">
              Harga Jual Bundle (Rp) *
            </label>
            <input
              id="bd-ret"
              type="number"
              required
              min={1}
              value={bundleRetail}
              onChange={(e) => setBundleRetail(e.target.value)}
              className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
            />
          </div>
          <div>
            <label htmlFor="bd-hub" className="block font-semibold text-[#171A18]">
              Harga Pengadaan Hub (Rp) *
            </label>
            <input
              id="bd-hub"
              type="number"
              required
              min={1}
              value={bundleHub}
              onChange={(e) => setBundleHub(e.target.value)}
              className="mt-1 min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
            />
          </div>
        </div>

        <Button type="submit" variant="primary" size="sm" fullWidth disabled={savingBundle || !canCreate}>
          {savingBundle ? 'Menyimpan...' : 'Simpan Paket Bundle'}
        </Button>
      </form>

      <div className="min-w-0 lg:col-span-7 space-y-3">
        {data.bundles.length === 0 ? (
          <div className="rounded-[16px] border border-dashed border-[#E7EBE8] bg-[#FFFFFF] p-6 text-center text-[#68716B]">
            Belum ada paket bundling aktif.
          </div>
        ) : (
          data.bundles.map((b) => (
            <div key={b.id} className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-2 tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-display text-sm font-bold text-[#171A18]">
                    {b.name} <span className="font-mono text-[#174B3D]">({b.bundleCode})</span>
                  </p>
                  <p className="text-[11px] text-[#68716B]">
                    Kanal: {b.channelScope} · Status: <strong className="text-[#171A18]">{b.status.toUpperCase()}</strong>
                  </p>
                </div>
                <div className="text-right font-mono">
                  <p className="font-bold text-[#174B3D]">Jual {formatRp(b.bundleRetailPrice)}</p>
                  <p className="text-[11px] text-[#68716B]">
                    Hub {formatRp(b.bundleHubPrice)} · HPP {formatRp(b.bundleHppTotal)}
                  </p>
                </div>
              </div>
              <div className="border-t border-[#E7EBE8] pt-2 text-[11px] text-[#68716B]">
                Komposisi: {b.items.map((it) => `${it.productName} ×${it.quantity}`).join(' · ')}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
