import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, FileQuestion } from 'lucide-react'
import { lazy, Suspense, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { useGetPolicyById, useGetPolicyHistory } from '@/api/policy/endpoints/policies/policies'
import { ApiError } from '@/api/http'
import { EmptyState, QueryError } from '@/components/query-state'
import { PolicyStatusBadge } from '@/components/status-badge'
import { Skeleton } from '@/components/ui/skeleton'
import { BonusMalusGauge } from '@/features/policies/bonus-malus'
import { HistoryList } from '@/features/policies/history-list'
import { selectPolicy, type Policy } from '@/features/policies/policy'
import { PremiumBreakdown, PremiumBreakdownSkeleton } from '@/features/policies/premium-breakdown'
import { explainPremium, quoteRequestFor, useQuote } from '@/features/policies/use-quote'
import { ValidityBar } from '@/features/policies/validity-bar'
import { formatMoney } from '@/lib/format'
import { allow, useSession } from '@/lib/session'

const PolicyEditDialog = lazy(() => import('@/features/policies/policy-edit-dialog').then((module) => ({ default: module.PolicyEditDialog })))

export const Route = createFileRoute('/_app/policies/$policyId')({
  beforeLoad: allow('customer', 'admin'),
  component: PolicyDetailPage,
})

function Section({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  const id = `section-${title.replace(/\W+/g, '-').toLowerCase()}`
  return (
    <section aria-labelledby={id} className={`rounded-xl border bg-card p-5 shadow-sm sm:p-6 ${className ?? ''}`}>
      <h2 id={id} className="mb-4 font-semibold">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Breakdown({ policy }: { policy: Policy }) {
  const { t } = useTranslation()
  const request = quoteRequestFor(policy)
  const quote = useQuote(request)
  if (!request) return <p className="text-sm text-muted-foreground">{t('policy.breakdownMissing')}</p>
  return (
    <>
      <p className="mb-3 text-sm text-muted-foreground">{t('policy.breakdownIntro')}</p>
      {quote.isPending && <PremiumBreakdownSkeleton />}
      {quote.isError && <QueryError error={quote.error} onRetry={() => void quote.refetch()} />}
      {quote.data && <PremiumBreakdown quote={explainPremium(quote.data, policy.premiumAmount)} totalLabel={t('policy.premium')} />}
    </>
  )
}

function History({ policyId }: { policyId: string }) {
  const history = useGetPolicyHistory(policyId)
  if (history.isPending) return <Skeleton aria-hidden="true" className="h-12 w-full" />
  if (history.isError) return <QueryError error={history.error} onRetry={() => void history.refetch()} />
  return <HistoryList entries={history.data} />
}

function DetailSkeleton() {
  return (
    <div aria-busy="true" className="space-y-6">
      <Skeleton className="h-10 w-72" />
      <div className="grid gap-6 lg:grid-cols-2">
        {[0, 1, 2, 3].map((key) => (
          <Skeleton key={key} className="h-56 rounded-xl" />
        ))}
      </div>
    </div>
  )
}

function PolicyDetailPage() {
  const { t, i18n } = useTranslation()
  const { policyId } = Route.useParams()
  const user = useSession()
  const policy = useGetPolicyById(policyId, selectPolicy)

  const back = (
    <Link
      to="/policies"
      className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      {t('policy.back')}
    </Link>
  )

  if (policy.isPending) return <>{back}<DetailSkeleton /></>
  if (policy.isError) {
    if (policy.error instanceof ApiError && policy.error.status === 404) {
      return (
        <>
          {back}
          <EmptyState icon={<FileQuestion />}>{t('policy.notFound')}</EmptyState>
        </>
      )
    }
    return (
      <>
        {back}
        <QueryError error={policy.error} onRetry={() => void policy.refetch()} />
      </>
    )
  }

  const data = policy.data
  return (
    <>
      {back}
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{data.vehicleModel ?? data.policyId}</h1>
          <p className="mt-1.5 text-muted-foreground">
            {[data.licensePlate, data.policyId, data.clientName].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <PolicyStatusBadge status={data.status} />
          {user?.role === 'admin' && (
            <Suspense fallback={null}>
              <PolicyEditDialog policy={data} />
            </Suspense>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title={t('policy.coverageTitle')}>
          <dl className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <dt className="text-sm text-muted-foreground">{t('policies.columns.coverage')}</dt>
              <dd className="text-lg font-semibold">{t(`policies.coverage.${data.coverageType ?? 'none'}`)}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">{t('policy.limit')}</dt>
              <dd className="font-medium tabular-nums">{formatMoney(data.coverageLimit, i18n.language)}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">{t('policy.deductible')}</dt>
              <dd className="font-medium tabular-nums">{formatMoney(data.deductible, i18n.language)}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">{t('policy.premium')}</dt>
              <dd className="font-medium tabular-nums">{formatMoney(data.premiumAmount, i18n.language)}</dd>
            </div>
            {data.vehicleYear && (
              <div>
                <dt className="text-sm text-muted-foreground">{t('policy.vehicleYear')}</dt>
                <dd className="font-medium tabular-nums">{data.vehicleYear}</dd>
              </div>
            )}
          </dl>
          {data.startDate && data.endDate && (
            <div className="mt-6 border-t pt-5">
              <h3 className="text-sm font-medium">{t('policy.validityTitle')}</h3>
              <ValidityBar start={data.startDate} end={data.endDate} />
            </div>
          )}
        </Section>

        <Section title={t('policy.gaugeTitle')}>
          <BonusMalusGauge coefficient={data.bonusMalus} />
          <div className="mt-6 border-t pt-5">
            <h3 className="mb-3 text-sm font-medium">{t('policy.historyTitle')}</h3>
            <History policyId={data.policyId} />
          </div>
        </Section>

        <Section title={t('policy.breakdownTitle')} className="lg:col-span-2">
          <Breakdown policy={data} />
        </Section>
      </div>
    </>
  )
}
