import { redirect } from '@tanstack/react-router'
import {
  Banknote,
  ClipboardList,
  CirclePlus,
  FileText,
  House,
  Inbox,
  LayoutDashboard,
  Settings,
  type LucideIcon,
} from 'lucide-react'

import { getMeQueryKey, getMeQueryOptions, useMe } from '@/api/generated/endpoints/auth/auth'
import type { UserInfo, UserInfoRole } from '@/api/generated/model'

export type Role = UserInfoRole

export interface NavItem {
  to: '/home' | '/policies' | '/claims/new' | '/claims' | '/review' | '/dashboard' | '/settings'
  key: 'home' | 'policies' | 'declare' | 'claims' | 'review' | 'dashboard' | 'settings'
  icon: LucideIcon
}

export const NAV: Record<Role, NavItem[]> = {
  customer: [
    { to: '/home', key: 'home', icon: House },
    { to: '/policies', key: 'policies', icon: FileText },
    { to: '/claims/new', key: 'declare', icon: CirclePlus },
    { to: '/claims', key: 'claims', icon: ClipboardList },
  ],
  adjuster: [
    { to: '/review', key: 'review', icon: Inbox },
    { to: '/dashboard', key: 'dashboard', icon: LayoutDashboard },
  ],
  admin: [
    { to: '/dashboard', key: 'dashboard', icon: LayoutDashboard },
    { to: '/policies', key: 'policies', icon: FileText },
    { to: '/claims', key: 'claims', icon: Banknote },
    { to: '/settings', key: 'settings', icon: Settings },
  ],
}

export const homeFor = (role: Role): NavItem['to'] => NAV[role][0].to

export const sessionKey = getMeQueryKey()

export const sessionQueryOptions = () => getMeQueryOptions({ query: { staleTime: 5 * 60_000, retry: false } })

export function useSession(): UserInfo | undefined {
  return useMe({ query: { staleTime: 5 * 60_000, retry: false } }).data?.user
}

export function safeNext(next: unknown): string | undefined {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
    return undefined
  }
  if (next === '/login' || next.startsWith('/login?')) return undefined
  return next
}

export function allow(...roles: Role[]) {
  return ({ context }: { context: { user: UserInfo } }) => {
    if (!roles.includes(context.user.role)) {
      throw redirect({ to: '/403' })
    }
  }
}
