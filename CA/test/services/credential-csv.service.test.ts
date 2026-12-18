import { describe, expect, it } from 'vitest'
import { parseCredentialCsv } from '../../src/services/credential-csv.service.js'

describe('parseCredentialCsv', () => {
  it('accepts a canonical user;code census file', async () => {
    const result = await parseCredentialCsv(Buffer.from([
      'alice@example.com;ABC123',
      'bob@example.com;XYZ789',
    ].join('\n'), 'utf8'))

    expect(result).toEqual({
      ok: true,
      value: {
        credentials: [
          { user: 'alice@example.com', code: 'ABC123' },
          { user: 'bob@example.com', code: 'XYZ789' },
        ],
        format: 'user;code',
        rows: 2,
      },
    })
  })

  it('rejects duplicate users case-insensitively and short codes', async () => {
    const result = await parseCredentialCsv(Buffer.from([
      'Alice@example.com;ABC123',
      'alice@example.com;ZXCVBN',
      'bob@example.com;123',
    ].join('\n'), 'utf8'))

    expect(result.ok).toBe(false)
    if (result.ok) {
      throw new Error('Expected CSV validation to fail')
    }

    expect(result.error).toContain('Row 2: duplicate user "alice@example.com".')
    expect(result.error).toContain('Row 3: code must contain at least 6 characters.')
  })
})
