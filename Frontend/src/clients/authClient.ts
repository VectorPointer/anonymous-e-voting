import { httpRequest } from './httpClient'
import { AUTH_ENDPOINTS } from './endpoints'
import {
  parseAuthProvidersResponse,
  parseAuthResponse,
  parseMessageResponse,
  parseUserProfile,
} from './parsers'
import type { Result } from '../lib/result'
import type { ApiError } from './httpClient'
import type { AuthProviderAvailability, AuthResponse, UserProfile } from '../types'

export function getProviders(): Promise<Result<AuthProviderAvailability[], ApiError>>
{
  return httpRequest<AuthProviderAvailability[]>({
    path: AUTH_ENDPOINTS.providers,
    auth: false,
    parse: parseAuthProvidersResponse,
  })
}

export function login(email: string, password: string): Promise<Result<AuthResponse, ApiError>>
{
  return httpRequest<AuthResponse>({
    path: AUTH_ENDPOINTS.login,
    method: 'POST',
    body: { email, password },
    auth: false,
    parse: parseAuthResponse,
  })
}

export function register(email: string, password: string, name?: string): Promise<Result<AuthResponse, ApiError>>
{
  return httpRequest<AuthResponse>({
    path: AUTH_ENDPOINTS.register,
    method: 'POST',
    body: { email, password, name },
    auth: false,
    parse: parseAuthResponse,
  })
}

export function refresh(refreshToken: string): Promise<Result<AuthResponse, ApiError>>
{
  return httpRequest<AuthResponse>({
    path: AUTH_ENDPOINTS.refresh,
    method: 'POST',
    body: { refreshToken },
    auth: false,
    parse: parseAuthResponse,
  })
}

export function getMe(): Promise<Result<UserProfile, ApiError>>
{
  return httpRequest<UserProfile>({
    path: AUTH_ENDPOINTS.me,
    parse: parseUserProfile,
  })
}

export function logout(): Promise<Result<{ message: string }, ApiError>>
{
  return httpRequest<{ message: string }>({
    path: AUTH_ENDPOINTS.logout,
    method: 'POST',
    parse: parseMessageResponse,
  })
}
