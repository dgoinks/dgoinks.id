import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { AppRoute, AuthenticatedUser } from '../shared/ecosystem';
import { formatDigitalCategoryName, formatDigitalStatusLabel } from '../shared/digitalStore';
import { useLocalizedCopy } from '../utils/languageContext';
import { apiFetch } from '../utils/sessionClient';

export type DigitalOutcomeMode = 'pending' | 'success' | 'failed' | 'expired';

interface DigitalPaymentOutcomePageProps {
  mode: DigitalOutcomeMode;
  authUser: AuthenticatedUser | null;
  orderIdentifier?: string;
  guestAccessToken?: string;
  onNavigate: (route: AppRoute) => void;
}

interface OrderDetailState {
  id: string;
  orderNumber: string;
  midtransOrderId: string;
  categorySlug: string;
  productName: string;
  brand: string;
  customerNoMasked: string;
  quantity: number;
  grossAmount: number;
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  serialNumber: string | null;
  failureReason: string | null;
  createdAt: string;
}

export function DigitalPaymentOutcomePage({
  mode,
  authUser,
  orderIdentifier: initialOrderId = '',
  guestAccessToken: initialToken = '',
  onNavigate,
}: DigitalPaymentOutcomePageProps) {
  const { language, bi } = useLocalizedCopy();
  const [orderIdInput, setOrderIdInput] = useState(initialOrderId);
  const [tokenInput, setTokenInput] = useState(initialToken);
  const [order, setOrder] = useState<OrderDetailState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchOrderStatus = useCallback(
    async (refreshMidtrans = false) => {
      const cleanId = orderIdInput.trim();
      if (!cleanId) return;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (tokenInput.trim()) params.set('accessToken', tokenInput.trim());
        if (refreshMidtrans) params.set('refreshMidtrans', '1');
        const qs = params.toString() ? `?${params.toString()}` : '';
        const res = await apiFetch(
          `/api/digital-store/orders/${encodeURIComponent(cleanId)}${qs}`,
          {
            headers: tokenInput.trim() ? { 'x-guest-token': tokenInput.trim() } : undefined,
          }
        );
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.message || 'Gagal memuat status transaksi.');
        }
        setOrder(json.order);
      } catch (err) {
        setOrder(null);
        setError(err instanceof Error ? err.message : 'Status transaksi tidak dapat dimuat.');
      } finally {
        setLoading(false);
      }
    },
    [orderIdInput, tokenInput]
  );

  useEffect(() => {
    if (initialOrderId && (authUser || initialToken)) {
      fetchOrderStatus(false);
    }
  }, [initialOrderId, initialToken, authUser, fetchOrderStatus]);

  const effectiveMode: DigitalOutcomeMode = order
    ? order.status === 'SUCCESS'
      ? 'success'
      : order.status === 'EXPIRED'
        ? 'expired'
        : order.status === 'FAILED' || order.status === 'REFUNDED'
          ? 'failed'
          : 'pending'
    : mode;

  const badgeMeta = {
    pending: {
      icon: Clock,
      bg: 'bg-[#F8FAF8] border-[#E7EBE8]',
      iconColor: 'text-[#174B3D]',
      title: bi('Menunggu Konfirmasi Pembayaran & Provider', 'Awaiting Payment & Fulfillment Verification'),
      subtitle: bi(
        'Pengalihan halaman bukan bukti pembayaran lunas. Status diperbarui otomatis setelah webhook Midtrans & Digiflazz terverifikasi oleh server.',
        'Browser redirects do not confirm payment. Order fulfillment proceeds only after server-side webhook verification.'
      ),
    },
    success: {
      icon: CheckCircle2,
      bg: 'bg-[#EAF6E5] border-[#8FD85B]',
      iconColor: 'text-[#174B3D]',
      title: bi('Transaksi Digital Berhasil Diproses', 'Digital Transaction Fulfilled'),
      subtitle: bi(
        'Pembayaran terverifikasi dan produk digital Anda telah diproses oleh Digiflazz.',
        'Payment verified and digital fulfillment completed.'
      ),
    },
    failed: {
      icon: XCircle,
      bg: 'bg-[#FCEAEA] border-[#F2B8B5]',
      iconColor: 'text-[#B42318]',
      title: bi('Transaksi Gagal / Dibatalkan', 'Transaction Failed / Cancelled'),
      subtitle: bi(
        'Jika dana terpotong sementara transaksi Digiflazz gagal, tim admin kami memproses peninjauan atau pengembalian dana secara manual.',
        'If funds were captured while fulfillment failed, admin manual review or refund applies.'
      ),
    },
    expired: {
      icon: AlertTriangle,
      bg: 'bg-[#F8FAF8] border-[#E7EBE8]',
      iconColor: 'text-[#68716B]',
      title: bi('Sesi Pembayaran Kedaluwarsa', 'Payment Session Expired'),
      subtitle: bi(
        'Batas waktu pembayaran Midtrans telah berakhir sebelum pembayaran diterima.',
        'The Midtrans payment window expired before settlement.'
      ),
    },
  }[effectiveMode];

  const Icon = badgeMeta.icon;

  return (
    <div className="min-h-screen bg-[#FFFFFF] py-10 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <button
          type="button"
          onClick={() => onNavigate('digital-store')}
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#174B3D] hover:underline cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{bi('Kembali ke Digital Store', 'Back to Digital Store')}</span>
        </button>

        <div className={`rounded-2xl border p-6 ${badgeMeta.bg}`}>
          <div className="flex items-start gap-3.5">
            <Icon className={`mt-0.5 h-7 w-7 shrink-0 ${badgeMeta.iconColor}`} />
            <div>
              <h1 className="font-display text-xl font-bold text-[#171A18]">{badgeMeta.title}</h1>
              <p className="mt-1.5 text-sm leading-relaxed text-[#68716B]">{badgeMeta.subtitle}</p>
            </div>
          </div>
        </div>

        {/* Secure Verification Lookup Form */}
        <div className="rounded-2xl border border-[#E7EBE8] bg-[#F8FAF8] p-5 space-y-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#174B3D]">
            <ShieldCheck className="h-4 w-4" />
            <span>{bi('Verifikasi Status Resmi dari Server', 'Verified Server Status Check')}</span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-[#171A18]">
                {bi('Nomor Pesanan / Midtrans Order ID', 'Order Number / Midtrans ID')}
              </label>
              <input
                type="text"
                value={orderIdInput}
                onChange={(e) => setOrderIdInput(e.target.value)}
                placeholder="DGD-..."
                className="mt-1 w-full min-h-[42px] rounded-xl border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-xs tabular-nums text-[#171A18] focus:border-[#174B3D] focus:outline-none"
              />
            </div>

            {!authUser ? (
              <div>
                <label className="block text-xs font-semibold text-[#171A18]">
                  {bi('Kode Akses Tamu', 'Guest Access Token')}
                </label>
                <input
                  type="text"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder={bi('Masukkan kode akses rahasia', 'Enter guest access token')}
                  className="mt-1 w-full min-h-[42px] rounded-xl border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-xs font-mono text-[#171A18] focus:border-[#174B3D] focus:outline-none"
                />
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={loading || !orderIdInput.trim()}
              onClick={() => fetchOrderStatus(false)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#8FD85B] px-4 py-2 text-xs font-bold text-[#171A18] hover:bg-[#7FCB4C] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{bi('Cek Status Terbaru', 'Refresh Status')}</span>
            </button>
            <button
              type="button"
              disabled={loading || !orderIdInput.trim()}
              onClick={() => fetchOrderStatus(true)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#E7EBE8] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#174B3D] hover:bg-[#EAF6E5] disabled:opacity-50 cursor-pointer"
            >
              <span>{bi('Sinkronkan dengan Status Midtrans', 'Check Midtrans Status API')}</span>
            </button>
          </div>

          {error ? (
            <p className="rounded-xl border border-[#F2B8B5] bg-[#FCEAEA] px-3.5 py-2.5 text-xs font-medium text-[#B42318]">
              {error}
            </p>
          ) : null}
        </div>

        {/* Verified Order Result Card */}
        {order ? (
          <div className="rounded-2xl border border-[#E7EBE8] bg-[#FFFFFF] p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E7EBE8] pb-4">
              <div>
                <p className="text-xs font-semibold text-[#174B3D]">
                  {formatDigitalCategoryName(order.categorySlug, language)} · {order.brand}
                </p>
                <h2 className="mt-0.5 font-display text-lg font-bold text-[#171A18]">
                  {order.productName}
                </h2>
                <p className="text-xs tabular-nums text-[#68716B]">{order.orderNumber}</p>
              </div>
              <span className="rounded-lg border border-[#E7EBE8] bg-[#EAF6E5] px-3 py-1 text-xs font-bold text-[#174B3D]">
                {formatDigitalStatusLabel(order.status, language)}
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-[#68716B]">{bi('Tujuan', 'Target')}</dt>
                <dd className="mt-0.5 font-semibold tabular-nums text-[#171A18]">
                  {order.customerNoMasked}
                </dd>
              </div>
              <div>
                <dt className="text-[#68716B]">{bi('Total Pembayaran', 'Total Paid')}</dt>
                <dd className="mt-0.5 font-semibold tabular-nums text-[#171A18]">
                  Rp{order.grossAmount.toLocaleString('id-ID')}
                </dd>
              </div>
              <div>
                <dt className="text-[#68716B]">{bi('Status Pembayaran', 'Payment Status')}</dt>
                <dd className="mt-0.5 font-semibold text-[#171A18]">{order.paymentStatus}</dd>
              </div>
              <div>
                <dt className="text-[#68716B]">{bi('Status Pengisian', 'Fulfillment Status')}</dt>
                <dd className="mt-0.5 font-semibold text-[#171A18]">{order.fulfillmentStatus}</dd>
              </div>
            </dl>

            {order.serialNumber ? (
              <div className="rounded-xl border border-[#8FD85B] bg-[#EAF6E5] p-4">
                <p className="text-xs font-semibold text-[#174B3D]">
                  {bi('Serial Number / Kode Token PLN / Voucher', 'Serial Number / Token / Voucher Code')}
                </p>
                <p className="mt-1 font-mono text-base font-bold text-[#171A18] break-all">
                  {order.serialNumber}
                </p>
              </div>
            ) : null}

            {order.failureReason ? (
              <div className="rounded-xl border border-[#F2B8B5] bg-[#FCEAEA] p-3.5 text-xs text-[#B42318]">
                {order.failureReason}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
