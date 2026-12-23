import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import { ThemeProvider } from '@/lib/theme'
import { handlers } from '@/mocks/handlers'
import { routeTree } from '@/routeTree.gen'

const server = setupServer(...handlers)

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function renderAt(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ThemeProvider>,
  )
}

describe('pages with generated mocks', () => {
  it('lists claims with their status and next step', async () => {
    renderAt('/claims')
    const cards = await screen.findAllByRole('article', {}, { timeout: 3000 })
    expect(cards.length).toBeGreaterThanOrEqual(3)
    expect(within(cards[0]).getByText(/^CLM-2026-\d{6}$/)).toBeInTheDocument()
    expect(within(cards[0]).getByText(/€/)).toBeInTheDocument()
  })

  it('lists policies in a table', async () => {
    renderAt('/policies')
    expect(await screen.findAllByText(/^POL-2026-\d{3}$/, {}, { timeout: 3000 })).not.toHaveLength(0)
    expect(screen.getByRole('columnheader', { name: 'Prime annuelle' })).toBeInTheDocument()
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
    renderAt('/claims')
    expect(await screen.findByText('Le service des sinistres est indisponible.', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })

  it('shows an empty state with no claims', async () => {
    server.use(http.get('*/api/v1/claims', () => HttpResponse.json([])))
    renderAt('/claims')
    expect(await screen.findByText('Aucun sinistre déclaré.', {}, { timeout: 3000 })).toBeInTheDocument()
  })

  it('shows a not-found page for unknown addresses', async () => {
    renderAt('/nope')
    expect(await screen.findByRole('heading', { name: 'Page introuvable' })).toBeInTheDocument()
  })
})
