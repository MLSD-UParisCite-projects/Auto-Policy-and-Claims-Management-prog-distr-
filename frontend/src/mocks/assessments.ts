import { http, HttpResponse } from 'msw'

import type { AssessmentResponse, DamagedPart } from '@/api/assessment/model'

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

const stored = new Map<string, AssessmentResponse>()

export function mockAssessmentById(id: string) {
  return stored.get(id)
}

export function resetMockAssessments() {
  stored.clear()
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
    stored.set(id, response)
    return HttpResponse.json(response, { status: 201, headers: { Location: `/assessments/${id}` } })
  }),
]
