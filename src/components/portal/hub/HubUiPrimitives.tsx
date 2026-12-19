import { Package, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function HubProductThumb({
  src,
  name,
  size = 'md',
}: {
  src?: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}) {
  const [failed, setFailed] = useState(false);

  const dims =
    size === 'xs'
      ? 'h-9 w-9 rounded-[10px]'
      : size === 'sm'
        ? 'h-11 w-11 rounded-[12px]'
        : size === 'lg'
          ? 'h-16 w-16 rounded-[14px]'
          : 'h-12 w-12 rounded-[12px]';

  if (!src || failed) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex shrink-0 items-center justify-center border border-[#DCE8D0] bg-[#EAF6E5] text-[#174B3D] ${dims}`}
      >
        <Package className={size === 'lg' ? 'h-7 w-7' : 'h-5 w-5'} strokeWidth={1.8} />
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      onError={() => setFailed(true)}
      className={`shrink-0 border border-[#E7EBE8] bg-[#F8FAF8] object-cover ${dims}`}
      loading="lazy"
    />
  );
}

export function HubResponsiveSheet({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  if (!open) return null;

  const content = (
    <div
      className="fixed inset-0 z-[120] flex items-end justify-center bg-[#171A18]/45 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-[24px] border border-[#E7EBE8] bg-[#FFFFFF] shadow-2xl sm:rounded-[20px]">
        <div className="flex items-start justify-between gap-3 border-b border-[#E7EBE8] px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <h3 className="font-display text-base font-bold text-[#171A18] sm:text-lg truncate">
              {title}
            </h3>
            {subtitle ? (
              <p className="mt-0.5 text-xs leading-snug text-[#68716B]">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#E7EBE8] bg-[#F8FAF8] text-[#171A18] hover:bg-[#EAF6E5] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-5">
          {children}
        </div>

        {footer ? (
          <div className="border-t border-[#E7EBE8] bg-[#F8FAF8] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
}
