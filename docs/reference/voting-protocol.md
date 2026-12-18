# Especificacion Canonica del Protocolo de Voto

## 0. Estatus de este documento

Este documento define como **debe** funcionar el sistema de voto del proyecto.

Regla de gobierno del repositorio:

- Si el codigo actual contradice este documento, gana este documento.
- Si otros README, apuntes o pruebas contradicen este documento, ganan este documento.
- Los modulos pueden estar temporalmente incompletos, pero no pueden inventar otro protocolo paralelo.
- La prioridad ahora no es describir lo que hoy existe a medias, sino fijar una unica arquitectura correcta y auditable.

Este texto mezcla intuicion y detalle tecnico, pero cuando usa `MUST`, `MUST NOT`, `SHOULD` y `MAY`, la lectura es normativa.

---

## 1. Objetivo del sistema

El sistema debe ofrecer, al mismo tiempo:

1. **Elegibilidad**: solo vota quien esta en el censo congelado.
2. **Unicidad**: una persona no puede emitir dos votos validos para la misma eleccion.
3. **Secreto del voto**: ninguna parte que no controle un quorum de descifrado `t` puede conocer el contenido del voto individual.
4. **Anonimato criptografico**: no debe poder vincularse de forma criptografica la identidad real del votante con su voto publicado.
5. **Auditabilidad**: un tercero debe poder recomputar el censo congelado, verificar las pruebas, verificar la agregacion y verificar el resultado final.

---

## 2. Amenazas reales y limites honestos

### 2.1 Lo que el sistema si debe resistir

- Un votante que intenta votar dos veces.
- Un votante que intenta inyectar un voto mal formado para corromper el recuento.
- Un relayer curioso que ve trafico pero no debe ver el voto en claro.
- Un auditor que quiere recomputar el resultado sin confiar en el backend.
- Una CA que no debe poder reconstruir el voto a partir del commitment.

### 2.2 Lo que el sistema no resuelve por si solo

- Coaccion fuerte o compra de voto.
- Anonimato de red perfecto.
- Malware en el dispositivo del votante.
- Una CA y un relayer que coluden con logs de red extremadamente detallados.
- Un conjunto malicioso de trustees que alcance el umbral `t` y decida descifrar ciphertexts individuales fuera del flujo previsto.

Conclusión: el sistema debe ofrecer **anonimato criptografico del voto**, no prometer anonimato absoluto de transporte.

### 2.3 Hipotesis de confianza minima

El sistema asume explicitamente:

- que la CA no conoce `s`
- que menos de `t` trustees maliciosos no pueden descifrar votos
- que el cliente del votante no esta comprometido

Si `t` o mas trustees coluden, pueden descifrar ciphertexts publicos tambien fuera del contrato. El protocolo reduce confianza respecto a una clave unica centralizada, pero no elimina esa suposicion.

---

## 3. Decisiones canonicas

## 3.1 Secreto del votante, commitment y nullifier

### Decision canonica

Cada votante genera localmente, por eleccion, un secreto aleatorio `s`.

- `s` MUST generarse en el navegador o cliente local con CSPRNG.
- `s` MUST NOT derivarse de nombre, email, password, codigo del censo ni datos personales.
- `s` MUST ser especifico de una eleccion.

Se derivan dos valores distintos con separacion de dominio:

- `commitment = Hash("commitment" || specVersion || electionId || s)`
- `nullifier = Hash("nullifier" || specVersion || electionId || s)`

Propiedades requeridas:

- mismo `s` + misma eleccion -> mismo `nullifier`
- mismo `s` + distinta eleccion -> distinto `nullifier`
- conociendo `commitment` NO debe poder derivarse `nullifier`
- conociendo `nullifier` NO debe poder derivarse `commitment`

### Intuicion

- El `commitment` es la ficha anonima con la que entras al censo.
- El `nullifier` es la ficha anonima que quemas al votar para impedir el doble voto.
- Ambas salen del mismo secreto, pero son fichas distintas.

### Detalle riguroso

- `Hash` MUST ser una unica funcion canonica para todos los modulos.
- `specVersion` MUST formar parte del dominio para impedir colisiones semanticas entre versiones futuras.
- `electionId` MUST serializarse de forma canonica y estable.
- `s` MUST serializarse de forma canonica y estable.
- `commitment` y `nullifier` MUST usar dominios distintos y no intercambiables.

