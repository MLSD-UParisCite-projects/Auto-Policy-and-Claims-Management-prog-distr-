import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import type { ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { getGetClaimQueryKey, getListClaimsQueryKey } from '@/api/generated/endpoints/claims/claims'
import { getGetDashboardKpisQueryKey } from '@/api/generated/endpoints/dashboard/dashboard'
import type { ClaimEventItem, ClaimResponse, UserInfo } from '@/api/generated/model'
import { actorOf, upcomingSteps, visibleReason } from '@/features/claims/timeline'
import { useClaimEvents } from '@/features/claims/use-claim-events'
import { signInMock, signOutMock } from '@/mocks/auth'
import { mockClaims } from '@/mocks/claims'

import { renderApp, server } from './render'

const toastSpy = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(toastSpy, { success: vi.fn(), info: vi.fn(), error: vi.fn() }) }
})

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  signOutMock()
  toastSpy.mockReset()
})
afterAll(() => server.close())

const WAIT = { timeout: 3000 }
const JEAN: UserInfo = { sub: 'jean', name: 'Jean Dupont', role: 'customer', clientId: 'CLI-001' }
const event = (values: Partial<ClaimEventItem>): ClaimEventItem => ({ action: 'approve', actor: 'claire', at: '2026-12-10T10:00:00Z', to: 'APPROVED', ...values })

describe('timeline rules', () => {
  it.each([
    [event({ action: 'auto_review', actor: 'system' }), 'system', ''],
    [event({ action: 'submit', actor: 'jean' }), 'you', ''],
    [event({ action: 'approve', actor: 'claire' }), 'adjuster', 'Claire'],
    [event({ action: 'mark_paid', actor: 'admin' }), 'admin', 'Admin'],
  ])('labels the actor of %j', (item, kind, name) => {
    expect(actorOf(item, JEAN)).toEqual({ kind, name })
  })

  it.each([
    ['SUBMITTED', ['review', 'decision', 'payment']],
    ['UNDER_REVIEW', ['decision', 'payment']],
    ['INFO_REQUESTED', ['review', 'decision', 'payment']],
    ['APPROVED', ['payment']],
    ['REJECTED', []],
    ['PAID', []],
  ] as const)('greys out the steps still to come after %s', (status, steps) => {
    expect(upcomingSteps(status)).toEqual(steps)
  })

  it('hides technical system reasons from customers only', () => {
    const triage = event({ action: 'auto_review', actor: 'system', reason: '[rule:manual_review] fraudScore=0.41' })
    expect(visibleReason(triage, 'system', false)).toBeNull()
    expect(visibleReason(triage, 'system', true)).toBe('[rule:manual_review] fraudScore=0.41')
    expect(visibleReason(event({ reason: '[rule:x] Photo floue.' }), 'adjuster', false)).toBe('Photo floue.')
  })
})

