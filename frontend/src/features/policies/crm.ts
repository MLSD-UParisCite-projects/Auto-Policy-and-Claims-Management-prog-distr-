import { useTranslation } from 'react-i18next'

import { formatPercent } from '@/lib/format'

export const CRM_MIN = 0.5
export const CRM_MAX = 3.5

export function useCrmLabel() {
  const { t, i18n } = useTranslation()
  return (coefficient: number) => {
    const delta = Math.round((coefficient - 1) * 100) / 100
    if (delta < 0) return t('policy.bonus', { percent: formatPercent(-delta, i18n.language) })
    if (delta > 0) return t('policy.malus', { percent: formatPercent(delta, i18n.language) })
    return t('policy.neutral')
  }
}

export function crmTone(coefficient: number): string {
  if (coefficient < 1) return 'var(--status-approved)'
  if (coefficient <= 1.25) return 'var(--status-info)'
  return 'var(--status-rejected)'
}

