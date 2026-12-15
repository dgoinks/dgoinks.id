import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CreditCard,
  ExternalLink,
  FileClock,
  FileText,
  Handshake,
  Package,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Truck,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DGOINKS_HUB_PACKAGE_NAME,
  DGOINKS_HUB_PACKAGE_PRICE_IDR,
} from '../../shared/dgoinksHubPackage';
import { formatCurrencyAmount, formatPartnerTierLabel } from '../../shared/ecosystem';
const formatCurrencyIdr = (amount: number) => formatCurrencyAmount(amount, 'IDR') ?? 'Rp0';
import {
  ADMIN_PARTNERSHIP_SUBMENUS,
  AFFILIATE_RESELLER_REGISTRATION_FEE_IDR,
  formatUnifiedActivationStatus,
  formatUnifiedApplicationStatus,
  formatUnifiedPaymentStatus,
  type AdminPartnershipSubmenuId,
} from '../../shared/unifiedPartnership';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge, type BadgeTone } from '../ui/StatusBadge';

interface AdminPartnershipManagementViewProps {
  submenuId: AdminPartnershipSubmenuId;
  onSelectSubmenu: (id: AdminPartnershipSubmenuId) => void;
  onPublicDataChanged: () => Promise<void>;
}

interface EnrichedPartnershipApplication {
  id: string;
  applicationNumber: string;
  userId: string | null;
  organizationId: string | null;
  partnershipTier: string;
  companyOrStoreName: string;
  applicantName: string;
  phoneWhatsapp: string;
  email: string;
  cityProvince: string;
  district: string | null;
  businessSummary: string;
  businessDetailsJson?: string | null;
  categoryDetailsJson?: string | null;
  applicationStatus: string;
  paymentStatus: string;
  activationStatus: string;
  reviewNotes: string | null;
  statusReason: string | null;
  registrationFeeAmount: number;
  hubPackageAmount?: number;
  acceptedTermsAt: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  activatedAt: string | null;
  paymentDueAt?: string | null;
  reminderDay7SentAt?: string | null;
  reminderDay14SentAt?: string | null;
  expiredAt?: string | null;
  hubTimeline?: {
    approvedAt: string | null;
    paymentDueAt: string | null;
    elapsedDays: number;
    daysRemaining: number;
    shouldSendDay7Reminder: boolean;
    shouldSendDay14Reminder: boolean;
    isExpired: boolean;
  } | null;
  packageOrder?: {
    id: string;
    orderNumber: string;
    packageCodeSnapshot: string;
    packageNameSnapshot: string;
    productValueSnapshot: number;
    totalAmountSnapshot: number;
    paymentStatus: string;
    fulfillmentStatus: string;
    courierName?: string | null;
    trackingNumber?: string | null;
    deliveryProofUrl?: string | null;
    deliveryProofNotes?: string | null;
    preparedAt?: string | null;
    deliveredAt?: string | null;
    items: Array<{
      productId?: string;
      skuSnapshot?: string;
      productNameSnapshot?: string;
      unitLabelSnapshot?: string;
      unitRetailPriceSnapshot?: number;
      quantity: number;
      lineTotalValue?: number;
    }>;
  } | null;
  createdAt: string;
  documents: Array<{
    id: string;
    docType: string;
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    uploadedAt: string;
  }>;
  agreement: {
    id: string;
    agreementVersion: string;
    signerName?: string;
    signatureText?: string | null;
    acceptedAt: string;
  } | null;
  payment: {
    id: string;
    paymentNumber: string;
    amount: number;
    paymentMethod: string;
    paymentStatus: string;
    gatewayReference?: string | null;
    paymentReference?: string | null;
    proofNotes: string | null;
    rejectionReason: string | null;
    paidAt: string | null;
    verifiedAt: string | null;
  } | null;
  history: Array<{
    id: string;
    fromStatus: string | null;
    toStatus: string;
    decisionReason: string | null;
    actorEmail: string | null;
    createdAt: string;
  }>;
  applicantAccount: {
    id: string;
    memberId: string | null;
    fullName: string;
    email: string;
    phoneWhatsapp: string | null;
    accountStatus: string;
  } | null;
  organization: {
    id: string;
    name: string;
    entityType: string;
    nibNumber: string | null;
    npwpNumber: string | null;
    cityProvince: string | null;
  } | null;
  membership: {
    id: string;
    partnerCode: string;
    activationStatus: string;
  } | null;
}

interface SupplierProposalRecord {
  id: string;
  proposalNumber: string;
  supplierId: string;
  userId: string;
  productName: string;
  proposedSku: string | null;
  unitLabel: string;
  naturalIngredients: string;
  originInfo: string | null;
  halalReference: string | null;
  proposedHppAmount: number;
  proposedRetailPriceAmount: number;
  description: string;
  status: string;
  publishedProductId: string | null;
  reviewNotes: string | null;
  createdAt: string;
}

interface PayoutRequestRecord {
  id: string;
  payoutNumber: string;
  userId: string;
  requestedAmount: number;
  bankName: string;
  bankAccountNumber: string;
  bankAccountHolder: string;
  status: string;
  paymentReference: string | null;
  notes: string | null;
  createdAt: string;
  processedAt: string | null;
}

interface AuditLogEntry {
  id: string;
  actorUserId: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  action: string;
  targetTable: string | null;
  targetId: string | null;
  detailsJson: string | null;
  createdAt: string;
}

interface ApprovalHistoryEntry {
  id: string;
  applicationId: string;
  fromStatus: string | null;
  toStatus: string;
  decisionReason: string | null;
  actorEmail: string | null;
  createdAt: string;
}

function getAppStatusTone(status: string): BadgeTone {
  switch (status.toUpperCase()) {
    case 'APPROVED':
    case 'ACTIVE':
    case 'PRODUCT_DELIVERED':
      return 'success';
    case 'UNDER_REVIEW':
    case 'SUBMITTED':
    case 'PAYMENT_VERIFIED':
    case 'PRODUCT_PREPARATION':
      return 'info';
    case 'REVISION_REQUIRED':
    case 'APPROVED_PENDING_PAYMENT':
      return 'warning';
    case 'REJECTED':
    case 'CANCELLED':
    case 'EXPIRED':
      return 'error';
    default:
      return 'neutral';
  }
}

function getPayStatusTone(status: string): BadgeTone {
  switch (status.toUpperCase()) {
    case 'PAID':
      return 'success';
    case 'PENDING':
      return 'info';
    case 'UNPAID':
      return 'warning';
    case 'FAILED':
    case 'REFUNDED':
      return 'error';
    default:
      return 'neutral';
  }
}

function getActStatusTone(status: string): BadgeTone {
  switch (status.toUpperCase()) {
    case 'ACTIVE':
      return 'success';
    case 'PENDING_ACTIVATION':
      return 'info';
    case 'SUSPENDED':
      return 'warning';
    case 'REVOKED':
      return 'error';
    default:
      return 'neutral';
  }
}

