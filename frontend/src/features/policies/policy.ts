import type { PolicyPage, PolicyResponse, PolicyUpdate } from '@/api/policy/model'

type Defaulted = 'status' | 'premiumAmount' | 'coverageLimit' | 'deductible' | 'bonusMalus'

export type Policy = Omit<PolicyResponse, Defaulted> & Required<Pick<PolicyResponse, Defaulted>>

export const withDefaults = (policy: PolicyResponse): Policy => ({
  ...policy,
  status: policy.status ?? 'ACTIVE',
  premiumAmount: policy.premiumAmount ?? 0,
  coverageLimit: policy.coverageLimit ?? 0,
  deductible: policy.deductible ?? 0,
  bonusMalus: policy.bonusMalus ?? 1,
})

export const selectPolicy = { query: { select: withDefaults } }

export const selectPolicyPage = {
  query: { select: (page: PolicyPage) => ({ ...page, items: page.items.map(withDefaults) }) },
}

const PUT_FIELDS = {
  clientName: true,
  vehicleModel: true,
  premiumAmount: true,
  clientId: true,
  licensePlate: true,
  status: true,
  coverageType: true,
  coverageLimit: true,
  deductible: true,
  startDate: true,
  endDate: true,
  vehicleYear: true,
  vehicleValue: true,
  driverBirthDate: true,
  bonusMalus: true,
} satisfies Record<keyof PolicyUpdate, true>

export function replacementFor(policy: Policy, changes: PolicyUpdate): PolicyUpdate {
  const payload: Record<string, unknown> = {}
  for (const field of Object.keys(PUT_FIELDS) as (keyof PolicyUpdate)[]) {
    payload[field] = field in changes ? changes[field] : (policy[field] ?? null)
  }
  return payload as PolicyUpdate
}
