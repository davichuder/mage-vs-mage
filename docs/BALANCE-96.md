# Balance del catálogo — issue 96

La configuración elegida es **F11-down para criaturas, B+P+A-down para armamentos y discounted-up para hechizos**, conservando el **+1 inicial nativo para quien responde**. Los precios aplicados están en [`balance-costs.ts`](../src/game/balance-costs.ts); la decisión y sus tablas públicas están en el [issue #96](https://github.com/davichuder/mage-vs-mage/issues/96).

## Cómo se obtuvieron los precios

Se redondea al entero más cercano; solo los empates exactos en `.5` van hacia abajo o arriba según el nombre. Se usan valores racionales exactos, no ajustes individuales por carta.

- **Criaturas, F11-down:** con ATQ `A`, RES `R`, MOV `M` (Astral = 3) y `L=1` si el alcance mental es innato, o `0` en caso contrario, el puntaje es `(A+R+M)/2 + L/2 + R/4`. Una moneda conserva su tipo y se limita a [1, 7]. Para híbridas, limitar el total `T` a [2, 12] y calcular `P=min(6, T−1, redondear(2T/3))` con la misma regla de empate: Materia recibe `P` si `L=0` y `T−P` si `L=1`; Foco recibe el resto.
- **Armamentos, B+P+A-down:** `B` representa el beneficio fijo o primera activación, `P` oportunidades posteriores y `A` impactos, objetivos o cobertura adicionales. Se suman sus componentes ponderados, tomando el máximo entre alternativas de un mismo grupo, sin volver a contar repeticiones. El total previo al redondeo es `5/2 + (B+P+A)/2`, limitado después a [2, 5].
- **Hechizos, discounted-up:** `I` es beneficio inmediato, `T` futuro, `A` adicional y `D` costo real no monetario. El puntaje es `Σ(cantidad × nivel × factibilidad)` para I, T y A, menos la misma suma para D; los niveles son 1/2, 1, 2 o 3, y la factibilidad 1, 3/4 o 1/2 según la condición. Se suma 1/2 antes de redondear y luego se limita a [1, 6] para una moneda o [2, 6] para híbridos. Estos niveles son aproximaciones, no probabilidades medidas.

En armamentos y hechizos de una moneda se conserva la moneda impresa. En híbridos se divide el total por igual; la unidad impar va a la moneda dominante impresa, o a Materia si eran iguales. Las fórmulas son una rúbrica de comparación, no una medida exacta de utilidad.

## Evidencia de la decisión

Cada comparación auditada usa su propio control de precios impresos para la categoría estudiada, manteniendo fija la configuración anterior. El RMSE total combina por igual el error general y por nivel respecto de 50% para victorias de quien empieza y victorias exclusivas por Vida; menor es mejor. Los controles son distintos: **no se deben comparar sus diferencias como efectos independientes**.

En las auditorías de armamentos y hechizos, la tasa de Vida es Vida exclusiva / partidas completadas y la de quien empieza usa partidas decisivas; se exigen dos coberturas separadas de al menos 90%: decisivas / total y (Vida exclusiva + Cordura exclusiva) / total. Vida / (Vida + Cordura) coincide con Vida / completadas en la comparación global de abajo porque todas las completadas son exclusivamente Vida o Cordura, pero no necesariamente en las tablas por etapa. La puntuación publicada de criaturas S6 no presupone esos mismos denominadores.

| Etapa | Elegida vs. control impreso | Tabla pública |
| --- | --- | --- |
| Criaturas | 6,16% vs. 13,61%; holdout final de 385 por nivel | [Criaturas](https://github.com/davichuder/mage-vs-mage/issues/96#issuecomment-7703738715) |
| Armamentos | 5,58% vs. 6,44% | [Armamentos](https://github.com/davichuder/mage-vs-mage/issues/96#issuecomment-7706771273) |
| Hechizos | 5,66% vs. 6,55% | [Hechizos](https://github.com/davichuder/mage-vs-mage/issues/96#issuecomment-7709914990) |

Un reanálisis de los registros autenticados, sin nuevas simulaciones, usando Vida / (Vida + Cordura) conservó ambas elecciones: B+P+A-down 5,58% frente a B+P-down 5,88%, y discounted-up 5,66% frente a I+A-down 6,15%; los puntajes globales no cambiaron porque no hubo resultados mixtos ni no exclusivos.

Son resultados de bots, sin afirmar separación estadística. Las dificultades difieren: un agregado puede ocultar desequilibrios por nivel. El 50% es solo una referencia de puntuación, no una garantía de equilibrio; el 64/36 histórico se informó sin configuración y no permite una comparación directa.

La fuente fijada para los estudios es `d258268c45c3422314fdc27b6b4136f393425e9d`. El vector combinado elegido se verificó con SHA-256 `39ba2d70bc8c82f2f81f65189658814e2c3609a4a2a223551df130bd944af61d`: cambiaron 125 de 198 pares de precios. Para hechizos se usó la raíz nativa `3866914973`, con 385 semillas compartidas, cuatro niveles, 1.540 partidas por variante y un máximo de 24 simuladores concurrentes; la tabla pública conserva la comparación.

### Antes y después global

Comparación emparejada de bots con los mismos 198 diseños, partidas, semillas, mazos, manos, tiradas e iniciativa inicial, y +1 nativo en ambas variantes: control nuevo con todos los precios impresos frente a filas seleccionadas reutilizadas del experimento de hechizos. Son 385 pares por nivel, 1.540 en total; no es un holdout independiente nuevo, una comparación contra `main` ni PvP.

| Medida | Impreso → elegido |
| --- | --- |
| Gana quien empieza | 807/1.540 (52,40%) → 777/1.540 (50,45%) |
| Gana quien responde | 47,60% → 49,55% |
| Vida exclusiva | 506/1.540 (32,86%) → 746/1.540 (48,44%) |
| Cordura exclusiva | 1.034/1.540 → 794/1.540 |
| RMSE general / por nivel / total | 12,24% / 13,84% / 13,06% → 1,15% / 7,92% / 5,66% |

Por nivel, cantidades de victorias de **quien empieza / Vida exclusiva** (impreso → elegido; n=385): Fácil guiado 203/73 → 199/118; Medio 190/161 → 205/196; Difícil 209/152 → 179/230; Muy difícil 205/120 → 194/202. Todas terminaron con ganador; Vida y Cordura, doble derrota, desconocidas, limitadas, canceladas y fallidas fueron cero en ambas variantes.

En 296 pares cambió la moneda del +1, en 536 cambió la cantidad de llamadas nativas al azar para desempates y en 968 difirió el ganador o el resultado/estado. Los precios pueden causar legítimamente estas divergencias sin cambiar las reglas; no son una prueba de significación. El recuento se recomputó independientemente: la corrida terminó con código 0 y el SHA-256 de su registro es `a5d9e29e4c4e0a94ba337b0a582fd64cfe4940c894b2ce67b85e7a1351b92254`.

La validación previa de implementación registró 426/426 pruebas, `npm run check`, build y comprobación de diferencias; la revalidación independiente y la revisión nativa cerraron sobre `1fe81c4`. Todavía no está integrado ni publicado.

## Cambios de comportamiento

- Lab cuenta por separado Vida, Cordura, Vida y Cordura, y doble derrota. En el control de 750 partidas los cuatro resultados fueron respectivamente 75, 150, 225 y 300.
- El mazo aleatorio puede seleccionar entre los 198 diseños jugables; las cuotas de composición no cambian.
- La revisión 10 conserva visible el historial anterior; los checkpoints de revisiones anteriores son incompatibles y no se pueden reanudar ni combinar con resultados nuevos. Las bonificaciones nativas no cambian.
