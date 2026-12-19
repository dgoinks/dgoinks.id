import { ArrowRight, Coins, CreditCard, Info, Receipt, TrendingUp, Wallet } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  mapCommissionLifecycleStatus,
  mapCommissionStatusLabelId,
} from '../../../shared/commissionWallet';
import type { AuthenticatedUser } from '../../../shared/ecosystem';
import {
  filterReferralOrders,
  summarizeAffiliateCommissions,
  type AffiliateVoMenuKey,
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
  mode: 'referral_orders' | 'my_sales' | 'commission' | 'affiliate_wallet' | 'payout_history';
  user: AuthenticatedUser;
  data: AffiliateOverviewData;
  onRefresh: () => Promise<void>;
  onNavigateMenu?: (menu: AffiliateVoMenuKey) => void;
  onShowToast: (msg: string) => void;
}

type CommissionStatusFilter = 'all' | 'Pending' | 'Approved' | 'Paid' | 'Reversed' | 'Cancelled';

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
    return { label: lang === 'id' ? 'MENUNGGU' : 'Pending Order', tone: 'neutral' };
  }
  const canonical = mapCommissionLifecycleStatus(status, { isPaidOut });
  const labelId = mapCommissionStatusLabelId(status, { isPaidOut });
  if (canonical === 'Paid') return { label: lang === 'id' ? labelId : 'Paid', tone: 'success' };
  if (canonical === 'Approved') {
    return {
      label: lang === 'id' ? labelId : 'Approved',
      tone: labelId === 'DAPAT DICAIRKAN' ? 'success' : 'info',
    };
  }
  if (canonical === 'Reversed') return { label: lang === 'id' ? labelId : 'Reversed', tone: 'error' };
  if (canonical === 'Cancelled') return { label: lang === 'id' ? labelId : 'Cancelled', tone: 'error' };
  return {
    label: lang === 'id' ? labelId : 'Pending',
    tone: labelId === 'MEMENUHI SYARAT' ? 'info' : 'warning',
  };
}

