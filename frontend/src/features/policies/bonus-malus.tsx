import { useTranslation } from 'react-i18next'

import { formatCoefficient } from '@/lib/format'

import { CRM_MAX, CRM_MIN, crmTone, useCrmLabel } from './crm'

export function CrmBadge({ coefficient }: { coefficient: number }) {
  const { i18n } = useTranslation()
  const label = useCrmLabel()(coefficient)
  const tone = crmTone(coefficient)
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-sm font-medium whitespace-nowrap"
      style={{ color: tone, backgroundColor: `color-mix(in srgb, ${tone} 12%, transparent)` }}
    >
      <span className="tabular-nums">CRM {formatCoefficient(coefficient, i18n.language)}</span>
      <span aria-hidden="true">·</span>
      {label}
    </span>
  )
}

const ARC_START = 180
const ARC_END = 360
const RADIUS = 80
const CENTER = { x: 100, y: 96 }

const angleFor = (coefficient: number) => {
  const ratio = (Math.min(CRM_MAX, Math.max(CRM_MIN, coefficient)) - CRM_MIN) / (CRM_MAX - CRM_MIN)
  return ARC_START + ratio * (ARC_END - ARC_START)
}

const point = (angle: number, radius = RADIUS) => {
  const radians = (angle * Math.PI) / 180
  return { x: CENTER.x + radius * Math.cos(radians), y: CENTER.y + radius * Math.sin(radians) }
}

export function BonusMalusGauge({ coefficient }: { coefficient: number }) {
  const { t, i18n } = useTranslation()
  const label = useCrmLabel()(coefficient)
  const start = point(ARC_START)
  const end = point(ARC_END)
  const marker = point(angleFor(coefficient))
  const neutral = [point(angleFor(1), RADIUS - 12), point(angleFor(1), RADIUS + 12)]
  return (
    <div
      role="meter"
      aria-label={t('policy.gaugeLabel')}
      aria-valuemin={CRM_MIN}
      aria-valuemax={CRM_MAX}
      aria-valuenow={coefficient}
      aria-valuetext={`${formatCoefficient(coefficient, i18n.language)}, ${label}`}
      className="flex flex-col items-center"
    >
      <svg viewBox="0 0 200 112" className="w-full max-w-64" aria-hidden="true">
        <defs>
          <linearGradient id="crm-gradient" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0%" stopColor="var(--status-approved)" />
            <stop offset="22%" stopColor="var(--status-approved)" />
            <stop offset="35%" stopColor="var(--status-info)" />
            <stop offset="100%" stopColor="var(--status-rejected)" />
          </linearGradient>
        </defs>
        <path
          d={`M ${start.x} ${start.y} A ${RADIUS} ${RADIUS} 0 0 1 ${end.x} ${end.y}`}
          fill="none"
          stroke="url(#crm-gradient)"
          strokeWidth="14"
          strokeLinecap="round"
        />
        <line
          x1={neutral[0].x}
          y1={neutral[0].y}
          x2={neutral[1].x}
          y2={neutral[1].y}
          stroke="var(--text-muted)"
          strokeWidth="1.5"
        />
        <circle cx={marker.x} cy={marker.y} r="10" fill="var(--surface)" stroke="var(--text)" strokeWidth="3" />
        <text x="100" y="88" textAnchor="middle" className="fill-foreground text-[26px] font-semibold tabular-nums">
          {formatCoefficient(coefficient, i18n.language)}
        </text>
        <text x={start.x} y="110" textAnchor="middle" className="fill-muted-foreground text-[10px]">
          0,50
        </text>
        <text x={end.x} y="110" textAnchor="middle" className="fill-muted-foreground text-[10px]">
          3,50
        </text>
      </svg>
      <p className="mt-1 font-medium" style={{ color: crmTone(coefficient) }}>
        {label}
      </p>
      <p className="mt-1 text-center text-sm text-muted-foreground">{t('policy.gaugeScale')}</p>
    </div>
  )
}
