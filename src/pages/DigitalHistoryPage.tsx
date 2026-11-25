import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
  Search,
  UserCheck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { AppRoute, AuthenticatedUser } from '../shared/ecosystem';
import {
  DIGITAL_STORE_CATEGORIES,
  formatDigitalCategoryName,
  formatDigitalStatusLabel,
} from '../shared/digitalStore';
import { useLocalizedCopy } from '../utils/languageContext';
import { apiFetch } from '../utils/sessionClient';

interface DigitalHistoryPageProps {
  authUser: AuthenticatedUser | null;
  onNavigate: (route: AppRoute) => void;
}

interface DigitalHistoryItem {
  id: string;
  orderNumber: string;
  midtransOrderId: string;
  categorySlug: string;
  buyerSkuCode: string;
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

export function DigitalHistoryPage({ authUser, onNavigate }: DigitalHistoryPageProps) {
  const { language, bi } = useLocalizedCopy();

  // Authenticated History State
  const [historyItems, setHistoryItems] = useState<DigitalHistoryItem[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchText, setSearchText] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<DigitalHistoryItem | null>(null);

  // Guest Lookup & Claim State
  const [lookupOrderNumber, setLookupOrderNumber] = useState('');
  const [lookupAccessToken, setLookupAccessToken] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<DigitalHistoryItem | null>(null);
  const [claimMessage, setClaimMessage] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);

