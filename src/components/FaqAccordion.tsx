import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import type { FaqRecord } from '../shared/ecosystem';

interface FaqAccordionProps {
  items: FaqRecord[];
}

export function FaqAccordion({ items }: FaqAccordionProps) {
  const [openId, setOpenId] = useState<string | null>(items[0]?.id ?? null);

  return (
    <div className="divide-y divide-[#E7EBE8] rounded-[20px] border border-[#E7EBE8] bg-[#FFFFFF] shadow-[0_2px_12px_rgba(23,75,61,0.04)]">
      {items.map((item) => {
        const isOpen = openId === item.id;
        return (
          <div key={item.id} className="px-4 py-3.5 sm:px-6 sm:py-4">
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => setOpenId(isOpen ? null : item.id)}
              className="flex min-h-[44px] w-full items-center justify-between gap-4 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#174B3D] rounded-lg"
            >
              <div>
                <span className="block text-xs font-bold text-[#174B3D]">{item.category}</span>
                <span className="mt-0.5 block font-display text-sm sm:text-base font-semibold text-[#171A18]">
                  {item.question}
                </span>
              </div>
              <ChevronDown
                className={`h-5 w-5 shrink-0 text-[#68716B] transition-transform duration-150 ${
                  isOpen ? 'rotate-180 text-[#174B3D]' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {isOpen ? (
              <div className="mt-2.5 pr-6 text-sm leading-relaxed text-[#68716B]">
                {item.answer}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
