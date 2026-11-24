import { ArrowRight, Building2, Factory, Handshake, ShoppingBag, Store, Truck } from 'lucide-react';
import type { AppRoute } from '../shared/ecosystem';
import { getSiteTranslations, type LanguageCode } from '../shared/i18n';
import { Button } from './ui/Button';
import { Card } from './ui/Card';

interface EcosystemDiagramProps {
  language?: LanguageCode;
  onNavigate?: (route: AppRoute) => void;
}

const STEP_STYLE = [
  { accentBg: 'bg-[#DDF2C5]', accentText: 'text-[#28643B]', Icon: Factory },
  { accentBg: 'bg-[#E6F7FD]', accentText: 'text-[#0E5A75]', Icon: Truck },
  { accentBg: 'bg-[#FFF5DD]', accentText: 'text-[#735112]', Icon: Building2 },
  { accentBg: 'bg-[#F2E96B]/55', accentText: 'text-[#28643B]', Icon: Store },
  { accentBg: 'bg-[#A8D92F]/45', accentText: 'text-[#17211B]', Icon: ShoppingBag },
];

export function EcosystemDiagram({ language = 'en', onNavigate }: EcosystemDiagramProps) {
  const ed = getSiteTranslations(language).ecosystemDiagram;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-5">
        {ed.steps.map((node, index) => {
          const style = STEP_STYLE[index] ?? STEP_STYLE[0];
          const Icon = style.Icon;
          return (
            <div key={node.step} className="relative flex flex-col">
              <Card padding="md" className="flex-1 flex flex-col bg-[#FFFFFF]/95">
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-[12px] ${style.accentBg} ${style.accentText}`}
                    aria-hidden="true"
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="font-mono text-xs font-bold text-[#7F8D82] tabular-nums">
                    {node.step}
                  </span>
                </div>
                <h3 className="mt-4 font-display text-base font-bold text-[#17211B]">
                  {node.title}
                </h3>
                <p className="mt-0.5 text-xs font-semibold text-[#4F9D45]">{node.role}</p>
                <p className="mt-2 text-xs leading-relaxed text-[#5A695E]">{node.detail}</p>
              </Card>
              {index < ed.steps.length - 1 ? (
                <div
                  aria-hidden="true"
                  className="hidden md:flex absolute -right-3 top-1/2 z-10 -translate-y-1/2 h-6 w-6 items-center justify-center rounded-full border border-[#63C6E8] bg-[#FFFFFF] text-[#0E5A75] shadow-2xs"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {/* Strategic / Institutional Partner Foundation Band */}
      <Card padding="md" surface="warm-cream">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-[#FFFFFF] text-[#28643B] border border-[#D8C49A]">
              <Handshake className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-[#17211B]">
                {ed.strategicTitle}
              </h3>
              <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#28643B] sm:text-sm">
                {ed.strategicDescription}
              </p>
            </div>
          </div>
          {onNavigate ? (
            <Button
              variant="deep"
              size="sm"
              className="shrink-0"
              onClick={() => onNavigate('partnership')}
            >
              <span>{ed.compareRolesButton}</span>
            </Button>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
