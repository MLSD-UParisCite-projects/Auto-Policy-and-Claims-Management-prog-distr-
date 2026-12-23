import { describe, expect, it } from 'vitest'

import { formatDate, formatMoney } from './format'

const normalize = (value: string) => value.replace(/\s/g, ' ')

describe('format', () => {
  it('formats euros the French way by default', () => {
    expect(normalize(formatMoney(1234.5))).toBe('1 234,50 €')
  })

  it('formats euros for English readers', () => {
    expect(formatMoney(1234.5, 'en')).toBe('€1,234.50')
  })

  it('formats dates with the French locale', () => {
    expect(formatDate('2026-03-12')).toBe('12 mars 2026')
    expect(formatDate('2026-03-12', 'en')).toBe('12 March 2026')
  })
})
