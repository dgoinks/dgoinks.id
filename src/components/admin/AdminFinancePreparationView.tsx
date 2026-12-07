import { Ban, Clock, Lock, ShieldCheck, Wallet } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatCurrencyAmount } from '../../shared/ecosystem';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Card } from '../ui/Card';
import { ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface AdminFinancePreparationViewProps {
  mode: 'commissions' | 'finance' | 'partner_wallet' | 'settlements';
}

export function AdminFinancePreparationView({ mode }: AdminFinancePreparationViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [commissionData, setCommissionData] = useState<any>(null);
  const [financeData, setFinanceData] = useState<any>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const endpoint =
        mode === 'commissions'
          ? '/api/enterprise/preparation/commissions'
          : '/api/enterprise/preparation/finance';
      const res = await apiFetch(endpoint, { credentials: 'same-origin' });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal memuat ruang persiapan keuangan.', 'Unable to load preparation workspace.'));
        return;
      }
      if (mode === 'commissions') {
        setCommissionData(json);
      } else {
        setFinanceData(json);
      }
    } catch {
      setError(bi('Tidak dapat terhubung ke layanan persiapan keuangan.', 'Unable to reach server preparation endpoint.'));
    } finally {
      setLoading(false);
    }
  }, [mode, language]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (loading) return <LoadingState rows={4} />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  if (mode === 'commissions') {
    const policies = commissionData?.policies ?? [];
    const counts = commissionData?.approvedPartnersSummary ?? {};
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#17211B]">
              {bi('Persiapan Modul Komisi', 'Commission Module Preparation')}
            </h2>
            <p className="mt-0.5 text-sm text-[#5A695E]">
              {bi(
                'Persiapan struktur tata kelola saja. Belum ada aturan komisi, persentase, pencairan, maupun insentif MLM yang diaktifkan.',
                'Structural preparation only. No commission rules, percentages, payouts, or MLM incentives are active.'
              )}
            </p>
          </div>
          <div className="self-start sm:self-auto">
            <StatusBadge tone="warning" label={bi('Menunggu Persetujuan Kebijakan', 'Pending Policy Approval')} />
          </div>
        </div>

        <Card className="border-[#F4DF9B] bg-[#FEF7E0]/70">
          <div className="flex items-start gap-3">
            <Ban className="mt-0.5 h-5 w-5 shrink-0 text-[#8F5810]" />
            <div className="text-sm text-[#5C3A06]">
              <p className="font-bold">
                {bi(
                  'Kunci Tata Kelola Ketat: Tanpa MLM & Tanpa Tarif Tidak Disetujui',
                  'Strict Governance Lock: Zero MLM & Zero Unapproved Rates'
                )}
              </p>
              <p className="mt-1">
                {bi(
                  'PT AINK JAYA SEJAHTERA melarang skema multi-level marketing, bonus rekrutmen berjenjang, atau tarif komisi yang tidak disetujui. Eksekusi tetap nonaktif hingga kebijakan pencairan resmi disetujui.',
                  'PT AINK JAYA SEJAHTERA prohibits multi-level marketing, recruitment overrides, or fabricated partner commission payouts. Execution remains disabled until an official corporate settlement policy is approved.'
                )}
              </p>
            </div>
          </div>
        </Card>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card padding="sm">
            <p className="text-xs text-[#5A695E]">{bi('Reseller Disetujui', 'Approved Resellers')}</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#28643B]">
              {counts.resellers ?? 0}
            </p>
          </Card>
          <Card padding="sm">
            <p className="text-xs text-[#5A695E]">{bi('DGOINKS Hub Disetujui', 'Approved DGOINKS Hubs')}</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#28643B]">
              {counts.hubs ?? 0}
            </p>
          </Card>
          <Card padding="sm">
            <p className="text-xs text-[#5A695E]">{bi('Arsip Distributor (Nonaktif)', 'Legacy Distributors')}</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#5A695E]">
              {counts.distributors ?? 0}
            </p>
          </Card>
          <Card padding="sm">
            <p className="text-xs text-[#5A695E]">{bi('Arsip Mitra Strategis (Nonaktif)', 'Legacy Strategic Partners')}</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#5A695E]">
              {counts.strategicPartners ?? 0}
            </p>
          </Card>
        </div>

        <Card>
          <h3 className="font-display text-base font-bold text-[#17211B]">
            {bi('Daftar Draf Kebijakan Komisi Terdaftar', 'Registered Commission Policy Placeholders')}
          </h3>
          <div className="mt-4 space-y-3">
            {policies.map((pol: any) => (
              <div
                key={pol.id}
                className="flex flex-col gap-2 rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-semibold text-[#17211B]">{pol.name}</p>
                  <p className="mt-0.5 text-xs text-[#5A695E]">{pol.description}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <StatusBadge tone="neutral" label={bi('MLM Dilarang', 'MLM Prohibited')} />
                  <StatusBadge tone="warning" label={bi('Nonaktif (Menunggu Kebijakan)', 'Disabled (Pending Policy)')} />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    );
  }

  const allTime = financeData?.allTimeSummary;
  const month = financeData?.currentMonthSummary;
  const modules = financeData?.modules ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#17211B]">
            {mode === 'partner_wallet'
              ? bi('Dompet Mitra (Segera Hadir)', 'Partner Wallet (Coming Soon)')
              : mode === 'settlements'
                ? bi('Settlement & Pencairan (Segera Hadir)', 'Settlements (Coming Soon)')
                : bi('Ringkasan Keuangan & Persiapan Settlement', 'Financial Overview & Settlement Preparation')}
          </h2>
          <p className="mt-0.5 text-sm text-[#5A695E]">
            {bi(
              'Angka pembayaran pesanan nyata bersama modul persiapan pencairan dana yang terkendali.',
              'Real order payment figures alongside locked settlement preparation placeholders.'
            )}
          </p>
        </div>
        <div className="self-start sm:self-auto">
          <StatusBadge tone="warning" label={bi('Eksekusi Pencairan Terkendali', 'Settlement Execution Controlled')} />
        </div>
      </div>

      {mode === 'partner_wallet' || mode === 'settlements' ? (
        <Card className="border-[#D0E0F7] bg-[#EEF4FC]/70">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[#1E448A]" />
            <div className="text-sm text-[#1E448A]">
              <p className="font-bold">
                {mode === 'partner_wallet'
                  ? bi('Modul Dompet Mitra Terkunci', 'Partner Wallet Module Locked')
                  : bi('Pencairan Settlement Terkunci', 'Settlement Disbursement Locked')}
              </p>
              <p className="mt-1">
                {bi(
                  'Sesuai tata kelola keuangan PT AINK JAYA SEJAHTERA, pembagian biaya otomatis maupun pencairan ke rekening tetap dinonaktifkan hingga kebijakan keuangan dan integrasi pembayaran disetujui resmi.',
                  'In accordance with PT AINK JAYA SEJAHTERA financial governance, wallet balances, automatic fee splits, and payout runs are intentionally disabled until verified payment gateway & financial policy approval.'
                )}
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="bg-[#DDF2C5]/50 border-[#B9DBA0]">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#28643B]">
            <ShieldCheck className="h-4 w-4" />
            {bi('Total Pendapatan Terverifikasi', 'All-Time Verified Revenue')}
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#28643B]">
            {formatCurrencyAmount(allTime?.verifiedRevenue ?? 0, allTime?.currency ?? 'IDR')}
          </p>
          <p className="mt-1 text-xs text-[#5A695E]">
            {allTime?.verifiedPaidOrdersCount ?? 0} {bi('pesanan lunas terverifikasi', 'verified paid order(s)')}
          </p>
        </Card>

        <Card>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#5A695E]">
            <Wallet className="h-4 w-4 text-[#8F5810]" />
            {bi('Total Nilai Pesanan Kotor', 'All-Time Gross Order Value')}
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#17211B]">
            {formatCurrencyAmount(allTime?.grossOrderValue ?? 0, allTime?.currency ?? 'IDR')}
          </p>
          <p className="mt-1 text-xs text-[#5A695E]">
            {bi('Menunggu verifikasi:', 'Pending verification:')}{' '}
            {formatCurrencyAmount(allTime?.pendingPaymentValue ?? 0, allTime?.currency ?? 'IDR')}
          </p>
        </Card>

        <Card>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#5A695E]">
            <Clock className="h-4 w-4 text-[#28643B]" />
            {bi('Pendapatan Terverifikasi Bulan Ini', 'Current Month Verified Revenue')}
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#17211B]">
            {formatCurrencyAmount(month?.verifiedRevenue ?? 0, month?.currency ?? 'IDR')}
          </p>
          <p className="mt-1 text-xs text-[#5A695E]">
            {month?.ordersCount ?? 0} {bi('total pesanan bulan ini', 'total order(s) this month')}
          </p>
        </Card>
      </div>

      <Card>
        <h3 className="font-display text-base font-bold text-[#17211B]">
          {bi('Modul Infrastruktur & Tata Kelola Keuangan', 'Financial Infrastructure & Governance Modules')}
        </h3>
        <div className="mt-4 space-y-3">
          {modules.map((m: any) => (
            <div
              key={m.id}
              className="flex flex-col gap-2 rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="font-semibold text-[#17211B]">{m.displayName}</p>
                <p className="text-xs text-[#5A695E]">{m.notes}</p>
              </div>
              <StatusBadge tone="neutral" label={bi('Tahap Persiapan (Nonaktif)', 'Under Development (Disabled)')} />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
