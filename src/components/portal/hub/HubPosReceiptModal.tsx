import {
  Bluetooth,
  CheckCircle2,
  Copy,
  Download,
  History,
  Printer,
  Settings2,
  Share2,
  Usb,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  buildEscPosReceiptTextLines,
  DEFAULT_POS_PRINTER_SETTINGS,
  evaluateWebThermalPrinterCapability,
  type PosFontSize,
  type PosPaperWidth,
  type PosPrinterSettingsConfig,
  type PosPrinterType,
  type PosReceiptSnapshot,
} from '../../../shared/posKasir';
import { formatCurrencyAmount } from '../../../shared/ecosystem';
import { apiFetch } from '../../../utils/sessionClient';
import { DGOINKS_LOGO_SRC } from '../../BrandMark';
import { Button } from '../../ui/Button';

export interface PosReceiptPrintLogEntry {
  id: string;
  printAction: string;
  isCopyWatermark: boolean;
  paperWidth: string;
  printerType: string;
  copies: number;
  status: string;
  notes?: string | null;
  printedAt: string;
}

export interface PosReceiptRecordMeta {
  id: string;
  posTransactionId: string;
  receiptNumber: string;
  reprintCount: number;
  lastPrintedAt?: string | null;
}

function getFulfillmentLabelId(kind: string): string {
  switch (kind) {
    case 'pickup_order':
      return 'Ambil di Hub (Pickup)';
    case 'shipping_order':
      return 'Kirim dari Hub (Delivery)';
    default:
      return 'Langsung di Kasir';
  }
}

