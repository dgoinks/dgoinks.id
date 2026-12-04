import {
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  FileCheck2,
  FileText,
  Handshake,
  Layers,
  Plus,
  RefreshCw,
  ShieldCheck,
  Store,
  Truck,
  Upload,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatPartnerTierLabel,
  type AuthenticatedUser,
} from '../../shared/ecosystem';
import { getLocalizedPartnerCategoryFields } from '../../shared/portal';
import {
  AFFILIATE_RESELLER_REGISTRATION_FEE_IDR,
  canCancelPartnerApplication,
  formatUnifiedActivationStatus,
  formatUnifiedApplicationStatus,
  formatUnifiedPaymentStatus,
  requiresRegistrationFee,
  resolveUserAvailableWorkspaces,
  type ActivePartnershipTierCode,
} from '../../shared/unifiedPartnership';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

export interface UnifiedApplicationDoc {
  id: string;
  docType: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  verificationStatus: string;
  uploadedAt: string;
}

export interface UnifiedApplicationItem {
  id: string;
  applicationNumber: string | null;
  userId: string | null;
  organizationId: string | null;
  applicantMemberId: string | null;
  applicantName: string;
  companyOrStoreName: string;
  email: string;
  phoneWhatsapp: string;
  cityProvince: string;
  district: string | null;
  partnershipTier: string;
  businessSummary: string;
  businessDetailsJson: string | null;
  reviewStatus: string;
  applicationStatus: string;
  paymentStatus: string;
  activationStatus: string;
  registrationFeeAmount: number;
  reviewNotes: string | null;
  statusReason: string | null;
  acceptedTermsAt: string | null;
  currentStep: number | null;
  createdAt: string;
  submittedAt: string | null;
  approvedAt: string | null;
  activatedAt: string | null;
  documents: UnifiedApplicationDoc[];
  agreement: {
    id: string;
    agreementVersion: string;
    signatureText: string | null;
    acceptedAt: string;
  } | null;
  payment: {
    id: string;
    paymentNumber: string;
    amount: number;
    paymentMethod: string;
    paymentStatus: string;
    gatewayReference: string | null;
    proofNotes: string | null;
    verifiedAt: string | null;
  } | null;
  history: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    decisionReason: string | null;
    createdAt: string;
  }>;
  organization?: {
    id: string;
    name: string;
    entityType: string;
    nibNumber: string | null;
    npwpNumber: string | null;
  } | null;
}

interface KemitraanSayaPanelProps {
  user: AuthenticatedUser;
  onRefreshAccount: () => Promise<void>;
  onSwitchWorkspace?: (roleCode: string) => void;
}

const TIER_CARDS: Array<{
  code: ActivePartnershipTierCode;
  Icon: typeof Store;
  feeLabelId: string;
  feeLabelEn: string;
  highlightsId: string[];
  highlightsEn: string[];
}> = [
  {
    code: 'reseller',
    Icon: Layers,
    feeLabelId: `Biaya Daftar Sekali Bayar Rp${AFFILIATE_RESELLER_REGISTRATION_FEE_IDR.toLocaleString('id-ID')}`,
    feeLabelEn: `One-Time Fee Rp${AFFILIATE_RESELLER_REGISTRATION_FEE_IDR.toLocaleString('id-ID')}`,
    highlightsId: [
      'Model Affiliate Marketing resmi — link rujukan & QR promo',
      'Tanpa wajib beli stok awal, tanpa stok sendiri, tanpa biaya bulanan',
      'Komisi Level-1 hanya dihitung dari transaksi produk fisik lunas',
    ],
    highlightsEn: [
      'Official Affiliate Marketing model — referral links & QR promo',
      'Zero mandatory stock purchase, zero inventory risk, zero monthly fee',
      'Level-1 commission earned strictly on verified paid product orders',
    ],
  },
  {
    code: 'dgoinks_hub',
    Icon: Store,
    feeLabelId: 'Gratis Pendaftaran · Verifikasi Operasional & Lokasi',
    feeLabelEn: 'Free Registration · Operational & Location Verification',
    highlightsId: [
      'Titik distribusi lokal, mini warehouse & pickup point resmi',
      'Melayani pemenuhan dropship, kasir POS lokal & konsultasi produk',
      'Dashboard operasional Hub terpisah di akun yang sama',
    ],
    highlightsEn: [
      'Local distribution point, mini warehouse & official pickup point',
      'Handles dropship fulfillment, local POS & product consultation',
      'Dedicated Hub operational dashboard under the same single account',
    ],
  },
  {
    code: 'distributor',
    Icon: Truck,
    feeLabelId: 'Gratis Pendaftaran · Verifikasi Kapasitas Wilayah',
    feeLabelEn: 'Free Registration · Regional Capacity Verification',
    highlightsId: [
      'Koordinasi gudang wilayah provinsi/kabupaten & pasokan grosir',
      'Pengisian ulang stok DGOINKS Hub dan jaringan mitra daerah',
      'Akses penuh pelaporan & manajemen pemenuhan regional',
    ],
    highlightsEn: [
      'Provincial/regional warehouse coordination & bulk replenishment',
      'Supplies DGOINKS Hubs and regional partner inventory',
      'Full regional reporting & fulfillment queue management',
    ],
  },
  {
    code: 'supplier',
    Icon: Building2,
    feeLabelId: 'Gratis Pendaftaran · Kurasi Halal & Thoyyib',
    feeLabelEn: 'Free Registration · Halal & Thoyyib Curation',
    highlightsId: [
      'Pemasok bahan baku alami & produk jadi terstandar mutu DGOINKS',
      'Ajukan usulan produk langsung dari Dashboard Supplier',
      'Setiap usulan produk melalui review ketat admin sebelum tayang',
    ],
    highlightsEn: [
      'Verified supplier of natural raw materials & finished goods',
      'Submit product proposals directly from Supplier Dashboard',
      'All proposals undergo strict admin review before catalog publish',
    ],
  },
];

