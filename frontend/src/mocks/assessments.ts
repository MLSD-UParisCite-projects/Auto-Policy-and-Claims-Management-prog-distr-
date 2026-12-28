import { http, HttpResponse } from 'msw'

import type { AssessmentResponse, AssessmentSummary, DamagedPart, FraudAssessment } from '@/api/assessment/model'

import { currentMockUser } from './auth'
import { SEED_POLICIES } from './policies'

const PARTS: [RegExp, DamagedPart['part'][]][] = [
  [/pare-?brise|windshield/i, ['windshield']],
  [/arri[eè]re|rear|coffre/i, ['rear_bumper', 'taillight']],
  [/avant|front|capot/i, ['front_bumper', 'headlight']],
  [/porti[eè]re|porte|door/i, ['left_door']],
  [/r[ée]troviseur|mirror/i, ['mirror']],
]
const COSTS: Record<string, [number, number]> = {
  windshield: [350, 1200],
  rear_bumper: [200, 450],
  taillight: [150, 600],
  front_bumper: [200, 450],
  headlight: [250, 1200],
  left_door: [300, 650],
  mirror: [150, 500],
  other: [150, 500],
}

interface Stored {
  response: AssessmentResponse
  policyId: string | null
  clientId: string | null
  createdAt: string
  photoCount: number
}

const stored = new Map<string, Stored>()

export function mockAssessmentById(id: string) {
  return stored.get(id)?.response
}

export function mockAssessmentSummary(id: string): AssessmentSummary | undefined {
  const entry = stored.get(id)
  if (!entry) return undefined
  const { response } = entry
  const fraud = response.fraud ?? null
  return {
    assessmentId: response.assessmentId,
    policyId: entry.policyId,
    clientId: entry.clientId,
    createdAt: entry.createdAt,
    severity: response.assessment.overallSeverity,
    costMin: response.assessment.estimatedCostMinEur,
    costMax: response.assessment.estimatedCostMaxEur,
    aiConsistent: response.assessment.consistentWithDescription,
    needsHumanReview: response.assessment.needsHumanReview,
    fraudScore: fraud?.score ?? null,
    fraudLevel: fraud?.level ?? null,
    reasons: fraud?.reasons ?? [],
    summary: response.assessment.summary,
    photoCount: entry.photoCount,
    details: { assessment: response.assessment, fraud, ai: response.ai },
  }
}

const AI = { provider: 'mock', model: 'mock', promptVersion: 'mock', inputTokens: 0, outputTokens: 0, latencyMs: 0 }

interface SeedAssessment {
  id: string
  policyId: string
  clientId: string
  photoCount: number
  parts: DamagedPart[]
  severity: DamagedPart['severity']
  cost: [number, number]
  summary: string
  consistent?: boolean
  inconsistencies?: string[]
  quality?: string[]
  fraud: Omit<FraudAssessment, 'mlScore' | 'modelVersion'>
}

