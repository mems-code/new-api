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
import { describe, expect, it } from 'vitest'

import {
  buildDesktopCallbackUrl,
  isDesktopRedirectUri,
  parseDesktopAuthorizeRequest,
} from '../lib/request'

const validSearch = {
  redirect_uri: 'http://127.0.0.1:53682/callback',
  state: 'Zm9vYmFyYmF6cXV4MTIzNA',
  code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  device: 'Workstation',
}

describe('isDesktopRedirectUri', () => {
  it.each([
    ['http://127.0.0.1:1024/callback', true],
    ['http://127.0.0.1:65535/callback', true],
    ['http://127.0.0.1:1023/callback', false],
    ['http://127.0.0.1:65536/callback', false],
    ['http://127.0.0.1:01024/callback', false],
    ['http://localhost:53682/callback', false],
    ['https://127.0.0.1:53682/callback', false],
    ['http://127.0.0.1:53682/callback?next=1', false],
    ['http://127.0.0.1@evil.example/callback', false],
  ])('accepts only loopback callback URIs: %s -> %s', (uri, expected) => {
    expect(isDesktopRedirectUri(uri)).toBe(expected)
  })
})

describe('parseDesktopAuthorizeRequest', () => {
  it('returns the request when every parameter is valid', () => {
    expect(parseDesktopAuthorizeRequest(validSearch)).toEqual({
      redirectUri: validSearch.redirect_uri,
      state: validSearch.state,
      codeChallenge: validSearch.code_challenge,
      deviceName: 'Workstation',
    })
  })

  it.each([
    ['redirect_uri', 'http://localhost:53682/callback'],
    ['state', ''],
    ['state', 'short'],
    ['code_challenge', 'abc'],
  ])('rejects an invalid %s', (field, value) => {
    expect(
      parseDesktopAuthorizeRequest({ ...validSearch, [field]: value })
    ).toBeNull()
  })

  it('strips control characters and caps the device name at 64 characters', () => {
    const request = parseDesktopAuthorizeRequest({
      ...validSearch,
      device: ` Work\nstation${'设'.repeat(80)} `,
    })
    expect(request?.deviceName).toBe(`Workstation${'设'.repeat(53)}`)
  })
})

describe('buildDesktopCallbackUrl', () => {
  const request = {
    redirectUri: validSearch.redirect_uri,
    state: validSearch.state,
    codeChallenge: validSearch.code_challenge,
    deviceName: '',
  }

  it('passes the code and state back to the loopback address', () => {
    expect(buildDesktopCallbackUrl(request, { code: 'a b+c' })).toBe(
      'http://127.0.0.1:53682/callback?code=a+b%2Bc&state=Zm9vYmFyYmF6cXV4MTIzNA'
    )
  })

  it('reports a denial with the state so the desktop app can match it', () => {
    expect(buildDesktopCallbackUrl(request, { error: 'access_denied' })).toBe(
      'http://127.0.0.1:53682/callback?error=access_denied&state=Zm9vYmFyYmF6cXV4MTIzNA'
    )
  })
})
