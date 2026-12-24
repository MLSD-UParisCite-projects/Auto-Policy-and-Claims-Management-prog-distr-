import { getAssessmentsMock } from '@/api/generated/endpoints/assessments/assessments.msw'
import { getClaimsMock } from '@/api/generated/endpoints/claims/claims.msw'
import { getDashboardMock } from '@/api/generated/endpoints/dashboard/dashboard.msw'
import { getHealthMock } from '@/api/generated/endpoints/health/health.msw'
import { getPoliciesMock } from '@/api/generated/endpoints/policies/policies.msw'
import { getQuotesMock } from '@/api/generated/endpoints/quotes/quotes.msw'

import { authHandlers } from './auth'
import { policyHandlers } from './policies'

export const handlers = [
  ...authHandlers,
  ...policyHandlers,
  ...getPoliciesMock(),
  ...getClaimsMock(),
  ...getAssessmentsMock(),
  ...getQuotesMock(),
  ...getDashboardMock(),
  ...getHealthMock(),
]
