import { CheckCircle2, ChevronLeft, ChevronRight, Compass, X } from 'lucide-react';
import {
  AFFILIATE_ONBOARDING_STEPS,
  type AffiliateVoMenuKey,
} from '../../../shared/unifiedPartnership';
import { useLocalizedCopy } from '../../../utils/languageContext';

interface AffiliateOnboardingBannerProps {
  currentStepIndex: number;
  completedSteps: number[];
  dismissed: boolean;
  onSelectStep: (idx: number) => void;
  onMarkStepDone: (stepNumber: number) => void;
  onNavigateMenu: (menu: AffiliateVoMenuKey) => void;
  onDismiss: () => void;
  onFinishAll: () => void;
  onReopen: () => void;
}

export function AffiliateOnboardingBanner({
  currentStepIndex,
  completedSteps,
  dismissed,
  onSelectStep,
  onMarkStepDone,
  onNavigateMenu,
  onDismiss,
  onFinishAll,
  onReopen,
}: AffiliateOnboardingBannerProps) {
  const { bi } = useLocalizedCopy();
  const totalSteps = AFFILIATE_ONBOARDING_STEPS.length;
  const safeIdx = Math.max(0, Math.min(totalSteps - 1, currentStepIndex));
  const stepDef = AFFILIATE_ONBOARDING_STEPS[safeIdx];
  const isAllDone = completedSteps.length >= totalSteps;

  if (dismissed || isAllDone) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-[14px] border border-[#E7EBE8] bg-[#FFFFFF] px-4 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <Compass className="h-4 w-4 shrink-0 text-[#174B3D]" aria-hidden="true" />
          <p className="truncate text-xs font-medium text-[#68716B]">
            {isAllDone
              ? bi(
                  'Panduan 5 langkah Virtual Office telah selesai.',
                  '5-step Virtual Office guide completed.'
                )
              : bi(
                  'Butuh panduan cepat memulai Affiliate Reseller?',
                  'Need a quick 5-step Affiliate guide?'
                )}
          </p>
        </div>
        <button
          type="button"
          onClick={onReopen}
          className="shrink-0 text-xs font-semibold text-[#174B3D] hover:underline cursor-pointer"
        >
          {bi('Buka Panduan', 'Open Guide')}
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label={bi('Panduan Onboarding 5 Langkah', '5-Step Onboarding Guide')}
      data-testid="affiliate-onboarding-banner"
      className="rounded-[18px] border border-[#CBE7BA] bg-[#EAF6E5] p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold tracking-wide text-[#174B3D]">
            {bi(
              `PANDUAN PEMULA (${completedSteps.length}/${totalSteps} SELESAI)`,
              `BEGINNER GUIDE (${completedSteps.length}/${totalSteps} DONE)`
            )}
          </p>
          <h2 className="mt-1 font-display text-base sm:text-lg font-bold text-[#171A18]">
            {bi(stepDef.titleId, stepDef.titleEn)}
          </h2>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="inline-flex min-h-[36px] items-center gap-1 rounded-[10px] border border-[#CBE7BA] bg-[#FFFFFF] px-2.5 py-1 text-xs font-semibold text-[#68716B] hover:text-[#171A18] cursor-pointer shrink-0"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{bi('Lewati', 'Skip')}</span>
        </button>
      </div>

      {/* Step Progress Track */}
      <div className="mt-3 grid grid-cols-5 gap-1.5" role="tablist" aria-label={bi('Langkah onboarding', 'Onboarding steps')}>
        {AFFILIATE_ONBOARDING_STEPS.map((st, idx) => {
          const isCurrent = idx === safeIdx;
          const isDone = completedSteps.includes(st.step);
          return (
            <button
              key={st.step}
              type="button"
              role="tab"
              aria-selected={isCurrent}
              onClick={() => onSelectStep(idx)}
              className={`flex h-8 items-center justify-center gap-1 rounded-[9px] text-xs font-semibold transition-colors cursor-pointer ${
                isCurrent
                  ? 'bg-[#174B3D] text-[#FFFFFF]'
                  : isDone
                    ? 'bg-[#8FD85B]/35 text-[#174B3D]'
                    : 'bg-[#FFFFFF] text-[#68716B] border border-[#E7EBE8]'
              }`}
            >
              {isDone ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : null}
              <span className="tabular-nums">{st.step}</span>
            </button>
          );
        })}
      </div>

      <p className="mt-3 text-xs sm:text-sm leading-relaxed text-[#171A18]">
        {bi(stepDef.bodyId, stepDef.bodyEn)}
      </p>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={safeIdx === 0}
            onClick={() => onSelectStep(Math.max(0, safeIdx - 1))}
            className="inline-flex h-10 w-10 items-center justify-center rounded-[11px] border border-[#CBE7BA] bg-[#FFFFFF] text-[#171A18] disabled:opacity-40 cursor-pointer"
            aria-label={bi('Langkah sebelumnya', 'Previous step')}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              onMarkStepDone(stepDef.step);
              if (safeIdx < totalSteps - 1) {
                onSelectStep(safeIdx + 1);
              } else {
                onFinishAll();
              }
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[11px] bg-[#174B3D] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-[#123c31] cursor-pointer"
          >
            <span>
              {safeIdx === totalSteps - 1
                ? bi('Tandai Selesai', 'Mark Complete')
                : bi(stepDef.ctaId, stepDef.ctaEn)}
            </span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {stepDef.targetMenu !== 'overview' ? (
          <button
            type="button"
            onClick={() => {
              onMarkStepDone(stepDef.step);
              onNavigateMenu(stepDef.targetMenu);
            }}
            className="inline-flex min-h-[40px] items-center rounded-[11px] border border-[#174B3D]/25 bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#174B3D] hover:bg-[#F8FAF8] cursor-pointer"
          >
            {bi('Coba Menu Ini →', 'Try This Menu →')}
          </button>
        ) : null}
      </div>
    </section>
  );
}
