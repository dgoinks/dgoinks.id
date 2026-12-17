import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'deep' | 'secondary' | 'sky' | 'outline' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[#8FD85B] text-[#171A18] hover:bg-[#82CC4E] active:bg-[#73BC42] font-semibold border border-[#74B944]/50 shadow-[0_2px_8px_rgba(23,75,61,0.08)]',
  deep:
    'bg-[#174B3D] text-[#FFFFFF] hover:bg-[#113A2F] active:bg-[#0D2E25] font-semibold border border-[#174B3D] shadow-[0_2px_8px_rgba(23,75,61,0.16)]',
  secondary:
    'bg-[#EAF6E5] text-[#174B3D] hover:bg-[#DCF0D4] active:bg-[#CBE7C0] font-semibold border border-[#8FD85B]/45',
  sky:
    'bg-[#EAF6E5] text-[#174B3D] hover:bg-[#DCF0D4] active:bg-[#CBE7C0] font-semibold border border-[#174B3D]/20',
  outline:
    'bg-[#FFFFFF] text-[#171A18] hover:bg-[#F8FAF8] active:bg-[#EAF6E5] font-medium border border-[#E7EBE8]',
  ghost:
    'bg-transparent text-[#68716B] hover:text-[#174B3D] hover:bg-[#EAF6E5]/60 font-medium border border-transparent',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[40px] px-3.5 py-1.5 text-sm rounded-[12px]',
  md: 'min-h-[44px] px-5 py-2.5 text-sm rounded-[14px]',
  lg: 'min-h-[48px] px-6 py-3 text-base rounded-[14px]',
};

export function Button({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  className = '',
  children,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#174B3D] focus-visible:ring-offset-2 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
