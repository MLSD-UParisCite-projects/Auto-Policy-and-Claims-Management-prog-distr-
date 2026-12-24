import { useQueryClient } from '@tanstack/react-query'
import { Info } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { createAssessment } from '@/api/assessment/endpoints/assessments/assessments'
import type { AssessmentResponse } from '@/api/assessment/model'
import { createClaim, type ClaimCreateBody } from '@/api/claims'
import { getListClaimsQueryKey } from '@/api/generated/endpoints/claims/claims'
import type { ClaimResponse } from '@/api/generated/model'
import { ApiError } from '@/api/http'
import { useGetAll } from '@/api/policy/endpoints/policies/policies'
import { PageHeader, QueryError } from '@/components/query-state'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { selectPolicyPage } from '@/features/policies/policy'
import { cn } from '@/lib/utils'

import { Confirmation } from './confirmation'
import { clearDraft, emptyDraft, hasProgress, loadDraft, photoSignature, saveDraft, STEPS, type Draft, type Photo } from './draft'
import { IncidentStep } from './incident-step'
import { PhotosStep } from './photos-step'
import { PolicyStep } from './policy-step'
import { ReviewStep, type PreAssessment } from './review-step'

const ANALYSIS_DELAY = 800

function Stepper({ current }: { current: number }) {
  const { t } = useTranslation()
  return (
    <nav aria-label={t('fnol.progress', { current: current + 1, total: STEPS.length })} className="mb-6">
      <p className="mb-2 text-sm font-medium">{t('fnol.progress', { current: current + 1, total: STEPS.length })}</p>
      <div aria-hidden="true" className="h-1.5 rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${((current + 1) / STEPS.length) * 100}%` }} />
      </div>
      <ol className="mt-3 hidden gap-2 text-sm sm:flex">
        {STEPS.map((step, index) => (
          <li
            key={step}
            aria-current={index === current ? 'step' : undefined}
            className={cn('flex-1', index === current ? 'font-medium text-foreground' : 'text-muted-foreground')}
          >
            {index + 1}. {t(`fnol.steps.${step}`)}
          </li>
        ))}
      </ol>
    </nav>
  )
}

