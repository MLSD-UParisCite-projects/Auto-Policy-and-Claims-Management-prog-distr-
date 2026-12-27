import { CircleAlert, Info, LoaderCircle, RefreshCw, Send, TriangleAlert } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { AssessmentResponse } from '@/api/assessment/model'
import { ApiError } from '@/api/http'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import type { Policy } from '@/features/policies/policy'
import { formatDate, formatMoney } from '@/lib/format'

import type { Draft } from './draft'
import { FieldError, StepFrame } from './step-frame'

export type PreAssessment =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'error'; error: unknown }
  | { status: 'done'; data: AssessmentResponse }

type QualityKey = 'too_dark' | 'low_resolution' | 'blurry' | 'other'
const QUALITY = new Set<QualityKey>(['too_dark', 'low_resolution', 'blurry'])

interface ReviewStepProps {
  draft: Draft
  policy: Policy
  photoCount: number
  pre: PreAssessment
  submitting: boolean
  submitError: unknown
  onRetryAssessment: () => void
  onAmountChange: (value: string) => void
  onRetakePhotos: () => void
  onBack: () => void
  onSubmit: () => void
}

function AiCard({ pre, deductible, onRetry, onRetakePhotos }: { pre: PreAssessment; deductible: number; onRetry: () => void; onRetakePhotos: () => void }) {
  const { t, i18n } = useTranslation()
  const money = (value: number) => formatMoney(value, i18n.language)
  return (
    <section aria-labelledby="ai-title" className="rounded-xl border bg-card p-5 shadow-sm">
      <h3 id="ai-title" className="font-semibold">
        {t('fnol.aiTitle')}
      </h3>
      <div aria-live="polite" className="mt-3 space-y-3">
        {(pre.status === 'pending' || pre.status === 'idle') && (
          <>
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
              {t('fnol.aiPending')}
            </p>
            <Skeleton aria-hidden="true" className="h-16 w-full" />
          </>
        )}
        {pre.status === 'error' && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">{t('fnol.aiFailed')}</p>
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
              <RefreshCw aria-hidden="true" />
              {t('fnol.aiRetry')}
            </Button>
          </div>
        )}
        {pre.status === 'done' && (
          <>
            <p className="font-medium">{t(`fnol.severity.${pre.data.assessment.overallSeverity}`)}</p>
            <ul className="flex flex-wrap gap-2" aria-label={t('fnol.aiTitle')}>
              {pre.data.assessment.damagedParts.map((part) => (
                <li key={part.part} className="rounded-full bg-secondary px-3 py-1 text-sm">
                  {t(`fnol.parts.${part.part}`)}
                </li>
              ))}
            </ul>
            <p className="tabular-nums">
              {t('fnol.estimate', {
                min: money(pre.data.assessment.estimatedCostMinEur),
                max: money(pre.data.assessment.estimatedCostMaxEur),
              })}
            </p>
            <p className="text-sm text-muted-foreground tabular-nums">
              {t('fnol.payable', {
                min: money(Math.max(0, pre.data.assessment.estimatedCostMinEur - deductible)),
                max: money(Math.max(0, pre.data.assessment.estimatedCostMaxEur - deductible)),
                deductible: money(deductible),
              })}
            </p>
            {pre.data.assessment.imageQualityIssues.length > 0 && (
              <div className="rounded-lg border border-[var(--status-info)]/40 p-3">
                <ul className="space-y-1 text-sm">
                  {pre.data.assessment.imageQualityIssues.map((issue) => (
                    <li key={issue} className="flex items-start gap-2">
                      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--status-info)]" />
                      {t(`fnol.quality.${QUALITY.has(issue as QualityKey) ? (issue as QualityKey) : 'other'}`)}
                    </li>
                  ))}
                </ul>
                <Button type="button" variant="link" className="mt-1 h-auto px-0" onClick={onRetakePhotos}>
                  {t('fnol.retakePhotos')}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
      <p className="mt-4 flex items-start gap-2 border-t pt-3 text-sm text-muted-foreground">
        <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {t('fnol.aiDisclaimer')}
      </p>
    </section>
  )
}

export function ReviewStep(props: ReviewStepProps) {
  const { draft, policy, photoCount, pre, submitting, submitError, onRetryAssessment, onAmountChange, onRetakePhotos, onBack, onSubmit } = props
  const { t, i18n } = useTranslation()
  const amountId = useId()
  const [amountError, setAmountError] = useState<string>()
  const amount = Number(draft.claimedAmount)
  const aboveLimit = policy.coverageLimit > 0 && amount > policy.coverageLimit
  const validAmount = draft.claimedAmount.trim() !== '' && Number.isFinite(amount) && amount > 0
  const submit = () => {
    if (!validAmount) {
      setAmountError(t('fnol.amountInvalid'))
      document.getElementById(amountId)?.focus()
      return
    }
    onSubmit()
  }
  const failure = submitError instanceof ApiError ? submitError.message : submitError ? t('errors.network') : null

  return (
    <StepFrame
      title={t('fnol.reviewTitle')}
      onBack={onBack}
      onSubmit={submit}
      submitDisabled={submitting}
      submitLabel={submitting ? t('fnol.submitting') : t('fnol.submit')}
      submitIcon={submitting ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : <Send aria-hidden="true" />}
    >
      <AiCard pre={pre} deductible={policy.deductible} onRetry={onRetryAssessment} onRetakePhotos={onRetakePhotos} />

      <div className="space-y-2">
        <Label htmlFor={amountId}>{t('fnol.amount')}</Label>
        <Input
          id={amountId}
          inputMode="decimal"
          className="max-w-48 tabular-nums"
          value={draft.claimedAmount}
          aria-invalid={amountError ? true : undefined}
          aria-describedby={`${amountId}-help${amountError ? ` ${amountId}-error` : ''}${aboveLimit ? ` ${amountId}-limit` : ''}`}
          onChange={(event) => {
            onAmountChange(event.target.value.replace(',', '.'))
            setAmountError(undefined)
          }}
          onBlur={() => !validAmount && setAmountError(t('fnol.amountInvalid'))}
        />
        <p id={`${amountId}-help`} className="text-sm text-muted-foreground">
          {t('fnol.amountHelp')}
        </p>
        <FieldError id={`${amountId}-error`} message={amountError} />
        {aboveLimit && (
          <p id={`${amountId}-limit`} className="text-sm text-[var(--status-info)]">
            {t('fnol.amountAboveLimit', { limit: formatMoney(policy.coverageLimit, i18n.language) })}
          </p>
        )}
      </div>

      <section aria-labelledby="summary-title" className="rounded-xl border p-5">
        <h3 id="summary-title" className="mb-3 font-semibold">
          {t('fnol.summaryTitle')}
        </h3>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">{t('fnol.steps.policy')}</dt>
            <dd>{[policy.vehicleModel, policy.licensePlate].filter(Boolean).join(' · ') || policy.policyId}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t('fnol.date')}</dt>
            <dd>
              {draft.incidentDate ? formatDate(draft.incidentDate, i18n.language) : '—'}
              {draft.incidentTime ? `, ${draft.incidentTime}` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t('fnol.atFault')}</dt>
            <dd>{draft.atFault ? t('fnol.yes') : t('fnol.no')}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t('fnol.steps.photos')}</dt>
            <dd>{photoCount}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-muted-foreground">{t('fnol.description')}</dt>
            <dd className="whitespace-pre-line">{draft.description}</dd>
          </div>
        </dl>
      </section>

      {failure && (
        <Alert variant="destructive" role="alert">
          <CircleAlert aria-hidden="true" />
          <AlertTitle>{t('fnol.submitFailed')}</AlertTitle>
          <AlertDescription>
            <p>{failure}</p>
            <p>{t('fnol.submitRetry')}</p>
          </AlertDescription>
        </Alert>
      )}
    </StepFrame>
  )
}
