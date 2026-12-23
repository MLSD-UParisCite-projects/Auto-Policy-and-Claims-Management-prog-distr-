import { createFileRoute } from '@tanstack/react-router'
import { CarFront } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { useListPolicies } from '@/api/generated/endpoints/policies/policies'
import { EmptyState, PageHeader, QueryError } from '@/components/query-state'
import { PolicyStatusBadge } from '@/components/status-badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMoney } from '@/lib/format'
import { allow, useSession } from '@/lib/session'

export const Route = createFileRoute('/_app/policies')({
  beforeLoad: allow('customer', 'admin'),
  component: PoliciesPage,
})

const COLUMNS = ['policy', 'holder', 'vehicle', 'coverage', 'premium', 'status'] as const

function PoliciesPage() {
  const { t, i18n } = useTranslation()
  const user = useSession()
  const policies = useListPolicies()
  const items = policies.data?.items ?? []
  return (
    <>
      <PageHeader
        title={user?.role === 'customer' ? t('nav.customer.policies') : t('policies.title')}
        intro={t('policies.intro')}
      />
      {policies.isError && <QueryError error={policies.error} onRetry={() => void policies.refetch()} />}
      {policies.isSuccess && items.length === 0 && <EmptyState icon={<CarFront />}>{t('policies.empty')}</EmptyState>}
      {(policies.isPending || items.length > 0) && (
        <div className="rounded-xl border bg-card shadow-sm [&_td]:px-4 [&_th]:px-4" aria-busy={policies.isPending}>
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
              {policies.isPending &&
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
                  <TableCell className="font-medium">{policy.policyId}</TableCell>
                  <TableCell>{policy.clientName ?? '—'}</TableCell>
                  <TableCell>
                    <span className="block">{policy.vehicleModel ?? '—'}</span>
                    {policy.licensePlate && <span className="text-sm text-muted-foreground">{policy.licensePlate}</span>}
                  </TableCell>
                  <TableCell>{t(`policies.coverage.${policy.coverageType ?? 'none'}`)}</TableCell>
                  <TableCell className="text-right tabular-nums">{policy.premiumAmount === undefined ? '—' : formatMoney(policy.premiumAmount, i18n.language)}</TableCell>
                  <TableCell>{policy.status ? <PolicyStatusBadge status={policy.status} /> : '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  )
}