En el resto del documento, `HashCommit(electionId, s)` y `HashNullifier(electionId, s)` son abreviaturas de esas dos derivaciones canonicas.

### Decision adicional importante

El sistema **NO** debe usar una identidad publica estable compartida entre elecciones si el objetivo es maximizar unlinkability entre elecciones.

Por tanto, la fuente de verdad del protocolo es:

- secreto local por eleccion
- commitment por eleccion
- nullifier por eleccion

No una identidad reutilizable global.

---

## 3.2 La hoja del Merkle tree es el commitment

La hoja del arbol de censo es exactamente el `commitment` de esa eleccion.

- `leaf = commitment`

No hace falta introducir una segunda capa conceptual distinta entre `leaf` y `commitment` salvo que una futura optimizacion lo justifique de forma fuerte y unica para todos los modulos.

Esto simplifica el protocolo y elimina ambiguedades.

---

## 3.3 El MerklePath no es secreto

Esta es una aclaracion clave.

Un `MerklePath` **NO** es un secreto. Un `leafIndex` **NO** es un secreto. Lo secreto es `s`.

Saber que existe un camino desde una hoja anonima hasta una raiz publica no revela:

- quien es la persona real
- que voto emitira
- que voto emitio

Lo que si puede revelar, si se gestiona mal, es metadato operativo: por ejemplo, que cierto usuario pidio su path en cierto momento. Eso es un problema de privacidad operacional, no una rotura criptografica del anonimato del voto.

Por eso, en la arquitectura canonica, el votante **no pide a la CA un path personalizado**. Esa via se elimina como flujo normal.

---

## 3.4 El camino correcto: snapshot publico y path local

### Decision canonica

La forma canonica de obtener el `MerklePath` NO debe depender de que la CA recuerde y entregue un path personalizado a cada votante.

La forma canonica debe ser esta:

1. Al cerrar el registro, la CA publica un `snapshot` del censo congelado que contiene **solo commitments anonimos**, nunca identidades reales.
2. No hace falta publicar todos los nodos internos del Merkle tree; basta con publicar la lista canonica de hojas. El arbol completo se reconstruye localmente de forma determinista.
3. El orden de las hojas MUST ser determinista y publico.
4. Recomendacion canonica: orden lexicografico ascendente de los commitments serializados.
5. A partir de ese snapshot, cualquier cliente puede recomputar localmente:
   - `snapshotHash`
   - `merkleRoot`
   - `MerklePath`

El cliente busca localmente su propio `commitment` dentro del snapshot, reconstruye el arbol y obtiene sus siblings y direction bits sin revelar a nadie que hoja le interesa.

`leafIndex` no es parte necesaria del protocolo. Como mucho MAY existir como dato derivado local para depuracion o cache, pero NO forma parte del voto ni del estado on-chain.

Reglas adicionales:

- el snapshot MUST NOT contener duplicates
- la CA MUST rechazar el registro de un `commitment` ya existente en la misma eleccion
- el snapshot MUST publicarse en una codificacion canonica, no ambigua

### Consecuencia de seguridad

La CA no necesita mantener una base de datos privada de tipo:

- usuario -> index
- usuario -> path

Como fuente de verdad del protocolo, eso debe desaparecer.

El protocolo canonico elimina la API personalizada `getMerklePath(commitment)` como parte normal del flujo. Si alguna implementacion de desarrollo la conserva para depurar, debe quedar fuera del camino principal y no debe usarse para argumentar anonimato.

`commitment` NO viaja en el voto final. Se usa solo dentro del witness local para reconstruir la inclusion en el arbol.

### Intuicion

La mejor forma de no filtrar a quien le toca que path es no repartir paths personalizados como si fueran secretos. Se publica la lista anonima congelada y cada votante calcula su prueba de inclusion localmente.

---

## 3.5 Que publica exactamente el freeze del censo

El freeze del censo MUST producir estos artefactos off-chain:

1. `snapshot`: lista canonica y ordenada de commitments anonimos.
2. `snapshotHash`: hash del snapshot serializado de forma canonica.
3. `merkleRoot`: raiz calculada sobre ese snapshot.
4. `snapshotSignature` o firma equivalente del emisor operativo.
5. Una referencia que permita anclar on-chain, en el paso posterior, al menos:
   - `merkleRoot`
   - `snapshotHash`

Reglas:

