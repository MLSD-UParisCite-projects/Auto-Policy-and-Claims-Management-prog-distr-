import { afterEach, describe, expect, it, vi } from 'vitest'

import { ApiError, apiFetch } from './http'

function respond(body: BodyInit | null, init: ResponseInit) {
  const fetchMock = vi.fn().mockResolvedValue(new Response(body, init))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())

describe('apiFetch', () => {
  it('sends the auth cookie and returns parsed JSON', async () => {
    const fetchMock = respond(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
    await expect(apiFetch('/api/v1/claims')).resolves.toEqual({ ok: true })
    const [, init] = fetchMock.mock.calls[0]
    expect(init.credentials).toBe('include')
    expect(new Headers(init.headers).get('accept')).toContain('application/problem+json')
  })

  it('turns problem+json into an ApiError with the server detail', async () => {
    const problem = {
      type: 'https://autoinsure.dev/problems/policy-not-active',
      title: 'Unprocessable Entity',
      status: 422,
      detail: "Ce contrat n'est pas actif.",
      errors: [{ field: 'incidentDate', message: 'trop ancienne' }],
    }
    respond(JSON.stringify(problem), { status: 422, headers: { 'content-type': 'application/problem+json' } })
    const error = await apiFetch('/api/v1/claims').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).status).toBe(422)
    expect((error as ApiError).message).toBe("Ce contrat n'est pas actif.")
    expect((error as ApiError).problem.errors?.[0].field).toBe('incidentDate')
  })

  it('falls back to the status text when the error body is not JSON', async () => {
    respond('<html>Bad gateway</html>', { status: 502, statusText: 'Bad Gateway', headers: { 'content-type': 'text/html' } })
    const error = (await apiFetch('/x').catch((e: unknown) => e)) as ApiError
    expect(error.status).toBe(502)
    expect(error.message).toBe('Bad Gateway')
  })

  it('returns undefined for 204 responses', async () => {
    respond(null, { status: 204 })
    await expect(apiFetch('/api/v1/auth/logout', { method: 'POST' })).resolves.toBeUndefined()
  })

  it('rejects an HTML page returned with 200 instead of the API', async () => {
    respond('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } })
    const error = (await apiFetch('/api/v1/claims').catch((e: unknown) => e)) as ApiError
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(502)
  })

  it('returns a blob for binary responses', async () => {
    respond(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'image/jpeg' } })
    const blob = (await apiFetch('/photo')) as Blob
    expect(blob.size).toBe(3)
  })
})
