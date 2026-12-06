import { Coins, CreditCard, Info, Receipt } from 'lucide-react';
import { useMemo, useState } from 'react';
import { mapCommissionLifecycleStatus } from '../../../shared/commissionWallet';
import type { AuthenticatedUser } from '../../../shared/ecosystem';
import {
  filterReferralOrders,
  summarizeAffiliateCommissions,
  type ReferralOrderFilter,
} from '../../../shared/unifiedPartnership';
import { useLocalizedCopy } from '../../../utils/languageContext';
import { apiFetch } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import { TextField } from '../../ui/FormFields';
import { EmptyState } from '../../ui/StateViews';
import { StatusBadge } from '../../ui/StatusBadge';
import { formatRp, formatShortDate, type AffiliateOverviewData } from './types';

interface AffiliateOrdersCommissionViewProps {
  mode: 'referral_orders' | 'commission';
  user: AuthenticatedUser;
  data: AffiliateOverviewData;
  onRefresh: () => Promise<void>;
  onShowToast: (msg: string) => void;
}

function getOrderStatusLabel(status: string, lang: 'id' | 'en'): {
  label: string;
  tone: 'success' | 'info' | 'warning' | 'error' | 'neutral';
} {
  const s = (status || '').toLowerCase();
  if (s === 'completed' || s === 'delivered') {
    return { label: lang === 'id' ? 'Selesai' : 'Completed', tone: 'success' };
  }
  if (s === 'shipped' || s === 'in_transit' || s === 'ready_for_pickup') {
    return { label: lang === 'id' ? 'Dikirim' : 'Shipped', tone: 'info' };
  }
  if (s === 'processing' || s === 'confirmed' || s === 'packed') {
    return { label: lang === 'id' ? 'Diproses' : 'Processing', tone: 'info' };
  }
  if (s === 'cancelled' || s === 'refunded') {
    return { label: lang === 'id' ? 'Dibatalkan' : 'Cancelled', tone: 'error' };
  }
  return { label: lang === 'id' ? 'Menunggu Pembayaran' : 'Awaiting Payment', tone: 'warning' };
}

function getCommissionStatusBadge(
  status: string | null | undefined,
  lang: 'id' | 'en',
  isPaidOut = false
): {
  label: string;
  tone: 'success' | 'info' | 'warning' | 'error' | 'neutral';
} {
  if (!status) {
    return { label: lang === 'id' ? 'Menunggu Lunas' : 'Pending Order', tone: 'neutral' };
  }
  const canonical = mapCommissionLifecycleStatus(status, { isPaidOut });
  if (canonical === 'Paid') return { label: 'Paid', tone: 'success' };
  if (canonical === 'Approved') return { label: 'Approved', tone: 'info' };
  if (canonical === 'Reversed') return { label: 'Reversed', tone: 'error' };
  if (canonical === 'Cancelled') return { label: 'Cancelled', tone: 'error' };
  return { label: 'Pending', tone: 'warning' };
}

