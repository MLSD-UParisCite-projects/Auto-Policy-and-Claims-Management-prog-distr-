import {
  createColumnHelper,
  functionalUpdate,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type PaginationState,
  type SortingState,
  type Updater,
} from '@tanstack/react-table'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Flame, Inbox, Keyboard } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState, PageHeader, QueryError } from '@/components/query-state'
import { ClaimStatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { FraudBadge } from '@/features/review/ai-panel'
import {
  FRAUD_LEVELS,
  PAGE_SIZE,
  VIEWS,
  formatAge,
  pageOf,
  resolveSort,
  slaOf,
  validateQueueSearch,
  viewCounts,
  type QueueRow,
  type QueueSearch,
  type QueueSort,
} from '@/features/review/queue'
import { Kbd, ShortcutsDialog } from '@/features/review/shortcuts'
import { useShortcuts } from '@/features/review/use-shortcuts'
import { useQueue } from '@/features/review/use-queue'
import { useNow } from '@/hooks/use-now'
import { formatMoney } from '@/lib/format'
import { allow } from '@/lib/session'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/review/')({
  validateSearch: validateQueueSearch,
  beforeLoad: allow('adjuster'),
  component: QueuePage,
})

const features = tableFeatures({ rowSortingFeature, rowPaginationFeature })
const helper = createColumnHelper<typeof features, QueueRow>()

const SLA_CLASS = {
  ok: 'text-muted-foreground',
  warn: 'font-medium text-[var(--status-info)]',
  late: 'font-semibold text-[var(--status-rejected)]',
}

const chip = cn(
  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-accent',
  'aria-[current=page]:border-brand aria-[current=page]:bg-[color-mix(in_srgb,var(--brand)_10%,transparent)] aria-[current=page]:text-foreground',
)
const exact = { exact: true, includeSearch: true }

