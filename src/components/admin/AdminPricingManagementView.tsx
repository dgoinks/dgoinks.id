import { useCallback, useEffect, useRef, useState } from 'react';
import type { PricingSubmenuId } from '../../shared/centralPricing';
import { apiFetch } from '../../utils/sessionClient';
import { Card } from '../ui/Card';
import { LoadingState } from '../ui/StateViews';
import { AdminPricingCatalogHppPanels } from './pricing/AdminPricingCatalogHppPanels';
import { AdminPricingChannelPromoPanels } from './pricing/AdminPricingChannelPromoPanels';
import { AdminPricingGovernancePanels } from './pricing/AdminPricingGovernancePanels';
import { AdminPricingInventoryOpsPanels } from './pricing/AdminPricingInventoryOpsPanels';
import { AdminPricingSourceFeasibilityPanels } from './pricing/AdminPricingSourceFeasibilityPanels';
import { PRICING_SUBMENU_META, type PricingWorkspacePayload } from './pricing/AdminPricingTypes';

interface AdminPricingManagementViewProps {
  submenuId: PricingSubmenuId;
  onSelectSubmenu: (id: PricingSubmenuId) => void;
  isSuperAdmin: boolean;
  roleCodes: string[];
  canCreate: boolean;
  canUpdate: boolean;
  onPublicDataChanged: () => Promise<void>;
}

