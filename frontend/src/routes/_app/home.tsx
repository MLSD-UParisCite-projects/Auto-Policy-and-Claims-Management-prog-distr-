import { createFileRoute, Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { useListClaims } from '@/api/generated/endpoints/claims/claims'
import { useListPolicies } from '@/api/generated/endpoints/policies/policies'
import { PageHeader, QueryError } from '@/components/query-state'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ClaimCard, ClaimCardSkeleton } from '@/features/claim-card'
import { allow, useSession } from '@/lib/session'

export const Route = createFileRoute('/_app/home')({
  beforeLoad: allow('customer'),
  component: HomePage,
})

const CLOSED = new Set(['REJECTED', 'PAID'])

function Figure({ label, value }: { label: string; value: number | undefined }) {
  return (
    <div className="rounded-xl border bg-card p-5 shadow-sm">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-3xl font-semibold tabular-nums">
        {value === undefined ? <Skeleton className="h-9 w-12" /> : value}
      </dd>
    </div>
  )
}

function HomePage() {
  const { t } = useTranslation()
  const user = useSession()
  const policies = useListPolicies()
  const claims = useListClaims()
  const recent = [...(claims.data ?? [])]
    .sort((a, b) => (b.incidentDate ?? '').localeCompare(a.incidentDate ?? ''))
    .slice(0, 3)
  return (
    <>
      <PageHeader title={t('home.title', { name: user?.name.split(' ')[0] ?? '' })} intro={t('home.intro')} />
      <dl className="mb-10 grid gap-4 sm:grid-cols-2">
        <Figure
          label={t('home.activePolicies')}
          value={policies.data?.items.filter((policy) => policy.status === 'ACTIVE').length}
        />
        <Figure label={t('home.openClaims')} value={claims.data?.filter((claim) => !CLOSED.has(claim.status)).length} />
      </dl>
      <section aria-labelledby="recent-claims" className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 id="recent-claims" className="text-lg font-semibold">
            {t('home.recentClaims')}
          </h2>
          <Button asChild variant="link">
            <Link to="/claims">{t('home.seeAll')}</Link>
          </Button>
        </div>
        {(policies.isError || claims.isError) && (
          <QueryError
            error={policies.error ?? claims.error}
            onRetry={() => {
              void policies.refetch()
              void claims.refetch()
            }}
          />
        )}
        <div aria-busy={claims.isPending} aria-live="polite" className="grid gap-4">
          {claims.isPending && [0, 1].map((i) => <ClaimCardSkeleton key={i} />)}
          {recent.map((claim) => (
            <ClaimCard key={claim.claimId} claim={claim} />
          ))}
        </div>
      </section>
    </>
  )
}