function getPaymentBadgeTone(status: PosReceiptSnapshot['paymentStatus']): string {
  switch (status) {
    case 'BERHASIL':
      return 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]';
    case 'MENUNGGU_VERIFIKASI':
      return 'border-[#BFDFF0] bg-[#EAF6FA] text-[#174B3D]';
    case 'MENUNGGU_PEMBAYARAN':
      return 'border-[#E9D7AC] bg-[#FDF7E8] text-[#664A12]';
    case 'DIKEMBALIKAN_SEBAGIAN':
    case 'DIKEMBALIKAN_PENUH':
      return 'border-[#D9C7EC] bg-[#F5F0FC] text-[#4C2C7A]';
    default:
      return 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]';
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildPrintableReceiptHtml(params: {
  snapshot: PosReceiptSnapshot;
  paperWidth: PosPaperWidth;
  settings: PosPrinterSettingsConfig;
  showCopyWatermark: boolean;
}): string {
  const { snapshot, paperWidth, settings, showCopyWatermark } = params;
  const maxWidth = paperWidth === '58mm' ? '58mm' : paperWidth === '80mm' ? '80mm' : '210mm';
  const baseFont =
    paperWidth === '58mm'
      ? '10px'
      : paperWidth === 'A4'
        ? '13px'
        : settings.fontSize === 'compact'
          ? '10px'
          : settings.fontSize === 'large'
            ? '12px'
            : '11px';

  const itemsHtml = snapshot.items
    .map(
      (it) => `
      <div style="margin:6px 0;padding-bottom:4px;border-bottom:1px dashed #d4d8d4;">
        <div style="font-weight:700;">${escapeHtml(it.productName)}${it.variantName ? ` (${escapeHtml(it.variantName)})` : ''}</div>
        ${settings.showSku && it.sku ? `<div style="font-size:0.88em;color:#555;">SKU: ${escapeHtml(it.sku)}</div>` : ''}
        <div style="display:flex;justify-content:space-between;gap:8px;">
          <span>${it.quantity} x ${escapeHtml(formatCurrencyAmount(it.unitPrice, 'IDR') ?? 'Rp 0')}</span>
          <strong>${escapeHtml(formatCurrencyAmount(it.lineTotalAmount, 'IDR') ?? 'Rp 0')}</strong>
        </div>
      </div>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Struk ${escapeHtml(snapshot.receiptNumber)} - DGOINKS</title>
  <style>
    @page { size: ${paperWidth === 'A4' ? 'A4 portrait' : `${maxWidth} auto`}; margin: ${settings.marginMm}mm; }
    body { font-family: "JetBrains Mono", "Courier New", monospace; color: #171A18; background: #fff; margin: 0; padding: ${settings.marginMm}mm; }
    .receipt { width: 100%; max-width: ${maxWidth}; margin: 0 auto; font-size: ${baseFont}; line-height: 1.45; }
    .center { text-align: center; }
    .row { display: flex; justify-content: space-between; gap: 8px; }
    .hr { border-top: 1px dashed #9aa39b; margin: 8px 0; }
    .copy { border: 1.5px dashed #174B3D; padding: 3px 6px; font-weight: 800; text-align: center; margin: 6px 0; letter-spacing: 0.12em; }
  </style>
</head>
<body>
  <div class="receipt">
    <div class="center">
      <div style="font-weight:800;font-size:1.25em;letter-spacing:0.06em;">${escapeHtml(snapshot.brandName)}</div>
      <div style="font-size:0.88em;">${escapeHtml(snapshot.brandTagline)} · ${escapeHtml(snapshot.companyName)}</div>
      <div style="font-weight:700;margin-top:4px;">${escapeHtml(snapshot.hubName)} (${escapeHtml(snapshot.hubCode)})</div>
      <div style="font-size:0.88em;">${escapeHtml(snapshot.hubAddress)}</div>
    </div>
    ${showCopyWatermark ? '<div class="copy">SALINAN STRUK (REPRINT)</div>' : ''}
    <div class="hr"></div>
    <div class="row"><span>No. Struk</span><strong>${escapeHtml(snapshot.receiptNumber)}</strong></div>
    <div class="row"><span>No. Order</span><span>${escapeHtml(snapshot.orderNumber)}</span></div>
    <div class="row"><span>Tanggal</span><span>${escapeHtml(new Date(snapshot.createdAt).toLocaleString('id-ID'))}</span></div>
    ${settings.showCashier ? `<div class="row"><span>Kasir</span><span>${escapeHtml(snapshot.cashierName)}</span></div>` : ''}
    ${settings.showCustomer ? `<div class="row"><span>Pembeli</span><span>${escapeHtml(snapshot.buyerName)}${snapshot.buyerMemberId ? ` (${escapeHtml(snapshot.buyerMemberId)})` : ''}</span></div>` : ''}
    <div class="row"><span>Layanan</span><span>${escapeHtml(getFulfillmentLabelId(snapshot.fulfillmentKind))}</span></div>
    <div class="hr"></div>
    ${itemsHtml}
    <div class="row"><span>Subtotal</span><span>${escapeHtml(formatCurrencyAmount(snapshot.subtotalAmount, 'IDR') ?? 'Rp 0')}</span></div>
    ${snapshot.discountAmount > 0 ? `<div class="row"><span>Diskon${snapshot.authorizedPromoCode ? ` (${escapeHtml(snapshot.authorizedPromoCode)})` : ''}</span><span>-${escapeHtml(formatCurrencyAmount(snapshot.discountAmount, 'IDR') ?? 'Rp 0')}</span></div>` : ''}
    ${snapshot.feeAmount > 0 ? `<div class="row"><span>${escapeHtml(snapshot.feeLabel || 'Biaya Tambahan')}</span><span>${escapeHtml(formatCurrencyAmount(snapshot.feeAmount, 'IDR') ?? 'Rp 0')}</span></div>` : ''}
    <div class="row" style="font-size:1.15em;font-weight:800;margin-top:4px;"><span>TOTAL</span><span>${escapeHtml(formatCurrencyAmount(snapshot.totalAmount, 'IDR') ?? 'Rp 0')}</span></div>
    <div class="hr"></div>
    <div class="row"><span>Metode</span><span>${escapeHtml(snapshot.paymentMethodLabel)}</span></div>
    <div class="row"><span>Status</span><strong>${escapeHtml(snapshot.paymentStatusLabel)}</strong></div>
    ${snapshot.cashAmountReceived != null ? `<div class="row"><span>Tunai Diterima</span><span>${escapeHtml(formatCurrencyAmount(snapshot.cashAmountReceived, 'IDR') ?? 'Rp 0')}</span></div>` : ''}
    ${snapshot.changeAmount > 0 ? `<div class="row"><span>Kembalian</span><span>${escapeHtml(formatCurrencyAmount(snapshot.changeAmount, 'IDR') ?? 'Rp 0')}</span></div>` : ''}
    ${snapshot.refundedAmount > 0 ? `<div class="row"><span>Total Direfund</span><span>${escapeHtml(formatCurrencyAmount(snapshot.refundedAmount, 'IDR') ?? 'Rp 0')}</span></div>` : ''}
    ${snapshot.paymentReference ? `<div class="row"><span>Ref. Bayar</span><span>${escapeHtml(snapshot.paymentReference)}</span></div>` : ''}
    <div class="hr"></div>
    <div class="center" style="font-size:0.9em;">${escapeHtml(settings.closingMessage || snapshot.closingMessage)}</div>
    ${settings.hubContactNote ? `<div class="center" style="font-size:0.85em;margin-top:3px;">${escapeHtml(settings.hubContactNote)}</div>` : ''}
  </div>
</body>
</html>`;
}

export function HubPosReceiptModal({
  open,
  receiptIdOrTxId,
  initialSnapshot,
  initialReceiptMeta,
  forceCopyWatermark = false,
  onClose,
  onReceiptUpdated,
}: {
  open: boolean;
  receiptIdOrTxId: string | null;
  initialSnapshot?: PosReceiptSnapshot | null;
  initialReceiptMeta?: PosReceiptRecordMeta | null;
  forceCopyWatermark?: boolean;
  onClose: () => void;
  onReceiptUpdated?: () => void;
}) {
  const [snapshot, setSnapshot] = useState<PosReceiptSnapshot | null>(initialSnapshot ?? null);
  const [receiptMeta, setReceiptMeta] = useState<PosReceiptRecordMeta | null>(initialReceiptMeta ?? null);
  const [printLogs, setPrintLogs] = useState<PosReceiptPrintLogEntry[]>([]);
  const [settings, setSettings] = useState<PosPrinterSettingsConfig>(DEFAULT_POS_PRINTER_SETTINGS);
  const [paperWidth, setPaperWidth] = useState<PosPaperWidth>('80mm');
  const [showSettingsPanel, setShowSettingsPanel] = useState(false);
  const [showLogsPanel, setShowLogsPanel] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [hardwareProbeMessage, setHardwareProbeMessage] = useState<string | null>(null);

  const hwCapability = evaluateWebThermalPrinterCapability();

  const loadBundle = useCallback(async () => {
    if (!receiptIdOrTxId) return;
    setLoading(true);
    try {
      const res = await apiFetch(`/api/hub/pos/receipts/${encodeURIComponent(receiptIdOrTxId)}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setSnapshot(json.snapshot ?? null);
        setReceiptMeta(json.receipt ?? null);
        setPrintLogs(Array.isArray(json.printLogs) ? json.printLogs : []);
        if (json.printerSettings) {
          setSettings(json.printerSettings);
          setPaperWidth(json.printerSettings.paperWidth ?? '80mm');
        }
      }
    } finally {
      setLoading(false);
    }
  }, [receiptIdOrTxId]);

  useEffect(() => {
    if (!open) return;
    setStatusMessage(null);
    setHardwareProbeMessage(null);
    setSnapshot(initialSnapshot ?? null);
    setReceiptMeta(initialReceiptMeta ?? null);
    void loadBundle();
  }, [open, initialSnapshot, initialReceiptMeta, loadBundle]);

  if (!open) return null;

  const hasAlreadyPrintedBefore = Boolean(receiptMeta?.lastPrintedAt);
  const isCopyDisplay = forceCopyWatermark || hasAlreadyPrintedBefore;

  const recordPrintActivity = async (printAction: 'INITIAL_PRINT' | 'REPRINT' | 'PDF_DOWNLOAD' | 'THERMAL_ESC_POS') => {
    const targetId = receiptMeta?.id || receiptIdOrTxId;
    if (!targetId) return null;
    const res = await apiFetch(`/api/hub/pos/receipts/${encodeURIComponent(targetId)}/print-log`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        printAction,
        isReprint: printAction === 'REPRINT' || hasAlreadyPrintedBefore,
        paperWidth,
        printerType: settings.printerType,
        copies: settings.copies,
      }),
    });
    const json = await res.json();
    if (res.ok && json.ok) {
      if (json.receipt) setReceiptMeta(json.receipt);
      if (Array.isArray(json.printLogs)) setPrintLogs(json.printLogs);
      onReceiptUpdated?.();
    }
    return json;
  };

  const handleBrowserPrint = async () => {
    if (!snapshot) return;
    setBusy(true);
    setStatusMessage(null);
    try {
      const nextAction = hasAlreadyPrintedBefore || forceCopyWatermark ? 'REPRINT' : 'INITIAL_PRINT';
      const logged = await recordPrintActivity(nextAction);
      if (typeof document !== 'undefined') {
        document.body.classList.add('print-pos-receipt-only');
        const cleanup = () => {
          document.body.classList.remove('print-pos-receipt-only');
          window.removeEventListener('afterprint', cleanup);
        };
        window.addEventListener('afterprint', cleanup);
        window.setTimeout(() => {
          window.print();
          window.setTimeout(cleanup, 1200);
        }, 60);
      }
      setStatusMessage({
        type: 'success',
        text: logged?.message || 'Perintah cetak dikirim ke printer perangkat.',
      });
    } catch {
      setStatusMessage({ type: 'error', text: 'Gagal mencatat atau mengirim perintah cetak.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadPrintableHtml = async () => {
    if (!snapshot) return;
    setBusy(true);
    try {
      await recordPrintActivity('PDF_DOWNLOAD');
      const html = buildPrintableReceiptHtml({
        snapshot,
        paperWidth,
        settings,
        showCopyWatermark: isCopyDisplay,
      });
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Struk-${snapshot.receiptNumber}-${paperWidth}.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatusMessage({
        type: 'success',
        text: `File struk ${snapshot.receiptNumber} (${paperWidth}) diunduh. Buka file & pilih Save as PDF bila diperlukan.`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCopyOrShare = async () => {
    if (!snapshot) return;
    const text = buildEscPosReceiptTextLines(snapshot, {
      isCopy: isCopyDisplay,
      showSku: settings.showSku,
      columns: paperWidth === '58mm' ? 32 : 42,
    }).join('\n');
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: `Struk POS DGOINKS ${snapshot.receiptNumber}`,
          text,
        });
        setStatusMessage({ type: 'success', text: 'Struk dibagikan.' });
        return;
      }
    } catch {
      // Fallback ke clipboard
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      setStatusMessage({ type: 'success', text: 'Teks struk resmi disalin ke clipboard.' });
    }
  };

  const handleProbeThermalPrinter = async (channel: 'bluetooth' | 'usb') => {
    setHardwareProbeMessage(null);
    if (channel === 'bluetooth') {
      const navAny = navigator as unknown as { bluetooth?: { requestDevice: (opts: unknown) => Promise<unknown> } };
      if (!navAny?.bluetooth) {
        setHardwareProbeMessage(
          'Web Bluetooth belum tersedia pada browser ini. Gunakan Cetak Browser / Android Print Service.'
        );
        return;
      }
      try {
        await navAny.bluetooth.requestDevice({ acceptAllDevices: true });
        setHardwareProbeMessage('Perangkat Bluetooth dipilih untuk pairing printer thermal.');
      } catch {
        setHardwareProbeMessage('Pairing Bluetooth dibatalkan atau perangkat printer belum ditemukan.');
      }
      return;
    }
    const navAny = navigator as unknown as { serial?: { requestPort: () => Promise<unknown> } };
    if (!navAny?.serial) {
      setHardwareProbeMessage(
        'Web Serial USB belum tersedia pada browser ini. Gunakan driver printer USB bawaan OS via tombol Cetak Struk.'
      );
      return;
    }
    try {
      await navAny.serial.requestPort();
      setHardwareProbeMessage('Port Serial USB printer dipilih.');
    } catch {
      setHardwareProbeMessage('Pemilihan port USB dibatalkan atau tidak ada printer tersambung.');
    }
  };

  const handleSavePrinterSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await apiFetch('/api/hub/pos/printer-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ ...settings, paperWidth }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setSettings(json.settings);
        setShowSettingsPanel(false);
        setStatusMessage({ type: 'success', text: json.message ?? 'Pengaturan printer disimpan.' });
      } else {
        setStatusMessage({ type: 'error', text: json.message ?? 'Gagal menyimpan pengaturan printer.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const previewWidthClass =
    paperWidth === '58mm'
      ? 'pos-paper-58mm max-w-[260px] text-[11px]'
      : paperWidth === 'A4'
        ? 'pos-paper-a4 max-w-[540px] text-xs'
        : 'pos-paper-80mm max-w-[330px] text-[11.5px]';

  const modalNode = (
    <div
      className="fixed inset-0 z-[140] flex items-end justify-center bg-[#171A18]/55 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Struk Resmi POS DGOINKS HUB"
    >
      <div className="fixed inset-0 no-print" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-[24px] border border-[#E7EBE8] bg-[#FFFFFF] shadow-2xl sm:rounded-[20px]">
        {/* Header Modal */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[#E7EBE8] bg-[#F8FAF8] px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#174B3D]">
              Struk Resmi POS · PT AINK JAYA SEJAHTERA
            </p>
            <h3 className="font-display text-base font-bold text-[#171A18] truncate">
              {snapshot?.receiptNumber || receiptMeta?.receiptNumber || 'Memuat Struk...'}
              {receiptMeta && receiptMeta.reprintCount > 0 ? (
                <span className="ml-2 inline-block rounded-md border border-[#E9D7AC] bg-[#FDF7E8] px-2 py-0.5 text-[10px] font-bold text-[#664A12]">
                  Salinan #{receiptMeta.reprintCount}
                </span>
              ) : null}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pratinjau struk"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#E7EBE8] bg-[#FFFFFF] text-[#171A18] hover:bg-[#EAF6E5] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Toolbar Kertas & Pengaturan */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[#E7EBE8] bg-[#FFFFFF] px-4 py-2.5 text-xs sm:px-5">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Pilih ukuran kertas struk">
            <span className="mr-1 font-semibold text-[#68716B]">Kertas:</span>
            {(['58mm', '80mm', 'A4'] as PosPaperWidth[]).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setPaperWidth(w)}
                className={`min-h-[36px] rounded-[10px] border px-2.5 font-mono font-semibold transition-colors cursor-pointer ${
                  paperWidth === w
                    ? 'border-[#174B3D] bg-[#174B3D] text-[#FFFFFF]'
                    : 'border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18] hover:bg-[#EAF6E5]'
                }`}
              >
                {w}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setShowLogsPanel((v) => !v);
                setShowSettingsPanel(false);
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 font-semibold text-[#171A18] hover:bg-[#EAF6E5] cursor-pointer"
            >
              <History className="h-3.5 w-3.5 text-[#174B3D]" aria-hidden="true" />
              <span>Riwayat Cetak ({printLogs.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowSettingsPanel((v) => !v);
                setShowLogsPanel(false);
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5 font-semibold text-[#171A18] hover:bg-[#EAF6E5] cursor-pointer"
            >
              <Settings2 className="h-3.5 w-3.5 text-[#174B3D]" aria-hidden="true" />
              <span>Pengaturan Printer</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto bg-[#F8FAF8] p-4 sm:p-5 space-y-4">
          {statusMessage ? (
            <div
              className={`no-print rounded-[12px] border px-3.5 py-2.5 text-xs font-medium ${
                statusMessage.type === 'success'
                  ? 'border-[#B9DBA0] bg-[#EAF6E5] text-[#174B3D]'
                  : 'border-[#F4CCD1] bg-[#FCEEEF] text-[#9F303F]'
              }`}
            >
              {statusMessage.text}
            </div>
          ) : null}

          {showSettingsPanel ? (
            <form
              onSubmit={handleSavePrinterSettings}
              className="no-print rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 text-xs space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-display text-sm font-bold text-[#171A18]">
                  Pengaturan Printer & Layout Struk Hub
                </h4>
                <span className="rounded-md bg-[#F8FAF8] border border-[#E7EBE8] px-2 py-0.5 text-[11px] font-semibold text-[#68716B]">
                  Mode Aktif: {settings.printerType === 'browser' ? 'Print Sistem / OS' : settings.printerType}
                </span>
              </div>

              <p className="rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] p-2.5 text-[11px] text-[#68716B]">
                {hwCapability.summaryNoteId}
              </p>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleProbeThermalPrinter('bluetooth')}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 font-semibold text-[#171A18] hover:bg-[#EAF6E5] cursor-pointer"
                >
                  <Bluetooth className="h-3.5 w-3.5 text-[#174B3D]" aria-hidden="true" />
                  <span>Uji Pairing Bluetooth ESC/POS</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleProbeThermalPrinter('usb')}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] border border-[#E7EBE8] bg-[#FFFFFF] px-3 font-semibold text-[#171A18] hover:bg-[#EAF6E5] cursor-pointer"
                >
                  <Usb className="h-3.5 w-3.5 text-[#174B3D]" aria-hidden="true" />
                  <span>Uji Port Serial USB</span>
                </button>
              </div>
              {hardwareProbeMessage ? (
                <p className="text-[11px] font-semibold text-[#174B3D]">{hardwareProbeMessage}</p>
              ) : null}

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block font-semibold text-[#171A18]">Jenis Printer</label>
                  <select
                    value={settings.printerType}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, printerType: e.target.value as PosPrinterType }))
                    }
                    className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                  >
                    <option value="browser">Print Browser / Android / PDF</option>
                    <option value="thermal_bluetooth">Thermal Bluetooth (ESC/POS)</option>
                    <option value="thermal_usb">Thermal USB / Desktop OS</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#171A18]">Ukuran Font Struk</label>
                  <select
                    value={settings.fontSize}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, fontSize: e.target.value as PosFontSize }))
                    }
                    className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                  >
                    <option value="compact">Rapat (Compact)</option>
                    <option value="normal">Normal</option>
                    <option value="large">Besar (Mudah Dibaca)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#171A18]">Margin (mm) & Salinan</label>
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={0}
                      max={20}
                      value={settings.marginMm}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, marginMm: Number(e.target.value) || 0 }))
                      }
                      aria-label="Margin milimeter"
                      className="min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                    />
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={settings.copies}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, copies: Number(e.target.value) || 1 }))
                      }
                      aria-label="Jumlah salinan cetak"
                      className="min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-2.5"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                {[
                  { key: 'showLogo', label: 'Tampilkan Logo DGOINKS' },
                  { key: 'showSku', label: 'Tampilkan SKU' },
                  { key: 'showCashier', label: 'Tampilkan Nama Kasir' },
                  { key: 'showCustomer', label: 'Tampilkan Pembeli' },
                  { key: 'autoPrint', label: 'Cetak Otomatis Setelah Lunas' },
                ].map((opt) => (
                  <label key={opt.key} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(settings[opt.key as keyof PosPrinterSettingsConfig])}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, [opt.key]: e.target.checked }))
                      }
                      className="h-4 w-4 accent-[#174B3D]"
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>

              <div>
                <label className="block font-semibold text-[#171A18]">Pesan Penutup Struk</label>
                <input
                  type="text"
                  value={settings.closingMessage}
                  onChange={(e) => setSettings((s) => ({ ...s, closingMessage: e.target.value }))}
                  className="mt-1 min-h-[40px] w-full rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3"
                />
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowSettingsPanel(false)}>
                  Batal
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={busy}>
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Simpan Pengaturan Printer</span>
                </Button>
              </div>
            </form>
          ) : null}

          {showLogsPanel ? (
            <div className="no-print rounded-[16px] border border-[#E7EBE8] bg-[#FFFFFF] p-4 text-xs space-y-2">
              <h4 className="font-display text-sm font-bold text-[#171A18]">
                Log Aktivitas Cetak Struk
              </h4>
              {printLogs.length === 0 ? (
                <p className="text-[#68716B]">Belum ada riwayat cetak atau unduhan struk.</p>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {printLogs.map((log) => (
                    <div
                      key={log.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#E7EBE8] bg-[#F8FAF8] px-3 py-2"
                    >
                      <span className="font-semibold text-[#171A18]">
                        {log.printAction}
                        {log.isCopyWatermark ? ' (SALINAN)' : ''} · {log.paperWidth}
                      </span>
                      <span className="font-mono text-[11px] text-[#68716B]">
                        {new Date(log.printedAt).toLocaleString('id-ID')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {/* Official Printable Receipt Sheet */}
          {loading && !snapshot ? (
            <p className="py-8 text-center text-xs text-[#68716B]">Memuat struk transaksi POS...</p>
          ) : snapshot ? (
            <div
              id="pos-receipt-print-area"
              data-testid="pos-receipt-preview"
              className={`mx-auto w-full rounded-[16px] border border-[#DCE8D0] bg-[#FFFFFF] p-4 font-mono text-[#171A18] shadow-sm ${previewWidthClass}`}
            >
              {/* Brand Header */}
              <div className="text-center border-b border-dashed border-[#B7C3B8] pb-3">
                {settings.showLogo ? (
                  <img
                    src={DGOINKS_LOGO_SRC}
                    alt="DGOINKS"
                    className="mx-auto mb-1.5 h-10 w-10 object-contain"
                  />
                ) : null}
                <p className="font-display text-sm font-extrabold tracking-wider text-[#171A18]">
                  {snapshot.brandName}
                </p>
                <p className="text-[10px] font-semibold uppercase tracking-widest text-[#174B3D]">
                  {snapshot.brandTagline}
                </p>
                <p className="text-[10px] text-[#68716B]">{snapshot.companyName}</p>
                <p className="mt-1.5 font-sans text-xs font-bold text-[#171A18]">
                  {snapshot.hubName} ({snapshot.hubCode})
                </p>
                <p className="font-sans text-[10px] text-[#68716B]">{snapshot.hubAddress}</p>
              </div>

              {isCopyDisplay ? (
                <div
                  data-testid="pos-receipt-copy-watermark"
                  className="my-2 rounded-md border border-dashed border-[#174B3D] bg-[#EAF6E5]/70 py-1 text-center text-[10px] font-extrabold tracking-[0.2em] text-[#174B3D]"
                >
                  SALINAN STRUK (REPRINT)
                </div>
              ) : null}

              {/* Transaction Meta */}
              <div className="space-y-1 border-b border-dashed border-[#B7C3B8] py-2.5 text-[11px] tabular-nums">
                <div className="flex justify-between gap-2">
                  <span className="text-[#68716B]">No. Struk</span>
                  <strong className="text-right">{snapshot.receiptNumber}</strong>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#68716B]">No. Order</span>
                  <span className="text-right">{snapshot.orderNumber}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#68716B]">Waktu</span>
                  <span className="text-right">{new Date(snapshot.createdAt).toLocaleString('id-ID')}</span>
                </div>
                {settings.showCashier ? (
                  <div className="flex justify-between gap-2">
                    <span className="text-[#68716B]">Kasir</span>
                    <span className="text-right">{snapshot.cashierName}</span>
                  </div>
                ) : null}
                {settings.showCustomer ? (
                  <div className="flex justify-between gap-2">
                    <span className="text-[#68716B]">Pembeli</span>
                    <span className="text-right">
                      {snapshot.buyerName}
                      {snapshot.buyerMemberId ? ` (${snapshot.buyerMemberId})` : ''}
                    </span>
                  </div>
                ) : null}
                <div className="flex justify-between gap-2">
                  <span className="text-[#68716B]">Layanan</span>
                  <span className="text-right">{getFulfillmentLabelId(snapshot.fulfillmentKind)}</span>
                </div>
              </div>

              {/* Line Items */}
              <div className="space-y-2 border-b border-dashed border-[#B7C3B8] py-2.5">
                {snapshot.items.map((item, idx) => (
                  <div key={`${item.productId}-${idx}`} className="space-y-0.5">
                    <p className="font-sans font-bold text-[#171A18]">
                      {item.productName}
                      {item.variantName ? ` — ${item.variantName}` : ''}
                    </p>
                    {settings.showSku && item.sku ? (
                      <p className="text-[10px] text-[#68716B]">SKU: {item.sku}</p>
                    ) : null}
                    <div className="flex justify-between gap-2 tabular-nums">
                      <span>
                        {item.quantity} x {formatCurrencyAmount(item.unitPrice, 'IDR')}
                      </span>
                      <span className="font-bold">
                        {formatCurrencyAmount(item.lineTotalAmount, 'IDR')}
                      </span>
                    </div>
                    {Number(item.refundedQuantity ?? 0) > 0 ? (
                      <p className="text-[10px] font-semibold text-[#9F303F]">
                        Diretur: {item.refundedQuantity} pcs
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>

              {/* Totals */}
              <div className="space-y-1 border-b border-dashed border-[#B7C3B8] py-2.5 tabular-nums">
                <div className="flex justify-between gap-2">
                  <span className="text-[#68716B]">Subtotal</span>
                  <span>{formatCurrencyAmount(snapshot.subtotalAmount, 'IDR')}</span>
                </div>
                {snapshot.discountAmount > 0 ? (
                  <div className="flex justify-between gap-2 text-[#174B3D]">
                    <span>
                      Diskon{snapshot.authorizedPromoCode ? ` (${snapshot.authorizedPromoCode})` : ''}
                    </span>
                    <span>-{formatCurrencyAmount(snapshot.discountAmount, 'IDR')}</span>
                  </div>
                ) : null}
                {snapshot.feeAmount > 0 ? (
                  <div className="flex justify-between gap-2">
                    <span className="text-[#68716B]">{snapshot.feeLabel || 'Biaya Tambahan'}</span>
                    <span>{formatCurrencyAmount(snapshot.feeAmount, 'IDR')}</span>
                  </div>
                ) : null}
                <div className="flex justify-between gap-2 pt-1 text-sm font-extrabold text-[#171A18]">
                  <span>TOTAL</span>
                  <span>{formatCurrencyAmount(snapshot.totalAmount, 'IDR')}</span>
                </div>
              </div>

              {/* Payment Status & Settlement */}
              <div className="space-y-1.5 border-b border-dashed border-[#B7C3B8] py-2.5 tabular-nums">
                <div className="flex justify-between items-center gap-2">
                  <span className="text-[#68716B]">Metode Bayar</span>
                  <span className="font-bold">{snapshot.paymentMethodLabel}</span>
                </div>
                <div className="flex justify-between items-center gap-2">
                  <span className="text-[#68716B]">Status</span>
                  <span
                    className={`rounded-md border px-2 py-0.5 font-sans text-[10px] font-bold ${getPaymentBadgeTone(
                      snapshot.paymentStatus
                    )}`}
                  >
                    {snapshot.paymentStatusLabel}
                  </span>
                </div>
                {snapshot.cashAmountReceived != null ? (
                  <div className="flex justify-between gap-2">
                    <span className="text-[#68716B]">Tunai Diterima</span>
                    <span>{formatCurrencyAmount(snapshot.cashAmountReceived, 'IDR')}</span>
                  </div>
                ) : null}
                {snapshot.changeAmount > 0 ? (
                  <div className="flex justify-between gap-2 font-bold text-[#174B3D]">
                    <span>Kembalian</span>
                    <span>{formatCurrencyAmount(snapshot.changeAmount, 'IDR')}</span>
                  </div>
                ) : null}
                {snapshot.refundedAmount > 0 ? (
                  <div className="flex justify-between gap-2 font-bold text-[#9F303F]">
                    <span>Total Direfund</span>
                    <span>-{formatCurrencyAmount(snapshot.refundedAmount, 'IDR')}</span>
                  </div>
                ) : null}
                {snapshot.paymentReference ? (
                  <div className="flex justify-between gap-2">
                    <span className="text-[#68716B]">Ref. Pembayaran</span>
                    <span className="text-right break-all">{snapshot.paymentReference}</span>
                  </div>
                ) : null}
              </div>

              {/* Footer */}
              <div className="pt-3 text-center font-sans text-[11px] text-[#68716B]">
                <p className="font-semibold text-[#171A18]">
                  {settings.closingMessage || snapshot.closingMessage}
                </p>
                {settings.hubContactNote ? (
                  <p className="mt-0.5 text-[10px]">{settings.hubContactNote}</p>
                ) : null}
              </div>
            </div>
          ) : (
            <p className="py-8 text-center text-xs text-[#9F303F]">Struk transaksi tidak ditemukan.</p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-t border-[#E7EBE8] bg-[#FFFFFF] px-4 py-3 sm:px-5">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!snapshot || busy}
              onClick={() => void handleCopyOrShare()}
            >
              {typeof navigator !== 'undefined' && 'share' in navigator ? (
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Bagikan / Salin</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!snapshot || busy}
              onClick={() => void handleDownloadPrintableHtml()}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Unduh Struk ({paperWidth})</span>
            </Button>
          </div>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!snapshot || busy}
            onClick={() => void handleBrowserPrint()}
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>{isCopyDisplay ? 'Cetak Ulang (SALINAN)' : 'Cetak Struk'}</span>
          </Button>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
}