  const [savedSessionReceipts, setSavedSessionReceipts] = useState<
    Array<{ orderNumber: string; accessToken: string; productName: string; grossAmount: number }>
  >([]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.sessionStorage.getItem('dgoinks_digital_guest_receipts_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setSavedSessionReceipts(parsed);
      }
    } catch {
      // Ignore storage access restriction
    }
  }, []);

  const loadHistory = useCallback(async () => {
    if (!authUser) {
      setHistoryItems([]);
      setHistoryTotal(0);
      return;
    }
    setLoadingHistory(true);
    try {
      const params = new URLSearchParams();
      if (categoryFilter !== 'all') params.set('category', categoryFilter);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (searchText.trim()) params.set('q', searchText.trim());
      const res = await apiFetch(`/api/digital-store/history?${params.toString()}`);
      const json = await res.json();
      if (res.ok && Array.isArray(json.items)) {
        setHistoryItems(json.items);
        setHistoryTotal(Number(json.total ?? json.items.length));
      }
    } finally {
      setLoadingHistory(false);
    }
  }, [authUser, categoryFilter, statusFilter, searchText]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleGuestLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError(null);
    setClaimMessage(null);
    setLookupResult(null);

    if (!lookupOrderNumber.trim() || !lookupAccessToken.trim()) {
      setLookupError(
        bi(
          'Masukkan Nomor Pesanan dan Kode Akses Tamu secara lengkap.',
          'Please enter both Order Number and Guest Access Token.'
        )
      );
      return;
    }

    setLookupLoading(true);
    try {
      const params = new URLSearchParams({
        orderNumber: lookupOrderNumber.trim(),
        accessToken: lookupAccessToken.trim(),
      });
      const res = await apiFetch(`/api/digital-store/orders/guest-lookup?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.message || 'Transaksi tamu tidak ditemukan.');
      }
      setLookupResult(json.order);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Gagal melacak transaksi tamu.');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleClaimGuestOrder = async () => {
    if (!authUser || !lookupOrderNumber.trim() || !lookupAccessToken.trim()) return;
    setClaiming(true);
    setLookupError(null);
    setClaimMessage(null);
    try {
      const res = await apiFetch('/api/digital-store/orders/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderNumber: lookupOrderNumber.trim(),
          accessToken: lookupAccessToken.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.message || 'Gagal mengklaim transaksi tamu.');
      }
      setClaimMessage(json.message);
      await loadHistory();
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Gagal mengklaim transaksi.');
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FFFFFF] text-[#171A18]">
      <section className="border-b border-[#E7EBE8] bg-[#F8FAF8]">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => onNavigate('digital-store')}
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#174B3D] hover:underline cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{bi('Kembali ke Digital Store', 'Back to Digital Store')}</span>
          </button>
          <h1 className="mt-3 font-display text-2xl font-bold text-[#171A18] sm:text-3xl">
            {bi('Riwayat & Pelacakan Transaksi Digital', 'Digital Transaction History & Lookup')}
          </h1>
          <p className="mt-1.5 text-sm text-[#68716B]">
            {bi(
              'Pantau status pembayaran Midtrans, pemrosesan Digiflazz, Serial Number, atau Token PLN Anda.',
              'Track verified Midtrans payment status, Digiflazz fulfillment, and voucher tokens.'
            )}
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8 space-y-8">
        {/* Authenticated Account History */}
        {authUser ? (
          <div className="rounded-2xl border border-[#E7EBE8] bg-[#FFFFFF] p-5 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-lg font-bold text-[#171A18]">
                  {bi('Riwayat Akun Anda', 'Your Account Transactions')} ({historyTotal})
                </h2>
                <p className="text-xs text-[#68716B]">
                  {authUser.fullName} · {authUser.memberId}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#68716B]" />
                  <input
                    type="text"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder={bi('Cari order / SKU...', 'Search order...')}
                    className="min-h-[38px] rounded-xl border border-[#E7EBE8] bg-[#F8FAF8] pl-8 pr-3 text-xs text-[#171A18] focus:border-[#174B3D] focus:outline-none"
                  />
                </div>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="min-h-[38px] rounded-xl border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs text-[#171A18]"
                >
                  <option value="all">{bi('Semua Kategori', 'All Categories')}</option>
                  {DIGITAL_STORE_CATEGORIES.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.shortLabel}
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="min-h-[38px] rounded-xl border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs text-[#171A18]"
                >
                  <option value="all">{bi('Semua Status', 'All Statuses')}</option>
                  <option value="WAITING_PAYMENT">{bi('Menunggu Pembayaran', 'Waiting Payment')}</option>
                  <option value="PROCESSING">{bi('Diproses Provider', 'Processing')}</option>
                  <option value="SUCCESS">{bi('Berhasil', 'Success')}</option>
                  <option value="FAILED">{bi('Gagal', 'Failed')}</option>
                  <option value="REFUND_PENDING">{bi('Refund Diproses', 'Refund Pending')}</option>
                  <option value="REFUNDED">{bi('Refunded', 'Refunded')}</option>
                </select>
              </div>
            </div>

            {loadingHistory ? (
              <div className="flex items-center justify-center py-10 text-xs text-[#68716B]">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#174B3D]" />
                <span>{bi('Memuat riwayat transaksi digital...', 'Loading history...')}</span>
              </div>
            ) : historyItems.length === 0 ? (
              <div className="rounded-xl border border-[#E7EBE8] bg-[#F8FAF8] p-6 text-center text-xs text-[#68716B]">
                {bi(
                  'Belum ada transaksi produk digital pada akun ini.',
                  'No digital transactions found for your account.'
                )}
              </div>
            ) : (
              <div className="divide-y divide-[#E7EBE8] rounded-xl border border-[#E7EBE8]">
                {historyItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between hover:bg-[#F8FAF8]"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#174B3D]">
                          {item.orderNumber}
                        </span>
                        <span className="rounded-md border border-[#E7EBE8] bg-[#EAF6E5] px-2 py-0.5 text-[10px] font-bold text-[#174B3D]">
                          {formatDigitalStatusLabel(item.status, language)}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-[#171A18]">
                        {item.productName} ({item.brand})
                      </p>
                      <p className="text-xs text-[#68716B]">
                        {formatDigitalCategoryName(item.categorySlug, language)} ·{' '}
                        {bi('Tujuan', 'Target')}: {item.customerNoMasked} ·{' '}
                        {new Date(item.createdAt).toLocaleString(language === 'id' ? 'id-ID' : 'en-US')}
                      </p>
                      {item.serialNumber ? (
                        <p className="font-mono text-xs font-semibold text-[#174B3D]">
                          SN / Token: {item.serialNumber}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex items-center justify-between sm:flex-col sm:items-end gap-2">
                      <p className="font-display text-base font-bold tabular-nums text-[#171A18]">
                        Rp{item.grossAmount.toLocaleString('id-ID')}
                      </p>
                      <button
                        type="button"
                        onClick={() => setSelectedOrder(selectedOrder?.id === item.id ? null : item)}
                        className="text-xs font-semibold text-[#174B3D] hover:underline cursor-pointer"
                      >
                        {selectedOrder?.id === item.id
                          ? bi('Tutup Detail', 'Hide Detail')
                          : bi('Lihat Detail', 'View Detail')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {selectedOrder ? (
              <div className="rounded-xl border border-[#174B3D]/25 bg-[#F8FAF8] p-4 text-xs space-y-2">
                <p className="font-bold text-[#171A18]">
                  {bi('Detail Transaksi', 'Transaction Detail')} — {selectedOrder.orderNumber}
                </p>
                <div className="grid gap-2 sm:grid-cols-3">
                  <div>
                    <span className="text-[#68716B]">SKU Digiflazz:</span>{' '}
                    <span className="font-mono font-semibold">{selectedOrder.buyerSkuCode}</span>
                  </div>
                  <div>
                    <span className="text-[#68716B]">{bi('Pembayaran', 'Payment')}:</span>{' '}
                    <span className="font-semibold">{selectedOrder.paymentStatus}</span>
                  </div>
                  <div>
                    <span className="text-[#68716B]">{bi('Pengisian', 'Fulfillment')}:</span>{' '}
                    <span className="font-semibold">{selectedOrder.fulfillmentStatus}</span>
                  </div>
                </div>
                {selectedOrder.failureReason ? (
                  <p className="text-[#B42318]">{selectedOrder.failureReason}</p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="rounded-2xl border border-[#E7EBE8] bg-[#F8FAF8] p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-bold text-[#171A18]">
                {bi('Punya akun DGOINKS?', 'Have a DGOINKS account?')}
              </p>
              <p className="text-xs text-[#68716B]">
                {bi(
                  'Masuk untuk melihat seluruh riwayat pesanan digital akun Anda atau mengklaim transaksi tamu.',
                  'Sign in to access your saved transaction history or claim guest orders.'
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="min-h-[42px] rounded-xl bg-[#8FD85B] px-4 py-2 text-xs font-bold text-[#171A18] hover:bg-[#7FCB4C] cursor-pointer"
            >
              {bi('Masuk ke Akun', 'Sign In')}
            </button>
          </div>
        )}

        {/* Guest Transaction Lookup & Claim Box */}
        <div className="rounded-2xl border border-[#E7EBE8] bg-[#FFFFFF] p-5 space-y-4">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF6E5] text-[#174B3D]">
              <KeyRound className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-display text-lg font-bold text-[#171A18]">
                {bi('Pelacakan Transaksi Tamu Aman', 'Secure Guest Transaction Lookup')}
              </h2>
              <p className="text-xs text-[#68716B]">
                {bi(
                  'Masukkan Nomor Pesanan beserta Kode Akses Rahasia yang diberikan saat checkout.',
                  'Enter both your Order Number and the secret Guest Access Token generated at checkout.'
                )}
              </p>
            </div>
          </div>

          {savedSessionReceipts.length > 0 ? (
            <div className="rounded-xl border border-[#E7EBE8] bg-[#F8FAF8] p-3">
              <p className="text-[11px] font-semibold text-[#68716B]">
                {bi('Transaksi Tamu Terakhir di Sesi Browser Ini:', 'Recent Guest Orders in This Browser Tab:')}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {savedSessionReceipts.map((rec) => (
                  <button
                    key={rec.orderNumber}
                    type="button"
                    onClick={() => {
                      setLookupOrderNumber(rec.orderNumber);
                      setLookupAccessToken(rec.accessToken);
                    }}
                    className="rounded-lg border border-[#E7EBE8] bg-[#FFFFFF] px-2.5 py-1 text-xs font-semibold text-[#174B3D] hover:bg-[#EAF6E5] cursor-pointer"
                  >
                    {rec.orderNumber} · Rp{rec.grossAmount.toLocaleString('id-ID')}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <form onSubmit={handleGuestLookup} className="grid gap-3 sm:grid-cols-12 items-end">
            <div className="sm:col-span-5">
              <label className="block text-xs font-semibold text-[#171A18]">
                {bi('Nomor Pesanan', 'Order Number')}
              </label>
              <input
                type="text"
                value={lookupOrderNumber}
                onChange={(e) => setLookupOrderNumber(e.target.value)}
                placeholder="DGD-2026..."
                className="mt-1 w-full min-h-[42px] rounded-xl border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs tabular-nums text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-xs font-semibold text-[#171A18]">
                {bi('Kode Akses Tamu', 'Guest Access Token')}
              </label>
              <input
                type="text"
                value={lookupAccessToken}
                onChange={(e) => setLookupAccessToken(e.target.value)}
                placeholder={bi('Token rahasia transaksi', 'Secret access token')}
                className="mt-1 w-full min-h-[42px] rounded-xl border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs font-mono text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={lookupLoading}
                className="w-full min-h-[42px] rounded-xl bg-[#8FD85B] px-4 py-2 text-xs font-bold text-[#171A18] hover:bg-[#7FCB4C] disabled:opacity-50 cursor-pointer"
              >
                {lookupLoading ? bi('Mencari...', 'Checking...') : bi('Lacak', 'Lookup')}
              </button>
            </div>
          </form>

          {lookupError ? (
            <p className="rounded-xl border border-[#F2B8B5] bg-[#FCEAEA] px-3.5 py-2.5 text-xs font-medium text-[#B42318]">
              {lookupError}
            </p>
          ) : null}

          {claimMessage ? (
            <p className="flex items-center gap-2 rounded-xl border border-[#8FD85B] bg-[#EAF6E5] px-3.5 py-2.5 text-xs font-semibold text-[#174B3D]">
              <CheckCircle2 className="h-4 w-4" />
              <span>{claimMessage}</span>
            </p>
          ) : null}

          {lookupResult ? (
            <div className="rounded-xl border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-mono text-xs font-bold text-[#174B3D]">
                    {lookupResult.orderNumber}
                  </p>
                  <p className="text-sm font-bold text-[#171A18]">
                    {lookupResult.productName} ({lookupResult.brand})
                  </p>
                </div>
                <span className="rounded-lg border border-[#E7EBE8] bg-[#EAF6E5] px-2.5 py-1 text-xs font-bold text-[#174B3D]">
                  {formatDigitalStatusLabel(lookupResult.status, language)}
                </span>
              </div>
              <div className="grid gap-2 text-xs sm:grid-cols-3">
                <div>
                  <span className="text-[#68716B]">{bi('Tujuan', 'Target')}:</span>{' '}
                  <span className="font-semibold tabular-nums">{lookupResult.customerNoMasked}</span>
                </div>
                <div>
                  <span className="text-[#68716B]">{bi('Tagihan', 'Total')}:</span>{' '}
                  <span className="font-semibold tabular-nums">
                    Rp{lookupResult.grossAmount.toLocaleString('id-ID')}
                  </span>
                </div>
                <div>
                  <span className="text-[#68716B]">{bi('Pembayaran', 'Payment')}:</span>{' '}
                  <span className="font-semibold">{lookupResult.paymentStatus}</span>
                </div>
              </div>
              {lookupResult.serialNumber ? (
                <div className="rounded-lg border border-[#8FD85B] bg-[#FFFFFF] p-3 text-xs">
                  <span className="font-semibold text-[#174B3D]">SN / Token: </span>
                  <span className="font-mono font-bold text-[#171A18]">
                    {lookupResult.serialNumber}
                  </span>
                </div>
              ) : null}
              {authUser ? (
                <button
                  type="button"
                  disabled={claiming}
                  onClick={handleClaimGuestOrder}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#174B3D] px-3.5 py-2 text-xs font-bold text-[#FFFFFF] hover:bg-[#123B30] disabled:opacity-50 cursor-pointer"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>
                    {claiming
                      ? bi('Menyambungkan...', 'Claiming...')
                      : bi('Simpan ke Riwayat Akun Saya', 'Claim into My Account')}
                  </span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
