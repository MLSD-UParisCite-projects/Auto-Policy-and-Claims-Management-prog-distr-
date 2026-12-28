import { createFileRoute, Link } from '@tanstack/react-router'
import { CarFront, ChevronLeft, ChevronRight, Calculator } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { useGetAll } from '@/api/policy/endpoints/policies/policies'
import { EmptyState, PageHeader, QueryError } from '@/components/query-state'
import { PolicyStatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CrmBadge } from '@/features/policies/bonus-malus'
import { selectPolicyPage, type Policy } from '@/features/policies/policy'
import { formatDate, formatMoney } from '@/lib/format'
import { allow, useSession } from '@/lib/session'

const PAGE_SIZE = 20

export const Route = createFileRoute('/_app/policies/')({
  validateSearch: (search: Record<string, unknown>): { page?: number } => {
    const page = Number(search.page)
    return { page: Number.isInteger(page) && page > 1 ? page : undefined }
  },
  beforeLoad: allow('customer', 'admin'),
  component: PoliciesPage,
})

const COLUMNS = ['policy', 'holder', 'vehicle', 'coverage', 'premium', 'status'] as const

function PolicyCards({ items }: { items: Policy[] }) {
  const { t, i18n } = useTranslation()
  return (
    <ul className="grid gap-4 md:grid-cols-2">
      {items.map((policy) => (
        <li key={policy.policyId}>
          <article className="relative rounded-xl border bg-card p-5 shadow-sm focus-within:ring-2 focus-within:ring-ring hover:border-brand">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold">{policy.vehicleModel ?? policy.policyId}</p>
                <p className="text-sm text-muted-foreground">
                  {policy.licensePlate && `${policy.licensePlate} · `}
                  <Link
                    to="/policies/$policyId"
                    params={{ policyId: policy.policyId }}
                    className="outline-none after:absolute after:inset-0 after:rounded-xl"
                  >
                    <span className="sr-only">{t('policy.openPrefix')}</span> {policy.policyId}
                  </Link>
                </p>
              </div>
              <PolicyStatusBadge status={policy.status} />
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground">{t('policies.columns.coverage')}</dt>
                <dd>{t(`policies.coverage.${policy.coverageType ?? 'none'}`)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t('policies.columns.premium')}</dt>
                <dd className="tabular-nums">{formatMoney(policy.premiumAmount, i18n.language)}</dd>
              </div>
            </dl>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <CrmBadge coefficient={policy.bonusMalus} />
              {policy.endDate && (
                <span className="text-sm text-muted-foreground">
                  {t('home.renewal', { date: formatDate(policy.endDate, i18n.language) })}
                </span>
              )}
            </div>
          </article>
        </li>
      ))}
    </ul>
  )
}

function PolicyTable({ items, loading }: { items: Policy[]; loading: boolean }) {
  const { t, i18n } = useTranslation()
  return (
    <div className="rounded-xl border bg-card shadow-sm [&_td]:px-4 [&_th]:px-4" aria-busy={loading}>
      <Table>
        <TableHeader>
          <TableRow>
            {COLUMNS.map((column) => (
              <TableHead key={column} className={column === 'premium' ? 'text-right' : undefined}>
                {t(`policies.columns.${column}`)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading &&
            [0, 1, 2, 3].map((row) => (
              <TableRow key={row}>
                {COLUMNS.map((column) => (
                  <TableCell key={column}>
                    <Skeleton className="h-4 w-24" />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          {items.map((policy) => (
            <TableRow key={policy.policyId}>
              <TableCell className="font-medium">
                <Link
                  to="/policies/$policyId"
                  params={{ policyId: policy.policyId }}
                  className="inline-flex items-center gap-1 text-brand hover:underline"
                >
                  {policy.policyId}
                  <ChevronRight aria-hidden="true" className="size-4" />
                </Link>
              </TableCell>
              <TableCell>{policy.clientName ?? '—'}</TableCell>
              <TableCell>
                <span className="block">{policy.vehicleModel ?? '—'}</span>
                {policy.licensePlate && <span className="text-sm text-muted-foreground">{policy.licensePlate}</span>}
              </TableCell>
              <TableCell>{t(`policies.coverage.${policy.coverageType ?? 'none'}`)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatMoney(policy.premiumAmount, i18n.language)}</TableCell>
              <TableCell>
                <PolicyStatusBadge status={policy.status} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

function PoliciesPage() {
  const { t } = useTranslation()
  const user = useSession()
  const { page = 1 } = Route.useSearch()
  const customer = user?.role === 'customer'
  const policies = useGetAll(customer ? undefined : { page, size: PAGE_SIZE }, selectPolicyPage)
  const items = policies.data?.items ?? []
  const pageCount = policies.data ? Math.max(1, Math.ceil(policies.data.total / PAGE_SIZE)) : 1
  return (
    <>
      <PageHeader
        title={customer ? t('nav.customer.policies') : t('policies.title')}
        intro={t('policies.intro')}
        actions={
          customer && (
            <Button asChild variant="outline">
              <Link to="/quote">
                <Calculator aria-hidden="true" />
                {t('home.simulate')}
              </Link>
            </Button>
          )
        }
      />
      {policies.isError && <QueryError error={policies.error} onRetry={() => void policies.refetch()} />}
      {policies.isSuccess && items.length === 0 && (
        <EmptyState icon={<CarFront />}>
          {t('policies.empty')}{' '}
          {customer && (
            <Link to="/quote" className="font-medium text-brand underline-offset-4 hover:underline">
              {t('home.simulate')}
            </Link>
          )}
        </EmptyState>
      )}
      {customer && policies.isPending && (
        <div aria-busy="true" className="grid gap-4 md:grid-cols-2">
          {[0, 1].map((key) => (
            <Skeleton key={key} className="h-44 rounded-xl" />
          ))}
        </div>
      )}
      {customer && items.length > 0 && <PolicyCards items={items} />}
      {!customer && (policies.isPending || items.length > 0) && (
        <PolicyTable items={items} loading={policies.isPending} />
      )}
      {!customer && pageCount > 1 && (
        <nav aria-label={t('policies.pagination.label')} className="mt-4 flex items-center justify-between gap-3 text-sm">
          <span className="text-muted-foreground tabular-nums">
            {t('policies.pagination.status', { page, count: pageCount, total: policies.data?.total ?? 0 })}
          </span>
          <div className="flex gap-2">
            <Button asChild={page > 1} variant="outline" size="sm" disabled={page <= 1}>
              {page > 1 ? (
                <Link to="/policies" search={{ page: page - 1 > 1 ? page - 1 : undefined }}>
                  <ChevronLeft aria-hidden="true" />
                  {t('review.pagination.previous')}
                </Link>
              ) : (
                <span>
                  <ChevronLeft aria-hidden="true" />
                  {t('review.pagination.previous')}
                </span>
              )}
            </Button>
            <Button asChild={page < pageCount} variant="outline" size="sm" disabled={page >= pageCount}>
              {page < pageCount ? (
                <Link to="/policies" search={{ page: page + 1 }}>
                  {t('review.pagination.next')}
                  <ChevronRight aria-hidden="true" />
                </Link>
              ) : (
                <span>
                  {t('review.pagination.next')}
                  <ChevronRight aria-hidden="true" />
                </span>
              )}
            </Button>
          </div>
        </nav>
      )}
    </>
  )
}
