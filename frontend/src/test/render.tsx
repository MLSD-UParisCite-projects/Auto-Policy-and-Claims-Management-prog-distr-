import { createMemoryHistory } from '@tanstack/react-router'
import { render } from '@testing-library/react'
import { setupServer } from 'msw/node'

import { App, createAppRouter } from '@/app'
import { handlers } from '@/mocks/handlers'

export const server = setupServer(...handlers)

export function renderApp(path: string) {
  const app = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }), retry: false })
  render(<App {...app} />)
  return app
}
