import {
  CheckCircle2,
  Clock,
  CreditCard,
  Info,
  Package,
  RefreshCw,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatCurrencyAmount,
  formatPartnerTierLabel,
  getLocalizedPartnershipTiers,
  type AppRoute,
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
import {
  formatPackagePaymentStatusLabel,
  formatPartnershipLifecycleLabel,
} from '../shared/resellerPackages';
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
import { DatabaseStatusBanner, EmptyState } from '../components/ui/StateViews';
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

  // Purchasable Reseller Packages (from Turso; only valid HPP + SKU + stock)
  const [packagesLoading, setPackagesLoading] = useState(true);
  const [resellerPackages, setResellerPackages] = useState<any[]>([]);
  const [selectedPackageId, setSelectedPackageId] = useState<string>('');
  const [lifecycleStatus, setLifecycleStatus] = useState<string>('CUSTOMER');
  const [packageOrders, setPackageOrders] = useState<any[]>([]);

  // Single-account reseller package registration form state
  const [rslApplicantName, setRslApplicantName] = useState(authUser?.fullName ?? '');
  const [rslStoreName, setRslStoreName] = useState('');
  const [rslPhone, setRslPhone] = useState(authUser?.phoneWhatsapp ?? '');
  const [rslCityProvince, setRslCityProvince] = useState(
    authUser?.customerProfile?.preferredCity ?? ''
  );
  const [rslDistrict, setRslDistrict] = useState('');
  const [rslStreetAddress, setRslStreetAddress] = useState('');
  const [rslPostalCode, setRslPostalCode] = useState('');
  const [rslBusinessSummary, setRslBusinessSummary] = useState('');
  const [rslPaymentMethod, setRslPaymentMethod] = useState('bank_transfer');
  const [rslAcceptTerms, setRslAcceptTerms] = useState(false);
  const [rslSubmitting, setRslSubmitting] = useState(false);
  const [rslFeedback, setRslFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // Payment instruction & proof form state
  const [proofRefDraft, setProofRefDraft] = useState('');
  const [proofUrlDraft, setProofUrlDraft] = useState('');
  const [proofNotesDraft, setProofNotesDraft] = useState('');
  const [paymentActionBusy, setPaymentActionBusy] = useState(false);
  const [paymentFeedback, setPaymentFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Non-reseller institutional/Supplier form state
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

  const loadResellerPackagesAndStatus = useCallback(async () => {
    setPackagesLoading(true);
    try {
      const pkgRes = await apiFetch('/api/reseller-packages', { credentials: 'same-origin' });
      const pkgJson = await pkgRes.json();
      const pkgList: any[] = Array.isArray(pkgJson.items) ? pkgJson.items : [];
      setResellerPackages(pkgList);
      setSelectedPackageId((prev) => {
        if (prev && pkgList.some((p) => p.id === prev)) return prev;
        return pkgList[0]?.id ?? '';
      });

      if (authUser) {
        const stRes = await apiFetch('/api/reseller-packages/my-status', {
          credentials: 'same-origin',
        });
        if (stRes.ok) {
          const stJson = await stRes.json();
          setLifecycleStatus(stJson.lifecycleStatus ?? 'CUSTOMER');
          setPackageOrders(Array.isArray(stJson.packageOrders) ? stJson.packageOrders : []);
        }
      } else {
        setLifecycleStatus('CUSTOMER');
        setPackageOrders([]);
      }
    } catch {
      // Non-fatal fallback
    } finally {
      setPackagesLoading(false);
    }
  }, [authUser]);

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
      setRslApplicantName((prev) => prev || authUser.fullName);
      setRslPhone((prev) => prev || authUser.phoneWhatsapp || '');
      setRslCityProvince((prev) => prev || authUser.customerProfile?.preferredCity || '');
      setHubOwnerName((prev) => prev || authUser.fullName);
      setHubOperationalPhone((prev) => prev || authUser.phoneWhatsapp || '');
      setHubEmail((prev) => prev || authUser.email);
      setHubCityProvince((prev) => prev || authUser.customerProfile?.preferredCity || '');
    }
    loadMyApplications();
    loadResellerPackagesAndStatus();
    loadHubStatus();
  }, [authUser, loadMyApplications, loadResellerPackagesAndStatus, loadHubStatus]);

  const selectedPackage = useMemo(
    () => resellerPackages.find((p) => p.id === selectedPackageId) ?? null,
    [resellerPackages, selectedPackageId]
  );

  const handleChoosePackage = (pkgId: string) => {
    setSelectedPackageId(pkgId);
    setRslFeedback(null);
    packageFlowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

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

  const handleSubmitResellerRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    setRslFeedback(null);
    if (!authUser) {
      setRslFeedback({
        type: 'error',
        message: bi(
          'Silakan buat akun atau masuk terlebih dahulu agar ID Member Anda tetap tunggal.',
          'Please register or sign in first so your single Member ID is preserved.'
        ),
      });
      return;
    }
    if (!selectedPackage) {
      setRslFeedback({
        type: 'error',
        message: bi('Pilih paket reseller terlebih dahulu.', 'Please select a reseller package first.'),
      });
      return;
    }

    setRslSubmitting(true);
    try {
      const res = await apiFetch('/api/reseller/register-application', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          packageId: selectedPackage.id,
          applicantName: rslApplicantName,
          companyOrStoreName: rslStoreName,
          phoneWhatsapp: rslPhone,
          cityProvince: rslCityProvince,
          district: rslDistrict,
          streetAddress: rslStreetAddress,
          postalCode: rslPostalCode,
          businessSummary: rslBusinessSummary,
          paymentMethod: rslPaymentMethod,
          acceptedTerms: rslAcceptTerms,
        }),
      });
      const json = await res.json();
      setRslFeedback({
        type: res.ok ? 'success' : 'error',
        message:
          json.message ??
          (res.ok
            ? bi('Pengajuan reseller dan pesanan paket berhasil tercatat.', 'Reseller application submitted.')
            : bi('Gagal mengirim pengajuan reseller.', 'Unable to submit reseller application.')),
      });
      if (res.ok) {
        setRslStoreName('');
        setRslStreetAddress('');
        setRslBusinessSummary('');
        setRslAcceptTerms(false);
        await loadMyApplications();
        await loadResellerPackagesAndStatus();
      }
    } catch {
      setRslFeedback({
        type: 'error',
        message: bi('Terjadi kendala jaringan saat mendaftar reseller.', 'Network error submitting registration.'),
      });
    } finally {
      setRslSubmitting(false);
    }
  };

  const handleInitiatePackagePayment = async (orderId: string, method: string) => {
    setPaymentActionBusy(true);
    setPaymentFeedback(null);
    try {
      const res = await apiFetch(
        `/api/reseller-packages/orders/${encodeURIComponent(orderId)}/initiate-payment`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ paymentMethod: method }),
        }
      );
      const json = await res.json();
      setPaymentFeedback({
        type: res.ok ? 'success' : 'error',
        message: json.message ?? bi('Instruksi pembayaran diperbarui.', 'Payment initiated.'),
      });
      if (res.ok) await loadResellerPackagesAndStatus();
    } finally {
      setPaymentActionBusy(false);
    }
  };

  const handleSubmitPaymentProof = async (e: React.FormEvent, orderId: string) => {
    e.preventDefault();
    setPaymentActionBusy(true);
    setPaymentFeedback(null);
    try {
      const res = await apiFetch(
        `/api/reseller-packages/orders/${encodeURIComponent(orderId)}/payment-proof`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            proofReference: proofRefDraft,
            proofImageUrl: proofUrlDraft.trim() || undefined,
            notes: proofNotesDraft.trim() || undefined,
          }),
        }
      );
      const json = await res.json();
      setPaymentFeedback({
        type: res.ok ? 'success' : 'error',
        message: json.message ?? bi('Bukti pembayaran dikirim.', 'Payment proof submitted.'),
      });
      if (res.ok) {
        setProofRefDraft('');
        setProofUrlDraft('');
        setProofNotesDraft('');
        await loadResellerPackagesAndStatus();
      }
    } finally {
      setPaymentActionBusy(false);
    }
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
  const latestPkgOrder = packageOrders[0] ?? null;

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
          <p className="text-sm font-semibold text-[#28643B]">
            {bi('Pendaftaran Reseller & Kemitraan DGOINKS', 'DGOINKS Reseller Registration & Partnership')}
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#17211B] sm:text-4xl">
            {bi(
              'Daftar Menjadi Reseller dengan Akun & ID Member Tunggal',
              'Register as a Reseller Using Your Single Member ID'
            )}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-[#5A695E]">
            {bi(
              'Semua calon reseller menggunakan akun pelanggan dan ID Member yang sudah dimiliki (contoh ID00001). Pilih paket kemitraan resmi dengan rincian biaya transparan, selesaikan pembayaran paket, dan akses Reseller Dashboard aktif setelah persetujuan admin.',
              'Every reseller uses their existing customer account and Member ID. Select an official package with transparent itemized pricing, complete payment verification, and unlock your Reseller Dashboard upon admin approval.'
            )}
          </p>
        </div>

        {/* Signed-in Single Account Lifecycle Tracker */}
        {authUser ? (
          <Card padding="lg">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#28643B]">
                  {bi('Status Akun Tunggal', 'Single-Account Lifecycle')} ·{' '}
                  <span className="font-mono font-bold">{authUser.memberId}</span>
                </p>
                <h2 className="mt-0.5 font-display text-lg font-bold text-[#17211B]">
                  {bi(
                    'PELANGGAN → PILIH PAKET → PENGAJUAN → PEMBAYARAN → PENINJAUAN ADMIN → RESELLER AKTIF',
                    'CUSTOMER → SELECT PACKAGE → APPLICATION → PAYMENT → ADMIN REVIEW → ACTIVE RESELLER'
                  )}
                </h2>
                <p className="mt-0.5 text-xs text-[#5A695E]">
                  {bi(
                    'Sistem tidak membuat akun ganda. Hak akses reseller ditambahkan langsung pada akun ini setelah verifikasi.',
                    'No duplicate account is created. Reseller permissions activate on this same account.'
                  )}
                </p>
              </div>
              <StatusBadge
                tone={
                  lifecycleStatus === 'ACTIVE' || lifecycleStatus === 'APPROVED'
                    ? 'success'
                    : ['SUSPENDED', 'TERMINATED', 'REJECTED'].includes(lifecycleStatus)
                      ? 'error'
                      : 'warning'
                }
                label={formatPartnershipLifecycleLabel(lifecycleStatus)}
              />
            </div>

            {latestPkgOrder ? (
              <div className="mt-4 rounded-[14px] border border-[#B9DBA0] bg-[#FAFFF4] p-4 text-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-sm font-bold text-[#17211B]">
                      {latestPkgOrder.orderNumber}
                    </span>{' '}
                    · <strong className="text-[#28643B]">{latestPkgOrder.packageNameSnapshot}</strong>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      tone={
                        latestPkgOrder.paymentStatus === 'PAID'
                          ? 'success'
                          : ['FAILED', 'EXPIRED', 'REFUNDED'].includes(latestPkgOrder.paymentStatus)
                            ? 'error'
                            : 'warning'
                      }
                      label={formatPackagePaymentStatusLabel(latestPkgOrder.paymentStatus)}
                    />
                    <span className="font-bold tabular-nums text-[#17211B]">
                      {formatCurrencyAmount(latestPkgOrder.totalAmountSnapshot, latestPkgOrder.currency)}
                    </span>
                  </div>
                </div>

                {/* Separated Cost Snapshot */}
                <div className="grid gap-2 sm:grid-cols-4 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3 tabular-nums">
                  <div>
                    <span className="text-[#5A695E]">{bi('Biaya Paket Kemitraan:', 'Partnership Fee:')}</span>
                    <p className="font-semibold">
                      {formatCurrencyAmount(latestPkgOrder.packageFeeSnapshot, latestPkgOrder.currency)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#5A695E]">{bi('Nilai Produk Fisik:', 'Physical Products:')}</span>
                    <p className="font-semibold">
                      {formatCurrencyAmount(latestPkgOrder.productValueSnapshot, latestPkgOrder.currency)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#5A695E]">{bi('Biaya Pengiriman:', 'Shipping Cost:')}</span>
                    <p className="font-semibold">
                      {formatCurrencyAmount(latestPkgOrder.shippingCostSnapshot, latestPkgOrder.currency)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#5A695E]">{bi('Biaya Transaksi Lain:', 'Other Fees:')}</span>
                    <p className="font-semibold">
                      {formatCurrencyAmount(latestPkgOrder.otherFeesSnapshot, latestPkgOrder.currency)}
                    </p>
                  </div>
                </div>

                {latestPkgOrder.payment ? (
                  <p className="text-[#5A695E]">
                    {bi('Referensi Pembayaran:', 'Payment Reference:')}{' '}
                    <strong className="font-mono text-[#17211B]">
                      {latestPkgOrder.payment.paymentReference}
                    </strong>
                    {latestPkgOrder.payment.proofReference
                      ? ` · ${bi('Bukti:', 'Proof:')} ${latestPkgOrder.payment.proofReference}`
                      : ''}
                  </p>
                ) : null}

                {!['PAID', 'REFUNDED'].includes(latestPkgOrder.paymentStatus) ? (
                  <form
                    onSubmit={(e) => handleSubmitPaymentProof(e, latestPkgOrder.id)}
                    className="rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] p-3 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-[#17211B] flex items-center gap-1.5">
                        <CreditCard className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                        <span>
                          {bi(
                            'Konfirmasi / Kirim Referensi Pembayaran Paket',
                            'Submit Package Payment Reference / Proof'
                          )}
                        </span>
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={paymentActionBusy}
                        onClick={() =>
                          handleInitiatePackagePayment(
                            latestPkgOrder.id,
                            latestPkgOrder.payment?.paymentMethod || 'bank_transfer'
                          )
                        }
                      >
                        {bi('Muat Ulang Instruksi Bayar', 'Initiate Payment Instruction')}
                      </Button>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <input
                        type="text"
                        required
                        value={proofRefDraft}
                        onChange={(e) => setProofRefDraft(e.target.value)}
                        placeholder={bi('No. Referensi Transfer / VA *', 'Transfer / VA Ref *')}
                        className="h-9 rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 text-xs"
                      />
                      <input
                        type="text"
                        value={proofUrlDraft}
                        onChange={(e) => setProofUrlDraft(e.target.value)}
                        placeholder={bi('URL Bukti Transfer (Opsional)', 'Proof Image URL (Optional)')}
                        className="h-9 rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 text-xs"
                      />
                      <input
                        type="text"
                        value={proofNotesDraft}
                        onChange={(e) => setProofNotesDraft(e.target.value)}
                        placeholder={bi('Catatan pengirim (Nama bank/rekening)', 'Sender notes')}
                        className="h-9 rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 text-xs"
                      />
                    </div>
                    {paymentFeedback ? (
                      <p
                        className={`font-medium ${
                          paymentFeedback.type === 'success' ? 'text-[#28643B]' : 'text-[#9F303F]'
                        }`}
                      >
                        {paymentFeedback.message}
                      </p>
                    ) : null}
                    <Button type="submit" variant="primary" size="sm" disabled={paymentActionBusy}>
                      {paymentActionBusy
                        ? bi('Mengirim...', 'Submitting...')
                        : bi('Kirim Bukti Pembayaran Paket', 'Submit Package Payment Proof')}
                    </Button>
                  </form>
                ) : null}

                {latestPkgOrder.fulfillmentStatus === 'DISPATCHED' ? (
                  <p className="font-semibold text-[#28643B]">
                    {bi(
                      `Paket telah dikirim (${latestPkgOrder.courierName ?? ''} · ${latestPkgOrder.trackingNumber ?? ''}). Setelah diterima, buka Portal → Reseller Dashboard → Paket Kemitraan Saya untuk konfirmasi terima barang.`,
                      `Package dispatched. Open Portal → My Package to confirm delivery into your Own Stock.`
                    )}
                  </p>
                ) : null}
              </div>
            ) : null}

            {latestApp && latestApp.reviewStatus === 'revision_required' ? (
              <form
                onSubmit={(e) => handleResubmitRevision(e, latestApp.id)}
                className="mt-4 space-y-3 rounded-[12px] border border-[#E7CB97] bg-[#FFF8EB] p-4"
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
            ) : null}
          </Card>
        ) : null}

        {/* ================================================================= */}
        {/* C. RESELLER PACKAGE CARDS & COMPARISON MATRIX                     */}
        {/* ================================================================= */}
        <section id="paket-reseller" className="space-y-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#28643B]">
              {bi('Pilihan Paket Kemitraan Reseller', 'Reseller Partnership Packages')}
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold text-[#17211B]">
              {bi('Pilih Paket Kemitraan Transparan & Berbasis Produk Fisik', 'Choose Your Physical-Product Reseller Package')}
            </h2>
            <p className="mt-1 text-sm text-[#5A695E]">
              {bi(
                'Setiap paket hanya tampil apabila harga berbasis HPP, komposisi SKU fisik, dan ketersediaan stok gudang telah ditetapkan admin. Kami menyajikan rincian biaya secara jujur tanpa klaim pendapatan pasti.',
                'Packages appear only after administrators configure HPP pricing, physical SKU composition, and live warehouse stock.'
              )}
            </p>
          </div>

          {packagesLoading ? (
            <Card padding="lg">
              <p className="text-sm text-[#5A695E]">{bi('Memuat paket reseller...', 'Loading packages...')}</p>
            </Card>
          ) : resellerPackages.length === 0 ? (
            <Card padding="lg">
              <EmptyState
                title={bi('Belum Ada Paket Reseller yang Dibuka untuk Pembelian', 'No Reseller Packages Ready for Purchase Yet')}
                description={bi(
                  'Administrator DGOINKS belum mengaktifkan paket kemitraan berharga resmi dan komposisi stok produk fisik saat ini. Silakan hubungi admin atau pantau pembaruan pada halaman ini.',
                  'DGOINKS administrators have not activated priced physical-SKU reseller packages yet. Please check back once package setup is completed.'
                )}
              />
            </Card>
          ) : (
            <>
              <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {resellerPackages.map((pkg) => {
                  const isSelected = selectedPackageId === pkg.id;
                  return (
                    <Card
                      key={pkg.id}
                      padding="md"
                      className={`flex flex-col justify-between transition-all ${
                        isSelected ? 'ring-2 ring-[#28643B] border-[#28643B]' : ''
                      }`}
                    >
                      <div className="space-y-4">
                        {pkg.imageUrl ? (
                          <div className="aspect-[16/9] overflow-hidden rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4]">
                            <img
                              src={pkg.imageUrl}
                              alt={pkg.name}
                              className="h-full w-full object-cover"
                            />
                          </div>
                        ) : (
                          <div className="flex h-28 items-center justify-center rounded-[12px] border border-[#DCE8D0] bg-gradient-to-br from-[#DDF2C5] to-[#FAFFF4]">
                            <Package className="h-10 w-10 text-[#28643B]" aria-hidden="true" />
                          </div>
                        )}

                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="font-display text-xl font-bold text-[#17211B]">{pkg.name}</h3>
                            {pkg.isMandatory ? (
                              <StatusBadge tone="success" label={bi('Paket Utama', 'Starter Kit')} />
                            ) : (
                              <StatusBadge tone="neutral" label={bi('Opsional', 'Optional')} />
                            )}
                          </div>
                          {pkg.description ? (
                            <p className="mt-1.5 text-xs leading-relaxed text-[#5A695E]">
                              {pkg.description}
                            </p>
                          ) : null}
                        </div>

                        {/* Itemized Cost Summary */}
                        <div className="rounded-[12px] border border-[#B9DBA0] bg-[#FAFFF4] p-3.5 text-xs space-y-1.5 tabular-nums">
                          <div className="flex justify-between text-[#5A695E]">
                            <span>{bi('Biaya Kemitraan / Operasional:', 'Partnership Fee:')}</span>
                            <span className="font-semibold text-[#17211B]">
                              {formatCurrencyAmount(pkg.breakdown.packageFeeAmount, pkg.currency)}
                            </span>
                          </div>
                          <div className="flex justify-between text-[#5A695E]">
                            <span>{bi('Nilai Produk Fisik:', 'Physical Product Value:')}</span>
                            <span className="font-semibold text-[#17211B]">
                              {formatCurrencyAmount(pkg.breakdown.productValueAmount, pkg.currency)}
                            </span>
                          </div>
                          <div className="flex justify-between text-[#5A695E]">
                            <span>{bi('Biaya Pengiriman:', 'Shipping Cost:')}</span>
                            <span className="font-semibold text-[#17211B]">
                              {formatCurrencyAmount(pkg.breakdown.shippingCostSeparatelyAmount, pkg.currency)}
                            </span>
                          </div>
                          {pkg.breakdown.otherTransactionFeesAmount > 0 ? (
                            <div className="flex justify-between text-[#5A695E]">
                              <span>{bi('Biaya Transaksi Lain:', 'Other Fees:')}</span>
                              <span>
                                {formatCurrencyAmount(pkg.breakdown.otherTransactionFeesAmount, pkg.currency)}
                              </span>
                            </div>
                          ) : null}
                          <div className="flex justify-between border-t border-[#DCE8D0] pt-2 text-sm font-bold text-[#28643B]">
                            <span>{bi('Total Pembayaran:', 'Total Package Price:')}</span>
                            <span>{formatCurrencyAmount(pkg.breakdown.totalCheckoutAmount, pkg.currency)}</span>
                          </div>
                        </div>

                        {/* Physical SKU Items */}
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5A695E]">
                            {bi('Isi Produk Fisik dalam Paket', 'Physical Product Contents')} ({pkg.totalUnits} unit)
                          </p>
                          <ul className="mt-1.5 space-y-1 text-xs">
                            {pkg.items.map((it: any, idx: number) => (
                              <li
                                key={`${it.productId}-${idx}`}
                                className="flex items-center justify-between rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 py-1.5"
                              >
                                <span className="font-medium text-[#17211B]">
                                  {it.productNameSnapshot || it.productId}
                                  {it.variantNameSnapshot ? ` (${it.variantNameSnapshot})` : ''}
                                </span>
                                <span className="font-mono font-bold text-[#28643B]">
                                  {it.quantity} unit
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        {pkg.benefitsText ? (
                          <div className="text-xs text-[#5A695E]">
                            <p className="font-semibold text-[#17211B]">
                              {bi('Manfaat & Fasilitas:', 'Facilities & Benefits:')}
                            </p>
                            <p className="mt-0.5 leading-relaxed">{pkg.benefitsText}</p>
                          </div>
                        ) : null}

                        <div className="text-[11px] text-[#5A695E] space-y-0.5">
                          <p>
                            {bi('Batas Pembelian:', 'Max Purchases:')}{' '}
                            <strong>{pkg.maxPurchasesPerUser}×</strong> {bi('per akun', 'per account')} ·{' '}
                            {pkg.validityDays
                              ? bi(`Masa berlaku ${pkg.validityDays} hari`, `${pkg.validityDays} days validity`)
                              : bi('Tanpa masa kedaluwarsa wajib', 'No mandatory expiry')}
                          </p>
                          <p>
                            {bi('Gudang Asal Paket:', 'Fulfillment Warehouse:')} {pkg.sourceWarehouseName}
                          </p>
                        </div>
                      </div>

                      <div className="mt-5">
                        <Button
                          variant={isSelected ? 'primary' : 'outline'}
                          className="w-full"
                          onClick={() => handleChoosePackage(pkg.id)}
                        >
                          <span>
                            {isSelected
                              ? bi(`Paket Dipilih: ${pkg.name}`, `Selected: ${pkg.name}`)
                              : bi('Pilih Paket', 'Select Package')}
                          </span>
                        </Button>
                      </div>
                    </Card>
                  );
                })}
              </div>

              {/* Package Comparison Table */}
              <Card padding="none" className="overflow-hidden">
                <div className="border-b border-[#DCE8D0] bg-[#FAFFF4] px-5 py-3.5">
                  <h3 className="font-display text-base font-bold text-[#17211B]">
                    {bi('Perbandingan Paket Reseller', 'Reseller Package Comparison')}
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#28643B] text-[#FFFFFF]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">{bi('Kriteria', 'Criteria')}</th>
                        {resellerPackages.map((p) => (
                          <th key={p.id} className="px-4 py-3 font-semibold">
                            {p.name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DCE8D0] bg-[#FFFFFF] tabular-nums">
                      <tr>
                        <td className="px-4 py-2.5 font-semibold text-[#5A695E]">
                          {bi('Total Harga Paket', 'Total Checkout Price')}
                        </td>
                        {resellerPackages.map((p) => (
                          <td key={p.id} className="px-4 py-2.5 font-bold text-[#28643B]">
                            {formatCurrencyAmount(p.breakdown.totalCheckoutAmount, p.currency)}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5 font-semibold text-[#5A695E]">
                          {bi('Nilai Produk Fisik', 'Physical Product Value')}
                        </td>
                        {resellerPackages.map((p) => (
                          <td key={p.id} className="px-4 py-2.5">
                            {formatCurrencyAmount(p.breakdown.productValueAmount, p.currency)}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5 font-semibold text-[#5A695E]">
                          {bi('Biaya Pengiriman', 'Shipping Fee')}
                        </td>
                        {resellerPackages.map((p) => (
                          <td key={p.id} className="px-4 py-2.5">
                            {formatCurrencyAmount(p.breakdown.shippingCostSeparatelyAmount, p.currency)}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5 font-semibold text-[#5A695E]">
                          {bi('Total Unit Produk Fisik', 'Total Physical Units')}
                        </td>
                        {resellerPackages.map((p) => (
                          <td key={p.id} className="px-4 py-2.5 font-semibold">
                            {p.totalUnits} unit ({p.items.length} SKU)
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="px-4 py-2.5 font-semibold text-[#5A695E]">
                          {bi('Perpanjangan / Pembelian Ulang', 'Renewal / Repeat Limit')}
                        </td>
                        {resellerPackages.map((p) => (
                          <td key={p.id} className="px-4 py-2.5">
                            {p.isRenewable ? bi('Dapat diperbarui', 'Renewable') : bi('Sekali aktivasi', 'One-time')} (
                            {bi(`Maks ${p.maxPurchasesPerUser}×`, `Max ${p.maxPurchasesPerUser}×`)})
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}
        </section>

        {/* ================================================================= */}
        {/* A & D. SINGLE-ACCOUNT RESELLER PACKAGE CHECKOUT FORM              */}
        {/* ================================================================= */}
        <section ref={packageFlowRef} className="scroll-mt-24">
          <Card padding="lg">
            <div className="grid gap-8 lg:grid-cols-12">
              <div className="lg:col-span-5 space-y-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#28643B]">
                  {bi('Formulir Pengajuan & Checkout Paket Reseller', 'Reseller Application & Package Checkout')}
                </p>
                <h2 className="font-display text-2xl font-bold text-[#17211B]">
                  {bi('Daftar Menjadi Reseller DGOINKS', 'Register as a DGOINKS Reseller')}
                </h2>

                {!authUser ? (
                  <div className="rounded-[14px] border border-[#E7CB97] bg-[#FFF8EB] p-4 space-y-3 text-xs text-[#8F5810]">
                    <p className="font-semibold flex items-center gap-2">
                      <UserPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        {bi(
                          'Langkah Wajib: Buat Akun / Masuk Pelanggan Terlebih Dahulu',
                          'Required First Step: Sign In or Register a Customer Account'
                        )}
                      </span>
                    </p>
                    <p className="leading-relaxed">
                      {bi(
                        'Sistem memberikan ID Member berurutan (misal ID00001) pada akun pelanggan Anda, lalu mengaktifkan hak akses reseller di akun yang sama setelah disetujui admin.',
                        'The system assigns a sequential Member ID to your customer account and activates reseller access on that exact account after approval.'
                      )}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {onNavigate ? (
                        <>
                          <Button variant="primary" size="sm" onClick={() => onNavigate('register')}>
                            {bi('Buat Akun Pelanggan', 'Create Customer Account')}
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => onNavigate('login')}>
                            {bi('Masuk Akun Saya', 'Sign In')}
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-[14px] border border-[#B9DBA0] bg-[#DDF2C5] p-4 text-xs text-[#28643B] space-y-1">
                    <p className="font-semibold">
                      {bi('Terhubung ke Akun & Member ID Tunggal Anda:', 'Linked to Your Single Account:')}
                    </p>
                    <p className="font-mono text-sm font-bold">{authUser.memberId}</p>
                    <p>
                      {authUser.fullName} ({authUser.email})
                    </p>
                  </div>
                )}

                {selectedPackage ? (
                  <div className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 text-xs space-y-2 tabular-nums">
                    <p className="font-display text-sm font-bold text-[#17211B]">
                      {bi('Ringkasan Pembayaran Paket:', 'Package Payment Summary:')} {selectedPackage.name}
                    </p>
                    <div className="flex justify-between">
                      <span>{bi('1. Biaya Paket Kemitraan', '1. Partnership Package Fee')}</span>
                      <span className="font-semibold">
                        {formatCurrencyAmount(selectedPackage.breakdown.packageFeeAmount, selectedPackage.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>{bi('2. Nilai Produk Fisik Diterima', '2. Physical Product Value')}</span>
                      <span className="font-semibold">
                        {formatCurrencyAmount(selectedPackage.breakdown.productValueAmount, selectedPackage.currency)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>{bi('3. Biaya Pengiriman', '3. Shipping Cost')}</span>
                      <span className="font-semibold">
                        {formatCurrencyAmount(
                          selectedPackage.breakdown.shippingCostSeparatelyAmount,
                          selectedPackage.currency
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>{bi('4. Biaya Transaksi Lainnya', '4. Other Transaction Fees')}</span>
                      <span className="font-semibold">
                        {formatCurrencyAmount(
                          selectedPackage.breakdown.otherTransactionFeesAmount,
                          selectedPackage.currency
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-[#DCE8D0] pt-2 text-sm font-bold text-[#28643B]">
                      <span>{bi('Total Pembayaran Paket', 'Total Payable Amount')}</span>
                      <span>
                        {formatCurrencyAmount(
                          selectedPackage.breakdown.totalCheckoutAmount,
                          selectedPackage.currency
                        )}
                      </span>
                    </div>
                  </div>
                ) : null}

                <DatabaseStatusBanner
                  configured={dbConfigured}
                  connected={dbConnected}
                  message={dbMessage}
                />
              </div>

              <form onSubmit={handleSubmitResellerRegistration} className="lg:col-span-7 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    id="rsl-reg-name"
                    label={bi('Nama Lengkap Pemohon *', 'Applicant Full Name *')}
                    value={rslApplicantName}
                    onChange={(e) => setRslApplicantName(e.target.value)}
                  />
                  <TextField
                    id="rsl-reg-member-id"
                    label={bi('ID Member Aktif (Akun Tunggal)', 'Active Member ID')}
                    value={authUser?.memberId ?? bi('Masuk / Daftar Dahulu', 'Sign In First')}
                    readOnly
                  />
                  <TextField
                    id="rsl-reg-store"
                    label={bi('Nama Toko / Usaha Reseller *', 'Store / Reseller Business Name *')}
                    placeholder={bi('Contoh: Gerai Sehat Nusantara', 'e.g. Healthy Nusantara Store')}
                    value={rslStoreName}
                    onChange={(e) => setRslStoreName(e.target.value)}
                  />
                  <TextField
                    id="rsl-reg-phone"
                    label={bi('Nomor WhatsApp Aktif *', 'Active WhatsApp Number *')}
                    placeholder="+62 812..."
                    value={rslPhone}
                    onChange={(e) => setRslPhone(e.target.value)}
                  />
                  <TextField
                    id="rsl-reg-city"
                    label={bi('Kota & Provinsi *', 'City & Province *')}
                    placeholder={bi('Contoh: Bandung, Jawa Barat', 'e.g. Bandung, Jawa Barat')}
                    value={rslCityProvince}
                    onChange={(e) => setRslCityProvince(e.target.value)}
                  />
                  <TextField
                    id="rsl-reg-district"
                    label={bi('Kecamatan', 'District')}
                    value={rslDistrict}
                    onChange={(e) => setRslDistrict(e.target.value)}
                  />
                </div>

                <TextField
                  id="rsl-reg-street"
                  label={bi('Alamat Lengkap Pengiriman Paket *', 'Complete Package Delivery Address *')}
                  placeholder={bi('Nama jalan, nomor rumah/toko, patokan', 'Street, number, landmark')}
                  value={rslStreetAddress}
                  onChange={(e) => setRslStreetAddress(e.target.value)}
                />

                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField
                    id="rsl-reg-postal"
                    label={bi('Kode Pos', 'Postal Code')}
                    value={rslPostalCode}
                    onChange={(e) => setRslPostalCode(e.target.value)}
                  />
                  <SelectField
                    id="rsl-reg-paymethod"
                    label={bi('Metode Pembayaran Paket', 'Package Payment Method')}
                    value={rslPaymentMethod}
                    onChange={(e) => setRslPaymentMethod(e.target.value)}
                    options={[
                      { value: 'bank_transfer', label: bi('Transfer Bank Resmi Perusahaan', 'Official Bank Transfer') },
                      { value: 'virtual_account', label: 'Virtual Account' },
                      { value: 'qris', label: 'QRIS' },
                    ]}
                  />
                </div>

                <TextAreaField
                  id="rsl-reg-summary"
                  label={bi('Rencana Pemasaran & Saluran Penjualan (Min 10 karakter) *', 'Sales Channel & Retail Plan *')}
                  rows={3}
                  placeholder={bi(
                    'Jelaskan saluran penjualan Anda (toko fisik, marketplace, atau komunitas lokal)...',
                    'Describe your sales channels (retail outlet, marketplace, local community)...'
                  )}
                  value={rslBusinessSummary}
                  onChange={(e) => setRslBusinessSummary(e.target.value)}
                />

                <label className="flex items-start gap-2.5 text-xs leading-relaxed text-[#5A695E] cursor-pointer">
                  <input
                    id="rsl-reg-terms"
                    type="checkbox"
                    checked={rslAcceptTerms}
                    onChange={(e) => setRslAcceptTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#28643B]"
                  />
                  <span>
                    {bi(
                      'Saya menyetujui Syarat & Ketentuan Kemitraan Reseller PT AINK JAYA SEJAHTERA dan memahami bahwa hak akses reseller aktif setelah verifikasi pembayaran dan persetujuan admin resmi.',
                      'I agree to the Reseller Partnership Terms and understand reseller activation requires verified payment and admin approval.'
                    )}
                  </span>
                </label>

                {rslFeedback ? (
                  <div
                    role="status"
                    className={`rounded-[12px] border px-4 py-3 text-sm ${
                      rslFeedback.type === 'success'
                        ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#28643B]'
                        : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                    }`}
                  >
                    {rslFeedback.message}
                  </div>
                ) : null}

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={rslSubmitting || !authUser || !selectedPackage}
                >
                  {rslSubmitting
                    ? bi('Memproses Pengajuan & Reservasi Stok...', 'Processing Application & Stock Reservation...')
                    : bi('Ajukan Reseller & Buat Pesanan Paket', 'Submit Reseller Application & Package Order')}
                </Button>
              </form>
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
