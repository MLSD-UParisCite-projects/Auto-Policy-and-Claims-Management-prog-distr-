import { getAssessmentsMock } from '@/api/generated/endpoints/assessments/assessments.msw'
import { getClaimsMock } from '@/api/generated/endpoints/claims/claims.msw'
import { getDashboardMock } from '@/api/generated/endpoints/dashboard/dashboard.msw'
import { getHealthMock } from '@/api/generated/endpoints/health/health.msw'
import { getPoliciesMock } from '@/api/generated/endpoints/policies/policies.msw'
import { getQuotesMock } from '@/api/generated/endpoints/quotes/quotes.msw'

import { assessmentHandlers } from './assessments'
import { authHandlers } from './auth'
import { claimHandlers } from './claims'
import { dashboardHandlers } from './dashboard'
import { eventHandlers } from './events'
import { policyHandlers } from './policies'

export const handlers = [
  ...authHandlers,
  ...policyHandlers,
  ...claimHandlers,
  ...dashboardHandlers,
  ...eventHandlers,
  ...assessmentHandlers,
  ...getPoliciesMock(),
  ...getClaimsMock(),
  ...getAssessmentsMock(),
  ...getQuotesMock(),
  ...getDashboardMock(),
  ...getHealthMock(),
]
