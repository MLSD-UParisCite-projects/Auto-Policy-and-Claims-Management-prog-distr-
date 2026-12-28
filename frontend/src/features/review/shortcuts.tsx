import { useTranslation } from 'react-i18next'

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export function Kbd({ children }: { children: string }) {
  return (
    <kbd className="inline-flex min-w-5 items-center justify-center rounded border border-b-2 bg-muted px-1 font-sans text-xs font-medium text-muted-foreground">
      {children}
    </kbd>
  )
}

const GROUPS = {
  queue: [
    { keys: ['J', '↓'], label: 'next' },
    { keys: ['K', '↑'], label: 'previous' },
    { keys: ['Entrée'], label: 'open' },
    { keys: ['N'], label: 'nextPage' },
    { keys: ['P'], label: 'previousPage' },
  ],
  workspace: [
    { keys: ['A'], label: 'approve' },
    { keys: ['R'], label: 'reject' },
    { keys: ['I'], label: 'requestInfo' },
    { keys: ['J'], label: 'nextClaim' },
    { keys: ['K'], label: 'previousClaim' },
    { keys: ['←', '→'], label: 'photos' },
    { keys: ['Z'], label: 'zoom' },
    { keys: ['Q'], label: 'backToQueue' },
  ],
} as const

export function ShortcutsDialog({
  scope,
  open,
  onOpenChange,
}: {
  scope: keyof typeof GROUPS
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const rows = [...GROUPS[scope], { keys: ['?'], label: 'help' } as const]
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('review.shortcuts.title')}</DialogTitle>
          <DialogDescription>{t(`review.shortcuts.intro.${scope}`)}</DialogDescription>
        </DialogHeader>
        <dl className="divide-y text-sm">
          {rows.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-4 py-2">
              <dt>{t(`review.shortcuts.keys.${row.label}`)}</dt>
              <dd className="flex gap-1">
                {row.keys.map((key) => (
                  <Kbd key={key}>{key === 'Entrée' ? t('review.shortcuts.enter') : key}</Kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  )
}