function QueuePage() {
  const { t, i18n } = useTranslation()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const now = useNow()
  const { claims, all, rows } = useQueue(search)
  const { sort, dir } = resolveSort(search)
  const page = pageOf(rows, search.page ?? 1)
  const counts = viewCounts(all)
  const signature = `${search.view}|${search.fraud}|${search.sort}|${search.dir}|${search.page}`
  const [selection, setSelection] = useState({ signature, index: 0 })
  const active = selection.signature === signature ? selection.index : 0
  const setActive = (index: number) => setSelection({ signature, index })
  const [help, setHelp] = useState(false)
  const rowRefs = useRef<(HTMLTableRowElement | null)[]>([])
  const focusNext = useRef(false)

  const columns = useMemo(
    () =>
      helper.columns([
        helper.accessor('priority', {
          header: () => t('review.columns.priority'),
          cell: (info) =>
            info.getValue() === 'HIGH' ? (
              <span className="inline-flex items-center gap-1 text-sm font-medium text-[var(--status-rejected)]">
                <Flame aria-hidden="true" className="size-4" />
                {t('review.priority.HIGH')}
              </span>
            ) : (
              <span className="text-sm text-muted-foreground">{t('review.priority.NORMAL')}</span>
            ),
        }),
        helper.accessor('claimId', {
          header: () => t('review.columns.claim'),
          cell: (info) => (
            <Link
              to="/review/$claimId"
              params={{ claimId: info.getValue() }}
              search={search}
              tabIndex={-1}
              className="font-medium text-brand hover:underline"
            >
              {info.getValue()}
            </Link>
          ),
        }),
        helper.accessor('customer', { header: () => t('review.columns.customer') }),
        helper.accessor('vehicle', {
          header: () => t('review.columns.vehicle'),
          enableSorting: false,
          cell: (info) => (
            <>
              {info.getValue() ?? '—'}
              {info.row.original.plate && <span className="block text-xs text-muted-foreground">{info.row.original.plate}</span>}
            </>
          ),
        }),
        helper.accessor('amount', {
          header: () => t('review.columns.amount'),
          cell: (info) => <span className="tabular-nums">{formatMoney(info.getValue(), i18n.language)}</span>,
        }),
        helper.accessor('severity', {
          header: () => t('review.columns.severity'),
          cell: (info) => {
            const value = info.getValue()
            return value ? t(`review.severityShort.${value}`) : <span className="text-muted-foreground">—</span>
          },
        }),
        helper.accessor('fraudLevel', {
          id: 'fraud',
          header: () => t('review.columns.fraud'),
          cell: (info) => <FraudBadge level={info.getValue()} />,
        }),
        helper.accessor('submittedAt', {
          id: 'age',
          header: () => t('review.columns.age'),
          cell: (info) => {
            const sla = slaOf(info.getValue(), now)
            return (
              <span className={cn('whitespace-nowrap tabular-nums', SLA_CLASS[sla.tone])}>
                {formatAge(sla.hours, i18n.language)}
                {sla.tone !== 'ok' && <span className="sr-only"> ({t(`review.sla.${sla.tone}`)})</span>}
              </span>
            )
          },
        }),
        helper.accessor('status', {
          header: () => t('review.columns.status'),
          enableSorting: false,
          cell: (info) => <ClaimStatusBadge status={info.getValue()} />,
        }),
      ]),
    [t, i18n.language, now, search],
  )

  const sorting: SortingState = [{ id: sort, desc: dir === 'desc' }]
  const pagination: PaginationState = { pageIndex: page.page - 1, pageSize: PAGE_SIZE }

  const setSearch = (patch: Partial<QueueSearch>) =>
    void navigate({ search: (previous) => ({ ...previous, ...patch }), replace: false })

  const table = useTable({
    features,
    columns,
    data: page.rows,
    rowCount: rows.length,
    getRowId: (row) => row.claimId,
    manualSorting: true,
    manualPagination: true,
    enableSortingRemoval: false,
    state: { sorting, pagination },
    onSortingChange: (updater: Updater<SortingState>) => {
      const next = functionalUpdate(updater, sorting)[0]
      if (next) setSearch({ sort: next.id as QueueSort, dir: next.desc ? 'desc' : 'asc', page: undefined })
    },
    onPaginationChange: (updater: Updater<PaginationState>) => {
      const next = functionalUpdate(updater, pagination)
      setSearch({ page: next.pageIndex > 0 ? next.pageIndex + 1 : undefined })
    },
  })

  const visible = table.getRowModel().rows
  const count = visible.length
  const current = Math.min(active, Math.max(0, count - 1))

  useEffect(() => {
    if (!focusNext.current) return
    focusNext.current = false
    rowRefs.current[current]?.focus()
  }, [current, page.page])

  const move = (delta: number) => {
    if (count === 0) return
    focusNext.current = true
    const target = current + delta
    if (target >= count && page.page < page.pageCount) {
      setSearch({ page: page.page + 1 })
    } else if (target < 0 && page.page > 1) {
      setSearch({ page: page.page - 1 })
    } else {
      setActive(Math.min(Math.max(0, target), count - 1))
    }
  }

  const open = (claimId?: string) => {
    if (claimId) void navigate({ to: '/review/$claimId', params: { claimId }, search })
  }

  useShortcuts({
    j: () => move(1),
    ArrowDown: () => move(1),
    k: () => move(-1),
    ArrowUp: () => move(-1),
    Enter: () => open(visible[current]?.original.claimId),
    n: () => page.page < page.pageCount && setSearch({ page: page.page + 1 }),
    p: () => page.page > 1 && setSearch({ page: page.page - 1 > 1 ? page.page - 1 : undefined }),
    '?': () => setHelp(true),
  })

  return (
    <>
      <PageHeader
        title={t('review.title')}
        intro={t('review.intro')}
        actions={
          <Button variant="outline" size="sm" onClick={() => setHelp(true)}>
            <Keyboard aria-hidden="true" />
            {t('review.shortcuts.button')} <Kbd>?</Kbd>
          </Button>
        }
      />

      <div className="mb-6 space-y-3">
        <nav aria-label={t('review.filters.view')} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {VIEWS.map((view) => (
            <Link
              key={view}
              to="/review"
              search={{ ...search, view: view === 'todo' ? undefined : view, page: undefined }}
              activeOptions={exact}
              className={chip}
              aria-current={(search.view ?? 'todo') === view ? 'page' : undefined}
            >
              {t(`review.views.${view}`)} <span className="tabular-nums">{claims.isSuccess ? counts[view] : ''}</span>
            </Link>
          ))}
        </nav>
        <nav aria-label={t('review.filters.fraud')} className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1">
          <span className="text-sm text-muted-foreground">{t('review.filters.fraudLabel')}</span>
          {[undefined, ...FRAUD_LEVELS].map((level) => (
            <Link
              key={level ?? 'any'}
              to="/review"
              search={{ ...search, fraud: level, page: undefined }}
              className={chip}
              aria-current={search.fraud === level ? 'page' : undefined}
            >
              {level ? t(`review.fraud.level.${level}`) : t('review.filters.anyFraud')}
            </Link>
          ))}
        </nav>
      </div>

      <section aria-busy={claims.isPending} aria-labelledby="queue-caption">
        {claims.isPending && (
          <div className="space-y-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-14 rounded-lg" />
            ))}
          </div>
        )}
        {claims.isError && <QueryError error={claims.error} onRetry={() => void claims.refetch()} />}
        {claims.isSuccess && rows.length === 0 && (
          <EmptyState icon={<Inbox />}>{search.view && search.view !== 'todo' ? t('review.emptyFiltered') : t('review.empty')}</EmptyState>
        )}
        {claims.isSuccess && rows.length > 0 && (
          <div className="overflow-x-auto rounded-xl border bg-card shadow-sm [&_td]:px-3 [&_th]:px-3">
            <Table aria-rowcount={rows.length + 1}>
              <caption id="queue-caption" className="sr-only">
                {t('review.caption', { count: rows.length })}
              </caption>
              <TableHeader>
                {table.getHeaderGroups().map((group) => (
                  <TableRow key={group.id}>
                    {group.headers.map((header) => {
                      const sorted = header.column.getIsSorted()
                      const Icon = sorted === 'asc' ? ArrowUp : sorted === 'desc' ? ArrowDown : ArrowUpDown
                      return (
                        <TableHead
                          key={header.id}
                          aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                          className={cn(header.column.id === 'amount' && 'text-right')}
                        >
                          {header.column.getCanSort() ? (
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className="-mx-1 inline-flex items-center gap-1 rounded px-1 hover:text-foreground"
                            >
                              <table.FlexRender header={header} />
                              <Icon aria-hidden="true" className={cn('size-3.5', !sorted && 'opacity-40')} />
                            </button>
                          ) : (
                            <table.FlexRender header={header} />
                          )}
                        </TableHead>
                      )
                    })}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {visible.map((row, index) => (
                  <TableRow
                    key={row.id}
                    ref={(element) => {
                      rowRefs.current[index] = element
                    }}
                    tabIndex={index === current ? 0 : -1}
                    aria-selected={index === current}
                    aria-rowindex={(page.page - 1) * PAGE_SIZE + index + 2}
                    data-active={index === current ? 'true' : undefined}
                    onClick={() => open(row.original.claimId)}
                    onFocus={() => setActive(index)}
                    className="cursor-pointer outline-none data-[active=true]:bg-[color-mix(in_srgb,var(--brand)_8%,transparent)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    {row.getAllCells().map((cell) => (
                      <TableCell key={cell.id} className={cn(cell.column.id === 'amount' && 'text-right')}>
                        <table.FlexRender cell={cell} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {claims.isSuccess && page.pageCount > 1 && (
          <div className="mt-4 flex items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground tabular-nums">
              {t('review.pagination.status', { page: page.page, count: page.pageCount })}
            </span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
                <ChevronLeft aria-hidden="true" />
                {t('review.pagination.previous')}
              </Button>
              <Button variant="outline" size="sm" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
                {t('review.pagination.next')}
                <ChevronRight aria-hidden="true" />
              </Button>
            </div>
          </div>
        )}
      </section>

      <ShortcutsDialog scope="queue" open={help} onOpenChange={setHelp} />
    </>
  )
}
