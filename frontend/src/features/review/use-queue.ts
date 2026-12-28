import { useMemo } from 'react'

import { useListClaims } from '@/api/generated/endpoints/claims/claims'
import { useGetAll } from '@/api/policy/endpoints/policies/policies'
import { selectPolicyPage, type Policy } from '@/features/policies/policy'

import { buildQueue, type QueueSearch } from './queue'

const POLICY_PAGE = { size: 100 }
const NO_CLAIMS: never[] = []

export function useQueue(search: QueueSearch) {
  const claims = useListClaims()
  const policies = useGetAll(POLICY_PAGE, { query: { ...selectPolicyPage.query, staleTime: 60_000 } })
  const byId = useMemo(
    () => new Map<string, Policy>((policies.data?.items ?? []).map((policy) => [policy.policyId, policy])),
    [policies.data],
  )
  const all = claims.data ?? NO_CLAIMS
  const rows = useMemo(() => buildQueue(all, byId, search), [all, byId, search])
  return { claims, all, rows, policies: byId }
}
