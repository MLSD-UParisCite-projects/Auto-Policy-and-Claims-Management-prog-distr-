import { useTranslation } from 'react-i18next'

import { useToday } from '@/hooks/use-today'
import { daysBetween, formatDate } from '@/lib/format'

export function ValidityBar({ start, end, today }: { start: string; end: string; today?: Date }) {
  const { t, i18n } = useTranslation()
  const now = useToday()
  const reference = today ?? now
  const total = Math.max(1, daysBetween(start, end))
  const elapsed = daysBetween(start, reference)
  const ratio = Math.min(1, Math.max(0, elapsed / total))
  const left = daysBetween(reference, end)
  const status =
    elapsed < 0
      ? t('policy.notStarted', { date: formatDate(start, i18n.language) })
      : left < 0
        ? t('policy.ended', { date: formatDate(end, i18n.language) })
        : t('policy.daysLeft', { count: left })
  return (
    <div>
      <div
        role="progressbar"
        aria-label={t('policy.validityTitle')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(ratio * 100)}
        aria-valuetext={status}
        className="relative mt-8 h-2 rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${ratio * 100}%` }} />
        {elapsed >= 0 && left >= 0 && (
          <div
            className={`absolute -top-7 flex flex-col ${ratio > 0.85 ? '-translate-x-full items-end' : ratio < 0.15 ? 'items-start' : '-translate-x-1/2 items-center'}`}
            style={{ left: `${ratio * 100}%` }}
          >
            <span className="text-xs font-medium whitespace-nowrap">{t('policy.today')}</span>
            <span aria-hidden="true" className="mt-0.5 block h-3 w-0.5 rounded bg-foreground" />
          </div>
        )}
      </div>
      <div className="mt-2 flex justify-between text-sm text-muted-foreground">
        <span>{formatDate(start, i18n.language)}</span>
        <span>{formatDate(end, i18n.language)}</span>
      </div>
      <p className="mt-2 text-sm font-medium">{status}</p>
    </div>
  )
}
