import {
  Building,
  FileText,
  PackageCheck,
  Plus,
  Truck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatAccountStatusLabel,
  formatCurrencyAmount,
  type ProductRecord,
} from '../../shared/ecosystem';
import {
  formatPoStatusLabel,
  type PurchaseOrderStatus,
} from '../../shared/operations';
import { useLocalizedCopy } from '../../utils/languageContext';
import { apiFetch } from '../../utils/sessionClient';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { SelectField, TextField } from '../ui/FormFields';
import { EmptyState, LoadingState } from '../ui/StateViews';
import { StatusBadge } from '../ui/StatusBadge';

interface SupplierRow {
  id: string;
  code: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string | null;
  address: string | null;
  cityProvince: string;
  notes: string | null;
  status: string;
}

interface PoItemRow {
  id: string;
  productId: string;
  productNameSnapshot: string;
  skuSnapshot: string | null;
  quantityOrdered: number;
  quantityReceived: number;
  unitCostAmount: number;
  lineTotalAmount: number;
}

interface PurchaseOrderRow {
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  targetWarehouseId: string;
  warehouseName: string;
  status: PurchaseOrderStatus;
  expectedDeliveryAt: string | null;
  subtotalAmount: number;
  totalAmount: number;
  currency: string;
  notes: string | null;
  createdAt: string;
  items: PoItemRow[];
  receipts: {
    id: string;
    receiptNumber: string;
    receivedAt: string;
    notes: string | null;
  }[];
}

interface WarehouseOption {
  id: string;
  code: string;
  name: string;
}

interface SupplierProcurementPanelProps {
  canManageSuppliers: boolean;
  canManagePo: boolean;
  onPublicDataChanged: () => Promise<void>;
}

const PO_STATUS_TONE: Record<PurchaseOrderStatus, 'success' | 'warning' | 'error' | 'info' | 'neutral'> = {
  draft: 'neutral',
  pending_approval: 'warning',
  approved: 'info',
  ordered: 'info',
  partially_received: 'warning',
  received: 'success',
  closed: 'success',
  cancelled: 'error',
};

const PO_NEXT_FLOW: Record<PurchaseOrderStatus, PurchaseOrderStatus[]> = {
  draft: ['pending_approval', 'approved', 'cancelled'],
  pending_approval: ['approved', 'cancelled'],
  approved: ['ordered', 'cancelled'],
  ordered: ['cancelled'],
  partially_received: ['closed'],
  received: ['closed'],
  closed: [],
  cancelled: [],
};

