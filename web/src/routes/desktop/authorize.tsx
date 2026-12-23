/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { createFileRoute, redirect } from '@tanstack/react-router'
import { z } from 'zod'

import { DesktopAuthorize } from '@/features/desktop-authorize'
import { resolveAuthentication } from '@/lib/auth-session'
import { useAuthStore } from '@/stores/auth-store'

// TanStack Router parses search values as JSON and rewrites the URL when the
// validated value differs, so values are kept as parsed: `done=1` arrives as
// the number 1. A non-string parameter is dropped and fails validation later.
const searchValue = z.string().optional().catch(undefined)

const searchSchema = z.object({
  redirect_uri: searchValue,
  state: searchValue,
  code_challenge: searchValue,
  device: searchValue,
  done: z
    .union([z.literal(1), z.literal('cancelled')])
    .optional()
    .catch(undefined),
})

function DesktopAuthorizePage() {
  const search = Route.useSearch()
  return <DesktopAuthorize search={search} />
}

export const Route = createFileRoute('/desktop/authorize')({
  component: DesktopAuthorizePage,
  validateSearch: searchSchema,
  beforeLoad: async ({ search, location }) => {
    // The completion pages are shown after the desktop app took over and do
    // not need a session.
    if (search.done) return

    await resolveAuthentication()
    if (!useAuthStore.getState().auth.user) {
      throw redirect({
        to: '/sign-in',
        search: { redirect: location.href },
        replace: true,
      })
    }
  },
})
