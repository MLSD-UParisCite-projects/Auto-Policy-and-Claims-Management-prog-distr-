import type { ClaimCreateBody } from '@/api/claims'

export const STEPS = ['policy', 'incident', 'photos', 'review'] as const
export type StepId = (typeof STEPS)[number]

export const ANGLES = ['front', 'rear', 'side', 'closeup', 'extra1', 'extra2'] as const
export type Angle = (typeof ANGLES)[number]
export const GUIDED_ANGLES: Angle[] = ['front', 'rear', 'side', 'closeup']

export interface Photo {
  id: string
  angle: Angle
  file: File
  url: string
}

export interface SubmitAttempt {
  signature: string
  key: string
  body: ClaimCreateBody
}

export interface Draft {
  step: number
  policyId: string | null
  incidentDate: string
  incidentTime: string
  atFault: boolean | null
  description: string
  claimedAmount: string
  attempt: SubmitAttempt | null
}

const STORAGE_KEY = 'fnol-draft'

export const emptyDraft = (): Draft => ({
  step: 0,
  policyId: null,
  incidentDate: '',
  incidentTime: '',
  atFault: null,
  description: '',
  claimedAmount: '',
  attempt: null,
})

export function loadDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<Draft>
    const draft = { ...emptyDraft(), ...parsed }
    draft.step = Number.isInteger(draft.step) ? Math.min(Math.max(draft.step, 0), STEPS.length - 1) : 0
    return draft
  } catch {
    return null
  }
}

export function saveDraft(draft: Draft) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(draft))
  } catch {
    return
  }
}

export function clearDraft() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    return
  }
}

export const hasProgress = (draft: Draft) =>
  draft.step > 0 || draft.description.trim() !== '' || draft.incidentDate !== '' || draft.atFault !== null

export const angleLabelKey = (angle: Angle) => (angle.startsWith('extra') ? 'extra' : angle) as 'front' | 'rear' | 'side' | 'closeup' | 'extra'

export function photoSignature(photos: Photo[]) {
  return photos.map((photo) => `${photo.angle}:${photo.id}`).join(',')
}

export function todayIso(now = new Date()) {
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 10)
}
