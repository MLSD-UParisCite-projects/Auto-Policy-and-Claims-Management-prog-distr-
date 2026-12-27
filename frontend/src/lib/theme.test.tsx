import { act, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { ThemeProvider, useTheme } from './theme'

function Probe() {
  const { choice, resolved, setChoice } = useTheme()
  return (
    <>
      <span>{`${choice}:${resolved}`}</span>
      <button onClick={() => setChoice('dark')}>dark</button>
      <button onClick={() => setChoice('system')}>system</button>
    </>
  )
}

describe('ThemeProvider', () => {
  it('follows the system by default and stores an explicit choice', () => {
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    expect(screen.getByText('system:light')).toBeInTheDocument()
    act(() => screen.getByText('dark').click())
    expect(screen.getByText('dark:dark')).toBeInTheDocument()
    expect(document.documentElement).toHaveClass('dark')
    expect(localStorage.getItem('theme')).toBe('dark')
    act(() => screen.getByText('system').click())
    expect(document.documentElement).not.toHaveClass('dark')
    expect(localStorage.getItem('theme')).toBeNull()
  })
})
