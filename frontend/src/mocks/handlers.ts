import { getAssessmentsMock } from '@/api/generated/endpoints/assessments/assessments.msw'
import { getAuthMock } from '@/api/generated/endpoints/auth/auth.msw'
import { getClaimsMock } from '@/api/generated/endpoints/claims/claims.msw'
import { getDashboardMock } from '@/api/generated/endpoints/dashboard/dashboard.msw'
import { getHealthMock } from '@/api/generated/endpoints/health/health.msw'
import { getPoliciesMock } from '@/api/generated/endpoints/policies/policies.msw'
import { getQuotesMock } from '@/api/generated/endpoints/quotes/quotes.msw'

export const handlers = [
  ...getAuthMock(),
  ...getPoliciesMock(),
  ...getClaimsMock(),
  ...getAssessmentsMock(),
  ...getQuotesMock(),
  ...getDashboardMock(),
  ...getHealthMock(),
]
