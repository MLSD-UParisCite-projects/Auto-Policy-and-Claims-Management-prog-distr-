import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ClaimResponse } from '@/api/generated/model'
import { withDefaults } from '@/features/policies/policy'
import { featureText } from '@/features/review/format'
import { buildQueue, formatAge, neighbours, payableOf, recommend, slaOf, validateQueueSearch } from '@/features/review/queue'
import i18n from '@/i18n'
import { signInMock, signOutMock } from '@/mocks/auth'
import { mockClaims } from '@/mocks/claims'
import { SEED_POLICIES } from '@/mocks/policies'

import { renderApp, server } from './render'

const toasts = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn() }))
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...toasts, info: vi.fn() }) }
})

const WAIT = { timeout: 3000 }

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => signInMock('claire'))
afterEach(() => {
  server.resetHandlers()
  signOutMock()
  Object.values(toasts).forEach((spy) => spy.mockReset())
})
afterAll(() => server.close())

const policies = new Map(SEED_POLICIES.map((policy) => [policy.policyId, withDefaults(policy)]))
const QUEUE_ORDER = ['CLM-2026-000131', 'CLM-2026-000134', 'CLM-2026-000101', 'CLM-2026-000138', 'CLM-2026-000140', 'CLM-2026-000142']

const rowIds = () =>
  within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.querySelector('a')?.textContent)

describe('queue logic', () => {
  it('puts high priority first, then the oldest claims', () => {
    expect(buildQueue(mockClaims(), policies, {}).map((row) => row.claimId)).toEqual(QUEUE_ORDER)
  })

  it('filters by fraud level and sorts by any column', () => {
    expect(buildQueue(mockClaims(), policies, { fraud: 'HIGH' }).map((row) => row.claimId)).toEqual(['CLM-2026-000131'])
    const byAmount = buildQueue(mockClaims(), policies, { sort: 'amount', dir: 'asc' }).map((row) => row.amount)
    expect(byAmount).toEqual([...byAmount].sort((a, b) => a - b))
    expect(buildQueue(mockClaims(), policies, { view: 'waiting' }).map((row) => row.claimId)).toEqual(['CLM-2026-000112'])
  })

  it('keeps only known values from the URL', () => {
    expect(validateQueueSearch({ view: 'done', fraud: 'HIGH', sort: 'age', dir: 'asc', page: '2' })).toEqual({
      view: 'done',
      fraud: 'HIGH',
      sort: 'age',
      dir: 'asc',
      page: 2,
    })
    expect(validateQueueSearch({ view: 'x', fraud: 'low', sort: 'drop', dir: 'up', page: '-1' })).toEqual({
      view: undefined,
      fraud: undefined,
      sort: undefined,
      dir: undefined,
      page: undefined,
    })
  })

  it('turns the SLA amber after 24 h and red after 48 h', () => {
    const now = Date.parse('2026-12-10T12:00:00Z')
    expect(slaOf('2026-12-10T02:00:00Z', now)).toEqual({ hours: 10, tone: 'ok' })
    expect(slaOf('2026-12-09T11:00:00Z', now).tone).toBe('warn')
    expect(slaOf('2026-12-08T11:00:00Z', now).tone).toBe('late')
    expect(formatAge(52, 'fr')).toBe('2 j 4 h')
    expect(formatAge(0.25, 'fr')).toBe('15 min')
  })

  it('computes the payable amount: claimed minus deductible, capped at the limit', () => {
    expect(payableOf(1250, 300, 25000)).toEqual({ afterDeductible: 950, capped: false, payable: 950 })
    expect(payableOf(30000, 500, 20000)).toEqual({ afterDeductible: 29500, capped: true, payable: 20000 })
    expect(payableOf(200, 300, 0).payable).toBe(0)
  })

  it('finds the next claim to open', () => {
    const rows = buildQueue(mockClaims(), policies, {})
    expect(neighbours(rows, 'CLM-2026-000134')).toEqual({ previous: 'CLM-2026-000131', next: 'CLM-2026-000101', position: 1 })
    expect(neighbours(rows, 'CLM-2026-000087')).toEqual({ next: 'CLM-2026-000131', position: -1 })
  })

  it('explains fraud features in plain words', () => {
    const t = i18n.getFixedT('fr')
    expect(featureText({ name: 'daysSincePolicyStart', value: 2, typical: 210, deviation: 3 }, t, 'fr')).toBe(
      'Déclaré 2 jours après le début du contrat ; habituel : 210 jours',
    )
    expect(featureText({ name: 'aiCostToClaimedRatio', value: 0.42, typical: 0.95, deviation: 2 }, t, 'fr').replace(/\s/g, ' ')).toBe(
      'Estimation des photos égale à 42 % du montant déclaré ; habituel : 95 %',
    )
  })

  it('recommends, never decides', () => {
    const snapshot = (claim: string) => buildQueue(mockClaims(), policies, { view: 'all' }).find((row) => row.claimId === claim)!.claim
    const summary = (claim: ClaimResponse) => claim.assessment as never
    expect(recommend(summary(snapshot('CLM-2026-000131')), 3300)).toBe('investigate')
    expect(recommend(summary(snapshot('CLM-2026-000138')), 610)).toBe('review')
    expect(recommend(summary(snapshot('CLM-2026-000101')), 640)).toBe('approve')
    expect(recommend(null, 640)).toBe('review')
  })
})

