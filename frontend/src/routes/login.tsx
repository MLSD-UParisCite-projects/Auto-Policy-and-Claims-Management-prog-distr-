import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import { CircleAlert, Eye, EyeOff, LoaderCircle, ShieldCheck } from 'lucide-react'
import { lazy, Suspense, useId, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'

import { useLogin } from '@/api/generated/endpoints/auth/auth'
import type { AuthUserResponse } from '@/api/generated/model'
import { ApiError } from '@/api/http'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { homeFor, safeNext, sessionKey, type Role } from '@/lib/session'

const Preferences = lazy(() => import('@/components/preferences'))

interface LoginSearch {
  next?: string
  expired?: boolean
}

const DEMO_ACCOUNTS: { username: string; password: string; role: Role; name: string }[] = [
  { username: 'jean', password: 'jean123', role: 'customer', name: 'Jean' },
  { username: 'claire', password: 'claire123', role: 'adjuster', name: 'Claire' },
  { username: 'admin', password: 'admin123', role: 'admin', name: 'Admin' },
]

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): LoginSearch => ({
    next: safeNext(search.next),
    expired: search.expired === true || search.expired === 'true' ? true : undefined,
  }),
  beforeLoad: ({ context, search }) => {
    const session = context.queryClient.getQueryData<AuthUserResponse>(sessionKey)
    if (session?.user) {
      throw redirect({ to: search.next ?? homeFor(session.user.role), replace: true })
    }
  },
  component: LoginPage,
})

function LoginPage() {
  const { t } = useTranslation()
  const { next, expired } = Route.useSearch()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [showPassword, setShowPassword] = useState(false)
  const ids = { username: useId(), password: useId(), usernameError: useId(), passwordError: useId() }

  const schema = z.object({
    username: z.string().trim().min(1, t('auth.required')).max(64),
    password: z.string().min(1, t('auth.required')).max(128),
  })
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { username: '', password: '' },
  })

  const login = useLogin({
    mutation: {
      onSuccess: async (data) => {
        queryClient.setQueryData(sessionKey, data)
        await navigate({ href: next ?? homeFor(data.user.role), replace: true })
      },
    },
  })

  const onSubmit = form.handleSubmit((values) => login.mutate({ data: values }))
  const errors = form.formState.errors
  const failure = login.error instanceof ApiError ? login.error.message : login.error ? t('errors.network') : null

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center px-4 py-12">
      <div className="absolute top-3 right-3">
        <Suspense fallback={<div aria-hidden="true" className="h-9 w-[6.5rem]" />}>
          <Preferences />
        </Suspense>
      </div>
      <main className="w-full max-w-sm">
        <div className="mb-8 flex items-center justify-center gap-2 text-lg font-semibold tracking-tight">
          <ShieldCheck aria-hidden="true" className="size-7 text-brand" strokeWidth={2.25} />
          {t('app.name')}
        </div>
        <div className="rounded-xl border bg-card p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-semibold tracking-tight">{t('auth.title')}</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">{t('auth.intro')}</p>

          {expired && !failure && (
            <Alert className="mt-6" role="status">
              <CircleAlert aria-hidden="true" />
              <AlertDescription>{t('auth.sessionExpired')}</AlertDescription>
            </Alert>
          )}
          {failure && (
            <Alert variant="destructive" className="mt-6" role="alert">
              <CircleAlert aria-hidden="true" />
              <AlertTitle>{t('auth.failed')}</AlertTitle>
              <AlertDescription>{failure}</AlertDescription>
            </Alert>
          )}

          <form onSubmit={onSubmit} noValidate className="mt-6 space-y-5">
            <div className="space-y-2">
              <Label htmlFor={ids.username}>{t('auth.username')}</Label>
              <Input
                id={ids.username}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={errors.username ? true : undefined}
                aria-describedby={errors.username ? ids.usernameError : undefined}
                {...form.register('username')}
              />
              {errors.username && (
                <p id={ids.usernameError} className="text-sm text-destructive">
                  {errors.username.message}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor={ids.password}>{t('auth.password')}</Label>
              <div className="relative">
                <Input
                  id={ids.password}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  className="pr-10"
                  aria-invalid={errors.password ? true : undefined}
                  aria-describedby={errors.password ? ids.passwordError : undefined}
                  {...form.register('password')}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute top-1/2 right-0.5 size-8 -translate-y-1/2 text-muted-foreground"
                  aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                  aria-pressed={showPassword}
                  aria-controls={ids.password}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                </Button>
              </div>
              {errors.password && (
                <p id={ids.passwordError} className="text-sm text-destructive">
                  {errors.password.message}
                </p>
              )}
            </div>
            <Button type="submit" className="w-full" disabled={login.isPending}>
              {login.isPending && <LoaderCircle aria-hidden="true" className="animate-spin" />}
              {login.isPending ? t('auth.submitting') : t('auth.submit')}
            </Button>
          </form>
        </div>

        <section aria-labelledby="demo-accounts" className="mt-6">
          <h2 id="demo-accounts" className="text-center text-sm font-medium">
            {t('auth.demoTitle')}
          </h2>
          <p className="mt-0.5 text-center text-xs text-muted-foreground">{t('auth.demoHint')}</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {DEMO_ACCOUNTS.map((account) => (
              <Button
                key={account.username}
                type="button"
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => {
                  form.setValue('username', account.username, { shouldValidate: true })
                  form.setValue('password', account.password, { shouldValidate: true })
                  login.reset()
                }}
              >
                {account.name}
                <span className="text-muted-foreground">· {t(`auth.roles.${account.role}`)}</span>
              </Button>
            ))}
          </div>
        </section>
      </main>
    </div>
  )
}
