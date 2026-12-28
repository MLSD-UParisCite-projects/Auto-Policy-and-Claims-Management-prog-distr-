import i18n from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'

import { fr, type Messages } from './fr'

export const LANGUAGES = ['fr', 'en'] as const
export type Language = (typeof LANGUAGES)[number]

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation'
    resources: { translation: Messages }
  }
}

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: { fr: { translation: fr } },
    partialBundledLanguages: true,
    fallbackLng: 'fr',
    supportedLngs: [...LANGUAGES],
    nonExplicitSupportedLngs: true,
    interpolation: { escapeValue: false },
    detection: { order: ['localStorage'], caches: ['localStorage'], lookupLocalStorage: 'lang' },
  })

export async function loadLanguage(language: string) {
  if (!language.startsWith('en') || i18n.hasResourceBundle('en', 'translation')) return
  const { en } = await import('./en')
  i18n.addResourceBundle('en', 'translation', en)
}

export async function switchLanguage(language: Language) {
  await loadLanguage(language)
  await i18n.changeLanguage(language)
}

i18n.on('languageChanged', (lng) => {
  document.documentElement.lang = lng.startsWith('en') ? 'en' : 'fr'
})

if (i18n.language?.startsWith('en')) void switchLanguage('en')

export default i18n