- La votacion MUST NOT abrirse sin `merkleRoot` y `snapshotHash` congelados y verificados on-chain.
- El snapshot MUST contener commitments y nunca identidades reales del censo.
- El formato del snapshot MUST ser canonico y estable.
- `electionId`, `tallyPublicKey` y los artefactos ZK MUST quedar fijados antes de que un votante genere material definitivo para votar.

Distincion de estados obligatoria:

- `snapshot frozen`: existe snapshot anonimo publicado, `snapshotHash` y `merkleRoot` calculados.
- `snapshot anchored`: existe una transaccion/contrato on-chain que fija exactamente ese `snapshotHash` y ese `merkleRoot`.
- `voting ready`: el contrato anclado, el RPC y el relayer estan listos para aceptar votos.

Un sistema profesional MUST tratar esos estados como distintos. No basta con tener `merkleRoot` en base de datos para afirmar que el censo esta anclado.

---

## 3.6 Recibo de registro para detectar censura

Cuando la CA acepta un `commitment`, debe devolver un recibo firmado.

Ejemplo minimo:

```json
{
  "electionId": "...",
  "commitment": "0x...",
  "acceptedAt": "2026-03-28T12:00:00.000Z",
  "signature": "0x..."
}
```

Esto sirve para una propiedad importante:

- si la CA acepto el commitment pero luego no aparece en el snapshot congelado, el votante puede demostrar censura o inconsistencia.

Sin este recibo, la exclusión del censo es mucho mas dificil de disputar.

Punto de rigor importante:

- `snapshotHash` prueba integridad del snapshot publicado
- pero NO prueba por si solo que la CA no excluyo registros legitimos antes del freeze

La completitud del registro solo puede auditarse de forma fuerte si existen recibos firmados, un log auditable o una supervision externa del proceso de registro.

Practica profesional recomendada:

- el recibo de registro SHOULD poder exportarse y reimportarse
- el recibo SHOULD poder guardarse fuera del navegador como JSON firmado o QR firmado
- el recibo MUST NOT incluir `s`, `nullifier`, `MerklePath` ni la opcion votada
- el recibo solo prueba registro aceptado, no prueba contenido del voto ni siquiera que el voto llego a emitirse

Ser sinceros aqui importa: un recibo de registro puede permitir a una persona demostrar que estaba habilitada para votar, pero no a quien voto.

---

## 3.7 Por que el voto debe ir cifrado aunque exista HTTPS

### Decision canonica

El voto MUST cifrarse en el cliente con la clave publica de la eleccion antes de salir del dispositivo.

HTTPS es obligatorio, pero **no sustituye** al cifrado del voto.

### Motivo tecnico

HTTPS protege solo el canal en transito entre dos puntos. No protege frente a:

- relayer
- proxies y logs intermedios
- memoria del backend
- blockchain
- validadores
- almacenamiento historico
- auditorias futuras

Si el voto sale del navegador en claro y luego se envia a blockchain, el voto queda expuesto para siempre a cualquiera con acceso a esa cadena o a sus logs.

Aunque no exista una relacion persona-voto perfecta en la blockchain, cifrar sigue siendo obligatorio porque en sistemas reales siempre existen metadatos laterales: IP, timestamps, relayer, dispositivo, geografia, tamano de mesa electoral, patron temporal o disclosure voluntario. Si el voto estuviera en claro, cualquiera de esos metadatos bastaria para destruir la privacidad de muchos casos practicos.

Ademas, aunque las opciones posibles sean pocas, un ciphertext bien formado sigue ocultando si el mensaje era `0` o `1` mientras no se disponga de la clave de descifrado o de un quorum `t` de trustees.

### Intuicion

- HTTPS es el sobre cerrado del trayecto.
- El cifrado del voto es la caja fuerte del contenido.

Necesitas ambas cosas.

### Limite real de confidencialidad

El cifrado del voto protege frente a observadores de red, relayer, CA, validadores y publico general.

No protege frente a un quorum malicioso de trustees que decida descifrar ciphertexts individuales. Esa es una limitacion estructural de cualquier esquema de threshold decryption donde los ciphertexts individuales son publicos.

---

## 3.8 Por que la validez del voto debe probarse en ZK

### Decision canonica

La prueba ZK MUST demostrar no solo pertenencia al censo y nullifier correcto, sino tambien que el voto cifrado es valido.

En una eleccion one-hot, eso significa demostrar:

