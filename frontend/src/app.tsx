import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRouter, RouterProvider, type RouterHistory } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { z } from 'zod'

import { getLoginMutationKey } from '@/api/generated/endpoints/auth/auth'
import { ApiError } from '@/api/http'
import { sessionKey } from '@/lib/session'
import { ThemeProvider } from '@/lib/theme'

import { routeTree } from './routeTree.gen'

z.config({ jitless: true })

const Toaster = lazy(() => import('@/components/ui/sonner').then((m) => ({ default: m.Toaster })))

export function createAppRouter(options: { history?: RouterHistory; retry?: boolean } = {}) {
  const onApiError = (error: unknown) => {
    if (!(error instanceof ApiError) || error.status !== 401) return
    const { pathname, href } = router.state.location
    if (pathname === '/login') return
    queryClient.removeQueries({ queryKey: sessionKey })
    void router.navigate({ to: '/login', search: { next: href, expired: true }, replace: true })
  }

  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (query.queryKey[0] !== sessionKey[0]) onApiError(error)
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        if (mutation.options.mutationKey?.[0] !== getLoginMutationKey()[0]) onApiError(error)
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (failureCount, error) =>
          options.retry !== false &&
          !(error instanceof ApiError && error.status >= 400 && error.status < 500) &&
          failureCount < 2,
      },
    },
  })

  const router = createRouter({
    routeTree,
    history: options.history,
    context: { queryClient },
    defaultPreload: 'intent',
    scrollRestoration: true,
  })

  return { queryClient, router }
}

export type AppRouter = ReturnType<typeof createAppRouter>['router']

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter
  }
}

export function App({ router, queryClient }: ReturnType<typeof createAppRouter>) {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
        <Suspense>
          <Toaster position="top-center" />
        </Suspense>
      </QueryClientProvider>
    </ThemeProvider>
  )
}
