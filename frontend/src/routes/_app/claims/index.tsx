import { createFileRoute, Link } from '@tanstack/react-router'
import { FileText } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { useListClaims } from '@/api/generated/endpoints/claims/claims'
import { ClaimStatus, type ClaimResponse } from '@/api/generated/model'
import { EmptyState, PageHeader, QueryError } from '@/components/query-state'
import { ClaimStatusBadge } from '@/components/status-badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ClaimCard, ClaimCardSkeleton } from '@/features/claim-card'
import { formatDate, formatMoney } from '@/lib/format'
import { allow, useSession } from '@/lib/session'
import { cn } from '@/lib/utils'

const STATUSES = Object.values(ClaimStatus)

export const Route = createFileRoute('/_app/claims/')({
  validateSearch: (search: Record<string, unknown>): { status?: ClaimStatus } => ({
    status: STATUSES.includes(search.status as ClaimStatus) ? (search.status as ClaimStatus) : undefined,
  }),
  beforeLoad: allow('customer', 'admin'),
  component: ClaimsPage,
})

const COLUMNS = ['claim', 'policy', 'incident', 'amount', 'status'] as const

function ClaimsTable({ claims }: { claims: ClaimResponse[] }) {
  const { t, i18n } = useTranslation()
  return (
    <div className="hidden rounded-xl border bg-card shadow-sm md:block [&_td]:px-4 [&_th]:px-4">
      <Table>
        <TableHeader>
          <TableRow>
            {COLUMNS.map((column) => (
              <TableHead key={column} className={column === 'amount' ? 'text-right' : undefined}>
                {t(`claims.columns.${column}`)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {claims.map((claim) => (
            <TableRow key={claim.claimId}>
              <TableCell className="font-medium">
                <Link to="/claims/$claimId" params={{ claimId: claim.claimId }} className="text-brand hover:underline">
                  {claim.claimId}
                </Link>
                <span className="block max-w-80 truncate text-sm font-normal text-muted-foreground">{claim.description}</span>
              </TableCell>
              <TableCell>{claim.policyId}</TableCell>
              <TableCell className="whitespace-nowrap">{formatDate(claim.incidentDate, i18n.language)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatMoney(claim.claimedAmount, i18n.language)}</TableCell>
              <TableCell>
                <ClaimStatusBadge status={claim.status} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function ClaimsPage() {
  const { t } = useTranslation()
  const user = useSession()
  const { status } = Route.useSearch()
  const claims = useListClaims()
  const all = [...(claims.data ?? [])].sort((a, b) => (b.declarationDate ?? '').localeCompare(a.declarationDate ?? ''))
  const counts = new Map(STATUSES.map((value) => [value, all.filter((claim) => claim.status === value).length]))
  const shown = status ? all.filter((claim) => claim.status === status) : all
  const chip = cn(
    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-accent',
    'aria-[current=page]:border-brand aria-[current=page]:bg-[color-mix(in_srgb,var(--brand)_10%,transparent)] aria-[current=page]:text-foreground',
  )
  const exact = { exact: true, includeSearch: true }

  return (
    <>
      <PageHeader title={user?.role === 'customer' ? t('nav.customer.claims') : t('claims.title')} intro={t('claims.intro')} />
      {claims.isSuccess && all.length > 0 && (
        <nav aria-label={t('claims.filterLabel')} className="-mx-1 mb-6 flex gap-2 overflow-x-auto px-1 pb-1">
          <Link to="/claims" search={{}} activeOptions={exact} className={chip}>
            {t('claims.all')} <span className="tabular-nums">{all.length}</span>
          </Link>
          {STATUSES.filter((value) => (counts.get(value) ?? 0) > 0 || value === status).map((value) => (
            <Link key={value} to="/claims" search={{ status: value }} activeOptions={exact} className={chip}>
              {t(`claims.status.${value}`)} <span className="tabular-nums">{counts.get(value)}</span>
            </Link>
          ))}
        </nav>
      )}
      <section aria-busy={claims.isPending} aria-live="polite" className="space-y-4">
        {claims.isPending && [0, 1, 2].map((i) => <ClaimCardSkeleton key={i} />)}
        {claims.isError && <QueryError error={claims.error} onRetry={() => void claims.refetch()} />}
        {claims.isSuccess && all.length === 0 && (
          <EmptyState icon={<FileText />}>
            {t('claims.empty')}{' '}
            {user?.role === 'customer' && (
              <Link to="/claims/new" className="font-medium text-brand hover:underline">
                {t('home.declareCta')}
              </Link>
            )}
          </EmptyState>
        )}
        {claims.isSuccess && all.length > 0 && shown.length === 0 && <EmptyState icon={<FileText />}>{t('claims.noMatch')}</EmptyState>}
        {shown.length > 0 && (
          <>
            <div className="grid gap-4 md:hidden">
              {shown.map((claim) => (
                <ClaimCard key={claim.claimId} claim={claim} />
              ))}
            </div>
            <ClaimsTable claims={shown} />
          </>
        )}
      </section>
    </>
  )
}
