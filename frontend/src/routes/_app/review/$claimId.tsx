import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, ChevronLeft, ChevronRight, CircleCheck, CircleX, FileQuestion, Flame, Keyboard, MessageCircleQuestionMark } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { AssessmentSummary } from '@/api/assessment/model'
import { useGetAssessment } from '@/api/generated/endpoints/assessments/assessments'
import { useGetClaim } from '@/api/generated/endpoints/claims/claims'
import { ApiError } from '@/api/http'
import { useGetPolicyById } from '@/api/policy/endpoints/policies/policies'
import { EmptyState, QueryError } from '@/components/query-state'
import { ClaimStatusBadge } from '@/components/status-badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ClaimTimeline } from '@/features/claims/claim-timeline'
import { actorOf } from '@/features/claims/timeline'
import { selectPolicy } from '@/features/policies/policy'
import { AiPanel } from '@/features/review/ai-panel'
import { DecisionDialog } from '@/features/review/decision-dialog'
import { FactsPanel } from '@/features/review/facts-panel'
import { PhotoViewer } from '@/features/review/photo-viewer'
import { neighbours, payableOf, snapshotOf, validateQueueSearch } from '@/features/review/queue'
import { Kbd, ShortcutsDialog } from '@/features/review/shortcuts'
import { useShortcuts } from '@/features/review/use-shortcuts'
import { useDecision, type Decision } from '@/features/review/use-decision'
import { useQueue } from '@/features/review/use-queue'
import { formatDate, formatMoney } from '@/lib/format'
import { allow, useSession } from '@/lib/session'

export const Route = createFileRoute('/_app/review/$claimId')({
  validateSearch: validateQueueSearch,
  beforeLoad: allow('adjuster'),
  component: WorkspacePage,
})

function WorkspacePage() {
  const { claimId } = Route.useParams()
  return <Workspace key={claimId} claimId={claimId} />
}

const DECISION_ICONS = { approve: CircleCheck, reject: CircleX, request_info: MessageCircleQuestionMark }
const DECISION_KEYS: Record<Decision, string> = { approve: 'A', reject: 'R', request_info: 'I' }