- cada componente cifra un bit valido `0/1`
- la suma total de opciones marcadas es exactamente la permitida
- los ciphertexts publicados corresponden realmente a esos valores y a esa clave publica de eleccion

### Motivo tecnico

Si no se demuestra esto, un atacante puede enviar ciphertexts que representen:

- dos votos a la vez
- valores fuera de rango
- codificaciones maliciosas
- puntos invalidos o fuera de subgrupo
- basura criptografica que corrompa el agregado

El contrato y/o el circuito MUST garantizar tambien que las codificaciones de puntos y ciphertexts estan en la curva correcta y en el subgrupo correcto cuando el esquema lo requiera.

Y aqui aparece la razon mas importante:

**no puedes confiar en "ya detectaremos votos malos al final"**.

Porque el diseño correcto del sistema NO descifra votos individuales. Solo descifra el agregado final.

Si permites que entren ciphertexts invalidos:

- el agregado puede quedar contaminado
- luego no sabes que contribucion individual restar sin romper secreto del voto
- o te ves obligado a abrir votos individuales, destruyendo la privacidad

### Intuicion

La ZK de validez no esta para decorar. Esta para impedir que un voto cifrado invalido envenene un recuento homomorfico que precisamente no queremos abrir voto a voto.

No es solo por eficiencia. Ir voto a voto es peor principalmente por privacidad:

- cada ciphertext individual pasa a tener un plaintext individual asociado
- eso reabre la puerta a correlacionar con relayer, IP, hora, orden de llegada o tamano de un colegio pequeno
- facilita coercion y venta de voto si el propio votante puede demostrar cual era su ciphertext

La arquitectura homomorfica correcta quiere que el unico plaintext revelado sea el agregado final, no cada papeleta digital.

---

## 3.9 El paquete de voto canonico

El protocolo debe tener un unico paquete de voto canonico, semantico y estable.

Forma canonica exacta a nivel logico:

```json
{
  "specVersion": "2",
  "electionId": "0x...",
  "merkleRoot": "0x...",
  "nullifier": "0x...",
  "ciphertexts": [
    {
      "R": { "x": "0x...", "y": "0x..." },
      "C": { "x": "0x...", "y": "0x..." }
    }
  ],
  "zkProof": "0x..."
}
```

Reglas canonicas:

- `ciphertexts.length` MUST ser exactamente `candidateCount`
- el orden de `ciphertexts` MUST coincidir con el orden canonico de opciones de la eleccion
- cada coordenada MUST serializarse en formato de campo canonico fijado por la especificacion criptografica
- `zkProof` MUST probar la validez del paquete completo respecto a `electionId`, `merkleRoot`, `nullifier` y `ciphertexts`

No forman parte del `VotePacket`:

- `commitment`
- `leafIndex`
- `MerklePath`
- `s`
- plaintext ballot
- randomness de cifrado

Si el contrato necesita `publicInputs` serializados, eso es detalle de encoding. No crea un segundo protocolo.

### Sobre `signal`

En esta arquitectura, un campo `signal` separado **no es necesario** si los ciphertexts, `merkleRoot`, `nullifier` y `electionId` ya forman parte de los `public inputs` de la prueba.

En ese caso, la prueba ya queda ligada al ballot concreto.

Por tanto, la decision canonica es:

- `signal` se elimina como concepto obligatorio del MVP
- solo se reintroducira si realmente existe un caso de uso criptografico que no quede cubierto por los `public inputs`

Regla de higiene arquitectonica:

- no duplicar el binding criptografico con un campo redundante si el verificador ya queda unido al mismo ballot por diseno

Corolario operativo: cualquier modulo heredado que aun use `signal` como parte esencial del flujo debe considerarse deuda de convergencia y no fuente de verdad.

---

## 3.10 Reglas del contrato on-chain

El contrato canonico de eleccion MUST verificar, antes de aceptar un voto:

1. la eleccion esta abierta
2. `merkleRoot` coincide con el congelado
3. `electionId` coincide con la eleccion
4. `nullifier` no se ha usado antes
5. la prueba ZK es valida
6. los puntos/ciphertexts cumplen las validaciones de curva y subgrupo que apliquen

La verificacion off-chain del relayer MAY existir para ahorrar gas o filtrar spam, pero nunca sustituye la verificacion on-chain.

Solo entonces puede:

- marcar `nullifier` como usado
- acumular los ciphertexts homomorficamente
- emitir un evento de voto aceptado

