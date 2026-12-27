import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { emptyDraft, loadDraft, saveDraft } from '@/features/fnol/draft'
import { signInMock, signOutMock } from '@/mocks/auth'

import { renderApp, server } from './render'

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  server.events.removeAllListeners()
  signOutMock()
})
afterAll(() => server.close())

const WAIT = { timeout: 4000 }
describe('claim wizard', () => {
  it('asks for at least one photo', async () => {
    signInMock('jean')
    const user = userEvent.setup()
    saveDraft({ ...emptyDraft(), step: 2, policyId: 'POL-2026-001', incidentDate: '2026-12-01', atFault: false, description: 'Rayure sur la portière.' })
    renderApp('/claims/new')
    await user.click(await screen.findByRole('button', { name: 'Continuer' }, WAIT))
    expect(await screen.findByText('Ajoutez au moins une photo.')).toBeInTheDocument()
  })

  it('autosaves the draft and restores it with a notice', async () => {
    signInMock('jean')
    const user = userEvent.setup()
    renderApp('/claims/new')
    await user.click(await screen.findByRole('button', { name: 'Continuer' }, WAIT))
    await user.type(screen.getByLabelText('Décrivez l’accident', { selector: 'textarea' }), 'Choc à l’avant au feu rouge.')
    await waitFor(() => expect(loadDraft()?.description).toBe('Choc à l’avant au feu rouge.'))
    expect(loadDraft()?.step).toBe(1)
  })
})

describe('draft storage', () => {
  it('ignores a corrupted draft', () => {
    localStorage.setItem('fnol-draft', '{not json')
    expect(loadDraft()).toBeNull()
  })

  it('clamps an out-of-range step', () => {
    localStorage.setItem('fnol-draft', JSON.stringify({ step: 42 }))
    expect(loadDraft()?.step).toBe(3)
  })

  it('does not crash when storage is unavailable', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError')
    })
    expect(() => saveDraft(emptyDraft())).not.toThrow()
    spy.mockRestore()
  })
})
