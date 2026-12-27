import { createFileRoute, Link } from '@tanstack/react-router'
import { ShieldAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { homeFor, NAV } from '@/lib/session'

export const Route = createFileRoute('/_app/403')({ component: Forbidden })

function Forbidden() {
  const { t } = useTranslation()
  const { user } = Route.useRouteContext()
  const home = NAV[user.role][0]
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
      <ShieldAlert aria-hidden="true" className="size-10 text-brand" />
      <h1 className="text-2xl font-semibold">{t('forbidden.title')}</h1>
      <p className="text-muted-foreground">{t('forbidden.body', { role: t(`auth.roles.${user.role}`) })}</p>
      <Button asChild>
        <Link to={homeFor(user.role)}>{t('forbidden.goHome', { page: t(`nav.${home.key}`) })}</Link>
      </Button>
    </div>
  )
}
