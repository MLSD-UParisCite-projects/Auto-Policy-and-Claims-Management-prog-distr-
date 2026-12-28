import { ChevronLeft, ChevronRight, ImageOff, ZoomIn, ZoomOut } from 'lucide-react'
import { useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'

import type { DamagedPart } from '@/api/assessment/model'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { photoUrl } from './format'

interface Props {
  claimId: string
  assessmentId: string | null
  count: number
  index: number
  zoomed: boolean
  parts: DamagedPart[]
  onIndexChange: (index: number) => void
  onZoomChange: (zoomed: boolean) => void
}

export function PhotoViewer({ claimId, assessmentId, count, index, zoomed, parts, onIndexChange, onZoomChange }: Props) {
  const { t } = useTranslation()
  const [origin, setOrigin] = useState('50% 50%')
  const [failed, setFailed] = useState<Set<string>>(() => new Set())

  if (!assessmentId || count === 0) {
    return (
      <div className="flex aspect-[3/2] flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-sm text-muted-foreground">
        <ImageOff aria-hidden="true" className="size-6" />
        {t('review.photos.none')}
      </div>
    )
  }

  const current = Math.min(index, count - 1)
  const src = photoUrl(assessmentId, current + 1)
  const label = t('review.photos.alt', { n: current + 1, count, id: claimId })

  const toggleZoom = (event: MouseEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    if (!zoomed && event.detail > 0 && box.width > 0) {
      setOrigin(`${((event.clientX - box.left) / box.width) * 100}% ${((event.clientY - box.top) / box.height) * 100}%`)
    } else if (!zoomed) {
      setOrigin('50% 50%')
    }
    onZoomChange(!zoomed)
  }

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-lg border bg-muted">
        {failed.has(src) ? (
          <div className="flex aspect-[3/2] items-center justify-center text-sm text-muted-foreground">{t('review.photos.failed')}</div>
        ) : (
          <button
            type="button"
            onClick={toggleZoom}
            aria-label={zoomed ? t('review.photos.zoomOut') : t('review.photos.zoomIn')}
            className={cn('block aspect-[3/2] w-full', zoomed ? 'cursor-zoom-out' : 'cursor-zoom-in')}
          >
            <img
              key={src}
              src={src}
              alt={label}
              decoding="async"
              onError={() => setFailed((previous) => new Set(previous).add(src))}
              className="size-full object-cover transition-transform duration-200 motion-reduce:transition-none"
              style={{ transform: zoomed ? 'scale(2.2)' : undefined, transformOrigin: origin }}
            />
          </button>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between p-2">
          <Button
            type="button"
            size="icon"
            variant="secondary"
            className="pointer-events-auto rounded-full shadow"
            aria-label={t('review.photos.previous')}
            disabled={current === 0}
            onClick={() => onIndexChange(current - 1)}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <span aria-live="polite" className="rounded-full bg-background/85 px-2.5 py-0.5 text-xs font-medium tabular-nums">
            {t('review.photos.position', { n: current + 1, count })}
          </span>
          <Button
            type="button"
            size="icon"
            variant="secondary"
            className="pointer-events-auto rounded-full shadow"
            aria-label={t('review.photos.next')}
            disabled={current >= count - 1}
            onClick={() => onIndexChange(current + 1)}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
        <span className="pointer-events-none absolute top-2 right-2 rounded-full bg-background/85 p-1.5" aria-hidden="true">
          {zoomed ? <ZoomOut className="size-4" /> : <ZoomIn className="size-4" />}
        </span>
      </div>

      {count > 1 && (
        <div role="group" aria-label={t('review.photos.thumbnails')} className="flex gap-2 overflow-x-auto pb-1">
          {Array.from({ length: count }, (_, n) => (
            <button
              key={n}
              type="button"
              onClick={() => onIndexChange(n)}
              aria-label={t('review.photos.show', { n: n + 1 })}
              aria-current={n === current ? 'true' : undefined}
              className={cn(
                'h-14 w-20 shrink-0 overflow-hidden rounded-md border-2 border-transparent opacity-70 hover:opacity-100',
                'aria-[current=true]:border-brand aria-[current=true]:opacity-100',
              )}
            >
              <img src={photoUrl(assessmentId, n + 1)} alt="" loading="lazy" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}

      <div>
        <h3 className="mb-2 text-sm font-medium">{t('review.photos.parts')}</h3>
        {parts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('review.photos.noParts')}</p>
        ) : (
          <ul className="divide-y rounded-lg border text-sm">
            {parts.map((part, i) => (
              <li key={`${part.part}-${i}`} className="flex items-center justify-between gap-3 px-3 py-2">
                <span>{t(`fnol.parts.${part.part}`)}</span>
                <span className="text-muted-foreground">
                  {t(`review.partAction.${part.action}`)} · {t(`review.severityShort.${part.severity}`)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
