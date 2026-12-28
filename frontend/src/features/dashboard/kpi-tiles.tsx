import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { DashboardKpisResponse } from '@/api/generated/model'
import { formatCoefficient, formatPercent } from '@/lib/format'
import { cn } from '@/lib/utils'

import { formatHours } from './format'
import type { ClaimFigures } from './stats'

const FINAL = ['APPROVED', 'REJECTED', 'PAID']


interface Delta {
  value: number
  text: string
  upIsGood: boolean
}

function DeltaLine({ delta }: { delta: Delta | null }) {
  const { t } = useTranslation()
  if (!delta) return <p className="mt-1 text-sm text-muted-foreground">{t('dashboard.kpi.noTrend')}</p>
  const flat = Math.abs(delta.value) < 1e-9
  const good = flat ? null : delta.value > 0 === delta.upIsGood
  const Icon = flat ? Minus : delta.value > 0 ? ArrowUpRight : ArrowDownRight
  return (
    <p
      className={cn(
        'mt-1 inline-flex items-center gap-1 text-sm',
        good === null && 'text-muted-foreground',
        good === true && 'text-[var(--delta-good)]',
        good === false && 'text-[var(--delta-bad)]',
      )}
    >
      <Icon aria-hidden="true" className="size-4" />
      <span>{flat ? t('dashboard.kpi.flat') : t('dashboard.kpi.delta', { value: delta.text })}</span>
    </p>
  )
}

export function KpiTiles({ kpis, trend }: { kpis: DashboardKpisResponse; trend: { now: ClaimFigures; before: ClaimFigures } | null }) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const premiums = kpis.policies.premiumsTotal
  const open = Object.entries(kpis.claims.countByStatus ?? {})
    .filter(([status]) => !FINAL.includes(status))
    .reduce((sum, [, count]) => sum + Number(count), 0)
  const points = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${new Intl.NumberFormat(language.startsWith('en') ? 'en-GB' : 'fr-FR', { maximumFractionDigits: 1 }).format(Math.abs(value * 100))} pts`
  const signed = (value: number, text: string) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${text}`

  const deltas = trend && {
    open: { value: trend.now.open - trend.before.open, text: signed(trend.now.open - trend.before.open, String(Math.abs(trend.now.open - trend.before.open))), upIsGood: false },
    stp: { value: trend.now.stpRate - trend.before.stpRate, text: points(trend.now.stpRate - trend.before.stpRate), upIsGood: true },
    cycle: {
      value: trend.now.avgCycleHours - trend.before.avgCycleHours,
      text: signed(trend.now.avgCycleHours - trend.before.avgCycleHours, formatHours(Math.abs(trend.now.avgCycleHours - trend.before.avgCycleHours), language)),
      upIsGood: false,
    },
    loss: premiums > 0 ? { value: (trend.now.approvedTotal - trend.before.approvedTotal) / premiums, text: points((trend.now.approvedTotal - trend.before.approvedTotal) / premiums), upIsGood: false } : null,
  }

  const tiles = [
    { key: 'stp', value: formatPercent(kpis.claims.stpRate, language), delta: deltas?.stp ?? null },
    { key: 'cycle', value: kpis.claims.avgCycleHours > 0 ? formatHours(kpis.claims.avgCycleHours, language) : '—', delta: deltas?.cycle ?? null },
    { key: 'loss', value: formatPercent(kpis.lossRatio, language), delta: deltas?.loss ?? null },
    { key: 'crm', value: formatCoefficient(kpis.policies.avgBonusMalus, language), delta: null },
  ] as const

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[1.4fr_repeat(4,1fr)]">
      <section aria-labelledby="kpi-open" className="rounded-xl border bg-card p-5 shadow-sm md:col-span-2 xl:col-span-1">
        <h2 id="kpi-open" className="text-sm text-muted-foreground">
          {t('dashboard.kpi.open')}
        </h2>
        <p className="mt-1 text-5xl font-semibold tracking-tight">{open}</p>
        <DeltaLine delta={deltas?.open ?? null} />
        <p className="mt-2 text-xs text-muted-foreground">{t('dashboard.kpi.openHint', { total: kpis.claims.total })}</p>
      </section>
      {tiles.map((tile) => (
        <section key={tile.key} aria-labelledby={`kpi-${tile.key}`} className="rounded-xl border bg-card p-5 shadow-sm">
          <h2 id={`kpi-${tile.key}`} className="text-sm text-muted-foreground">
            {t(`dashboard.kpi.${tile.key}`)}
          </h2>
          <p className="mt-1 text-2xl font-semibold tracking-tight">{tile.value}</p>
          <DeltaLine delta={tile.delta} />
          <p className="mt-2 text-xs text-muted-foreground">{t(`dashboard.kpi.${tile.key}Hint`)}</p>
        </section>
      ))}
    </div>
  )
}
