import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { transitionClaim } from '@/api/claims'
import { getGetClaimQueryKey, getListClaimsQueryKey } from '@/api/generated/endpoints/claims/claims'
import type { ClaimResponse, ClaimStatus } from '@/api/generated/model'
import { ApiError } from '@/api/http'

export type Decision = 'approve' | 'reject' | 'request_info'

export const DECISION_TARGET: Record<Decision, ClaimStatus> = {
  approve: 'APPROVED',
  reject: 'REJECTED',
  request_info: 'INFO_REQUESTED',
}

export interface DecisionInput {
  claimId: string
  action: Decision
  reason?: string
}

interface Snapshot {
  list?: ClaimResponse[]
  claim?: ClaimResponse
}

export function useDecision() {
  const queryClient = useQueryClient()
  const router = useRouter()
  const { t } = useTranslation()
  const listKey = getListClaimsQueryKey()

  const mutation = useMutation<ClaimResponse, unknown, DecisionInput, Snapshot>({
    mutationFn: ({ claimId, action, reason }) => transitionClaim(claimId, action, reason),
    onMutate: async ({ claimId, action }) => {
      const claimKey = getGetClaimQueryKey(claimId)
      await Promise.all([queryClient.cancelQueries({ queryKey: listKey }), queryClient.cancelQueries({ queryKey: claimKey })])
      const snapshot = { list: queryClient.getQueryData(listKey), claim: queryClient.getQueryData(claimKey) }
      const status = DECISION_TARGET[action]
      queryClient.setQueryData<ClaimResponse[]>(listKey, (current) =>
        current?.map((claim) => (claim.claimId === claimId ? { ...claim, status } : claim)),
      )
      queryClient.setQueryData<ClaimResponse>(claimKey, (current) => (current ? { ...current, status } : current))
      return snapshot
    },
    onError: (error, { claimId, action, reason }, snapshot) => {
      if (snapshot) {
        queryClient.setQueryData(listKey, snapshot.list)
        queryClient.setQueryData(getGetClaimQueryKey(claimId), snapshot.claim)
      }
      const open = {
        label: t('review.toast.open'),
        onClick: () => void router.navigate({ to: '/review/$claimId', params: { claimId } }),
      }
      if (error instanceof ApiError && error.status === 409) {
        toast.warning(t('review.toast.conflict', { id: claimId }), { id: `decision-${claimId}`, action: open })
      } else {
        toast.error(t('review.toast.failed', { id: claimId }), {
          id: `decision-${claimId}`,
          description: error instanceof ApiError ? error.message : t('errors.network'),
          action: { label: t('errors.retry'), onClick: () => mutation.mutate({ claimId, action, reason }) },
        })
      }
    },
    onSuccess: (claim, { action }) => {
      queryClient.setQueryData(getGetClaimQueryKey(claim.claimId), claim)
      queryClient.setQueryData<ClaimResponse[]>(listKey, (current) =>
        current?.map((item) => (item.claimId === claim.claimId ? claim : item)),
      )
      toast.success(t(`review.toast.${action}`, { id: claim.claimId }), { id: `decision-${claim.claimId}` })
    },
    onSettled: (_data, _error, { claimId }) => {
      void queryClient.invalidateQueries({ queryKey: listKey })
      void queryClient.invalidateQueries({ queryKey: getGetClaimQueryKey(claimId) })
    },
  })

  return mutation
}
