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
import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'

import { STATUS_QUERY_KEY } from '@/lib/status-query'

import { AuthLayout } from '../auth-layout'
import type { SystemStatus } from '../types'

function AuthPageStub() {
  return (
    <AuthLayout>
      <h2>Sign in</h2>
    </AuthLayout>
  )
}

async function renderAuthPage() {
  const client = new QueryClient()
  const status: SystemStatus = { system_name: 'Gourd', logo: '/logo.png' }
  client.setQueryData(STATUS_QUERY_KEY, status)
  const router = createRouter({
    routeTree: createRootRoute({ component: AuthPageStub }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  await screen.findByRole('heading', { level: 2 })
}

it('keeps every backdrop graphic hidden from assistive technology when an auth page renders', async () => {
  await renderAuthPage()

  const graphics = [...document.querySelectorAll('svg')]

  expect(graphics.length).toBeGreaterThan(0)
  expect(
    graphics.filter((svg) => !svg.closest('[aria-hidden="true"]'))
  ).toEqual([])
  expect(screen.getByRole('heading', { level: 2 })).toBeVisible()
})

it('hangs seven gourds on the vine when an auth page renders', async () => {
  await renderAuthPage()

  expect(screen.getAllByTestId('gourd')).toHaveLength(7)
})
