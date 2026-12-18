# Voto electrónico anónimo

Sistema de votación en el que solo pueden votar las personas del censo, cada una
vota una sola vez y el resultado se puede auditar, sin que se sepa qué ha votado nadie.

Proyecto en equipo de la asignatura Proyecto de Tecnologías de la Información (PTI),
FIB-UPC, primavera de 2026. Esta es una copia pública, sin el historial de commits, del
repositorio privado en el que trabajó el equipo.

> Es un prototipo académico: no ha pasado una auditoría externa y no debe usarse en
> elecciones reales. Las limitaciones están en el [protocolo](docs/reference/voting-protocol.md)
> y en las [vulnerabilidades abiertas](docs/reference/potential-vulnerabilities.md).

## Cómo funciona

1. Cada votante genera un secreto en su navegador y se inscribe en el censo con un
   valor derivado de él, que no revela el secreto.
2. Al votar, el navegador cifra el voto y genera una prueba de conocimiento cero
   (Groth16): demuestra que la persona está en el censo y que el voto es válido, sin
   decir quién es ni qué ha votado.
3. Un contrato en una red Besu comprueba la prueba, rechaza los votos repetidos y suma
   los votos cifrados.
4. La clave para descifrar está repartida entre varios custodios. Solo si colabora un
   mínimo de ellos se descifra la suma y se publica el resultado.

## Organización

| Carpeta | Contenido |
|---|---|
| `Circuit-ZK` | Núcleo criptográfico en Rust, compilado también a WebAssembly |
| `Ceremonies` | Reparto de la clave entre los custodios y descifrado del resultado |
| `Blockchain` | Contratos, red Besu y servicio que envía los votos |
| `CA` | Autoridad que gestiona el censo |
| `Backend`, `Frontend`, `Shared` | Portal web para votantes, administración y auditoría |
| `docs` | Protocolo, guías de uso y [análisis de rendimiento](docs/zk_scaling_conclusions.md) |

Para ponerlo en marcha: [entorno de desarrollo](docs/runbooks/development.md) y
[demo local](docs/runbooks/localhost-demo.md).

## Autores

- Víctor Ariño ([@VectorPointer](https://github.com/VectorPointer)), autor principal de `Circuit-ZK` y `Ceremonies`
- [@impulsado](https://github.com/impulsado)
- Pau Bru
- [@AsyncZombie](https://github.com/AsyncZombie)
- [@ohoxdd](https://github.com/ohoxdd)
- [@lufeca25](https://github.com/lufeca25)
- Iker Casás

## Licencia

`Circuit-ZK/crypto-core` tiene [licencia MIT](Circuit-ZK/crypto-core/LICENSE). El resto
del código no tiene licencia abierta: los derechos son de sus autores.
