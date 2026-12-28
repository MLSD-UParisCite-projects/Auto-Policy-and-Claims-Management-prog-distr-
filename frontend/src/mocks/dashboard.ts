import { http, HttpResponse } from 'msw'

import { claimStats, policyStats } from '@/features/dashboard/stats'

import { currentMockUser } from './auth'
import { mockClaims } from './claims'
import { mockPolicies } from './policies'
import { consumeScenario } from './scenarios'

export const dashboardHandlers = [
  http.get('*/api/v1/dashboard/kpis', () => {
    const user = currentMockUser()
    if (!user || user.role === 'customer') {
      return HttpResponse.json(
        { type: 'https://autoinsure.dev/problems/forbidden', title: 'forbidden', status: 403, detail: 'Accès réservé au personnel.' },
        { status: 403, headers: { 'content-type': 'application/problem+json' } },
      )
    }
    if (consumeScenario('dashboard-down')) {
      return HttpResponse.json(
        { type: 'https://autoinsure.dev/problems/upstream-unavailable', title: 'upstream-unavailable', status: 503, detail: 'Service claim-service injoignable.' },
        { status: 503, headers: { 'content-type': 'application/problem+json' } },
      )
    }
    const policies = policyStats(mockPolicies())
    const claims = claimStats(mockClaims(), Date.now())
    const lossRatio = policies.premiumsTotal > 0 ? Math.round((claims.approvedTotal / policies.premiumsTotal) * 10_000) / 10_000 : 0
    return HttpResponse.json({ policies, claims, lossRatio })
  }),
]
