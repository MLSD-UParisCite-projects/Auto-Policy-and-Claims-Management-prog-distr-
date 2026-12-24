import { useTranslation } from 'react-i18next'

import type { PolicyHistoryEntry } from '@/api/policy/model'
import { formatCoefficient, formatPercent, formatShortDate } from '@/lib/format'

export function HistoryList({ entries }: { entries: PolicyHistoryEntry[] }) {
  const { t, i18n } = useTranslation()
  if (entries.length === 0) return <p className="text-sm text-muted-foreground">{t('policy.noHistory')}</p>
  return (
    <ol className="space-y-3">
      {entries.map((entry) => {
        const before = Number(entry.oldValue)
        const after = Number(entry.newValue)
        const change = before > 0 ? after / before - 1 : 0
        const up = change > 0
        const text = t(up ? 'policy.historyUp' : 'policy.historyDown', {
          percent: formatPercent(Math.abs(change), i18n.language),
          date: formatShortDate(entry.changedAt, i18n.language),
        })
        return (
          <li key={`${entry.changedAt}-${entry.field}`} className="text-sm">
            <span className="font-medium" style={{ color: up ? 'var(--status-rejected)' : 'var(--status-approved)' }}>
              {text}
            </span>
            {entry.claimId && <span className="text-muted-foreground"> {t('policy.afterClaim', { claimId: entry.claimId })}</span>}
            <span className="block text-muted-foreground tabular-nums">
              {Number.isFinite(before) ? formatCoefficient(before, i18n.language) : entry.oldValue} →{' '}
              {Number.isFinite(after) ? formatCoefficient(after, i18n.language) : entry.newValue}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
