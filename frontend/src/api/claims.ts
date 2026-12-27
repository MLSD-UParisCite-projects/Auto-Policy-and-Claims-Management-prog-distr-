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

export type ClaimAction = 'approve' | 'reject' | 'request_info' | 'provide_info' | 'mark_paid'

export const TRANSITION_REASON_MAX = 1000

export function transitionClaim(claimId: string, action: ClaimAction, reason?: string): Promise<ClaimResponse> {
  return apiFetch<ClaimResponse>(`/api/v1/claims/${encodeURIComponent(claimId)}/transitions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, reason: reason ?? null }),
  })
}

export interface ClaimEventData {
  claimId: string
  policyId?: string
  clientId?: string | null
  from?: ClaimResponse['status'] | null
  to: ClaimResponse['status']
  atFault?: boolean
  approvedAmount?: number
}

export interface ClaimCloudEvent {
  id: string
  type: string
  time?: string
  subject?: string
  data: ClaimEventData
}
