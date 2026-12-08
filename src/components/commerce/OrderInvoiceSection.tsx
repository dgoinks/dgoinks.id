import {
  Check,
  Copy,
  FileText,
  Printer,
  Receipt,
  ShieldCheck,
  Truck,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  formatDeliveryModeLabel,
  formatOrderChannelLabel,
  formatOrderStatusLabel,
  formatPaymentMethodLabel,
  formatPaymentStatusLabel,
  formatTerbilangIdr,
  orderStatusTone,
  paymentStatusTone,
  type OrderRecord,
} from '../../shared/commerce';
import { formatCurrencyAmount } from '../../shared/ecosystem';
import { formatPriceTierLabel } from '../../shared/operations';
import { useLocalizedCopy } from '../../utils/languageContext';
import { BrandMark } from '../BrandMark';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/StatusBadge';

export type OrderDocumentMode = 'invoice' | 'receipt';

interface OrderInvoiceContentProps {
  order: OrderRecord;
  defaultMode?: OrderDocumentMode;
  compactActions?: boolean;
}

function formatDateTimeDisplay(raw: string | null | undefined, lang: 'id' | 'en'): string {
  if (!raw) return '-';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return raw.slice(0, 16).replace('T', ' ');
  }
  return new Intl.DateTimeFormat(lang === 'id' ? 'id-ID' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}

export function triggerOrderDocumentPrint() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  document.body.classList.add('print-invoice-only');

  const cleanup = () => {
    document.body.classList.remove('print-invoice-only');
    window.removeEventListener('afterprint', cleanup);
  };

  window.addEventListener('afterprint', cleanup);
  window.print();
  window.setTimeout(cleanup, 1500);
}