function parseCategoryDetails(raw: string | null): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function AdminPartnershipManagementView({
  submenuId,
  onSelectSubmenu,
  onPublicDataChanged,
}: AdminPartnershipManagementViewProps) {
  const { language, bi } = useLocalizedCopy();
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<EnrichedPartnershipApplication[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [supplierProposals, setSupplierProposals] = useState<SupplierProposalRecord[]>([]);
  const [payoutRequests, setPayoutRequests] = useState<PayoutRequestRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [approvalHistory, setApprovalHistory] = useState<ApprovalHistoryEntry[]>([]);

  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const [decisionReason, setDecisionReason] = useState('');
  const [hubCourierName, setHubCourierName] = useState('Armada PT AINK JAYA SEJAHTERA');
  const [hubTrackingNumber, setHubTrackingNumber] = useState('');
  const [hubDeliveryProofUrl, setHubDeliveryProofUrl] = useState('');
  const [hubDeliveryProofNotes, setHubDeliveryProofNotes] = useState('');
  const [sweepBusy, setSweepBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const [proposalNotes, setProposalNotes] = useState<Record<string, string>>({});
  const [payoutRefDraft, setPayoutRefDraft] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const activeSubmenuDef = useMemo(
    () => ADMIN_PARTNERSHIP_SUBMENUS.find((s) => s.id === submenuId) ?? ADMIN_PARTNERSHIP_SUBMENUS[0],
    [submenuId]
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ submenu: submenuId });
      if (searchQuery.trim()) params.set('search', searchQuery.trim());

      const appsPromise = apiFetch(`/api/enterprise/partnership/applications?${params.toString()}`, {
        credentials: 'same-origin',
      });
      const auditPromise =
        submenuId === 'pm_audit_logs'
          ? apiFetch('/api/enterprise/partnership/audit-logs', { credentials: 'same-origin' })
          : Promise.resolve(null);

      const [appsRes, auditRes] = await Promise.all([appsPromise, auditPromise]);
      const appsJson = await appsRes.json();
      if (!appsRes.ok) {
        setError(
          appsJson.message ??
            bi('Gagal memuat data manajemen kemitraan.', 'Unable to load partnership management data.')
        );
        return;
      }

      const loadedItems: EnrichedPartnershipApplication[] = Array.isArray(appsJson.items)
        ? appsJson.items
        : [];
      setItems(loadedItems);
      setCounts(appsJson.counts && typeof appsJson.counts === 'object' ? appsJson.counts : {});
      setSupplierProposals(
        Array.isArray(appsJson.supplierProposals) ? appsJson.supplierProposals : []
      );
      setPayoutRequests(Array.isArray(appsJson.payoutRequests) ? appsJson.payoutRequests : []);

      if (auditRes) {
        const auditJson = await auditRes.json();
        if (auditRes.ok) {
          setAuditLogs(Array.isArray(auditJson.auditLogs) ? auditJson.auditLogs : []);
          setApprovalHistory(
            Array.isArray(auditJson.approvalHistory) ? auditJson.approvalHistory : []
          );
        }
      }
    } catch {
      setError(
        bi(
          'Tidak dapat terhubung ke layanan manajemen kemitraan.',
          'Unable to connect to partnership management service.'
        )
      );
    } finally {
      setLoading(false);
    }
  }, [submenuId, searchQuery, language]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedApp = useMemo(
    () => items.find((item) => item.id === selectedAppId) ?? null,
    [items, selectedAppId]
  );

  const handleApplicationAction = async (
    applicationId: string,
    action:
      | 'mark_under_review'
      | 'initial_approve'
      | 'request_revision'
      | 'verify_payment'
      | 'reject_payment'
      | 'prepare_hub_package'
      | 'deliver_hub_package'
      | 'approve'
      | 'activate'
      | 'reject'
      | 'suspend'
      | 'revoke',
    activateImmediately = true
  ) => {
    setActionBusy(true);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        action,
        reason: decisionReason.trim() || undefined,
        activateImmediately,
      };
      if (action === 'deliver_hub_package') {
        payload.courierName = hubCourierName.trim() || undefined;
        payload.trackingNumber = hubTrackingNumber.trim() || undefined;
        payload.deliveryProofUrl = hubDeliveryProofUrl.trim() || undefined;
        payload.deliveryProofNotes =
          hubDeliveryProofNotes.trim() || decisionReason.trim() || undefined;
      }

      const res = await apiFetch(
        `/api/enterprise/partnership/applications/${encodeURIComponent(applicationId)}/action`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload),
        }
      );
      const json = await res.json();
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: json.message ?? bi('Aksi gagal diproses.', 'Failed to apply action.'),
        });
        return;
      }
      setFeedback({
        type: 'success',
        message: json.message ?? bi('Keputusan kemitraan berhasil disimpan.', 'Decision saved.'),
      });
      setDecisionReason('');
      if (action === 'deliver_hub_package') {
        setHubTrackingNumber('');
        setHubDeliveryProofUrl('');
        setHubDeliveryProofNotes('');
      }
      await loadData();
      await onPublicDataChanged();
    } catch {
      setFeedback({
        type: 'error',
        message: bi('Kesalahan jaringan saat memproses keputusan.', 'Network error while processing action.'),
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleSweepHubDeadlines = async () => {
    setSweepBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/enterprise/partnership/hub-reminders/sweep', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message:
            json.message ??
            bi('Gagal memindai tenggat 30 hari DGOINKS HUB.', 'Failed to sweep DGOINKS HUB deadlines.'),
        });
        return;
      }
      setFeedback({
        type: 'success',
        message:
          json.message ??
          bi('Pemindaian tenggat 30 hari DGOINKS HUB selesai.', 'DGOINKS HUB 30-day deadline sweep complete.'),
      });
      await loadData();
    } catch {
      setFeedback({
        type: 'error',
        message: bi('Gangguan jaringan saat memindai tenggat Hub.', 'Network error sweeping Hub deadlines.'),
      });
    } finally {
      setSweepBusy(false);
    }
  };

  const handleReviewSupplierProposal = async (
    proposalId: string,
    decision: 'approve' | 'request_revision' | 'reject'
  ) => {
    setActionBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch(
        `/api/enterprise/partnership/supplier-proposals/${encodeURIComponent(proposalId)}/review`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            decision,
            reviewNotes: (proposalNotes[proposalId] ?? '').trim() || undefined,
          }),
        }
      );
      const json = await res.json();
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: json.message ?? bi('Gagal meninjau usulan produk.', 'Failed to review product proposal.'),
        });
        return;
      }
      setFeedback({
        type: 'success',
        message:
          decision === 'approve'
            ? bi('Produk supplier disetujui dan dipublikasikan ke katalog resmi.', 'Supplier product approved and published to catalog.')
            : bi('Status usulan produk supplier diperbarui.', 'Supplier product proposal updated.'),
      });
      await loadData();
      await onPublicDataChanged();
    } catch {
      setFeedback({
        type: 'error',
        message: bi('Kesalahan jaringan saat meninjau usulan produk.', 'Network error while reviewing proposal.'),
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleProcessPayout = async (
    payoutId: string,
    decision: 'approved' | 'paid' | 'rejected'
  ) => {
    setActionBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch(
        `/api/enterprise/partnership/payouts/${encodeURIComponent(payoutId)}/process`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            decision,
            paymentReference: (payoutRefDraft[payoutId] ?? '').trim() || undefined,
          }),
        }
      );
      const json = await res.json();
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: json.message ?? bi('Gagal memproses pencairan komisi.', 'Failed to process payout request.'),
        });
        return;
      }
      setFeedback({
        type: 'success',
        message: bi('Status pencairan komisi afiliasi berhasil diperbarui.', 'Affiliate payout status updated.'),
      });
      await loadData();
    } catch {
      setFeedback({
        type: 'error',
        message: bi('Kesalahan jaringan saat memproses pencairan.', 'Network error while processing payout.'),
      });
    } finally {
      setActionBusy(false);
    }
  };

  const showSupplierProposalsPanel =
    submenuId === 'pm_suppliers' ||
    submenuId === 'pm_pending' ||
    (submenuId === 'pm_all' && supplierProposals.some((p) => p.status === 'pending_review'));

  const showPayoutsPanel =
    submenuId === 'pm_payments' ||
    submenuId === 'pm_history' ||
    submenuId === 'pm_resellers';

  return (
    <div className="space-y-6">
      {/* Header & Quick Submenu Switcher */}
      <Card padding="md" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#28643B]">
              {bi('MANAJEMEN KEMITRAAN TERPADU · PT AINK JAYA SEJAHTERA', 'UNIFIED PARTNERSHIP MANAGEMENT · PT AINK JAYA SEJAHTERA')}
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#17211B]">
              {language === 'en' ? activeSubmenuDef.labelEn : activeSubmenuDef.labelId}
            </h1>
            <p className="text-xs sm:text-sm text-[#5A695E]">
              {bi(
                'Verifikasi pengajuan satu akun multi-peran, paket tunggal DGOINKS HUB PARTNER Rp500.000 (tenggat 30 hari & bukti serah terima), biaya daftar Rp50.000 Affiliate Reseller, dan jejak audit resmi.',
                'Verify single-account multi-role applications, DGOINKS HUB PARTNER Rp500,000 single package lifecycle (30-day window & delivery proof), Affiliate Reseller Rp50,000 fees, and audit trail.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleSweepHubDeadlines}
              disabled={sweepBusy || loading}
              className="whitespace-nowrap shrink-0"
            >
              <Clock className="h-4 w-4" />
              <span>
                {sweepBusy
                  ? bi('Memindai Tenggat...', 'Sweeping...')
                  : bi('Sweep Tenggat 30 Hari', 'Sweep 30-Day Deadlines')}
              </span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={loadData}
              disabled={loading}
              className="whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              <span>{bi('Muat Ulang', 'Refresh')}</span>
            </Button>
          </div>
        </div>

        {/* 13-Submenu Horizontal Strip */}
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {ADMIN_PARTNERSHIP_SUBMENUS.map((sub) => {
            const active = submenuId === sub.id;
            const countVal = counts[sub.id];
            return (
              <button
                key={sub.id}
                type="button"
                onClick={() => onSelectSubmenu(sub.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-[10px] border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-[#28643B] bg-[#28643B] text-[#FAFFF4]'
                    : 'border-[#DCE8D0] bg-[#FAFFF4] text-[#17211B] hover:bg-[#DDF2C5]'
                }`}
              >
                <span>{language === 'en' ? sub.labelEn : sub.labelId}</span>
                {typeof countVal === 'number' ? (
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      active ? 'bg-[#A8D92F] text-[#17211B]' : 'bg-[#FFFFFF] text-[#28643B]'
                    }`}
                  >
                    {countVal}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Search Input (when not on Audit Logs) */}
        {submenuId !== 'pm_audit_logs' ? (
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5A695E]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={bi(
                'Cari nomor pengajuan, ID Member, nama usaha, email, kota...',
                'Search application no., Member ID, business, email, city...'
              )}
              className="w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] py-2 pl-9 pr-3 text-sm text-[#17211B] focus:border-[#28643B] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>
        ) : null}
      </Card>

      {feedback ? (
        <div
          role="alert"
          className={`flex items-center justify-between gap-3 rounded-[14px] border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-[#75B843]/40 bg-[#DDF2C5] text-[#17211B]'
              : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded p-1 hover:bg-black/5 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      {loading ? (
        <LoadingState rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : submenuId === 'pm_audit_logs' ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card padding="md" className="space-y-4">
            <div className="flex items-center gap-2">
              <FileClock className="h-5 w-5 text-[#28643B]" />
              <h2 className="font-display text-base font-bold text-[#17211B]">
                {bi('Riwayat Persetujuan Kemitraan', 'Partnership Approval History')}
              </h2>
            </div>
            {approvalHistory.length === 0 ? (
              <EmptyState
                title={bi('Belum ada riwayat keputusan', 'No approval history yet')}
                description={bi(
                  'Perubahan status pengajuan dan pembayaran akan tercatat otomatis di sini.',
                  'Application and payment status transitions will appear here.'
                )}
              />
            ) : (
              <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                {approvalHistory.map((h) => (
                  <div
                    key={h.id}
                    className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#28643B]">
                        {(h.fromStatus || 'NEW')} → {h.toStatus}
                      </span>
                      <span className="font-mono text-[11px] text-[#5A695E] tabular-nums">
                        {new Date(h.createdAt).toLocaleString('id-ID')}
                      </span>
                    </div>
                    {h.decisionReason ? (
                      <p className="text-[#17211B]">{h.decisionReason}</p>
                    ) : null}
                    <p className="text-[11px] text-[#5A695E]">
                      {bi('Aktor', 'Actor')}: {h.actorEmail || 'System'} · App ID: {h.applicationId.slice(0, 8)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card padding="md" className="space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#28643B]" />
              <h2 className="font-display text-base font-bold text-[#17211B]">
                {bi('Log Audit Aktivitas Kemitraan', 'Partnership Audit Trail')}
              </h2>
            </div>
            {auditLogs.length === 0 ? (
              <EmptyState
                title={bi('Belum ada catatan audit', 'No audit logs yet')}
                description={bi(
                  'Seluruh aktivitas sensitif kemitraan tercatat di sini.',
                  'All partnership actions are recorded here.'
                )}
              />
            ) : (
              <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                {auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] p-3 text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#17211B]">{log.action}</span>
                      <span className="font-mono text-[11px] text-[#5A695E] tabular-nums">
                        {new Date(log.createdAt).toLocaleString('id-ID')}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5A695E]">
                      {log.actorEmail || 'System'} ({log.actorRole || '-'}) · {log.targetTable || '-'}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : (
        <>
          {/* Applications Table */}
          <Card padding="md" className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#17211B] flex items-center gap-2">
                <Handshake className="h-5 w-5 text-[#28643B]" />
                <span>
                  {bi('Daftar Pengajuan Kemitraan', 'Partnership Applications')} ({items.length})
                </span>
              </h2>
            </div>

            {items.length === 0 ? (
              <EmptyState
                title={bi('Tidak ada pengajuan pada kategori ini', 'No applications in this view')}
                description={bi(
                  'Belum ada pengajuan kemitraan yang cocok dengan filter atau pencarian saat ini.',
                  'No partnership applications match the current submenu or search filter.'
                )}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-[#DCE8D0] text-[11px] uppercase tracking-wider text-[#5A695E]">
                      <th className="py-2.5 pr-3">{bi('No. & Akun Member', 'App No. & Member ID')}</th>
                      <th className="py-2.5 pr-3">{bi('Kategori', 'Tier')}</th>
                      <th className="py-2.5 pr-3">{bi('Usaha & Wilayah', 'Business & Region')}</th>
                      <th className="py-2.5 pr-3">{bi('Status Pengajuan', 'Application')}</th>
                      <th className="py-2.5 pr-3">{bi('Status Pembayaran', 'Payment')}</th>
                      <th className="py-2.5 pr-3">{bi('Status Aktivasi', 'Activation')}</th>
                      <th className="py-2.5 text-right">{bi('Tindakan', 'Action')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE8D0]/60">
                    {items.map((app) => (
                      <tr key={app.id} className="hover:bg-[#FAFFF4]/80">
                        <td className="py-3 pr-3 align-top">
                          <p className="font-mono text-xs font-bold text-[#17211B]">
                            {app.applicationNumber}
                          </p>
                          <p className="text-xs font-semibold text-[#28643B]">
                            {app.applicantAccount?.memberId || bi('Belum terhubung', 'Unlinked')} ·{' '}
                            {app.applicantName}
                          </p>
                          <p className="text-[11px] text-[#5A695E]">{app.email}</p>
                        </td>
                        <td className="py-3 pr-3 align-top">
                          <p className="font-semibold text-[#17211B]">
                            {formatPartnerTierLabel(app.partnershipTier as any, language)}
                          </p>
                          {app.partnershipTier === 'reseller' ? (
                            <p className="text-[11px] font-medium text-[#5A695E] tabular-nums">
                              {bi('Biaya Daftar', 'Reg. Fee')}:{' '}
                              {formatCurrencyIdr(AFFILIATE_RESELLER_REGISTRATION_FEE_IDR)}
                            </p>
                          ) : app.partnershipTier === 'dgoinks_hub' ? (
                            <p className="text-[11px] font-medium text-[#28643B] tabular-nums">
                              {bi('Paket Tunggal:', 'Single Package:')}{' '}
                              {formatCurrencyIdr(DGOINKS_HUB_PACKAGE_PRICE_IDR)}
                              {app.applicationStatus === 'APPROVED_PENDING_PAYMENT' && app.hubTimeline
                                ? ` · Sisa ${app.hubTimeline.daysRemaining} hari`
                                : ''}
                            </p>
                          ) : null}
                        </td>
                        <td className="py-3 pr-3 align-top">
                          <p className="font-semibold text-[#17211B]">{app.companyOrStoreName}</p>
                          <p className="text-[11px] text-[#5A695E]">{app.cityProvince}</p>
                        </td>
                        <td className="py-3 pr-3 align-top">
                          <StatusBadge
                            tone={getAppStatusTone(app.applicationStatus)}
                            label={formatUnifiedApplicationStatus(
                              app.applicationStatus,
                              language,
                              app.partnershipTier
                            )}
                          />
                        </td>
                        <td className="py-3 pr-3 align-top">
                          <StatusBadge
                            tone={getPayStatusTone(app.paymentStatus)}
                            label={formatUnifiedPaymentStatus(
                              app.paymentStatus,
                              language,
                              app.partnershipTier === 'dgoinks_hub'
                                ? DGOINKS_HUB_PACKAGE_PRICE_IDR
                                : undefined
                            )}
                          />
                        </td>
                        <td className="py-3 pr-3 align-top">
                          <StatusBadge
                            tone={getActStatusTone(app.activationStatus)}
                            label={formatUnifiedActivationStatus(app.activationStatus, language)}
                          />
                        </td>
                        <td className="py-3 text-right align-top">
                          <Button
                            size="sm"
                            variant="secondary"
                            className="whitespace-nowrap shrink-0"
                            onClick={() => {
                              setSelectedAppId(app.id);
                              setDecisionReason('');
                              setHubCourierName(
                                app.packageOrder?.courierName || 'Armada PT AINK JAYA SEJAHTERA'
                              );
                              setHubTrackingNumber(app.packageOrder?.trackingNumber || '');
                              setHubDeliveryProofUrl(app.packageOrder?.deliveryProofUrl || '');
                              setHubDeliveryProofNotes(app.packageOrder?.deliveryProofNotes || '');
                            }}
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" />
                            <span>{bi('Periksa', 'Inspect')}</span>
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Supplier Natural Product Proposals Queue */}
          {showSupplierProposalsPanel ? (
            <Card padding="md" className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-[#17211B] flex items-center gap-2">
                  <Package className="h-5 w-5 text-[#28643B]" />
                  <span>
                    {bi('Kurasi Usulan Produk Supplier', 'Supplier Product Proposal Curation')} (
                    {supplierProposals.length})
                  </span>
                </h2>
              </div>
              {supplierProposals.length === 0 ? (
                <EmptyState
                  title={bi('Belum ada usulan produk supplier', 'No supplier product proposals')}
                  description={bi(
                    'Usulan produk baru dari mitra Supplier yang disetujui akan masuk ke antrean pending_review di sini.',
                    'New product proposals submitted by active Suppliers appear here in pending_review status.'
                  )}
                />
              ) : (
                <div className="space-y-3">
                  {supplierProposals.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="font-mono text-xs font-bold text-[#28643B]">
                            {p.proposalNumber}
                          </p>
                          <h3 className="font-display text-sm font-bold text-[#17211B]">
                            {p.productName} ({p.unitLabel})
                          </h3>
                          <p className="text-xs text-[#5A695E] mt-0.5">
                            {bi('Bahan Alami', 'Natural Ingredients')}: {p.naturalIngredients}
                            {p.halalReference ? ` · Halal: ${p.halalReference}` : ''}
                          </p>
                          <p className="text-xs font-semibold text-[#17211B] mt-1 tabular-nums">
                            HPP: {formatCurrencyIdr(p.proposedHppAmount)} ·{' '}
                            {bi('Rekomendasi Jual', 'Suggested Retail')}:{' '}
                            {formatCurrencyIdr(p.proposedRetailPriceAmount)}
                          </p>
                        </div>
                        <StatusBadge
                          tone={
                            p.status === 'approved'
                              ? 'success'
                              : p.status === 'rejected'
                                ? 'error'
                                : p.status === 'revision_required'
                                  ? 'warning'
                                  : 'info'
                          }
                          label={p.status}
                        />
                      </div>

                      {(p.status === 'pending_review' || p.status === 'revision_required') ? (
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#DCE8D0]">
                          <input
                            type="text"
                            value={proposalNotes[p.id] ?? ''}
                            onChange={(e) =>
                              setProposalNotes((prev) => ({ ...prev, [p.id]: e.target.value }))
                            }
                            placeholder={bi(
                              'Catatan kurasi / alasan revisi / penolakan...',
                              'Review notes / revision or rejection reason...'
                            )}
                            className="min-w-[220px] flex-1 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#17211B]"
                          />
                          <Button
                            size="sm"
                            variant="deep"
                            disabled={actionBusy}
                            onClick={() => handleReviewSupplierProposal(p.id, 'approve')}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>{bi('Setujui & Publikasikan', 'Approve & Publish')}</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={actionBusy}
                            onClick={() => handleReviewSupplierProposal(p.id, 'request_revision')}
                          >
                            <span>{bi('Minta Revisi', 'Request Revision')}</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={actionBusy}
                            onClick={() => handleReviewSupplierProposal(p.id, 'reject')}
                          >
                            <XCircle className="h-3.5 w-3.5 text-[#9F303F]" />
                            <span className="text-[#9F303F]">{bi('Tolak', 'Reject')}</span>
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ) : null}

          {/* Affiliate Payout Requests Panel */}
          {showPayoutsPanel ? (
            <Card padding="md" className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-[#17211B] flex items-center gap-2">
                  <Wallet className="h-5 w-5 text-[#28643B]" />
                  <span>
                    {bi('Permintaan Pencairan Komisi Affiliate', 'Affiliate Commission Payouts')} (
                    {payoutRequests.length})
                  </span>
                </h2>
              </div>
              {payoutRequests.length === 0 ? (
                <EmptyState
                  title={bi('Belum ada permintaan pencairan', 'No payout requests')}
                  description={bi(
                    'Permintaan pencairan komisi dari Affiliate Reseller akan tampil di sini.',
                    'Commission withdrawal requests from Affiliate Resellers will appear here.'
                  )}
                />
              ) : (
                <div className="space-y-3">
                  {payoutRequests.map((pay) => (
                    <div
                      key={pay.id}
                      className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-mono text-xs font-bold text-[#28643B]">
                            {pay.payoutNumber}
                          </p>
                          <p className="text-sm font-bold text-[#17211B] tabular-nums">
                            {formatCurrencyIdr(pay.requestedAmount)} · {pay.bankName}{' '}
                            {pay.bankAccountNumber} ({pay.bankAccountHolder})
                          </p>
                        </div>
                        <StatusBadge
                          tone={
                            pay.status === 'paid'
                              ? 'success'
                              : pay.status === 'rejected'
                                ? 'error'
                                : pay.status === 'approved'
                                  ? 'info'
                                  : 'warning'
                          }
                          label={pay.status}
                        />
                      </div>

                      {pay.status === 'requested' || pay.status === 'approved' ? (
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#DCE8D0]">
                          <input
                            type="text"
                            value={payoutRefDraft[pay.id] ?? pay.paymentReference ?? ''}
                            onChange={(e) =>
                              setPayoutRefDraft((prev) => ({ ...prev, [pay.id]: e.target.value }))
                            }
                            placeholder={bi(
                              'Nomor referensi transfer bank...',
                              'Bank transfer reference...'
                            )}
                            className="min-w-[200px] flex-1 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#17211B]"
                          />
                          {pay.status === 'requested' ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={actionBusy}
                              onClick={() => handleProcessPayout(pay.id, 'approved')}
                            >
                              <span>{bi('Setujui Pencairan', 'Approve Payout')}</span>
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="deep"
                            disabled={actionBusy}
                            onClick={() => handleProcessPayout(pay.id, 'paid')}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>{bi('Tandai Sudah Dibayar', 'Mark Paid')}</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={actionBusy}
                            onClick={() => handleProcessPayout(pay.id, 'rejected')}
                          >
                            <span className="text-[#9F303F]">{bi('Tolak', 'Reject')}</span>
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ) : null}
        </>
      )}

      {/* Inspection & Decision Modal */}
      {selectedApp ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-[20px] border border-[#DCE8D0] bg-[#FFFFFF] p-5 sm:p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-[#DCE8D0] pb-4">
              <div>
                <p className="font-mono text-xs font-bold text-[#28643B]">
                  {selectedApp.applicationNumber} ·{' '}
                  {formatPartnerTierLabel(selectedApp.partnershipTier as any, language)}
                </p>
                <h2 className="font-display text-lg font-bold text-[#17211B]">
                  {selectedApp.companyOrStoreName}
                </h2>
                <p className="text-xs text-[#5A695E]">
                  {bi('Akun Member', 'Member Account')}:{' '}
                  <strong className="text-[#17211B]">
                    {selectedApp.applicantAccount?.memberId || '-'}
                  </strong>{' '}
                  · {selectedApp.applicantName} ({selectedApp.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAppId(null)}
                aria-label={bi('Tutup pemeriksaan', 'Close inspector')}
                className="rounded-lg p-1.5 text-[#5A695E] hover:bg-[#FAFFF4] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* 3 Separated Status Badges */}
            <div className="flex flex-wrap gap-2">
              <StatusBadge
                tone={getAppStatusTone(selectedApp.applicationStatus)}
                label={`${bi('Pengajuan', 'Application')}: ${formatUnifiedApplicationStatus(
                  selectedApp.applicationStatus,
                  language,
                  selectedApp.partnershipTier
                )}`}
              />
              <StatusBadge
                tone={getPayStatusTone(selectedApp.paymentStatus)}
                label={`${bi('Pembayaran', 'Payment')}: ${formatUnifiedPaymentStatus(
                  selectedApp.paymentStatus,
                  language,
                  selectedApp.partnershipTier === 'dgoinks_hub'
                    ? DGOINKS_HUB_PACKAGE_PRICE_IDR
                    : undefined
                )}`}
              />
              <StatusBadge
                tone={getActStatusTone(selectedApp.activationStatus)}
                label={`${bi('Aktivasi', 'Activation')}: ${formatUnifiedActivationStatus(selectedApp.activationStatus, language)}`}
              />
            </div>

            {/* Applicant & Category Details */}
            <div className="grid gap-4 sm:grid-cols-2 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 text-xs">
              <div className="space-y-1">
                <p className="font-bold text-[#28643B]">
                  {bi('Informasi Kontak & Wilayah', 'Contact & Territory')}
                </p>
                <p>
                  {bi('WhatsApp', 'WhatsApp')}: {selectedApp.phoneWhatsapp}
                </p>
                <p>
                  {bi('Kota/Provinsi', 'City/Province')}: {selectedApp.cityProvince}
                </p>
                {selectedApp.district ? (
                  <p>
                    {bi('Kecamatan/Alamat', 'District/Address')}: {selectedApp.district}
                  </p>
                ) : null}
                {selectedApp.organization ? (
                  <p>
                    {bi('Organisasi', 'Organization')}: {selectedApp.organization.name} (
                    {selectedApp.organization.entityType.toUpperCase()})
                    {selectedApp.organization.nibNumber
                      ? ` · NIB: ${selectedApp.organization.nibNumber}`
                      : ''}
                  </p>
                ) : null}
              </div>
              <div className="space-y-1">
                <p className="font-bold text-[#28643B]">
                  {bi('Ringkasan Bisnis & Kategori', 'Business & Category Details')}
                </p>
                <p className="text-[#17211B]">{selectedApp.businessSummary}</p>
                {Object.entries(
                  parseCategoryDetails(
                    selectedApp.businessDetailsJson ?? selectedApp.categoryDetailsJson ?? null
                  )
                ).map(([k, v]) => (
                  <p key={k} className="text-[#5A695E]">
                    <span className="font-medium text-[#17211B]">{k}:</span>{' '}
                    {typeof v === 'boolean' ? (v ? 'Ya / Disetujui' : 'Tidak') : String(v)}
                  </p>
                ))}
              </div>
            </div>

            {/* Uploaded Documents & Agreement */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-[14px] border border-[#DCE8D0] p-4 space-y-2 text-xs">
                <p className="font-bold text-[#17211B] flex items-center gap-1.5">
                  <FileText className="h-4 w-4 text-[#28643B]" />
                  <span>{bi('Dokumen Persyaratan', 'Uploaded Documents')} ({selectedApp.documents.length})</span>
                </p>
                {selectedApp.documents.length === 0 ? (
                  <p className="text-[#5A695E]">
                    {bi('Tidak ada dokumen terunggah.', 'No documents uploaded.')}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedApp.documents.map((doc) => (
                      <a
                        key={doc.id}
                        href={`/api/partnership/documents/${encodeURIComponent(doc.id)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 py-1.5 text-[#28643B] hover:bg-[#DDF2C5]"
                      >
                        <span className="truncate pr-2">
                          [{doc.docType}] {doc.fileName}
                        </span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-[14px] border border-[#DCE8D0] p-4 space-y-2 text-xs">
                <p className="font-bold text-[#17211B] flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-[#28643B]" />
                  <span>{bi('Persetujuan Perjanjian Kemitraan', 'Partnership Agreement')}</span>
                </p>
                {selectedApp.agreement || selectedApp.acceptedTermsAt ? (
                  <div className="space-y-1 text-[#17211B]">
                    <p>
                      {bi('Penandatangan', 'Signer')}:{' '}
                      <strong>
                        {selectedApp.agreement?.signatureText ||
                          selectedApp.agreement?.signerName ||
                          selectedApp.applicantName}
                      </strong>
                    </p>
                    <p className="text-[#5A695E]">
                      {bi('Versi', 'Version')}: {selectedApp.agreement?.agreementVersion || '2026.1'} ·{' '}
                      {new Date(
                        selectedApp.agreement?.acceptedAt || selectedApp.acceptedTermsAt!
                      ).toLocaleString('id-ID')}
                    </p>
                  </div>
                ) : (
                  <p className="text-[#9F303F]">
                    {bi('Perjanjian kemitraan belum ditandatangani.', 'Agreement not signed yet.')}
                  </p>
                )}
              </div>
            </div>

            {/* Affiliate Reseller Rp50.000 Registration Payment Verification */}
            {selectedApp.partnershipTier === 'reseller' ? (
              <div className="rounded-[14px] border border-[#75B843]/40 bg-[#FAFFF4] p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CreditCard className="h-4 w-4 text-[#28643B]" />
                    <span className="font-bold text-[#17211B]">
                      {bi(
                        'Pembayaran Biaya Pendaftaran Affiliate Reseller (Tetap Rp50.000)',
                        'Affiliate Reseller Registration Fee (Fixed Rp50.000)'
                      )}
                    </span>
                  </div>
                  <StatusBadge
                    tone={getPayStatusTone(selectedApp.paymentStatus)}
                    label={formatUnifiedPaymentStatus(selectedApp.paymentStatus, language)}
                  />
                </div>
                {selectedApp.payment ? (
                  <div className="space-y-1 text-[#5A695E]">
                    <p>
                      No: <span className="font-mono text-[#17211B]">{selectedApp.payment.paymentNumber}</span> ·{' '}
                      {bi('Nominal', 'Amount')}:{' '}
                      <strong className="text-[#17211B] tabular-nums">
                        {formatCurrencyIdr(selectedApp.payment.amount)}
                      </strong>{' '}
                      · {bi('Metode', 'Method')}: {selectedApp.payment.paymentMethod}
                    </p>
                    {(selectedApp.payment.gatewayReference || selectedApp.payment.paymentReference) ? (
                      <p>
                        {bi('Referensi Pembayaran', 'Payment Reference')}:{' '}
                        <span className="font-mono text-[#17211B]">
                          {selectedApp.payment.gatewayReference || selectedApp.payment.paymentReference}
                        </span>
                      </p>
                    ) : null}
                    {selectedApp.payment.proofNotes ? (
                      <p>
                        {bi('Catatan Bukti', 'Proof Notes')}: {selectedApp.payment.proofNotes}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-[#664A12]">
                    {bi(
                      'Pemohon belum menginisiasi atau mengonfirmasi tagihan Rp50.000.',
                      'Applicant has not initiated or submitted Rp50.000 payment confirmation yet.'
                    )}
                  </p>
                )}
                <p className="text-[11px] text-[#28643B]">
                  {bi(
                    'Kebijakan: Biaya pendaftaran Rp50.000 harus terverifikasi PAID sebelum persetujuan/aktivasi dan tidak menghasilkan komisi afiliasi.',
                    'Policy: Rp50.000 fee must be verified PAID prior to approval/activation and never generates affiliate commission.'
                  )}
                </p>
                {selectedApp.payment && selectedApp.paymentStatus !== 'PAID' ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="deep"
                      disabled={actionBusy}
                      onClick={() => handleApplicationAction(selectedApp.id, 'verify_payment')}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{bi('Verifikasi Lunas (PAID)', 'Verify Payment (PAID)')}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={actionBusy}
                      onClick={() => handleApplicationAction(selectedApp.id, 'reject_payment')}
                    >
                      <XCircle className="h-3.5 w-3.5 text-[#9F303F]" />
                      <span className="text-[#9F303F]">
                        {bi('Tolak Pembayaran', 'Reject Payment')}
                      </span>
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* DGOINKS HUB PARTNER Rp500.000 Single Package, 30-Day Window, Verification & Fulfillment */}
            {selectedApp.partnershipTier === 'dgoinks_hub' ? (
              <div className="rounded-[14px] border border-[#B9DBA0] bg-[#FAFFF4] p-4 space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CreditCard className="h-4 w-4 text-[#28643B]" />
                    <span className="font-bold text-[#17211B]">
                      {DGOINKS_HUB_PACKAGE_NAME} — {formatCurrencyIdr(DGOINKS_HUB_PACKAGE_PRICE_IDR)}
                    </span>
                  </div>
                  <StatusBadge
                    tone={getPayStatusTone(selectedApp.paymentStatus)}
                    label={formatUnifiedPaymentStatus(
                      selectedApp.paymentStatus,
                      language,
                      DGOINKS_HUB_PACKAGE_PRICE_IDR
                    )}
                  />
                </div>

                {/* 30-Day Deadline & Reminders Tracker */}
                {selectedApp.hubTimeline || selectedApp.paymentDueAt || selectedApp.expiredAt ? (
                  <div className="grid gap-2 sm:grid-cols-3 rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] p-3">
                    <div>
                      <p className="text-[11px] text-[#5A695E]">{bi('Batas Pembayaran 30 Hari', '30-Day Due Date')}</p>
                      <p className="font-mono font-bold text-[#17211B] tabular-nums">
                        {selectedApp.paymentDueAt || selectedApp.hubTimeline?.paymentDueAt
                          ? new Date(
                              (selectedApp.paymentDueAt || selectedApp.hubTimeline?.paymentDueAt)!
                            ).toLocaleDateString('id-ID')
                          : '-'}
                      </p>
                      {selectedApp.applicationStatus === 'APPROVED_PENDING_PAYMENT' &&
                      selectedApp.hubTimeline ? (
                        <p className="text-[11px] font-semibold text-[#8F5810] tabular-nums">
                          {bi('Sisa waktu:', 'Remaining:')} {selectedApp.hubTimeline.daysRemaining} {bi('hari', 'days')}
                        </p>
                      ) : selectedApp.applicationStatus === 'EXPIRED' ? (
                        <p className="text-[11px] font-semibold text-[#9F303F]">
                          {bi('Kedaluwarsa (30 hari terlewati)', 'Expired (30 days elapsed)')}
                        </p>
                      ) : null}
                    </div>
                    <div>
                      <p className="text-[11px] text-[#5A695E]">{bi('Pengingat Hari ke-7', 'Day-7 Reminder')}</p>
                      <p className="font-mono text-[#17211B] tabular-nums">
                        {selectedApp.reminderDay7SentAt
                          ? new Date(selectedApp.reminderDay7SentAt).toLocaleDateString('id-ID')
                          : bi('Belum terkirim', 'Pending')}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#5A695E]">{bi('Pengingat Hari ke-14', 'Day-14 Reminder')}</p>
                      <p className="font-mono text-[#17211B] tabular-nums">
                        {selectedApp.reminderDay14SentAt
                          ? new Date(selectedApp.reminderDay14SentAt).toLocaleDateString('id-ID')
                          : bi('Belum terkirim', 'Pending')}
                      </p>
                    </div>
                  </div>
                ) : null}

                {/* Rp500.000 Payment Details & Server Verification */}
                {selectedApp.payment ? (
                  <div className="space-y-1 text-[#5A695E]">
                    <p>
                      No: <span className="font-mono font-bold text-[#17211B]">{selectedApp.payment.paymentNumber}</span> ·{' '}
                      {bi('Nominal', 'Amount')}:{' '}
                      <strong className="text-[#17211B] tabular-nums">
                        {formatCurrencyIdr(selectedApp.payment.amount)}
                      </strong>{' '}
                      · {bi('Metode', 'Method')}: {selectedApp.payment.paymentMethod}
                    </p>
                    {(selectedApp.payment.gatewayReference || selectedApp.payment.paymentReference) ? (
                      <p>
                        {bi('Referensi Gateway/Transfer', 'Gateway/Transfer Ref')}:{' '}
                        <span className="font-mono text-[#17211B]">
                          {selectedApp.payment.gatewayReference || selectedApp.payment.paymentReference}
                        </span>
                      </p>
                    ) : null}
                    {selectedApp.payment.proofNotes ? (
                      <p>
                        {bi('Catatan Bukti', 'Proof Notes')}: {selectedApp.payment.proofNotes}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-[#5A695E]">
                    {selectedApp.applicationStatus === 'SUBMITTED' ||
                    selectedApp.applicationStatus === 'UNDER_REVIEW'
                      ? bi(
                          'Tagihan Rp500.000 akan diterbitkan otomatis setelah Admin melakukan Persetujuan Awal.',
                          'The Rp500,000 invoice is automatically issued once Admin grants Initial Approval.'
                        )
                      : bi('Menunggu data tagihan pembayaran.', 'Waiting for payment invoice record.')}
                  </p>
                )}

                {selectedApp.applicationStatus === 'APPROVED_PENDING_PAYMENT' &&
                selectedApp.payment &&
                selectedApp.paymentStatus !== 'PAID' ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="deep"
                      disabled={actionBusy}
                      onClick={() => handleApplicationAction(selectedApp.id, 'verify_payment')}
                      className="whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>
                        {bi(
                          'Verifikasi Pembayaran Rp500.000 & Buat Pesanan Paket',
                          'Verify Rp500,000 Payment & Create Package Order'
                        )}
                      </span>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={actionBusy}
                      onClick={() => handleApplicationAction(selectedApp.id, 'reject_payment')}
                      className="whitespace-nowrap shrink-0"
                    >
                      <XCircle className="h-3.5 w-3.5 text-[#9F303F]" />
                      <span className="text-[#9F303F]">{bi('Tolak Bukti Pembayaran', 'Reject Payment')}</span>
                    </Button>
                  </div>
                ) : null}

                {/* Read-Only Initial Package Order Snapshot */}
                {selectedApp.packageOrder ? (
                  <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold text-[#17211B] flex items-center gap-1.5">
                        <Package className="h-4 w-4 text-[#28643B]" />
                        <span>
                          {selectedApp.packageOrder.orderNumber} ·{' '}
                          {selectedApp.packageOrder.packageNameSnapshot}
                        </span>
                      </p>
                      <span className="font-mono text-[11px] font-bold text-[#28643B] tabular-nums">
                        {formatCurrencyIdr(selectedApp.packageOrder.productValueSnapshot)} ·{' '}
                        {selectedApp.packageOrder.fulfillmentStatus}
                      </span>
                    </div>

                    {selectedApp.packageOrder.items.length > 0 ? (
                      <div className="divide-y divide-[#DCE8D0]/60 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-1.5">
                        {selectedApp.packageOrder.items.map((item, idx) => (
                          <div
                            key={`${item.productId || idx}`}
                            className="flex items-center justify-between gap-2 py-1.5 text-[11px]"
                          >
                            <span className="text-[#17211B]">
                              <strong className="font-mono">{item.skuSnapshot || 'SKU'}</strong> ·{' '}
                              {item.productNameSnapshot || item.productId} ({item.quantity}x)
                            </span>
                            <span className="font-mono font-semibold text-[#174B3D] tabular-nums">
                              {formatCurrencyIdr(item.lineTotalValue ?? 0)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {selectedApp.packageOrder.deliveredAt ? (
                      <div className="rounded-[10px] border border-[#B9DBA0] bg-[#EAF6E5] p-2.5 text-[11px] text-[#1F5330] space-y-0.5">
                        <p className="font-bold">
                          {bi('Bukti Serah Terima / Pengiriman Tercatat:', 'Delivery Proof Recorded:')}
                        </p>
                        <p>
                          {selectedApp.packageOrder.courierName || '-'}
                          {selectedApp.packageOrder.trackingNumber
                            ? ` · Resi: ${selectedApp.packageOrder.trackingNumber}`
                            : ''}
                        </p>
                        {selectedApp.packageOrder.deliveryProofNotes ? (
                          <p>{selectedApp.packageOrder.deliveryProofNotes}</p>
                        ) : null}
                        {selectedApp.packageOrder.deliveryProofUrl ? (
                          <p className="font-mono truncate">{selectedApp.packageOrder.deliveryProofUrl}</p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Admin Decision Controls */}
            <div className="rounded-[14px] border border-[#DCE8D0] p-4 space-y-3">
              <label className="block text-xs font-bold text-[#17211B]">
                {bi(
                  'Catatan / Alasan Keputusan Admin (wajib diisi untuk Revisi, Tolak, Tangguhkan, atau Cabut)',
                  'Admin Decision Notes / Reason (required for Revision, Reject, Suspend, or Revoke)'
                )}
              </label>
              <textarea
                rows={2}
                value={decisionReason}
                onChange={(e) => setDecisionReason(e.target.value)}
                placeholder={bi(
                  'Tulis catatan pemeriksaan atau alasan keputusan resmi...',
                  'Enter official review notes or decision reason...'
                )}
                className="w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2 text-xs text-[#17211B] focus:border-[#28643B] focus:bg-[#FFFFFF] focus:outline-none"
              />

              {/* Hub Delivery Proof Inputs during PAYMENT_VERIFIED or PRODUCT_PREPARATION */}
              {selectedApp.partnershipTier === 'dgoinks_hub' &&
              ['PAYMENT_VERIFIED', 'PRODUCT_PREPARATION'].includes(selectedApp.applicationStatus) ? (
                <div className="grid gap-3 sm:grid-cols-2 rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 text-xs">
                  <div>
                    <label className="block font-semibold text-[#17211B]" htmlFor="hub-adm-courier">
                      {bi('Kurir / Armada Pengiriman', 'Courier / Fleet')}
                    </label>
                    <input
                      id="hub-adm-courier"
                      type="text"
                      value={hubCourierName}
                      onChange={(e) => setHubCourierName(e.target.value)}
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#17211B]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#17211B]" htmlFor="hub-adm-resi">
                      {bi('Nomor Resi / Berita Acara', 'Tracking / Handover No.')}
                    </label>
                    <input
                      id="hub-adm-resi"
                      type="text"
                      value={hubTrackingNumber}
                      onChange={(e) => setHubTrackingNumber(e.target.value)}
                      placeholder="RESI-HUB-2026-001"
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#17211B]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#17211B]" htmlFor="hub-adm-proof-url">
                      {bi('URL Foto Bukti Serah Terima (Opsional)', 'Delivery Proof Photo URL (Optional)')}
                    </label>
                    <input
                      id="hub-adm-proof-url"
                      type="text"
                      value={hubDeliveryProofUrl}
                      onChange={(e) => setHubDeliveryProofUrl(e.target.value)}
                      placeholder="https://..."
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#17211B]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#17211B]" htmlFor="hub-adm-proof-note">
                      {bi('Catatan Serah Terima Paket *', 'Handover / Delivery Notes *')}
                    </label>
                    <input
                      id="hub-adm-proof-note"
                      type="text"
                      value={hubDeliveryProofNotes}
                      onChange={(e) => setHubDeliveryProofNotes(e.target.value)}
                      placeholder={bi('Diterima langsung oleh Penanggung Jawab Hub...', 'Received by Hub PIC...')}
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#17211B]"
                    />
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2">
                {['SUBMITTED', 'REVISION_REQUIRED'].includes(selectedApp.applicationStatus) ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actionBusy}
                    onClick={() => handleApplicationAction(selectedApp.id, 'mark_under_review')}
                  >
                    <span>{bi('Tandai Sedang Ditinjau', 'Mark Under Review')}</span>
                  </Button>
                ) : null}

                {selectedApp.partnershipTier === 'dgoinks_hub' ? (
                  <>
                    {['SUBMITTED', 'UNDER_REVIEW'].includes(selectedApp.applicationStatus) ? (
                      <>
                        <Button
                          size="sm"
                          variant="deep"
                          disabled={actionBusy}
                          onClick={() => handleApplicationAction(selectedApp.id, 'approve', false)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>
                            {bi(
                              'Persetujuan Awal & Terbitkan Tagihan Rp500.000',
                              'Initial Approval & Issue Rp500,000 Invoice'
                            )}
                          </span>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={actionBusy}
                          onClick={() => handleApplicationAction(selectedApp.id, 'request_revision')}
                        >
                          <span>{bi('Minta Revisi', 'Request Revision')}</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={actionBusy}
                          onClick={() => handleApplicationAction(selectedApp.id, 'reject')}
                        >
                          <XCircle className="h-3.5 w-3.5 text-[#9F303F]" />
                          <span className="text-[#9F303F]">{bi('Tolak Pengajuan', 'Reject')}</span>
                        </Button>
                      </>
                    ) : null}

                    {selectedApp.applicationStatus === 'PAYMENT_VERIFIED' ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={actionBusy}
                        onClick={() => handleApplicationAction(selectedApp.id, 'prepare_hub_package')}
                      >
                        <Package className="h-3.5 w-3.5" />
                        <span>
                          {bi(
                            'Proses Pengemasan Paket (PRODUCT_PREPARATION)',
                            'Prepare Package (PRODUCT_PREPARATION)'
                          )}
                        </span>
                      </Button>
                    ) : null}

                    {['PAYMENT_VERIFIED', 'PRODUCT_PREPARATION'].includes(
                      selectedApp.applicationStatus
                    ) ? (
                      <Button
                        size="sm"
                        variant="deep"
                        disabled={actionBusy}
                        onClick={() => handleApplicationAction(selectedApp.id, 'deliver_hub_package')}
                      >
                        <Truck className="h-3.5 w-3.5" />
                        <span>
                          {bi(
                            'Catat Pengiriman / Serah Terima (PRODUCT_DELIVERED)',
                            'Record Delivery Proof (PRODUCT_DELIVERED)'
                          )}
                        </span>
                      </Button>
                    ) : null}

                    {selectedApp.applicationStatus === 'PRODUCT_DELIVERED' &&
                    selectedApp.activationStatus !== 'ACTIVE' ? (
                      <Button
                        size="sm"
                        variant="deep"
                        disabled={actionBusy}
                        onClick={() => handleApplicationAction(selectedApp.id, 'activate', true)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>
                          {bi('Aktifkan Mitra DGOINKS HUB (ACTIVE)', 'Activate DGOINKS HUB (ACTIVE)')}
                        </span>
                      </Button>
                    ) : null}
                  </>
                ) : selectedApp.partnershipTier === 'reseller' ? (
                  <>
                    {['SUBMITTED', 'UNDER_REVIEW'].includes(selectedApp.applicationStatus) ? (
                      <>
                        <Button
                          size="sm"
                          variant="deep"
                          disabled={actionBusy}
                          onClick={() => handleApplicationAction(selectedApp.id, 'initial_approve', false)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>
                            {bi(
                              'Persetujuan Awal & Terbitkan Tagihan Rp50.000',
                              'Initial Approval & Issue Rp50,000 Invoice'
                            )}
                          </span>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={actionBusy}
                          onClick={() => handleApplicationAction(selectedApp.id, 'request_revision')}
                        >
                          <span>{bi('Minta Revisi', 'Request Revision')}</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={actionBusy}
                          onClick={() => handleApplicationAction(selectedApp.id, 'reject')}
                        >
                          <XCircle className="h-3.5 w-3.5 text-[#9F303F]" />
                          <span className="text-[#9F303F]">{bi('Tolak Pengajuan', 'Reject')}</span>
                        </Button>
                      </>
                    ) : null}

                    {selectedApp.applicationStatus === 'APPROVED_PENDING_PAYMENT' ? (
                      <div className="rounded-[10px] border border-[#D8C49A] bg-[#FFF8E6] px-3 py-2 text-xs text-[#664A12]">
                        {bi(
                          'Gerbang 2/3: Menunggu pemohon membayar Rp50.000 & Verifikasi Pembayaran Keuangan (tombol Verifikasi PAID tersedia pada kartu Pembayaran di atas).',
                          'Gate 2/3: Awaiting Rp50,000 payment & Finance verification above.'
                        )}
                      </div>
                    ) : null}

                    {(['PAYMENT_VERIFIED', 'APPROVED'].includes(selectedApp.applicationStatus) &&
                      selectedApp.paymentStatus === 'PAID' &&
                      selectedApp.activationStatus !== 'ACTIVE') ? (
                      <Button
                        size="sm"
                        variant="deep"
                        disabled={actionBusy}
                        onClick={() => handleApplicationAction(selectedApp.id, 'activate', true)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{bi('Aktifkan Akun Affiliate (ACTIVE)', 'Activate Affiliate Account (ACTIVE)')}</span>
                      </Button>
                    ) : null}
                  </>
                ) : (
                  <>
                    {['SUBMITTED', 'UNDER_REVIEW'].includes(selectedApp.applicationStatus) ? (
                      <>
                        <Button
                          size="sm"
                          variant="deep"
                          disabled={actionBusy}
                          onClick={() => handleApplicationAction(selectedApp.id, 'approve', true)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>{bi('Setujui & Aktifkan Mitra', 'Approve & Activate')}</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={actionBusy}
                          onClick={() => handleApplicationAction(selectedApp.id, 'approve', false)}
                        >
                          <span>{bi('Setujui (Tunggu Aktivasi)', 'Approve Only')}</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={actionBusy}
                          onClick={() => handleApplicationAction(selectedApp.id, 'request_revision')}
                        >
                          <span>{bi('Minta Revisi', 'Request Revision')}</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={actionBusy}
                          onClick={() => handleApplicationAction(selectedApp.id, 'reject')}
                        >
                          <XCircle className="h-3.5 w-3.5 text-[#9F303F]" />
                          <span className="text-[#9F303F]">{bi('Tolak Pengajuan', 'Reject')}</span>
                        </Button>
                      </>
                    ) : null}

                    {selectedApp.applicationStatus === 'APPROVED' &&
                    selectedApp.activationStatus !== 'ACTIVE' ? (
                      <Button
                        size="sm"
                        variant="deep"
                        disabled={actionBusy}
                        onClick={() => handleApplicationAction(selectedApp.id, 'activate', true)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{bi('Aktifkan Peran Mitra', 'Activate Partner Role')}</span>
                      </Button>
                    ) : null}
                  </>
                )}

                {selectedApp.activationStatus === 'ACTIVE' ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={actionBusy}
                    onClick={() => handleApplicationAction(selectedApp.id, 'suspend')}
                  >
                    <ShieldAlert className="h-3.5 w-3.5 text-[#664A12]" />
                    <span>{bi('Tangguhkan (Suspend)', 'Suspend')}</span>
                  </Button>
                ) : null}

                {(selectedApp.activationStatus === 'ACTIVE' ||
                  selectedApp.activationStatus === 'SUSPENDED') ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={actionBusy}
                    onClick={() => handleApplicationAction(selectedApp.id, 'revoke')}
                  >
                    <XCircle className="h-3.5 w-3.5 text-[#9F303F]" />
                    <span className="text-[#9F303F]">{bi('Cabut Akses (Revoke)', 'Revoke')}</span>
                  </Button>
                ) : null}
              </div>
            </div>

            {/* History Timeline */}
            {selectedApp.history.length > 0 ? (
              <div className="space-y-2 text-xs">
                <p className="font-bold text-[#17211B]">
                  {bi('Riwayat Status Pengajuan', 'Application History')}
                </p>
                <div className="space-y-1.5">
                  {selectedApp.history.map((h) => (
                    <div
                      key={h.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 py-2"
                    >
                      <span>
                        <strong className="text-[#28643B]">
                          {h.fromStatus || 'NEW'} → {h.toStatus}
                        </strong>
                        {h.decisionReason ? ` · ${h.decisionReason}` : ''}
                      </span>
                      <span className="text-[11px] text-[#5A695E] tabular-nums">
                        {h.actorEmail || 'System'} · {new Date(h.createdAt).toLocaleString('id-ID')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
