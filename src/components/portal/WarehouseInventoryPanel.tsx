import {
  ArrowLeftRight,
  Building2,
  ClipboardList,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatCurrencyAmount,
  type ProductRecord,
} from '../../shared/ecosystem';
import {
  WAREHOUSE_TYPES,
  formatMovementTypeLabel,
  formatTransferStatusLabel,
  formatWarehouseTypeLabel,
  type InventoryMovementType,
  type StockTransferStatus,
  type WarehouseType,
} from '../../shared/operations';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { SelectField, TextField } from '../ui/FormFields';
import { EmptyState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface BalanceRow {
  id: string;
  productId: string;
  productName: string;
  productSku: string | null;
  priceAmount: number | null;
  variantId: string | null;
  variantName: string | null;
  variantSku: string | null;
  warehouseId: string;
  warehouseName: string;
  warehouseCode: string;
  quantityAvailable: number;
  quantityReserved: number;
  quantityIncoming: number;
  quantityOutgoing: number;
  reorderThreshold: number;
  updatedAt: string;
}

interface MovementRow {
  id: string;
  productName: string;
  productSku: string | null;
  variantName: string | null;
  warehouseName: string;
  movementType: string;
  quantityDelta: number;
  quantityBefore: number;
  quantityAfter: number;
  referenceType: string;
  reason: string;
  actorName: string | null;
  createdAt: string;
}

interface WarehouseRow {
  id: string;
  code: string;
  name: string;
  warehouseType: WarehouseType;
  address: string;
  cityProvince: string;
  contactPerson: string | null;
  phone: string | null;
  status: string;
  totalAvailableUnits: number;
  operators: {
    id: string;
    userId: string;
    userName: string;
    userEmail: string;
    roleLabel: string;
  }[];
}

interface TransferRow {
  id: string;
  transferNumber: string;
  sourceWarehouseId: string;
  targetWarehouseId: string;
  sourceWarehouseName: string;
  targetWarehouseName: string;
  status: StockTransferStatus;
  trackingReference: string | null;
  notes: string | null;
  createdAt: string;
  items: {
    id: string;
    productId: string;
    productName: string;
    productSku: string | null;
    quantityRequested: number;
    quantityDispatched: number;
    quantityReceived: number;
  }[];
}

interface AssignableUser {
  id: string;
  fullName: string;
  email: string;
  memberId: string;
}

interface WarehouseInventoryPanelProps {
  canAdjustInventory: boolean;
  canManageTransfers: boolean;
  canManageWarehouses: boolean;
  onPublicDataChanged: () => Promise<void>;
}

const TRANSFER_NEXT_FLOW: Record<StockTransferStatus, StockTransferStatus[]> = {
  requested: ['under_review', 'approved', 'rejected'],
  under_review: ['approved', 'rejected'],
  approved: ['dispatched', 'cancelled'],
  dispatched: ['completed'],
  completed: [],
  rejected: [],
  cancelled: [],
};

const TRANSFER_TONE: Record<StockTransferStatus, 'success' | 'warning' | 'error' | 'info' | 'neutral'> = {
  requested: 'warning',
  under_review: 'info',
  approved: 'info',
  dispatched: 'info',
  completed: 'success',
  rejected: 'error',
  cancelled: 'neutral',
};

export function WarehouseInventoryPanel({
  canAdjustInventory,
  canManageTransfers,
  canManageWarehouses,
  onPublicDataChanged,
}: WarehouseInventoryPanelProps) {
  const { language, bi } = useLocalizedCopy();
  const [subTab, setSubTab] = useState<'balances' | 'transfers' | 'movements' | 'warehouses'>('balances');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const [balances, setBalances] = useState<BalanceRow[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [transfers, setTransfers] = useState<TransferRow[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseRow[]>([]);
  const [assignableUsers, setAssignableUsers] = useState<AssignableUser[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<ProductRecord[]>([]);

  // Filters
  const [whFilter, setWhFilter] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  // Adjustment modal
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjProductId, setAdjProductId] = useState('');
  const [adjVariantId, setAdjVariantId] = useState('');
  const [adjWarehouseId, setAdjWarehouseId] = useState('wh-main-central');
  const [adjType, setAdjType] = useState<InventoryMovementType>('adjustment_increase');
  const [adjQty, setAdjQty] = useState('10');
  const [adjThreshold, setAdjThreshold] = useState('10');
  const [adjReason, setAdjReason] = useState('');
  const [savingAdj, setSavingAdj] = useState(false);

  // Transfer modal
  const [trfOpen, setTrfOpen] = useState(false);
  const [trfSourceId, setTrfSourceId] = useState('');
  const [trfTargetId, setTrfTargetId] = useState('');
  const [trfProdId, setTrfProdId] = useState('');
  const [trfQty, setTrfQty] = useState('5');
  const [trfNotes, setTrfNotes] = useState('');

  // Warehouse form
  const [whFormOpen, setWhFormOpen] = useState(false);
  const [whCode, setWhCode] = useState('');
  const [whName, setWhName] = useState('');
  const [whType, setWhType] = useState<WarehouseType>('dgoinks_hub');
  const [whCity, setWhCity] = useState('');
  const [whAddr, setWhAddr] = useState('');
  const [whContact, setWhContact] = useState('');
  const [whPhone, setWhPhone] = useState('');

  // Operator assignment
  const [opWarehouseId, setOpWarehouseId] = useState('');
  const [opUserId, setOpUserId] = useState('');
  const [opRoleLabel, setOpRoleLabel] = useState('Operator Gudang');

  const getTransferActionLabel = (next: StockTransferStatus) => {
    switch (next) {
      case 'under_review':
        return bi('Mulai Tinjauan', 'Start Review');
      case 'approved':
        return bi('Setujui', 'Approve');
      case 'rejected':
        return bi('Tolak', 'Reject');
      case 'dispatched':
        return bi('Kirim Stok', 'Dispatch Stock');
      case 'cancelled':
        return bi('Batalkan', 'Cancel');
      case 'completed':
        return bi('Konfirmasi Diterima', 'Confirm Receipt');
      default:
        return formatTransferStatusLabel(next, language);
    }
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const bQs = new URLSearchParams();
      if (whFilter) bQs.set('warehouseId', whFilter);
      if (searchQ.trim()) bQs.set('q', searchQ.trim());
      if (lowStockOnly) bQs.set('lowStockOnly', 'true');

      const [balRes, movRes, trfRes, whRes, prodRes] = await Promise.all([
        apiFetch(`/api/operations/inventory/balances?${bQs.toString()}`, { credentials: 'same-origin' }),
        apiFetch(`/api/operations/inventory/movements?${whFilter ? `warehouseId=${whFilter}` : ''}`, {
          credentials: 'same-origin',
        }),
        apiFetch('/api/operations/stock-transfers', { credentials: 'same-origin' }),
        apiFetch('/api/operations/warehouses', { credentials: 'same-origin' }),
        fetch('/api/products'),
      ]);

      const [balData, movData, trfData, whData, prodData] = await Promise.all([
        balRes.json(),
        movRes.json(),
        trfRes.json(),
        whRes.json(),
        prodRes.json(),
      ]);

      setBalances(Array.isArray(balData.items) ? balData.items : []);
      setMovements(Array.isArray(movData.items) ? movData.items : []);
      setTransfers(Array.isArray(trfData.items) ? trfData.items : []);
      const whList: WarehouseRow[] = Array.isArray(whData.items) ? whData.items : [];
      setWarehouses(whList);
      setAssignableUsers(Array.isArray(whData.assignableUsers) ? whData.assignableUsers : []);
      const pList: ProductRecord[] = Array.isArray(prodData.items) ? prodData.items : [];
      setCatalogProducts(pList);

      if (!adjProductId && pList[0]) setAdjProductId(pList[0].id);
      if (!trfProdId && pList[0]) setTrfProdId(pList[0].id);
      if (!trfSourceId && whList[0]) setTrfSourceId(whList[0].id);
      if (!trfTargetId && whList[1]) setTrfTargetId(whList[1].id);
    } finally {
      setLoading(false);
    }
  }, [whFilter, searchQ, lowStockOnly]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handlePostAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAdj(true);
    setFeedback(null);
    try {
      const idempotencyKey = `adj-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
      const res = await apiFetch('/api/operations/inventory/adjustments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          productId: adjProductId,
          variantId: adjVariantId || null,
          warehouseId: adjWarehouseId,
          movementType: adjType,
          quantity: Number(adjQty),
          reorderThreshold: Number(adjThreshold) || 10,
          reason: adjReason,
          idempotencyKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ tone: 'err', text: data.message ?? bi('Gagal menerapkan penyesuaian stok.', 'Unable to apply stock adjustment.') });
        return;
      }
      setFeedback({ tone: 'ok', text: data.message ?? bi('Penyesuaian stok berhasil dicatat.', 'Inventory adjustment recorded.') });
      setAdjReason('');
      setAdjOpen(false);
      await loadAll();
      await onPublicDataChanged();
    } finally {
      setSavingAdj(false);
    }
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await apiFetch('/api/operations/stock-transfers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        sourceWarehouseId: trfSourceId,
        targetWarehouseId: trfTargetId,
        notes: trfNotes,
        items: [{ productId: trfProdId, quantityRequested: Number(trfQty) }],
      }),
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message ?? bi('Transfer stok dibuat.', 'Updated.') });
    if (res.ok) {
      setTrfOpen(false);
      setTrfNotes('');
      await loadAll();
    }
  };

  const handleTransitionTransfer = async (transferId: string, nextStatus: StockTransferStatus) => {
    setFeedback(null);
    const res = await apiFetch(`/api/operations/stock-transfers/${transferId}/transition`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ status: nextStatus }),
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message ?? bi('Status transfer diperbarui.', 'Updated.') });
    if (res.ok) {
      await loadAll();
      await onPublicDataChanged();
    }
  };

  const handleCreateWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await apiFetch('/api/operations/warehouses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        code: whCode,
        name: whName,
        warehouseType: whType,
        cityProvince: whCity,
        address: whAddr,
        contactPerson: whContact,
        phone: whPhone,
      }),
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message ?? bi('Gudang disimpan.', 'Saved.') });
    if (res.ok) {
      setWhFormOpen(false);
      setWhCode('');
      setWhName('');
      setWhCity('');
      setWhAddr('');
      setWhContact('');
      setWhPhone('');
      await loadAll();
    }
  };

  const handleAssignOperator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!opWarehouseId || !opUserId) return;
    setFeedback(null);
    const res = await apiFetch(`/api/operations/warehouses/${opWarehouseId}/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ userId: opUserId, roleLabel: opRoleLabel }),
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message ?? bi('Operator ditugaskan.', 'Assigned.') });
    if (res.ok) {
      setOpWarehouseId('');
      await loadAll();
    }
  };

  const handleRemoveOperator = async (warehouseId: string, userId: string) => {
    await apiFetch(`/api/operations/warehouses/${warehouseId}/users/${userId}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    await loadAll();
  };

  const selectedAdjProduct = catalogProducts.find((p) => p.id === adjProductId);

  return (
    <div className="space-y-6">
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

      {/* Top Sub-Navigation */}
      <Card padding="sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex max-w-full overflow-x-auto rounded-[10px] bg-[#F1F3F2] p-1 text-xs">
            {(
              [
                ['balances', bi('Saldo Stok', 'Stock Balances')],
                ['transfers', `${bi('Transfer Stok', 'Stock Transfers')} (${transfers.length})`],
                ['movements', bi('Buku Besar Mutasi', 'Movements Ledger')],
                ['warehouses', `${bi('Gudang', 'Warehouses')} (${warehouses.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSubTab(key)}
                className={`whitespace-nowrap rounded-[8px] px-3 py-1.5 font-semibold cursor-pointer ${
                  subTab === key
                    ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                    : 'text-[#5A695E] hover:text-[#17211B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            {canAdjustInventory ? (
              <Button variant="primary" size="sm" onClick={() => setAdjOpen(true)}>
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{bi('Sesuaikan Stok', 'Adjust Stock')}</span>
              </Button>
            ) : null}
            {canManageTransfers ? (
              <Button variant="outline" size="sm" onClick={() => setTrfOpen(true)}>
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{bi('Ajukan Transfer', 'Request Transfer')}</span>
              </Button>
            ) : null}
          </div>
        </div>
      </Card>

      {loading ? (
        <LoadingState rows={4} />
      ) : null}

      {/* 1. Balances View */}
      {!loading && subTab === 'balances' ? (
        <Card padding="lg">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#17211B]">
                {bi('Saldo Inventaris Gudang', 'Warehouse Inventory Balances')}
              </h2>
              <p className="text-xs text-[#5A695E]">
                {bi(
                  'Melacak stok tersedia, dicadangkan, masuk, dan keluar untuk setiap gudang dan SKU.',
                  'Tracks available, reserved, incoming, and outgoing stock per warehouse and SKU.'
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7F8D82]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder={bi('Cari produk atau SKU...', 'Filter product or SKU...')}
                  className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] pl-8 pr-3 text-xs text-[#17211B]"
                />
              </div>

              <select
                aria-label={bi('Filter gudang', 'Filter warehouse')}
                value={whFilter}
                onChange={(e) => setWhFilter(e.target.value)}
                className="h-9 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-xs text-[#17211B]"
              >
                <option value="">{bi('Semua Gudang', 'All Warehouses')}</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-1.5 text-xs text-[#17211B] cursor-pointer">
                <input
                  type="checkbox"
                  checked={lowStockOnly}
                  onChange={(e) => setLowStockOnly(e.target.checked)}
                  className="h-4 w-4 accent-[#28643B]"
                />
                <span>{bi('Hanya Stok Menipis', 'Low Stock Only')}</span>
              </label>
            </div>
          </div>

          <div className="mt-4">
            {balances.length === 0 ? (
              <EmptyState
                title={bi('Saldo Stok Tidak Ditemukan', 'No Matching Stock Balances')}
                description={bi(
                  'Gunakan Sesuaikan Stok di atas atau catat Penerimaan Barang PO untuk mengisi stok gudang.',
                  'Use Adjust Stock above or record a Purchase Order Goods Receipt to initialize warehouse inventory.'
                )}
              />
            ) : (
              <div className="overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAFFF4] text-[#5A695E]">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">{bi('Produk / Varian', 'Product / Variant')}</th>
                      <th className="px-4 py-2.5 font-semibold">{bi('Gudang', 'Warehouse')}</th>
                      <th className="px-4 py-2.5 font-semibold text-right">{bi('Tersedia', 'Available')}</th>
                      <th className="px-4 py-2.5 font-semibold text-right">{bi('Dipesan', 'Reserved')}</th>
                      <th className="px-4 py-2.5 font-semibold text-right">{bi('Masuk / Keluar', 'In / Out')}</th>
                      <th className="px-4 py-2.5 font-semibold text-right">{bi('Batas Minimum', 'Reorder At')}</th>
                      <th className="px-4 py-2.5 font-semibold">{bi('Kondisi', 'Health')}</th>
                      {canAdjustInventory ? (
                        <th className="px-4 py-2.5 font-semibold text-right">{bi('Aksi', 'Action')}</th>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE8D0]">
                    {balances.map((b) => {
                      const statusTone =
                        b.quantityAvailable <= 0
                          ? 'error'
                          : b.quantityAvailable <= b.reorderThreshold
                            ? 'warning'
                            : 'success';
                      const statusLabel =
                        b.quantityAvailable <= 0
                          ? bi('Stok Habis', 'Out of Stock')
                          : b.quantityAvailable <= b.reorderThreshold
                            ? bi('Menipis', 'Low Stock')
                            : bi('Tersedia', 'In Stock');

                      return (
                        <tr key={b.id} className="hover:bg-[#FAFFF4]/60">
                          <td className="px-4 py-3">
                            <p className="font-semibold text-[#17211B]">{b.productName}</p>
                            <p className="font-mono text-[11px] text-[#5A695E]">
                              {b.variantSku ?? b.productSku ?? 'DASAR'}
                              {b.variantName ? ` · ${b.variantName}` : ''}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-[#5A695E]">
                            {b.warehouseName}{' '}
                            <span className="font-mono text-[11px]">({b.warehouseCode})</span>
                          </td>
                          <td className="px-4 py-3 text-right font-bold tabular-nums text-[#28643B]">
                            {b.quantityAvailable.toLocaleString(language === 'id' ? 'id-ID' : 'en-US')}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums text-[#5A695E]">
                            {b.quantityReserved}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums text-[#5A695E]">
                            +{b.quantityIncoming} / -{b.quantityOutgoing}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums text-[#5A695E]">
                            {b.reorderThreshold}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge tone={statusTone} label={statusLabel} />
                          </td>
                          {canAdjustInventory ? (
                            <td className="px-4 py-3 text-right">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setAdjProductId(b.productId);
                                  setAdjVariantId(b.variantId ?? '');
                                  setAdjWarehouseId(b.warehouseId);
                                  setAdjThreshold(String(b.reorderThreshold));
                                  setAdjOpen(true);
                                }}
                              >
                                {bi('Sesuaikan', 'Adjust')}
                              </Button>
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Card>
      ) : null}

      {/* 2. Stock Transfers View */}
      {!loading && subTab === 'transfers' ? (
        <Card padding="lg">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#17211B]">
                {bi('Transfer Stok Antargudang', 'Inter-Warehouse Stock Transfers')}
              </h2>
              <p className="text-xs text-[#5A695E]">
                {bi(
                  'Alur terstruktur: Diajukan → Ditinjau → Disetujui → Dikirim → Selesai.',
                  'Structured workflow: Requested → Under Review → Approved → Dispatched → Completed.'
                )}
              </p>
            </div>
            {canManageTransfers ? (
              <Button variant="primary" size="sm" onClick={() => setTrfOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{bi('Transfer Baru', 'New Transfer')}</span>
              </Button>
            ) : null}
          </div>

          <div className="mt-4">
            {transfers.length === 0 ? (
              <EmptyState
                title={bi('Belum Ada Transfer Stok', 'No Stock Transfers Created')}
                description={bi(
                  'Ajukan pemindahan stok antargudang antara Gudang Pusat, Distributor, dan DGOINKS Hub.',
                  'Request an inter-warehouse stock movement between Main Warehouse, Distributors, and DGOINKS Hubs.'
                )}
              />
            ) : (
              <div className="space-y-3">
                {transfers.map((trf) => {
                  const nextStatuses = canManageTransfers ? TRANSFER_NEXT_FLOW[trf.status] ?? [] : [];
                  return (
                    <div
                      key={trf.id}
                      className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-mono text-sm font-bold text-[#17211B]">
                            {trf.transferNumber}
                          </p>
                          <p className="text-xs text-[#5A695E]">
                            {trf.sourceWarehouseName} → {trf.targetWarehouseName} ·{' '}
                            {trf.createdAt.slice(0, 16).replace('T', ' ')}
                          </p>
                        </div>
                        <StatusBadge
                          tone={TRANSFER_TONE[trf.status] ?? 'neutral'}
                          label={formatTransferStatusLabel(trf.status, language)}
                        />
                      </div>

                      <div className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3 text-xs space-y-1">
                        {trf.items.map((it) => (
                          <div key={it.id} className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium text-[#17211B]">
                              {it.productName} {it.productSku ? `(${it.productSku})` : ''}
                            </span>
                            <span className="tabular-nums text-[#5A695E]">
                              {bi('Diminta:', 'Req:')} <strong className="text-[#17211B]">{it.quantityRequested}</strong> ·{' '}
                              {bi('Dikirim:', 'Disp:')} {it.quantityDispatched} · {bi('Diterima:', 'Recv:')} {it.quantityReceived}
                            </span>
                          </div>
                        ))}
                      </div>

                      {nextStatuses.length > 0 ? (
                        <div className="flex flex-wrap justify-end gap-2 pt-1">
                          {nextStatuses.map((nextSt) => (
                            <Button
                              key={nextSt}
                              variant={
                                nextSt === 'rejected' || nextSt === 'cancelled'
                                  ? 'ghost'
                                  : 'primary'
                              }
                              size="sm"
                              onClick={() => handleTransitionTransfer(trf.id, nextSt)}
                              className={
                                nextSt === 'rejected' || nextSt === 'cancelled'
                                  ? 'text-[#9F303F] hover:bg-[#FCEEEF]'
                                  : undefined
                              }
                            >
                              {getTransferActionLabel(nextSt)}
                            </Button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Card>
      ) : null}

      {/* 3. Movements Ledger View */}
      {!loading && subTab === 'movements' ? (
        <Card padding="lg">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-[#17211B]">
                {bi('Buku Besar Mutasi Stok Terlacak', 'Traceable Inventory Movements Ledger')}
              </h2>
              <p className="text-xs text-[#5A695E]">
                {bi(
                  'Setiap perubahan jumlah stok mencatat saldo sebelum/sesudah, dokumen referensi, alasan, dan petugas.',
                  'Every quantity delta records before/after stock, reference entity, reason, and operator.'
                )}
              </p>
            </div>
            <ClipboardList className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
          </div>

          <div className="mt-4">
            {movements.length === 0 ? (
              <EmptyState
                title={bi('Buku Besar Mutasi Masih Kosong', 'Ledger Is Currently Empty')}
                description={bi(
                  'Mutasi tercatat otomatis saat penerimaan barang PO, penyesuaian stok, transfer, atau retur.',
                  'Movements appear automatically upon purchase receipts, stock adjustments, transfers, or returns.'
                )}
              />
            ) : (
              <div className="overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAFFF4] text-[#5A695E]">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">{bi('Waktu', 'Timestamp')}</th>
                      <th className="px-4 py-2.5 font-semibold">{bi('Produk', 'Product')}</th>
                      <th className="px-4 py-2.5 font-semibold">{bi('Gudang', 'Warehouse')}</th>
                      <th className="px-4 py-2.5 font-semibold">{bi('Jenis Mutasi', 'Type')}</th>
                      <th className="px-4 py-2.5 font-semibold text-right">{bi('Selisih', 'Delta')}</th>
                      <th className="px-4 py-2.5 font-semibold text-right">{bi('Sebelum → Sesudah', 'Before → After')}</th>
                      <th className="px-4 py-2.5 font-semibold">{bi('Alasan & Petugas', 'Reason & Actor')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE8D0]">
                    {movements.map((m) => (
                      <tr key={m.id}>
                        <td className="px-4 py-2.5 whitespace-nowrap tabular-nums text-[#5A695E]">
                          {m.createdAt.slice(0, 16).replace('T', ' ')}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-[#17211B]">
                          {m.productName}
                          {m.variantName ? ` (${m.variantName})` : ''}
                        </td>
                        <td className="px-4 py-2.5 text-[#5A695E]">{m.warehouseName}</td>
                        <td className="px-4 py-2.5 text-[11px] font-medium text-[#28643B]">
                          {formatMovementTypeLabel(m.movementType, language)}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-mono font-bold tabular-nums ${
                            m.quantityDelta > 0 ? 'text-[#28643B]' : 'text-[#9F303F]'
                          }`}
                        >
                          {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {m.quantityBefore} → <strong>{m.quantityAfter}</strong>
                        </td>
                        <td className="px-4 py-2.5 text-[#5A695E]">
                          {m.reason}
                          {m.actorName ? ` · ${m.actorName}` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Card>
      ) : null}

      {/* 4. Warehouses & Operator Assignment */}
      {!loading && subTab === 'warehouses' ? (
        <Card padding="lg">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#17211B]">
                {bi('Gudang, DGOINKS Hub & Operator', 'Warehouses, Hubs & Operators')}
              </h2>
              <p className="text-xs text-[#5A695E]">
                {bi(
                  'Kelola fasilitas penyimpanan PT AINK JAYA SEJAHTERA dan tugaskan staf pengelola gudang.',
                  'Manage PT AINK JAYA SEJAHTERA storage facilities and assign accountable staff operators.'
                )}
              </p>
            </div>
            {canManageWarehouses ? (
              <Button variant="primary" size="sm" onClick={() => setWhFormOpen((p) => !p)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{whFormOpen ? bi('Tutup Formulir', 'Close Form') : bi('Tambah Gudang', 'Add Warehouse')}</span>
              </Button>
            ) : null}
          </div>

          {whFormOpen && canManageWarehouses ? (
            <form
              onSubmit={handleCreateWarehouse}
              className="mt-4 grid gap-3 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:grid-cols-2"
            >
              <TextField
                id="wh-code"
                label={bi('Kode Gudang *', 'Warehouse Code *')}
                placeholder="WH-SBY-01"
                value={whCode}
                onChange={(e) => setWhCode(e.target.value)}
              />
              <TextField
                id="wh-name"
                label={bi('Nama Gudang *', 'Warehouse Name *')}
                placeholder={bi('Hub Regional Surabaya', 'Surabaya Regional Hub')}
                value={whName}
                onChange={(e) => setWhName(e.target.value)}
              />
              <SelectField
                id="wh-type"
                label={bi('Jenis Fasilitas', 'Facility Type')}
                value={whType}
                onChange={(e) => setWhType(e.target.value as WarehouseType)}
                options={WAREHOUSE_TYPES.map((t) => ({
                  value: t,
                  label: formatWarehouseTypeLabel(t, language),
                }))}
              />
              <TextField
                id="wh-city"
                label={bi('Kota / Provinsi *', 'City / Province *')}
                value={whCity}
                onChange={(e) => setWhCity(e.target.value)}
              />
              <div className="sm:col-span-2">
                <TextField
                  id="wh-addr"
                  label={bi('Alamat Lengkap Gudang *', 'Full Facility Address *')}
                  value={whAddr}
                  onChange={(e) => setWhAddr(e.target.value)}
                />
              </div>
              <TextField
                id="wh-contact"
                label={bi('Penanggung Jawab', 'Contact Person')}
                value={whContact}
                onChange={(e) => setWhContact(e.target.value)}
              />
              <TextField
                id="wh-phone"
                label={bi('Nomor Telepon', 'Phone')}
                value={whPhone}
                onChange={(e) => setWhPhone(e.target.value)}
              />
              <div className="sm:col-span-2 flex justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setWhFormOpen(false)}>
                  {bi('Batal', 'Cancel')}
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  {bi('Simpan Gudang', 'Save Warehouse')}
                </Button>
              </div>
            </form>
          ) : null}

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {warehouses.map((w) => (
              <div
                key={w.id}
                className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                      <span className="font-display text-sm font-bold text-[#17211B]">{w.name}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#5A695E]">
                      <span className="font-mono">{w.code}</span> ·{' '}
                      {formatWarehouseTypeLabel(w.warehouseType, language)}
                    </p>
                    <p className="mt-1 text-xs text-[#5A695E]">
                      {w.address}, {w.cityProvince}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <StatusBadge
                      tone={w.status === 'active' ? 'success' : 'neutral'}
                      label={`${w.totalAvailableUnits} ${bi('unit', 'units')}`}
                    />
                  </div>
                </div>

                {/* Operators */}
                <div className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#17211B]">
                      {bi('Operator Terdaftar', 'Assigned Operators')} ({w.operators.length})
                    </span>
                    {canManageWarehouses ? (
                      <button
                        type="button"
                        onClick={() => {
                          setOpWarehouseId(w.id);
                          setOpUserId(assignableUsers[0]?.id ?? '');
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#28643B] hover:underline cursor-pointer"
                      >
                        <UserPlus className="h-3 w-3" aria-hidden="true" />
                        <span>{bi('Tugaskan', 'Assign')}</span>
                      </button>
                    ) : null}
                  </div>
                  {w.operators.length === 0 ? (
                    <p className="text-[11px] text-[#5A695E]">
                      {bi('Belum ada operator khusus yang ditugaskan.', 'No specific operators assigned yet.')}
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {w.operators.map((op) => (
                        <div key={op.id} className="flex items-center justify-between">
                          <span>
                            {op.userName} · <span className="text-[#5A695E]">{op.roleLabel}</span>
                          </span>
                          {canManageWarehouses ? (
                            <button
                              type="button"
                              aria-label={bi(`Hapus ${op.userName}`, `Remove ${op.userName}`)}
                              onClick={() => handleRemoveOperator(w.id, op.userId)}
                              className="text-[#9F303F] hover:underline cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}

                  {opWarehouseId === w.id ? (
                    <form onSubmit={handleAssignOperator} className="mt-2 flex flex-wrap gap-2 border-t border-[#DCE8D0] pt-2">
                      <select
                        value={opUserId}
                        onChange={(e) => setOpUserId(e.target.value)}
                        className="h-8 flex-1 min-w-[140px] rounded-[8px] border border-[#DCE8D0] px-2 text-xs"
                      >
                        {assignableUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.fullName} ({u.memberId})
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={opRoleLabel}
                        onChange={(e) => setOpRoleLabel(e.target.value)}
                        placeholder={bi('Label tugas', 'Role label')}
                        className="h-8 w-32 rounded-[8px] border border-[#DCE8D0] px-2 text-xs"
                      />
                      <Button type="submit" variant="primary" size="sm">
                        {bi('Tambah', 'Add')}
                      </Button>
                    </form>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {/* Modal: Adjust Stock */}
      {adjOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#17211B]/45 p-3 sm:p-4 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={bi('Sesuaikan Saldo Inventaris', 'Adjust Inventory Balance')}
            className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-[18px] border border-[#DCE8D0] bg-[#FFFFFF] p-4 sm:p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#DCE8D0] pb-3">
              <h3 className="font-display text-base sm:text-lg font-bold text-[#17211B]">
                {bi('Catat Penyesuaian Stok', 'Record Inventory Adjustment')}
              </h3>
              <button
                type="button"
                aria-label={bi('Tutup jendela penyesuaian', 'Close adjustment modal')}
                onClick={() => setAdjOpen(false)}
                className="rounded p-1.5 text-[#5A695E] hover:bg-[#FAFFF4] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handlePostAdjustment} className="mt-4 space-y-3">
              <SelectField
                id="adj-wh"
                label={bi('Gudang *', 'Warehouse *')}
                value={adjWarehouseId}
                onChange={(e) => setAdjWarehouseId(e.target.value)}
                options={warehouses.map((w) => ({ value: w.id, label: `${w.name} (${w.code})` }))}
              />
              <SelectField
                id="adj-prod"
                label={bi('Produk *', 'Product *')}
                value={adjProductId}
                onChange={(e) => {
                  setAdjProductId(e.target.value);
                  setAdjVariantId('');
                }}
                options={catalogProducts.map((p) => ({
                  value: p.id,
                  label: `${p.name}${p.sku ? ` (${p.sku})` : ''}`,
                }))}
              />
              {selectedAdjProduct?.variants && selectedAdjProduct.variants.length > 0 ? (
                <SelectField
                  id="adj-var"
                  label={bi('Varian (Opsional)', 'Variant (Optional)')}
                  value={adjVariantId}
                  onChange={(e) => setAdjVariantId(e.target.value)}
                  options={[
                    { value: '', label: bi('Stok Produk Dasar', 'Base Product Stock') },
                    ...selectedAdjProduct.variants.map((v) => ({
                      value: v.id,
                      label: `${v.variantName} (${v.sku})`,
                    })),
                  ]}
                />
              ) : null}
              <SelectField
                id="adj-type"
                label={bi('Jenis Mutasi *', 'Movement Type *')}
                value={adjType}
                onChange={(e) => setAdjType(e.target.value as InventoryMovementType)}
                options={[
                  { value: 'adjustment_increase', label: bi('Penambahan Stok (+)', 'Stock Increase (+)') },
                  { value: 'adjustment_decrease', label: bi('Pengurangan Stok (-)', 'Stock Decrease (-)') },
                  { value: 'damage_expiry', label: bi('Rusak / Kedaluwarsa (-)', 'Damaged / Expired Write-off (-)') },
                  { value: 'supplier_return', label: bi('Retur ke Pemasok (-)', 'Supplier Return (-)') },
                ]}
              />
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  id="adj-qty"
                  type="number"
                  min="1"
                  label={bi('Jumlah *', 'Quantity *')}
                  value={adjQty}
                  onChange={(e) => setAdjQty(e.target.value)}
                />
                <TextField
                  id="adj-thresh"
                  type="number"
                  min="0"
                  label={bi('Batas Peringatan Stok', 'Reorder Alert Level')}
                  value={adjThreshold}
                  onChange={(e) => setAdjThreshold(e.target.value)}
                />
              </div>
              <TextField
                id="adj-reason"
                label={bi('Alasan Audit *', 'Audit Reason *')}
                placeholder={bi('Stock opname bulanan / Kedatangan batch', 'Cycle count reconciliation / Batch arrival')}
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setAdjOpen(false)}>
                  {bi('Batal', 'Cancel')}
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={savingAdj}>
                  {savingAdj ? bi('Menyimpan...', 'Recording...') : bi('Simpan Penyesuaian', 'Commit Adjustment')}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Modal: Request Stock Transfer */}
      {trfOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#17211B]/45 p-3 sm:p-4 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={bi('Ajukan Transfer Stok Antargudang', 'Request Inter-Warehouse Stock Transfer')}
            className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-[18px] border border-[#DCE8D0] bg-[#FFFFFF] p-4 sm:p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#DCE8D0] pb-3">
              <h3 className="font-display text-base sm:text-lg font-bold text-[#17211B]">
                {bi('Ajukan Transfer Stok', 'Request Stock Transfer')}
              </h3>
              <button
                type="button"
                aria-label={bi('Tutup jendela transfer', 'Close transfer modal')}
                onClick={() => setTrfOpen(false)}
                className="rounded p-1.5 text-[#5A695E] hover:bg-[#FAFFF4] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreateTransfer} className="mt-4 space-y-3">
              <SelectField
                id="trf-src"
                label={bi('Gudang Asal *', 'Source Warehouse *')}
                value={trfSourceId}
                onChange={(e) => setTrfSourceId(e.target.value)}
                options={warehouses.map((w) => ({ value: w.id, label: `${w.name} (${w.code})` }))}
              />
              <SelectField
                id="trf-dst"
                label={bi('Gudang Tujuan *', 'Destination Warehouse *')}
                value={trfTargetId}
                onChange={(e) => setTrfTargetId(e.target.value)}
                options={warehouses.map((w) => ({ value: w.id, label: `${w.name} (${w.code})` }))}
              />
              <SelectField
                id="trf-prod"
                label={bi('Produk *', 'Product *')}
                value={trfProdId}
                onChange={(e) => setTrfProdId(e.target.value)}
                options={catalogProducts.map((p) => ({
                  value: p.id,
                  label: `${p.name}${p.sku ? ` (${p.sku})` : ''}`,
                }))}
              />
              <TextField
                id="trf-qty"
                type="number"
                min="1"
                label={bi('Jumlah Diminta *', 'Requested Quantity *')}
                value={trfQty}
                onChange={(e) => setTrfQty(e.target.value)}
              />
              <TextField
                id="trf-notes"
                label={bi('Catatan Transfer', 'Transfer Notes')}
                placeholder={bi('Pengisian stok mingguan DGOINKS Hub', 'Weekly Hub replenishment batch')}
                value={trfNotes}
                onChange={(e) => setTrfNotes(e.target.value)}
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setTrfOpen(false)}>
                  {bi('Batal', 'Cancel')}
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  {bi('Kirim Permintaan Transfer', 'Submit Transfer Request')}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
