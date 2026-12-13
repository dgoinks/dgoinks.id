import { CheckCircle2, FileClock, Save, Settings2, ShieldAlert, TrendingUp, XCircle } from 'lucide-react';
import { useState } from 'react';
import {
  formatHppCompletenessLabel,
  formatPricingEligibilityLabel,
  formatProductSourceTypeLabel,
  type RoundingMode,
} from '../../../shared/centralPricing';
import { apiFetch } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import { formatPct, formatRp, type PricingWorkspacePayload } from './AdminPricingTypes';

interface GovernanceProps {
  mode: 'pricing_margins' | 'pricing_history' | 'pricing_approvals' | 'pricing_policy';
  data: PricingWorkspacePayload;
  isSuperAdmin: boolean;
  isFinanceOrSuper: boolean;
  onRefresh: () => Promise<void>;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

export function AdminPricingGovernancePanels({
  mode,
  data,
  isSuperAdmin,
  isFinanceOrSuper,
  onRefresh,
  onFeedback,
}: GovernanceProps) {
  const [marginFilter, setMarginFilter] = useState<'all' | 'missing_hpp' | 'low_margin' | 'low_contrib' | 'provisional'>('all');
  const [logSearch, setLogSearch] = useState('');
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  // Policy State
  const [hubMarginPct, setHubMarginPct] = useState(
    String((data.policy.defaultHubMarginTargetBps / 100).toFixed(1))
  );
  const [affPct, setAffPct] = useState(
    String((data.policy.defaultAffiliateCommissionBps / 100).toFixed(1))
  );
  const [roundingMode, setRoundingMode] = useState<RoundingMode>(data.policy.roundingMode);
  const [minContrib, setMinContrib] = useState(String(data.policy.minCentralContributionAmount));
  const [minGrossPct, setMinGrossPct] = useState(
    String((data.policy.minCentralGrossMarginBps / 100).toFixed(1))
  );
  const [requireFinReview, setRequireFinReview] = useState(
    data.policy.requireFinanceReviewBeforeSuperAdmin
  );
  const [allowNegPromo, setAllowNegPromo] = useState(data.policy.allowNegativePromoOverride);
  const [regionalEnabled, setRegionalEnabled] = useState(data.policy.regionalPricingEnabled);
  const [affRule, setAffRule] = useState<'after_promo_net' | 'before_promo_retail'>(
    data.policy.promoAffiliateCalculationRule
  );
  const [policyReason, setPolicyReason] = useState('');
  const [savingPolicy, setSavingPolicy] = useState(false);

  if (mode === 'pricing_margins') {
    const s = data.marginSummary;
    const rows = data.products.filter((p) => {
      if (marginFilter === 'missing_hpp') return p.hppStatus === 'BELUM DIISI';
      if (marginFilter === 'provisional') {
        return p.hppCompletenessStatus === 'PROVISIONAL' || p.hppCompletenessStatus === 'NEEDS_UPDATE';
      }
      if (marginFilter === 'low_margin') {
        return p.simulation.hubGrossMarginPct != null && !p.simulation.hubMarginMeetsTarget;
      }
      if (marginFilter === 'low_contrib') {
        return (
          p.simulation.centralNetContributionAfterAllCosts != null &&
          p.simulation.centralNetContributionAfterAllCosts < data.policy.minCentralContributionAmount
        );
      }
      return true;
    });

    return (
      <div className="space-y-4 text-xs">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 tabular-nums">
          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF] p-4">
            <p className="text-[11px] text-[#68716B]">Produk Aktif Terpantau</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#171A18]">{s.totalActiveProducts}</p>
            <p className="mt-0.5 text-[11px] text-[#68716B]">Promo aktif: {s.activePromosCount}</p>
          </div>
          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF] p-4">
            <p className="text-[11px] text-[#68716B]">HPP Belum Diisi / Sementara</p>
            <p className={`mt-1 font-display text-2xl font-bold ${s.missingHppCount > 0 ? 'text-[#9F303F]' : 'text-[#174B3D]'}`}>
              {s.missingHppCount} / {s.provisionalHppCount}
            </p>
            <p className="mt-0.5 text-[11px] text-[#68716B]">Kosong: {s.missingHppCount} · Sementara: {s.provisionalHppCount}</p>
          </div>
          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF] p-4">
            <p className="text-[11px] text-[#68716B]">Margin Hub &lt; {(data.policy.defaultHubMarginTargetBps / 100).toFixed(0)}%</p>
            <p className={`mt-1 font-display text-2xl font-bold ${s.hubMarginBelowTargetCount > 0 ? 'text-[#9F303F]' : 'text-[#174B3D]'}`}>
              {s.hubMarginBelowTargetCount}
            </p>
            <p className="mt-0.5 text-[11px] text-[#68716B]">Harga Hub kosong: {s.missingHubPriceCount}</p>
          </div>
          <div className="rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF] p-4">
            <p className="text-[11px] text-[#68716B]">Kontribusi Pusat di Bawah Target</p>
            <p className={`mt-1 font-display text-2xl font-bold ${s.insufficientCentralContributionCount > 0 ? 'text-[#9F303F]' : 'text-[#174B3D]'}`}>
              {s.insufficientCentralContributionCount}
            </p>
            <p className="mt-0.5 text-[11px] text-[#68716B]">Usulan menunggu: {s.pendingProposalsCount}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter kesehatan margin">
          {(
            [
              ['all', 'Semua SKU'],
              ['missing_hpp', 'HPP Belum Diisi'],
              ['provisional', 'HPP Sementara'],
              ['low_margin', 'Margin Hub Rendah'],
              ['low_contrib', 'Kontribusi Pusat Kurang'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setMarginFilter(key)}
              className={`min-h-[36px] rounded-[10px] border px-3 font-semibold cursor-pointer ${
                marginFilter === key
                  ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                  : 'border-[#E7EBE8] bg-[#FFFFFF] text-[#171A18]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Mobile-First Cards (< md) */}
        <div className="grid grid-cols-1 gap-3 md:hidden tabular-nums">
          {rows.map((p) => (
            <div key={p.id} className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-display text-sm font-bold text-[#171A18]">{p.name}</p>
                  <p className="font-mono text-[11px] text-[#68716B]">
                    {p.sku || '-'} · {formatProductSourceTypeLabel(p.sourceType)}
                  </p>
                </div>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                    p.eligibility.status === 'LAYAK'
                      ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                      : p.eligibility.status === 'PERLU_TINJAUAN'
                        ? 'border-[#F6D58E] bg-[#FEF7E0] text-[#9A5B00]'
                        : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                  }`}
                >
                  {formatPricingEligibilityLabel(p.eligibility.status)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 rounded-[12px] bg-[#F8FAF8] p-2.5 text-[11px]">
                <div>
                  <span className="text-[#68716B]">HPP ({formatHppCompletenessLabel(p.hppCompletenessStatus)})</span>
                  <p className="font-mono font-bold text-[#171A18]">{formatRp(p.hppUnitAmount)}</p>
                </div>
                <div>
                  <span className="text-[#68716B]">Margin HUB</span>
                  <p className="font-mono font-bold text-[#174B3D]">{formatPct(p.simulation.hubGrossMarginPct)}</p>
                </div>
                <div>
                  <span className="text-[#68716B]">Komisi Aff. 5%</span>
                  <p className="font-mono text-[#68716B]">{formatRp(p.simulation.affiliateCommissionAmount)}</p>
                </div>
                <div>
                  <span className="text-[#68716B]">Kontribusi Setelah Komisi</span>
                  <p className="font-mono font-bold text-[#171A18]">
                    {formatRp(p.eligibility.contributionAfterCommission)}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table (>= md) */}
        <div className="hidden md:block rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">SKU / Produk / Sumber</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">HPP</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Harga Hub</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Harga Resmi</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Margin Hub</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Sblm Komisi</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Komisi Aff. 5%</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Stlh Komisi</th>
                <th className="px-3.5 py-2.5 font-semibold">Kelayakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7EBE8] tabular-nums">
              {rows.map((p) => (
                <tr key={p.id} className="hover:bg-[#F8FAF8]">
                  <td className="px-3.5 py-2.5">
                    <p className="font-semibold text-[#171A18]">{p.name}</p>
                    <p className="font-mono text-[11px] text-[#68716B]">
                      {p.sku || '-'} · {formatProductSourceTypeLabel(p.sourceType)}
                    </p>
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono">
                    {p.hppStatus === 'BELUM DIISI' ? (
                      <span className="font-bold text-[#9F303F]">BELUM DIISI</span>
                    ) : (
                      <div>
                        <p className="font-semibold text-[#171A18]">{formatRp(p.hppUnitAmount)}</p>
                        <p className="text-[10px] text-[#68716B]">{formatHppCompletenessLabel(p.hppCompletenessStatus)}</p>
                      </div>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono">{formatRp(p.hubPrice)}</td>
                  <td className="px-3.5 py-2.5 text-right font-mono">{formatRp(p.retailPrice)}</td>
                  <td className="px-3.5 py-2.5 text-right font-mono font-bold">
                    <span className={p.simulation.hubMarginMeetsTarget ? 'text-[#174B3D]' : 'text-[#9F303F]'}>
                      {formatPct(p.simulation.hubGrossMarginPct)}
                    </span>
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono">
                    {formatRp(p.simulation.centralGrossProfitAmount)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono text-[#68716B]">
                    {formatRp(p.simulation.affiliateCommissionAmount)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono font-bold">
                    <span
                      className={
                        (p.simulation.centralNetContributionAfterAllCosts ?? -1) >=
                        data.policy.minCentralContributionAmount
                          ? 'text-[#174B3D]'
                          : 'text-[#9F303F]'
                      }
                    >
                      {formatRp(p.simulation.centralNetContributionAfterAllCosts)}
                    </span>
                  </td>
                  <td className="px-3.5 py-2.5">
                    <span
                      className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                        p.eligibility.status === 'LAYAK'
                          ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                          : p.eligibility.status === 'PERLU_TINJAUAN'
                            ? 'border-[#F6D58E] bg-[#FEF7E0] text-[#9A5B00]'
                            : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                      }`}
                    >
                      {formatPricingEligibilityLabel(p.eligibility.status)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (mode === 'pricing_history') {
    const filteredLogs = (data.historyLogs ?? []).filter((l) => {
      const q = logSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        String(l.productName ?? '').toLowerCase().includes(q) ||
        String(l.productSku ?? '').toLowerCase().includes(q) ||
        String(l.changeCategory ?? '').toLowerCase().includes(q) ||
        String(l.changeReason ?? '').toLowerCase().includes(q)
      );
    });

    return (
      <div className="space-y-4 text-xs">
        <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="font-display text-sm font-bold text-[#171A18] flex items-center gap-2">
            <FileClock className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
            <span>Jejak Audit Permanen Perubahan Harga & HPP</span>
          </p>
          <input
            type="search"
            value={logSearch}
            onChange={(e) => setLogSearch(e.target.value)}
            placeholder="Cari produk, SKU, kategori, atau alasan..."
            className="min-h-[38px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 sm:max-w-xs"
          />
        </div>

        <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">Waktu</th>
                <th className="px-3.5 py-2.5 font-semibold">Kategori / Target</th>
                <th className="px-3.5 py-2.5 font-semibold">Produk</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">Lama → Baru</th>
                <th className="px-3.5 py-2.5 font-semibold">Alasan & Aktor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7EBE8] tabular-nums">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[#68716B]">
                    Belum ada riwayat perubahan harga tercatat.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-[#F8FAF8]">
                    <td className="px-3.5 py-2.5 font-mono text-[11px] text-[#68716B] whitespace-nowrap">
                      {l.createdAt.slice(0, 16).replace('T', ' ')}
                    </td>
                    <td className="px-3.5 py-2.5 font-semibold text-[#171A18]">
                      {l.changeCategory.toUpperCase()}
                      {l.targetPriceType ? ` · ${l.targetPriceType.toUpperCase()}` : ''}
                    </td>
                    <td className="px-3.5 py-2.5">
                      {l.productName ? `${l.productName} (${l.productSku || '-'})` : 'Kebijakan / Promosi'}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono">
                      {l.previousAmount != null ? formatRp(l.previousAmount) : '-'} →{' '}
                      <strong className="text-[#174B3D]">
                        {l.newAmount != null ? formatRp(l.newAmount) : '-'}
                      </strong>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <p className="text-[#171A18]">{l.changeReason || '-'}</p>
                      <p className="text-[11px] text-[#68716B]">
                        {l.actorName || l.actorEmail || '-'} ({l.actorRole || '-'})
                      </p>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (mode === 'pricing_approvals') {
    const handleFinanceDecision = async (id: string, decision: 'verify' | 'revision' | 'reject') => {
      setBusyId(`fin-${id}`);
      try {
        const res = await apiFetch(`/api/admin/pricing/proposals/${encodeURIComponent(id)}/finance-review`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ decision, financeNotes: decisionNotes[id] ?? '' }),
        });
        const json = await res.json();
        if (!res.ok) {
          onFeedback('error', json.message ?? 'Gagal memproses verifikasi keuangan.');
          return;
        }
        onFeedback('success', json.message ?? 'Verifikasi keuangan tersimpan.');
        await onRefresh();
      } finally {
        setBusyId(null);
      }
    };

    const handleSuperAdminDecision = async (id: string, decision: 'approve' | 'revision' | 'reject') => {
      setBusyId(`sa-${id}`);
      try {
        const res = await apiFetch(`/api/admin/pricing/proposals/${encodeURIComponent(id)}/decision`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ decision, notes: decisionNotes[id] ?? '' }),
        });
        const json = await res.json();
        if (!res.ok) {
          onFeedback('error', json.message ?? 'Gagal memproses keputusan Super Admin.');
          return;
        }
        onFeedback('success', json.message ?? 'Keputusan Super Admin diterapkan.');
        await onRefresh();
      } finally {
        setBusyId(null);
      }
    };

    return (
      <div className="space-y-3 text-xs">
        {data.proposals.length === 0 ? (
          <div className="rounded-[16px] border border-dashed border-[#E7EBE8] bg-[#FFFFFF] p-6 text-center text-[#68716B]">
            Antrean persetujuan harga dan HPP kosong.
          </div>
        ) : (
          data.proposals.map((pr) => (
            <div key={pr.id} className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-mono font-bold text-[#171A18]">
                    {pr.proposalNumber} · {pr.proposalType.toUpperCase()}
                    {pr.targetPriceType ? ` (${pr.targetPriceType.toUpperCase()})` : ''}
                  </p>
                  <p className="mt-0.5 text-[#171A18] font-semibold">
                    {pr.productName || pr.productId || '-'}
                    {pr.productSku ? ` · ${pr.productSku}` : ''}
                    {pr.regionCode ? ` · Wilayah ${pr.regionCode}` : ''}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#68716B]">
                    Pengusul: {pr.proposerName} ({pr.proposedByRole}) · Berlaku: {pr.effectiveFrom.slice(0, 16).replace('T', ' ')}
                  </p>
                </div>
                <div className="text-right tabular-nums">
                  <p className="font-mono text-sm font-bold text-[#174B3D]">
                    {pr.oldAmount != null ? `${formatRp(pr.oldAmount)} → ` : ''}
                    {formatRp(pr.proposedAmount)}
                  </p>
                  <p className="mt-0.5 font-semibold text-[#171A18]">{pr.status}</p>
                </div>
              </div>

              <p className="text-[#171A18]">Alasan: {pr.changeReason}</p>
              {pr.financeNotes ? <p className="text-[11px] text-[#68716B]">Catatan Keuangan: {pr.financeNotes}</p> : null}
              {pr.rejectedReason ? <p className="text-[11px] text-[#9F303F]">Catatan Penolakan/Revisi: {pr.rejectedReason}</p> : null}

              {(pr.status === 'PENDING_FINANCE_REVIEW' || pr.status === 'PENDING_SUPER_ADMIN_APPROVAL') &&
              (isFinanceOrSuper || isSuperAdmin) ? (
                <div className="flex flex-col gap-2 border-t border-[#E7EBE8] pt-3 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    value={decisionNotes[pr.id] ?? ''}
                    onChange={(e) => setDecisionNotes((p) => ({ ...p, [pr.id]: e.target.value }))}
                    placeholder="Catatan verifikasi / alasan keputusan..."
                    className="min-h-[38px] flex-1 rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
                  />
                  {pr.status === 'PENDING_FINANCE_REVIEW' && isFinanceOrSuper ? (
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busyId === `fin-${pr.id}`}
                        onClick={() => void handleFinanceDecision(pr.id, 'verify')}
                      >
                        Verifikasi Keuangan
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busyId === `fin-${pr.id}`}
                        onClick={() => void handleFinanceDecision(pr.id, 'revision')}
                      >
                        Minta Revisi
                      </Button>
                    </div>
                  ) : null}
                  {isSuperAdmin ? (
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={busyId === `sa-${pr.id}`}
                        onClick={() => void handleSuperAdminDecision(pr.id, 'approve')}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Setujui Final</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busyId === `sa-${pr.id}`}
                        onClick={() => void handleSuperAdminDecision(pr.id, 'reject')}
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Tolak</span>
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>
    );
  }

  // pricing_policy
  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPolicy(true);
    try {
      const res = await apiFetch('/api/admin/pricing/policy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          defaultHubMarginTargetBps: Math.round(Number(hubMarginPct || 20) * 100),
          defaultAffiliateCommissionBps: Math.round(Number(affPct || 5) * 100),
          roundingMode,
          minCentralContributionAmount: Number(minContrib || 0),
          minCentralGrossMarginBps: Math.round(Number(minGrossPct || 5) * 100),
          requireFinanceReviewBeforeSuperAdmin: requireFinReview,
          allowNegativePromoOverride: allowNegPromo,
          regionalPricingEnabled: regionalEnabled,
          promoAffiliateCalculationRule: affRule,
          changeReason: policyReason.trim() || 'Pembaruan kebijakan harga terpusat PT AINK JAYA SEJAHTERA',
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onFeedback('error', json.message ?? 'Gagal menyimpan kebijakan harga.');
        return;
      }
      onFeedback('success', json.message ?? 'Kebijakan harga terpusat diperbarui.');
      setPolicyReason('');
      await onRefresh();
    } finally {
      setSavingPolicy(false);
    }
  };

  return (
    <form
      onSubmit={handleSavePolicy}
      className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-5 space-y-4 text-xs max-w-4xl"
    >
      <div className="flex items-center justify-between border-b border-[#E7EBE8] pb-3">
        <div>
          <h3 className="font-display text-base font-bold text-[#171A18] flex items-center gap-2">
            <Settings2 className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
            <span>Pengaturan Kebijakan Harga Nasional (Super Admin Only)</span>
          </h3>
          <p className="mt-0.5 text-[11px] text-[#68716B]">
            Parameter acuan untuk kalkulator margin, komisi Affiliate 5%, dan sinkronisasi aturan promo.
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label htmlFor="pol-hub" className="block font-semibold text-[#171A18]">
            Target Margin DGOINKS HUB (%)
          </label>
          <input
            id="pol-hub"
            type="number"
            step="0.5"
            value={hubMarginPct}
            onChange={(e) => setHubMarginPct(e.target.value)}
            className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
          />
        </div>
        <div>
          <label htmlFor="pol-aff" className="block font-semibold text-[#171A18]">
            Komisi Affiliate Default (%)
          </label>
          <input
            id="pol-aff"
            type="number"
            step="0.5"
            value={affPct}
            onChange={(e) => setAffPct(e.target.value)}
            className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
          />
        </div>
        <div>
          <label htmlFor="pol-round" className="block font-semibold text-[#171A18]">
            Aturan Pembulatan Harga
          </label>
          <select
            id="pol-round"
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
        <div>
          <label htmlFor="pol-minc" className="block font-semibold text-[#171A18]">
            Minimum Kontribusi Bersih Pusat (Rp/unit)
          </label>
          <input
            id="pol-minc"
            type="number"
            value={minContrib}
            onChange={(e) => setMinContrib(e.target.value)}
            className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
          />
        </div>
        <div>
          <label htmlFor="pol-ming" className="block font-semibold text-[#171A18]">
            Minimum Gross Margin Pusat (%)
          </label>
          <input
            id="pol-ming"
            type="number"
            step="0.5"
            value={minGrossPct}
            onChange={(e) => setMinGrossPct(e.target.value)}
            className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
          />
        </div>
        <div>
          <label htmlFor="pol-affrule" className="block font-semibold text-[#171A18]">
            Dasar Komisi Affiliate Saat Promo
          </label>
          <select
            id="pol-affrule"
            value={affRule}
            onChange={(e) =>
              setAffRule(
                e.target.value === 'before_promo_retail' ? 'before_promo_retail' : 'after_promo_net'
              )
            }
            className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
          >
            <option value="after_promo_net">Net Eligible Sales Setelah Promo (Default)</option>
            <option value="before_promo_retail">Harga Resmi Sebelum Diskon Promo</option>
          </select>
        </div>
      </div>

      <div className="space-y-2.5 border-t border-[#E7EBE8] pt-3">
        <label className="flex items-center gap-2.5 font-medium text-[#171A18] cursor-pointer">
          <input
            type="checkbox"
            checked={requireFinReview}
            onChange={(e) => setRequireFinReview(e.target.checked)}
            className="h-4 w-4 accent-[#174B3D]"
          />
          <span>Wajib verifikasi Admin Keuangan sebelum persetujuan final Super Admin</span>
        </label>
        <label className="flex items-center gap-2.5 font-medium text-[#171A18] cursor-pointer">
          <input
            type="checkbox"
            checked={allowNegPromo}
            onChange={(e) => setAllowNegPromo(e.target.checked)}
            className="h-4 w-4 accent-[#174B3D]"
          />
          <span>Izinkan Super Admin meng-override batas minimum kontribusi promo (dengan alasan wajib)</span>
        </label>
        <div className="rounded-[12px] border border-[#E7CFA2] bg-[#FDF4D9]/70 p-3 space-y-1">
          <label className="flex items-center gap-2.5 font-bold text-[#6B4A08] cursor-pointer">
            <input
              type="checkbox"
              checked={regionalEnabled}
              onChange={(e) => setRegionalEnabled(e.target.checked)}
              className="h-4 w-4 accent-[#174B3D]"
            />
            <span>Aktifkan Harga Khusus Per Wilayah (Default: NONAKTIF — Harga Nasional Berlaku Sama)</span>
          </label>
          <p className="text-[11px] text-[#6B4A08] pl-6">
            Hanya Super Admin yang dapat mengaktifkan opsi harga regional apabila suatu saat diperlukan.
          </p>
        </div>
      </div>

      <div>
        <label htmlFor="pol-reason" className="block font-semibold text-[#171A18]">
          Alasan Perubahan Kebijakan
        </label>
        <input
          id="pol-reason"
          value={policyReason}
          onChange={(e) => setPolicyReason(e.target.value)}
          placeholder="Catatan pembaruan kebijakan resmi..."
          className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
        />
      </div>

      {!isSuperAdmin ? (
        <div className="flex items-center gap-2 text-[#9F303F]">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          <span>Hanya Super Admin PT AINK JAYA SEJAHTERA yang dapat mengubah kebijakan ini.</span>
        </div>
      ) : (
        <div className="flex justify-end">
          <Button type="submit" variant="primary" size="sm" disabled={savingPolicy}>
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{savingPolicy ? 'Menyimpan...' : 'Simpan Kebijakan Terpusat'}</span>
          </Button>
        </div>
      )}
    </form>
  );
}
