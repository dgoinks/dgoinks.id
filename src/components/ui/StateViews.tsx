import { AlertTriangle, Database, Leaf, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './Button';
import { useLocalizedCopy } from '../../utils/languageContext';

interface EmptyStateProps {
  title: string;
  description: string;
  icon?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, description, icon, action }: EmptyStateProps) {
  return (
    <div className="rounded-[20px] border border-[#DCE8D0] bg-[#FFFFFF] px-5 py-10 sm:px-6 sm:py-12 text-center shadow-[0_2px_10px_rgba(40,100,59,0.03)]">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[14px] bg-[#DDF2C5] text-[#28643B]">
        {icon ?? <Leaf className="h-6 w-6" aria-hidden="true" />}
      </div>
      <h3 className="mt-4 font-display text-lg font-semibold text-[#17211B]">{title}</h3>
      <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-[#5A695E]">
        {description}
      </p>
      {action ? <div className="mt-6 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function LoadingState({ rows = 3 }: { rows?: number }) {
  const { bi } = useLocalizedCopy();
  return (
    <div
      className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3"
      aria-busy="true"
      aria-label={bi('Memuat data...', 'Loading...')}
    >
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-[20px] border border-[#DCE8D0] bg-[#FFFFFF] p-5"
        >
          <div className="aspect-[4/3] w-full rounded-[14px] bg-[#DDF2C5]/40" />
          <div className="mt-4 h-4 w-2/3 rounded bg-[#DDF2C5]/50" />
          <div className="mt-2 h-3 w-full rounded bg-[#FAFFF4]" />
          <div className="mt-1.5 h-3 w-4/5 rounded bg-[#FAFFF4]" />
        </div>
      ))}
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export function ErrorState({
  title,
  message,
  onRetry,
}: ErrorStateProps) {
  const { bi } = useLocalizedCopy();
  return (
    <div
      role="alert"
      className="rounded-[20px] border border-[#F4CCD1] bg-[#FCEEEF] px-5 py-7 sm:px-6 sm:py-8 text-center"
    >
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[12px] bg-[#FFFFFF] text-[#C84A5A]">
        <AlertTriangle className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="mt-3 font-display text-base font-semibold text-[#17211B]">
        {title ?? bi('Gagal memuat data', 'Unable to load records')}
      </h3>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-[#5A695E]">{message}</p>
      {onRetry ? (
        <div className="mt-5 flex justify-center">
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>{bi('Coba Lagi', 'Retry')}</span>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

interface DatabaseStatusBannerProps {
  configured: boolean;
  connected: boolean;
  tableReady?: boolean;
  message?: string;
}

export function DatabaseStatusBanner({
  configured,
  connected,
  tableReady,
  message,
}: DatabaseStatusBannerProps) {
  const { bi } = useLocalizedCopy();
  if (configured && connected && tableReady !== false) {
    return null;
  }

  return (
    <div
      role="status"
      className="rounded-[18px] border border-[#D8C49A] bg-[#FFF5DD] px-5 py-4 text-sm text-[#17211B]"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
        <Database className="mt-0.5 h-5 w-5 shrink-0 text-[#735112]" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold text-[#17211B]">
            {!configured
              ? bi('Kredensial Database Turso Diperlukan', 'Turso Database Credentials Required')
              : !connected
                ? bi('Koneksi Turso Tidak Tersedia', 'Turso Connection Unavailable')
                : bi('Migrasi Skema Turso Diperlukan', 'Turso Schema Migration Needed')}
          </p>
          <p className="text-sm leading-relaxed text-[#5A695E]">
            {message ??
              bi(
                'Pastikan TURSO_DATABASE_URL dan TURSO_AUTH_TOKEN terkonfigurasi di server serta skema database siap digunakan.',
                'Configure TURSO_DATABASE_URL and TURSO_AUTH_TOKEN on the server and inspect existing tables before running Drizzle migrations. No mock records are substituted.'
              )}
          </p>
        </div>
      </div>
    </div>
  );
}