export function AffiliateOrdersCommissionView({
  mode,
  user,
  data,
  onRefresh,
  onShowToast,
}: AffiliateOrdersCommissionViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [orderFilter, setOrderFilter] = useState<ReferralOrderFilter>('all');

  // Payout form state
  const [payoutAmount, setPayoutAmount] = useState(
    data.profile.availableForPayout >= 10000
      ? String(Math.floor(data.profile.availableForPayout))
      : '50000'
  );
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankAccountHolder, setBankAccountHolder] = useState(user.fullName);
  const [payoutNotes, setPayoutNotes] = useState('');
  const [submittingPayout, setSubmittingPayout] = useState(false);
  const [payoutFeedback, setPayoutFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const filteredOrders = useMemo(
    () => filterReferralOrders(data.orders, orderFilter),
    [data.orders, orderFilter]
  );

  const commSummary = useMemo(
    () =>
      summarizeAffiliateCommissions(
        data.commissions,
        data.payouts,
        data.profile.availableForPayout
      ),
    [data.commissions, data.payouts, data.profile.availableForPayout]
  );

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setPayoutFeedback(null);
    setSubmittingPayout(true);
    try {
      const res = await apiFetch('/api/affiliate/payouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          requestedAmount: Number(payoutAmount),
          bankName,
          bankAccountNumber,
          bankAccountHolder,
          notes: payoutNotes,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setPayoutFeedback({
          type: 'error',
          text:
            json.message ??
            bi('Gagal mengirim permintaan pencairan komisi.', 'Unable to submit payout request.'),
        });
        return;
      }
      const successMsg =
        json.message ??
        bi('Permintaan pencairan komisi berhasil dicatat.', 'Payout request recorded.');
      setPayoutFeedback({ type: 'success', text: successMsg });
      onShowToast(successMsg);
      setPayoutNotes('');
      await onRefresh();
    } catch {
      setPayoutFeedback({
        type: 'error',
        text: bi('Gangguan jaringan saat mengajukan pencairan.', 'Network error submitting payout.'),
      });
    } finally {
      setSubmittingPayout(false);
    }
  };

  if (mode === 'referral_orders') {
    const filterTabs: Array<{ id: ReferralOrderFilter; label: string }> = [
      { id: 'all', label: bi('Semua', 'All') },
      { id: 'awaiting_payment', label: bi('Menunggu pembayaran', 'Awaiting Payment') },
      { id: 'processing', label: bi('Diproses', 'Processing') },
      { id: 'shipped', label: bi('Dikirim', 'Shipped') },
      { id: 'completed', label: bi('Selesai', 'Completed') },
      { id: 'cancelled', label: bi('Dibatalkan', 'Cancelled') },
    ];

    return (
      <div className="space-y-4" data-testid="affiliate-vo-orders">
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#171A18]">
                {bi('Pesanan Referral Saya', 'My Referral Orders')}
              </h2>
              <p className="text-xs text-[#68716B]">
                {bi(
                  'Pantau status pesanan produk fisik melalui tautan Anda (privasi data pelanggan dijaga otomatis).',
                  'Track physical product orders referred by your links (buyer personal data stays protected).'
                )}
              </p>
            </div>
            <div className="text-xs font-semibold text-[#174B3D] tabular-nums">
              {bi(`Total ${data.orders.length} pesanan`, `${data.orders.length} total orders`)}
            </div>
          </div>

          <div
            role="tablist"
            aria-label={bi('Filter status pesanan referral', 'Filter referral order status')}
            className="flex gap-1.5 overflow-x-auto pb-1"
          >
            {filterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={orderFilter === tab.id}
                onClick={() => setOrderFilter(tab.id)}
                className={`min-h-[38px] shrink-0 rounded-[10px] px-3 text-xs font-semibold transition-colors cursor-pointer ${
                  orderFilter === tab.id
                    ? 'bg-[#174B3D] text-[#FFFFFF]'
                    : 'border border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B] hover:text-[#171A18]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </section>

        {filteredOrders.length === 0 ? (
          <EmptyState
            title={bi('Belum ada pesanan pada filter ini', 'No referral orders match this filter')}
            description={bi(
              'Ketika pelanggan berbelanja melalui link affiliate Anda, ringkasan nomor pesanan, produk, dan status komisi tampil di sini.',
              'When buyers complete orders via your affiliate link, order and commission status appear here.'
            )}
          />
        ) : (
          <div className="space-y-3">
            {/* Mobile-Friendly Cards */}
            <div className="grid gap-3 md:hidden">
              {filteredOrders.map((ord) => {
                const os = getOrderStatusLabel(ord.orderStatus, language);
                const cs = getCommissionStatusBadge(ord.commissionStatus, language);
                return (
                  <article
                    key={ord.id}
                    className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-mono text-xs font-bold text-[#171A18]">
                            {ord.orderNumber}
                          </p>
                          <StatusBadge
                            tone={ord.customerType === 'guest' ? 'info' : 'neutral'}
                            label={
                              ord.customerType === 'guest'
                                ? bi('Tamu', 'Guest')
                                : bi('Member', 'Member')
                            }
                          />
                        </div>
                        <p className="text-[11px] text-[#68716B] mt-0.5">
                          {formatShortDate(ord.createdAt, language)} · {ord.cityLabel}
                        </p>
                      </div>
                      <StatusBadge tone={os.tone} label={os.label} />
                    </div>

                    <div className="rounded-[12px] bg-[#F8FAF8] border border-[#E7EBE8] px-3 py-2 text-xs">
                      <p className="font-semibold text-[#171A18]">
                        {ord.productsSummary && ord.productsSummary !== '-'
                          ? ord.productsSummary
                          : bi('Produk DGOINKS Resmi', 'Official DGOINKS Product')}
                      </p>
                      <p className="mt-0.5 text-[#68716B] tabular-nums">
                        {bi('Jumlah produk:', 'Quantity:')}{' '}
                        <span className="font-semibold text-[#171A18]">
                          {ord.totalQuantity ?? ord.itemsCount ?? 1} pcs
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#E7EBE8] text-xs">
                      <div>
                        <p className="text-[11px] text-[#68716B]">
                          {bi('Nilai Transaksi', 'Order Value')}
                        </p>
                        <p className="font-display text-sm font-bold tabular-nums text-[#171A18]">
                          {formatRp(ord.totalAmount)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] text-[#68716B] mb-0.5">
                          {bi('Status Komisi', 'Commission')}
                        </p>
                        <StatusBadge tone={cs.tone} label={cs.label} />
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF]">
              <table className="min-w-full divide-y divide-[#E7EBE8] text-left text-xs">
                <thead className="bg-[#F8FAF8] text-[#68716B]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">{bi('Nomor Pesanan', 'Order No.')}</th>
                    <th className="px-4 py-3 font-semibold">{bi('Tanggal', 'Date')}</th>
                    <th className="px-4 py-3 font-semibold">{bi('Produk', 'Product')}</th>
                    <th className="px-4 py-3 font-semibold">{bi('Jumlah Produk', 'Qty')}</th>
                    <th className="px-4 py-3 font-semibold">{bi('Nilai Transaksi', 'Order Value')}</th>
                    <th className="px-4 py-3 font-semibold">{bi('Status Pesanan', 'Order Status')}</th>
                    <th className="px-4 py-3 font-semibold">{bi('Status Komisi', 'Commission')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7EBE8]">
                  {filteredOrders.map((ord) => {
                    const os = getOrderStatusLabel(ord.orderStatus, language);
                    const cs = getCommissionStatusBadge(ord.commissionStatus, language);
                    return (
                      <tr key={ord.id} className="hover:bg-[#F8FAF8]">
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold text-[#171A18]">
                              {ord.orderNumber}
                            </span>
                            <StatusBadge
                              tone={ord.customerType === 'guest' ? 'info' : 'neutral'}
                              label={
                                ord.customerType === 'guest'
                                  ? bi('Tamu', 'Guest')
                                  : bi('Member', 'Member')
                              }
                            />
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[#68716B] whitespace-nowrap">
                          {formatShortDate(ord.createdAt, language)}
                        </td>
                        <td className="px-4 py-3 text-[#171A18] max-w-[220px] truncate">
                          {ord.productsSummary && ord.productsSummary !== '-'
                            ? ord.productsSummary
                            : bi('Produk DGOINKS', 'DGOINKS Product')}
                        </td>
                        <td className="px-4 py-3 tabular-nums font-medium text-[#171A18]">
                          {ord.totalQuantity ?? ord.itemsCount ?? 1}
                        </td>
                        <td className="px-4 py-3 font-display font-bold tabular-nums text-[#171A18] whitespace-nowrap">
                          {formatRp(ord.totalAmount)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <StatusBadge tone={os.tone} label={os.label} />
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <StatusBadge tone={cs.tone} label={cs.label} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Mode: Komisi Saya (Mobile Banking Financial Clarity)
  return (
    <div className="space-y-4" data-testid="affiliate-vo-commission">
      {/* 4 Financial Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4">
          <p className="text-[11px] font-medium text-[#68716B]">
            {bi('Total Komisi Tercatat', 'Total Recorded Commission')}
          </p>
          <p className="mt-1.5 font-display text-lg sm:text-xl font-bold tabular-nums text-[#171A18]">
            {formatRp(Math.max(data.profile.totalCommissionEarned, commSummary.totalRecorded))}
          </p>
          <p className="mt-0.5 text-[11px] text-[#68716B]">
            {bi('Dari pesanan produk lunas', 'From paid product orders')}
          </p>
        </div>

        <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4">
          <p className="text-[11px] font-medium text-[#68716B]">
            {bi('Menunggu Penyelesaian', 'Pending Settlement')}
          </p>
          <p className="mt-1.5 font-display text-lg sm:text-xl font-bold tabular-nums text-[#F0AD55]">
            {formatRp(data.profile.pendingCommissionBalance ?? commSummary.pendingAmount)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#68716B]">
            {bi('Belum dapat ditarik', 'Not withdrawable yet')}
          </p>
        </div>

        <div className="rounded-[16px] border border-[#CBE7BA] bg-[#EAF6E5] p-4">
          <p className="text-[11px] font-medium text-[#174B3D]">
            {bi('Komisi Telah Disetujui', 'Approved Commission')}
          </p>
          <p className="mt-1.5 font-display text-lg sm:text-xl font-bold tabular-nums text-[#174B3D]">
            {formatRp(data.profile.availableForPayout ?? commSummary.availableForPayout)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#174B3D]">
            {bi('Siap diajukan pencairan', 'Available for payout')}
          </p>
        </div>

        <div className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4">
          <p className="text-[11px] font-medium text-[#68716B]">
            {bi('Sudah Dibayarkan', 'Total Paid Out')}
          </p>
          <p className="mt-1.5 font-display text-lg sm:text-xl font-bold tabular-nums text-[#5B8DEF]">
            {formatRp(
              Math.max(
                data.profile.paidCommissionBalance ?? data.profile.totalPaidOut,
                commSummary.paidAmount
              )
            )}
          </p>
          <p className="mt-0.5 text-[11px] text-[#68716B]">
            {bi('Telah ditransfer ke rekening', 'Transferred to your account')}
          </p>
        </div>
      </div>

      {/* Official Affiliate Commission Policy Notice */}
      <section className="rounded-[18px] border border-[#CBE7BA] bg-[#EAF6E5] p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#174B3D]">
            <Coins className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
            <span>
              {bi(
                'Kebijakan Komisi Resmi Affiliate Reseller DGOINKS',
                'Official DGOINKS Affiliate Commission Policy'
              )}
            </span>
          </div>
          <span className="rounded-[8px] bg-[#174B3D] px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-[#8FD85B]">
            {`${((data.defaultCommissionRateBps ?? 500) / 100).toFixed(2).replace(/\.00$/, '')}% Net Eligible Sales`}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-[#174B3D]">
          {bi(
            'Rumus: Net Eligible Product Sales × Tarif Komisi (standar 5%). Nilai bersih produk dihitung setelah diskon dan secara otomatis mengecualikan ongkos kirim, pajak, biaya layanan/transaksi, produk non-eligible, pesanan dibatalkan/refund, pembelian akun sendiri, serta biaya pendaftaran Rp50.000.',
            'Formula: Net Eligible Product Sales × Commission Rate (5% default). Net product value deducts company discounts and strictly excludes shipping, taxes, service/transaction fees, ineligible products, cancelled/refunded orders, self-purchases, and the Rp50,000 registration fee.'
          )}
        </p>
      </section>

      {/* Transparent Commission Status Explanation */}
      <section className="rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-bold text-[#171A18]">
          <Info className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
          <span>{bi('Penjelasan Status Komisi Resmi', 'Official Commission Status Guide')}</span>
        </div>
        <div className="grid gap-2 text-[11px] sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-[10px] bg-[#FEF7EC] border border-[#F0AD55]/30 p-2.5">
            <span className="font-bold text-[#8F5810]">Pending</span>
            <p className="mt-0.5 text-[#68716B]">
              {bi('Pesanan sedang diproses/masa retur. Belum dapat dicairkan.', 'Order still settling. Not withdrawable.')}
            </p>
          </div>
          <div className="rounded-[10px] bg-[#EEF4FF] border border-[#5B8DEF]/30 p-2.5">
            <span className="font-bold text-[#2D5AB8]">Approved</span>
            <p className="mt-0.5 text-[#68716B]">
              {bi('Terverifikasi lunas dan siap diajukan pencairan.', 'Verified & eligible for payout.')}
            </p>
          </div>
          <div className="rounded-[10px] bg-[#EAF6E5] border border-[#CBE7BA] p-2.5">
            <span className="font-bold text-[#174B3D]">Paid</span>
            <p className="mt-0.5 text-[#68716B]">
              {bi('Sudah dibayarkan ke rekening terdaftar.', 'Paid out to your bank account.')}
            </p>
          </div>
          <div className="rounded-[10px] bg-[#FCEEEF] border border-[#E56D7C]/30 p-2.5">
            <span className="font-bold text-[#9F303F]">Reversed</span>
            <p className="mt-0.5 text-[#68716B]">
              {bi('Disesuaikan karena retur/refund pesanan.', 'Adjusted due to refund or return.')}
            </p>
          </div>
          <div className="rounded-[10px] bg-[#F1F3F2] border border-[#E7EBE8] p-2.5">
            <span className="font-bold text-[#68716B]">Cancelled</span>
            <p className="mt-0.5 text-[#68716B]">
              {bi('Pesanan dibatalkan sebelum dibayar.', 'Order cancelled prior to payment.')}
            </p>
          </div>
        </div>
      </section>

      {/* Payout Request Form + History Grid */}
      <div className="grid gap-4 lg:grid-cols-12">
        <section className="lg:col-span-5 rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-[#171A18]">
                {bi('Ajukan Pencairan Komisi', 'Request Commission Payout')}
              </h2>
              <p className="text-xs text-[#68716B]">
                {bi(
                  `Saldo Approved tersedia: ${formatRp(commSummary.availableForPayout)} (Min. Rp 10.000)`,
                  `Approved balance: ${formatRp(commSummary.availableForPayout)} (Min. Rp 10,000)`
                )}
              </p>
            </div>
            <CreditCard className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
          </div>

          <form onSubmit={handleRequestPayout} className="space-y-3">
            <TextField
              id="aff-payout-amount"
              type="number"
              min={10000}
              label={bi('Nominal Pencairan (Rp)', 'Payout Amount (IDR)')}
              value={payoutAmount}
              onChange={(e) => setPayoutAmount(e.target.value)}
            />
            <TextField
              id="aff-bank-name"
              label={bi('Nama Bank / E-Wallet', 'Bank / E-Wallet Name')}
              placeholder="BCA / Mandiri / BRI / BSI"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
            />
            <TextField
              id="aff-bank-acc"
              label={bi('Nomor Rekening', 'Account Number')}
              placeholder="1234567890"
              value={bankAccountNumber}
              onChange={(e) => setBankAccountNumber(e.target.value)}
            />
            <TextField
              id="aff-bank-holder"
              label={bi('Nama Pemilik Rekening', 'Account Holder Name')}
              value={bankAccountHolder}
              onChange={(e) => setBankAccountHolder(e.target.value)}
            />
            <TextField
              id="aff-payout-notes"
              label={bi('Catatan (Opsional)', 'Notes (Optional)')}
              value={payoutNotes}
              onChange={(e) => setPayoutNotes(e.target.value)}
            />

            {payoutFeedback ? (
              <div
                role={payoutFeedback.type === 'error' ? 'alert' : 'status'}
                className={`rounded-[12px] border px-3.5 py-2.5 text-xs ${
                  payoutFeedback.type === 'success'
                    ? 'border-[#CBE7BA] bg-[#EAF6E5] text-[#174B3D]'
                    : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                }`}
              >
                {payoutFeedback.text}
              </div>
            ) : null}

            <Button
              type="submit"
              variant="primary"
              fullWidth
              disabled={submittingPayout || commSummary.availableForPayout < 10000}
            >
              <Coins className="h-4 w-4" aria-hidden="true" />
              <span>
                {submittingPayout
                  ? bi('Mengirim...', 'Submitting...')
                  : bi('Kirim Permintaan Pencairan', 'Submit Payout Request')}
              </span>
            </Button>
          </form>
        </section>

        <div className="lg:col-span-7 space-y-4">
          {/* Payout History */}
          <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-[#171A18]">
              {bi('Riwayat Pembayaran', 'Payout History')}
            </h2>
            {data.payouts.length === 0 ? (
              <EmptyState
                title={bi('Belum ada riwayat pencairan', 'No payout history yet')}
                description={bi(
                  'Pengajuan pencairan dari saldo Approved Anda akan tercatat lengkap di sini.',
                  'Submitted payout requests and transfers will appear here.'
                )}
              />
            ) : (
              <div className="space-y-2.5">
                {data.payouts.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3.5 py-3 text-xs"
                  >
                    <div>
                      <p className="font-mono font-bold text-[#171A18]">{p.payoutNumber}</p>
                      <p className="text-[#68716B]">
                        {p.bankName} · {p.bankAccountNumber} ({p.bankAccountHolder}) ·{' '}
                        {formatShortDate(p.createdAt, language)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="font-display text-sm font-bold tabular-nums text-[#174B3D]">
                        {formatRp(p.requestedAmount)}
                      </span>
                      <StatusBadge
                        tone={
                          p.status === 'paid'
                            ? 'success'
                            : p.status === 'approved'
                              ? 'info'
                              : p.status === 'rejected'
                                ? 'error'
                                : 'warning'
                        }
                        label={p.status.toUpperCase()}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Ledger Commissions */}
          <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#171A18]">
                {bi('Rincian Komisi per Pesanan', 'Commission Breakdown')}
              </h2>
              <Receipt className="h-4 w-4 text-[#68716B]" aria-hidden="true" />
            </div>
            {data.commissions.length === 0 ? (
              <p className="text-xs text-[#68716B]">
                {bi(
                  'Belum ada catatan komisi. Komisi Level-1 dicatat otomatis untuk pesanan produk fisik yang lunas.',
                  'No commission records yet. Level-1 commission records automatically on paid product orders.'
                )}
              </p>
            ) : (
              <div className="divide-y divide-[#E7EBE8] rounded-[12px] border border-[#E7EBE8]">
                {data.commissions.map((c) => {
                  const cs = getCommissionStatusBadge(c.canonicalStatus || c.status, language, Boolean(c.paidAt));
                  const rateLabel = c.rateBpsApplied
                    ? `${(c.rateBpsApplied / 100).toFixed(2).replace(/\.00$/, '')}%`
                    : `${((data.defaultCommissionRateBps ?? 500) / 100).toFixed(2).replace(/\.00$/, '')}%`;
                  let itemLines: Array<{
                    productName?: string;
                    eligible?: boolean;
                    netSalesAmount?: number;
                    appliedRateBps?: number;
                    commissionAmount?: number;
                    ineligibleReason?: string | null;
                  }> = [];
                  if (c.breakdownJson) {
                    try {
                      const parsed = JSON.parse(c.breakdownJson) as { items?: typeof itemLines };
                      if (Array.isArray(parsed.items)) itemLines = parsed.items;
                    } catch {
                      itemLines = [];
                    }
                  }
                  return (
                    <div key={c.id} className="px-3.5 py-3 text-xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-mono font-semibold text-[#171A18]">
                              {c.commissionNumber} ·{' '}
                              <span className="text-[#174B3D]">{rateLabel}</span>
                            </p>
                            {c.customerType ? (
                              <StatusBadge
                                tone={c.customerType === 'guest' ? 'info' : 'neutral'}
                                label={
                                  c.customerType === 'guest'
                                    ? bi('Tamu', 'Guest')
                                    : bi('Member', 'Member')
                                }
                              />
                            ) : null}
                          </div>
                          <p className="text-[11px] text-[#68716B]">
                            {bi('Pesanan:', 'Order:')} {c.sourceOrderNumber} ·{' '}
                            {formatShortDate(c.calculatedAt, language)}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#68716B] tabular-nums">
                            {bi('Dasar Net Eligible:', 'Net Eligible Base:')}{' '}
                            <strong className="text-[#171A18]">
                              {formatRp(c.eligibleBaseAmount)}
                            </strong>
                            {(c.excludedAmount ?? 0) > 0
                              ? ` · ${bi('Dikecualikan (ongkir/biaya/non-eligible):', 'Excluded:')} ${formatRp(c.excludedAmount)}`
                              : ''}
                            {(c.refundedAmount ?? 0) > 0
                              ? ` · ${bi('Retur/Refund:', 'Refunded:')} ${formatRp(c.refundedAmount)}`
                              : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <span className="font-display text-sm font-bold tabular-nums text-[#174B3D]">
                            {formatRp(c.commissionAmount)}
                          </span>
                          <StatusBadge tone={cs.tone} label={cs.label} />
                        </div>
                      </div>
                      {itemLines.length > 0 ? (
                        <div className="rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2 space-y-1">
                          {itemLines.map((line, idx) => (
                            <div
                              key={`${c.id}-ln-${idx}`}
                              className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                            >
                              <span className="text-[#171A18] truncate max-w-[260px]">
                                {line.productName || bi('Item Produk', 'Product Item')}
                              </span>
                              {line.eligible ? (
                                <span className="tabular-nums text-[#174B3D] font-medium">
                                  {formatRp(line.netSalesAmount)} ×{' '}
                                  {((line.appliedRateBps ?? c.rateBpsApplied ?? 500) / 100)
                                    .toFixed(2)
                                    .replace(/\.00$/, '')}
                                  % = <strong>{formatRp(line.commissionAmount)}</strong>
                                </span>
                              ) : (
                                <span className="text-[#68716B]">
                                  {line.ineligibleReason || bi('Produk Non-Eligible (Rp0)', 'Not Eligible (Rp0)')}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
