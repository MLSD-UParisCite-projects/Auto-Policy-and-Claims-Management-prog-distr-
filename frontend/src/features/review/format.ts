import type { TFunction } from 'i18next'

import type { TopFeature } from '@/api/assessment/model'
import { formatPercent } from '@/lib/format'

export const photoUrl = (assessmentId: string, n: number) =>
  `/api/v1/assessments/${encodeURIComponent(assessmentId)}/photos/${n}`

const round = (value: number) => Math.round(value * 10) / 10

export function featureText(feature: TopFeature, t: TFunction, language: string): string {
  const percent = (value: number) => formatPercent(value, language)
  const values =
    feature.name === 'claimedToCoverageRatio' || feature.name === 'aiCostToClaimedRatio'
      ? { value: percent(feature.value), typical: percent(feature.typical) }
      : { value: round(feature.value), typical: round(feature.typical) }
  return t(`review.features.${feature.name}`, { ...values, defaultValue: `${feature.name}: ${values.value} (${values.typical})` })
}

