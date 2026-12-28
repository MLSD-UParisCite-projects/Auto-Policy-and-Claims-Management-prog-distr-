import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { useListClaims } from '@/api/generated/endpoints/claims/claims'
import { useGetDashboardKpis } from '@/api/generated/endpoints/dashboard/dashboard'
import { PageHeader, QueryError } from '@/components/query-state'
import { Skeleton } from '@/components/ui/skeleton'
import { KpiTiles } from '@/features/dashboard/kpi-tiles'
import { calibrationPoints, dailyRows, fraudDistribution, trendFigures } from '@/features/dashboard/stats'
import { useNow } from '@/hooks/use-now'
import { allow } from '@/lib/session'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/dashboard')({
  beforeLoad: allow('adjuster', 'admin'),
  component: DashboardPage,
})

const KPI_REFRESH_MS = 30_000

const DashboardCharts = lazy(() => import('@/features/dashboard/dashboard-charts'))

function DashboardPage() {
  const { t, i18n } = useTranslation()
  const now = useNow()
  const kpis = useGetDashboardKpis({ query: { refetchInterval: KPI_REFRESH_MS, refetchOnWindowFocus: true } })
  const claims = useListClaims()

  const list = claims.data
  const trend = useMemo(() => (list ? trendFigures(list, now) : null), [list, now])
  const fraud = useMemo(() => (list ? fraudDistribution(list) : null), [list])
  const points = useMemo(() => (list ? calibrationPoints(list) : []), [list])
  const rows = useMemo(() => dailyRows(kpis.data?.claims.last30Days, now), [kpis.data, now])

  const updated = kpis.dataUpdatedAt
    ? new Intl.DateTimeFormat(i18n.language.startsWith('en') ? 'en-GB' : 'fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(kpis.dataUpdatedAt)
    : null

  return (
    <>
      <PageHeader
        title={t('dashboard.title')}
        intro={t('dashboard.intro')}
        actions={
          updated && (
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {t('dashboard.updated', { time: updated })}
            </p>
          )
        }
      />

      {kpis.isPending && (
        <div aria-busy="true" className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-36 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-80 rounded-xl" />
        </div>
      )}
      {kpis.isError && !kpis.data && <QueryError error={kpis.error} onRetry={() => void kpis.refetch()} />}

      {kpis.data && (
        <div className={cn('space-y-6 transition-opacity', kpis.isRefetching && 'opacity-80')}>
          <KpiTiles kpis={kpis.data} trend={trend} />
          <Suspense
            fallback={
              <div aria-busy="true" className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <Skeleton className="h-80 rounded-xl" />
                <Skeleton className="h-80 rounded-xl" />
              </div>
            }
          >
            <DashboardCharts rows={rows} counts={kpis.data.claims.countByStatus ?? {}} fraud={fraud} points={points} />
          </Suspense>
          {claims.isError && <QueryError error={claims.error} onRetry={() => void claims.refetch()} />}
        </div>
      )}
    </>
  )
}