El contrato MUST NOT almacenar el voto en claro.

---

## 3.11 Tally canonico

El tally correcto es:

1. agregacion homomorfica publica de todos los ciphertexts validos
2. descifrado umbral del agregado final
3. publicacion del resultado y de las pruebas necesarias para auditarlo

Los trustees MUST publicar `decrypt-shares` del agregado, no de votos individuales.

Cada share SHOULD ir acompanado de una prueba de correccion verificable por terceros.

Si no hay prueba de correccion del share, el sistema queda expuesto a trustees que intenten sabotear o sesgar el descifrado final.

Importante: descifrar voto a voto no solo aumenta coste; cambia el modelo de privacidad. Aunque on-chain no aparezca el nombre del votante, cada plaintext individual quedaria asociado a un ciphertext, y ese ciphertext si puede correlacionarse con metadatos de transporte o con prueba voluntaria del propio votante.

---

## 4. Workflow canonico extremo a extremo

## 4.1 Setup de eleccion

Se publica un `ElectionBundle` canonico con:

- `specVersion`
- `electionId`
- parametros temporales de la eleccion
- numero de opciones
- regla de voto valida (`votesPerVoter`)
- profundidad Merkle soportada o limite de censo soportado por la configuracion
- clave publica de tally
- hashes/versiones de artefactos ZK
- direccion del contrato de eleccion
- hash del formato canonico del snapshot

En esta fase todavia no existe `merkleRoot` definitivo si el registro sigue abierto.

Decision canonica sobre tiempos:

- `tallyPublicKey` MUST existir antes de que empiece la fase de voto, porque el cliente necesita cifrar con ella
- los artefactos ZK SHOULD prepararse antes del freeze o, como mucho, entre el cierre de registro y la apertura de voto
- esos artefactos NO deben depender del numero exacto final de votantes, sino de una profundidad Merkle o capacidad maxima compatible con la eleccion

La raiz `merkleRoot` si depende del snapshot congelado. El circuito y el WASM no tienen por que recompilarse solo porque cambie la raiz; basta con que soporten la profundidad y politica de voto de esa eleccion.

## 4.2 Registro del votante

1. El votante autentica `user + code` ante la CA.
2. La CA emite un token corto de registro.
3. El cliente genera localmente `s`.
4. El cliente calcula `commitment = HashCommit(electionId, s)`.
5. El cliente envia `commitment` a la CA.
6. La CA lo registra y devuelve un recibo firmado.
7. El cliente guarda `s` cifrado localmente.

La CA nunca debe ver `s`.

## 4.3 Freeze del censo

1. Se cierra el registro.
2. La CA obtiene la lista de commitments aceptados.
3. Los ordena de forma determinista.
4. Construye el `snapshot`.
5. Calcula `snapshotHash`.
6. Construye el Merkle tree y calcula `merkleRoot`.
7. Firma el snapshot o publica una referencia autenticada al mismo.
8. Publica el snapshot anonimo.

El freeze no abre la votacion. Despues del freeze el sistema esta en estado `snapshot frozen`, no en estado `snapshot anchored`.

## 4.3.b Anclaje on-chain del censo congelado

Antes de abrir votacion:

1. Se despliega o configura el contrato canonico de eleccion.
2. El contrato MUST fijar `electionId`, `merkleRoot`, `snapshotHash`, `tallyPublicKey`, ventana temporal, numero de candidatos, umbral y autoridades.
3. El backend MUST leer el contrato desplegado y verificar que `merkleRoot`, `snapshotHash` y `electionId` coinciden con el censo congelado.
4. El backend MUST guardar la evidencia de anclaje: contrato, chainId, bloque, tx hash y fecha de verificacion.
5. El sistema solo puede considerar el censo como `snapshot anchored` si la verificacion anterior pasa.

Si el contrato contiene otro `merkleRoot`, otro `snapshotHash` u otro `electionId`, la eleccion MUST quedar bloqueada y la votacion MUST NOT abrirse.

## 4.4 Preparacion local para votar

1. El cliente descarga el snapshot publicado.
2. Verifica que su hash coincide con `snapshotHash` anclado on-chain.
3. Busca su `commitment` en el snapshot.
4. Reconstruye localmente el Merkle tree y calcula el `MerklePath` correspondiente a su `commitment`.
5. Verifica que la raiz reconstruida coincide con el `merkleRoot` anclado on-chain.

