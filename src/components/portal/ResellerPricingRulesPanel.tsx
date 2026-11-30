import { CheckCircle2, Save, ShieldCheck, Tag } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatCurrencyAmount } from '../../shared/ecosystem';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface PricingRuleRow {
  id: string;
  companyBasePrice: number | null;
  resellerSpecialPrice: number | null;
  recommendedRetailPrice: number | null;
  minSellingPrice: number | null;
  maxSellingPrice: number | null;
  isActive: boolean;
  updatedAt?: string;
}

interface PricingVariantRow {
  id: string;
  variantName: string;
  sku: string | null;
  rule: PricingRuleRow | null;
}

interface PricingProductItem {
  id: string;
  sku: string | null;
  name: string;
  categoryName: string | null;
  priceAmount: number | null;
  currency: string;
  status: string;
  unitLabel: string | null;
  baseRule: PricingRuleRow | null;
  variants: PricingVariantRow[];
}

interface DraftRuleFields {
  companyBasePrice: string;
  resellerSpecialPrice: string;
  recommendedRetailPrice: string;
  minSellingPrice: string;
  maxSellingPrice: string;
  isActive: boolean;
}

interface ResellerPricingRulesPanelProps {
  canEditPricing: boolean;
  onSaved?: () => Promise<void>;
}

function toDraft(rule: PricingRuleRow | null): DraftRuleFields {
  return {
    companyBasePrice: rule?.companyBasePrice != null ? String(rule.companyBasePrice) : '',
    resellerSpecialPrice: rule?.resellerSpecialPrice != null ? String(rule.resellerSpecialPrice) : '',
    recommendedRetailPrice:
      rule?.recommendedRetailPrice != null ? String(rule.recommendedRetailPrice) : '',
    minSellingPrice: rule?.minSellingPrice != null ? String(rule.minSellingPrice) : '',
    maxSellingPrice: rule?.maxSellingPrice != null ? String(rule.maxSellingPrice) : '',
    isActive: rule ? Boolean(rule.isActive) : true,
  };
}

