import { Building2, CheckCircle2, PackagePlus, RefreshCw, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { AuthenticatedUser } from '../../shared/ecosystem';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface SupplierOverviewData {
  supplier: {
    id: string;
    code: string;
    name: string;
    contactPerson: string | null;
    phone: string | null;
    email: string | null;
    cityProvince: string | null;
    verificationStatus: string;
    status: string;
  } | null;
  proposals: Array<{
    id: string;
    proposalNumber: string;
    productName: string;
    proposedSku: string | null;
    unitLabel: string;
    naturalIngredients: string;
    halalReference: string | null;
    proposedHppAmount: number;
    proposedRetailPriceAmount: number;
    status: string;
    reviewNotes: string | null;
    publishedProductId: string | null;
    createdAt: string;
  }>;
  categories: Array<{ id: string; name: string }>;
}

export function SupplierWorkspace({ user }: { user: AuthenticatedUser }) {
  const { bi } = useLocalizedCopy();
  const [data, setData] = useState<SupplierOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [productName, setProductName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [proposedSku, setProposedSku] = useState('');
  const [unitLabel, setUnitLabel] = useState('Botol 250 ml');
  const [naturalIngredients, setNaturalIngredients] = useState('');
  const [halalReference, setHalalReference] = useState('');
  const [originInfo, setOriginInfo] = useState('');
  const [proposedHppAmount, setProposedHppAmount] = useState('');
  const [proposedRetailPriceAmount, setProposedRetailPriceAmount] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/supplier/overview', { credentials: 'same-origin' });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal memuat ruang kerja Supplier.', 'Unable to load Supplier workspace.'));
        return;
      }
      setData(json as SupplierOverviewData);
    } catch {
      setError(bi('Gangguan jaringan saat memuat data Supplier.', 'Network error loading supplier data.'));
    } finally {
      setLoading(false);
    }
  }, [bi]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleProposeProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/supplier/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          productName,
          categoryId: categoryId || undefined,
          proposedSku: proposedSku || undefined,
          unitLabel,
          naturalIngredients,
          halalReference: halalReference || undefined,
          originInfo: originInfo || undefined,
          proposedHppAmount: Number(proposedHppAmount),
          proposedRetailPriceAmount: Number(proposedRetailPriceAmount),
          description,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setMsg({
          type: 'error',
          text: json.message ?? bi('Periksa kembali usulan produk.', 'Check product proposal fields.'),
        });
        return;
      }
      setMsg({
        type: 'success',
        text:
          json.message ??
          bi(
            'Usulan produk dikirim dengan status pending_review untuk verifikasi admin.',
            'Product proposal submitted with pending_review status for admin review.'
          ),
      });
      setProductName('');
      setProposedSku('');
      setNaturalIngredients('');
      setProposedHppAmount('');
      setProposedRetailPriceAmount('');
      setDescription('');
      await loadData();
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingState rows={3} />;
  if (error || !data) return <ErrorState message={error ?? 'Error'} onRetry={loadData} />;

  return (
    <div className="space-y-6" data-testid="dashboard-supplier">
      <Card padding="lg">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#28643B]">
              {bi('Ruang Kerja Supplier Resmi', 'Official Supplier Workspace')} ·{' '}
              <span className="font-mono tabular-nums">{user.memberId}</span>
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold text-[#17211B]">
              {data.supplier?.name || user.fullName}
            </h2>
            <p className="mt-1 text-xs text-[#5A695E]">
              {bi('Kode Supplier:', 'Supplier Code:')}{' '}
              <span className="font-mono font-semibold text-[#28643B]">{data.supplier?.code || '-'}</span>
              {' · '}
              {data.supplier?.cityProvince || '-'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge tone="success" label={bi('Supplier Aktif', 'Active Supplier')} />
            <Button variant="outline" size="sm" onClick={loadData}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{bi('Segarkan', 'Refresh')}</span>
            </Button>
          </div>
        </div>
      </Card>

      {/* Submit New Product Proposal (Strict pending_review) */}
      <Card padding="lg">
        <div className="flex items-start justify-between gap-3 border-b border-[#DCE8D0] pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-[#17211B] flex items-center gap-2">
              <PackagePlus className="h-5 w-5 text-[#28643B]" aria-hidden="true" />
              <span>{bi('Ajukan Usulan Produk Alami Baru', 'Submit New Natural Product Proposal')}</span>
            </h3>
            <p className="mt-1 text-xs text-[#5A695E]">
              {bi(
                'Semua usulan produk disimpan dengan status "pending_review" dan tidak tampil di katalog publik sebelum ditinjau dan disetujui admin.',
                'All proposals save as "pending_review" and never publish to the public catalog until approved by an administrator.'
              )}
            </p>
          </div>
        </div>

        {msg ? (
          <div
            className={`mt-4 flex items-center gap-2 rounded-[10px] border px-3.5 py-2.5 text-xs ${
              msg.type === 'success'
                ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#1F5330]'
                : 'border-[#E6B8BE] bg-[#FFF2F3] text-[#9F303F]'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{msg.text}</span>
          </div>
        ) : null}

        <form onSubmit={handleProposeProduct} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-[#17211B]" htmlFor="sup-prod-name">
              {bi('Nama Produk Fisik', 'Physical Product Name')}
            </label>
            <input
              id="sup-prod-name"
              type="text"
              required
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#17211B]" htmlFor="sup-cat">
              {bi('Kategori Produk', 'Product Category')}
            </label>
            <select
              id="sup-cat"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm"
            >
              <option value="">{bi('Pilih kategori...', 'Select category...')}</option>
              {data.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#17211B]" htmlFor="sup-unit">
              {bi('Satuan / Kemasan', 'Unit / Packaging')}
            </label>
            <input
              id="sup-unit"
              type="text"
              required
              value={unitLabel}
              onChange={(e) => setUnitLabel(e.target.value)}
              className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#17211B]" htmlFor="sup-halal">
              {bi('Referensi Halal / BPOM (Opsional)', 'Halal / BPOM Reference')}
            </label>
            <input
              id="sup-halal"
              type="text"
              value={halalReference}
              onChange={(e) => setHalalReference(e.target.value)}
              className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#17211B]" htmlFor="sup-hpp">
              {bi('Usulan HPP Supplier (IDR)', 'Proposed Supplier HPP (IDR)')}
            </label>
            <input
              id="sup-hpp"
              type="number"
              min={1000}
              required
              value={proposedHppAmount}
              onChange={(e) => setProposedHppAmount(e.target.value)}
              className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-sm tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#17211B]" htmlFor="sup-retail">
              {bi('Rekomendasi Harga Jual (IDR)', 'Suggested Retail Price (IDR)')}
            </label>
            <input
              id="sup-retail"
              type="number"
              min={1000}
              required
              value={proposedRetailPriceAmount}
              onChange={(e) => setProposedRetailPriceAmount(e.target.value)}
              className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-sm tabular-nums"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#17211B]" htmlFor="sup-ingredients">
              {bi('Komposisi Bahan Alami', 'Natural Ingredients')}
            </label>
            <input
              id="sup-ingredients"
              type="text"
              required
              value={naturalIngredients}
              onChange={(e) => setNaturalIngredients(e.target.value)}
              className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-[#17211B]" htmlFor="sup-desc">
              {bi('Deskripsi Produk & Standar Mutu', 'Product Description & Quality Standards')}
            </label>
            <textarea
              id="sup-desc"
              rows={3}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" variant="primary" size="sm" disabled={submitting}>
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Kirim Usulan Produk (Pending Review)', 'Submit Product Proposal')}</span>
            </Button>
          </div>
        </form>
      </Card>

      {/* Proposals History */}
      <Card padding="lg">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-[#17211B]">
            {bi('Daftar Usulan Produk Supplier', 'Supplier Product Proposals')}
          </h3>
          <Building2 className="h-5 w-5 text-[#28643B]" aria-hidden="true" />
        </div>
        <div className="mt-4">
          {data.proposals.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Usulan Produk', 'No Product Proposals Yet')}
              description={bi('Gunakan formulir di atas untuk mengajukan produk alami baru.', 'Use the form above to propose a new natural product.')}
            />
          ) : (
            <div className="divide-y divide-[#DCE8D0] rounded-[14px] border border-[#DCE8D0]">
              {data.proposals.map((p) => (
                <div key={p.id} className="p-3.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-mono text-xs text-[#5A695E]">{p.proposalNumber} · {p.unitLabel}</p>
                    <p className="text-sm font-semibold text-[#17211B]">{p.productName}</p>
                    <p className="text-xs text-[#5A695E] tabular-nums">
                      HPP: Rp {p.proposedHppAmount.toLocaleString('id-ID')} · Retail: Rp {p.proposedRetailPriceAmount.toLocaleString('id-ID')}
                    </p>
                    {p.reviewNotes ? (
                      <p className="mt-1 text-xs text-[#8F5810]">{p.reviewNotes}</p>
                    ) : null}
                  </div>
                  <StatusBadge
                    tone={
                      p.status === 'approved'
                        ? 'success'
                        : p.status === 'rejected'
                          ? 'error'
                          : 'warning'
                    }
                    label={p.status}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
