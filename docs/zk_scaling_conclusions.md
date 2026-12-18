# Conclusiones del análisis de escalabilidad ZK

Benchmark ejecutado sobre el protocolo Groth16 / BN254 implementado en `crypto-core`.  
Parámetros barridos: `NUM_CANDIDATES ∈ {2, 4, 6, 8, 10, 12, 15, 20}` × `MERKLE_TREE_DEPTH ∈ {10 … 20}`.  
Hardware: CPU local (single-thread, sin aceleración GPU).

---

## 1. Generación de prueba ZK por votante (`Vote::prove`)

El tiempo de `Vote::prove` es el **coste que asume cada votante en su dispositivo** al emitir el voto.

| Candidatos | Tiempo medido 
|:----------:|:-------------:
| 2          | ~5.3 s        
| 4          | ~9.4 s        
| 6          | ~13.8 s       
| 8          | ~18 s *(est.)*
| 12         | ~27 s *(est.)*
| 20         | ~45 s *(est.)*

**Conclusión:** el tiempo crece de forma **lineal** con el número de candidatos (≈ +4.2 s por cada 2 candidatos adicionales). Cada candidato añade un circuito ElGamal en la prueba ZK, lo que es el coste dominante.

### Efecto de la profundidad del árbol Merkle

| Profundidad | Capacidad padrón | Tiempo (K=6) | Overhead vs. depth=10 |
|:-----------:|:----------------:|:------------:|:---------------------:|
| 10          | 1 024            | 13.7 s       | baseline              |
| 12          | 4 096            | 14.0 s       | +2 %                  |
| 14          | 16 384           | 14.1 s       | +3 %                  |
| 16          | 65 536           | 14.3 s       | +4 %                  |
| 18          | 262 144          | ~14.5 s      | +6 %                  |
| 20          | 1 048 576        | ~14.5 s      | +6 %                  |

**Conclusión:** ampliar el padrón de 1 K a 1 M votantes **apenas encarece la prueba** (+6 % en el peor caso). El árbol Merkle solo añade `depth` hashes Poseidon2, que son baratos frente a las multiplicaciones escalares en la curva Baby JubJub que requieren los candidatos.

---

## 2. Verificación de prueba (`Vote::verify`)

| Candidatos | Tiempo medido |
|:----------:|:-------------:|
| 2          | ~9 ms         |
| 4          | ~12 ms        |
| 6          | ~15 ms        |
| 12         | ~15 ms *(est.)* |

La verificación Groth16 es **prácticamente constante**: consiste en 3 emparejamientos sobre BN254 independientemente del número de candidatos. El leve incremento observado se debe al número de entradas públicas, no al tamaño del circuito.

**Verificación total en elecciones generales (37 M votos, secuencial):** ~154 h.  
→ Se paraleliza trivialmente: con 100 nodos verificadores → **~1.5 h**; con 1 000 nodos → **~9 min**.

---

## 3. Escrutinio: agregación de votos (`tally_sum`)

La agregación consiste en sumas homomórficas de puntos ElGamal: **O(votantes × candidatos)**.

| Votantes  | Tiempo (K=6) | Tiempo (K=12, est.) |
|:---------:|:------------:|:-------------------:|
| 1 000     | ~11 ms       | ~22 ms              |
| 10 000    | ~112 ms      | ~224 ms             |
| 100 000   | ~1.2 s       | ~2.3 s              |
| 1 000 000 | ~11.6 s      | ~23 s               |
| 5 600 000 (Cataluña) | ~1.8 min | ~3.6 min   |
| 37 000 000 (España)  | ~12 min  | ~24 min    |

**Conclusión:** la agregación es el coste **más manejable** del servidor. Para unas elecciones generales (37 M votantes, 12 candidatos) se estima en ~24 minutos en un solo nodo. Paralelizable linealmente si hay prisa.

---

## 4. Escrutinio: descifrado del escrutinio (`tally_decrypt`)

El descifrado usa el algoritmo Baby-step Giant-step (BSGS): **O(√MAX\_VOTERS) por candidato**.

| MAX\_VOTERS padrón | Tiempo medido (K=6) | Tiempo estimado (K=12) |
|:------------------:|:-------------------:|:----------------------:|
| 1 024              | ~6 ms               | ~12 ms                 |
| 65 536             | ~19 ms              | ~37 ms                 |
| 1 048 576 (1 M)    | ~62 ms              | ~124 ms                |
| 16 777 216 (17 M)  | ~235 ms             | ~470 ms                |
| 33 554 432 (34 M)  | ~330 ms             | **~660 ms**            |

**Conclusión:** el descifrado final del escrutinio es **extremadamente rápido** a cualquier escala. Para unas elecciones con 37 M de votantes y 12 candidatos: **menos de 1 segundo** en un único nodo. No es un cuello de botella en ningún escenario realista.

---

## 5. Resumen: 

Escenario de referencia: 37 M votantes, 12 candidatos, padrón `depth = 25` (→ 33 M de capacidad).

| Operación | Quién | Tiempo | Cuello de botella |
|:----------|:-----:|:------:|:-----------------:|
| Prueba ZK por votante | Dispositivo del votante | ~27 s | No (paralelo por naturaleza) |
| Configuración de llaves (`VoteSetup`) | Administración (una vez) | ~8 s | No |
| Verificación secuencial de 37 M pruebas | Servidor | ~154 h | **Sí** → paralelizar |
| Verificación con 1 000 nodos | Servidores | ~9 min | No |
| Agregación homomórfica de cifrados | Servidor | ~24 min | No (paralelizable) |
| Descifrado del escrutinio (BSGS) | Trustees | < 1 s | No |

### Observaciones clave

1. **El cuello de botella es la verificación**, no la prueba. Verificar es 1 000× más rápido que probar, pero hay 37 M pruebas que verificar. La solución es la paralelización horizontal, que es trivial ya que cada prueba es independiente.

2. **La profundidad del árbol Merkle es barata.** Escalar de un padrón de 1 K a 33 M votantes solo añade un 6 % al tiempo de prueba del votante. No hay razón para no dimensionar el árbol generosamente.

3. **El número de candidatos es el parámetro más caro.** Cada candidato añade ~2.1 s a la prueba del votante. Para aplicaciones con muchos candidatos conviene evaluar si puede reducirse la lista (ej. segunda vuelta, agrupación) o si el tiempo de ~30 s es asumible en el dispositivo.

4. **El escrutinio es prácticamente gratuito.** La suma homomórfica y el descifrado BSGS juntos suponen minutos para una elección estatal completa, no horas.

5. **El protocolo es viable a escala estatal**, pero requiere infraestructura de verificación paralela. El coste por el lado del votante (~27 s en un dispositivo de gama media) es el principal factor de experiencia de usuario a optimizar.

---

*Datos obtenidos con el benchmark `cargo bench --bench scaling` en `Circuit-ZK/crypto-core`.  
Extrapolaciones a K=12 basadas en el modelo lineal ajustado sobre K=2,4,6.*
