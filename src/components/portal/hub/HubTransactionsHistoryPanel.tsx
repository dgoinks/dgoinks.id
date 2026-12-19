import {
  CheckCircle2,
  Eye,
  Printer,
  RotateCcw,
  Search,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatCurrencyAmount } from '../../../shared/ecosystem';
import {
  formatPosPaymentMethodLabel,
  formatPosPaymentStatusLabel,
  type PosPaymentStatusCanonical,
  type PosReceiptSnapshot,
} from '../../../shared/posKasir';
import { apiFetch } from '../../../utils/sessionClient';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { StatusBadge } from '../../ui/StatusBadge';
import { HubPosReceiptModal } from './HubPosReceiptModal';
import { HubResponsiveSheet } from './HubUiPrimitives';

function getStatusBadgeProps(canonical?: string | null, rawStatus?: string | null): {
  tone: 'success' | 'warning' | 'error' | 'info' | 'neutral';
  label: string;
} {
  const key = (canonical || rawStatus || '').toUpperCase();
  if (key === 'BERHASIL' || key === 'PAID' || key === 'COMPLETED') {
    return { tone: 'success', label: formatPosPaymentStatusLabel('BERHASIL') };
  }
  if (key === 'MENUNGGU_VERIFIKASI' || key === 'PENDING_VERIFICATION') {
    return { tone: 'info', label: formatPosPaymentStatusLabel('MENUNGGU_VERIFIKASI') };
  }
  if (key === 'MENUNGGU_PEMBAYARAN' || key === 'PENDING' || key === 'PENDING_PAYMENT') {
    return { tone: 'warning', label: formatPosPaymentStatusLabel('MENUNGGU_PEMBAYARAN') };
  }
  if (key === 'DIKEMBALIKAN_SEBAGIAN' || key === 'PARTIALLY_REFUNDED') {
    return { tone: 'info', label: formatPosPaymentStatusLabel('DIKEMBALIKAN_SEBAGIAN') };
  }
  if (key === 'DIKEMBALIKAN_PENUH' || key === 'REFUNDED') {
    return { tone: 'neutral', label: formatPosPaymentStatusLabel('DIKEMBALIKAN_PENUH') };
  }
  if (key === 'GAGAL' || key === 'FAILED' || key === 'DIBATALKAN' || key === 'CANCELLED') {
    return {
      tone: 'error',
      label: formatPosPaymentStatusLabel(
        key.includes('BATAL') || key === 'CANCELLED' ? 'DIBATALKAN' : 'GAGAL'
      ),
    };
  }
  return { tone: 'neutral', label: rawStatus || '-' };
}

