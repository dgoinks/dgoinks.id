import { createContext, useCallback, useContext } from 'react';
import type { LanguageCode } from '../shared/i18n';

interface LanguageContextValue {
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
}

export const LanguageContext = createContext<LanguageContextValue>({
  language: 'id',
  setLanguage: () => undefined,
});

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}

/**
 * Helper for bilingual UI labels with Bahasa Indonesia as primary default.
 */
export function useLocalizedCopy() {
  const { language, setLanguage } = useLanguage();
  const isId = language === 'id';
  const bi = useCallback(
    (idText: string, enText: string) => (isId ? idText : enText),
    [isId]
  );
  return { language, setLanguage, isId, bi };
}