function toneForAppStatus(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  if (status === 'APPROVED') return 'success';
  if (status === 'REJECTED' || status === 'CANCELLED') return 'error';
  if (status === 'REVISION_REQUIRED') return 'warning';
  if (status === 'UNDER_REVIEW' || status === 'SUBMITTED') return 'info';
  return 'neutral';
}

function toneForPayStatus(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  if (status === 'PAID') return 'success';
  if (status === 'FAILED' || status === 'REFUNDED') return 'error';
  if (status === 'PENDING' || status === 'UNPAID') return 'warning';
  return 'neutral';
}

function toneForActivation(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  if (status === 'ACTIVE') return 'success';
  if (status === 'SUSPENDED' || status === 'REVOKED') return 'error';
  if (status === 'PENDING_ACTIVATION') return 'info';
  return 'neutral';
}

export function KemitraanSayaPanel({
  user,
  onRefreshAccount,
  onSwitchWorkspace,
}: KemitraanSayaPanelProps) {
  const { language, bi } = useLocalizedCopy();
  const [applications, setApplications] = useState<UnifiedApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Wizard / Editor State
  const [selectedTier, setSelectedTier] = useState<ActivePartnershipTierCode>('reseller');
  const [editingAppId, setEditingAppId] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);

  const [applicantName, setApplicantName] = useState(user.fullName);
  const [companyOrStoreName, setCompanyOrStoreName] = useState('');
  const [phoneWhatsapp, setPhoneWhatsapp] = useState(user.phoneWhatsapp || '');
  const [cityProvince, setCityProvince] = useState('');
  const [district, setDistrict] = useState('');
  const [businessSummary, setBusinessSummary] = useState('');
  const [tierDetails, setTierDetails] = useState<Record<string, string>>({});
  const [orgName, setOrgName] = useState('');
  const [orgEntityType, setOrgEntityType] = useState<'individual' | 'umkm' | 'cv' | 'pt' | 'koperasi'>('individual');
  const [orgNib, setOrgNib] = useState('');
  const [orgNpwp, setOrgNpwp] = useState('');

  // Document & Agreement & Payment actions
  const [docType, setDocType] = useState('ktp_or_identity');
  const [docFileName, setDocFileName] = useState('');
  const [docMimeType, setDocMimeType] = useState('application/pdf');
  const [docBase64, setDocBase64] = useState('');
  const [agreementChecked, setAgreementChecked] = useState(false);
  const [signatureText, setSignatureText] = useState(user.fullName);
  const [payMethod, setPayMethod] = useState<'bank_transfer' | 'qris'>('bank_transfer');
  const [gatewayRef, setGatewayRef] = useState('');
  const [proofNotes, setProofNotes] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  const workspaces = resolveUserAvailableWorkspaces({
    roleCode: user.roleCode,
    secondaryRoles: user.secondaryRoles,
    partnerTierMemberships: user.partnerTierMemberships,
    legacyPartnerProfile: user.partnerProfile,
  });

  const loadApplications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch('/api/partnership/my-applications', {
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? bi('Gagal memuat pengajuan kemitraan.', 'Unable to load applications.'));
        return;
      }
      setApplications(Array.isArray(data.items) ? data.items : []);
    } catch {
      setError(bi('Gangguan jaringan saat memuat data kemitraan.', 'Network error loading partnership data.'));
    } finally {
      setLoading(false);
    }
  }, [bi]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  const activeDraftApp = editingAppId
    ? applications.find((a) => a.id === editingAppId) ?? null
    : null;

  const openNewWizard = (tier: ActivePartnershipTierCode) => {
    const existingOpen = applications.find(
      (a) =>
        a.partnershipTier === tier &&
        ['DRAFT', 'REVISION_REQUIRED', 'SUBMITTED', 'UNDER_REVIEW'].includes(a.applicationStatus)
    );
    if (existingOpen) {
      openEditApplication(existingOpen);
      return;
    }
    setSelectedTier(tier);
    setEditingAppId(null);
    setApplicantName(user.fullName);
    setCompanyOrStoreName('');
    setPhoneWhatsapp(user.phoneWhatsapp || '');
    setCityProvince('');
    setDistrict('');
    setBusinessSummary('');
    setTierDetails({});
    setOrgName('');
    setOrgEntityType(tier === 'reseller' ? 'individual' : 'umkm');
    setOrgNib('');
    setOrgNpwp('');
    setAgreementChecked(false);
    setSignatureText(user.fullName);
    setGatewayRef('');
    setProofNotes('');
    setFeedback(null);
    setWizardOpen(true);
  };

  const openEditApplication = (app: UnifiedApplicationItem) => {
    setSelectedTier(app.partnershipTier as ActivePartnershipTierCode);
    setEditingAppId(app.id);
    setApplicantName(app.applicantName);
    setCompanyOrStoreName(app.companyOrStoreName);
    setPhoneWhatsapp(app.phoneWhatsapp);
    setCityProvince(app.cityProvince);
    setDistrict(app.district ?? '');
    setBusinessSummary(app.businessSummary);
    let parsedDetails: Record<string, string> = {};
    if (app.businessDetailsJson) {
      try {
        parsedDetails = JSON.parse(app.businessDetailsJson) as Record<string, string>;
      } catch {
        parsedDetails = {};
      }
    }
    setTierDetails(parsedDetails);
    setOrgName(app.organization?.name ?? '');
    setOrgEntityType((app.organization?.entityType as typeof orgEntityType) ?? 'individual');
    setOrgNib(app.organization?.nibNumber ?? '');
    setOrgNpwp(app.organization?.npwpNumber ?? '');
    setAgreementChecked(Boolean(app.acceptedTermsAt || app.agreement));
    setSignatureText(app.agreement?.signatureText ?? user.fullName);
    setGatewayRef(app.payment?.gatewayReference ?? '');
    setProofNotes(app.payment?.proofNotes ?? '');
    setFeedback(null);
    setWizardOpen(true);
  };

  const handleSaveDraft = async () => {
    setFeedback(null);
    if (companyOrStoreName.trim().length < 2 || cityProvince.trim().length < 2) {
      setFeedback({
        type: 'error',
        text: bi(
          'Lengkapi nama toko/profil usaha dan kota/provinsi minimal 2 karakter.',
          'Provide business/store name and city/province.'
        ),
      });
      return;
    }

    setBusyAction(true);
    try {
      const payload = {
        partnershipTier: selectedTier,
        applicantName,
        companyOrStoreName,
        phoneWhatsapp,
        cityProvince,
        district,
        businessSummary:
          businessSummary.trim() ||
          `${companyOrStoreName.trim()} — ${formatPartnerTierLabel(selectedTier, language)} (${cityProvince.trim()})`,
        businessDetails: tierDetails,
        organization:
          selectedTier !== 'reseller' || orgName.trim()
            ? {
                name: orgName.trim() || companyOrStoreName.trim(),
                entityType: orgEntityType,
                nibNumber: orgNib.trim() || undefined,
                npwpNumber: orgNpwp.trim() || undefined,
                address: district.trim() || undefined,
              }
            : undefined,
      };

      const res = await apiFetch(
        editingAppId
          ? `/api/partnership/applications/${editingAppId}`
          : '/api/partnership/applications',
        {
          method: editingAppId ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        if (data.existingApplicationId) {
          await loadApplications();
          setEditingAppId(data.existingApplicationId);
        }
        setFeedback({ type: 'error', text: data.message ?? 'Gagal menyimpan draf.' });
        return;
      }

      setEditingAppId(data.item.id);
      await loadApplications();
      setFeedback({
        type: 'success',
        text: bi(
          `Draf ${data.item.applicationNumber ?? ''} tersimpan. Lanjutkan unggah dokumen, persetujuan, atau pembayaran.`,
          `Draft ${data.item.applicationNumber ?? ''} saved. Proceed to documents, agreement, or payment.`
        ),
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDocFileName(file.name);
    setDocMimeType(file.type || 'application/pdf');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDocBase64(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUploadDocument = async () => {
    if (!editingAppId) return;
    if (!docFileName.trim()) {
      setFeedback({
        type: 'error',
        text: bi('Pilih file dokumen (JPG/PNG/PDF) terlebih dahulu.', 'Select a document file first.'),
      });
      return;
    }
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/partnership/applications/${editingAppId}/documents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          docType,
          fileName: docFileName,
          mimeType: docMimeType,
          base64Data: docBase64,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.message ?? 'Gagal mengunggah dokumen.' });
        return;
      }
      setDocFileName('');
      setDocBase64('');
      await loadApplications();
      setFeedback({
        type: 'success',
        text: bi('Dokumen berhasil diunggah secara aman.', 'Document uploaded securely.'),
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleSignAgreement = async () => {
    if (!editingAppId) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/partnership/applications/${editingAppId}/agreement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          accepted: agreementChecked,
          signatureText,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.message ?? 'Gagal menyimpan perjanjian.' });
        return;
      }
      await loadApplications();
      setFeedback({
        type: 'success',
        text: bi('Persetujuan syarat & ketentuan kemitraan tercatat.', 'Partnership agreement recorded.'),
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleInitiatePayment = async (appId: string) => {
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/partnership/applications/${appId}/payment/initiate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          paymentMethod: payMethod,
          amount: AFFILIATE_RESELLER_REGISTRATION_FEE_IDR,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.message ?? 'Gagal membuat tagihan Rp50.000.' });
        return;
      }
      await loadApplications();
      setFeedback({
        type: 'success',
        text: bi(
          `Tagihan ${data.payment?.paymentNumber ?? ''} sebesar Rp50.000 siap. Lanjutkan kirim referensi transfer / QRIS di bawah.`,
          `Invoice ${data.payment?.paymentNumber ?? ''} for Rp50,000 created. Submit your payment proof below.`
        ),
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleSubmitPaymentProof = async (appId: string) => {
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/partnership/applications/${appId}/payment/proof`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          gatewayReference: gatewayRef,
          proofNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.message ?? 'Gagal mengirim bukti pembayaran.' });
        return;
      }
      await loadApplications();
      setFeedback({
        type: 'success',
        text: data.message ?? bi('Bukti pembayaran Rp50.000 diterima.', 'Payment proof received.'),
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleSubmitFinalApplication = async (appId: string) => {
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/partnership/applications/${appId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.message ?? 'Gagal mengirim pengajuan final.' });
        return;
      }
      await loadApplications();
      await onRefreshAccount();
      setFeedback({
        type: 'success',
        text: data.message ?? bi('Pengajuan kemitraan resmi dikirim.', 'Partnership application submitted.'),
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleCancelApplication = async (appId: string) => {
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/partnership/applications/${appId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ reason: 'Dibatalkan oleh pengguna melalui Kemitraan Saya.' }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.message ?? 'Gagal membatalkan pengajuan.' });
        return;
      }
      if (editingAppId === appId) {
        setWizardOpen(false);
        setEditingAppId(null);
      }
      await loadApplications();
      setFeedback({
        type: 'success',
        text: bi('Pengajuan kemitraan dibatalkan.', 'Partnership application cancelled.'),
      });
    } finally {
      setBusyAction(false);
    }
  };

  const tierFields = getLocalizedPartnerCategoryFields(selectedTier, language);

  if (loading) {
    return <LoadingState rows={3} />;
  }

  if (error) {
    return <ErrorState message={error} onRetry={loadApplications} />;
  }

  return (
    <div className="space-y-6" data-testid="kemitraan-saya-panel">
      {/* Header + Single Account Multiple Roles Strip */}
      <Card padding="lg">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-xs font-semibold text-[#28643B]">
              {bi('Satu Akun — Banyak Peran Resmi', 'One Account — Multiple Official Roles')} ·{' '}
              <span className="font-mono tabular-nums">{user.memberId}</span>
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold text-[#17211B]">
              {bi('Kemitraan Saya', 'My Partnerships')}
            </h2>
            <p className="mt-1 max-w-2xl text-xs sm:text-sm text-[#5A695E]">
              {bi(
                'Ajukan peran Affiliate Reseller, DGOINKS Hub, Distributor, atau Supplier menggunakan akun dan ID Anggota yang sama. Peran baru aktif setelah verifikasi & persetujuan administrator.',
                'Apply for Affiliate Reseller, DGOINKS Hub, Distributor, or Supplier under your single account and Member ID. Roles activate upon administrative approval.'
              )}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={loadApplications}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{bi('Muat Ulang', 'Refresh')}</span>
          </Button>
        </div>

        {/* Currently Active Roles on This Account */}
        <div className="mt-5 border-t border-[#DCE8D0] pt-4">
          <p className="text-xs font-semibold text-[#17211B]">
            {bi('Peran Aktif Pada Akun Ini:', 'Active Roles on This Account:')}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {workspaces.map((ws) => (
              <button
                key={ws.roleCode}
                type="button"
                onClick={() => onSwitchWorkspace?.(ws.roleCode)}
                className="inline-flex items-center gap-2 rounded-[10px] border border-[#B9DBA0] bg-[#FAFFF4] px-3 py-1.5 text-xs font-semibold text-[#28643B] hover:bg-[#DDF2C5] transition-colors cursor-pointer whitespace-nowrap"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#4F9D45]" aria-hidden="true" />
                <span>{language === 'id' ? ws.labelId : ws.labelEn}</span>
                {ws.partnerCode ? (
                  <span className="font-mono text-[11px] text-[#5A695E]">· {ws.partnerCode}</span>
                ) : null}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {feedback ? (
        <div
          role="alert"
          className={`flex items-start gap-2.5 rounded-[14px] border px-4 py-3 text-xs sm:text-sm ${
            feedback.type === 'success'
              ? 'border-[#B9DBA0] bg-[#DDF2C5]/70 text-[#1F5330]'
              : 'border-[#E6B8BE] bg-[#FFF2F3] text-[#9F303F]'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      {/* 4 Official Partnership Tiers */}
      <div className="grid gap-4 sm:grid-cols-2">
        {TIER_CARDS.map((card) => {
          const Icon = card.Icon;
          const isActiveRole = workspaces.some((w) => w.roleCode === card.code);
          const openApp = applications.find(
            (a) =>
              a.partnershipTier === card.code &&
              ['DRAFT', 'REVISION_REQUIRED', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED'].includes(
                a.applicationStatus
              )
          );
          const highlights = language === 'id' ? card.highlightsId : card.highlightsEn;

          return (
            <Card key={card.code} padding="md" className="flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#DDF2C5] text-[#28643B]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div>
                      <h3 className="font-display text-base font-bold text-[#17211B]">
                        {formatPartnerTierLabel(card.code, language)}
                      </h3>
                      <p className="text-xs font-medium text-[#4F9D45]">
                        {language === 'id' ? card.feeLabelId : card.feeLabelEn}
                      </p>
                    </div>
                  </div>
                  {isActiveRole ? (
                    <StatusBadge tone="success" label={bi('Aktif', 'Active')} />
                  ) : openApp ? (
                    <StatusBadge
                      tone={toneForAppStatus(openApp.applicationStatus)}
                      label={formatUnifiedApplicationStatus(openApp.applicationStatus, language)}
                    />
                  ) : null}
                </div>

                <ul className="mt-4 space-y-1.5 text-xs text-[#5A695E]">
                  {highlights.map((line) => (
                    <li key={line} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#4F9D45]" aria-hidden="true" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-5 border-t border-[#DCE8D0] pt-3.5 flex flex-wrap gap-2">
                {isActiveRole ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onSwitchWorkspace?.(card.code)}
                  >
                    <span>{bi('Buka Dashboard Peran', 'Open Role Dashboard')}</span>
                  </Button>
                ) : openApp ? (
                  <Button variant="secondary" size="sm" onClick={() => openEditApplication(openApp)}>
                    <span>
                      {['DRAFT', 'REVISION_REQUIRED'].includes(openApp.applicationStatus)
                        ? bi('Lanjutkan Pengajuan', 'Continue Application')
                        : bi('Kelola / Pembayaran', 'Manage / Payment')}
                    </span>
                  </Button>
                ) : (
                  <Button variant="primary" size="sm" onClick={() => openNewWizard(card.code)}>
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {bi(
                        `Ajukan ${formatPartnerTierLabel(card.code, language)}`,
                        `Apply for ${formatPartnerTierLabel(card.code, language)}`
                      )}
                    </span>
                  </Button>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Interactive Application Wizard / Editor */}
      {wizardOpen ? (
        <Card padding="lg" className="border-[#75B843]">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#DCE8D0] pb-4">
            <div>
              <p className="text-xs font-semibold text-[#28643B]">
                {activeDraftApp?.applicationNumber ?? bi('Pengajuan Kemitraan Baru', 'New Application')} ·{' '}
                {formatPartnerTierLabel(selectedTier, language)}
              </p>
              <h3 className="mt-1 font-display text-lg font-bold text-[#17211B]">
                {bi('Formulir & Verifikasi Pengajuan Kemitraan', 'Partnership Application & Verification Form')}
              </h3>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setWizardOpen(false)}>
              {bi('Tutup Form', 'Close Form')}
            </Button>
          </div>

          {/* Step 1: Business & Contact Profile */}
          <div className="mt-5 space-y-4">
            <h4 className="text-sm font-bold text-[#17211B]">
              {bi('1. Profil Pemohon & Rencana Operasional', '1. Applicant & Operational Profile')}
            </h4>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[#17211B]" htmlFor="km-applicant-name">
                  {bi('Nama Penanggung Jawab', 'Applicant Full Name')}
                </label>
                <input
                  id="km-applicant-name"
                  type="text"
                  value={applicantName}
                  onChange={(e) => setApplicantName(e.target.value)}
                  disabled={Boolean(
                    activeDraftApp &&
                      !['DRAFT', 'REVISION_REQUIRED'].includes(activeDraftApp.applicationStatus)
                  )}
                  className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#17211B]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#17211B]" htmlFor="km-store-name">
                  {selectedTier === 'reseller'
                    ? bi('Nama Profil / Channel Promosi', 'Promo Profile / Store Name')
                    : bi('Nama Usaha / Hub / Perusahaan', 'Business / Hub / Company Name')}
                </label>
                <input
                  id="km-store-name"
                  type="text"
                  value={companyOrStoreName}
                  onChange={(e) => setCompanyOrStoreName(e.target.value)}
                  placeholder={bi('Contoh: Kebun Sehat Nusantara', 'e.g. Healthy Botanical Studio')}
                  disabled={Boolean(
                    activeDraftApp &&
                      !['DRAFT', 'REVISION_REQUIRED'].includes(activeDraftApp.applicationStatus)
                  )}
                  className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#17211B]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#17211B]" htmlFor="km-phone">
                  {bi('Nomor WhatsApp Aktif', 'Active WhatsApp Number')}
                </label>
                <input
                  id="km-phone"
                  type="text"
                  value={phoneWhatsapp}
                  onChange={(e) => setPhoneWhatsapp(e.target.value)}
                  disabled={Boolean(
                    activeDraftApp &&
                      !['DRAFT', 'REVISION_REQUIRED'].includes(activeDraftApp.applicationStatus)
                  )}
                  className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#17211B]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#17211B]" htmlFor="km-city">
                  {bi('Kota & Provinsi', 'City & Province')}
                </label>
                <input
                  id="km-city"
                  type="text"
                  value={cityProvince}
                  onChange={(e) => setCityProvince(e.target.value)}
                  placeholder={bi('Contoh: Bandung, Jawa Barat', 'e.g. Bandung, West Java')}
                  disabled={Boolean(
                    activeDraftApp &&
                      !['DRAFT', 'REVISION_REQUIRED'].includes(activeDraftApp.applicationStatus)
                  )}
                  className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#17211B]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#17211B]" htmlFor="km-district">
                  {bi('Kecamatan / Alamat Singkat', 'District / Street Line')}
                </label>
                <input
                  id="km-district"
                  type="text"
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  disabled={Boolean(
                    activeDraftApp &&
                      !['DRAFT', 'REVISION_REQUIRED'].includes(activeDraftApp.applicationStatus)
                  )}
                  className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#17211B]"
                />
              </div>
              {tierFields.map((tf) => (
                <div key={tf.key}>
                  <label className="block text-xs font-medium text-[#17211B]" htmlFor={`km-tf-${tf.key}`}>
                    {tf.label}
                  </label>
                  <input
                    id={`km-tf-${tf.key}`}
                    type="text"
                    value={tierDetails[tf.key] ?? ''}
                    placeholder={tf.placeholder}
                    disabled={Boolean(
                      activeDraftApp &&
                        !['DRAFT', 'REVISION_REQUIRED'].includes(activeDraftApp.applicationStatus)
                    )}
                    onChange={(e) =>
                      setTierDetails((prev) => ({ ...prev, [tf.key]: e.target.value }))
                    }
                    className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#17211B]"
                  />
                </div>
              ))}
            </div>

            {selectedTier !== 'reseller' ? (
              <div className="grid gap-4 rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#17211B]" htmlFor="km-org-type">
                    {bi('Bentuk Badan Usaha', 'Entity Type')}
                  </label>
                  <select
                    id="km-org-type"
                    value={orgEntityType}
                    onChange={(e) => setOrgEntityType(e.target.value as typeof orgEntityType)}
                    className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#17211B]"
                  >
                    <option value="individual">Perorangan / Individual</option>
                    <option value="umkm">UMKM</option>
                    <option value="cv">CV</option>
                    <option value="pt">PT</option>
                    <option value="koperasi">Koperasi</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#17211B]" htmlFor="km-org-nib">
                    {bi('Nomor NIB (Opsional)', 'NIB Number (Optional)')}
                  </label>
                  <input
                    id="km-org-nib"
                    type="text"
                    value={orgNib}
                    onChange={(e) => setOrgNib(e.target.value)}
                    className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#17211B]"
                  />
                </div>
              </div>
            ) : null}

            <div>
              <label className="block text-xs font-medium text-[#17211B]" htmlFor="km-summary">
                {bi('Ringkasan Rencana Kemitraan (min. 10 karakter)', 'Partnership Summary (min. 10 chars)')}
              </label>
              <textarea
                id="km-summary"
                rows={3}
                value={businessSummary}
                onChange={(e) => setBusinessSummary(e.target.value)}
                disabled={Boolean(
                  activeDraftApp &&
                    !['DRAFT', 'REVISION_REQUIRED'].includes(activeDraftApp.applicationStatus)
                )}
                placeholder={bi(
                  'Ceritakan kanal promosi, lokasi layanan, atau kapasitas produk alami Anda...',
                  'Describe your promotional channel, service area, or natural product supply capacity...'
                )}
                className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#17211B]"
              />
            </div>

            {!activeDraftApp ||
            ['DRAFT', 'REVISION_REQUIRED'].includes(activeDraftApp.applicationStatus) ? (
              <div>
                <Button variant="primary" size="sm" disabled={busyAction} onClick={handleSaveDraft}>
                  <span>
                    {editingAppId
                      ? bi('Perbarui Draf Pengajuan', 'Update Application Draft')
                      : bi('Simpan Draf & Lanjutkan', 'Save Draft & Continue')}
                  </span>
                </Button>
              </div>
            ) : null}
          </div>

          {/* Step 2: Documents, Agreement, Payment & Final Submit (after draft exists) */}
          {activeDraftApp ? (
            <div className="mt-6 space-y-6 border-t border-[#DCE8D0] pt-6">
              {/* Documents Upload */}
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-[#17211B] flex items-center gap-2">
                  <Upload className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                  <span>{bi('2. Dokumen Pendukung (Opsional / Kebijakan Tier)', '2. Supporting Documents')}</span>
                </h4>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-[#17211B]" htmlFor="km-doc-type">
                      {bi('Jenis Dokumen', 'Document Type')}
                    </label>
                    <select
                      id="km-doc-type"
                      value={docType}
                      onChange={(e) => setDocType(e.target.value)}
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs text-[#17211B]"
                    >
                      <option value="ktp_or_identity">KTP / Identitas Pemohon</option>
                      <option value="location_photo">Foto Lokasi / Toko</option>
                      <option value="business_license">NIB / Izin Usaha</option>
                      <option value="halal_certificate">Sertifikat Halal / Lab</option>
                      <option value="other">Dokumen Pendukung Lain</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#17211B]" htmlFor="km-doc-file">
                      {bi('Pilih File (JPG/PNG/PDF, maks 5MB)', 'Select File (JPG/PNG/PDF, max 5MB)')}
                    </label>
                    <input
                      id="km-doc-file"
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      onChange={handleFilePick}
                      className="mt-1 w-full text-xs text-[#5A695E]"
                    />
                  </div>
                  <div className="flex items-end">
                    <Button variant="outline" size="sm" disabled={busyAction} onClick={handleUploadDocument}>
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{bi('Unggah Dokumen', 'Upload Document')}</span>
                    </Button>
                  </div>
                </div>

                {activeDraftApp.documents.length > 0 ? (
                  <div className="space-y-1.5 rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3">
                    {activeDraftApp.documents.map((d) => (
                      <div key={d.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-2 text-[#17211B]">
                          <FileText className="h-3.5 w-3.5 text-[#28643B]" aria-hidden="true" />
                          <span>{d.fileName}</span>
                          <span className="text-[#7F8D82]">· {d.docType}</span>
                        </span>
                        <a
                          href={`/api/partnership/documents/${d.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-[#28643B] hover:underline"
                        >
                          {bi('Unduh', 'Download')}
                        </a>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>

              {/* Digital Partnership Agreement */}
              <div className="space-y-3 border-t border-[#DCE8D0] pt-5">
                <h4 className="text-sm font-bold text-[#17211B] flex items-center gap-2">
                  <FileCheck2 className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                  <span>{bi('3. Persetujuan Perjanjian Kemitraan DGOINKS', '3. DGOINKS Partnership Agreement')}</span>
                </h4>
                <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3.5 text-xs leading-relaxed text-[#5A695E]">
                  {selectedTier === 'reseller'
                    ? bi(
                        'Affiliate Reseller DGOINKS beroperasi berbasis tautan rujukan & QR promo resmi PT AINK JAYA SEJAHTERA tanpa pembelian stok wajib, tanpa kewajiban stok fisik, dan menerima komisi Level-1 hanya dari transaksi produk lunas (bukan dari biaya pendaftaran).',
                        'DGOINKS Affiliate Resellers promote via official referral links & QR promo with zero mandatory stock purchases and earn Level-1 commission strictly from verified paid product orders.'
                      )
                    : bi(
                        'Mitra DGOINKS berkomitmen menjaga standar produk fisik alami, halal & thoyyib, serta mematuhi tata kelola PT AINK JAYA SEJAHTERA tanpa skema MLM.',
                        'DGOINKS partners uphold natural, halal & thoyyib product standards under PT AINK JAYA SEJAHTERA governance with zero MLM structure.'
                      )}
                </div>

                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-[220px] flex-1">
                    <label className="block text-xs font-medium text-[#17211B]" htmlFor="km-sign-name">
                      {bi('Nama Lengkap Penanda Tangan Digital', 'Digital Signer Full Name')}
                    </label>
                    <input
                      id="km-sign-name"
                      type="text"
                      value={signatureText}
                      onChange={(e) => setSignatureText(e.target.value)}
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-sm text-[#17211B]"
                    />
                  </div>
                  <label className="flex items-center gap-2 py-2 text-xs font-medium text-[#17211B] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={agreementChecked}
                      onChange={(e) => setAgreementChecked(e.target.checked)}
                    />
                    <span>{bi('Saya menyetujui Syarat & Ketentuan Kemitraan', 'I agree to the Partnership Terms')}</span>
                  </label>
                  <Button variant="secondary" size="sm" disabled={busyAction} onClick={handleSignAgreement}>
                    <span>
                      {activeDraftApp.acceptedTermsAt
                        ? bi('Perjanjian Tercatat ✓', 'Agreement Signed ✓')
                        : bi('Simpan Persetujuan', 'Sign Agreement')}
                    </span>
                  </Button>
                </div>
              </div>

              {/* Affiliate Reseller Mandatory Rp50.000 Payment Section */}
              {requiresRegistrationFee(activeDraftApp.partnershipTier) ? (
                <div className="space-y-3 rounded-[14px] border border-[#D8C49A] bg-[#FFF8E6]/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-[#17211B] flex items-center gap-2">
                      <CreditCard className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                      <span>
                        {bi(
                          '4. Pembayaran Biaya Pendaftaran Affiliate Reseller: Rp50.000',
                          '4. Affiliate Reseller Registration Fee: Rp50,000'
                        )}
                      </span>
                    </h4>
                    <StatusBadge
                      tone={toneForPayStatus(activeDraftApp.paymentStatus)}
                      label={formatUnifiedPaymentStatus(activeDraftApp.paymentStatus, language)}
                    />
                  </div>
                  <p className="text-xs text-[#5A695E]">
                    {bi(
                      'Biaya pendaftaran tetap sebesar Rp50.000 wajib lunas terverifikasi (PAID) sebelum admin menyetujui dan mengaktifkan akun Affiliate Reseller Anda.',
                      'The fixed Rp50,000 registration fee must be verified PAID before admin can approve and activate your Affiliate Reseller account.'
                    )}
                  </p>

                  {activeDraftApp.paymentStatus !== 'PAID' ? (
                    <div className="space-y-3 pt-1">
                      <div className="flex flex-wrap items-end gap-3">
                        <div>
                          <label className="block text-xs font-medium text-[#17211B]" htmlFor="km-pay-method">
                            {bi('Metode Pembayaran', 'Payment Method')}
                          </label>
                          <select
                            id="km-pay-method"
                            value={payMethod}
                            onChange={(e) => setPayMethod(e.target.value as 'bank_transfer' | 'qris')}
                            className="mt-1 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs text-[#17211B]"
                          >
                            <option value="bank_transfer">Transfer Bank Resmi (PT AINK JAYA SEJAHTERA)</option>
                            <option value="qris">QRIS Resmi DGOINKS</option>
                          </select>
                        </div>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={busyAction}
                          onClick={() => handleInitiatePayment(activeDraftApp.id)}
                        >
                          <span>
                            {activeDraftApp.payment
                              ? bi(`Tagihan Aktif: ${activeDraftApp.payment.paymentNumber}`, `Invoice: ${activeDraftApp.payment.paymentNumber}`)
                              : bi('Buat Tagihan Rp50.000', 'Create Rp50,000 Invoice')}
                          </span>
                        </Button>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="block text-xs font-medium text-[#17211B]" htmlFor="km-pay-ref">
                            {bi('Nomor Referensi Transfer / QRIS', 'Transfer / QRIS Reference')}
                          </label>
                          <input
                            id="km-pay-ref"
                            type="text"
                            value={gatewayRef}
                            onChange={(e) => setGatewayRef(e.target.value)}
                            placeholder="TRX-2026-..."
                            className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs text-[#17211B]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#17211B]" htmlFor="km-pay-note">
                            {bi('Catatan Bukti Pembayaran', 'Payment Proof Notes')}
                          </label>
                          <input
                            id="km-pay-note"
                            type="text"
                            value={proofNotes}
                            onChange={(e) => setProofNotes(e.target.value)}
                            placeholder={bi('Nama pengirim & tanggal transfer', 'Sender name & date')}
                            className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs text-[#17211B]"
                          />
                        </div>
                      </div>

                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busyAction}
                        onClick={() => handleSubmitPaymentProof(activeDraftApp.id)}
                      >
                        <span>{bi('Kirim Bukti Pembayaran Rp50.000', 'Submit Rp50,000 Payment Proof')}</span>
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Final Submit Action */}
              {['DRAFT', 'REVISION_REQUIRED'].includes(activeDraftApp.applicationStatus) ? (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DCE8D0] pt-4">
                  <p className="text-xs text-[#5A695E]">
                    {bi(
                      'Pastikan profil dan perjanjian sudah disimpan sebelum mengirim pengajuan ke admin.',
                      'Ensure profile and partnership agreement are saved before final submission.'
                    )}
                  </p>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={busyAction}
                    onClick={() => handleSubmitFinalApplication(activeDraftApp.id)}
                  >
                    <span>
                      {activeDraftApp.applicationStatus === 'REVISION_REQUIRED'
                        ? bi('Kirim Ulang Revisi ke Admin', 'Resubmit Revision to Admin')
                        : bi('Kirim Pengajuan Resmi ke Admin', 'Submit Official Application')}
                    </span>
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </Card>
      ) : null}

      {/* Application List */}
      <Card padding="lg">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold text-[#17211B]">
              {bi('Daftar & Status Pengajuan Kemitraan', 'Partnership Applications & Status')}
            </h3>
            <p className="mt-0.5 text-xs text-[#5A695E]">
              {bi(
                'Status Pengajuan, Status Pembayaran, dan Status Aktivasi dipantau terpisah secara real-time.',
                'Application Status, Payment Status, and Activation Status are tracked separately.'
              )}
            </p>
          </div>
          <Handshake className="h-5 w-5 text-[#28643B]" aria-hidden="true" />
        </div>

        <div className="mt-4">
          {applications.length === 0 ? (
            <EmptyState
              title={bi('Belum Ada Pengajuan Kemitraan', 'No Partnership Applications Yet')}
              description={bi(
                'Pilih salah satu dari 4 kategori kemitraan di atas untuk memulai pengajuan resmi.',
                'Select one of the 4 official partnership tiers above to start an application.'
              )}
            />
          ) : (
            <div className="space-y-4">
              {applications.map((app) => (
                <div
                  key={app.id}
                  className="rounded-[16px] border border-[#DCE8D0] bg-[#FFFFFF] p-4 space-y-3"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="text-xs font-mono text-[#5A695E] tabular-nums">
                        {app.applicationNumber || app.id.slice(0, 8)} ·{' '}
                        {formatPartnerTierLabel(app.partnershipTier, language)}
                      </p>
                      <h4 className="mt-0.5 font-display text-base font-bold text-[#17211B]">
                        {app.companyOrStoreName}
                      </h4>
                      <p className="mt-0.5 text-xs text-[#5A695E]">
                        {app.cityProvince}
                        {app.district ? ` · ${app.district}` : ''}
                        {requiresRegistrationFee(app.partnershipTier)
                          ? ` · Biaya Daftar: Rp${AFFILIATE_RESELLER_REGISTRATION_FEE_IDR.toLocaleString('id-ID')}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <StatusBadge
                        tone={toneForAppStatus(app.applicationStatus)}
                        label={`${bi('Pengajuan', 'App')}: ${formatUnifiedApplicationStatus(app.applicationStatus, language)}`}
                      />
                      <StatusBadge
                        tone={toneForPayStatus(app.paymentStatus)}
                        label={`${bi('Bayar', 'Pay')}: ${formatUnifiedPaymentStatus(app.paymentStatus, language)}`}
                      />
                      <StatusBadge
                        tone={toneForActivation(app.activationStatus)}
                        label={`${bi('Aktivasi', 'Active')}: ${formatUnifiedActivationStatus(app.activationStatus, language)}`}
                      />
                    </div>
                  </div>

                  {app.reviewNotes || app.statusReason ? (
                    <div className="rounded-[10px] border border-[#D8C49A] bg-[#FFF8E6] px-3 py-2 text-xs text-[#5E420D]">
                      <strong>{bi('Catatan Admin:', 'Admin Note:')}</strong>{' '}
                      {app.reviewNotes || app.statusReason}
                    </div>
                  ) : null}

                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" onClick={() => openEditApplication(app)}>
                      <span>
                        {['DRAFT', 'REVISION_REQUIRED'].includes(app.applicationStatus)
                          ? bi('Edit & Kirim Pengajuan', 'Edit & Submit')
                          : requiresRegistrationFee(app.partnershipTier) && app.paymentStatus !== 'PAID'
                            ? bi('Detail & Bayar Rp50.000', 'Details & Pay Rp50,000')
                            : bi('Lihat Detail & Dokumen', 'View Details & Docs')}
                      </span>
                    </Button>
                    {canCancelPartnerApplication(app.applicationStatus as any) ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyAction}
                        onClick={() => handleCancelApplication(app.id)}
                      >
                        <span className="text-[#9F303F]">{bi('Batalkan', 'Cancel')}</span>
                      </Button>
                    ) : null}
                  </div>

                  {app.history.length > 0 ? (
                    <div className="border-t border-[#DCE8D0] pt-2.5 space-y-1">
                      {app.history.slice(-4).map((h) => (
                        <div
                          key={h.id}
                          className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5A695E]"
                        >
                          <span className="flex items-center gap-1.5">
                            <Clock className="h-3 w-3 text-[#4F9D45]" aria-hidden="true" />
                            <strong className="text-[#17211B]">{h.toStatus}</strong>
                            {h.decisionReason ? ` — ${h.decisionReason}` : ''}
                          </span>
                          <span className="font-mono tabular-nums">
                            {h.createdAt.slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
