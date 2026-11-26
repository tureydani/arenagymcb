# Ventana de cajas — entrega

## Levantar el proyecto en local

```bash
npm install
```

`.env.local` (ya existe, no se toca) necesita:
- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS`, `DB_SSL` — conexión a Supabase.
- `PERSONAL_JWT_SECRET` — secreto para firmar los JWT de personal.

Cargar cuentas de prueba (idempotente, se puede correr varias veces):

```bash
node --env-file=.env.local scripts/seed.mjs
```

Crea `admin1` / `recepcion1` / `entrenador1`, todas con password `Test1234`.

Levantar el servidor:

```bash
npm run dev
```

Entrar en `http://localhost:3002` y loguearse con cualquiera de las cuentas de arriba.

## Correr las pruebas

```bash
npm test
```

Corre contra la base que indique `.env.test.local` si existe, o `.env.local` si no. **Nunca apuntar esto a una base con datos reales del gimnasio**: aunque cada test limpia lo que crea (y nunca toca una jornada que no abrió él mismo — si encuentra una abierta, falla con un mensaje claro en vez de tocarla), sigue siendo tráfico de escritura real contra esa base.

## Pantallas a capturar (para el documento del proyecto de grado)

1. **Caja actual** con una jornada abierta: las tarjetas de resumen arriba, la tabla de movimientos mostrando un pago, una venta y un movimiento de caja juntos (columna "Origen").
2. El modal **"Registrar movimiento"** (ingreso o egreso).
3. El modal de **cierre de jornada** con la diferencia calculada en vivo, en rojo (probar con un efectivo contado distinto del esperado).
4. El **panel post-cierre** que aparece inmediatamente después de cerrar (antes de volver a la pantalla de "caja vacía").
5. La pestaña **Historial** con los filtros (desde/hasta/responsable/estado) aplicados y la columna de diferencia.
6. El **PDF descargado**, abierto en un lector (Chrome, Acrobat, lo que uses) — para mostrar el encabezado, el resumen con la diferencia resaltada, la tabla de movimientos y las firmas al pie.
7. El **CSV descargado**, abierto en Excel o LibreOffice Calc — para mostrar las tildes correctas y las filas de resumen al final.

## Diferencias entre el SQL y la implementación

Ninguna al esquema ni a los triggers — no se tocaron, como se pidió.

Dos decisiones interpretativas donde el SQL no alcanzaba a especificar comportamiento de API/UI:

1. **Jornada CERRADA con anulaciones posteriores al cierre.** El esquema permite anular un pago/venta/movimiento de una jornada ya cerrada (no hay ningún trigger que lo bloquee), pero eso dejaría que `v_jornada_resumen` (que excluye anulados) ya no coincida con lo que de hecho se cerró ese día. Se decidió que el panel/PDF/CSV de una jornada cerrada **siempre** muestran los valores congelados en `jornadas_caja` (nunca un recálculo), y que las anulaciones posteriores aparecen como una nota aparte (cantidad + monto), sin ajustar esos valores.
2. **`categoria` de pagos/ventas en la tabla unificada de movimientos.** `pagos` y `ventas` no tienen una columna `categoria` en el esquema — se les asigna el literal `'MEMBRESIAS'` / `'VENTA_PRODUCTOS'` respectivamente, mismo criterio que ya usa la vista `v_resultado_mensual`, para que los reportes hablen el mismo idioma.

Todo lo demás (jornada única, arqueo guardado aunque no cuadre, anulación con motivo obligatorio y solo ADMIN, nada se borra) es exactamente lo que el esquema ya exige — el código no reimplementa esas reglas, las deja hacer su trabajo y traduce sus errores a respuestas HTTP claras.
