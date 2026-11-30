import { CheckCircle2, Clock, MapPin, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  formatPartnerTierLabel,
  type PartnerApplicationRecord,
} from '../../shared/ecosystem';
import { formatReviewStatusLabel } from '../../shared/portal';
import { useLocalizedCopy } from '../../utils/languageContext';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { TextField } from '../ui/FormFields';
import { EmptyState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';
import { apiFetch } from '../../utils/sessionClient';

interface AdminPartnerRow {
  id: string;
  userId: string;
  email: string;
  partnerCode: string;
  partnerTier: string;
  businessName: string;
  contactPerson: string;
  phoneWhatsapp: string;
  cityProvince: string;
  verificationStatus: string;
  isPublicListed: boolean;
  publicAddress: string | null;
  publicContact: string | null;
  operatingHours: string | null;
  latitude: string | null;
  longitude: string | null;
}

interface AdminApplicationsPanelProps {
  onPublicDataChanged: () => Promise<void>;
}

function parseBusinessDetails(raw: string | null | undefined): Record<string, string> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : null;
  } catch {
    return null;
  }
}

export function AdminApplicationsPanel({ onPublicDataChanged }: AdminApplicationsPanelProps) {
  const { language, bi } = useLocalizedCopy();
  const [applications, setApplications] = useState<PartnerApplicationRecord[]>([]);
  const [partners, setPartners] = useState<AdminPartnerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Editing public directory fields for an approved partner
  const [editingPartnerId, setEditingPartnerId] = useState<string | null>(null);
  const [editPublicListed, setEditPublicListed] = useState(false);
  const [editVerification, setEditVerification] = useState('approved');
  const [editAddress, setEditAddress] = useState('');
  const [editContact, setEditContact] = useState('');
  const [editHours, setEditHours] = useState('');
  const [editLat, setEditLat] = useState('');
  const [editLng, setEditLng] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [appRes, partnerRes] = await Promise.all([
        apiFetch('/api/admin/applications', { credentials: 'same-origin' }),
        apiFetch('/api/admin/partners', { credentials: 'same-origin' }),
      ]);
      const appData = await appRes.json();
      const partnerData = await partnerRes.json();
      setApplications(Array.isArray(appData.items) ? appData.items : []);
      setPartners(Array.isArray(partnerData.items) ? partnerData.items : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleReviewApplication = async (
    id: string,
    reviewStatus: 'under_review' | 'revision_required' | 'approved' | 'rejected'
  ) => {
    setFeedback(null);
    const res = await apiFetch(`/api/admin/applications/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        reviewStatus,
        reviewNotes: reviewNotes[id] ?? '',
      }),
    });
    const data = await res.json();
    setFeedback({
      type: res.ok ? 'success' : 'error',
      message:
        data.message ??
        (res.ok
          ? bi('Pengajuan kemitraan berhasil diperbarui.', 'Application updated.')
          : bi('Gagal memperbarui pengajuan kemitraan.', 'Unable to update application.')),
    });
    if (res.ok) {
      await loadData();
      await onPublicDataChanged();
    }
  };

  const openPartnerEdit = (p: AdminPartnerRow) => {
    setEditingPartnerId(p.id);
    setEditVerification(p.verificationStatus);
    setEditPublicListed(Boolean(p.isPublicListed));
    setEditAddress(p.publicAddress ?? '');
    setEditContact(p.publicContact ?? '');
    setEditHours(p.operatingHours ?? '');
    setEditLat(p.latitude ?? '');
    setEditLng(p.longitude ?? '');
  };

  const handleSavePartnerDirectory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPartnerId) return;
    setFeedback(null);
    const res = await apiFetch(`/api/admin/partners/${editingPartnerId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        verificationStatus: editVerification,
        isPublicListed: editPublicListed,
        publicAddress: editAddress,
        publicContact: editContact,
        operatingHours: editHours,
        latitude: editLat,
        longitude: editLng,
      }),
    });
    const data = await res.json();
    setFeedback({
      type: res.ok ? 'success' : 'error',
      message: data.message ?? bi('Data mitra diperbarui.', 'Partner updated.'),
    });
    if (res.ok) {
      setEditingPartnerId(null);
      await loadData();
      await onPublicDataChanged();
    }
  };

  const visibleApps =
    statusFilter === 'all'
      ? applications
      : applications.filter((a) => a.reviewStatus === statusFilter);

  if (loading) {
    return <LoadingState rows={3} />;
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-[12px] border px-4 py-3 text-xs font-medium ${
            feedback.type === 'success'
              ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#28643B]'
              : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      {/* Applications Queue */}
      <Card padding="lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#17211B]">
              {bi('Tinjauan Pengajuan Kemitraan', 'Partner Applications Review')}
            </h2>
            <p className="mt-0.5 text-xs text-[#5A695E]">
              {bi(
                'Tinjauan administratif independen: menyetujui pengajuan member akan mengaktifkan peran dan profil mitra mereka.',
                "Non-self administrative review: approving a registered member's application activates their partner role and profile."
              )}
            </p>
          </div>
          <div className="flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-[10px] bg-[#F1F3F2] p-1">
            {['all', 'application_submitted', 'pending_review', 'under_review', 'revision_required', 'approved', 'rejected'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[34px] rounded-[7px] px-2.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === st
                    ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                    : 'text-[#5A695E] hover:text-[#17211B]'
                }`}
              >
                {st === 'all' ? bi('Semua', 'All') : formatReviewStatusLabel(st, language)}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 space-y-3">
          {visibleApps.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Pengajuan Kemitraan di Antrean', 'No Partner Applications in Queue')}
              description={bi(
                'Pengajuan kemitraan yang dikirim melalui halaman Kemitraan publik akan tampil di sini untuk ditinjau.',
                'Submitted partnership inquiries from the public Partnership page appear here for review.'
              )}
            />
          ) : (
            visibleApps.map((app) => {
              const details = parseBusinessDetails(app.businessDetailsJson);
              return (
                <div
                  key={app.id}
                  className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-display text-sm font-bold text-[#17211B]">
                        {app.companyOrStoreName}
                      </p>
                      <p className="mt-0.5 text-xs text-[#5A695E]">
                        {app.applicantName}
                        {app.applicantMemberId ? ` (${app.applicantMemberId})` : ''} · {app.email} ·{' '}
                        {app.phoneWhatsapp}
                      </p>
                      <p className="mt-0.5 text-xs font-medium text-[#28643B]">
                        {formatPartnerTierLabel(app.partnershipTier, language)} · {app.cityProvince}
                        {app.district ? `, ${app.district}` : ''}
                      </p>
                    </div>
                    <StatusBadge
                      tone={
                        app.reviewStatus === 'approved'
                          ? 'success'
                          : app.reviewStatus === 'rejected'
                            ? 'error'
                            : app.reviewStatus === 'under_review'
                              ? 'info'
                              : 'warning'
                      }
                      label={formatReviewStatusLabel(app.reviewStatus, language)}
                    />
                  </div>

                  <p className="text-xs leading-relaxed text-[#5A695E]">{app.businessSummary}</p>

                  {details && Object.keys(details).length > 0 ? (
                    <div className="grid gap-2 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3 sm:grid-cols-2 text-xs">
                      {Object.entries(details).map(([k, v]) => (
                        <div key={k}>
                          <span className="font-medium text-[#5A695E]">{k}: </span>
                          <span className="text-[#17211B]">{v}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {app.history && app.history.length > 0 ? (
                    <div className="space-y-1 border-t border-[#DCE8D0] pt-2 text-[11px] text-[#5A695E]">
                      {app.history.map((h) => (
                        <div key={h.id} className="flex flex-wrap justify-between gap-2">
                          <span>
                            {h.fromStatus ? `${formatReviewStatusLabel(h.fromStatus, language)} -> ` : ''}
                            <strong className="text-[#17211B]">
                              {formatReviewStatusLabel(h.toStatus, language)}
                            </strong>
                            {h.decisionReason ? ` (${h.decisionReason})` : ''}
                          </span>
                          <span className="font-mono tabular-nums">
                            {h.actorEmail ?? bi('Pemohon', 'Applicant')} ·{' '}
                            {h.createdAt.slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      placeholder={bi(
                        'Alasan keputusan atau catatan tinjauan (wajib diisi jika menolak)...',
                        'Decision reason or review note (required to reject)...'
                      )}
                      value={reviewNotes[app.id] ?? app.reviewNotes ?? ''}
                      onChange={(e) =>
                        setReviewNotes((prev) => ({ ...prev, [app.id]: e.target.value }))
                      }
                      className="h-9 flex-1 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-xs text-[#17211B]"
                    />
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleReviewApplication(app.id, 'under_review')}
                      >
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{bi('Dalam Peninjauan', 'Under Review')}</span>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleReviewApplication(app.id, 'revision_required')}
                      >
                        <span>{bi('Minta Revisi', 'Request Revision')}</span>
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => handleReviewApplication(app.id, 'approved')}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{bi('Setujui', 'Approve')}</span>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleReviewApplication(app.id, 'rejected')}
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{bi('Tolak', 'Reject')}</span>
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Card>

      {/* Provisioned Partner Profiles & Public Directory Control */}
      <Card padding="lg">
        <div className="flex items-start gap-2.5">
          <MapPin className="mt-0.5 h-5 w-5 text-[#28643B]" aria-hidden="true" />
          <div>
            <h2 className="font-display text-lg font-bold text-[#17211B]">
              {bi('Profil Mitra & Verifikasi Pencari Lokasi Publik', 'Partner Profiles & Public Locator Verification')}
            </h2>
            <p className="mt-0.5 text-xs text-[#5A695E]">
              {bi(
                'Hanya profil dengan Verifikasi = Disetujui DAN Tampil Publik = Ya yang akan muncul di peta Pencari Mitra publik.',
                'Only profiles with Verification = approved AND Public Listed = true appear on the public Partner Locator map.'
              )}
            </p>
          </div>
        </div>

        {editingPartnerId ? (
          <form
            onSubmit={handleSavePartnerDirectory}
            className="mt-4 grid gap-3 rounded-[14px] border border-[#B9DBA0] bg-[#DDF2C5]/40 p-4 sm:grid-cols-2"
          >
            <div>
              <label
                htmlFor="admin-partner-verif"
                className="block text-xs font-medium text-[#17211B]"
              >
                {bi('Status Verifikasi', 'Verification Status')}
              </label>
              <select
                id="admin-partner-verif"
                value={editVerification}
                onChange={(e) => setEditVerification(e.target.value)}
                className="mt-1 h-10 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-xs"
              >
                <option value="pending_review">{formatReviewStatusLabel('pending_review', language)}</option>
                <option value="approved">{formatReviewStatusLabel('approved', language)}</option>
                <option value="suspended">{formatReviewStatusLabel('suspended', language)}</option>
              </select>
            </div>
            <label className="flex items-center gap-2 self-end rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 min-h-10 py-2 text-xs font-medium text-[#17211B] cursor-pointer">
              <input
                type="checkbox"
                checked={editPublicListed}
                onChange={(e) => setEditPublicListed(e.target.checked)}
                className="h-4 w-4 shrink-0 accent-[#28643B]"
              />
              <span>{bi('Tampilkan di Pencari Mitra Publik', 'Publish to Public Partner Locator')}</span>
            </label>
            <div className="sm:col-span-2">
              <TextField
                id="admin-partner-addr"
                label={bi('Alamat Publik Terverifikasi', 'Verified Public Address')}
                value={editAddress}
                onChange={(e) => setEditAddress(e.target.value)}
              />
            </div>
            <TextField
              id="admin-partner-contact"
              label={bi('Kontak Publik', 'Public Contact')}
              value={editContact}
              onChange={(e) => setEditContact(e.target.value)}
            />
            <TextField
              id="admin-partner-hours"
              label={bi('Jam Operasional', 'Operating Hours')}
              value={editHours}
              onChange={(e) => setEditHours(e.target.value)}
            />
            <TextField
              id="admin-partner-lat"
              label={bi('Latitude', 'Latitude')}
              placeholder="-6.9175"
              value={editLat}
              onChange={(e) => setEditLat(e.target.value)}
            />
            <TextField
              id="admin-partner-lng"
              label={bi('Longitude', 'Longitude')}
              placeholder="107.6191"
              value={editLng}
              onChange={(e) => setEditLng(e.target.value)}
            />
            <div className="sm:col-span-2 flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditingPartnerId(null)}>
                {bi('Batal', 'Cancel')}
              </Button>
              <Button type="submit" variant="primary" size="sm">
                {bi('Simpan Pengaturan Mitra', 'Save Partner Settings')}
              </Button>
            </div>
          </form>
        ) : null}

        <div className="mt-5">
          {partners.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Profil Mitra Tersedia', 'No Provisioned Partner Profiles Yet')}
              description={bi(
                'Setujui pengajuan kemitraan member di atas untuk membuat profil mitra terverifikasi.',
                "Approve a registered member's partner application above to create a verified partner profile."
              )}
            />
          ) : (
            <div className="overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFFF4] text-[#5A695E]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">{bi('Mitra', 'Partner')}</th>
                    <th className="px-4 py-2.5 font-semibold">{bi('Kategori & Kota', 'Tier & City')}</th>
                    <th className="px-4 py-2.5 font-semibold">{bi('Status', 'Status')}</th>
                    <th className="px-4 py-2.5 font-semibold">{bi('Pencari Lokasi Publik', 'Public Locator')}</th>
                    <th className="px-4 py-2.5 font-semibold text-right">{bi('Tindakan', 'Action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE8D0]">
                  {partners.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#17211B]">{p.businessName}</p>
                        <p className="text-[#5A695E]">
                          {p.partnerCode} · {p.email}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-[#5A695E]">
                        {formatPartnerTierLabel(p.partnerTier, language)} · {p.cityProvince}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          tone={p.verificationStatus === 'approved' ? 'success' : 'warning'}
                          label={formatReviewStatusLabel(p.verificationStatus, language)}
                        />
                      </td>
                      <td className="px-4 py-3 text-[#17211B]">
                        {p.isPublicListed ? bi('Ditampilkan', 'Listed') : bi('Privat', 'Private')}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button variant="outline" size="sm" onClick={() => openPartnerEdit(p)}>
                          {bi('Atur', 'Configure')}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
