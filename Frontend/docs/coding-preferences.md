# Frontend Coding Preferences

Módulo propietario: **Pau Bru** (WP 7.3).

Este documento contiene reglas del módulo, no configuración de una herramienta concreta.

## Scope estricto de este módulo

El Frontend implementa **solo** lo que el usuario ve e interactúa:
- Páginas, componentes, formularios, navegación
- Lógica de presentación y orquestación de llamadas a servicios externos
- Gestión de estado de sesión en el navegador
- Almacenamiento local del secreto del votante (protegido)

**El Frontend NO implementa:**
- Lógica de negocio de otros módulos (CA, Relayer, Blockchain, Trustees)
- Endpoints de API — esos pertenecen a CA, Relayer o Portal Backend
- Lógica de construcción del árbol Merkle — eso es responsabilidad de la CA
- Generación de pruebas ZK desde cero — se usan los artefactos compilados por Circuit-ZK (WP 7.2); el Frontend solo llama a `snarkjs.groth16.fullProve` con los artefactos ya compilados
- Descifrado threshold / tally — eso es Trustees (WP 7.6)

> NOTA: Si encuentras lógica que "parece" de frontend pero toca dominio de otro módulo, para y coordina con el propietario de ese módulo.

---

## Stack

- **Language**: TypeScript (`strict: true`, sin `any`)
- **Framework**: React (componentes funcionales, sin clases)
- **Estilos**: Tailwind CSS (utility-first; ver Plan 11 para guía de estética)
- **Estado global**: Zustand (ligero, sin boilerplate excesivo)
- **Estado servidor/async**: TanStack Query
- **Build**: Vite
- **Testing**: Sin tests por ahora (MVP primero)

---

## Reglas de arquitectura (no negociables)

```
src/
  components/     # UI pura: sin lógica de dominio, sin BigInt, sin fetch
  pages/          # Thin wrappers de ruta: orquestan hooks, renderizan layout
  use-cases/      # Lógica de dominio frontend (una función por caso de uso)
  protocol/       # Wrappers sobre snarkjs y circomlibjs — NO lógica de negocio propia
  clients/        # Clientes HTTP tipados: única vía de comunicación con servicios externos
  workers/        # Web Workers para operaciones pesadas (pruebas ZK)
  store/          # Stores Zustand
  hooks/          # Hooks React: puente entre use-cases/stores y componentes
  types/          # Solo tipos e interfaces — NUNCA lógica
  lib/            # Utilidades puras (result.ts, storage.ts, etc.)
```

### Regla de capas
- Componentes → solo hooks
- Hooks → use-cases, stores, clientes
- Use-cases → clientes, protocol, lib
- Protocol → solo wrappers de librerías externas (snarkjs, circomlibjs)
- **Nunca saltar capas**: un componente nunca llama a un cliente directamente

---

## Autenticación (diseño para extensibilidad)

- La autenticación se abstrae detrás de un `AuthProvider` y un hook `useAuth`.
- La implementación inicial es **Google OAuth**, pero el sistema debe poder cambiar a otro proveedor (GitHub OAuth, email+magic link, SAML, etc.) tocando solo `src/lib/auth/` sin modificar páginas ni use-cases.
- Los componentes y use-cases solo saben que "hay una sesión" con `{ userId, email, role, token }` — no saben si viene de Google, GitHub u otro.

---

## Routing y navegación por rol

- El usuario **nunca necesita conocer ni escribir una URL** para llegar a su destino.
- Al autenticarse, el sistema lee su rol y redirige automáticamente:
  - `voter` → a la elección correspondiente (si tiene una asignada) o a una pantalla de "sin elecciones activas"
  - `admin` → `/admin` (dashboard de elecciones gestionadas)
  - `auditor` → `/auditor` (dashboard de auditorías asignadas)
- Las URLs como `/admin/e/new` existen para deep-linking pero no son el punto de entrada.
- Un usuario con rol `voter` que visita `/admin` ve "Acceso denegado", no una página rota.

---

## Secreto `s` del votante — reglas de seguridad críticas

1. El secreto `s` **nunca es visible** para el usuario en ningún momento (ni en pantalla, ni en logs, ni en DevTools).
2. El usuario **no puede exportar ni copiar** su secreto — el diseño intencional previene que pueda venderlo o cederlo a otro.
3. `s` se genera aleatoriamente en el navegador y se almacena cifrado inmediatamente. El valor en claro solo existe en memoria durante la operación de voto y se descarta después.
4. El desbloqueo se hace con **PIN** (mínimo MVP) o **biometría** (WebAuthn — mejora deseable post-MVP). El usuario elige al registrarse.
5. El secreto almacenado en el navegador está cifrado con AES-GCM con clave derivada del PIN/biometría. Sin el factor de desbloqueo, el blob es opaco.
6. Si el usuario pierde su factor de desbloqueo → pierde acceso a votar. Sin recuperación. Esta es una decisión de diseño consciente de seguridad.

> NOTA: La protección anti-delegación (que el votante no pueda ceder su capacidad de voto a otro) es un requisito de seguridad, no solo de UX. El diseño del sistema de secreto debe resistir este ataque.

---

## Tipos compartidos con otros módulos

- Los tipos en `src/types/` que representan contratos de red (VotePacket, MerklePathBundle, ElectionBundle, etc.) **deben acordarse** con los propietarios de CA (Luis), Relayer (Luis) y Circuit-ZK (Victor) antes de implementarse.
- Marcar con `// PENDIENTE: acordar con módulo X` cualquier tipo no confirmado.
- No implementar lógica que dependa de tipos no confirmados.

---

## ZK / snarkjs

- El Frontend **no diseña ni compila circuitos**. Eso es responsabilidad de Circuit-ZK (WP 7.2 — Victor).
- El Frontend usa los artefactos compilados (`.wasm`, `.zkey`, `.vk`) que se publican en IPFS.
- La integración con snarkjs se hace exclusivamente en el Web Worker (`prover.worker.ts`).
- Los componentes y use-cases no importan snarkjs directamente.
- Antes de usar los artefactos, verificar su hash SHA-256 contra el valor en el `ElectionBundle`.

---

## Estilo de código

### Estructura de un archivo
1. Imports
2. Tipos / interfaces locales
3. Constantes
4. Cuerpo del componente o función:
   - Declarar variables al inicio del cuerpo
   - No inicializar si no es necesario aún

### Bloques
```ts
// CORRECTO
if (condition)
{
  doSomething()
}

// INCORRECTO
if (condition) {
  doSomething()
}
```

### Comentarios
En ingles.
```ts
// === BASE CASE
// === GENERAL CASE

// 1.1 descripción conceptual del bloque
// 1.2 otra acción

// NOTA: razón de una decisión de diseño no obvia
```

### Naming
- **PascalCase**: componentes React, tipos, interfaces, enums
- **camelCase**: variables, funciones, hooks, use-cases
- **SCREAMING_SNAKE_CASE**: constantes de compilación (`DMAX = 20`)
- **kebab-case**: archivos no-componente (`election-cache.ts`)
- **PascalCase**: archivos de componente (`VotePage.tsx`)
