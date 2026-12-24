import type { ClaimResponse } from '@/api/generated/model'

import { apiFetch } from './http'

export interface ClaimCreateBody {
  policyId: string
  incidentDate: string
  description: string
  claimedAmount: number
  atFault: boolean
  assessmentId?: string | null
}

export const CLAIM_DESCRIPTION_MIN = 10
export const CLAIM_DESCRIPTION_MAX = 2000

export function createClaim(body: ClaimCreateBody, idempotencyKey: string): Promise<ClaimResponse> {
  return apiFetch<ClaimResponse>('/api/v1/claims', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(body),
  })
}