Este paso ya responde a la duda principal: no hace falta una CA que recuerde "a quien le toca que path" como fuente de verdad del protocolo.

La ZK no se usa para descubrir el path. El path se calcula localmente fuera del circuito. Luego, al generar la prueba, el cliente introduce como witness:

- `s`
- siblings del `MerklePath`
- direction bits del `MerklePath`

Y el circuito verifica que, partiendo de `commitment = HashCommit(electionId, s)` y aplicando ese path, se reconstruye exactamente el `merkleRoot` publico.

## 4.5 Emision del voto

1. El votante elige opcion.
2. El cliente construye el vector valido de voto.
3. El cliente cifra el voto bajo la clave publica de tally.
4. El cliente calcula `nullifier = HashNullifier(electionId, s)`.
5. El cliente genera la ZK que demuestra:
   - conocimiento de `s`
   - `commitment = HashCommit(electionId, s)`
   - inclusion de `commitment` en el `merkleRoot`
   - `nullifier = HashNullifier(electionId, s)`
   - ballot bien formado
   - ciphertexts correctos
6. El cliente envia el `VotePacket` al relayer.

El relayer ve un voto cifrado y una prueba. No debe ver la opcion en claro.

Distincion importante:

- En el historial publico de la transaccion se publica el `VotePacket` completo o su equivalente de calldata: `electionId`, `merkleRoot`, `nullifier`, `ciphertexts` y `zkProof`.
- En el almacenamiento persistente del contrato no hace falta guardar todo eso. Lo normal es guardar solo lo necesario para el estado: nullifiers usados, contador y ciphertext agregado por opcion.

No deben publicarse ni almacenarse como parte del voto:

- `s`
- `commitment`
- `MerklePath`
- `leafIndex`
- plaintext ballot
- randomness de cifrado

## 4.6 Verificacion y registro on-chain

El contrato:

- rechaza dobles votos por `nullifier`
- rechaza pruebas invalidas
- rechaza puntos invalidos
- acumula solo votos validos

## 4.7 Cierre y recuento

1. Se cierra la ventana de voto.
2. Los trustees publican partial decryptions del agregado.
3. Se verifican shares.
4. Se recupera el resultado agregado.
5. Se publican resultados y material de auditoria.

## 4.8 Auditoria externa

Un auditor debe poder verificar:

1. que el snapshot es canonico y coincide con `snapshotHash`
2. que el `merkleRoot` sale de ese snapshot
3. que cada voto aceptado tiene prueba valida
4. que no hay `nullifiers` repetidos
5. que la agregacion homomorfica esta bien hecha
6. que los decrypt-shares son correctos
7. que el resultado final coincide con el agregado descifrado

Y debe quedar explicitamente claro que un auditor externo, solo con el snapshot publico, NO puede demostrar que no hubo exclusiones antes del freeze. Para eso hacen falta recibos de registro o auditoria del proceso de registro.

---

## 5. Respuesta directa a tus dudas

## 5.1 "Si doy index o MerklePath, no rompo el anonimato?"

No, no por si mismo.

El `MerklePath` demuestra pertenencia a un conjunto de commitments anonimos. No demuestra identidad real ni revela el voto.

Ademas, aunque un tercero vea tu `MerklePath`, sin conocer `s` no puede construir un `nullifier` valido ni una prueba ZK valida en tu nombre.

Lo que si puede romper privacidad operacional es que la CA sepa:

- que usuario pidio el path
- cuando lo pidio
- desde que IP lo pidio

Pero eso no es necesario en el protocolo canonico. Por eso la solucion correcta es:

- publicar snapshot anonimo
- calcular el path en local

Entonces:

- el index deja de ser un secreto operativo
- el path deja de ser un secreto operativo
- y la CA deja de tener que recordar que path entregar a quien

## 5.2 "Entonces la CA no sabe nada del votante?"

La CA si sabe algunas cosas, y es importante ser honestos:

- sabe que cierto `user + code` fue valido
- sabe que ese usuario registro un `commitment`
- puede saber que ese usuario no llego a registrarse si nunca obtuvo recibo

Pero con el protocolo canonico no debe poder saber:

- que `nullifier` acabara apareciendo en cadena
- que ciphertext corresponde a ese votante
- que opcion voto

Es decir: la CA puede saber que te registraste, pero no debe poder enlazar criptograficamente tu registro con tu voto final.