export function ResellerPricingRulesPanel({
  canEditPricing,
  onSaved,
}: ResellerPricingRulesPanelProps) {
  const { bi } = useLocalizedCopy();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<PricingProductItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, DraftRuleFields>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const loadRules = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/operations/reseller-pricing', {
        credentials: 'same-origin',
      });
      const data = await res.json();
      const loaded: PricingProductItem[] = Array.isArray(data.items) ? data.items : [];
      setItems(loaded);
      const nextDrafts: Record<string, DraftRuleFields> = {};
      for (const prod of loaded) {
        nextDrafts[`${prod.id}::__BASE__`] = toDraft(prod.baseRule);
        for (const v of prod.variants) {
          nextDrafts[`${prod.id}::${v.id}`] = toDraft(v.rule);
        }
      }
      setDrafts(nextDrafts);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRules();
  }, [loadRules]);

  const updateDraft = (key: string, patch: Partial<DraftRuleFields>) => {
    setDrafts((prev) => ({
      ...prev,
      [key]: {
        ...(prev[key] ?? toDraft(null)),
        ...patch,
      },
    }));
  };

  const handleSave = async (productId: string, variantId: string | null) => {
    const key = `${productId}::${variantId || '__BASE__'}`;
    const d = drafts[key] ?? toDraft(null);
    setSavingKey(key);
    setFeedback(null);
    try {
      const toNum = (s: string) => (s.trim() === '' ? null : Number(s.trim()));
      const res = await apiFetch('/api/operations/reseller-pricing', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          productId,
          variantId,
          companyBasePrice: toNum(d.companyBasePrice),
          resellerSpecialPrice: toNum(d.resellerSpecialPrice),
          recommendedRetailPrice: toNum(d.recommendedRetailPrice),
          minSellingPrice: toNum(d.minSellingPrice),
          maxSellingPrice: toNum(d.maxSellingPrice),
          isActive: d.isActive,
        }),
      });
      const data = await res.json();
      setFeedback({
        tone: res.ok ? 'ok' : 'err',
        text:
          data.message ??
          (res.ok
            ? bi('Kebijakan harga reseller berhasil disimpan.', 'Reseller pricing policy saved.')
            : bi('Gagal menyimpan kebijakan harga.', 'Unable to save pricing policy.')),
      });
      if (res.ok) {
        await loadRules();
        if (onSaved) await onSaved();
      }
    } finally {
      setSavingKey(null);
    }
  };

  if (loading) {
    return <LoadingState rows={4} />;
  }

  // Flatten rows: base product or variants
  const rows: Array<{
    key: string;
    productId: string;
    variantId: string | null;
    label: string;
    sku: string | null;
    currency: string;
    retailRef: number | null;
    rule: PricingRuleRow | null;
  }> = [];

  for (const prod of items) {
    if (prod.variants.length === 0) {
      rows.push({
        key: `${prod.id}::__BASE__`,
        productId: prod.id,
        variantId: null,
        label: prod.name,
        sku: prod.sku,
        currency: prod.currency,
        retailRef: prod.priceAmount,
        rule: prod.baseRule,
      });
    } else {
      for (const v of prod.variants) {
        rows.push({
          key: `${prod.id}::${v.id}`,
          productId: prod.id,
          variantId: v.id,
          label: `${prod.name} — ${v.variantName}`,
          sku: v.sku ?? prod.sku,
          currency: prod.currency,
          retailRef: prod.priceAmount,
          rule: v.rule,
        });
      }
    }
  }

  return (
    <Card padding="lg">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Tag className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
            <h2 className="font-display text-lg font-bold text-[#17211B]">
              {bi('Kebijakan Harga Reseller 3-Lapis', '3-Tier Reseller Pricing Policy')}
            </h2>
          </div>
          <p className="mt-1 text-xs text-[#5A695E]">
            {bi(
              'Atur Harga Dasar Perusahaan, Harga Khusus Reseller, dan Rentang Harga Jual Terkendali (Rekomendasi, Minimum, Maksimum). Validasi harga dijalankan langsung di server.',
              'Configure Company Base Price, Special Partner Price, and Controlled Retail Price bounds (Recommended, Min, Max). Server strictly enforces these limits.'
            )}
          </p>
        </div>
        <div className="flex items-center gap-1.5 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-1.5 text-[11px] font-medium text-[#28643B]">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{bi('Tanpa margin otomatis — wajib konfigurasi admin', 'No fabricated margins — admin-configured only')}</span>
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
            title={bi('Belum Ada SKU Produk', 'No Product SKUs Found')}
            description={bi(
              'Tambahkan produk fisik pada tab Katalog & Varian terlebih dahulu.',
              'Create physical products under Catalog & Variants first.'
            )}
          />
        ) : (
          <div className="overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAFFF4] text-[#5A695E]">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">{bi('Produk & SKU', 'Product & SKU')}</th>
                  <th className="px-3 py-2.5 font-semibold">{bi('Harga Dasar', 'Company Base')}</th>
                  <th className="px-3 py-2.5 font-semibold">{bi('Harga Reseller *', 'Partner Price *')}</th>
                  <th className="px-3 py-2.5 font-semibold">{bi('Rekomendasi Jual', 'Recommended')}</th>
                  <th className="px-3 py-2.5 font-semibold">{bi('Min Jual *', 'Min Sell *')}</th>
                  <th className="px-3 py-2.5 font-semibold">{bi('Maks Jual *', 'Max Sell *')}</th>
                  <th className="px-3 py-2.5 font-semibold">{bi('Aktif', 'Active')}</th>
                  <th className="px-3 py-2.5 font-semibold text-right">{bi('Simpan', 'Save')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE8D0]">
                {rows.map((row) => {
                  const d = drafts[row.key] ?? toDraft(row.rule);
                  const isConfigured =
                    row.rule?.resellerSpecialPrice != null &&
                    row.rule?.minSellingPrice != null &&
                    row.rule?.maxSellingPrice != null;
                  return (
                    <tr key={row.key} className="hover:bg-[#FAFFF4]/60">
                      <td className="px-3 py-2.5 min-w-[200px]">
                        <p className="font-semibold text-[#17211B]">{row.label}</p>
                        <p className="font-mono text-[11px] text-[#5A695E]">
                          {row.sku ?? '-'} · {bi('Eceran Ref:', 'Retail Ref:')}{' '}
                          {row.retailRef != null ? formatCurrencyAmount(row.retailRef, row.currency) : '-'}
                        </p>
                        <div className="mt-1">
                          <StatusBadge
                            tone={isConfigured && row.rule?.isActive ? 'success' : 'warning'}
                            label={
                              isConfigured && row.rule?.isActive
                                ? bi('Kebijakan Aktif', 'Policy Active')
                                : bi('Belum Lengkap', 'Not Configured')
                            }
                          />
                        </div>
                      </td>
                      <td className="px-2 py-2.5">
                        <input
                          type="number"
                          min={0}
                          disabled={!canEditPricing}
                          aria-label={`${bi('Harga dasar', 'Base price')} ${row.label}`}
                          value={d.companyBasePrice}
                          onChange={(e) => updateDraft(row.key, { companyBasePrice: e.target.value })}
                          placeholder="0"
                          className="h-9 w-28 rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-2.5">
                        <input
                          type="number"
                          min={0}
                          disabled={!canEditPricing}
                          aria-label={`${bi('Harga khusus reseller', 'Special reseller price')} ${row.label}`}
                          value={d.resellerSpecialPrice}
                          onChange={(e) => updateDraft(row.key, { resellerSpecialPrice: e.target.value })}
                          placeholder="Wajib"
                          className="h-9 w-28 rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs font-semibold text-[#28643B] tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-2.5">
                        <input
                          type="number"
                          min={0}
                          disabled={!canEditPricing}
                          aria-label={`${bi('Harga jual rekomendasi', 'Recommended retail price')} ${row.label}`}
                          value={d.recommendedRetailPrice}
                          onChange={(e) => updateDraft(row.key, { recommendedRetailPrice: e.target.value })}
                          placeholder="Opsional"
                          className="h-9 w-28 rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-2.5">
                        <input
                          type="number"
                          min={0}
                          disabled={!canEditPricing}
                          aria-label={`${bi('Batas minimum harga jual', 'Min selling price')} ${row.label}`}
                          value={d.minSellingPrice}
                          onChange={(e) => updateDraft(row.key, { minSellingPrice: e.target.value })}
                          placeholder="Wajib"
                          className="h-9 w-28 rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-2.5">
                        <input
                          type="number"
                          min={0}
                          disabled={!canEditPricing}
                          aria-label={`${bi('Batas maksimum harga jual', 'Max selling price')} ${row.label}`}
                          value={d.maxSellingPrice}
                          onChange={(e) => updateDraft(row.key, { maxSellingPrice: e.target.value })}
                          placeholder="Wajib"
                          className="h-9 w-28 rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs tabular-nums"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          disabled={!canEditPricing}
                          aria-label={`${bi('Aktifkan kebijakan harga', 'Enable pricing rule')} ${row.label}`}
                          checked={d.isActive}
                          onChange={(e) => updateDraft(row.key, { isActive: e.target.checked })}
                          className="h-4 w-4 accent-[#28643B] cursor-pointer"
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {canEditPricing ? (
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={savingKey === row.key}
                            onClick={() => handleSave(row.productId, row.variantId)}
                          >
                            {savingKey === row.key ? (
                              <span>{bi('Menyimpan...', 'Saving...')}</span>
                            ) : (
                              <>
                                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{bi('Simpan', 'Save')}</span>
                              </>
                            )}
                          </Button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#5A695E]">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{bi('Lihat Saja', 'Read Only')}</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Card>
  );
}
