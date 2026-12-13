import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Coins,
  Download,
  FileCheck2,
  Lock,
  Plus,
  RefreshCw,
  Scale,
  ShieldCheck,
  Snowflake,
  Users,
  Wallet,
} from 'lucide-react';
import { Fragment, useCallback, useEffect, useState } from 'react';
import {
  formatFinanceStatusLabel,
  formatTransactionTypeLabel,
  formatWalletLedgerTypeLabel,
  mapCommissionLifecycleStatus,
} from '../../shared/commissionWallet';
import { formatCurrencyAmount, formatPartnerTierLabel } from '../../shared/ecosystem';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface AdminPrompt6FinanceConsoleProps {
  mode: 'commissions' | 'partner_wallet' | 'finance' | 'settlements';
  canCreate: boolean;
  canUpdate: boolean;
  canApprove: boolean;
  canReject: boolean;
  canExport: boolean;
  isSuperAdmin?: boolean;
  onJumpSection?: (sectionId: string) => void;
}

function mapStatusTone(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  switch (status) {
    case 'active':
    case 'credited':
    case 'applied':
    case 'paid':
    case 'PAID':
    case 'Paid':
    case 'RECONCILED':
    case 'matched':
      return 'success';
    case 'requested':
    case 'pending_approval':
    case 'pending_review':
    case 'Pending':
    case 'PENDING_APPROVAL':
    case 'PROCESSING':
    case 'disabled_pending_approval':
      return 'warning';
    case 'rejected':
    case 'cancelled':
    case 'reversed':
    case 'Reversed':
    case 'Cancelled':
    case 'FAILED':
    case 'CANCELLED':
    case 'frozen':
    case 'mismatch_detected':
      return 'error';
    case 'approved':
    case 'Approved':
    case 'APPROVED':
      return 'info';
    default:
      return 'neutral';
  }
}

const TIER_COLORS = ['#28643B', '#A8D92F', '#2D5AB8', '#D9822B', '#5A695E'];

