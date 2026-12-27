import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import '@/app'

const root = resolve(import.meta.dirname, '../..')

describe('content security policy', () => {
  it('allows exactly the inline scripts of index.html by hash', () => {
    const html = readFileSync(resolve(root, 'index.html'), 'utf8')
    const csp = readFileSync(resolve(root, 'nginx/security-headers.conf'), 'utf8')
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1])
    expect(inline).toHaveLength(1)
    for (const script of inline) {
      const hash = createHash('sha256').update(script).digest('base64')
      expect(csp).toContain(`'sha256-${hash}'`)
    }
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/)
  })
})

describe('zod under a strict CSP', () => {
  it('never probes eval, which the CSP would report as a violation', () => {
    expect(z.config().jitless).toBe(true)
  })
})
