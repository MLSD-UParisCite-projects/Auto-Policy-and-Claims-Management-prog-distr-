import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useEffect, useRef, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

interface StepFrameProps {
  title: string
  hint?: string
  onSubmit: () => void
  onBack?: () => void
  submitLabel?: string
  submitIcon?: ReactNode
  submitDisabled?: boolean
  children: ReactNode
}

export function StepFrame({ title, hint, onSubmit, onBack, submitLabel, submitIcon, submitDisabled, children }: StepFrameProps) {
  const { t } = useTranslation()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSubmit()
  }
  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">
          {title}
        </h2>
        {hint && <p className="mt-1.5 text-muted-foreground">{hint}</p>}
      </div>
      {children}
      <div className="flex flex-col-reverse gap-3 border-t pt-5 sm:flex-row sm:justify-between">
        {onBack ? (
          <Button type="button" variant="ghost" onClick={onBack}>
            <ArrowLeft aria-hidden="true" />
            {t('fnol.back')}
          </Button>
        ) : (
          <span />
        )}
        <Button type="submit" size="lg" disabled={submitDisabled}>
          {submitLabel ?? t('fnol.next')}
          {submitIcon ?? <ArrowRight aria-hidden="true" />}
        </Button>
      </div>
    </form>
  )
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return (
    <p id={id} className="text-sm text-destructive">
      {message}
    </p>
  )
}
