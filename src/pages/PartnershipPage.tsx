import { CheckCircle2, Clock, Info, RefreshCw, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatPartnerTierLabel,
  getLocalizedPartnershipTiers,
  type AuthenticatedUser,
  type PartnerApplicationRecord,
  type PartnershipTierCode,
} from '../shared/ecosystem';
import {
  formatReviewStatusLabel,
  getLocalizedPartnerCategoryFields,
  validatePrompt3PartnerApplication,
  type Prompt3PartnerApplicationInput,
} from '../shared/portal';
import { PartnershipCard } from '../components/PartnershipCard';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { SelectField, TextAreaField, TextField } from '../components/ui/FormFields';
import { DatabaseStatusBanner } from '../components/ui/StateViews';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useLocalizedCopy } from '../utils/languageContext';
import { apiFetch } from '../utils/sessionClient';

interface PartnershipPageProps {
  initialTier?: PartnershipTierCode;
  authUser?: AuthenticatedUser | null;
  dbConfigured: boolean;
  dbConnected: boolean;
  dbMessage?: string;
}

export function PartnershipPage({
  initialTier,
  authUser,
  dbConfigured,
  dbConnected,
  dbMessage,
}: PartnershipPageProps) {
  const { language, bi } = useLocalizedCopy();
  const formRef = useRef<HTMLDivElement | null>(null);

  const localizedTiers = useMemo(() => getLocalizedPartnershipTiers(language), [language]);
  const tierOptions = useMemo(
    () =>
      localizedTiers.map((t) => ({
        value: t.code,
        label: `${t.title} — ${t.subtitle}`,
      })),
    [localizedTiers]
  );

  const [form, setForm] = useState<Prompt3PartnerApplicationInput>({
    applicantName: authUser?.fullName ?? '',
    applicantMemberId: authUser?.memberId ?? '',
    companyOrStoreName: '',
    email: authUser?.email ?? '',
    phoneWhatsapp: authUser?.phoneWhatsapp ?? '',
    cityProvince: authUser?.customerProfile?.preferredCity ?? '',
    district: '',
    partnershipTier: initialTier ?? '',
    businessSummary: '',
    acceptTerms: false,
    businessDetails: {},
  });
  const [errors, setErrors] = useState<
    Partial<Record<keyof Prompt3PartnerApplicationInput, string>>
  >({});
  const [submitting, setSubmitting] = useState(false);
  const [submitFeedback, setSubmitFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [myApps, setMyApps] = useState<PartnerApplicationRecord[]>([]);
  const [reviseCompany, setReviseCompany] = useState('');
  const [reviseCity, setReviseCity] = useState('');
  const [reviseDistrict, setReviseDistrict] = useState('');
  const [revisePhone, setRevisePhone] = useState('');
  const [reviseSummary, setReviseSummary] = useState('');
  const [resubmitting, setResubmitting] = useState(false);

  const loadMyApplications = useCallback(async () => {
    if (!authUser) {
      setMyApps([]);
      return;
    }
    try {
      const res = await apiFetch('/api/partners/applications/me', { credentials: 'same-origin' });
      if (!res.ok) return;
      const data = await res.json();
      const list: PartnerApplicationRecord[] = Array.isArray(data.items) ? data.items : [];
      setMyApps(list);
      const revApp = list.find((a) => a.reviewStatus === 'revision_required');
      if (revApp) {
        setReviseCompany(revApp.companyOrStoreName);
        setReviseCity(revApp.cityProvince);
        setReviseDistrict(revApp.district ?? '');
        setRevisePhone(revApp.phoneWhatsapp);
        setReviseSummary(revApp.businessSummary);
      }
    } catch {
      // Non-fatal
    }
  }, [authUser]);

  useEffect(() => {
    if (initialTier) {
      setForm((prev) => ({ ...prev, partnershipTier: initialTier }));
    }
  }, [initialTier]);

  useEffect(() => {
    if (authUser) {
      setForm((prev) => ({
        ...prev,
        applicantName: prev.applicantName || authUser.fullName,
        applicantMemberId: authUser.memberId,
        email: prev.email || authUser.email,
        phoneWhatsapp: prev.phoneWhatsapp || authUser.phoneWhatsapp || '',
        cityProvince: prev.cityProvince || authUser.customerProfile?.preferredCity || '',
      }));
    }
    loadMyApplications();
  }, [authUser, loadMyApplications]);

  const handleSelectTier = (tierCode: PartnershipTierCode) => {
    setForm((prev) => ({
      ...prev,
      partnershipTier: tierCode,
      businessDetails: {},
    }));
    setErrors((prev) => ({ ...prev, partnershipTier: undefined, businessDetails: undefined }));
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const activeCategorySpecs = form.partnershipTier
    ? getLocalizedPartnerCategoryFields(form.partnershipTier as PartnershipTierCode, language) ?? []
    : [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitFeedback(null);

    const validation = validatePrompt3PartnerApplication(form);
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      const response = await apiFetch('/api/partners/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(form),
      });
      const data = await response.json();

      if (!response.ok) {
        if (data.errors) {
          setErrors(data.errors);
        }
        setSubmitFeedback({
          type: 'error',
          message:
            data.message ??
            bi(
              'Gagal mengirim pengajuan kemitraan saat ini. Mohon periksa kembali isian formulir Anda.',
              'Unable to submit application right now. Please verify your submission details.'
            ),
        });
        return;
      }

      setSubmitFeedback({
        type: 'success',
        message:
          data.message ??
          bi(
            'Pengajuan berhasil diterima dan masuk antrean tinjauan administratif PT AINK JAYA SEJAHTERA.',
            'Application received and queued for administrative review by PT AINK JAYA SEJAHTERA.'
          ),
      });
      setForm({
        applicantName: authUser?.fullName ?? '',
        applicantMemberId: authUser?.memberId ?? '',
        companyOrStoreName: '',
        email: authUser?.email ?? '',
        phoneWhatsapp: authUser?.phoneWhatsapp ?? '',
        cityProvince: authUser?.customerProfile?.preferredCity ?? '',
        district: '',
        partnershipTier: '',
        businessSummary: '',
        acceptTerms: false,
        businessDetails: {},
      });
      await loadMyApplications();
    } catch {
      setSubmitFeedback({
        type: 'error',
        message: bi(
          'Terjadi kendala jaringan saat mengirim pengajuan kemitraan.',
          'Network error occurred while submitting your partnership application.'
        ),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const latestApp = myApps[0] ?? null;

  const handleResubmitRevision = async (e: React.FormEvent, appId: string) => {
    e.preventDefault();
    setResubmitting(true);
    setSubmitFeedback(null);
    try {
      const res = await apiFetch(`/api/partners/applications/${appId}/resubmit`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          companyOrStoreName: reviseCompany,
          cityProvince: reviseCity,
          district: reviseDistrict,
          phoneWhatsapp: revisePhone,
          businessSummary: reviseSummary,
        }),
      });
      const data = await res.json();
      setSubmitFeedback({
        type: res.ok ? 'success' : 'error',
        message:
          data.message ??
          (res.ok
            ? bi('Revisi pengajuan berhasil dikirim kembali.', 'Revision resubmitted.')
            : bi('Gagal mengirim ulang revisi.', 'Unable to resubmit revision.')),
      });
      if (res.ok) {
        await loadMyApplications();
      }
    } finally {
      setResubmitting(false);
    }
  };

  return (
    <div className="bg-[#FAFFF4] min-h-[75vh] py-10 sm:py-14">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl">
          <p className="text-sm font-semibold text-[#28643B]">
            {bi('Ekosistem Kemitraan DGOINKS', 'DGOINKS Partnership Ecosystem')}
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#17211B] sm:text-4xl">
            {bi(
              'Bertumbuh Bersama Melalui Kolaborasi Terstruktur',
              'Grow Together Through Structured Collaboration'
            )}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-[#5A695E]">
            {bi(
              'PT AINK JAYA SEJAHTERA menata jaringan distribusi melalui empat kategori kemitraan yang saling melengkapi. Ketentuan komersial dan pasokan dibahas secara transparan pada proses peninjauan resmi.',
              'PT AINK JAYA SEJAHTERA organizes distribution across four complementary partnership tiers. Commercial terms, supply terms, and onboarding eligibility are discussed transparently during administrative review—never through speculative promises.'
            )}
          </p>
        </div>

        {/* Signed-in Single Account Lifecycle Tracker */}
        {authUser ? (
          <Card padding="lg" className="mt-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#28643B]">
                  {bi('Perjalanan Akun Tunggal', 'Single-Account Partnership Journey')} ·{' '}
                  <span className="font-mono">{authUser.memberId}</span>
                </p>
                <h2 className="mt-0.5 font-display text-lg font-bold text-[#17211B]">
                  {bi(
                    'CUSTOMER → PENGAJUAN → PENINJAUAN → KEPUTUSAN → AKTIF',
                    'CUSTOMER → APPLICATION SUBMITTED → UNDER REVIEW → DECISION → ACTIVE'
                  )}
                </h2>
                <p className="mt-0.5 text-xs text-[#5A695E]">
                  {bi(
                    'ID Member Anda tetap sama sepanjang proses. Penolakan atau permintaan revisi tidak akan menghapus akun pelanggan Anda.',
                    'Your Member ID stays unchanged throughout the process. Rejections or revision requests never delete your customer account.'
                  )}
                </p>
              </div>
              {latestApp ? (
                <StatusBadge
                  tone={
                    latestApp.reviewStatus === 'approved'
                      ? 'success'
                      : latestApp.reviewStatus === 'rejected'
                        ? 'error'
                        : latestApp.reviewStatus === 'under_review'
                          ? 'info'
                          : 'warning'
                  }
                  label={formatReviewStatusLabel(latestApp.reviewStatus, language)}
                />
              ) : (
                <StatusBadge tone="neutral" label={bi('Customer Terdaftar', 'Registered Customer')} />
              )}
            </div>

            {latestApp ? (
              <div className="mt-4 space-y-3 rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#17211B]">
                    {latestApp.companyOrStoreName} ·{' '}
                    {formatPartnerTierLabel(latestApp.partnershipTier, language)}
                  </span>
                  <span className="tabular-nums text-[#5A695E]">
                    {latestApp.createdAt.slice(0, 10)}
                  </span>
                </div>
                {latestApp.reviewNotes ? (
                  <p className="rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] p-2.5 text-[#17211B]">
                    <strong>{bi('Catatan Admin:', 'Admin Notes:')}</strong> {latestApp.reviewNotes}
                  </p>
                ) : null}

                {latestApp.reviewStatus === 'revision_required' ? (
                  <form
                    onSubmit={(e) => handleResubmitRevision(e, latestApp.id)}
                    className="mt-3 space-y-3 rounded-[12px] border border-[#E7CB97] bg-[#FFF8EB] p-4"
                  >
                    <div className="flex items-center gap-2 font-semibold text-[#8F5810]">
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {bi(
                          'Pengajuan Memerlukan Revisi — Perbarui & Kirim Ulang',
                          'Revision Required — Update & Resubmit'
                        )}
                      </span>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <TextField
                        id="revise-company"
                        label={bi('Nama Toko / Usaha', 'Company / Store Name')}
                        value={reviseCompany}
                        onChange={(e) => setReviseCompany(e.target.value)}
                      />
                      <TextField
                        id="revise-phone"
                        label={bi('WhatsApp / HP', 'WhatsApp / Phone')}
                        value={revisePhone}
                        onChange={(e) => setRevisePhone(e.target.value)}
                      />
                      <TextField
                        id="revise-city"
                        label={bi('Kota & Provinsi', 'City & Province')}
                        value={reviseCity}
                        onChange={(e) => setReviseCity(e.target.value)}
                      />
                      <TextField
                        id="revise-district"
                        label={bi('Kecamatan', 'District')}
                        value={reviseDistrict}
                        onChange={(e) => setReviseDistrict(e.target.value)}
                      />
                    </div>
                    <TextAreaField
                      id="revise-summary"
                      label={bi('Ringkasan Usaha Revisi', 'Revised Business Summary')}
                      rows={3}
                      value={reviseSummary}
                      onChange={(e) => setReviseSummary(e.target.value)}
                    />
                    <div className="flex justify-end">
                      <Button type="submit" variant="primary" size="sm" disabled={resubmitting}>
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {resubmitting
                            ? bi('Mengirim Ulang...', 'Resubmitting...')
                            : bi('Kirim Ulang Revisi untuk Peninjauan', 'Resubmit Revision for Review')}
                        </span>
                      </Button>
                    </div>
                  </form>
                ) : null}
              </div>
            ) : null}
          </Card>
        ) : null}

        {/* Governance Rule Banner */}
        <div className="mt-6 rounded-[16px] border border-[#B9DBA0] bg-[#DDF2C5] px-5 py-4 text-sm text-[#28643B]">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                {bi('Kebijakan Tinjauan Administratif', 'Administrative Review Policy')}
              </p>
              <p className="mt-0.5 leading-relaxed">
                {bi(
                  'Mengirim pengajuan atau mendaftar akun member tidak otomatis memberikan hak kemitraan. Setiap calon Reseller, DGOINKS Hub, Distributor, dan Mitra Strategis wajib melalui verifikasi serta persetujuan admin resmi.',
                  'Submitting an application or registering a member account does not automatically grant partner privileges. Every Reseller, DGOINKS Hub, Distributor, and Strategic Partner requires formal administrative review and non-self approval.'
                )}
              </p>
            </div>
          </div>
        </div>

        {/* 4 Partnership Category Cards */}
        <div className="mt-8 grid gap-6 md:grid-cols-2">
          {localizedTiers.map((tier) => (
            <PartnershipCard
              key={tier.code}
              tier={tier}
              selected={form.partnershipTier === tier.code}
              onApply={handleSelectTier}
            />
          ))}
        </div>

        {/* Application Form */}
        <div ref={formRef} className="mt-12 scroll-mt-24">
          <Card padding="lg">
            <div className="grid gap-8 lg:grid-cols-12">
              <div className="lg:col-span-5 space-y-4">
                <p className="text-sm font-semibold text-[#28643B]">
                  {bi('Formulir Pengajuan Mitra', 'Partner Application')}
                </p>
                <h2 className="font-display text-2xl font-bold text-[#17211B]">
                  {bi('Ajukan Pendaftaran Kemitraan', 'Submit Partnership Application')}
                </h2>
                <p className="text-sm leading-relaxed text-[#5A695E]">
                  {bi(
                    'Lengkapi formulir ini untuk mendaftarkan minat bergabung di ekosistem DGOINKS. Pengajuan akan tercatat dengan status',
                    'Complete this form to register your interest in joining the DGOINKS ecosystem. Applications are stored with status'
                  )}{' '}
                  <span className="font-medium text-[#17211B]">
                    {bi('Menunggu Tinjauan Admin', 'Pending Administrative Review')}
                  </span>
                  .
                </p>

                {authUser ? (
                  <div className="rounded-[14px] border border-[#B9DBA0] bg-[#DDF2C5] px-4 py-3 text-xs text-[#28643B]">
                    {bi('Mengajukan sebagai Member aktif', 'Submitting as signed-in Member')}{' '}
                    <span className="font-mono font-bold">{authUser.memberId}</span> (
                    {authUser.fullName}).{' '}
                    {bi(
                      'Riwayat status pengajuan dapat dipantau langsung di Portal Anda.',
                      'Your status timeline will appear in your Portal.'
                    )}
                  </div>
                ) : null}

                <DatabaseStatusBanner
                  configured={dbConfigured}
                  connected={dbConnected}
                  message={dbMessage}
                />

                <div className="rounded-[14px] bg-[#FAFFF4] border border-[#DCE8D0] p-4 text-xs leading-relaxed text-[#5A695E]">
                  <div className="flex items-start gap-2.5">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#28643B]" aria-hidden="true" />
                    <span>
                      {bi(
                        'Skema kerja sama dan pasokan hanya dibagikan setelah pengajuan diverifikasi oleh tim admin kami.',
                        'Commercial structures and supply terms are shared only upon formal review with verified applicants.'
                      )}
                    </span>
                  </div>
                </div>
              </div>

              <form onSubmit={handleSubmit} noValidate className="lg:col-span-7 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    id="partner-applicant-name"
                    label={bi('Nama Lengkap Pemohon', 'Applicant Full Name')}
                    placeholder={bi('Contoh: Budi Santoso', 'e.g. Budi Santoso')}
                    value={form.applicantName}
                    onChange={(e) => setForm({ ...form, applicantName: e.target.value })}
                    error={errors.applicantName}
                  />
                  <TextField
                    id="partner-member-id"
                    label={bi('ID Member (Opsional)', 'Member ID (Optional)')}
                    placeholder={bi('Contoh: ID00001', 'e.g. ID00001')}
                    value={form.applicantMemberId ?? ''}
                    readOnly={Boolean(authUser?.memberId)}
                    onChange={(e) =>
                      setForm({ ...form, applicantMemberId: e.target.value.toUpperCase() })
                    }
                    error={errors.applicantMemberId}
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    id="partner-company-name"
                    label={bi('Nama Perusahaan / Toko / Hub', 'Company / Store / Hub Name')}
                    placeholder={bi('Contoh: Toko Sehat Nusantara', 'e.g. Toko Sehat Nusantara')}
                    value={form.companyOrStoreName}
                    onChange={(e) => setForm({ ...form, companyOrStoreName: e.target.value })}
                    error={errors.companyOrStoreName}
                  />
                  <SelectField
                    id="partner-tier"
                    label={bi('Kategori Kemitraan', 'Partnership Category')}
                    placeholder={bi('Pilih kategori kemitraan...', 'Select a category...')}
                    options={tierOptions}
                    value={form.partnershipTier}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        partnershipTier: e.target.value as PartnershipTierCode,
                        businessDetails: {},
                      })
                    }
                    error={errors.partnershipTier}
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    id="partner-email"
                    type="email"
                    label={bi('Alamat Email', 'Email Address')}
                    placeholder="nama@perusahaan.com"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    error={errors.email}
                  />
                  <TextField
                    id="partner-whatsapp"
                    type="tel"
                    label={bi('Nomor WhatsApp / Telepon', 'WhatsApp / Mobile Number')}
                    placeholder="+62 812 xxxx xxxx"
                    value={form.phoneWhatsapp}
                    onChange={(e) => setForm({ ...form, phoneWhatsapp: e.target.value })}
                    error={errors.phoneWhatsapp}
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    id="partner-city"
                    label={bi('Kota & Provinsi', 'City & Province')}
                    placeholder={bi('Contoh: Bandung, Jawa Barat', 'e.g. Bandung, Jawa Barat')}
                    value={form.cityProvince}
                    onChange={(e) => setForm({ ...form, cityProvince: e.target.value })}
                    error={errors.cityProvince}
                  />
                  <TextField
                    id="partner-district"
                    label={bi('Kecamatan / Area', 'District / Sub-district')}
                    placeholder={bi('Contoh: Antapani', 'e.g. Antapani')}
                    value={form.district}
                    onChange={(e) => setForm({ ...form, district: e.target.value })}
                    error={errors.district}
                  />
                </div>

                {/* Category-Specific Operational Readiness Fields */}
                {activeCategorySpecs.length > 0 ? (
                  <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-3">
                    <p className="text-xs font-semibold text-[#28643B]">
                      {bi(
                        'Detail Kesiapan Khusus Kategori',
                        'Category-Specific Readiness Details'
                      )}
                    </p>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {activeCategorySpecs.map((spec) => (
                        <TextField
                          key={spec.key}
                          id={`partner-detail-${spec.key}`}
                          label={spec.label}
                          placeholder={spec.placeholder}
                          value={(form.businessDetails ?? {})[spec.key] ?? ''}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              businessDetails: {
                                ...(prev.businessDetails ?? {}),
                                [spec.key]: e.target.value,
                              },
                            }))
                          }
                        />
                      ))}
                    </div>
                    {errors.businessDetails ? (
                      <p className="text-xs text-[#9F303F]">{errors.businessDetails}</p>
                    ) : null}
                  </div>
                ) : null}

                <TextAreaField
                  id="partner-summary"
                  label={bi(
                    'Latar Belakang Usaha & Kapasitas Distribusi',
                    'Business Background & Distribution Capacity'
                  )}
                  rows={4}
                  placeholder={bi(
                    'Jelaskan pengalaman ritel/distribusi, kesiapan ruang penyimpanan, cakupan wilayah, atau lingkup kolaborasi Anda...',
                    'Describe your retail presence, storage suitability, regional coverage, or institutional collaboration scope...'
                  )}
                  value={form.businessSummary}
                  onChange={(e) => setForm({ ...form, businessSummary: e.target.value })}
                  error={errors.businessSummary}
                />

                <div className="space-y-1">
                  <label className="flex items-start gap-2.5 text-xs leading-relaxed text-[#5A695E] cursor-pointer">
                    <input
                      id="partner-accept-terms"
                      type="checkbox"
                      checked={form.acceptTerms}
                      onChange={(e) => setForm({ ...form, acceptTerms: e.target.checked })}
                      className="mt-0.5 h-4 w-4 accent-[#28643B]"
                    />
                    <span>
                      {bi(
                        'Saya menyatakan data pengajuan ini benar dan menyetujui kebijakan tinjauan administratif serta kepatuhan kemitraan PT AINK JAYA SEJAHTERA.',
                        "I confirm this application information is accurate and agree to PT AINK JAYA SEJAHTERA's administrative review and partnership compliance policy."
                      )}
                    </span>
                  </label>
                  {errors.acceptTerms ? (
                    <p className="text-xs text-[#9F303F]">{errors.acceptTerms}</p>
                  ) : null}
                </div>

                {submitFeedback ? (
                  <div
                    role="status"
                    className={`rounded-[12px] border px-4 py-3 text-sm ${
                      submitFeedback.type === 'success'
                        ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#28643B]'
                        : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{submitFeedback.message}</span>
                    </div>
                  </div>
                ) : null}

                <div className="pt-2">
                  <Button type="submit" variant="primary" size="lg" disabled={submitting}>
                    {submitting
                      ? bi('Mengirim Pengajuan...', 'Submitting Application...')
                      : bi('Kirim Pengajuan untuk Ditinjau', 'Submit Application for Review')}
                  </Button>
                </div>
              </form>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
