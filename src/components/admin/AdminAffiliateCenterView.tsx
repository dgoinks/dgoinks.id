import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BadgePercent,
  CheckCircle2,
  ClipboardCheck,
  Coins,
  CreditCard,
  Database,
  FileClock,
  GitBranch,
  Link2,
  MousePointerClick,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatCurrencyAmount } from '../../shared/ecosystem';
import {
  AFFILIATE_RESELLER_REGISTRATION_FEE_IDR,
  formatUnifiedActivationStatus,
  formatUnifiedApplicationStatus,
  formatUnifiedPaymentStatus,
} from '../../shared/unifiedPartnership';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge, type BadgeTone } from '../ui/StatusBadge';

export type AffiliateCenterMenuId =
  | 'affiliates'
  | 'registrations'
  | 'payments_50k'
  | 'activations'
  | 'links'
  | 'clicks'
  | 'referral_orders'
  | 'affiliate_sales'
  | 'commissions'
  | 'wallets'
  | 'payout_requests'
  | 'payout_payments'
  | 'commission_rules'
  | 'fraud_audit'
  | 'traceability'
  | 'db_health'
  | 'activity_logs'
  | 'reconciliation_policy';

interface AdminAffiliateCenterViewProps {
  canUpdate: boolean;
  canApprove: boolean;
  isSuperAdmin: boolean;
  onJumpSection?: (sectionId: string) => void;
  onPublicDataChanged?: () => Promise<void>;
}

const formatIdr = (val: number | null | undefined) =>
  formatCurrencyAmount(Number(val ?? 0), 'IDR') ?? 'Rp0';

function getStatusTone(statusRaw: string | null | undefined): BadgeTone {
  const s = String(statusRaw ?? '').toUpperCase();
  if (['ACTIVE', 'PAID', 'APPROVED', 'CREDITED', 'PAID_OUT', 'VERIFIED', 'ELIGIBLE'].includes(s)) {
    return 'success';
  }
  if (['PENDING', 'UNDER_REVIEW', 'SUBMITTED', 'REQUESTED', 'PAYMENT_VERIFIED', 'PENDING_REVIEW'].includes(s)) {
    return 'info';
  }
  if (['APPROVED_PENDING_PAYMENT', 'REVISION_REQUIRED', 'PENDING_ACTIVATION', 'INACTIVE'].includes(s)) {
    return 'warning';
  }
  if (['REJECTED', 'SUSPENDED', 'REVOKED', 'REVERSED', 'CANCELLED', 'FAILED', 'UNPAID'].includes(s)) {
    return 'error';
  }
  return 'neutral';
}

const CENTER_MENU_GROUPS: Array<{
  groupId: string;
  labelId: string;
  labelEn: string;
  items: Array<{
    id: AffiliateCenterMenuId;
    labelId: string;
    labelEn: string;
    Icon: typeof Users;
  }>;
}> = [
  {
    groupId: 'onboarding',
    labelId: 'Mitra & Pendaftaran 4 Gerbang',
    labelEn: 'Partners & 4-Gate Onboarding',
    items: [
      { id: 'affiliates', labelId: '1. Daftar Affiliate', labelEn: '1. Affiliate Directory', Icon: Users },
      { id: 'registrations', labelId: '2. Pendaftaran Affiliate', labelEn: '2. Registrations', Icon: ClipboardCheck },
      { id: 'payments_50k', labelId: '3. Bayar Rp50.000', labelEn: '3. Rp50k Payments', Icon: CreditCard },
      { id: 'activations', labelId: '4. Aktivasi Akun', labelEn: '4. Activations', Icon: UserCheck },
    ],
  },
  {
    groupId: 'tracking',
    labelId: 'Link, Klik, & Penjualan',
    labelEn: 'Links, Clicks, & Sales',
    items: [
      { id: 'links', labelId: '5. Link Affiliate', labelEn: '5. Affiliate Links', Icon: Link2 },
      { id: 'clicks', labelId: '6. Klik & Tracking', labelEn: '6. Clicks & Tracking', Icon: MousePointerClick },
      { id: 'referral_orders', labelId: '7. Pesanan Referral', labelEn: '7. Referral Orders', Icon: ShoppingBag },
      { id: 'affiliate_sales', labelId: '8. Penjualan Affiliate', labelEn: '8. Affiliate Sales', Icon: TrendingUp },
    ],
  },
  {
    groupId: 'finance',
    labelId: 'Komisi 5%, Dompet, & Pencairan',
    labelEn: '5% Commissions, Wallets, & Payouts',
    items: [
      { id: 'commissions', labelId: '9. Komisi Affiliate', labelEn: '9. Commissions', Icon: Coins },
      { id: 'wallets', labelId: '10. Dompet & Saldo', labelEn: '10. Wallets & Balances', Icon: Wallet },
      { id: 'payout_requests', labelId: '11. Permintaan Pencairan', labelEn: '11. Payout Requests', Icon: RefreshCw },
      { id: 'payout_payments', labelId: '12. Pembayaran Pencairan', labelEn: '12. Payout Settlement', Icon: CheckCircle2 },
    ],
  },
  {
    groupId: 'audit',
    labelId: 'Kebijakan, Anti-Fraud, & Audit 8 Tahap',
    labelEn: 'Policy, Anti-Fraud, & 8-Stage Audit',
    items: [
      { id: 'commission_rules', labelId: '13. Aturan Komisi', labelEn: '13. Commission Rules', Icon: BadgePercent },
      { id: 'fraud_audit', labelId: '14. Audit & Anti-Fraud', labelEn: '14. Fraud Audit', Icon: ShieldAlert },
      { id: 'traceability', labelId: '15. Penelusuran 8 Tahap', labelEn: '15. 8-Stage Trace', Icon: GitBranch },
      { id: 'db_health', labelId: '16. Kesehatan DB', labelEn: '16. DB Health Check', Icon: Database },
      { id: 'activity_logs', labelId: '17. Log Aktivitas', labelEn: '17. Activity Logs', Icon: FileClock },
      { id: 'reconciliation_policy', labelId: '18. Rekonsiliasi & Kebijakan', labelEn: '18. Reconciliation & Policy', Icon: Settings },
    ],
  },
];

