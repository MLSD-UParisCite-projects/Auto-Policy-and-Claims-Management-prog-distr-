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

const FIRST = ['Camille', 'Hugo', 'Léa', 'Nathan', 'Chloé', 'Louis', 'Emma', 'Jules', 'Inès', 'Gabriel', 'Manon', 'Arthur']
const LAST = ['Petit', 'Durand', 'Leroy', 'Moreau', 'Simon', 'Laurent', 'Lefebvre', 'Michel', 'Garcia', 'Roux', 'Fournier']
const VEHICLES: [string, number][] = [
  ['Peugeot 308', 22000],
  ['Renault Clio V', 16000],
  ['Citroën C3', 14000],
  ['Dacia Sandero', 11000],
  ['Volkswagen Golf', 26000],
  ['Toyota Yaris', 18000],
  ['Renault Mégane', 24000],
  ['Peugeot 2008', 25000],
]

function portfolio(): PolicyResponse[] {
  let state = 46
  const next = () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296
    return state / 4_294_967_296
  }
  return Array.from({ length: 45 }, (_, index) => {
    const number = 101 + index
    const [vehicleModel, vehicleValue] = VEHICLES[index % VEHICLES.length]
    const allRisks = next() < 0.6
    const start = new Date(Date.UTC(2026, Math.floor(next() * 11), 1 + Math.floor(next() * 27)))
    const end = new Date(start.getTime() + 364 * 86_400_000)
    const letters = (n: number) => String.fromCharCode(65 + (n % 26))
    return policy({
      policyId: `POL-2026-${number}`,
      clientId: `CLI-${number}`,
      clientName: `${FIRST[index % FIRST.length]} ${LAST[(index * 7) % LAST.length]}`,
      vehicleModel,
      licensePlate: `${letters(index)}${letters(index * 3 + 1)}-${String(100 + index * 17).slice(-3)}-${letters(index * 5 + 2)}${letters(index + 9)}`,
      premiumAmount: Math.round((allRisks ? 620 : 380) + next() * 420),
      status: index % 9 === 8 ? 'EXPIRED' : 'ACTIVE',
      coverageType: allRisks ? 'TOUS_RISQUES' : 'TIERS',
      coverageLimit: allRisks ? 30000 : 15000,
      deductible: allRisks ? 300 : 500,
      startDate: start.toISOString().slice(0, 10),
      endDate: end.toISOString().slice(0, 10),
      vehicleYear: 2014 + Math.floor(next() * 11),
      vehicleValue,
      driverBirthDate: `${1960 + Math.floor(next() * 40)}-0${1 + Math.floor(next() * 9)}-1${Math.floor(next() * 9)}`,
      bonusMalus: Math.round((0.5 + next() * 0.9) * 100) / 100,
    })
  })
}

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
  ...portfolio(),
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

export function mockPolicies() {
  return policies
}

let history = structuredClone(SEED_HISTORY)

export function resetMockPolicies() {
  policies = structuredClone(SEED_POLICIES)
  history = structuredClone(SEED_HISTORY)
}

export function applyFaultMalus(policyId: string, claimId: string) {
  const current = policies.find((item) => item.policyId === policyId)
  if (!current) return
  const old = current.bonusMalus ?? 1
  const next = Math.min(3.5, Math.max(0.5, Math.floor(old * 1.25 * 100 + 1e-9) / 100))
  policies = policies.map((item) =>
    item.policyId === policyId ? { ...item, bonusMalus: next, version: (item.version ?? 1) + 1, updatedAt: new Date().toISOString() } : item,
  )
  history = {
    ...history,
    [policyId]: [
      {
        field: 'bonus_malus',
        oldValue: old.toFixed(2),
        newValue: next.toFixed(2),
        reason: `Sinistre responsable approuvé (${claimId}) : majoration de 25 %.`,
        claimId,
        changedAt: new Date().toISOString(),
      },
      ...(history[policyId] ?? []),
    ],
  }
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
    const params = new URL(request.url).searchParams
    const status = params.get('status')
    const page = Math.max(1, Number(params.get('page') ?? 1) || 1)
    const size = Math.min(100, Math.max(1, Number(params.get('size') ?? 20) || 20))
    const matching = visible()
      .filter((item) => !status || item.status === status)
      .sort((a, b) => a.policyId.localeCompare(b.policyId))
    return HttpResponse.json({ items: matching.slice((page - 1) * size, page * size), total: matching.length, page, size })
  }),
  http.get('*/api/v1/policies/:policyId/history', ({ params }) => {
    const item = visible().find((candidate) => candidate.policyId === params.policyId)
    if (!item) return problem(404, 'policy-not-found', `La police '${params.policyId}' n'existe pas.`)
    return HttpResponse.json(history[item.policyId] ?? [])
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
