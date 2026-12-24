import { Camera, CircleCheck, CircleDashed, Focus, ImageUp, LoaderCircle, RefreshCw, ScanSearch, Trash2 } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { compressImage, ImageTooLargeError } from '@/lib/compress-image'
import { cn } from '@/lib/utils'

import { ANGLES, angleLabelKey, GUIDED_ANGLES, type Angle, type Photo } from './draft'
import { FieldError, StepFrame } from './step-frame'

const ANGLE_ICONS: Record<ReturnType<typeof angleLabelKey>, typeof Camera> = {
  front: Camera,
  rear: Camera,
  side: ScanSearch,
  closeup: Focus,
  extra: ImageUp,
}

interface PhotosStepProps {
  photos: Photo[]
  analysing: boolean
  analysed: boolean
  onChange: (update: (current: Photo[]) => Photo[]) => void
  onBack: () => void
  onNext: () => void
}

export function PhotosStep({ photos, analysing, analysed, onChange, onBack, onNext }: PhotosStepProps) {
  const { t } = useTranslation()
  const inputs = useRef<Partial<Record<Angle, HTMLInputElement | null>>>({})
  const [busy, setBusy] = useState<Angle[]>([])
  const [problems, setProblems] = useState<string[]>([])
  const [required, setRequired] = useState(false)
  const [dragging, setDragging] = useState(false)
  const byAngle = new Map(photos.map((photo) => [photo.angle, photo]))
  const label = (angle: Angle) => t(`fnol.angles.${angleLabelKey(angle)}`)

  const addFiles = async (entries: [Angle, File][]) => {
    setProblems([])
    setRequired(false)
    setBusy((current) => [...current, ...entries.map(([angle]) => angle)])
    const results = await Promise.all(
      entries.map(async ([angle, file]) => {
        try {
          const compressed = await compressImage(file)
          return { angle, photo: { id: crypto.randomUUID(), angle, file: compressed, url: URL.createObjectURL(compressed) } }
        } catch (error) {
          return {
            angle,
            error: error instanceof ImageTooLargeError ? t('fnol.photoTooLarge', { name: file.name }) : t('fnol.photoUnreadable', { name: file.name }),
          }
        }
      }),
    )
    setBusy((current) => current.filter((angle) => !entries.some(([busyAngle]) => busyAngle === angle)))
    const added = results.flatMap((result) => (result.photo ? [result.photo] : []))
    setProblems(results.flatMap((result) => (result.error ? [result.error] : [])))
    if (added.length === 0) return
    onChange((current) => {
      current
        .filter((photo) => added.some((item) => item.angle === photo.angle))
        .forEach((photo) => URL.revokeObjectURL(photo.url))
      return [...current.filter((photo) => !added.some((item) => item.angle === photo.angle)), ...added].sort(
        (a, b) => ANGLES.indexOf(a.angle) - ANGLES.indexOf(b.angle),
      )
    })
  }

  const remove = (angle: Angle) => {
    onChange((current) => {
      current.filter((item) => item.angle === angle).forEach((item) => URL.revokeObjectURL(item.url))
      return current.filter((item) => item.angle !== angle)
    })
  }

  const drop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    const files = [...event.dataTransfer.files].filter((file) => file.type.startsWith('image/'))
    const free = ANGLES.filter((angle) => !byAngle.has(angle))
    if (files.length > free.length) setProblems([t('fnol.photoLimit')])
    void addFiles(files.slice(0, free.length).map((file, index) => [free[index], file]))
  }

  return (
    <StepFrame
      title={t('fnol.photosTitle')}
      hint={t('fnol.photosHint')}
      onBack={onBack}
      onSubmit={() => (photos.length > 0 ? onNext() : setRequired(true))}
      submitDisabled={busy.length > 0}
    >
      <div
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
        className={cn('space-y-4 rounded-xl', dragging && 'outline-2 outline-dashed outline-offset-4 outline-[var(--brand)]')}
      >
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {ANGLES.map((angle) => {
            const photo = byAngle.get(angle)
            const pending = busy.includes(angle)
            const Icon = ANGLE_ICONS[angleLabelKey(angle)]
            const guided = GUIDED_ANGLES.includes(angle)
            return (
              <li key={angle} className="flex flex-col overflow-hidden rounded-xl border bg-card shadow-sm">
                <div className="relative grid aspect-[4/3] place-items-center bg-muted">
                  {photo ? (
                    <img src={photo.url} alt={label(angle)} className="size-full object-cover" />
                  ) : pending ? (
                    <LoaderCircle aria-hidden="true" className="size-7 animate-spin text-muted-foreground" />
                  ) : (
                    <Icon aria-hidden="true" className="size-9 text-muted-foreground" strokeWidth={1.5} />
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-2 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{label(angle)}</span>
                    {guided && (
                      <span className={cn('inline-flex items-center gap-1 text-xs', photo ? 'text-[var(--status-approved)]' : 'text-muted-foreground')}>
                        {photo ? <CircleCheck aria-hidden="true" className="size-3.5" /> : <CircleDashed aria-hidden="true" className="size-3.5" />}
                        {photo ? t('fnol.added') : t('fnol.missing')}
                      </span>
                    )}
                  </div>
                  {pending && <p className="text-xs text-muted-foreground">{t('fnol.compressing')}</p>}
                  <input
                    ref={(element) => {
                      inputs.current[angle] = element
                    }}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0]
                      event.target.value = ''
                      if (file) void addFiles([[angle, file]])
                    }}
                  />
                  <div className="mt-auto flex gap-2">
                    <Button
                      type="button"
                      variant={photo ? 'outline' : 'secondary'}
                      size="sm"
                      className="flex-1"
                      disabled={pending}
                      aria-label={photo ? t('fnol.replacePhoto', { angle: label(angle) }) : t('fnol.addPhoto', { angle: label(angle) })}
                      onClick={() => inputs.current[angle]?.click()}
                    >
                      {photo ? <RefreshCw aria-hidden="true" /> : <Camera aria-hidden="true" />}
                      <span aria-hidden="true">{photo ? t('fnol.replacePhoto', { angle: '' }).replace(/[:\s]+$/, '') : t('fnol.addPhoto', { angle: '' }).replace(/[:\s]+$/, '')}</span>
                    </Button>
                    {photo && (
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={t('fnol.removePhoto', { angle: label(angle) })} onClick={() => remove(angle)}>
                        <Trash2 aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
        <p className="hidden text-center text-sm text-muted-foreground md:block">{t('fnol.dropHere')}</p>
      </div>
      <div aria-live="assertive">
        {problems.map((problem) => (
          <FieldError key={problem} id={`photo-problem-${problem}`} message={problem} />
        ))}
        {required && <FieldError id="photos-required" message={t('fnol.photosRequired')} />}
      </div>
      <p aria-live="polite" className="text-sm text-muted-foreground">
        {analysing ? t('fnol.analysing') : analysed ? t('fnol.analysed') : ''}
      </p>
    </StepFrame>
  )
}