export function AffiliateOrdersCommissionView({
  mode,
  user,
  data,
  onRefresh,
  onNavigateMenu,
  onShowToast,
}: AffiliateOrdersCommissionViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [orderFilter, setOrderFilter] = useState<ReferralOrderFilter>('all');
  const [commFilter, setCommFilter] = useState<CommissionStatusFilter>('all');

  const configuredMinPayout =
    data.settings?.minimumPayoutConfigured &&
    data.settings.minimumPayoutIdr &&
    data.settings.minimumPayoutIdr > 0
      ? data.settings.minimumPayoutIdr
      : 0;
  const effectiveMinInput = configuredMinPayout > 0 ? configuredMinPayout : 1;

  const [payoutAmount, setPayoutAmount] = useState(
    data.profile.availableForPayout > 0
      ? String(Math.floor(data.profile.availableForPayout))
      : configuredMinPayout > 0
        ? String(configuredMinPayout)
        : ''
  );
  const [bankName, setBankName] = useState(data.bankProfile?.bankName ?? '');
  const [bankAccountNumber, setBankAccountNumber] = useState(
    data.bankProfile?.bankAccountNumber ?? ''
  );
  const [bankAccountHolder, setBankAccountHolder] = useState(
    data.bankProfile?.bankAccountHolder || user.fullName
  );
  const [payoutNotes, setPayoutNotes] = useState('');
  const [submittingPayout, setSubmittingPayout] = useState(false);
  const [payoutFeedback, setPayoutFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (data.bankProfile?.bankName && !bankName) setBankName(data.bankProfile.bankName);
    if (data.bankProfile?.bankAccountNumber && !bankAccountNumber) {
      setBankAccountNumber(data.bankProfile.bankAccountNumber);
    }
    if (data.bankProfile?.bankAccountHolder && bankAccountHolder === user.fullName) {
      setBankAccountHolder(data.bankProfile.bankAccountHolder);
    }
  }, [data.bankProfile, user.fullName]);

  const filteredOrders = useMemo(
    () => filterReferralOrders(data.orders, orderFilter),
    [data.orders, orderFilter]
  );

  const salesRows = useMemo(() => {
    if (Array.isArray(data.sales)) return data.sales;
    return data.orders.filter(
      (o) =>
        o.paymentStatus === 'paid' &&
        !['cancelled', 'refunded'].includes(String(o.orderStatus).toLowerCase())
    );
  }, [data.sales, data.orders]);

  const commSummary = useMemo(
    () =>
      summarizeAffiliateCommissions(
        data.commissions,
        data.payouts,
        data.profile.availableForPayout
      ),
    [data.commissions, data.payouts, data.profile.availableForPayout]
  );

  const filteredCommissions = useMemo(() => {
    if (commFilter === 'all') return data.commissions;
    return data.commissions.filter(
      (c) => mapCommissionLifecycleStatus(c.canonicalStatus || c.status, { isPaidOut: Boolean(c.paidAt) }) === commFilter
    );
  }, [data.commissions, commFilter]);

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
                  'Seluruh pesanan Tamu maupun Member dari tautan affiliate Anda (data pribadi pembeli dilindungi otomatis).',
                  'All guest & member orders attributed to your links (buyer personal data stays protected).'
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
                            label={ord.customerType === 'guest' ? bi('Tamu', 'Guest') : bi('Member', 'Member')}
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
                        {bi('Jumlah:', 'Qty:')}{' '}
                        <span className="font-semibold text-[#171A18]">
                          {ord.totalQuantity ?? ord.itemsCount ?? 1} pcs
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#E7EBE8] text-xs">
                      <div>
                        <p className="text-[11px] text-[#68716B]">{bi('Nilai Transaksi', 'Order Value')}</p>
                        <p className="font-display text-sm font-bold tabular-nums text-[#171A18]">
                          {formatRp(ord.totalAmount)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] text-[#68716B] mb-0.5">{bi('Status Komisi', 'Commission')}</p>
                        <StatusBadge tone={cs.tone} label={cs.label} />
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="hidden md:block overflow-x-auto rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF]">
              <table className="min-w-full divide-y divide-[#E7EBE8] text-left text-xs">
                <thead className="bg-[#F8FAF8] text-[#68716B]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">{bi('Nomor Pesanan', 'Order No.')}</th>
                    <th className="px-4 py-3 font-semibold">{bi('Tanggal', 'Date')}</th>
                    <th className="px-4 py-3 font-semibold">{bi('Produk', 'Product')}</th>
                    <th className="px-4 py-3 font-semibold">{bi('Qty', 'Qty')}</th>
                    <th className="px-4 py-3 font-semibold">{bi('Nilai Transaksi', 'Order Value')}</th>
                    <th className="px-4 py-3 font-semibold">{bi('Status Pesanan', 'Order Status')}</th>
                    <th className="px-4 py-3 font-semibold">{bi('Komisi', 'Commission')}</th>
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
                              label={ord.customerType === 'guest' ? bi('Tamu', 'Guest') : bi('Member', 'Member')}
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

  if (mode === 'my_sales') {
    const totalSalesValue = salesRows.reduce(
      (s, o) => s + Number(o.subtotalAmount || o.totalAmount || 0),
      0
    );
    const totalEstimatedComm = salesRows.reduce(
      (s, o) => s + Number(o.commissionAmount || 0),
      0
    );

    return (
      <div className="space-y-4" data-testid="affiliate-vo-sales">
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#171A18]">
                {bi('Penjualan Saya (Lunas & Teratribusi)', 'My Sales (Paid Attributed Orders)')}
              </h2>
              <p className="text-xs text-[#68716B]">
                {bi(
                  'Daftar pesanan lunas & memenuhi syarat komisi tanpa pembatalan/refund.',
                  'Paid referral orders eligible for Level-1 commission calculation.'
                )}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 text-xs tabular-nums">
              <div className="rounded-[12px] bg-[#EAF6E5] border border-[#CBE7BA] px-3 py-2">
                <span className="text-[#174B3D]">{bi('Total Penjualan Bersih:', 'Total Net Sales:')}</span>{' '}
                <strong className="font-display text-sm text-[#174B3D]">
                  {formatRp(totalSalesValue)}
                </strong>
              </div>
              <div className="rounded-[12px] bg-[#F8FAF8] border border-[#E7EBE8] px-3 py-2">
                <span className="text-[#68716B]">{bi('Komisi Dihasilkan:', 'Commissions Earned:')}</span>{' '}
                <strong className="font-display text-sm text-[#171A18]">
                  {formatRp(totalEstimatedComm)}
                </strong>
              </div>
            </div>
          </div>
        </section>

        {salesRows.length === 0 ? (
          <EmptyState
            title={bi('Belum ada penjualan lunas teratribusi', 'No paid attributed sales yet')}
            description={bi(
              'Penjualan muncul di sini segera setelah pesanan melalui link affiliate Anda terverifikasi lunas.',
              'Sales appear here once orders referred by your link are marked Paid.'
            )}
          />
        ) : (
          <div className="space-y-2.5">
            {salesRows.map((sale) => {
              const cs = getCommissionStatusBadge(sale.commissionStatus, language);
              return (
                <div
                  key={sale.id}
                  className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
                      <span className="font-mono text-xs font-bold text-[#171A18]">
                        {sale.orderNumber}
                      </span>
                      <StatusBadge
                        tone={sale.customerType === 'guest' ? 'info' : 'neutral'}
                        label={sale.customerType === 'guest' ? bi('Tamu', 'Guest') : bi('Member', 'Member')}
                      />
                      <span className="text-[11px] text-[#68716B]">
                        {formatShortDate(sale.createdAt, language)}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm font-semibold text-[#171A18]">
                      {sale.productsSummary || bi('Produk DGOINKS Resmi', 'Official DGOINKS Product')} (
                      {sale.totalQuantity ?? sale.itemsCount ?? 1} pcs)
                    </p>
                    <p className="text-[11px] text-[#68716B] tabular-nums">
                      {bi('Dasar Nilai Bersih Komisi:', 'Commission Base:')}{' '}
                      <strong>{formatRp(sale.commissionBaseAmount ?? sale.subtotalAmount)}</strong>
                      {(sale.shippingCostAmount ?? 0) > 0
                        ? ` · ${bi('Ongkir (dikecualikan):', 'Shipping (excluded):')} ${formatRp(sale.shippingCostAmount)}`
                        : ''}
                    </p>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 border-t sm:border-t-0 border-[#E7EBE8] pt-2.5 sm:pt-0">
                    <div className="sm:text-right">
                      <p className="text-[11px] text-[#68716B]">{bi('Komisi 5%', '5% Commission')}</p>
                      <p className="font-display text-base font-bold tabular-nums text-[#174B3D]">
                        {formatRp(sale.commissionAmount ?? 0)}
                      </p>
                    </div>
                    <StatusBadge tone={cs.tone} label={cs.label} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  if (mode === 'payout_history') {
    return (
      <div className="space-y-4" data-testid="affiliate-vo-payout-history">
        <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-[#171A18]">
              {bi('Riwayat Pencairan Komisi', 'Commission Payout History')}
            </h2>
            <p className="text-xs text-[#68716B]">
              {bi(
                'Pantau status pencairan dana dari PT AINK JAYA SEJAHTERA ke rekening bank terdaftar Anda.',
                'Track commission payout disbursements from PT AINK JAYA SEJAHTERA.'
              )}
            </p>
          </div>
          {onNavigateMenu ? (
            <Button variant="primary" size="sm" onClick={() => onNavigateMenu('affiliate_wallet')}>
              <Wallet className="h-4 w-4" aria-hidden="true" />
              <span>{bi('Tarik Dana di Dompet', 'Withdraw in Wallet')}</span>
            </Button>
          ) : null}
        </section>

        {data.payouts.length === 0 ? (
          <EmptyState
            title={bi('Belum ada riwayat pencairan', 'No payout history yet')}
            description={bi(
              'Saat Anda mengajukan pencairan saldo Approved dari Dompet Affiliate, status pengajuan & transfer tercatat di sini.',
              'Submitted payout requests from your Affiliate Wallet will appear here.'
            )}
          />
        ) : (
          <div className="space-y-3">
            {data.payouts.map((p) => (
              <div
                key={p.id}
                className="rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between text-xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-[#171A18]">
                      {p.payoutNumber}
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
                  <p className="text-[#68716B]">
                    {p.bankName} · {p.bankAccountNumber} ({p.bankAccountHolder})
                  </p>
                  <p className="text-[11px] text-[#68716B]">
                    {bi('Diajukan:', 'Requested:')} {formatShortDate(p.createdAt, language)}
                    {p.paidAt
                      ? ` · ${bi('Dibayar:', 'Paid:')} ${formatShortDate(p.paidAt, language)}`
                      : ''}
                    {p.paymentReference ? ` · Ref: ${p.paymentReference}` : ''}
                  </p>
                </div>
                <div className="font-display text-lg font-bold tabular-nums text-[#174B3D]">
                  {formatRp(p.requestedAmount)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (mode === 'affiliate_wallet') {
    const wallet = data.wallet;
    const availableBalance = wallet?.availableBalance ?? commSummary.availableForPayout;
    const pendingBalance = wallet?.pendingBalance ?? commSummary.pendingAmount;
    const reservedBalance = wallet?.reservedBalance ?? (data.profile.activeReservedPayouts ?? 0);
    const totalCredited = wallet?.totalCredited ?? data.profile.totalCommissionEarned;
    const ledgerEntries = wallet?.ledgerEntries ?? [];

    return (
      <div className="space-y-4" data-testid="affiliate-vo-wallet">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-[18px] border border-[#CBE7BA] bg-[#EAF6E5] p-4">
            <p className="text-[11px] font-semibold text-[#174B3D]">{bi('Saldo Siap Cair', 'Available Balance')}</p>
            <p className="mt-2 font-display text-xl font-bold tabular-nums text-[#174B3D]">
              {formatRp(availableBalance)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#174B3D]/80">{bi('Komisi Approved tersedia', 'Withdrawable')}</p>
          </div>
          <div className="rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4">
            <p className="text-[11px] text-[#68716B]">{bi('Saldo Tertunda', 'Pending Balance')}</p>
            <p className="mt-2 font-display text-xl font-bold tabular-nums text-[#D97706]">
              {formatRp(pendingBalance)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#68716B]">{bi('Menunggu pesanan selesai', 'Pending order completion')}</p>
          </div>
          <div className="rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4">
            <p className="text-[11px] text-[#68716B]">{bi('Proses Pencairan', 'Reserved Payouts')}</p>
            <p className="mt-2 font-display text-xl font-bold tabular-nums text-[#2563EB]">
              {formatRp(reservedBalance)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#68716B]">{bi('Menunggu transfer admin', 'Awaiting transfer')}</p>
          </div>
          <div className="rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4">
            <p className="text-[11px] text-[#68716B]">{bi('Total Kredit Masuk', 'Total Credited')}</p>
            <p className="mt-2 font-display text-xl font-bold tabular-nums text-[#171A18]">
              {formatRp(totalCredited)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#68716B]">{bi('Akumulasi buku besar', 'Cumulative ledger')}</p>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-12">
          <section className="lg:col-span-5 rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-[#171A18]">
                  {bi('Ajukan Pencairan Dompet', 'Request Wallet Withdrawal')}
                </h2>
                <p className="text-xs text-[#68716B]">
                  {configuredMinPayout > 0
                    ? bi(
                        `Tersedia: ${formatRp(availableBalance)} (Min. ${formatRp(configuredMinPayout)})`,
                        `Available: ${formatRp(availableBalance)} (Min. ${formatRp(configuredMinPayout)})`
                      )
                    : bi(
                        `Tersedia: ${formatRp(availableBalance)} (Batas minimum pencairan belum ditetapkan Admin)`,
                        `Available: ${formatRp(availableBalance)} (Minimum payout not yet set by Admin)`
                      )}
                </p>
              </div>
              <CreditCard className="h-5 w-5 text-[#174B3D]" aria-hidden="true" />
            </div>

            {data.bankProfile?.verificationStatus ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2 text-xs">
                <span className="font-semibold text-[#68716B]">
                  {bi('Status Verifikasi Rekening', 'Bank Verification Status')}
                </span>
                <StatusBadge
                  tone={
                    data.bankProfile.verificationStatus === 'VERIFIED'
                      ? 'success'
                      : data.bankProfile.verificationStatus === 'REJECTED'
                        ? 'error'
                        : data.bankProfile.verificationStatus === 'PENDING'
                          ? 'warning'
                          : 'neutral'
                  }
                  label={
                    data.bankProfile.verificationStatus === 'VERIFIED'
                      ? bi('TERVERIFIKASI', 'VERIFIED')
                      : data.bankProfile.verificationStatus === 'REJECTED'
                        ? bi('DITOLAK', 'REJECTED')
                        : data.bankProfile.verificationStatus === 'PENDING'
                          ? bi('MENUNGGU VERIFIKASI', 'PENDING REVIEW')
                          : bi('BELUM DIATUR', 'UNSET')
                  }
                />
                {data.bankProfile.verificationNote ? (
                  <p className="w-full text-[11px] text-[#68716B]">{data.bankProfile.verificationNote}</p>
                ) : null}
              </div>
            ) : null}

            <form onSubmit={handleRequestPayout} className="space-y-3">
              <TextField
                id="aff-payout-amount"
                type="number"
                min={effectiveMinInput}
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
                disabled={
                  submittingPayout ||
                  availableBalance <= 0 ||
                  (configuredMinPayout > 0 && availableBalance < configuredMinPayout)
                }
              >
                <Coins className="h-4 w-4" aria-hidden="true" />
                <span>
                  {submittingPayout
                    ? bi('Mengirim...', 'Submitting...')
                    : bi('Ajukan Pencairan Komisi', 'Submit Payout Request')}
                </span>
              </Button>
            </form>
          </section>

          <section className="lg:col-span-7 rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#171A18]">
                {bi('Mutasi Buku Besar Dompet (Ledger)', 'Wallet Ledger Entries')}
              </h2>
              {onNavigateMenu ? (
                <button
                  type="button"
                  onClick={() => onNavigateMenu('payout_history')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#174B3D] hover:underline cursor-pointer"
                >
                  <span>{bi('Riwayat Pencairan', 'Payout History')}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            {ledgerEntries.length === 0 ? (
              <EmptyState
                title={bi('Belum ada mutasi buku besar dompet', 'No wallet ledger entries yet')}
                description={bi(
                  'Kredit komisi yang telah disetujui (Approved) dan mutasi pencairan dana dicatat secara kronologis di sini.',
                  'Approved commission credits and payout debits are logged chronologically here.'
                )}
              />
            ) : (
              <div className="divide-y divide-[#E7EBE8] rounded-[14px] border border-[#E7EBE8]">
                {ledgerEntries.map((entry) => {
                  const typeLabel = String(entry.entryType || entry.transactionType || 'MUTASI').toUpperCase();
                  const isDebit = String(entry.direction || '').toLowerCase() === 'debit' || entry.amount < 0;
                  const displayAmount = isDebit ? -Math.abs(Number(entry.amount || 0)) : Math.abs(Number(entry.amount || 0));
                  const displayBalance = Number(entry.balanceAfter ?? entry.balanceAfterAvailable ?? 0);
                  return (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#171A18]">
                          {entry.description || typeLabel}
                        </p>
                        <p className="text-[11px] text-[#68716B]">
                          {typeLabel} · {formatShortDate(entry.createdAt, language)}
                        </p>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <p
                          className={`font-display text-sm font-bold ${
                            displayAmount >= 0 ? 'text-[#174B3D]' : 'text-[#9F303F]'
                          }`}
                        >
                          {displayAmount >= 0 ? '+' : ''}
                          {formatRp(displayAmount)}
                        </p>
                        <p className="text-[10px] text-[#68716B]">
                          {bi('Saldo:', 'Bal:')} {formatRp(displayBalance)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    );
  }

  // Mode: Komisi Saya
  return (
    <div className="space-y-4" data-testid="affiliate-vo-commission">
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
            {bi('Tertunda (Pending)', 'Pending Commission')}
          </p>
          <p className="mt-1.5 font-display text-lg sm:text-xl font-bold tabular-nums text-[#D97706]">
            {formatRp(data.profile.pendingCommissionBalance ?? commSummary.pendingAmount)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#68716B]">
            {bi('Belum dapat ditarik', 'Not withdrawable yet')}
          </p>
        </div>

        <div className="rounded-[16px] border border-[#CBE7BA] bg-[#EAF6E5] p-4">
          <p className="text-[11px] font-medium text-[#174B3D]">
            {bi('Disetujui (Approved)', 'Approved Commission')}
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
            {bi('Sudah Dibayarkan (Paid)', 'Total Paid Out')}
          </p>
          <p className="mt-1.5 font-display text-lg sm:text-xl font-bold tabular-nums text-[#2563EB]">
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

      <section className="rounded-[18px] border border-[#CBE7BA] bg-[#EAF6E5] p-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#174B3D]">
            <Coins className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
            <span>
              {bi(
                'Kebijakan Komisi Resmi PT AINK JAYA SEJAHTERA',
                'Official PT AINK JAYA SEJAHTERA Affiliate Commission Policy'
              )}
            </span>
          </div>
          {onNavigateMenu ? (
            <button
              type="button"
              onClick={() => onNavigateMenu('affiliate_wallet')}
              className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#174B3D] px-3 py-1 text-[11px] font-bold text-[#8FD85B] cursor-pointer"
            >
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{bi('Tarik di Dompet Affiliate', 'Withdraw in Wallet')}</span>
            </button>
          ) : null}
        </div>
        <p className="text-xs leading-relaxed text-[#174B3D]">
          {bi(
            'Rumus: 5% × Nilai penjualan bersih produk memenuhi syarat. Komisi dibayarkan oleh perusahaan pusat PT AINK JAYA SEJAHTERA dan tidak memotong margin DGOINKS HUB. Tidak ada MLM/downline maupun komisi dari biaya pendaftaran Rp50.000.',
            'Formula: 5% × Net Eligible Product Sales, funded centrally by PT AINK JAYA SEJAHTERA without reducing DGOINKS HUB margin.'
          )}
        </p>
      </section>

      <section className="rounded-[18px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-bold text-[#171A18]">
          <Info className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
          <span>{bi('Penjelasan Status Komisi Resmi', 'Official Commission Status Guide')}</span>
        </div>
        <div className="grid gap-2 text-[11px] sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-[10px] bg-[#FEF7EC] border border-[#F0AD55]/30 p-2.5">
            <span className="font-bold text-[#8F5810]">MENUNGGU</span>
            <p className="mt-0.5 text-[#68716B]">
              {bi('Pesanan sedang diproses / masa retur. Belum dapat dicairkan.', 'Order still settling. Not withdrawable.')}
            </p>
          </div>
          <div className="rounded-[10px] bg-[#EEF4FF] border border-[#5B8DEF]/30 p-2.5">
            <span className="font-bold text-[#2D5AB8]">MEMENUHI SYARAT & DISETUJUI</span>
            <p className="mt-0.5 text-[#68716B]">
              {bi('Pembayaran terverifikasi & disetujui Admin/Keuangan.', 'Verified & approved for payout.')}
            </p>
          </div>
          <div className="rounded-[10px] bg-[#EAF6E5] border border-[#CBE7BA] p-2.5">
            <span className="font-bold text-[#174B3D]">DAPAT DICAIRKAN & DIBAYAR</span>
            <p className="mt-0.5 text-[#68716B]">
              {bi('Sudah masuk saldo dompet atau telah ditransfer ke rekening.', 'Available in wallet or paid out.')}
            </p>
          </div>
          <div className="rounded-[10px] bg-[#FCEEEF] border border-[#E56D7C]/30 p-2.5">
            <span className="font-bold text-[#9F303F]">DIBATALKAN / DIKEMBALIKAN</span>
            <p className="mt-0.5 text-[#68716B]">
              {bi('Pesanan batal atau disesuaikan karena retur/refund.', 'Cancelled or reversed on refund.')}
            </p>
          </div>
        </div>
      </section>

      <section className="rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 sm:p-5 space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-[#174B3D]" aria-hidden="true" />
            <h2 className="font-display text-base font-bold text-[#171A18]">
              {bi('Rincian Komisi per Pesanan', 'Commission Breakdown')}
            </h2>
          </div>
          <div className="flex flex-wrap gap-1.5" role="tablist">
            {(
              [
                { id: 'all', label: bi('Semua', 'All') },
                { id: 'Pending', label: bi('MENUNGGU', 'Pending') },
                { id: 'Approved', label: bi('DISETUJUI / SIAP CAIR', 'Approved') },
                { id: 'Paid', label: bi('DIBAYAR', 'Paid') },
                { id: 'Reversed', label: bi('DIKEMBALIKAN', 'Reversed') },
                { id: 'Cancelled', label: bi('DIBATALKAN', 'Cancelled') },
              ] as const
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                role="tab"
                aria-selected={commFilter === st.id}
                onClick={() => setCommFilter(st.id)}
                className={`min-h-[34px] rounded-[8px] px-2.5 text-xs font-semibold cursor-pointer ${
                  commFilter === st.id
                    ? 'bg-[#174B3D] text-[#FFFFFF]'
                    : 'border border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        {filteredCommissions.length === 0 ? (
          <p className="text-xs text-[#68716B]">
            {bi(
              'Belum ada catatan komisi untuk status ini.',
              'No commission records match this filter.'
            )}
          </p>
        ) : (
          <div className="divide-y divide-[#E7EBE8] rounded-[12px] border border-[#E7EBE8]">
            {filteredCommissions.map((c) => {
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
                          {c.commissionNumber} · <span className="text-[#174B3D]">{rateLabel}</span>
                        </p>
                        {c.customerType ? (
                          <StatusBadge
                            tone={c.customerType === 'guest' ? 'info' : 'neutral'}
                            label={c.customerType === 'guest' ? bi('Tamu', 'Guest') : bi('Member', 'Member')}
                          />
                        ) : null}
                      </div>
                      <p className="text-[11px] text-[#68716B]">
                        {bi('Pesanan:', 'Order:')} {c.sourceOrderNumber} ·{' '}
                        {formatShortDate(c.calculatedAt, language)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#68716B] tabular-nums">
                        {bi('Dasar Net Eligible:', 'Net Eligible Base:')}{' '}
                        <strong className="text-[#171A18]">{formatRp(c.eligibleBaseAmount)}</strong>
                        {(c.excludedAmount ?? 0) > 0
                          ? ` · ${bi('Dikecualikan:', 'Excluded:')} ${formatRp(c.excludedAmount)}`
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
  );
}
