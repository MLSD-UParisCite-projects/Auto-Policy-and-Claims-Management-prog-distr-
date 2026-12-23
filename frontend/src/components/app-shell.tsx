import { Link } from '@tanstack/react-router'
import { ShieldCheck } from 'lucide-react'
import { lazy, Suspense, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'


const Preferences = lazy(() => import('@/components/preferences'))

const NAV = [
  { to: '/', key: 'home' },
  { to: '/policies', key: 'policies' },
  { to: '/claims', key: 'claims' },
] as const

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        {t('app.skipToContent')}
      </a>
      {import.meta.env.VITE_MOCK === '1' && (
        <p className="bg-secondary px-4 py-1.5 text-center text-sm text-muted-foreground">{t('app.mockBanner')}</p>
      )}
      <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/75">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 px-4 sm:h-16 sm:flex-nowrap sm:px-6">
          <Link to="/" className="flex h-14 items-center gap-2 rounded-md font-semibold tracking-tight sm:h-auto">
            <ShieldCheck aria-hidden="true" className="size-6 text-brand" strokeWidth={2.25} />
            {t('app.name')}
          </Link>
          <nav
            aria-label={t('nav.label')}
            className="order-last -mx-2 flex w-[calc(100%+1rem)] gap-1 overflow-x-auto pb-2 sm:order-none sm:w-auto sm:flex-1 sm:pb-0"
          >
            {NAV.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                activeOptions={{ exact: item.to === '/' }}
                className="rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap text-muted-foreground hover:bg-accent hover:text-foreground aria-[current=page]:text-foreground aria-[current=page]:shadow-[inset_0_-2px_0_var(--brand)]"
              >
                {t(`nav.${item.key}`)}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1 sm:ml-0">
            <Suspense fallback={<div aria-hidden="true" className="h-9 w-[6.5rem]" />}>
              <Preferences />
            </Suspense>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 outline-none sm:px-6 sm:py-10">
        {children}
      </main>
    </div>
  )
}
