import { useQueryClient } from '@tanstack/react-query'
import { CircleAlert, ImagePlus, LoaderCircle, MessageCircleQuestionMark, Send } from 'lucide-react'
import { useId, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { createAssessment } from '@/api/assessment/endpoints/assessments/assessments'
import { TRANSITION_REASON_MAX, transitionClaim } from '@/api/claims'
import { getGetClaimQueryKey, getListClaimsQueryKey } from '@/api/generated/endpoints/claims/claims'
import type { ClaimResponse } from '@/api/generated/model'
import { ApiError } from '@/api/http'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { compressImage } from '@/lib/compress-image'

import { lastQuestion } from './timeline'

const ANSWER_MAX = TRANSITION_REASON_MAX - 80

export function ProvideInfoForm({ claim }: { claim: ClaimResponse }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const ids = { answer: useId(), photos: useId() }
  const fileInput = useRef<HTMLInputElement>(null)
  const [answer, setAnswer] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string>()
  const [failure, setFailure] = useState<unknown>(null)
  const [sending, setSending] = useState(false)
  const question = lastQuestion(claim)
  const asker = question?.actor ? question.actor.charAt(0).toUpperCase() + question.actor.slice(1) : ''

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const text = answer.trim()
    if (!text) return setError(t('claim.infoRequired'))
    if (text.length > ANSWER_MAX) return setError(t('claim.infoTooLong', { count: ANSWER_MAX }))
    setSending(true)
    setFailure(null)
    try {
      let reason = text
      if (files.length > 0) {
        const photos = await Promise.all(files.map((file) => compressImage(file)))
        const assessment = await createAssessment({ photos, description: text })
        reason = `${text}\n\n${t('claim.infoPhotoReference', { id: assessment.assessmentId })}`
      }
      const updated = await transitionClaim(claim.claimId, 'provide_info', reason)
      queryClient.setQueryData(getGetClaimQueryKey(claim.claimId), updated)
      void queryClient.invalidateQueries({ queryKey: getListClaimsQueryKey() })
      toast.success(t('claim.infoSent'))
    } catch (caught) {
      setFailure(caught)
    } finally {
      setSending(false)
    }
  }

  return (
    <section aria-labelledby="info-title" className="rounded-xl border border-[var(--status-info)]/50 bg-card p-5 shadow-sm sm:p-6">
      <h2 id="info-title" className="flex items-center gap-2 font-semibold">
        <MessageCircleQuestionMark aria-hidden="true" className="size-5 text-[var(--status-info)]" />
        {t('claim.infoTitle')}
      </h2>
      {question?.reason && (
        <p className="mt-2 text-pretty">{t('claim.infoQuestion', { name: asker, question: question.reason })}</p>
      )}
      <form onSubmit={(event) => void submit(event)} noValidate className="mt-4 space-y-4">
        <div className="space-y-2">
          <Label htmlFor={ids.answer}>{t('claim.infoAnswer')}</Label>
          <Textarea
            id={ids.answer}
            rows={4}
            value={answer}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${ids.answer}-error` : undefined}
            onChange={(event) => {
              setAnswer(event.target.value)
              setError(undefined)
            }}
          />
          {error && (
            <p id={`${ids.answer}-error`} className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <div className="space-y-2">
          <input
            ref={fileInput}
            id={ids.photos}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              setFiles([...(event.target.files ?? [])].slice(0, 6))
              event.target.value = ''
            }}
          />
          <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
            <ImagePlus aria-hidden="true" />
            {t('claim.infoPhotos')}
          </Button>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {files.length > 0 ? t('claim.infoPhotosCount', { count: files.length }) : t('claim.infoPhotosHint')}
          </p>
        </div>
        {failure !== null && (
          <Alert variant="destructive" role="alert">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>{t('claim.infoFailed')}</AlertTitle>
            <AlertDescription>{failure instanceof ApiError ? failure.message : t('errors.network')}</AlertDescription>
          </Alert>
        )}
        <Button type="submit" disabled={sending}>
          {sending ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : <Send aria-hidden="true" />}
          {sending ? t('claim.infoSending') : t('claim.infoSend')}
        </Button>
      </form>
    </section>
  )
}
