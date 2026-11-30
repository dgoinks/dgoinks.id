import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Database, RefreshCw, WifiOff } from 'lucide-react';
import { useState } from 'react';
import type { DatabaseConnectionSnapshot } from '../shared/dbDiagnostics';
import { useLocalizedCopy } from '../utils/languageContext';

interface DatabaseStatusIndicatorProps {
  snapshot: DatabaseConnectionSnapshot;
  checking?: boolean;
  onRefresh?: () => void;
  variant?: 'footer' | 'banner';
}

export function DatabaseStatusIndicator({
  snapshot,
  checking = false,
  onRefresh,
  variant = 'footer',
}: DatabaseStatusIndicatorProps) {
  const { language, bi } = useLocalizedCopy();
  const [expanded, setExpanded] = useState(false);

  const effectiveStatus = checking && snapshot.status === 'checking' ? 'checking' : snapshot.status;

  const statusMeta = (() => {
    switch (effectiveStatus) {
      case 'connected':
        return {
          label: bi('Terhubung', 'Connected'),
          dotColor: 'bg-[#16A34A]',
          textColor: 'text-[#28643B]',
          borderColor: 'border-[#DCE8D0]',
          bgColor: 'bg-[#FFFFFF]',
          icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#16A34A]" aria-hidden="true" />,
        };
      case 'degraded':
        return {
          label: bi('Skema Belum Lengkap', 'Schema Incomplete'),
          dotColor: 'bg-[#D97706]',
          textColor: 'text-[#8F5810]',
          borderColor: 'border-[#F5D6A7]',
          bgColor: 'bg-[#FEF7EC]',
          icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D97706]" aria-hidden="true" />,
        };
      case 'not_configured':
        return {
          label: bi('Belum Dikonfigurasi', 'Not Configured'),
          dotColor: 'bg-[#D97706]',
          textColor: 'text-[#8F5810]',
          borderColor: 'border-[#F5D6A7]',
          bgColor: 'bg-[#FEF7EC]',
          icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D97706]" aria-hidden="true" />,
        };
      case 'disconnected':
        return {
          label: snapshot.authServerReachable
            ? bi('Turso Terputus', 'Turso Disconnected')
            : bi('Server Tidak Terjangkau', 'Server Unreachable'),
          dotColor: 'bg-[#DC2626]',
          textColor: 'text-[#9F303F]',
          borderColor: 'border-[#F4CCD1]',
          bgColor: 'bg-[#FCEEEF]',
          icon: <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#DC2626]" aria-hidden="true" />,
        };
      default:
        return {
          label: bi('Memeriksa...', 'Checking...'),
          dotColor: 'bg-[#5A695E]',
          textColor: 'text-[#5A695E]',
          borderColor: 'border-[#DCE8D0]',
          bgColor: 'bg-[#FFFFFF]',
          icon: <Database className="h-3.5 w-3.5 shrink-0 text-[#5A695E]" aria-hidden="true" />,
        };
    }
  })();

  const guidanceText = language === 'en' ? snapshot.userGuidanceEn : snapshot.userGuidanceId;
  const checkedTimeLabel = (() => {
    try {
      return new Date(snapshot.checkedAt).toLocaleTimeString(language === 'en' ? 'en-US' : 'id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return '';
    }
  })();

  if (variant === 'banner') {
    return (
      <div
        data-testid="auth-database-status-banner"
        className={`mt-4 rounded-[12px] border px-3.5 py-2.5 text-xs ${statusMeta.borderColor} ${statusMeta.bgColor}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${statusMeta.dotColor}`}
              aria-hidden="true"
            />
            {statusMeta.icon}
            <span className="font-semibold text-[#17211B] whitespace-nowrap">
              {bi('Database Status:', 'Database Status:')}
            </span>
            <span className={`font-semibold whitespace-nowrap ${statusMeta.textColor}`}>
              {statusMeta.label}
            </span>
            {snapshot.latencyMs !== null && snapshot.connected ? (
              <span className="font-mono tabular-nums text-[11px] text-[#5A695E]">
                · {snapshot.latencyMs} ms
              </span>
            ) : null}
          </div>

          {onRefresh ? (
            <button
              type="button"
              onClick={onRefresh}
              disabled={checking}
              aria-label={bi('Periksa ulang Database Status', 'Re-check Database Status')}
              className="inline-flex items-center gap-1 rounded-[8px] border border-[#DCE8D0] bg-[#FAFFF4] px-2.5 py-1 text-[11px] font-semibold text-[#28643B] hover:bg-[#DDF2C5]/60 disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw
                className={`h-3 w-3 ${checking ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {checking ? bi('Memeriksa', 'Checking') : bi('Periksa', 'Check')}
            </button>
          ) : null}
        </div>

        <p className="mt-1.5 leading-relaxed text-[#5A695E]">
          {guidanceText}
          {snapshot.errorCode ? (
            <span className="ml-1.5 font-mono text-[11px] text-[#17211B]">
              [{snapshot.errorCode}]
            </span>
          ) : null}
        </p>
      </div>
    );
  }

  return (
    <div data-testid="database-status-indicator" className="relative">
      <div
        className={`inline-flex flex-wrap items-center gap-2 rounded-[10px] border px-3 py-1.5 text-xs ${statusMeta.borderColor} ${statusMeta.bgColor}`}
      >
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${statusMeta.dotColor}`}
          aria-hidden="true"
        />
        {statusMeta.icon}
        <span className="font-medium text-[#5A695E] whitespace-nowrap">
          Database Status:
        </span>
        <span className={`font-semibold whitespace-nowrap ${statusMeta.textColor}`}>
          {statusMeta.label}
        </span>

        {snapshot.latencyMs !== null && snapshot.connected ? (
          <span className="font-mono tabular-nums text-[11px] text-[#5A695E] whitespace-nowrap">
            · {snapshot.latencyMs} ms
          </span>
        ) : null}

        {onRefresh ? (
          <button
            type="button"
            onClick={onRefresh}
            disabled={checking}
            aria-label={bi('Periksa koneksi database sekarang', 'Refresh database connectivity status')}
            className="inline-flex items-center gap-1 rounded-[7px] border border-[#DCE8D0] bg-[#FAFFF4] px-2 py-0.5 text-[11px] font-semibold text-[#28643B] hover:bg-[#DDF2C5]/60 disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            <RefreshCw
              className={`h-3 w-3 ${checking ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{bi('Cek', 'Check')}</span>
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-label={bi('Tampilkan detail diagnostik database', 'Toggle database diagnostic details')}
          className="inline-flex items-center gap-0.5 rounded-[7px] px-1.5 py-0.5 text-[11px] font-medium text-[#5A695E] hover:text-[#17211B] cursor-pointer whitespace-nowrap shrink-0"
        >
          <span>{bi('Detail', 'Details')}</span>
          {expanded ? (
            <ChevronUp className="h-3 w-3" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3 w-3" aria-hidden="true" />
          )}
        </button>
      </div>

      {expanded ? (
        <div
          role="region"
          aria-label={bi('Ringkasan Diagnostik Koneksi Database', 'Database Connection Diagnostic Summary')}
          className="mt-2 sm:mt-0 sm:absolute sm:right-0 sm:bottom-full sm:mb-2 z-30 rounded-[12px] border border-[#DCE8D0] bg-[#FFFFFF] p-3.5 text-xs text-[#5A695E] shadow-md sm:w-[360px]"
        >
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
            <span>{bi('Server Autentikasi', 'Auth Server')}:</span>
            <span className="font-semibold text-[#17211B] text-right">
              {snapshot.authServerReachable
                ? bi('Terjangkau', 'Reachable')
                : bi('Tidak Terjangkau', 'Unreachable')}
            </span>

            <span>{bi('Database Turso', 'Turso Database')}:</span>
            <span className={`font-semibold text-right ${statusMeta.textColor}`}>
              {statusMeta.label}
            </span>

            <span>{bi('Tabel Tersinkron', 'Synced Tables')}:</span>
            <span className="font-mono tabular-nums text-[#17211B] text-right">
              {snapshot.tableCount}
            </span>

            {snapshot.latencyMs !== null ? (
              <>
                <span>{bi('Latensi Kueri', 'Query Latency')}:</span>
                <span className="font-mono tabular-nums text-[#17211B] text-right">
                  {snapshot.latencyMs} ms
                </span>
              </>
            ) : null}

            {checkedTimeLabel ? (
              <>
                <span>{bi('Pemeriksaan Terakhir', 'Last Checked')}:</span>
                <span className="font-mono tabular-nums text-[#17211B] text-right">
                  {checkedTimeLabel}
                </span>
              </>
            ) : null}
          </div>

          <p className="mt-2 border-t border-[#DCE8D0] pt-2 leading-relaxed text-[#17211B]">
            {guidanceText}
          </p>

          {snapshot.errorCode ? (
            <p className="mt-1 font-mono text-[11px] text-[#9F303F]">
              {bi('Kode Diagnostik', 'Diagnostic Code')}: {snapshot.errorCode}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
