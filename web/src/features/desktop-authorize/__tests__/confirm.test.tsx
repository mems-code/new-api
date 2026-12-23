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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { api } from '@/lib/api'
import { useAuthStore, type AuthUser } from '@/stores/auth-store'

import { DesktopAuthorize } from '..'
import type { DesktopAuthorizeSearch } from '../lib/request'

const validSearch: DesktopAuthorizeSearch = {
  redirect_uri: 'http://127.0.0.1:53682/callback',
  state: 'Zm9vYmFyYmF6cXV4MTIzNA',
  code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  device: 'Workstation',
}

const replace = vi.fn()

async function renderPage(search: DesktopAuthorizeSearch) {
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => <DesktopAuthorize search={search} />,
    }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  await screen.findByRole('heading', { level: 2 })
}

beforeEach(() => {
  vi.stubGlobal('location', {
    host: 'api.example.org',
    pathname: '/desktop/authorize',
    search: '',
    replace,
  })
  useAuthStore
    .getState()
    .auth.setUser({ id: 7, username: 'alice', role: 1 } as AuthUser)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  replace.mockReset()
  useAuthStore.getState().auth.setUser(null)
})

it('sends the code back to the loopback callback after the user confirms', async () => {
  const user = userEvent.setup()
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    data: { success: true, message: '', data: { code: 'one-time-code' } },
  })
  await renderPage(validSearch)
  expect(screen.getByText('alice')).toBeVisible()
  expect(screen.getByText('Workstation')).toBeVisible()
  expect(replace).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'Confirm sign-in' }))

  await waitFor(() =>
    expect(replace).toHaveBeenCalledWith(
      'http://127.0.0.1:53682/callback?code=one-time-code&state=Zm9vYmFyYmF6cXV4MTIzNA'
    )
  )
  expect(post).toHaveBeenCalledWith('/api/user/desktop/authorize', {
    redirect_uri: validSearch.redirect_uri,
    code_challenge: validSearch.code_challenge,
    code_challenge_method: 'S256',
    device_name: 'Workstation',
  })
})

it('reports access_denied to the desktop app without calling the server when the user cancels', async () => {
  const user = userEvent.setup()
  const post = vi.spyOn(api, 'post')
  await renderPage(validSearch)

  await user.click(screen.getByRole('button', { name: 'Cancel' }))

  expect(replace).toHaveBeenCalledWith(
    'http://127.0.0.1:53682/callback?error=access_denied&state=Zm9vYmFyYmF6cXV4MTIzNA'
  )
  expect(post).not.toHaveBeenCalled()
})

it('offers no confirmation when the redirect URI is not a loopback callback', async () => {
  await renderPage({
    ...validSearch,
    redirect_uri: 'https://evil.example/callback',
  })
  expect(
    screen.getByRole('heading', { name: 'Invalid authorization request' })
  ).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Confirm sign-in' })).toBeNull()
})