## 5.3 "Por que debo verificar en ZK que el voto es valido?"

Porque si no lo haces, alguien puede cifrar basura o un voto ilegal y contaminar el agregado.

Y cuando llegue el final, ya sera demasiado tarde si solo descifras el agregado.

Sin ZK de validez tendrias dos opciones malas:

1. aceptar riesgo de corrupcion del tally
2. abrir votos individuales para depurarlos, rompiendo privacidad

La ZK evita ambas.

Abrir voto a voto rompe privacidad porque el plaintext deja de ser solo un total agregado y pasa a quedar asociado a un ciphertext individual. Aunque el nombre civil no aparezca on-chain, ese ciphertext individual puede correlacionarse con logs de relayer, horario, origen de red, lote de envio, tamano de un colegio pequeno o incluso prueba voluntaria del propio votante.

## 5.4 "Por que cifrar el voto si HTTPS ya cifra todo?"

Porque HTTPS solo cifra el camino, no el destino ni el almacenamiento.

Si mandas el voto en claro al relayer, el relayer ya sabe que has votado.

Si ese voto en claro llega a blockchain, entonces:

- el secreto del voto desaparece
- cualquier operador con acceso a la cadena puede leerlo
- el dano es permanente

Por eso el voto debe salir cifrado desde el cliente.

## 5.5 "Y si dejo el voto en claro en blockchain y luego ya no sumo los malos?"

Eso rompe el secreto del voto y degrada el sistema a una votacion publica con filtro de validez posterior.

Si ese fuera el modelo, ya no estarias construyendo un sistema de voto secreto homomorfico, sino un sistema de publicacion de papeletas digitales visibles con control criptografico de elegibilidad.

La comparacion correcta con el voto en papel es esta:

- en papel, la privacidad viene de la separacion fisica entre identidad y urna, del sobre o plegado, y del mezclado material de papeletas indistinguibles antes del recuento
- en digital, no existe ese mezclado fisico natural; cada paquete tiene metadatos exactos, orden temporal y trazas replicables

Por eso, en esta arquitectura, el cifrado cumple el papel que en el mundo fisico cumple una urna opaca con mezcla previa al escrutinio.


---

## 6. Lo que el sistema MUST NOT hacer

1. MUST NOT abrir la votacion sin `merkleRoot` y `snapshotHash` congelados y verificados on-chain.
2. MUST NOT depender de un path personalizado de la CA como unica forma de votar.
3. MUST NOT enviar la opcion del voto en claro al relayer ni a blockchain.
4. MUST NOT aceptar ciphertexts sin prueba de ballot bien formado.
5. MUST NOT mantener dos formatos canonicos distintos de `VotePacket`.
6. MUST NOT mantener dos contratos de eleccion paralelos como si ambos fueran la verdad.
7. MUST NOT usar una identidad estable entre elecciones si el objetivo es unlinkability fuerte entre elecciones.
8. MUST NOT afirmar que `snapshotHash` por si solo prueba ausencia de censura previa al freeze.
9. MUST NOT prometer secreto del voto frente a un quorum malicioso de trustees.

---

## 7. Inconsistencias detectadas en el estado actual del repo

Estas discrepancias deben considerarse deuda de alineacion, no fuente de verdad:

1. Hay documentos que hablan de `commitment = H(s)` y partes de codigo que usan otra derivacion basada en clave publica. Debe quedar una sola formula canonica.
2. `signal` aparece en algunos textos y contratos demo, pero no es necesario si los ciphertexts ya forman parte de los `public inputs` reales. Debe convergerse a un solo modelo.
3. El freeze del censo, el `snapshotHash`, la distribucion canonica del snapshot y el anclaje on-chain deben mantenerse como estados separados y auditables.
4. El relayer actual esta en modo desarrollo y no debe tomarse como contrato definitivo del protocolo.
5. El tally y la auditoria aun contienen partes simuladas y no deben tomarse como diseño final.
6. Abrir `VOTING` sin exigir `merkleRoot` y `snapshotHash` contradice el protocolo correcto.

---

## 8. Reglas de convergencia para implementacion

### 8.1 CA

- MUST seguir siendo la fuente de verdad del censo privado antes del freeze.
- MUST emitir recibo firmado al registrar commitment.
- MUST publicar snapshot anonimo al congelar.
- SHOULD minimizar logs que unan usuario real con actividad posterior.

### 8.2 Frontend

