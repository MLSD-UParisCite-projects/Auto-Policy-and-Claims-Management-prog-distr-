import { http, HttpResponse } from 'msw'

import type { UserInfo } from '@/api/generated/model'

const STORAGE_KEY = 'mock-session'

const ACCOUNTS: Record<string, { password: string; user: UserInfo }> = {
  jean: { password: 'jean123', user: { sub: 'jean', name: 'Jean Dupont', role: 'customer', clientId: 'CLI-001' } },
  claire: { password: 'claire123', user: { sub: 'claire', name: 'Claire Martin', role: 'adjuster', clientId: null } },
  admin: { password: 'admin123', user: { sub: 'admin', name: 'Admin AutoInsure', role: 'admin', clientId: null } },
}

const memory = new Map<string, string>()
const store = {
  get: () => (typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : (memory.get(STORAGE_KEY) ?? null)),
  set: (value: string) => (typeof localStorage !== 'undefined' ? localStorage.setItem(STORAGE_KEY, value) : memory.set(STORAGE_KEY, value)),
  clear: () => (typeof localStorage !== 'undefined' ? localStorage.removeItem(STORAGE_KEY) : memory.delete(STORAGE_KEY)),
}

const problem = (status: number, slug: string, detail: string) =>
  HttpResponse.json(
    { type: `https://autoinsure.dev/problems/${slug}`, title: status === 401 ? 'Unauthorized' : 'Error', status, detail },
    { status, headers: { 'content-type': 'application/problem+json' } },
  )

export function currentMockUser(): UserInfo | null {
  const username = store.get()
  return username ? (ACCOUNTS[username]?.user ?? null) : null
}

export function signInMock(username: keyof typeof ACCOUNTS) {
  store.set(username)
}

export function signOutMock() {
  store.clear()
}

export const authHandlers = [
  http.post('*/api/v1/auth/login', async ({ request }) => {
    const body = (await request.json()) as { username?: string; password?: string }
    const account = body.username ? ACCOUNTS[body.username] : undefined
    if (!account || account.password !== body.password) {
      return problem(401, 'invalid-credentials', 'Identifiant ou mot de passe incorrect.')
    }
    store.set(body.username!)
    return HttpResponse.json({ user: account.user })
  }),
  http.post('*/api/v1/auth/logout', () => {
    store.clear()
    return new HttpResponse(null, { status: 204 })
  }),
  http.get('*/api/v1/auth/me', () => {
    const user = currentMockUser()
    return user ? HttpResponse.json({ user }) : problem(401, 'unauthorized', 'Authentification requise.')
  }),
]