export function SupplierProcurementPanel({
  canManageSuppliers,
  canManagePo,
  onPublicDataChanged,
}: SupplierProcurementPanelProps) {
  const { language, bi } = useLocalizedCopy();
  const [subTab, setSubTab] = useState<'purchase_orders' | 'suppliers'>('purchase_orders');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrderRow[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);

  // Supplier form
  const [supFormOpen, setSupFormOpen] = useState(false);
  const [supCode, setSupCode] = useState('');
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supCity, setSupCity] = useState('');
  const [supAddress, setSupAddress] = useState('');

  // PO Creation modal
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [poSupplierId, setPoSupplierId] = useState('');
  const [poWarehouseId, setPoWarehouseId] = useState('wh-main-central');
  const [poExpectedDate, setPoExpectedDate] = useState('');
  const [poNotes, setPoNotes] = useState('');
  const [poProdId, setPoProdId] = useState('');
  const [poQty, setPoQty] = useState('25');
  const [poUnitCost, setPoUnitCost] = useState('45000');

  // Goods Receipt modal
  const [grnPo, setGrnPo] = useState<PurchaseOrderRow | null>(null);
  const [grnQtys, setGrnQtys] = useState<Record<string, string>>({});
  const [grnNotes, setGrnNotes] = useState('');

  const getPoActionLabel = (next: PurchaseOrderStatus) => {
    switch (next) {
      case 'pending_approval':
        return bi('Ajukan Persetujuan', 'Submit Approval');
      case 'approved':
        return bi('Setujui PO', 'Approve PO');
      case 'ordered':
        return bi('Tandai Dipesan', 'Mark Ordered');
      case 'closed':
        return bi('Tutup PO', 'Close PO');
      case 'cancelled':
        return bi('Batalkan PO', 'Cancel PO');
      default:
        return formatPoStatusLabel(next, language);
    }
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [supRes, poRes, whRes, prodRes] = await Promise.all([
        apiFetch('/api/operations/suppliers', { credentials: 'same-origin' }),
        apiFetch('/api/operations/purchase-orders', { credentials: 'same-origin' }),
        apiFetch('/api/operations/warehouses', { credentials: 'same-origin' }),
        fetch('/api/products'),
      ]);
      const [supData, poData, whData, prodData] = await Promise.all([
        supRes.json(),
        poRes.json(),
        whRes.json(),
        prodRes.json(),
      ]);
      const supList: SupplierRow[] = Array.isArray(supData.items) ? supData.items : [];
      const whList: WarehouseOption[] = Array.isArray(whData.items) ? whData.items : [];
      const prodList: ProductRecord[] = Array.isArray(prodData.items) ? prodData.items : [];

      setSuppliers(supList);
      setPurchaseOrders(Array.isArray(poData.items) ? poData.items : []);
      setWarehouses(whList);
      setProducts(prodList);

      if (!poSupplierId && supList[0]) setPoSupplierId(supList[0].id);
      if (!poWarehouseId && whList[0]) setPoWarehouseId(whList[0].id);
      if (!poProdId && prodList[0]) setPoProdId(prodList[0].id);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await apiFetch('/api/operations/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        code: supCode,
        name: supName,
        contactPerson: supContact,
        phone: supPhone,
        email: supEmail,
        cityProvince: supCity,
        address: supAddress,
      }),
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message ?? bi('Pemasok disimpan.', 'Saved.') });
    if (res.ok) {
      setSupFormOpen(false);
      setSupCode('');
      setSupName('');
      setSupContact('');
      setSupPhone('');
      setSupEmail('');
      setSupCity('');
      setSupAddress('');
      await loadData();
    }
  };

  const handleToggleSupplierStatus = async (s: SupplierRow) => {
    const next = s.status === 'active' ? 'inactive' : 'active';
    await apiFetch(`/api/operations/suppliers/${s.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ status: next }),
    });
    await loadData();
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await apiFetch('/api/operations/purchase-orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        supplierId: poSupplierId,
        targetWarehouseId: poWarehouseId,
        expectedDeliveryAt: poExpectedDate || null,
        notes: poNotes,
        items: [
          {
            productId: poProdId,
            quantityOrdered: Number(poQty),
            unitCostAmount: Number(poUnitCost),
          },
        ],
      }),
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message ?? bi('Purchase Order dibuat.', 'Saved.') });
    if (res.ok) {
      setPoModalOpen(false);
      setPoNotes('');
      await loadData();
    }
  };

  const handleTransitionPo = async (poId: string, status: PurchaseOrderStatus) => {
    setFeedback(null);
    const res = await apiFetch(`/api/operations/purchase-orders/${poId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message ?? bi('Status PO diperbarui.', 'Updated.') });
    if (res.ok) {
      await loadData();
      await onPublicDataChanged();
    }
  };

  const openGrnModal = (po: PurchaseOrderRow) => {
    const defaults: Record<string, string> = {};
    for (const it of po.items) {
      const rem = Math.max(0, it.quantityOrdered - it.quantityReceived);
      defaults[it.id] = String(rem);
    }
    setGrnQtys(defaults);
    setGrnNotes('');
    setGrnPo(po);
  };

  const handleSubmitGrn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grnPo) return;
    setFeedback(null);
    const lines = grnPo.items
      .map((it) => ({
        poItemId: it.id,
        quantityReceived: Number(grnQtys[it.id] ?? 0),
      }))
      .filter((l) => l.quantityReceived > 0);

    const res = await apiFetch(`/api/operations/purchase-orders/${grnPo.id}/receipts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        items: lines,
        notes: grnNotes,
        idempotencyKey: `grn-${grnPo.id}-${Date.now()}`,
      }),
    });
    const data = await res.json();
    setFeedback({ tone: res.ok ? 'ok' : 'err', text: data.message ?? bi('Penerimaan barang dicatat.', 'Receipt recorded.') });
    if (res.ok) {
      setGrnPo(null);
      await loadData();
      await onPublicDataChanged();
    }
  };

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

      <Card padding="sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex max-w-full overflow-x-auto rounded-[10px] bg-[#F1F3F2] p-1 text-xs">
            <button
              type="button"
              onClick={() => setSubTab('purchase_orders')}
              className={`whitespace-nowrap rounded-[8px] px-3 py-1.5 font-semibold cursor-pointer ${
                subTab === 'purchase_orders'
                  ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                  : 'text-[#5A695E]'
              }`}
            >
              {bi('Purchase Order (PO)', 'Purchase Orders')} ({purchaseOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('suppliers')}
              className={`whitespace-nowrap rounded-[8px] px-3 py-1.5 font-semibold cursor-pointer ${
                subTab === 'suppliers'
                  ? 'bg-[#FFFFFF] text-[#28643B] shadow-xs'
                  : 'text-[#5A695E]'
              }`}
            >
              {bi('Pemasok', 'Suppliers')} ({suppliers.length})
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {canManagePo ? (
              <Button variant="primary" size="sm" onClick={() => setPoModalOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{bi('Buat PO', 'Create PO')}</span>
              </Button>
            ) : null}
            {canManageSuppliers ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSubTab('suppliers');
                  setSupFormOpen(true);
                }}
              >
                <Building className="h-4 w-4" aria-hidden="true" />
                <span>{bi('Tambah Pemasok', 'Add Supplier')}</span>
              </Button>
            ) : null}
          </div>
        </div>
      </Card>

      {loading ? <LoadingState rows={4} /> : null}

      {/* Purchase Orders List */}
      {!loading && subTab === 'purchase_orders' ? (
        <Card padding="lg">
          <h2 className="font-display text-lg font-bold text-[#17211B]">
            {bi('Purchase Order Pengadaan & Penerimaan Barang', 'Procurement Purchase Orders & Goods Receipts')}
          </h2>
          <p className="text-xs text-[#5A695E]">
            {bi(
              'Alur kerja: Draf → Menunggu Persetujuan → Disetujui → Dipesan → Penerimaan Barang (Sebagian / Lengkap) → Ditutup.',
              'Workflow: Draft → Pending Approval → Approved → Ordered → Goods Receipt (Partial / Full) → Closed.'
            )}
          </p>

          <div className="mt-4">
            {purchaseOrders.length === 0 ? (
              <EmptyState
                title={bi('Belum Ada Purchase Order', 'No Purchase Orders Created')}
                description={bi(
                  'Daftarkan Pemasok aktif terlebih dahulu, lalu klik Buat PO untuk pengadaan stok ke gudang.',
                  'Register an active Supplier first, then click Create PO to procure stock into a warehouse.'
                )}
              />
            ) : (
              <div className="space-y-4">
                {purchaseOrders.map((po) => {
                  const nextStatuses = canManagePo ? PO_NEXT_FLOW[po.status] ?? [] : [];
                  const canReceive = po.status === 'ordered' || po.status === 'partially_received';
                  return (
                    <div
                      key={po.id}
                      className="rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <FileText className="h-4 w-4 text-[#28643B]" aria-hidden="true" />
                            <span className="font-mono text-sm font-bold text-[#17211B]">
                              {po.poNumber}
                            </span>
                            <span className="text-xs font-medium text-[#5A695E]">
                              · {po.supplierName}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-[#5A695E]">
                            {bi('Gudang Tujuan:', 'Destination:')} {po.warehouseName}
                            {po.expectedDeliveryAt ? ` · ${bi('Estimasi Tiba:', 'Expected:')} ${po.expectedDeliveryAt}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="font-display text-sm font-bold tabular-nums text-[#28643B]">
                            {formatCurrencyAmount(po.totalAmount, po.currency)}
                          </span>
                          <StatusBadge
                            tone={PO_STATUS_TONE[po.status] ?? 'neutral'}
                            label={formatPoStatusLabel(po.status, language)}
                          />
                        </div>
                      </div>

                      <div className="rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-3 text-xs space-y-1.5">
                        {po.items.map((it) => (
                          <div key={it.id} className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium text-[#17211B]">
                              {it.productNameSnapshot}{' '}
                              <span className="font-mono text-[#5A695E]">({it.skuSnapshot ?? '-'})</span>
                            </span>
                            <span className="tabular-nums text-[#5A695E]">
                              {bi('Diterima', 'Received')}{' '}
                              <strong className="text-[#28643B]">
                                {it.quantityReceived}/{it.quantityOrdered}
                              </strong>{' '}
                              · {bi('Harga Unit', 'Unit')} {formatCurrencyAmount(it.unitCostAmount, po.currency)} ·{' '}
                              {bi('Subtotal', 'Line')} {formatCurrencyAmount(it.lineTotalAmount, po.currency)}
                            </span>
                          </div>
                        ))}
                      </div>

                      {po.receipts.length > 0 ? (
                        <div className="text-[11px] text-[#5A695E]">
                          {bi('Bukti Penerimaan:', 'Receipts:')}{' '}
                          {po.receipts.map((r) => `${r.receiptNumber} (${r.receivedAt.slice(0, 10)})`).join(', ')}
                        </div>
                      ) : null}

                      <div className="flex flex-wrap justify-end gap-2 pt-1">
                        {canReceive ? (
                          <Button variant="primary" size="sm" onClick={() => openGrnModal(po)}>
                            <PackageCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{bi('Catat Penerimaan Barang', 'Record Goods Receipt')}</span>
                          </Button>
                        ) : null}
                        {nextStatuses.map((nextSt) => (
                          <Button
                            key={nextSt}
                            variant={nextSt === 'cancelled' ? 'ghost' : 'outline'}
                            size="sm"
                            onClick={() => handleTransitionPo(po.id, nextSt)}
                            className={nextSt === 'cancelled' ? 'text-[#9F303F]' : undefined}
                          >
                            {nextSt === 'ordered' ? <Truck className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                            <span>{getPoActionLabel(nextSt)}</span>
                          </Button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Card>
      ) : null}

      {/* Suppliers Directory */}
      {!loading && subTab === 'suppliers' ? (
        <Card padding="lg">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#17211B]">
                {bi('Pemasok Bahan Alami & Produk Terverifikasi', 'Approved Natural Ingredient & Product Suppliers')}
              </h2>
              <p className="text-xs text-[#5A695E]">
                {bi(
                  'Daftar vendor resmi penyedia bahan baku dan produk untuk gudang PT AINK JAYA SEJAHTERA.',
                  'Verified vendors supplying PT AINK JAYA SEJAHTERA warehouses.'
                )}
              </p>
            </div>
            {canManageSuppliers ? (
              <Button variant="primary" size="sm" onClick={() => setSupFormOpen((p) => !p)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{supFormOpen ? bi('Tutup Formulir', 'Close Form') : bi('Pemasok Baru', 'New Supplier')}</span>
              </Button>
            ) : null}
          </div>

          {supFormOpen && canManageSuppliers ? (
            <form
              onSubmit={handleCreateSupplier}
              className="mt-4 grid gap-3 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 sm:grid-cols-2"
            >
              <TextField
                id="sup-code"
                label={bi('Kode Pemasok *', 'Supplier Code *')}
                placeholder="SUP-BOT-01"
                value={supCode}
                onChange={(e) => setSupCode(e.target.value)}
              />
              <TextField
                id="sup-name"
                label={bi('Nama Pemasok / Vendor *', 'Supplier / Vendor Name *')}
                placeholder="CV Rimba Herbal Lestari"
                value={supName}
                onChange={(e) => setSupName(e.target.value)}
              />
              <TextField
                id="sup-contact"
                label={bi('Nama Kontak *', 'Contact Person *')}
                value={supContact}
                onChange={(e) => setSupContact(e.target.value)}
              />
              <TextField
                id="sup-phone"
                label={bi('Telepon / WhatsApp *', 'Phone / WhatsApp *')}
                value={supPhone}
                onChange={(e) => setSupPhone(e.target.value)}
              />
              <TextField
                id="sup-email"
                label="Email"
                value={supEmail}
                onChange={(e) => setSupEmail(e.target.value)}
              />
              <TextField
                id="sup-city"
                label={bi('Kota / Provinsi *', 'City / Province *')}
                value={supCity}
                onChange={(e) => setSupCity(e.target.value)}
              />
              <div className="sm:col-span-2">
                <TextField
                  id="sup-addr"
                  label={bi('Alamat Gudang / Lokasi Asal', 'Warehouse / Origin Address')}
                  value={supAddress}
                  onChange={(e) => setSupAddress(e.target.value)}
                />
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setSupFormOpen(false)}>
                  {bi('Batal', 'Cancel')}
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  {bi('Simpan Pemasok', 'Save Supplier')}
                </Button>
              </div>
            </form>
          ) : null}

          <div className="mt-4">
            {suppliers.length === 0 ? (
              <EmptyState
                title={bi('Belum Ada Pemasok Terdaftar', 'No Suppliers Added Yet')}
                description={bi(
                  'Klik Pemasok Baru di atas untuk mendaftarkan pemasok bahan baku dan produk jadi.',
                  'Click New Supplier above to register verified raw material and finished goods suppliers.'
                )}
              />
            ) : (
              <div className="overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#FAFFF4] text-[#5A695E]">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">{bi('Pemasok', 'Supplier')}</th>
                      <th className="px-4 py-2.5 font-semibold">{bi('Kontak', 'Contact')}</th>
                      <th className="px-4 py-2.5 font-semibold">{bi('Kota / Provinsi', 'City / Province')}</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                      {canManageSuppliers ? (
                        <th className="px-4 py-2.5 font-semibold text-right">{bi('Aksi', 'Action')}</th>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE8D0]">
                    {suppliers.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#17211B]">{s.name}</p>
                          <p className="font-mono text-[11px] text-[#5A695E]">{s.code}</p>
                        </td>
                        <td className="px-4 py-3 text-[#5A695E]">
                          {s.contactPerson} · {s.phone}
                        </td>
                        <td className="px-4 py-3 text-[#5A695E]">{s.cityProvince}</td>
                        <td className="px-4 py-3">
                          <StatusBadge
                            tone={s.status === 'active' ? 'success' : 'neutral'}
                            label={formatAccountStatusLabel(s.status, language)}
                          />
                        </td>
                        {canManageSuppliers ? (
                          <td className="px-4 py-3 text-right">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleToggleSupplierStatus(s)}
                            >
                              {s.status === 'active' ? bi('Nonaktifkan', 'Deactivate') : bi('Aktifkan', 'Activate')}
                            </Button>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Card>
      ) : null}

      {/* Modal: Create Purchase Order */}
      {poModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#17211B]/45 p-3 sm:p-4 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={bi('Buat Purchase Order', 'Create Purchase Order')}
            className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-[18px] border border-[#DCE8D0] bg-[#FFFFFF] p-4 sm:p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#DCE8D0] pb-3">
              <h3 className="font-display text-base sm:text-lg font-bold text-[#17211B]">
                {bi('Buat Draf Purchase Order', 'Create Draft Purchase Order')}
              </h3>
              <button
                type="button"
                aria-label={bi('Tutup jendela PO', 'Close PO modal')}
                onClick={() => setPoModalOpen(false)}
                className="rounded p-1.5 text-[#5A695E] hover:bg-[#FAFFF4] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleCreatePo} className="mt-4 space-y-3">
              <SelectField
                id="po-sup"
                label={bi('Pemasok *', 'Supplier *')}
                value={poSupplierId}
                onChange={(e) => setPoSupplierId(e.target.value)}
                options={suppliers.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` }))}
              />
              <SelectField
                id="po-wh"
                label={bi('Gudang Penerima *', 'Receiving Warehouse *')}
                value={poWarehouseId}
                onChange={(e) => setPoWarehouseId(e.target.value)}
                options={warehouses.map((w) => ({ value: w.id, label: `${w.name} (${w.code})` }))}
              />
              <SelectField
                id="po-prod"
                label={bi('Produk yang Dipesan *', 'Product Line Item *')}
                value={poProdId}
                onChange={(e) => setPoProdId(e.target.value)}
                options={products.map((p) => ({
                  value: p.id,
                  label: `${p.name}${p.sku ? ` (${p.sku})` : ''}`,
                }))}
              />
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  id="po-qty"
                  type="number"
                  min="1"
                  label={bi('Jumlah Pesanan *', 'Order Quantity *')}
                  value={poQty}
                  onChange={(e) => setPoQty(e.target.value)}
                />
                <TextField
                  id="po-cost"
                  type="number"
                  min="0"
                  label={bi('Harga Beli / Unit (IDR) *', 'Unit Purchase Cost (IDR) *')}
                  value={poUnitCost}
                  onChange={(e) => setPoUnitCost(e.target.value)}
                />
              </div>
              <TextField
                id="po-exp"
                type="date"
                label={bi('Perkiraan Tanggal Tiba', 'Expected Delivery Date')}
                value={poExpectedDate}
                onChange={(e) => setPoExpectedDate(e.target.value)}
              />
              <TextField
                id="po-notes"
                label={bi('Catatan Pengadaan', 'Procurement Notes')}
                value={poNotes}
                onChange={(e) => setPoNotes(e.target.value)}
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setPoModalOpen(false)}>
                  {bi('Batal', 'Cancel')}
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  {bi('Simpan Draf PO', 'Create Draft PO')}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Modal: Record Goods Receipt */}
      {grnPo ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#17211B]/45 p-3 sm:p-4 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={bi('Catat Penerimaan Barang', 'Record Goods Receipt')}
            className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-[18px] border border-[#DCE8D0] bg-[#FFFFFF] p-4 sm:p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#DCE8D0] pb-3">
              <div>
                <h3 className="font-display text-base sm:text-lg font-bold text-[#17211B]">
                  {bi('Penerimaan Barang untuk', 'Goods Receipt for')} {grnPo.poNumber}
                </h3>
                <p className="text-xs text-[#5A695E]">
                  {bi('Masuk ke gudang:', 'Receiving into')} {grnPo.warehouseName}
                </p>
              </div>
              <button
                type="button"
                aria-label={bi('Tutup jendela penerimaan barang', 'Close GRN modal')}
                onClick={() => setGrnPo(null)}
                className="rounded p-1.5 text-[#5A695E] hover:bg-[#FAFFF4] cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmitGrn} className="mt-4 space-y-3">
              {grnPo.items.map((it) => {
                const rem = Math.max(0, it.quantityOrdered - it.quantityReceived);
                return (
                  <div
                    key={it.id}
                    className="flex items-center justify-between gap-3 rounded-[10px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-[#17211B]">{it.productNameSnapshot}</p>
                      <p className="text-[#5A695E]">
                        {bi('Sisa belum diterima:', 'Remaining:')} {rem} {bi('unit', 'units')}
                      </p>
                    </div>
                    <input
                      type="number"
                      min="0"
                      max={rem}
                      aria-label={bi(`Jumlah diterima untuk ${it.productNameSnapshot}`, `Received quantity for ${it.productNameSnapshot}`)}
                      value={grnQtys[it.id] ?? '0'}
                      onChange={(e) =>
                        setGrnQtys((prev) => ({ ...prev, [it.id]: e.target.value }))
                      }
                      className="h-9 w-24 rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] px-2.5 text-right text-xs font-semibold tabular-nums"
                    />
                  </div>
                );
              })}

              <TextField
                id="grn-notes"
                label={bi('Catatan Pemeriksaan & Kondisi', 'Inspection / Condition Notes')}
                placeholder={bi('Segel lengkap & utuh, batch #2026-A', 'All seals intact, batch #2026-A')}
                value={grnNotes}
                onChange={(e) => setGrnNotes(e.target.value)}
              />

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setGrnPo(null)}>
                  {bi('Batal', 'Cancel')}
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  {bi('Masukkan Penerimaan ke Stok', 'Post Goods Receipt to Stock')}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
