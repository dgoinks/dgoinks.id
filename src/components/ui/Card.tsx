import type { HTMLAttributes, ReactNode } from 'react';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  className?: string;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  surface?: 'white' | 'offwhite' | 'soft-green' | 'warm-cream' | 'sky';
}

const PADDING_MAP = {
  none: '',
  sm: 'p-4',
  md: 'p-4 sm:p-6',
  lg: 'p-5 sm:p-7 lg:p-8',
};

const SURFACE_MAP = {
  white: 'bg-[#FFFFFF] border-[#DCE8D0]',
  offwhite: 'bg-[#FAFFF4] border-[#DCE8D0]',
  'soft-green': 'bg-[#DDF2C5]/65 border-[#75B843]/35',
  'warm-cream': 'bg-[#FFF5DD] border-[#D8C49A]/80',
  sky: 'bg-[#ECF9FE] border-[#63C6E8]/45',
};

export function Card({
  children,
  className = '',
  padding = 'md',
  surface = 'white',
  ...rest
}: CardProps) {
  return (
    <div
      {...rest}
      className={`rounded-[20px] border shadow-[0_2px_10px_rgba(40,100,59,0.04)] ${SURFACE_MAP[surface]} ${PADDING_MAP[padding]} ${className}`}
    >
      {children}
    </div>
  );
}
