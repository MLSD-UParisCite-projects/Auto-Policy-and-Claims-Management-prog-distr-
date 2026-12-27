import { createFileRoute } from '@tanstack/react-router'

import { ClaimWizard } from '@/features/fnol/claim-wizard'
import { allow } from '@/lib/session'

export const Route = createFileRoute('/_app/claims/new')({
  beforeLoad: allow('customer'),
  component: ClaimWizard,
})
