import { AlertCircle, CheckCircle2, Clock, Info } from 'lucide-react';

export type BadgeTone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

interface StatusBadgeProps {
  tone: BadgeTone;
  label: string;
}

const TONE_MAP: Record<BadgeTone, { classes: string; Icon: typeof CheckCircle2 }> = {
  success: {
    classes: 'text-[#28643B] bg-[#DDF2C5] border-[#75B843]/40',
    Icon: CheckCircle2,
  },
  warning: {
    classes: 'text-[#664A12] bg-[#FFF5DD] border-[#D8C49A]',
    Icon: Clock,
  },
  error: {
    classes: 'text-[#9F303F] bg-[#FCEEEF] border-[#F4CCD1]',
    Icon: AlertCircle,
  },
  info: {
    classes: 'text-[#0E5A75] bg-[#E8F8FE] border-[#63C6E8]/60',
    Icon: Info,
  },
  neutral: {
    classes: 'text-[#5A695E] bg-[#FAFFF4] border-[#DCE8D0]',
    Icon: Info,
  },
};

export function StatusBadge({ tone, label }: StatusBadgeProps) {
  const { classes, Icon } = TONE_MAP[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${classes}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
