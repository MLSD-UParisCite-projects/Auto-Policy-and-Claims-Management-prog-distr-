import type { AssessmentSummary, FraudLevel, Severity } from '@/api/assessment/model'
import type { ClaimResponse, ClaimStatus } from '@/api/generated/model'
import type { Policy } from '@/features/policies/policy'

export const VIEWS = ['todo', 'waiting', 'done', 'all'] as const
export type QueueView = (typeof VIEWS)[number]

export const SORTS = ['priority', 'claimId', 'customer', 'amount', 'severity', 'fraud', 'age'] as const
export type QueueSort = (typeof SORTS)[number]

export const FRAUD_LEVELS: FraudLevel[] = ['LOW', 'MEDIUM', 'HIGH']

export const PAGE_SIZE = 10

export interface QueueSearch {
  view?: QueueView
  fraud?: FraudLevel
  sort?: QueueSort
  dir?: 'asc' | 'desc'
  page?: number
}

const VIEW_STATUSES: Record<QueueView, ClaimStatus[] | null> = {
  todo: ['UNDER_REVIEW'],
  waiting: ['INFO_REQUESTED'],
  done: ['APPROVED', 'REJECTED', 'PAID'],
  all: null,
}

const pick = <T extends string>(values: readonly T[], value: unknown): T | undefined =>
  values.includes(value as T) ? (value as T) : undefined

export function validateQueueSearch(search: Record<string, unknown>): QueueSearch {
  const page = Number(search.page)
  return {
    view: pick(VIEWS, search.view),
    fraud: pick(FRAUD_LEVELS, search.fraud),
    sort: pick(SORTS, search.sort),
    dir: pick(['asc', 'desc'] as const, search.dir),
    page: Number.isInteger(page) && page > 1 ? page : undefined,
  }
}

export interface QueueRow {
  claim: ClaimResponse
  claimId: string
  priority: 'HIGH' | 'NORMAL'
  customer: string
  vehicle: string | null
  plate: string | null
  amount: number
  severity: Severity | null
  fraudLevel: FraudLevel | null
  fraudScore: number | null
  submittedAt: string
  status: ClaimStatus
}

export function snapshotOf(claim: ClaimResponse): AssessmentSummary | null {
  const snapshot = claim.assessment as Partial<AssessmentSummary> | null | undefined
  if (!snapshot || typeof snapshot.costMin !== 'number' || typeof snapshot.costMax !== 'number') return null
  return snapshot as AssessmentSummary
}

export function toRow(claim: ClaimResponse, policy: Policy | undefined): QueueRow {
  const snapshot = snapshotOf(claim)
  return {
    claim,
    claimId: claim.claimId,
    priority: claim.priority === 'HIGH' ? 'HIGH' : 'NORMAL',
    customer: policy?.clientName ?? claim.clientId ?? '—',
    vehicle: policy?.vehicleModel ?? null,
    plate: policy?.licensePlate ?? null,
    amount: claim.claimedAmount,
    severity: snapshot?.severity ?? null,
    fraudLevel: snapshot?.fraudLevel ?? null,
    fraudScore: snapshot?.fraudScore ?? null,
    submittedAt: claim.createdAt ?? `${claim.declarationDate}T00:00:00Z`,
    status: claim.status,
  }
}

const SEVERITY_RANK: Record<Severity, number> = { minor: 1, moderate: 2, severe: 3 }

const sortValue: Record<QueueSort, (row: QueueRow) => number | string> = {
  priority: (row) => (row.priority === 'HIGH' ? 1 : 0),
  claimId: (row) => row.claimId,
  customer: (row) => row.customer.toLocaleLowerCase('fr'),
  amount: (row) => row.amount,
  severity: (row) => (row.severity ? SEVERITY_RANK[row.severity] : 0),
  fraud: (row) => row.fraudScore ?? -1,
  age: (row) => -Date.parse(row.submittedAt),
}

const compare = (a: number | string, b: number | string) =>
  typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'fr')

export function resolveSort(search: QueueSearch): { sort: QueueSort; dir: 'asc' | 'desc' } {
  const sort = search.sort ?? 'priority'
  return { sort, dir: search.dir ?? (sort === 'claimId' || sort === 'customer' ? 'asc' : 'desc') }
}

export function buildQueue(claims: ClaimResponse[], policies: Map<string, Policy>, search: QueueSearch): QueueRow[] {
  const statuses = VIEW_STATUSES[search.view ?? 'todo']
  const { sort, dir } = resolveSort(search)
  const sign = dir === 'asc' ? 1 : -1
  return claims
    .filter((claim) => !statuses || statuses.includes(claim.status))
    .map((claim) => toRow(claim, policies.get(claim.policyId)))
    .filter((row) => !search.fraud || row.fraudLevel === search.fraud)
    .sort(
      (a, b) =>
        sign * compare(sortValue[sort](a), sortValue[sort](b)) ||
        compare(sortValue.age(b), sortValue.age(a)) ||
        compare(a.claimId, b.claimId),
    )
}

export function viewCounts(claims: ClaimResponse[]): Record<QueueView, number> {
  const count = (view: QueueView) => claims.filter((claim) => VIEW_STATUSES[view]?.includes(claim.status) ?? true).length
  return { todo: count('todo'), waiting: count('waiting'), done: count('done'), all: claims.length }
}

export function viewFor(status: ClaimStatus): QueueView {
  return (VIEWS.find((view) => VIEW_STATUSES[view]?.includes(status)) ?? 'all') as QueueView
}

export function pageOf<T>(rows: T[], page: number): { rows: T[]; page: number; pageCount: number } {
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const current = Math.min(Math.max(1, page), pageCount)
  return { rows: rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE), page: current, pageCount }
}

export type SlaTone = 'ok' | 'warn' | 'late'

export function slaOf(submittedAt: string, now: number): { hours: number; tone: SlaTone } {
  const hours = Math.max(0, (now - Date.parse(submittedAt)) / 3_600_000)
  return { hours, tone: hours >= 48 ? 'late' : hours >= 24 ? 'warn' : 'ok' }
}

export function formatAge(hours: number, language: string): string {
  const en = language.startsWith('en')
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`
  if (hours < 24) return `${Math.floor(hours)} h`
  const days = Math.floor(hours / 24)
  const rest = Math.floor(hours % 24)
  return `${days} ${en ? 'd' : 'j'}${rest ? ` ${rest} h` : ''}`
}

export function payableOf(claimed: number, deductible: number, limit: number) {
  const afterDeductible = Math.max(0, claimed - deductible)
  const capped = limit > 0 && afterDeductible > limit
  return { afterDeductible, capped, payable: Math.round((capped ? limit : afterDeductible) * 100) / 100 }
}

export function neighbours(rows: QueueRow[], claimId: string): { previous?: string; next?: string; position: number } {
  const index = rows.findIndex((row) => row.claimId === claimId)
  if (index === -1) return { next: rows[0]?.claimId, position: -1 }
  return { previous: rows[index - 1]?.claimId, next: rows[index + 1]?.claimId, position: index }
}

export type Recommendation = 'approve' | 'review' | 'investigate'

export function recommend(snapshot: AssessmentSummary | null, claimed: number): Recommendation {
  if (!snapshot) return 'review'
  if (snapshot.fraudLevel === 'HIGH') return 'investigate'
  const withinRange = claimed <= snapshot.costMax * 1.1
  if (snapshot.fraudLevel === 'LOW' && snapshot.aiConsistent && withinRange && !snapshot.needsHumanReview) return 'approve'
  return 'review'
}
