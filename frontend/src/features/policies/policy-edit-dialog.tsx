import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { CircleAlert, LoaderCircle, Pencil } from 'lucide-react'
import { useId, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { z } from '@/lib/zod'

import {
  getGetAllQueryKey,
  getGetPolicyByIdQueryKey,
  getPolicyById,
  useUpdatePolicy,
} from '@/api/policy/endpoints/policies/policies'
import type { PolicyResponse, PolicyUpdate } from '@/api/policy/model'
import { ApiError } from '@/api/http'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { replacementFor, type Policy } from '@/features/policies/policy'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

const FIELDS = ['vehicleModel', 'licensePlate', 'coverageType', 'coverageLimit', 'deductible', 'premiumAmount', 'endDate'] as const
type Field = (typeof FIELDS)[number]
type Values = Record<Field, string>

const toValues = (policy: PolicyResponse | Policy): Values => ({
  vehicleModel: policy.vehicleModel ?? '',
  licensePlate: policy.licensePlate ?? '',
  coverageType: policy.coverageType ?? '',
  coverageLimit: String(policy.coverageLimit ?? 0),
  deductible: String(policy.deductible ?? 0),
  premiumAmount: String(policy.premiumAmount ?? 0),
  endDate: policy.endDate ?? '',
})

const NUMERIC: Field[] = ['coverageLimit', 'deductible', 'premiumAmount']

function changesBetween(original: Values, edited: Values): PolicyUpdate {
  const changes: Record<string, unknown> = {}
  for (const field of FIELDS) {
    if (original[field] === edited[field]) continue
    if (NUMERIC.includes(field)) changes[field] = Number(edited[field])
    else changes[field] = edited[field] === '' ? null : edited[field]
  }
  return changes as PolicyUpdate
}

interface Conflict {
  latest: PolicyResponse | null
  showDiff: boolean
}

export function PolicyEditDialog({ policy }: { policy: Policy }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const baseId = useId()

  const amount = z
    .string()
    .trim()
    .refine((value) => value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0, t('edit.invalidAmount'))
  const schema = z.object({
    vehicleModel: z.string().trim().max(200),
    licensePlate: z.string().trim().max(32),
    coverageType: z.string(),
    coverageLimit: amount,
    deductible: amount,
    premiumAmount: amount,
    endDate: z.string(),
  })
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(policy) })

  const update = useUpdatePolicy({
    mutation: {
      onSuccess: (updated) => {
        queryClient.setQueryData(getGetPolicyByIdQueryKey(policy.policyId), updated)
        void queryClient.invalidateQueries({ queryKey: getGetAllQueryKey() })
        toast.success(t('edit.saved'))
        setOpen(false)
      },
      onError: async (error) => {
        if (error instanceof ApiError && error.status === 412) {
          setConflict({ latest: null, showDiff: false })
          const latest = await getPolicyById(policy.policyId).catch(() => null)
          setConflict((current) => (current ? { ...current, latest } : current))
        }
      },
    },
  })

  const original = toValues(policy)
  const onSubmit = form.handleSubmit((values) => {
    const changes = changesBetween(original, values)
    if (Object.keys(changes).length === 0) {
      toast.info(t('edit.nothingChanged'))
      setOpen(false)
      return
    }
    update.mutate({
      policyId: policy.policyId,
      data: replacementFor(policy, changes),
      headers: { 'If-Match': `"${policy.version}"` },
    })
  })

  const reload = async () => {
    const latest = conflict?.latest ?? (await getPolicyById(policy.policyId))
    queryClient.setQueryData(getGetPolicyByIdQueryKey(policy.policyId), latest)
    form.reset(toValues(latest))
    update.reset()
    setConflict(null)
  }

  const edited = form.getValues()
  const diffRows = conflict?.latest
    ? FIELDS.filter((field) => edited[field] !== original[field]).map((field) => ({
        field,
        yours: edited[field],
        current: toValues(conflict.latest!)[field],
      }))
    : []
  const otherError = update.error && !(update.error instanceof ApiError && update.error.status === 412) ? update.error : null

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (next) {
            form.reset(toValues(policy))
            update.reset()
          }
        }}
      >
        <DialogTrigger asChild>
          <Button variant="outline">
            <Pencil aria-hidden="true" />
            {t('policy.edit')}
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-lg" closeLabel={t('edit.cancel')}>
          <DialogHeader>
            <DialogTitle>{t('edit.title', { id: policy.policyId })}</DialogTitle>
            <DialogDescription>{t('edit.description')}</DialogDescription>
          </DialogHeader>
          {otherError && (
            <Alert variant="destructive" role="alert">
              <CircleAlert aria-hidden="true" />
              <AlertTitle>{t('edit.failed')}</AlertTitle>
              <AlertDescription>{otherError instanceof ApiError ? otherError.message : t('errors.network')}</AlertDescription>
            </Alert>
          )}
          <form id={`${baseId}-form`} onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
            {(['vehicleModel', 'licensePlate'] as const).map((field) => (
              <div key={field} className="space-y-2">
                <Label htmlFor={`${baseId}-${field}`}>{t(`edit.${field}`)}</Label>
                <Input id={`${baseId}-${field}`} {...form.register(field)} />
              </div>
            ))}
            <div className="space-y-2">
              <Label id={`${baseId}-coverage-label`}>{t('edit.coverageType')}</Label>
              <Controller
                control={form.control}
                name="coverageType"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger className="w-full" aria-labelledby={`${baseId}-coverage-label`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="TIERS">{t('policies.coverage.TIERS')}</SelectItem>
                      <SelectItem value="TOUS_RISQUES">{t('policies.coverage.TOUS_RISQUES')}</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${baseId}-endDate`}>{t('edit.endDate')}</Label>
              <Input id={`${baseId}-endDate`} type="date" {...form.register('endDate')} />
            </div>
            {(['coverageLimit', 'deductible', 'premiumAmount'] as const).map((field) => {
              const error = form.formState.errors[field]
              return (
                <div key={field} className="space-y-2">
                  <Label htmlFor={`${baseId}-${field}`}>{t(`edit.${field}`)}</Label>
                  <Input
                    id={`${baseId}-${field}`}
                    inputMode="decimal"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${baseId}-${field}-error` : undefined}
                    {...form.register(field)}
                  />
                  {error && (
                    <p id={`${baseId}-${field}-error`} className="text-sm text-destructive">
                      {error.message}
                    </p>
                  )}
                </div>
              )
            })}
          </form>
          <DialogFooter>
            <Button variant="outline" type="button" onClick={() => setOpen(false)}>
              {t('edit.cancel')}
            </Button>
            <Button type="submit" form={`${baseId}-form`} disabled={update.isPending}>
              {update.isPending && <LoaderCircle aria-hidden="true" className="animate-spin" />}
              {update.isPending ? t('edit.saving') : t('edit.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={conflict !== null} onOpenChange={(next) => !next && setConflict(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('edit.conflictTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('edit.conflictBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          {conflict?.showDiff && (
            <div className="max-h-64 overflow-auto rounded-lg border">
              {diffRows.length === 0 ? (
                <p className="p-3 text-sm text-muted-foreground">{t('edit.diffEmpty')}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-muted text-left">
                    <tr>
                      <th className="px-3 py-2 font-medium">{t('edit.diffField')}</th>
                      <th className="px-3 py-2 font-medium">{t('edit.diffYours')}</th>
                      <th className="px-3 py-2 font-medium">{t('edit.diffCurrent')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {diffRows.map((row) => (
                      <tr key={row.field} className="border-t">
                        <th scope="row" className="px-3 py-2 text-left font-normal">
                          {t(`edit.${row.field}`)}
                        </th>
                        <td className="px-3 py-2 tabular-nums">{row.yours || '—'}</td>
                        <td className="px-3 py-2 tabular-nums">{row.current || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
          <AlertDialogFooter>
            {!conflict?.showDiff && (
              <AlertDialogCancel
                disabled={!conflict?.latest}
                onClick={(event) => {
                  event.preventDefault()
                  setConflict((current) => (current ? { ...current, showDiff: true } : current))
                }}
              >
                {t('edit.showDiff')}
              </AlertDialogCancel>
            )}
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault()
                void reload()
              }}
            >
              {t('edit.reload')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
