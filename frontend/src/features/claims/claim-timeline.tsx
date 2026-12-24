import { format, parseISO } from 'date-fns'
import { enGB, fr } from 'date-fns/locale'
import { Banknote, Circle, CircleCheck, CircleX, Inbox, MessageCircleQuestionMark, Search, Send, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { ClaimResponse, ClaimStatus, UserInfo } from '@/api/generated/model'
import { cn } from '@/lib/utils'

import { actorOf, sortedEvents, upcomingSteps, visibleReason } from './timeline'

const STATUS_ICON: Record<ClaimStatus, LucideIcon> = {
  SUBMITTED: Inbox,
  UNDER_REVIEW: Search,
  INFO_REQUESTED: MessageCircleQuestionMark,
  APPROVED: CircleCheck,
  REJECTED: CircleX,
  PAID: Banknote,
}

const STATUS_TONE: Record<ClaimStatus, string> = {
  SUBMITTED: 'var(--status-submitted)',
  UNDER_REVIEW: 'var(--status-review)',
  INFO_REQUESTED: 'var(--status-info)',
  APPROVED: 'var(--status-approved)',
  REJECTED: 'var(--status-rejected)',
  PAID: 'var(--status-paid)',
}

type ActionKey = 'submit' | 'auto_approve' | 'auto_reject' | 'auto_review' | 'approve' | 'reject' | 'request_info' | 'provide_info' | 'mark_paid'

export function ClaimTimeline({ claim, user }: { claim: ClaimResponse; user: UserInfo | undefined }) {
  const { t, i18n } = useTranslation()
  const staff = user?.role === 'adjuster' || user?.role === 'admin'
  const events = sortedEvents(claim)
  const upcoming = upcomingSteps(claim.status)
  const when = (value: string) =>
    format(parseISO(value), i18n.language.startsWith('en') ? 'd MMM yyyy, HH:mm' : 'd MMM yyyy, HH:mm', {
      locale: i18n.language.startsWith('en') ? enGB : fr,
    })

  return (
    <ol className="relative">
      {events.map((event, index) => {
        const current = index === events.length - 1
        const Icon = event.action === 'provide_info' ? Send : STATUS_ICON[event.to]
        const actor = actorOf(event, user)
        const reason = visibleReason(event, actor.kind, staff)
        const label = t(`claim.actions.${event.action as ActionKey}`, { defaultValue: t(`claims.status.${event.to}`) })
        return (
          <li key={`${event.at}-${index}`} aria-current={current ? 'step' : undefined} className="relative flex gap-4 pb-6">
            <span aria-hidden="true" className="absolute top-8 bottom-0 left-4 w-px bg-border" />
            <span
              className={cn('relative z-10 grid size-8 shrink-0 place-items-center rounded-full border-2 bg-card', current && 'ring-4')}
              style={{ borderColor: STATUS_TONE[event.to], color: STATUS_TONE[event.to], ['--tw-ring-color' as string]: `color-mix(in srgb, ${STATUS_TONE[event.to]} 20%, transparent)` }}
            >
              <Icon aria-hidden="true" className="size-4" strokeWidth={2.25} />
            </span>
            <div className="min-w-0 pt-1">
              <p className={cn('font-medium', current && 'text-foreground')}>{label}</p>
              <p className="text-sm text-muted-foreground">
                {t(`claim.actors.${actor.kind}`, { name: actor.name })} · <time dateTime={event.at}>{when(event.at)}</time>
              </p>
              {reason && <p className="mt-1.5 rounded-lg bg-muted px-3 py-2 text-sm whitespace-pre-line">{reason}</p>}
            </div>
          </li>
        )
      })}
      {upcoming.map((step, index) => (
        <li key={step} className="relative flex gap-4 pb-6 last:pb-0">
          {index < upcoming.length - 1 && <span aria-hidden="true" className="absolute top-8 bottom-0 left-4 w-px border-l border-dashed" />}
          <span className="relative z-10 grid size-8 shrink-0 place-items-center rounded-full border-2 border-dashed bg-card text-muted-foreground">
            <Circle aria-hidden="true" className="size-3" />
          </span>
          <p className="pt-1.5 text-muted-foreground">{t(`claim.upcoming.${step}`)}</p>
        </li>
      ))}
    </ol>
  )
}
