# Frontend - Pendiente

## Estado actual

- `s` generado localmente con CSPRNG; `commitment` calculado localmente.
- Snapshot descargado y árbol Merkle reconstruido localmente; `MerklePath`
  calculado sin depender de la CA.
- Cifrado del voto local con `tally_pk`; ZK proof generada localmente vía
  WASM crypto-core.
- `s` cifrado en IndexedDB con PBKDF2 + AES-GCM.
- Botón de freeze-census operativo (admin).

## Pendiente

### 1. Verificación criptográfica de firmas
Hoy `Frontend/src/clients/parsers.ts` parsea `signature`,
`bundleSignatureEd25519` y `snapshotSignature` pero no las verifica. El
cliente debe rechazar bundle, recibo o snapshot con firma inválida o `kid`
no listado en `/.well-known/keys/*.json`. Cubierto por
`P12-SIGNED-ARTIFACT-CHAIN`.

### 2. Verificación post-voto contra cadena
`VerifyPage` debe consumir la projection `ChainLogService` (Backend pendiente
2) o la cadena directamente para confirmar que el `nullifier` aparece
on-chain. Cubierto por `P05-AUTH-IDENTITY-HARDENING` (eliminación de
`link-vote`) + `P13-RELAYER-RUNTIME`.

### 3. Página de auditor completa
Permitir descargar bundle, recomputar `merkleRoot`, verificar pruebas ZK
individuales y validar agregación homomórfica. Cubierto por
`P12-SIGNED-ARTIFACT-CHAIN` (bundle autosuficiente) y `P16-OPS-RUNBOOKS`
(`auditor/verify-bundle.md`).

### 4. Exportación / re-verificación del recibo de registro
UI para exportar el recibo firmado como JSON/QR y re-verificar firma con
clave pública del CA resuelta por `kid`. Cubierto por `P12`.

### 5. Web Worker para ZK proofs
Generación de pruebas bloquea el main thread. Mover a Web Worker.
Optimización local del Frontend; sin plan dedicado.

### 6. Soporte multi-dispositivo y recuperación de `s`
Mecanismo seguro para mover `s` entre dispositivos y flujo de recuperación
si se pierde el PIN. Decisiones de UX y privacidad con implicación legal;
encaje en `P08-COMPLIANCE-DATA-LIFECYCLE` (qué se guarda en cada lado) y
en el plan visual del cliente.

### 7. Capabilities cliente
Frontend lee `GET /api/me/capabilities` y muestra/oculta UI; servidor sigue
siendo la autoridad. Cubierto por `P19-EDITIONS-CAPABILITIES`.
