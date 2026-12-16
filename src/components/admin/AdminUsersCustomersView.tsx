import { CheckCircle2, Eye, Search, ShieldAlert, UserCheck, UserX, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatOrderStatusLabel } from '../../shared/commerce';
import {
  ROLE_ARCHITECTURE,
  formatAccountStatusLabel,
  formatCurrencyAmount,
  formatRoleLabel,
  type AuthenticatedUser,
} from '../../shared/ecosystem';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface EnterpriseUserRow {
  id: string;
  memberId: string | null;
  email: string;
  fullName: string;
  phoneWhatsapp: string | null;
  roleCode: string;
  roleLabel: string;
  accountStatus: string;
  emailVerified: boolean;
  referredByMemberId: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

interface CustomerRow extends EnterpriseUserRow {
  directReferrals: number;
  ordersCount: number;
  verifiedSpent: number;
}

interface AdminUsersCustomersViewProps {
  mode: 'users' | 'customers';
  currentUser: AuthenticatedUser;
  canUpdateUsers: boolean;
}

export function AdminUsersCustomersView({
  mode,
  currentUser,
  canUpdateUsers,
}: AdminUsersCustomersViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [items, setItems] = useState<Array<EnterpriseUserRow | CustomerRow>>([]);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // Detail Drawer State
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<any>(null);
  const [editRole, setEditRole] = useState('');
  const [editStatus, setEditStatus] = useState('');
  const [changeReason, setChangeReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [revokingSessions, setRevokingSessions] = useState(false);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const endpoint = mode === 'users' ? '/api/enterprise/users' : '/api/enterprise/customers';
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        status: statusFilter,
      });
      if (query.trim()) params.set('q', query.trim());
      if (mode === 'users' && roleFilter !== 'all') params.set('role', roleFilter);

      const res = await apiFetch(`${endpoint}?${params.toString()}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal memuat daftar akun.', 'Unable to load records.'));
        return;
      }
      setItems(Array.isArray(json.items) ? json.items : []);
      setTotal(Number(json.total ?? 0));
    } catch {
      setError(bi('Tidak dapat terhubung ke server.', 'Unable to reach server.'));
    } finally {
      setLoading(false);
    }
  }, [mode, page, statusFilter, roleFilter, query, language]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const openDetail = async (id: string) => {
    setSelectedId(id);
    setDetailLoading(true);
    setDetailData(null);
    setFeedback(null);
    try {
      const endpoint =
        mode === 'users'
          ? `/api/enterprise/users/${encodeURIComponent(id)}`
          : `/api/enterprise/customers/${encodeURIComponent(id)}`;
      const res = await apiFetch(endpoint, { credentials: 'same-origin' });
      const json = await res.json();
      if (res.ok) {
        setDetailData(json);
        const u = json.user ?? json.customer;
        if (u) {
          setEditRole(u.roleCode ?? 'customer_member');
          setEditStatus(u.accountStatus ?? 'active');
          setChangeReason('');
        }
      }
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSaveUserUpdate = async () => {
    if (!selectedId) return;
    const currentStatus = detailData?.user?.accountStatus ?? 'active';
    if (editStatus !== currentStatus && changeReason.trim().length < 5) {
      setFeedback({
        type: 'error',
        message: bi(
          'Alasan perubahan wajib diisi minimal 5 karakter saat mengubah status akun.',
          'Please provide a reason (at least 5 characters) when changing account status.'
        ),
      });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/enterprise/users/${encodeURIComponent(selectedId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          roleCode: editRole,
          accountStatus: editStatus,
          reason: changeReason.trim() || undefined,
        }),
      });
      const json = await res.json();
      setFeedback({
        type: res.ok ? 'success' : 'error',
        message:
          json.message ??
          (res.ok
            ? bi('Data pengguna berhasil diperbarui.', 'User updated.')
            : bi('Gagal memperbarui data pengguna.', 'Failed to update user.')),
      });
      if (res.ok) {
        setChangeReason('');
        await loadList();
        await openDetail(selectedId);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeSessions = async () => {
    if (!selectedId) return;
    setRevokingSessions(true);
    setFeedback(null);
    try {
      const res = await apiFetch(
        `/api/enterprise/users/${encodeURIComponent(selectedId)}/revoke-sessions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            reason:
              changeReason.trim() ||
              'Pemutusan sesi perangkat aktif oleh administrator keamanan.',
          }),
        }
      );
      const json = await res.json();
      setFeedback({
        type: res.ok ? 'success' : 'error',
        message:
          json.message ??
          (res.ok
            ? bi('Sesi aktif pengguna telah diputus.', 'Active sessions revoked.')
            : bi('Gagal memutus sesi aktif.', 'Failed to revoke sessions.')),
      });
      if (res.ok) {
        await openDetail(selectedId);
      }
    } finally {
      setRevokingSessions(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const isSuperAdmin = currentUser.roleCode === 'super_admin';

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#17211B]">
            {mode === 'users'
              ? bi('Manajemen Pengguna Terpusat', 'Centralized User Management')
              : bi('Direktori Pelanggan Terdaftar', 'Registered Customers Directory')}
          </h2>
          <p className="mt-0.5 text-sm text-[#5A695E]">
            {mode === 'users'
              ? bi(
                  'Cari akun, periksa riwayat operasional, dan tetapkan peran yang diizinkan sesuai batas kewenangan.',
                  'Search accounts, inspect operational history, and assign permitted roles with strict privilege boundaries.'
                )
              : bi(
                  'Pantau ID Member, atribusi referral langsung, total belanja terverifikasi, dan status akun.',
                  'Track Member IDs, referral attribution, verified purchase totals, and account status.'
                )}
          </p>
        </div>
        <div className="self-start sm:self-auto text-xs font-semibold text-[#28643B] bg-[#DDF2C5] border border-[#B9DBA0] rounded-[10px] px-3 py-2">
          {bi('Total Data:', 'Total Records:')} <span className="font-mono tabular-nums">{total}</span>
        </div>
      </div>

      {/* Filter Bar */}
      <Card padding="sm">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A695E]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder={bi(
                'Cari Nama, Email, ID Member (ID00001), atau WhatsApp...',
                'Search by Name, Email, Member ID (ID00001), or Phone...'
              )}
              className="w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] py-2 pl-9 pr-3 text-sm text-[#17211B] focus:border-[#28643B] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            aria-label={bi('Filter status akun', 'Filter by account status')}
            className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#17211B]"
          >
            <option value="all">{bi('Semua Status', 'All Statuses')}</option>
            <option value="active">{bi('Aktif', 'Active')}</option>
            <option value="pending_verification">{bi('Menunggu Verifikasi', 'Pending Verification')}</option>
            <option value="suspended">{bi('Dinonaktifkan', 'Suspended')}</option>
          </select>

          {mode === 'users' ? (
            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setPage(1);
              }}
              aria-label={bi('Filter berdasarkan peran', 'Filter by role')}
              className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#17211B]"
            >
              <option value="all">{bi('Semua Peran', 'All Roles')}</option>
              {ROLE_ARCHITECTURE.map((r) => (
                <option key={r.code} value={r.code}>
                  {formatRoleLabel(r.code, r.label, language)}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      </Card>

      {feedback ? (
        <div
          className={`rounded-[12px] border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#28643B]'
              : 'border-[#F5C5C5] bg-[#FDF2F2] text-[#9F1F1F]'
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      <Card padding="none" className="overflow-hidden">
        {loading ? (
          <div className="p-6">
            <LoadingState rows={5} />
          </div>
        ) : error ? (
          <div className="p-6">
            <ErrorState message={error} onRetry={loadList} />
          </div>
        ) : items.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title={bi('Akun yang cocok tidak ditemukan', 'No matching accounts found')}
              description={bi(
                'Coba hapus filter pencarian atau periksa pilihan status lainnya.',
                'Try clearing search filters or check another status.'
              )}
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#28643B] text-[#FFFFFF]">
                  <tr>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide whitespace-nowrap">
                      {bi('ID Member', 'Member ID')}
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">
                      {bi('Nama & Email', 'Name & Email')}
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">
                      {mode === 'users' ? bi('Peran', 'Assigned Role') : bi('Referral', 'Referral')}
                    </th>
                    <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">
                      {bi('Status', 'Status')}
                    </th>
                    {mode === 'customers' ? (
                      <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide whitespace-nowrap">
                        {bi('Pesanan / Terverifikasi', 'Orders / Verified')}
                      </th>
                    ) : (
                      <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide whitespace-nowrap">
                        {bi('Masuk Terakhir', 'Last Login')}
                      </th>
                    )}
                    <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">
                      {bi('Aksi', 'Actions')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE8D0] bg-[#FFFFFF]">
                  {items.map((u) => {
                    const cust = u as CustomerRow;
                    return (
                      <tr key={u.id} className="hover:bg-[#FAFFF4]">
                        <td className="px-4 py-3 font-mono text-xs font-bold text-[#28643B] whitespace-nowrap">
                          {u.memberId ?? '—'}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#17211B]">{u.fullName}</p>
                          <p className="text-xs text-[#5A695E]">{u.email}</p>
                        </td>
                        <td className="px-4 py-3 text-xs text-[#17211B]">
                          {mode === 'users' ? (
                            <span className="font-medium">
                              {formatRoleLabel(u.roleCode, u.roleLabel, language)}
                            </span>
                          ) : (
                            <div>
                              <p>
                                {bi('Dari:', 'By:')} {u.referredByMemberId ?? bi('Langsung', 'Direct')}
                              </p>
                              <p className="text-[#5A695E]">
                                {cust.directReferrals ?? 0} {bi('referral langsung', 'referrals')}
                              </p>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <StatusBadge
                            tone={
                              u.accountStatus === 'active'
                                ? 'success'
                                : u.accountStatus === 'suspended'
                                  ? 'error'
                                  : 'warning'
                            }
                            label={formatAccountStatusLabel(u.accountStatus, language)}
                          />
                        </td>
                        <td className="px-4 py-3 text-xs text-[#5A695E] whitespace-nowrap">
                          {mode === 'customers' ? (
                            <div>
                              <p className="font-semibold text-[#17211B]">
                                {cust.ordersCount ?? 0} {bi('pesanan', 'order(s)')}
                              </p>
                              <p className="tabular-nums text-[#28643B]">
                                {formatCurrencyAmount(cust.verifiedSpent ?? 0, 'IDR')}
                              </p>
                            </div>
                          ) : u.lastLoginAt ? (
                            u.lastLoginAt.slice(0, 16).replace('T', ' ')
                          ) : (
                            bi('Belum pernah masuk', 'Never signed in')
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button variant="outline" size="sm" onClick={() => openDetail(u.id)}>
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{bi('Periksa', 'Inspect')}</span>
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE8D0] bg-[#FAFFF4] px-4 py-3 text-xs text-[#5A695E]">
              <span>
                {bi(`Halaman ${page} dari ${totalPages} (${total} total)`, `Page ${page} of ${totalPages} (${total} total)`)}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {bi('Sebelumnya', 'Previous')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  {bi('Berikutnya', 'Next')}
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>

      {/* Profile & Governance Drawer */}
      {selectedId ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]">
          <div className="h-full w-full max-w-lg overflow-y-auto bg-[#FFFFFF] p-4 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#DCE8D0] pb-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[#17211B]">
                  {mode === 'users'
                    ? bi('Pemeriksaan Akun & Tata Kelola', 'Account Inspection & Governance')
                    : bi('Profil Pelanggan & Pesanan', 'Customer Profile & Orders')}
                </h3>
                <p className="text-xs text-[#5A695E]">
                  {bi(
                    'Hash kata sandi dan token rahasia tidak pernah ditampilkan.',
                    'Zero password hashes or secret tokens exposed.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label={bi('Tutup panel', 'Close drawer')}
                className="rounded-lg p-1.5 text-[#5A695E] hover:bg-[#FAFFF4] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {detailLoading ? (
              <div className="mt-6">
                <LoadingState rows={4} />
              </div>
            ) : detailData ? (
              <div className="mt-5 space-y-6">
                {(() => {
                  const u = detailData.user ?? detailData.customer;
                  const ordersList = detailData.recentOrders ?? detailData.orderHistory ?? [];
                  const secSummary = detailData.securitySummary ?? null;
                  const auditList = detailData.recentAuditLogs ?? [];
                  const activeRolesList: string[] = Array.from(
                    new Set([u.roleCode, ...(Array.isArray(u.secondaryRoles) ? u.secondaryRoles : [])].filter(Boolean))
                  );
                  return (
                    <>
                      <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-2 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-mono text-xs font-bold text-[#28643B]">
                            {u.memberId ?? bi('TANPA ID MEMBER', 'NO MEMBER ID')}
                          </p>
                          <StatusBadge
                            tone={u.accountStatus === 'active' ? 'success' : u.accountStatus === 'suspended' ? 'error' : 'warning'}
                            label={formatAccountStatusLabel(u.accountStatus, language)}
                          />
                        </div>
                        <p className="font-display text-lg font-bold text-[#17211B]">
                          {u.fullName}
                        </p>
                        <p className="text-xs text-[#5A695E]">
                          {u.email} · {u.phoneWhatsapp ?? bi('Tanpa WhatsApp', 'No WhatsApp')}
                        </p>
                        <p className="text-xs text-[#5A695E]">
                          {bi('Bergabung:', 'Joined:')} {u.createdAt?.slice(0, 10)} ·{' '}
                          {bi('Pereferensi:', 'Referrer:')}{' '}
                          {u.referredByMemberId ?? bi('Tidak ada', 'None')}
                        </p>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {activeRolesList.map((rc) => (
                            <span
                              key={rc}
                              className="rounded-[6px] border border-[#B9DBA0] bg-[#EAF6E5] px-2 py-0.5 text-[11px] font-semibold text-[#174B3D]"
                            >
                              {formatRoleLabel(rc, rc, language)}
                            </span>
                          ))}
                        </div>
                      </div>

                      {secSummary ? (
                        <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] p-4 space-y-3 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-bold uppercase tracking-wide text-[#5A695E]">
                              {bi('Ringkasan Keamanan Akun', 'Account Security Summary')}
                            </p>
                            {canUpdateUsers ? (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={revokingSessions}
                                onClick={handleRevokeSessions}
                              >
                                {revokingSessions
                                  ? bi('Memutus...', 'Revoking...')
                                  : bi('Putus Semua Sesi Aktif', 'Revoke Active Sessions')}
                              </Button>
                            ) : null}
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div className="rounded-[8px] bg-[#FAFFF4] p-2.5">
                              <p className="text-[#5A695E]">{bi('Sesi Aktif', 'Active Sessions')}</p>
                              <p className="mt-0.5 font-mono text-sm font-bold text-[#17211B]">
                                {secSummary.activeSessionsCount}
                              </p>
                            </div>
                            <div className="rounded-[8px] bg-[#FAFFF4] p-2.5">
                              <p className="text-[#5A695E]">{bi('Login Gagal Terbaru', 'Recent Failed Logins')}</p>
                              <p className="mt-0.5 font-mono text-sm font-bold text-[#17211B]">
                                {secSummary.recentFailedLoginsCount}
                              </p>
                            </div>
                            <div className="rounded-[8px] bg-[#FAFFF4] p-2.5">
                              <p className="text-[#5A695E]">{bi('Verifikasi Email', 'Email Verified')}</p>
                              <p className="mt-0.5 font-semibold text-[#17211B]">
                                {secSummary.emailVerified ? bi('Terverifikasi', 'Verified') : bi('Belum Terverifikasi', 'Unverified')}
                              </p>
                            </div>
                            <div className="rounded-[8px] bg-[#FAFFF4] p-2.5">
                              <p className="text-[#5A695E]">{bi('Verifikasi WhatsApp', 'WA Verified')}</p>
                              <p className="mt-0.5 font-semibold text-[#17211B]">
                                {secSummary.phoneVerified ? bi('Terverifikasi', 'Verified') : bi('Belum Terverifikasi', 'Unverified')}
                              </p>
                            </div>
                          </div>
                        </div>
                      ) : null}

                      {mode === 'users' && canUpdateUsers ? (
                        <div className="rounded-[12px] border border-[#B9DBA0] bg-[#DDF2C5]/50 p-4 space-y-4">
                          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#28643B]">
                            <ShieldAlert className="h-4 w-4" />
                            {bi('Kontrol Hak Akses & Status', 'Access & Status Controls')}
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-[#17211B]">
                              {bi('Peran Utama', 'Primary Role')}
                            </label>
                            <select
                              value={editRole}
                              onChange={(e) => setEditRole(e.target.value)}
                              className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#17211B]"
                            >
                              {ROLE_ARCHITECTURE.map((r) => {
                                const restricted =
                                  !isSuperAdmin &&
                                  (r.code === 'admin' || r.code === 'super_admin');
                                return (
                                  <option key={r.code} value={r.code} disabled={restricted}>
                                    {formatRoleLabel(r.code, r.label, language)}
                                    {restricted ? bi(' (Khusus Super Admin)', ' (Super Admin Only)') : ''}
                                  </option>
                                );
                              })}
                            </select>
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-[#17211B]">
                              {bi('Status Akun', 'Account Status')}
                            </label>
                            <div className="mt-1.5 grid grid-cols-3 gap-2">
                              <button
                                type="button"
                                onClick={() => setEditStatus('active')}
                                className={`flex items-center justify-center gap-1 rounded-[10px] border px-2 py-2 text-xs font-semibold cursor-pointer ${
                                  editStatus === 'active'
                                    ? 'border-[#28643B] bg-[#28643B] text-[#FFFFFF]'
                                    : 'border-[#DCE8D0] bg-[#FFFFFF] text-[#17211B]'
                                }`}
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                {bi('Aktif', 'Active')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditStatus('pending_verification')}
                                className={`flex items-center justify-center gap-1 rounded-[10px] border px-2 py-2 text-xs font-semibold cursor-pointer ${
                                  editStatus === 'pending_verification'
                                    ? 'border-[#8F5810] bg-[#FEF7E0] text-[#8F5810]'
                                    : 'border-[#DCE8D0] bg-[#FFFFFF] text-[#17211B]'
                                }`}
                              >
                                {bi('Tertunda', 'Pending')}
                              </button>
                              <button
                                type="button"
                                disabled={!isSuperAdmin || selectedId === currentUser.id}
                                onClick={() => setEditStatus('suspended')}
                                className={`flex items-center justify-center gap-1 rounded-[10px] border px-2 py-2 text-xs font-semibold cursor-pointer disabled:opacity-40 ${
                                  editStatus === 'suspended'
                                    ? 'border-[#9F1F1F] bg-[#9F1F1F] text-[#FFFFFF]'
                                    : 'border-[#DCE8D0] bg-[#FFFFFF] text-[#9F1F1F]'
                                }`}
                              >
                                <UserX className="h-3.5 w-3.5" />
                                {bi('Tangguhkan', 'Suspend')}
                              </button>
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor="admin-user-change-reason"
                              className="block text-xs font-semibold text-[#17211B]"
                            >
                              {bi(
                                'Alasan Perubahan (Wajib saat mengubah status / menonaktifkan peran)',
                                'Change Reason (Required for status/role deactivation)'
                              )}
                            </label>
                            <textarea
                              id="admin-user-change-reason"
                              rows={2}
                              value={changeReason}
                              onChange={(e) => setChangeReason(e.target.value)}
                              placeholder={bi(
                                'Tuliskan alasan audit secara jelas (min. 5 karakter)...',
                                'State clear audit reason (min. 5 chars)...'
                              )}
                              className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs text-[#17211B] focus:border-[#28643B] focus:outline-none"
                            />
                          </div>

                          <Button
                            variant="primary"
                            fullWidth
                            disabled={saving}
                            onClick={handleSaveUserUpdate}
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            <span>
                              {saving
                                ? bi('Menyimpan...', 'Saving...')
                                : bi('Simpan Perubahan Akun', 'Save Account Changes')}
                            </span>
                          </Button>
                        </div>
                      ) : null}

                      <div>
                        <h4 className="text-xs font-bold uppercase tracking-wide text-[#5A695E]">
                          {bi(`Riwayat Pesanan (${ordersList.length})`, `Order History (${ordersList.length})`)}
                        </h4>
                        {ordersList.length === 0 ? (
                          <p className="mt-2 text-xs text-[#5A695E]">
                            {bi('Belum ada pesanan yang dibuat.', 'No orders placed yet.')}
                          </p>
                        ) : (
                          <div className="mt-2 divide-y divide-[#DCE8D0] rounded-[12px] border border-[#DCE8D0]">
                            {ordersList.map((o: any) => (
                              <div
                                key={o.id}
                                className="flex items-center justify-between px-3 py-2 text-xs"
                              >
                                <div>
                                  <p className="font-mono font-bold text-[#28643B]">
                                    {o.orderNumber}
                                  </p>
                                  <p className="text-[#5A695E]">{o.createdAt?.slice(0, 10)}</p>
                                </div>
                                <div className="text-right">
                                  <p className="font-semibold text-[#17211B]">
                                    {formatCurrencyAmount(o.totalAmount, 'IDR')}
                                  </p>
                                  <p className="text-[#5A695E]">
                                    {formatOrderStatusLabel(o.orderStatus, language)}
                                  </p>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {auditList.length > 0 ? (
                        <div>
                          <h4 className="text-xs font-bold uppercase tracking-wide text-[#5A695E]">
                            {bi(`Riwayat Audit & Aktivitas (${auditList.length})`, `Audit & Activity Trail (${auditList.length})`)}
                          </h4>
                          <div className="mt-2 divide-y divide-[#DCE8D0] rounded-[12px] border border-[#DCE8D0]">
                            {auditList.slice(0, 8).map((log: any) => (
                              <div key={log.id} className="px-3 py-2 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-mono font-semibold text-[#17211B]">
                                    {log.action}
                                  </span>
                                  <span className="text-[11px] text-[#5A695E]">
                                    {log.createdAt?.slice(0, 16).replace('T', ' ')}
                                  </span>
                                </div>
                                {log.detailsJson ? (
                                  <p className="mt-0.5 text-[11px] text-[#5A695E] break-all">
                                    {log.detailsJson}
                                  </p>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </>
                  );
                })()}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
