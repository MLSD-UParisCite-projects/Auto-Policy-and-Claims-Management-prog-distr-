import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import { getGetDashboardKpisQueryKey } from '@/api/generated/endpoints/dashboard/dashboard'
import type { ClaimResponse, PolicyResponse } from '@/api/generated/model'
import { formatHours, niceScale } from '@/features/dashboard/format'
import { calibrationPoints, claimFiguresAt, claimStats, dailyRows, fraudDistribution, policyStats } from '@/features/dashboard/stats'
import { signInMock, signOutMock } from '@/mocks/auth'
import { mockClaims } from '@/mocks/claims'
import { mockPolicies } from '@/mocks/policies'

import { renderApp, server } from './render'

const WAIT = { timeout: 3000 }
const NOW = Date.parse('2026-12-20T12:00:00Z')
const hours = (value: number) => new Date(NOW - value * 3_600_000).toISOString()

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  signOutMock()
})
afterAll(() => server.close())

const claim = (values: Partial<ClaimResponse> & Pick<ClaimResponse, 'claimId' | 'status'>): ClaimResponse => ({
  policyId: 'POL-1',
  description: 'Rayure sur la portière.',
  claimedAmount: 800,
  approvedAmount: 0,
  atFault: false,
  incidentDate: '2026-11-01',
  declarationDate: '2026-11-02',
  timeline: [],
  ...values,
})

const FIXTURE: ClaimResponse[] = [
  claim({
    claimId: 'A',
    status: 'APPROVED',
    approvedAmount: 300,
    createdAt: hours(1000),
    declarationDate: '2026-11-08',
    timeline: [
      { action: 'submit', actor: 'jean', at: hours(1000), from: null, to: 'SUBMITTED' },
      { action: 'auto_approve', actor: 'system', at: hours(1000), from: 'SUBMITTED', to: 'APPROVED' },
    ],
  }),
  claim({
    claimId: 'B',
    status: 'REJECTED',
    createdAt: hours(100),
    declarationDate: '2026-12-16',
    timeline: [
      { action: 'submit', actor: 'jean', at: hours(100), from: null, to: 'SUBMITTED' },
      { action: 'auto_review', actor: 'system', at: hours(100), from: 'SUBMITTED', to: 'UNDER_REVIEW' },
      { action: 'reject', actor: 'claire', at: hours(76), from: 'UNDER_REVIEW', to: 'REJECTED' },
    ],
  }),
  claim({
    claimId: 'C',
    status: 'UNDER_REVIEW',
    createdAt: hours(10),
    declarationDate: '2026-12-20',
    timeline: [
      { action: 'submit', actor: 'jean', at: hours(10), from: null, to: 'SUBMITTED' },
      { action: 'auto_review', actor: 'system', at: hours(10), from: 'SUBMITTED', to: 'UNDER_REVIEW' },
    ],
  }),
]

describe('dashboard figures', () => {
  it('mirrors claim-service: total, open, STP rate, cycle time and approved total', () => {
    expect(claimFiguresAt(FIXTURE, NOW)).toEqual({ total: 3, open: 1, stpRate: 1 / 3, avgCycleHours: 12, approvedTotal: 300 })
  })

  it('replays the timelines to know the figures 30 days ago', () => {
    expect(claimFiguresAt(FIXTURE, NOW - 30 * 86_400_000)).toEqual({ total: 1, open: 0, stpRate: 1, avgCycleHours: 0, approvedTotal: 300 })
    expect(claimFiguresAt(FIXTURE, Date.parse(hours(90)))).toMatchObject({ total: 2, open: 1 })
  })

  it('builds the 30-day series with empty days filled in', () => {
    const stats = claimStats(FIXTURE, NOW)
    expect(stats.last30Days).toEqual([
      { day: '2026-12-16', total: 1, byStatus: { REJECTED: 1 } },
      { day: '2026-12-20', total: 1, byStatus: { UNDER_REVIEW: 1 } },
    ])
    const rows = dailyRows(stats.last30Days, NOW)
    expect(rows).toHaveLength(30)
    expect(rows[0].day).toBe('2026-11-21')
    expect(rows.at(-1)).toMatchObject({ day: '2026-12-20', total: 1 })
    expect(rows.find((row) => row.day === '2026-12-16')?.counts.REJECTED).toBe(1)
    expect(rows.find((row) => row.day === '2026-12-01')?.total).toBe(0)
  })

  it('counts premiums of active policies only, like policy-service', () => {
    const policies = [
      { policyId: '1', status: 'ACTIVE', coverageType: 'TIERS', premiumAmount: 400, bonusMalus: 0.9 },
      { policyId: '2', status: 'ACTIVE', coverageType: 'TOUS_RISQUES', premiumAmount: 700, bonusMalus: 1.2 },
      { policyId: '3', status: 'EXPIRED', coverageType: 'TIERS', premiumAmount: 999, bonusMalus: 0.6 },
    ] as PolicyResponse[]
    expect(policyStats(policies)).toEqual({
      total: 3,
      countByStatus: { ACTIVE: 2, SUSPENDED: 0, EXPIRED: 1 },
      premiumsTotal: 1100,
      avgBonusMalus: 0.9,
      byCoverage: { TIERS: { count: 1, premiumsTotal: 400 }, TOUS_RISQUES: { count: 1, premiumsTotal: 700 } },
    })
  })

  it('uses the stored assessment for fraud levels and calibration', () => {
    const fraud = fraudDistribution(mockClaims())
    expect(Object.values(fraud).reduce((sum, value) => sum + value, 0)).toBe(mockClaims().length)
    const points = calibrationPoints(mockClaims())
    expect(points.length).toBeGreaterThan(10)
    expect(points.every((point) => point.estimate > 0 && point.approved > 0)).toBe(true)
  })

  it('formats durations and rounds axes to clean steps', () => {
    expect(formatHours(0.5, 'fr')).toBe('30 min')
    expect(formatHours(29.7, 'fr')).toBe('29,7 h')
    expect(formatHours(72, 'fr')).toBe('3 j')
    expect(niceScale(2494.8)).toEqual({ top: 2500, ticks: [0, 500, 1000, 1500, 2000, 2500] })
    expect(niceScale(830)).toEqual({ top: 1000, ticks: [0, 200, 400, 600, 800, 1000] })
  })
})

