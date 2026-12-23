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
export type DesktopAuthorizeSearch = {
  redirect_uri?: string
  state?: string
  code_challenge?: string
  device?: string
  /** 1 after the code reached the desktop app, 'cancelled' after a denial */
  done?: 1 | 'cancelled'
}

export type DesktopAuthorizeRequest = {
  redirectUri: string
  state: string
  codeChallenge: string
  deviceName: string
}

// The server enforces the same rules; the page checks them first so an
// invalid link never reaches the authorize endpoint or the loopback address.
const redirectUriPattern = /^http:\/\/127\.0\.0\.1:([0-9]{4,5})\/callback$/
const codeChallengePattern = /^[A-Za-z0-9_-]{43}$/
const statePattern = /^[A-Za-z0-9_-]{16,128}$/
const deviceNameMaxLength = 64

export function isDesktopRedirectUri(value: string): boolean {
  const match = redirectUriPattern.exec(value)
  if (!match) return false
  const port = Number(match[1])
  return port >= 1024 && port <= 65535 && String(port) === match[1]
}

export function parseDesktopAuthorizeRequest(
  search: DesktopAuthorizeSearch
): DesktopAuthorizeRequest | null {
  const redirectUri = search.redirect_uri ?? ''
  const state = search.state ?? ''
  const codeChallenge = search.code_challenge ?? ''
  if (
    !isDesktopRedirectUri(redirectUri) ||
    !statePattern.test(state) ||
    !codeChallengePattern.test(codeChallenge)
  ) {
    return null
  }
  const deviceName = [
    ...(search.device ?? '').replaceAll(/\p{Cc}/gu, '').trim(),
  ]
    .slice(0, deviceNameMaxLength)
    .join('')
  return { redirectUri, state, codeChallenge, deviceName }
}

export function buildDesktopCallbackUrl(
  request: DesktopAuthorizeRequest,
  result: { code: string } | { error: 'access_denied' }
): string {
  const url = new URL(request.redirectUri)
  if ('code' in result) {
    url.searchParams.set('code', result.code)
  } else {
    url.searchParams.set('error', result.error)
  }
  url.searchParams.set('state', request.state)
  return url.toString()
}
