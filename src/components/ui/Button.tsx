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
    'bg-[#A8D92F] text-[#17211B] hover:bg-[#97C822] active:bg-[#75B843] font-semibold border border-[#75B843]/45 shadow-[0_2px_8px_rgba(40,100,59,0.08)]',
  deep:
    'bg-[#28643B] text-[#FAFFF4] hover:bg-[#1E502E] active:bg-[#173F24] font-semibold border border-[#28643B] shadow-[0_2px_8px_rgba(40,100,59,0.16)]',
  secondary:
    'bg-[#DDF2C5] text-[#28643B] hover:bg-[#CEEAAD] active:bg-[#BFE09A] font-semibold border border-[#75B843]/35',
  sky:
    'bg-[#63C6E8] text-[#0C3545] hover:bg-[#4FB7DC] active:bg-[#3FA5CA] font-semibold border border-[#45AED3]/50',
  outline:
    'bg-[#FAFFF4] text-[#17211B] hover:bg-[#DDF2C5]/45 active:bg-[#DDF2C5]/70 font-medium border border-[#DCE8D0]',
  ghost:
    'bg-transparent text-[#5A695E] hover:text-[#28643B] hover:bg-[#DDF2C5]/40 font-medium border border-transparent',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[38px] px-3.5 py-1.5 text-sm rounded-[12px]',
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
      className={`inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#28643B] focus-visible:ring-offset-2 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${
        fullWidth ? 'w-full' : ''
      } ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