export function HubTransactionsHistoryPanel({
  onRefreshDashboard,
}: {
  onRefreshDashboard?: () => Promise<void>;
}) {
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [datePreset, setDatePreset] = useState<'all' | 'today'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState('all');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('all');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Receipt Modal State
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiptTargetId, setReceiptTargetId] = useState<string | null>(null);
  const [receiptCopyMode, setReceiptCopyMode] = useState(false);

  // Detail / Verify / Cancel / Refund Sheets
  const [detailBundle, setDetailBundle] = useState<any | null>(null);
  const [verifyTarget, setVerifyTarget] = useState<any | null>(null);
  const [verifyRef, setVerifyRef] = useState('');
  const [verifyNotes, setVerifyNotes] = useState('');
  const [cancelTarget, setCancelTarget] = useState<any | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const [refundTarget, setRefundTarget] = useState<any | null>(null);
  const [refundItemsPlan, setRefundItemsPlan] = useState<
    Array<{ posItemId: string; productName: string; unitPrice: number; maxQty: number; returnQty: number }>
  >([]);
  const [refundMethod, setRefundMethod] = useState<'cash' | 'qris_manual' | 'bank_transfer'>('cash');
  const [refundReference, setRefundReference] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [restockItems, setRestockItems] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (datePreset === 'today') qs.set('datePreset', 'today');
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      if (search.trim()) qs.set('q', search.trim());
      if (paymentMethodFilter !== 'all') qs.set('paymentMethod', paymentMethodFilter);
      if (paymentStatusFilter !== 'all') qs.set('paymentStatus', paymentStatusFilter);

      const res = await apiFetch(`/api/hub/transactions?${qs.toString()}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      setItems(Array.isArray(json.items) ? json.items : []);
    } finally {
      setLoading(false);
    }
  }, [datePreset, startDate, endDate, search, paymentMethodFilter, paymentStatusFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadData(), 180);
    return () => window.clearTimeout(t);
  }, [loadData]);

  const openDetailModal = async (txId: string) => {
    setFeedback(null);
    const res = await apiFetch(`/api/hub/pos/transactions/${encodeURIComponent(txId)}`, {
      credentials: 'same-origin',
    });
    const json = await res.json();
    if (!res.ok) {
      setFeedback({ type: 'error', message: json.message ?? 'Gagal memuat detail transaksi POS.' });
      return;
    }
    setDetailBundle(json);
  };

  const openRefundModal = async (row: any) => {
    setFeedback(null);
    const res = await apiFetch(`/api/hub/pos/transactions/${encodeURIComponent(row.id)}`, {
      credentials: 'same-origin',
    });
    const json = await res.json();
    if (!res.ok || !json.transaction) {
      setFeedback({ type: 'error', message: json.message ?? 'Gagal memuat item untuk retur/refund.' });
      return;
    }
    const txItems = Array.isArray(json.transaction.items) ? json.transaction.items : [];
    const plan = txItems
      .map((it: any) => {
        const rem = Math.max(0, Number(it.quantity ?? 0) - Number(it.refundedQuantity ?? 0));
        const unitNet = Math.max(
          0,
          Math.round((Number(it.lineTotalAmount ?? 0) - Number(it.promoDiscountShare ?? 0)) / Math.max(1, Number(it.quantity ?? 1)))
        );
        return {
          posItemId: it.id,
          productName: it.productNameSnapshot,
          unitPrice: unitNet,
          maxQty: rem,
          returnQty: rem,
        };
      })
      .filter((p: any) => p.maxQty > 0);
    setRefundItemsPlan(plan);
    setRefundTarget(json.transaction);
    setRefundMethod(row.paymentMethod === 'cash' ? 'cash' : row.paymentMethod === 'bank_transfer' ? 'bank_transfer' : 'qris_manual');
    setRefundReference('');
    setRefundReason('');
    setRestockItems(true);
  };

  const handleVerifyPending = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyTarget) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/hub/pos/transactions/${encodeURIComponent(verifyTarget.id)}/verify-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          decision: 'verify',
          paymentReference: verifyRef.trim() || undefined,
          notes: verifyNotes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', message: json.message ?? 'Gagal memverifikasi pembayaran.' });
        return;
      }
      setVerifyTarget(null);
      setVerifyRef('');
      setVerifyNotes('');
      setFeedback({ type: 'success', message: json.message });
      await Promise.all([loadData(), onRefreshDashboard?.()]);
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelUnpaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/hub/pos/transactions/${encodeURIComponent(cancelTarget.id)}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ reason: cancelReason.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', message: json.message ?? 'Gagal membatalkan transaksi.' });
        return;
      }
      setCancelTarget(null);
      setCancelReason('');
      setFeedback({ type: 'success', message: json.message });
      await Promise.all([loadData(), onRefreshDashboard?.()]);
    } finally {
      setActionBusy(false);
    }
  };

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    const selectedItems = refundItemsPlan
      .filter((p) => p.returnQty > 0)
      .map((p) => ({ posItemId: p.posItemId, quantity: p.returnQty }));
    if (selectedItems.length === 0) {
      setFeedback({ type: 'error', message: 'Pilih minimal 1 item untuk diretur/refund.' });
      return;
    }
    setActionBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/hub/pos/transactions/${encodeURIComponent(refundTarget.id)}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          items: selectedItems,
          restockReturnedItems: restockItems,
          refundMethod,
          refundReference: refundReference.trim() || undefined,
          reason: refundReason.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', message: json.message ?? 'Gagal memproses retur/refund.' });
        return;
      }
      setRefundTarget(null);
      setFeedback({ type: 'success', message: json.message });
      await Promise.all([loadData(), onRefreshDashboard?.()]);
    } finally {
      setActionBusy(false);
    }
  };

  const totalPaidSum = items
    .filter((i) => ['BERHASIL', 'DIKEMBALIKAN_SEBAGIAN', 'PAID', 'COMPLETED'].includes(String(i.canonicalPaymentStatus || i.status).toUpperCase()))
    .reduce((s, i) => s + Number(i.totalAmount ?? 0), 0);
  const totalRefundSum = items.reduce((s, i) => s + Number(i.refundedAmount ?? 0), 0);
  const pendingCount = items.filter((i) =>
    ['MENUNGGU_PEMBAYARAN', 'MENUNGGU_VERIFIKASI'].includes(String(i.canonicalPaymentStatus ?? ''))
  ).length;

  const calculatedRefundPreview = refundItemsPlan.reduce(
    (s, it) => s + it.unitPrice * it.returnQty,
    0
  );

  return (
    <div className="space-y-4">
      <Card padding="lg" className="border-[#E7EBE8]">
        <div className="flex flex-col gap-3 border-b border-[#E7EBE8] pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-bold text-[#171A18]">
                Riwayat Transaksi Terpadu & Struk POS Hub
              </h3>
              <p className="text-xs text-[#68716B]">
                Kelola cetak ulang struk (SALINAN), verifikasi pembayaran non-tunai, pembatalan, serta retur & refund.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setDatePreset('today')}
                className={`min-h-[36px] rounded-[10px] border px-3 font-semibold cursor-pointer ${
                  datePreset === 'today'
                    ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                    : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18]'
                }`}
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => {
                  setDatePreset('all');
                  setStartDate('');
                  setEndDate('');
                  setSearch('');
                  setPaymentMethodFilter('all');
                  setPaymentStatusFilter('all');
                }}
                className={`min-h-[36px] rounded-[10px] border px-3 font-semibold cursor-pointer ${
                  datePreset === 'all' && !startDate && !endDate
                    ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                    : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18]'
                }`}
              >
                Semua / Reset
              </button>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5 text-xs">
            <div className="relative lg:col-span-2">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari no. struk / order / pembeli / WA / ref..."
                className="min-h-[42px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] pl-9 pr-3"
              />
            </div>
            <select
              value={paymentMethodFilter}
              onChange={(e) => setPaymentMethodFilter(e.target.value)}
              aria-label="Filter metode pembayaran"
              className="min-h-[42px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
            >
              <option value="all">Semua Metode Bayar</option>
              <option value="cash">Tunai (Cash)</option>
              <option value="qris_manual">QRIS Hub</option>
              <option value="bank_transfer">Transfer Bank</option>
            </select>
            <select
              value={paymentStatusFilter}
              onChange={(e) => setPaymentStatusFilter(e.target.value)}
              aria-label="Filter status pembayaran"
              className="min-h-[42px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
            >
              <option value="all">Semua Status Bayar</option>
              <option value="MENUNGGU_PEMBAYARAN">Menunggu Pembayaran</option>
              <option value="MENUNGGU_VERIFIKASI">Menunggu Verifikasi</option>
              <option value="BERHASIL">Berhasil (Lunas)</option>
              <option value="DIKEMBALIKAN_SEBAGIAN">Dikembalikan Sebagian</option>
              <option value="DIKEMBALIKAN_PENUH">Dikembalikan Penuh</option>
              <option value="DIBATALKAN">Dibatalkan / Gagal</option>
            </select>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="date"
                value={startDate}
                aria-label="Dari tanggal"
                onChange={(e) => {
                  setDatePreset('all');
                  setStartDate(e.target.value);
                }}
                className="min-h-[42px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2"
              />
              <input
                type="date"
                value={endDate}
                aria-label="Sampai tanggal"
                onChange={(e) => {
                  setDatePreset('all');
                  setEndDate(e.target.value);
                }}
                className="min-h-[42px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2"
              />
            </div>
          </div>

          {/* Summary Strip */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs tabular-nums">
            <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5">
              <span className="text-[#68716B]">Total Baris</span>
              <p className="font-display text-sm font-bold text-[#171A18]">{items.length}</p>
            </div>
            <div className="rounded-[12px] border border-[#DCE8D0] bg-[#EAF6E5] p-2.5">
              <span className="text-[#174B3D]">Nominal Terbayar</span>
              <p className="font-display text-sm font-bold text-[#174B3D]">
                {formatCurrencyAmount(totalPaidSum, 'IDR')}
              </p>
            </div>
            <div className="rounded-[12px] border border-[#E9D7AC] bg-[#FDF7E8] p-2.5">
              <span className="text-[#664A12]">Menunggu Bayar</span>
              <p className="font-display text-sm font-bold text-[#664A12]">{pendingCount}</p>
            </div>
            <div className="rounded-[12px] border border-[#F4CCD1] bg-[#FCEEEF] p-2.5">
              <span className="text-[#9F303F]">Total Refund</span>
              <p className="font-display text-sm font-bold text-[#9F303F]">
                {formatCurrencyAmount(totalRefundSum, 'IDR')}
              </p>
            </div>
          </div>
        </div>

        {feedback ? (
          <div
            className={`mt-3 rounded-[12px] border px-3.5 py-2.5 text-xs font-semibold ${
              feedback.type === 'success'
                ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
            }`}
          >
            {feedback.message}
          </div>
        ) : null}

        {loading ? (
          <p className="mt-4 text-xs text-[#68716B]">Memuat riwayat transaksi Hub...</p>
        ) : items.length === 0 ? (
          <p className="mt-4 text-xs text-[#68716B]">Tidak ada transaksi yang cocok dengan filter.</p>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="mt-4 space-y-3 md:hidden">
              {items.map((t) => {
                const isPos = t.sourceType === 'hub_pos';
                const badge = getStatusBadgeProps(t.canonicalPaymentStatus, t.status);
                const canVerify =
                  isPos &&
                  ['MENUNGGU_PEMBAYARAN', 'MENUNGGU_VERIFIKASI'].includes(
                    String(t.canonicalPaymentStatus || '')
                  );
                const canRefund =
                  isPos &&
                  ['BERHASIL', 'DIKEMBALIKAN_SEBAGIAN'].includes(String(t.canonicalPaymentStatus || ''));
                return (
                  <div
                    key={t.id}
                    className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 text-xs space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-[#171A18] truncate">{t.referenceNumber}</p>
                        <p className="text-[#68716B] truncate">
                          {t.buyerName} · {t.category}
                        </p>
                      </div>
                      <StatusBadge tone={badge.tone} label={badge.label} />
                    </div>
                    <div className="flex items-center justify-between tabular-nums">
                      <span className="text-[#68716B]">{formatPosPaymentMethodLabel(t.paymentMethod)}</span>
                      <span className="font-bold text-[#174B3D]">
                        {formatCurrencyAmount(t.totalAmount ?? 0, 'IDR')}
                      </span>
                    </div>
                    {isPos ? (
                      <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[#E7EBE8]">
                        <Button type="button" variant="outline" size="sm" onClick={() => void openDetailModal(t.id)}>
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Detail</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setReceiptTargetId(t.id);
                            setReceiptCopyMode(Number(t.reprintCount ?? 0) > 0);
                            setReceiptOpen(true);
                          }}
                        >
                          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{Number(t.reprintCount ?? 0) > 0 ? 'Cetak Ulang' : 'Struk'}</span>
                        </Button>
                        {canVerify ? (
                          <>
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              onClick={() => {
                                setVerifyTarget(t);
                                setVerifyRef(t.paymentReference || '');
                              }}
                            >
                              Verifikasi
                            </Button>
                            <Button type="button" variant="outline" size="sm" onClick={() => setCancelTarget(t)}>
                              Batal
                            </Button>
                          </>
                        ) : null}
                        {canRefund ? (
                          <Button type="button" variant="outline" size="sm" onClick={() => void openRefundModal(t)}>
                            Retur/Refund
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="mt-4 hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E7EBE8] bg-[#F8FAF8] text-[#68716B]">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Nomor & Waktu</th>
                    <th className="px-3 py-2.5 font-semibold">Pembeli & Kasir</th>
                    <th className="px-3 py-2.5 font-semibold">Metode</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Total</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Aksi POS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7EBE8] tabular-nums">
                  {items.map((t) => {
                    const isPos = t.sourceType === 'hub_pos';
                    const badge = getStatusBadgeProps(t.canonicalPaymentStatus, t.status);
                    const canVerify =
                      isPos &&
                      ['MENUNGGU_PEMBAYARAN', 'MENUNGGU_VERIFIKASI'].includes(
                        String(t.canonicalPaymentStatus || '')
                      );
                    const canRefund =
                      isPos &&
                      ['BERHASIL', 'DIKEMBALIKAN_SEBAGIAN'].includes(
                        String(t.canonicalPaymentStatus || '')
                      );

                    return (
                      <tr key={t.id} className="hover:bg-[#F8FAF8]">
                        <td className="px-3 py-2.5">
                          <p className="font-mono font-bold text-[#171A18]">{t.referenceNumber}</p>
                          <p className="text-[11px] text-[#68716B]">
                            {t.createdAt ? new Date(t.createdAt).toLocaleString('id-ID') : '-'}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-semibold text-[#171A18]">{t.buyerName}</p>
                          <p className="text-[11px] text-[#68716B]">
                            {t.category}
                            {t.cashierName ? ` · Kasir: ${t.cashierName}` : ''}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">{formatPosPaymentMethodLabel(t.paymentMethod)}</td>
                        <td className="px-3 py-2.5 text-right font-bold text-[#174B3D]">
                          <p>{formatCurrencyAmount(t.totalAmount ?? 0, 'IDR')}</p>
                          {Number(t.refundedAmount ?? 0) > 0 ? (
                            <p className="text-[10px] text-[#9F303F]">
                              Refund -{formatCurrencyAmount(t.refundedAmount, 'IDR')}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusBadge tone={badge.tone} label={badge.label} />
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {isPos ? (
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => void openDetailModal(t.id)}
                              >
                                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Detail</span>
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setReceiptTargetId(t.id);
                                  setReceiptCopyMode(Number(t.reprintCount ?? 0) > 0);
                                  setReceiptOpen(true);
                                }}
                              >
                                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>
                                  {Number(t.reprintCount ?? 0) > 0
                                    ? `Salinan (${t.reprintCount})`
                                    : 'Struk'}
                                </span>
                              </Button>
                              {canVerify ? (
                                <>
                                  <Button
                                    type="button"
                                    variant="primary"
                                    size="sm"
                                    onClick={() => {
                                      setVerifyTarget(t);
                                      setVerifyRef(t.paymentReference || '');
                                    }}
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Verifikasi</span>
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setCancelTarget(t)}
                                  >
                                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Batal</span>
                                  </Button>
                                </>
                              ) : null}
                              {canRefund ? (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => void openRefundModal(t)}
                                >
                                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Retur</span>
                                </Button>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-[11px] text-[#68716B]">{t.category}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      {/* Transaction Detail Sheet */}
      <HubResponsiveSheet
        open={Boolean(detailBundle)}
        title={`Detail Transaksi ${detailBundle?.transaction?.receiptNumber || ''}`}
        subtitle={`Order: ${detailBundle?.transaction?.orderNumber || '-'}`}
        onClose={() => setDetailBundle(null)}
      >
        {detailBundle?.transaction ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
              <div>
                <span className="text-[#68716B]">Pembeli</span>
                <p className="font-bold text-[#171A18]">{detailBundle.transaction.buyerName}</p>
              </div>
              <div>
                <span className="text-[#68716B]">Status Pembayaran</span>
                <p className="font-bold text-[#174B3D]">
                  {formatPosPaymentStatusLabel(
                    (detailBundle.transaction.canonicalPaymentStatus ||
                      'MENUNGGU_PEMBAYARAN') as PosPaymentStatusCanonical
                  )}
                </p>
              </div>
              <div>
                <span className="text-[#68716B]">Kasir</span>
                <p className="font-semibold">{detailBundle.transaction.cashierNameSnapshot || '-'}</p>
              </div>
              <div>
                <span className="text-[#68716B]">Total Tagihan</span>
                <p className="font-bold text-[#174B3D]">
                  {formatCurrencyAmount(detailBundle.transaction.totalAmount, 'IDR')}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="font-bold text-[#171A18]">Item Terjual:</p>
              {(detailBundle.transaction.items || []).map((it: any) => (
                <div
                  key={it.id}
                  className="flex justify-between rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-2"
                >
                  <div>
                    <p className="font-semibold">{it.productNameSnapshot}</p>
                    <p className="text-[11px] text-[#68716B]">
                      {it.quantity} × {formatCurrencyAmount(it.unitPriceSnapshot, 'IDR')}
                      {Number(it.refundedQuantity ?? 0) > 0 ? ` · Diretur: ${it.refundedQuantity}` : ''}
                    </p>
                  </div>
                  <strong className="tabular-nums">
                    {formatCurrencyAmount(it.lineTotalAmount, 'IDR')}
                  </strong>
                </div>
              ))}
            </div>

            {Array.isArray(detailBundle.verificationLogs) && detailBundle.verificationLogs.length > 0 ? (
              <div className="space-y-1.5">
                <p className="font-bold text-[#171A18]">Log Verifikasi Pembayaran:</p>
                {detailBundle.verificationLogs.map((l: any) => (
                  <div key={l.id} className="rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2">
                    <p className="font-semibold">
                      {l.action} · {formatCurrencyAmount(l.amount, 'IDR')}
                    </p>
                    <p className="text-[11px] text-[#68716B]">
                      Ref: {l.referenceNumber || '-'} · {new Date(l.createdAt).toLocaleString('id-ID')}
                    </p>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </HubResponsiveSheet>

      {/* Verify Pending Sheet */}
      <HubResponsiveSheet
        open={Boolean(verifyTarget)}
        title={`Verifikasi Pembayaran ${verifyTarget?.referenceNumber || ''}`}
        subtitle={`Total ${formatCurrencyAmount(verifyTarget?.totalAmount ?? 0, 'IDR')}`}
        onClose={() => setVerifyTarget(null)}
      >
        <form onSubmit={handleVerifyPending} className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold text-[#171A18]">Nomor Referensi Mutasi / QRIS</label>
            <input
              type="text"
              value={verifyRef}
              onChange={(e) => setVerifyRef(e.target.value)}
              placeholder="Contoh: TRF-20261218-01"
              className="mt-1 min-h-[42px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#171A18]">Catatan Verifikasi</label>
            <input
              type="text"
              value={verifyNotes}
              onChange={(e) => setVerifyNotes(e.target.value)}
              placeholder="Dana masuk terverifikasi di rekening Hub"
              className="mt-1 min-h-[42px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setVerifyTarget(null)}>
              Batal
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={actionBusy}>
              Verifikasi Lunas (BERHASIL)
            </Button>
          </div>
        </form>
      </HubResponsiveSheet>

      {/* Cancel Unpaid Sheet */}
      <HubResponsiveSheet
        open={Boolean(cancelTarget)}
        title={`Batalkan Transaksi ${cancelTarget?.referenceNumber || ''}`}
        subtitle="Reservasi stok akan dilepas dan dikembalikan ke stok tersedia Hub"
        onClose={() => setCancelTarget(null)}
      >
        <form onSubmit={handleCancelUnpaid} className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold text-[#171A18]">Alasan Pembatalan *</label>
            <input
              type="text"
              required
              minLength={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Pelanggan membatalkan sebelum bayar"
              className="mt-1 min-h-[42px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setCancelTarget(null)}>
              Kembali
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={actionBusy}>
              Konfirmasi Batalkan
            </Button>
          </div>
        </form>
      </HubResponsiveSheet>

      {/* Return & Refund Sheet */}
      <HubResponsiveSheet
        open={Boolean(refundTarget)}
        title={`Retur & Refund ${refundTarget?.receiptNumber || ''}`}
        subtitle="Pilih jumlah unit retur, pengembalian stok, dan metode pengembalian dana"
        onClose={() => setRefundTarget(null)}
      >
        <form onSubmit={handleSubmitRefund} className="space-y-3 text-xs">
          <div className="space-y-2">
            {refundItemsPlan.map((it, idx) => (
              <div
                key={it.posItemId}
                className="flex items-center justify-between gap-2 rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3"
              >
                <div className="min-w-0">
                  <p className="font-bold text-[#171A18] truncate">{it.productName}</p>
                  <p className="text-[11px] text-[#68716B] tabular-nums">
                    Maks retur: {it.maxQty} · {formatCurrencyAmount(it.unitPrice, 'IDR')}/unit
                  </p>
                </div>
                <input
                  type="number"
                  min={0}
                  max={it.maxQty}
                  value={it.returnQty}
                  onChange={(e) => {
                    const nextVal = Math.max(0, Math.min(it.maxQty, Number(e.target.value) || 0));
                    setRefundItemsPlan((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, returnQty: nextVal } : row))
                    );
                  }}
                  aria-label={`Jumlah retur ${it.productName}`}
                  className="min-h-[40px] w-20 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-2 text-center font-bold"
                />
              </div>
            ))}
          </div>

          <div className="rounded-[12px] border border-[#DCE8D0] bg-[#EAF6E5] px-3 py-2 font-bold text-[#174B3D] tabular-nums">
            Estimasi Nominal Refund: {formatCurrencyAmount(calculatedRefundPreview, 'IDR')}
          </div>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={restockItems}
              onChange={(e) => setRestockItems(e.target.checked)}
              className="h-4 w-4 accent-[#174B3D]"
            />
            <span>Kembalikan barang layak jual ke stok Hub (Restock)</span>
          </label>

          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label className="block font-semibold text-[#171A18]">Metode Pengembalian Dana</label>
              <select
                value={refundMethod}
                onChange={(e) => setRefundMethod(e.target.value as 'cash' | 'qris_manual' | 'bank_transfer')}
                className="mt-1 min-h-[42px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
              >
                <option value="cash">Tunai Kasir Hub</option>
                <option value="bank_transfer">Transfer Bank Hub</option>
                <option value="qris_manual">QRIS Refund</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#171A18]">
                No. Referensi {refundMethod === 'cash' ? '(Opsional)' : '*'}
              </label>
              <input
                type="text"
                required={refundMethod !== 'cash'}
                value={refundReference}
                onChange={(e) => setRefundReference(e.target.value)}
                placeholder="No. bukti refund"
                className="mt-1 min-h-[42px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-[#171A18]">Alasan Retur / Refund *</label>
            <input
              type="text"
              required
              minLength={3}
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Kemasan penyok / pelanggan tukar produk"
              className="mt-1 min-h-[42px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setRefundTarget(null)}>
              Batal
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={actionBusy}>
              Proses Retur & Refund
            </Button>
          </div>
        </form>
      </HubResponsiveSheet>

      {/* Receipt Modal */}
      <HubPosReceiptModal
        open={receiptOpen}
        receiptIdOrTxId={receiptTargetId}
        forceCopyWatermark={receiptCopyMode}
        onClose={() => setReceiptOpen(false)}
        onReceiptUpdated={() => void loadData()}
      />
    </div>
  );
}
