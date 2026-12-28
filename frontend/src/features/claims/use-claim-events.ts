import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import type { ClaimCloudEvent } from '@/api/claims'
import { getGetClaimQueryKey, getListClaimsQueryKey } from '@/api/generated/endpoints/claims/claims'
import { getGetDashboardKpisQueryKey } from '@/api/generated/endpoints/dashboard/dashboard'
import type { ClaimResponse, UserInfo } from '@/api/generated/model'
import { formatMoney } from '@/lib/format'

export type StreamState = 'connecting' | 'live' | 'reconnecting' | 'unavailable'

const STREAM_URL = '/api/v1/events/stream'
const MAX_BACKOFF = 30_000
const SEEN_LIMIT = 200
const POLICIES_KEY = '/api/v1/policies'
const POLICY_REFRESH_DELAY = 1500

export function useClaimEvents(user: UserInfo): StreamState {
  const queryClient = useQueryClient()
  const { t, i18n } = useTranslation()
  const [state, setState] = useState<StreamState>(typeof EventSource === 'undefined' ? 'unavailable' : 'connecting')
  const translate = useRef({ t, language: i18n.language })
  useEffect(() => {
    translate.current = { t, language: i18n.language }
  }, [t, i18n.language])

  useEffect(() => {
    if (typeof EventSource === 'undefined') return
    const seen = new Set<string>()
    const timers = new Set<ReturnType<typeof setTimeout>>()
    let source: EventSource | null = null
    let retry: ReturnType<typeof setTimeout> | undefined
    let backoff = 1000
    let closed = false

    const onClaimEvent = (message: MessageEvent<string>) => {
      let event: ClaimCloudEvent
      try {
        event = JSON.parse(message.data) as ClaimCloudEvent
      } catch {
        return
      }
      const id = event.id ?? message.lastEventId
      if (!event.data?.claimId || (id && seen.has(id))) return
      if (id) {
        seen.add(id)
        if (seen.size > SEEN_LIMIT) seen.delete(seen.values().next().value as string)
      }
      const { claimId, to, approvedAmount } = event.data
      queryClient.setQueryData<ClaimResponse>(getGetClaimQueryKey(claimId), (current) =>
        current ? { ...current, status: to, approvedAmount: approvedAmount ?? current.approvedAmount } : current,
      )
      queryClient.setQueryData<ClaimResponse[]>(getListClaimsQueryKey(), (current) =>
        current?.map((claim) => (claim.claimId === claimId ? { ...claim, status: to } : claim)),
      )
      void queryClient.invalidateQueries({ queryKey: getGetClaimQueryKey(claimId) })
      void queryClient.invalidateQueries({ queryKey: getListClaimsQueryKey() })
      void queryClient.invalidateQueries({ queryKey: getGetDashboardKpisQueryKey() })
      if (to === 'APPROVED' && event.data.atFault) {
        const refresh = () =>
          void queryClient.invalidateQueries({ predicate: (query) => String(query.queryKey[0]).startsWith(POLICIES_KEY) })
        timers.add(setTimeout(refresh, POLICY_REFRESH_DELAY))
      }

      if (message.type === 'claim.status_changed' && user.role === 'customer') {
        const { t: translateKey, language } = translate.current
        const amount = approvedAmount ? formatMoney(approvedAmount, language) : ''
        toast(translateKey(`live.toast.${to}`, { id: claimId, amount }), { id: `claim-${claimId}-${to}` })
      }
    }

    const connect = () => {
      if (closed) return
      source = new EventSource(STREAM_URL, { withCredentials: true })
      source.onopen = () => {
        backoff = 1000
        setState('live')
      }
      source.onerror = () => {
        if (closed || !source) return
        setState('reconnecting')
        if (source.readyState === EventSource.CLOSED) {
          source.close()
          retry = setTimeout(connect, backoff)
          backoff = Math.min(backoff * 2, MAX_BACKOFF)
        }
      }
      source.addEventListener('claim.status_changed', onClaimEvent as EventListener)
      source.addEventListener('claim.created', onClaimEvent as EventListener)
    }

    connect()
    return () => {
      closed = true
      clearTimeout(retry)
      timers.forEach(clearTimeout)
      source?.close()
    }
  }, [queryClient, user.role, user.sub])

  return state
}
