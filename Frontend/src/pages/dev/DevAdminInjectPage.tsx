import { useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

const TOKEN_KEY = 'isego_access_token'

export function DevAdminInjectPage()
{
  const [params] = useSearchParams()
  const navigate = useNavigate()

  const token    = params.get('token')
  const redirect = params.get('redirect') ?? '/workspace'

  useEffect(() =>
  {
    if (token)
    {
      sessionStorage.setItem(TOKEN_KEY, token)
    }
    navigate(redirect, { replace: true })
  }, [token, redirect, navigate])

  return (
    <div style={{ fontFamily: 'monospace', padding: '2rem', color: '#a1a1aa' }}>
      Logging in…
    </div>
  )
}
