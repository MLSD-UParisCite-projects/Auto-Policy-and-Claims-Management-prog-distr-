import { useTranslation } from 'react-i18next'

import type { QuoteResponse } from '@/api/policy/model'
import { Skeleton } from '@/components/ui/skeleton'
import { formatMoney, formatPercent } from '@/lib/format'

type FactorCode = 'vehicle_value' | 'vehicle_age' | 'driver_age' | 'bonus_malus'

export function PremiumBreakdown({ quote, totalLabel }: { quote: QuoteResponse; totalLabel?: string }) {
  const { t, i18n } = useTranslation()
  const largest = Math.max(1, ...quote.breakdown.map((factor) => Math.abs(factor.impact)))
  return (
    <div>
      <dl className="divide-y">
        <div className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-muted-foreground">{t('policy.base')}</dt>
          <dd className="font-medium tabular-nums">{formatMoney(quote.base, i18n.language)}</dd>
        </div>
        {quote.breakdown.map((factor) => {
          const raises = factor.impact > 0
          const tone = raises ? 'var(--status-info)' : factor.impact < 0 ? 'var(--status-approved)' : 'var(--text-muted)'
          const label = t(`policy.factors.${factor.code as FactorCode}`, { defaultValue: factor.label })
          return (
            <div key={factor.code} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 py-2.5">
              <dt>
                {label}
                <span className="ml-2 text-sm tabular-nums" style={{ color: tone }}>
                  {formatPercent(factor.value - 1, i18n.language, true)}
                </span>
              </dt>
              <dd className="text-right font-medium tabular-nums" style={{ color: tone }}>
                {factor.impact > 0 ? '+' : ''}
                {formatMoney(factor.impact, i18n.language)}
              </dd>
              <div aria-hidden="true" className="col-span-2 h-1.5 rounded-full bg-muted">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${(Math.abs(factor.impact) / largest) * 100}%`, backgroundColor: tone }}
                />
              </div>
            </div>
          )
        })}
        <div className="flex items-baseline justify-between gap-4 pt-3">
          <dt className="font-semibold">{totalLabel ?? t('policy.total')}</dt>
          <dd className="text-lg font-semibold tabular-nums">{formatMoney(quote.premium, i18n.language)}</dd>
        </div>
      </dl>
    </div>
  )
}

export function PremiumBreakdownSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-4">
      {[0, 1, 2, 3, 4].map((row) => (
        <Skeleton key={row} className="h-8 w-full" />
      ))}
    </div>
  )
}
