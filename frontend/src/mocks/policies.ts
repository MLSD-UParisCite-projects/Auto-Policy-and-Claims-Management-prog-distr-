import { http, HttpResponse } from 'msw'

import type { PolicyHistoryEntry, PolicyResponse, QuoteRequest } from '@/api/policy/model'

import { currentMockUser } from './auth'
import { computeQuote } from './pricing'

const policy = (values: Partial<PolicyResponse> & Pick<PolicyResponse, 'policyId'>): PolicyResponse => ({
  clientId: null,
  clientName: null,
  vehicleModel: null,
  licensePlate: null,
  premiumAmount: 0,
  status: 'ACTIVE',
  coverageType: 'TOUS_RISQUES',
  coverageLimit: 0,
  deductible: 0,
  startDate: null,
  endDate: null,
  vehicleYear: null,
  vehicleValue: null,
  driverBirthDate: null,
  bonusMalus: 1,
  version: 1,
  createdAt: '2026-01-01T09:00:00Z',
  updatedAt: '2026-01-01T09:00:00Z',
  ...values,
})

export const SEED_POLICIES: PolicyResponse[] = [
  policy({
    policyId: 'POL-2026-001',
    clientId: 'CLI-001',
    clientName: 'Jean Dupont',
    vehicleModel: 'Peugeot 208',
    licensePlate: 'AB-123-CD',
    premiumAmount: 550,
    coverageType: 'TOUS_RISQUES',
    coverageLimit: 25000,
    deductible: 300,
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    vehicleYear: 2021,
    vehicleValue: 18000,
    driverBirthDate: '1992-04-17',
    bonusMalus: 1.06,
    version: 2,
  }),
  policy({
    policyId: 'POL-2025-014',
    clientId: 'CLI-001',
    clientName: 'Jean Dupont',
    vehicleModel: 'Renault Clio IV',
    licensePlate: 'EF-456-GH',
    premiumAmount: 410,
    status: 'EXPIRED',
    coverageType: 'TIERS',
    coverageLimit: 10000,
    deductible: 150,
    startDate: '2025-01-01',
    endDate: '2025-12-31',
    vehicleYear: 2016,
    vehicleValue: 7000,
    driverBirthDate: '1992-04-17',
    bonusMalus: 0.85,
  }),
  policy({
    policyId: 'POL-2026-002',
    clientId: 'CLI-002',
    clientName: 'Marie Martin',
    vehicleModel: 'Renault Clio V',
    licensePlate: 'JK-789-LM',
    premiumAmount: 420,
    coverageType: 'TIERS',
    coverageLimit: 15000,
    deductible: 300,
    startDate: '2026-03-15',
    endDate: '2027-03-14',
    vehicleYear: 2020,
    vehicleValue: 12000,
    driverBirthDate: '2003-09-02',
    bonusMalus: 1,
  }),
  policy({
    policyId: 'POL-2026-003',
    clientId: 'CLI-003',
    clientName: 'Lucas Bernard',
    vehicleModel: 'Tesla Model 3',
    licensePlate: 'NP-321-QR',
    premiumAmount: 1180,
    status: 'SUSPENDED',
    coverageType: 'TOUS_RISQUES',
    coverageLimit: 50000,
    deductible: 500,
    startDate: '2026-06-01',
    endDate: '2027-05-31',
    vehicleYear: 2024,
    vehicleValue: 42000,
    driverBirthDate: '1979-01-23',
    bonusMalus: 0.72,
  }),
]

const SEED_HISTORY: Record<string, PolicyHistoryEntry[]> = {
  'POL-2026-001': [
    {
      field: 'bonus_malus',
      oldValue: '0.85',
      newValue: '1.06',
      reason: 'Sinistre responsable approuvé (CLM-2026-000001) : majoration de 25 %.',
      claimId: 'CLM-2026-000001',
      changedAt: '2026-12-22T10:14:00Z',
    },
  ],
}

let policies = structuredClone(SEED_POLICIES)

export function resetMockPolicies() {
  policies = structuredClone(SEED_POLICIES)
}

const problem = (status: number, slug: string, detail: string, headers: Record<string, string> = {}) =>
  HttpResponse.json(
    { type: `https://autoinsure.dev/problems/${slug}`, title: slug, status, detail },
    { status, headers: { 'content-type': 'application/problem+json', ...headers } },
  )

const visible = () => {
  const user = currentMockUser()
  return user?.role === 'customer' ? policies.filter((item) => item.clientId === user.clientId) : policies
}

const etag = (item: PolicyResponse) => `"${item.version}"`

export const policyHandlers = [
  http.get('*/api/v1/policies', ({ request }) => {
    const status = new URL(request.url).searchParams.get('status')
    const items = visible().filter((item) => !status || item.status === status)
    return HttpResponse.json({ items, total: items.length, page: 1, size: 20 })
  }),
  http.get('*/api/v1/policies/:policyId/history', ({ params }) => {
    const item = visible().find((candidate) => candidate.policyId === params.policyId)
    if (!item) return problem(404, 'policy-not-found', `La police '${params.policyId}' n'existe pas.`)
    return HttpResponse.json(SEED_HISTORY[item.policyId] ?? [])
  }),
  http.get('*/api/v1/policies/:policyId', ({ params }) => {
    const item = visible().find((candidate) => candidate.policyId === params.policyId)
    if (!item) return problem(404, 'policy-not-found', `La police '${params.policyId}' n'existe pas.`)
    return HttpResponse.json(item, { headers: { ETag: etag(item) } })
  }),
  http.put('*/api/v1/policies/:policyId', async ({ params, request }) => {
    const index = policies.findIndex((candidate) => candidate.policyId === params.policyId)
    if (index < 0) return problem(404, 'policy-not-found', `La police '${params.policyId}' n'existe pas.`)
    const current = policies[index]
    const ifMatch = request.headers.get('If-Match')
    if (!ifMatch) {
      return problem(428, 'precondition-required', "L'en-tête If-Match est obligatoire.", { ETag: etag(current) })
    }
    if (ifMatch !== etag(current)) {
      return problem(412, 'precondition-failed', 'La police a été modifiée entre-temps.', { ETag: etag(current) })
    }
    const replacement = (await request.json()) as Partial<PolicyResponse>
    const updated = {
      ...policy({ policyId: current.policyId }),
      ...replacement,
      policyId: current.policyId,
      createdAt: current.createdAt,
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
    }
    policies[index] = updated
    return HttpResponse.json(updated, { headers: { ETag: etag(updated) } })
  }),
  http.post('*/api/v1/quotes', async ({ request }) => HttpResponse.json(computeQuote((await request.json()) as QuoteRequest))),
]
