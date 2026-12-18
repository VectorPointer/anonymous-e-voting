# P12-SIGNED-ARTIFACT-CHAIN — Cadena de artefactos firmados end-to-end

| Campo | Valor |
|---|---|
| Tipo | Criptografía / integridad / cumplimiento |
| Alcance | Backend, CA, Relayer, Frontend, Trustees, contrato `ElectionAnchor` |
| Estado | Final |
| Prioridad | P0 — cierre de vulns relativas a firmas no verificadas |

## Objetivo

Cada artefacto que define el resultado de una elección está firmado por la parte
que lo produce, las firmas se verifican en cada consumidor, y el bundle final
publicado permite a un tercero reconstruir y reverificar la elección sin acceso
al sistema de ISEGO.

## Vulnerabilidades a cerrar

1. `snapshotSignature` recibido por el Backend pero ignorado.
2. `bundleSignatureEd25519` presente en estructuras pero no verificado.
3. Receipt firmado por el Relayer pero no validado por el cliente.
4. Cambio de claves de firma sin keyset rotable con `kid`.

## Modelo de claves

| Keyset | Sirve para | Rotación |
|---|---|---|
| `ca-signing` | snapshot, recibo de registro | Anual o por elección |
| `tally-signing` (por trustee) | descifrado parcial + Chaum-Pedersen (P10) | Por elección |
| `relayer-signing` | recibos de inclusión on-chain | 90 días |
| `bundle-signing` (ISEGO) | bundle final consolidado de la elección | Anual |
| `audit-signing` | sello de archivos del audit log (P06) | Anual |

Cada keyset es un objeto `{ active: kid, keys: { kid: { algo, publicKey, privateKey? } } }`
gestionado según P05/P03. Las claves públicas se publican en un endpoint
`/.well-known/keys/<keyset>.json` firmado a su vez por la clave anterior (cadena
de confianza).

## Flujo de firmas

```
[CA] snapshot ─sig(ca-signing)──▶ ElectionAnchor.freezeCensus
                                  │
[Trustee_i] partial + CP ─sig(tally-signing_i)──▶ TallyAnchor.submitPartial
                                  │
[Backend] vote envelope ─────────▶ BallotBox (proof Groth16)
                                  │
[Relayer] receipt ─sig(relayer-signing)──▶ cliente
                                  │
[ISEGO] bundle final {snapshot, votes, partials, result, txs}
        ─sig(bundle-signing)──▶ publicación
```

## Verificaciones obligatorias

### Backend

- Al recibir snapshot firmado de la CA: verifica con `caKid` listado en
  `/.well-known/keys/ca-signing.json`. Rechazo si falla.
- Al recibir descifrados parciales: verifica firma de cada trustee con su
  `kid`.

### Frontend

- Al recibir `receipt` del Relayer: verifica firma con clave pública de
  `relayer-signing` cacheada y refrescada periódicamente.
- Al recomponer resultado para auditoría visual: verifica el bundle completo.

### Auditor / verificador externo

- `pti audit verify-bundle <bundle>`:
  1. Verifica firma `bundle-signing`.
  2. Verifica firma `ca-signing` del snapshot embebido.
  3. Verifica todas las Chaum-Pedersen y firmas de trustees.
  4. Verifica que `merkleRoot`, `tally_pk`, `aggregateCipher`, `result` están
     anclados on-chain con `tx_hash` consistentes.
  5. Recomputa `result` desde los parciales y los anclajes.
- Salida: `OK` con detalle, o lista enumerada de discrepancias.

## Estructura del bundle

```jsonc
{
  "version": 1,
  "protocolElectionId": "0x...",
  "portalElectionId": "uuid",
  "createdAt": "2026-...Z",
  "snapshot": { /* payload P11 */ "signature": {"kid":"ca-...","sig":"..."} },
  "tallyKey": { "x":"0x..","y":"0x..", "signature": {"kid":"bundle-...","sig":"..."} },
  "trustees": [
    { "index": 1, "publicKey": "...", "kid": "..." }
  ],
  "partials": [
    { "trusteeIndex": 1, "partial": "...", "proof": {...}, "signature": {...} }
  ],
  "result": { "totals": [...], "lagrangeIndices": [...] },
  "anchors": {
    "censusFrozenTx": "0x...",
    "tallyKeyTx": "0x...",
    "tallyFinalizedTx": "0x..."
  },
  "verifierContract": "0x...",
  "bundleSignature": { "kid": "bundle-...", "alg": "Ed25519", "sig": "..." }
}
```

Bundle inmutable tras firma; cualquier corrección se publica como nuevo bundle
con `version` siguiente y referencia al anterior.

## Distribución

- Sink primario: `https://app.<root>/elections/<id>/bundle.json`.
- Sink secundario: incluido en backups (P07) y replicado off-site.
- Hash del bundle final anclado on-chain (`bytes32`) en `ElectionAnchor.finalizeBundle`.

## Cadena de confianza de las claves públicas

- `/.well-known/keys/<keyset>.json` lista `{ kid, publicKey, validFrom, validUntil, supersedes }`.
- Cada archivo `keyset.json` está firmado por la clave anterior; el primer
  conjunto es firmado por una clave raíz fría custodiada según P07.
- Auditor verifica la cadena hacia atrás hasta la raíz publicada en el repo y
  en un canal independiente (e.g. página institucional).

## Estado final esperado

- Cero firmas ignoradas en el código (test que escanea handlers que reciben
  `signature` y exige verificación).
- `pti audit verify-bundle` operativo y testeado contra un bundle de referencia.
- `/.well-known/keys/*.json` publicados, firmados y rotables.
- Documento `docs/artifact-chain.md` describiendo el flujo y los formatos.
- Test E2E: alterar un byte del bundle invalida la firma; alterar un partial
  invalida la verificación; sustituir `tally_pk` invalida el verifier.

## Riesgos

- **Pérdida de la clave raíz**: custodia offline + procedimiento de
  reconstitución documentado (P07). Compromiso = rotación masiva y comunicación.
- **Cliente desactualizado verifica con clave vieja**: `validFrom/validUntil`
  permiten ventanas de aceptación; logs de fallo de verificación se monitorizan.
- **Confusión de dominios EIP-712**: dominios disjuntos por tipo de firma; tests
  cruzados confirman rechazo entre dominios.

## Fuera de alcance

- Distribución de imágenes firmadas y SBOM: `P15-RELEASE-SUPPLY-CHAIN`.
- Detalle del DKG y MPC: `P09-ZK-CIRCUIT-MPC`.
- Pruebas Chaum-Pedersen específicas: `P10-TALLY-CRYPTO`.
