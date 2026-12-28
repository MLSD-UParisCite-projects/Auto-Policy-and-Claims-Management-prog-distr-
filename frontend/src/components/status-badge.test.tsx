import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { ClaimStatus, PolicyStatus } from '@/api/generated/model'
import i18n, { switchLanguage } from '@/i18n'

import { ClaimStatusBadge, PolicyStatusBadge } from './status-badge'

describe('status badges', () => {
  it.each(Object.values(ClaimStatus))('shows %s as icon and text, not colour alone', (status) => {
    const { container } = render(<ClaimStatusBadge status={status} />)
    expect(container.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    expect(container.textContent?.trim().length).toBeGreaterThan(2)
  })

  it('translates claim statuses', async () => {
    render(<ClaimStatusBadge status="INFO_REQUESTED" />)
    expect(screen.getByText('Précision demandée')).toBeInTheDocument()
    await switchLanguage('en')
    expect(await screen.findByText('Information requested')).toBeInTheDocument()
    await i18n.changeLanguage('fr')
  })

  it.each(Object.values(PolicyStatus))('labels policy status %s', (status) => {
    render(<PolicyStatusBadge status={status} />)
    expect(screen.getByText({ ACTIVE: 'Actif', SUSPENDED: 'Suspendu', EXPIRED: 'Expiré' }[status])).toBeInTheDocument()
  })
})
