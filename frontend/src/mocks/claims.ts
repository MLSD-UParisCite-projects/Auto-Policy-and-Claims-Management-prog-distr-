import { http, HttpResponse } from 'msw'

import type { ClaimCreateBody } from '@/api/claims'
import type { ClaimResponse } from '@/api/generated/model'

import { historyClaims } from './history'
import { mockAssessmentById, mockAssessmentSummary, SEED_ASSESSMENT_IDS } from './assessments'
import { currentMockUser } from './auth'
import { publishClaimEvent } from './events'
import { consumeScenario } from './scenarios'
import { applyFaultMalus, SEED_POLICIES } from './policies'

const claim = (values: Partial<ClaimResponse> & Pick<ClaimResponse, 'claimId' | 'status'>): ClaimResponse => ({
  policyId: 'POL-2026-001',
  clientId: 'CLI-001',
  description: 'Rayure sur la portière droite en sortant du garage.',
  claimedAmount: 640,
  approvedAmount: 0,
  atFault: false,
  assessmentId: null,
  priority: 'NORMAL',
  incidentDate: '2026-11-18',
  declarationDate: '2026-11-19',
  rejectionReason: null,
  version: 1,
  timeline: [],
  createdAt: '2026-11-19T08:12:00Z',
  updatedAt: '2026-11-19T08:12:00Z',
  ...values,
})

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()

const withAssessment = (index: number) => ({
  assessmentId: SEED_ASSESSMENT_IDS[index],
  assessment: mockAssessmentSummary(SEED_ASSESSMENT_IDS[index]) as ClaimResponse['assessment'],
})

const review = (actor: string, hours: number, rule: string) => [
  { action: 'submit', actor, at: hoursAgo(hours), from: null, to: 'SUBMITTED' as const },
  { action: 'auto_review', actor: 'system', at: hoursAgo(hours), from: 'SUBMITTED' as const, to: 'UNDER_REVIEW' as const, reason: rule },
]

const seedClaims = (): ClaimResponse[] => [
  claim({
    claimId: 'CLM-2026-000101',
    status: 'UNDER_REVIEW',
    approvedAmount: 340,
    createdAt: hoursAgo(52),
    updatedAt: hoursAgo(52),
    ...withAssessment(0),
    timeline: review('jean', 52, '[rule:manual_review] Montant au-dessus du seuil.'),
  }),
  claim({
    claimId: 'CLM-2026-000087',
    status: 'PAID',
    description: 'Pare-brise fissuré par un gravillon sur autoroute.',
    claimedAmount: 420,
    approvedAmount: 270,
    incidentDate: '2026-06-02',
    declarationDate: '2026-06-02',
  }),
  claim({
    claimId: 'CLM-2026-000112',
    status: 'INFO_REQUESTED',
    timeline: [
      { action: 'submit', actor: 'jean', at: '2026-12-09T07:40:00Z', from: null, to: 'SUBMITTED' },
      { action: 'auto_review', actor: 'system', at: '2026-12-09T07:40:01Z', from: 'SUBMITTED', to: 'UNDER_REVIEW', reason: '[rule:manual_review] Montant au-dessus du seuil.' },
      { action: 'request_info', actor: 'claire', at: '2026-12-10T09:05:00Z', from: 'UNDER_REVIEW', to: 'INFO_REQUESTED', reason: 'Pouvez-vous ajouter une photo du pare-chocs arrière ?' },
    ],
    description: "Choc à l'arrière sur un parking, pare-chocs enfoncé.",
    claimedAmount: 1250,
    incidentDate: '2026-12-08',
    declarationDate: '2026-12-09',
  }),
  claim({ claimId: 'CLM-2026-000120', status: 'SUBMITTED', clientId: 'CLI-002', policyId: 'POL-2026-002' }),
  claim({
    claimId: 'CLM-2026-000131',
    status: 'UNDER_REVIEW',
    clientId: 'CLI-002',
    policyId: 'POL-2026-002',
    priority: 'HIGH',
    description: 'Choc à l’avant contre un poteau en manœuvrant sur un parking.',
    claimedAmount: 3300,
    approvedAmount: 3000,
    incidentDate: '2026-03-24',
    declarationDate: '2026-03-25',
    createdAt: hoursAgo(30),
    updatedAt: hoursAgo(30),
    ...withAssessment(1),
    timeline: review('marie', 30, '[rule:high_priority_review] Revue humaine prioritaire (fraudScore=0.78 >= 0.7).'),
  }),
  claim({
    claimId: 'CLM-2026-000134',
    status: 'UNDER_REVIEW',
    clientId: 'CLI-003',
    policyId: 'POL-2026-003',
    priority: 'HIGH',
    description: 'Collision frontale à faible vitesse, phare droit détruit.',
    claimedAmount: 2900,
    approvedAmount: 2400,
    atFault: true,
    createdAt: hoursAgo(6),
    updatedAt: hoursAgo(6),
    ...withAssessment(2),
    timeline: review('lucas', 6, '[rule:high_priority_review] Revue humaine prioritaire (severity=severe).'),
  }),
  claim({
    claimId: 'CLM-2026-000138',
    status: 'UNDER_REVIEW',
    clientId: 'CLI-003',
    policyId: 'POL-2026-003',
    description: 'Rétroviseur gauche arraché par un véhicule en stationnement.',
    claimedAmount: 610,
    approvedAmount: 110,
    createdAt: hoursAgo(26),
    updatedAt: hoursAgo(26),
    ...withAssessment(3),
    timeline: review('lucas', 26, '[rule:standard_review] Critères STP non réunis : dossier transmis en revue humaine standard.'),
  }),
  claim({
    claimId: 'CLM-2026-000140',
    status: 'UNDER_REVIEW',
    clientId: 'CLI-002',
    policyId: 'POL-2026-002',
    description: 'Impact de gravillon sur le pare-brise sur l’autoroute A6.',
    claimedAmount: 820,
    approvedAmount: 520,
    createdAt: hoursAgo(3),
    updatedAt: hoursAgo(3),
    ...withAssessment(4),
    timeline: review('marie', 3, '[rule:standard_review] Critères STP non réunis : dossier transmis en revue humaine standard.'),
  }),
  claim({
    claimId: 'CLM-2026-000142',
    status: 'UNDER_REVIEW',
    clientId: 'CLI-003',
    policyId: 'POL-2026-003',
    description: 'Portière arrière rayée sur toute la longueur pendant la nuit.',
    claimedAmount: 950,
    approvedAmount: 450,
    createdAt: hoursAgo(1),
    updatedAt: hoursAgo(1),
    timeline: review('lucas', 1, '[rule:standard_review] Évaluation IA indisponible : revue humaine.'),
  }),
  ...historyClaims(),
]

