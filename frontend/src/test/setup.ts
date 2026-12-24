import '@testing-library/jest-dom/vitest'

import '@/i18n'

import { cleanup } from '@testing-library/react'
import { afterEach, beforeAll } from 'vitest'

import i18n from '@/i18n'
import { resetMockAssessments } from '@/mocks/assessments'
import { resetMockClaims } from '@/mocks/claims'
import { resetMockPolicies } from '@/mocks/policies'


beforeAll(async () => {
  window.scrollTo = () => {}
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  })
  await i18n.changeLanguage('fr')
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  resetMockPolicies()
  resetMockClaims()
  resetMockAssessments()
})