export function AdminPricingManagementView({
  submenuId,
  onSelectSubmenu,
  isSuperAdmin,
  roleCodes,
  canCreate,
  canUpdate,
  onPublicDataChanged,
}: AdminPricingManagementViewProps) {
  const [data, setData] = useState<PricingWorkspacePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    const activeTab = tabRefs.current[submenuId];
    if (activeTab && typeof activeTab.scrollIntoView === 'function') {
      activeTab.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [submenuId]);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/admin/pricing/workspace', { credentials: 'same-origin' });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? 'Gagal memuat pusat pengendalian harga.');
        return;
      }
      setData(json as PricingWorkspacePayload);
    } catch {
      setError('Gagal terhubung ke layanan pengendalian harga terpusat.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleRefreshAll = async () => {
    await loadWorkspace();
    await onPublicDataChanged();
  };

  const handleFeedback = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
  };

  const activeMeta =
    PRICING_SUBMENU_META.find((m) => m.id === submenuId) ?? PRICING_SUBMENU_META[0];
  const isFinanceOrSuper = isSuperAdmin || roleCodes.includes('finance_officer');

  if (loading && !data) {
    return <LoadingState rows={6} />;
  }

  if (error || !data) {
    return (
      <Card padding="lg">
        <p className="text-sm font-semibold text-[#9F303F]">{error ?? 'Data harga tidak tersedia.'}</p>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Summary + Compact 15-Submenu Quick Switcher */}
      <div className="rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3 shadow-[0_2px_10px_rgba(23,75,61,0.04)]">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#174B3D]">
              MANAJEMEN PRODUK &amp; HARGA · PT AINK JAYA SEJAHTERA
            </p>
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#171A18]">{activeMeta.label}</h2>
            <p className="mt-0.5 text-xs text-[#68716B]">{activeMeta.description}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums text-[#68716B]">
            <span className="rounded-[8px] bg-[#F8FAF8] border border-[#E7EBE8] px-2.5 py-1">
              Margin Hub:{' '}
              <strong className="font-mono text-[#174B3D]">
                {(data.policy.defaultHubMarginTargetBps / 100).toFixed(0)}%
              </strong>
            </span>
            <span className="rounded-[8px] bg-[#F8FAF8] border border-[#E7EBE8] px-2.5 py-1">
              Komisi Affiliate:{' '}
              <strong className="font-mono text-[#174B3D]">
                {(data.policy.defaultAffiliateCommissionBps / 100).toFixed(0)}%
              </strong>
            </span>
            <span className="rounded-[8px] bg-[#F8FAF8] border border-[#E7EBE8] px-2.5 py-1">
              Antrean:{' '}
              <strong className="font-mono text-[#171A18]">
                {data.marginSummary.pendingProposalsCount}
              </strong>
            </span>
          </div>
        </div>

        {/* Mobile-First Beranda Produk Snapshot */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
          <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2">
            <p className="text-[11px] text-[#68716B]">Produk Aktif</p>
            <p className="font-display text-base font-bold text-[#171A18]">
              {data.marginSummary.totalActiveProducts}
            </p>
          </div>
          <div className="rounded-[12px] border border-[#B9DBA0] bg-[#EAF6E5] px-3 py-2">
            <p className="text-[11px] text-[#174B3D]">Harga Layak</p>
            <p className="font-display text-base font-bold text-[#174B3D]">
              {data.marginSummary.layakCount}
            </p>
          </div>
          <div className="rounded-[12px] border border-[#F6D58E] bg-[#FEF7E0] px-3 py-2">
            <p className="text-[11px] text-[#9A5B00]">HPP Sementara / Tinjau</p>
            <p className="font-display text-base font-bold text-[#9A5B00]">
              {data.marginSummary.perluTinjauanCount}
            </p>
          </div>
          <div className="rounded-[12px] border border-[#F4CCD1] bg-[#FCEEEF] px-3 py-2">
            <p className="text-[11px] text-[#9F303F]">Tidak Layak / HPP Kosong</p>
            <p className="font-display text-base font-bold text-[#9F303F]">
              {data.marginSummary.tidakLayakCount}
            </p>
          </div>
        </div>

        {/* Interactive Horizontal Submenu Bar */}
        <div
          className="flex gap-1.5 overflow-x-auto pb-1 pr-2 scroll-smooth lg:flex-wrap lg:overflow-visible lg:pr-0"
          role="tablist"
          aria-label="Submenu Produk dan Harga"
        >
          {PRICING_SUBMENU_META.map((item) => {
            const active = item.id === submenuId;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  tabRefs.current[item.id] = el;
                }}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setFeedback(null);
                  onSelectSubmenu(item.id);
                }}
                className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-[10px] border px-3 text-xs font-semibold cursor-pointer transition-colors ${
                  active
                    ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                    : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18] hover:border-[#8FD85B]'
                }`}
              >
                {item.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {feedback ? (
        <div
          role="status"
          className={`rounded-[12px] border px-4 py-3 text-xs font-medium ${
            feedback.type === 'success'
              ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
              : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      {submenuId === 'pricing_overview' ||
      submenuId === 'pricing_wizard' ||
      submenuId === 'pricing_brands' ||
      submenuId === 'pricing_central_stock' ||
      submenuId === 'pricing_hub_stock' ||
      submenuId === 'pricing_stock_ledger' ||
      submenuId === 'pricing_stock_opname' ? (
        <AdminPricingInventoryOpsPanels
          mode={submenuId}
          data={data}
          isSuperAdmin={isSuperAdmin}
          canCreate={canCreate}
          canUpdate={canUpdate}
          onRefresh={handleRefreshAll}
          onSelectSubmenu={onSelectSubmenu}
          onFeedback={handleFeedback}
        />
      ) : null}

      {submenuId === 'pricing_sources' ||
      submenuId === 'pricing_suppliers' ||
      submenuId === 'pricing_feasibility' ? (
        <AdminPricingSourceFeasibilityPanels
          mode={submenuId}
          data={data}
          isSuperAdmin={isSuperAdmin}
          canCreate={canCreate}
          canUpdate={canUpdate}
          onRefresh={handleRefreshAll}
          onFeedback={handleFeedback}
        />
      ) : null}

      {submenuId === 'pricing_master' ||
      submenuId === 'pricing_categories' ||
      submenuId === 'pricing_hpp' ||
      submenuId === 'pricing_calculator' ? (
        <AdminPricingCatalogHppPanels
          mode={submenuId}
          data={data}
          isSuperAdmin={isSuperAdmin}
          canCreate={canCreate}
          canUpdate={canUpdate}
          onRefresh={handleRefreshAll}
          onFeedback={handleFeedback}
        />
      ) : null}

      {submenuId === 'pricing_hub' ||
      submenuId === 'pricing_retail' ||
      submenuId === 'pricing_promos' ||
      submenuId === 'pricing_bundles' ? (
        <AdminPricingChannelPromoPanels
          mode={submenuId}
          data={data}
          isSuperAdmin={isSuperAdmin}
          canCreate={canCreate}
          canUpdate={canUpdate}
          onRefresh={handleRefreshAll}
          onFeedback={handleFeedback}
        />
      ) : null}

      {submenuId === 'pricing_margins' ||
      submenuId === 'pricing_history' ||
      submenuId === 'pricing_approvals' ||
      submenuId === 'pricing_policy' ? (
        <AdminPricingGovernancePanels
          mode={submenuId}
          data={data}
          isSuperAdmin={isSuperAdmin}
          isFinanceOrSuper={isFinanceOrSuper}
          onRefresh={handleRefreshAll}
          onFeedback={handleFeedback}
        />
      ) : null}
    </div>
  );
}
