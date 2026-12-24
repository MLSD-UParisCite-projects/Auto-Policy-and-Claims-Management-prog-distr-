import type { QuoteRequest, QuoteResponse } from '@/api/policy/model'

const BASE_PREMIUM = { TIERS: 380, TOUS_RISQUES: 720 } as const

const round = (value: number, digits = 2) => {
  const scaled = value * 10 ** digits
  const floor = Math.floor(scaled)
  const rounded = scaled - floor === 0.5 ? (floor % 2 === 0 ? floor : floor + 1) : Math.round(scaled)
  return rounded / 10 ** digits
}

const vehicleValueFactor = (value: number) => round(Math.min(2, Math.max(0.8, 0.8 + value / 40_000)), 4)
const vehicleAgeFactor = (age: number) => round(Math.max(0.85, 1.1 - 0.025 * Math.max(0, age)), 4)
const driverAgeFactor = (age: number) => (age < 25 ? 1.6 : age > 70 ? 1.2 : 1)

export function computeQuote(request: QuoteRequest, year = new Date().getFullYear()): QuoteResponse {
  const base: number = BASE_PREMIUM[request.coverageType]
  const steps: [string, string, number][] = [
    ['vehicle_value', 'Valeur du véhicule', vehicleValueFactor(request.vehicleValue)],
    ['vehicle_age', 'Âge du véhicule', vehicleAgeFactor(year - request.vehicleYear)],
    ['driver_age', 'Âge du conducteur', driverAgeFactor(request.driverAge)],
    ['bonus_malus', 'Bonus-malus (CRM)', request.bonusMalus ?? 1],
  ]
  let running = base
  const breakdown = steps.map(([code, label, value]) => {
    const next = running * value
    const impact = round(next - running)
    running = next
    return { code, label, value: round(value, 4), impact }
  })
  const premium = round(running)
  const others = breakdown.slice(0, -1).reduce((sum, factor) => sum + factor.impact, 0)
  breakdown[breakdown.length - 1].impact = round(premium - base - others)
  return { currency: 'EUR', base, premium, breakdown }
}
