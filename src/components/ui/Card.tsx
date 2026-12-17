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
  white: 'bg-[#FFFFFF] border-[#E7EBE8]',
  offwhite: 'bg-[#F8FAF8] border-[#E7EBE8]',
  'soft-green': 'bg-[#EAF6E5] border-[#8FD85B]/40',
  'warm-cream': 'bg-[#F8FAF8] border-[#E7EBE8]',
  sky: 'bg-[#EAF6E5]/65 border-[#174B3D]/15',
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
      className={`rounded-[20px] border shadow-[0_2px_10px_rgba(23,75,61,0.04)] ${SURFACE_MAP[surface]} ${PADDING_MAP[padding]} ${className}`}
    >
      {children}
    </div>
  );
}
