import { createFileRoute } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { ComingSoon } from '@/components/coming-soon'
import { allow } from '@/lib/session'

export const Route = createFileRoute('/_app/claims/new')({
  beforeLoad: allow('customer'),
  component: Page,
})

function Page() {
  const { t } = useTranslation()
  return <ComingSoon title={t('nav.declare')} description={t('soon.declare')} />
}