let claims = seedClaims()
let sequence = 200
const keys = new Map<string, { hash: string; response: ClaimResponse }>()

export function resetMockClaims() {
  claims = seedClaims()
  sequence = 200
  keys.clear()
}

export function mockClaims() {
  return claims
}

const problem = (status: number, slug: string, detail: string) =>
  HttpResponse.json(
    { type: `https://autoinsure.dev/problems/${slug}`, title: slug, status, detail },
    { status, headers: { 'content-type': 'application/problem+json' } },
  )

function triage(body: ClaimCreateBody, deductible: number) {
  const payable = Math.max(0, body.claimedAmount - deductible)
  const assessment = body.assessmentId ? mockAssessmentById(body.assessmentId) : undefined
  const fraud = assessment?.fraud?.score
  const autoApprove =
    assessment &&
    fraud !== undefined &&
    fraud < 0.3 &&
    payable <= 500 &&
    assessment.assessment.consistentWithDescription &&
    !assessment.assessment.needsHumanReview
  return { status: autoApprove ? ('APPROVED' as const) : ('UNDER_REVIEW' as const), payable }
}

const TRANSITIONS: Record<string, { from: ClaimResponse['status']; to: ClaimResponse['status']; role: string }> = {
  approve: { from: 'UNDER_REVIEW', to: 'APPROVED', role: 'adjuster' },
  reject: { from: 'UNDER_REVIEW', to: 'REJECTED', role: 'adjuster' },
  request_info: { from: 'UNDER_REVIEW', to: 'INFO_REQUESTED', role: 'adjuster' },
  provide_info: { from: 'INFO_REQUESTED', to: 'UNDER_REVIEW', role: 'customer' },
  mark_paid: { from: 'APPROVED', to: 'PAID', role: 'admin' },
}

const visibleClaim = (claimId: string) => {
  const user = currentMockUser()
  const found = claims.find((item) => item.claimId === claimId)
  return found && (user?.role !== 'customer' || found.clientId === user.clientId) ? found : undefined
}