- MUST generar `s` localmente.
- MUST cifrar el voto localmente.
- MUST construir el path localmente a partir del snapshot canonico.
- MUST almacenar el secreto cifrado localmente.

### 8.3 Relayer

- MUST recibir solo votos cifrados y pruebas.
- MUST NOT recibir opcion en claro.
- SHOULD verificar formato y, si conviene, la prueba antes de pagar gas.
- SHOULD minimizar logs y no exigir autenticacion fuerte del votante.

### 8.4 Smart contract

- MUST ser unico como referencia del flujo real.
- MUST verificar nullifier, root, electionId y prueba.
- MUST acumular ciphertexts, no votos en claro.
- SHOULD validar curva y subgrupo donde aplique.

### 8.5 Trustees

- MUST descifrar solo el agregado.
- SHOULD publicar pruebas de correccion de share.

### 8.6 Auditoria

- MUST poder ejecutarse solo con datos publicos y artefactos canonicos.

---

## 9. Modelo de privacidad correcto

Para que el razonamiento sea limpio, separa siempre estas tres capas:

### Capa 1: privacidad del censo

El snapshot publico contiene commitments anonimos, no identidades.

### Capa 2: anonimato criptografico del voto

La prueba demuestra "estoy en el censo" sin decir que hoja soy.

### Capa 3: privacidad operacional de red

La separacion CA/relayer, la minimizacion de logs y, si se desea, Tor o batching, reducen correlacion de trafico. Pero esto es una capa distinta de la ZK.

Error conceptual que hay que evitar:

- confundir "la CA podria saber que commitment registre" con "la CA puede saber que vote"

No es lo mismo.

---

## 10. Prueba de comprension

Si quieres comprobar si has interiorizado bien el workflow, intenta responder sin mirar la seccion anterior.

### Preguntas

1. Si la CA conoce `commitment`, por que no puede derivar el `nullifier`?
2. Por que un `MerklePath` no debe tratarse como secreto?
3. Cual es la ventaja de publicar un snapshot anonimo frente a repartir paths personalizados?
4. Por que HTTPS no elimina la necesidad de cifrar el voto?
5. Que ataque aparece si aceptas ciphertexts sin demostrar que codifican un voto valido?
6. Por que no basta con detectar votos invalidos al final del recuento?
7. Que dos valores deben quedar congelados antes de abrir la votacion?
8. Por que el `commitment` no debe viajar dentro del `VotePacket` final?
9. Por que no conviene mantener una identidad reutilizable estable entre elecciones?
10. Que gana un votante con el recibo firmado de registro?
11. Que debe poder verificar un auditor sin confiar en el backend?
12. Si un relayer ve tu IP, por que aun asi sigue siendo importante la ZK?

### Respuestas esperadas en una linea

1. Porque commitment y nullifier salen del mismo secreto pero con funciones o dominios distintos.
2. Porque solo demuestra inclusion de una hoja anonima; sin `s` no sirve para votar.
3. Elimina estado personalizado y reduce fuga de metadatos de privacidad.
4. Porque HTTPS protege el trayecto, no el contenido una vez recibido o publicado.
5. Corrupcion del tally homomorfico mediante votos mal formados.
6. Porque el sistema correcto no abre votos individuales; solo abre el agregado.
7. `merkleRoot` y `snapshotHash`.
8. Porque el voto debe demostrar pertenencia sin revelar la hoja concreta.
9. Porque introduce linkabilidad innecesaria entre elecciones.
10. Poder demostrar exclusion o censura si luego no aparece en el snapshot.
11. Snapshot, raiz, pruebas, nullifiers, agregacion y shares de descifrado.
12. Porque la ZK protege el contenido y la elegibilidad aunque la privacidad de red no sea perfecta.

---

## 11. Conclusion ejecutiva

La version correcta del proyecto es esta:

- el votante registra un `commitment` anonimo derivado de un secreto local por eleccion
- el censo se congela publicando snapshot anonimo + hash + raiz
- el path se calcula localmente desde el snapshot, no como secreto entregado por la CA
- el voto sale cifrado del cliente
- la ZK demuestra elegibilidad, unicidad y ballot bien formado
- el contrato acepta solo votos validos y acumula ciphertexts
- los trustees descifran solo el agregado final
- un auditor puede recomputarlo todo

Si el repositorio converge a esto, el workflow sera coherente, auditable y con una frontera de anonimato mucho mas limpia.
