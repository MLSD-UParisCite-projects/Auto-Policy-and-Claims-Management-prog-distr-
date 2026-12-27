import type { ClaimEventItem, ClaimResponse, UserInfo } from '@/api/generated/model'

export type ActorKind = 'system' | 'you' | 'customer' | 'adjuster' | 'admin'
export type Upcoming = 'review' | 'decision' | 'payment'

const ROLE_BY_ACTION: Record<string, ActorKind> = {
  submit: 'customer',
  provide_info: 'customer',
  approve: 'adjuster',
  reject: 'adjuster',
  request_info: 'adjuster',
  mark_paid: 'admin',
}

export function actorOf(event: ClaimEventItem, user: UserInfo | undefined): { kind: ActorKind; name: string } {
  if (event.actor === 'system' || event.action.startsWith('auto_')) return { kind: 'system', name: '' }
  if (user && event.actor === user.sub) return { kind: 'you', name: '' }
  const name = event.actor ? event.actor.charAt(0).toUpperCase() + event.actor.slice(1) : '—'
  return { kind: ROLE_BY_ACTION[event.action] ?? 'customer', name }
}

export function upcomingSteps(status: ClaimResponse['status']): Upcoming[] {
  switch (status) {
    case 'SUBMITTED':
    case 'INFO_REQUESTED':
      return ['review', 'decision', 'payment']
    case 'UNDER_REVIEW':
      return ['decision', 'payment']
    case 'APPROVED':
      return ['payment']
    default:
      return []
  }
}

export const sortedEvents = (claim: ClaimResponse) =>
  [...(claim.timeline ?? [])].sort((a, b) => a.at.localeCompare(b.at))

export function visibleReason(event: ClaimEventItem, actor: ActorKind, staff: boolean): string | null {
  if (!event.reason) return null
  if (staff) return event.reason
  if (actor === 'system') return null
  return event.reason.replace(/^\[rule:[^\]]+\]\s*/, '')
}

export function lastQuestion(claim: ClaimResponse): ClaimEventItem | undefined {
  return sortedEvents(claim)
    .filter((event) => event.action === 'request_info')
    .at(-1)
}
