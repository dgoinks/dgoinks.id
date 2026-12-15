import {
  CheckCircle2,
  Clock,
  Info,
  RefreshCw,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatCurrencyAmount,
  getLocalizedPartnershipTiers,
  type AppRoute,
  type AuthenticatedUser,
  type PartnerApplicationRecord,
  type PartnershipTierCode,
} from '../shared/ecosystem';
import {
  getLocalizedPartnerCategoryFields,
  validatePrompt3PartnerApplication,
  type Prompt3PartnerApplicationInput,
} from '../shared/portal';
import { AFFILIATE_RESELLER_REGISTRATION_FEE_IDR } from '../shared/unifiedPartnership';
import {
  DGOINKS_HUB_PACKAGE_NAME,
  DGOINKS_HUB_PACKAGE_PRICE_IDR,
  DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR,
} from '../shared/dgoinksHubPackage';
import {
  HUB_OPERATIONAL_STATUSES,
  formatHubOperationalStatusLabel,
} from '../shared/dgoinksHub';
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
  onNavigate?: (route: AppRoute) => void;
}

export function PartnershipPage({
  initialTier,
  authUser,
  dbConfigured,
  dbConnected,
  dbMessage,
  onNavigate,
}: PartnershipPageProps) {
  const { language, bi } = useLocalizedCopy();
  const formRef = useRef<HTMLDivElement | null>(null);
  const packageFlowRef = useRef<HTMLDivElement | null>(null);
  const hubFlowRef = useRef<HTMLDivElement | null>(null);

  const localizedTiers = useMemo(() => getLocalizedPartnershipTiers(language), [language]);
  const nonResellerTierOptions = useMemo(
    () =>
      localizedTiers
        .filter((t) => t.code !== 'reseller' && t.code !== 'dgoinks_hub')
        .map((t) => ({
          value: t.code,
          label: `${t.title} — ${t.subtitle}`,
        })),
    [localizedTiers]
  );

  // DGOINKS Hub Single-Account Application State
  const [hubStatusData, setHubStatusData] = useState<any | null>(null);
  const [hubPackageConfig, setHubPackageConfig] = useState<{
    configured: boolean;
    items: Array<{
      id: string;
      sku: string;
      productName: string;
      unitLabel: string;
      quantity: number;
      lineTotalValue: number;
    }>;
  } | null>(null);
  const [hubOwnerName, setHubOwnerName] = useState(authUser?.fullName ?? '');
  const [hubName, setHubName] = useState('');
  const [hubStreetAddress, setHubStreetAddress] = useState('');
  const [hubCityProvince, setHubCityProvince] = useState(
    authUser?.customerProfile?.preferredCity ?? ''
  );
  const [hubDistrict, setHubDistrict] = useState('');
  const [hubPostalCode, setHubPostalCode] = useState('');
  const [hubOperationalPhone, setHubOperationalPhone] = useState(authUser?.phoneWhatsapp ?? '');
  const [hubEmail, setHubEmail] = useState(authUser?.email ?? '');
  const [hubOperatingHours, setHubOperatingHours] = useState('Senin - Sabtu 08:30 - 17:00 WIB');
  const [hubServiceArea, setHubServiceArea] = useState('');
  const [hubStorageCapacityNote, setHubStorageCapacityNote] = useState('');
  const [hubDocRefsText, setHubDocRefsText] = useState('KTP Penanggung Jawab, Foto Lokasi Hub');
  const [hubBusinessSummary, setHubBusinessSummary] = useState('');
  const [hubAcceptTerms, setHubAcceptTerms] = useState(false);
  const [hubSubmitting, setHubSubmitting] = useState(false);
  const [hubFeedback, setHubFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // Legacy starter-stock reseller package registration state removed in favor of Zero-Stock Affiliate Reseller (Portal -> Kemitraan Saya)

  // Institutional/Supplier form state
  const [form, setForm] = useState<Prompt3PartnerApplicationInput>({
    applicantName: authUser?.fullName ?? '',
    applicantMemberId: authUser?.memberId ?? '',
    companyOrStoreName: '',
    email: authUser?.email ?? '',
    phoneWhatsapp: authUser?.phoneWhatsapp ?? '',
    cityProvince: authUser?.customerProfile?.preferredCity ?? '',
    district: '',
    partnershipTier: initialTier && initialTier !== 'reseller' ? initialTier : '',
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

  const loadHubStatus = useCallback(async () => {
    try {
      const pkgRes = await apiFetch('/api/hub/package-config', { credentials: 'same-origin' }).catch(
        () => null
      );
      if (pkgRes && pkgRes.ok) {
        const pkgJson = await pkgRes.json();
        setHubPackageConfig({
          configured: Boolean(pkgJson.configured),
          items: Array.isArray(pkgJson.items) ? pkgJson.items : [],
        });
      }
    } catch {
      // Non-fatal
    }

    if (!authUser) {
      setHubStatusData(null);
      return;
    }
    try {
      const res = await apiFetch('/api/hub/me/status', { credentials: 'same-origin' });
      if (!res.ok) return;
      const json = await res.json();
      setHubStatusData(json);
      if (json.application && json.operationalStatus === 'REVISION_REQUIRED') {
        const app = json.application;
        let details: Record<string, any> = {};
        try {
          details = app.businessDetailsJson ? JSON.parse(app.businessDetailsJson) : {};
        } catch {
          details = {};
        }
        setHubOwnerName(details.ownerName || app.applicantName || authUser.fullName);
        setHubName(details.hubName || app.companyOrStoreName || '');
        setHubStreetAddress(details.streetAddress || '');
        setHubCityProvince(app.cityProvince || '');
        setHubDistrict(app.district || '');
        setHubPostalCode(details.postalCode || '');
        setHubOperationalPhone(details.operationalPhone || app.phoneWhatsapp || '');
        setHubEmail(app.email || authUser.email);
        setHubOperatingHours(details.operatingSchedule || 'Senin - Sabtu 08:30 - 17:00 WIB');
        setHubServiceArea(details.serviceArea || '');
        setHubStorageCapacityNote(details.storageCapacityDesc || '');
        setHubDocRefsText(
          Array.isArray(details.documentReferences)
            ? details.documentReferences.join(', ')
            : 'KTP Penanggung Jawab, Foto Lokasi Hub'
        );
        setHubBusinessSummary(app.businessSummary || '');
      }
    } catch {
      // Non-fatal
    }
  }, [authUser]);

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
    if (initialTier === 'dgoinks_hub') {
      hubFlowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (initialTier && initialTier !== 'reseller') {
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
      setHubOwnerName((prev) => prev || authUser.fullName);
      setHubOperationalPhone((prev) => prev || authUser.phoneWhatsapp || '');
      setHubEmail((prev) => prev || authUser.email);
      setHubCityProvince((prev) => prev || authUser.customerProfile?.preferredCity || '');
    }
    loadMyApplications();
    loadHubStatus();
  }, [authUser, loadMyApplications, loadHubStatus]);

  const handleSelectTier = (tierCode: PartnershipTierCode) => {
    if (tierCode === 'reseller') {
      packageFlowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (tierCode === 'dgoinks_hub') {
      hubFlowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    setForm((prev) => ({
      ...prev,
      partnershipTier: tierCode,
      businessDetails: {},
    }));
    setErrors((prev) => ({ ...prev, partnershipTier: undefined, businessDetails: undefined }));
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSubmitHubApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    setHubFeedback(null);
    if (!authUser) {
      setHubFeedback({
        type: 'error',
        message: bi(
          'Silakan daftar atau masuk menggunakan akun pelanggan Anda terlebih dahulu agar Member ID tunggal tetap terjaga.',
          'Please register or sign in first to keep your single Member ID.'
        ),
      });
      return;
    }

    setHubSubmitting(true);
    try {
      const res = await apiFetch('/api/hub/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          ownerName: hubOwnerName,
          hubName,
          streetAddress: hubStreetAddress,
          cityProvince: hubCityProvince,
          district: hubDistrict,
          postalCode: hubPostalCode,
          operationalPhone: hubOperationalPhone,
          email: hubEmail,
          operatingHours: hubOperatingHours,
          serviceArea: hubServiceArea || `${hubDistrict}, ${hubCityProvince}`,
          storageCapacityNote: hubStorageCapacityNote,
          documentReferences: hubDocRefsText
            .split(/[\n,]+/)
            .map((d) => d.trim())
            .filter(Boolean),
          businessSummary: hubBusinessSummary,
          acceptTerms: hubAcceptTerms,
        }),
      });
      const json = await res.json();
      setHubFeedback({
        type: res.ok ? 'success' : 'error',
        message:
          json.message ??
          (res.ok
            ? bi('Pengajuan DGOINKS Hub berhasil dikirim.', 'DGOINKS Hub application submitted.')
            : bi('Gagal mengirim pengajuan DGOINKS Hub.', 'Failed to submit Hub application.')),
      });
      if (res.ok) {
        await loadHubStatus();
        await loadMyApplications();
      }
    } catch {
      setHubFeedback({
        type: 'error',
        message: bi('Terjadi kendala jaringan saat mengirim pengajuan Hub.', 'Network error submitting Hub application.'),
      });
    } finally {
      setHubSubmitting(false);
    }
  };

  // Deprecated stock reseller registration & package proof handlers removed (Zero-Stock Affiliate uses /portal -> Kemitraan Saya).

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
        if (data.errors) setErrors(data.errors);
        setSubmitFeedback({
          type: 'error',
          message:
            data.message ??
            bi(
              'Gagal mengirim pengajuan kemitraan saat ini. Mohon periksa kembali isian formulir Anda.',
              'Unable to submit application right now.'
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
            'Application received and queued for administrative review.'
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
        message: bi('Terjadi kendala jaringan saat mengirim pengajuan kemitraan.', 'Network error submitting application.'),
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
        message: data.message ?? bi('Revisi dikirim.', 'Revision resubmitted.'),
      });
      if (res.ok) await loadMyApplications();
    } finally {
      setResubmitting(false);
    }
  };

  return (
    <div className="bg-[#FAFFF4] min-h-[75vh] py-10 sm:py-14">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="max-w-3xl">
          <p className="text-sm font-semibold text-[#174B3D]">
            {bi('Pendaftaran Affiliate Reseller & Kemitraan DGOINKS', 'DGOINKS Affiliate Reseller & Partnership Registration')}
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#171A18] sm:text-4xl">
            {bi(
              'Affiliate Reseller Tanpa Stok dengan Akun & ID Member Tunggal',
              'Zero-Stock Affiliate Reseller with Your Single Member ID'
            )}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-[#68716B]">
            {bi(
              'Setiap Affiliate Reseller DGOINKS menggunakan akun pelanggan dan ID Member tunggal (misal ID00001) tanpa kewajiban membeli stok produk fisik. Anda mempromosikan produk resmi perusahaan melalui link Affiliate unik & QR Code, dan memperoleh komisi 5% dari penjualan bersih yang memenuhi syarat.',
              'Every DGOINKS Affiliate Reseller uses their single Member ID (e.g. ID00001) without mandatory inventory purchases. Share official links & QR codes and earn a 5% net commission from PT AINK JAYA SEJAHTERA.'
            )}
          </p>
        </div>

        {authUser && latestApp && latestApp.reviewStatus === 'revision_required' ? (
          <Card padding="lg">
            <form
              onSubmit={(e) => handleResubmitRevision(e, latestApp.id)}
              className="space-y-3 rounded-[12px] border border-[#E7CB97] bg-[#FFF8EB] p-4"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-[#8F5810]">
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>{bi('Pengajuan Memerlukan Revisi', 'Revision Required — Update & Resubmit')}</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField
                  id="revise-company"
                  label={bi('Nama Toko / Usaha', 'Store Name')}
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
                label={bi('Ringkasan Usaha Revisi', 'Revised Summary')}
                rows={2}
                value={reviseSummary}
                onChange={(e) => setReviseSummary(e.target.value)}
              />
              <Button type="submit" variant="primary" size="sm" disabled={resubmitting}>
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{resubmitting ? bi('Mengirim...', 'Sending...') : bi('Kirim Ulang Revisi', 'Resubmit')}</span>
              </Button>
            </form>
          </Card>
        ) : null}

        {/* ================================================================= */}
        {/* C. AFFILIATE RESELLER TANPA STOK (BIAYA PENDAFTARAN Rp50.000)      */}
        {/* ================================================================= */}
        <section id="daftar-affiliate" ref={packageFlowRef} className="scroll-mt-24">
          <Card padding="lg" className="border-[#B9DBA0] bg-[#FFFFFF]">
            <div className="grid gap-8 lg:grid-cols-12 items-start">
              <div className="lg:col-span-6 space-y-4">
                <p className="text-xs font-bold uppercase tracking-wider text-[#174B3D]">
                  {bi('Program Resmi Affiliate Reseller Tanpa Stok', 'Official Zero-Stock Affiliate Reseller')}
                </p>
                <h2 className="font-display text-2xl font-bold text-[#171A18]">
                  {bi(
                    'Pendaftaran Affiliate Reseller — Rp50.000 (Sekali Aktivasi)',
                    'Affiliate Reseller Registration — Rp50,000 One-Time Fee'
                  )}
                </h2>
                <p className="text-sm leading-relaxed text-[#68716B]">
                  {bi(
                    'Model Affiliate Reseller DGOINKS sepenuhnya tanpa stok, tanpa gudang pribadi, tanpa keharusan beli paket produk, tanpa downline/MLM, dan tanpa biaya komisi perekrutan.',
                    'DGOINKS Affiliate Reseller operates purely without inventory, warehouses, stock starter packages, downlines, or recruitment commissions.'
                  )}
                </p>

                <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[#68716B]">{bi('Biaya Pendaftaran Resmi:', 'Official Registration Fee:')}</span>
                    <span className="font-mono text-base font-extrabold text-[#174B3D] tabular-nums">
                      {formatCurrencyAmount(AFFILIATE_RESELLER_REGISTRATION_FEE_IDR, 'IDR')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#68716B]">{bi('Komisi Referral Langsung:', 'Direct Referral Commission:')}</span>
                    <span className="font-semibold text-[#174B3D]">
                      {bi('5% dari penjualan bersih memenuhi syarat', '5% of net eligible product sales')}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#68716B]">{bi('Pembayar Komisi:', 'Commission Funded By:')}</span>
                    <span className="font-semibold text-[#171A18]">PT AINK JAYA SEJAHTERA</span>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6 space-y-4">
                <div className="rounded-[16px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#174B3D]">
                    {bi('Alur 4 Gerbang Resmi Aktivasi Affiliate', '4-Gate Official Activation Workflow')}
                  </p>
                  <ol className="space-y-2 text-xs text-[#171A18]">
                    <li className="flex items-start gap-2.5">
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#174B3D] font-mono text-[11px] font-bold text-[#FFFFFF]">
                        1
                      </span>
                      <span>
                        <strong>{bi('Pengajuan & Persetujuan Awal Admin:', 'Submit & Initial Admin Approval:')}</strong>{' '}
                        {bi(
                          'Ajukan melalui Portal → Kemitraan Saya. Pembayaran Rp50.000 terkunci hingga Admin menyetujui pengajuan awal.',
                          'Submit via Portal → My Partnerships. The Rp50,000 fee stays locked until Admin grants initial approval.'
                        )}
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#174B3D] font-mono text-[11px] font-bold text-[#FFFFFF]">
                        2
                      </span>
                      <span>
                        <strong>{bi('Pembayaran Biaya Pendaftaran Rp50.000:', 'Rp50,000 Registration Payment:')}</strong>{' '}
                        {bi(
                          'Setelah persetujuan awal, selesaikan pembayaran dan unggah referensi bukti transfer resmi.',
                          'Once initially approved, settle Rp50,000 and submit payment proof.'
                        )}
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#174B3D] font-mono text-[11px] font-bold text-[#FFFFFF]">
                        3
                      </span>
                      <span>
                        <strong>{bi('Verifikasi Keuangan Perusahaan:', 'Finance Payment Verification:')}</strong>{' '}
                        {bi(
                          'Tim Finance/Super Admin memverifikasi pelunasan menjadi terverifikasi sebelum akun diaktifkan.',
                          'Finance/Super Admin verifies funds before account activation.'
                        )}
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#8FD85B] font-mono text-[11px] font-bold text-[#171A18]">
                        4
                      </span>
                      <span>
                        <strong>{bi('Aktivasi Virtual Office Affiliate:', 'Virtual Office Activation:')}</strong>{' '}
                        {bi(
                          'Admin menekan Aktifkan Akun Affiliate. Virtual Office, Link Referral unik, dan Dompet Komisi langsung aktif pada ID Member tunggal Anda.',
                          'Admin triggers activation, unlocking your Virtual Office, referral links, and wallet on your single Member ID.'
                        )}
                      </span>
                    </li>
                  </ol>
                </div>

                {authUser ? (
                  <div className="rounded-[14px] border border-[#B9DBA0] bg-[#EAF6E5] p-4 space-y-3">
                    <p className="text-xs text-[#174B3D]">
                      {bi('Akun Tunggal Terhubung:', 'Connected Single Account:')}{' '}
                      <strong className="font-mono">{authUser.memberId}</strong> · {authUser.fullName}
                    </p>
                    <DatabaseStatusBanner
                      configured={dbConfigured}
                      connected={dbConnected}
                      message={dbMessage}
                    />
                    {onNavigate ? (
                      <Button
                        variant="primary"
                        size="lg"
                        className="w-full"
                        onClick={() => onNavigate('portal')}
                      >
                        {bi(
                          'Buka Portal → Kemitraan Saya (Daftar Affiliate)',
                          'Open Portal → My Partnerships (Apply Now)'
                        )}
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <div className="rounded-[14px] border border-[#E7CB97] bg-[#FFF8EB] p-4 space-y-3 text-xs text-[#8F5810]">
                    <p className="font-semibold flex items-center gap-2">
                      <UserPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        {bi(
                          'Langkah Wajib: Masuk atau Buat Akun Member Tunggal Dahulu',
                          'Required First Step: Sign In or Register a Member Account'
                        )}
                      </span>
                    </p>
                    <p className="leading-relaxed">
                      {bi(
                        'Setelah masuk, buka menu Kemitraan Saya untuk mengajukan pendaftaran Affiliate Reseller Rp50.000 dengan ID Member yang sama.',
                        'Once signed in, open My Partnerships to submit your Rp50,000 Affiliate Reseller application.'
                      )}
                    </p>
                    {onNavigate ? (
                      <div className="flex flex-wrap gap-2">
                        <Button variant="primary" size="sm" onClick={() => onNavigate('register')}>
                          {bi('Buat Akun Member', 'Create Member Account')}
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => onNavigate('login')}>
                          {bi('Masuk Akun Saya', 'Sign In')}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            </div>
          </Card>
        </section>

        {/* Governance Rule Banner */}
        <div className="rounded-[16px] border border-[#B9DBA0] bg-[#DDF2C5] px-5 py-4 text-sm text-[#28643B]">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                {bi('Kebijakan Kemitraan Non-Reseller & Tata Kelola Resmi', 'Other Partnership Tiers & Governance')}
              </p>
              <p className="mt-0.5 leading-relaxed">
                {bi(
                  'Untuk pengajuan DGOINKS Hub gunakan formulir khusus di bawah, dan untuk pengajuan Supplier gunakan formulir kemitraan Supplier.',
                  'For DGOINKS Hub applications use the dedicated Hub section below, and for Supplier applications use the Supplier partnership form.'
                )}
              </p>
            </div>
          </div>
        </div>

        {/* 4 Partnership Category Cards */}
        <div className="grid gap-6 md:grid-cols-2">
          {localizedTiers.map((tier) => (
            <PartnershipCard
              key={tier.code}
              tier={tier}
              selected={form.partnershipTier === tier.code}
              onApply={handleSelectTier}
            />
          ))}
        </div>

        {/* ================================================================= */}
        {/* D. PENDAFTARAN RESMI DGOINKS HUB (SINGLE ACCOUNT ID00001+)        */}
        {/* ================================================================= */}
        <section id="daftar-hub" ref={hubFlowRef} className="scroll-mt-24">
          <Card padding="lg" className="border-[#B9DBA0] bg-[#FFFFFF]">
            <div className="grid gap-8 lg:grid-cols-12">
              <div className="lg:col-span-5 space-y-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#174B3D]">
                  {bi('Mitra Operasional Resmi', 'Official Operational Partner')}
                </p>
                <h2 className="font-display text-2xl font-bold text-[#171A18]">
                  {bi('Daftar Menjadi DGOINKS Hub', 'Register as a DGOINKS Hub')}
                </h2>
                <p className="text-xs leading-relaxed text-[#5A695E]">
                  {bi(
                    'DGOINKS Hub berfungsi sebagai titik distribusi, mini warehouse, Pickup Point, pemenuhan Dropship reseller, penjualan POS langsung, serta layanan konsultasi & training center (bila diaktifkan perusahaan).',
                    'DGOINKS Hub serves as an official distribution hub, mini warehouse, Pickup Point, reseller dropship fulfillment center, direct POS outlet, and consultation desk.'
                  )}
                </p>

                <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3.5 text-xs text-[#28643B] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-[#17211B]">{DGOINKS_HUB_PACKAGE_NAME}</p>
                    <span className="font-mono font-bold text-[#174B3D] tabular-nums">
                      {formatCurrencyAmount(DGOINKS_HUB_PACKAGE_PRICE_IDR, 'IDR')}
                    </span>
                  </div>
                  <p className="leading-relaxed text-[#5A695E]">
                    {bi(
                      `Satu paket tunggal dengan nilai produk resmi Rp${DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR.toLocaleString('id-ID')}. Tidak ada varian Starter/Standard/Premium, tanpa biaya pendaftaran/aktivasi tambahan, dan tanpa biaya perpanjangan bulanan/tahunan. Tagihan diterbitkan setelah verifikasi awal Admin (batas 30 hari).`,
                      `Single official package with Rp${DGOINKS_HUB_PACKAGE_PRODUCT_VALUE_IDR.toLocaleString('id-ID')} retail product value. Zero extra registration, activation, or recurring fees. Invoice issued only after initial Admin verification (30-day window).`
                    )}
                  </p>
                  {hubPackageConfig && hubPackageConfig.items.length > 0 ? (
                    <div className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-1.5 divide-y divide-[#DCE8D0]/60 text-[11px]">
                      {hubPackageConfig.items.map((it) => (
                        <div key={it.id} className="flex items-center justify-between gap-2 py-1">
                          <span className="text-[#17211B]">
                            <strong className="font-mono">{it.sku}</strong> · {it.productName} ({it.quantity}x)
                          </span>
                          <span className="font-mono font-semibold text-[#174B3D] tabular-nums">
                            {formatCurrencyAmount(it.lineTotalValue, 'IDR')}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {authUser && onNavigate ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onNavigate('portal')}
                      className="w-full whitespace-nowrap"
                    >
                      {bi(
                        'Ajukan & Kelola via Kemitraan Saya (10-Tahap Lengkap)',
                        'Apply & Manage in My Partnerships (Full 10-Stage Flow)'
                      )}
                    </Button>
                  ) : null}
                </div>

                {authUser ? (
                  <div className="rounded-[14px] border border-[#B9DBA0] bg-[#EAF6E5] p-4 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#174B3D]">
                        {authUser.memberId} · {authUser.fullName}
                      </span>
                      <StatusBadge
                        tone={
                          ['ACTIVE', 'APPROVED'].includes(hubStatusData?.operationalStatus ?? 'CUSTOMER')
                            ? 'success'
                            : ['SUSPENDED', 'TERMINATED'].includes(
                                  hubStatusData?.operationalStatus ?? ''
                                )
                              ? 'error'
                              : 'warning'
                        }
                        label={formatHubOperationalStatusLabel(
                          hubStatusData?.operationalStatus ?? 'CUSTOMER'
                        )}
                      />
                    </div>
                    <p className="text-[11px] text-[#5A695E]">
                      {bi(
                        'Menggunakan akun dan ID Member tunggal yang sudah terdaftar. Pengajuan disetujui admin → lengkapi konfigurasi → aktivasi ACTIVE.',
                        'Uses your single existing account and Member ID.'
                      )}
                    </p>
                    <div className="flex flex-wrap gap-1 pt-1">
                      {HUB_OPERATIONAL_STATUSES.slice(0, 6).map((st) => {
                        const active = (hubStatusData?.operationalStatus ?? 'CUSTOMER') === st;
                        return (
                          <span
                            key={st}
                            className={`rounded-[6px] border px-2 py-0.5 text-[10px] font-semibold ${
                              active
                                ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                                : 'border-[#DCE8D0] bg-[#FFFFFF] text-[#5A695E]'
                            }`}
                          >
                            {st}
                          </span>
                        );
                      })}
                    </div>

                    {hubStatusData?.application?.reviewNotes ? (
                      <p className="rounded-[8px] border border-[#D8C49A] bg-[#FFF5DD] p-2 text-[11px] text-[#664A12]">
                        Catatan Admin: {hubStatusData.application.reviewNotes}
                      </p>
                    ) : null}

                    {['APPROVED', 'ACTIVE'].includes(hubStatusData?.operationalStatus ?? '') &&
                    onNavigate ? (
                      <div className="pt-1">
                        <Button variant="primary" size="sm" onClick={() => onNavigate('portal')}>
                          {bi('Buka Workspace DGOINKS Hub', 'Open DGOINKS Hub Workspace')}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="rounded-[14px] border border-[#E7CB97] bg-[#FFF8EB] p-4 text-xs text-[#8F5810] space-y-2">
                    <p className="font-semibold">
                      {bi('Login atau Buat Akun Terlebih Dahulu', 'Sign In or Register First')}
                    </p>
                    <p>
                      {bi(
                        'Calon DGOINKS Hub wajib masuk menggunakan akun pelanggan agar tidak membuat akun ganda.',
                        'Applicants must sign in with their customer account so a single Member ID is used.'
                      )}
                    </p>
                    {onNavigate ? (
                      <div className="flex flex-wrap gap-2">
                        <Button variant="primary" size="sm" onClick={() => onNavigate('register')}>
                          {bi('Buat Akun Pelanggan', 'Register Account')}
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => onNavigate('login')}>
                          {bi('Masuk Akun', 'Sign In')}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>

              <form onSubmit={handleSubmitHubApplication} className="lg:col-span-7 space-y-4">
                {hubStatusData?.operationalStatus === 'REVISION_REQUIRED' ? (
                  <div className="rounded-[12px] border border-[#D8C49A] bg-[#FFF5DD] p-3 text-xs text-[#664A12]">
                    {bi(
                      'Pengajuan Hub memerlukan revisi. Perbarui data di bawah dan kirim ulang.',
                      'Revision requested. Please update the fields below and resubmit.'
                    )}
                  </div>
                ) : null}

                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    id="hub-app-owner"
                    label={bi('Nama Pemilik / Penanggung Jawab *', 'Owner / PIC Name *')}
                    value={hubOwnerName}
                    onChange={(e) => setHubOwnerName(e.target.value)}
                  />
                  <TextField
                    id="hub-app-name"
                    label={bi('Nama DGOINKS Hub *', 'DGOINKS Hub Name *')}
                    placeholder={bi('Contoh: DGOINKS Hub Bandung Selatan', 'e.g. DGOINKS Hub South Bandung')}
                    value={hubName}
                    onChange={(e) => setHubName(e.target.value)}
                  />
                  <TextField
                    id="hub-app-phone"
                    label={bi('Nomor Telepon & Kontak Operasional *', 'Operational Phone / WhatsApp *')}
                    placeholder="+62 812..."
                    value={hubOperationalPhone}
                    onChange={(e) => setHubOperationalPhone(e.target.value)}
                  />
                  <TextField
                    id="hub-app-email"
                    type="email"
                    label={bi('Email Kontak Operasional *', 'Operational Email *')}
                    value={hubEmail}
                    onChange={(e) => setHubEmail(e.target.value)}
                  />
                </div>

                <TextField
                  id="hub-app-street"
                  label={bi('Alamat Lengkap Lokasi DGOINKS Hub *', 'Complete Physical Hub Address *')}
                  placeholder={bi('Jalan, nomor ruko/gedung, patokan', 'Street address, unit number, landmark')}
                  value={hubStreetAddress}
                  onChange={(e) => setHubStreetAddress(e.target.value)}
                />

                <div className="grid gap-4 sm:grid-cols-3">
                  <TextField
                    id="hub-app-city"
                    label={bi('Kota & Provinsi *', 'City & Province *')}
                    value={hubCityProvince}
                    onChange={(e) => setHubCityProvince(e.target.value)}
                  />
                  <TextField
                    id="hub-app-district"
                    label={bi('Kecamatan / Area *', 'District *')}
                    value={hubDistrict}
                    onChange={(e) => setHubDistrict(e.target.value)}
                  />
                  <TextField
                    id="hub-app-postal"
                    label={bi('Kode Pos', 'Postal Code')}
                    value={hubPostalCode}
                    onChange={(e) => setHubPostalCode(e.target.value)}
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    id="hub-app-hours"
                    label={bi('Jam Operasional Hub *', 'Operating Hours *')}
                    value={hubOperatingHours}
                    onChange={(e) => setHubOperatingHours(e.target.value)}
                  />
                  <TextField
                    id="hub-app-area"
                    label={bi('Cakupan Area Layanan', 'Service Coverage Area')}
                    placeholder={bi('Misal: Bandung Raya & Cimahi', 'e.g. Greater Bandung')}
                    value={hubServiceArea}
                    onChange={(e) => setHubServiceArea(e.target.value)}
                  />
                </div>

                <TextField
                  id="hub-app-storage"
                  label={bi('Kesiapan Ruang Mini Warehouse & Pickup Point *', 'Mini Warehouse & Pickup Capacity *')}
                  placeholder={bi('Misal: Ruang AC 20m², rak stok kering, area serah terima pickup', 'e.g. 20m² storage + pickup counter')}
                  value={hubStorageCapacityNote}
                  onChange={(e) => setHubStorageCapacityNote(e.target.value)}
                />

                <TextField
                  id="hub-app-docs"
                  label={bi('Referensi Dokumen Pendukung (Pisahkan koma) *', 'Supporting Document References *')}
                  placeholder={bi('KTP Penanggung Jawab, NPWP, NIB, Foto Lokasi Hub', 'ID Card, Business License, Location Photo URL')}
                  value={hubDocRefsText}
                  onChange={(e) => setHubDocRefsText(e.target.value)}
                />

                <TextAreaField
                  id="hub-app-summary"
                  label={bi('Ringkasan Kesiapan Operasional & Layanan Hub (Min 15 karakter) *', 'Hub Operational Summary *')}
                  rows={3}
                  value={hubBusinessSummary}
                  onChange={(e) => setHubBusinessSummary(e.target.value)}
                />

                <label className="flex items-start gap-2.5 text-xs leading-relaxed text-[#5A695E] cursor-pointer">
                  <input
                    id="hub-app-terms"
                    type="checkbox"
                    checked={hubAcceptTerms}
                    onChange={(e) => setHubAcceptTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#174B3D]"
                  />
                  <span>
                    {bi(
                      'Saya menyetujui ketentuan tata kelola DGOINKS Hub PT AINK JAYA SEJAHTERA dan memahami bahwa peran DGOINKS Hub serta operasional hanya aktif setelah persetujuan dan aktivasi resmi Administrator.',
                      'I agree to DGOINKS Hub governance terms and understand activation requires Administrator approval and explicit ACTIVE activation.'
                    )}
                  </span>
                </label>

                {hubFeedback ? (
                  <div
                    role="status"
                    className={`rounded-[12px] border px-4 py-3 text-sm ${
                      hubFeedback.type === 'success'
                        ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#28643B]'
                        : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                    }`}
                  >
                    {hubFeedback.message}
                  </div>
                ) : null}

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={
                    hubSubmitting ||
                    !authUser ||
                    ['APPLICATION_SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'ACTIVE'].includes(
                      hubStatusData?.operationalStatus ?? ''
                    )
                  }
                >
                  {hubSubmitting
                    ? bi('Mengirim Pengajuan Hub...', 'Submitting Hub Application...')
                    : hubStatusData?.operationalStatus === 'REVISION_REQUIRED'
                      ? bi('Kirim Ulang Revisi DGOINKS Hub', 'Resubmit Hub Revision')
                      : bi('Kirim Pengajuan DGOINKS Hub', 'Submit DGOINKS Hub Application')}
                </Button>
              </form>
            </div>
          </Card>
        </section>

        {/* Non-Reseller Partnership Form (Supplier) */}
        <div ref={formRef} className="scroll-mt-24">
          <Card padding="lg">
            <div className="grid gap-8 lg:grid-cols-12">
              <div className="lg:col-span-5 space-y-4">
                <p className="text-sm font-semibold text-[#28643B]">
                  {bi('Formulir Kemitraan Supplier', 'Supplier Partnership Form')}
                </p>
                <h2 className="font-display text-2xl font-bold text-[#17211B]">
                  {bi('Ajukan Kemitraan Supplier Resmi', 'Apply as an Official Supplier')}
                </h2>
                <div className="rounded-[14px] bg-[#FAFFF4] border border-[#DCE8D0] p-4 text-xs leading-relaxed text-[#5A695E]">
                  <div className="flex items-start gap-2.5">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#28643B]" aria-hidden="true" />
                    <span>
                      {bi(
                        'Supplier memasok bahan dan produk kepada perusahaan pusat PT AINK JAYA SEJAHTERA. Untuk Reseller gunakan Paket Reseller di atas, dan untuk Hub gunakan formulir DGOINKS Hub.',
                        'Suppliers supply the central company PT AINK JAYA SEJAHTERA. Use the sections above for Reseller or DGOINKS Hub.'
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
                    value={form.applicantName}
                    onChange={(e) => setForm({ ...form, applicantName: e.target.value })}
                    error={errors.applicantName}
                  />
                  <TextField
                    id="partner-member-id"
                    label={bi('ID Member (Opsional)', 'Member ID (Optional)')}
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
                    label={bi('Nama Perusahaan / Usaha Supplier', 'Company / Supplier Name')}
                    value={form.companyOrStoreName}
                    onChange={(e) => setForm({ ...form, companyOrStoreName: e.target.value })}
                    error={errors.companyOrStoreName}
                  />
                  <SelectField
                    id="partner-tier"
                    label={bi('Kategori Kemitraan', 'Partnership Category')}
                    placeholder={bi('Pilih kategori Supplier...', 'Select Supplier tier...')}
                    options={nonResellerTierOptions}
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
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    error={errors.email}
                  />
                  <TextField
                    id="partner-whatsapp"
                    type="tel"
                    label={bi('Nomor WhatsApp / Telepon', 'WhatsApp / Mobile Number')}
                    value={form.phoneWhatsapp}
                    onChange={(e) => setForm({ ...form, phoneWhatsapp: e.target.value })}
                    error={errors.phoneWhatsapp}
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    id="partner-city"
                    label={bi('Kota & Provinsi', 'City & Province')}
                    value={form.cityProvince}
                    onChange={(e) => setForm({ ...form, cityProvince: e.target.value })}
                    error={errors.cityProvince}
                  />
                  <TextField
                    id="partner-district"
                    label={bi('Kecamatan / Area', 'District')}
                    value={form.district}
                    onChange={(e) => setForm({ ...form, district: e.target.value })}
                    error={errors.district}
                  />
                </div>

                {activeCategorySpecs.length > 0 ? (
                  <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-3">
                    <p className="text-xs font-semibold text-[#28643B]">
                      {bi('Detail Kesiapan Khusus Kategori', 'Category Readiness Details')}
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
                  </div>
                ) : null}

                <TextAreaField
                  id="partner-summary"
                  label={bi('Latar Belakang Usaha & Kapasitas Distribusi', 'Business Summary')}
                  rows={3}
                  value={form.businessSummary}
                  onChange={(e) => setForm({ ...form, businessSummary: e.target.value })}
                  error={errors.businessSummary}
                />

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
                      'Saya menyatakan data pengajuan ini benar dan menyetujui kebijakan tinjauan administratif PT AINK JAYA SEJAHTERA.',
                      'I confirm this information is accurate and agree to the review policy.'
                    )}
                  </span>
                </label>
                {errors.acceptTerms ? <p className="text-xs text-[#9F303F]">{errors.acceptTerms}</p> : null}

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

                <Button type="submit" variant="primary" size="lg" disabled={submitting}>
                  {submitting
                    ? bi('Mengirim Pengajuan...', 'Submitting...')
                    : bi('Kirim Pengajuan Mitra', 'Submit Partner Application')}
                </Button>
              </form>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
