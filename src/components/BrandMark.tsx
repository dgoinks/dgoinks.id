export const DGOINKS_LOGO_SRC = '/assets/aistudio/Logo_Goink_2_c7a959f8.png';

interface BrandMarkProps {
  className?: string;
  showWordmark?: boolean;
  tone?: 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
}

export function BrandMark({
  className = '',
  showWordmark = true,
  tone = 'light',
  size = 'md',
}: BrandMarkProps) {
  const boxSize =
    size === 'sm' ? 'h-7 w-7 rounded-[8px]' : size === 'lg' ? 'h-10 w-10 rounded-[11px]' : 'h-8 w-8 rounded-[9px]';

  return (
    <span className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`}>
      <span
        className={`inline-flex shrink-0 items-center justify-center overflow-hidden bg-[#FFFFFF] border border-[#DCE8D0] p-0.5 ${boxSize}`}
      >
        <img
          src={DGOINKS_LOGO_SRC}
          alt="DGOINKS"
          className="h-full w-full object-contain"
        />
      </span>
      {showWordmark ? (
        <span
          className={`font-display text-lg font-bold tracking-tight ${
            tone === 'dark' ? 'text-[#FAFFF4]' : 'text-[#17211B]'
          }`}
        >
          DGOINKS
        </span>
      ) : null}
    </span>
  );
}
