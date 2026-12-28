import { CircleCheck, CircleX, MessageCircleQuestionMark } from 'lucide-react'
import { useId, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { TRANSITION_REASON_MAX } from '@/api/claims'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import type { Decision } from './use-decision'

const TEMPLATES = {
  reject: ['notCovered', 'inconsistent', 'beforePolicy', 'duplicate', 'excluded'],
  request_info: ['photo', 'invoice', 'report', 'circumstances'],
} as const

const ICONS = { approve: CircleCheck, reject: CircleX, request_info: MessageCircleQuestionMark }

interface Props {
  action: Decision | null
  claimId: string
  payable: string
  onOpenChange: (open: boolean) => void
  onConfirm: (action: Decision, reason?: string) => void
}

export function DecisionDialog({ action, claimId, payable, onOpenChange, onConfirm }: Props) {
  return (
    <Dialog open={action !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {action && <DecisionForm key={action} action={action} claimId={claimId} payable={payable} onCancel={() => onOpenChange(false)} onConfirm={onConfirm} />}
      </DialogContent>
    </Dialog>
  )
}

function DecisionForm({
  action,
  claimId,
  payable,
  onCancel,
  onConfirm,
}: Omit<Props, 'action' | 'onOpenChange'> & { action: Decision; onCancel: () => void }) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const fieldId = useId()
  const errorId = useId()
  const needsReason = action !== 'approve'
  const kind = action as keyof typeof TEMPLATES
  const Icon = ICONS[action]

  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    const text = reason.trim()
    if (needsReason && !text) return setError(t(`review.dialog.${action}.required`))
    if (text.length > TRANSITION_REASON_MAX) return setError(t('claim.infoTooLong', { count: TRANSITION_REASON_MAX }))
    onConfirm(action, text || undefined)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit()
  }

  const applyTemplate = (key: (typeof TEMPLATES)[typeof kind][number]) => {
    setReason(t(`review.templates.${kind}.${key}.text` as `review.templates.reject.notCovered.text`))
    setError(null)
    document.getElementById(fieldId)?.focus()
  }

  return (
    <form onSubmit={submit} noValidate>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Icon aria-hidden="true" className={cn('size-5', action === 'approve' ? 'text-[var(--status-approved)]' : action === 'reject' ? 'text-[var(--status-rejected)]' : 'text-[var(--status-info)]')} />
          {t(`review.dialog.${action}.title`, { id: claimId })}
        </DialogTitle>
        <DialogDescription>{t(`review.dialog.${action}.description`, { amount: payable })}</DialogDescription>
      </DialogHeader>

      {needsReason && (
        <div className="mt-5 space-y-3">
          <fieldset>
            <legend className="mb-2 text-sm font-medium">{t('review.dialog.templates')}</legend>
            <div className="flex flex-wrap gap-2">
              {TEMPLATES[kind].map((key) => (
                <Button key={key} type="button" variant="outline" size="sm" onClick={() => applyTemplate(key)}>
                  {t(`review.templates.${kind}.${key}.label` as `review.templates.reject.notCovered.label`)}
                </Button>
              ))}
            </div>
          </fieldset>
          <div className="space-y-1.5">
            <Label htmlFor={fieldId}>{t(`review.dialog.${action}.label`)}</Label>
            <Textarea
              id={fieldId}
              autoFocus
              rows={4}
              value={reason}
              maxLength={TRANSITION_REASON_MAX}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={(event) => {
                setReason(event.target.value)
                setError(null)
              }}
              onKeyDown={onKeyDown}
            />
            <p id={errorId} aria-live="assertive" className="min-h-5 text-sm text-destructive">
              {error}
            </p>
          </div>
        </div>
      )}

      <DialogFooter className="mt-6">
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('review.dialog.cancel')}
        </Button>
        <Button type="submit" autoFocus={!needsReason} variant={action === 'reject' ? 'destructive' : 'default'}>
          {t(`review.dialog.${action}.confirm`)}
        </Button>
      </DialogFooter>
      {needsReason && <p className="mt-3 text-right text-xs text-muted-foreground">{t('review.dialog.submitHint')}</p>}
    </form>
  )
}