export function OrderInvoiceContent({
  order,
  defaultMode = 'invoice',
  compactActions = false,
}: OrderInvoiceContentProps) {
  const { language, bi } = useLocalizedCopy();
  const [docMode, setDocMode] = useState<OrderDocumentMode>(defaultMode);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setDocMode(defaultMode);
  }, [defaultMode, order.id]);

  const pay = order.payment;
  const latestFulfillment = order.fulfillments?.[0] ?? null;
  const snap = order.shippingSnapshot;
  const subtotal = Number(order.subtotalAmount ?? 0);
  const shippingCost = Number(order.shippingCostAmount ?? 0);
  const discount = Number(order.discountAmount ?? 0);
  const totalAmount = Number(order.totalAmount ?? 0);
  const totalUnits = (order.items ?? []).reduce((sum, item) => sum + Number(item.quantity ?? 0), 0);

  const buyerName =
    order.buyerName || snap?.recipientName || order.guestName || bi('Pelanggan', 'Customer');
  const buyerEmail = order.buyerEmail || order.guestEmail || null;
  const buyerPhone = snap?.phoneWhatsapp || order.guestPhone || null;

  const handleCopyOrderNumber = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(order.orderNumber);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard permission denials
    }
  };

  const invoiceCode = `INV-${order.orderNumber}`;
  const receiptCode = `STR-${order.orderNumber}`;

  return (
    <div className="space-y-4">
      {/* Control Toolbar (Hidden on Print) */}
      <div className="no-print flex flex-col gap-3 rounded-[14px] border border-[#DCE8D0] bg-[#FAFFF4] p-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="group"
          aria-label={bi('Pilih tampilan dokumen transaksi', 'Select transaction document format')}
          className="inline-flex w-full sm:w-auto items-center gap-1 rounded-[10px] border border-[#DCE8D0] bg-[#FFFFFF] p-1"
        >
          <button
            type="button"
            onClick={() => setDocMode('invoice')}
            aria-pressed={docMode === 'invoice'}
            className={`flex-1 sm:flex-initial inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-[8px] px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              docMode === 'invoice'
                ? 'bg-[#28643B] text-[#FFFFFF]'
                : 'text-[#5A695E] hover:text-[#17211B]'
            }`}
          >
            <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{bi('Invoice Resmi', 'Official Invoice')}</span>
          </button>
          <button
            type="button"
            onClick={() => setDocMode('receipt')}
            aria-pressed={docMode === 'receipt'}
            className={`flex-1 sm:flex-initial inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-[8px] px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              docMode === 'receipt'
                ? 'bg-[#28643B] text-[#FFFFFF]'
                : 'text-[#5A695E] hover:text-[#17211B]'
            }`}
          >
            <Receipt className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{bi('Struk Transaksi', 'Transaction Receipt')}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!compactActions ? (
            <Button type="button" variant="outline" size="sm" onClick={handleCopyOrderNumber}>
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[#28643B]" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {copied
                  ? bi('No. Pesanan Tersalin', 'Order # Copied')
                  : bi('Salin No. Pesanan', 'Copy Order #')}
              </span>
            </Button>
          ) : null}
          <Button type="button" variant="primary" size="sm" onClick={triggerOrderDocumentPrint}>
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{bi('Cetak / Simpan PDF', 'Print / Save PDF')}</span>
          </Button>
        </div>
      </div>

      {/* Printable Surface */}
      <div id="invoice-receipt-print-area" className="min-w-0">
        {docMode === 'invoice' ? (
          <div className="rounded-[16px] border border-[#DCE8D0] bg-[#FFFFFF] p-4 sm:p-8 text-[#17211B] space-y-6 overflow-hidden">
            {/* Letterhead */}
            <div className="flex flex-col gap-4 border-b border-[#DCE8D0] pb-6 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-2">
                <BrandMark />
                <div className="text-xs text-[#5A695E] space-y-0.5 break-words">
                  <p className="font-semibold text-[#17211B]">PT AINK JAYA SEJAHTERA</p>
                  <p>{bi('Ekosistem Produk Alami & Distribusi Resmi DGOINKS', 'DGOINKS Official Natural Products & Distribution')}</p>
                  <p>{bi('Unit Pemenuhan:', 'Fulfillment Unit:')} {order.fulfillmentLocationLabel}</p>
                </div>
              </div>

              <div className="space-y-1.5 sm:text-right">
                <p className="text-xs font-semibold text-[#28643B]">
                  {bi('INVOICE TRANSAKSI RESMI', 'OFFICIAL TRANSACTION INVOICE')}
                </p>
                <p className="font-mono text-base font-bold tabular-nums text-[#17211B]">
                  {invoiceCode}
                </p>
                <p className="text-xs text-[#5A695E] tabular-nums">
                  {bi('No. Pesanan:', 'Order #:')}{' '}
                  <span className="font-mono font-semibold text-[#17211B]">{order.orderNumber}</span>
                </p>
                <p className="text-xs text-[#5A695E]">
                  {bi('Tanggal Terbit:', 'Issued:')}{' '}
                  <span className="tabular-nums text-[#17211B]">
                    {formatDateTimeDisplay(order.createdAt, language)}
                  </span>
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1 sm:justify-end">
                  <StatusBadge
                    tone={orderStatusTone(order.orderStatus)}
                    label={formatOrderStatusLabel(order.orderStatus, language)}
                  />
                  {pay ? (
                    <StatusBadge
                      tone={paymentStatusTone(pay.paymentStatus)}
                      label={formatPaymentStatusLabel(pay.paymentStatus, language)}
                    />
                  ) : null}
                </div>
              </div>
            </div>

            {/* Buyer & Fulfillment Information Grid */}
            <div className="grid gap-5 border-b border-[#DCE8D0] pb-6 sm:grid-cols-2 text-xs">
              <div className="min-w-0 space-y-1.5 break-words">
                <p className="font-semibold text-[#28643B]">
                  {bi('Ditagihkan Kepada / Pembeli', 'Billed To / Customer')}
                </p>
                <p className="text-sm font-bold text-[#17211B]">{buyerName}</p>
                {order.buyerMemberId ? (
                  <p className="font-mono text-[#5A695E]">
                    ID Member: <span className="text-[#17211B] font-semibold">{order.buyerMemberId}</span>
                  </p>
                ) : (
                  <p className="text-[#5A695E]">{bi('Tipe Akun: Pembeli Langsung (Tamu)', 'Account Type: Direct Guest Buyer')}</p>
                )}
                {buyerPhone ? (
                  <p className="text-[#5A695E] tabular-nums">
                    {bi('No. HP / WhatsApp:', 'Phone / WhatsApp:')} {buyerPhone}
                  </p>
                ) : null}
                {buyerEmail ? (
                  <p className="text-[#5A695E]">Email: {buyerEmail}</p>
                ) : null}
                <p className="text-[#5A695E]">
                  {bi('Kanal:', 'Channel:')}{' '}
                  <span className="text-[#17211B] font-medium">
                    {formatOrderChannelLabel(order.orderChannel, language)}
                  </span>
                </p>
              </div>

              <div className="min-w-0 space-y-1.5 break-words">
                <p className="font-semibold text-[#28643B]">
                  {bi('Tujuan Pengiriman / Pengambilan', 'Delivery / Pickup Details')}
                </p>
                <p className="font-semibold text-[#17211B]">
                  {formatDeliveryModeLabel(snap?.deliveryMode, language)}
                </p>
                {snap ? (
                  <div className="text-[#5A695E] leading-relaxed space-y-0.5">
                    <p className="text-[#17211B] font-medium">{snap.recipientName}</p>
                    <p>{snap.streetLine}</p>
                    <p>
                      {[snap.district, snap.city, snap.province, snap.postalCode]
                        .filter(Boolean)
                        .join(', ')}
                    </p>
                  </div>
                ) : (
                  <p className="text-[#5A695E]">{order.fulfillmentLocationLabel}</p>
                )}
                {order.priceTierSnapshot ? (
                  <p className="text-[#5A695E]">
                    {bi('Tingkat Harga:', 'Pricing Tier:')}{' '}
                    <span className="font-medium text-[#17211B]">
                      {formatPriceTierLabel(order.priceTierSnapshot, language)}
                    </span>
                  </p>
                ) : null}
              </div>
            </div>

            {/* Line Items — Desktop Table & Mobile Cards */}
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-[#5A695E]">
                <span className="font-semibold text-[#17211B]">
                  {bi('Rincian Item Pembelian', 'Itemized Order Breakdown')}
                </span>
                <span className="tabular-nums">
                  {order.items.length} {bi('item', 'lines')} · {totalUnits} {bi('unit', 'units')}
                </span>
              </div>

              {/* Desktop / Tablet Table */}
              <div className="hidden sm:block overflow-x-auto rounded-[12px] border border-[#DCE8D0]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#DCE8D0] bg-[#FAFFF4] text-[#5A695E]">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold w-10">No</th>
                      <th className="px-3.5 py-2.5 font-semibold">{bi('Produk & SKU', 'Product & SKU')}</th>
                      <th className="px-3.5 py-2.5 font-semibold text-right w-16">{bi('Qty', 'Qty')}</th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">{bi('Harga Satuan', 'Unit Price')}</th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">{bi('Jumlah', 'Line Total')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE8D0]">
                    {order.items.map((item, idx) => (
                      <tr key={item.id}>
                        <td className="px-3.5 py-3 tabular-nums text-[#5A695E]">{idx + 1}</td>
                        <td className="px-3.5 py-3">
                          <p className="font-semibold text-[#17211B]">{item.productNameSnapshot}</p>
                          {(item.variantNameSnapshot || item.skuSnapshot) ? (
                            <p className="mt-0.5 text-[11px] text-[#5A695E]">
                              {[
                                item.variantNameSnapshot,
                                item.skuSnapshot ? `SKU: ${item.skuSnapshot}` : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3.5 py-3 text-right font-semibold tabular-nums text-[#17211B]">
                          {item.quantity}
                        </td>
                        <td className="px-3.5 py-3 text-right tabular-nums text-[#5A695E]">
                          {formatCurrencyAmount(item.unitPriceAmount, order.currency)}
                        </td>
                        <td className="px-3.5 py-3 text-right font-semibold tabular-nums text-[#17211B]">
                          {formatCurrencyAmount(item.lineTotalAmount, order.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Line Item List */}
              <div className="sm:hidden divide-y divide-[#DCE8D0] rounded-[12px] border border-[#DCE8D0]">
                {order.items.map((item, idx) => (
                  <div key={item.id} className="p-3 space-y-1 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-[#17211B]">
                        {idx + 1}. {item.productNameSnapshot}
                      </span>
                      <span className="font-bold tabular-nums text-[#17211B] shrink-0">
                        {formatCurrencyAmount(item.lineTotalAmount, order.currency)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5A695E] tabular-nums">
                      {item.quantity} × {formatCurrencyAmount(item.unitPriceAmount, order.currency)}
                      {item.variantNameSnapshot ? ` · ${item.variantNameSnapshot}` : ''}
                      {item.skuSnapshot ? ` · ${item.skuSnapshot}` : ''}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Totals & Payment Summary */}
            <div className="grid gap-5 border-t border-[#DCE8D0] pt-5 sm:grid-cols-12 text-xs">
              <div className="min-w-0 sm:col-span-7 space-y-3 break-words">
                <div className="rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-3.5 space-y-1.5">
                  <p className="font-semibold text-[#17211B]">
                    {bi('Rincian Pembayaran & Pengiriman', 'Payment & Logistics Verification')}
                  </p>
                  <p className="text-[#5A695E]">
                    {bi('Metode:', 'Method:')}{' '}
                    <span className="font-semibold text-[#17211B]">
                      {formatPaymentMethodLabel(pay?.paymentMethod, language)}
                    </span>
                  </p>
                  <p className="text-[#5A695E]">
                    {bi('No. Struk:', 'Receipt Ref:')}{' '}
                    <span className="font-mono font-semibold text-[#17211B] break-all">{receiptCode}</span>
                  </p>
                  <p className="text-[#5A695E]">
                    {bi('Referensi Pembayaran:', 'Payment Reference:')}{' '}
                    <span className="font-mono font-semibold text-[#17211B] break-all">
                      {pay?.paymentReference || bi('Belum ada referensi', 'Not yet recorded')}
                    </span>
                  </p>
                  {pay?.recipientType === 'dgoinks_hub' ? (
                    <div className="rounded-[8px] border border-[#DCE8D0] bg-[#FFFFFF] p-2.5 text-[11px] space-y-0.5">
                      <p className="font-semibold text-[#28643B]">
                        {bi('Penerima Pembayaran:', 'Payment Recipient:')}{' '}
                        {pay.recipientLabelSnapshot || order.fulfillmentLocationLabel}
                      </p>
                      {pay.recipientBankName ? (
                        <p className="font-mono text-[#17211B]">
                          {pay.recipientBankName} · {pay.recipientAccountNumber || '-'} · a.n.{' '}
                          {pay.recipientAccountHolder || '-'}
                        </p>
                      ) : null}
                      {pay.recipientQrisMerchantId ? (
                        <p className="font-mono text-[#5A695E]">QRIS ID: {pay.recipientQrisMerchantId}</p>
                      ) : null}
                    </div>
                  ) : null}
                  {order.stockReservationExpiresAt && pay?.paymentStatus !== 'paid' && order.orderStatus !== 'cancelled' ? (
                    <p className="text-[#6B4A08] text-[11px]">
                      {bi('Batas Reservasi Stok:', 'Stock Reservation Expires:')}{' '}
                      <span className="font-mono font-semibold">
                        {formatDateTimeDisplay(order.stockReservationExpiresAt, language)}
                      </span>
                    </p>
                  ) : null}
                  {pay?.paidAt ? (
                    <p className="text-[#5A695E]">
                      {bi('Diverifikasi Lunas:', 'Verified Paid:')}{' '}
                      <span className="font-semibold tabular-nums text-[#28643B]">
                        {formatDateTimeDisplay(pay.paidAt, language)} (
                        {formatCurrencyAmount(pay.amountPaid, pay.currency)})
                      </span>
                    </p>
                  ) : null}
                  {order.refundStatus ? (
                    <div className="rounded-[8px] border border-[#E7CFA2] bg-[#FDF4D9] p-2 text-[11px] text-[#6B4A08] space-y-0.5">
                      <p className="font-semibold">
                        {bi('Status Refund:', 'Refund Status:')} {order.refundStatus}{' '}
                        {order.refundAmount != null
                          ? `(${formatCurrencyAmount(order.refundAmount, order.currency)})`
                          : ''}
                      </p>
                      {order.refundMethod || order.refundReference ? (
                        <p>
                          {order.refundMethod ?? ''}
                          {order.refundReference ? ` · Ref: ${order.refundReference}` : ''}
                        </p>
                      ) : null}
                      {order.refundReason ? <p>{order.refundReason}</p> : null}
                    </div>
                  ) : null}
                  {latestFulfillment ? (
                    <div className="mt-2 flex items-start gap-2 border-t border-[#DCE8D0] pt-2 text-[#28643B]">
                      <Truck className="h-3.5 w-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                      <div className="min-w-0 break-words">
                        <p className="font-semibold">
                          {latestFulfillment.courierName || bi('Kurir Resmi DGOINKS', 'DGOINKS Official Courier')}
                          {latestFulfillment.trackingNumber
                            ? ` · Resi ${latestFulfillment.trackingNumber}`
                            : ''}
                        </p>
                        <p className="text-[11px] text-[#5A695E]">
                          {latestFulfillment.fulfillmentNumber}
                          {latestFulfillment.warehouseName ? ` · ${latestFulfillment.warehouseName}` : ''}
                        </p>
                      </div>
                    </div>
                  ) : null}
                  {order.pickupRecord ? (
                    <div className="mt-2 rounded-[10px] border border-[#B9DBA0] bg-[#EAF6E5] p-2.5 text-[#174B3D] space-y-1">
                      <p className="text-[11px] font-semibold">
                        {bi('Verifikasi Pickup Point DGOINKS Hub', 'DGOINKS Hub Pickup Verification')}
                      </p>
                      <p className="font-mono text-sm font-bold tracking-wide">
                        {order.pickupRecord.pickupCode}
                      </p>
                      <p className="text-[11px]">
                        {bi('Status Pengambilan:', 'Pickup Status:')}{' '}
                        <strong>{order.pickupRecord.status}</strong>
                      </p>
                    </div>
                  ) : null}
                </div>

                {order.notes ? (
                  <p className="text-[11px] text-[#5A695E] break-words">
                    <span className="font-semibold text-[#17211B]">
                      {bi('Catatan Pembeli:', 'Order Notes:')}
                    </span>{' '}
                    {order.notes}
                  </p>
                ) : null}
              </div>

              <div className="min-w-0 sm:col-span-5 flex flex-col justify-between rounded-[12px] border border-[#DCE8D0] bg-[#FAFFF4] p-4 space-y-2.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[#5A695E]">
                    <span>{bi('Subtotal Produk', 'Product Subtotal')}</span>
                    <span className="font-medium tabular-nums text-[#17211B] shrink-0">
                      {formatCurrencyAmount(subtotal, order.currency)}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-2 text-[#5A695E]">
                    <span className="shrink-0">{bi('Ongkos Kirim', 'Shipping Fee')}</span>
                    <span className="font-medium tabular-nums text-right text-[#17211B]">
                      {shippingCost > 0
                        ? formatCurrencyAmount(shippingCost, order.currency)
                        : bi('Rp 0 (Ambil Hub / Kesepakatan)', 'Rp 0 (Included / Hub Pickup)')}
                    </span>
                  </div>
                  {discount > 0 ? (
                    <div className="flex items-center justify-between text-[#28643B]">
                      <span>{bi('Potongan / Diskon', 'Discount')}</span>
                      <span className="font-medium tabular-nums">
                        - {formatCurrencyAmount(discount, order.currency)}
                      </span>
                    </div>
                  ) : null}
                </div>

                <div className="border-t border-[#DCE8D0] pt-2.5 space-y-1">
                  <div className="flex items-center justify-between text-sm font-bold text-[#17211B]">
                    <span>{bi('Total Tagihan', 'Grand Total')}</span>
                    <span className="tabular-nums text-base text-[#28643B]">
                      {formatCurrencyAmount(totalAmount, order.currency)}
                    </span>
                  </div>
                  {order.currency === 'IDR' ? (
                    <p className="text-[11px] italic text-[#5A695E]">
                      {bi('Terbilang:', 'Amount in words:')} {formatTerbilangIdr(totalAmount)}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Official Footer Note */}
            <div className="flex flex-col gap-2 border-t border-[#DCE8D0] pt-4 text-[11px] text-[#5A695E] sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-1.5 text-[#28643B]">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {bi(
                    'Invoice & Struk Elektronik Resmi — PT AINK JAYA SEJAHTERA (DGOINKS)',
                    'Official Electronic Invoice & Receipt — PT AINK JAYA SEJAHTERA (DGOINKS)'
                  )}
                </span>
              </div>
              <span className="tabular-nums">
                {bi('Terakhir diperbarui:', 'Last updated:')} {formatDateTimeDisplay(order.updatedAt ?? order.createdAt, language)}
              </span>
            </div>
          </div>
        ) : (
          /* Transaction Receipt (Struk) Layout */
          <div className="mx-auto w-full max-w-md rounded-[16px] border border-[#DCE8D0] bg-[#FFFFFF] p-4 sm:p-6 text-xs text-[#17211B] space-y-4 overflow-hidden">
            <div className="text-center border-b border-dashed border-[#B9DBA0] pb-4 space-y-1.5">
              <div className="flex justify-center">
                <BrandMark />
              </div>
              <p className="font-semibold text-[#17211B]">PT AINK JAYA SEJAHTERA</p>
              <p className="text-[11px] text-[#5A695E]">{order.fulfillmentLocationLabel}</p>
              <p className="pt-1 font-mono text-[11px] font-bold text-[#28643B]">
                {bi('STRUK TRANSAKSI RESMI', 'OFFICIAL TRANSACTION RECEIPT')}
              </p>
            </div>

            <div className="space-y-1 border-b border-dashed border-[#DCE8D0] pb-3 text-[11px]">
              <div className="flex justify-between gap-2">
                <span className="text-[#5A695E]">{bi('No. Struk', 'Receipt #')}</span>
                <span className="font-mono font-semibold text-[#17211B]">{receiptCode}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#5A695E]">{bi('No. Pesanan', 'Order #')}</span>
                <span className="font-mono font-bold text-[#28643B]">{order.orderNumber}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#5A695E]">{bi('Waktu Transaksi', 'Timestamp')}</span>
                <span className="tabular-nums text-[#17211B]">
                  {formatDateTimeDisplay(order.createdAt, language)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#5A695E]">{bi('Pembeli', 'Buyer')}</span>
                <span className="font-medium text-right text-[#17211B]">{buyerName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#5A695E]">{bi('Layanan', 'Service')}</span>
                <span className="text-right text-[#17211B]">
                  {formatDeliveryModeLabel(snap?.deliveryMode, language)}
                </span>
              </div>
            </div>

            <div className="space-y-2 border-b border-dashed border-[#DCE8D0] pb-3">
              {order.items.map((item) => (
                <div key={item.id} className="space-y-0.5">
                  <p className="font-semibold text-[#17211B]">
                    {item.productNameSnapshot}
                    {item.variantNameSnapshot ? ` (${item.variantNameSnapshot})` : ''}
                  </p>
                  <div className="flex items-center justify-between text-[11px] text-[#5A695E] tabular-nums">
                    <span>
                      {item.quantity} × {formatCurrencyAmount(item.unitPriceAmount, order.currency)}
                    </span>
                    <span className="font-semibold text-[#17211B]">
                      {formatCurrencyAmount(item.lineTotalAmount, order.currency)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1 border-b border-dashed border-[#DCE8D0] pb-3 tabular-nums">
              <div className="flex justify-between text-[#5A695E]">
                <span>{bi('Subtotal', 'Subtotal')} ({totalUnits} pcs)</span>
                <span>{formatCurrencyAmount(subtotal, order.currency)}</span>
              </div>
              <div className="flex justify-between text-[#5A695E]">
                <span>{bi('Ongkos Kirim', 'Shipping')}</span>
                <span>{formatCurrencyAmount(shippingCost, order.currency)}</span>
              </div>
              {discount > 0 ? (
                <div className="flex justify-between text-[#28643B]">
                  <span>{bi('Diskon', 'Discount')}</span>
                  <span>- {formatCurrencyAmount(discount, order.currency)}</span>
                </div>
              ) : null}
              <div className="flex justify-between pt-1.5 text-sm font-bold text-[#28643B]">
                <span>{bi('TOTAL', 'TOTAL')}</span>
                <span>{formatCurrencyAmount(totalAmount, order.currency)}</span>
              </div>
            </div>

            <div className="space-y-1 border-b border-dashed border-[#DCE8D0] pb-3 text-[11px]">
              <div className="flex justify-between gap-2">
                <span className="text-[#5A695E]">{bi('Pembayaran', 'Payment')}</span>
                <span className="font-medium text-[#17211B]">
                  {formatPaymentMethodLabel(pay?.paymentMethod, language)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#5A695E]">{bi('Status Bayar', 'Payment Status')}</span>
                <span className="font-semibold text-[#28643B]">
                  {formatPaymentStatusLabel(pay?.paymentStatus ?? 'unpaid', language)}
                </span>
              </div>
              {pay?.recipientType === 'dgoinks_hub' ? (
                <div className="flex justify-between gap-2">
                  <span className="text-[#5A695E]">{bi('Penerima', 'Recipient')}</span>
                  <span className="font-medium text-right text-[#28643B]">
                    {pay.recipientLabelSnapshot || order.fulfillmentLocationLabel}
                  </span>
                </div>
              ) : null}
              {pay?.recipientType === 'dgoinks_hub' && pay?.recipientBankName ? (
                <div className="flex justify-between gap-2">
                  <span className="text-[#5A695E]">{bi('Rekening Hub', 'Hub Bank')}</span>
                  <span className="font-mono text-right text-[#17211B]">
                    {pay.recipientBankName} {pay.recipientAccountNumber || ''}
                  </span>
                </div>
              ) : null}
              {pay?.paymentReference ? (
                <div className="flex justify-between gap-2">
                  <span className="text-[#5A695E]">{bi('Ref. Bayar', 'Pay Ref')}</span>
                  <span className="font-mono text-[#17211B]">{pay.paymentReference}</span>
                </div>
              ) : null}
              {order.refundStatus ? (
                <div className="flex justify-between gap-2 text-[#6B4A08]">
                  <span>{bi('Refund', 'Refund')}</span>
                  <span className="font-semibold text-right">
                    {order.refundAmount != null
                      ? formatCurrencyAmount(order.refundAmount, order.currency)
                      : order.refundStatus}
                  </span>
                </div>
              ) : null}
              <div className="flex justify-between gap-2">
                <span className="text-[#5A695E]">{bi('Status Pesanan', 'Order Status')}</span>
                <span className="font-semibold text-[#17211B]">
                  {formatOrderStatusLabel(order.orderStatus, language)}
                </span>
              </div>
              {latestFulfillment?.trackingNumber ? (
                <div className="flex justify-between gap-2">
                  <span className="text-[#5A695E]">{bi('Kurir & Resi', 'Courier & Resi')}</span>
                  <span className="font-mono font-semibold text-[#28643B]">
                    {latestFulfillment.courierName ? `${latestFulfillment.courierName} · ` : ''}
                    {latestFulfillment.trackingNumber}
                  </span>
                </div>
              ) : null}
              {order.pickupRecord ? (
                <div className="flex justify-between gap-2 pt-1 text-[#174B3D]">
                  <span>{bi('Kode Pickup Hub', 'Hub Pickup Code')}</span>
                  <span className="font-mono font-bold">
                    {order.pickupRecord.pickupCode} ({order.pickupRecord.status})
                  </span>
                </div>
              ) : null}
            </div>

            <div className="text-center text-[11px] text-[#5A695E] space-y-1 pt-1">
              <p className="font-semibold text-[#28643B]">
                {bi('Terima Kasih Atas Kepercayaan Anda', 'Thank You for Choosing DGOINKS')}
              </p>
              <p>
                {bi(
                  'Simpan struk ini untuk cek pesanan & verifikasi pengambilan.',
                  'Keep this receipt for order tracking and hub pickup verification.'
                )}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface OrderInvoiceModalProps {
  open: boolean;
  order: OrderRecord | null;
  defaultMode?: OrderDocumentMode;
  onClose: () => void;
}

export function OrderInvoiceModal({
  open,
  order,
  defaultMode = 'invoice',
  onClose,
}: OrderInvoiceModalProps) {
  const { bi } = useLocalizedCopy();

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open || !order) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={bi(`Struk dan Invoice untuk ${order.orderNumber}`, `Receipt and Invoice for ${order.orderNumber}`)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3 sm:p-6 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-[20px] border border-[#DCE8D0] bg-[#FAFFF4] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="no-print flex items-center justify-between border-b border-[#DCE8D0] bg-[#FFFFFF] px-4 py-3.5 sm:px-6">
          <div>
            <p className="font-display text-base font-bold text-[#17211B]">
              {bi('Struk & Invoice Lengkap', 'Full Receipt & Official Invoice')}
            </p>
            <p className="text-xs font-mono text-[#28643B]">{order.orderNumber}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={bi('Tutup jendela invoice', 'Close invoice modal')}
            className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] text-[#5A695E] hover:bg-[#FAFFF4] hover:text-[#17211B] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <OrderInvoiceContent order={order} defaultMode={defaultMode} />
        </div>
      </div>
    </div>
  );
}
