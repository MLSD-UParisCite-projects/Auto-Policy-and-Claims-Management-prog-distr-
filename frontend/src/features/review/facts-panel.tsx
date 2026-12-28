import { useTranslation } from 'react-i18next'

import type { ClaimResponse } from '@/api/generated/model'
import { Skeleton } from '@/components/ui/skeleton'
import type { Policy } from '@/features/policies/policy'
import { formatCoefficient, formatDate, formatMoney } from '@/lib/format'

import { payableOf } from './queue'

export function FactsPanel({ claim, policy, policyPending }: { claim: ClaimResponse; policy?: Policy; policyPending: boolean }) {
  const { t, i18n } = useTranslation()
  const money = (value: number) => formatMoney(value, i18n.language)
  const computation = policy ? payableOf(claim.claimedAmount, policy.deductible, policy.coverageLimit) : null

  return (
    <div className="space-y-6">
      <section aria-labelledby="facts-title" className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 id="facts-title" className="mb-4 font-semibold">
          {t('review.facts.title')}
        </h2>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <div>
            <dt className="text-muted-foreground">{t('review.columns.customer')}</dt>
            <dd>{policy?.clientName ?? claim.clientId ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t('review.columns.vehicle')}</dt>
            <dd>
              {policy?.vehicleModel ?? '—'}
              {policy?.licensePlate && <span className="block text-muted-foreground">{policy.licensePlate}</span>}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t('claim.incident')}</dt>
            <dd>{formatDate(claim.incidentDate, i18n.language)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t('claim.declared')}</dt>
            <dd>{formatDate(claim.declarationDate, i18n.language)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t('claim.atFault')}</dt>
            <dd>{claim.atFault ? t('claim.atFaultYes') : t('claim.atFaultNo')}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t('claim.policy')}</dt>
            <dd>{claim.policyId}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-muted-foreground">{t('claim.description')}</dt>
            <dd className="whitespace-pre-line">{claim.description}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="coverage-title" className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 id="coverage-title" className="mb-4 font-semibold">
          {t('review.coverage.title')}
        </h2>
        {policyPending ? (
          <Skeleton className="h-32" />
        ) : !policy || !computation ? (
          <p className="text-sm text-muted-foreground">{t('review.coverage.unavailable')}</p>
        ) : (
          <>
            <dl className="mb-4 grid grid-cols-3 gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground">{t('review.coverage.type')}</dt>
                <dd>{policy.coverageType ? t(`policies.coverage.${policy.coverageType}`) : '—'}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t('review.coverage.limit')}</dt>
                <dd className="tabular-nums">{policy.coverageLimit > 0 ? money(policy.coverageLimit) : t('review.coverage.noLimit')}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t('review.coverage.bonusMalus')}</dt>
                <dd className="tabular-nums">{formatCoefficient(policy.bonusMalus, i18n.language)}</dd>
              </div>
            </dl>
            <table className="w-full text-sm">
              <caption className="sr-only">{t('review.payable.title')}</caption>
              <tbody className="[&_td]:py-1 [&_td:last-child]:text-right [&_td:last-child]:tabular-nums">
                <tr>
                  <td>{t('review.payable.claimed')}</td>
                  <td>{money(claim.claimedAmount)}</td>
                </tr>
                <tr>
                  <td>{t('review.payable.deductible')}</td>
                  <td>− {money(policy.deductible)}</td>
                </tr>
                {computation.capped && (
                  <tr>
                    <td>{t('review.payable.capped')}</td>
                    <td>{money(policy.coverageLimit)}</td>
                  </tr>
                )}
                <tr className="border-t font-semibold">
                  <td className="pt-2">{t('review.payable.total')}</td>
                  <td className="pt-2">{money(computation.payable)}</td>
                </tr>
              </tbody>
            </table>
          </>
        )}
      </section>
    </div>
  )
}
