import {
  AlertTriangle,
  Banknote,
  BarChart3,
  Bell,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  HelpCircle,
  History,
  LayoutDashboard,
  MapPin,
  Package,
  Plus,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  Truck,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatOrderStatusLabel,
  formatPaymentMethodLabel,
  formatPaymentStatusLabel,
  orderStatusTone,
  paymentStatusTone,
} from '../../shared/commerce';
import {
  formatCurrencyAmount,
  type AppRoute,
  type AuthenticatedUser,
} from '../../shared/ecosystem';
import { formatFulfillmentStatusLabel } from '../../shared/operations';
import {
  formatFulfillmentSourceLabel,
  formatResellerStockPoStatusLabel,
  formatStockOwnerTypeLabel,
  type FulfillmentSourceType,
} from '../../shared/resellerHybrid';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { SelectField, TextField } from '../ui/FormFields';
import { EmptyState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';
import { DigitalMemberCard } from './DigitalMemberCard';

type ResellerMenuTab =
  | 'dashboard'
  | 'profil'
  | 'penjualan'
  | 'pengadaan'
  | 'dropship'
  | 'keuangan'
  | 'layanan';

interface ResellerDashboardData {
  metrics: {
    totalSalesAmount: number;
    totalOrdersCount: number;
    activeOrdersCount: number;
    ownStockUnitsAvailable: number;
    ownStockUnitsReserved: number;
    ownStockUnitsIncoming: number;
    ownStockSalesAmount: number;
    dropshipSalesAmount: number;
    estimatedGrossProfit: number;
    customerCount: number;
    stockPoCount: number;
    pendingStockPoCount: number;
  };
  commissionPolicyActive: boolean;
  resellerWarehouse: { id: string; name: string };
  recentOrders: any[];
}

interface ResellerCatalogSku {
  productId: string;
  variantId: string | null;
  variantKey: string;
  variantName: string | null;
  sku: string | null;
  name: string;
  categoryName: string | null;
  unitLabel: string | null;
  imageUrl: string | null;
  currency: string;
  pricingRule: {
    id: string;
    companyBasePrice: number | null;
    resellerSpecialPrice: number | null;
    recommendedRetailPrice: number | null;
    minSellingPrice: number | null;
    maxSellingPrice: number | null;
    isActive: boolean;
  } | null;
  ownStock: {
    warehouseId: string;
    warehouseName: string;
    availableQty: number;
  };
  procurementSources: Array<{
    warehouseId: string;
    warehouseName: string;
    warehouseType: string;
    cityProvince: string | null;
    partnerCode: string | null;
    availableQty: number;
  }>;
  dropshipSources: Array<{
    sourceType: 'dropship_hub' | 'dropship_central';
    warehouseId: string;
    warehouseName: string;
    warehouseType: string;
    cityProvince: string | null;
    availableQty: number;
    etaLabel: string;
  }>;
}

interface ResellerCustomerRow {
  id: string;
  fullName: string;
  phoneWhatsapp: string;
  email: string | null;
  streetLine: string;
  district: string | null;
  city: string;
  province: string;
  postalCode: string | null;
  notes: string | null;
  createdAt: string;
}

interface HybridCartLine {
  lineKey: string;
  sku: ResellerCatalogSku;
  quantity: number;
  fulfillmentSourceType: FulfillmentSourceType;
  warehouseId: string;
  warehouseLabel: string;
  actualSellingPrice: number;
  shippingFeeForSource: number;
  etaLabel: string;
  previousSourceType?: FulfillmentSourceType | null;
  previousWarehouseId?: string | null;
  previousUnitSellingPrice?: number | null;
  previousShippingFee?: number | null;
  previousEtaLabel?: string | null;
}

interface SourceWarning {
  lineKey: string;
  productName: string;
  reasons: string[];
}

interface ResellerHybridWorkspaceProps {
  user: AuthenticatedUser;
  onNavigate: (route: AppRoute) => void;
  onUserUpdated?: (user: AuthenticatedUser) => void;
  onPublicDataChanged?: () => Promise<void>;
}

export function ResellerHybridWorkspace({
  user,
  onNavigate,
  onUserUpdated,
  onPublicDataChanged,
}: ResellerHybridWorkspaceProps) {
  const { language, bi } = useLocalizedCopy();
  const [menu, setMenu] = useState<ResellerMenuTab>('dashboard');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  // Core data stores (all fetched from real Turso endpoints)
  const [dashboard, setDashboard] = useState<ResellerDashboardData | null>(null);
  const [catalog, setCatalog] = useState<ResellerCatalogSku[]>([]);
  const [customers, setCustomers] = useState<ResellerCustomerRow[]>([]);
  const [stockOrders, setStockOrders] = useState<any[]>([]);
  const [inventoryRows, setInventoryRows] = useState<any[]>([]);
  const [movementRows, setMovementRows] = useState<any[]>([]);
  const [salesOrders, setSalesOrders] = useState<any[]>([]);
  const [financeData, setFinanceData] = useState<any | null>(null);
  const [servicesData, setServicesData] = useState<any | null>(null);

  // Sub-tabs within menus
  const [salesSubTab, setSalesSubTab] = useState<'pos' | 'customers' | 'history'>('pos');
  const [procSubTab, setProcSubTab] = useState<'buy' | 'po_history' | 'my_stock' | 'mutations'>('buy');
  const [dropshipSubTab, setDropshipSubTab] = useState<'create' | 'active' | 'addresses' | 'history'>('create');

  // Profile & bank account form
  const [bankName, setBankName] = useState(user.partnerProfile?.bankName ?? '');
  const [bankAccountNumber, setBankAccountNumber] = useState(
    user.partnerProfile?.bankAccountNumber ?? ''
  );
  const [bankAccountHolder, setBankAccountHolder] = useState(
    user.partnerProfile?.bankAccountHolder ?? ''
  );
  const [publicAddress, setPublicAddress] = useState(user.partnerProfile?.publicAddress ?? '');
  const [operatingHours, setOperatingHours] = useState(user.partnerProfile?.operatingHours ?? '');
  const [savingProfile, setSavingProfile] = useState(false);

  // Customer create form
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custStreet, setCustStreet] = useState('');
  const [custDistrict, setCustDistrict] = useState('');
  const [custCity, setCustCity] = useState('');
  const [custProvince, setCustProvince] = useState('');
  const [custPostal, setCustPostal] = useState('');
  const [savingCustomer, setSavingCustomer] = useState(false);

  // Own-Stock PO builder
  const [poSourceWhId, setPoSourceWhId] = useState('');
  const [poLines, setPoLines] = useState<Array<{ sku: ResellerCatalogSku; quantity: number }>>([]);
  const [poNotes, setPoNotes] = useState('');
  const [poPaymentRefDrafts, setPoPaymentRefDrafts] = useState<Record<string, string>>({});
  const [submittingPo, setSubmittingPo] = useState(false);

  // Hybrid POS / Dropship Cart Builder
  const [cartLines, setCartLines] = useState<HybridCartLine[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [recipName, setRecipName] = useState('');
  const [recipPhone, setRecipPhone] = useState('');
  const [recipStreet, setRecipStreet] = useState('');
  const [recipCity, setRecipCity] = useState('');
  const [recipProvince, setRecipProvince] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('bank_transfer');
  const [orderNotes, setOrderNotes] = useState('');
  const [pendingWarnings, setPendingWarnings] = useState<SourceWarning[] | null>(null);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [selectedOrderDetail, setSelectedOrderDetail] = useState<any | null>(null);

  const loadAllResellerData = useCallback(async () => {
    setLoading(true);
    try {
      const [dashRes, catRes, custRes, poRes, invRes, movRes, ordRes, finRes, srvRes] =
        await Promise.all([
          apiFetch('/api/reseller/dashboard', { credentials: 'same-origin' }),
          apiFetch('/api/reseller/catalog', { credentials: 'same-origin' }),
          apiFetch('/api/reseller/customers', { credentials: 'same-origin' }),
          apiFetch('/api/reseller/stock-orders', { credentials: 'same-origin' }),
          apiFetch('/api/reseller/inventory', { credentials: 'same-origin' }),
          apiFetch('/api/reseller/inventory/movements', { credentials: 'same-origin' }),
          apiFetch('/api/reseller/orders', { credentials: 'same-origin' }),
          apiFetch('/api/reseller/finance', { credentials: 'same-origin' }),
          apiFetch('/api/reseller/services', { credentials: 'same-origin' }),
        ]);

      const [dashJ, catJ, custJ, poJ, invJ, movJ, ordJ, finJ, srvJ] = await Promise.all([
        dashRes.json(),
        catRes.json(),
        custRes.json(),
        poRes.json(),
        invRes.json(),
        movRes.json(),
        ordRes.json(),
        finRes.json(),
        srvRes.json(),
      ]);

      if (dashRes.ok) setDashboard(dashJ);
      const catItems: ResellerCatalogSku[] = Array.isArray(catJ.items) ? catJ.items : [];
      setCatalog(catItems);
      if (!poSourceWhId && catItems[0]?.procurementSources[0]) {
        setPoSourceWhId(catItems[0].procurementSources[0].warehouseId);
      }
      setCustomers(Array.isArray(custJ.items) ? custJ.items : []);
      setStockOrders(Array.isArray(poJ.items) ? poJ.items : []);
      setInventoryRows(Array.isArray(invJ.items) ? invJ.items : []);
      setMovementRows(Array.isArray(movJ.items) ? movJ.items : []);
      setSalesOrders(Array.isArray(ordJ.items) ? ordJ.items : []);
      if (finRes.ok) setFinanceData(finJ);
      if (srvRes.ok) setServicesData(srvJ);
    } finally {
      setLoading(false);
    }
  }, [poSourceWhId]);

  useEffect(() => {
    loadAllResellerData();
  }, [loadAllResellerData]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/reseller/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          bankName,
          bankAccountNumber,
          bankAccountHolder,
          publicAddress,
          operatingHours,
        }),
      });
      const data = await res.json();
      setFeedback({
        tone: res.ok ? 'ok' : 'err',
        text: data.message ?? bi('Profil diperbarui.', 'Profile updated.'),
      });
      if (res.ok && data.user && onUserUpdated) {
        onUserUpdated(data.user);
      }
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCustomer(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/reseller/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          fullName: custName,
          phoneWhatsapp: custPhone,
          email: custEmail,
          streetLine: custStreet,
          district: custDistrict,
          city: custCity,
          province: custProvince,
          postalCode: custPostal,
        }),
      });
      const data = await res.json();
      setFeedback({
        tone: res.ok ? 'ok' : 'err',
        text: data.message ?? bi('Pelanggan disimpan.', 'Customer saved.'),
      });
      if (res.ok) {
        setCustName('');
        setCustPhone('');
        setCustEmail('');
        setCustStreet('');
        setCustDistrict('');
        setCustCity('');
        setCustProvince('');
        setCustPostal('');
        await loadAllResellerData();
      }
    } finally {
      setSavingCustomer(false);
    }
  };

  // Own-Stock PO Actions
  const addSkuToPo = (sku: ResellerCatalogSku) => {
    if (!sku.pricingRule?.isActive || !sku.pricingRule.resellerSpecialPrice) {
      setFeedback({
        tone: 'err',
        text: bi(
          `Kebijakan harga reseller untuk "${sku.name}" belum dikonfigurasi admin.`,
          `Admin reseller pricing policy for "${sku.name}" is not configured yet.`
        ),
      });
      return;
    }
    setPoLines((prev) => {
      const existing = prev.find(
        (l) => l.sku.productId === sku.productId && l.sku.variantKey === sku.variantKey
      );
      if (existing) {
        return prev.map((l) =>
          l.sku.productId === sku.productId && l.sku.variantKey === sku.variantKey
            ? { ...l, quantity: l.quantity + 1 }
            : l
        );
      }
      return [...prev, { sku, quantity: 1 }];
    });
  };

  const submitStockPo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!poSourceWhId || poLines.length === 0) return;
    setSubmittingPo(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/reseller/stock-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          sourceWarehouseId: poSourceWhId,
          notes: poNotes,
          items: poLines.map((l) => ({
            productId: l.sku.productId,
            variantId: l.sku.variantId,
            quantity: l.quantity,
          })),
        }),
      });
      const data = await res.json();
      setFeedback({
        tone: res.ok ? 'ok' : 'err',
        text: data.message ?? bi('PO Stok dibuat.', 'Stock PO created.'),
      });
      if (res.ok) {
        setPoLines([]);
        setPoNotes('');
        setProcSubTab('po_history');
        await loadAllResellerData();
        if (onPublicDataChanged) await onPublicDataChanged();
      }
    } finally {
      setSubmittingPo(false);
    }
  };

  const handleSubmitPoPaymentRef = async (poId: string) => {
    const ref = (poPaymentRefDrafts[poId] ?? '').trim();
    if (ref.length < 3) {
      setFeedback({
        tone: 'err',
        text: bi('Masukkan referensi transfer minimal 3 karakter.', 'Enter at least 3 chars for payment ref.'),
      });
      return;
    }
    const res = await apiFetch(`/api/reseller/stock-orders/${poId}/payment-reference`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ paymentReference: ref }),
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message });
    if (res.ok) await loadAllResellerData();
  };

  const handleConfirmPoReceipt = async (poId: string) => {
    const res = await apiFetch(`/api/reseller/stock-orders/${poId}/confirm-receipt`, {
      method: 'POST',
      credentials: 'same-origin',
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message });
    if (res.ok) {
      await loadAllResellerData();
      if (onPublicDataChanged) await onPublicDataChanged();
    }
  };

  // Hybrid / Dropship Cart Actions
  const addSkuToCart = (sku: ResellerCatalogSku, preferDropshipOnly = false) => {
    const rule = sku.pricingRule;
    if (
      !rule ||
      !rule.isActive ||
      rule.resellerSpecialPrice == null ||
      rule.minSellingPrice == null ||
      rule.maxSellingPrice == null
    ) {
      setFeedback({
        tone: 'err',
        text: bi(
          `Kebijakan harga 3-lapis untuk "${sku.name}" belum dilengkapi admin.`,
          `3-tier pricing rule for "${sku.name}" is incomplete.`
        ),
      });
      return;
    }

    const canOwn = !preferDropshipOnly && sku.ownStock.availableQty > 0;
    const defaultDropship =
      sku.dropshipSources.find((d) => d.availableQty > 0) ?? sku.dropshipSources[0] ?? null;

    if (!canOwn && !defaultDropship) {
      setFeedback({
        tone: 'err',
        text: bi(`Belum ada sumber gudang aktif untuk "${sku.name}".`, `No fulfillment warehouse available for "${sku.name}".`),
      });
      return;
    }

    const sourceType: FulfillmentSourceType = canOwn
      ? 'reseller_own_stock'
      : defaultDropship!.sourceType;
    const whId = canOwn ? sku.ownStock.warehouseId : defaultDropship!.warehouseId;
    const whLabel = canOwn ? sku.ownStock.warehouseName : defaultDropship!.warehouseName;
    const etaLabel = canOwn ? 'Langsung / Pengiriman Reseller' : defaultDropship!.etaLabel;
    const defaultPrice = rule.recommendedRetailPrice ?? rule.minSellingPrice;
    const lineKey = `${sku.productId}::${sku.variantKey}`;

    setCartLines((prev) => {
      const ex = prev.find((c) => c.lineKey === lineKey);
      if (ex) {
        return prev.map((c) => (c.lineKey === lineKey ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [
        ...prev,
        {
          lineKey,
          sku,
          quantity: 1,
          fulfillmentSourceType: sourceType,
          warehouseId: whId,
          warehouseLabel: whLabel,
          actualSellingPrice: defaultPrice,
          shippingFeeForSource: sourceType === 'reseller_own_stock' ? 0 : 12000,
          etaLabel,
        },
      ];
    });
    setPendingWarnings(null);
  };

  const changeCartLineSource = (
    lineKey: string,
    newSourceType: FulfillmentSourceType,
    newWarehouseId: string,
    newWarehouseLabel: string,
    newEtaLabel: string,
    newShippingFee: number
  ) => {
    setCartLines((prev) =>
      prev.map((line) => {
        if (line.lineKey !== lineKey) return line;
        return {
          ...line,
          previousSourceType: line.previousSourceType ?? line.fulfillmentSourceType,
          previousWarehouseId: line.previousWarehouseId ?? line.warehouseId,
          previousUnitSellingPrice: line.previousUnitSellingPrice ?? line.actualSellingPrice,
          previousShippingFee: line.previousShippingFee ?? line.shippingFeeForSource,
          previousEtaLabel: line.previousEtaLabel ?? line.etaLabel,
          fulfillmentSourceType: newSourceType,
          warehouseId: newWarehouseId,
          warehouseLabel: newWarehouseLabel,
          etaLabel: newEtaLabel,
          shippingFeeForSource: newShippingFee,
        };
      })
    );
    setPendingWarnings(null);
  };

  const submitHybridOrder = async (confirmSourceChanges = false) => {
    if (cartLines.length === 0) return;
    setSubmittingOrder(true);
    setFeedback(null);
    try {
      const payload = {
        resellerCustomerId: selectedCustomerId || undefined,
        recipientName: !selectedCustomerId ? recipName : undefined,
        phoneWhatsapp: !selectedCustomerId ? recipPhone : undefined,
        streetLine: !selectedCustomerId ? recipStreet : undefined,
        city: !selectedCustomerId ? recipCity : undefined,
        province: !selectedCustomerId ? recipProvince : undefined,
        paymentMethod,
        notes: orderNotes,
        confirmSourceChanges,
        items: cartLines.map((c) => ({
          productId: c.sku.productId,
          variantId: c.sku.variantId,
          quantity: c.quantity,
          fulfillmentSourceType: c.fulfillmentSourceType,
          warehouseId: c.warehouseId,
          actualSellingPrice: c.actualSellingPrice,
          shippingFeeForSource: c.shippingFeeForSource,
          etaLabel: c.etaLabel,
          previousSourceType: c.previousSourceType,
          previousWarehouseId: c.previousWarehouseId,
          previousUnitSellingPrice: c.previousUnitSellingPrice,
          previousShippingFee: c.previousShippingFee,
          previousEtaLabel: c.previousEtaLabel,
        })),
      };

      const res = await apiFetch('/api/reseller/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (res.status === 409 && data.evaluation?.requiresSourceChangeConfirmation) {
        setPendingWarnings(data.evaluation.sourceChangeWarnings ?? []);
        setFeedback({
          tone: 'err',
          text: data.message,
        });
        return;
      }

      setFeedback({
        tone: res.ok ? 'ok' : 'err',
        text: data.message ?? bi('Pesanan diproses.', 'Order processed.'),
      });

      if (res.ok) {
        setCartLines([]);
        setPendingWarnings(null);
        setOrderNotes('');
        await loadAllResellerData();
        if (onPublicDataChanged) await onPublicDataChanged();
      }
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleOpenOrderDetail = async (orderId: string) => {
    const res = await apiFetch(`/api/reseller/orders/${orderId}`, { credentials: 'same-origin' });
    const data = await res.json();
    if (res.ok && data.order) {
      setSelectedOrderDetail(data.order);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    const res = await apiFetch(`/api/reseller/orders/${orderId}/cancel`, {
      method: 'POST',
      credentials: 'same-origin',
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message });
    if (res.ok) {
      setSelectedOrderDetail(null);
      await loadAllResellerData();
      if (onPublicDataChanged) await onPublicDataChanged();
    }
  };

  const navMenus: Array<{ id: ResellerMenuTab; label: string; Icon: typeof LayoutDashboard }> = [
    { id: 'dashboard', label: bi('Dashboard', 'Dashboard'), Icon: LayoutDashboard },
    { id: 'profil', label: bi('Profil & Kemitraan', 'Profile & Partnership'), Icon: UserCheck },
    { id: 'penjualan', label: bi('Penjualan', 'Sales & POS'), Icon: ShoppingCart },
    { id: 'pengadaan', label: bi('Pengadaan & Inventaris', 'Procurement & Stock'), Icon: Boxes },
    { id: 'dropship', label: bi('Dropship', 'Dropship'), Icon: Truck },
    { id: 'keuangan', label: bi('Keuangan', 'Finance'), Icon: Banknote },
    { id: 'layanan', label: bi('Layanan', 'Services'), Icon: HelpCircle },
  ];

  // Computed live POS summary
  const cartSubtotal = cartLines.reduce(
    (s, l) => s + l.actualSellingPrice * l.quantity,
    0
  );
  const cartShippingByWh = new Map<string, number>();
  for (const l of cartLines) {
    cartShippingByWh.set(
      l.warehouseId,
      Math.max(cartShippingByWh.get(l.warehouseId) ?? 0, l.shippingFeeForSource)
    );
  }
  const cartShipping = Array.from(cartShippingByWh.values()).reduce((s, v) => s + v, 0);
  const cartGrossProfit = cartLines.reduce((s, l) => {
    const cost = l.sku.pricingRule?.resellerSpecialPrice ?? 0;
    return s + (l.actualSellingPrice - cost) * l.quantity;
  }, 0);

  const dropshipOrders = salesOrders.filter(
    (o) => o.fulfillmentMode === 'dropship' || o.fulfillmentMode === 'hybrid'
  );
  const activeDropshipOrders = dropshipOrders.filter(
    (o) => !['completed', 'cancelled', 'returned'].includes(o.orderStatus)
  );

  // Source warehouse options across procurement
  const allProcurementWarehouses = Array.from(
    new Map(
      catalog.flatMap((c) => c.procurementSources).map((s) => [s.warehouseId, s])
    ).values()
  );

  return (
    <div className="space-y-5" data-testid="dashboard-reseller">
      {/* Top Identity Strip */}
      <Card padding="md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[#28643B]">
              {bi('Reseller Hybrid DGOINKS', 'DGOINKS Hybrid Reseller')} ·{' '}
              <span className="font-mono">{user.memberId}</span>
              {user.partnerProfile?.partnerCode ? ` · ${user.partnerProfile.partnerCode}` : ''}
            </p>
            <h2 className="font-display text-xl font-bold text-[#17211B]">
              {user.partnerProfile?.businessName}
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="success" label={bi('Reseller Aktif', 'Active Reseller')} />
            {dashboard?.resellerWarehouse ? (
              <span className="rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 py-1 text-[11px] font-medium text-[#5A695E]">
                {dashboard.resellerWarehouse.name}
              </span>
            ) : null}
          </div>
        </div>

        {/* 7-Menu Navigation */}
        <nav
          aria-label={bi('Menu Dashboard Reseller', 'Reseller Dashboard Navigation')}
          className="mt-4 flex flex-wrap gap-1 rounded-[12px] bg-[#F1F3F2] p-1"
        >
          {navMenus.map(({ id, label, Icon }) => {
            const active = menu === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setMenu(id);
                  setFeedback(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-[9px] px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                    : 'text-[#5A695E] hover:text-[#17211B]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </Card>

      {feedback ? (
        <div
          role="status"
          className={`rounded-[12px] border px-4 py-3 text-xs font-medium ${
            feedback.tone === 'ok'
              ? 'border-[#B9DBA0] bg-[#DDF2C5] text-[#28643B]'
              : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {loading ? <LoadingState rows={4} /> : null}

      {/* ===================================================================== */}
      {/* 1. DASHBOARD                                                          */}
      {/* ===================================================================== */}
      {!loading && menu === 'dashboard' && dashboard ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">
                {bi('TOTAL PENJUALAN', 'TOTAL SALES')}
              </p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#17211B]">
                {formatCurrencyAmount(dashboard.metrics.totalSalesAmount, 'IDR')}
              </p>
              <p className="mt-0.5 text-[11px] text-[#5A695E] tabular-nums">
                {dashboard.metrics.totalOrdersCount} {bi('pesanan tercatat', 'recorded orders')}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">
                {bi('PESANAN BERJALAN', 'ACTIVE ORDERS')}
              </p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#2D5AB8]">
                {dashboard.metrics.activeOrdersCount}
              </p>
              <p className="mt-0.5 text-[11px] text-[#5A695E] tabular-nums">
                {dashboard.metrics.pendingStockPoCount} {bi('PO stok aktif', 'active stock POs')}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">
                {bi('STOK MILIK RESELLER', 'RESELLER OWN STOCK')}
              </p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#28643B]">
                {dashboard.metrics.ownStockUnitsAvailable}
              </p>
              <p className="mt-0.5 text-[11px] text-[#5A695E] tabular-nums">
                {dashboard.metrics.ownStockUnitsReserved} {bi('reservasi', 'resv')} ·{' '}
                {dashboard.metrics.ownStockUnitsIncoming} {bi('menunggu tiba', 'incoming')}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">
                {bi('ESTIMASI KEUNTUNGAN KOTOR', 'ESTIMATED GROSS PROFIT')}
              </p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#28643B]">
                {formatCurrencyAmount(dashboard.metrics.estimatedGrossProfit, 'IDR')}
              </p>
              <p className="mt-0.5 text-[11px] text-[#5A695E]">
                {bi('Selisih harga jual vs harga reseller', 'Retail vs partner price spread')}
              </p>
            </Card>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">
                {bi('PENJUALAN OWN STOCK', 'OWN STOCK SALES')}
              </p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#17211B]">
                {formatCurrencyAmount(dashboard.metrics.ownStockSalesAmount, 'IDR')}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">
                {bi('PENJUALAN DROPSHIP', 'DROPSHIP SALES')}
              </p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#17211B]">
                {formatCurrencyAmount(dashboard.metrics.dropshipSalesAmount, 'IDR')}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">
                {bi('PELANGGAN TERDAFTAR', 'CUSTOMERS')}
              </p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#17211B]">
                {dashboard.metrics.customerCount}
              </p>
            </Card>
          </div>

          <Card padding="lg">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Aksi Cepat & Pesanan Terbaru', 'Quick Actions & Recent Orders')}
              </h3>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" size="sm" onClick={() => setMenu('penjualan')}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{bi('Buat Pesanan Hybrid / POS', 'Create Hybrid / POS Order')}</span>
                </Button>
                <Button variant="outline" size="sm" onClick={() => setMenu('pengadaan')}>
                  <span>{bi('Beli Own Stock', 'Buy Own Stock')}</span>
                </Button>
                <Button variant="outline" size="sm" onClick={() => setMenu('dropship')}>
                  <span>{bi('Buat Dropship', 'Create Dropship')}</span>
                </Button>
              </div>
            </div>

            {dashboard.recentOrders.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title={bi('Belum Ada Transaksi Penjualan Reseller', 'No Reseller Sales Yet')}
                  description={bi(
                    'Mulai transaksi Own Stock, Dropship, atau gabungan Hybrid melalui menu Penjualan.',
                    'Start an Own Stock, Dropship, or Hybrid order from the Sales & POS tab.'
                  )}
                />
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAFFF4] text-[#5A695E]">
                    <tr>
                      <th className="px-3 py-2">{bi('No. Pesanan', 'Order #')}</th>
                      <th className="px-3 py-2">{bi('Penerima', 'Recipient')}</th>
                      <th className="px-3 py-2">{bi('Metode', 'Mode')}</th>
                      <th className="px-3 py-2 text-right">{bi('Total', 'Total')}</th>
                      <th className="px-3 py-2 text-right">{bi('Est. Laba Kotor', 'Est. Gross Profit')}</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE8D0]">
                    {dashboard.recentOrders.map((o) => (
                      <tr key={o.id}>
                        <td className="px-3 py-2.5 font-mono font-semibold">{o.orderNumber}</td>
                        <td className="px-3 py-2.5">{o.guestName ?? '-'}</td>
                        <td className="px-3 py-2.5 uppercase font-medium text-[#28643B]">
                          {o.fulfillmentMode ?? 'own_stock'}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-semibold">
                          {formatCurrencyAmount(o.totalAmount, o.currency)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-[#28643B]">
                          {formatCurrencyAmount(o.estimatedGrossProfit ?? 0, o.currency)}
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusBadge
                            tone={orderStatusTone(o.orderStatus)}
                            label={formatOrderStatusLabel(o.orderStatus, language)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* 2. PROFIL DAN KEMITRAAN                                               */}
      {/* ===================================================================== */}
      {!loading && menu === 'profil' ? (
        <div className="space-y-5">
          <DigitalMemberCard user={user} onNavigate={onNavigate} />

          <Card padding="lg">
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Profil Kemitraan & Data Rekening Reseller', 'Partnership Profile & Bank Account')}
            </h3>
            <p className="mt-0.5 text-xs text-[#5A695E]">
              {bi(
                'Status kemitraan hanya dapat diubah oleh administrator. Data rekening hanya digunakan apabila penyelesaian pembayaran atau komisi diaktifkan oleh perusahaan.',
                'Partnership status is managed solely by administrators. Bank details are used only when settlements or ratified commissions are enabled.'
              )}
            </p>
            <form onSubmit={handleSaveProfile} className="mt-4 grid gap-3 sm:grid-cols-2">
              <TextField
                id="rsl-bank-name"
                label={bi('Nama Bank / E-Wallet Resmi', 'Bank Name')}
                placeholder="BCA / Mandiri / BRI"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
              />
              <TextField
                id="rsl-bank-no"
                label={bi('Nomor Rekening', 'Account Number')}
                placeholder="1234567890"
                value={bankAccountNumber}
                onChange={(e) => setBankAccountNumber(e.target.value)}
              />
              <TextField
                id="rsl-bank-holder"
                label={bi('Nama Pemilik Rekening', 'Account Holder Name')}
                value={bankAccountHolder}
                onChange={(e) => setBankAccountHolder(e.target.value)}
              />
              <TextField
                id="rsl-hours"
                label={bi('Jam Operasional Toko', 'Store Operating Hours')}
                placeholder="Senin–Sabtu 09:00–17:00"
                value={operatingHours}
                onChange={(e) => setOperatingHours(e.target.value)}
              />
              <div className="sm:col-span-2">
                <TextField
                  id="rsl-address"
                  label={bi('Alamat Operasional Reseller', 'Reseller Operational Address')}
                  value={publicAddress}
                  onChange={(e) => setPublicAddress(e.target.value)}
                />
              </div>
              <div className="sm:col-span-2 flex justify-end">
                <Button type="submit" variant="primary" size="sm" disabled={savingProfile}>
                  {savingProfile ? bi('Menyimpan...', 'Saving...') : bi('Simpan Profil & Rekening', 'Save Profile & Bank Details')}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* 3. PENJUALAN (POS / HYBRID / PELANGGAN / RIWAYAT)                    */}
      {/* ===================================================================== */}
      {!loading && menu === 'penjualan' ? (
        <div className="space-y-5">
          <div className="inline-flex max-w-full overflow-x-auto rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-1 text-xs">
            {(
              [
                ['pos', bi('POS / Buat Pesanan Hybrid', 'POS / Hybrid Order Builder')],
                ['customers', bi(`Daftar Pelanggan (${customers.length})`, `Customers (${customers.length})`)],
                ['history', bi(`Riwayat Penjualan (${salesOrders.length})`, `Sales History (${salesOrders.length})`)],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSalesSubTab(k)}
                className={`whitespace-nowrap rounded-[8px] px-3 py-1.5 font-semibold cursor-pointer ${
                  salesSubTab === k ? 'bg-[#DDF2C5] text-[#28643B]' : 'text-[#5A695E]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {salesSubTab === 'pos' ? (
            <div className="grid gap-5 lg:grid-cols-12">
              {/* Product picker */}
              <div className="lg:col-span-6 space-y-3">
                <Card padding="md">
                  <h3 className="font-display text-sm font-bold text-[#17211B]">
                    {bi('Pilih Produk Katalog & Sumber Stok', 'Select Catalog SKUs')}
                  </h3>
                  <div className="mt-3 space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                    {catalog.map((sku) => {
                      const rule = sku.pricingRule;
                      const isPriced =
                        rule?.isActive &&
                        rule.resellerSpecialPrice != null &&
                        rule.minSellingPrice != null &&
                        rule.maxSellingPrice != null;
                      return (
                        <div
                          key={`${sku.productId}::${sku.variantKey}`}
                          className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 text-xs space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-semibold text-[#17211B]">
                                {sku.name} {sku.variantName ? `(${sku.variantName})` : ''}
                              </p>
                              <p className="font-mono text-[11px] text-[#5A695E]">{sku.sku ?? '-'}</p>
                            </div>
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={!isPriced}
                              onClick={() => addSkuToCart(sku, false)}
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{bi('Tambah', 'Add')}</span>
                            </Button>
                          </div>

                          {isPriced ? (
                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] tabular-nums">
                              <span className="text-[#28643B] font-semibold">
                                {bi('Harga Reseller:', 'Partner:')}{' '}
                                {formatCurrencyAmount(rule!.resellerSpecialPrice!, sku.currency)}
                              </span>
                              <span className="text-[#5A695E]">
                                {bi('Rentang Jual:', 'Allowed Sell:')}{' '}
                                {formatCurrencyAmount(rule!.minSellingPrice!, sku.currency)} –{' '}
                                {formatCurrencyAmount(rule!.maxSellingPrice!, sku.currency)}
                              </span>
                            </div>
                          ) : (
                            <p className="text-[11px] text-[#8F5810]">
                              {bi('Kebijakan harga reseller 3-lapis belum dikonfigurasi admin.', 'Admin 3-tier pricing rule not configured.')}
                            </p>
                          )}

                          <div className="flex flex-wrap gap-2 text-[11px] text-[#5A695E] tabular-nums">
                            <span>
                              Own Stock: <strong>{sku.ownStock.availableQty}</strong>
                            </span>
                            {sku.dropshipSources.map((d) => (
                              <span key={d.warehouseId}>
                                · {d.warehouseName}: <strong>{d.availableQty}</strong>
                              </span>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Card>
              </div>

              {/* Hybrid Cart & Checkout */}
              <div className="lg:col-span-6 space-y-4">
                <Card padding="md">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-bold text-[#17211B]">
                      {bi('Keranjang Hybrid (1 Sumber Pemenuhan / Item)', 'Hybrid Cart (1 Source Per Item)')}
                    </h3>
                    <span className="text-[11px] font-medium text-[#28643B] tabular-nums">
                      {cartLines.length} item
                    </span>
                  </div>

                  {cartLines.length === 0 ? (
                    <p className="mt-3 text-xs text-[#5A695E]">
                      {bi(
                        'Tambahkan produk di sebelah kiri. Setiap item dapat memilih Own Stock atau Dropship Hub/Gudang Pusat dalam 1 pesanan.',
                        'Add products from the catalog. Each line picks Own Stock, Hub Dropship, or Central Dropship inside a single order.'
                      )}
                    </p>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {cartLines.map((line) => {
                        const r = line.sku.pricingRule!;
                        return (
                          <div
                            key={line.lineKey}
                            className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 text-xs space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <p className="font-semibold text-[#17211B]">
                                  {line.sku.name} {line.sku.variantName ? `(${line.sku.variantName})` : ''}
                                </p>
                                <p className="text-[11px] text-[#5A695E]">
                                  {formatFulfillmentSourceLabel(line.fulfillmentSourceType, language)} ·{' '}
                                  {line.etaLabel}
                                </p>
                              </div>
                              <button
                                type="button"
                                aria-label={bi('Hapus item', 'Remove item')}
                                onClick={() =>
                                  setCartLines((p) => p.filter((x) => x.lineKey !== line.lineKey))
                                }
                                className="text-[#9F303F] p-1 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>

                            <div className="grid gap-2 sm:grid-cols-3">
                              <div>
                                <label className="block text-[11px] text-[#5A695E]">
                                  {bi('Sumber Pemenuhan *', 'Fulfillment Source *')}
                                </label>
                                <select
                                  value={`${line.fulfillmentSourceType}::${line.warehouseId}`}
                                  onChange={(e) => {
                                    const [srcType, whId] = e.target.value.split('::');
                                    if (srcType === 'reseller_own_stock') {
                                      changeCartLineSource(
                                        line.lineKey,
                                        'reseller_own_stock',
                                        line.sku.ownStock.warehouseId,
                                        line.sku.ownStock.warehouseName,
                                        'Langsung / Pengiriman Reseller',
                                        0
                                      );
                                    } else {
                                      const ds = line.sku.dropshipSources.find(
                                        (d) => d.warehouseId === whId
                                      );
                                      if (ds) {
                                        changeCartLineSource(
                                          line.lineKey,
                                          ds.sourceType,
                                          ds.warehouseId,
                                          ds.warehouseName,
                                          ds.etaLabel,
                                          ds.sourceType === 'dropship_hub' ? 12000 : 18000
                                        );
                                      }
                                    }
                                  }}
                                  className="mt-0.5 h-8 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs"
                                >
                                  <option value={`reseller_own_stock::${line.sku.ownStock.warehouseId}`}>
                                    Own Stock ({line.sku.ownStock.availableQty})
                                  </option>
                                  {line.sku.dropshipSources.map((d) => (
                                    <option
                                      key={d.warehouseId}
                                      value={`${d.sourceType}::${d.warehouseId}`}
                                    >
                                      {d.sourceType === 'dropship_hub' ? 'Dropship Hub' : 'Dropship Pusat'} —{' '}
                                      {d.warehouseName} ({d.availableQty})
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div>
                                <label className="block text-[11px] text-[#5A695E]">
                                  {bi('Harga Jual Aktual', 'Actual Selling Price')}
                                </label>
                                <input
                                  type="number"
                                  min={r.minSellingPrice ?? 0}
                                  max={r.maxSellingPrice ?? undefined}
                                  value={line.actualSellingPrice}
                                  onChange={(e) => {
                                    const val = Math.max(0, Number(e.target.value || 0));
                                    setCartLines((p) =>
                                      p.map((x) =>
                                        x.lineKey === line.lineKey
                                          ? { ...x, actualSellingPrice: val }
                                          : x
                                      )
                                    );
                                  }}
                                  className="mt-0.5 h-8 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs tabular-nums"
                                />
                              </div>

                              <div>
                                <label className="block text-[11px] text-[#5A695E]">Qty</label>
                                <input
                                  type="number"
                                  min={1}
                                  value={line.quantity}
                                  onChange={(e) => {
                                    const q = Math.max(1, Math.floor(Number(e.target.value || 1)));
                                    setCartLines((p) =>
                                      p.map((x) =>
                                        x.lineKey === line.lineKey ? { ...x, quantity: q } : x
                                      )
                                    );
                                  }}
                                  className="mt-0.5 h-8 w-full rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs tabular-nums"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Customer & Shipping Snapshot */}
                  <div className="mt-4 space-y-3 border-t border-[#DCE8D0] pt-4">
                    <SelectField
                      id="pos-customer"
                      label={bi('Pilih Pelanggan Tersimpan (atau isi manual)', 'Saved Customer (or enter inline)')}
                      value={selectedCustomerId}
                      onChange={(e) => setSelectedCustomerId(e.target.value)}
                      options={[
                        { value: '', label: bi('-- Input Alamat Manual / Tamu --', '-- Inline Customer Address --') },
                        ...customers.map((c) => ({
                          value: c.id,
                          label: `${c.fullName} · ${c.city}`,
                        })),
                      ]}
                    />

                    {!selectedCustomerId ? (
                      <div className="grid gap-2 sm:grid-cols-2">
                        <TextField
                          id="pos-recip-name"
                          label={bi('Nama Penerima *', 'Recipient Name *')}
                          value={recipName}
                          onChange={(e) => setRecipName(e.target.value)}
                        />
                        <TextField
                          id="pos-recip-phone"
                          label={bi('WhatsApp / HP *', 'Phone / WhatsApp *')}
                          value={recipPhone}
                          onChange={(e) => setRecipPhone(e.target.value)}
                        />
                        <div className="sm:col-span-2">
                          <TextField
                            id="pos-recip-street"
                            label={bi('Alamat Lengkap *', 'Street Address *')}
                            value={recipStreet}
                            onChange={(e) => setRecipStreet(e.target.value)}
                          />
                        </div>
                        <TextField
                          id="pos-recip-city"
                          label={bi('Kota *', 'City *')}
                          value={recipCity}
                          onChange={(e) => setRecipCity(e.target.value)}
                        />
                        <TextField
                          id="pos-recip-prov"
                          label={bi('Provinsi *', 'Province *')}
                          value={recipProvince}
                          onChange={(e) => setRecipProvince(e.target.value)}
                        />
                      </div>
                    ) : null}

                    <div className="grid gap-2 sm:grid-cols-2">
                      <SelectField
                        id="pos-pay"
                        label={bi('Metode Pembayaran', 'Payment Method')}
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                        options={[
                          { value: 'bank_transfer', label: bi('Transfer Bank', 'Bank Transfer') },
                          { value: 'qris_manual', label: 'QRIS' },
                          { value: 'cod', label: 'COD / Tunai POS' },
                        ]}
                      />
                      <TextField
                        id="pos-notes"
                        label={bi('Catatan Pesanan', 'Order Notes')}
                        value={orderNotes}
                        onChange={(e) => setOrderNotes(e.target.value)}
                      />
                    </div>

                    {/* Totals breakdown */}
                    <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 text-xs space-y-1 tabular-nums">
                      <div className="flex justify-between">
                        <span>{bi('Subtotal Produk', 'Product Subtotal')}</span>
                        <span className="font-semibold">{formatCurrencyAmount(cartSubtotal, 'IDR')}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>{bi('Ongkir per Gudang Sumber', 'Source Shipping Total')}</span>
                        <span className="font-semibold">{formatCurrencyAmount(cartShipping, 'IDR')}</span>
                      </div>
                      <div className="flex justify-between text-[#28643B]">
                        <span>{bi('Estimasi Laba Kotor Reseller', 'Estimated Gross Profit')}</span>
                        <span className="font-semibold">{formatCurrencyAmount(cartGrossProfit, 'IDR')}</span>
                      </div>
                      <div className="flex justify-between border-t border-[#DCE8D0] pt-1.5 text-sm font-bold text-[#17211B]">
                        <span>{bi('Total Tagihan Pelanggan', 'Grand Total')}</span>
                        <span>{formatCurrencyAmount(cartSubtotal + cartShipping, 'IDR')}</span>
                      </div>
                    </div>

                    {pendingWarnings && pendingWarnings.length > 0 ? (
                      <div className="rounded-[12px] border border-[#E7CB97] bg-[#FFF8EB] p-3 text-xs space-y-2">
                        <div className="flex items-start gap-2 font-semibold text-[#8F5810]">
                          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                          <span>
                            {bi(
                              'Konfirmasi Perubahan Sumber Stok Diperlukan',
                              'Stock Source Change Confirmation Required'
                            )}
                          </span>
                        </div>
                        <ul className="list-disc pl-5 text-[#5A695E] space-y-1">
                          {pendingWarnings.map((w) => (
                            <li key={w.lineKey}>
                              <strong>{w.productName}:</strong> {w.reasons.join('; ')}
                            </li>
                          ))}
                        </ul>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={submittingOrder}
                          onClick={() => submitHybridOrder(true)}
                        >
                          {bi('Konfirmasi & Lanjutkan Pesanan', 'Confirm & Place Order')}
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="primary"
                        className="w-full"
                        disabled={submittingOrder || cartLines.length === 0}
                        onClick={() => submitHybridOrder(false)}
                      >
                        {submittingOrder
                          ? bi('Membuat Pesanan...', 'Creating Order...')
                          : bi('Buat Pesanan Penjualan', 'Submit Sales Order')}
                      </Button>
                    )}
                  </div>
                </Card>
              </div>
            </div>
          ) : null}

          {salesSubTab === 'customers' ? (
            <Card padding="lg">
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Tambah & Kelola Pelanggan Reseller', 'Reseller Customers Directory')}
              </h3>
              <form onSubmit={handleCreateCustomer} className="mt-4 grid gap-3 sm:grid-cols-3">
                <TextField
                  id="cust-name"
                  label={bi('Nama Pelanggan *', 'Full Name *')}
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                />
                <TextField
                  id="cust-phone"
                  label={bi('WhatsApp / HP *', 'Phone / WhatsApp *')}
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                />
                <TextField
                  id="cust-email"
                  label="Email"
                  value={custEmail}
                  onChange={(e) => setCustEmail(e.target.value)}
                />
                <div className="sm:col-span-2">
                  <TextField
                    id="cust-street"
                    label={bi('Alamat Pengiriman *', 'Street Address *')}
                    value={custStreet}
                    onChange={(e) => setCustStreet(e.target.value)}
                  />
                </div>
                <TextField
                  id="cust-district"
                  label={bi('Kecamatan', 'District')}
                  value={custDistrict}
                  onChange={(e) => setCustDistrict(e.target.value)}
                />
                <TextField
                  id="cust-city"
                  label={bi('Kota *', 'City *')}
                  value={custCity}
                  onChange={(e) => setCustCity(e.target.value)}
                />
                <TextField
                  id="cust-prov"
                  label={bi('Provinsi *', 'Province *')}
                  value={custProvince}
                  onChange={(e) => setCustProvince(e.target.value)}
                />
                <TextField
                  id="cust-post"
                  label={bi('Kode Pos', 'Postal Code')}
                  value={custPostal}
                  onChange={(e) => setCustPostal(e.target.value)}
                />
                <div className="sm:col-span-3 flex justify-end">
                  <Button type="submit" variant="primary" size="sm" disabled={savingCustomer}>
                    {savingCustomer ? bi('Menyimpan...', 'Saving...') : bi('Tambah Pelanggan', 'Add Customer')}
                  </Button>
                </div>
              </form>

              <div className="mt-5 overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAFFF4] text-[#5A695E]">
                    <tr>
                      <th className="px-3 py-2">{bi('Nama', 'Name')}</th>
                      <th className="px-3 py-2">WhatsApp</th>
                      <th className="px-3 py-2">{bi('Alamat', 'Address')}</th>
                      <th className="px-3 py-2">{bi('Kota / Provinsi', 'City / Province')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE8D0]">
                    {customers.map((c) => (
                      <tr key={c.id}>
                        <td className="px-3 py-2.5 font-semibold">{c.fullName}</td>
                        <td className="px-3 py-2.5 font-mono">{c.phoneWhatsapp}</td>
                        <td className="px-3 py-2.5 text-[#5A695E]">{c.streetLine}</td>
                        <td className="px-3 py-2.5">{c.city}, {c.province}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}

          {salesSubTab === 'history' ? (
            <Card padding="lg">
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Riwayat Penjualan & Detail Pesanan', 'Sales History & Order Detail')}
              </h3>
              {salesOrders.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    title={bi('Belum Ada Riwayat Penjualan', 'No Sales Orders Yet')}
                    description={bi('Pesanan POS/Hybrid/Dropship yang dibuat akan muncul di sini.', 'Created POS/Hybrid/Dropship orders appear here.')}
                  />
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {salesOrders.map((ord) => (
                    <div
                      key={ord.id}
                      className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 text-xs space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono text-sm font-bold text-[#17211B]">
                            {ord.orderNumber}
                          </span>
                          <span className="ml-2 font-semibold text-[#28643B] uppercase">
                            [{ord.fulfillmentMode ?? 'own_stock'}]
                          </span>
                          <p className="text-[#5A695E]">
                            {ord.guestName ?? '-'} · {ord.createdAt.slice(0, 16).replace('T', ' ')}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge
                            tone={orderStatusTone(ord.orderStatus)}
                            label={formatOrderStatusLabel(ord.orderStatus, language)}
                          />
                          <span className="font-bold tabular-nums text-[#28643B]">
                            {formatCurrencyAmount(ord.totalAmount, ord.currency)}
                          </span>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleOpenOrderDetail(ord.id)}
                          >
                            {bi('Detail', 'Detail')}
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {selectedOrderDetail ? (
                <div className="mt-5 rounded-[14px] border border-[#B9DBA0] bg-[#FFFFFF] p-4 text-xs space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="font-display text-sm font-bold text-[#17211B]">
                      {bi('Detail & Snapshot Transaksi:', 'Order & Pricing Snapshot:')} {selectedOrderDetail.orderNumber}
                    </h4>
                    <Button variant="ghost" size="sm" onClick={() => setSelectedOrderDetail(null)}>
                      {bi('Tutup', 'Close')}
                    </Button>
                  </div>
                  <div className="space-y-2">
                    {selectedOrderDetail.items.map((it: any) => (
                      <div key={it.id} className="rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-3">
                        <div className="flex justify-between font-semibold">
                          <span>
                            {it.quantity}× {it.productNameSnapshot}
                            {it.variantNameSnapshot ? ` (${it.variantNameSnapshot})` : ''}
                          </span>
                          <span className="tabular-nums">
                            {formatCurrencyAmount(it.lineTotalAmount, 'IDR')}
                          </span>
                        </div>
                        <p className="mt-1 text-[#28643B]">
                          {formatFulfillmentSourceLabel(it.fulfillmentSourceType, language)} · {it.fulfillmentSourceLabel}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#5A695E] tabular-nums">
                          {bi('Snapshot Harga Reseller:', 'Partner Price:')}{' '}
                          {formatCurrencyAmount(it.resellerPriceSnapshot ?? 0, 'IDR')} ·{' '}
                          {bi('Harga Jual Aktual:', 'Selling Price:')}{' '}
                          {formatCurrencyAmount(it.actualSellingPriceSnapshot ?? it.unitPriceAmount, 'IDR')} ·{' '}
                          {bi('Laba Kotor:', 'Gross Profit:')}{' '}
                          {formatCurrencyAmount(it.estimatedGrossProfit ?? 0, 'IDR')}
                        </p>
                      </div>
                    ))}
                  </div>
                  {!['shipped', 'completed', 'cancelled', 'returned'].includes(
                    selectedOrderDetail.orderStatus
                  ) ? (
                    <div className="flex justify-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-[#9F303F]"
                        onClick={() => handleCancelOrder(selectedOrderDetail.id)}
                      >
                        {bi('Batalkan & Lepas Reservasi Stok', 'Cancel & Release Reservations')}
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </Card>
          ) : null}
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* 4. PENGADAAN DAN INVENTARIS                                           */}
      {/* ===================================================================== */}
      {!loading && menu === 'pengadaan' ? (
        <div className="space-y-5">
          <div className="inline-flex max-w-full overflow-x-auto rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-1 text-xs">
            {(
              [
                ['buy', bi('Katalog & Beli Stok (Own Stock)', 'Catalog & Buy Stock')],
                ['po_history', bi(`Riwayat Pembelian Stok (${stockOrders.length})`, `Stock PO History (${stockOrders.length})`)],
                ['my_stock', bi(`Stok Saya (${inventoryRows.length})`, `My Stock (${inventoryRows.length})`)],
                ['mutations', bi('Mutasi Stok', 'Stock Mutations')],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setProcSubTab(k)}
                className={`whitespace-nowrap rounded-[8px] px-3 py-1.5 font-semibold cursor-pointer ${
                  procSubTab === k ? 'bg-[#DDF2C5] text-[#28643B]' : 'text-[#5A695E]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {procSubTab === 'buy' ? (
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <Card padding="md">
                  <h3 className="font-display text-sm font-bold text-[#17211B]">
                    {bi('Katalog Harga Khusus Reseller', 'Special Partner Price Catalog')}
                  </h3>
                  <div className="mt-3 space-y-2.5">
                    {catalog.map((sku) => {
                      const src = sku.procurementSources.find((s) => s.warehouseId === poSourceWhId);
                      const rPrice = sku.pricingRule?.isActive
                        ? sku.pricingRule.resellerSpecialPrice
                        : null;
                      return (
                        <div
                          key={`${sku.productId}::${sku.variantKey}`}
                          className="flex items-center justify-between gap-3 rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-[#17211B]">
                              {sku.name} {sku.variantName ? `(${sku.variantName})` : ''}
                            </p>
                            <p className="text-[11px] text-[#5A695E] tabular-nums">
                              {bi('Harga Khusus Reseller:', 'Partner Price:')}{' '}
                              <strong className="text-[#28643B]">
                                {rPrice ? formatCurrencyAmount(rPrice, sku.currency) : bi('Belum diatur', 'Not set')}
                              </strong>
                              {src ? ` · Stok Sumber: ${src.availableQty}` : ''}
                            </p>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={!rPrice}
                            onClick={() => addSkuToPo(sku)}
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{bi('Pilih', 'Select')}</span>
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                </Card>
              </div>

              <div className="lg:col-span-5">
                <Card padding="md">
                  <h3 className="font-display text-sm font-bold text-[#17211B]">
                    {bi('Buat Pesanan Pembelian Stok (PO)', 'Create Stock Purchase Order')}
                  </h3>
                  <p className="mt-1 text-[11px] text-[#5A695E]">
                    {bi(
                      'Stok baru masuk menjadi Own Stock Anda setelah pembayaran diverifikasi, barang dikirim, dan Anda mengonfirmasi penerimaan.',
                      'Stock enters your Own Stock only after payment verification, dispatch, and your receipt confirmation.'
                    )}
                  </p>
                  <form onSubmit={submitStockPo} className="mt-3 space-y-3">
                    <SelectField
                      id="po-source-wh"
                      label={bi('Sumber Pasokan (Perusahaan / Distributor / Hub)', 'Supply Source')}
                      value={poSourceWhId}
                      onChange={(e) => setPoSourceWhId(e.target.value)}
                      options={allProcurementWarehouses.map((w) => ({
                        value: w.warehouseId,
                        label: `${w.warehouseName} (${w.warehouseType})`,
                      }))}
                    />
                    {poLines.map((l) => (
                      <div
                        key={`${l.sku.productId}::${l.sku.variantKey}`}
                        className="flex items-center justify-between gap-2 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-2.5 text-xs"
                      >
                        <span className="font-medium truncate">
                          {l.sku.name} ({formatCurrencyAmount(l.sku.pricingRule?.resellerSpecialPrice ?? 0, 'IDR')})
                        </span>
                        <input
                          type="number"
                          min={1}
                          value={l.quantity}
                          onChange={(e) => {
                            const q = Math.max(1, Math.floor(Number(e.target.value || 1)));
                            setPoLines((p) =>
                              p.map((x) =>
                                x.sku.productId === l.sku.productId &&
                                x.sku.variantKey === l.sku.variantKey
                                  ? { ...x, quantity: q }
                                  : x
                              )
                            );
                          }}
                          className="h-8 w-20 rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2 text-xs tabular-nums"
                        />
                      </div>
                    ))}
                    <TextField
                      id="po-notes"
                      label={bi('Catatan PO', 'PO Notes')}
                      value={poNotes}
                      onChange={(e) => setPoNotes(e.target.value)}
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      className="w-full"
                      disabled={submittingPo || poLines.length === 0 || !poSourceWhId}
                    >
                      {submittingPo ? bi('Mengirim PO...', 'Submitting PO...') : bi('Buat Pesanan Pembelian Stok', 'Submit Stock PO')}
                    </Button>
                  </form>
                </Card>
              </div>
            </div>
          ) : null}

          {procSubTab === 'po_history' ? (
            <Card padding="lg">
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Riwayat Pembelian Stok & Konfirmasi Terima', 'Stock Purchase History & Receipt Confirmation')}
              </h3>
              <div className="mt-4 space-y-3">
                {stockOrders.length === 0 ? (
                  <EmptyState
                    title={bi('Belum Ada PO Pembelian Stok', 'No Stock Purchase Orders Yet')}
                    description={bi('Buat PO pembelian stok pada tab Katalog & Beli Stok.', 'Create a stock PO under Catalog & Buy Stock.')}
                  />
                ) : (
                  stockOrders.map((po) => (
                    <div
                      key={po.id}
                      className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 text-xs space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono text-sm font-bold text-[#17211B]">{po.poNumber}</span>
                          <p className="text-[#5A695E]">
                            {bi('Dari:', 'From:')} {po.sourceWarehouseName} · {po.createdAt.slice(0, 16).replace('T', ' ')}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge
                            tone={po.status === 'received' ? 'success' : po.status === 'cancelled' ? 'error' : 'warning'}
                            label={formatResellerStockPoStatusLabel(po.status, language)}
                          />
                          <span className="font-bold tabular-nums text-[#28643B]">
                            {formatCurrencyAmount(po.totalAmount, po.currency)}
                          </span>
                        </div>
                      </div>

                      {po.status === 'pending_payment' || po.status === 'payment_pending_verification' ? (
                        <div className="flex flex-wrap gap-2">
                          <input
                            type="text"
                            placeholder={bi('Masukkan ref transfer pembayaran PO...', 'Enter PO payment transfer reference...')}
                            value={poPaymentRefDrafts[po.id] ?? po.paymentReference ?? ''}
                            onChange={(e) =>
                              setPoPaymentRefDrafts((p) => ({ ...p, [po.id]: e.target.value }))
                            }
                            className="h-9 flex-1 rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs"
                          />
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleSubmitPoPaymentRef(po.id)}
                          >
                            {bi('Kirim Bukti Bayar', 'Submit Payment Ref')}
                          </Button>
                        </div>
                      ) : null}

                      {po.status === 'dispatched' || po.status === 'paid_verified' ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#B9DBA0] bg-[#DDF2C5] p-3">
                          <span className="text-[#28643B] font-medium">
                            {po.courierName ? `${po.courierName} · ${po.trackingNumber || ''}` : bi('Barang siap diterima.', 'Ready for receipt confirmation.')}
                          </span>
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleConfirmPoReceipt(po.id)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{bi('Konfirmasi Terima Barang (Masuk Stok Saya)', 'Confirm Receipt (Add to My Stock)')}</span>
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            </Card>
          ) : null}

          {procSubTab === 'my_stock' ? (
            <Card padding="lg">
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Stok Milik Reseller (Own Stock)', 'Reseller Owned Inventory')}
              </h3>
              <div className="mt-4 overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAFFF4] text-[#5A695E]">
                    <tr>
                      <th className="px-3 py-2">{bi('Produk & Varian', 'Product & Variant')}</th>
                      <th className="px-3 py-2 text-right">{bi('Tersedia', 'Available')}</th>
                      <th className="px-3 py-2 text-right">{bi('Direservasi', 'Reserved')}</th>
                      <th className="px-3 py-2 text-right">{bi('Menunggu Tiba', 'Incoming PO')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE8D0] tabular-nums">
                    {inventoryRows.map((row) => (
                      <tr key={row.id}>
                        <td className="px-3 py-2.5 font-medium">
                          {row.productName} {row.variantName ? `(${row.variantName})` : ''}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-[#28643B]">
                          {row.quantityAvailable}
                        </td>
                        <td className="px-3 py-2.5 text-right">{row.quantityReserved}</td>
                        <td className="px-3 py-2.5 text-right text-[#2D5AB8]">{row.quantityIncoming}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}

          {procSubTab === 'mutations' ? (
            <Card padding="lg">
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Mutasi Stok Gudang Reseller', 'Reseller Stock Movements Ledger')}
              </h3>
              <div className="mt-4 overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAFFF4] text-[#5A695E]">
                    <tr>
                      <th className="px-3 py-2">{bi('Waktu', 'Time')}</th>
                      <th className="px-3 py-2">{bi('Produk', 'Product')}</th>
                      <th className="px-3 py-2">{bi('Pemilik & Lokasi', 'Owner & Location')}</th>
                      <th className="px-3 py-2 text-right">{bi('Delta', 'Delta')}</th>
                      <th className="px-3 py-2">{bi('Alasan / Referensi', 'Reason / Ref')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE8D0]">
                    {movementRows.map((m) => (
                      <tr key={m.id}>
                        <td className="px-3 py-2.5 tabular-nums whitespace-nowrap text-[#5A695E]">
                          {m.createdAt.slice(0, 16).replace('T', ' ')}
                        </td>
                        <td className="px-3 py-2.5 font-medium">
                          {m.productName} {m.variantName ? `(${m.variantName})` : ''}
                        </td>
                        <td className="px-3 py-2.5 text-[#5A695E]">
                          {formatStockOwnerTypeLabel(m.stockOwnerType, language)} · {m.warehouseName}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold tabular-nums">
                          {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                        </td>
                        <td className="px-3 py-2.5 text-[#5A695E]">{m.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* 5. DROPSHIP                                                           */}
      {/* ===================================================================== */}
      {!loading && menu === 'dropship' ? (
        <div className="space-y-5">
          <Card padding="md">
            <p className="text-xs text-[#28643B] font-medium">
              {bi(
                'Mode Dropship langsung dari DGOINKS Hub atau Gudang Pusat. Stok Dropship tetap milik Hub/Gudang Pusat dan tidak pernah masuk ke inventaris Own Stock reseller.',
                'Dropship ships directly from DGOINKS Hub or Central Warehouse. Dropship stock remains owned by Hub/HQ and never enters reseller inventory.'
              )}
            </p>
          </Card>

          <div className="inline-flex max-w-full overflow-x-auto rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-1 text-xs">
            {(
              [
                ['create', bi('Buat Pesanan Dropship', 'Create Dropship Order')],
                ['active', bi(`Pesanan Berjalan (${activeDropshipOrders.length})`, `Active Orders (${activeDropshipOrders.length})`)],
                ['addresses', bi(`Alamat Pelanggan (${customers.length})`, `Delivery Addresses (${customers.length})`)],
                ['history', bi(`Riwayat Dropship (${dropshipOrders.length})`, `Dropship History (${dropshipOrders.length})`)],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setDropshipSubTab(k)}
                className={`whitespace-nowrap rounded-[8px] px-3 py-1.5 font-semibold cursor-pointer ${
                  dropshipSubTab === k ? 'bg-[#DDF2C5] text-[#28643B]' : 'text-[#5A695E]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {dropshipSubTab === 'create' ? (
            <Card padding="lg">
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Tambah Produk ke Keranjang Dropship', 'Add Dropship Items from Hub / Central')}
              </h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {catalog.map((sku) => (
                  <div
                    key={`${sku.productId}::${sku.variantKey}`}
                    className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 text-xs flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-semibold text-[#17211B]">{sku.name}</p>
                      <p className="text-[11px] text-[#5A695E]">
                        {sku.dropshipSources
                          .map((d) => `${d.warehouseName}: ${d.availableQty}`)
                          .join(' · ')}
                      </p>
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!sku.pricingRule?.isActive}
                      onClick={() => {
                        addSkuToCart(sku, true);
                        setMenu('penjualan');
                        setSalesSubTab('pos');
                      }}
                    >
                      {bi('Order Dropship', 'Dropship')}
                    </Button>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          {dropshipSubTab === 'active' || dropshipSubTab === 'history' ? (
            <Card padding="lg">
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {dropshipSubTab === 'active'
                  ? bi('Pesanan Dropship Berjalan & Status Pengiriman', 'Active Dropship Shipments')
                  : bi('Seluruh Riwayat Dropship & Hybrid', 'Dropship & Hybrid Order History')}
              </h3>
              <div className="mt-4 space-y-3">
                {(dropshipSubTab === 'active' ? activeDropshipOrders : dropshipOrders).map((ord) => (
                  <div
                    key={ord.id}
                    className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 text-xs space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold text-[#17211B]">{ord.orderNumber}</span>
                        <span className="ml-2 text-[#5A695E]">
                          → {ord.guestName ?? '-'} ({ord.shippingSnapshot?.city ?? ''})
                        </span>
                      </div>
                      <StatusBadge
                        tone={orderStatusTone(ord.orderStatus)}
                        label={formatOrderStatusLabel(ord.orderStatus, language)}
                      />
                    </div>
                    {Array.isArray(ord.fulfillments) && ord.fulfillments.length > 0 ? (
                      <div className="space-y-1">
                        {ord.fulfillments.map((f: any) => (
                          <p key={f.id} className="text-[11px] text-[#28643B]">
                            <strong>{f.warehouseName}</strong> · {formatFulfillmentStatusLabel(f.status, language)}
                            {f.courierName ? ` · ${f.courierName}` : ''}
                            {f.trackingNumber ? ` (${f.trackingNumber})` : ''}
                          </p>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          {dropshipSubTab === 'addresses' ? (
            <Card padding="lg">
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Buku Alamat Pengiriman Pelanggan', 'Customer Delivery Addresses')}
              </h3>
              <div className="mt-3 space-y-2 text-xs">
                {customers.map((c) => (
                  <div key={c.id} className="rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-3">
                    <p className="font-semibold text-[#17211B]">{c.fullName} · {c.phoneWhatsapp}</p>
                    <p className="text-[#5A695E]">
                      {c.streetLine}{c.district ? `, ${c.district}` : ''}, {c.city}, {c.province}{' '}
                      {c.postalCode ?? ''}
                    </p>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* 6. KEUANGAN                                                           */}
      {/* ===================================================================== */}
      {!loading && menu === 'keuangan' && financeData ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">{bi('RINGKASAN PENJUALAN', 'SALES SUMMARY')}</p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#17211B]">
                {formatCurrencyAmount(financeData.summary.totalSalesAmount, 'IDR')}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">{bi('KEUNTUNGAN KOTOR RESELLER', 'RESELLER GROSS PROFIT')}</p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#28643B]">
                {formatCurrencyAmount(financeData.summary.totalGrossProfit, 'IDR')}
              </p>
              <p className="mt-0.5 text-[11px] text-[#5A695E]">
                Own: {formatCurrencyAmount(financeData.summary.grossProfitOwnStock, 'IDR')} · Dropship:{' '}
                {formatCurrencyAmount(financeData.summary.grossProfitDropship, 'IDR')}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">{bi('BELANJA OWN STOCK (PO)', 'STOCK PROCUREMENT')}</p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#17211B]">
                {formatCurrencyAmount(financeData.summary.stockProcurementTotal, 'IDR')}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">{bi('KEBIJAKAN KOMISI PERUSAHAAN', 'COMMISSION POLICY')}</p>
              <p className="mt-1 font-display text-sm font-bold text-[#17211B]">
                {financeData.commissionPolicy.enabled
                  ? bi('Aktif & Disahkan', 'Active & Ratified')
                  : bi('Belum Diaktifkan', 'Not Activated')}
              </p>
            </Card>
          </div>

          <Card padding="md">
            <p className="text-xs text-[#5A695E]">{financeData.commissionPolicy.note}</p>
          </Card>

          {financeData.commissionPolicy.enabled ? (
            <Card padding="lg">
              <div className="flex items-center gap-2">
                <Wallet className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                <h3 className="font-display text-base font-bold text-[#17211B]">
                  {bi('Komisi Perusahaan & Dompet Mitra', 'Company Commissions & Wallet')}
                </h3>
              </div>
              <p className="mt-1 text-xs text-[#5A695E]">
                {bi('Saldo Tersedia:', 'Available Balance:')}{' '}
                <strong className="text-[#28643B] tabular-nums">
                  {formatCurrencyAmount(financeData.wallet?.availableBalance ?? 0, 'IDR')}
                </strong>
              </p>
            </Card>
          ) : null}

          <Card padding="lg">
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Riwayat Pembayaran Pesanan', 'Order Payment History')}
            </h3>
            <div className="mt-3 overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAFFF4] text-[#5A695E]">
                  <tr>
                    <th className="px-3 py-2">{bi('No. Pesanan', 'Order #')}</th>
                    <th className="px-3 py-2">{bi('Metode', 'Method')}</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">{bi('Nominal Dibayar', 'Paid Amount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE8D0]">
                  {(financeData.paymentHistory ?? []).map((p: any) => (
                    <tr key={p.id}>
                      <td className="px-3 py-2.5 font-mono font-semibold">{p.orderNumber}</td>
                      <td className="px-3 py-2.5">{formatPaymentMethodLabel(p.paymentMethod, language)}</td>
                      <td className="px-3 py-2.5">
                        <StatusBadge
                          tone={paymentStatusTone(p.paymentStatus)}
                          label={formatPaymentStatusLabel(p.paymentStatus, language)}
                        />
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">
                        {formatCurrencyAmount(p.amountPaid ?? 0, p.currency ?? 'IDR')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* 7. LAYANAN (REFERRAL LEVEL 1, NOTIFIKASI, PUSAT BANTUAN)              */}
      {/* ===================================================================== */}
      {!loading && menu === 'layanan' && servicesData ? (
        <div className="space-y-5">
          <Card padding="lg">
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Referral Langsung Level 1 (Tanpa MLM)', 'Direct Level-1 Referral (No MLM)')}
            </h3>
            <p className="mt-1 text-xs text-[#5A695E]">
              {bi('ID Member rujukan Anda:', 'Your referral Member ID:')}{' '}
              <span className="font-mono font-bold text-[#28643B]">{servicesData.referral.memberId}</span>.{' '}
              {bi(
                'Sistem DGOINKS hanya mencatat atribusi referral langsung Level 1 dan tidak menerapkan skema berjenjang (MLM).',
                'DGOINKS strictly records Level-1 direct referral attribution only and prohibits multi-level downline schemes.'
              )}
            </p>
            <div className="mt-3 space-y-2 text-xs">
              {(servicesData.referral.directReferrals ?? []).length === 0 ? (
                <p className="text-[#5A695E]">{bi('Belum ada referral langsung Level 1.', 'No direct Level-1 referrals yet.')}</p>
              ) : (
                servicesData.referral.directReferrals.map((r: any) => (
                  <div key={r.id} className="flex justify-between rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-2.5">
                    <span className="font-semibold">{r.referredFullName ?? r.referredMemberId}</span>
                    <span className="font-mono text-[#28643B]">{r.referredMemberId}</span>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card padding="lg">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Notifikasi Kemitraan', 'Partner Notifications')}
              </h3>
            </div>
            <div className="mt-3 space-y-2 text-xs">
              {(servicesData.notifications ?? []).map((n: any) => (
                <div key={n.recipientId} className="rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-3">
                  <p className="font-semibold text-[#17211B]">{n.title}</p>
                  <p className="mt-0.5 text-[#5A695E]">{n.message}</p>
                </div>
              ))}
            </div>
          </Card>

          <Card padding="lg">
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Pusat Bantuan Reseller', 'Reseller Help Center')}
            </h3>
            <div className="mt-3 space-y-2 text-xs">
              {(servicesData.faqs ?? []).map((faq: any) => (
                <div key={faq.id} className="rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-3">
                  <p className="font-semibold text-[#17211B]">{faq.question}</p>
                  <p className="mt-1 text-[#5A695E]">{faq.answer}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