function Workspace({ claimId }: { claimId: string }) {
  const { t, i18n } = useTranslation()
  const search = Route.useSearch()
  const navigate = useNavigate()
  const user = useSession()
  const claim = useGetClaim(claimId)
  const { rows } = useQueue(search)
  const decision = useDecision()
  const [dialog, setDialog] = useState<Decision | null>(null)
  const [help, setHelp] = useState(false)
  const [photo, setPhoto] = useState(0)
  const [zoomed, setZoomed] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)

  const data = claim.data
  const policy = useGetPolicyById(data?.policyId ?? '', { query: { ...selectPolicy.query, enabled: Boolean(data?.policyId), staleTime: 60_000 } })
  const embedded = data ? snapshotOf(data) : null
  const fetched = useGetAssessment(data?.assessmentId ?? '', { query: { enabled: Boolean(data?.assessmentId) && !embedded, retry: false } })
  const snapshot = embedded ?? ((fetched.data as AssessmentSummary | undefined) ?? null)
  const photoCount = snapshot?.photoCount ?? 0

  const { previous, next, position } = neighbours(rows, claimId)
  const actionable = data?.status === 'UNDER_REVIEW'
  const payable = data && policy.data ? payableOf(data.claimedAmount, policy.data.deductible, policy.data.coverageLimit).payable : data?.approvedAmount ?? 0

  const loadedId = data?.claimId
  useEffect(() => {
    if (loadedId) heading.current?.focus()
  }, [loadedId])

  const go = (target?: string) => {
    if (target) void navigate({ to: '/review/$claimId', params: { claimId: target }, search })
  }
  const backToQueue = () => void navigate({ to: '/review', search })

  const openDialog = (action: Decision) => {
    if (actionable) setDialog(action)
  }

  const confirm = (action: Decision, reason?: string) => {
    setDialog(null)
    decision.mutate({ claimId, action, reason })
    const following = next ?? (previous && previous !== claimId ? previous : undefined)
    if (following) go(following)
    else backToQueue()
  }

  useShortcuts({
    a: () => openDialog('approve'),
    r: () => openDialog('reject'),
    i: () => openDialog('request_info'),
    j: () => go(next),
    k: () => go(previous),
    ArrowRight: () => setPhoto((value) => Math.min(value + 1, Math.max(0, photoCount - 1))),
    ArrowLeft: () => setPhoto((value) => Math.max(0, value - 1)),
    z: () => setZoomed((value) => !value),
    q: backToQueue,
    '?': () => setHelp(true),
  })

  const back = (
    <Link to="/review" search={search} className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft aria-hidden="true" className="size-4" />
      {t('review.back')}
      <Kbd>Q</Kbd>
    </Link>
  )

  if (claim.isPending) {
    return (
      <>
        {back}
        <div aria-busy="true" className="space-y-6">
          <Skeleton className="h-10 w-72" />
          <div className="grid gap-6 xl:grid-cols-3">
            <Skeleton className="h-96 rounded-xl" />
            <Skeleton className="h-96 rounded-xl" />
            <Skeleton className="h-96 rounded-xl" />
          </div>
        </div>
      </>
    )
  }
  if (claim.isError || !data) {
    return (
      <>
        {back}
        {claim.error instanceof ApiError && claim.error.status === 404 ? (
          <EmptyState icon={<FileQuestion />}>{t('claim.notFound')}</EmptyState>
        ) : (
          <QueryError error={claim.error} onRetry={() => void claim.refetch()} />
        )}
      </>
    )
  }

  const last = data.timeline?.at(-1)
  const money = (value: number) => formatMoney(value, i18n.language)

  return (
    <div>
      {back}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none sm:text-3xl">
            {data.claimId}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2" aria-live="polite">
            <ClaimStatusBadge status={data.status} />
            {data.priority === 'HIGH' && (
              <span className="inline-flex items-center gap-1 text-sm font-medium text-[var(--status-rejected)]">
                <Flame aria-hidden="true" className="size-4" />
                {t('review.priority.HIGH')}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {position >= 0 && (
            <span className="text-sm text-muted-foreground tabular-nums">{t('review.position', { n: position + 1, count: rows.length })}</span>
          )}
          <Button variant="outline" size="icon" aria-label={t('review.previousClaim')} disabled={!previous} onClick={() => go(previous)}>
            <ChevronLeft aria-hidden="true" />
          </Button>
          <Button variant="outline" size="icon" aria-label={t('review.nextClaim')} disabled={!next} onClick={() => go(next)}>
            <ChevronRight aria-hidden="true" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => setHelp(true)}>
            <Keyboard aria-hidden="true" />
            <Kbd>?</Kbd>
            <span className="sr-only">{t('review.shortcuts.button')}</span>
          </Button>
        </div>
      </div>

      {!actionable && (
        <Alert className="mb-6" role="status">
          <AlertDescription>
            {last && last.actor !== 'system'
              ? t('review.handled', {
                  status: t(`claims.status.${data.status}`),
                  actor: actorOf(last, user).kind === 'you' ? t('review.you') : actorOf(last, user).name,
                  date: formatDate(last.at, i18n.language),
                })
              : t('review.notActionable', { status: t(`claims.status.${data.status}`) })}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <FactsPanel claim={data} policy={policy.data} policyPending={policy.isPending && Boolean(data.policyId)} />
          <section aria-labelledby="timeline-title" className="rounded-xl border bg-card p-5 shadow-sm">
            <h2 id="timeline-title" className="mb-4 font-semibold">
              {t('claim.timelineTitle')}
            </h2>
            <ClaimTimeline claim={data} user={user} />
          </section>
        </div>
        <section aria-labelledby="photos-title" className="rounded-xl border bg-card p-5 shadow-sm">
          <h2 id="photos-title" className="mb-4 font-semibold">
            {t('review.photos.title')}
          </h2>
          <PhotoViewer
            claimId={data.claimId}
            assessmentId={snapshot?.assessmentId ?? data.assessmentId ?? null}
            count={photoCount}
            index={photo}
            zoomed={zoomed}
            parts={snapshot?.details?.assessment?.damagedParts ?? []}
            onIndexChange={(value) => {
              setPhoto(value)
              setZoomed(false)
            }}
            onZoomChange={setZoomed}
          />
        </section>
        <div className="lg:col-span-2 xl:col-span-1">
          <AiPanel snapshot={snapshot} claimed={data.claimedAmount} />
        </div>
      </div>

      <div className="sticky bottom-0 z-30 -mx-4 mt-6 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:-mx-6">
        <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3 sm:px-6">
          <span className="mr-auto hidden text-sm text-muted-foreground xl:inline">
            {t('review.proposed', { amount: money(payable) })}
          </span>
          {(['request_info', 'reject', 'approve'] as const).map((action) => {
            const Icon = DECISION_ICONS[action]
            return (
              <Button
                key={action}
                variant={action === 'approve' ? 'default' : action === 'reject' ? 'destructive' : 'outline'}
                disabled={!actionable}
                onClick={() => openDialog(action)}
                aria-keyshortcuts={DECISION_KEYS[action]}
              >
                <Icon aria-hidden="true" />
                {t(`review.actions.${action}`)}
                <Kbd>{DECISION_KEYS[action]}</Kbd>
              </Button>
            )
          })}
        </div>
      </div>

      <DecisionDialog
        action={dialog}
        claimId={data.claimId}
        payable={money(payable)}
        onOpenChange={(open) => !open && setDialog(null)}
        onConfirm={confirm}
      />
      <ShortcutsDialog scope="workspace" open={help} onOpenChange={setHelp} />
    </div>
  )
}
