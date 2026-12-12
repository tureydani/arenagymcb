# Ver y regenerar código de activación del cliente — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permitir que el personal del panel admin vea el código de activación de un cliente (el que la app Flutter pide para activar la cuenta) y lo regenere en cualquier momento, desde un botón junto al de "Editar" en la tabla de Clientes.

**Architecture:** Nuevo endpoint `GET`/`POST` en `/api/clientes/[id]/codigo-activacion`, protegido con el mismo permiso que editar clientes (`clientes:editar`). El frontend agrega un botón de fila (ícono de ojo) que abre un modal: carga el código actual vía `GET` al abrirse, y permite regenerarlo vía `POST` en cualquier momento (no solo cuando ya venció), para cubrir el caso de que el personal perdió el código o el cliente no llegó a activar a tiempo.

**Tech Stack:** Next.js route handlers (Sequelize `Cliente` model), React (`'use client'` page), Vitest para las pruebas de API.

**Spec:** Esta conversación (sin documento de spec aparte — cambio pequeño). Resumen de decisiones:
- Mismo permiso que "Editar" (`clientes:editar`) para ver y para regenerar.
- Si la cuenta ya fue activada (`password_hash` no nulo), el `GET` lo indica (`activada: true`) y el `POST` de regenerar devuelve error 409 — no tiene sentido generar un código para una cuenta ya activada.
- El código sigue siendo de 6 dígitos y expira en 15 minutos, igual que al crear el cliente (`src/app/api/clientes/route.js:65-66`).
- El botón "Generar nuevo código" está siempre habilitado, sin importar si el código actual ya venció o no.

## Global Constraints

- El código de activación nunca se expone en el `GET /api/clientes` (lista) — sigue excluido por el `defaultScope` de `Cliente` (`src/lib/db/models/cliente.js:34-38`). El nuevo endpoint usa `Cliente.unscoped()` para leerlo puntualmente.
- Formato del código: string de 6 dígitos, `String(Math.floor(100000 + Math.random() * 900000))` (igual que en `src/app/api/clientes/route.js:65`).
- Expiración: `new Date(Date.now() + 15 * 60_000)` (15 minutos), igual que en la creación del cliente.
- Permiso requerido: `exigirPermiso(payload, 'clientes', 'editar')`, igual que `src/app/api/clientes/[id]/route.js:7`.

## Review Focus

- Cliente inexistente (`id` no encontrado) → el `GET` y el `POST` deben devolver 404, no un 500 ni un objeto vacío.
- Cuenta ya activada (`password_hash` no nulo): el `GET` debe devolver `activada: true` sin exponer `codigo_activacion`/`codigo_activacion_expira` (ya no tienen sentido, y podrían quedar valores viejos en la fila); el `POST` debe rechazar con 409 en vez de sobrescribir silenciosamente.
- Cliente que nunca tuvo código generado (p. ej. datos de prueba antiguos sin `codigo_activacion`): el `GET` no debe reventar con campos `null`/`undefined` — debe reflejar que no hay código vigente.
- Permiso insuficiente (rol sin `clientes:editar`, p. ej. solo ENTRENADOR): tanto `GET` como `POST` deben devolver el 403 de `exigirPermiso`, igual que el resto de endpoints de clientes.
- Regenerar código de una cuenta que no está activada pero cuyo código anterior **no** venció: debe permitirse igual (decisión explícita: el botón siempre regenera), y el código viejo deja de servir porque se sobrescribe.

---

### Task 1: Endpoint `GET`/`POST` de código de activación

**Files:**
- Create: `src/app/api/clientes/[id]/codigo-activacion/route.js`
- Test: `tests/clientes.codigo-activacion.test.ts`

**Interfaces:**
- Consumes: `Cliente` model (`src/lib/db/models/cliente.js`), `verificarAuthPersonal`/`exigirPermiso` (`src/lib/auth/personalAuth.js`), patrón de `params` async igual que `src/app/api/clientes/[id]/consentimiento/route.js:11,16`.
- Produces:
  - `GET` → `200 { activada: boolean, codigo_activacion: string | null, codigo_activacion_expira: string | null }` (los dos últimos son `null` cuando `activada` es `true`). `404 { error: 'No encontrado' }` si no existe el cliente.
  - `POST` → `200 { activada: false, codigo_activacion: string, codigo_activacion_expira: string }` tras regenerar. `409 { error: 'La cuenta ya fue activada' }` si ya estaba activada. `404 { error: 'No encontrado' }` si no existe el cliente.
  - Ambos devuelven el 403 que ya construye `exigirPermiso` cuando falta el permiso `clientes:editar`.