export function ClaimWizard() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [initial] = useState(() => loadDraft())
  const [draft, setDraft] = useState<Draft>(() => initial ?? emptyDraft())
  const [restored, setRestored] = useState(() => (initial ? hasProgress(initial) : false))
  const [photos, setPhotos] = useState<Photo[]>([])
  const [pre, setPre] = useState<PreAssessment>({ status: 'idle' })
  const [preKey, setPreKey] = useState<string | null>(null)
  const [created, setCreated] = useState<ClaimResponse | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<unknown>(null)
  const inFlight = useRef(false)
  const finalAssessment = useRef<{ signature: string; id: string } | null>(null)

  const policies = useGetAll(undefined, selectPolicyPage)
  const active = useMemo(() => (policies.data?.items ?? []).filter((policy) => policy.status === 'ACTIVE'), [policies.data])
  const policyId = draft.policyId ?? (active.length === 1 ? active[0].policyId : null)
  const policy = active.find((item) => item.policyId === policyId) ?? null

  const update = useCallback((changes: Partial<Draft>) => setDraft((current) => ({ ...current, ...changes })), [])
  useEffect(() => {
    if (!created) saveDraft(draft)
  }, [draft, created])

  const description = draft.description.trim()
  const analysisKey = photos.length > 0 && description.length >= 10 && policyId ? `${photoSignature(photos)}|${description}|${policyId}` : null

  const runPreAssessment = useCallback(async () => {
    if (!analysisKey || !policyId) return
    setPreKey(analysisKey)
    setPre({ status: 'pending' })
    try {
      const data = await createAssessment({ photos: photos.map((photo) => photo.file), description })
      setPre({ status: 'done', data })
      setDraft((current) =>
        current.claimedAmount.trim() === ''
          ? { ...current, claimedAmount: String(Math.round((data.assessment.estimatedCostMinEur + data.assessment.estimatedCostMaxEur) / 2)) }
          : current,
      )
    } catch (error) {
      setPre({ status: 'error', error })
    }
  }, [analysisKey, description, policyId, photos])

  useEffect(() => {
    if (!analysisKey || analysisKey === preKey || draft.step < 2) return
    const timer = setTimeout(() => void runPreAssessment(), ANALYSIS_DELAY)
    return () => clearTimeout(timer)
  }, [analysisKey, preKey, draft.step, runPreAssessment])

  const composedDescription = () =>
    draft.incidentTime ? `${description}\n\n${t('fnol.timeLine', { time: draft.incidentTime })}` : description

  const submit = async () => {
    if (inFlight.current || !policyId || draft.atFault === null) return
    inFlight.current = true
    setSubmitting(true)
    setSubmitError(null)
    try {
      const amount = Number(draft.claimedAmount)
      const signature = JSON.stringify([policyId, draft.incidentDate, draft.incidentTime, draft.atFault, description, amount, photoSignature(photos)])
      let attempt = draft.attempt?.signature === signature ? draft.attempt : null
      if (!attempt) {
        let assessmentId: string | null = null
        if (photos.length > 0) {
          if (finalAssessment.current?.signature === signature) {
            assessmentId = finalAssessment.current.id
          } else {
            try {
              const final: AssessmentResponse = await createAssessment({
                photos: photos.map((photo) => photo.file),
                description,
                policyId: policyId,
                incidentDate: draft.incidentDate,
                claimedAmount: amount,
              })
              assessmentId = final.assessmentId
              finalAssessment.current = { signature, id: assessmentId }
            } catch (error) {
              if (error instanceof ApiError && error.status < 500 && error.status !== 429) throw error
            }
          }
        }
        const body: ClaimCreateBody = {
          policyId: policyId,
          incidentDate: draft.incidentDate,
          description: composedDescription(),
          claimedAmount: amount,
          atFault: draft.atFault,
          assessmentId,
        }
        attempt = { signature, key: crypto.randomUUID(), body }
        const next = { ...draft, policyId, attempt }
        saveDraft(next)
        setDraft(next)
      }
      const claim = await createClaim(attempt.body, attempt.key)
      clearDraft()
      photos.forEach((photo) => URL.revokeObjectURL(photo.url))
      setCreated(claim)
      void queryClient.invalidateQueries({ queryKey: getListClaimsQueryKey() })
    } catch (error) {
      setSubmitError(error)
    } finally {
      inFlight.current = false
      setSubmitting(false)
    }
  }

  const restart = () => {
    clearDraft()
    photos.forEach((photo) => URL.revokeObjectURL(photo.url))
    setPhotos([])
    setPre({ status: 'idle' })
    setPreKey(null)
    finalAssessment.current = null
    setDraft(emptyDraft())
    setRestored(false)
  }

  const go = (step: number) => {
    update({ step })
    window.scrollTo({ top: 0 })
  }

  if (created) {
    return (
      <>
        <PageHeader title={t('fnol.title')} />
        <Confirmation claim={created} />
      </>
    )
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t('fnol.title')} />
      {restored && (
        <div role="status" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-secondary p-4 text-sm">
          <p className="flex items-start gap-2">
            <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>
              {t('fnol.restored')} {draft.step >= 2 && photos.length === 0 && t('fnol.restoredPhotos')}
            </span>
          </p>
          <Button type="button" variant="outline" size="sm" onClick={restart}>
            {t('fnol.restart')}
          </Button>
        </div>
      )}
      <Stepper current={draft.step} />
      {policies.isPending && <Skeleton aria-hidden="true" className="h-64 w-full rounded-xl" />}
      {policies.isError && <QueryError error={policies.error} onRetry={() => void policies.refetch()} />}
      {policies.isSuccess && (
        <div key={draft.step}>
          {(draft.step === 0 || !policy) && (
            <PolicyStep policies={active} selected={policyId} onSelect={(policyId) => update({ policyId })} onNext={() => go(1)} />
          )}
          {draft.step === 1 && policy && (
            <IncidentStep draft={draft} policyStart={policy.startDate} onChange={update} onBack={() => go(0)} onNext={() => go(2)} />
          )}
          {draft.step === 2 && policy && (
            <PhotosStep
              photos={photos}
              analysing={pre.status === 'pending'}
              analysed={pre.status === 'done' && preKey === analysisKey}
              onChange={setPhotos}
              onBack={() => go(1)}
              onNext={() => go(3)}
            />
          )}
          {draft.step === 3 && policy && (
            <ReviewStep
              draft={draft}
              policy={policy}
              photoCount={photos.length}
              pre={photos.length === 0 ? { status: 'error', error: null } : pre}
              submitting={submitting}
              submitError={submitError}
              onRetryAssessment={() => void runPreAssessment()}
              onAmountChange={(claimedAmount) => update({ claimedAmount })}
              onRetakePhotos={() => go(2)}
              onBack={() => go(2)}
              onSubmit={() => void submit()}
            />
          )}
        </div>
      )}
    </div>
  )
}
