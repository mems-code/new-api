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
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  CircleCheck,
  CircleX,
  Laptop,
  Loader2,
  TriangleAlert,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { logout } from '@/features/auth/api'
import { AuthLayout } from '@/features/auth/auth-layout'
import { clearAuthenticatedClientState } from '@/lib/auth-session'
import { handleServerError } from '@/lib/handle-server-error'
import { useAuthStore } from '@/stores/auth-store'

import { authorizeDesktop } from './api'
import { ResultScreen } from './components/result-screen'
import {
  buildDesktopCallbackUrl,
  parseDesktopAuthorizeRequest,
  type DesktopAuthorizeSearch,
} from './lib/request'

type DesktopAuthorizeProps = {
  search: DesktopAuthorizeSearch
}

export function DesktopAuthorize(props: DesktopAuthorizeProps) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const user = useAuthStore((state) => state.auth.user)
  const [leaving, setLeaving] = useState(false)
  const request = parseDesktopAuthorizeRequest(props.search)

  const authorize = useMutation({
    mutationFn: authorizeDesktop,
    meta: { errorToast: false },
    onSuccess: (response) => {
      if (!response.success || !response.data?.code || !request) {
        handleServerError(response, t('Failed to authorize GourdChat Desktop'))
        return
      }
      setLeaving(true)
      // The loopback callback is outside this app, so a full navigation is required.
      window.location.replace(
        buildDesktopCallbackUrl(request, { code: response.data.code })
      )
    },
    onError: (error) => {
      handleServerError(error, t('Failed to authorize GourdChat Desktop'))
    },
  })

  const switchAccount = useMutation({
    mutationFn: logout,
    meta: { errorToast: false },
    onSettled: () => {
      clearAuthenticatedClientState(queryClient)
      void navigate({
        to: '/sign-in',
        search: { redirect: window.location.pathname + window.location.search },
        replace: true,
      })
    },
  })

  if (props.search.done === '1') {
    return (
      <ResultScreen
        icon={<CircleCheck className='h-8 w-8' aria-hidden='true' />}
        title={t('Authorization complete')}
        description={t('You can close this page and return to GourdChat.')}
      />
    )
  }
  if (props.search.done === 'cancelled') {
    return (
      <ResultScreen
        icon={<CircleX className='h-8 w-8' aria-hidden='true' />}
        title={t('Sign-in cancelled')}
        description={t('You can close this page.')}
      />
    )
  }
  if (!request) {
    return (
      <ResultScreen
        icon={<TriangleAlert className='h-8 w-8' aria-hidden='true' />}
        title={t('Invalid authorization request')}
        description={t(
          'This link is incomplete. Start signing in again from GourdChat.'
        )}
      />
    )
  }
  if (leaving) {
    return (
      <ResultScreen
        icon={<Loader2 className='h-8 w-8 animate-spin' aria-hidden='true' />}
        title={t('Returning to GourdChat...')}
        description={t('You can close this page once GourdChat opens.')}
      />
    )
  }

  const busy = authorize.isPending || switchAccount.isPending
  const cancel = () => {
    setLeaving(true)
    window.location.replace(
      buildDesktopCallbackUrl(request, { error: 'access_denied' })
    )
  }

  return (
    <AuthLayout>
      <div className='w-full space-y-6'>
        <div className='flex flex-col items-center space-y-4 text-center'>
          <div className='bg-muted flex h-16 w-16 items-center justify-center rounded-2xl'>
            <Laptop className='h-8 w-8' aria-hidden='true' />
          </div>
          <h2 className='text-2xl font-semibold tracking-tight'>
            {t('Sign in to GourdChat Desktop')}
          </h2>
          <p className='text-muted-foreground text-sm'>
            {t(
              'GourdChat Desktop is requesting access to your account on {{host}}.',
              { host: window.location.host }
            )}
          </p>
        </div>

        <dl className='bg-muted/50 space-y-3 rounded-lg border p-4 text-sm'>
          <div className='flex items-center justify-between gap-4'>
            <dt className='text-muted-foreground'>{t('Account')}</dt>
            <dd className='flex min-w-0 items-center gap-2'>
              <span className='truncate font-medium'>
                {user?.display_name || user?.username}
              </span>
              {user?.display_name && user.display_name !== user.username && (
                <span className='text-muted-foreground truncate'>
                  {user.username}
                </span>
              )}
              <Button
                variant='link'
                size='sm'
                className='h-auto px-0'
                disabled={busy}
                onClick={() => switchAccount.mutate()}
              >
                {t('Switch account')}
              </Button>
            </dd>
          </div>
          {request.deviceName && (
            <div className='flex items-center justify-between gap-4'>
              <dt className='text-muted-foreground'>{t('Device')}</dt>
              <dd className='truncate font-medium'>{request.deviceName}</dd>
            </div>
          )}
        </dl>

        <Alert>
          <TriangleAlert aria-hidden='true' />
          <AlertDescription>
            {t(
              'Only continue if you just started signing in from GourdChat on this computer. If you did not, choose Cancel.'
            )}
          </AlertDescription>
        </Alert>

        <div className='flex flex-col gap-2 sm:flex-row-reverse'>
          <Button
            className='flex-1'
            disabled={busy}
            onClick={() => authorize.mutate(request)}
          >
            {authorize.isPending && (
              <Loader2 className='animate-spin' aria-hidden='true' />
            )}
            {t('Confirm sign-in')}
          </Button>
          <Button
            variant='outline'
            className='flex-1'
            disabled={busy}
            onClick={cancel}
          >
            {t('Cancel')}
          </Button>
        </div>
      </div>
    </AuthLayout>
  )
}
