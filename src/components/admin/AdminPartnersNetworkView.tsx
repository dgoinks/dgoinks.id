import { Building2, CheckCircle2, Search, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatPartnerTierLabel } from '../../shared/ecosystem';
import { formatReviewStatusLabel } from '../../shared/portal';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

import { formatPackagePaymentStatusLabel } from '../../shared/resellerPackages';

type NetworkMode = 'partners' | 'distributors' | 'hubs' | 'resellers';

interface AdminPartnersNetworkViewProps {
  mode: NetworkMode;
  canApprovePartners: boolean;
  onPublicDataChanged: () => Promise<void>;
}

export function AdminPartnersNetworkView({
  mode,
  canApprovePartners,
  onPublicDataChanged,
}: AdminPartnersNetworkViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [memberIdFilter, setMemberIdFilter] = useState('');
  const [phoneFilter, setPhoneFilter] = useState('');
  const [packageNameFilter, setPackageNameFilter] = useState('');
  const [applicationStatusFilter, setApplicationStatusFilter] = useState('all');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('all');
  const [dateFromFilter, setDateFromFilter] = useState('');
  const [dateToFilter, setDateToFilter] = useState('');
  const [resellerViewTab, setResellerViewTab] = useState<'all' | 'suspended' | 'history'>('all');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [partners, setPartners] = useState<any[]>([]);
  const [applications, setApplications] = useState<any[]>([]);
  const [statusHistory, setStatusHistory] = useState<any[]>([]);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // Edit Drawer
  const [editingPartner, setEditingPartner] = useState<any | null>(null);
  const [editStatus, setEditStatus] = useState('approved');
  const [editStatusReason, setEditStatusReason] = useState('');
  const [editParentId, setEditParentId] = useState('');
  const [editListed, setEditListed] = useState(false);
  const [editAddress, setEditAddress] = useState('');
  const [editLat, setEditLat] = useState('');
  const [editLng, setEditLng] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const endpoint =
        mode === 'distributors'
          ? '/api/enterprise/distributors'
          : mode === 'hubs'
            ? '/api/enterprise/hubs'
            : mode === 'resellers'
              ? '/api/enterprise/resellers'
              : '/api/enterprise/partners';

      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (mode === 'partners' && statusFilter !== 'all') params.set('status', statusFilter);
      if (mode === 'resellers') {
        if (memberIdFilter.trim()) params.set('memberId', memberIdFilter.trim());
        if (phoneFilter.trim()) params.set('phone', phoneFilter.trim());
        if (packageNameFilter.trim()) params.set('packageName', packageNameFilter.trim());
        if (applicationStatusFilter !== 'all') params.set('applicationStatus', applicationStatusFilter);
        if (paymentStatusFilter !== 'all') params.set('paymentStatus', paymentStatusFilter);
        if (resellerViewTab === 'suspended') {
          params.set('verificationStatus', 'suspended');
        } else if (statusFilter !== 'all') {
          params.set('verificationStatus', statusFilter);
        }
        if (dateFromFilter) params.set('dateFrom', dateFromFilter);
        if (dateToFilter) params.set('dateTo', dateToFilter);
      }

      const res = await apiFetch(`${endpoint}?${params.toString()}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? bi('Gagal memuat jaringan mitra.', 'Unable to load partner network.'));
        return;
      }

      if (mode === 'partners') {
        setPartners(Array.isArray(json.partners) ? json.partners : []);
        setApplications(Array.isArray(json.applications) ? json.applications : []);
        setStatusHistory([]);
      } else {
        setPartners(Array.isArray(json.items) ? json.items : []);
        setApplications([]);
        setStatusHistory(Array.isArray(json.statusHistory) ? json.statusHistory : []);
      }
    } catch {
      setError(bi('Tidak dapat terhubung ke layanan administrasi mitra.', 'Unable to reach partner administration endpoint.'));
    } finally {
      setLoading(false);
    }
  }, [
    mode,
    query,
    statusFilter,
    memberIdFilter,
    phoneFilter,
    packageNameFilter,
    applicationStatusFilter,
    paymentStatusFilter,
    dateFromFilter,
    dateToFilter,
    resellerViewTab,
    language,
  ]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleReviewApp = async (
    appId: string,
    reviewStatus: 'under_review' | 'approved' | 'rejected'
  ) => {
    setFeedback(null);
    const res = await apiFetch(`/api/admin/applications/${encodeURIComponent(appId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        reviewStatus,
        reviewNotes: reviewNotes[appId] ?? '',
      }),
    });
    const json = await res.json();
    setFeedback({
      type: res.ok ? 'success' : 'error',
      message:
        json.message ??
        (res.ok
          ? bi('Status pengajuan diperbarui.', 'Application updated.')
          : bi('Gagal memproses pengajuan.', 'Review failed.')),
    });
    if (res.ok) {
      await loadData();
      await onPublicDataChanged();
    }
  };

  const openEditDrawer = (p: any) => {
    setEditingPartner(p);
    setEditStatus(p.verificationStatus ?? 'approved');
    setEditStatusReason('');
    setEditParentId(p.parentPartnerId ?? '');
    setEditListed(Boolean(p.isPublicListed));
    setEditAddress(p.publicAddress ?? '');
    setEditLat(p.latitude ?? '');
    setEditLng(p.longitude ?? '');
  };

  const handleSavePartner = async () => {
    if (!editingPartner) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch(
        `/api/enterprise/partners/${encodeURIComponent(editingPartner.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            verificationStatus: editStatus,
            reason: editStatusReason.trim() || undefined,
            parentPartnerId: editParentId || null,
            isPublicListed: editListed,
            publicAddress: editAddress,
            latitude: editLat,
            longitude: editLng,
          }),
        }
      );
      const json = await res.json();
      setFeedback({
        type: res.ok ? 'success' : 'error',
        message:
          json.message ??
          (res.ok
            ? bi('Konfigurasi mitra diperbarui.', 'Partner updated.')
            : bi('Gagal menyimpan konfigurasi.', 'Update failed.')),
      });
      if (res.ok) {
        setEditingPartner(null);
        await loadData();
        await onPublicDataChanged();
      }
    } finally {
      setSaving(false);
    }
  };

  const titles: Record<NetworkMode, { h: string; sub: string }> = {
    partners: {
      h: bi('Manajemen & Persetujuan Mitra', 'Partner Management & Approvals'),
      sub: bi(
        'Kelola pengajuan mitra, riwayat persetujuan, dan tautan hierarki tanpa skema komisi berjenjang.',
        'Manage Partner Applications, approval history, and hierarchy links. Zero unapproved commission fees.'
      ),
    },
    distributors: {
      h: bi('Manajemen Distributor', 'Distributor Management'),
      sub: bi(
        'Profil distributor wilayah, DGOINKS Hub terhubung, gudang, serta volume pesanan.',
        'Regional distributor profiles, linked DGOINKS Hubs, warehouses, and order volume.'
      ),
    },
    hubs: {
      h: bi('Manajemen DGOINKS Hub', 'DGOINKS Hub Management'),
      sub: bi(
        'Pusat layanan & pengambilan lokal, titik koordinat peta, reseller terhubung, dan saldo stok.',
        'Local Hub fulfillment centers, coordinates, linked resellers, and inventory balances.'
      ),
    },
    resellers: {
      h: bi('Manajemen Reseller', 'Reseller Management'),
      sub: bi(
        'Direktori reseller resmi, atribusi Hub induk, dan aktivitas pesanan.',
        'Approved reseller directory, Hub attribution, and order activity.'
      ),
    },
  };

  const formatVerificationStatus = (st: string) => {
    if (st === 'suspended') return bi('Ditangguhkan', 'Suspended');
    if (st === 'terminated') return bi('Dihentikan', 'Terminated');
    return formatReviewStatusLabel(st, language);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#17211B]">{titles[mode].h}</h2>
          <p className="mt-0.5 text-sm text-[#5A695E]">{titles[mode].sub}</p>
        </div>
        <span className="self-start sm:self-auto inline-flex items-center gap-1.5 rounded-[10px] border border-[#B9DBA0] bg-[#DDF2C5] px-3 py-2 text-xs font-semibold text-[#28643B]">
          <Building2 className="h-4 w-4" />
          {bi('Total Mitra:', 'Records:')} <span className="font-mono tabular-nums">{partners.length}</span>
        </span>
      </div>

      {mode === 'resellers' ? (
        <div className="inline-flex max-w-full overflow-x-auto rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-1 text-xs">
          {(
            [
              ['all', bi('Daftar Reseller (Aktif & Semua)', 'Reseller Directory')],
              ['suspended', bi('Reseller Ditangguhkan', 'Suspended Resellers')],
              ['history', bi(`Riwayat Perubahan Status (${statusHistory.length})`, `Status History (${statusHistory.length})`)],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setResellerViewTab(k)}
              className={`whitespace-nowrap rounded-[8px] px-3 py-1.5 font-semibold cursor-pointer ${
                resellerViewTab === k ? 'bg-[#DDF2C5] text-[#28643B]' : 'text-[#5A695E]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      ) : null}

      <Card padding="sm">
        <div className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A695E]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={bi(
                  'Cari nama usaha, kode mitra, kontak, atau kota...',
                  'Search business name, partner code, contact, or city...'
                )}
                className="w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] py-2 pl-9 pr-3 text-sm text-[#17211B] focus:border-[#28643B] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>
            {(mode === 'partners' || (mode === 'resellers' && resellerViewTab === 'all')) ? (
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label={bi('Filter status verifikasi', 'Filter verification status')}
                className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#17211B]"
              >
                <option value="all">{bi('Semua Status Reseller', 'All Statuses')}</option>
                <option value="approved">{bi('Aktif / Disetujui', 'Active / Approved')}</option>
                <option value="pending_review">{bi('Menunggu Tinjauan', 'Pending Review')}</option>
                <option value="suspended">{bi('Ditangguhkan', 'Suspended')}</option>
                <option value="terminated">{bi('Dihentikan', 'Terminated')}</option>
                <option value="rejected">{bi('Ditolak', 'Rejected')}</option>
              </select>
            ) : null}
          </div>

          {mode === 'resellers' ? (
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6 text-xs">
              <input
                type="text"
                value={memberIdFilter}
                onChange={(e) => setMemberIdFilter(e.target.value)}
                placeholder={bi('ID Member (mis. ID00001)', 'Member ID')}
                className="rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 py-2"
              />
              <input
                type="text"
                value={phoneFilter}
                onChange={(e) => setPhoneFilter(e.target.value)}
                placeholder={bi('Nomor HP / WhatsApp', 'Phone / WhatsApp')}
                className="rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 py-2"
              />
              <input
                type="text"
                value={packageNameFilter}
                onChange={(e) => setPackageNameFilter(e.target.value)}
                placeholder={bi('Nama Paket (Starter / Growth)', 'Package Name')}
                className="rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 py-2"
              />
              <select
                value={applicationStatusFilter}
                onChange={(e) => setApplicationStatusFilter(e.target.value)}
                aria-label={bi('Status pengajuan', 'Application status')}
                className="rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 py-2"
              >
                <option value="all">{bi('Semua Status Pengajuan', 'All App Statuses')}</option>
                <option value="pending_review">{bi('Menunggu Review', 'Pending Review')}</option>
                <option value="under_review">{bi('Sedang Ditinjau', 'Under Review')}</option>
                <option value="approved">{bi('Disetujui', 'Approved')}</option>
                <option value="rejected">{bi('Ditolak', 'Rejected')}</option>
              </select>
              <select
                value={paymentStatusFilter}
                onChange={(e) => setPaymentStatusFilter(e.target.value)}
                aria-label={bi('Status pembayaran paket', 'Payment status')}
                className="rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 py-2"
              >
                <option value="all">{bi('Semua Status Pembayaran', 'All Payment Statuses')}</option>
                <option value="UNPAID">UNPAID</option>
                <option value="PENDING">PENDING</option>
                <option value="PAID">PAID</option>
                <option value="FAILED">FAILED</option>
                <option value="EXPIRED">EXPIRED</option>
                <option value="REFUNDED">REFUNDED</option>
              </select>
              <div className="flex gap-1.5">
                <input
                  type="date"
                  value={dateFromFilter}
                  onChange={(e) => setDateFromFilter(e.target.value)}
                  aria-label={bi('Tanggal mulai', 'Date from')}
                  className="w-1/2 rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2 py-2"
                />
                <input
                  type="date"
                  value={dateToFilter}
                  onChange={(e) => setDateToFilter(e.target.value)}
                  aria-label={bi('Tanggal akhir', 'Date to')}
                  className="w-1/2 rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2 py-2"
                />
              </div>
            </div>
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

      {loading ? (
        <LoadingState rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : (
        <>
          {mode === 'resellers' && resellerViewTab === 'history' ? (
            <Card padding="lg">
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Riwayat Perubahan Status & Penangguhan Reseller', 'Reseller Status & Lifecycle Audit History')}
              </h3>
              {statusHistory.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    title={bi('Belum Ada Riwayat Perubahan Status', 'No Status History Recorded')}
                    description={bi(
                      'Riwayat perubahan status pengajuan, penangguhan, penghentian, dan aktivasi reseller tercatat di sini.',
                      'Reseller approvals, suspensions, and terminations appear here.'
                    )}
                  />
                </div>
              ) : (
                <div className="mt-4 divide-y divide-[#DCE8D0] rounded-[12px] border border-[#DCE8D0]">
                  {statusHistory.map((h) => (
                    <div key={h.id} className="p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-[#17211B]">
                          <span className="font-mono text-[#28643B]">{h.memberId ?? '-'}</span> ·{' '}
                          {h.companyOrStoreName ?? '-'}
                        </p>
                        <p className="text-[#5A695E]">
                          {h.fromStatus ? `${h.fromStatus} → ` : ''}
                          <strong className="text-[#17211B]">{h.toStatus}</strong>
                          {h.decisionReason ? ` — ${h.decisionReason}` : ''}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-[#5A695E] tabular-nums">
                        {String(h.createdAt ?? '').slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ) : (
            <Card padding="none" className="overflow-hidden">
              {partners.length === 0 ? (
                <div className="p-8">
                  <EmptyState
                    title={bi('Belum ada profil mitra di kategori ini', 'No partner profiles in this category yet')}
                    description={bi(
                      'Profil mitra terverifikasi muncul otomatis setelah pengajuan kemitraan disetujui admin.',
                      'Approved partners appear automatically after administrative application approval.'
                    )}
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#28643B] text-[#FFFFFF]">
                      <tr>
                        <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide whitespace-nowrap">
                          {mode === 'resellers' ? bi('Kode & Member ID', 'Code & Member ID') : bi('Kode', 'Code')}
                        </th>
                        <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">
                          {bi('Usaha & Kota', 'Business & City')}
                        </th>
                        <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">
                          {mode === 'resellers'
                            ? bi('Paket & Pembayaran', 'Package & Payment')
                            : bi('Kategori & Induk', 'Tier & Parent')}
                        </th>
                        <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">
                          {bi('Status', 'Status')}
                        </th>
                        <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide">
                          {mode === 'partners'
                            ? bi('Direktori Publik', 'Directory')
                            : bi('Gudang / Stok / Pesanan', 'Warehouses / Stock / Orders')}
                        </th>
                        <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide">
                          {bi('Kelola', 'Manage')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DCE8D0] bg-[#FFFFFF]">
                      {partners.map((p) => (
                        <tr key={p.id} className="hover:bg-[#FAFFF4]">
                          <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">
                            <p className="font-bold text-[#28643B]">{p.partnerCode}</p>
                            {p.memberId ? <p className="text-[#5A695E]">{p.memberId}</p> : null}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-[#17211B]">{p.businessName}</p>
                            <p className="text-xs text-[#5A695E]">
                              {p.contactPerson} · {p.phoneWhatsapp} · {p.cityProvince}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-xs">
                            {mode === 'resellers' ? (
                              <div>
                                <p className="font-semibold text-[#28643B]">
                                  {p.packageName ?? bi('Tanpa Paket', 'No Package')}
                                </p>
                                <p className="text-[#5A695E]">
                                  {p.packagePaymentStatus
                                    ? formatPackagePaymentStatusLabel(p.packagePaymentStatus)
                                    : '-'}
                                  {p.packageOrderNumber ? ` (${p.packageOrderNumber})` : ''}
                                </p>
                              </div>
                            ) : (
                              <>
                                <p className="font-semibold text-[#28643B]">
                                  {formatPartnerTierLabel(p.partnerTier, language)}
                                </p>
                                <p className="text-[#5A695E]">
                                  {bi('Induk:', 'Parent:')} {p.parentBusinessName ?? bi('Langsung Pusat', 'Direct HQ')}
                                </p>
                              </>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <StatusBadge
                              tone={
                                p.verificationStatus === 'approved'
                                  ? 'success'
                                  : p.verificationStatus === 'suspended' ||
                                      p.verificationStatus === 'terminated' ||
                                      p.verificationStatus === 'rejected'
                                    ? 'error'
                                    : 'warning'
                              }
                              label={formatVerificationStatus(p.verificationStatus)}
                            />
                          </td>
                          <td className="px-4 py-3 text-xs text-[#5A695E]">
                            {mode === 'partners' ? (
                              <span>
                                {p.isPublicListed
                                  ? bi('Tampil di Peta Lokasi', 'Public Locator Listed')
                                  : bi('Privat / Internal', 'Private')}
                              </span>
                            ) : (
                              <div className="tabular-nums">
                                <span className="font-semibold text-[#17211B]">
                                  {p.linkedWarehousesCount ?? 0} {bi('Gudang', 'WH')} · {p.totalStockUnits ?? 0} unit
                                </span>
                                <p>
                                  {p.ordersCount ?? 0} {bi('pesanan', 'order(s)')} · {p.linkedChildrenCount ?? 0}{' '}
                                  {bi('terhubung', 'linked')}
                                </p>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button variant="outline" size="sm" onClick={() => openEditDrawer(p)}>
                              {bi('Atur', 'Configure')}
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {/* Applications Review Queue */}
          {mode === 'partners' && applications.length > 0 ? (
            <Card>
              <h3 className="font-display text-lg font-bold text-[#17211B]">
                {bi(
                  `Antrean Pengajuan & Riwayat Persetujuan Mitra (${applications.length})`,
                  `Partner Applications & Approval History (${applications.length})`
                )}
              </h3>
              <div className="mt-4 space-y-4">
                {applications.map((app) => (
                  <div
                    key={app.id}
                    className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-display text-base font-bold text-[#17211B]">
                            {app.companyOrStoreName}
                          </p>
                          <StatusBadge
                            tone={
                              app.reviewStatus === 'approved'
                                ? 'success'
                                : app.reviewStatus === 'rejected'
                                  ? 'error'
                                  : 'warning'
                            }
                            label={formatReviewStatusLabel(app.reviewStatus, language)}
                          />
                        </div>
                        <p className="mt-1 text-xs text-[#5A695E]">
                          {app.applicantName} ({app.email}) · {bi('Kategori:', 'Tier:')}{' '}
                          <span className="font-semibold text-[#28643B]">
                            {formatPartnerTierLabel(app.partnershipTier, language)}
                          </span>{' '}
                          · {app.cityProvince}
                        </p>
                        <p className="mt-2 text-xs text-[#17211B]">{app.businessSummary}</p>
                      </div>

                      {canApprovePartners &&
                      ['application_submitted', 'pending_review', 'under_review', 'revision_required'].includes(
                        app.reviewStatus
                      ) ? (
                        <div className="flex flex-col gap-2 sm:w-72">
                          <input
                            type="text"
                            placeholder={bi('Catatan tinjauan / revisi / keputusan', 'Review / revision / decision note')}
                            value={reviewNotes[app.id] ?? ''}
                            onChange={(e) =>
                              setReviewNotes((prev) => ({ ...prev, [app.id]: e.target.value }))
                            }
                            className="rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 py-1.5 text-xs"
                          />
                          <div className="flex flex-wrap gap-1.5">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => handleReviewApp(app.id, 'approved')}
                            >
                              {bi('Setujui', 'Approve')}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleReviewApp(app.id, 'revision_required' as 'approved')}
                            >
                              {bi('Minta Revisi', 'Revision')}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleReviewApp(app.id, 'rejected')}
                            >
                              {bi('Tolak', 'Reject')}
                            </Button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
        </>
      )}

      {/* Partner Config Drawer */}
      {editingPartner ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]">
          <div className="h-full w-full max-w-md overflow-y-auto bg-[#FFFFFF] p-4 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#DCE8D0] pb-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[#17211B]">
                  {editingPartner.businessName}
                </h3>
                <p className="font-mono text-xs text-[#28643B]">{editingPartner.partnerCode}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPartner(null)}
                aria-label={bi('Tutup panel', 'Close drawer')}
                className="rounded-lg p-1.5 text-[#5A695E] hover:bg-[#FAFFF4] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#17211B]">
                  {bi('Status Verifikasi', 'Verification Status')}
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm"
                >
                  <option value="approved">{bi('Disetujui (Aktif)', 'Approved (Active)')}</option>
                  <option value="pending_review">{bi('Menunggu Tinjauan', 'Pending Review')}</option>
                  <option value="suspended">{bi('Ditangguhkan (Suspend)', 'Suspended')}</option>
                  <option value="terminated">{bi('Dihentikan Permanen (Terminate)', 'Terminated')}</option>
                  <option value="rejected">{bi('Ditolak', 'Rejected')}</option>
                </select>
              </div>

              {(editStatus === 'suspended' || editStatus === 'terminated' || editStatus === 'rejected') ? (
                <div>
                  <label className="block text-xs font-semibold text-[#9F303F]">
                    {bi('Alasan Perubahan Status *', 'Reason for Status Change *')}
                  </label>
                  <input
                    type="text"
                    value={editStatusReason}
                    onChange={(e) => setEditStatusReason(e.target.value)}
                    placeholder={bi('Tuliskan alasan resmi audit...', 'Enter official audit reason...')}
                    className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2 text-sm"
                  />
                </div>
              ) : null}

              <div>
                <label className="block text-xs font-semibold text-[#17211B]">
                  {bi('ID Mitra Induk (Opsional)', 'Parent Network Partner ID (Optional)')}
                </label>
                <input
                  type="text"
                  value={editParentId}
                  onChange={(e) => setEditParentId(e.target.value)}
                  placeholder={bi('ID distributor atau Hub induk opsional', 'Optional parent distributor/hub ID')}
                  className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2 text-sm"
                />
              </div>

              <label className="flex items-center gap-2 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 text-sm font-medium text-[#17211B] cursor-pointer">
                <input
                  type="checkbox"
                  checked={editListed}
                  onChange={(e) => setEditListed(e.target.checked)}
                  className="accent-[#28643B]"
                />
                <span>{bi('Tampilkan di Pencarian Lokasi Hub Publik', 'Display on Public DGOINKS Hub Locator')}</span>
              </label>

              <div>
                <label className="block text-xs font-semibold text-[#17211B]">
                  {bi('Alamat Publik', 'Public Address')}
                </label>
                <input
                  type="text"
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#17211B]">
                    {bi('Garis Lintang (Lat)', 'Latitude')}
                  </label>
                  <input
                    type="text"
                    value={editLat}
                    onChange={(e) => setEditLat(e.target.value)}
                    placeholder="-6.2000"
                    className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#17211B]">
                    {bi('Garis Bujur (Lng)', 'Longitude')}
                  </label>
                  <input
                    type="text"
                    value={editLng}
                    onChange={(e) => setEditLng(e.target.value)}
                    placeholder="106.8166"
                    className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <Button
                variant="primary"
                fullWidth
                disabled={saving}
                onClick={handleSavePartner}
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {saving
                    ? bi('Menyimpan...', 'Saving...')
                    : bi('Simpan Pengaturan Mitra', 'Save Partner Configuration')}
                </span>
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
