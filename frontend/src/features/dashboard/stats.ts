import type { FraudLevel } from '@/api/assessment/model'
import type {
  ClaimResponse,
  ClaimStatsResponse,
  ClaimStatus,
  DailyClaimCountResponse,
  PolicyResponse,
  PolicyStatsResponse,
} from '@/api/generated/model'
import { snapshotOf } from '@/features/review/queue'

export const STATUS_ORDER: ClaimStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED', 'APPROVED', 'REJECTED', 'PAID']

const FINAL: ClaimStatus[] = ['APPROVED', 'REJECTED', 'PAID']
const DAY = 86_400_000

export const PERIOD_DAYS = 30

const declaredAt = (claim: ClaimResponse) => Date.parse(claim.createdAt ?? `${claim.declarationDate}T00:00:00Z`)

function statusAt(claim: ClaimResponse, at: number): ClaimStatus | null {
  const events = (claim.timeline ?? []).filter((event) => Date.parse(event.at) <= at)
  if (events.length === 0) return declaredAt(claim) <= at ? claim.status : null
  return events[events.length - 1].to
}

export interface ClaimFigures {
  total: number
  open: number
  stpRate: number
  avgCycleHours: number
  approvedTotal: number
}

export function claimFiguresAt(claims: ClaimResponse[], at: number): ClaimFigures {
  const known = claims.flatMap((claim) => {
    const status = statusAt(claim, at)
    return status ? [{ claim, status, events: (claim.timeline ?? []).filter((event) => Date.parse(event.at) <= at) }] : []
  })
  const total = known.length
  const stp = known.filter(({ events }) => events.some((event) => event.action === 'auto_approve')).length
  const cycles = known.flatMap(({ events }) => {
    if (events.length === 0) return []
    const submitted = events.find((event) => event.to === 'SUBMITTED') ?? events[0]
    const final = events.find((event) => FINAL.includes(event.to))
    return final ? [Math.max(0, (Date.parse(final.at) - Date.parse(submitted.at)) / 3_600_000)] : []
  })
  return {
    total,
    open: known.filter(({ status }) => !FINAL.includes(status)).length,
    stpRate: total ? stp / total : 0,
    avgCycleHours: cycles.length ? cycles.reduce((sum, value) => sum + value, 0) / cycles.length : 0,
    approvedTotal: known
      .filter(({ status }) => status === 'APPROVED' || status === 'PAID')
      .reduce((sum, { claim }) => sum + claim.approvedAmount, 0),
  }
}

export function trendFigures(claims: ClaimResponse[], now: number) {
  return { now: claimFiguresAt(claims, now), before: claimFiguresAt(claims, now - PERIOD_DAYS * DAY) }
}

const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10)

export function claimStats(claims: ClaimResponse[], now: number): ClaimStatsResponse {
  const figures = claimFiguresAt(claims, now)
  const countByStatus: Record<string, number> = {}
  for (const claim of claims) countByStatus[claim.status] = (countByStatus[claim.status] ?? 0) + 1
  const cutoff = isoDay(now - (PERIOD_DAYS - 1) * DAY)
  const today = isoDay(now)
  const days = new Map<string, Record<string, number>>()
  for (const claim of claims) {
    if (claim.declarationDate < cutoff || claim.declarationDate > today) continue
    const bucket = days.get(claim.declarationDate) ?? {}
    bucket[claim.status] = (bucket[claim.status] ?? 0) + 1
    days.set(claim.declarationDate, bucket)
  }
  return {
    total: figures.total,
    countByStatus,
    stpRate: Math.round(figures.stpRate * 10_000) / 10_000,
    avgCycleHours: Math.round(figures.avgCycleHours * 100) / 100,
    approvedTotal: Math.round(figures.approvedTotal * 100) / 100,
    last30Days: [...days.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, byStatus]) => ({ day, total: Object.values(byStatus).reduce((sum, value) => sum + value, 0), byStatus })),
  }
}

export function policyStats(policies: PolicyResponse[]): PolicyStatsResponse {
  const countByStatus: Record<string, number> = { ACTIVE: 0, SUSPENDED: 0, EXPIRED: 0 }
  const byCoverage: Record<string, { count: number; premiumsTotal: number }> = {}
  for (const policy of policies) {
    countByStatus[policy.status ?? 'ACTIVE'] = (countByStatus[policy.status ?? 'ACTIVE'] ?? 0) + 1
    if ((policy.status ?? 'ACTIVE') !== 'ACTIVE') continue
    const key = policy.coverageType ?? 'UNSPECIFIED'
    const entry = (byCoverage[key] ??= { count: 0, premiumsTotal: 0 })
    entry.count += 1
    entry.premiumsTotal = Math.round((entry.premiumsTotal + (policy.premiumAmount ?? 0)) * 100) / 100
  }
  const crm = policies.map((policy) => policy.bonusMalus ?? 1)
  return {
    total: policies.length,
    countByStatus,
    premiumsTotal: Math.round(Object.values(byCoverage).reduce((sum, entry) => sum + entry.premiumsTotal, 0) * 100) / 100,
    avgBonusMalus: crm.length ? Math.round((crm.reduce((sum, value) => sum + value, 0) / crm.length) * 100) / 100 : 0,
    byCoverage,
  }
}

export interface DayRow {
  day: string
  total: number
  counts: Record<ClaimStatus, number>
}

export function dailyRows(days: DailyClaimCountResponse[] | undefined, now: number): DayRow[] {
  const byDay = new Map((days ?? []).map((entry) => [entry.day, entry]))
  return Array.from({ length: PERIOD_DAYS }, (_, index) => {
    const day = isoDay(now - (PERIOD_DAYS - 1 - index) * DAY)
    const entry = byDay.get(day)
    const counts = Object.fromEntries(STATUS_ORDER.map((status) => [status, Number(entry?.byStatus?.[status] ?? 0)])) as Record<ClaimStatus, number>
    return { day, total: entry?.total ?? 0, counts }
  })
}

export function fraudDistribution(claims: ClaimResponse[]): Record<FraudLevel | 'NONE', number> {
  const result: Record<FraudLevel | 'NONE', number> = { LOW: 0, MEDIUM: 0, HIGH: 0, NONE: 0 }
  for (const claim of claims) result[snapshotOf(claim)?.fraudLevel ?? 'NONE'] += 1
  return result
}

export interface CalibrationPoint {
  claimId: string
  estimate: number
  approved: number
}

export function calibrationPoints(claims: ClaimResponse[]): CalibrationPoint[] {
  return claims.flatMap((claim) => {
    const snapshot = snapshotOf(claim)
    if (!snapshot || (claim.status !== 'APPROVED' && claim.status !== 'PAID') || claim.approvedAmount <= 0) return []
    return [{ claimId: claim.claimId, estimate: Math.round((snapshot.costMin + snapshot.costMax) / 2), approved: claim.approvedAmount }]
  })
}
