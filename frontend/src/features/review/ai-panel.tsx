import { CircleAlert, CircleCheck, ShieldAlert, ShieldCheck, ShieldX, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { AssessmentSummary, FraudLevel } from '@/api/assessment/model'
import { formatMoney, formatPercent } from '@/lib/format'
import { cn } from '@/lib/utils'

import { featureText } from './format'
import { recommend } from './queue'

const FRAUD_TONES: Record<FraudLevel, { icon: LucideIcon; color: string }> = {
  LOW: { icon: ShieldCheck, color: 'var(--status-approved)' },
  MEDIUM: { icon: ShieldAlert, color: 'var(--status-info)' },
  HIGH: { icon: ShieldX, color: 'var(--status-rejected)' },
}

export function FraudBadge({ level, className }: { level: FraudLevel | null; className?: string }) {
  const { t } = useTranslation()
  if (!level) return <span className="text-sm text-muted-foreground">{t('review.fraud.none')}</span>
  const tone = FRAUD_TONES[level]
  const Icon = tone.icon
  return (
    <span
      className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-sm font-medium whitespace-nowrap', className)}
      style={{ color: tone.color, backgroundColor: `color-mix(in srgb, ${tone.color} 12%, transparent)` }}
    >
      <Icon aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={2.25} />
      {t(`review.fraud.level.${level}`)}
    </span>
  )
}

function FraudGauge({ score, level }: { score: number; level: FraudLevel }) {
  const { t, i18n } = useTranslation()
  const tone = FRAUD_TONES[level]
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between">
        <span className="text-sm font-medium">{t('review.fraud.score')}</span>
        <span className="text-lg font-semibold tabular-nums" style={{ color: tone.color }}>
          {formatPercent(score, i18n.language)}
        </span>
      </div>
      <div
        role="meter"
        aria-label={t('review.fraud.score')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(score * 100)}
        aria-valuetext={`${formatPercent(score, i18n.language)}, ${t(`review.fraud.level.${level}`)}`}
        className="relative h-2.5 rounded-full bg-[linear-gradient(to_right,var(--status-approved)_0%,var(--status-approved)_30%,var(--status-info)_30%,var(--status-info)_70%,var(--status-rejected)_70%)] opacity-90"
      >
        <span
          aria-hidden="true"
          className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background shadow"
          style={{ left: `${Math.min(100, Math.max(0, score * 100))}%`, backgroundColor: tone.color }}
        />
      </div>
      <div aria-hidden="true" className="mt-1 flex justify-between text-xs text-muted-foreground">
        <span>{t('review.fraud.level.LOW')}</span>
        <span>{t('review.fraud.level.MEDIUM')}</span>
        <span>{t('review.fraud.level.HIGH')}</span>
      </div>
    </div>
  )
}

function CostBar({ min, max, claimed }: { min: number; max: number; claimed: number }) {
  const { t, i18n } = useTranslation()
  const money = (value: number) => formatMoney(value, i18n.language)
  const scale = Math.max(max, claimed) * 1.15 || 1
  const at = (value: number) => `${(value / scale) * 100}%`
  const gap = claimed > max ? (claimed - max) / max : claimed < min ? (claimed - min) / min : 0
  return (
    <div>
      <p className="mb-2 text-sm font-medium">{t('review.ai.costTitle')}</p>
      <div className="relative h-8" aria-hidden="true">
        <div className="absolute inset-x-0 top-3 h-2 rounded-full bg-muted" />
        <div className="absolute top-3 h-2 rounded-full bg-brand/40" style={{ left: at(min), width: `calc(${at(max)} - ${at(min)})` }} />
        <div className="absolute top-0.5 h-7 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: at(claimed) }} />
      </div>
      <p className="mt-1 text-sm">
        {t('review.ai.costText', { claimed: money(claimed), min: money(min), max: money(max) })}
      </p>
      {gap !== 0 && (
        <p className={cn('mt-0.5 text-sm font-medium', gap > 0 ? 'text-[var(--status-rejected)]' : 'text-muted-foreground')}>
          {t(gap > 0 ? 'review.ai.above' : 'review.ai.below', { percent: formatPercent(Math.abs(gap), i18n.language) })}
        </p>
      )}
    </div>
  )
}

export function AiPanel({ snapshot, claimed }: { snapshot: AssessmentSummary | null; claimed: number }) {
  const { t, i18n } = useTranslation()
  if (!snapshot) {
    return (
      <section aria-labelledby="ai-title" className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 id="ai-title" className="font-semibold">
          {t('review.ai.title')}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">{t('review.ai.none')}</p>
      </section>
    )
  }
  const damage = snapshot.details?.assessment
  const fraud = snapshot.details?.fraud ?? null
  const recommendation = recommend(snapshot, claimed)
  const issues = [...(damage?.inconsistencies ?? []), ...(damage?.imageQualityIssues ?? []).map((issue) => t(`fnol.quality.${issue}`, { defaultValue: t('fnol.quality.other') }))]
  const reasons = fraud?.reasons ?? snapshot.reasons ?? []

  return (
    <section aria-labelledby="ai-title" className="space-y-5 rounded-xl border bg-card p-5 shadow-sm">
      <div>
        <h2 id="ai-title" className="font-semibold">
          {t('review.ai.title')}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">{t('review.ai.disclaimer')}</p>
      </div>

      <div
        className={cn(
          'rounded-lg border-l-4 bg-muted/50 p-3',
          recommendation === 'approve' && 'border-l-[var(--status-approved)]',
          recommendation === 'review' && 'border-l-[var(--status-info)]',
          recommendation === 'investigate' && 'border-l-[var(--status-rejected)]',
        )}
      >
        <p className="text-xs text-muted-foreground">{t('review.ai.recommendation')}</p>
        <p className="font-medium">{t(`review.ai.recommend.${recommendation}`)}</p>
      </div>

      <div>
        <p className="text-sm">{snapshot.summary}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {t(`fnol.severity.${snapshot.severity}`)}
          {damage ? ` · ${t('review.ai.confidence', { value: formatPercent(damage.confidence, i18n.language) })}` : ''}
        </p>
      </div>

      <CostBar min={snapshot.costMin} max={snapshot.costMax} claimed={claimed} />

      <div>
        <p className="mb-1.5 flex items-center gap-1.5 text-sm font-medium">
          {snapshot.aiConsistent ? (
            <CircleCheck aria-hidden="true" className="size-4 text-[var(--status-approved)]" />
          ) : (
            <CircleAlert aria-hidden="true" className="size-4 text-[var(--status-rejected)]" />
          )}
          {snapshot.aiConsistent ? t('review.ai.consistent') : t('review.ai.inconsistent')}
        </p>
        {issues.length > 0 && (
          <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
            {issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        )}
      </div>

      {snapshot.fraudScore != null && snapshot.fraudLevel ? (
        <div className="space-y-3">
          <FraudGauge score={snapshot.fraudScore} level={snapshot.fraudLevel} />
          {reasons.length > 0 && (
            <div>
              <p className="mb-1 text-sm font-medium">{t('review.fraud.reasons')}</p>
              <ul className="list-disc space-y-0.5 pl-5 text-sm">
                {reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          )}
          {(fraud?.topFeatures?.length ?? 0) > 0 && (
            <div>
              <p className="mb-1 text-sm font-medium">{t('review.fraud.features')}</p>
              <ul className="space-y-1 text-sm text-muted-foreground">
                {fraud!.topFeatures.map((feature) => (
                  <li key={feature.name}>{featureText(feature, t, i18n.language)}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('review.fraud.unscored')}</p>
      )}
    </section>
  )
}
