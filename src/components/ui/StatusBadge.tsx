import { AlertCircle, CheckCircle2, Clock, Info } from 'lucide-react';

export type BadgeTone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

interface StatusBadgeProps {
  tone: BadgeTone;
  label: string;
}

const TONE_MAP: Record<BadgeTone, { classes: string; Icon: typeof CheckCircle2 }> = {
  success: {
    classes: 'text-[#174B3D] bg-[#EAF6E5] border-[#8FD85B]/55',
    Icon: CheckCircle2,
  },
  warning: {
    classes: 'text-[#664A12] bg-[#FFF8E6] border-[#D8C49A]',
    Icon: Clock,
  },
  error: {
    classes: 'text-[#9F303F] bg-[#FCEEEF] border-[#F4CCD1]',
    Icon: AlertCircle,
  },
  info: {
    classes: 'text-[#174B3D] bg-[#F8FAF8] border-[#174B3D]/25',
    Icon: Info,
  },
  neutral: {
    classes: 'text-[#68716B] bg-[#F8FAF8] border-[#E7EBE8]',
    Icon: Info,
  },
};

export function StatusBadge({ tone, label }: StatusBadgeProps) {
  const { classes, Icon } = TONE_MAP[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[10px] border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${classes}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
