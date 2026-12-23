import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, Link, Outlet, type ErrorComponentProps } from '@tanstack/react-router'
import { MapPinOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { AppShell } from '@/components/app-shell'
import { EmptyState, QueryError } from '@/components/query-state'
import { Button } from '@/components/ui/button'

export interface RouterContext {
  queryClient: QueryClient
}

function NotFound() {
  const { t } = useTranslation()
  return (
    <div className="mx-auto max-w-md space-y-4 py-12">
      <h1 className="text-center text-2xl font-semibold">{t('errors.notFoundTitle')}</h1>
      <EmptyState icon={<MapPinOff />}>{t('errors.notFoundBody')}</EmptyState>
      <div className="text-center">
        <Button asChild>
          <Link to="/">{t('errors.backHome')}</Link>
        </Button>
      </div>
    </div>
  )
}

function RouteError({ error, reset }: ErrorComponentProps) {
  return (
    <div className="mx-auto max-w-xl py-12">
      <QueryError error={error} onRetry={reset} />
    </div>
  )
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
  notFoundComponent: NotFound,
  errorComponent: RouteError,
})
