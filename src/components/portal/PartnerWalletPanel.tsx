import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  Check,
  Coins,
  Copy,
  Lock,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatAccountStatusLabel,
  formatCurrencyAmount,
  type AuthenticatedUser,
} from '../../shared/ecosystem';
import { formatPaymentMethodLabel } from '../../shared/commerce';
import {
  formatFinanceStatusLabel,
  formatWalletLedgerTypeLabel,
} from '../../shared/commissionWallet';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface PartnerWalletPanelProps {
  user: AuthenticatedUser;
}

function mapStatusTone(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  switch (status) {
    case 'credited':
    case 'PAID':
    case 'RECONCILED':
    case 'active':
    case 'approved':
      return 'success';
    case 'pending_review':
    case 'PENDING_APPROVAL':
    case 'PROCESSING':
      return 'warning';
    case 'rejected':
    case 'cancelled':
    case 'reversed':
    case 'FAILED':
    case 'CANCELLED':
    case 'frozen':
      return 'error';
    case 'APPROVED':
      return 'info';
    default:
      return 'neutral';
  }
}

export function PartnerWalletPanel({ user }: PartnerWalletPanelProps) {
  const { language, bi } = useLocalizedCopy();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [walletData, setWalletData] = useState<any>(null);
  const [referralData, setReferralData] = useState<any>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [subView, setSubView] = useState<'ledger' | 'commissions' | 'settlements' | 'referrals'>('ledger');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [wRes, rRes] = await Promise.all([
        apiFetch('/api/portal/wallet', { credentials: 'same-origin' }),
        apiFetch('/api/portal/referrals', { credentials: 'same-origin' }),
      ]);
      const wJson = await wRes.json();
      const rJson = await rRes.json();
      if (!wRes.ok) {
        setError(wJson.message ?? bi('Gagal memuat Dompet Mitra.', 'Unable to load Partner Wallet.'));
        return;
      }
      setWalletData(wJson);
      setReferralData(rJson);
    } catch {
      setError(bi('Gagal terhubung ke layanan Dompet & Referral.', 'Unable to reach Wallet & Referral API.'));
    } finally {
      setLoading(false);
    }
  }, [user.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCopyMemberId = async () => {
    try {
      await navigator.clipboard.writeText(user.memberId);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  if (loading) return <LoadingState rows={4} />;
  if (error) return <ErrorState message={error} onRetry={loadData} />;

  const isApprovedPartner = Boolean(walletData?.isApprovedPartner);
  const summary = walletData?.summary ?? {
    availableBalance: 0,
    pendingBalance: 0,
    reservedBalance: 0,
    totalCredited: 0,
    totalDebited: 0,
  };
  const commissions: any[] = Array.isArray(walletData?.commissions) ? walletData.commissions : [];
  const ledger: any[] = Array.isArray(walletData?.ledger) ? walletData.ledger : [];
  const settlements: any[] = Array.isArray(walletData?.settlements) ? walletData.settlements : [];
  const referrals: any[] = Array.isArray(referralData?.items) ? referralData.items : [];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#17211B]">
            {bi('Dompet Mitra, Komisi & Referral Langsung', 'Partner Wallet, Commissions & Direct Referral')}
          </h2>
          <p className="mt-1 text-sm text-[#5A695E]">
            {bi(
              'Saldo dompet dihitung secara ketat dari buku besar immutabel atas transaksi yang memenuhi kebijakan resmi.',
              'Wallet balances are strictly ledger-derived from verified transactions matching approved corporate policy.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            tone="neutral"
            label={bi('Referral Langsung (Non-MLM)', 'Direct Referral Only (No MLM)')}
          />
          {isApprovedPartner ? (
            <StatusBadge
              tone={walletData?.wallet?.status === 'frozen' ? 'error' : 'success'}
              label={
                walletData?.wallet?.status === 'frozen'
                  ? bi('Dompet Dibekukan', 'Wallet Frozen')
                  : bi('Mitra Terverifikasi', 'Verified Partner')
              }
            />
          ) : (
            <StatusBadge tone="info" label={bi('Akun Member', 'Member Account')} />
          )}
        </div>
      </div>

      {/* Compliance Guard */}
      <Card className="border-[#B9DBA0] bg-[#DDF2C5]/55">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#28643B]" />
            <div className="text-xs sm:text-sm text-[#28643B]">
              <p className="font-bold">
                {bi('Kode Referral Member Anda:', 'Your Member Referral ID:')}{' '}
                <span className="font-mono font-extrabold">{user.memberId}</span>
              </p>
              <p className="mt-0.5 text-[#355E51]">
                {bi(
                  'Referral langsung hanya mencatat referensi satu tingkat saat pendaftaran. Tidak ada bonus perekrutan atau downline MLM.',
                  'Direct referral records immediate single-level attribution only. No MLM trees or recruitment rewards exist.'
                )}
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={handleCopyMemberId}>
            {copiedCode ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            <span>{copiedCode ? bi('Tersalin', 'Copied') : bi('Salin ID Referral', 'Copy Referral ID')}</span>
          </Button>
        </div>
      </Card>

      {/* Not yet an approved partner gate */}
      {!isApprovedPartner ? (
        <Card className="border-[#D0E0F7] bg-[#EEF4FC]/70">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[#1E448A]" />
            <div className="text-sm text-[#1E448A]">
              <p className="font-bold">
                {bi(
                  'Dompet & Pencairan Khusus Mitra Terverifikasi',
                  'Partner Wallet Requires Approved Partnership'
                )}
              </p>
              <p className="mt-1">
                {walletData?.message ??
                  bi(
                    'Akun Member Anda tetap dapat mencatat referral langsung, sedangkan Dompet Mitra dan perhitungan komisi hanya aktif setelah pengajuan kemitraan disetujui.',
                    'Members can record direct referrals; partner wallet balances and commissions activate only after partnership approval.'
                  )}
              </p>
            </div>
          </div>
        </Card>
      ) : (
        <>
          {/* 4 KPI Cards (Screenshot aesthetic: pastel tint highlights + tabular numbers) */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card padding="md" className="border-[#B9DBA0] bg-[#DDF2C5]/55">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#28643B]">
                  {bi('Saldo Tersedia', 'Available Balance')}
                </span>
                <Wallet className="h-4 w-4 text-[#28643B]" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#28643B]">
                {formatCurrencyAmount(summary.availableBalance, 'IDR')}
              </p>
              <p className="mt-1 text-[11px] text-[#355E51]">
                {bi('Siap untuk persiapan settlement', 'Eligible for settlement preparation')}
              </p>
            </Card>

            <Card padding="md" className="border-[#F4DF9B] bg-[#FEF7E0]/60">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#8F5810]">
                  {bi('Komisi Tertunda', 'Pending Review')}
                </span>
                <Coins className="h-4 w-4 text-[#8F5810]" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#8F5810]">
                {formatCurrencyAmount(summary.pendingBalance, 'IDR')}
              </p>
              <p className="mt-1 text-[11px] text-[#78531E]">
                {bi('Menunggu persetujuan Finance/Admin', 'Awaiting Finance/Admin approval')}
              </p>
            </Card>

            <Card padding="md" className="border-[#D0E0F7] bg-[#EEF4FC]/60">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#1E448A]">
                  {bi('Dicadangkan Settlement', 'Reserved Settlement')}
                </span>
                <Lock className="h-4 w-4 text-[#1E448A]" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#1E448A]">
                {formatCurrencyAmount(summary.reservedBalance, 'IDR')}
              </p>
              <p className="mt-1 text-[11px] text-[#2D4D8A]">
                {bi('Sedang dalam batch pencairan', 'Held in active settlement batches')}
              </p>
            </Card>

            <Card padding="md" className="border-[#E2D9F7] bg-[#F3EEFC]/60">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#4D2E87]">
                  {bi('Total Kredit Ledger', 'Total Credited')}
                </span>
                <Users className="h-4 w-4 text-[#4D2E87]" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#4D2E87]">
                {formatCurrencyAmount(summary.totalCredited, 'IDR')}
              </p>
              <p className="mt-1 text-[11px] text-[#5B4485]">
                {bi('Referral langsung:', 'Direct referrals:')} {walletData?.directReferralsCount ?? 0}
              </p>
            </Card>
          </div>

          {/* Payout Execution Governance Note */}
          <Card padding="sm" className="border-[#DCE8D0] bg-[#FFFFFF]">
            <div className="flex items-center gap-2.5 text-xs text-[#5A695E]">
              <Ban className="h-4 w-4 shrink-0 text-[#8F5810]" />
              <span>
                {bi(
                  'Mode Settlement: Persiapan Manual Saja — penarikan otomatis atau transfer bank real-time dinonaktifkan sampai integrasi perbankan terotorisasi diaktifkan oleh perusahaan.',
                  'Settlement Mode: Manual Preparation Only — automated bank payout execution remains disabled until corporate banking authorization is enabled.'
                )}
              </span>
            </div>
          </Card>
        </>
      )}

      {/* Sub-Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#DCE8D0] pb-3">
        {(
          [
            { id: 'ledger', label: bi('Mutasi Ledger', 'Ledger History'), show: isApprovedPartner },
            { id: 'commissions', label: bi('Riwayat Komisi', 'Commissions'), show: isApprovedPartner },
            { id: 'settlements', label: bi('Status Settlement', 'Settlements'), show: isApprovedPartner },
            { id: 'referrals', label: bi(`Referral Langsung (${referrals.length})`, `Direct Referrals (${referrals.length})`), show: true },
          ] as const
        )
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubView(t.id)}
              className={`rounded-[10px] px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                (isApprovedPartner ? subView : 'referrals') === t.id
                  ? 'bg-[#28643B] text-[#FFFFFF]'
                  : 'bg-[#FFFFFF] border border-[#DCE8D0] text-[#5A695E] hover:text-[#17211B]'
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {/* Sub-views */}
      {isApprovedPartner && subView === 'ledger' ? (
        <Card>
          <h3 className="font-display text-base font-bold text-[#17211B]">
            {bi('Buku Besar Dompet Mitra (Immutabel)', 'Partner Wallet Ledger (Immutable)')}
          </h3>
          {ledger.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                title={bi('Belum Ada Mutasi Ledger', 'No Ledger Entries Yet')}
                description={bi(
                  'Setiap komisi yang disetujui, penyesuaian terkontrol, atau pencadangan settlement akan tercatat permanen di sini.',
                  'Approved commissions, controlled adjustments, and settlement reservations will appear here.'
                )}
              />
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                    <th className="py-2 pr-3 font-semibold">{bi('No. Entri', 'Entry No.')}</th>
                    <th className="py-2 pr-3 font-semibold">{bi('Tipe', 'Type')}</th>
                    <th className="py-2 pr-3 font-semibold">{bi('Keterangan', 'Description')}</th>
                    <th className="py-2 pr-3 font-semibold text-right">{bi('Nominal', 'Amount')}</th>
                    <th className="py-2 pr-3 font-semibold text-right">{bi('Saldo Akhir', 'After Bal.')}</th>
                    <th className="py-2 font-semibold">{bi('Tanggal', 'Timestamp')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F2F0]">
                  {ledger.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2.5 pr-3 font-mono text-[11px] font-semibold text-[#17211B]">
                        {row.entryNumber}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="inline-flex items-center gap-1 rounded bg-[#FAFFF4] px-2 py-0.5 text-[11px] font-semibold text-[#28643B]">
                          {row.direction === 'credit' ? (
                            <ArrowDownLeft className="h-3 w-3 text-[#28643B]" />
                          ) : (
                            <ArrowUpRight className="h-3 w-3 text-[#9F1F1F]" />
                          )}
                          {formatWalletLedgerTypeLabel(row.transactionType, language)}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-[#17211B]">{row.description}</td>
                      <td
                        className={`py-2.5 pr-3 text-right font-semibold tabular-nums ${
                          row.direction === 'credit' ? 'text-[#28643B]' : 'text-[#9F1F1F]'
                        }`}
                      >
                        {row.direction === 'credit' ? '+' : '-'}
                        {formatCurrencyAmount(row.amount, 'IDR')}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-[#17211B]">
                        {formatCurrencyAmount(row.balanceAfterAvailable, 'IDR')}
                      </td>
                      <td className="py-2.5 text-[#5A695E]">{String(row.createdAt).slice(0, 16).replace('T', ' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {isApprovedPartner && subView === 'commissions' ? (
        <Card>
          <h3 className="font-display text-base font-bold text-[#17211B]">
            {bi('Riwayat Komisi Transaksi Terverifikasi', 'Verified Transaction Commission History')}
          </h3>
          {commissions.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                title={bi('Belum Ada Catatan Komisi', 'No Commission Records Yet')}
                description={bi(
                  walletData?.activePoliciesCount > 0
                    ? 'Komisi akan tercatat otomatis saat pesanan terhubung yang memenuhi kebijakan resmi terverifikasi lunas.'
                    : 'Belum ada kebijakan komisi aktif yang disetujui perusahaan saat ini.',
                  walletData?.activePoliciesCount > 0
                    ? 'Commissions record automatically when eligible linked orders are verified paid.'
                    : 'No active corporate commission policy is currently enabled.'
                )}
              />
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                    <th className="py-2 pr-3 font-semibold">{bi('No. Komisi', 'Commission No.')}</th>
                    <th className="py-2 pr-3 font-semibold">{bi('Pesanan', 'Order')}</th>
                    <th className="py-2 pr-3 font-semibold text-right">{bi('Dasar Nilai', 'Base Amount')}</th>
                    <th className="py-2 pr-3 font-semibold text-right">{bi('Komisi', 'Commission')}</th>
                    <th className="py-2 pr-3 font-semibold">{bi('Status', 'Status')}</th>
                    <th className="py-2 font-semibold">{bi('Tanggal', 'Date')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F2F0]">
                  {commissions.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[#17211B]">
                        {c.commissionNumber}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[#28643B]">{c.sourceOrderNumber}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-[#5A695E]">
                        {formatCurrencyAmount(c.eligibleBaseAmount, c.currency)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-bold tabular-nums text-[#28643B]">
                        {formatCurrencyAmount(c.commissionAmount, c.currency)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <StatusBadge tone={mapStatusTone(c.status)} label={formatFinanceStatusLabel(c.status, language)} />
                      </td>
                      <td className="py-2.5 text-[#5A695E]">{String(c.calculatedAt).slice(0, 10)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {isApprovedPartner && subView === 'settlements' ? (
        <Card>
          <h3 className="font-display text-base font-bold text-[#17211B]">
            {bi('Status Batch Settlement Mitra', 'Partner Settlement Batch Status')}
          </h3>
          {settlements.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                title={bi('Belum Ada Batch Settlement', 'No Settlement Batches Yet')}
                description={bi(
                  'Batch persiapan pencairan yang dibuat oleh tim Keuangan untuk akun mitra Anda akan tampil di sini.',
                  'Settlement preparation batches created for your partner account will appear here.'
                )}
              />
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              {settlements.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-col gap-2 rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="font-mono text-sm font-bold text-[#17211B]">{s.batchNumber}</p>
                    <p className="text-xs text-[#5A695E]">
                      {s.payoutChannelLabel ?? formatPaymentMethodLabel('bank_transfer', language)} ·{' '}
                      {s.externalReference ? `${bi('Ref:', 'Ref:')} ${s.externalReference}` : bi('Persiapan internal', 'Internal prep')}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-display text-base font-bold tabular-nums text-[#28643B]">
                      {formatCurrencyAmount(s.totalAmount, s.currency)}
                    </span>
                    <StatusBadge tone={mapStatusTone(s.status)} label={formatFinanceStatusLabel(s.status, language)} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : null}

      {!isApprovedPartner || subView === 'referrals' ? (
        <Card>
          <h3 className="font-display text-base font-bold text-[#17211B]">
            {bi('Daftar Referral Langsung (Satu Tingkat)', 'Direct Referrals (Single-Level)')}
          </h3>
          {referralData?.referredBy ? (
            <p className="mt-1 text-xs text-[#5A695E]">
              {bi('Anda terdaftar melalui kode referral:', 'You registered under direct referrer:')}{' '}
              <strong className="font-mono text-[#28643B]">
                {referralData.referredBy.memberId} ({referralData.referredBy.fullName})
              </strong>
            </p>
          ) : null}

          {referrals.length === 0 ? (
            <div className="mt-4">
              <EmptyState
                title={bi('Belum Ada Member Referral Langsung', 'No Direct Referrals Recorded')}
                description={bi(
                  'Bagikan Member ID resmi Anda kepada pelanggan atau calon mitra baru saat mereka mendaftar di portal DGOINKS.',
                  'Share your official Member ID with new customers or prospective partners during registration.'
                )}
              />
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                    <th className="py-2 pr-3 font-semibold">{bi('Member ID', 'Member ID')}</th>
                    <th className="py-2 pr-3 font-semibold">{bi('Nama Member', 'Member Name')}</th>
                    <th className="py-2 pr-3 font-semibold text-right">{bi('Total Pesanan', 'Orders')}</th>
                    <th className="py-2 pr-3 font-semibold">{bi('Status', 'Status')}</th>
                    <th className="py-2 font-semibold">{bi('Terdaftar', 'Joined')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F2F0]">
                  {referrals.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[#28643B]">
                        {r.referredMemberId}
                      </td>
                      <td className="py-2.5 pr-3 text-[#17211B]">{r.referredName}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-[#17211B]">{r.ordersCount}</td>
                      <td className="py-2.5 pr-3">
                        <StatusBadge tone="success" label={formatAccountStatusLabel(r.status, language)} />
                      </td>
                      <td className="py-2.5 text-[#5A695E]">{String(r.createdAt).slice(0, 10)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}
    </div>
  );
}
