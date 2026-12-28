import { ShieldAlert, ShieldCheck, ShieldQuestion, ShieldX } from 'lucide-react'
import { useRef, useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from 'recharts'

import type { FraudLevel } from '@/api/assessment/model'
import type { ClaimStatus } from '@/api/generated/model'
import { formatMoney, formatPercent, formatShortDate } from '@/lib/format'

import { ChartCard, Swatch } from './chart-card'
import { niceScale, STATUS_SERIES } from './format'
import { STATUS_ORDER, type CalibrationPoint, type DayRow } from './stats'

interface TipProps {
  active?: boolean
  payload?: readonly { payload?: unknown }[]
}

const AXIS = {
  stroke: 'var(--viz-axis)',
  tick: { fill: 'var(--text-muted)', fontSize: 12 },
  tickLine: false,
}
const GAP = 2
const RADIUS = 4

const compact = (value: number, language: string) =>
  new Intl.NumberFormat(language.startsWith('en') ? 'en-GB' : 'fr-FR', {
    notation: value >= 10_000 ? 'compact' : 'standard',
    maximumFractionDigits: 1,
  }).format(value)

function TooltipBox({ title, rows }: { title: string; rows: { label: string; value: string; color?: string }[] }) {
  return (
    <div className="min-w-40 rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md">
      <p className="mb-1 font-medium">{title}</p>
      {rows.map((row) => (
        <p key={row.label} className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            {row.color && <span aria-hidden="true" className="size-2 rounded-[2px]" style={{ backgroundColor: row.color }} />}
            {row.label}
          </span>
          <span className="tabular-nums">{row.value}</span>
        </p>
      ))}
    </div>
  )
}

interface SegmentProps {
  x?: number
  y?: number
  width?: number
  height?: number
  payload?: DayRow
  status: ClaimStatus
}

function Segment({ x = 0, y = 0, width = 0, height = 0, payload, status }: SegmentProps) {
  if (!payload || height <= 0) return null
  const index = STATUS_ORDER.indexOf(status)
  const isTop = STATUS_ORDER.slice(index + 1).every((later) => payload.counts[later] === 0)
  const isBottom = STATUS_ORDER.slice(0, index).every((earlier) => payload.counts[earlier] === 0)
  const top = y + (isBottom && isTop ? 0 : isBottom ? GAP : isTop ? 0 : GAP)
  const h = Math.max(0, y + height - top)
  if (h <= 0) return null
  const r = isTop ? Math.min(RADIUS, h, width / 2) : 0
  const path = `M${x},${top + h} L${x},${top + r} Q${x},${top} ${x + r},${top} L${x + width - r},${top} Q${x + width},${top} ${x + width},${top + r} L${x + width},${top + h} Z`
  return <path d={path} fill={STATUS_SERIES[status]} />
}

export function DailyClaimsChart({ rows }: { rows: DayRow[] }) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const label = (status: ClaimStatus) => t(`claims.status.${status}`)
  const present = STATUS_ORDER.filter((status) => rows.some((row) => row.counts[status] > 0))
  const day = (value: string) => formatShortDate(value, language).slice(0, 5)

  const DailyTooltip = ({ active, payload }: TipProps) => {
    const row = payload?.[0]?.payload as DayRow | undefined
    if (!active || !row) return null
    return (
      <TooltipBox
        title={`${formatShortDate(row.day, language)} · ${t('dashboard.daily.total', { count: row.total })}`}
        rows={present
          .filter((status) => row.counts[status] > 0)
          .map((status) => ({
            label: label(status),
            value: String(row.counts[status]),
            color: STATUS_SERIES[status],
          }))}
      />
    )
  }

  return (
    <ChartCard
      title={t('dashboard.daily.title')}
      description={t('dashboard.daily.description')}
      chart={
        <div
          className="h-64"
          role="img"
          aria-label={t('dashboard.daily.aria', {
            count: rows.reduce((sum, row) => sum + row.total, 0),
          })}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: -16 }} barCategoryGap="25%">
              <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
              <XAxis dataKey="day" {...AXIS} tickFormatter={day} interval="preserveStartEnd" minTickGap={24} />
              <YAxis {...AXIS} axisLine={false} allowDecimals={false} width={48} />
              <Tooltip content={DailyTooltip} cursor={{ fill: 'var(--surface-sunken)' }} isAnimationActive={false} />
              {STATUS_ORDER.map((status) => (
                <Bar
                  key={status}
                  dataKey={(row: DayRow) => row.counts[status]}
                  name={label(status)}
                  stackId="day"
                  maxBarSize={24}
                  isAnimationActive={false}
                  shape={(props: unknown) => <Segment {...(props as SegmentProps)} status={status} />}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      }
      legend={
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
          {present.map((status) => (
            <Swatch key={status} color={STATUS_SERIES[status]} label={label(status)} />
          ))}
        </div>
      }
      table={
        <table className="w-full text-sm">
          <caption className="sr-only">{t('dashboard.daily.title')}</caption>
          <thead className="sticky top-0 bg-card">
            <tr className="text-left text-muted-foreground">
              <th scope="col">{t('dashboard.daily.day')}</th>
              {STATUS_ORDER.map((status) => (
                <th key={status} scope="col" className="text-right">
                  {label(status)}
                </th>
              ))}
              <th scope="col" className="text-right">
                {t('dashboard.total')}
              </th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows
              .filter((row) => row.total > 0)
              .map((row) => (
                <tr key={row.day} className="border-t">
                  <th scope="row" className="text-left font-normal">
                    {formatShortDate(row.day, language)}
                  </th>
                  {STATUS_ORDER.map((status) => (
                    <td key={status} className="text-right">
                      {row.counts[status]}
                    </td>
                  ))}
                  <td className="text-right font-medium">{row.total}</td>
                </tr>
              ))}
          </tbody>
        </table>
      }
    />
  )
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

export function StatusDistribution({ counts }: { counts: Partial<Record<ClaimStatus, number>> }) {
  const { t, i18n } = useTranslation()
  const [ref, width] = useWidth<HTMLDivElement>()
  const parts = STATUS_ORDER.map((status) => ({
    status,
    count: Number(counts[status] ?? 0),
  })).filter((part) => part.count > 0)
  const total = parts.reduce((sum, part) => sum + part.count, 0)
  const share = (count: number) => (total ? count / total : 0)
  const label = (status: ClaimStatus) => t(`claims.status.${status}`)
  const inkFor = (status: ClaimStatus) => (status === 'APPROVED' ? '#0b0b0b' : '#ffffff')

  return (
    <ChartCard
      title={t('dashboard.status.title')}
      description={t('dashboard.status.description', { count: total })}
      chart={
        <div ref={ref} className="flex h-7 gap-0.5" role="list" aria-label={t('dashboard.status.title')}>
          {parts.map((part) => {
            const text = formatPercent(share(part.count), i18n.language)
            const fits = width * share(part.count) >= text.length * 7.5 + 16
            return (
              <div
                key={part.status}
                role="listitem"
                tabIndex={0}
                title={`${label(part.status)} : ${part.count} (${text})`}
                aria-label={`${label(part.status)} : ${part.count} (${text})`}
                className="flex min-w-0 items-center rounded-[4px] px-2 text-xs font-medium outline-offset-2"
                style={{
                  flexGrow: part.count,
                  flexBasis: 0,
                  backgroundColor: STATUS_SERIES[part.status],
                  color: inkFor(part.status),
                }}
              >
                {fits && <span aria-hidden="true">{text}</span>}
              </div>
            )
          })}
        </div>
      }
      legend={
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
          {parts.map((part) => (
            <Swatch key={part.status} color={STATUS_SERIES[part.status]} label={label(part.status)} />
          ))}
        </div>
      }
      table={
        <table className="w-full text-sm">
          <caption className="sr-only">{t('dashboard.status.title')}</caption>
          <thead>
            <tr className="text-left text-muted-foreground">
              <th scope="col">{t('dashboard.status.status')}</th>
              <th scope="col" className="text-right">
                {t('dashboard.count')}
              </th>
              <th scope="col" className="text-right">
                {t('dashboard.share')}
              </th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {parts.map((part) => (
              <tr key={part.status} className="border-t">
                <th scope="row" className="text-left font-normal">
                  {label(part.status)}
                </th>
                <td className="text-right">{part.count}</td>
                <td className="text-right">{formatPercent(share(part.count), i18n.language)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    />
  )
}

const FRAUD_ROWS: {
  level: FraudLevel | 'NONE'
  color: string
  icon: typeof ShieldCheck
}[] = [
  { level: 'LOW', color: 'var(--viz-good)', icon: ShieldCheck },
  { level: 'MEDIUM', color: 'var(--viz-warning)', icon: ShieldAlert },
  { level: 'HIGH', color: 'var(--viz-critical)', icon: ShieldX },
  { level: 'NONE', color: 'var(--viz-none)', icon: ShieldQuestion },
]

export function FraudDistribution({ counts }: { counts: Record<FraudLevel | 'NONE', number> }) {
  const { t, i18n } = useTranslation()
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0)
  const max = Math.max(1, ...Object.values(counts))
  const name = (level: FraudLevel | 'NONE') => (level === 'NONE' ? t('review.fraud.none') : t(`review.fraud.level.${level}`))
  return (
    <ChartCard
      title={t('dashboard.fraud.title')}
      description={t('dashboard.fraud.description', { count: total })}
      chart={
        <ul className="space-y-3">
          {FRAUD_ROWS.map(({ level, color, icon: Icon }) => (
            <li key={level} className="grid grid-cols-[7.5rem_1fr] items-center gap-3 text-sm">
              <span className="inline-flex items-center gap-1.5">
                <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                {name(level)}
              </span>
              <span className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="h-4 rounded-r-[4px]"
                  style={{
                    width: `calc(${(counts[level] / max) * 100}% - 3rem)`,
                    minWidth: counts[level] ? 2 : 0,
                    backgroundColor: color,
                  }}
                />
                <span className="tabular-nums">
                  {counts[level]}
                  <span className="sr-only"> ({formatPercent(total ? counts[level] / total : 0, i18n.language)})</span>
                </span>
              </span>
            </li>
          ))}
        </ul>
      }
      table={
        <table className="w-full text-sm">
          <caption className="sr-only">{t('dashboard.fraud.title')}</caption>
          <thead>
            <tr className="text-left text-muted-foreground">
              <th scope="col">{t('dashboard.fraud.level')}</th>
              <th scope="col" className="text-right">
                {t('dashboard.count')}
              </th>
              <th scope="col" className="text-right">
                {t('dashboard.share')}
              </th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {FRAUD_ROWS.map(({ level }) => (
              <tr key={level} className="border-t">
                <th scope="row" className="text-left font-normal">
                  {name(level)}
                </th>
                <td className="text-right">{counts[level]}</td>
                <td className="text-right">{formatPercent(total ? counts[level] / total : 0, i18n.language)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    />
  )
}

export function CalibrationChart({ points }: { points: CalibrationPoint[] }) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const money = (value: number) => formatMoney(value, language)
  const { top, ticks } = niceScale(Math.max(500, ...points.flatMap((point) => [point.estimate, point.approved])))
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b)
    return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0
  }
  const ratio = median(points.map((point) => point.approved / point.estimate))

  const PointTooltip = ({ active, payload }: TipProps) => {
    const point = payload?.[0]?.payload as CalibrationPoint | undefined
    if (!active || !point) return null
    return (
      <TooltipBox
        title={point.claimId}
        rows={[
          {
            label: t('dashboard.calibration.estimate'),
            value: money(point.estimate),
          },
          {
            label: t('dashboard.calibration.approved'),
            value: money(point.approved),
          },
        ]}
      />
    )
  }

  return (
    <ChartCard
      title={t('dashboard.calibration.title')}
      description={
        points.length
          ? t('dashboard.calibration.description', {
              count: points.length,
              ratio: formatPercent(ratio, language),
            })
          : t('dashboard.calibration.empty')
      }
      chart={
        points.length === 0 ? (
          <div className="flex h-32 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
            {t('dashboard.calibration.waiting')}
          </div>
        ) : (
          <div
            className="h-64"
            role="img"
            aria-label={t('dashboard.calibration.aria', {
              count: points.length,
              ratio: formatPercent(ratio, language),
            })}
          >
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 8, right: 16, bottom: 16, left: 0 }}>
                <CartesianGrid stroke="var(--viz-grid)" />
                <XAxis
                  type="number"
                  dataKey="estimate"
                  domain={[0, top]}
                  ticks={ticks}
                  {...AXIS}
                  tickFormatter={(value: number) => compact(value, language)}
                  label={{
                    value: t('dashboard.calibration.estimate'),
                    position: 'insideBottom',
                    offset: -10,
                    fill: 'var(--text-muted)',
                    fontSize: 12,
                  }}
                />
                <YAxis
                  type="number"
                  dataKey="approved"
                  domain={[0, top]}
                  ticks={ticks}
                  {...AXIS}
                  axisLine={false}
                  width={56}
                  tickFormatter={(value: number) => compact(value, language)}
                />
                <ReferenceLine
                  segment={[
                    { x: 0, y: 0 },
                    { x: top, y: top },
                  ]}
                  stroke="var(--text-muted)"
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                  ifOverflow="hidden"
                  label={{
                    value: t('dashboard.calibration.reference'),
                    position: 'insideTopLeft',
                    fill: 'var(--text-muted)',
                    fontSize: 12,
                  }}
                />
                <Tooltip content={PointTooltip} cursor={false} isAnimationActive={false} />
                <Scatter
                  data={points}
                  fill="var(--series-1)"
                  stroke="var(--card)"
                  strokeWidth={2}
                  isAnimationActive={false}
                  shape="circle"
                />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        )
      }
      table={
        <table className="w-full text-sm">
          <caption className="sr-only">{t('dashboard.calibration.title')}</caption>
          <thead className="sticky top-0 bg-card">
            <tr className="text-left text-muted-foreground">
              <th scope="col">{t('review.columns.claim')}</th>
              <th scope="col" className="text-right">
                {t('dashboard.calibration.estimate')}
              </th>
              <th scope="col" className="text-right">
                {t('dashboard.calibration.approved')}
              </th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {points.map((point) => (
              <tr key={point.claimId} className="border-t">
                <th scope="row" className="text-left font-normal">
                  {point.claimId}
                </th>
                <td className="text-right">{money(point.estimate)}</td>
                <td className="text-right">{money(point.approved)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    />
  )
}
