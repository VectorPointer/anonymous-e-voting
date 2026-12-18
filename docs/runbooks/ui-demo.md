# UI Demo Runbook

| Campo | Valor |
|---|---|
| Audiencia | demo / desarrollo |
| Severidad | rutina |
| Tiempo estimado | 15-35m |
| Propietario | equipo PTI |
| Última prueba | 2026-05-13 |

Runbook para enseñar el flujo desde la UI usando el navegador para el registro y
el voto, y la terminal para arrancar servicios, nodos, ceremonias y cambios de
estado que todavía son operativos.

No ejecutes `demo localhost run --scenario happy-path` para esta demo UI: ese
flujo es no interactivo y vota por CLI. Usa los pasos manuales de este documento.

## Prerrequisitos

- Node.js con la versión de `.nvmrc`.
- Docker Engine arrancado.
- Dependencias instaladas con `npm run setup`.
- Puertos locales libres: `3000`, `4000`, `4001`, `5001`, `5173`, `8545`, `30301`-`30306`, `8080`, `8090`.
- Escenario local `config/scenarios/localhost/happy-path.json`.

Valida la máquina antes de empezar:

```bash
npm run pti -- demo localhost doctor --scenario happy-path
```

## 1. Preparar El Run

```bash
export RUN_ID="ui-demo-$(date +%Y%m%d%H%M%S)"

npm run pti -- demo localhost prepare \
  --scenario happy-path \
  --run-id "$RUN_ID"
```

## 2. Arrancar Servicios Y Crear La Elección

```bash
npm run pti -- demo localhost start-services  --run-id "$RUN_ID"
npm run pti -- demo localhost create-election --run-id "$RUN_ID"
npm run pti -- demo localhost dkg             --run-id "$RUN_ID"

export ELECTION_ID="$(tr -d '\n' < .dev-election)"
```

Qué queda preparado:

- Backend, CA, Frontend y Relayer en local.
- Elección creada y abierta en `REGISTRATION`.
- Censo cargado desde `CA/test/demo-census.csv`.
- Ceremonia DKG completada e importada en Backend.

Credenciales de votante para la demo:

| Usuario | Código |
|---|---|
| `alice` | `code-alice-123456` |
| `bob` | `code-bob-123456` |

## 3. Registrar Al Votante En UI

Abre en el navegador:

```text
http://localhost:5173/e/$ELECTION_ID
```

En la UI:

1. Entra como `alice` con código `code-alice-123456`.
2. Define un PIN local para cifrar la identidad. Para demo puedes usar `123456`.
3. Completa el registro hasta que la UI confirme que el commitment está enviado.

El secreto del votante queda cifrado en IndexedDB del navegador. No lo genera la
terminal.

## 4. Congelar Censo, Desplegar Chain Y Abrir Votación

Vuelve a la terminal:

```bash
npm run pti -- demo localhost freeze-census --run-id "$RUN_ID"
npm run pti -- demo localhost deploy-chain  --run-id "$RUN_ID"
npm run pti -- demo localhost open-voting   --run-id "$RUN_ID"
```

Qué hacen estos pasos:

- `freeze-census`: publica snapshot y Merkle root.
- `deploy-chain`: arranca los nodos Besu locales y despliega el contrato de voto.
- `open-voting`: cambia la elección a `VOTING`.

En localhost, `deploy-chain` levanta los nodos simulados de ISEGO, empresa y
CLI para cada operador y no sustituyas esos pasos por comandos ad hoc.

## 5. Votar En UI

Recarga o vuelve a abrir:

```text
http://localhost:5173/e/$ELECTION_ID
```

En la UI:

1. Prepara o reconstruye el Merkle path cuando la pantalla lo pida.
2. Entra en la pantalla de voto.
3. Selecciona una opción, por ejemplo `A`.
4. Introduce el PIN usado durante el registro.
5. Envía el voto y conserva el recibo que muestra la UI.

No ejecutes `cast-vote` si quieres demostrar el voto desde navegador.

## 6. Cerrar, Tally Y Archivo

Después del voto, vuelve a terminal:

```bash
npm run pti -- demo localhost close-election --run-id "$RUN_ID"
npm run pti -- demo localhost tally          --run-id "$RUN_ID"
npm run pti -- demo localhost archive        --run-id "$RUN_ID"
```

Qué hacen estos pasos:

- `close-election`: cierra la votación en Backend y pausa escrituras en chain.
- `tally`: abre la ceremonia de tally y recoge decryptions de trustees.
- `archive`: finaliza la chain, para nodos Besu y guarda el paquete de auditoría.

Consulta el resultado del run:

```bash
npm run pti -- demo localhost status --run-id "$RUN_ID"
```

Artefactos y logs quedan en:

```text
.local/demo/$RUN_ID/run-manifest.json
.local/demo/$RUN_ID/logs/<step>.log
.local/demo/$RUN_ID/artifacts/
```

## Limpieza

Cuando termines:

```bash
npm run pti -- demo localhost clean --run-id "$RUN_ID" --yes
```

La limpieza elimina el estado de este run y para servicios asociados. No borra
otros runs.