export function AdminPrompt6FinanceConsole({
  mode,
  canCreate,
  canUpdate,
  canApprove,
  canReject,
  canExport,
  isSuperAdmin = false,
  onJumpSection,
}: AdminPrompt6FinanceConsoleProps) {
  const { language, bi } = useLocalizedCopy();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [overview, setOverview] = useState<any>(null);
  const [prepFinance, setPrepFinance] = useState<any>(null);
  const [policies, setPolicies] = useState<any[]>([]);
  const [commissions, setCommissions] = useState<any[]>([]);
  const [referrals, setReferrals] = useState<any[]>([]);
  const [walletsData, setWalletsData] = useState<any>(null);
  const [settlementsData, setSettlementsData] = useState<any>(null);
  const [reconciliations, setReconciliations] = useState<any[]>([]);
  const [finAuditLogs, setFinAuditLogs] = useState<any[]>([]);
  const [affPolicyConfig, setAffPolicyConfig] = useState<{
    defaultRateBps: number;
    defaultRatePercent: number;
    productStats?: { totalActive: number; eligible: number; ineligible: number; notConfigured: number };
  } | null>(null);
  const [affRatePctInput, setAffRatePctInput] = useState('5');
  const [savingAffRate, setSavingAffRate] = useState(false);
  const [attrSettings, setAttrSettings] = useState<{
    model: 'last_click' | 'first_click';
    cookieTtlDays: number;
    repeatPurchaseRule: 'use_active_referral' | 'link_only';
    expiredReferralHandling: 'ignore' | 'allow_direct';
    autoApproveOnDelivery: boolean;
  }>({
    model: 'last_click',
    cookieTtlDays: 30,
    repeatPurchaseRule: 'use_active_referral',
    expiredReferralHandling: 'ignore',
    autoApproveOnDelivery: true,
  });
  const [savingAttrSettings, setSavingAttrSettings] = useState(false);
  const [affiliatePayouts, setAffiliatePayouts] = useState<any[]>([]);
  const [payingPayoutId, setPayingPayoutId] = useState<string | null>(null);
  const [payingPayoutRef, setPayingPayoutRef] = useState('');

  // Sub-tabs & drawers
  const [commTab, setCommTab] = useState<'queue' | 'policies' | 'referrals' | 'payouts' | 'reconciliation'>('queue');
  const [histPreviewLoading, setHistPreviewLoading] = useState(false);
  const [histPreview, setHistPreview] = useState<{
    dryRun: boolean;
    canApprovePosting: boolean;
    items: any[];
    skippedAttributedOrders: any[];
    summary: {
      totalPaidOrdersScanned: number;
      eligibleMissingOrdersCount: number;
      skippedAttributedCount: number;
      totalNetEligibleBaseAmount: number;
      totalExpectedCommissionAmount: number;
      totalAlreadyRecordedAmount: number;
      totalDeltaCommissionAmount: number;
      byTargetStatus: { credited: number; pending_review: number };
    };
  } | null>(null);
  const [histSelectedOrderIds, setHistSelectedOrderIds] = useState<string[]>([]);
  const [histConfirmChecked, setHistConfirmChecked] = useState(false);
  const [histAuditReason, setHistAuditReason] = useState('');
  const [histApproving, setHistApproving] = useState(false);
  const [commFilter, setCommFilter] = useState('all');
  const [commCustomerFilter, setCommCustomerFilter] = useState<'all' | 'guest' | 'member'>('all');
  const [commResellerFilter, setCommResellerFilter] = useState('all');
  const [commDateFrom, setCommDateFrom] = useState('');
  const [commDateTo, setCommDateTo] = useState('');
  const [commSearch, setCommSearch] = useState('');
  const [adjustTargetId, setAdjustTargetId] = useState<string | null>(null);
  const [adjustNewCommAmount, setAdjustNewCommAmount] = useState('');
  const [adjustNewBaseAmount, setAdjustNewBaseAmount] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [selectedWalletId, setSelectedWalletId] = useState<string | null>(null);
  const [walletLedger, setWalletLedger] = useState<any[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  // Forms
  const [showPolicyForm, setShowPolicyForm] = useState(false);
  const [polCode, setPolCode] = useState('');
  const [polName, setPolName] = useState('');
  const [polDesc, setPolDesc] = useState('');
  const [polTier, setPolTier] = useState('all');
  const [polTxType, setPolTxType] = useState('all_verified_sales');
  const [polBasis, setPolBasis] = useState('subtotal_excluding_shipping');
  const [polType, setPolType] = useState('percentage');
  const [polRateBps, setPolRateBps] = useState('500');
  const [polFixedAmt, setPolFixedAmt] = useState('');
  const [polMinOrder, setPolMinOrder] = useState('0');
  const [polMaxCap, setPolMaxCap] = useState('');
  const [polSubmitNow, setPolSubmitNow] = useState(true);

  const [adjWalletId, setAdjWalletId] = useState('');
  const [adjType, setAdjType] = useState<'credit' | 'debit'>('credit');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [adjRef, setAdjRef] = useState('');

  const [stlWalletId, setStlWalletId] = useState('');
  const [stlAmount, setStlAmount] = useState('');
  const [stlChannel, setStlChannel] = useState('Transfer Bank Manual (Persiapan)');
  const [stlNotes, setStlNotes] = useState('');
  const [stlSubmitNow, setStlSubmitNow] = useState(true);

  const [paidBatchId, setPaidBatchId] = useState<string | null>(null);
  const [paidExternalRef, setPaidExternalRef] = useState('');
  const [decisionBusyId, setDecisionBusyId] = useState<string | null>(null);
  const [reverseTargetId, setReverseTargetId] = useState<string | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const [evalOrderId, setEvalOrderId] = useState('');
  const [reportType, setReportType] = useState<
    | 'commission_by_partner'
    | 'wallet_balances'
    | 'settlements'
    | 'hub_centric_ledger'
    | 'hub_margin_summary'
  >('commission_by_partner');
  const [reportPreview, setReportPreview] = useState<{ headers: string[]; rows: any[] } | null>(null);
  const [hubCentricOverview, setHubCentricOverview] = useState<any>(null);
  const [budgetCapInput, setBudgetCapInput] = useState('');
  const [reservationTtlInput, setReservationTtlInput] = useState('1440');
  const [savingBudgetConfig, setSavingBudgetConfig] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const ovRes = await apiFetch('/api/enterprise/finance/overview', { credentials: 'same-origin' });
      const ovJson = await ovRes.json();
      if (!ovRes.ok) {
        setError(ovJson.message ?? bi('Gagal memuat modul keuangan.', 'Unable to load financial workspace.'));
        return;
      }
      setOverview(ovJson);

      if (mode === 'commissions') {
        const [pRes, cRes, rRes, cfgRes, payRes, attrRes] = await Promise.all([
          apiFetch('/api/enterprise/finance/policies', { credentials: 'same-origin' }),
          apiFetch('/api/enterprise/finance/commissions', { credentials: 'same-origin' }),
          apiFetch('/api/enterprise/finance/referrals', { credentials: 'same-origin' }),
          apiFetch('/api/enterprise/finance/affiliate-policy-config', { credentials: 'same-origin' }),
          apiFetch('/api/enterprise/finance/affiliate-payouts', { credentials: 'same-origin' }),
          apiFetch('/api/enterprise/finance/attribution-settings', { credentials: 'same-origin' }),
        ]);
        const [pJson, cJson, rJson, cfgJson, payJson, attrJson] = await Promise.all([
          pRes.json(),
          cRes.json(),
          rRes.json(),
          cfgRes.ok ? cfgRes.json() : Promise.resolve(null),
          payRes.ok ? payRes.json() : Promise.resolve(null),
          attrRes.ok ? attrRes.json() : Promise.resolve(null),
        ]);
        setPolicies(Array.isArray(pJson.items) ? pJson.items : []);
        setCommissions(Array.isArray(cJson.items) ? cJson.items : []);
        setReferrals(Array.isArray(rJson.items) ? rJson.items : []);
        if (cfgJson?.ok) {
          setAffPolicyConfig(cfgJson);
          setAffRatePctInput(String(cfgJson.defaultRatePercent ?? 5));
        }
        if (payJson?.items) {
          setAffiliatePayouts(Array.isArray(payJson.items) ? payJson.items : []);
        }
        if (attrJson?.ok && attrJson.settings) {
          setAttrSettings(attrJson.settings);
        }
      } else if (mode === 'partner_wallet') {
        const wRes = await apiFetch('/api/enterprise/finance/wallets', { credentials: 'same-origin' });
        const wJson = await wRes.json();
        setWalletsData(wJson);
        const firstWallet = wJson?.wallets?.[0]?.id;
        if (firstWallet && !adjWalletId) setAdjWalletId(firstWallet);
      } else if (mode === 'settlements') {
        const [sRes, wRes, recRes, payRes] = await Promise.all([
          apiFetch('/api/enterprise/finance/settlements', { credentials: 'same-origin' }),
          apiFetch('/api/enterprise/finance/wallets', { credentials: 'same-origin' }),
          apiFetch('/api/enterprise/finance/reconciliations', { credentials: 'same-origin' }),
          apiFetch('/api/enterprise/finance/affiliate-payouts', { credentials: 'same-origin' }),
        ]);
        const [sJson, wJson, recJson, payJson] = await Promise.all([
          sRes.json(),
          wRes.json(),
          recRes.json(),
          payRes.ok ? payRes.json() : Promise.resolve(null),
        ]);
        setSettlementsData(sJson);
        setWalletsData(wJson);
        setReconciliations(Array.isArray(recJson.items) ? recJson.items : []);
        if (payJson?.items) {
          setAffiliatePayouts(Array.isArray(payJson.items) ? payJson.items : []);
        }
        const nonHubWallets = (wJson?.wallets ?? []).filter(
          (w: any) => w.partner?.partnerTier !== 'dgoinks_hub'
        );
        const firstWallet = nonHubWallets[0]?.id ?? '';
        if (firstWallet && !stlWalletId) setStlWalletId(firstWallet);
      } else {
        const [prepRes, audRes, repRes, hubFinRes] = await Promise.all([
          apiFetch('/api/enterprise/preparation/finance', { credentials: 'same-origin' }),
          apiFetch('/api/enterprise/finance/audit-logs', { credentials: 'same-origin' }),
          apiFetch(`/api/enterprise/finance/reports?type=${reportType}`, { credentials: 'same-origin' }),
          apiFetch('/api/enterprise/finance/hub-centric-overview', { credentials: 'same-origin' }),
        ]);
        const [prepJson, audJson, repJson, hubFinJson] = await Promise.all([
          prepRes.json(),
          audRes.json(),
          repRes.json(),
          hubFinRes.ok ? hubFinRes.json() : Promise.resolve(null),
        ]);
        setPrepFinance(prepJson);
        setFinAuditLogs(Array.isArray(audJson.items) ? audJson.items : []);
        if (repRes.ok) {
          setReportPreview({ headers: repJson.headers ?? [], rows: repJson.rows ?? [] });
        }
        if (hubFinJson?.ok) {
          setHubCentricOverview(hubFinJson);
          setBudgetCapInput(
            hubFinJson.metrics?.affiliateBudgetCapIdr != null
              ? String(hubFinJson.metrics.affiliateBudgetCapIdr)
              : ''
          );
          setReservationTtlInput(String(hubFinJson.reservationTtlMinutes ?? 1440));
        }
      }
    } catch {
      setError(bi('Terjadi gangguan koneksi ke server keuangan.', 'Unable to reach enterprise finance API.'));
    } finally {
      setLoading(false);
    }
  }, [mode, reportType]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const loadLedger = async (walletId: string) => {
    setSelectedWalletId(walletId);
    setLedgerLoading(true);
    try {
      const res = await apiFetch(`/api/enterprise/finance/wallets/${encodeURIComponent(walletId)}/ledger`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      setWalletLedger(Array.isArray(json.items) ? json.items : []);
    } finally {
      setLedgerLoading(false);
    }
  };

  const handleCreatePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setDecisionBusyId('create-policy');
    try {
      const res = await apiFetch('/api/enterprise/finance/policies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          code: polCode,
          name: polName,
          description: polDesc,
          applicablePartnerTier: polTier,
          applicableTransactionType: polTxType,
          calculationBasis: polBasis,
          commissionType: polType,
          commissionRateBps: polType === 'percentage' ? Number(polRateBps) : null,
          fixedAmount: polType === 'fixed_amount' ? Number(polFixedAmt) : null,
          minOrderAmount: Number(polMinOrder || 0),
          maxLimitAmount: polMaxCap ? Number(polMaxCap) : null,
          submitForApproval: polSubmitNow,
          mlmProhibited: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ type: 'error', text: json.message ?? 'Gagal menyimpan kebijakan.' });
        return;
      }
      setBanner({ type: 'success', text: json.message });
      setShowPolicyForm(false);
      setPolCode('');
      setPolName('');
      setPolDesc('');
      await loadAll();
    } finally {
      setDecisionBusyId(null);
    }
  };

  const handlePolicyApprove = async (id: string) => {
    setBanner(null);
    setDecisionBusyId(id);
    try {
      const res = await apiFetch(`/api/enterprise/finance/policies/${encodeURIComponent(id)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({}),
      });
      const json = await res.json();
      setBanner({ type: res.ok ? 'success' : 'error', text: json.message });
      if (res.ok) await loadAll();
    } finally {
      setDecisionBusyId(null);
    }
  };

  const handlePolicyDeactivate = async (id: string) => {
    setBanner(null);
    setDecisionBusyId(id);
    try {
      const res = await apiFetch(`/api/enterprise/finance/policies/${encodeURIComponent(id)}/deactivate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ status: 'inactive' }),
      });
      const json = await res.json();
      setBanner({ type: res.ok ? 'success' : 'error', text: json.message });
      if (res.ok) await loadAll();
    } finally {
      setDecisionBusyId(null);
    }
  };

  const handleCommissionDecision = async (id: string, action: 'approve' | 'reject' | 'reverse', notes?: string) => {
    setBanner(null);
    setDecisionBusyId(id);
    try {
      const res = await apiFetch(`/api/enterprise/finance/commissions/${encodeURIComponent(id)}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ action, notes }),
      });
      const json = await res.json();
      setBanner({ type: res.ok ? 'success' : 'error', text: json.message });
      if (res.ok) {
        setReverseTargetId(null);
        setReverseReason('');
        await loadAll();
      }
    } finally {
      setDecisionBusyId(null);
    }
  };

  const handleEvaluateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evalOrderId.trim()) return;
    setBanner(null);
    setDecisionBusyId('eval-order');
    try {
      const res = await apiFetch(
        `/api/enterprise/finance/commissions/evaluate/${encodeURIComponent(evalOrderId.trim())}`,
        { method: 'POST', credentials: 'same-origin' }
      );
      const json = await res.json();
      setBanner({ type: res.ok ? 'success' : 'error', text: json.message });
      if (res.ok) {
        setEvalOrderId('');
        await loadAll();
      }
    } finally {
      setDecisionBusyId(null);
    }
  };

  const handleSaveDefaultAffiliateRate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setSavingAffRate(true);
    try {
      const pct = Number(affRatePctInput);
      const res = await apiFetch('/api/enterprise/finance/affiliate-policy-config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ defaultRatePercent: pct }),
      });
      const json = await res.json();
      setBanner({ type: res.ok ? 'success' : 'error', text: json.message ?? 'Konfigurasi tarif diperbarui.' });
      if (res.ok) await loadAll();
    } finally {
      setSavingAffRate(false);
    }
  };

  const handleSaveAttributionSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setSavingAttrSettings(true);
    try {
      const res = await apiFetch('/api/enterprise/finance/attribution-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(attrSettings),
      });
      const json = await res.json();
      setBanner({
        type: res.ok ? 'success' : 'error',
        text: json.message ?? bi('Kebijakan atribusi affiliate diperbarui.', 'Attribution settings saved.'),
      });
      if (res.ok && json.settings) {
        setAttrSettings(json.settings);
      }
    } finally {
      setSavingAttrSettings(false);
    }
  };

  const handleManualAdjustCommission = async (commId: string) => {
    setBanner(null);
    setDecisionBusyId(`adjust-${commId}`);
    try {
      const res = await apiFetch(
        `/api/enterprise/finance/commissions/${encodeURIComponent(commId)}/adjust`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            newCommissionAmount: Number(adjustNewCommAmount),
            newEligibleBaseAmount: adjustNewBaseAmount.trim()
              ? Number(adjustNewBaseAmount)
              : undefined,
            reason: adjustReason.trim(),
          }),
        }
      );
      const json = await res.json();
      setBanner({
        type: res.ok ? 'success' : 'error',
        text: json.message ?? bi('Penyesuaian komisi disimpan.', 'Commission adjustment saved.'),
      });
      if (res.ok) {
        setAdjustTargetId(null);
        setAdjustNewCommAmount('');
        setAdjustNewBaseAmount('');
        setAdjustReason('');
        await loadAll();
      }
    } finally {
      setDecisionBusyId(null);
    }
  };

  const handleAffiliatePayoutDecision = async (
    payoutId: string,
    decision: 'approved' | 'paid' | 'rejected',
    paymentReference?: string
  ) => {
    setBanner(null);
    setDecisionBusyId(`payout-${payoutId}`);
    try {
      const res = await apiFetch(`/api/enterprise/finance/affiliate-payouts/${encodeURIComponent(payoutId)}/process`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          decision,
          paymentReference: paymentReference || undefined,
          notes:
            decision === 'rejected'
              ? 'Ditolak oleh Admin Keuangan'
              : decision === 'paid'
                ? `Dibayarkan (Ref: ${paymentReference})`
                : 'Disetujui oleh Admin Keuangan',
        }),
      });
      const json = await res.json();
      setBanner({ type: res.ok ? 'success' : 'error', text: json.message ?? 'Status pencairan diperbarui.' });
      if (res.ok) {
        setPayingPayoutId(null);
        setPayingPayoutRef('');
        await loadAll();
      }
    } finally {
      setDecisionBusyId(null);
    }
  };

  const handleEnsureWallet = async (partnerId: string) => {
    setBanner(null);
    const res = await apiFetch(`/api/enterprise/finance/wallets/ensure/${encodeURIComponent(partnerId)}`, {
      method: 'POST',
      credentials: 'same-origin',
    });
    const json = await res.json();
    setBanner({ type: res.ok ? 'success' : 'error', text: json.message });
    if (res.ok) await loadAll();
  };

  const handleToggleFreezeWallet = async (walletId: string, currentStatus: string) => {
    const nextStatus = currentStatus === 'frozen' ? 'active' : 'frozen';
    const res = await apiFetch(`/api/enterprise/finance/wallets/${encodeURIComponent(walletId)}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ status: nextStatus }),
    });
    const json = await res.json();
    setBanner({ type: res.ok ? 'success' : 'error', text: json.message });
    if (res.ok) await loadAll();
  };

  const handleCreateAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    const res = await apiFetch('/api/enterprise/finance/adjustments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        walletId: adjWalletId,
        adjustmentType: adjType,
        amount: Number(adjAmount),
        reason: adjReason,
        supportingReference: adjRef,
      }),
    });
    const json = await res.json();
    setBanner({ type: res.ok ? 'success' : 'error', text: json.message });
    if (res.ok) {
      setAdjAmount('');
      setAdjReason('');
      setAdjRef('');
      await loadAll();
    }
  };

  const handleAdjustmentDecision = async (id: string, action: 'approve' | 'reject') => {
    setBanner(null);
    const res = await apiFetch(`/api/enterprise/finance/adjustments/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ action }),
    });
    const json = await res.json();
    setBanner({ type: res.ok ? 'success' : 'error', text: json.message });
    if (res.ok) {
      await loadAll();
      if (selectedWalletId) await loadLedger(selectedWalletId);
    }
  };

  const handleCreateSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    const res = await apiFetch('/api/enterprise/finance/settlements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        walletId: stlWalletId,
        totalAmount: Number(stlAmount),
        payoutChannelLabel: stlChannel,
        notes: stlNotes,
        submitImmediately: stlSubmitNow,
      }),
    });
    const json = await res.json();
    setBanner({ type: res.ok ? 'success' : 'error', text: json.message });
    if (res.ok) {
      setStlAmount('');
      setStlNotes('');
      await loadAll();
    }
  };

  const handleSettlementTransition = async (batchId: string, toStatus: string, externalRef?: string) => {
    setBanner(null);
    const res = await apiFetch(`/api/enterprise/finance/settlements/${encodeURIComponent(batchId)}/transition`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ toStatus, externalReference: externalRef }),
    });
    const json = await res.json();
    setBanner({ type: res.ok ? 'success' : 'error', text: json.message });
    if (res.ok) {
      setPaidBatchId(null);
      setPaidExternalRef('');
      await loadAll();
    }
  };

  const handleRunReconciliation = async () => {
    setBanner(null);
    const res = await apiFetch('/api/enterprise/finance/reconciliations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        periodLabel: new Date().toISOString().slice(0, 7),
        notes: 'Rekonsiliasi ledger dompet & komisi oleh Enterprise Admin',
      }),
    });
    const json = await res.json();
    setBanner({ type: res.ok ? 'success' : 'error', text: json.message });
    if (res.ok) await loadAll();
  };

  const handleSaveAffiliateBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);
    setSavingBudgetConfig(true);
    try {
      const res = await apiFetch('/api/enterprise/finance/affiliate-budget', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          affiliateBudgetCapIdr: budgetCapInput.trim() === '' ? null : Number(budgetCapInput),
          orderReservationTtlMinutes: Number(reservationTtlInput),
        }),
      });
      const json = await res.json();
      setBanner({
        type: res.ok ? 'success' : 'error',
        text: json.message ?? bi('Pengaturan anggaran affiliate & TTL reservasi tersimpan.', 'Affiliate budget & reservation TTL saved.'),
      });
      if (res.ok) await loadAll();
    } finally {
      setSavingBudgetConfig(false);
    }
  };

  const handleLoadHistoricalPreview = useCallback(async () => {
    setBanner(null);
    setHistPreviewLoading(true);
    try {
      const res = await apiFetch('/api/enterprise/finance/affiliate-reconciliation/preview', {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setBanner({
          type: 'error',
          text: json.message ?? bi('Gagal menjalankan simulasi dry-run komisi historis.', 'Failed to run historical dry-run preview.'),
        });
        return;
      }
      setHistPreview(json);
      setHistSelectedOrderIds(
        Array.isArray(json.items) ? json.items.map((item: any) => String(item.orderId)) : []
      );
      setHistConfirmChecked(false);
    } finally {
      setHistPreviewLoading(false);
    }
  }, [bi]);

  const handleApproveHistoricalReconciliation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!histPreview) return;
    setBanner(null);
    setHistApproving(true);
    try {
      const res = await apiFetch('/api/enterprise/finance/affiliate-reconciliation/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          confirmApproval: histConfirmChecked,
          auditReason: histAuditReason.trim(),
          orderIds: histSelectedOrderIds,
          approveAllEligible: false,
        }),
      });
      const json = await res.json();
      setBanner({
        type: res.ok && json.ok ? 'success' : 'error',
        text:
          json.message ??
          bi('Proses persetujuan rekonsiliasi historis selesai.', 'Historical reconciliation approval completed.'),
      });
      if (res.ok && json.ok) {
        setHistConfirmChecked(false);
        setHistAuditReason('');
        await Promise.all([loadAll(), handleLoadHistoricalPreview()]);
      }
    } finally {
      setHistApproving(false);
    }
  };

  if (loading) return <LoadingState rows={5} />;
  if (error) return <ErrorState message={error} onRetry={loadAll} />;

  const kpis = overview?.kpis ?? {};
  const monthlySeries: Array<{ month: string; pending: number; credited: number; count: number }> =
    overview?.monthlySeries ?? [];
  const tierBreakdown: Array<{ tier: string; amount: number; count: number }> =
    overview?.tierBreakdown ?? [];

  const maxMonthlyVal = Math.max(
    1,
    ...monthlySeries.map((m) => m.credited + m.pending)
  );
  const totalTierAmount = Math.max(
    1,
    tierBreakdown.reduce((s, t) => s + t.amount, 0)
  );

  return (
    <div className="space-y-6">
      {banner ? (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded-[12px] border px-4 py-3 text-xs sm:text-sm font-medium ${
            banner.type === 'success'
              ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#28643B]'
              : 'border-[#F3B9B9] bg-[#FDECEC] text-[#9F1F1F]'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="font-bold cursor-pointer">
            ×
          </button>
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* MODE 1: MANAJEMEN KOMISI                                              */}
      {/* ===================================================================== */}
      {mode === 'commissions' ? (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#17211B]">
                {bi('Manajemen Komisi & Kebijakan Mitra', 'Commission Management & Policies')}
              </h2>
              <p className="mt-0.5 text-sm text-[#5A695E]">
                {bi(
                  'Perhitungan komisi hanya aktif bila kebijakan resmi telah disetujui manajemen. Skema MLM & perekrutan berjenjang dilarang.',
                  'Commissions compute only under approved corporate policies. MLM trees & recruitment rewards are strictly prohibited.'
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone="neutral" label={bi('Non-MLM · Referral Langsung', 'Non-MLM · Direct Only')} />
              {canCreate ? (
                <Button variant="primary" size="sm" onClick={() => { setShowPolicyForm((v) => !v); setCommTab('policies'); }}>
                  <Plus className="h-4 w-4" />
                  <span>{bi('Buat Kebijakan', 'New Policy')}</span>
                </Button>
              ) : null}
            </div>
          </div>

          {/* 4 Pastel KPI Cards matching reference */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card padding="md" className="border-[#B9DBA0] bg-[#DDF2C5]/55">
              <div className="flex items-center justify-between text-xs font-semibold text-[#28643B]">
                <span>{bi('Kebijakan Aktif', 'Active Policies')}</span>
                <FileCheck2 className="h-4 w-4" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#28643B]">
                {kpis.activePoliciesCount ?? 0} / {kpis.totalPoliciesCount ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-[#355E51]">
                {kpis.activePoliciesCount > 0
                  ? bi('Kebijakan terotorisasi aktif', 'Authorized policies active')
                  : bi('Semua perhitungan aman nonaktif', 'Zero active policies (safe idle)')}
              </p>
            </Card>

            <Card padding="md" className="border-[#F4DF9B] bg-[#FEF7E0]/65">
              <div className="flex items-center justify-between text-xs font-semibold text-[#8F5810]">
                <span>{bi('Menunggu Tinjauan', 'Pending Review')}</span>
                <Coins className="h-4 w-4" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#8F5810]">
                {formatCurrencyAmount(kpis.totalCommissionPendingAmount ?? 0, 'IDR')}
              </p>
              <p className="mt-1 text-[11px] text-[#78531E]">
                {kpis.pendingReviewCount ?? 0} {bi('catatan komisi menunggu persetujuan', 'records awaiting decision')}
              </p>
            </Card>

            <Card padding="md" className="border-[#D0E0F7] bg-[#EEF4FC]/65">
              <div className="flex items-center justify-between text-xs font-semibold text-[#1E448A]">
                <span>{bi('Total Komisi Dikreditkan', 'Total Credited')}</span>
                <CheckCircle2 className="h-4 w-4" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#1E448A]">
                {formatCurrencyAmount(kpis.totalCommissionCreditedAmount ?? 0, 'IDR')}
              </p>
              <p className="mt-1 text-[11px] text-[#2D4D8A]">
                {kpis.totalCommissionsCount ?? 0} {bi('total kalkulasi tercatat', 'total calculations logged')}
              </p>
            </Card>

            <Card padding="md" className="border-[#E2D9F7] bg-[#F3EEFC]/65">
              <div className="flex items-center justify-between text-xs font-semibold text-[#4D2E87]">
                <span>{bi('Referral Langsung', 'Direct Referrals')}</span>
                <Users className="h-4 w-4" />
              </div>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#4D2E87]">
                {kpis.directReferralsCount ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-[#5B4485]">
                {kpis.approvedPartnersCount ?? 0} {bi('mitra terverifikasi aktif', 'verified active partners')}
              </p>
            </Card>
          </div>

          {/* Analytics Row matching Screenshot Reference */}
          <div className="grid gap-5 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#17211B]">
                    {bi('Komisi Terverifikasi per Bulan', 'Verified Commissions by Month')}
                  </h3>
                  <p className="text-xs text-[#5A695E]">
                    {bi('Hijau tua: Dikreditkan · Hijau muda: Menunggu Review', 'Forest: Credited · Lime: Pending Review')}
                  </p>
                </div>
              </div>
              {monthlySeries.length === 0 ? (
                <div className="mt-6 flex h-44 items-center justify-center rounded-[12px] border border-dashed border-[#DCE8D0] bg-[#FAFFF4] text-xs text-[#5A695E]">
                  {bi('Belum ada catatan komisi bulanan yang terhitung.', 'No monthly commission entries recorded yet.')}
                </div>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <svg viewBox="0 0 460 175" className="w-full min-w-[340px] h-44" role="img" aria-label={bi('Grafik komisi bulanan', 'Monthly commissions chart')}>
                    <line x1="30" y1="145" x2="445" y2="145" stroke="#DCE8D0" strokeWidth="1" />
                    {monthlySeries.slice(-6).map((m, idx) => {
                      const x = 48 + idx * 66;
                      const credH = Math.round((m.credited / maxMonthlyVal) * 115);
                      const pendH = Math.round((m.pending / maxMonthlyVal) * 115);
                      return (
                        <g key={m.month}>
                          <rect x={x} y={145 - credH - pendH} width="28" height={pendH} rx="4" fill="#A8D92F" />
                          <rect x={x} y={145 - credH} width="28" height={credH} rx="4" fill="#28643B" />
                          <text x={x + 14} y="162" textAnchor="middle" fontSize="10" fill="#5A695E">
                            {m.month}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              )}
            </Card>

            <Card className="lg:col-span-5">
              <h3 className="font-display text-sm font-bold text-[#17211B]">
                {bi('Distribusi per Kategori Mitra', 'Distribution by Partner Tier')}
              </h3>
              {tierBreakdown.length === 0 ? (
                <div className="mt-6 flex h-44 items-center justify-center rounded-[12px] border border-dashed border-[#DCE8D0] bg-[#FAFFF4] text-xs text-[#5A695E]">
                  {bi('Belum ada distribusi komisi antar kategori mitra.', 'No partner tier commission distribution yet.')}
                </div>
              ) : (
                <div className="mt-4 flex flex-col sm:flex-row items-center gap-5">
                  <svg viewBox="0 0 120 120" className="h-32 w-32 shrink-0" role="img" aria-label={bi('Distribusi kategori mitra', 'Partner tier distribution')}>
                    <circle cx="60" cy="60" r="44" fill="none" stroke="#F0F2F0" strokeWidth="16" />
                    {(() => {
                      let offset = 0;
                      const circ = 2 * Math.PI * 44;
                      return tierBreakdown.map((t, i) => {
                        const seg = (t.amount / totalTierAmount) * circ;
                        const el = (
                          <circle
                            key={t.tier}
                            cx="60"
                            cy="60"
                            r="44"
                            fill="none"
                            stroke={TIER_COLORS[i % TIER_COLORS.length]}
                            strokeWidth="16"
                            strokeDasharray={`${seg} ${circ - seg}`}
                            strokeDashoffset={-offset}
                            transform="rotate(-90 60 60)"
                          />
                        );
                        offset += seg;
                        return el;
                      });
                    })()}
                  </svg>
                  <div className="space-y-2 flex-1 min-w-0">
                    {tierBreakdown.map((t, i) => (
                      <div key={t.tier} className="flex items-center justify-between text-xs gap-2">
                        <span className="flex items-center gap-2 truncate">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: TIER_COLORS[i % TIER_COLORS.length] }}
                          />
                          <span className="truncate text-[#17211B]">{formatPartnerTierLabel(t.tier, language)}</span>
                        </span>
                        <span className="font-semibold tabular-nums text-[#28643B]">
                          {formatCurrencyAmount(t.amount, 'IDR')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </div>

          {/* Official Corporate Default Affiliate Rate Config Card */}
          <Card className="border-[#B9DBA0] bg-[#EAF6E5]/55">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-sm sm:text-base font-bold text-[#17211B]">
                    {bi('Kebijakan Tarif Standar Affiliate Reseller', 'Corporate Default Affiliate Commission Rate')}
                  </h3>
                  <StatusBadge
                    tone="success"
                    label={`${affPolicyConfig?.defaultRatePercent ?? 5}% Net Eligible Sales`}
                  />
                </div>
                <p className="text-xs text-[#355E51]">
                  {bi(
                    'Mengubah tarif default hanya berlaku untuk transaksi komisi baru setelah perubahan. Riwayat commission_records sebelumnya tidak pernah ditimpa.',
                    'Changing default rate only applies to new commission calculations. Historical commission_records remain immutable.'
                  )}
                </p>
                {affPolicyConfig?.productStats ? (
                  <p className="text-[11px] font-medium text-[#28643B] tabular-nums">
                    {bi('Produk Aktif:', 'Active Products:')} {affPolicyConfig.productStats.totalActive} ·{' '}
                    {bi('Eligible:', 'Eligible:')} {affPolicyConfig.productStats.eligible} ·{' '}
                    {bi('Belum Dikonfigurasi:', 'Unconfigured:')} {affPolicyConfig.productStats.notConfigured}
                  </p>
                ) : null}
              </div>

              {canApprove ? (
                <form onSubmit={handleSaveDefaultAffiliateRate} className="flex flex-wrap items-center gap-2 shrink-0">
                  <label htmlFor="admin-aff-default-rate" className="text-xs font-semibold text-[#17211B]">
                    {bi('Tarif (%)', 'Rate (%)')}
                  </label>
                  <input
                    id="admin-aff-default-rate"
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="50"
                    value={affRatePctInput}
                    onChange={(e) => setAffRatePctInput(e.target.value)}
                    className="h-9 w-24 rounded-[10px] border border-[#B9DBA0] bg-[#FFFFFF] px-2.5 text-xs font-bold tabular-nums text-[#17211B]"
                  />
                  <Button type="submit" size="sm" variant="primary" disabled={savingAffRate}>
                    {savingAffRate ? bi('Menyimpan...', 'Saving...') : bi('Simpan Tarif Default', 'Update Default Rate')}
                  </Button>
                </form>
              ) : null}
            </div>
          </Card>

          {/* Affiliate Attribution Policy & Guest Tracking Config */}
          <Card data-testid="admin-attribution-settings-card" className="border-[#DCE8D0] bg-[#FFFFFF]">
            <form onSubmit={handleSaveAttributionSettings} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm sm:text-base font-bold text-[#17211B]">
                    {bi('Kebijakan Atribusi Affiliate (Tamu & Member)', 'Affiliate Attribution Policy (Guest & Member)')}
                  </h3>
                  <p className="text-xs text-[#5A695E]">
                    {bi(
                      'Atur model atribusi klik, masa berlaku cookie tracking bertanda tangan, serta persetujuan otomatis saat pesanan diterima.',
                      'Configure click attribution priority, signed tracking cookie TTL, and auto-approval on delivery.'
                    )}
                  </p>
                </div>
                {canApprove ? (
                  <Button type="submit" size="sm" variant="primary" disabled={savingAttrSettings}>
                    {savingAttrSettings
                      ? bi('Menyimpan...', 'Saving...')
                      : bi('Simpan Aturan Atribusi', 'Save Attribution Policy')}
                  </Button>
                ) : null}
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 text-xs">
                <div>
                  <label htmlFor="attr-model" className="block font-semibold text-[#17211B]">
                    {bi('Model Atribusi', 'Attribution Model')}
                  </label>
                  <select
                    id="attr-model"
                    disabled={!canApprove}
                    value={attrSettings.model}
                    onChange={(e) =>
                      setAttrSettings((s) => ({
                        ...s,
                        model: e.target.value === 'first_click' ? 'first_click' : 'last_click',
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                  >
                    <option value="last_click">{bi('Last-Click (Klik Terakhir)', 'Last-Click')}</option>
                    <option value="first_click">{bi('First-Click (Klik Pertama)', 'First-Click')}</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="attr-ttl" className="block font-semibold text-[#17211B]">
                    {bi('Masa Cookie (Hari)', 'Cookie TTL (Days)')}
                  </label>
                  <input
                    id="attr-ttl"
                    type="number"
                    min={1}
                    max={365}
                    disabled={!canApprove}
                    value={attrSettings.cookieTtlDays}
                    onChange={(e) =>
                      setAttrSettings((s) => ({
                        ...s,
                        cookieTtlDays: Math.max(1, Math.min(365, Number(e.target.value) || 30)),
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs tabular-nums"
                  />
                </div>

                <div>
                  <label htmlFor="attr-repeat" className="block font-semibold text-[#17211B]">
                    {bi('Order Berulang Member', 'Repeat Purchase Rule')}
                  </label>
                  <select
                    id="attr-repeat"
                    disabled={!canApprove}
                    value={attrSettings.repeatPurchaseRule}
                    onChange={(e) =>
                      setAttrSettings((s) => ({
                        ...s,
                        repeatPurchaseRule:
                          e.target.value === 'link_only' ? 'link_only' : 'use_active_referral',
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                  >
                    <option value="use_active_referral">
                      {bi('Ikuti Referral Aktif / Link', 'Active Referral or Link')}
                    </option>
                    <option value="link_only">
                      {bi('Wajib Melalui Link Affiliate', 'Affiliate Link Click Only')}
                    </option>
                  </select>
                </div>

                <div>
                  <label htmlFor="attr-expired" className="block font-semibold text-[#17211B]">
                    {bi('Saat Cookie Kedaluwarsa', 'Expired Cookie Handling')}
                  </label>
                  <select
                    id="attr-expired"
                    disabled={!canApprove}
                    value={attrSettings.expiredReferralHandling}
                    onChange={(e) =>
                      setAttrSettings((s) => ({
                        ...s,
                        expiredReferralHandling:
                          e.target.value === 'allow_direct' ? 'allow_direct' : 'ignore',
                      }))
                    }
                    className="mt-1 h-9 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                  >
                    <option value="ignore">{bi('Abaikan (Order Direct)', 'Ignore (Direct Order)')}</option>
                    <option value="allow_direct">{bi('Izinkan Kode Manual', 'Allow Explicit Code')}</option>
                  </select>
                </div>

                <div className="flex items-end pb-1">
                  <label className="flex items-center gap-2 font-semibold text-[#17211B] cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canApprove}
                      checked={attrSettings.autoApproveOnDelivery}
                      onChange={(e) =>
                        setAttrSettings((s) => ({ ...s, autoApproveOnDelivery: e.target.checked }))
                      }
                      className="h-4 w-4 accent-[#28643B]"
                    />
                    <span>{bi('Auto-Approve saat Delivered', 'Auto-Approve on Delivery')}</span>
                  </label>
                </div>
              </div>
            </form>
          </Card>

          {/* Sub-tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE8D0] pb-3">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'queue', label: bi(`Antrean Komisi (${commissions.length})`, `Commission Queue (${commissions.length})`) },
                  { id: 'payouts', label: bi(`Pencairan Affiliate (${affiliatePayouts.length})`, `Affiliate Payouts (${affiliatePayouts.length})`) },
                  { id: 'reconciliation', label: bi('Audit & Rekonsiliasi Historis', 'Historical Audit (Dry-Run)') },
                  { id: 'policies', label: bi(`Kebijakan Komisi (${policies.length})`, `Commission Policies (${policies.length})`) },
                  { id: 'referrals', label: bi(`Referral Langsung (${referrals.length})`, `Direct Referrals (${referrals.length})`) },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`comm-tab-${tab.id}`}
                  onClick={() => {
                    setCommTab(tab.id);
                    if (tab.id === 'reconciliation' && !histPreview && !histPreviewLoading) {
                      void handleLoadHistoricalPreview();
                    }
                  }}
                  className={`rounded-[10px] px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    commTab === tab.id
                      ? 'bg-[#28643B] text-[#FFFFFF]'
                      : 'bg-[#FFFFFF] border border-[#DCE8D0] text-[#5A695E] hover:text-[#17211B]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {commTab === 'queue' && canCreate ? (
              <form onSubmit={handleEvaluateOrder} className="flex items-center gap-2">
                <input
                  type="text"
                  value={evalOrderId}
                  onChange={(e) => setEvalOrderId(e.target.value)}
                  placeholder={bi('ID Order terverifikasi...', 'Verified Order ID...')}
                  className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-xs text-[#17211B]"
                />
                <Button type="submit" size="sm" variant="outline" disabled={decisionBusyId === 'eval-order'}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{bi('Evaluasi Pesanan', 'Evaluate Order')}</span>
                </Button>
              </form>
            ) : null}
          </div>

          {/* Create Policy Form */}
          {showPolicyForm && commTab === 'policies' && canCreate ? (
            <Card className="border-[#B9DBA0]">
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Tambah Kebijakan Komisi Baru (Tanpa MLM)', 'Create Commission Policy (Zero MLM)')}
              </h3>
              <form onSubmit={handleCreatePolicy} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="block text-xs font-semibold text-[#17211B]">{bi('Kode Kebijakan', 'Policy Code')}</label>
                  <input
                    required
                    value={polCode}
                    onChange={(e) => setPolCode(e.target.value.toUpperCase())}
                    placeholder="RESELLER_DIRECT_5PCT"
                    className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#17211B]">{bi('Nama Kebijakan', 'Policy Name')}</label>
                  <input
                    required
                    value={polName}
                    onChange={(e) => setPolName(e.target.value)}
                    placeholder="Komisi Penjualan Langsung Reseller"
                    className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#17211B]">{bi('Kategori Mitra', 'Partner Tier')}</label>
                  <select
                    value={polTier}
                    onChange={(e) => setPolTier(e.target.value)}
                    className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs"
                  >
                    <option value="all">{bi('Semua Mitra Terverifikasi', 'All Approved Partners')}</option>
                    <option value="reseller">{formatPartnerTierLabel('reseller', language)}</option>
                    <option value="dgoinks_hub">{formatPartnerTierLabel('dgoinks_hub', language)}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#17211B]">{bi('Jenis Transaksi', 'Transaction Scope')}</label>
                  <select
                    value={polTxType}
                    onChange={(e) => setPolTxType(e.target.value)}
                    className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs"
                  >
                    <option value="all_verified_sales">{bi('Semua Transaksi Terhubung', 'All Eligible Linked Sales')}</option>
                    <option value="direct_referral_sale">{bi('Penjualan Pelanggan Referral Langsung', 'Direct Referral Customer Sale')}</option>
                    <option value="partner_fulfillment">{bi('Order Dipenuhi Hub/Mitra', 'Partner Fulfillment Order')}</option>
                    <option value="partner_order">{bi('Pembelian Langsung Mitra', 'Partner Direct Order')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#17211B]">{bi('Dasar Perhitungan', 'Calculation Basis')}</label>
                  <select
                    value={polBasis}
                    onChange={(e) => setPolBasis(e.target.value)}
                    className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs"
                  >
                    <option value="subtotal_excluding_shipping">{bi('Subtotal Produk (Tanpa Ongkir)', 'Subtotal Excl. Shipping')}</option>
                    <option value="order_total">{bi('Total Pesanan Dibayar', 'Paid Order Total')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#17211B]">{bi('Tipe Komisi', 'Commission Type')}</label>
                  <select
                    value={polType}
                    onChange={(e) => setPolType(e.target.value)}
                    className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs"
                  >
                    <option value="percentage">{bi('Persentase (Basis Points, 100 = 1%)', 'Percentage (bps, 100 = 1%)')}</option>
                    <option value="fixed_amount">{bi('Nominal Tetap (IDR)', 'Fixed Amount (IDR)')}</option>
                  </select>
                </div>
                {polType === 'percentage' ? (
                  <div>
                    <label className="block text-xs font-semibold text-[#17211B]">
                      {bi('Tarif Basis Points (mis. 500 = 5%)', 'Rate bps (e.g. 500 = 5%)')}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={5000}
                      required
                      value={polRateBps}
                      onChange={(e) => setPolRateBps(e.target.value)}
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-xs tabular-nums"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-[#17211B]">{bi('Nominal Tetap (IDR)', 'Fixed Amount (IDR)')}</label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={polFixedAmt}
                      onChange={(e) => setPolFixedAmt(e.target.value)}
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-xs tabular-nums"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-[#17211B]">{bi('Min. Nilai Order (IDR)', 'Min. Order Amount')}</label>
                  <input
                    type="number"
                    min={0}
                    value={polMinOrder}
                    onChange={(e) => setPolMinOrder(e.target.value)}
                    className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-xs tabular-nums"
                  />
                </div>
                    <div>
                  <label className="block text-xs font-semibold text-[#17211B]">{bi('Batas Maksimum (Opsional)', 'Max Cap (Optional)')}</label>
                  <input
                    type="number"
                    min={1}
                    value={polMaxCap}
                    onChange={(e) => setPolMaxCap(e.target.value)}
                    placeholder={bi('Kosong = tanpa batas', 'Leave blank for no cap')}
                    className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-xs tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="block text-xs font-semibold text-[#17211B]">{bi('Deskripsi & Aturan Kebijakan', 'Policy Description')}</label>
                  <input
                    required
                    value={polDesc}
                    onChange={(e) => setPolDesc(e.target.value)}
                    placeholder={bi('Deskripsi resmi kebijakan komisi transaksi langsung terverifikasi...', 'Official policy description for direct verified transactions...')}
                    className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-xs"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-2">
                  <label className="flex items-center gap-2 text-xs text-[#17211B]">
                    <input
                      type="checkbox"
                      checked={polSubmitNow}
                      onChange={(e) => setPolSubmitNow(e.target.checked)}
                    />
                    <span>{bi('Langsung ajukan untuk persetujuan Admin lain (Pending Approval)', 'Submit for second-admin approval')}</span>
                  </label>
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setShowPolicyForm(false)}>
                      {bi('Batal', 'Cancel')}
                    </Button>
                    <Button type="submit" variant="primary" size="sm" disabled={decisionBusyId === 'create-policy'}>
                      {bi('Simpan Kebijakan', 'Save Policy')}
                    </Button>
                  </div>
                </div>
              </form>
            </Card>
          ) : null}

          {/* Commission Queue */}
          {commTab === 'queue' ? (
            <Card>
              <div className="flex flex-col gap-3">
                <h3 className="font-display text-base font-bold text-[#17211B]">
                  {bi('Daftar Pemeriksaan & Persetujuan Komisi', 'Commission Calculation & Approval Queue')}
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={commSearch}
                    onChange={(e) => setCommSearch(e.target.value)}
                    placeholder={bi('Cari no. komisi, order, kode aff...', 'Search commission, order, ref...')}
                    className="h-9 min-w-[220px] flex-1 sm:flex-initial rounded-[10px] border border-[#DCE8D0] px-3 text-xs"
                  />
                  <select
                    aria-label={bi('Filter status komisi', 'Filter commission status')}
                    value={commFilter}
                    onChange={(e) => setCommFilter(e.target.value)}
                    className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-xs"
                  >
                    <option value="all">{bi('Semua Status', 'All Statuses')}</option>
                    <option value="Pending">Pending</option>
                    <option value="Approved">Approved</option>
                    <option value="Paid">Paid</option>
                    <option value="Reversed">Reversed</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                  <select
                    aria-label={bi('Filter tipe pelanggan', 'Filter customer type')}
                    value={commCustomerFilter}
                    onChange={(e) =>
                      setCommCustomerFilter(
                        e.target.value === 'guest'
                          ? 'guest'
                          : e.target.value === 'member'
                            ? 'member'
                            : 'all'
                      )
                    }
                    className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-xs"
                  >
                    <option value="all">{bi('Tamu & Member', 'All Customers')}</option>
                    <option value="guest">{bi('Pembeli Tamu (Guest)', 'Guest Only')}</option>
                    <option value="member">{bi('Customer Member', 'Member Only')}</option>
                  </select>
                  <select
                    aria-label={bi('Filter mitra reseller', 'Filter reseller partner')}
                    value={commResellerFilter}
                    onChange={(e) => setCommResellerFilter(e.target.value)}
                    className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-xs"
                  >
                    <option value="all">{bi('Semua Mitra', 'All Partners')}</option>
                    {Array.from(
                      new Map(
                        commissions.map((c) => [
                          c.partnerId,
                          `${c.partnerName ?? c.partnerCode ?? c.partnerId}${c.affiliateCode ? ` (${c.affiliateCode})` : ''}`,
                        ])
                      ).entries()
                    ).map(([pid, label]) => (
                      <option key={pid} value={pid}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    aria-label={bi('Dari tanggal', 'From date')}
                    value={commDateFrom}
                    onChange={(e) => setCommDateFrom(e.target.value)}
                    className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                  />
                  <input
                    type="date"
                    aria-label={bi('Sampai tanggal', 'To date')}
                    value={commDateTo}
                    onChange={(e) => setCommDateTo(e.target.value)}
                    className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                  />
                </div>
              </div>

              {(() => {
                const filtered = commissions.filter((c) => {
                  const canonical = mapCommissionLifecycleStatus(c.status, {
                    isPaidOut: Boolean(c.paidAt),
                  });
                  if (commFilter !== 'all' && canonical !== commFilter && c.status !== commFilter) return false;
                  if (commCustomerFilter !== 'all' && (c.customerType ?? 'member') !== commCustomerFilter) {
                    return false;
                  }
                  if (commResellerFilter !== 'all' && c.partnerId !== commResellerFilter) {
                    return false;
                  }
                  if (commDateFrom && String(c.calculatedAt ?? '').slice(0, 10) < commDateFrom) {
                    return false;
                  }
                  if (commDateTo && String(c.calculatedAt ?? '').slice(0, 10) > commDateTo) {
                    return false;
                  }
                  if (!commSearch.trim()) return true;
                  const q = commSearch.toLowerCase();
                  return `${c.commissionNumber} ${c.sourceOrderNumber} ${c.partnerName ?? ''} ${c.policyCode ?? ''} ${c.affiliateCode ?? ''}`
                    .toLowerCase()
                    .includes(q);
                });
                if (filtered.length === 0) {
                  return (
                    <div className="mt-4">
                      <EmptyState
                        title={bi('Belum Ada Catatan Komisi', 'No Commission Records')}
                        description={bi(
                          'Komisi hanya tercipta bila terdapat kebijakan berstatus AKTIF dan pesanan terverifikasi lunas.',
                          'Commissions calculate only when an active approved policy matches a verified paid order.'
                        )}
                      />
                    </div>
                  );
                }
                return (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                          <th className="py-2 pr-3 font-semibold">{bi('No. Komisi', 'Commission')}</th>
                          <th className="py-2 pr-3 font-semibold">{bi('Mitra & Atribusi', 'Partner & Trace')}</th>
                          <th className="py-2 pr-3 font-semibold">{bi('Order & Tipe', 'Order & Buyer')}</th>
                          <th className="py-2 pr-3 font-semibold">{bi('Kebijakan & Tarif', 'Policy & Rate')}</th>
                          <th className="py-2 pr-3 font-semibold text-right">{bi('Dasar Net Eligible', 'Eligible Base')}</th>
                          <th className="py-2 pr-3 font-semibold text-right">{bi('Komisi', 'Amount')}</th>
                          <th className="py-2 pr-3 font-semibold">{bi('Status', 'Status')}</th>
                          <th className="py-2 font-semibold text-right">{bi('Aksi', 'Action')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0F2F0]">
                        {filtered.map((c) => {
                          const canonical = mapCommissionLifecycleStatus(c.status, {
                            isPaidOut: Boolean(c.paidAt),
                          });
                          const flags: string[] = Array.isArray(c.anomalyFlags) ? c.anomalyFlags : [];
                          return (
                          <Fragment key={c.id}>
                          <tr>
                            <td className="py-2.5 pr-3 font-mono font-semibold text-[#17211B]">{c.commissionNumber}</td>
                            <td className="py-2.5 pr-3">
                              <p className="font-semibold text-[#17211B]">{c.partnerName ?? c.partnerCode}</p>
                              <p className="text-[11px] text-[#5A695E]">
                                {formatPartnerTierLabel(String(c.partnerTier), language)}
                                {c.affiliateCode ? ` · ${c.affiliateCode}` : ''}
                              </p>
                              {c.affiliateAttributionSource || c.clickCreatedAt ? (
                                <p className="text-[10px] text-[#5A695E]">
                                  {c.affiliateAttributionSource || 'click'}
                                  {c.clickCreatedAt ? ` · Klik ${String(c.clickCreatedAt).slice(0, 16).replace('T', ' ')}` : ''}
                                </p>
                              ) : null}
                              {flags.length > 0 ? (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {flags.map((flg) => (
                                    <StatusBadge
                                      key={flg}
                                      tone="warning"
                                      label={
                                        flg === 'no_click_trace'
                                          ? bi('Tanpa Trace Klik', 'No Click Trace')
                                          : flg === 'negative_wallet_balance'
                                            ? bi('Saldo Negatif', 'Neg Wallet')
                                            : bi('Eksklusi Tinggi', 'High Excl.')
                                      }
                                    />
                                  ))}
                                </div>
                              ) : null}
                            </td>
                            <td className="py-2.5 pr-3">
                              <p className="font-mono text-[#28643B]">{c.sourceOrderNumber}</p>
                              <div className="mt-0.5">
                                <StatusBadge
                                  tone={c.customerType === 'guest' ? 'info' : 'neutral'}
                                  label={c.customerType === 'guest' ? bi('Guest', 'Guest') : bi('Member', 'Member')}
                                />
                              </div>
                            </td>
                            <td className="py-2.5 pr-3 text-[11px] text-[#5A695E]">
                              <p className="font-mono font-semibold text-[#17211B]">{c.policyCode}</p>
                              <p className="tabular-nums">
                                {c.rateBpsApplied ? `${(c.rateBpsApplied / 100).toFixed(2).replace(/\.00$/, '')}%` : '5%'}
                                {Number(c.excludedAmount || 0) > 0
                                  ? ` · Excl: ${formatCurrencyAmount(Number(c.excludedAmount), c.currency)}`
                                  : ''}
                              </p>
                            </td>
                            <td className="py-2.5 pr-3 text-right tabular-nums text-[#5A695E]">
                              {formatCurrencyAmount(c.eligibleBaseAmount, c.currency)}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-bold tabular-nums text-[#28643B]">
                              {formatCurrencyAmount(c.commissionAmount, c.currency)}
                            </td>
                            <td className="py-2.5 pr-3">
                              <StatusBadge tone={mapStatusTone(canonical)} label={canonical} />
                            </td>
                            <td className="py-2.5 text-right whitespace-nowrap space-x-1.5">
                              {c.status === 'pending_review' && canApprove ? (
                                <Button
                                  size="sm"
                                  variant="primary"
                                  disabled={decisionBusyId === c.id}
                                  onClick={() => handleCommissionDecision(c.id, 'approve')}
                                >
                                  {bi('Setujui & Kredit', 'Approve')}
                                </Button>
                              ) : null}
                              {(c.status === 'pending_review' || c.status === 'approved') &&
                              !c.paidAt &&
                              canApprove ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={decisionBusyId === `adjust-${c.id}`}
                                  onClick={() => {
                                    if (adjustTargetId === c.id) {
                                      setAdjustTargetId(null);
                                    } else {
                                      setAdjustTargetId(c.id);
                                      setAdjustNewCommAmount(String(c.commissionAmount ?? 0));
                                      setAdjustNewBaseAmount(String(c.eligibleBaseAmount ?? 0));
                                      setAdjustReason('');
                                    }
                                  }}
                                >
                                  {bi('Sesuaikan', 'Adjust')}
                                </Button>
                              ) : null}
                              {c.status === 'pending_review' && canReject ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={decisionBusyId === c.id}
                                  onClick={() => handleCommissionDecision(c.id, 'reject', 'Ditolak setelah peninjauan keuangan')}
                                >
                                  {bi('Tolak', 'Reject')}
                                </Button>
                              ) : null}
                              {c.status === 'credited' && canApprove ? (
                                reverseTargetId === c.id ? (
                                  <span className="inline-flex items-center gap-1">
                                    <input
                                      type="text"
                                      value={reverseReason}
                                      onChange={(e) => setReverseReason(e.target.value)}
                                      placeholder={bi('Alasan pembalikan...', 'Reversal reason...')}
                                      className="h-8 rounded border border-[#DCE8D0] px-2 text-[11px]"
                                    />
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() => handleCommissionDecision(c.id, 'reverse', reverseReason)}
                                    >
                                      {bi('Balikkan', 'Confirm')}
                                    </Button>
                                  </span>
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setReverseTargetId(c.id)}
                                  >
                                    {bi('Reversal', 'Reverse')}
                                  </Button>
                                )
                              ) : null}
                            </td>
                          </tr>
                          {adjustTargetId === c.id ? (
                            <tr className="bg-[#FAFFF4]">
                              <td colSpan={8} className="px-3 py-3">
                                <div className="flex flex-wrap items-end gap-2">
                                  <div>
                                    <label className="block text-[11px] font-semibold text-[#17211B]">
                                      {bi('Dasar Net Eligible Baru (Rp)', 'New Eligible Base (IDR)')}
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      value={adjustNewBaseAmount}
                                      onChange={(e) => setAdjustNewBaseAmount(e.target.value)}
                                      className="mt-1 h-8 w-36 rounded border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs tabular-nums"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-semibold text-[#17211B]">
                                      {bi('Nominal Komisi Baru (Rp)', 'New Commission Amount (IDR)')}
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      value={adjustNewCommAmount}
                                      onChange={(e) => setAdjustNewCommAmount(e.target.value)}
                                      className="mt-1 h-8 w-36 rounded border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs tabular-nums"
                                    />
                                  </div>
                                  <div className="flex-1 min-w-[200px]">
                                    <label className="block text-[11px] font-semibold text-[#17211B]">
                                      {bi('Alasan Penyesuaian Audit', 'Audit Reason')}
                                    </label>
                                    <input
                                      type="text"
                                      value={adjustReason}
                                      onChange={(e) => setAdjustReason(e.target.value)}
                                      placeholder={bi('Minimal 5 karakter...', 'Min 5 characters...')}
                                      className="mt-1 h-8 w-full rounded border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs"
                                    />
                                  </div>
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    disabled={
                                      decisionBusyId === `adjust-${c.id}` ||
                                      adjustReason.trim().length < 5
                                    }
                                    onClick={() => handleManualAdjustCommission(c.id)}
                                  >
                                    {bi('Simpan Penyesuaian', 'Save Adjustment')}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setAdjustTargetId(null)}
                                  >
                                    {bi('Batal', 'Cancel')}
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          ) : null}
                          </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
            </Card>
          ) : null}

          {/* Affiliate Commission Payout Requests Queue */}
          {commTab === 'payouts' ? (
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-bold text-[#17211B]">
                    {bi('Antrean Pencairan Komisi Affiliate', 'Affiliate Commission Payout Queue')}
                  </h3>
                  <p className="text-xs text-[#5A695E]">
                    {bi(
                      'Verifikasi pengajuan pencairan saldo Approved dari Affiliate Reseller dan catat referensi transfer bank.',
                      'Verify Approved commission payout requests from Affiliate Resellers and record bank transfer references.'
                    )}
                  </p>
                </div>
              </div>
              {affiliatePayouts.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    title={bi('Belum Ada Pengajuan Pencairan', 'No Payout Requests Yet')}
                    description={bi(
                      'Permintaan pencairan dari Affiliate Reseller akan muncul di sini untuk disetujui dan dibayarkan.',
                      'Payout requests submitted by Affiliate Resellers appear here for approval and payment.'
                    )}
                  />
                </div>
              ) : (
                <div className="mt-4 space-y-2.5">
                  {affiliatePayouts.map((p: any) => (
                    <div
                      key={p.id}
                      className="flex flex-col gap-3 rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#17211B]">{p.payoutNumber}</span>
                          <StatusBadge tone={mapStatusTone(p.status)} label={String(p.status).toUpperCase()} />
                        </div>
                        <p className="text-xs font-semibold text-[#28643B]">
                          {p.fullName || '-'} ({p.affiliateCode || '-'}) · {p.bankName} {p.bankAccountNumber} ({p.bankAccountHolder})
                        </p>
                        <p className="text-[11px] text-[#5A695E]">
                          {formatCurrencyAmount(p.requestedAmount, p.currency || 'IDR')}
                          {p.paymentReference ? ` · Ref: ${p.paymentReference}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {p.status === 'requested' && canApprove ? (
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={decisionBusyId === `payout-${p.id}`}
                            onClick={() => handleAffiliatePayoutDecision(p.id, 'approved')}
                          >
                            {bi('Setujui', 'Approve')}
                          </Button>
                        ) : null}
                        {(p.status === 'requested' || p.status === 'approved') && canApprove ? (
                          payingPayoutId === p.id ? (
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              <input
                                type="text"
                                value={payingPayoutRef}
                                onChange={(e) => setPayingPayoutRef(e.target.value)}
                                placeholder={bi('Ref Transfer Bank...', 'Bank Transfer Ref...')}
                                className="h-8 rounded border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs"
                              />
                              <Button
                                size="sm"
                                variant="primary"
                                disabled={!payingPayoutRef.trim() || decisionBusyId === `payout-${p.id}`}
                                onClick={() => handleAffiliatePayoutDecision(p.id, 'paid', payingPayoutRef.trim())}
                              >
                                {bi('Konfirmasi Paid', 'Mark Paid')}
                              </Button>
                            </span>
                          ) : (
                            <Button size="sm" variant="primary" onClick={() => setPayingPayoutId(p.id)}>
                              {bi('Tandai Paid', 'Mark Paid')}
                            </Button>
                          )
                        ) : null}
                        {(p.status === 'requested' || p.status === 'approved') && canReject ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={decisionBusyId === `payout-${p.id}`}
                            onClick={() => handleAffiliatePayoutDecision(p.id, 'rejected')}
                          >
                            {bi('Tolak', 'Reject')}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          ) : null}

          {/* Commission Policies List */}
          {commTab === 'policies' ? (
            <Card>
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Daftar Kebijakan Komisi & Riwayat Versi', 'Commission Policies & Version Control')}
              </h3>
              <div className="mt-4 space-y-3">
                {policies.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-col gap-3 rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#28643B]">{p.code}</span>
                        <span className="font-semibold text-sm text-[#17211B]">{p.name}</span>
                        <StatusBadge tone={mapStatusTone(p.policyStatus)} label={formatFinanceStatusLabel(p.policyStatus, language)} />
                        <StatusBadge tone="neutral" label={bi('MLM Dilarang', 'MLM Prohibited')} />
                      </div>
                      <p className="text-xs text-[#5A695E]">{p.description}</p>
                      <p className="text-[11px] text-[#5A695E]">
                        {bi('Kategori:', 'Tier:')} <strong>{formatPartnerTierLabel(p.applicablePartnerTier, language)}</strong> ·{' '}
                        {bi('Transaksi:', 'Tx:')} <strong>{formatTransactionTypeLabel(p.applicableTransactionType, language)}</strong> ·{' '}
                        {bi('Tarif:', 'Rate:')}{' '}
                        <strong>
                          {p.commissionType === 'percentage' && p.commissionRateBps
                            ? `${(p.commissionRateBps / 100).toFixed(2)}%`
                            : p.fixedAmount
                              ? formatCurrencyAmount(p.fixedAmount, 'IDR')
                              : bi('Belum ditetapkan', 'Not set')}
                        </strong>{' '}
                        · v{p.activeVersion ?? 1}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {(p.policyStatus === 'draft' || p.policyStatus === 'pending_approval') && canApprove ? (
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={decisionBusyId === p.id}
                          onClick={() => handlePolicyApprove(p.id)}
                        >
                          {bi('Setujui & Aktifkan', 'Approve & Activate')}
                        </Button>
                      ) : null}
                      {p.policyStatus === 'active' && canUpdate ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={decisionBusyId === p.id}
                          onClick={() => handlePolicyDeactivate(p.id)}
                        >
                          {bi('Nonaktifkan', 'Deactivate')}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          {/* Historical Affiliate Commission Audit & Super Admin Reconciliation */}
          {commTab === 'reconciliation' ? (
            <div className="space-y-4" data-testid="historical-commission-audit-panel">
              <Card className="border-[#B9DBA0] bg-[#FAFFF4]">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-base font-bold text-[#17211B]">
                        {bi(
                          'Audit & Rekonsiliasi Komisi Affiliate Historis (Dry-Run)',
                          'Historical Affiliate Commission Audit & Reconciliation (Dry-Run)'
                        )}
                      </h3>
                      <StatusBadge tone="info" label={bi('Simulasi Read-Only', 'Read-Only Dry-Run')} />
                    </div>
                    <p className="mt-1 text-xs text-[#5A695E]">
                      {bi(
                        'Memindai seluruh pesanan berstatus Paid (Website, DGOINKS HUB Pickup/Delivery, dan POS HUB) yang memiliki referral Affiliate sah tetapi belum menerima catatan komisi penuh. Tidak mengubah saldo sebelum disetujui eksplisit oleh Super Admin.',
                        'Scans all Paid orders (Website, HUB Pickup/Delivery, POS HUB) with valid Affiliate attribution missing full commissions. Zero balance changes until explicitly approved by Super Admin.'
                      )}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={histPreviewLoading}
                    onClick={handleLoadHistoricalPreview}
                    data-testid="run-historical-dryrun-btn"
                  >
                    <RefreshCw className={`h-4 w-4 ${histPreviewLoading ? 'animate-spin' : ''}`} />
                    <span>
                      {histPreviewLoading
                        ? bi('Memindai...', 'Scanning...')
                        : bi('Jalankan Simulasi Dry-Run', 'Run Dry-Run Simulation')}
                    </span>
                  </Button>
                </div>

                {histPreview ? (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3">
                      <p className="text-[11px] font-semibold text-[#5A695E]">
                        {bi('Transaksi Paid Terpindai', 'Paid Orders Scanned')}
                      </p>
                      <p className="mt-1 font-display text-xl font-bold text-[#17211B]">
                        {histPreview.summary.totalPaidOrdersScanned}
                      </p>
                    </div>
                    <div className="rounded-[10px] border border-[#F4DF9B] bg-[#FEF7E0]/60 p-3">
                      <p className="text-[11px] font-semibold text-[#8F5810]">
                        {bi('Pesanan Eligible Terlewat', 'Missed Eligible Orders')}
                      </p>
                      <p className="mt-1 font-display text-xl font-bold text-[#8F5810]">
                        {histPreview.summary.eligibleMissingOrdersCount}
                      </p>
                      <p className="text-[10px] text-[#8F5810]">
                        {histPreview.summary.byTargetStatus.credited} Approved ·{' '}
                        {histPreview.summary.byTargetStatus.pending_review} Pending
                      </p>
                    </div>
                    <div className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3">
                      <p className="text-[11px] font-semibold text-[#5A695E]">
                        {bi('Dasar Komisi Bersih', 'Net Eligible Sales Base')}
                      </p>
                      <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#17211B]">
                        {formatCurrencyAmount(histPreview.summary.totalNetEligibleBaseAmount, 'IDR')}
                      </p>
                    </div>
                    <div className="rounded-[10px] border border-[#B9DBA0] bg-[#EAF6E5] p-3">
                      <p className="text-[11px] font-semibold text-[#28643B]">
                        {bi('Total Komisi Seharusnya Dipulihkan', 'Total Recoverable Commission')}
                      </p>
                      <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#28643B]">
                        {formatCurrencyAmount(histPreview.summary.totalDeltaCommissionAmount, 'IDR')}
                      </p>
                    </div>
                  </div>
                ) : null}
              </Card>

              {histPreview ? (
                <Card>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-display text-sm sm:text-base font-bold text-[#17211B]">
                      {bi(
                        `Daftar Pesanan Historis yang Layak Menerima Komisi (${histPreview.items.length})`,
                        `Eligible Historical Orders Missing Commission (${histPreview.items.length})`
                      )}
                    </h4>
                    {histPreview.items.length > 0 ? (
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() =>
                            setHistSelectedOrderIds(
                              histSelectedOrderIds.length === histPreview.items.length
                                ? []
                                : histPreview.items.map((r) => String(r.orderId))
                            )
                          }
                          className="rounded-[8px] border border-[#DCE8D0] px-2.5 py-1 font-semibold text-[#28643B] hover:bg-[#EAF6E5] cursor-pointer"
                        >
                          {histSelectedOrderIds.length === histPreview.items.length
                            ? bi('Batal Pilih Semua', 'Unselect All')
                            : bi('Pilih Semua', 'Select All')}
                        </button>
                      </div>
                    ) : null}
                  </div>

                  {histPreview.items.length === 0 ? (
                    <div className="mt-4">
                      <EmptyState
                        title={bi(
                          'Tidak Ada Komisi Produk Eligible yang Terlewat',
                          'No Missing Eligible Historical Commissions'
                        )}
                        description={bi(
                          'Seluruh transaksi Paid dengan produk eligible dan referral Affiliate aktif sudah memiliki catatan komisi yang sesuai.',
                          'All paid orders containing eligible products with active Affiliate attribution already have matching commissions.'
                        )}
                      />
                    </div>
                  ) : (
                    <>
                      {/* Mobile Stacked Cards */}
                      <div className="mt-4 space-y-3 md:hidden">
                        {histPreview.items.map((row: any) => {
                          const checked = histSelectedOrderIds.includes(row.orderId);
                          return (
                            <div
                              key={`hist-mob-${row.orderId}`}
                              className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 text-xs space-y-1.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <label className="flex items-center gap-2 font-mono font-bold text-[#17211B]">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) =>
                                      setHistSelectedOrderIds((prev) =>
                                        e.target.checked
                                          ? Array.from(new Set([...prev, row.orderId]))
                                          : prev.filter((id) => id !== row.orderId)
                                      )
                                    }
                                    className="h-4 w-4 accent-[#28643B]"
                                  />
                                  <span>{row.orderNumber}</span>
                                </label>
                                <StatusBadge
                                  tone={row.targetCommissionStatus === 'credited' ? 'success' : 'warning'}
                                  label={row.targetCommissionStatus === 'credited' ? 'Approved' : 'Pending'}
                                />
                              </div>
                              <p className="text-[11px] text-[#5A695E]">
                                ID: <span className="font-mono">{row.orderId}</span> ·{' '}
                                {String(row.transactionDate).slice(0, 10)}
                              </p>
                              <p className="text-[#17211B]">
                                <strong>{row.affiliateName}</strong> ({row.affiliateCode}) ·{' '}
                                {row.customerType === 'guest' ? 'Tamu (Guest)' : 'Member'}
                              </p>
                              <p className="text-[11px] text-[#5A695E]">HUB: {row.fulfillmentHub}</p>
                              <p className="text-[11px] text-[#17211B]">Produk: {row.eligibleProductsSummary}</p>
                              <div className="flex items-center justify-between pt-1 border-t border-[#DCE8D0]">
                                <span className="text-[11px] text-[#5A695E]">
                                  Dasar: {formatCurrencyAmount(row.netEligibleBaseAmount, 'IDR')} ({row.commissionRateLabel})
                                </span>
                                <span className="font-bold tabular-nums text-[#28643B]">
                                  {formatCurrencyAmount(row.deltaCommissionAmount, 'IDR')}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Desktop 11-Column Dry-Run Audit Table */}
                      <div className="mt-4 hidden md:block overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                              <th className="py-2 pr-2 font-semibold">Pilih</th>
                              <th className="py-2 pr-3 font-semibold">Order ID</th>
                              <th className="py-2 pr-3 font-semibold">Order Number</th>
                              <th className="py-2 pr-3 font-semibold">Tanggal Transaksi</th>
                              <th className="py-2 pr-3 font-semibold">Customer Type</th>
                              <th className="py-2 pr-3 font-semibold">Fulfillment HUB</th>
                              <th className="py-2 pr-3 font-semibold">Affiliate Code</th>
                              <th className="py-2 pr-3 font-semibold">Affiliate Name</th>
                              <th className="py-2 pr-3 font-semibold">Produk Eligible</th>
                              <th className="py-2 pr-3 font-semibold text-right">Dasar Komisi Bersih</th>
                              <th className="py-2 pr-3 font-semibold text-right">Tarif Komisi</th>
                              <th className="py-2 pr-3 font-semibold text-right">Komisi Seharusnya</th>
                              <th className="py-2 font-semibold">Target Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#F0F2F0]">
                            {histPreview.items.map((row: any) => {
                              const checked = histSelectedOrderIds.includes(row.orderId);
                              return (
                                <tr key={row.orderId}>
                                  <td className="py-2.5 pr-2">
                                    <input
                                      type="checkbox"
                                      aria-label={`Pilih ${row.orderNumber}`}
                                      checked={checked}
                                      onChange={(e) =>
                                        setHistSelectedOrderIds((prev) =>
                                          e.target.checked
                                            ? Array.from(new Set([...prev, row.orderId]))
                                            : prev.filter((id) => id !== row.orderId)
                                        )
                                      }
                                      className="h-4 w-4 accent-[#28643B]"
                                    />
                                  </td>
                                  <td className="py-2.5 pr-3 font-mono text-[11px] text-[#5A695E] max-w-[120px] truncate" title={row.orderId}>
                                    {row.orderId}
                                  </td>
                                  <td className="py-2.5 pr-3 font-mono font-bold text-[#17211B] whitespace-nowrap">
                                    {row.orderNumber}
                                  </td>
                                  <td className="py-2.5 pr-3 whitespace-nowrap text-[#5A695E]">
                                    {String(row.transactionDate).slice(0, 16).replace('T', ' ')}
                                  </td>
                                  <td className="py-2.5 pr-3 whitespace-nowrap">
                                    {row.customerType === 'guest' ? 'Tamu (Guest)' : 'Member'}
                                  </td>
                                  <td className="py-2.5 pr-3">{row.fulfillmentHub}</td>
                                  <td className="py-2.5 pr-3 font-mono font-bold text-[#28643B]">
                                    {row.affiliateCode}
                                  </td>
                                  <td className="py-2.5 pr-3">{row.affiliateName}</td>
                                  <td className="py-2.5 pr-3">{row.eligibleProductsSummary}</td>
                                  <td className="py-2.5 pr-3 text-right tabular-nums">
                                    {formatCurrencyAmount(row.netEligibleBaseAmount, 'IDR')}
                                  </td>
                                  <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                                    {row.commissionRateLabel}
                                  </td>
                                  <td className="py-2.5 pr-3 text-right font-bold tabular-nums text-[#28643B]">
                                    {formatCurrencyAmount(row.deltaCommissionAmount, 'IDR')}
                                  </td>
                                  <td className="py-2.5">
                                    <StatusBadge
                                      tone={row.targetCommissionStatus === 'credited' ? 'success' : 'warning'}
                                      label={row.targetCommissionStatus === 'credited' ? 'Approved' : 'Pending'}
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Super Admin Explicit Approval Section */}
                      <form
                        onSubmit={handleApproveHistoricalReconciliation}
                        className="mt-5 rounded-[12px] border border-[#B9DBA0] bg-[#F8FAF8] p-4 space-y-3"
                      >
                        {!(isSuperAdmin || histPreview.canApprovePosting) ? (
                          <div className="flex items-start gap-2 text-xs text-[#8F5810]">
                            <Lock className="h-4 w-4 shrink-0 mt-0.5" />
                            <p>
                              {bi(
                                'Hanya Super Admin PT AINK JAYA SEJAHTERA yang berwenang mengeksekusi posting komisi historis ke dompet Affiliate.',
                                'Only Super Admin can authorize and post historical commissions to Affiliate wallets.'
                              )}
                            </p>
                          </div>
                        ) : (
                          <>
                            <div>
                              <label
                                htmlFor="hist-audit-reason"
                                className="block text-xs font-semibold text-[#17211B]"
                              >
                                {bi(
                                  'Catatan Audit Persetujuan Super Admin (wajib min. 5 karakter)',
                                  'Super Admin Audit Reason (min 5 chars)'
                                )}
                              </label>
                              <input
                                id="hist-audit-reason"
                                type="text"
                                required
                                value={histAuditReason}
                                onChange={(e) => setHistAuditReason(e.target.value)}
                                placeholder={bi(
                                  'Contoh: Pemulihan komisi pesanan referral historis hasil audit sistem...',
                                  'Example: Recover missed affiliate commissions from historical audit...'
                                )}
                                className="mt-1 h-9 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-xs"
                              />
                            </div>
                            <label className="flex items-start gap-2 text-xs text-[#17211B] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={histConfirmChecked}
                                onChange={(e) => setHistConfirmChecked(e.target.checked)}
                                className="mt-0.5 h-4 w-4 accent-[#28643B]"
                              />
                              <span>
                                {bi(
                                  `Saya sebagai Super Admin menyetujui posting komisi historis untuk ${histSelectedOrderIds.length} pesanan terpilih ke saldo Affiliate (ditanggung PT AINK JAYA SEJAHTERA, tanpa pemotongan margin HUB).`,
                                  `As Super Admin, I approve posting historical commissions for ${histSelectedOrderIds.length} selected orders (funded by PT AINK JAYA SEJAHTERA).`
                                )}
                              </span>
                            </label>
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              <Button
                                type="submit"
                                size="sm"
                                variant="primary"
                                data-testid="approve-historical-reconciliation-btn"
                                disabled={
                                  histApproving ||
                                  !histConfirmChecked ||
                                  histSelectedOrderIds.length === 0 ||
                                  histAuditReason.trim().length < 5
                                }
                              >
                                <CheckCircle2 className="h-4 w-4" />
                                <span>
                                  {histApproving
                                    ? bi('Memposting...', 'Posting...')
                                    : bi(
                                        'Setujui & Posting Komisi Historis (Super Admin)',
                                        'Approve & Post Historical Commissions'
                                      )}
                                </span>
                              </Button>
                            </div>
                          </>
                        )}
                      </form>
                    </>
                  )}

                  {histPreview.skippedAttributedOrders.length > 0 ? (
                    <div className="mt-5 rounded-[12px] border border-[#F4DF9B] bg-[#FEF7E0]/55 p-4">
                      <h5 className="text-xs font-bold text-[#8F5810]">
                        {bi(
                          `Pesanan Referral dengan Produk Non-Eligible / Belum Dikonfigurasi (${histPreview.skippedAttributedOrders.length})`,
                          `Attributed Paid Orders with Ineligible / Unconfigured Products (${histPreview.skippedAttributedOrders.length})`
                        )}
                      </h5>
                      <p className="mt-1 text-[11px] text-[#5C3A06]">
                        {bi(
                          'Pesanan berikut tetap tercatat sebagai rujukan Affiliate namun memiliki nilai komisi Rp 0 karena status kelayakan produknya nonaktif/not_configured saat transaksi.',
                          'These attributed paid orders yield Rp 0 commission because product commission eligibility was inactive/not_configured.'
                        )}
                      </p>
                      <div className="mt-2.5 space-y-1.5 text-[11px] text-[#5C3A06]">
                        {histPreview.skippedAttributedOrders.map((s: any) => (
                          <div
                            key={`skip-${s.orderId}`}
                            className="flex flex-wrap items-center justify-between gap-2 rounded bg-[#FFFFFF]/80 px-2.5 py-1.5 border border-[#F4DF9B]/70"
                          >
                            <span>
                              <strong className="font-mono">{s.orderNumber}</strong> · {s.affiliateCode} ·{' '}
                              {s.productNames} ({s.fulfillmentHub})
                            </span>
                            <span>{s.reason}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </Card>
              ) : null}
            </div>
          ) : null}

          {/* Direct Referrals Directory */}
          {commTab === 'referrals' ? (
            <Card>
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Relasi Referral Langsung (Satu Tingkat — Tanpa Downline)', 'Direct Referral Relationships (Single-Level)')}
              </h3>
              {referrals.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    title={bi('Belum Ada Relasi Referral Langsung', 'No Direct Referral Links Yet')}
                    description={bi(
                      'Relasi tercatat otomatis saat member baru memasukkan Referral Member ID yang valid saat mendaftar.',
                      'Links record automatically when new members register with a valid Referral Member ID.'
                    )}
                  />
                </div>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                        <th className="py-2 pr-3 font-semibold">{bi('Pemberi Referral', 'Referrer')}</th>
                        <th className="py-2 pr-3 font-semibold">{bi('Member Direferensikan', 'Referred Member')}</th>
                        <th className="py-2 pr-3 font-semibold">{bi('Sumber', 'Source')}</th>
                        <th className="py-2 pr-3 font-semibold">{bi('Status', 'Status')}</th>
                        <th className="py-2 font-semibold">{bi('Tanggal', 'Created')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F2F0]">
                      {referrals.map((r) => (
                        <tr key={r.id}>
                          <td className="py-2.5 pr-3">
                            <span className="font-mono font-bold text-[#28643B]">{r.referrerMemberId}</span>{' '}
                            <span className="text-[#17211B]">({r.referrerName})</span>
                          </td>
                          <td className="py-2.5 pr-3">
                            <span className="font-mono font-bold text-[#17211B]">{r.referredMemberId}</span>{' '}
                            <span className="text-[#5A695E]">({r.referredName})</span>
                          </td>
                          <td className="py-2.5 pr-3 text-[#5A695E]">{r.attributionSource}</td>
                          <td className="py-2.5 pr-3">
                            <StatusBadge tone="success" label={formatFinanceStatusLabel(r.status, language)} />
                          </td>
                          <td className="py-2.5 text-[#5A695E]">{String(r.createdAt).slice(0, 10)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ) : null}
        </>
      ) : null}

      {/* ===================================================================== */}
      {/* MODE 2: DOMPET MITRA (PARTNER WALLET & LEDGER & ADJUSTMENTS)          */}
      {/* ===================================================================== */}
      {mode === 'partner_wallet' ? (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#17211B]">
                {bi('Dompet Mitra & Buku Besar (Ledger)', 'Partner Wallets & Immutable Ledger')}
              </h2>
              <p className="mt-0.5 text-sm text-[#5A695E]">
                {bi(
                  'Saldo tersedia, tertunda, dan dicadangkan dihitung langsung dari buku besar yang tidak dapat diubah.',
                  'Available, pending, and reserved balances are strictly derived from immutable wallet ledger entries.'
                )}
              </p>
            </div>
            <StatusBadge tone="success" label={bi('Berbasis Ledger Immutabel', 'Ledger-Verified')} />
          </div>

          {/* KPI Strip */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card padding="md" className="border-[#B9DBA0] bg-[#DDF2C5]/55">
              <p className="text-xs font-semibold text-[#28643B]">{bi('Total Saldo Tersedia', 'Total Available')}</p>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#28643B]">
                {formatCurrencyAmount(kpis.totalWalletAvailable ?? 0, 'IDR')}
              </p>
            </Card>
            <Card padding="md" className="border-[#F4DF9B] bg-[#FEF7E0]/65">
              <p className="text-xs font-semibold text-[#8F5810]">{bi('Total Komisi Tertunda', 'Total Pending')}</p>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#8F5810]">
                {formatCurrencyAmount(kpis.totalWalletPending ?? 0, 'IDR')}
              </p>
            </Card>
            <Card padding="md" className="border-[#D0E0F7] bg-[#EEF4FC]/65">
              <p className="text-xs font-semibold text-[#1E448A]">{bi('Dana Dicadangkan', 'Total Reserved')}</p>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#1E448A]">
                {formatCurrencyAmount(kpis.totalWalletReserved ?? 0, 'IDR')}
              </p>
            </Card>
            <Card padding="md">
              <p className="text-xs font-semibold text-[#5A695E]">{bi('Dompet Mitra Aktif', 'Active Wallets')}</p>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#17211B]">
                {kpis.activeWalletsCount ?? 0}
              </p>
            </Card>
          </div>

          {/* Uninitialized Approved Partners Banner */}
          {(walletsData?.approvedPartnersWithoutWallet?.length ?? 0) > 0 && canCreate ? (
            <Card className="border-[#B9DBA0] bg-[#DDF2C5]/45">
              <p className="text-xs font-bold text-[#28643B]">
                {bi('Mitra Terverifikasi Belum Memiliki Dompet:', 'Verified Partners Missing Wallet:')}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {walletsData.approvedPartnersWithoutWallet.map((p: any) => (
                  <Button key={p.id} size="sm" variant="outline" onClick={() => handleEnsureWallet(p.id)}>
                    <Plus className="h-3.5 w-3.5" />
                    <span>{p.businessName} ({p.partnerCode})</span>
                  </Button>
                ))}
              </div>
            </Card>
          ) : null}

          {/* Wallets Table */}
          <Card>
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Direktori Dompet Mitra', 'Partner Wallet Directory')}
            </h3>
            {(walletsData?.wallets?.length ?? 0) === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title={bi('Belum Ada Dompet Mitra', 'No Partner Wallets Yet')}
                  description={bi(
                    'Dompet dibuat otomatis saat komisi pertama dihitung atau dapat diinisialisasi untuk mitra terverifikasi.',
                    'Wallets initialize automatically upon commission calculation or manually for approved partners.'
                  )}
                />
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                      <th className="py-2 pr-3 font-semibold">{bi('Mitra', 'Partner')}</th>
                      <th className="py-2 pr-3 font-semibold text-right">{bi('Tersedia', 'Available')}</th>
                      <th className="py-2 pr-3 font-semibold text-right">{bi('Tertunda', 'Pending')}</th>
                      <th className="py-2 pr-3 font-semibold text-right">{bi('Dicadangkan', 'Reserved')}</th>
                      <th className="py-2 pr-3 font-semibold text-right">{bi('Total Kredit', 'Credited')}</th>
                      <th className="py-2 pr-3 font-semibold">{bi('Status', 'Status')}</th>
                      <th className="py-2 font-semibold text-right">{bi('Aksi', 'Action')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F2F0]">
                    {walletsData.wallets.map((w: any) => (
                      <tr key={w.id}>
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold text-[#17211B]">{w.partner?.businessName ?? w.partnerId}</p>
                          <p className="font-mono text-[11px] text-[#5A695E]">
                            {w.partner?.partnerCode} · {formatPartnerTierLabel(w.partner?.partnerTier ?? '', language)}
                          </p>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-bold tabular-nums text-[#28643B]">
                          {formatCurrencyAmount(w.availableBalance, w.currency)}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-[#8F5810]">
                          {formatCurrencyAmount(w.pendingBalance, w.currency)}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-[#1E448A]">
                          {formatCurrencyAmount(w.reservedBalance, w.currency)}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-[#5A695E]">
                          {formatCurrencyAmount(w.totalCredited, w.currency)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <StatusBadge tone={mapStatusTone(w.status)} label={formatFinanceStatusLabel(w.status, language)} />
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap space-x-1.5">
                          <Button size="sm" variant="outline" onClick={() => loadLedger(w.id)}>
                            {bi('Lihat Ledger', 'Inspect Ledger')}
                          </Button>
                          {canUpdate ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleToggleFreezeWallet(w.id, w.status)}
                            >
                              <Snowflake className="h-3.5 w-3.5" />
                              <span>{w.status === 'frozen' ? bi('Aktifkan', 'Unfreeze') : bi('Bekukan', 'Freeze')}</span>
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Selected Wallet Ledger */}
          {selectedWalletId ? (
            <Card className="border-[#B9DBA0]">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-[#17211B]">
                  {bi('Rincian Mutasi Ledger Dompet', 'Wallet Ledger Entries')}
                </h3>
                <button
                  type="button"
                  onClick={() => setSelectedWalletId(null)}
                  className="text-xs font-semibold text-[#5A695E] hover:text-[#17211B] cursor-pointer"
                >
                  {bi('Tutup', 'Close')}
                </button>
              </div>
              {ledgerLoading ? (
                <LoadingState rows={3} />
              ) : walletLedger.length === 0 ? (
                <p className="mt-3 text-xs text-[#5A695E]">{bi('Belum ada mutasi pada dompet ini.', 'No ledger entries for this wallet.')}</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                        <th className="py-2 pr-3 font-semibold">{bi('No. Entri', 'Entry')}</th>
                        <th className="py-2 pr-3 font-semibold">{bi('Tipe', 'Type')}</th>
                        <th className="py-2 pr-3 font-semibold">{bi('Deskripsi', 'Description')}</th>
                        <th className="py-2 pr-3 font-semibold text-right">{bi('Nominal', 'Amount')}</th>
                        <th className="py-2 pr-3 font-semibold text-right">{bi('Saldo Akhir', 'After')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F2F0]">
                      {walletLedger.map((l) => (
                        <tr key={l.id}>
                          <td className="py-2 pr-3 font-mono font-semibold">{l.entryNumber}</td>
                          <td className="py-2 pr-3">{formatWalletLedgerTypeLabel(l.transactionType, language)}</td>
                          <td className="py-2 pr-3">{l.description}</td>
                          <td className={`py-2 pr-3 text-right font-semibold tabular-nums ${l.direction === 'credit' ? 'text-[#28643B]' : 'text-[#9F1F1F]'}`}>
                            {l.direction === 'credit' ? '+' : '-'}{formatCurrencyAmount(l.amount, 'IDR')}
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums">{formatCurrencyAmount(l.balanceAfterAvailable, 'IDR')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ) : null}

          {/* Controlled Adjustments Section */}
          <div className="grid gap-6 lg:grid-cols-12">
            {canCreate && (walletsData?.wallets?.length ?? 0) > 0 ? (
              <Card className="lg:col-span-5">
                <h3 className="font-display text-base font-bold text-[#17211B]">
                  {bi('Ajukan Penyesuaian Dompet Terkontrol', 'Request Controlled Adjustment')}
                </h3>
                <p className="mt-1 text-xs text-[#5A695E]">
                  {bi(
                    'Penyesuaian membutuhkan persetujuan administrator kedua sebelum saldo berubah.',
                    'Adjustments require second-admin approval before modifying wallet balances.'
                  )}
                </p>
                <form onSubmit={handleCreateAdjustment} className="mt-4 space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#17211B]">{bi('Dompet Mitra', 'Partner Wallet')}</label>
                    <select
                      value={adjWalletId}
                      onChange={(e) => setAdjWalletId(e.target.value)}
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs"
                    >
                      {walletsData.wallets.map((w: any) => (
                        <option key={w.id} value={w.id}>
                          {w.partner?.businessName} ({formatCurrencyAmount(w.availableBalance, w.currency)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#17211B]">{bi('Tipe', 'Type')}</label>
                      <select
                        value={adjType}
                        onChange={(e) => setAdjType(e.target.value as 'credit' | 'debit')}
                        className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs"
                      >
                        <option value="credit">{bi('Kredit (+)', 'Credit (+)')}</option>
                        <option value="debit">{bi('Debit (-)', 'Debit (-)')}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#17211B]">{bi('Nominal (IDR)', 'Amount (IDR)')}</label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={adjAmount}
                        onChange={(e) => setAdjAmount(e.target.value)}
                        className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-xs tabular-nums"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#17211B]">{bi('Alasan Audit (Wajib)', 'Audit Reason (Required)')}</label>
                    <input
                      required
                      value={adjReason}
                      onChange={(e) => setAdjReason(e.target.value)}
                      placeholder={bi('Koreksi selisih verifikasi atau penalti klaim...', 'Verification correction or claim adjustment...')}
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#17211B]">{bi('Ref. Pendukung (Opsional)', 'Supporting Ref.')}</label>
                    <input
                      value={adjRef}
                      onChange={(e) => setAdjRef(e.target.value)}
                      placeholder="MEMO-FIN-..."
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-xs"
                    />
                  </div>
                  <Button type="submit" variant="primary" size="sm" fullWidth>
                    {bi('Kirim Pengajuan Penyesuaian', 'Submit Adjustment Request')}
                  </Button>
                </form>
              </Card>
            ) : null}

            <Card className={canCreate && (walletsData?.wallets?.length ?? 0) > 0 ? 'lg:col-span-7' : 'lg:col-span-12'}>
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Antrean Persetujuan Penyesuaian Dompet', 'Wallet Adjustments Queue')}
              </h3>
              {(walletsData?.adjustments?.length ?? 0) === 0 ? (
                <p className="mt-3 text-xs text-[#5A695E]">{bi('Belum ada pengajuan penyesuaian saldo.', 'No wallet adjustment requests yet.')}</p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {walletsData.adjustments.map((a: any) => (
                    <div key={a.id} className="flex flex-col gap-2 rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#17211B]">{a.adjustmentNumber}</span>
                          <StatusBadge tone={mapStatusTone(a.status)} label={formatFinanceStatusLabel(a.status, language)} />
                        </div>
                        <p className="mt-0.5 text-xs font-semibold text-[#28643B]">
                          {a.partnerName} · {a.adjustmentType === 'credit' ? bi('KREDIT', 'CREDIT') : bi('DEBIT', 'DEBIT')} {formatCurrencyAmount(a.amount, a.currency)}
                        </p>
                        <p className="text-[11px] text-[#5A695E]">{a.reason}</p>
                      </div>
                      {a.status === 'pending_approval' && canApprove ? (
                        <div className="flex gap-2 shrink-0">
                          <Button size="sm" variant="primary" onClick={() => handleAdjustmentDecision(a.id, 'approve')}>
                            {bi('Setujui', 'Approve')}
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => handleAdjustmentDecision(a.id, 'reject')}>
                            {bi('Tolak', 'Reject')}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </>
      ) : null}

      {/* ===================================================================== */}
      {/* MODE 3: SETTLEMENT & REKONSILIASI                                     */}
      {/* ===================================================================== */}
      {mode === 'settlements' ? (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#17211B]">
                {bi('Persiapan Settlement & Rekonsiliasi Ledger', 'Settlement Preparation & Ledger Reconciliation')}
              </h2>
              <p className="mt-0.5 text-sm text-[#5A695E]">
                {bi(
                  'Siklus persetujuan batch settlement berjenjang dan pencocokan saldo buku besar secara otomatis.',
                  'Staged settlement batch preparation & automated ledger-to-wallet reconciliation.'
                )}
              </p>
            </div>
            <Button variant="primary" size="sm" onClick={handleRunReconciliation}>
              <Scale className="h-4 w-4" />
              <span>{bi('Jalankan Rekonsiliasi Sekarang', 'Run Reconciliation')}</span>
            </Button>
          </div>

          <Card className="border-[#F4DF9B] bg-[#FEF7E0]/75">
            <div className="flex items-start gap-3">
              <Ban className="mt-0.5 h-5 w-5 shrink-0 text-[#8F5810]" />
              <div className="text-xs sm:text-sm text-[#5C3A06]">
                <p className="font-bold">
                  {bi('Eksekusi Transfer Bank Otomatis Dinonaktifkan (Mode Persiapan Manual)', 'Automated Bank Execution Disabled (Manual Preparation Only)')}
                </p>
                <p className="mt-1">
                  {bi(
                    'Batch settlement mencadangkan dan mendebit saldo ledger secara aman berdasarkan referensi transfer manual terverifikasi. Tidak ada API pencairan rekening bank otomatis yang dieksekusi.',
                    'Settlement batches safely reserve and debit wallet balances against verified manual transfer references. Automated banking disbursement APIs remain disabled.'
                  )}
                </p>
              </div>
            </div>
          </Card>

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Create Batch Form (Non-Hub Partners Only: DGOINKS Hub receives customer payments directly) */}
            {canCreate &&
            (walletsData?.wallets ?? []).some((w: any) => w.partner?.partnerTier !== 'dgoinks_hub') ? (
              <Card className="lg:col-span-4">
                <h3 className="font-display text-base font-bold text-[#17211B]">
                  {bi('Siapkan Batch Settlement Baru', 'Prepare Settlement Batch')}
                </h3>
                <p className="mt-1 text-[11px] text-[#5A695E]">
                  {bi(
                    'DGOINKS Hub menerima pembayaran pelanggan langsung (Rp 0 hutang settlement Pusat → Hub). Batch ini hanya untuk dompet mitra non-Hub.',
                    'DGOINKS Hubs collect customer payments directly (zero HQ-to-Hub sales settlement). Batches apply only to eligible non-Hub wallets.'
                  )}
                </p>
                <form onSubmit={handleCreateSettlement} className="mt-4 space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#17211B]">{bi('Pilih Dompet Mitra', 'Partner Wallet')}</label>
                    <select
                      value={stlWalletId}
                      onChange={(e) => setStlWalletId(e.target.value)}
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs"
                    >
                      {(walletsData.wallets ?? [])
                        .filter((w: any) => w.partner?.partnerTier !== 'dgoinks_hub')
                        .map((w: any) => (
                          <option key={w.id} value={w.id}>
                            {w.partner?.businessName} (Tersedia: {formatCurrencyAmount(w.availableBalance, w.currency)})
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#17211B]">{bi('Nominal Settlement (IDR)', 'Settlement Amount')}</label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={stlAmount}
                      onChange={(e) => setStlAmount(e.target.value)}
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#17211B]">{bi('Kanal Pencairan Manual', 'Manual Channel')}</label>
                    <input
                      required
                      value={stlChannel}
                      onChange={(e) => setStlChannel(e.target.value)}
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#17211B]">{bi('Catatan Internal', 'Notes')}</label>
                    <input
                      value={stlNotes}
                      onChange={(e) => setStlNotes(e.target.value)}
                      placeholder={bi('Periode mingguan / bulanan...', 'Weekly / monthly period...')}
                      className="mt-1 w-full rounded-[10px] border border-[#DCE8D0] px-3 py-2 text-xs"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-[#17211B]">
                    <input
                      type="checkbox"
                      checked={stlSubmitNow}
                      onChange={(e) => setStlSubmitNow(e.target.checked)}
                    />
                    <span>{bi('Ajukan langsung ke Menunggu Persetujuan & cadangkan saldo', 'Submit directly to Pending Approval & reserve balance')}</span>
                  </label>
                  <Button type="submit" variant="primary" size="sm" fullWidth>
                    {bi('Buat Batch Settlement', 'Create Batch')}
                  </Button>
                </form>
              </Card>
            ) : canCreate ? (
              <Card className="lg:col-span-4 border-[#DCE8D0] bg-[#FAFFF4]">
                <h3 className="font-display text-base font-bold text-[#17211B]">
                  {bi('Tidak Ada Batch Settlement Penjualan Hub', 'No HQ → Hub Sales Settlements')}
                </h3>
                <p className="mt-2 text-xs text-[#5A695E]">
                  {bi(
                    'Sesuai arsitektur Hub-Centric Hybrid Payment, DGOINKS Hub menerima pembayaran pelanggan secara langsung ke rekening/QRIS Hub. Gunakan antrean Pencairan Komisi Affiliate di bawah untuk pembayaran komisi 5% oleh Pusat.',
                    'Under the Hub-Centric Hybrid Payment system, DGOINKS Hubs receive customer payments directly. Use the Affiliate Commission Payout Queue below for HQ-funded 5% affiliate payouts.'
                  )}
                </p>
              </Card>
            ) : null}

            {/* Settlement Batches Queue */}
            <Card className={canCreate ? 'lg:col-span-8' : 'lg:col-span-12'}>
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Daftar Batch Settlement Mitra', 'Partner Settlement Batches')}
              </h3>
              {(settlementsData?.items?.length ?? 0) === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    title={bi('Belum Ada Batch Settlement', 'No Settlement Batches Yet')}
                    description={bi(
                      'Buat batch settlement dari saldo tersedia mitra untuk memulai alur persetujuan dan pencatatan.',
                      'Create a batch from an active partner wallet to begin controlled settlement review.'
                    )}
                  />
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {settlementsData.items.map((b: any) => (
                    <div key={b.id} className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-2">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-bold text-[#17211B]">{b.batchNumber}</span>
                            <StatusBadge tone={mapStatusTone(b.status)} label={formatFinanceStatusLabel(b.status, language)} />
                          </div>
                          <p className="text-xs text-[#5A695E]">
                            {b.partnerName} ({b.partnerCode}) · {b.payoutChannelLabel}
                            {b.externalReference ? ` · Ref: ${b.externalReference}` : ''}
                          </p>
                        </div>
                        <p className="font-display text-lg font-bold tabular-nums text-[#28643B]">
                          {formatCurrencyAmount(b.totalAmount, b.currency)}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-1">
                        {b.status === 'DRAFT' && canUpdate ? (
                          <Button size="sm" variant="primary" onClick={() => handleSettlementTransition(b.id, 'PENDING_APPROVAL')}>
                            {bi('Ajukan Persetujuan', 'Submit for Approval')}
                          </Button>
                        ) : null}
                        {b.status === 'PENDING_APPROVAL' && canApprove ? (
                          <Button size="sm" variant="primary" onClick={() => handleSettlementTransition(b.id, 'APPROVED')}>
                            {bi('Setujui Batch (SoD)', 'Approve Batch')}
                          </Button>
                        ) : null}
                        {b.status === 'APPROVED' && canUpdate ? (
                          <Button size="sm" variant="primary" onClick={() => handleSettlementTransition(b.id, 'PROCESSING')}>
                            {bi('Proses Manual', 'Mark Processing')}
                          </Button>
                        ) : null}
                        {b.status === 'PROCESSING' && canUpdate ? (
                          paidBatchId === b.id ? (
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              <input
                                type="text"
                                value={paidExternalRef}
                                onChange={(e) => setPaidExternalRef(e.target.value)}
                                placeholder={bi('No. Ref Transfer Bank...', 'Bank transfer ref...')}
                                className="h-8 rounded border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs"
                              />
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() => handleSettlementTransition(b.id, 'PAID', paidExternalRef)}
                              >
                                {bi('Konfirmasi Dibayar', 'Confirm PAID')}
                              </Button>
                            </span>
                          ) : (
                            <>
                              <Button size="sm" variant="primary" onClick={() => setPaidBatchId(b.id)}>
                                {bi('Catat Sudah Dibayar', 'Record Paid')}
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => handleSettlementTransition(b.id, 'FAILED')}>
                                {bi('Tandai Gagal', 'Mark Failed')}
                              </Button>
                            </>
                          )
                        ) : null}
                        {b.status === 'PAID' && canUpdate ? (
                          <Button size="sm" variant="outline" onClick={() => handleSettlementTransition(b.id, 'RECONCILED')}>
                            {bi('Tandai Terekonsiliasi', 'Mark Reconciled')}
                          </Button>
                        ) : null}
                        {['DRAFT', 'PENDING_APPROVAL', 'APPROVED'].includes(b.status) && canUpdate ? (
                          <Button size="sm" variant="outline" onClick={() => handleSettlementTransition(b.id, 'CANCELLED')}>
                            {bi('Batalkan & Lepas Dana', 'Cancel')}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Affiliate Commission Payout Requests in Settlements Mode */}
          <Card>
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Antrean Pencairan Komisi Affiliate', 'Affiliate Commission Payout Queue')}
            </h3>
            {affiliatePayouts.length === 0 ? (
              <p className="mt-3 text-xs text-[#5A695E]">
                {bi('Belum ada pengajuan pencairan dari Affiliate Reseller.', 'No affiliate payout requests yet.')}
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {affiliatePayouts.map((p: any) => (
                  <div
                    key={p.id}
                    className="flex flex-col gap-3 rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#17211B]">{p.payoutNumber}</span>
                        <StatusBadge tone={mapStatusTone(p.status)} label={String(p.status).toUpperCase()} />
                      </div>
                      <p className="text-xs font-semibold text-[#28643B]">
                        {p.fullName || '-'} ({p.affiliateCode || '-'}) · {p.bankName} {p.bankAccountNumber} ({p.bankAccountHolder})
                      </p>
                      <p className="text-[11px] text-[#5A695E]">
                        {formatCurrencyAmount(p.requestedAmount, p.currency || 'IDR')}
                        {p.paymentReference ? ` · Ref: ${p.paymentReference}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {p.status === 'requested' && canApprove ? (
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={decisionBusyId === `payout-${p.id}`}
                          onClick={() => handleAffiliatePayoutDecision(p.id, 'approved')}
                        >
                          {bi('Setujui', 'Approve')}
                        </Button>
                      ) : null}
                      {(p.status === 'requested' || p.status === 'approved') && canApprove ? (
                        payingPayoutId === p.id ? (
                          <span className="inline-flex flex-wrap items-center gap-1.5">
                            <input
                              type="text"
                              value={payingPayoutRef}
                              onChange={(e) => setPayingPayoutRef(e.target.value)}
                              placeholder={bi('Ref Transfer Bank...', 'Bank Transfer Ref...')}
                              className="h-8 rounded border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs"
                            />
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={!payingPayoutRef.trim() || decisionBusyId === `payout-${p.id}`}
                              onClick={() => handleAffiliatePayoutDecision(p.id, 'paid', payingPayoutRef.trim())}
                            >
                              {bi('Konfirmasi Paid', 'Mark Paid')}
                            </Button>
                          </span>
                        ) : (
                          <Button size="sm" variant="primary" onClick={() => setPayingPayoutId(p.id)}>
                            {bi('Tandai Paid', 'Mark Paid')}
                          </Button>
                        )
                      ) : null}
                      {(p.status === 'requested' || p.status === 'approved') && canReject ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={decisionBusyId === `payout-${p.id}`}
                          onClick={() => handleAffiliatePayoutDecision(p.id, 'rejected')}
                        >
                          {bi('Tolak', 'Reject')}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Reconciliation History */}
          <Card>
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Riwayat Rekonsiliasi Ledger & Dompet', 'Ledger Reconciliation Snapshots')}
            </h3>
            {reconciliations.length === 0 ? (
              <p className="mt-3 text-xs text-[#5A695E]">
                {bi('Klik "Jalankan Rekonsiliasi Sekarang" untuk memverifikasi kesesuaian saldo buku besar dan komisi.', 'Click "Run Reconciliation" to verify ledger integrity.')}
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                      <th className="py-2 pr-3 font-semibold">{bi('No. Rekonsiliasi', 'Reconciliation')}</th>
                      <th className="py-2 pr-3 font-semibold">{bi('Periode', 'Period')}</th>
                      <th className="py-2 pr-3 font-semibold text-right">{bi('Penjualan Terverifikasi', 'Verified Sales')}</th>
                      <th className="py-2 pr-3 font-semibold text-right">{bi('Ledger Tersedia', 'Ledger Avail.')}</th>
                      <th className="py-2 pr-3 font-semibold text-right">{bi('Dompet Dilaporkan', 'Wallet Reported')}</th>
                      <th className="py-2 pr-3 font-semibold text-right">{bi('Selisih', 'Variance')}</th>
                      <th className="py-2 font-semibold">{bi('Status', 'Status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F2F0]">
                    {reconciliations.map((rec) => (
                      <tr key={rec.id}>
                        <td className="py-2.5 pr-3 font-mono font-bold text-[#17211B]">{rec.reconciliationNumber}</td>
                        <td className="py-2.5 pr-3">{rec.periodLabel}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">
                          {formatCurrencyAmount(rec.totalVerifiedSales, 'IDR')}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums text-[#28643B]">
                          {formatCurrencyAmount(rec.ledgerSumAvailable, 'IDR')}
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">
                          {formatCurrencyAmount(rec.walletReportedAvailable, 'IDR')}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-bold tabular-nums">
                          {formatCurrencyAmount(rec.varianceAmount, 'IDR')}
                        </td>
                        <td className="py-2.5">
                          <StatusBadge tone={mapStatusTone(rec.status)} label={formatFinanceStatusLabel(rec.status, language)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : null}

      {/* ===================================================================== */}
      {/* MODE 4: RINGKASAN KEUANGAN, LAPORAN & AUDIT TRAIL KEUANGAN            */}
      {/* ===================================================================== */}
      {mode === 'finance' ? (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#17211B]">
                {bi('Ringkasan Keuangan, Laporan & Audit Trail', 'Financial Overview, Reports & Audit Trail')}
              </h2>
              <p className="mt-0.5 text-sm text-[#5A695E]">
                {bi(
                  'Pendapatan terverifikasi nyata, liabilitas dompet mitra, ekspor CSV aman, dan catatan audit keuangan immutabel.',
                  'Real verified revenue, partner wallet liabilities, CSV reports, and immutable financial audit trail.'
                )}
              </p>
            </div>
            {onJumpSection ? (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => onJumpSection('commissions')}>
                  {bi('Manajemen Komisi', 'Commissions')}
                </Button>
                <Button size="sm" variant="outline" onClick={() => onJumpSection('partner_wallet')}>
                  {bi('Dompet Mitra', 'Wallets')}
                </Button>
                <Button size="sm" variant="primary" onClick={() => onJumpSection('settlements')}>
                  {bi('Settlement & Rekonsiliasi', 'Settlements')}
                </Button>
              </div>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card padding="md" className="border-[#B9DBA0] bg-[#DDF2C5]/55">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#28643B]">
                <ShieldCheck className="h-4 w-4" />
                <span>{bi('Pendapatan Terverifikasi', 'Verified Revenue')}</span>
              </div>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#28643B]">
                {formatCurrencyAmount(prepFinance?.allTimeSummary?.verifiedRevenue ?? 0, 'IDR')}
              </p>
              <p className="mt-1 text-[11px] text-[#355E51]">
                {prepFinance?.allTimeSummary?.verifiedPaidOrdersCount ?? 0} {bi('pesanan lunas', 'verified paid orders')}
              </p>
            </Card>

            <Card padding="md">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#5A695E]">
                <Wallet className="h-4 w-4 text-[#8F5810]" />
                <span>{bi('Nilai Pesanan Kotor', 'Gross Order Value')}</span>
              </div>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#17211B]">
                {formatCurrencyAmount(prepFinance?.allTimeSummary?.grossOrderValue ?? 0, 'IDR')}
              </p>
              <p className="mt-1 text-[11px] text-[#5A695E]">
                {bi('Menunggu bayar:', 'Pending:')} {formatCurrencyAmount(prepFinance?.allTimeSummary?.pendingPaymentValue ?? 0, 'IDR')}
              </p>
            </Card>

            <Card padding="md" className="border-[#D0E0F7] bg-[#EEF4FC]/60">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1E448A]">
                <Coins className="h-4 w-4" />
                <span>{bi('Saldo Tersedia Mitra', 'Partner Wallet Available')}</span>
              </div>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#1E448A]">
                {formatCurrencyAmount(kpis.totalWalletAvailable ?? 0, 'IDR')}
              </p>
              <p className="mt-1 text-[11px] text-[#2D4D8A]">
                {bi('Dicadangkan:', 'Reserved:')} {formatCurrencyAmount(kpis.totalWalletReserved ?? 0, 'IDR')}
              </p>
            </Card>

            <Card padding="md" className="border-[#E2D9F7] bg-[#F3EEFC]/60">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#4D2E87]">
                <AlertTriangle className="h-4 w-4" />
                <span>{bi('Komisi Dikreditkan', 'Credited Commissions')}</span>
              </div>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#4D2E87]">
                {formatCurrencyAmount(kpis.totalCommissionCreditedAmount ?? 0, 'IDR')}
              </p>
              <p className="mt-1 text-[11px] text-[#5B4485]">
                {bi('Menunggu review:', 'Pending review:')} {kpis.pendingReviewCount ?? 0}
              </p>
            </Card>
          </div>

          {/* 3-Group Separated Hub-Centric Hybrid Financial Ledger */}
          {hubCentricOverview?.ledger ? (
            <Card className="space-y-5" data-testid="admin-hub-centric-ledger">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="font-display text-base font-bold text-[#17211B]">
                    {bi(
                      'Pemisahan Arus Kas 3 Kelompok (Hub-Centric Hybrid Payment)',
                      '3-Group Separated Financial Ledger (Hub-Centric Hybrid Payment)'
                    )}
                  </h3>
                  <p className="text-xs text-[#5A695E]">
                    {bi(
                      'Pemisahan tegas pendapatan PT AINK JAYA SEJAHTERA (pengadaan stok Hub), penjualan langsung pelanggan ke rekening Hub, dan kewajiban komisi affiliate 5% oleh Pusat.',
                      'Strict separation between HQ inflows, Hub direct customer sales, and 100% HQ-funded 5% affiliate liability.'
                    )}
                  </p>
                </div>
                {canExport ? (
                  <a
                    href="/api/enterprise/finance/hub-centric-overview?format=csv"
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[#B9DBA0] bg-[#DDF2C5] px-3 text-xs font-semibold text-[#28643B] hover:bg-[#DBF0D3] shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{bi('Unduh Ikhtisar Hub-Centric CSV', 'Export Hub-Centric CSV')}</span>
                  </a>
                ) : null}
              </div>

              <div className="grid gap-4 lg:grid-cols-3">
                {/* Group 1: HQ Finance */}
                <div className="rounded-[12px] border border-[#B9DBA0] bg-[#FAFFF4] p-4 space-y-2 text-xs">
                  <p className="font-display text-sm font-bold text-[#28643B]">
                    1. Penerimaan Perusahaan Pusat
                  </p>
                  <p className="text-[11px] text-[#5A695E]">
                    {hubCentricOverview.ledger.group1CompanyHqFinance?.note}
                  </p>
                  <div className="space-y-1 pt-1 tabular-nums">
                    <div className="flex justify-between">
                      <span>PO Pengadaan Stok Hub Lunas</span>
                      <span className="font-semibold text-[#17211B]">
                        {formatCurrencyAmount(hubCentricOverview.ledger.group1CompanyHqFinance?.hqProcurementPaidRevenue ?? 0, 'IDR')}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Tagihan PO Hub Menunggu Bayar</span>
                      <span className="font-semibold text-[#8F5810]">
                        {formatCurrencyAmount(hubCentricOverview.ledger.group1CompanyHqFinance?.hqProcurementPendingValue ?? 0, 'IDR')}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Paket Kemitraan Hub / Reseller</span>
                      <span className="font-semibold text-[#17211B]">
                        {formatCurrencyAmount(hubCentricOverview.ledger.group1CompanyHqFinance?.hqPackagePaidRevenue ?? 0, 'IDR')}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-[#DCE8D0] pt-1.5 font-bold text-[#28643B]">
                      <span>Total Penerimaan Terverifikasi Pusat</span>
                      <span>
                        {formatCurrencyAmount(hubCentricOverview.ledger.group1CompanyHqFinance?.hqTotalVerifiedRevenue ?? 0, 'IDR')}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Group 2: Hub Direct Customer Sales */}
                <div className="rounded-[12px] border border-[#D0E0F7] bg-[#EEF4FC]/50 p-4 space-y-2 text-xs">
                  <p className="font-display text-sm font-bold text-[#1E448A]">
                    2. Penjualan Langsung DGOINKS Hub (Non-Kas Pusat)
                  </p>
                  <p className="text-[11px] text-[#2D4D8A]">
                    {hubCentricOverview.ledger.group2HubDirectSales?.note}
                  </p>
                  <div className="space-y-1 pt-1 tabular-nums">
                    <div className="flex justify-between">
                      <span>Penjualan POS Hub (Terverifikasi)</span>
                      <span className="font-semibold text-[#17211B]">
                        {formatCurrencyAmount(hubCentricOverview.ledger.group2HubDirectSales?.hubPosPaidSales ?? 0, 'IDR')}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Penjualan Website/Pickup Hub</span>
                      <span className="font-semibold text-[#17211B]">
                        {formatCurrencyAmount(hubCentricOverview.ledger.group2HubDirectSales?.hubOnlinePaidSales ?? 0, 'IDR')}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Refund Pelanggan di Hub</span>
                      <span className="font-semibold text-[#9F1F1F]">
                        -{formatCurrencyAmount(hubCentricOverview.ledger.group2HubDirectSales?.hubTotalRefunds ?? 0, 'IDR')}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>HPP Stok Hub ({hubCentricOverview.cogsBasisStatus})</span>
                      <span className="font-semibold text-[#17211B]">
                        -{formatCurrencyAmount(hubCentricOverview.ledger.group2HubDirectSales?.hubCogsTotal ?? 0, 'IDR')}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-[#D0E0F7] pt-1.5 font-bold text-[#1E448A]">
                      <span>Margin Kotor Hub (Tanpa Potongan Affiliate)</span>
                      <span>
                        {formatCurrencyAmount(hubCentricOverview.ledger.group2HubDirectSales?.hubGrossMargin ?? 0, 'IDR')}
                      </span>
                    </div>
                    <p className="text-[11px] font-semibold text-[#28643B] pt-1">
                      Hutang Settlement HQ → Hub: {formatCurrencyAmount(hubCentricOverview.metrics?.hqSettlementOwedToHubs ?? 0, 'IDR')}
                    </p>
                  </div>
                </div>

                {/* Group 3: Affiliate Liability (100% HQ) */}
                <div className="rounded-[12px] border border-[#E2D9F7] bg-[#F3EEFC]/55 p-4 space-y-2 text-xs">
                  <p className="font-display text-sm font-bold text-[#4D2E87]">
                    3. Liabilitas Komisi Affiliate 5% (100% Beban Pusat)
                  </p>
                  <p className="text-[11px] text-[#5B4485]">
                    {hubCentricOverview.ledger.group3AffiliateLiability?.note}
                  </p>
                  <div className="space-y-1 pt-1 tabular-nums">
                    <div className="flex justify-between">
                      <span>Komisi Menunggu Review</span>
                      <span className="font-semibold text-[#8F5810]">
                        {formatCurrencyAmount(hubCentricOverview.ledger.group3AffiliateLiability?.affiliatePendingAmount ?? 0, 'IDR')}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Komisi Disetujui / Siap Cair</span>
                      <span className="font-semibold text-[#4D2E87]">
                        {formatCurrencyAmount(hubCentricOverview.ledger.group3AffiliateLiability?.affiliateApprovedAmount ?? 0, 'IDR')}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Komisi Sudah Dibayarkan Pusat</span>
                      <span className="font-semibold text-[#28643B]">
                        {formatCurrencyAmount(hubCentricOverview.ledger.group3AffiliateLiability?.affiliatePaidOutAmount ?? 0, 'IDR')}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-[#E2D9F7] pt-1.5 font-bold text-[#4D2E87]">
                      <span>Potongan dari Margin Hub</span>
                      <span>
                        {formatCurrencyAmount(hubCentricOverview.metrics?.affiliateCommissionDeductedFromHubTotal ?? 0, 'IDR')}
                      </span>
                    </div>
                    {hubCentricOverview.ledger.group3AffiliateLiability?.affiliateBudgetCapIdr != null ? (
                      <p className="text-[11px] text-[#4D2E87]">
                        Sisa Pagu Anggaran: {formatCurrencyAmount(hubCentricOverview.ledger.group3AffiliateLiability?.remainingAffiliateBudgetIdr ?? 0, 'IDR')}
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Affiliate Budget Cap & Reservation TTL Controls */}
              {canApprove ? (
                <form
                  onSubmit={handleSaveAffiliateBudget}
                  className="grid gap-3 sm:grid-cols-3 items-end rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 text-xs"
                >
                  <div>
                    <label className="block font-semibold text-[#17211B]">
                      {bi('Pagu Anggaran Komisi Affiliate Pusat (IDR, opsional)', 'HQ Affiliate Commission Budget Cap (IDR, optional)')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={budgetCapInput}
                      onChange={(e) => setBudgetCapInput(e.target.value)}
                      placeholder={bi('Kosongkan jika tanpa batas', 'Leave blank for no cap')}
                      className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#17211B]">
                      {bi('Batas Waktu Reservasi Stok Belum Bayar (Menit)', 'Unpaid Order Stock Reservation TTL (Minutes)')}
                    </label>
                    <input
                      type="number"
                      min={15}
                      max={10080}
                      required
                      value={reservationTtlInput}
                      onChange={(e) => setReservationTtlInput(e.target.value)}
                      className="mt-1 h-9 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 tabular-nums"
                    />
                  </div>
                  <Button type="submit" variant="primary" size="sm" disabled={savingBudgetConfig}>
                    {savingBudgetConfig
                      ? bi('Menyimpan...', 'Saving...')
                      : bi('Simpan Pagu Affiliate & TTL Stok', 'Save Budget Cap & Stock TTL')}
                  </Button>
                </form>
              ) : null}

              {/* Per-Hub Verification & Margin Summary */}
              {Array.isArray(hubCentricOverview.hubsSummary) && hubCentricOverview.hubsSummary.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                        <th className="py-2 pr-3 font-semibold">DGOINKS Hub</th>
                        <th className="py-2 pr-3 font-semibold">Status & Rekening Hub</th>
                        <th className="py-2 pr-3 font-semibold text-right">PO ke Pusat</th>
                        <th className="py-2 pr-3 font-semibold text-right">Penjualan Langsung</th>
                        <th className="py-2 pr-3 font-semibold text-right">HPP Tercatat</th>
                        <th className="py-2 pr-3 font-semibold text-right">Margin Kotor Hub</th>
                        <th className="py-2 font-semibold text-right">Potongan Affiliate</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F2F0]">
                      {hubCentricOverview.hubsSummary.map((hs: any) => (
                        <tr key={hs.partnerId}>
                          <td className="py-2 pr-3">
                            <p className="font-semibold text-[#17211B]">{hs.businessName}</p>
                            <p className="font-mono text-[11px] text-[#5A695E]">{hs.partnerCode}</p>
                          </td>
                          <td className="py-2 pr-3">
                            <StatusBadge
                              tone={
                                hs.paymentVerificationStatus === 'VERIFIED'
                                  ? 'success'
                                  : hs.paymentVerificationStatus === 'REJECTED'
                                    ? 'error'
                                    : 'warning'
                              }
                              label={hs.paymentVerificationStatus}
                            />
                            <p className="mt-0.5 text-[11px] text-[#5A695E]">{hs.maskedPaymentSummary}</p>
                          </td>
                          <td className="py-2 pr-3 text-right">
                            {formatCurrencyAmount(hs.hqProcurementPaidTotal ?? 0, 'IDR')}
                          </td>
                          <td className="py-2 pr-3 text-right font-semibold text-[#1E448A]">
                            {formatCurrencyAmount(hs.directSalesVerifiedTotal ?? 0, 'IDR')}
                          </td>
                          <td className="py-2 pr-3 text-right">
                            {formatCurrencyAmount(hs.recordedCogsTotal ?? 0, 'IDR')}
                          </td>
                          <td className="py-2 pr-3 text-right font-bold text-[#28643B]">
                            {formatCurrencyAmount(hs.grossMarginTotal ?? 0, 'IDR')}
                          </td>
                          <td className="py-2 text-right font-mono text-[#5A695E]">
                            {formatCurrencyAmount(hs.affiliateCommissionDeductedFromHubTotal ?? 0, 'IDR')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </Card>
          ) : null}

          {/* Partner Financial Reports */}
          <Card>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#17211B]">
                  {bi('Laporan Keuangan Mitra', 'Partner Financial Reports')}
                </h3>
                <p className="text-xs text-[#5A695E]">
                  {bi('Data real-time dari Turso dengan ekspor CSV aman anti-formula.', 'Real Turso queries with formula-safe CSV export.')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value as any)}
                  className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 text-xs"
                >
                  <option value="commission_by_partner">{bi('Komisi per Mitra', 'Commissions by Partner')}</option>
                  <option value="wallet_balances">{bi('Saldo Dompet Mitra', 'Partner Wallet Balances')}</option>
                  <option value="settlements">{bi('Riwayat Settlement', 'Settlement History')}</option>
                  <option value="hub_centric_ledger">{bi('Ikhtisar 3 Kelompok Hub-Centric', '3-Group Hub-Centric Ledger')}</option>
                  <option value="hub_margin_summary">{bi('Ringkasan Margin & Rekening Hub', 'Hub Margin & Account Summary')}</option>
                </select>
                {canExport ? (
                  <a
                    href={`/api/enterprise/finance/reports?type=${encodeURIComponent(reportType)}&format=csv`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-[#B9DBA0] bg-[#DDF2C5] px-3 text-xs font-semibold text-[#28643B] hover:bg-[#DBF0D3]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{bi('Unduh CSV', 'Export CSV')}</span>
                  </a>
                ) : null}
              </div>
            </div>

            {reportPreview && reportPreview.rows.length > 0 ? (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                      {reportPreview.headers.map((h) => (
                        <th key={h} className="py-2 pr-3 font-semibold">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F2F0]">
                    {reportPreview.rows.slice(0, 15).map((row, idx) => (
                      <tr key={idx}>
                        {row.map((cell: any, cIdx: number) => (
                          <td key={cIdx} className="py-2 pr-3 tabular-nums text-[#17211B]">
                            {String(cell ?? '-')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-4 text-xs text-[#5A695E]">{bi('Belum ada baris data untuk laporan ini.', 'No data rows available for this report yet.')}</p>
            )}
          </Card>

          {/* Financial Audit Trail */}
          <Card>
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Audit Trail Keuangan Immutabel', 'Immutable Financial Audit Logs')}
            </h3>
            {finAuditLogs.length === 0 ? (
              <p className="mt-3 text-xs text-[#5A695E]">{bi('Belum ada aktivitas keuangan tercatat.', 'No financial audit events logged yet.')}</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#DCE8D0] text-[#5A695E]">
                      <th className="py-2 pr-3 font-semibold">{bi('Waktu', 'Timestamp')}</th>
                      <th className="py-2 pr-3 font-semibold">{bi('Aktor', 'Actor')}</th>
                      <th className="py-2 pr-3 font-semibold">{bi('Aksi', 'Action')}</th>
                      <th className="py-2 pr-3 font-semibold">{bi('Tabel', 'Target')}</th>
                      <th className="py-2 font-semibold text-right">{bi('Nominal', 'Amount')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F2F0]">
                    {finAuditLogs.slice(0, 20).map((log) => (
                      <tr key={log.id}>
                        <td className="py-2 pr-3 text-[#5A695E]">{String(log.createdAt).slice(0, 16).replace('T', ' ')}</td>
                        <td className="py-2 pr-3 text-[#17211B]">{log.actorEmail ?? 'System'}</td>
                        <td className="py-2 pr-3 font-mono font-semibold text-[#28643B]">{log.action}</td>
                        <td className="py-2 pr-3 text-[#5A695E]">{log.targetTable}</td>
                        <td className="py-2 text-right tabular-nums">
                          {log.amount != null ? formatCurrencyAmount(log.amount, log.currency ?? 'IDR') : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
