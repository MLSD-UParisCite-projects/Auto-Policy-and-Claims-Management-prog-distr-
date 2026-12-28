import { ChartColumn, Table2 } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'

interface Props {
  title: string
  description: string
  chart: ReactNode
  table: ReactNode
  legend?: ReactNode
  className?: string
}

export function ChartCard({ title, description, chart, table, legend, className }: Props) {
  const { t } = useTranslation()
  const [view, setView] = useState<'chart' | 'table'>('chart')
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className={cn('flex flex-col rounded-xl border bg-card p-5 shadow-sm', className)}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 id={titleId} className="font-semibold">
            {title}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
        </div>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={view}
          onValueChange={(value) => value && setView(value as 'chart' | 'table')}
          aria-label={t('dashboard.view.label', { title })}
        >
          <ToggleGroupItem value="chart" aria-label={t('dashboard.view.chart')}>
            <ChartColumn aria-hidden="true" />
          </ToggleGroupItem>
          <ToggleGroupItem value="table" aria-label={t('dashboard.view.table')}>
            <Table2 aria-hidden="true" />
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      {view === 'chart' ? (
        <>
          {chart}
          {legend}
        </>
      ) : (
        <div className="max-h-80 overflow-auto rounded-lg border [&_td]:px-3 [&_td]:py-1.5 [&_th]:px-3 [&_th]:py-2">{table}</div>
      )}
    </section>
  )
}

export function Swatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: color }} />
      {label}
    </span>
  )
}
