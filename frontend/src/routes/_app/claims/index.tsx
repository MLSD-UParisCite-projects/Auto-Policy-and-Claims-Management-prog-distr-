import { createFileRoute } from '@tanstack/react-router'
import { FileText } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { useListClaims } from '@/api/generated/endpoints/claims/claims'
import { EmptyState, PageHeader, QueryError } from '@/components/query-state'
import { ClaimCard, ClaimCardSkeleton } from '@/features/claim-card'
import { allow, useSession } from '@/lib/session'

export const Route = createFileRoute('/_app/claims/')({
  beforeLoad: allow('customer', 'admin'),
  component: ClaimsPage,
})

function ClaimsPage() {
  const { t } = useTranslation()
  const user = useSession()
  const claims = useListClaims()
  return (
    <>
      <PageHeader
        title={user?.role === 'customer' ? t('nav.customer.claims') : t('claims.title')}
        intro={t('claims.intro')}
      />
      <section aria-busy={claims.isPending} aria-live="polite" className="grid gap-4">
        {claims.isPending && [0, 1, 2].map((i) => <ClaimCardSkeleton key={i} />)}
        {claims.isError && <QueryError error={claims.error} onRetry={() => void claims.refetch()} />}
        {claims.data?.length === 0 && <EmptyState icon={<FileText />}>{t('claims.empty')}</EmptyState>}
        {claims.data?.map((claim) => <ClaimCard key={claim.claimId} claim={claim} />)}
      </section>
    </>
  )
}