export const claimHandlers = [
  http.get('*/api/v1/claims/:claimId', ({ params }) => {
    const found = visibleClaim(String(params.claimId))
    return found ? HttpResponse.json(found) : problem(404, 'claim-not-found', `Sinistre '${params.claimId}' introuvable.`)
  }),
  http.post('*/api/v1/claims/:claimId/transitions', async ({ params, request }) => {
    const found = visibleClaim(String(params.claimId))
    if (!found) return problem(404, 'claim-not-found', `Sinistre '${params.claimId}' introuvable.`)
    const { action, reason } = (await request.json()) as { action: string; reason?: string | null }
    const rule = TRANSITIONS[action]
    const user = currentMockUser()
    if (!rule || rule.role !== user?.role) return problem(403, 'forbidden-transition', "Ce rôle ne peut pas effectuer cette action.")
    if (consumeScenario('colleague-decides-next') && found.status === rule.from) {
      const now = new Date().toISOString()
      const taken: ClaimResponse = {
        ...found,
        status: 'APPROVED',
        version: (found.version ?? 1) + 1,
        updatedAt: now,
        timeline: [...(found.timeline ?? []), { action: 'approve', actor: 'marc', at: now, from: found.status, to: 'APPROVED', reason: null }],
      }
      claims = claims.map((item) => (item.claimId === taken.claimId ? taken : item))
      publishClaimEvent(taken, found.status, 'status_changed')
    }
    const latest = claims.find((item) => item.claimId === found.claimId) ?? found
    if (latest.status !== rule.from) return problem(409, 'invalid-transition', `Transition '${action}' impossible depuis ${latest.status}.`)
    const now = new Date().toISOString()
    const policy = SEED_POLICIES.find((candidate) => candidate.policyId === found.policyId)
    const afterDeductible = Math.max(0, found.claimedAmount - (policy?.deductible ?? 0))
    const payable = policy?.coverageLimit ? Math.min(afterDeductible, policy.coverageLimit) : afterDeductible
    const updated: ClaimResponse = {
      ...found,
      status: rule.to,
      approvedAmount: rule.to === 'APPROVED' ? payable : rule.to === 'REJECTED' ? 0 : found.approvedAmount,
      version: (found.version ?? 1) + 1,
      updatedAt: now,
      timeline: [...(found.timeline ?? []), { action, actor: user.sub, at: now, from: found.status, to: rule.to, reason: reason ?? null }],
    }
    claims = claims.map((item) => (item.claimId === updated.claimId ? updated : item))
    publishClaimEvent(updated, found.status, 'status_changed')
    if (updated.status === 'APPROVED' && updated.atFault) applyFaultMalus(updated.policyId, updated.claimId)
    return HttpResponse.json(updated)
  }),
  http.get('*/api/v1/claims', () => {
    const user = currentMockUser()
    return HttpResponse.json(user?.role === 'customer' ? claims.filter((item) => item.clientId === user.clientId) : claims)
  }),
  http.post('*/api/v1/claims', async ({ request }) => {
    if (consumeScenario('fail-next-claim')) {
      return problem(502, 'bad-gateway', 'Le service des sinistres ne répond pas.')
    }
    const key = request.headers.get('Idempotency-Key')
    if (!key) return problem(400, 'missing-idempotency-key', "Le header 'Idempotency-Key' est obligatoire pour déclarer un sinistre.")
    const raw = await request.text()
    const body = JSON.parse(raw) as ClaimCreateBody
    const previous = keys.get(key)
    if (previous) {
      if (previous.hash !== raw) {
        return problem(422, 'idempotency-key-reused', 'Cette clé Idempotency-Key a déjà été utilisée avec un contenu différent.')
      }
      return HttpResponse.json(previous.response, { status: 201 })
    }
    if (body.description.trim().length < 10) return problem(422, 'validation', 'La description est trop courte.')
    if (body.incidentDate > new Date().toISOString().slice(0, 10)) {
      return problem(422, 'validation', 'incidentDate ne peut pas être dans le futur.')
    }
    const policy = SEED_POLICIES.find((candidate) => candidate.policyId === body.policyId)
    if (!policy) return problem(404, 'policy-not-found', `La police '${body.policyId}' n'existe pas.`)
    const { status, payable } = triage(body, policy.deductible ?? 0)
    const snapshot = body.assessmentId ? mockAssessmentSummary(body.assessmentId) : undefined
    sequence += 1
    const now = new Date().toISOString()
    const created = claim({
      claimId: `CLM-2026-${String(sequence).padStart(6, '0')}`,
      status,
      policyId: body.policyId,
      clientId: policy.clientId,
      description: body.description,
      claimedAmount: body.claimedAmount,
      approvedAmount: status === 'APPROVED' ? payable : 0,
      atFault: body.atFault,
      assessmentId: body.assessmentId ?? null,
      assessment: snapshot as ClaimResponse['assessment'],
      priority: snapshot && ((snapshot.fraudScore ?? 0) >= 0.7 || snapshot.severity === 'severe') ? 'HIGH' : 'NORMAL',
      incidentDate: body.incidentDate,
      declarationDate: now.slice(0, 10),
      createdAt: now,
      updatedAt: now,
      timeline: [
        { action: 'submit', actor: currentMockUser()?.sub ?? 'unknown', at: now, from: null, to: 'SUBMITTED' },
        {
          action: status === 'APPROVED' ? 'auto_approve' : 'auto_review',
          actor: 'system',
          at: now,
          from: 'SUBMITTED',
          to: status,
          reason: status === 'APPROVED' ? '[rule:stp_auto_approve] Approbation automatique.' : '[rule:manual_review] Examen par un gestionnaire.',
        },
      ],
    })
    claims = [created, ...claims]
    keys.set(key, { hash: raw, response: created })
    publishClaimEvent(created, null, 'created')
    return HttpResponse.json(created, { status: 201 })
  }),
]
