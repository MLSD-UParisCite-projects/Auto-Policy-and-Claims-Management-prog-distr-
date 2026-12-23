export interface FieldError {
  field: string
  message: string
}

export interface Problem {
  type: string
  title: string
  status: number
  detail?: string
  instance?: string
  errors?: FieldError[]
}

export class ApiError extends Error {
  readonly status: number
  readonly problem: Problem

  constructor(problem: Problem) {
    super(problem.detail ?? problem.title)
    this.name = 'ApiError'
    this.status = problem.status
    this.problem = problem
  }
}

async function toProblem(response: Response): Promise<Problem> {
  const fallback: Problem = { type: 'about:blank', title: response.statusText || 'Erreur', status: response.status }
  const type = response.headers.get('content-type') ?? ''
  if (!type.includes('json')) return fallback
  try {
    return { ...fallback, ...((await response.json()) as Partial<Problem>), status: response.status }
  } catch {
    return fallback
  }
}

const BINARY_TYPES = ['image/', 'application/octet-stream', 'application/pdf']

export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json, application/problem+json')
  const response = await fetch(url, { ...init, headers, credentials: 'include' })
  if (!response.ok) {
    throw new ApiError(await toProblem(response))
  }
  if (response.status === 204 || response.headers.get('content-length') === '0') {
    return undefined as T
  }
  const type = response.headers.get('content-type') ?? ''
  if (type.includes('json')) return (await response.json()) as T
  if (BINARY_TYPES.some((prefix) => type.startsWith(prefix))) return (await response.blob()) as T
  throw new ApiError({
    type: 'about:blank',
    title: 'Unexpected response',
    status: 502,
    detail: `Réponse inattendue du serveur (${type || 'sans type'}).`,
  })
}
