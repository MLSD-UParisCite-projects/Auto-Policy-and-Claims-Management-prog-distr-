import { Check, Languages, Monitor, Moon, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { LANGUAGES, switchLanguage, type Language } from '@/i18n'
import { useTheme, type ThemeChoice } from '@/lib/theme'

const THEME_ICONS = { system: Monitor, light: Sun, dark: Moon } as const

export function ThemeMenu() {
  const { t } = useTranslation()
  const { choice, resolved, setChoice } = useTheme()
  const Current = resolved === 'dark' ? Moon : Sun
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`${t('theme.label')} : ${t(`theme.${choice}`)}`}>
          <Current aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{t('theme.label')}</DropdownMenuLabel>
        {(Object.keys(THEME_ICONS) as ThemeChoice[]).map((option) => {
          const Icon = THEME_ICONS[option]
          return (
            <DropdownMenuItem key={option} onSelect={() => setChoice(option)} aria-checked={choice === option} role="menuitemradio">
              <Icon aria-hidden="true" />
              {t(`theme.${option}`)}
              {choice === option && <Check aria-hidden="true" className="ml-auto" />}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function LanguageMenu() {
  const { t, i18n } = useTranslation()
  const current: Language = i18n.resolvedLanguage === 'en' ? 'en' : 'fr'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm">
          <Languages aria-hidden="true" />
          <span className="uppercase">{current}</span>
          <span className="sr-only">
            {' '}
            – {t('language.label')} : {t(`language.${current}`)}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{t('language.label')}</DropdownMenuLabel>
        {LANGUAGES.map((language) => (
          <DropdownMenuItem
            key={language}
            lang={language}
            onSelect={() => void switchLanguage(language)}
            aria-checked={current === language}
            role="menuitemradio"
          >
            {t(`language.${language}`)}
            {current === language && <Check aria-hidden="true" className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export default function Preferences() {
  return (
    <>
      <LanguageMenu />
      <ThemeMenu />
    </>
  )
}
