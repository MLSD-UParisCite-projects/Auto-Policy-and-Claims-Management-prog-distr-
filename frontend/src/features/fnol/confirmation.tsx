import { Link } from '@tanstack/react-router'
import { CircleCheck, CircleDot, Circle } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import type { ClaimResponse } from '@/api/generated/model'
import { ClaimStatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'

type StepState = 'done' | 'current' | 'upcoming'

export function Confirmation({ claim }: { claim: ClaimResponse }) {
  const { t } = useTranslation()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  const approved = claim.status === 'APPROVED' || claim.status === 'PAID'
  const steps: [string, StepState][] = approved
    ? [
        [t('fnol.nextSteps.received'), 'done'],
        [t('fnol.nextSteps.approved'), 'done'],
        [t('fnol.nextSteps.payment'), 'current'],
      ]
    : [
        [t('fnol.nextSteps.received'), 'done'],
        [t('fnol.nextSteps.review'), 'current'],
        [t('fnol.nextSteps.decision'), 'upcoming'],
      ]
  const icons = { done: CircleCheck, current: CircleDot, upcoming: Circle }
  return (
    <section className="mx-auto max-w-xl space-y-6 rounded-xl border bg-card p-6 shadow-sm sm:p-8">
      <div className="space-y-2">
        <CircleCheck aria-hidden="true" className="size-10 text-[var(--status-approved)]" />
        <h2 ref={heading} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
          {t('fnol.doneTitle')}
        </h2>
        <p className="font-medium">{t('fnol.doneNumber', { id: claim.claimId })}</p>
        <div className="flex flex-wrap items-center gap-3">
          <ClaimStatusBadge status={claim.status} />
          <p className="text-muted-foreground">{approved ? t('fnol.doneApproved') : t('fnol.doneReview')}</p>
        </div>
      </div>
      <div>
        <h3 className="mb-3 font-semibold">{t('fnol.nextTitle')}</h3>
        <ol className="space-y-3">
          {steps.map(([label, state]) => {
            const Icon = icons[state]
            return (
              <li key={label} aria-current={state === 'current' ? 'step' : undefined} className="flex items-start gap-3">
                <Icon
                  aria-hidden="true"
                  className={`mt-0.5 size-5 shrink-0 ${state === 'done' ? 'text-[var(--status-approved)]' : state === 'current' ? 'text-brand' : 'text-muted-foreground'}`}
                />
                <span className={state === 'upcoming' ? 'text-muted-foreground' : ''}>{label}</span>
              </li>
            )
          })}
        </ol>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button asChild>
          <Link to="/claims">{t('fnol.track')}</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/home">{t('fnol.home')}</Link>
        </Button>
      </div>
    </section>
  )
}
