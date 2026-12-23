import { screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { signInMock, signOutMock } from '@/mocks/auth'

import { renderApp, server } from './render'

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => signInMock('jean'))
afterEach(() => {
  server.resetHandlers()
  signOutMock()
})
afterAll(() => server.close())

describe('pages with generated mocks', () => {
  it('lists claims with their status and next step', async () => {
    renderApp('/claims')
    const cards = await screen.findAllByRole('article', {}, { timeout: 3000 })
    expect(cards.length).toBeGreaterThanOrEqual(3)
    expect(within(cards[0]).getByText(/^CLM-2026-\d{6}$/)).toBeInTheDocument()
    expect(within(cards[0]).getByText(/€/)).toBeInTheDocument()
  })

  it('lists policies in a table', async () => {
    renderApp('/policies')
    expect(await screen.findAllByText(/^POL-2026-\d{3}$/, {}, { timeout: 3000 })).not.toHaveLength(0)
    expect(screen.getByRole('columnheader', { name: 'Prime annuelle' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Mes contrats' })).toBeInTheDocument()
  })

  it('greets the customer by first name', async () => {
    renderApp('/home')
    expect(await screen.findByRole('heading', { level: 1, name: 'Bonjour Jean' })).toBeInTheDocument()
  })

  it('shows the server problem detail and a retry button', async () => {
    server.use(
      http.get('*/api/v1/claims', () =>
        HttpResponse.json(
          { type: 'about:blank', title: 'Service Unavailable', status: 503, detail: 'Le service des sinistres est indisponible.' },
          { status: 503, headers: { 'content-type': 'application/problem+json' } },
        ),
      ),
    )
    renderApp('/claims')
    expect(await screen.findByText('Le service des sinistres est indisponible.', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })

  it('shows an empty state with no claims', async () => {
    server.use(http.get('*/api/v1/claims', () => HttpResponse.json([])))
    renderApp('/claims')
    expect(await screen.findByText('Aucun sinistre déclaré.', {}, { timeout: 3000 })).toBeInTheDocument()
  })

  it('shows a not-found page for unknown addresses', async () => {
    renderApp('/nope')
    expect(await screen.findByRole('heading', { name: 'Page introuvable' })).toBeInTheDocument()
  })
})
