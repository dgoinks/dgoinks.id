import { Building2, Check, Handshake, Store, Truck } from 'lucide-react';
import type { PartnershipTierCode, PartnershipTierDefinition } from '../shared/ecosystem';
import { Button } from './ui/Button';
import { useLocalizedCopy } from '../utils/languageContext';

interface PartnershipCardProps {
  tier: PartnershipTierDefinition;
  selected?: boolean;
  onApply: (tierCode: PartnershipTierCode) => void;
}

const ACCENT_ICON_MAP = {
  green: { bg: 'bg-[#DDF2C5]', color: 'text-[#28643B]', Icon: Store },
  teal: { bg: 'bg-[#EAF7F6]', color: 'text-[#399790]', Icon: Building2 },
  blue: { bg: 'bg-[#ECF9FE]', color: 'text-[#0E5A75]', Icon: Truck },
  purple: { bg: 'bg-[#F4EEFB]', color: 'text-[#9566D9]', Icon: Handshake },
};

export function PartnershipCard({ tier, selected = false, onApply }: PartnershipCardProps) {
  const { bi } = useLocalizedCopy();
  const accent = ACCENT_ICON_MAP[tier.accentColor];
  const TierIcon = accent.Icon;

  return (
    <article
      className={`flex flex-col rounded-[18px] border p-5 sm:p-6 transition-colors ${
        selected
          ? 'border-[#28643B] bg-[#FAFFF4]'
          : 'border-[#DCE8D0] bg-[#FFFFFF] hover:border-[#C5D8BE]'
      }`}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#5A695E]">{tier.subtitle}</p>
          <h3 className="mt-1 font-display text-xl font-bold text-[#17211B]">{tier.title}</h3>
          <p className="mt-1 text-xs font-medium text-[#28643B]">
            {bi('Peran Operasional', 'Operational Role')}: {tier.operationalRole}
          </p>
        </div>
        <div
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] ${accent.bg} ${accent.color}`}
          aria-hidden="true"
        >
          <TierIcon className="h-5 w-5" />
        </div>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-[#5A695E]">{tier.description}</p>

      <div className="mt-5 space-y-4">
        <div>
          <h4 className="text-xs font-semibold text-[#17211B]">
            {bi('Tanggung Jawab Utama', 'Main Responsibilities')}
          </h4>
          <ul className="mt-2 space-y-2 text-sm text-[#17211B]">
            {tier.responsibilities.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2.5">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#28643B]" aria-hidden="true" />
                <span className="leading-relaxed text-[#5A695E]">{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="border-t border-[#DCE8D0] pt-4">
          <h4 className="text-xs font-semibold text-[#17211B]">
            {bi('Persyaratan Umum', 'General Requirements')}
          </h4>
          <ul className="mt-2 space-y-1.5 text-xs text-[#5A695E]">
            {tier.requirements.map((req, idx) => (
              <li key={idx} className="leading-relaxed">
                · {req}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-auto pt-6">
        <p className="mb-4 border-t border-[#DCE8D0] pt-3 text-xs text-[#5A695E]">
          {tier.approvalRule}
        </p>
        <Button
          variant={selected ? 'deep' : 'primary'}
          fullWidth
          onClick={() => onApply(tier.code)}
        >
          <span>{bi(`Daftar sebagai ${tier.title}`, `Apply as ${tier.title}`)}</span>
        </Button>
      </div>
    </article>
  );
}
