import { createFileRoute } from '@tanstack/react-router'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { CoverageType, QuoteRequest } from '@/api/policy/model'
import { PageHeader, QueryError } from '@/components/query-state'
import { Skeleton } from '@/components/ui/skeleton'
import { Slider } from '@/components/ui/slider'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { CRM_MAX, CRM_MIN, useCrmLabel } from '@/features/policies/crm'
import { PremiumBreakdown, PremiumBreakdownSkeleton } from '@/features/policies/premium-breakdown'
import { useQuote } from '@/features/policies/use-quote'
import { useCountUp } from '@/hooks/use-count-up'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { formatCoefficient, formatMoney } from '@/lib/format'
import { allow } from '@/lib/session'

export const Route = createFileRoute('/_app/quote')({
  beforeLoad: allow('customer', 'admin'),
  component: QuotePage,
})

const THIS_YEAR = new Date().getFullYear()

interface RangeProps {
  label: string
  value: number
  min: number
  max: number
  step: number
  display: string
  minLabel: string
  maxLabel: string
  hint?: string
  onChange: (value: number) => void
}

function Range({ label, value, min, max, step, display, minLabel, maxLabel, hint, onChange }: RangeProps) {
  const id = useId()
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <span id={id} className="text-sm font-medium">
          {label}
        </span>
        <span className="font-semibold whitespace-nowrap tabular-nums">{display}</span>
      </div>
      {hint && <p className="-mt-2 text-sm text-muted-foreground">{hint}</p>}
      <Slider
        aria-labelledby={id}
        thumbLabel={label}
        valueText={hint ? `${display}, ${hint}` : display}
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={([next]) => onChange(next)}
      />
      <div aria-hidden="true" className="flex justify-between text-xs text-muted-foreground tabular-nums">
        <span>{minLabel}</span>
        <span>{maxLabel}</span>
      </div>
    </div>
  )
}

function QuotePage() {
  const { t, i18n } = useTranslation()
  const crmLabel = useCrmLabel()
  const coverageId = useId()
  const [request, setRequest] = useState<Required<QuoteRequest>>({
    coverageType: 'TOUS_RISQUES',
    vehicleValue: 18000,
    vehicleYear: 2021,
    driverAge: 34,
    bonusMalus: 1,
  })
  const set = <K extends keyof QuoteRequest>(key: K, value: Required<QuoteRequest>[K]) =>
    setRequest((current) => ({ ...current, [key]: value }))

  const debounced = useDebouncedValue(request, 300)
  const quote = useQuote(debounced)
  const premium = useCountUp(quote.data?.premium)
  const money = (value: number) => formatMoney(value, i18n.language)
  const updating = quote.isFetching || debounced !== request

  return (
    <>
      <PageHeader title={t('quote.title')} intro={t('quote.intro')} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-start">
        <section
          aria-label={t('quote.priceLabel')}
          className="sticky top-14 z-20 -mx-4 border-b bg-background/95 px-4 py-4 backdrop-blur sm:-mx-6 sm:px-6 lg:top-20 lg:order-last lg:mx-0 lg:rounded-xl lg:border lg:bg-card lg:p-6 lg:shadow-sm"
        >
          <p className="text-sm text-muted-foreground">{t('quote.priceLabel')}</p>
          {premium === undefined ? (
            quote.isError ? null : <Skeleton className="mt-2 h-10 w-40" />
          ) : (
            <p aria-hidden="true" className={`mt-1 text-4xl font-semibold tracking-tight tabular-nums ${updating ? 'opacity-70' : ''}`}>
              {money(premium)}
            </p>
          )}
          {quote.data && (
            <p className="mt-1 text-sm text-muted-foreground">{t('quote.perMonth', { amount: money(quote.data.premium / 12) })}</p>
          )}
          <p className="sr-only" aria-live="polite">
            {updating ? t('quote.updating') : quote.data ? `${t('quote.priceLabel')} : ${money(quote.data.premium)}` : ''}
          </p>
          {quote.isError && <QueryError error={quote.error} onRetry={() => void quote.refetch()} />}
          <div className="mt-5 hidden border-t pt-4 lg:block">
            <h2 className="mb-3 font-semibold">{t('policy.breakdownTitle')}</h2>
            {quote.data ? <PremiumBreakdown quote={quote.data} /> : !quote.isError && <PremiumBreakdownSkeleton />}
          </div>
          <p className="mt-4 hidden text-xs text-muted-foreground lg:block">{t('quote.estimate')}</p>
        </section>

        <section className="space-y-8 rounded-xl border bg-card p-5 shadow-sm sm:p-6">
          <div className="space-y-3">
            <span id={coverageId} className="text-sm font-medium">
              {t('quote.coverage')}
            </span>
            <ToggleGroup
              type="single"
              variant="outline"
              aria-labelledby={coverageId}
              value={request.coverageType}
              onValueChange={(value) => value && set('coverageType', value as CoverageType)}
              className="grid w-full grid-cols-2"
            >
              <ToggleGroupItem value="TIERS">{t('policies.coverage.TIERS')}</ToggleGroupItem>
              <ToggleGroupItem value="TOUS_RISQUES">{t('policies.coverage.TOUS_RISQUES')}</ToggleGroupItem>
            </ToggleGroup>
          </div>
          <Range
            label={t('quote.vehicleValue')}
            value={request.vehicleValue}
            min={1000}
            max={80000}
            step={500}
            display={money(request.vehicleValue)}
            minLabel={money(1000)}
            maxLabel={money(80000)}
            onChange={(value) => set('vehicleValue', value)}
          />
          <Range
            label={t('quote.vehicleYear')}
            value={request.vehicleYear}
            min={THIS_YEAR - 25}
            max={THIS_YEAR + 1}
            step={1}
            display={String(request.vehicleYear)}
            minLabel={String(THIS_YEAR - 25)}
            maxLabel={String(THIS_YEAR + 1)}
            onChange={(value) => set('vehicleYear', value)}
          />
          <Range
            label={t('quote.driverAge')}
            value={request.driverAge}
            min={18}
            max={90}
            step={1}
            display={t('quote.years', { count: request.driverAge })}
            minLabel={t('quote.years', { count: 18 })}
            maxLabel={t('quote.years', { count: 90 })}
            onChange={(value) => set('driverAge', value)}
          />
          <Range
            label={t('quote.bonusMalus')}
            value={request.bonusMalus}
            min={CRM_MIN}
            max={CRM_MAX}
            step={0.01}
            display={formatCoefficient(request.bonusMalus, i18n.language)}
            hint={crmLabel(request.bonusMalus)}
            minLabel={formatCoefficient(CRM_MIN, i18n.language)}
            maxLabel={formatCoefficient(CRM_MAX, i18n.language)}
            onChange={(value) => set('bonusMalus', Math.round(value * 100) / 100)}
          />
        </section>

        <section className="rounded-xl border bg-card p-5 shadow-sm sm:p-6 lg:hidden">
          <h2 className="mb-3 font-semibold">{t('policy.breakdownTitle')}</h2>
          {quote.data ? <PremiumBreakdown quote={quote.data} /> : !quote.isError && <PremiumBreakdownSkeleton />}
          <p className="mt-4 text-xs text-muted-foreground">{t('quote.estimate')}</p>
        </section>
      </div>
    </>
  )
}