const SEED_ASSESSMENTS: SeedAssessment[] = [
  {
    id: 'a1000101-0000-4000-8000-000000000101',
    policyId: 'POL-2026-001',
    clientId: 'CLI-001',
    photoCount: 3,
    parts: [{ part: 'right_door', severity: 'minor', action: 'paint' }],
    severity: 'minor',
    cost: [380, 720],
    summary: 'Rayure superficielle sur la portière droite, sans déformation.',
    fraud: { score: 0.14, level: 'LOW', reasons: [], topFeatures: [{ name: 'declarationHour', value: 8, typical: 14, deviation: 1.2 }] },
  },
  {
    id: 'a1000131-0000-4000-8000-000000000131',
    policyId: 'POL-2026-002',
    clientId: 'CLI-002',
    photoCount: 4,
    parts: [
      { part: 'rear_bumper', severity: 'moderate', action: 'replace' },
      { part: 'taillight', severity: 'moderate', action: 'replace' },
    ],
    severity: 'moderate',
    cost: [650, 1400],
    summary: 'Pare-chocs arrière enfoncé et feu arrière gauche brisé.',
    consistent: false,
    inconsistencies: ['La description mentionne l’avant du véhicule, les photos montrent l’arrière.'],
    fraud: {
      score: 0.78,
      level: 'HIGH',
      reasons: [
        'Sinistre survenu 9 jour(s) après la souscription (moins de 30 jours).',
        'Les photos ne correspondent pas à la description.',
      ],
      topFeatures: [
        { name: 'daysSincePolicyStart', value: 9, typical: 210, deviation: 3.4 },
        { name: 'aiCostToClaimedRatio', value: 0.42, typical: 0.95, deviation: 2.1 },
        { name: 'aiInconsistencyCount', value: 1, typical: 0, deviation: 1.8 },
      ],
    },
  },
  {
    id: 'a1000134-0000-4000-8000-000000000134',
    policyId: 'POL-2026-003',
    clientId: 'CLI-003',
    photoCount: 2,
    parts: [
      { part: 'front_bumper', severity: 'moderate', action: 'repair' },
      { part: 'headlight', severity: 'severe', action: 'replace' },
    ],
    severity: 'severe',
    cost: [1800, 3200],
    summary: 'Choc frontal : phare droit détruit, pare-chocs fissuré.',
    quality: ['too_dark'],
    fraud: {
      score: 0.41,
      level: 'MEDIUM',
      reasons: ['Sinistre déclaré 19 jours après les faits (plus de 14 jours).'],
      topFeatures: [
        { name: 'reportingDelayDays', value: 19, typical: 2, deviation: 2.6 },
        { name: 'claimsLast12Months', value: 2, typical: 0, deviation: 1.5 },
      ],
    },
  },
  {
    id: 'a1000138-0000-4000-8000-000000000138',
    policyId: 'POL-2026-003',
    clientId: 'CLI-003',
    photoCount: 2,
    parts: [{ part: 'mirror', severity: 'minor', action: 'replace' }],
    severity: 'minor',
    cost: [180, 420],
    summary: 'Rétroviseur gauche arraché, coque à remplacer.',
    fraud: { score: 0.09, level: 'LOW', reasons: [], topFeatures: [] },
  },
  {
    id: 'a1000140-0000-4000-8000-000000000140',
    policyId: 'POL-2026-002',
    clientId: 'CLI-002',
    photoCount: 1,
    parts: [{ part: 'windshield', severity: 'minor', action: 'repair' }],
    severity: 'minor',
    cost: [90, 350],
    summary: 'Impact de gravillon sur le pare-brise, réparable.',
    fraud: { score: 0.06, level: 'LOW', reasons: [], topFeatures: [] },
  },
]

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()

function seedAssessments() {
  stored.clear()
  for (const seed of SEED_ASSESSMENTS) {
    stored.set(seed.id, {
      policyId: seed.policyId,
      clientId: seed.clientId,
      createdAt: hoursAgo(60),
      photoCount: seed.photoCount,
      response: {
        assessmentId: seed.id,
        status: 'COMPLETED',
        assessment: {
          isVehiclePhoto: true,
          damagedParts: seed.parts,
          overallSeverity: seed.severity,
          estimatedCostMinEur: seed.cost[0],
          estimatedCostMaxEur: seed.cost[1],
          consistentWithDescription: seed.consistent ?? true,
          inconsistencies: seed.inconsistencies ?? [],
          imageQualityIssues: seed.quality ?? [],
          confidence: seed.quality?.length ? 0.64 : 0.88,
          needsHumanReview: Boolean(seed.quality?.length || seed.inconsistencies?.length),
          summary: seed.summary,
        },
        fraud: { ...seed.fraud, mlScore: seed.fraud.score, modelVersion: 'mock' },
        ai: AI,
      },
    })
  }
}

seedAssessments()

export const SEED_ASSESSMENT_IDS = SEED_ASSESSMENTS.map((seed) => seed.id)

export function resetMockAssessments() {
  seedAssessments()
}

const PHOTO_TINTS = ['#0f766e', '#475569', '#9a3412', '#1d4ed8', '#7c3aed', '#be123c']

function photoSvg(id: string, n: number) {
  const tint = PHOTO_TINTS[(n - 1) % PHOTO_TINTS.length]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e2e8f0"/><stop offset="1" stop-color="#94a3b8"/></linearGradient></defs>
<rect width="1200" height="800" fill="url(#g)"/>
<rect y="560" width="1200" height="240" fill="#64748b"/>
<path d="M230 520 L330 390 Q360 350 420 350 L760 350 Q820 350 860 390 L980 500 Q1010 520 1010 560 L1010 600 L190 600 L190 560 Q190 530 230 520 Z" fill="${tint}"/>
<path d="M360 400 L420 370 L580 370 L580 470 L320 470 Z M610 370 L760 370 L850 470 L610 470 Z" fill="#cbd5e1" opacity="0.85"/>
<circle cx="340" cy="610" r="70" fill="#1e293b"/><circle cx="340" cy="610" r="30" fill="#94a3b8"/>
<circle cx="860" cy="610" r="70" fill="#1e293b"/><circle cx="860" cy="610" r="30" fill="#94a3b8"/>
<path d="M700 480 l40 30 l-25 15 l45 35" stroke="#fef08a" stroke-width="10" fill="none" stroke-linecap="round"/>
<text x="40" y="70" font-family="sans-serif" font-size="40" fill="#0f172a">Photo ${n} · ${id.slice(0, 8)}</text>
</svg>`
}

const problem = (status: number, slug: string, detail: string) =>
  HttpResponse.json(
    { type: `https://autoinsure.dev/problems/${slug}`, title: slug, status, detail },
    { status, headers: { 'content-type': 'application/problem+json' } },
  )