- [ ] **Step 1: Escribir los tests que fallan**

```typescript
// tests/clientes.codigo-activacion.test.ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { GET as codigoGET, POST as codigoPOST } from '@/app/api/clientes/[id]/codigo-activacion/route';
import { Cliente } from '@/lib/db/models';
import { tokenPara } from './helpers/auth';

function req(method: string, url: string, token: string) {
  return new Request(url, { method, headers: { authorization: `Bearer ${token}` } });
}

describe('GET/POST /api/clientes/[id]/codigo-activacion', () => {
  let cliente: Cliente;

  beforeAll(async () => {
    cliente = await Cliente.create({
      nombre: 'Cod',
      apellido: 'Act',
      telefono: '70000050',
      fecha_nacimiento: '1990-01-01',
      registrado_por: 2,
      codigo_activacion: '111111',
      codigo_activacion_expira: new Date(Date.now() + 15 * 60_000),
    });
  });

  afterAll(async () => {
    await cliente.destroy();
  });

  it('GET sin permiso clientes:editar → 403', async () => {
    const token = await tokenPara(['ENTRENADOR'], 4);
    const res = await codigoGET(req('GET', 'http://x', token), { params: Promise.resolve({ id: String(cliente.id_cliente) }) });
    expect(res.status).toBe(403);
  });

  it('GET con permiso: devuelve el código vigente y activada=false', async () => {
    const token = await tokenPara(['ADMIN'], 2);
    const res = await codigoGET(req('GET', 'http://x', token), { params: Promise.resolve({ id: String(cliente.id_cliente) }) });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.activada).toBe(false);
    expect(body.codigo_activacion).toBe('111111');
    expect(body.codigo_activacion_expira).toBeTruthy();
  });

  it('GET de cliente inexistente → 404', async () => {
    const token = await tokenPara(['ADMIN'], 2);
    const res = await codigoGET(req('GET', 'http://x', token), { params: Promise.resolve({ id: '999999' }) });
    expect(res.status).toBe(404);
  });

  it('POST regenera el código aunque el anterior no haya vencido', async () => {
    const token = await tokenPara(['ADMIN'], 2);
    const res = await codigoPOST(req('POST', 'http://x', token), { params: Promise.resolve({ id: String(cliente.id_cliente) }) });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.codigo_activacion).toMatch(/^\d{6}$/);
    expect(body.codigo_activacion).not.toBe('111111');
  });

  it('cuenta ya activada: GET no expone código y POST → 409', async () => {
    await cliente.update({ password_hash: 'hash-fake' });
    const token = await tokenPara(['ADMIN'], 2);

    const getRes = await codigoGET(req('GET', 'http://x', token), { params: Promise.resolve({ id: String(cliente.id_cliente) }) });
    const getBody = await getRes.json();
    expect(getBody.activada).toBe(true);
    expect(getBody.codigo_activacion).toBeNull();

    const postRes = await codigoPOST(req('POST', 'http://x', token), { params: Promise.resolve({ id: String(cliente.id_cliente) }) });
    expect(postRes.status).toBe(409);
  });
});
```

- [ ] **Step 2: Correr los tests para verificar que fallan**

Run: `npx vitest run tests/clientes.codigo-activacion.test.ts`
Expected: FAIL (el módulo `@/app/api/clientes/[id]/codigo-activacion/route` no existe)

- [ ] **Step 3: Implementar el endpoint en `src/app/api/clientes/[id]/codigo-activacion/route.js`**

`GET(request, { params })`: `verificarAuthPersonal` + `exigirPermiso(payload, 'clientes', 'editar')`; busca con `Cliente.unscoped().findByPk(id)`; si no existe, 404; si `cliente.password_hash` está seteado, responde `{ activada: true, codigo_activacion: null, codigo_activacion_expira: null }`; si no, `{ activada: false, codigo_activacion: cliente.codigo_activacion ?? null, codigo_activacion_expira: cliente.codigo_activacion_expira ?? null }`.

