import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import type { ClaimResponse } from '@/api/generated/model'
import { ClaimStatusBadge } from '@/components/status-badge'
import { formatDate, formatMoney } from '@/lib/format'

export function ClaimCard({ claim }: { claim: ClaimResponse }) {
  const { t, i18n } = useTranslation()
  return (
    <article className="relative grid gap-3 rounded-xl border bg-card p-5 shadow-sm hover:border-brand sm:grid-cols-[1fr_auto] sm:items-start">
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="font-semibold">
            <Link to="/claims/$claimId" params={{ claimId: claim.claimId }} className="after:absolute after:inset-0 after:rounded-xl">
              {claim.claimId}
            </Link>
          </h3>
          <span className="text-sm text-muted-foreground">{claim.policyId}</span>
        </div>
        <p className="line-clamp-2 text-pretty">{claim.description}</p>
        <p className="text-sm text-muted-foreground">
          {t('claims.incident', { date: formatDate(claim.incidentDate, i18n.language) })}
        </p>
      </div>
      <div className="flex flex-row-reverse items-center justify-between gap-3 sm:flex-col sm:items-end">
        <ClaimStatusBadge status={claim.status} />
        <p className="text-right">
          <span className="sr-only">{t('claims.claimed')} : </span>
          <span className="font-semibold tabular-nums">{formatMoney(claim.claimedAmount, i18n.language)}</span>
        </p>
      </div>
      <p className="border-t pt-3 text-sm text-muted-foreground sm:col-span-2">{t(`claims.next.${claim.status}`)}</p>
    </article>
  )
}

export function ClaimCardSkeleton() {
  return <div aria-hidden="true" className="h-36 animate-pulse rounded-xl border bg-muted/60" />
}
