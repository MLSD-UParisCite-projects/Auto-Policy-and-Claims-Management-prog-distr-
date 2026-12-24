import { CarFront } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/query-state'
import type { Policy } from '@/features/policies/policy'
import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

import { FieldError, StepFrame } from './step-frame'

interface PolicyStepProps {
  policies: Policy[]
  selected: string | null
  onSelect: (policyId: string) => void
  onNext: () => void
}

export function PolicyStep({ policies, selected, onSelect, onNext }: PolicyStepProps) {
  const { t, i18n } = useTranslation()
  const [error, setError] = useState<string>()
  if (policies.length === 0) {
    return <EmptyState icon={<CarFront />}>{t('fnol.noActivePolicy')}</EmptyState>
  }
  return (
    <StepFrame
      title={t('fnol.policyTitle')}
      hint={t('fnol.policyHint')}
      onSubmit={() => (selected ? onNext() : setError(t('fnol.atFaultRequired')))}
    >
      <fieldset aria-describedby={error ? 'policy-error' : undefined}>
        <legend className="sr-only">{t('fnol.policyTitle')}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {policies.map((policy) => {
            const checked = selected === policy.policyId
            return (
              <label
                key={policy.policyId}
                className={cn(
                  'flex cursor-pointer items-start gap-3 rounded-xl border bg-card p-4 shadow-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                  checked && 'border-brand bg-[color-mix(in_srgb,var(--brand)_6%,var(--surface))]',
                )}
              >
                <input
                  type="radio"
                  name="policy"
                  value={policy.policyId}
                  checked={checked}
                  onChange={() => {
                    onSelect(policy.policyId)
                    setError(undefined)
                  }}
                  className="mt-1 size-4 accent-[var(--brand)]"
                />
                <span>
                  <span className="block font-semibold">{policy.vehicleModel ?? policy.policyId}</span>
                  <span className="block text-sm text-muted-foreground">
                    {[policy.licensePlate, policy.policyId].filter(Boolean).join(' · ')}
                  </span>
                  <span className="mt-2 block text-sm">
                    {t('fnol.coverageReminder', {
                      coverage: t(`policies.coverage.${policy.coverageType ?? 'none'}`),
                      deductible: formatMoney(policy.deductible, i18n.language),
                    })}
                  </span>
                </span>
              </label>
            )
          })}
        </div>
      </fieldset>
      <FieldError id="policy-error" message={error} />
    </StepFrame>
  )
}
