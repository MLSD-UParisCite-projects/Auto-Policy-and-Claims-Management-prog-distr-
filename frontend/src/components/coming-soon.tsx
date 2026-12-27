import { Clock } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/query-state'

export function ComingSoon({ title, description }: { title: string; description: string }) {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={title} intro={description} />
      <p className="inline-flex items-center gap-2 rounded-full bg-secondary px-3 py-1 text-sm text-muted-foreground">
        <Clock aria-hidden="true" className="size-4" />
        {t('soon.badge')}
      </p>
    </>
  )
}
