import type { AssessmentSummary, FraudLevel, Severity } from '@/api/assessment/model'
import type { ClaimEventItem, ClaimResponse } from '@/api/generated/model'

const POLICIES = [
  { policyId: 'POL-2026-002', clientId: 'CLI-002', actor: 'marie', deductible: 300 },
  { policyId: 'POL-2026-003', clientId: 'CLI-003', actor: 'lucas', deductible: 500 },
]

const DESCRIPTIONS = [
  'Rayure sur l’aile avant en sortant d’un parking.',
  'Rétroviseur cassé par un véhicule qui passait.',
  'Pare-chocs arrière enfoncé à un feu rouge.',
  'Impact de gravillon sur le pare-brise.',
  'Portière enfoncée sur un parking de supermarché.',
  'Phare avant brisé lors d’une manœuvre.',
]

function random(seed: number) {
  let state = seed
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296
    return state / 4_294_967_296
  }
}

const iso = (time: number) => new Date(time).toISOString()

export function historyClaims(now = Date.now(), count = 48): ClaimResponse[] {
  const next = random(2026)
  return Array.from({ length: count }, (_, index) => {
    const policy = POLICIES[index % POLICIES.length]
    const declared = now - (2 + next() * 56) * 86_400_000
    const costMin = Math.round(150 + next() * 1400)
    const costMax = Math.round(costMin * (1.4 + next() * 0.8))
    const claimed = Math.round(((costMin + costMax) / 2) * (0.75 + next() * 0.6))
    const fraudScore = Math.round(Math.pow(next(), 2.2) * 100) / 100
    const fraudLevel: FraudLevel = fraudScore >= 0.7 ? 'HIGH' : fraudScore >= 0.3 ? 'MEDIUM' : 'LOW'
    const severity: Severity = costMax > 1800 ? 'severe' : costMax > 700 ? 'moderate' : 'minor'
    const payable = Math.max(0, claimed - policy.deductible)
    const stp = fraudScore < 0.3 && payable <= 500 && payable > 0
    const rejected = !stp && (fraudLevel === 'HIGH' || next() < 0.18)
    const decidedAt = declared + (stp ? 1000 : (4 + next() * 60) * 3_600_000)
    const paid = !rejected && next() < 0.45 && decidedAt + 3 * 86_400_000 < now
    const status = rejected ? 'REJECTED' : paid ? 'PAID' : 'APPROVED'
    const assessmentId = `h${String(index).padStart(7, '0')}-0000-4000-8000-000000000000`
    const snapshot: AssessmentSummary = {
      assessmentId,
      policyId: policy.policyId,
      clientId: policy.clientId,
      createdAt: iso(declared),
      severity,
      costMin,
      costMax,
      aiConsistent: fraudLevel !== 'HIGH',
      needsHumanReview: !stp,
      fraudScore,
      fraudLevel,
      reasons: [],
      summary: 'Dégâts constatés sur les photos.',
      photoCount: 0,
      details: {
        assessment: {
          isVehiclePhoto: true,
          damagedParts: [],
          overallSeverity: severity,
          estimatedCostMinEur: costMin,
          estimatedCostMaxEur: costMax,
          consistentWithDescription: fraudLevel !== 'HIGH',
          inconsistencies: [],
          imageQualityIssues: [],
          confidence: 0.8,
          needsHumanReview: !stp,
          summary: 'Dégâts constatés sur les photos.',
        },
        fraud: { score: fraudScore, level: fraudLevel, mlScore: fraudScore, reasons: [], topFeatures: [], modelVersion: 'mock' },
        ai: { provider: 'mock', model: 'mock', promptVersion: 'mock', inputTokens: 0, outputTokens: 0, latencyMs: 0 },
      },
    }
    const timeline: ClaimEventItem[] = [
      { action: 'submit', actor: policy.actor, at: iso(declared), from: null, to: 'SUBMITTED' },
      stp
        ? { action: 'auto_approve', actor: 'system', at: iso(declared + 1000), from: 'SUBMITTED', to: 'APPROVED', reason: '[rule:stp_auto_approve] Approbation automatique STP.' }
        : { action: 'auto_review', actor: 'system', at: iso(declared + 1000), from: 'SUBMITTED', to: 'UNDER_REVIEW', reason: '[rule:standard_review] Revue humaine.' },
    ]
    if (!stp) {
      timeline.push({
        action: rejected ? 'reject' : 'approve',
        actor: 'claire',
        at: iso(decidedAt),
        from: 'UNDER_REVIEW',
        to: rejected ? 'REJECTED' : 'APPROVED',
        reason: rejected ? 'Les photos ne correspondent pas aux circonstances déclarées.' : null,
      })
    }
    if (paid) timeline.push({ action: 'mark_paid', actor: 'admin', at: iso(decidedAt + 3 * 86_400_000), from: 'APPROVED', to: 'PAID', reason: null })
    return {
      claimId: `CLM-2026-${String(index + 1).padStart(6, '0')}`,
      policyId: policy.policyId,
      clientId: policy.clientId,
      description: DESCRIPTIONS[index % DESCRIPTIONS.length],
      claimedAmount: claimed,
      approvedAmount: rejected ? 0 : payable,
      atFault: next() < 0.3,
      assessmentId,
      priority: 'NORMAL',
      assessment: snapshot as unknown as ClaimResponse['assessment'],
      status,
      incidentDate: iso(declared - 86_400_000).slice(0, 10),
      declarationDate: iso(declared).slice(0, 10),
      rejectionReason: rejected ? 'Les photos ne correspondent pas aux circonstances déclarées.' : null,
      version: timeline.length,
      createdAt: iso(declared),
      updatedAt: timeline[timeline.length - 1].at,
      timeline,
    }
  })
}
