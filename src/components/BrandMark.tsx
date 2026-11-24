interface BrandMarkProps {
  className?: string;
}

export function BrandMark({ className = '' }: BrandMarkProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`}>
      <svg
        width="32"
        height="32"
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="36" height="36" rx="11" fill="#DDF2C5" />
        <path
          d="M18 7C18 7 10.5 13.6 10.5 20.1C10.5 24.463 13.858 28 18 28C22.142 28 25.5 24.463 25.5 20.1C25.5 13.6 18 7 18 7Z"
          fill="#28643B"
        />
        <path
          d="M18 12.5C15.5 16.1 14.5 19.3 15.2 22.8C16.9 21.5 18.8 19.5 19.9 17.2C20.5 19.6 20.3 21.8 19.3 23.9C21.5 22.8 22.7 20.7 22.5 18.2C22.2 15.6 19.9 13.8 18 12.5Z"
          fill="#A8D92F"
        />
        <circle cx="27.5" cy="9.5" r="3" fill="#63C6E8" />
      </svg>
      <span className="font-display text-lg font-bold tracking-tight text-[#17211B]">
        DGOINKS
      </span>
    </span>
  );
}