`POST(request, { params })`: mismos auth/permiso/búsqueda; si `password_hash` está seteado → 409 `{ error: 'La cuenta ya fue activada' }`; si no, genera `codigo_activacion` (6 dígitos) y `codigo_activacion_expira` (+15 min) con las mismas expresiones que `src/app/api/clientes/route.js:65-66`, hace `cliente.update(...)` y responde `{ activada: false, codigo_activacion, codigo_activacion_expira }`.

- [ ] **Step 4: Correr los tests para verificar que pasan**

Run: `npx vitest run tests/clientes.codigo-activacion.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/app/api/clientes/[id]/codigo-activacion/route.js tests/clientes.codigo-activacion.test.ts
git commit -m "feat: endpoint para ver y regenerar el codigo de activacion del cliente"
```

---

### Task 2: Botón y modal en la tabla de Clientes

**Files:**
- Modify: `src/app/dashboard/clientes/PageClient.tsx`

**Interfaces:**
- Consumes: Task 1's endpoint — `GET /clientes/:id/codigo-activacion` → `{ activada, codigo_activacion, codigo_activacion_expira }`; `POST` mismo path y mismo shape de respuesta (sin `activada` relevante salvo `false`). Usa el cliente `api` existente (`src/utils/api.js`), igual que `otorgarConsentimiento`/`revocarConsentimiento` en el mismo archivo (líneas 87-110). Ícono `IconEye` de `src/components/ui/icons.tsx:27`.
- Produces: no expone nada a otras tareas (es la última).

- [ ] **Step 1: Agregar estado y botón de fila**

Agregar `const [viendoCodigo, setViendoCodigo] = useState<Cliente | null>(null);` junto a los demás `useState` del componente (cerca de la línea 44). Agregar un `RowActionButton` con `titulo="Código de activación"`, `<IconEye />`, visible solo cuando `puedeEditar`, inmediatamente después del botón de editar (línea 189) y antes del de activar/desactivar, con `onClick={() => setViendoCodigo(c)}`. Importar `IconEye` junto a los otros imports de `icons` (línea 14).

- [ ] **Step 2: Agregar el modal**

Después del bloque `{revocandoConsentimiento && (...)}` (cierra en la línea 300), agregar un bloque `{viendoCodigo && (...)}` que renderiza un componente local `CodigoActivacionModal` (definido en el mismo archivo, debajo del componente `ClientesPage` o como función interna) recibiendo `cliente={viendoCodigo}` y `onClose={() => setViendoCodigo(null)}`.

`CodigoActivacionModal` hace, al montar (`useEffect`), `api.get(`/clientes/${cliente.id_cliente}/codigo-activacion`)` y guarda el resultado en estado local (`activada`, `codigo`, `expira`, `cargando`). Mientras carga, muestra un texto simple ("Cargando…"). Si `activada`, muestra "Esta cuenta ya fue activada." sin botón de regenerar. Si no, muestra el código en texto grande (`text-2xl font-mono font-semibold`), la fecha de expiración formateada (`new Date(expira).toLocaleTimeString()`) y un `Button` "Generar nuevo código" que hace `api.post(`/clientes/${cliente.id_cliente}/codigo-activacion`)`, reemplaza `codigo`/`expira` con la respuesta y muestra el toast `mostrar('Código regenerado')` (usa el mismo hook `useToast` ya importado en el archivo). Errores de cualquiera de las dos llamadas usan `mensajeError(err)` (ya definido en el archivo, línea 31-33) y `mostrar(mensaje, 'error')`.

- [ ] **Step 3: Probar manualmente en el navegador**

Levantar `npm run dev`, entrar al panel como ADMIN, ir a Clientes, abrir el modal de un cliente sin activar (ver código + expiración), presionar "Generar nuevo código" y confirmar que cambia, y abrir el modal de un cliente ya activado (si hay uno de prueba) para confirmar el mensaje de "ya fue activada".

- [ ] **Step 4: Commit**

```bash
git add src/app/dashboard/clientes/PageClient.tsx
git commit -m "feat: boton para ver y regenerar el codigo de activacion en Clientes"
```
