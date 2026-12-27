import { sse } from 'msw/sse'

import type { ClaimCloudEvent } from '@/api/claims'
import type { ClaimResponse } from '@/api/generated/model'

import { currentMockUser } from './auth'

type EventName = 'claim.created' | 'claim.status_changed'

interface Subscriber {
  clientId: string | null | undefined
  staff: boolean
  send: (event: ClaimCloudEvent, name: EventName) => void
}

const subscribers = new Set<Subscriber>()
let sequence = 0

export function publishClaimEvent(claim: ClaimResponse, from: ClaimResponse['status'] | null, type: 'created' | 'status_changed') {
  sequence += 1
  const event: ClaimCloudEvent = {
    id: crypto.randomUUID(),
    type: `com.autoinsure.claim.${type}`,
    time: new Date().toISOString(),
    subject: claim.claimId,
    data: {
      claimId: claim.claimId,
      policyId: claim.policyId,
      clientId: claim.clientId,
      from,
      to: claim.status,
      atFault: claim.atFault,
      approvedAmount: claim.approvedAmount,
    },
  }
  for (const subscriber of subscribers) {
    if (subscriber.staff || subscriber.clientId === claim.clientId) subscriber.send(event, `claim.${type}` as EventName)
  }
}

const streamHandler = () =>
  sse<Record<EventName, string>>('*/api/v1/events/stream', ({ client }) => {
    const user = currentMockUser()
    if (!user) {
      client.close()
      return
    }
    subscribers.add({
      clientId: user.clientId,
      staff: user.role !== 'customer',
      send: (event, name) => client.send({ id: `${Date.now()}-${sequence}`, event: name, data: JSON.stringify(event) }),
    })
  })

export const eventHandlers = typeof EventSource === 'undefined' ? [] : [streamHandler()]
