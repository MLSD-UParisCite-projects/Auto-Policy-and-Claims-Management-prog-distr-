import type { ClaimStatus } from '@/api/generated/model'

export const STATUS_SERIES: Record<ClaimStatus, string> = {
  SUBMITTED: 'var(--series-1)',
  UNDER_REVIEW: 'var(--series-2)',
  INFO_REQUESTED: 'var(--series-3)',
  APPROVED: 'var(--series-4)',
  REJECTED: 'var(--series-5)',
  PAID: 'var(--series-6)',
}

export const STATUS_INK: Record<ClaimStatus, string> = {
  SUBMITTED: 'var(--series-ink-1)',
  UNDER_REVIEW: 'var(--series-ink-2)',
  INFO_REQUESTED: 'var(--series-ink-3)',
  APPROVED: 'var(--series-ink-4)',
  REJECTED: 'var(--series-ink-5)',
  PAID: 'var(--series-ink-6)',
}

export function formatHours(hours: number, language: string): string {
  const number = (value: number, digits = 0) =>
    new Intl.NumberFormat(language.startsWith('en') ? 'en-GB' : 'fr-FR', { maximumFractionDigits: digits }).format(value)
  if (hours < 1) return `${number(hours * 60)} min`
  if (hours < 48) return `${number(hours, 1)} h`
  return `${number(hours / 24, 1)} ${language.startsWith('en') ? 'd' : 'j'}`
}

export function niceScale(max: number, count = 5): { top: number; ticks: number[] } {
  const raw = max / count
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= raw) ?? 10 * magnitude
  const top = Math.ceil(max / step) * step
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, index) => index * step) }
}
