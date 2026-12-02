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
import {
  formatPackagePaymentStatusLabel,
  formatPartnershipLifecycleLabel,
} from '../../shared/resellerPackages';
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
  | 'profil_reseller'
  | 'kartu_anggota'
  | 'paket_saya'
  | 'katalog_produk'
  | 'pos_order'
  | 'pelanggan_saya'
  | 'beli_stok'
  | 'stok_saya'
  | 'dropship'
  | 'pesanan_pengiriman'
  | 'riwayat_penjualan'
  | 'riwayat_beli_stok'
  | 'ringkasan_keuangan'
  | 'laporan_penjualan'
  | 'referral_langsung'
  | 'notifikasi'
  | 'pusat_bantuan';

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
  packageOverview?: {
    packageName: string | null;
    packageOrderNumber: string | null;
    packagePaymentStatus: string | null;
    packageFulfillmentStatus: string | null;
    registeredAt: string | null;
    packageExpiresAt: string | null;
    verificationStatus: string | null;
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
  const [myPackageData, setMyPackageData] = useState<{
    activePackage: any;
    orders: any[];
  } | null>(null);
  const [salesReportMode, setSalesReportMode] = useState<'all' | 'own_stock' | 'dropship' | 'hybrid'>('all');
  const [salesReportData, setSalesReportData] = useState<{
    summary: any;
    orders: any[];
  } | null>(null);
  const [confirmingPackageOrderId, setConfirmingPackageOrderId] = useState<string | null>(null);

  // Sub-tabs within dropship view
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
      const [
        dashRes,
        catRes,
        custRes,
        poRes,
        invRes,
        movRes,
        ordRes,
        finRes,
        srvRes,
        pkgRes,
        repRes,
      ] = await Promise.all([
        apiFetch('/api/reseller/dashboard', { credentials: 'same-origin' }),
        apiFetch('/api/reseller/catalog', { credentials: 'same-origin' }),
        apiFetch('/api/reseller/customers', { credentials: 'same-origin' }),
        apiFetch('/api/reseller/stock-orders', { credentials: 'same-origin' }),
        apiFetch('/api/reseller/inventory', { credentials: 'same-origin' }),
        apiFetch('/api/reseller/inventory/movements', { credentials: 'same-origin' }),
        apiFetch('/api/reseller/orders', { credentials: 'same-origin' }),
        apiFetch('/api/reseller/finance', { credentials: 'same-origin' }),
        apiFetch('/api/reseller/services', { credentials: 'same-origin' }),
        apiFetch('/api/reseller/my-package', { credentials: 'same-origin' }),
        apiFetch(`/api/reseller/sales-report?mode=${encodeURIComponent(salesReportMode)}`, {
          credentials: 'same-origin',
        }),
      ]);

      const [dashJ, catJ, custJ, poJ, invJ, movJ, ordJ, finJ, srvJ, pkgJ, repJ] =
        await Promise.all([
          dashRes.json(),
          catRes.json(),
          custRes.json(),
          poRes.json(),
          invRes.json(),
          movRes.json(),
          ordRes.json(),
          finRes.json(),
          srvRes.json(),
          pkgRes.json(),
          repRes.json(),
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
      if (pkgRes.ok) setMyPackageData({ activePackage: pkgJ.activePackage, orders: pkgJ.orders ?? [] });
      if (repRes.ok) setSalesReportData({ summary: repJ.summary, orders: repJ.orders ?? [] });
    } finally {
      setLoading(false);
    }
  }, [poSourceWhId, salesReportMode]);

  useEffect(() => {
    loadAllResellerData();
  }, [loadAllResellerData]);

  const handleConfirmPackageReceipt = async (orderId: string) => {
    setConfirmingPackageOrderId(orderId);
    setFeedback(null);
    try {
      const res = await apiFetch(
        `/api/reseller/my-package/${encodeURIComponent(orderId)}/confirm-receipt`,
        {
          method: 'POST',
          credentials: 'same-origin',
        }
      );
      const json = await res.json();
      setFeedback({
        tone: res.ok ? 'ok' : 'err',
        text:
          json.message ??
          (res.ok
            ? bi('Penerimaan paket dikonfirmasi dan stok masuk ke Own Stock.', 'Receipt confirmed.')
            : bi('Gagal mengonfirmasi penerimaan paket.', 'Failed to confirm receipt.')),
      });
      if (res.ok) {
        await loadAllResellerData();
        if (onPublicDataChanged) await onPublicDataChanged();
      }
    } finally {
      setConfirmingPackageOrderId(null);
    }
  };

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
        setMenu('riwayat_beli_stok');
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
    { id: 'profil_reseller', label: bi('Profil Reseller', 'Reseller Profile'), Icon: UserCheck },
    { id: 'kartu_anggota', label: bi('Kartu Anggota Digital', 'Digital Member Card'), Icon: ClipboardCheck },
    { id: 'paket_saya', label: bi('Paket Kemitraan Saya', 'My Package'), Icon: Package },
    { id: 'katalog_produk', label: bi('Katalog Produk', 'Product Catalog'), Icon: ShoppingBag },
    { id: 'pos_order', label: bi('POS / Buat Pesanan', 'POS / Order'), Icon: ShoppingCart },
    { id: 'pelanggan_saya', label: bi('Pelanggan Saya', 'My Customers'), Icon: Users },
    { id: 'beli_stok', label: bi('Beli Stok', 'Buy Stock'), Icon: Plus },
    { id: 'stok_saya', label: bi('Stok Saya', 'My Stock'), Icon: Boxes },
    { id: 'dropship', label: bi('Dropship', 'Dropship'), Icon: Truck },
    { id: 'pesanan_pengiriman', label: bi('Pesanan dan Pengiriman', 'Orders & Shipping'), Icon: MapPin },
    { id: 'riwayat_penjualan', label: bi('Riwayat Penjualan', 'Sales History'), Icon: History },
    { id: 'riwayat_beli_stok', label: bi('Riwayat Pembelian Stok', 'Stock PO History'), Icon: ClipboardCheck },
    { id: 'ringkasan_keuangan', label: bi('Ringkasan Keuangan', 'Finance Summary'), Icon: Banknote },
    { id: 'laporan_penjualan', label: bi('Laporan Penjualan', 'Sales Report'), Icon: BarChart3 },
    { id: 'referral_langsung', label: bi('Referral Langsung', 'Direct Referral'), Icon: Users },
    { id: 'notifikasi', label: bi('Notifikasi', 'Notifications'), Icon: Bell },
    { id: 'pusat_bantuan', label: bi('Pusat Bantuan', 'Help Center'), Icon: HelpCircle },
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

  const pkgOverview = dashboard?.packageOverview;
  const activeOwnedPackageName =
    pkgOverview?.packageName ??
    myPackageData?.activePackage?.packageName ??
    user.partnerProfile?.packageNameSnapshot ??
    bi('Belum Terkait Paket', 'No Package Linked');
  const activePkgPaymentStatus =
    pkgOverview?.packagePaymentStatus ??
    myPackageData?.orders?.[0]?.paymentStatus ??
    null;
  const activeRegistrationDate =
    pkgOverview?.registeredAt ?? user.createdAt;
  const activeValidityDate =
    pkgOverview?.packageExpiresAt ?? user.partnerProfile?.packageExpiresAt ?? null;

  return (
    <div className="space-y-5" data-testid="dashboard-reseller">
      {/* Reseller Header Metadata Strip */}
      <Card padding="md">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="h-14 w-14 shrink-0 overflow-hidden rounded-full border border-[#B9DBA0] bg-[#DDF2C5] flex items-center justify-center">
              {user.profilePhotoUrl ? (
                <img
                  src={user.profilePhotoUrl}
                  alt={user.fullName}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="font-display text-xl font-bold text-[#28643B]">
                  {user.fullName.charAt(0).toUpperCase()}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#28643B]">
                {user.fullName} · <span className="font-mono font-bold">{user.memberId}</span>
                {user.partnerProfile?.partnerCode ? ` · ${user.partnerProfile.partnerCode}` : ''}
              </p>
              <h2 className="truncate font-display text-xl font-bold text-[#17211B]">
                {user.partnerProfile?.businessName}
              </h2>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#5A695E]">
                <span>
                  {bi('Paket:', 'Package:')} <strong className="text-[#17211B]">{activeOwnedPackageName}</strong>
                </span>
                <span>
                  {bi('Terdaftar:', 'Registered:')}{' '}
                  <strong className="font-mono">{String(activeRegistrationDate).slice(0, 10)}</strong>
                </span>
                <span>
                  {bi('Masa Berlaku:', 'Validity:')}{' '}
                  <strong>
                    {activeValidityDate
                      ? String(activeValidityDate).slice(0, 10)
                      : bi('Tanpa masa berlaku wajib', 'No mandatory expiry')}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <StatusBadge
              tone="success"
              label={formatPartnershipLifecycleLabel(
                pkgOverview?.verificationStatus === 'approved' ? 'ACTIVE' : 'APPROVED'
              )}
            />
            {activePkgPaymentStatus ? (
              <StatusBadge
                tone={activePkgPaymentStatus === 'PAID' ? 'success' : 'warning'}
                label={`${bi('Paket:', 'Pkg:')} ${formatPackagePaymentStatusLabel(activePkgPaymentStatus)}`}
              />
            ) : null}
            {dashboard?.resellerWarehouse ? (
              <span className="rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 py-1 text-[11px] font-medium text-[#5A695E]">
                {dashboard.resellerWarehouse.name}
              </span>
            ) : null}
          </div>
        </div>

        {/* Mobile Quick Select for 18 Menus */}
        <div className="mt-4 lg:hidden">
          <label htmlFor="reseller-mobile-menu" className="block text-[11px] font-semibold text-[#5A695E]">
            {bi('Menu Workspace Reseller (18 Fitur)', 'Reseller Workspace Menu (18 Modules)')}
          </label>
          <select
            id="reseller-mobile-menu"
            value={menu}
            onChange={(e) => {
              setMenu(e.target.value as ResellerMenuTab);
              setFeedback(null);
            }}
            className="mt-1 h-10 w-full rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] px-3 text-xs font-semibold text-[#17211B]"
          >
            {navMenus.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        {/* Desktop 18-Menu Navigation Grid */}
        <nav
          aria-label={bi('Menu Dashboard Reseller', 'Reseller Dashboard Navigation')}
          className="mt-4 hidden lg:flex flex-wrap gap-1.5 rounded-[12px] bg-[#F1F3F2] p-1.5"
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
      {/* 1. DASHBOARD (8 REAL-DB KPIs)                                         */}
      {/* ===================================================================== */}
      {!loading && menu === 'dashboard' && dashboard ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">
                {bi('1. TOTAL PESANAN', '1. TOTAL ORDERS')}
              </p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#17211B]">
                {dashboard.metrics.totalOrdersCount}
              </p>
              <p className="mt-0.5 text-[11px] text-[#5A695E] tabular-nums">
                {dashboard.metrics.pendingStockPoCount} {bi('PO stok aktif', 'active stock POs')}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">
                {bi('2. TOTAL PENJUALAN', '2. TOTAL SALES')}
              </p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#17211B]">
                {formatCurrencyAmount(dashboard.metrics.totalSalesAmount, 'IDR')}
              </p>
              <p className="mt-0.5 text-[11px] text-[#5A695E]">{bi('Omzet tercatat di DB', 'Real DB turnover')}</p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">
                {bi('3. PESANAN BELUM SELESAI', '3. INCOMPLETE ORDERS')}
              </p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#2D5AB8]">
                {dashboard.metrics.activeOrdersCount}
              </p>
              <p className="mt-0.5 text-[11px] text-[#5A695E]">{bi('Menunggu proses / kirim', 'Awaiting completion')}</p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">
                {bi('4. STOK MILIK RESELLER', '4. RESELLER OWN STOCK')}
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
                {bi('5. PENJUALAN OWN STOCK', '5. OWN STOCK SALES')}
              </p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#17211B]">
                {formatCurrencyAmount(dashboard.metrics.ownStockSalesAmount, 'IDR')}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">
                {bi('6. PENJUALAN DROPSHIP', '6. DROPSHIP SALES')}
              </p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#17211B]">
                {formatCurrencyAmount(dashboard.metrics.dropshipSalesAmount, 'IDR')}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">
                {bi('7. ESTIMASI KEUNTUNGAN KOTOR', '7. ESTIMATED GROSS PROFIT')}
              </p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#28643B]">
                {formatCurrencyAmount(dashboard.metrics.estimatedGrossProfit, 'IDR')}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">
                {bi('8. JUMLAH PELANGGAN', '8. CUSTOMER COUNT')}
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
                <Button variant="primary" size="sm" onClick={() => setMenu('pos_order')}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{bi('POS / Buat Pesanan Hybrid', 'Create Hybrid / POS Order')}</span>
                </Button>
                <Button variant="outline" size="sm" onClick={() => setMenu('paket_saya')}>
                  <span>{bi('Paket Kemitraan Saya', 'My Package')}</span>
                </Button>
                <Button variant="outline" size="sm" onClick={() => setMenu('beli_stok')}>
                  <span>{bi('Beli Stok', 'Buy Own Stock')}</span>
                </Button>
                <Button variant="outline" size="sm" onClick={() => setMenu('laporan_penjualan')}>
                  <span>{bi('Laporan Penjualan', 'Sales Report')}</span>
                </Button>
              </div>
            </div>

            {dashboard.recentOrders.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title={bi('Belum Ada Transaksi Penjualan Reseller', 'No Reseller Sales Yet')}
                  description={bi(
                    'Mulai transaksi Own Stock, Dropship, atau gabungan Hybrid melalui menu POS / Buat Pesanan.',
                    'Start an Own Stock, Dropship, or Hybrid order from POS / Order.'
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
      {/* 2. PROFIL RESELLER                                                    */}
      {/* ===================================================================== */}
      {!loading && menu === 'profil_reseller' ? (
        <Card padding="lg">
          <h3 className="font-display text-base font-bold text-[#17211B]">
            {bi('Profil Reseller & Data Rekening', 'Reseller Profile & Bank Account')}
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
      ) : null}

      {/* ===================================================================== */}
      {/* 3. KARTU ANGGOTA DIGITAL                                              */}
      {/* ===================================================================== */}
      {!loading && menu === 'kartu_anggota' ? (
        <DigitalMemberCard user={user} onNavigate={onNavigate} />
      ) : null}

      {/* ===================================================================== */}
      {/* 4. PAKET KEMITRAAN SAYA                                              */}
      {/* ===================================================================== */}
      {!loading && menu === 'paket_saya' ? (
        <div className="space-y-5">
          <Card padding="lg">
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Paket Kemitraan Saya & Konfirmasi Penerimaan Paket', 'My Partnership Package & Delivery Confirmation')}
            </h3>
            <p className="mt-0.5 text-xs text-[#5A695E]">
              {bi(
                'Produk fisik dalam paket hanya masuk ke inventaris Own Stock Anda setelah pembayaran terverifikasi (PAID), paket dikirim (DISPATCHED), dan Anda mengonfirmasi penerimaan paket.',
                'Package physical items enter your Own Stock only after PAID payment, admin dispatch, and your receipt confirmation.'
              )}
            </p>

            {!myPackageData || myPackageData.orders.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title={bi('Belum Ada Pembelian Paket Kemitraan', 'No Package Orders Recorded')}
                  description={bi(
                    'Pembelian paket kemitraan resmi akan tampil beserta rincian komponen biaya dan pengiriman.',
                    'Your partnership package purchases will appear here with full cost and shipping tracking.'
                  )}
                />
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                {myPackageData.orders.map((ord) => (
                  <div
                    key={ord.id}
                    className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 text-xs space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-sm font-bold text-[#17211B]">{ord.orderNumber}</span>
                        <span className="ml-2 font-bold text-[#28643B]">{ord.packageNameSnapshot}</span>
                        <p className="text-[#5A695E]">
                          {bi('Gudang Asal:', 'Source Warehouse:')} {ord.sourceWarehouseName} ·{' '}
                          {String(ord.createdAt).slice(0, 16).replace('T', ' ')}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge
                          tone={ord.paymentStatus === 'PAID' ? 'success' : 'warning'}
                          label={formatPackagePaymentStatusLabel(ord.paymentStatus)}
                        />
                        <StatusBadge
                          tone={
                            ord.fulfillmentStatus === 'RECEIVED'
                              ? 'success'
                              : ord.fulfillmentStatus === 'DISPATCHED'
                                ? 'info'
                                : 'neutral'
                          }
                          label={ord.fulfillmentStatus}
                        />
                      </div>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-5 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3 tabular-nums">
                      <div>
                        <span className="text-[#5A695E]">{bi('Biaya Paket:', 'Pkg Fee:')}</span>
                        <p className="font-semibold">{formatCurrencyAmount(ord.packageFeeSnapshot, ord.currency)}</p>
                      </div>
                      <div>
                        <span className="text-[#5A695E]">{bi('Nilai Produk:', 'Products:')}</span>
                        <p className="font-semibold">{formatCurrencyAmount(ord.productValueSnapshot, ord.currency)}</p>
                      </div>
                      <div>
                        <span className="text-[#5A695E]">{bi('Ongkos Kirim:', 'Shipping:')}</span>
                        <p className="font-semibold">{formatCurrencyAmount(ord.shippingCostSnapshot, ord.currency)}</p>
                      </div>
                      <div>
                        <span className="text-[#5A695E]">{bi('Biaya Lainnya:', 'Other Fees:')}</span>
                        <p className="font-semibold">{formatCurrencyAmount(ord.otherFeesSnapshot, ord.currency)}</p>
                      </div>
                      <div>
                        <span className="text-[#5A695E]">{bi('Total Paket:', 'Total:')}</span>
                        <p className="font-bold text-[#28643B]">{formatCurrencyAmount(ord.totalAmountSnapshot, ord.currency)}</p>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <p className="font-semibold text-[#17211B]">{bi('Isi Produk Fisik Paket:', 'Package SKUs:')}</p>
                      <div className="flex flex-wrap gap-2">
                        {(ord.items ?? []).map((it: any, idx: number) => (
                          <span
                            key={idx}
                            className="rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 py-1 font-medium"
                          >
                            {it.quantity}× {it.productNameSnapshot || it.productId}
                          </span>
                        ))}
                      </div>
                    </div>

                    {ord.courierName ? (
                      <p className="text-[#28643B] font-medium">
                        {bi('Pengiriman:', 'Shipping:')} {ord.courierName} · {bi('Resi:', 'Tracking:')}{' '}
                        <span className="font-mono font-bold">{ord.trackingNumber}</span>
                      </p>
                    ) : null}

                    {ord.paymentStatus === 'PAID' && ord.fulfillmentStatus === 'DISPATCHED' ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#B9DBA0] bg-[#DDF2C5] p-3">
                        <span className="font-medium text-[#28643B]">
                          {bi(
                            'Paket sedang/sudah dikirim. Klik untuk memverifikasi barang tiba ke Own Stock Anda.',
                            'Package dispatched. Confirm receipt to credit SKUs into your Own Stock.'
                          )}
                        </span>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={confirmingPackageOrderId === ord.id}
                          onClick={() => handleConfirmPackageReceipt(ord.id)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {confirmingPackageOrderId === ord.id
                              ? bi('Memproses...', 'Confirming...')
                              : bi('Konfirmasi Terima Paket', 'Confirm Package Receipt')}
                          </span>
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* ===================================================================== */}
      {/* 5. KATALOG PRODUK RESELLER                                            */}
      {/* ===================================================================== */}
      {!loading && menu === 'katalog_produk' ? (
        <Card padding="lg">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {bi('Katalog Produk & Harga Khusus Reseller', 'Reseller Product Catalog')}
              </h3>
              <p className="text-xs text-[#5A695E]">
                {bi(
                  'Lihat ketersediaan Own Stock maupun stok Dropship Hub/Pusat lalu tambahkan ke POS atau PO Beli Stok.',
                  'View Own Stock and Dropship Hub/Central availability and add directly to POS or PO.'
                )}
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setMenu('pos_order')}>
                {bi('Buka Keranjang POS', 'Open POS Cart')} ({cartLines.length})
              </Button>
              <Button variant="outline" size="sm" onClick={() => setMenu('beli_stok')}>
                {bi('Buka PO Beli Stok', 'Open Stock PO')} ({poLines.length})
              </Button>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
                  className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3.5 text-xs flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1">
                    <p className="font-semibold text-[#17211B]">
                      {sku.name} {sku.variantName ? `(${sku.variantName})` : ''}
                    </p>
                    <p className="font-mono text-[11px] text-[#5A695E]">{sku.sku ?? '-'}</p>
                    {isPriced ? (
                      <p className="text-[#28643B] font-semibold tabular-nums">
                        {bi('Harga Reseller:', 'Partner:')}{' '}
                        {formatCurrencyAmount(rule!.resellerSpecialPrice!, sku.currency)}
                      </p>
                    ) : (
                      <p className="text-[#8F5810]">{bi('Harga reseller belum diatur admin', 'Pricing pending admin')}</p>
                    )}
                    <p className="text-[11px] text-[#5A695E] tabular-nums">
                      Own Stock: <strong>{sku.ownStock.availableQty}</strong> · Dropship:{' '}
                      {sku.dropshipSources.reduce((s, d) => s + d.availableQty, 0)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!isPriced}
                      onClick={() => {
                        addSkuToCart(sku, false);
                        setMenu('pos_order');
                      }}
                    >
                      <span>{bi('+ Ke POS', '+ POS')}</span>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!rule?.isActive || !rule.resellerSpecialPrice}
                      onClick={() => {
                        addSkuToPo(sku);
                        setMenu('beli_stok');
                      }}
                    >
                      <span>{bi('+ PO Stok', '+ Stock PO')}</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* ===================================================================== */}
      {/* 6. POS / BUAT PESANAN (HYBRID 1 KERANJANG)                            */}
      {/* ===================================================================== */}
      {!loading && menu === 'pos_order' ? (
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

      {/* ===================================================================== */}
      {/* 7. PELANGGAN SAYA                                                     */}
      {/* ===================================================================== */}
      {!loading && menu === 'pelanggan_saya' ? (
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

      {/* ===================================================================== */}
      {/* 11 & 12. PESANAN DAN PENGIRIMAN / RIWAYAT PENJUALAN                   */}
      {/* ===================================================================== */}
      {!loading && (menu === 'pesanan_pengiriman' || menu === 'riwayat_penjualan') ? (
        <Card padding="lg">
          <h3 className="font-display text-base font-bold text-[#17211B]">
            {menu === 'pesanan_pengiriman'
              ? bi('Pesanan & Pelacakan Pengiriman Reseller', 'Reseller Orders & Fulfillment Tracking')
              : bi('Riwayat Penjualan & Detail Pesanan', 'Sales History & Order Detail')}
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

      {/* ===================================================================== */}
      {/* 8. BELI STOK (OWN STOCK PO)                                           */}
      {/* ===================================================================== */}
      {!loading && menu === 'beli_stok' ? (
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

      {/* ===================================================================== */}
      {/* 13. RIWAYAT PEMBELIAN STOK (PO OWN STOCK)                             */}
      {/* ===================================================================== */}
      {!loading && menu === 'riwayat_beli_stok' ? (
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

      {/* ===================================================================== */}
      {/* 9. STOK SAYA (OWN STOCK & MUTASI)                                     */}
      {/* ===================================================================== */}
      {!loading && menu === 'stok_saya' ? (
        <div className="space-y-5">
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
                        setMenu('pos_order');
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
      {/* 14. RINGKASAN KEUANGAN                                                */}
      {/* ===================================================================== */}
      {!loading && menu === 'ringkasan_keuangan' && financeData ? (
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
      {/* 15. LAPORAN PENJUALAN RESELLER                                        */}
      {/* ===================================================================== */}
      {!loading && menu === 'laporan_penjualan' && salesReportData ? (
        <div className="space-y-5">
          <Card padding="md">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#17211B]">
                  {bi('Laporan Penjualan Reseller (Real DB)', 'Reseller Sales Report (Real DB)')}
                </h3>
                <p className="text-xs text-[#5A695E]">
                  {bi(
                    'Ringkasan penjualan Own Stock, Dropship, dan Hybrid terverifikasi.',
                    'Verified Own Stock, Dropship, and Hybrid order performance.'
                  )}
                </p>
              </div>
              <select
                value={salesReportMode}
                onChange={(e) =>
                  setSalesReportMode(e.target.value as 'all' | 'own_stock' | 'dropship' | 'hybrid')
                }
                aria-label={bi('Filter metode pemenuhan laporan', 'Filter report mode')}
                className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-3 py-2 text-xs font-semibold"
              >
                <option value="all">{bi('Semua Metode (All)', 'All Modes')}</option>
                <option value="own_stock">Own Stock</option>
                <option value="dropship">Dropship</option>
                <option value="hybrid">Hybrid</option>
              </select>
            </div>
          </Card>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">{bi('TOTAL TRANSAKSI', 'ORDERS')}</p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#17211B]">
                {salesReportData.summary.ordersCount ?? 0}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">{bi('TOTAL OMZET', 'TOTAL REVENUE')}</p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#28643B]">
                {formatCurrencyAmount(salesReportData.summary.totalRevenue ?? 0, 'IDR')}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">{bi('UNIT OWN STOCK / DROPSHIP', 'UNITS OWN / DROPSHIP')}</p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums text-[#17211B]">
                {salesReportData.summary.ownStockUnits ?? 0} / {salesReportData.summary.dropshipUnits ?? 0}
              </p>
            </Card>
            <Card padding="sm">
              <p className="text-[11px] font-medium text-[#5A695E]">{bi('EST. LABA KOTOR', 'EST. GROSS PROFIT')}</p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#28643B]">
                {formatCurrencyAmount(salesReportData.summary.estimatedGrossProfit ?? 0, 'IDR')}
              </p>
            </Card>
          </div>

          <Card padding="none" className="overflow-hidden">
            {salesReportData.orders.length === 0 ? (
              <div className="p-8">
                <EmptyState
                  title={bi('Belum Ada Data Penjualan pada Filter Ini', 'No Sales Data for Selected Mode')}
                  description={bi(
                    'Buat pesanan penjualan reseller melalui menu POS / Buat Pesanan untuk melihat rincian laporan.',
                    'Submit POS or Dropship orders to populate this sales report.'
                  )}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#28643B] text-[#FFFFFF]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">{bi('No. Pesanan', 'Order #')}</th>
                      <th className="px-4 py-3 font-semibold">{bi('Pelanggan', 'Customer')}</th>
                      <th className="px-4 py-3 font-semibold">{bi('Metode', 'Mode')}</th>
                      <th className="px-4 py-3 text-right font-semibold">{bi('Total', 'Total')}</th>
                      <th className="px-4 py-3 text-right font-semibold">{bi('Est. Laba Kotor', 'Est. Profit')}</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE8D0] bg-[#FFFFFF] tabular-nums">
                    {salesReportData.orders.map((o) => (
                      <tr key={o.id} className="hover:bg-[#FAFFF4]">
                        <td className="px-4 py-2.5 font-mono font-semibold">{o.orderNumber}</td>
                        <td className="px-4 py-2.5">{o.guestName ?? '-'}</td>
                        <td className="px-4 py-2.5 uppercase font-semibold text-[#28643B]">
                          {o.fulfillmentMode ?? 'own_stock'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold">
                          {formatCurrencyAmount(o.totalAmount, o.currency)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-[#28643B]">
                          {formatCurrencyAmount(o.estimatedGrossProfit ?? 0, o.currency)}
                        </td>
                        <td className="px-4 py-2.5">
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
      {/* 16. REFERRAL LANGSUNG LEVEL 1                                         */}
      {/* ===================================================================== */}
      {!loading && menu === 'referral_langsung' && servicesData ? (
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
      ) : null}

      {/* ===================================================================== */}
      {/* 17. NOTIFIKASI RESELLER                                               */}
      {/* ===================================================================== */}
      {!loading && menu === 'notifikasi' && servicesData ? (
        <Card padding="lg">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
            <h3 className="font-display text-base font-bold text-[#17211B]">
              {bi('Notifikasi Kemitraan & Transaksi', 'Partnership & Order Notifications')}
            </h3>
          </div>
          <div className="mt-3 space-y-2 text-xs">
            {(servicesData.notifications ?? []).length === 0 ? (
              <p className="text-[#5A695E]">{bi('Belum ada notifikasi baru.', 'No notifications yet.')}</p>
            ) : (
              servicesData.notifications.map((n: any) => (
                <div key={n.recipientId} className="rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-3">
                  <p className="font-semibold text-[#17211B]">{n.title}</p>
                  <p className="mt-0.5 text-[#5A695E]">{n.message}</p>
                </div>
              ))
            )}
          </div>
        </Card>
      ) : null}

      {/* ===================================================================== */}
      {/* 18. PUSAT BANTUAN RESELLER                                            */}
      {/* ===================================================================== */}
      {!loading && menu === 'pusat_bantuan' && servicesData ? (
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
      ) : null}
    </div>
  );
}
