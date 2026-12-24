import { Link } from '@tanstack/react-router'
import { Menu, PanelLeftClose, PanelLeftOpen, RefreshCw, ShieldCheck } from 'lucide-react'
import { lazy, Suspense, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { UserInfo } from '@/api/generated/model'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { UserMenu } from '@/components/user-menu'
import { useClaimEvents } from '@/features/claims/use-claim-events'
import { cn } from '@/lib/utils'
import { NAV, type NavItem, type Role } from '@/lib/session'

const Preferences = lazy(() => import('@/components/preferences'))

const SIDEBAR_KEY = 'sidebar'

function useNavLabel(role: Role) {
  const { t } = useTranslation()
  return (item: NavItem) =>
    role === 'customer' && (item.key === 'policies' || item.key === 'claims')
      ? t(`nav.customer.${item.key}`)
      : t(`nav.${item.key}`)
}

const linkActive = { exact: true }

function Brand({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation()
  return (
    <Link to="/" className="flex items-center gap-2 rounded-md font-semibold tracking-tight">
      <ShieldCheck aria-hidden="true" className="size-6 shrink-0 text-brand" strokeWidth={2.25} />
      <span className={cn(compact && 'sr-only')}>{t('app.name')}</span>
    </Link>
  )
}

function SideNav({ role, collapsed, onNavigate }: { role: Role; collapsed?: boolean; onNavigate?: () => void }) {
  const { t } = useTranslation()
  const label = useNavLabel(role)
  return (
    <nav aria-label={t('nav.label')} className="flex flex-col gap-1">
      {NAV[role].map((item) => (
        <Link
          key={item.to}
          to={item.to}
          activeOptions={linkActive}
          onClick={onNavigate}
          title={collapsed ? label(item) : undefined}
          className={cn(
            'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground',
            'aria-[current=page]:bg-[color-mix(in_srgb,var(--brand)_12%,transparent)] aria-[current=page]:text-foreground',
            collapsed && 'justify-center px-0',
          )}
        >
          <item.icon aria-hidden="true" className="size-5 shrink-0 [[aria-current=page]_&]:text-brand" />
          <span className={cn(collapsed && 'sr-only')}>{label(item)}</span>
        </Link>
      ))}
    </nav>
  )
}

function BottomNav({ role }: { role: Role }) {
  const { t } = useTranslation()
  return (
    <nav
      aria-label={t('nav.label')}
      className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      {NAV[role].map((item) => (
        <Link
          key={item.to}
          to={item.to}
          activeOptions={linkActive}
          className="flex flex-col items-center gap-1 py-2 text-xs font-medium text-muted-foreground aria-[current=page]:text-brand"
        >
          <item.icon aria-hidden="true" className="size-5" />
          {t(`nav.short.${item.key as 'home' | 'policies' | 'declare' | 'claims'}`)}
        </Link>
      ))}
    </nav>
  )
}

export function AppShell({ user, children }: { user: UserInfo; children: ReactNode }) {
  const { t } = useTranslation()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === 'collapsed')
  const [sheetOpen, setSheetOpen] = useState(false)
  const isCustomer = user.role === 'customer'
  const stream = useClaimEvents(user)

  const toggle = () => {
    const next = !collapsed
    setCollapsed(next)
    if (next) localStorage.setItem(SIDEBAR_KEY, 'collapsed')
    else localStorage.removeItem(SIDEBAR_KEY)
  }

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        {t('app.skipToContent')}
      </a>
      <aside
        className={cn(
          'sticky top-0 hidden h-dvh shrink-0 flex-col border-r bg-card px-3 py-4 md:flex',
          collapsed ? 'w-16' : 'w-60',
        )}
      >
        <div className={cn('mb-6 flex h-9 items-center px-2', collapsed && 'justify-center px-0')}>
          <Brand compact={collapsed} />
        </div>
        <SideNav role={user.role} collapsed={collapsed} />
        <Button
          variant="ghost"
          size={collapsed ? 'icon' : 'sm'}
          onClick={toggle}
          aria-expanded={!collapsed}
          className={cn('mt-auto text-muted-foreground', collapsed ? 'self-center' : 'justify-start')}
        >
          {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
          <span className={cn(collapsed && 'sr-only')}>{collapsed ? t('nav.expand') : t('nav.collapse')}</span>
        </Button>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {import.meta.env.VITE_MOCK === '1' && (
          <p className="bg-secondary px-4 py-1.5 text-center text-sm text-muted-foreground">{t('app.mockBanner')}</p>
        )}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/90 px-4 backdrop-blur sm:px-6">
          {!isCustomer && (
            <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="md:hidden" aria-label={t('nav.open')}>
                  <Menu aria-hidden="true" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 px-3" closeLabel={t('nav.close')}>
                <SheetHeader className="px-2">
                  <SheetTitle>
                    <Brand />
                  </SheetTitle>
                </SheetHeader>
                <SideNav role={user.role} onNavigate={() => setSheetOpen(false)} />
              </SheetContent>
            </Sheet>
          )}
          <div className="md:hidden">
            <Brand />
          </div>
          <p role="status" className="ml-auto text-sm text-muted-foreground">
            {stream === 'reconnecting' && (
              <span className="inline-flex items-center gap-1.5">
                <RefreshCw aria-hidden="true" className="size-4 animate-spin" />
                <span className="hidden sm:inline">{t('live.reconnecting')}</span>
              </span>
            )}
          </p>
          <div className="flex items-center gap-1">
            <Suspense fallback={<div aria-hidden="true" className="h-9 w-[6.5rem]" />}>
              <Preferences />
            </Suspense>
            <UserMenu user={user} />
          </div>
        </header>
        <main
          id="main"
          tabIndex={-1}
          className={cn(
            'mx-auto w-full max-w-[1280px] flex-1 px-4 py-8 outline-none sm:px-6 sm:py-10',
            isCustomer && 'pb-24 md:pb-10',
          )}
        >
          {children}
        </main>
      </div>
      {isCustomer && <BottomNav role={user.role} />}
    </div>
  )
}
