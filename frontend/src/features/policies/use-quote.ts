import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { createQuote } from '@/api/policy/endpoints/quotes/quotes'
import type { PolicyResponse, QuoteRequest, QuoteResponse } from '@/api/policy/model'
import { ageOn } from '@/lib/format'

export function useQuote(request: QuoteRequest | null) {
  return useQuery({
    queryKey: ['quote', request],
    queryFn: () => createQuote(request!),
    enabled: request !== null,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  })
}

export function quoteRequestFor(policy: PolicyResponse): QuoteRequest | null {
  if (!policy.coverageType || !policy.vehicleValue || !policy.vehicleYear || !policy.driverBirthDate) return null
  return {
    coverageType: policy.coverageType,
    vehicleValue: policy.vehicleValue,
    vehicleYear: policy.vehicleYear,
    driverAge: ageOn(policy.driverBirthDate),
    bonusMalus: policy.bonusMalus,
  }
}

const cents = (value: number) => Math.round(value * 100) / 100

export function explainPremium(quote: QuoteResponse, premium: number): QuoteResponse {
  if (premium <= 0 || quote.premium <= 0) return quote
  const base = cents(quote.base * (premium / quote.premium))
  let running = base
  const breakdown = quote.breakdown.map((factor) => {
    const next = running * factor.value
    const impact = cents(next - running)
    running = next
    return { ...factor, impact }
  })
  const others = breakdown.slice(0, -1).reduce((sum, factor) => sum + factor.impact, 0)
  breakdown[breakdown.length - 1] = { ...breakdown[breakdown.length - 1], impact: cents(premium - base - others) }
  return { ...quote, base, premium, breakdown }
}
