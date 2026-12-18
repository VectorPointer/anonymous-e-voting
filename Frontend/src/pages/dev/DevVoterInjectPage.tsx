import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { saveCommitment, saveIdentity } from '../../lib/storage'
export function DevVoterInjectPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)

  const electionId = params.get('election')
  const sealedBase64 = params.get('sealed')
  const commitment = params.get('commitment')
  const pin = params.get('pin')

  useEffect(() => {
    let cancelled = false

    async function inject(): Promise<void> {
      if (!electionId || !sealedBase64) {
        setError('Missing required params: election, sealed')
        return
      }

      let sealedIdentity: Uint8Array
      try {
        sealedIdentity = Uint8Array.from(atob(sealedBase64), (char) => char.charCodeAt(0))
      } catch {
        setError('Invalid base64 in sealed param')
        return
      }

      const identityResult = await saveIdentity(electionId, sealedIdentity)
      if (!identityResult.ok) {
        if (!cancelled) {
          setError(identityResult.error.message)
        }
        return
      }

      if (commitment) {
        const commitmentResult = await saveCommitment(electionId, commitment)
        if (!commitmentResult.ok) {
          if (!cancelled) {
            setError(commitmentResult.error.message)
          }
          return
        }
      }

      if (!cancelled) {
        navigate(`/e/${electionId}`, { replace: true })
      }
    }

    void inject()
    return () => {
      cancelled = true
    }
  }, [commitment, electionId, navigate, sealedBase64])

  if (error) {
    return (
      <div style={{ fontFamily: 'monospace', padding: '2rem', color: '#f87171' }}>
        <strong>Dev inject error:</strong> {error}
      </div>
    )
  }

  return (
    <div style={{ fontFamily: 'monospace', padding: '2rem', color: '#a1a1aa' }}>
      <p>Injecting voter identity into IndexedDB...</p>
      {pin ? <p style={{ marginTop: '0.5rem' }}>PIN: <strong style={{ color: '#fff' }}>{pin}</strong></p> : null}
    </div>
  )
}