describe('review queue page', () => {
  it('lists the claims to review with priority, fraud and SLA', async () => {
    renderApp('/review')
    await screen.findByRole('table', {}, WAIT)
    expect(rowIds()).toEqual(QUEUE_ORDER)
    const views = screen.getByRole('navigation', { name: 'Filtrer par étape' })
    expect(within(views).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'À traiter 6',
      'En attente de l’assuré 1',
      'Décidés 49',
      'Tous 57',
    ])
    const first = within(screen.getByRole('table')).getAllByRole('row')[1]
    expect(within(first).getByText('Haute')).toBeInTheDocument()
    expect(within(first).getByText('Marie Martin')).toBeInTheDocument()
    expect(within(first).getByText('Élevé')).toBeInTheDocument()
    expect(within(first).getByText('(plus de 24 h)')).toBeInTheDocument()
    const late = within(screen.getByRole('table')).getAllByRole('row')[3]
    expect(within(late).getByText('(plus de 48 h, délai dépassé)')).toBeInTheDocument()
  })

  it('keeps filters and sorting in the URL', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/review')
    await screen.findByRole('table', {}, WAIT)
    await user.click(within(screen.getByRole('navigation', { name: 'Filtrer par risque de fraude' })).getByRole('link', { name: 'Faible' }))
    await waitFor(() => expect(router.state.location.search).toEqual({ fraud: 'LOW' }))
    expect(rowIds()).toEqual(['CLM-2026-000101', 'CLM-2026-000138', 'CLM-2026-000140'])
    await user.click(screen.getByRole('button', { name: /Montant/ }))
    await waitFor(() => expect(router.state.location.search).toEqual({ fraud: 'LOW', sort: 'amount', dir: 'desc' }))
    expect(rowIds()).toEqual(['CLM-2026-000140', 'CLM-2026-000101', 'CLM-2026-000138'])
    expect(screen.getByRole('columnheader', { name: /Montant/ })).toHaveAttribute('aria-sort', 'descending')
  })

  it('opens a claim from the keyboard with J, K and Enter', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/review?fraud=LOW')
    await screen.findByRole('table', {}, WAIT)
    await user.keyboard('jjk')
    expect(within(screen.getByRole('table')).getAllByRole('row')[2]).toHaveFocus()
    await user.keyboard('{Enter}')
    await waitFor(() => expect(router.state.location.pathname).toBe('/review/CLM-2026-000138'))
    expect(router.state.location.search).toEqual({ fraud: 'LOW' })
  })

  it('shows the shortcuts with ?', async () => {
    const user = userEvent.setup()
    renderApp('/review')
    await screen.findByRole('table', {}, WAIT)
    await user.keyboard('?')
    const dialog = await screen.findByRole('dialog', { name: 'Raccourcis clavier' })
    expect(within(dialog).getByText('Ouvrir le dossier')).toBeInTheDocument()
  })

  it('is only for adjusters', async () => {
    signInMock('jean')
    const { router } = renderApp('/review')
    await waitFor(() => expect(router.state.location.pathname).toBe('/403'), WAIT)
  })
})