export function AdminAffiliateCenterView({
  canUpdate,
  canApprove,
  isSuperAdmin,
  onJumpSection,
  onPublicDataChanged,
}: AdminAffiliateCenterViewProps) {
  const { bi, language } = useLocalizedCopy();
  const [activeMenu, setActiveMenu] = useState<AffiliateCenterMenuId>('affiliates');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingTab, setLoadingTab] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  // Overview KPIs
  const [kpis, setKpis] = useState<Record<string, any> | null>(null);

  // Per-menu fetched datasets
  const [affiliates, setAffiliates] = useState<any[]>([]);
  const [applications, setApplications] = useState<any[]>([]);
  const [payouts, setPayouts] = useState<any[]>([]);
  const [links, setLinks] = useState<any[]>([]);
  const [clicks, setClicks] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [commissions, setCommissions] = useState<any[]>([]);
  const [walletsData, setWalletsData] = useState<{ items: any[]; recentLedger: any[] }>({
    items: [],
    recentLedger: [],
  });
  const [fraudAudit, setFraudAudit] = useState<any | null>(null);
  const [traceItems, setTraceItems] = useState<any[]>([]);
  const [dbHealth, setDbHealth] = useState<any | null>(null);
  const [activityLogs, setActivityLogs] = useState<any | null>(null);
  const [settingsData, setSettingsData] = useState<any | null>(null);
  const [reconPreview, setReconPreview] = useState<any | null>(null);

  // Local editable form state for Menus 13 & 18 + Payout Payment Reference + Trace Dates
  const [rateBpsInput, setRateBpsInput] = useState('500');
  const [windowDaysInput, setWindowDaysInput] = useState('30');
  const [minimumPayoutInput, setMinimumPayoutInput] = useState('');
  const [attributionModelInput, setAttributionModelInput] = useState<'last_click' | 'first_click'>('last_click');
  const [reconConfirmChecked, setReconConfirmChecked] = useState(false);
  const [reconAuditReason, setReconAuditReason] = useState('');
  const [traceDateFrom, setTraceDateFrom] = useState('');
  const [traceDateTo, setTraceDateTo] = useState('');
  const [payoutRefMap, setPayoutRefMap] = useState<Record<string, string>>({});

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const res = await apiFetch('/api/enterprise/affiliate-center/overview', {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setKpis(json.kpis);
      }
    } catch {
      // handled per tab
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const loadMenuData = useCallback(
    async (menu: AffiliateCenterMenuId) => {
      setLoadingTab(true);
      setError(null);
      const qEnc = encodeURIComponent(searchQuery.trim());
      const stEnc = encodeURIComponent(statusFilter);
      try {
        if (menu === 'affiliates') {
          const res = await apiFetch(
            `/api/enterprise/affiliate-center/affiliates?q=${qEnc}&status=${stEnc}`,
            { credentials: 'same-origin' }
          );
          const json = await res.json();
          if (!res.ok) throw new Error(json.message || 'Gagal memuat daftar Affiliate.');
          setAffiliates(json.items ?? []);
        } else if (menu === 'registrations' || menu === 'payments_50k' || menu === 'activations') {
          const sub =
            menu === 'registrations'
              ? 'pm_resellers'
              : menu === 'payments_50k'
                ? 'pm_payments'
                : 'pm_activation';
          const res = await apiFetch(
            `/api/enterprise/partnership/applications?submenu=${sub}&search=${qEnc}`,
            { credentials: 'same-origin' }
          );
          const json = await res.json();
          if (!res.ok) throw new Error(json.message || 'Gagal memuat antrean kemitraan Affiliate.');
          const allItems: any[] = json.items ?? [];
          setApplications(allItems.filter((it) => it.partnershipTier === 'reseller'));
        } else if (menu === 'links') {
          const res = await apiFetch(`/api/enterprise/affiliate-center/links?q=${qEnc}`, {
            credentials: 'same-origin',
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.message || 'Gagal memuat Link Affiliate.');
          setLinks(json.items ?? []);
        } else if (menu === 'clicks') {
          const res = await apiFetch(`/api/enterprise/affiliate-center/clicks?q=${qEnc}`, {
            credentials: 'same-origin',
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.message || 'Gagal memuat riwayat klik.');
          setClicks(json.items ?? []);
        } else if (menu === 'referral_orders' || menu === 'affiliate_sales') {
          const salesFlag = menu === 'affiliate_sales' ? '&salesOnly=true' : '';
          const res = await apiFetch(`/api/enterprise/affiliate-center/orders?q=${qEnc}${salesFlag}`, {
            credentials: 'same-origin',
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.message || 'Gagal memuat pesanan referral.');
          setOrders(json.items ?? []);
        } else if (menu === 'commissions') {
          const res = await apiFetch(
            `/api/enterprise/affiliate-center/commissions?q=${qEnc}&status=${stEnc}`,
            { credentials: 'same-origin' }
          );
          const json = await res.json();
          if (!res.ok) throw new Error(json.message || 'Gagal memuat komisi Affiliate.');
          setCommissions(json.items ?? []);
        } else if (menu === 'wallets') {
          const res = await apiFetch('/api/enterprise/affiliate-center/wallets', {
            credentials: 'same-origin',
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.message || 'Gagal memuat dompet Affiliate.');
          setWalletsData({ items: json.items ?? [], recentLedger: json.recentLedger ?? [] });
        } else if (menu === 'payout_requests' || menu === 'payout_payments') {
          const res = await apiFetch('/api/enterprise/finance/affiliate-payouts', {
            credentials: 'same-origin',
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.message || 'Gagal memuat daftar pencairan.');
          setPayouts(json.items ?? []);
        } else if (menu === 'commission_rules' || menu === 'reconciliation_policy') {
          const [setRes, previewRes] = await Promise.all([
            apiFetch('/api/enterprise/affiliate-center/settings', { credentials: 'same-origin' }),
            menu === 'reconciliation_policy'
              ? apiFetch('/api/enterprise/finance/affiliate-reconciliation/preview', {
                  credentials: 'same-origin',
                })
              : Promise.resolve(null),
          ]);
          const setJson = await setRes.json();
          if (!setRes.ok) throw new Error(setJson.message || 'Gagal memuat pengaturan Affiliate.');
          setSettingsData(setJson);
          if (setJson.settings) {
            setRateBpsInput(String(setJson.settings.defaultCommissionRateBps ?? 500));
            setWindowDaysInput(String(setJson.settings.attributionWindowDays ?? 30));
            setMinimumPayoutInput(
              setJson.settings.minimumPayoutIdr && Number(setJson.settings.minimumPayoutIdr) > 0
                ? String(setJson.settings.minimumPayoutIdr)
                : ''
            );
            setAttributionModelInput(
              setJson.settings.attributionModel === 'first_click' ? 'first_click' : 'last_click'
            );
          }
          if (previewRes) {
            const pJson = await previewRes.json();
            if (previewRes.ok) setReconPreview(pJson);
          }
        } else if (menu === 'fraud_audit') {
          const res = await apiFetch('/api/enterprise/affiliate-center/fraud-audit', {
            credentials: 'same-origin',
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.message || 'Gagal memuat audit anti-fraud.');
          setFraudAudit(json);
        } else if (menu === 'traceability') {
          const res = await apiFetch(
            `/api/enterprise/affiliate-center/traceability?q=${qEnc}&status=${stEnc}&dateFrom=${encodeURIComponent(
              traceDateFrom
            )}&dateTo=${encodeURIComponent(traceDateTo)}`,
            { credentials: 'same-origin' }
          );
          const json = await res.json();
          if (!res.ok) throw new Error(json.message || 'Gagal memuat penelusuran 8 tahap.');
          setTraceItems(json.items ?? []);
        } else if (menu === 'db_health') {
          const res = await apiFetch('/api/enterprise/affiliate-center/db-health', {
            credentials: 'same-origin',
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.message || 'Gagal menjalankan cek kesehatan database.');
          setDbHealth(json);
        } else if (menu === 'activity_logs') {
          const res = await apiFetch('/api/enterprise/affiliate-center/activity-logs', {
            credentials: 'same-origin',
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.message || 'Gagal memuat log aktivitas Affiliate.');
          setActivityLogs(json);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal memuat data.');
      } finally {
        setLoadingTab(false);
      }
    },
    [searchQuery, statusFilter, traceDateFrom, traceDateTo]
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    void loadMenuData(activeMenu);
  }, [activeMenu, loadMenuData]);

  const refreshAll = async () => {
    await Promise.all([loadOverview(), loadMenuData(activeMenu)]);
    if (onPublicDataChanged) await onPublicDataChanged();
  };

  // Action handlers
  const handleAffiliateStatus = async (userId: string, nextStatus: 'ACTIVE' | 'SUSPENDED' | 'REVOKED') => {
    setBusyActionId(userId);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/enterprise/affiliate-center/affiliates/${userId}/status`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activationStatus: nextStatus,
          reason: `Status diubah menjadi ${nextStatus} melalui Pusat Pengawasan Affiliate.`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal mengubah status Affiliate.');
      setFeedback({ tone: 'success', text: json.message });
      await refreshAll();
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Aksi gagal.' });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleVerifyBank = async (
    userId: string,
    bankVerificationStatus: 'VERIFIED' | 'REJECTED'
  ) => {
    setBusyActionId(`bank-${userId}`);
    setFeedback(null);
    try {
      const res = await apiFetch(
        `/api/enterprise/affiliate-center/affiliates/${userId}/verify-bank`,
        {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bankVerificationStatus,
            note:
              bankVerificationStatus === 'VERIFIED'
                ? 'Rekening pencairan telah diverifikasi melalui Pusat Pengawasan Affiliate.'
                : 'Data rekening belum sesuai. Mohon perbarui nama pemilik dan nomor rekening.',
          }),
        }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal memperbarui verifikasi rekening.');
      setFeedback({ tone: 'success', text: json.message });
      await refreshAll();
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Aksi gagal.' });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleApplicationAction = async (
    appId: string,
    action: 'mark_under_review' | 'initial_approve' | 'verify_payment' | 'reject_payment' | 'activate' | 'reject',
    reason: string
  ) => {
    setBusyActionId(appId);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/enterprise/partnership/applications/${appId}/action`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason, activateImmediately: action === 'activate' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Aksi pengajuan gagal.');
      setFeedback({ tone: 'success', text: json.message || 'Status pengajuan berhasil diperbarui.' });
      await refreshAll();
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Aksi gagal.' });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleToggleLink = async (linkId: string, currentActive: boolean) => {
    setBusyActionId(linkId);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/enterprise/affiliate-center/links/${linkId}/toggle`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !currentActive }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal mengubah status tautan.');
      setFeedback({
        tone: 'success',
        text: json.isActive ? 'Link Affiliate diaktifkan.' : 'Link Affiliate dinonaktifkan.',
      });
      await refreshAll();
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal.' });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleCommissionDecision = async (commId: string, action: 'approve' | 'reverse') => {
    setBusyActionId(commId);
    setFeedback(null);
    try {
      const res = await apiFetch(`/api/enterprise/finance/commissions/${commId}/decision`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          notes:
            action === 'approve'
              ? 'Komisi disetujui dari Pusat Pengawasan Affiliate.'
              : 'Komisi dibalik (reversed) oleh pengawas Affiliate.',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal memproses keputusan komisi.');
      setFeedback({ tone: 'success', text: json.message || 'Keputusan komisi berhasil disimpan.' });
      await refreshAll();
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal.' });
    } finally {
      setBusyActionId(null);
    }
  };

  const handlePayoutDecision = async (
    payoutId: string,
    decision: 'approved' | 'rejected' | 'paid'
  ) => {
    setBusyActionId(payoutId);
    setFeedback(null);
    try {
      const refVal = (payoutRefMap[payoutId] ?? '').trim();
      if (decision === 'paid' && !refVal) {
        throw new Error('Nomor referensi transfer bank wajib diisi sebelum menandai Paid.');
      }
      const res = await apiFetch(`/api/enterprise/partnership/payouts/${payoutId}/process`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          paymentReference: refVal || null,
          notes:
            decision === 'approved'
              ? 'Pencairan disetujui Admin/Keuangan.'
              : decision === 'paid'
                ? `Dana ditransfer (${refVal}).`
                : 'Permintaan pencairan ditolak.',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal memproses pencairan.');
      setFeedback({ tone: 'success', text: json.message || 'Status pencairan diperbarui.' });
      await refreshAll();
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal.' });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleSaveAffiliateSettings = async () => {
    setBusyActionId('save-settings');
    setFeedback(null);
    try {
      const res = await apiFetch('/api/enterprise/affiliate-center/settings', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          defaultCommissionRateBps: Number(rateBpsInput),
          attributionWindowDays: Number(windowDaysInput),
          attributionModel: attributionModelInput,
          minimumPayoutIdr: minimumPayoutInput.trim() === '' ? null : Number(minimumPayoutInput),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Gagal menyimpan pengaturan.');
      setFeedback({ tone: 'success', text: json.message || 'Pengaturan Affiliate disimpan.' });
      await refreshAll();
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal.' });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleApproveHistoricalRecon = async () => {
    setBusyActionId('recon-approve');
    setFeedback(null);
    try {
      const res = await apiFetch('/api/enterprise/finance/affiliate-reconciliation/approve', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmApproval: reconConfirmChecked,
          approveAllEligible: true,
          auditReason: reconAuditReason.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Persetujuan rekonsiliasi historis gagal.');
      setFeedback({
        tone: 'success',
        text: json.message || 'Komisi historis yang memenuhi syarat berhasil diposting.',
      });
      setReconConfirmChecked(false);
      setReconAuditReason('');
      await refreshAll();
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal.' });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleTriggerReconScan = async () => {
    setBusyActionId('recon-scan');
    setFeedback(null);
    try {
      const res = await apiFetch('/api/enterprise/reconciliation/scan', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Pemindaian rekonsiliasi gagal.');
      setFeedback({
        tone: 'success',
        text: `Pemindaian rekonsiliasi selesai (${json.mismatchCount ?? 0} temuan selisih).`,
      });
      await refreshAll();
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Gagal.' });
    } finally {
      setBusyActionId(null);
    }
  };

  const currentMenuMeta = useMemo(() => {
    for (const grp of CENTER_MENU_GROUPS) {
      const found = grp.items.find((it) => it.id === activeMenu);
      if (found) return found;
    }
    return CENTER_MENU_GROUPS[0].items[0];
  }, [activeMenu]);

  const supportsSearch = [
    'affiliates',
    'registrations',
    'payments_50k',
    'activations',
    'links',
    'clicks',
    'referral_orders',
    'affiliate_sales',
    'commissions',
    'traceability',
  ].includes(activeMenu);

  const visiblePayoutRequests = useMemo(() => {
    if (activeMenu === 'payout_requests') {
      return payouts.filter((p) => p.status === 'requested' || p.status === 'rejected' || p.status === 'approved');
    }
    if (activeMenu === 'payout_payments') {
      return payouts.filter((p) => p.status === 'approved' || p.status === 'paid');
    }
    return payouts;
  }, [payouts, activeMenu]);

  return (
    <div className="space-y-5" data-testid="admin-affiliate-center">
      {/* Header Card */}
      <Card padding="md" className="border-[#E7EBE8] bg-[#FFFFFF]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#174B3D]">
              {bi('PT AINK JAYA SEJAHTERA · Model Tanpa Stok', 'PT AINK JAYA SEJAHTERA · Zero-Stock Model')}
            </p>
            <h1 className="font-display text-lg sm:text-xl font-extrabold text-[#171A18]">
              {bi('Pusat Pengawasan Affiliate Reseller (18 Menu)', 'Affiliate Reseller Oversight Center (18 Menus)')}
            </h1>
            <p className="mt-0.5 text-xs text-[#68716B]">
              {bi(
                'Kendali penuh 4 gerbang pendaftaran Rp50.000, atribusi klik, komisi 5%, dompet, pencairan, anti-fraud, dan pelacakan 8 tahap.',
                'Full oversight of 4-gate Rp50.000 onboarding, click attribution, 5% commissions, wallets, payouts, anti-fraud, and 8-stage traceability.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void refreshAll()}
              disabled={loadingTab || loadingOverview}
              className="min-h-[44px]"
            >
              <RefreshCw className="h-4 w-4 mr-1.5" />
              {bi('Segarkan Data', 'Refresh')}
            </Button>
            {onJumpSection ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onJumpSection('reconciliation')}
                className="min-h-[44px]"
              >
                <ShieldCheck className="h-4 w-4 mr-1.5" />
                {bi('Rekonsiliasi Penuh', 'Full Reconciliation')}
              </Button>
            ) : null}
          </div>
        </div>

        {/* Overview KPI Grid */}
        {kpis ? (
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
            <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
              <p className="text-[11px] text-[#68716B]">{bi('Affiliate Aktif', 'Active Affiliates')}</p>
              <p className="mt-0.5 font-display text-lg font-extrabold text-[#174B3D] tabular-nums">
                {kpis.activeAffiliates}
                <span className="text-xs font-medium text-[#68716B]"> / {kpis.totalAffiliates}</span>
              </p>
            </div>
            <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
              <p className="text-[11px] text-[#68716B]">{bi('Antrean 4 Gerbang', '4-Gate Queue')}</p>
              <p className="mt-0.5 font-display text-lg font-extrabold text-[#171A18] tabular-nums">
                {Number(kpis.pendingRegistrationReview || 0) +
                  Number(kpis.pendingPaymentVerification || 0) +
                  Number(kpis.pendingFinalActivation || 0)}
              </p>
            </div>
            <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
              <p className="text-[11px] text-[#68716B]">{bi('Klik & Pesanan', 'Clicks & Orders')}</p>
              <p className="mt-0.5 font-display text-lg font-extrabold text-[#171A18] tabular-nums">
                {kpis.totalClicks} · {kpis.totalAttributedOrders}
              </p>
            </div>
            <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
              <p className="text-[11px] text-[#68716B]">{bi('Konversi', 'Conversion')}</p>
              <p className="mt-0.5 font-display text-lg font-extrabold text-[#174B3D] tabular-nums">
                {Number(kpis.conversionRatePct || 0).toFixed(2)}%
              </p>
            </div>
            <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
              <p className="text-[11px] text-[#68716B]">{bi('Penjualan Bersih', 'Net Eligible Sales')}</p>
              <p className="mt-0.5 font-display text-sm font-extrabold text-[#171A18] tabular-nums">
                {formatIdr(kpis.totalEligibleSalesAmount)}
              </p>
            </div>
            <div className="rounded-[12px] border border-[#E7EBE8] bg-[#EAF6E5]/70 p-3">
              <p className="text-[11px] text-[#174B3D] font-semibold">{bi('Komisi Pending / Approved', 'Commissions P / A')}</p>
              <p className="mt-0.5 font-display text-xs font-extrabold text-[#174B3D] tabular-nums">
                {formatIdr(kpis.pendingCommissionAmount)} / {formatIdr(kpis.approvedCommissionAmount)}
              </p>
            </div>
          </div>
        ) : null}
      </Card>

      {/* 18-Menu Grouped Navigation Matrix */}
      <Card padding="md" className="border-[#E7EBE8] bg-[#FFFFFF]">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {CENTER_MENU_GROUPS.map((grp) => (
            <div key={grp.groupId} className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 space-y-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#174B3D]">
                {language === 'en' ? grp.labelEn : grp.labelId}
              </p>
              <div className="grid grid-cols-1 gap-1.5">
                {grp.items.map(({ id, labelId, labelEn, Icon }) => {
                  const selected = activeMenu === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid={`aff-center-menu-${id}`}
                      onClick={() => {
                        setActiveMenu(id);
                        setStatusFilter('all');
                        setFeedback(null);
                      }}
                      className={`flex min-h-[44px] w-full items-center gap-2 rounded-[10px] border px-2.5 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#174B3D] bg-[#8FD85B] text-[#171A18] shadow-xs'
                          : 'border-[#E7EBE8] bg-[#FFFFFF] text-[#171A18] hover:border-[#174B3D]/50 hover:bg-[#EAF6E5]/50'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0 text-[#174B3D]" aria-hidden="true" />
                      <span className="truncate">{language === 'en' ? labelEn : labelId}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Active Workspace Section */}
      <Card padding="md" className="border-[#E7EBE8] bg-[#FFFFFF] space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#E7EBE8] pb-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-[12px] bg-[#EAF6E5] text-[#174B3D]">
              <currentMenuMeta.Icon className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-display text-base font-bold text-[#171A18]">
                {language === 'en' ? currentMenuMeta.labelEn : currentMenuMeta.labelId}
              </h2>
              <p className="text-xs text-[#68716B]">
                {bi('Data langsung dari Turso Cloud / libSQL · Audit-ready', 'Live Turso Cloud / libSQL records · Audit-ready')}
              </p>
            </div>
          </div>

          {supportsSearch ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[220px] flex-1 sm:flex-initial">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#68716B]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={bi('Cari Affiliate / Member ID / Pesanan...', 'Search Affiliate / Member ID / Order...')}
                  className="min-h-[44px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] pl-9 pr-3 text-xs text-[#171A18] focus:border-[#174B3D] focus:bg-[#FFFFFF] focus:outline-none"
                />
              </div>

              {activeMenu === 'affiliates' ? (
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="min-h-[44px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs font-semibold text-[#171A18]"
                >
                  <option value="all">{bi('Semua Status', 'All Statuses')}</option>
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                  <option value="REVOKED">REVOKED</option>
                </select>
              ) : null}

              {activeMenu === 'commissions' ? (
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="min-h-[44px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs font-semibold text-[#171A18]"
                >
                  <option value="all">{bi('Semua Status Komisi', 'All Commission Statuses')}</option>
                  <option value="Pending">Pending</option>
                  <option value="Approved">Approved</option>
                  <option value="Paid">Paid</option>
                  <option value="Reversed">Reversed</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              ) : null}
            </div>
          ) : null}
        </div>

        {feedback ? (
          <div
            role="status"
            className={`rounded-[12px] border px-3.5 py-2.5 text-xs font-semibold ${
              feedback.tone === 'success'
                ? 'border-[#8FD85B] bg-[#EAF6E5] text-[#174B3D]'
                : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
            }`}
          >
            {feedback.text}
          </div>
        ) : null}

        {loadingTab ? (
          <LoadingState rows={5} />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void loadMenuData(activeMenu)} />
        ) : (
          <>
            {/* MENU 1: Daftar Affiliate */}
            {activeMenu === 'affiliates' ? (
              affiliates.length === 0 ? (
                <EmptyState
                  title={bi('Belum ada Affiliate terdaftar', 'No Affiliates Registered Yet')}
                  description={bi(
                    'Affiliate yang lolos 4 gerbang aktivasi akan tampil di sini.',
                    'Affiliates passing all 4 activation gates appear here.'
                  )}
                />
              ) : (
                <div className="space-y-2.5">
                  {affiliates.map((aff) => (
                    <div
                      key={aff.id}
                      className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#174B3D]">{aff.affiliateCode}</span>
                          <span className="font-mono text-[11px] text-[#68716B]">{aff.memberId}</span>
                          <StatusBadge
                            tone={getStatusTone(aff.activationStatus)}
                            label={formatUnifiedActivationStatus(aff.activationStatus, language)}
                          />
                        </div>
                        <p className="text-sm font-bold text-[#171A18] truncate">
                          {aff.fullName} · <span className="text-xs font-normal text-[#68716B]">{aff.email}</span>
                        </p>
                        <div className="flex flex-wrap gap-3 text-[11px] text-[#68716B] tabular-nums">
                          <span>Link: {aff.activeLinksCount}/{aff.linksCount}</span>
                          <span>Klik: {aff.totalClicksActual}</span>
                          <span>Pesanan: {aff.totalOrders}</span>
                          <span>Konversi: {Number(aff.conversionRatePct || 0).toFixed(2)}%</span>
                          <span>Dompet: {formatIdr(aff.walletAvailable)}</span>
                          <span>Cair: {formatIdr(aff.totalPaidOut)}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                          <span className="text-[#68716B]">
                            {bi('Rekening:', 'Bank:')}{' '}
                            <strong className="text-[#171A18]">
                              {aff.bankName && aff.bankAccountNumber
                                ? `${aff.bankName} ${aff.bankAccountNumber} a.n. ${aff.bankAccountHolder || '-'}`
                                : bi('Belum diisi', 'Not set')}
                            </strong>
                          </span>
                          {aff.bankName && aff.bankAccountNumber ? (
                            <StatusBadge
                              tone={
                                aff.bankVerificationStatus === 'VERIFIED'
                                  ? 'success'
                                  : aff.bankVerificationStatus === 'REJECTED'
                                    ? 'error'
                                    : 'warning'
                              }
                              label={
                                aff.bankVerificationStatus === 'VERIFIED'
                                  ? bi('REKENING TERVERIFIKASI', 'BANK VERIFIED')
                                  : aff.bankVerificationStatus === 'REJECTED'
                                    ? bi('REKENING DITOLAK', 'BANK REJECTED')
                                    : bi('MENUNGGU VERIFIKASI BANK', 'BANK PENDING')
                              }
                            />
                          ) : null}
                        </div>
                      </div>
                      {canUpdate ? (
                        <div className="flex flex-wrap gap-2 shrink-0">
                          {aff.bankName &&
                          aff.bankAccountNumber &&
                          aff.bankVerificationStatus !== 'VERIFIED' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyActionId === `bank-${aff.userId}`}
                              onClick={() => void handleVerifyBank(aff.userId, 'VERIFIED')}
                              className="min-h-[44px] border-[#8FD85B] text-[#174B3D]"
                            >
                              {bi('Verifikasi Rekening', 'Verify Bank')}
                            </Button>
                          ) : null}
                          {aff.bankName &&
                          aff.bankAccountNumber &&
                          aff.bankVerificationStatus !== 'REJECTED' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyActionId === `bank-${aff.userId}`}
                              onClick={() => void handleVerifyBank(aff.userId, 'REJECTED')}
                              className="min-h-[44px] border-[#F4CCD1] text-[#9F303F]"
                            >
                              {bi('Tolak Rekening', 'Reject Bank')}
                            </Button>
                          ) : null}
                          {aff.activationStatus !== 'ACTIVE' ? (
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={busyActionId === aff.userId}
                              onClick={() => void handleAffiliateStatus(aff.userId, 'ACTIVE')}
                              className="min-h-[44px]"
                            >
                              {bi('Aktifkan', 'Activate')}
                            </Button>
                          ) : null}
                          {aff.activationStatus === 'ACTIVE' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyActionId === aff.userId}
                              onClick={() => void handleAffiliateStatus(aff.userId, 'SUSPENDED')}
                              className="min-h-[44px]"
                            >
                              {bi('Tangguhkan', 'Suspend')}
                            </Button>
                          ) : null}
                          {aff.activationStatus !== 'REVOKED' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyActionId === aff.userId}
                              onClick={() => void handleAffiliateStatus(aff.userId, 'REVOKED')}
                              className="min-h-[44px] border-[#F4CCD1] text-[#9F303F]"
                            >
                              {bi('Cabut', 'Revoke')}
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )
            ) : null}

            {/* MENUS 2, 3, 4: Pendaftaran, Pembayaran Rp50.000, Aktivasi Akun */}
            {activeMenu === 'registrations' || activeMenu === 'payments_50k' || activeMenu === 'activations' ? (
              applications.length === 0 ? (
                <EmptyState
                  title={bi('Antrean kosong pada gerbang ini', 'No applications in this gate')}
                  description={bi(
                    'Tidak ada pengajuan Affiliate Reseller yang cocok dengan filter saat ini.',
                    'No Affiliate Reseller applications match this gate.'
                  )}
                />
              ) : (
                <div className="space-y-3">
                  {applications.map((app) => {
                    const appSt = String(app.applicationStatus || '').toUpperCase();
                    const paySt = String(app.paymentStatus || 'UNPAID').toUpperCase();
                    const actSt = String(app.activationStatus || 'INACTIVE').toUpperCase();
                    const canGate1 =
                      ['SUBMITTED', 'UNDER_REVIEW', 'REVISION_REQUIRED'].includes(appSt) && canApprove;
                    const canGate3 =
                      appSt === 'APPROVED_PENDING_PAYMENT' && paySt !== 'PAID' && Boolean(app.payment) && canApprove;
                    const canGate4 =
                      (appSt === 'PAYMENT_VERIFIED' || (paySt === 'PAID' && actSt !== 'ACTIVE')) && canApprove;

                    return (
                      <div
                        key={app.id}
                        className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold text-[#174B3D]">
                                {app.applicationNumber}
                              </span>
                              <StatusBadge
                                tone={getStatusTone(appSt)}
                                label={formatUnifiedApplicationStatus(appSt, language, app.partnershipTier)}
                              />
                              <StatusBadge
                                tone={getStatusTone(paySt)}
                                label={formatUnifiedPaymentStatus(
                                  paySt,
                                  language,
                                  AFFILIATE_RESELLER_REGISTRATION_FEE_IDR
                                )}
                              />
                              <StatusBadge
                                tone={getStatusTone(actSt)}
                                label={formatUnifiedActivationStatus(actSt, language)}
                              />
                            </div>
                            <p className="mt-1 text-sm font-bold text-[#171A18]">
                              {app.applicantName} · {app.companyOrStoreName}
                            </p>
                            <p className="text-xs text-[#68716B]">
                              {app.email} · {app.phoneWhatsapp} · {app.cityProvince}
                              {app.applicantAccount?.memberId ? ` · ID: ${app.applicantAccount.memberId}` : ''}
                            </p>
                          </div>

                          {app.payment ? (
                            <div className="rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 py-2 text-xs">
                              <p className="font-semibold text-[#171A18]">
                                {bi('Tagihan Daftar', 'Fee')}: {formatIdr(app.payment.amount)} ({app.payment.paymentMethod})
                              </p>
                              <p className="text-[#68716B]">
                                Ref: {app.payment.gatewayReference || app.payment.paymentReference || '-'}
                              </p>
                            </div>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {canGate1 ? (
                            <>
                              <Button
                                size="sm"
                                variant="primary"
                                disabled={busyActionId === app.id}
                                onClick={() =>
                                  void handleApplicationAction(
                                    app.id,
                                    'initial_approve',
                                    'Disetujui awal oleh Admin; tagihan Rp50.000 dibuka.'
                                  )
                                }
                                className="min-h-[44px]"
                              >
                                {bi('Gerbang 1: Setujui Awal & Buka Tagihan Rp50.000', 'Gate 1: Initial Approve (Open Rp50k)')}
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyActionId === app.id}
                                onClick={() =>
                                  void handleApplicationAction(
                                    app.id,
                                    'reject',
                                    'Data pendaftaran belum memenuhi syarat.'
                                  )
                                }
                                className="min-h-[44px] border-[#F4CCD1] text-[#9F303F]"
                              >
                                {bi('Tolak Pendaftaran', 'Reject')}
                              </Button>
                            </>
                          ) : null}

                          {canGate3 ? (
                            <>
                              <Button
                                size="sm"
                                variant="primary"
                                disabled={busyActionId === app.id}
                                onClick={() =>
                                  void handleApplicationAction(
                                    app.id,
                                    'verify_payment',
                                    'Pembayaran pendaftaran Rp50.000 terverifikasi lunas.'
                                  )
                                }
                                className="min-h-[44px]"
                              >
                                {bi('Gerbang 3: Verifikasi Pembayaran Rp50.000 PAID', 'Gate 3: Verify Rp50k Paid')}
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyActionId === app.id}
                                onClick={() =>
                                  void handleApplicationAction(
                                    app.id,
                                    'reject_payment',
                                    'Bukti pembayaran tidak ditemukan pada mutasi.'
                                  )
                                }
                                className="min-h-[44px] border-[#F4CCD1] text-[#9F303F]"
                              >
                                {bi('Tolak Bukti Bayar', 'Reject Payment')}
                              </Button>
                            </>
                          ) : null}

                          {canGate4 ? (
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={busyActionId === app.id}
                              onClick={() =>
                                void handleApplicationAction(
                                  app.id,
                                  'activate',
                                  'Pembayaran terverifikasi; akun Affiliate Resmi diaktifkan.'
                                )
                              }
                              className="min-h-[44px]"
                            >
                              <UserCheck className="h-4 w-4 mr-1.5" />
                              {bi('Gerbang 4: Aktifkan Affiliate Resmi (ACTIVE)', 'Gate 4: Activate Affiliate')}
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : null}

            {/* MENU 5: Link Affiliate */}
            {activeMenu === 'links' ? (
              links.length === 0 ? (
                <EmptyState
                  title={bi('Belum ada Link Affiliate', 'No Affiliate Links')}
                  description={bi(
                    'Tautan referral Affiliate yang dibuat di Virtual Office akan tampil di sini.',
                    'Affiliate referral links created in Virtual Office appear here.'
                  )}
                />
              ) : (
                <div className="space-y-2">
                  {links.map((lnk) => (
                    <div
                      key={lnk.id}
                      className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#174B3D]">{lnk.linkCode}</span>
                          <StatusBadge
                            tone={lnk.isActive ? 'success' : 'error'}
                            label={lnk.isActive ? bi('Aktif', 'Active') : bi('Nonaktif', 'Inactive')}
                          />
                          <span className="text-[11px] text-[#68716B]">{lnk.linkType}</span>
                        </div>
                        <p className="text-sm font-bold text-[#171A18] truncate">
                          {lnk.title} {lnk.productName ? `· ${lnk.productName}` : ''}
                        </p>
                        <p className="text-xs text-[#68716B] tabular-nums">
                          {lnk.affiliateName} ({lnk.affiliateCode}) · Klik: {lnk.clicksCount} · Pesanan: {lnk.ordersCount} · Konversi:{' '}
                          {Number(lnk.conversionRatePct || 0).toFixed(2)}%
                        </p>
                      </div>
                      {canUpdate ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyActionId === lnk.id}
                          onClick={() => void handleToggleLink(lnk.id, Boolean(lnk.isActive))}
                          className="min-h-[44px] shrink-0"
                        >
                          {lnk.isActive ? bi('Nonaktifkan', 'Deactivate') : bi('Aktifkan', 'Activate')}
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )
            ) : null}

            {/* MENU 6: Klik & Tracking */}
            {activeMenu === 'clicks' ? (
              clicks.length === 0 ? (
                <EmptyState
                  title={bi('Belum ada rekaman klik link Affiliate', 'No Affiliate Click Events')}
                  description={bi(
                    'Rekaman klik dari pengunjung tautan ?ref= akan muncul secara otomatis di sini.',
                    'Visitor click events from ?ref= links appear automatically here.'
                  )}
                />
              ) : (
                <div className="space-y-2">
                  {clicks.map((clk) => (
                    <div
                      key={clk.id}
                      className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <p className="font-bold text-[#171A18]">
                          <span className="font-mono text-[#174B3D]">{clk.linkCode}</span> · {clk.linkTitle}
                        </p>
                        <p className="text-[#68716B] truncate">
                          {clk.affiliateName} ({clk.affiliateCode}) · Target: {clk.targetPath} · IP Hash: {clk.ipHash?.slice(0, 12) || '-'}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono text-[#68716B]">{clk.createdAt?.slice(0, 19)}</span>
                    </div>
                  ))}
                </div>
              )
            ) : null}

            {/* MENUS 7 & 8: Pesanan Referral & Penjualan Affiliate */}
            {activeMenu === 'referral_orders' || activeMenu === 'affiliate_sales' ? (
              orders.length === 0 ? (
                <EmptyState
                  title={
                    activeMenu === 'affiliate_sales'
                      ? bi('Belum ada penjualan bersih berbayar', 'No Paid Eligible Sales Yet')
                      : bi('Belum ada pesanan referral', 'No Referral Orders Yet')
                  }
                  description={bi(
                    'Pesanan member maupun guest checkout yang terhubung ke Affiliate akan tampil di sini.',
                    'Member and guest orders attributed to Affiliates appear here.'
                  )}
                />
              ) : (
                <div className="space-y-2.5">
                  {orders.map((ord) => (
                    <div
                      key={ord.id}
                      className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#174B3D]">{ord.orderNumber}</span>
                          <StatusBadge tone={getStatusTone(ord.paymentStatus)} label={ord.paymentStatus} />
                          <StatusBadge tone={getStatusTone(ord.orderStatus)} label={ord.orderStatus} />
                          {ord.commissionStatus ? (
                            <StatusBadge
                              tone={getStatusTone(ord.commissionStatus)}
                              label={`${bi('Komisi', 'Comm')}: ${ord.commissionStatus}`}
                            />
                          ) : null}
                        </div>
                        <span className="text-xs font-bold text-[#171A18] tabular-nums">
                          {bi('Produk Bersih', 'Net Eligible')}: {formatIdr(ord.eligibleBaseAmount)} ·{' '}
                          <span className="text-[#174B3D]">5% = {formatIdr(ord.commissionAmount)}</span>
                        </span>
                      </div>
                      <p className="text-xs text-[#68716B]">
                        Affiliate: <strong className="text-[#171A18]">{ord.affiliateName}</strong> ({ord.affiliateCode} ·{' '}
                        {ord.affiliateMemberId}) · Pembeli: {ord.buyerName} ({ord.customerType}) · Item: {ord.itemsSummary}
                      </p>
                    </div>
                  ))}
                </div>
              )
            ) : null}

            {/* MENU 9: Komisi Affiliate */}
            {activeMenu === 'commissions' ? (
              commissions.length === 0 ? (
                <EmptyState
                  title={bi('Belum ada catatan komisi Affiliate', 'No Affiliate Commission Records')}
                  description={bi(
                    'Komisi 5% terbentuk otomatis ketika pesanan referral berstatus lunas.',
                    '5% commissions are generated automatically when attributed orders are paid.'
                  )}
                />
              ) : (
                <div className="space-y-2.5">
                  {commissions.map((comm) => (
                    <div
                      key={comm.id}
                      className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#174B3D]">
                            {comm.commissionNumber}
                          </span>
                          <StatusBadge tone={getStatusTone(comm.canonicalStatus)} label={comm.canonicalStatus} />
                          <span className="text-xs font-mono text-[#68716B]">{comm.sourceOrderNumber}</span>
                        </div>
                        <p className="text-xs text-[#68716B] tabular-nums">
                          {comm.affiliateName} ({comm.affiliateIdentityCode} · {comm.memberId}) ·{' '}
                          {bi('Dasar', 'Base')}: {formatIdr(comm.eligibleBaseAmount)} · Tarif:{' '}
                          {(Number(comm.rateBpsApplied || 500) / 100).toFixed(2)}% ·{' '}
                          <strong className="text-[#174B3D]">{formatIdr(comm.commissionAmount)}</strong>
                        </p>
                      </div>

                      {canApprove && (comm.status === 'pending_review' || comm.status === 'credited' || comm.status === 'approved') ? (
                        <div className="flex flex-wrap gap-2 shrink-0">
                          {comm.status === 'pending_review' ? (
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={busyActionId === comm.id}
                              onClick={() => void handleCommissionDecision(comm.id, 'approve')}
                              className="min-h-[44px]"
                            >
                              {bi('Setujui & Kredit', 'Approve & Credit')}
                            </Button>
                          ) : null}
                          {comm.status !== 'paid' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyActionId === comm.id}
                              onClick={() => void handleCommissionDecision(comm.id, 'reverse')}
                              className="min-h-[44px] border-[#F4CCD1] text-[#9F303F]"
                            >
                              {bi('Reverse Komisi', 'Reverse')}
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )
            ) : null}

            {/* MENU 10: Dompet & Saldo Affiliate */}
            {activeMenu === 'wallets' ? (
              <div className="space-y-4">
                {walletsData.items.length === 0 ? (
                  <EmptyState
                    title={bi('Belum ada dompet Affiliate', 'No Affiliate Wallets')}
                    description={bi(
                      'Dompet dan buku besar saldo Affiliate aktif akan tampil di sini.',
                      'Active Affiliate commission wallets appear here.'
                    )}
                  />
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {walletsData.items.map((w) => (
                      <div key={w.affiliateProfileId} className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="font-mono text-xs font-bold text-[#174B3D]">
                              {w.affiliateCode} · {w.memberId}
                            </p>
                            <p className="text-sm font-bold text-[#171A18]">{w.fullName}</p>
                          </div>
                          <StatusBadge tone={getStatusTone(w.activationStatus)} label={w.activationStatus} />
                        </div>
                        <div className="grid grid-cols-2 gap-2 pt-1 text-xs tabular-nums">
                          <div className="rounded-[10px] bg-[#FFFFFF] border border-[#E7EBE8] p-2">
                            <p className="text-[11px] text-[#68716B]">{bi('Siap Cair', 'Available')}</p>
                            <p className="font-bold text-[#174B3D]">{formatIdr(w.availableBalance)}</p>
                          </div>
                          <div className="rounded-[10px] bg-[#FFFFFF] border border-[#E7EBE8] p-2">
                            <p className="text-[11px] text-[#68716B]">{bi('Pending / Reserved', 'Pending / Reserved')}</p>
                            <p className="font-bold text-[#171A18]">
                              {formatIdr(w.pendingBalance)} / {formatIdr(w.reservedBalance)}
                            </p>
                          </div>
                        </div>
                        <p className="text-[11px] text-[#68716B]">
                          Bank: {w.bankName} · {w.bankAccountNumber} · Total Cair: {formatIdr(w.totalPaidOut)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {walletsData.recentLedger.length > 0 ? (
                  <div className="space-y-2 pt-2 border-t border-[#E7EBE8]">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#174B3D]">
                      {bi('Buku Besar Ledger Terbaru', 'Recent Wallet Ledger Entries')}
                    </p>
                    {walletsData.recentLedger.slice(0, 15).map((lg) => (
                      <div
                        key={lg.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2 text-xs tabular-nums"
                      >
                        <span>
                          <strong className="font-mono text-[#174B3D]">{lg.entryNumber}</strong> · {lg.transactionType} ·{' '}
                          {lg.description}
                        </span>
                        <span className="font-bold text-[#171A18]">
                          {lg.direction === 'debit' ? '-' : '+'}
                          {formatIdr(lg.amount)} (Saldo: {formatIdr(lg.balanceAfter)})
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* MENUS 11 & 12: Permintaan Pencairan & Pembayaran Pencairan */}
            {activeMenu === 'payout_requests' || activeMenu === 'payout_payments' ? (
              visiblePayoutRequests.length === 0 ? (
                <EmptyState
                  title={bi('Tidak ada antrean pencairan', 'No Payout Requests')}
                  description={bi(
                    'Permintaan pencairan dari Dompet Affiliate akan tampil di sini.',
                    'Withdrawal requests submitted by Affiliates appear here.'
                  )}
                />
              ) : (
                <div className="space-y-3">
                  {visiblePayoutRequests.map((py) => (
                    <div key={py.id} className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#174B3D]">{py.payoutNumber}</span>
                          <StatusBadge tone={getStatusTone(py.status)} label={py.status.toUpperCase()} />
                          <span className="text-xs font-bold text-[#171A18] tabular-nums">
                            {formatIdr(py.requestedAmount)}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-[#68716B]">{py.createdAt?.slice(0, 16)}</span>
                      </div>
                      <p className="text-xs text-[#68716B]">
                        <strong className="text-[#171A18]">{py.fullName || py.userId}</strong> ({py.affiliateCode || '-'}) ·{' '}
                        {py.bankName} {py.bankAccountNumber} a.n. {py.bankAccountHolder}
                        {py.paymentReference ? ` · Ref Transfer: ${py.paymentReference}` : ''}
                      </p>

                      {canApprove && (py.status === 'requested' || py.status === 'approved') ? (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {py.status === 'requested' ? (
                            <>
                              <Button
                                size="sm"
                                variant="primary"
                                disabled={busyActionId === py.id}
                                onClick={() => void handlePayoutDecision(py.id, 'approved')}
                                className="min-h-[44px]"
                              >
                                {bi('Setujui Pencairan', 'Approve Payout')}
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyActionId === py.id}
                                onClick={() => void handlePayoutDecision(py.id, 'rejected')}
                                className="min-h-[44px] border-[#F4CCD1] text-[#9F303F]"
                              >
                                {bi('Tolak', 'Reject')}
                              </Button>
                            </>
                          ) : null}
                          {py.status === 'approved' ? (
                            <>
                              <input
                                type="text"
                                value={payoutRefMap[py.id] ?? ''}
                                onChange={(e) =>
                                  setPayoutRefMap((prev) => ({ ...prev, [py.id]: e.target.value }))
                                }
                                placeholder={bi('No. Referensi Transfer Bank', 'Bank Transfer Ref')}
                                className="min-h-[44px] rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-xs text-[#171A18]"
                              />
                              <Button
                                size="sm"
                                variant="primary"
                                disabled={busyActionId === py.id}
                                onClick={() => void handlePayoutDecision(py.id, 'paid')}
                                className="min-h-[44px]"
                              >
                                {bi('Tandai Sudah Dibayar (PAID)', 'Mark as Paid')}
                              </Button>
                            </>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )
            ) : null}

            {/* MENU 13: Aturan & Tarif Komisi */}
            {activeMenu === 'commission_rules' && settingsData ? (
              <div className="space-y-4">
                <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-3">
                  <p className="text-sm font-bold text-[#171A18]">
                    {bi('Kebijakan Komisi Resmi PT AINK JAYA SEJAHTERA', 'Official PT AINK JAYA SEJAHTERA Commission Policy')}
                  </p>
                  <p className="text-xs text-[#68716B]">
                    {bi(
                      'Standar 5% (500 bps) dari nilai penjualan produk bersih yang memenuhi syarat. Komisi dibayar PT AINK JAYA SEJAHTERA dan TIDAK memotong margin kotor DGOINKS HUB.',
                      'Standard 5% (500 bps) of net eligible product sales. Paid by PT AINK JAYA SEJAHTERA without reducing DGOINKS HUB gross margin.'
                    )}
                  </p>
                  <div className="flex flex-wrap items-end gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-[#174B3D] mb-1">
                        {bi('Tarif Default (bps, 500 = 5%)', 'Default Rate (bps, 500 = 5%)')}
                      </label>
                      <input
                        type="number"
                        value={rateBpsInput}
                        onChange={(e) => setRateBpsInput(e.target.value)}
                        className="min-h-[44px] w-40 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#174B3D] mb-1">
                        {bi('Batas Minimum Pencairan (IDR)', 'Minimum Payout Threshold (IDR)')}
                      </label>
                      <input
                        type="number"
                        min={0}
                        placeholder={bi('Belum ditetapkan', 'Not configured')}
                        value={minimumPayoutInput}
                        onChange={(e) => setMinimumPayoutInput(e.target.value)}
                        className="min-h-[44px] w-52 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-sm tabular-nums"
                      />
                    </div>
                    {isSuperAdmin ? (
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={busyActionId === 'save-settings'}
                        onClick={() => void handleSaveAffiliateSettings()}
                        className="min-h-[44px]"
                      >
                        {bi('Simpan Pengaturan', 'Save Settings')}
                      </Button>
                    ) : null}
                  </div>
                  <p className="text-[11px] text-[#68716B]">
                    {minimumPayoutInput.trim() && Number(minimumPayoutInput) > 0
                      ? bi(
                          `Batas minimum pencairan aktif saat ini: ${formatIdr(Number(minimumPayoutInput))}.`,
                          `Active minimum payout threshold: ${formatIdr(Number(minimumPayoutInput))}.`
                        )
                      : bi(
                          'Kosongkan bila batas minimum pencairan belum ditetapkan oleh manajemen (sistem tidak mengarang nominal minimum).',
                          'Leave blank if management has not set a minimum payout threshold.'
                        )}
                  </p>
                </div>

                {Array.isArray(settingsData.products) ? (
                  <div className="space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#174B3D]">
                      {bi('Kelayakan Komisi Produk Aktif', 'Active Product Commission Eligibility')}
                    </p>
                    <div className="grid gap-2 md:grid-cols-2">
                      {settingsData.products.map((pr: any) => (
                        <div
                          key={pr.id}
                          className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-[#171A18] truncate">{pr.name}</p>
                            <p className="text-[#68716B] font-mono">
                              {pr.sku} · {formatIdr(pr.priceAmount)}
                            </p>
                          </div>
                          <StatusBadge
                            tone={pr.affiliateEligible ? 'success' : 'warning'}
                            label={
                              pr.affiliateEligible
                                ? `${(Number(pr.commissionRateBps || 500) / 100).toFixed(1)}%`
                                : bi('Tidak Layak', 'Ineligible')
                            }
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* MENU 14: Audit & Anti-Fraud */}
            {activeMenu === 'fraud_audit' && fraudAudit?.summary ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
                    <p className="text-[11px] text-[#68716B]">{bi('Self-Referral Diblokir', 'Blocked Self-Referrals')}</p>
                    <p className="mt-1 font-display text-lg font-extrabold text-[#171A18] tabular-nums">
                      {fraudAudit.summary.selfReferralBlockedCount}
                    </p>
                  </div>
                  <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
                    <p className="text-[11px] text-[#68716B]">{bi('Komisi Dibalik/Batal', 'Reversed/Cancelled')}</p>
                    <p className="mt-1 font-display text-lg font-extrabold text-[#171A18] tabular-nums">
                      {fraudAudit.summary.reversedOrCancelledCount}
                    </p>
                  </div>
                  <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
                    <p className="text-[11px] text-[#68716B]">{bi('Komisi Affiliate Nonaktif', 'Inactive Affiliate Comms')}</p>
                    <p
                      className={`mt-1 font-display text-lg font-extrabold tabular-nums ${
                        fraudAudit.summary.inactiveAffiliateActiveCommCount > 0 ? 'text-[#9F303F]' : 'text-[#174B3D]'
                      }`}
                    >
                      {fraudAudit.summary.inactiveAffiliateActiveCommCount}
                    </p>
                  </div>
                  <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
                    <p className="text-[11px] text-[#68716B]">{bi('Komisi Ganda / Order', 'Duplicate Comms')}</p>
                    <p
                      className={`mt-1 font-display text-lg font-extrabold tabular-nums ${
                        fraudAudit.summary.duplicateCommissionOrdersCount > 0 ? 'text-[#9F303F]' : 'text-[#174B3D]'
                      }`}
                    >
                      {fraudAudit.summary.duplicateCommissionOrdersCount}
                    </p>
                  </div>
                  <div className="rounded-[12px] border border-[#E7EBE8] bg-[#F8FAF8] p-3">
                    <p className="text-[11px] text-[#68716B]">{bi('Lonjakan Klik (>15/IP)', 'Click Spikes (>15/IP)')}</p>
                    <p className="mt-1 font-display text-lg font-extrabold text-[#171A18] tabular-nums">
                      {fraudAudit.summary.clickSpikeAnomaliesCount}
                    </p>
                  </div>
                </div>

                {fraudAudit.details?.clickAnomalies?.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-xs font-bold text-[#9F303F] flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4" />
                      {bi('Anomali Lonjakan Klik Terdeteksi', 'Click Spike Anomalies Detected')}
                    </p>
                    {fraudAudit.details.clickAnomalies.map((an: any, idx: number) => (
                      <div key={idx} className="rounded-[10px] border border-[#F4CCD1] bg-[#FCEEEF] p-2.5 text-xs">
                        Link <strong className="font-mono">{an.linkCode}</strong> · IP Hash {an.ipHash.slice(0, 14)} ·{' '}
                        <strong>{an.count}</strong> klik
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-[12px] border border-[#8FD85B] bg-[#EAF6E5] p-3 text-xs font-semibold text-[#174B3D]">
                    {bi(
                      'Tidak ditemukan pelanggaran komisi ganda, self-referral aktif, atau anomali kritis.',
                      'Zero duplicate commissions, active self-referrals, or critical anomalies found.'
                    )}
                  </div>
                )}
              </div>
            ) : null}

            {/* MENU 15: Penelusuran Transaksi End-to-End 8 Tahap */}
            {activeMenu === 'traceability' ? (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  <input
                    type="date"
                    value={traceDateFrom}
                    onChange={(e) => setTraceDateFrom(e.target.value)}
                    aria-label={bi('Dari tanggal', 'Date from')}
                    className="min-h-[44px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs"
                  />
                  <input
                    type="date"
                    value={traceDateTo}
                    onChange={(e) => setTraceDateTo(e.target.value)}
                    aria-label={bi('Sampai tanggal', 'Date to')}
                    className="min-h-[44px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs"
                  />
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="min-h-[44px] rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 text-xs font-semibold"
                  >
                    <option value="all">{bi('Semua Tahap', 'All Stages')}</option>
                    <option value="paid">Paid</option>
                    <option value="Pending">Komisi Pending</option>
                    <option value="Approved">Komisi Approved</option>
                    <option value="Reversed">Komisi Reversed</option>
                  </select>
                </div>

                {traceItems.length === 0 ? (
                  <EmptyState
                    title={bi('Belum ada transaksi referral untuk dilacak', 'No Referral Chains Found')}
                    description={bi(
                      'Cari berdasarkan Kode Affiliate, Member ID, Link Code, atau Nomor Pesanan.',
                      'Search by Affiliate Code, Member ID, Link Code, or Order Number.'
                    )}
                  />
                ) : (
                  <div className="space-y-3" data-testid="affiliate-8stage-trace-list">
                    {traceItems.map((chain) => {
                      const st = chain.stages;
                      const steps = [
                        {
                          no: 1,
                          title: 'Affiliate',
                          ok: st.stage1Affiliate.ok,
                          line1: st.stage1Affiliate.affiliateCode,
                          line2: `${st.stage1Affiliate.affiliateName} (${st.stage1Affiliate.memberId})`,
                        },
                        {
                          no: 2,
                          title: 'Link',
                          ok: st.stage2Link.ok,
                          line1: st.stage2Link.linkCode,
                          line2: st.stage2Link.title,
                        },
                        {
                          no: 3,
                          title: 'Klik',
                          ok: st.stage3Click.ok,
                          line1: st.stage3Click.attributionSource,
                          line2: st.stage3Click.clickedAt ? st.stage3Click.clickedAt.slice(0, 16) : 'Direct / Code',
                        },
                        {
                          no: 4,
                          title: 'Pesanan',
                          ok: st.stage4Order.ok,
                          line1: st.stage4Order.orderNumber,
                          line2: `${st.stage4Order.orderStatus} · ${formatIdr(st.stage4Order.subtotalAmount)}`,
                        },
                        {
                          no: 5,
                          title: 'Pembayaran',
                          ok: st.stage5Payment.ok,
                          line1: st.stage5Payment.paymentStatus.toUpperCase(),
                          line2: `${st.stage5Payment.paymentMethod} · ${formatIdr(st.stage5Payment.amountPaid)}`,
                        },
                        {
                          no: 6,
                          title: 'Komisi 5%',
                          ok: st.stage6Commission.ok,
                          line1: st.stage6Commission.commissionNumber || st.stage6Commission.status,
                          line2: `${st.stage6Commission.status} · ${formatIdr(st.stage6Commission.commissionAmount)}`,
                        },
                        {
                          no: 7,
                          title: 'Dompet Ledger',
                          ok: st.stage7Wallet.ok,
                          line1: st.stage7Wallet.entryNumber || 'Belum Dikredit',
                          line2: `Saldo: ${formatIdr(st.stage7Wallet.availableBalanceNow)}`,
                        },
                        {
                          no: 8,
                          title: 'Pencairan',
                          ok: st.stage8Payout.ok,
                          line1: st.stage8Payout.payoutNumber || st.stage8Payout.status,
                          line2: st.stage8Payout.paymentReference || formatIdr(st.stage8Payout.requestedAmount),
                        },
                      ];

                      return (
                        <div
                          key={chain.orderId}
                          className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-3.5 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-extrabold text-[#174B3D]">
                                {chain.orderNumber}
                              </span>
                              <StatusBadge tone={getStatusTone(chain.overallStatus)} label={chain.overallStatus} />
                            </div>
                            <span className="text-[11px] font-mono text-[#68716B]">
                              {chain.createdAt?.slice(0, 19)}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                            {steps.map((step) => (
                              <div
                                key={step.no}
                                className={`rounded-[10px] border p-2 text-[11px] ${
                                  step.ok
                                    ? 'border-[#8FD85B] bg-[#FFFFFF]'
                                    : 'border-[#E7EBE8] bg-[#F1F4F2]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1 font-bold text-[#174B3D]">
                                  <span>
                                    {step.no}. {step.title}
                                  </span>
                                  {step.ok ? (
                                    <CheckCircle2 className="h-3.5 w-3.5 text-[#174B3D]" />
                                  ) : (
                                    <ArrowRight className="h-3.5 w-3.5 text-[#68716B]" />
                                  )}
                                </div>
                                <p className="mt-1 font-mono font-semibold text-[#171A18] truncate">{step.line1}</p>
                                <p className="text-[10px] text-[#68716B] truncate">{step.line2}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}

            {/* MENU 16: Audit Kesehatan Database Affiliate */}
            {activeMenu === 'db_health' && dbHealth ? (
              <div className="space-y-4">
                <div
                  className={`rounded-[14px] border p-4 flex items-center justify-between gap-3 ${
                    dbHealth.healthy
                      ? 'border-[#8FD85B] bg-[#EAF6E5] text-[#174B3D]'
                      : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    {dbHealth.healthy ? (
                      <ShieldCheck className="h-6 w-6 shrink-0" />
                    ) : (
                      <XCircle className="h-6 w-6 shrink-0" />
                    )}
                    <div>
                      <p className="font-display text-sm font-extrabold">
                        {dbHealth.healthy
                          ? bi('KESEHATAN DATABASE AFFILIATE: 100% SEHAT', 'AFFILIATE DATABASE HEALTH: 100% HEALTHY')
                          : bi('PERINGATAN INTEGRITAS DATABASE', 'DATABASE INTEGRITY WARNING')}
                      </p>
                      <p className="text-xs opacity-90">
                        Profil: {dbHealth.counts?.affiliateProfiles ?? 0} · Pengajuan:{' '}
                        {dbHealth.counts?.partnerApplications ?? 0} · Komisi:{' '}
                        {dbHealth.counts?.commissionRecords ?? 0} · Dompet:{' '}
                        {dbHealth.counts?.partnerWallets ?? 0} · Pencairan:{' '}
                        {dbHealth.counts?.payoutRequests ?? 0}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  {(dbHealth.checks ?? []).map((chk: any) => (
                    <div
                      key={chk.id}
                      className={`rounded-[12px] border p-3.5 flex items-start justify-between gap-3 ${
                        chk.passed ? 'border-[#E7EBE8] bg-[#F8FAF8]' : 'border-[#F4CCD1] bg-[#FCEEEF]'
                      }`}
                    >
                      <div>
                        <p className="text-xs font-bold text-[#171A18]">{chk.label}</p>
                        <p className="mt-0.5 text-[11px] text-[#68716B]">{chk.detail}</p>
                      </div>
                      <StatusBadge
                        tone={chk.passed ? 'success' : 'error'}
                        label={chk.passed ? 'PASS' : `FAIL (${chk.value})`}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* MENU 17: Log Aktivitas Affiliate */}
            {activeMenu === 'activity_logs' && activityLogs ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#174B3D]">
                    {bi('Riwayat Status Komisi', 'Commission Status History')}
                  </p>
                  {(activityLogs.commissionStatusHistory ?? []).length === 0 ? (
                    <p className="text-xs text-[#68716B]">{bi('Belum ada riwayat perubahan status komisi.', 'No commission status changes yet.')}</p>
                  ) : (
                    (activityLogs.commissionStatusHistory ?? []).slice(0, 20).map((h: any) => (
                      <div key={h.id} className="rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2 text-xs flex flex-wrap justify-between gap-2">
                        <span>
                          <strong className="font-mono text-[#174B3D]">{h.fromStatus || 'NEW'} → {h.toStatus}</strong> · {h.reason || '-'}
                        </span>
                        <span className="font-mono text-[11px] text-[#68716B]">{h.createdAt?.slice(0, 19)}</span>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-2 border-t border-[#E7EBE8] pt-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#174B3D]">
                    {bi('Log Audit Kemitraan & Keuangan', 'Partnership & Financial Audit Trail')}
                  </p>
                  {(activityLogs.auditLogs ?? []).slice(0, 25).map((log: any) => (
                    <div key={log.id} className="rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2 text-xs flex flex-wrap justify-between gap-2">
                      <span>
                        <Activity className="inline h-3.5 w-3.5 text-[#174B3D] mr-1" />
                        <strong>{log.action}</strong> ({log.targetTable}) · {log.actorRole || 'system'}
                      </span>
                      <span className="font-mono text-[11px] text-[#68716B]">{log.createdAt?.slice(0, 19)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* MENU 18: Rekonsiliasi & Pengaturan Kebijakan */}
            {activeMenu === 'reconciliation_policy' ? (
              <div className="space-y-4">
                <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-3">
                  <p className="text-sm font-bold text-[#171A18]">
                    {bi('Kebijakan Atribusi Klik & Masa Berlaku Referral', 'Click Attribution & Referral Window Policy')}
                  </p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-[11px] font-bold text-[#174B3D] mb-1">
                        {bi('Model Atribusi', 'Attribution Model')}
                      </label>
                      <select
                        value={attributionModelInput}
                        onChange={(e) =>
                          setAttributionModelInput(e.target.value === 'first_click' ? 'first_click' : 'last_click')
                        }
                        className="min-h-[44px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-xs font-semibold"
                      >
                        <option value="last_click">Last Click (Default Resmi)</option>
                        <option value="first_click">First Click</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#174B3D] mb-1">
                        {bi('Masa Berlaku Cookie (Hari)', 'Cookie Attribution Window (Days)')}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={180}
                        value={windowDaysInput}
                        onChange={(e) => setWindowDaysInput(e.target.value)}
                        className="min-h-[44px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-xs tabular-nums"
                      />
                    </div>
                    <div className="flex items-end">
                      {isSuperAdmin ? (
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={busyActionId === 'save-settings'}
                          onClick={() => void handleSaveAffiliateSettings()}
                          className="min-h-[44px] w-full"
                        >
                          {bi('Simpan Kebijakan Atribusi', 'Save Policy')}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="rounded-[14px] border border-[#E7EBE8] bg-[#F8FAF8] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-[#171A18]">
                        {bi('Pemindaian Rekonsiliasi & Pratinjau Komisi Historis', 'Reconciliation Scan & Historical Commission Preview')}
                      </p>
                      <p className="text-xs text-[#68716B]">
                        {bi(
                          'Mode Dry-Run: tidak mengubah data atau membayar otomatis sebelum persetujuan eksplisit Super Admin.',
                          'Dry-Run mode: no records are modified or paid automatically without explicit Super Admin approval.'
                        )}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyActionId === 'recon-scan'}
                        onClick={() => void handleTriggerReconScan()}
                        className="min-h-[44px]"
                      >
                        {bi('Jalankan Scan Rekonsiliasi', 'Run Reconciliation Scan')}
                      </Button>
                      {onJumpSection ? (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => onJumpSection('settlements')}
                          className="min-h-[44px]"
                        >
                          {bi('Buka Konsol Rekonsiliasi Keuangan', 'Open Financial Reconciliation')}
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {reconPreview ? (
                    <div className="space-y-3 border-t border-[#E7EBE8] pt-3">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                        <div className="rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] p-2.5">
                          <p className="text-[#68716B]">{bi('Total Diperiksa', 'Evaluated')}</p>
                          <p className="font-display text-base font-bold text-[#171A18] tabular-nums">
                            {reconPreview.summary?.totalEvaluated ?? reconPreview.items?.length ?? 0}
                          </p>
                        </div>
                        <div className="rounded-[10px] border border-[#CBE7BA] bg-[#EAF6E5] p-2.5">
                          <p className="text-[#174B3D]">{bi('Memenuhi Syarat', 'Eligible')}</p>
                          <p className="font-display text-base font-bold text-[#174B3D] tabular-nums">
                            {reconPreview.summary?.eligibleCount ??
                              (reconPreview.items ?? []).filter((it: any) => it.eligible).length}
                          </p>
                        </div>
                        <div className="rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] p-2.5">
                          <p className="text-[#68716B]">{bi('Tidak Memenuhi / Sudah Ada', 'Ineligible / Existing')}</p>
                          <p className="font-display text-base font-bold text-[#171A18] tabular-nums">
                            {reconPreview.summary?.ineligibleCount ??
                              (reconPreview.items ?? []).filter((it: any) => !it.eligible).length}
                          </p>
                        </div>
                        <div className="rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] p-2.5">
                          <p className="text-[#68716B]">{bi('Estimasi Komisi Baru', 'Estimated New')}</p>
                          <p className="font-display text-sm font-bold text-[#174B3D] tabular-nums">
                            {formatIdr(reconPreview.summary?.totalProposedCommissionAmount ?? 0)}
                          </p>
                        </div>
                      </div>

                      {Array.isArray(reconPreview.items) && reconPreview.items.length > 0 ? (
                        <div className="max-h-60 overflow-y-auto divide-y divide-[#E7EBE8] rounded-[12px] border border-[#E7EBE8] bg-[#FFFFFF]">
                          {reconPreview.items.slice(0, 30).map((item: any, idx: number) => (
                            <div
                              key={item.orderId || idx}
                              className="px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <span className="font-mono font-bold text-[#171A18]">
                                  {item.orderNumber || item.orderId}
                                </span>{' '}
                                <span className="text-[#68716B]">
                                  · {item.affiliateCode || '-'} · {item.reason || (item.eligible ? 'Memenuhi syarat' : 'Tidak layak')}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {Number(item.proposedCommissionAmount || 0) > 0 ? (
                                  <span className="font-semibold text-[#174B3D] tabular-nums">
                                    {formatIdr(item.proposedCommissionAmount)}
                                  </span>
                                ) : null}
                                <StatusBadge
                                  tone={item.eligible ? 'success' : 'warning'}
                                  label={item.eligible ? bi('LAYAK', 'ELIGIBLE') : bi('LEWATI', 'SKIP')}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      {isSuperAdmin &&
                      Number(
                        reconPreview.summary?.eligibleCount ??
                          (reconPreview.items ?? []).filter((it: any) => it.eligible).length
                      ) > 0 ? (
                        <div className="rounded-[12px] border border-[#CBE7BA] bg-[#EAF6E5]/60 p-3 space-y-2.5">
                          <label className="flex items-start gap-2 text-xs font-semibold text-[#174B3D] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={reconConfirmChecked}
                              onChange={(e) => setReconConfirmChecked(e.target.checked)}
                              className="mt-0.5 h-4 w-4 accent-[#174B3D]"
                            />
                            <span>
                              {bi(
                                'Saya telah meninjau hasil dry-run dan menyetujui pencatatan komisi historis yang memenuhi syarat (tanpa komisi ganda).',
                                'I have reviewed the dry-run preview and approve posting eligible historical commissions (no duplicates).'
                              )}
                            </span>
                          </label>
                          <div className="flex flex-wrap gap-2">
                            <input
                              type="text"
                              value={reconAuditReason}
                              onChange={(e) => setReconAuditReason(e.target.value)}
                              placeholder={bi('Alasan audit persetujuan (min. 5 karakter)', 'Audit approval reason (min. 5 chars)')}
                              className="min-h-[44px] flex-1 min-w-[220px] rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 text-xs text-[#171A18]"
                            />
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={
                                busyActionId === 'recon-approve' ||
                                !reconConfirmChecked ||
                                reconAuditReason.trim().length < 5
                              }
                              onClick={() => void handleApproveHistoricalRecon()}
                              className="min-h-[44px]"
                            >
                              {bi('Setujui & Posting Komisi Historis', 'Approve & Post Historical')}
                            </Button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}
          </>
        )}
      </Card>
    </div>
  );
}
