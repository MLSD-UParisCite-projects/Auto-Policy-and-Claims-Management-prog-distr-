import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowLeft, FileQuestion } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { useGetClaim } from '@/api/generated/endpoints/claims/claims'
import type { ClaimResponse } from '@/api/generated/model'
import { ApiError } from '@/api/http'
import { EmptyState, QueryError } from '@/components/query-state'
import { ClaimStatusBadge } from '@/components/status-badge'
import { Skeleton } from '@/components/ui/skeleton'
import { ClaimTimeline } from '@/features/claims/claim-timeline'
import { ProvideInfoForm } from '@/features/claims/provide-info-form'
import { formatDate, formatMoney } from '@/lib/format'
import { allow, useSession } from '@/lib/session'

export const Route = createFileRoute('/_app/claims/$claimId')({
  beforeLoad: allow('customer', 'adjuster', 'admin'),
  component: ClaimDetailPage,
})

function snapshotRange(claim: ClaimResponse): { min: number; max: number } | null {
  const snapshot = claim.assessment as Record<string, unknown> | undefined
  const min = Number(snapshot?.costMin)
  const max = Number(snapshot?.costMax)
  return Number.isFinite(min) && Number.isFinite(max) && max > 0 ? { min, max } : null
}

function ClaimDetailPage() {
  const { t, i18n } = useTranslation()
  const { claimId } = Route.useParams()
  const user = useSession()
  const claim = useGetClaim(claimId)
  const customer = user?.role === 'customer'
  const money = (value: number) => formatMoney(value, i18n.language)

  const back = (
    <Link to="/claims" className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft aria-hidden="true" className="size-4" />
      {customer ? t('claim.back') : t('claim.backStaff')}
    </Link>
  )

  if (claim.isPending) {
    return (
      <>
        {back}
        <div aria-busy="true" className="space-y-6">
          <Skeleton className="h-10 w-64" />
          <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <Skeleton className="h-80 rounded-xl" />
            <Skeleton className="h-64 rounded-xl" />
          </div>
        </div>
      </>
    )
  }
  if (claim.isError) {
    return (
      <>
        {back}
        {claim.error instanceof ApiError && claim.error.status === 404 ? (
          <EmptyState icon={<FileQuestion />}>{t('claim.notFound')}</EmptyState>
        ) : (
          <QueryError error={claim.error} onRetry={() => void claim.refetch()} />
        )}
      </>
    )
  }

  const data = claim.data
  const range = snapshotRange(data)
  return (
    <>
      {back}
      <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{data.claimId}</h1>
          <p className="mt-1.5 text-muted-foreground" aria-live="polite">
            {t(`claims.next.${data.status}`)}
          </p>
        </div>
        <div aria-live="polite">
          <ClaimStatusBadge status={data.status} className="text-base" />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
        <div className="space-y-6">
          {customer && data.status === 'INFO_REQUESTED' && <ProvideInfoForm claim={data} />}
          <section aria-labelledby="timeline-title" className="rounded-xl border bg-card p-5 shadow-sm sm:p-6">
            <h2 id="timeline-title" className="mb-5 font-semibold">
              {t('claim.timelineTitle')}
            </h2>
            <ClaimTimeline claim={data} user={user} />
          </section>
        </div>

        <div className="space-y-6">
          <section aria-label={data.claimId} className="rounded-xl border bg-card p-5 shadow-sm sm:p-6">
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-muted-foreground">{t('claim.incident')}</dt>
                <dd>{formatDate(data.incidentDate, i18n.language)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t('claim.declared')}</dt>
                <dd>{formatDate(data.declarationDate, i18n.language)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t('claim.claimed')}</dt>
                <dd className="font-medium tabular-nums">{money(data.claimedAmount)}</dd>
              </div>
              {data.approvedAmount > 0 && (
                <div>
                  <dt className="text-muted-foreground">{t('claim.approved')}</dt>
                  <dd className="font-medium text-[var(--status-approved)] tabular-nums">{money(data.approvedAmount)}</dd>
                </div>
              )}
              <div>
                <dt className="text-muted-foreground">{t('claim.policy')}</dt>
                <dd>
                  {customer || user?.role === 'admin' ? (
                    <Link to="/policies/$policyId" params={{ policyId: data.policyId }} className="text-brand hover:underline">
                      {data.policyId}
                    </Link>
                  ) : (
                    data.policyId
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t('claim.atFault')}</dt>
                <dd>{data.atFault ? t('claim.atFaultYes') : t('claim.atFaultNo')}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-muted-foreground">{t('claim.description')}</dt>
                <dd className="whitespace-pre-line">{data.description}</dd>
              </div>
            </dl>
          </section>
          {range && (
            <section aria-labelledby="estimate-title" className="rounded-xl border bg-card p-5 shadow-sm">
              <h2 id="estimate-title" className="text-sm text-muted-foreground">
                {t('claim.estimateTitle')}
              </h2>
              <p className="mt-1 text-lg font-semibold tabular-nums">{t('claim.estimate', { min: money(range.min), max: money(range.max) })}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t('fnol.aiDisclaimer')}</p>
            </section>
          )}
        </div>
      </div>
    </>
  )
}
