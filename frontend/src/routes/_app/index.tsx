import { createFileRoute, redirect } from '@tanstack/react-router'

import { homeFor } from '@/lib/session'

export const Route = createFileRoute('/_app/')({
  beforeLoad: ({ context }) => {
    throw redirect({ to: homeFor(context.user.role), replace: true })
  },
})