describe('decision workspace', () => {
  it('shows facts, payable computation, photos and the AI recommendation', async () => {
    renderApp('/review/CLM-2026-000131')
    expect(await screen.findByRole('heading', { level: 1, name: 'CLM-2026-000131' }, WAIT)).toHaveFocus()
    const coverage = screen.getByRole('region', { name: 'Garantie et indemnisation' })
    expect(await within(coverage).findByText('Indemnisation proposée', {}, WAIT)).toBeInTheDocument()
    expect(within(coverage).getByText(/3\s000,00/)).toBeInTheDocument()
    const ai = screen.getByRole('region', { name: 'Analyse automatique' })
    expect(within(ai).getByText('Recommandation')).toBeInTheDocument()
    expect(within(ai).queryByText(/Décision/)).not.toBeInTheDocument()
    expect(within(ai).getByText('Risque de fraude élevé : examinez le dossier en détail.')).toBeInTheDocument()
    expect(within(ai).getByRole('meter', { name: 'Score de fraude' })).toHaveAttribute('aria-valuenow', '78')
    expect(within(ai).getByText('Déclaré 9 jours après le début du contrat ; habituel : 210 jours')).toBeInTheDocument()
    expect(within(ai).getByText(/au-dessus de l’estimation maximale/)).toBeInTheDocument()
    const photos = screen.getByRole('region', { name: 'Photos' })
    expect(within(photos).getByRole('img', { name: 'Photo 1 sur 4 du sinistre CLM-2026-000131' })).toBeInTheDocument()
    expect(within(photos).getByText('Pare-chocs arrière')).toBeInTheDocument()
  })

  it('moves between photos with the arrow keys', async () => {
    const user = userEvent.setup()
    renderApp('/review/CLM-2026-000131')
    await screen.findByRole('heading', { level: 1, name: 'CLM-2026-000131' }, WAIT)
    await user.keyboard('{ArrowRight}{ArrowRight}')
    expect(screen.getByRole('img', { name: 'Photo 3 sur 4 du sinistre CLM-2026-000131' })).toHaveAttribute(
      'src',
      '/api/v1/assessments/a1000131-0000-4000-8000-000000000131/photos/3',
    )
    await user.keyboard('{ArrowLeft}')
    expect(screen.getByRole('img', { name: 'Photo 2 sur 4 du sinistre CLM-2026-000131' })).toBeInTheDocument()
  })

  it('requires a reason to reject and offers templates', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/review/CLM-2026-000131')
    await screen.findByRole('heading', { level: 1, name: 'CLM-2026-000131' }, WAIT)
    await user.keyboard('r')
    const dialog = await screen.findByRole('dialog', { name: 'Refuser le sinistre CLM-2026-000131 ?' })
    expect(within(dialog).getByLabelText('Motif du refus')).toHaveFocus()
    await user.click(within(dialog).getByRole('button', { name: 'Refuser' }))
    expect(within(dialog).getByText('Indiquez le motif du refus.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Éléments incohérents' }))
    expect(within(dialog).getByLabelText('Motif du refus')).toHaveValue('Les photos ne correspondent pas aux circonstances déclarées.')
    await user.keyboard('{Control>}{Enter}{/Control}')
    await waitFor(() => expect(router.state.location.pathname).toBe('/review/CLM-2026-000134'))
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('Sinistre CLM-2026-000131 refusé.', expect.anything()))
    const saved = mockClaims().find((claim) => claim.claimId === 'CLM-2026-000131')!
    expect(saved.status).toBe('REJECTED')
    expect(saved.timeline?.at(-1)).toMatchObject({ action: 'reject', actor: 'claire', reason: 'Les photos ne correspondent pas aux circonstances déclarées.' })
  })

  it('processes five claims with only the keyboard', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/review')
    await screen.findByRole('table', {}, WAIT)
    await user.keyboard('{Enter}')
    const decisions = ['a', 'i', 'a', 'r', 'a']
    for (const [index, key] of decisions.entries()) {
      const claimId = QUEUE_ORDER[index]
      await screen.findByRole('heading', { level: 1, name: claimId }, WAIT)
      await user.keyboard(key)
      const dialog = await screen.findByRole('dialog')
      if (key === 'i') await user.keyboard('Pouvez-vous envoyer le devis ?')
      if (key === 'r') await user.keyboard('Dommage non couvert.')
      await user.keyboard(key === 'a' ? '{Enter}' : '{Control>}{Enter}{/Control}')
      await waitFor(() => expect(dialog).not.toBeInTheDocument())
    }
    await waitFor(() => expect(router.state.location.pathname).toBe('/review/CLM-2026-000142'))
    await waitFor(() =>
      expect(QUEUE_ORDER.slice(0, 5).map((id) => mockClaims().find((claim) => claim.claimId === id)?.status)).toEqual([
        'APPROVED',
        'INFO_REQUESTED',
        'APPROVED',
        'REJECTED',
        'APPROVED',
      ]),
    )
    await user.keyboard('q')
    await waitFor(() => expect(router.state.location.pathname).toBe('/review'))
    await waitFor(() => expect(rowIds()).toEqual(['CLM-2026-000142']))
  })

  it('rolls back and explains when a colleague already decided (409)', async () => {
    const user = userEvent.setup()
    const { router } = renderApp('/review')
    await screen.findByRole('table', {}, WAIT)
    await user.keyboard('{Enter}')
    await screen.findByRole('heading', { level: 1, name: 'CLM-2026-000131' }, WAIT)
    localStorage.setItem('mock-scenario:colleague-decides-next', '1')
    await user.keyboard('a')
    await screen.findByRole('dialog')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(router.state.location.pathname).toBe('/review/CLM-2026-000134'))
    await waitFor(() =>
      expect(toasts.warning).toHaveBeenCalledWith(
        'Le sinistre CLM-2026-000131 a déjà été traité par un collègue. Il a été retiré de votre file.',
        expect.objectContaining({ action: expect.objectContaining({ label: 'Voir le dossier' }) }),
      ),
    )
    expect(toasts.success).not.toHaveBeenCalled()
    await user.keyboard('q')
    await waitFor(() => expect(rowIds()).not.toContain('CLM-2026-000131'))
    await router.navigate({ to: '/review/$claimId', params: { claimId: 'CLM-2026-000131' } })
    expect(await screen.findByText(/Ce dossier n’est plus à traiter : Accepté par Marc/, {}, WAIT)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Accepter/ })).toBeDisabled()
  })

  it('puts the row back when the decision fails', async () => {
    const user = userEvent.setup()
    const { http, HttpResponse } = await import('msw')
    server.use(
      http.post('*/api/v1/claims/:claimId/transitions', () =>
        HttpResponse.json({ type: 'about:blank', title: 'Bad Gateway', status: 502, detail: 'Indisponible.' }, { status: 502, headers: { 'content-type': 'application/problem+json' } }),
      ),
    )
    renderApp('/review/CLM-2026-000140')
    await screen.findByRole('heading', { level: 1, name: 'CLM-2026-000140' }, WAIT)
    await user.keyboard('a')
    await screen.findByRole('dialog')
    await user.keyboard('{Enter}')
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('La décision sur le sinistre CLM-2026-000140 n’a pas été enregistrée.', expect.anything()))
    await user.keyboard('q')
    await waitFor(() => expect(rowIds()).toContain('CLM-2026-000140'))
  })
})