export const assessmentHandlers = [
  http.post('*/api/v1/assessments', async ({ request }) => {
    const form = await request.formData()
    const photos = form.getAll('photos')
    const description = String(form.get('description') ?? '')
    if (photos.length === 0 || photos.length > 6) return problem(422, 'validation', 'De 1 à 6 photos sont nécessaires.')
    const policyId = form.get('policyId')
    const claimedAmount = form.get('claimedAmount')
    const context = [policyId, form.get('incidentDate'), claimedAmount]
    if (context.some((value) => value !== null) && context.some((value) => value === null)) {
      return problem(400, 'incomplete-claim-context', 'policyId, incidentDate et claimedAmount doivent être fournis ensemble.')
    }
    const user = currentMockUser()
    if (policyId) {
      const policy = SEED_POLICIES.find((candidate) => candidate.policyId === policyId)
      if (!policy) return problem(404, 'policy-not-found', `La police '${policyId}' n'existe pas.`)
      if (user?.role === 'customer' && policy.clientId !== user.clientId) {
        return problem(403, 'policy-not-owned', "Cette police n'appartient pas à ce client.")
      }
    }
    const found = PARTS.filter(([pattern]) => pattern.test(description)).flatMap(([, parts]) => parts)
    const parts = found.length ? found : (['other'] as DamagedPart['part'][])
    const minor = /l[ée]g[eè]re|rayure|scratch/i.test(description)
    const severity = minor ? 'minor' : 'moderate'
    const damaged: DamagedPart[] = parts.map((part) => ({
      part,
      severity,
      action: minor ? (part === 'windshield' ? 'repair' : 'paint') : 'repair',
    }))
    const low = parts.reduce((sum, part) => sum + COSTS[part][0], 0) * (minor ? 0.6 : 1)
    const high = parts.reduce((sum, part) => sum + COSTS[part][1], 0) * (minor ? 0.6 : 1)
    const issues = photos.some((photo) => photo instanceof File && /sombre|dark/i.test(photo.name)) ? ['too_dark'] : []
    const amount = claimedAmount === null ? null : Number(claimedAmount)
    const id = crypto.randomUUID()
    const response: AssessmentResponse = {
      assessmentId: id,
      status: 'COMPLETED',
      assessment: {
        isVehiclePhoto: true,
        damagedParts: damaged,
        overallSeverity: severity,
        estimatedCostMinEur: Math.round(low),
        estimatedCostMaxEur: Math.round(high),
        consistentWithDescription: true,
        inconsistencies: [],
        imageQualityIssues: issues,
        confidence: issues.length ? 0.62 : 0.86,
        needsHumanReview: issues.length > 0,
        summary: `Dégâts ${minor ? 'légers' : 'modérés'} constatés sur les photos.`,
      },
      fraud:
        amount === null
          ? null
          : {
              score: amount > 2 * high ? 0.58 : 0.12,
              level: amount > 2 * high ? 'MEDIUM' : 'LOW',
              mlScore: 0.1,
              reasons: amount > 2 * high ? ["Montant réclamé supérieur au double de l'estimation maximale des photos."] : [],
              topFeatures: [],
              modelVersion: 'mock',
            },
      ai: { provider: 'mock', model: 'mock', promptVersion: 'mock', inputTokens: 0, outputTokens: 0, latencyMs: 0 },
    }
    stored.set(id, {
      response,
      policyId: policyId === null ? null : String(policyId),
      clientId: user?.clientId ?? null,
      createdAt: new Date().toISOString(),
      photoCount: photos.length,
    })
    return HttpResponse.json(response, { status: 201, headers: { Location: `/assessments/${id}` } })
  }),
  http.get('*/api/v1/assessments/:assessmentId/photos/:n', ({ params }) => {
    const entry = stored.get(String(params.assessmentId))
    const n = Number(params.n)
    if (!entry) return problem(404, 'assessment-not-found', `Évaluation '${params.assessmentId}' introuvable.`)
    if (!Number.isInteger(n) || n < 1 || n > entry.photoCount) return problem(404, 'photo-not-found', `Photo ${params.n} introuvable.`)
    return new HttpResponse(photoSvg(entry.response.assessmentId, n), { headers: { 'content-type': 'image/svg+xml' } })
  }),
  http.get('*/api/v1/assessments/:assessmentId', ({ params }) => {
    const summary = mockAssessmentSummary(String(params.assessmentId))
    return summary ? HttpResponse.json(summary) : problem(404, 'assessment-not-found', `Évaluation '${params.assessmentId}' introuvable.`)
  }),
]
