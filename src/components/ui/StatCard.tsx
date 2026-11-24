import type { ReactNode } from 'react';

export type StatAccent = 'green' | 'blue' | 'purple' | 'teal' | 'orange' | 'red';

interface StatCardProps {
  label: string;
  value: string | number;
  helperText: string;
  accent?: StatAccent;
  icon: ReactNode;
}

const ACCENT_STYLES: Record<StatAccent, { cardBg: string; iconBg: string; iconColor: string }> = {
  green: {
    cardBg: 'bg-[#FFFFFF] border-[#DCE8D0]',
    iconBg: 'bg-[#DDF2C5]',
    iconColor: 'text-[#28643B]',
  },
  blue: {
    cardBg: 'bg-[#FFFFFF] border-[#63C6E8]/45',
    iconBg: 'bg-[#E6F7FD]',
    iconColor: 'text-[#0E5A75]',
  },
  purple: {
    cardBg: 'bg-[#FFFFFF] border-[#DCE8D0]',
    iconBg: 'bg-[#F4EEFB]',
    iconColor: 'text-[#7B4EC4]',
  },
  teal: {
    cardBg: 'bg-[#FFFFFF] border-[#75B843]/35',
    iconBg: 'bg-[#DDF2C5]/75',
    iconColor: 'text-[#4F9D45]',
  },
  orange: {
    cardBg: 'bg-[#FFFFFF] border-[#D8C49A]',
    iconBg: 'bg-[#FFF5DD]',
    iconColor: 'text-[#735112]',
  },
  red: {
    cardBg: 'bg-[#FFFFFF] border-[#F4CCD1]',
    iconBg: 'bg-[#FCEEEF]',
    iconColor: 'text-[#C84A5A]',
  },
};

export function StatCard({
  label,
  value,
  helperText,
  accent = 'green',
  icon,
}: StatCardProps) {
  const style = ACCENT_STYLES[accent];
  return (
    <div
      className={`rounded-[20px] border p-4 sm:p-5 shadow-[0_2px_10px_rgba(40,100,59,0.04)] ${style.cardBg}`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-[#5A695E] truncate">{label}</p>
          <p className="mt-2 font-display text-2xl font-bold tracking-tight text-[#17211B] tabular-nums">
            {value}
          </p>
        </div>
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ${style.iconBg} ${style.iconColor}`}
          aria-hidden="true"
        >
          {icon}
        </div>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[#5A695E]">{helperText}</p>
    </div>
  );
}