describe('claim detail', () => {
  it('shows the status, the next step, the timeline with actors and the upcoming steps', async () => {
    signInMock('jean')
    renderApp('/claims/CLM-2026-000112')
    expect(await screen.findByRole('heading', { level: 1, name: 'CLM-2026-000112' }, WAIT)).toBeInTheDocument()
    expect(screen.getByText('Répondez au gestionnaire pour continuer.')).toBeInTheDocument()
    const timeline = screen.getByRole('region', { name: 'Suivi' })
    const items = within(timeline).getAllByRole('listitem')
    expect(items.map((item) => item.querySelector('p')?.textContent)).toEqual([
      'Déclaration envoyée',
      'Transmis à un gestionnaire',
      'Précision demandée',
      'Examen par un gestionnaire',
      'Décision',
      'Paiement',
    ])
    expect(items[2]).toHaveAttribute('aria-current', 'step')
    expect(within(items[0]).getByText(/^Vous ·/)).toBeInTheDocument()
    expect(within(items[2]).getByText(/^Claire, gestionnaire ·/)).toBeInTheDocument()
    expect(within(timeline).queryByText(/rule:/)).not.toBeInTheDocument()
  })

  it('shows triage reasons to staff', async () => {
    signInMock('admin')
    renderApp('/claims/CLM-2026-000101')
    expect(await screen.findByText('[rule:manual_review] Montant au-dessus du seuil.', {}, WAIT)).toBeInTheDocument()
  })

  it('says when the claim is not accessible', async () => {
    signInMock('jean')
    renderApp('/claims/CLM-2026-000120')
    expect(await screen.findByText('Ce sinistre n’existe pas ou ne vous est pas accessible.', {}, WAIT)).toBeInTheDocument()
  })

  it('shows an error with retry', async () => {
    signInMock('jean')
    server.use(
      http.get('*/api/v1/claims/:claimId', () =>
        HttpResponse.json({ type: 'about:blank', title: 'Error', status: 503, detail: 'Indisponible.' }, { status: 503, headers: { 'content-type': 'application/problem+json' } }),
      ),
    )
    renderApp('/claims/CLM-2026-000101')
    expect(await screen.findByText('Indisponible.', {}, WAIT)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })

  it('lets the customer answer a question and resumes the review', async () => {
    signInMock('jean')
    const user = userEvent.setup()
    renderApp('/claims/CLM-2026-000112')
    const form = await screen.findByRole('region', { name: 'Le gestionnaire a besoin d’une précision' }, WAIT)
    expect(within(form).getByText('Claire demande : « Pouvez-vous ajouter une photo du pare-chocs arrière ? »')).toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Envoyer ma réponse' }))
    expect(within(form).getByText('Écrivez votre réponse.')).toBeInTheDocument()
    await user.type(within(form).getByLabelText('Votre réponse'), 'Le pare-chocs est fendu sur 20 cm.')
    await user.click(within(form).getByRole('button', { name: 'Envoyer ma réponse' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Le gestionnaire a besoin d’une précision' })).not.toBeInTheDocument())
    expect(screen.getByText('Un gestionnaire examine votre dossier.')).toBeInTheDocument()
    const saved = mockClaims().find((claim) => claim.claimId === 'CLM-2026-000112')!
    expect(saved.status).toBe('UNDER_REVIEW')
    expect(saved.timeline?.at(-1)).toMatchObject({ action: 'provide_info', actor: 'jean', reason: 'Le pare-chocs est fendu sur 20 cm.' })
  })
})

describe('my claims list', () => {
  it('filters by status from the chips and keeps the filter in the URL', async () => {
    signInMock('jean')
    const user = userEvent.setup()
    const { router } = renderApp('/claims')
    const filters = await screen.findByRole('navigation', { name: 'Filtrer par statut' }, WAIT)
    expect(within(filters).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Tous 3',
      'En cours d’examen 1',
      'Précision demandée 1',
      'Payé 1',
    ])
    await user.click(within(filters).getByRole('link', { name: /Payé/ }))
    await waitFor(() => expect(router.state.location.search).toEqual({ status: 'PAID' }))
    expect(within(filters).getByRole('link', { name: /Payé/ })).toHaveAttribute('aria-current', 'page')
    expect(within(filters).getByRole('link', { name: /Tous/ })).not.toHaveAttribute('aria-current')
    const rows = within(screen.getByRole('table')).getAllByRole('row')
    expect(rows).toHaveLength(2)
    expect(within(rows[1]).getByRole('link', { name: 'CLM-2026-000087' })).toHaveAttribute('href', '/claims/CLM-2026-000087')
  })

  it('ignores an unknown status in the URL', async () => {
    signInMock('jean')
    const { router } = renderApp('/claims?status=WHATEVER')
    await screen.findByRole('navigation', { name: 'Filtrer par statut' }, WAIT)
    expect(router.state.location.search).toEqual({})
  })
})

class FakeEventSource {
  static instances: FakeEventSource[] = []
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  readyState = FakeEventSource.CONNECTING
  onopen: (() => void) | null = null
  onerror: (() => void) | null = null
  closed = false
  private listeners = new Map<string, ((event: MessageEvent) => void)[]>()
  readonly url: string
  readonly init?: EventSourceInit
  constructor(url: string, init?: EventSourceInit) {
    this.url = url
    this.init = init
    FakeEventSource.instances.push(this)
  }
  addEventListener(type: string, listener: (event: MessageEvent) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }
  close() {
    this.closed = true
    this.readyState = FakeEventSource.CLOSED
  }
  open() {
    this.readyState = FakeEventSource.OPEN
    this.onopen?.()
  }
  fail(closed: boolean) {
    this.readyState = closed ? FakeEventSource.CLOSED : FakeEventSource.CONNECTING
    this.onerror?.()
  }
  emit(type: string, data: unknown, lastEventId = '') {
    for (const listener of this.listeners.get(type) ?? []) listener(new MessageEvent(type, { data: JSON.stringify(data), lastEventId }))
  }
}

describe('live claim events', () => {
  const claim = { claimId: 'CLM-2026-000101', status: 'UNDER_REVIEW', approvedAmount: 0 } as ClaimResponse
  const cloudEvent = (id: string, to: ClaimResponse['status'], approvedAmount = 0) => ({
    id,
    type: 'com.autoinsure.claim.status_changed',
    data: { claimId: claim.claimId, clientId: 'CLI-001', from: 'UNDER_REVIEW', to, approvedAmount },
  })

  function setup(user: UserInfo = JEAN) {
    FakeEventSource.instances = []
    vi.stubGlobal('EventSource', FakeEventSource)
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    queryClient.setQueryData(getGetClaimQueryKey(claim.claimId), claim)
    queryClient.setQueryData(getListClaimsQueryKey(), [claim])
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    const hook = renderHook(() => useClaimEvents(user), { wrapper })
    return { queryClient, hook, source: () => FakeEventSource.instances.at(-1)! }
  }

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('asks the dashboard to refresh its figures on every event', () => {
    const { queryClient, source } = setup()
    queryClient.setQueryData(getGetDashboardKpisQueryKey(), { lossRatio: 0 } as never)
    act(() => source().open())
    act(() => source().emit('claim.created', cloudEvent('evt-9', 'UNDER_REVIEW')))
    expect(queryClient.getQueryState(getGetDashboardKpisQueryKey())?.isInvalidated).toBe(true)
  })

  it('refreshes the policies shortly after an at-fault claim is approved', () => {
    vi.useFakeTimers()
    const { queryClient, source } = setup()
    queryClient.setQueryData(['/api/v1/policies/POL-2026-001'], { policyId: 'POL-2026-001' })
    queryClient.setQueryData(['/api/v1/policies/POL-2026-001/history'], [])
    act(() => source().open())
    act(() => source().emit('claim.status_changed', { ...cloudEvent('evt-10', 'APPROVED', 900), data: { ...cloudEvent('evt-10', 'APPROVED', 900).data, atFault: true } }))
    expect(queryClient.getQueryState(['/api/v1/policies/POL-2026-001'])?.isInvalidated).toBe(false)
    act(() => vi.advanceTimersByTime(1500))
    expect(queryClient.getQueryState(['/api/v1/policies/POL-2026-001'])?.isInvalidated).toBe(true)
    expect(queryClient.getQueryState(['/api/v1/policies/POL-2026-001/history'])?.isInvalidated).toBe(true)
  })

  it('opens one stream with the cookie and goes live', () => {
    const { hook, source } = setup()
    expect(FakeEventSource.instances).toHaveLength(1)
    expect(source().url).toBe('/api/v1/events/stream')
    expect(source().init).toEqual({ withCredentials: true })
    act(() => source().open())
    expect(hook.result.current).toBe('live')
  })

  it('updates the claim at once, tells the customer, and ignores duplicates', () => {
    const { queryClient, source } = setup()
    act(() => source().open())
    act(() => source().emit('claim.status_changed', cloudEvent('evt-1', 'APPROVED', 1700)))
    expect(queryClient.getQueryData<ClaimResponse>(getGetClaimQueryKey(claim.claimId))).toMatchObject({ status: 'APPROVED', approvedAmount: 1700 })
    expect(queryClient.getQueryData<ClaimResponse[]>(getListClaimsQueryKey())?.[0].status).toBe('APPROVED')
    expect(toastSpy).toHaveBeenCalledTimes(1)
    expect(toastSpy.mock.calls[0][0].replace(/\s/g, ' ')).toBe('Votre sinistre CLM-2026-000101 a été accepté : 1 700,00 €')
    act(() => source().emit('claim.status_changed', cloudEvent('evt-1', 'APPROVED', 1700)))
    expect(toastSpy).toHaveBeenCalledTimes(1)
  })

  it('does not toast staff', () => {
    const { source } = setup({ sub: 'claire', name: 'Claire Martin', role: 'adjuster', clientId: null })
    act(() => source().emit('claim.status_changed', cloudEvent('evt-2', 'REJECTED')))
    expect(toastSpy).not.toHaveBeenCalled()
  })

  it('ignores malformed messages', () => {
    const { queryClient, source } = setup()
    act(() => {
      for (const listener of (source() as unknown as { listeners: Map<string, ((event: MessageEvent) => void)[]> }).listeners.get('claim.status_changed') ?? []) {
        listener(new MessageEvent('claim.status_changed', { data: '{not json' }))
      }
    })
    expect(queryClient.getQueryData<ClaimResponse>(getGetClaimQueryKey(claim.claimId))?.status).toBe('UNDER_REVIEW')
  })

  it('shows reconnecting, lets the browser retry, and reconnects itself when the stream is closed', () => {
    vi.useFakeTimers()
    const { hook, source } = setup()
    const first = source()
    act(() => first.fail(false))
    expect(hook.result.current).toBe('reconnecting')
    expect(FakeEventSource.instances).toHaveLength(1)
    act(() => first.fail(true))
    act(() => vi.advanceTimersByTime(1000))
    expect(FakeEventSource.instances).toHaveLength(2)
    act(() => source().open())
    expect(hook.result.current).toBe('live')
  })

  it('closes the stream when the shell unmounts', () => {
    const { hook, source } = setup()
    hook.unmount()
    expect(source().closed).toBe(true)
  })
})

describe('reconnecting indicator', () => {
  it('is announced in the shell', async () => {
    FakeEventSource.instances = []
    vi.stubGlobal('EventSource', FakeEventSource)
    signInMock('jean')
    renderApp('/home')
    await screen.findByRole('heading', { level: 1, name: 'Bonjour Jean' }, WAIT)
    act(() => FakeEventSource.instances.at(-1)!.fail(false))
    expect(await screen.findByText('Reconnexion au suivi en direct…')).toBeInTheDocument()
    vi.unstubAllGlobals()
  })
})

