import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CLAIM_DESCRIPTION_MAX, CLAIM_DESCRIPTION_MIN } from '@/api/claims'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import { todayIso, type Draft } from './draft'
import { FieldError, StepFrame } from './step-frame'

export const DESCRIPTION_MAX = CLAIM_DESCRIPTION_MAX - 60

type Field = 'incidentDate' | 'atFault' | 'description'
type Errors = Partial<Record<Field, string>>

interface IncidentStepProps {
  draft: Draft
  policyStart?: string | null
  onChange: (changes: Partial<Draft>) => void
  onBack: () => void
  onNext: () => void
}

const PROMPTS = ['where', 'what', 'injured'] as const

export function IncidentStep({ draft, policyStart, onChange, onBack, onNext }: IncidentStepProps) {
  const { t } = useTranslation()
  const ids = { date: useId(), time: useId(), fault: useId(), description: useId(), count: useId(), help: useId() }
  const [errors, setErrors] = useState<Errors>({})
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({})
  const descriptionRef = useRef<HTMLTextAreaElement>(null)
  const today = todayIso()

  const validate = (field: Field, values: Draft = draft): string | undefined => {
    if (field === 'incidentDate') {
      if (!values.incidentDate) return t('fnol.dateRequired')
      if (values.incidentDate > today) return t('fnol.dateFuture')
    }
    if (field === 'atFault' && values.atFault === null) return t('fnol.atFaultRequired')
    if (field === 'description') {
      const length = values.description.trim().length
      if (length < CLAIM_DESCRIPTION_MIN) return t('fnol.descriptionTooShort', { count: CLAIM_DESCRIPTION_MIN })
      if (values.description.length > DESCRIPTION_MAX) return t('fnol.descriptionTooLong', { count: DESCRIPTION_MAX })
    }
    return undefined
  }

  const update = (field: Field, changes: Partial<Draft>) => {
    onChange(changes)
    if (touched[field]) setErrors((current) => ({ ...current, [field]: validate(field, { ...draft, ...changes }) }))
  }
  const blur = (field: Field) => {
    setTouched((current) => ({ ...current, [field]: true }))
    setErrors((current) => ({ ...current, [field]: validate(field) }))
  }
  const submit = () => {
    const next: Errors = { incidentDate: validate('incidentDate'), atFault: validate('atFault'), description: validate('description') }
    setErrors(next)
    setTouched({ incidentDate: true, atFault: true, description: true })
    const firstInvalid = (['incidentDate', 'atFault', 'description'] as Field[]).find((field) => next[field])
    if (!firstInvalid) return onNext()
    const target = { incidentDate: ids.date, atFault: `${ids.fault}-yes`, description: ids.description }[firstInvalid]
    document.getElementById(target)?.focus()
  }
  const insertPrompt = (prompt: (typeof PROMPTS)[number]) => {
    const text = t(`fnol.promptText.${prompt}`)
    const separator = draft.description && !draft.description.endsWith('\n') ? '\n' : ''
    update('description', { description: `${draft.description}${separator}${text}` })
    descriptionRef.current?.focus()
    requestAnimationFrame(() => {
      const element = descriptionRef.current
      if (element) element.setSelectionRange(element.value.length, element.value.length)
    })
  }
  const beforePolicy = Boolean(policyStart && draft.incidentDate && draft.incidentDate < policyStart)

  return (
    <StepFrame title={t('fnol.incidentTitle')} onSubmit={submit} onBack={onBack}>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={ids.date}>{t('fnol.date')}</Label>
          <Input
            id={ids.date}
            type="date"
            max={today}
            value={draft.incidentDate}
            aria-invalid={errors.incidentDate ? true : undefined}
            aria-describedby={errors.incidentDate ? `${ids.date}-error` : beforePolicy ? `${ids.date}-warning` : undefined}
            onChange={(event) => update('incidentDate', { incidentDate: event.target.value })}
            onBlur={() => blur('incidentDate')}
          />
          <FieldError id={`${ids.date}-error`} message={errors.incidentDate} />
          {!errors.incidentDate && beforePolicy && (
            <p id={`${ids.date}-warning`} className="text-sm text-[var(--status-info)]">
              {t('fnol.dateBeforePolicy')}
            </p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor={ids.time}>{t('fnol.time')}</Label>
          <Input id={ids.time} type="time" value={draft.incidentTime} onChange={(event) => onChange({ incidentTime: event.target.value })} />
        </div>
      </div>

      <fieldset className="space-y-3" aria-describedby={`${ids.fault}-help${errors.atFault ? ` ${ids.fault}-error` : ''}`}>
        <legend className="text-sm font-medium">{t('fnol.atFault')}</legend>
        <p id={`${ids.fault}-help`} className="text-sm text-muted-foreground">
          {t('fnol.atFaultHelp')}
        </p>
        <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
          {([true, false] as const).map((value) => (
            <label
              key={String(value)}
              className={cn(
                'flex cursor-pointer items-center justify-center gap-2 rounded-lg border bg-card px-4 py-3 font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                draft.atFault === value && 'border-brand bg-[color-mix(in_srgb,var(--brand)_8%,var(--surface))]',
              )}
            >
              <input
                id={`${ids.fault}-${value ? 'yes' : 'no'}`}
                type="radio"
                name="atFault"
                checked={draft.atFault === value}
                onChange={() => update('atFault', { atFault: value })}
                onBlur={() => blur('atFault')}
                className="size-4 accent-[var(--brand)]"
              />
              {value ? t('fnol.yes') : t('fnol.no')}
            </label>
          ))}
        </div>
        <FieldError id={`${ids.fault}-error`} message={errors.atFault} />
      </fieldset>

      <div className="space-y-2">
        <Label htmlFor={ids.description}>{t('fnol.description')}</Label>
        <p id={ids.help} className="text-sm text-muted-foreground">
          {t('fnol.descriptionHelp')}
        </p>
        <div className="flex flex-wrap gap-2">
          {PROMPTS.map((prompt) => (
            <Button key={prompt} type="button" variant="outline" size="sm" className="rounded-full" onClick={() => insertPrompt(prompt)}>
              {t(`fnol.prompts.${prompt}`)}
            </Button>
          ))}
        </div>
        <Textarea
          ref={descriptionRef}
          id={ids.description}
          rows={5}
          value={draft.description}
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={`${ids.help} ${ids.count}${errors.description ? ` ${ids.description}-error` : ''}`}
          onChange={(event) => update('description', { description: event.target.value })}
          onBlur={() => blur('description')}
        />
        <div className="flex items-start justify-between gap-3">
          <FieldError id={`${ids.description}-error`} message={errors.description} />
          <p
            id={ids.count}
            className={cn('ml-auto text-sm tabular-nums text-muted-foreground', draft.description.length > DESCRIPTION_MAX && 'text-destructive')}
          >
            {t('fnol.characters', { count: draft.description.length, max: DESCRIPTION_MAX })}
          </p>
        </div>
      </div>
    </StepFrame>
  )
}