describe('dashboard page', () => {
  it('shows the KPIs from the gateway, with a trend over 30 days', async () => {
    signInMock('admin')
    renderApp('/dashboard')
    const open = await screen.findByRole('region', { name: 'Sinistres ouverts' }, WAIT)
    const expected = mockClaims().filter((item) => !['APPROVED', 'REJECTED', 'PAID'].includes(item.status)).length
    expect(within(open).getByText(String(expected))).toBeInTheDocument()
    expect(within(open).getByText(/en 30 jours/)).toBeInTheDocument()
    const premiums = policyStats(mockPolicies()).premiumsTotal
    const loss = claimStats(mockClaims(), Date.now()).approvedTotal / premiums
    const ratio = screen.getByRole('region', { name: 'Ratio sinistres / primes' })
    const shown = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0 }).format(loss).replace(/\s/g, ' ')
    expect(within(ratio).getByText((_, element) => element?.tagName === 'P' && element.textContent?.replace(/\s/g, ' ') === shown)).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Bonus-malus moyen' })).getByText('Pas d’historique')).toBeInTheDocument()
    expect(screen.getByText(/Mis à jour à/)).toBeInTheDocument()
  })

  it('offers a table view for every chart', async () => {
    signInMock('admin')
    const user = userEvent.setup()
    renderApp('/dashboard')
    await screen.findByRole('region', { name: 'Sinistres ouverts' }, WAIT)
    const charts = ['Sinistres déclarés par jour', 'Répartition par statut', 'Risque de fraude', 'Estimation IA face au montant accepté']
    for (const name of charts) {
      const card = await screen.findByRole('region', { name }, WAIT)
      await user.click(within(card).getByRole('radio', { name: 'Tableau' }))
      expect(within(card).getByRole('table', { name })).toBeInTheDocument()
    }
    const status = within(screen.getByRole('region', { name: 'Répartition par statut' })).getByRole('table')
    const total = mockClaims().length
    const approved = mockClaims().filter((item) => item.status === 'APPROVED').length
    expect(within(status).getByRole('row', { name: new RegExp(`^Accepté ${approved} `) })).toBeInTheDocument()
    expect(screen.getByText(`${total} sinistres au total.`)).toBeInTheDocument()
  })

  it('refreshes every 30 seconds', async () => {
    signInMock('claire')
    const { queryClient } = renderApp('/dashboard')
    await screen.findByRole('region', { name: 'Sinistres ouverts' }, WAIT)
    const query = queryClient.getQueryCache().find({ queryKey: getGetDashboardKpisQueryKey() })
    expect(query?.observers[0]?.options.refetchInterval).toBe(30_000)
  })

  it('shows the error with a retry button', async () => {
    signInMock('admin')
    server.use(
      http.get('*/api/v1/dashboard/kpis', () =>
        HttpResponse.json({ type: 'about:blank', title: 'Unavailable', status: 503, detail: 'Service claim-service injoignable.' }, { status: 503, headers: { 'content-type': 'application/problem+json' } }),
      ),
    )
    renderApp('/dashboard')
    expect(await screen.findByText('Service claim-service injoignable.', {}, WAIT)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })

  it('is closed to customers', async () => {
    signInMock('jean')
    const { router } = renderApp('/dashboard')
    await waitFor(() => expect(router.state.location.pathname).toBe('/403'), WAIT)
  })
})
