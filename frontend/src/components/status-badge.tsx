import {
  Banknote,
  CalendarX2,
  CircleCheck,
  CirclePause,
  CircleX,
  Inbox,
  MessageCircleQuestionMark,
  Search,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { ClaimStatus, PolicyStatus } from '@/api/generated/model'
import { cn } from '@/lib/utils'

interface Tone {
  icon: LucideIcon
  color: string
}

const CLAIM_TONES: Record<ClaimStatus, Tone> = {
  SUBMITTED: { icon: Inbox, color: 'var(--status-submitted)' },
  UNDER_REVIEW: { icon: Search, color: 'var(--status-review)' },
  INFO_REQUESTED: { icon: MessageCircleQuestionMark, color: 'var(--status-info)' },
  APPROVED: { icon: CircleCheck, color: 'var(--status-approved)' },
  REJECTED: { icon: CircleX, color: 'var(--status-rejected)' },
  PAID: { icon: Banknote, color: 'var(--status-paid)' },
}

const POLICY_TONES: Record<PolicyStatus, Tone> = {
  ACTIVE: { icon: CircleCheck, color: 'var(--status-approved)' },
  SUSPENDED: { icon: CirclePause, color: 'var(--status-info)' },
  EXPIRED: { icon: CalendarX2, color: 'var(--status-submitted)' },
}

function Pill({ tone, label, className }: { tone: Tone; label: string; className?: string }) {
  const Icon = tone.icon
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-sm font-medium whitespace-nowrap',
        className,
      )}
      style={{ color: tone.color, backgroundColor: `color-mix(in srgb, ${tone.color} 12%, transparent)` }}
    >
      <Icon aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={2.25} />
      {label}
    </span>
  )
}

export function ClaimStatusBadge({ status, className }: { status: ClaimStatus; className?: string }) {
  const { t } = useTranslation()
  return <Pill tone={CLAIM_TONES[status]} label={t(`claims.status.${status}`)} className={className} />
}

export function PolicyStatusBadge({ status, className }: { status: PolicyStatus; className?: string }) {
  const { t } = useTranslation()
  return <Pill tone={POLICY_TONES[status]} label={t(`policies.status.${status}`)} className={className} />
}
