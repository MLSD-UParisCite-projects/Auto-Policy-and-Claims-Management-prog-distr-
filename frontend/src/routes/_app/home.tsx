import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, Calculator, CarFront, CirclePlus, FileText } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { useListClaims } from '@/api/generated/endpoints/claims/claims'
import { useGetAll } from '@/api/policy/endpoints/policies/policies'
import { EmptyState, PageHeader, QueryError } from '@/components/query-state'
import { PolicyStatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ClaimCard, ClaimCardSkeleton } from '@/features/claim-card'
import { CrmBadge } from '@/features/policies/bonus-malus'
import { selectPolicyPage, type Policy } from '@/features/policies/policy'
import { useToday } from '@/hooks/use-today'
import { daysBetween, formatDate } from '@/lib/format'
import { allow, useSession } from '@/lib/session'

export const Route = createFileRoute('/_app/home')({
  beforeLoad: allow('customer'),
  component: HomePage,
})

const CLOSED = new Set(['REJECTED', 'PAID'])

function ActivePolicyCard({ policy }: { policy: Policy }) {
  const { t, i18n } = useTranslation()
  const today = useToday()
  const daysLeft = policy.endDate ? daysBetween(today, policy.endDate) : null
  return (
    <article className="flex h-full flex-col rounded-xl border bg-card p-5 shadow-sm sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">{t('home.activePolicy')}</p>
          <h2 className="mt-1 text-xl font-semibold">{policy.vehicleModel ?? policy.policyId}</h2>
          <p className="text-sm text-muted-foreground">
            {[policy.licensePlate, t(`policies.coverage.${policy.coverageType ?? 'none'}`)].filter(Boolean).join(' · ')}
          </p>
        </div>
        <PolicyStatusBadge status={policy.status} />
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <CrmBadge coefficient={policy.bonusMalus} />
        {policy.endDate && daysLeft !== null && (
          <span className="text-sm text-muted-foreground">
            {daysLeft >= 0 && daysLeft <= 30
              ? t('home.renewsSoon', { count: daysLeft })
              : t('home.renewal', { date: formatDate(policy.endDate, i18n.language) })}
          </span>
        )}
      </div>
      <Button asChild variant="link" className="mt-auto self-start px-0 pt-4">
        <Link to="/policies/$policyId" params={{ policyId: policy.policyId }}>
          {t('home.seePolicy')}
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    </article>
  )
}

function DeclareCallToAction() {
  const { t } = useTranslation()
  return (
    <section
      aria-labelledby="declare-title"
      className="flex h-full flex-col justify-between gap-5 rounded-xl bg-primary p-6 text-primary-foreground shadow-sm"
    >
      <div>
        <h2 id="declare-title" className="text-xl font-semibold">
          {t('home.declareTitle')}
        </h2>
        <p className="mt-2 max-w-prose opacity-90">{t('home.declareBody')}</p>
      </div>
      <Button asChild size="lg" variant="secondary" className="self-start">
        <Link to="/claims/new">
          <CirclePlus aria-hidden="true" />
          {t('home.declareCta')}
        </Link>
      </Button>
    </section>
  )
}

function HomePage() {
  const { t } = useTranslation()
  const user = useSession()
  const policies = useGetAll(undefined, selectPolicyPage)
  const claims = useListClaims()
  const active = policies.data?.items.find((policy) => policy.status === 'ACTIVE')
  const open = (claims.data ?? [])
    .filter((claim) => !CLOSED.has(claim.status))
    .sort((a, b) => (b.incidentDate ?? '').localeCompare(a.incidentDate ?? ''))
  return (
    <>
      <PageHeader title={t('home.title', { name: user?.name.split(' ')[0] ?? '' })} intro={t('home.intro')} />
      <div className="mb-10 grid gap-6 lg:grid-cols-2">
        <div>
          {policies.isPending && <Skeleton aria-hidden="true" className="h-full min-h-48 rounded-xl" />}
          {policies.isError && <QueryError error={policies.error} onRetry={() => void policies.refetch()} />}
          {policies.isSuccess && active && <ActivePolicyCard policy={active} />}
          {policies.isSuccess && !active && (
            <EmptyState icon={<CarFront />}>
              {t('home.noActivePolicy')}{' '}
              <Link to="/quote" className="inline-flex items-center gap-1 font-medium text-brand hover:underline">
                <Calculator aria-hidden="true" className="size-4" />
                {t('home.simulate')}
              </Link>
            </EmptyState>
          )}
        </div>
        <DeclareCallToAction />
      </div>
      <section aria-labelledby="open-claims" className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 id="open-claims" className="text-lg font-semibold">
            {t('home.openClaims')}
          </h2>
          <Button asChild variant="link">
            <Link to="/claims">{t('home.seeAll')}</Link>
          </Button>
        </div>
        {claims.isError && <QueryError error={claims.error} onRetry={() => void claims.refetch()} />}
        <div aria-busy={claims.isPending} aria-live="polite" className="grid gap-4">
          {claims.isPending && [0, 1].map((i) => <ClaimCardSkeleton key={i} />)}
          {claims.isSuccess && open.length === 0 && <EmptyState icon={<FileText />}>{t('home.noOpenClaims')}</EmptyState>}
          {open.slice(0, 3).map((claim) => (
            <ClaimCard key={claim.claimId} claim={claim} />
          ))}
        </div>
      </section>
    </>
  )
}
