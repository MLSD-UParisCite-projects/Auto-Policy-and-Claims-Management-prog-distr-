import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import { safeNext } from '@/lib/session'
import { signInMock, signOutMock } from '@/mocks/auth'

import { renderApp, server } from './render'

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  signOutMock()
})
afterAll(() => server.close())

const navLinks = async () => {
  const nav = (await screen.findAllByRole('navigation', { name: 'Navigation principale' }))[0]
  return within(nav)
    .getAllByRole('link')
    .map((link) => link.textContent?.trim())
}

async function signIn(username: string, password: string) {
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Identifiant'), username)
  await user.type(screen.getByLabelText('Mot de passe'), password)
  await user.click(screen.getByRole('button', { name: 'Se connecter' }))
  return user
}

describe('authentication', () => {
  it('sends a deep link through login and back', async () => {
    const { router } = renderApp('/claims')
    expect(await screen.findByRole('heading', { name: 'Connexion' })).toBeInTheDocument()
    expect(router.state.location.search).toEqual({ next: '/claims' })
    await signIn('jean', 'jean123')
    expect(await screen.findByRole('heading', { level: 1, name: 'Mes sinistres' }, { timeout: 3000 })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/claims')
  })

  it.each([
    ['jean', 'jean123', '/home', ['Accueil', 'Mes contrats', 'Déclarer un sinistre', 'Mes sinistres']],
    ['claire', 'claire123', '/review', ['File des sinistres', 'Tableau de bord']],
    ['admin', 'admin123', '/dashboard', ['Tableau de bord', 'Contrats', 'Sinistres', 'Paramètres']],
  ])('%s lands on their home and only sees their own menu', async (username, password, home, menu) => {
    const { router } = renderApp('/login')
    await signIn(username, password)
    await waitFor(() => expect(router.state.location.pathname).toBe(home))
    expect(await navLinks()).toEqual(menu)
  })

  it.each([
    ['jean', '/home'],
    ['claire', '/review'],
    ['admin', '/dashboard'],
  ] as const)('the root address sends %s to %s', async (username, home) => {
    signInMock(username)
    const { router } = renderApp('/')
    await waitFor(() => expect(router.state.location.pathname).toBe(home))
  })

  it.each([
    ['jean', '/dashboard', 'Aller à : Accueil'],
    ['jean', '/review', 'Aller à : Accueil'],
    ['claire', '/policies', 'Aller à : File des sinistres'],
    ['claire', '/claims/new', 'Aller à : File des sinistres'],
    ['admin', '/claims/new', 'Aller à : Tableau de bord'],
  ] as const)('%s opening %s gets a 403 page that suggests where to go', async (username, path, suggestion) => {
    signInMock(username)
    const { router } = renderApp(path)
    expect(await screen.findByRole('heading', { name: 'Accès réservé' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/403')
    expect(screen.getByRole('link', { name: suggestion })).toBeInTheDocument()
  })

  it('shows the server message on wrong credentials and stays on the page', async () => {
    const { router } = renderApp('/login')
    await signIn('jean', 'wrong')
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Identifiant ou mot de passe incorrect.')
    expect(router.state.location.pathname).toBe('/login')
  })

  it('validates empty fields without calling the server', async () => {
    renderApp('/login')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Se connecter' }))
    expect(await screen.findAllByText('Ce champ est obligatoire.')).toHaveLength(2)
    expect(screen.getByLabelText('Identifiant')).toHaveAttribute('aria-invalid', 'true')
  })

  it('disables the button while signing in', async () => {
    server.use(
      http.post('*/api/v1/auth/login', async () => {
        await delay('infinite')
        return HttpResponse.json({})
      }),
    )
    renderApp('/login')
    await signIn('jean', 'jean123')
    expect(await screen.findByRole('button', { name: 'Connexion…' })).toBeDisabled()
  })

  it('fills the form from a demo account chip', async () => {
    renderApp('/login')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Claire/ }))
    expect(screen.getByLabelText('Identifiant')).toHaveValue('claire')
    expect(screen.getByLabelText('Mot de passe')).toHaveValue('claire123')
  })

  it('shows and hides the password', async () => {
    renderApp('/login')
    const user = userEvent.setup()
    const field = await screen.findByLabelText('Mot de passe')
    expect(field).toHaveAttribute('type', 'password')
    await user.click(screen.getByRole('button', { name: 'Afficher le mot de passe' }))
    expect(field).toHaveAttribute('type', 'text')
    expect(screen.getByRole('button', { name: 'Masquer le mot de passe' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('signs out and protects pages again', async () => {
    signInMock('jean')
    const { router } = renderApp('/home')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Compte de Jean Dupont' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Se déconnecter' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    await router.navigate({ to: '/home' })
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
  })

  it('sends the user to login when the session expires', async () => {
    signInMock('jean')
    const { router } = renderApp('/home')
    await screen.findByRole('heading', { level: 1, name: 'Bonjour Jean' })
    signOutMock()
    server.use(
      http.post('*/api/v1/quotes', () =>
        HttpResponse.json({ status: 401, title: 'Unauthorized' }, { status: 401, headers: { 'content-type': 'application/problem+json' } }),
      ),
    )
    await router.navigate({ to: '/quote' })
    expect(await screen.findByText('Votre session a expiré. Reconnectez-vous pour continuer.', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(router.state.location.search).toEqual({ next: '/quote', expired: true })
  })

  it('redirects a signed-in user away from the login page', async () => {
    signInMock('claire')
    const { router } = renderApp('/review')
    await screen.findByRole('heading', { level: 1, name: 'File des sinistres' })
    await router.navigate({ to: '/login' })
    await waitFor(() => expect(router.state.location.pathname).toBe('/review'))
  })
})

describe('safeNext', () => {
  it.each([
    ['/claims?status=PAID', '/claims?status=PAID'],
    ['//evil.example', undefined],
    ['/\\evil.example', undefined],
    ['https://evil.example', undefined],
    ['/login?next=/x', undefined],
    [42, undefined],
  ])('%s -> %s', (input, expected) => {
    expect(safeNext(input)).toBe(expected)
  })
})
