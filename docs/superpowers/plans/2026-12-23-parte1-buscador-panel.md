# Parte 1 · Buscador de pedidos y clientas, y ficha de clienta Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la dueña encuentre en segundos el pedido o a la clienta que le escribe por WhatsApp: una caja «Buscar pedido o clienta» en la cabecera del panel lleva directo al pedido (con el número) o a una lista de pedidos y clientas (con el correo, el nombre o el teléfono), y de ahí a la ficha de la clienta con sus datos, su saldo a favor, sus puntos, sus direcciones y todos sus pedidos, también los que hizo como invitada. Además, dejar listo cómo llevar la 0051 a producción (`aplicar-0051.sh`, ensayado contra la pila local). Desde la corrección de D3 (2026-12-24), la 0051 también lleva «Enviados sin entregar» con una sola regla (§4 a §6: el «Ver» de esa tarjeta de «Hoy» abre solo los atorados en Envíos); su código y sus pruebas ya están en la rama, y el runbook (Tarea 6) y `aplicar-0051.sh` (Tarea 13) la cubren.

**Architecture:** Tres funciones SQL de solo lectura en la migración `0051_buscador_panel.sql` (`buscar_pedidos_panel`, `buscar_clientas_panel`, `pedidos_de_clienta_panel`), `SECURITY INVOKER` (la RLS de la 0045 decide las filas) y con el rol revisado adentro; la búsqueda normaliza en línea (minúsculas, sin acentos, prefijo de palabra y una segunda pasada con `word_similarity`). Dos capas de datos (`src/lib/datos/buscar-panel.ts`, `src/lib/datos/clientas-admin.ts`) y un módulo puro (`src/lib/panel/busqueda.ts`) alimentan tres pantallas de servidor: la caja en el layout del panel (formulario GET, sin JavaScript), `/panel/buscar` y `/panel/clientes/[id]`. Producción: el runbook §0051 en `docs/runbooks/antes-de-encender.md` y `aplicar-0051.sh` sobre `lib-prod.sh` y `lib-cadena.sh` (fuera de git).

**Tech Stack:** Next.js 16.5 (App Router, componentes de servidor), Supabase local (Postgres, PostgREST, pg_trgm, unaccent), Vitest (proyectos unit, contract, integracion, rls), Playwright (`playwright.fase7a.config.ts`, `@axe-core/playwright`), bash y node (scripts de producción fuera de git), python3 (matriz R15).

**Spec:** `docs/superpowers/specs/2026-12-23-buscador-correccion-respaldo-design.md`, «Parte 1 · Buscador de pedidos y clientas, y ficha de clienta» (y «Producción» al final).

---

## Global Constraints

- Nunca leer, crear, copiar ni modificar archivos `.env*`.
- Nunca conectarse a producción ni al proyecto de respaldos: nada con `hnhregqfoosabkworvgt`, `*.supabase.co`, `pooler`, `saskesitashop.com.mx`, `--linked` ni `db push`. Los scripts de producción solo se ensayan con `DESTINO=local`.
- Solo la pila local saskesita: API `http://127.0.0.1:54331`, BD `postgresql://postgres:postgres@127.0.0.1:54332/postgres`, Mailpit `http://127.0.0.1:54334`. Confirmar los puertos con `npx supabase status` antes de la primera prueba (R5). Nunca los puertos 54321, 54322, 55321 ni 55322 (otro proyecto).
- Nunca `npm run types:db`: `src/types/supabase.ts` se edita a mano (R4). Solo para comparar: `npx supabase gen types typescript --local > /tmp/<archivo>` (fuera del repositorio) y luego borrarlo.
- `saskesita/supabase/config.toml` no se edita ni se sube.
- Se ejecuta en el worktree `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a` (tiene la pila local y `node_modules`), rama `feat/panel-y-respaldo`. Todos los comandos son relativos a `saskesita/` de ese worktree salvo los que dan una ruta absoluta o un `cd`.
- `psql` está en `/opt/homebrew/opt/libpq/bin`: antes de cada comando con psql, `export PATH="/opt/homebrew/opt/libpq/bin:$PATH"`.
- Leer `saskesita/AGENTS.md`: esta versión de Next.js tiene cambios. Antes de usar una API de Next, leer su página en `node_modules/next/dist/docs/` (en fase7a): `app/api-reference/functions/redirect.md`, `app/api-reference/functions/not-found.md`, `app/api-reference/file-conventions/page.md`. `redirect` va fuera de `try/catch`; con `src/app/panel/loading.tsx` la página va en streaming y el `redirect` se hace en el cliente (con una etiqueta meta).
- Playwright SIEMPRE con `-c playwright.fase7a.config.ts --project=<nombre>` (puerto 3100); antes de cada corrida: `lsof -ti :3100 | xargs kill -9 2>/dev/null || true`. Las pruebas nuevas, con `--retries=0`.
- Toda E2E pasa con la tienda apagada y con la suite encendida: `EXIGIR_SESION=1 TIENDA_ENCENDIDA=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-0051 RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project=<nombre> --workers 1 --retries=0 <archivos>`; la que no aplica se salta con motivo y tiene su equivalente.
- Las acciones del panel terminan con `window.location.reload()` (bug de Next #86055): en E2E, `esperarRecarga(page, accion)` de `tests/helpers/recarga-panel.ts`. Este plan no agrega acciones (solo lecturas y formularios GET), así que no lo necesita.
- Datos de prueba con `MARCA`, candados (`tests/helpers/candado.ts`) cuando haga falta e `ipDePrueba()` (vía `nuevoContexto`); correos `@saskesita.test`. Nunca enrolar factores en la administradora compartida (R14); cada E2E crea su integrante del personal con `crearAdmin(rol)` + `nuevoContexto` + `entrarPorPantalla`. No asumir la sesión de auxiliar de la rama `test/huecos-e2e`.
- Vitest: `npm run test:unit`, `npm run test:contract`, `npm run test:db` (integracion + rls); un archivo suelto: `npx vitest run --project <proyecto> <ruta>`.
- SQL (R1–R3): `begin;` y `commit;` en su propia línea; `set local lock_timeout = '5s';` y `set local statement_timeout = '60s';`; bloque `do $$` de guarda con la guarda de cadena («Falta la 0050 …») y la de lo que usa (`GUARDA_0051: …`); re-ejecutable (`create or replace`); `notify pgrst, 'reload schema';` antes de `commit;`; `revoke all … from public, anon, authenticated, service_role;` y luego `grant execute … to authenticated;`; `version_esquema()` sigue en 36.
- R6: la migración y su reversa se aplican dos veces seguidas en local con `psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f <archivo>`; al cerrar el bloque: `npx supabase db reset`, `node scripts/sembrar-qa.mjs`, `npx playwright test -c playwright.fase7a.config.ts --project setup` y la regresión.
- R8: reversa en `saskesita/supabase/reversa/reversa-0051.sql`; runbook en `docs/runbooks/antes-de-encender.md`, sección `## §0051` justo antes de `## Etapa B · lo que falta para encender` (la Parte 2 pone su `## §0052` después de la §0051).
- R10: `updateTag` solo en Server Actions; este plan no tiene ninguna.
- R11: `tests/unit/errores-codigos-sql.test.ts` solo cuenta códigos `^[A-Z][A-Z0-9_]{3,}$`; los mensajes de la 0051 (`'GUARDA_0051: falta …'`, `'Falta la 0050 …'`) llevan espacios y no cuentan. La 0051 no agrega códigos.
- R12: textos en español de México, sin anglicismos; «tienda web», nunca «app». Los textos nuevos de este plan son solo para la dueña (panel); para la clienta no hay ninguno, así que nada va al abogado (lista al final).
- R14: `ipDePrueba()` en cada contexto; nunca 2FA en la administradora compartida.
- R15: la matriz `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/reorganizacion/inventario-flujos-2026-12-16.json` (fuera de git) se actualiza con python (`indent=2, ensure_ascii=False`) y `python3 /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz/verificar-referencias.py` debe salir en 0.
- Commits: `git add <rutas explícitas>` (nunca `-A` ni `.`); mensaje en español que termina con una línea en blanco y `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Un commit por tarea; las tareas con solo archivos fuera de git no hacen commit. Nunca fusionar. El repositorio es PÚBLICO: nada de secretos ni datos reales. Los mensajes empiezan con `feat(0051):`, `test(0051):` o `docs(0051):`.
- Nunca `git stash` a secas.

## Mapa de archivos

| Archivo (desde la raíz del worktree) | Tarea | Qué |
|---|---|---|
| `saskesita/supabase/migrations/0051_buscador_panel.sql` | 1, 2, 3 | Crear: guardas y las tres funciones (D3 le sumó §4 a §6, ya en la rama) |
| `saskesita/tests/integracion/buscador-panel.test.ts` | 1, 2, 3 | Crear: las tres funciones contra la pila |
| `saskesita/tests/rls/buscador-panel.test.ts` | 4 | Crear: por rol y por la API |
| `saskesita/tests/integracion/buscador-panel-costo.test.ts` | 4 | Crear: 150 ms con 5,000 pedidos y 2,000 clientas |
| `saskesita/supabase/reversa/reversa-0051.sql` | 5 | Hecha en `644cab2` (corrección de D3); comprobada en la tarea A |
| `saskesita/tests/integracion/reversa-0051.test.ts` | 5 | Hecha en `644cab2`; `2504375` le suma el anónimo en la regla (tarea A) |
| `docs/runbooks/antes-de-encender.md` | 6 | Modificar: `## §0051` antes de `## Etapa B · lo que falta para encender` |
| `saskesita/tests/integracion/runbook-0051.test.ts` | 6 | Crear |
| `saskesita/src/types/supabase.ts` | 7 | Modificar: 3 entradas de `Functions` |
| `saskesita/src/lib/panel/busqueda.ts` | 7 | Crear: módulo puro |
| `saskesita/tests/unit/busqueda-panel.test.ts` | 7 | Crear |
| `saskesita/src/lib/datos/buscar-panel.ts` | 8 | Crear |
| `saskesita/src/lib/datos/clientas-admin.ts` | 8 | Crear |
| `saskesita/tests/contract/buscar-panel.test.ts` | 8 | Crear |
| `saskesita/src/app/panel/_componentes/caja-busqueda.tsx` | 9 | Crear |
| `saskesita/src/app/panel/_componentes/tabla-pedidos-panel.tsx` | 9 | Crear |
| `saskesita/src/app/panel/layout.tsx` | 9 | Modificar: la caja fuera de `#contenido` |
| `saskesita/src/app/panel/buscar/page.tsx` | 9 | Crear |
| `saskesita/tests/unit/caja-busqueda-panel.test.ts` | 9 | Crear |
| `saskesita/tests/unit/panel-buscar-pagina.test.ts` | 9 | Crear |
| `saskesita/src/app/panel/clientes/[id]/page.tsx` | 10 | Crear: la ficha |
| `saskesita/src/app/panel/clientes/page.tsx` | 10 | Modificar: el nombre enlaza a la ficha |
| `saskesita/tests/unit/panel-ficha-clienta.test.ts` | 10 | Crear |
| `saskesita/tests/buscador-panel.dinero.spec.ts` | 11 | Crear: E2E por rol, con axe |
| `saskesita/tests/guardias.publico.spec.ts` | 11 | Modificar: 3 rutas |
| `saskesita/tests/admin-operacion.admin.spec.ts` | 11 | Modificar: una prueba en «Panel · Clientes» |
| `saskesita/tests/README.md` | 12 | Modificar: fila de la 0051 en «Pruebas que corren solas» |
| matriz R15 y `.superpowers/scripts/matriz/cierre-buscador-0051.py` (fuera de git) | 12 | FX-04, PANT-PANEL y FX-16; y las pruebas de D3 en F1/10, P2/5 y PANT-PANEL/18 |
| `.superpowers/scripts/lib-cadena.sh`, `cadena/lecturas.mjs`, `cadena/fijar.mjs`, `aplicar-0051.sh`, `pruebas/probar-aplicar-0051.sh`, `prod/0051/` (fuera de git) | 13 | Producción de la 0051 y su ensayo |

## Interfaces que comparte todo el plan

- SQL (todas `language sql stable security invoker set search_path = ''`; solo `authenticated` las ejecuta; el anónimo recibe `42501 permission denied`; sin el rol, 0 filas):
  - `public.buscar_pedidos_panel(p_q text, p_limite integer default 30) returns table (id uuid, numero text, nombre_destinatario text, email text, telefono text, estado public.estado_pedido, metodo_pago public.metodo_pago, total numeric, creado_en timestamptz)`. Rol: `es_personal('{administradora,auxiliar}')`. Sin `eliminado_en`; `order by creado_en desc, id desc`; tope `least(greatest(coalesce(p_limite, 30), 1), 100)`.
  - `public.buscar_clientas_panel(p_q text, p_limite integer default 30) returns table (id uuid, nombre text, email text, telefono text, creado_en timestamptz, pedidos bigint)`. Rol: `es_administradora()`. `pedidos` = los de su cuenta sin los eliminados.
  - `public.pedidos_de_clienta_panel(p_cliente_id uuid) returns table (id uuid, numero text, nombre_destinatario text, email text, telefono text, estado public.estado_pedido, metodo_pago public.metodo_pago, total numeric, creado_en timestamptz, como_invitada boolean)`. Rol: `es_administradora()`.
- Reglas de búsqueda (iguales en SQL y en TS): número de pedido = `^(SK-?|#)?[0-9]+$` sin importar mayúsculas (como `_pedido_por_numero`); teléfono = solo dígitos, espacios, `(`, `)`, `.`, `+`, `-` y 7 o más dígitos (compara los últimos 10; uno de 7 a 9 dígitos es el final del teléfono); texto = cualquier otra cosa con 2 o más letras o números.
- TS puro (`src/lib/panel/busqueda.ts`): `TOPE_BUSQUEDA = 30`; `limpiarBusqueda(q: string | string[] | undefined): string`; `caracteresUtiles(q: string): number`; `esNumeroDePedido(q: string): boolean`; `digitosDeNumero(q: string): string | null`; `pedidoDestino(q: string, filas: { id: string; numero: string }[]): string | null`; `comoSeRegistro(proveedor: string | null): string`.
- Datos (`src/lib/datos/buscar-panel.ts`): `interface FilaPedidoPanel { id; numero; nombreDestinatario: string | null; email: string | null; telefono: string | null; estado: EstadoPedido; metodoPago: MetodoPago | null; total: number; creadoEn: string; comoInvitada: boolean }`; `interface FilaClientaPanel { id; nombre: string | null; email: string | null; telefono: string | null; creadoEn: string; pedidos: number }`; `filaPedidoPanel(f): FilaPedidoPanel`; `buscarPedidosPanel(q: string): Promise<FilaPedidoPanel[]>` (lanza `buscarPedidosPanel: <mensaje>`); `buscarClientasPanel(q: string): Promise<FilaClientaPanel[]>` (lanza `buscarClientasPanel: <mensaje>`).
- Datos (`src/lib/datos/clientas-admin.ts`): `interface FichaClienta { id; nombre: string | null; email: string | null; telefono: string | null; proveedorLogin: string | null; creadoEn: string; puntos: number; saldoVigente: number; saldos: { monto: number; expiraEn: string | null }[]; direcciones: DireccionRow[] }`; `obtenerFichaClienta(id: string): Promise<FichaClienta | null>` (`22P02` o sin fila → `null`; otro error → lanza `obtenerFichaClienta: …`); `pedidosDeClientaPanel(id: string): Promise<FilaPedidoPanel[]>` (lanza `pedidosDeClientaPanel: …`).
- Componentes: `CajaBusqueda()` (sin props); `TablaPedidosPanel({ pedidos }: { pedidos: FilaPedidoPanel[] })`; el enlace de cada fila se llama `Ver el pedido #<numero sin # al inicio>`.
- Rutas: `/panel/buscar?q=…` (`requiereRol(["administradora","auxiliar"])`), `/panel/clientes/[id]` (`requiereRol(["administradora"])`).

---

### Task 1: `buscar_pedidos_panel` (migración 0051 §1) con sus pruebas de integración

**Files:**
- Create: `saskesita/supabase/migrations/0051_buscador_panel.sql`
- Create: `saskesita/tests/integracion/buscador-panel.test.ts`

**Interfaces:**
- Consumes: `public.es_personal(public.rol_admin[])` (0036:95-107), `public.word_similarity(text,text)` (pg_trgm, 0018), `extensions.unaccent(regdictionary,text)` y el diccionario `extensions.unaccent` (0038), `public.pedidos.eliminado_en` (0017), `public.pendientes_aviso_privacidad(boolean)` (0050, guarda de cadena). Helpers: `crearAdmin`, `comoUsuario`, `comoPostgres`, `enTransaccion`, `limpiarTodo`, `MARCA`, `credencialesPresentes`.
- Produces: `public.buscar_pedidos_panel(p_q text, p_limite integer default 30)` (ver «Interfaces que comparte todo el plan»). Mensajes de las guardas: `Falta la 0050 (pendientes_aviso_privacidad): aplícala antes` y `GUARDA_0051: falta es_personal (0036), es_administradora (0034), pg_trgm, unaccent o pedidos.eliminado_en (0017)`.

- [ ] **Paso 0: el worktree, la rama y la pila**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
git status --short --branch | head -3
npx supabase status | grep -E "API URL|DB URL|Mailpit|Inbucket"
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -X -A -t -c "select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$'"
```

Esperado: `## feat/panel-y-respaldo` sin cambios; la API en `http://127.0.0.1:54331`, la BD en `127.0.0.1:54332`; la última migración `0050`. Si la rama no es `feat/panel-y-respaldo`, hay cambios sin commit o algún puerto es otro, **detente** y avisa.

- [ ] **Paso 1: escribir las pruebas que fallan**

Crear `saskesita/tests/integracion/buscador-panel.test.ts`:

```ts
/**
 * Parte 1 (0051) · El buscador del panel contra la base local (buscar_pedidos_panel,
 * buscar_clientas_panel y pedidos_de_clienta_panel). Cada prueba siembra por SQL dentro de
 * una transacción que se deshace (sin triggers: session_replication_role = replica) y llama
 * a la función con la sesión de una administradora de prueba (comoUsuario). Los datos llevan
 * la MARCA de la corrida, o `L` (la MARCA solo con letras), en el número, el correo o el
 * nombre: las búsquedas que deben dar exactamente lo sembrado los incluyen; las que tienen la
 * forma del diseño («ana lopez») solo revisan lo sembrado (`solo`). Se SALTA sin Supabase local.
 *   npx vitest run --project integracion tests/integracion/buscador-panel.test.ts
 */
import { randomInt } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { comoPostgres, comoUsuario, enTransaccion } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
/** La MARCA solo con letras: una palabra única de la corrida que también pasa por la segunda pasada. */
const L = MARCA.replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)]);

let jefa: UsuarioPrueba;
beforeAll(async () => {
  if (HAY_DB) jefa = await crearAdmin("administradora");
}, 60_000);
afterAll(async () => {
  if (HAY_DB) await limpiarTodo();
});

interface FilaPedido {
  id: string;
  numero: string;
  nombre_destinatario: string | null;
  email: string;
  telefono: string | null;
  estado: string;
  metodo_pago: string | null;
  total: string;
  creado_en: Date;
}

const ids = (filas: { id: string }[]) => filas.map((f) => f.id);
/** Los ids de `filas` que son de `mios`, ordenados: lo demás que tenga la base no estorba. */
const solo = (filas: { id: string }[], mios: string[]) =>
  ids(filas)
    .filter((i) => mios.includes(i))
    .sort();
const orden = (lista: string[]) => [...lista].sort();

/** Siembra como postgres y sin triggers; al terminar, de vuelta a la sesión de la administradora. */
async function sembrar<T>(c: Client, fn: () => Promise<T>): Promise<T> {
  await comoPostgres(c);
  await c.query("set local session_replication_role = replica");
  const r = await fn();
  await c.query("set local session_replication_role = origin");
  await comoUsuario(c, jefa.userId);
  return r;
}

let n = 0;
interface OpcionesPedido {
  numero?: string;
  email?: string;
  nombre?: string;
  telefono?: string | null;
  clienteId?: string | null;
  /** Hace cuántos minutos se creó (0: ahora). */
  minutos?: number;
  eliminado?: boolean;
}
async function pedido(c: Client, o: OpcionesPedido = {}): Promise<string> {
  n += 1;
  const { rows } = await c.query<{ id: string }>(
    `insert into public.pedidos (numero, cliente_id, es_invitado, email, telefono, estado, subtotal, envio_costo,
                                 total, metodo_pago, paqueteria, direccion_envio, creado_en, eliminado_en)
     values ($1, $2::uuid, $2::uuid is null, $3, $4, 'pendiente_pago', 100, 0, 100, 'transferencia_manual',
             'estafeta',
             jsonb_build_object('nombre_destinatario', $5::text, 'calle', 'Calle de Prueba 1', 'ciudad', 'Acapulco',
                                'estado', 'Guerrero', 'cp', '39300'),
             now() - make_interval(mins => $6::int), case when $7::boolean then now() end)
     returning id`,
    [
      o.numero ?? `${MARCA}-b${n}`,
      o.clienteId ?? null,
      o.email ?? `${MARCA}-b${n}@saskesita.test`,
      o.telefono ?? null,
      o.nombre ?? "QA Comprador",
      o.minutos ?? 0,
      o.eliminado ?? false,
    ],
  );
  return rows[0].id;
}

/** 4 dígitos que ningún pedido usa como «SK-0dddd», «SK-dddd» ni «#dddd». */
async function numeroLibre(c: Client): Promise<string> {
  const { rows } = await c.query<{ n: string }>(
    `select g::text as n from generate_series(1000, 9999) g
      where not exists (select 1 from public.pedidos p
                         where p.numero in ('SK-' || lpad(g::text, 5, '0'), 'SK-' || g, '#' || g))
      order by random() limit 1`,
  );
  return rows[0].n;
}

/** 10 dígitos que empiezan con 7 (los de las otras pruebas empiezan con 5). */
const tel10 = () => `7${randomInt(100_000_000, 1_000_000_000)}`;

async function buscarPedidos(c: Client, q: string | null, limite?: number | null): Promise<FilaPedido[]> {
  const r =
    limite === undefined
      ? await c.query<FilaPedido>("select * from public.buscar_pedidos_panel($1::text)", [q])
      : await c.query<FilaPedido>("select * from public.buscar_pedidos_panel($1::text, $2::int)", [q, limite]);
  return r.rows;
}

describe.skipIf(!HAY_DB)("buscar_pedidos_panel (0051)", () => {
  it("número de pedido en sus cuatro formas: SK-00042, sk42, #42 y 42", async () => {
    await enTransaccion(async (c) => {
      const s = await sembrar(c, async () => {
        const dA = await numeroLibre(c);
        const a = await pedido(c, { numero: `SK-0${dA}` });
        const dB = await numeroLibre(c);
        const b = await pedido(c, { numero: `#${dB}` });
        return { a, b, dA, dB };
      });
      for (const q of [`SK-0${s.dA}`, `sk${s.dA}`, `Sk-${s.dA}`, `#${s.dA}`, s.dA, ` sk-0${s.dA} `])
        expect(ids(await buscarPedidos(c, q)), q).toEqual([s.a]);
      for (const q of [`#${s.dB}`, s.dB]) expect(ids(await buscarPedidos(c, q)), q).toEqual([s.b]);
      // Solo ceros no es ningún número; y con forma de número no busca en el texto.
      expect(await buscarPedidos(c, "SK-0000")).toEqual([]);
    });
  });

  it("correo completo, parcial y en mayúsculas", async () => {
    await enTransaccion(async (c) => {
      const correo = `${MARCA}-correo.${L}@saskesita.test`;
      const e = await sembrar(c, () => pedido(c, { email: correo }));
      for (const q of [correo, correo.toUpperCase(), `${MARCA}-correo`, `correo.${L}`, `${MARCA}-CORREO.${L.slice(0, 5)}`])
        expect(ids(await buscarPedidos(c, q)), q).toEqual([e]);
    });
  });

  it("nombre sin acentos o incompleto: «ana lopez» encuentra «Ana María López»", async () => {
    await enTransaccion(async (c) => {
      const [a, d] = await sembrar(c, async () => [
        await pedido(c, { nombre: "Ana María López", email: `${MARCA}-${L}@saskesita.test` }),
        await pedido(c, { nombre: "Ana Lozano", email: `${MARCA}-${L}d@saskesita.test` }),
      ]);
      expect(solo(await buscarPedidos(c, "ana lopez"), [a, d])).toEqual([a]);
      for (const q of [`ana lopez ${L}`, `ANA LÓPEZ ${L}`, `ana lop ${L}`, `maria ${L} lopez`, `lópez, ana ${L}`])
        expect(ids(await buscarPedidos(c, q)), q).toEqual([a]);
      expect(ids(await buscarPedidos(c, `ana ${L}`)).sort()).toEqual(orden([a, d]));
    });
  });

  it("teléfono con espacios, guiones, paréntesis o +52 (los últimos 10 dígitos)", async () => {
    await enTransaccion(async (c) => {
      const t = tel10();
      const [t1, t2] = await sembrar(c, async () => [
        await pedido(c, { telefono: `+52 (${t.slice(0, 3)}) ${t.slice(3, 6)}-${t.slice(6)}` }),
        await pedido(c, { telefono: t }),
      ]);
      for (const q of [
        t,
        `${t.slice(0, 3)} ${t.slice(3, 6)} ${t.slice(6)}`,
        `${t.slice(0, 3)}-${t.slice(3, 6)}-${t.slice(6)}`,
        `(${t.slice(0, 3)}) ${t.slice(3, 6)} ${t.slice(6)}`,
        `${t.slice(0, 3)}.${t.slice(3, 6)}.${t.slice(6)}`,
        `+52 ${t}`,
        `+52 1 ${t}`,
        t.slice(3), // 7 dígitos: el final del teléfono
      ])
        expect(ids(await buscarPedidos(c, q)).sort(), q).toEqual(orden([t1, t2]));
      // 6 dígitos ya no es un teléfono.
      expect(solo(await buscarPedidos(c, t.slice(4)), [t1, t2])).toEqual([]);
    });
  });

  it("un error de dedo en el nombre: la segunda pasada tolerante lo encuentra", async () => {
    await enTransaccion(async (c) => {
      const x = await sembrar(c, () => pedido(c, { nombre: `Ximena ${L} Quintanar` }));
      expect(ids(await buscarPedidos(c, `quintanar ${L}`))).toEqual([x]); // primera pasada
      // Error de dedo (la t junto a la r): word_similarity 0.8, con margen sobre el 0.6 del umbral.
      expect(ids(await buscarPedidos(c, `quintanat ${L}`))).toEqual([x]); // segunda pasada
      // Si la primera pasada encuentra algo, no hay segunda.
      const y = await sembrar(c, () => pedido(c, { nombre: `Ximena ${L} Quintanatzin` }));
      expect(ids(await buscarPedidos(c, `quintanat ${L}`))).toEqual([y]);
    });
  });

  it("la segunda pasada no tolera palabras de menos de 4 letras ni palabras con dígitos", async () => {
    await enTransaccion(async (c) => {
      // Sin esas dos reglas las dos entrarían: word_similarity('ana', ' juliana andrade') da 1
      // («ana» al final de una palabra y «an» al principio de la siguiente) y
      // word_similarity('ximena1909', ' ximena1990') da 0.73.
      const [j, x] = await sembrar(c, async () => [
        await pedido(c, { nombre: `Juliana Andrade ${L}` }),
        await pedido(c, { nombre: `Ximena ${L}`, email: `${MARCA}-ximena1990@saskesita.test` }),
      ]);
      expect(ids(await buscarPedidos(c, `juliana ${L}`))).toEqual([j]);
      expect(await buscarPedidos(c, `ana ${L}`)).toEqual([]); // 3 letras: no se tolera
      expect(ids(await buscarPedidos(c, `ximena1990 ${L}`))).toEqual([x]);
      expect(await buscarPedidos(c, `ximena1909 ${L}`)).toEqual([]); // con dígitos: va exacta
    });
  });

  it("un pedido eliminado no aparece (ni por número, ni por teléfono, ni por texto)", async () => {
    await enTransaccion(async (c) => {
      const t = tel10();
      const s = await sembrar(c, async () => {
        const d = await numeroLibre(c);
        const k = await pedido(c, { numero: `SK-0${d}`, telefono: t, nombre: `Eliminada ${L}`, eliminado: true });
        const vivo = await pedido(c, { nombre: `Viva ${L}` });
        return { d, k, vivo };
      });
      expect(await buscarPedidos(c, `SK-0${s.d}`)).toEqual([]);
      expect(solo(await buscarPedidos(c, t), [s.k])).toEqual([]);
      expect(await buscarPedidos(c, `eliminada ${L}`)).toEqual([]);
      expect(ids(await buscarPedidos(c, L))).toEqual([s.vivo]);
    });
  });

  it("el tope: 30 por omisión, de 1 a 100, los más recientes primero", async () => {
    await enTransaccion(async (c) => {
      await sembrar(c, () =>
        c.query(
          `insert into public.pedidos (numero, email, estado, subtotal, envio_costo, total, metodo_pago, paqueteria,
                                       direccion_envio, creado_en)
           select $1 || '-tope-' || g, $1 || '-tope' || g || '@saskesita.test', 'pendiente_pago', 100, 0, 100,
                  'transferencia_manual', 'estafeta', jsonb_build_object('nombre_destinatario', 'Tope ' || $2::text),
                  now() - make_interval(mins => g)
             from generate_series(1, 105) g`,
          [MARCA, L],
        ),
      );
      const q = `tope ${L}`;
      const numeros = (filas: FilaPedido[]) => filas.map((f) => f.numero);
      const primeros = (k: number) => Array.from({ length: k }, (_, i) => `${MARCA}-tope-${i + 1}`);
      expect(numeros(await buscarPedidos(c, q))).toEqual(primeros(30));
      expect(numeros(await buscarPedidos(c, q, null))).toEqual(primeros(30));
      expect(numeros(await buscarPedidos(c, q, 5))).toEqual(primeros(5));
      expect(numeros(await buscarPedidos(c, q, 0))).toEqual(primeros(1));
      expect(numeros(await buscarPedidos(c, q, -3))).toEqual(primeros(1));
      expect(numeros(await buscarPedidos(c, q, 100))).toEqual(primeros(100));
      expect(numeros(await buscarPedidos(c, q, 1000))).toEqual(primeros(100));
    });
  });

  it("sin texto útil (vacía, una letra o solo signos): nada", async () => {
    await enTransaccion(async (c) => {
      await sembrar(c, () => pedido(c, { nombre: `A ${L}` }));
      for (const q of [null, "", "   ", "a", "é", "¿?", "--"]) expect(await buscarPedidos(c, q), String(q)).toEqual([]);
    });
  });
});
```

- [ ] **Paso 2: correr y ver que fallan**

```bash
npx vitest run --project integracion tests/integracion/buscador-panel.test.ts
```

Esperado: las 8 fallan con `function public.buscar_pedidos_panel(text) does not exist` (o `(text, integer)` en la del tope).

- [ ] **Paso 3: escribir la migración con su §1**

Crear `saskesita/supabase/migrations/0051_buscador_panel.sql` con este contenido exacto (las Tareas 2 y 3 insertan la §2 y la §3 antes de `notify pgrst`):

```sql
-- ============================================================================
-- Saskesita · 0051 · Buscador del panel y ficha de clienta
-- (diseño docs/superpowers/specs/2026-12-23-buscador-correccion-respaldo-design.md, Parte 1)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué (inventario R15, FX-04/0, /1 y /3: hoy la dueña pasa páginas de
-- /panel/pedidos hasta dar con el pedido de quien le escribe por WhatsApp, y no hay
-- forma de ver todo lo que ha comprado una clienta):
-- - §1 · buscar_pedidos_panel(p_q, p_limite): pedidos por número (las mismas formas
--   que _pedido_por_numero: «SK-00042», «sk42», «#42», «42»), por teléfono (7 o más
--   dígitos con espacios, guiones, paréntesis, punto o +52; compara los últimos 10) o
--   por texto (cada palabra, sin acentos ni mayúsculas, como prefijo de una palabra del
--   número, el correo o el nombre de quien recibe; si eso no da nada, una segunda pasada
--   tolerante con word_similarity >= 0.6 para palabras de 4 letras o más, como
--   buscar_catalogo). Sin los eliminados; los más recientes primero; tope 30 (1 a 100).
-- - §2 · buscar_clientas_panel(p_q, p_limite): clientas por teléfono o por texto (nombre
--   y correo), con su número de pedidos (los de su cuenta, sin los eliminados).
-- - §3 · pedidos_de_clienta_panel(p_cliente_id): los pedidos de su cuenta y los de
--   invitada (sin cuenta) con su mismo correo (sin importar mayúsculas) o los mismos
--   últimos 10 dígitos de teléfono, marcados como_invitada. No se juntan en la base.
-- Las tres son SECURITY INVOKER (la RLS de la 0045 decide qué filas lee cada quien) y
-- además piden el rol: la RLS sola dejaría a la clienta ver sus propios pedidos y su
-- fila de clientes, y a la auxiliar su propia fila de clientes. Pedidos: administradora
-- y auxiliar (es_personal); clientas y ficha: solo la administradora (es_administradora).
-- Normalizan en línea (lower + unaccent + todo lo que no es letra o dígito a espacio),
-- sin llamar a normalizar_busqueda por fila: con su `set search_path` no se puede poner
-- en línea y cuesta ~0.2 ms por llamada (5,000 pedidos → 1 s). Es la misma
-- normalización menos las dos reglas del catálogo (1/7 → 1x7 y 25cm → 25 cm).
-- Cuerpo entre $$ (no `begin atomic`): la huella por función del runbook compara
-- md5(prosrc), que con `begin atomic` queda vacío.
-- Sin índices nuevos: con la RLS, LIKE, strpos y word_similarity no son «leakproof» y
-- Postgres no puede usar un índice de expresión para ellos (la prueba de costo,
-- tests/integracion/buscador-panel-costo.test.ts, pide 150 ms o menos con 5,000
-- pedidos y 2,000 clientas). Nuevas: las tres. No redefine ninguna. No toca tablas,
-- índices ni políticas. version_esquema() sigue en 36.
--
-- Reversa: supabase/reversa/reversa-0051.sql
-- Guía: docs/runbooks/antes-de-encender.md §0051
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$ begin
  -- Guarda de cadena (R2): lo que dejó la 0050.
  if to_regprocedure('public.pendientes_aviso_privacidad(boolean)') is null then
    raise exception 'Falta la 0050 (pendientes_aviso_privacidad): aplícala antes';
  end if;
  -- Lo que las tres funciones usan sin redefinir.
  if to_regprocedure('public.es_personal(public.rol_admin[])') is null
     or to_regprocedure('public.es_administradora()') is null
     or to_regprocedure('public.word_similarity(text,text)') is null
     or to_regprocedure('extensions.unaccent(regdictionary,text)') is null
     or not exists (select 1 from pg_ts_dict d
                     where d.dictname = 'unaccent' and d.dictnamespace = 'extensions'::regnamespace)
     or not exists (select 1 from pg_attribute a
                     where a.attrelid = 'public.pedidos'::regclass and a.attname = 'eliminado_en'
                       and not a.attisdropped) then
    raise exception 'GUARDA_0051: falta es_personal (0036), es_administradora (0034), pg_trgm, unaccent o pedidos.eliminado_en (0017)';
  end if;
end $$;

-- ── §1 · Buscar pedidos (administradora y auxiliar) ─────────────────────────
create or replace function public.buscar_pedidos_panel(p_q text, p_limite integer default 30)
returns table (
  id uuid,
  numero text,
  nombre_destinatario text,
  email text,
  telefono text,
  estado public.estado_pedido,
  metodo_pago public.metodo_pago,
  total numeric,
  creado_en timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  with entrada as (
    select btrim(left(coalesce(p_q, ''), 200)) as crudo
     where (select public.es_personal('{administradora,auxiliar}'::public.rol_admin[]))
  ),
  q as (
    select upper(e.crudo) as exacto,
           upper(e.crudo) ~ '^(SK-?|#)?[0-9]+$' as es_numero,
           nullif(ltrim(regexp_replace(e.crudo, '[^0-9]', '', 'g'), '0'), '') as digitos,
           case when e.crudo ~ '^[0-9[:space:]().+-]+$'
                 and length(regexp_replace(e.crudo, '[^0-9]', '', 'g')) >= 7
                then right(regexp_replace(e.crudo, '[^0-9]', '', 'g'), 10) end as tel,
           btrim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, e.crudo)),
                                '[^a-z0-9]+', ' ', 'g')) as norm
      from entrada e
  ),
  palabras as (
    select array_agg(x.t order by x.o) as toks
      from (select u.t, min(u.o) as o
              from q, unnest(string_to_array(q.norm, ' ')) with ordinality as u(t, o)
             where u.t <> ''
             group by u.t
             order by min(u.o)
             limit 6) x
  ),
  docs as materialized (
    select p.id,
           ' ' || btrim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary,
                    concat_ws(' ', p.numero, p.email, p.direccion_envio ->> 'nombre_destinatario'))),
                    '[^a-z0-9]+', ' ', 'g')) as d
      from public.pedidos p, q
     where not q.es_numero and q.tel is null and length(replace(q.norm, ' ', '')) >= 2
       and p.eliminado_en is null
  ),
  estricta as (
    select d.id
      from docs d, palabras w
     where not exists (select 1 from unnest(w.toks) as k(t) where strpos(d.d, ' ' || k.t) = 0)
  ),
  tolerante as (
    select d.id
      from docs d, palabras w
     where not exists (select 1 from estricta)
       and not exists (
         select 1 from unnest(w.toks) as k(t)
          where strpos(d.d, ' ' || k.t) = 0
            and not (length(k.t) >= 4 and k.t !~ '[0-9]' and public.word_similarity(k.t, d.d) >= 0.6))
  ),
  cand as (
    select p.id
      from public.pedidos p, q
     where q.es_numero and q.digitos is not null and p.eliminado_en is null
       and p.numero in (q.exacto, 'SK-' || lpad(q.digitos, greatest(5, length(q.digitos)), '0'), '#' || q.digitos)
    union
    select p.id
      from public.pedidos p, q
     where q.tel is not null and p.eliminado_en is null and p.telefono is not null
       and right(regexp_replace(p.telefono, '[^0-9]', '', 'g'), 10) like ('%' || q.tel)
    union
    select e.id from estricta e
    union
    select t.id from tolerante t
  )
  select p.id, p.numero, p.direccion_envio ->> 'nombre_destinatario', p.email, p.telefono,
         p.estado, p.metodo_pago, p.total, p.creado_en
    from public.pedidos p
   where p.id in (select c.id from cand c)
   order by p.creado_en desc, p.id desc
   limit least(greatest(coalesce(p_limite, 30), 1), 100);
$$;
comment on function public.buscar_pedidos_panel(text, integer) is
  'Buscador del panel (0051): pedidos por número, teléfono o texto (prefijo; si no, word_similarity >= 0.6). Administradora y auxiliar; sin los eliminados; los más recientes primero.';
revoke all on function public.buscar_pedidos_panel(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.buscar_pedidos_panel(text, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
```

- [ ] **Paso 4: aplicarla dos veces seguidas (R6)**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
for i in 1 2; do psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0051_buscador_panel.sql || break; done
```

Esperado: las dos corridas terminan con `NOTIFY` y `COMMIT`, sin `ERROR`.

- [ ] **Paso 5: correr y ver que pasan**

```bash
npx vitest run --project integracion tests/integracion/buscador-panel.test.ts
npx vitest run --project unit tests/unit/errores-codigos-sql.test.ts
```

Esperado: 9 de 9 en la primera; la segunda en verde (la 0051 no agrega códigos). Si «un error de dedo» falla en `quintanat`, revisa con `select public.word_similarity('quintanat', ' x quintanar')` (debe dar 0.8) antes de tocar nada. (Cierre, tarea M: el error de dedo era `quintamar`, que da justo 0.6, sin margen sobre el umbral; y `qin` daba 0.25, así que no probaba la regla de 4 letras: la prueba nueva usa `ana` frente a «Juliana Andrade», que da 1, y `ximena1909` frente a «ximena1990», 0.73.)

- [ ] **Paso 6: commit**

```bash
git add supabase/migrations/0051_buscador_panel.sql tests/integracion/buscador-panel.test.ts
git commit -F - <<'EOF'
feat(0051): buscar_pedidos_panel con sus pruebas de integración

Busca pedidos por número (las formas de _pedido_por_numero), por teléfono (los
últimos 10 dígitos) o por texto (prefijo de palabra sin acentos; si no da nada,
word_similarity >= 0.6), sin los eliminados, los más recientes primero y con
tope de 1 a 100 (30 por omisión). SECURITY INVOKER y además pide el rol
(administradora o auxiliar). Guarda de cadena: la 0050.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 2: `buscar_clientas_panel` (0051 §2) con sus pruebas

**Files:**
- Modify: `saskesita/supabase/migrations/0051_buscador_panel.sql` (insertar la §2 justo antes de la línea `notify pgrst, 'reload schema';`)
- Modify: `saskesita/tests/integracion/buscador-panel.test.ts` (agregar al final del archivo)

**Interfaces:**
- Consumes: `public.es_administradora()` (0034), `public.clientes` (0001), `public.pedidos`; de la Tarea 1: `sembrar`, `pedido`, `tel10`, `ids`, `solo`, `orden`, `L`.
- Produces: `public.buscar_clientas_panel(p_q text, p_limite integer default 30)`; en la prueba, `clienta(c, o)` y `buscarClientas(c, q, limite?)` (los usa la Tarea 3).

- [ ] **Paso 1: escribir las pruebas que fallan**

Agregar al final de `saskesita/tests/integracion/buscador-panel.test.ts`:

```ts
interface FilaClienta {
  id: string;
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  creado_en: Date;
  pedidos: string;
}

let nc = 0;
/** Una clienta sin cuenta de auth (solo la fila de clientes). `null` deja el campo vacío. */
async function clienta(
  c: Client,
  o: { nombre?: string | null; email?: string | null; telefono?: string | null; minutos?: number } = {},
): Promise<string> {
  nc += 1;
  const { rows } = await c.query<{ id: string }>(
    `insert into public.clientes (nombre, email, telefono, creado_en)
     values ($1, $2, $3, now() - make_interval(mins => $4::int)) returning id`,
    [
      o.nombre === undefined ? `Clienta ${L}` : o.nombre,
      o.email === undefined ? `${MARCA}-c${nc}@saskesita.test` : o.email,
      o.telefono ?? null,
      o.minutos ?? 0,
    ],
  );
  return rows[0].id;
}

async function buscarClientas(c: Client, q: string | null, limite?: number | null): Promise<FilaClienta[]> {
  const r =
    limite === undefined
      ? await c.query<FilaClienta>("select * from public.buscar_clientas_panel($1::text)", [q])
      : await c.query<FilaClienta>("select * from public.buscar_clientas_panel($1::text, $2::int)", [q, limite]);
  return r.rows;
}

describe.skipIf(!HAY_DB)("buscar_clientas_panel (0051)", () => {
  it("clientas por nombre, correo y teléfono, con su número de pedidos (sin los eliminados)", async () => {
    await enTransaccion(async (c) => {
      const t = tel10();
      const correo = `${MARCA}-ana.${L}@saskesita.test`;
      const [a, b] = await sembrar(c, async () => {
        const a = await clienta(c, {
          nombre: "Ana María López",
          email: correo,
          telefono: `+52 ${t.slice(0, 3)} ${t.slice(3, 6)} ${t.slice(6)}`,
        });
        const b = await clienta(c, { nombre: `Beatriz ${L}` });
        await pedido(c, { clienteId: a });
        await pedido(c, { clienteId: a });
        await pedido(c, { clienteId: a, eliminado: true });
        return [a, b];
      });
      expect(solo(await buscarClientas(c, "ana lopez"), [a, b])).toEqual([a]);
      for (const q of [
        `ana lopez ${L}`,
        correo,
        correo.toUpperCase(),
        `${MARCA}-ana`,
        t,
        `+52 (${t.slice(0, 3)}) ${t.slice(3, 6)}-${t.slice(6)}`,
        t.slice(3),
        `lopes ana ${L}`, // error de dedo: la segunda pasada
      ])
        expect(ids(await buscarClientas(c, q)), q).toEqual([a]);
      const conL = await buscarClientas(c, L);
      expect(ids(conL).sort()).toEqual(orden([a, b]));
      expect(Number(conL.find((f) => f.id === a)!.pedidos)).toBe(2);
      expect(Number(conL.find((f) => f.id === b)!.pedidos)).toBe(0);
      // Por número de pedido no se buscan clientas.
      expect(await buscarClientas(c, "SK-00001")).toEqual([]);
    });
  });

  it("el tope de clientas: 30 por omisión, las más recientes primero", async () => {
    await enTransaccion(async (c) => {
      await sembrar(c, () =>
        c.query(
          `insert into public.clientes (nombre, email, creado_en)
           select 'Tope ' || $2::text || ' ' || g, $1 || '-ctope' || g || '@saskesita.test',
                  now() - make_interval(mins => g)
             from generate_series(1, 35) g`,
          [MARCA, L],
        ),
      );
      const correos = (filas: FilaClienta[]) => filas.map((f) => f.email);
      const primeras = (k: number) => Array.from({ length: k }, (_, i) => `${MARCA}-ctope${i + 1}@saskesita.test`);
      expect(correos(await buscarClientas(c, `tope ${L}`))).toEqual(primeras(30));
      expect(correos(await buscarClientas(c, `tope ${L}`, 100))).toEqual(primeras(35));
      expect(correos(await buscarClientas(c, `tope ${L}`, 0))).toEqual(primeras(1));
    });
  });
});
```

- [ ] **Paso 2: correr y ver que fallan**

```bash
npx vitest run --project integracion tests/integracion/buscador-panel.test.ts -t "buscar_clientas_panel"
```

Esperado: las 2 fallan con `function public.buscar_clientas_panel(text) does not exist`.

- [ ] **Paso 3: escribir la §2**

En `saskesita/supabase/migrations/0051_buscador_panel.sql`, insertar justo antes de la línea `notify pgrst, 'reload schema';` (dejando una línea en blanco antes y después):

```sql
-- ── §2 · Buscar clientas (solo la administradora) ───────────────────────────
create or replace function public.buscar_clientas_panel(p_q text, p_limite integer default 30)
returns table (
  id uuid,
  nombre text,
  email text,
  telefono text,
  creado_en timestamptz,
  pedidos bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with entrada as (
    select btrim(left(coalesce(p_q, ''), 200)) as crudo
     where (select public.es_administradora())
  ),
  q as (
    select upper(e.crudo) ~ '^(SK-?|#)?[0-9]+$' as es_numero,
           case when e.crudo ~ '^[0-9[:space:]().+-]+$'
                 and length(regexp_replace(e.crudo, '[^0-9]', '', 'g')) >= 7
                then right(regexp_replace(e.crudo, '[^0-9]', '', 'g'), 10) end as tel,
           btrim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, e.crudo)),
                                '[^a-z0-9]+', ' ', 'g')) as norm
      from entrada e
  ),
  palabras as (
    select array_agg(x.t order by x.o) as toks
      from (select u.t, min(u.o) as o
              from q, unnest(string_to_array(q.norm, ' ')) with ordinality as u(t, o)
             where u.t <> ''
             group by u.t
             order by min(u.o)
             limit 6) x
  ),
  docs as materialized (
    select c.id,
           ' ' || btrim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary,
                    concat_ws(' ', c.nombre, c.email))), '[^a-z0-9]+', ' ', 'g')) as d
      from public.clientes c, q
     where not q.es_numero and q.tel is null and length(replace(q.norm, ' ', '')) >= 2
  ),
  estricta as (
    select d.id
      from docs d, palabras w
     where not exists (select 1 from unnest(w.toks) as k(t) where strpos(d.d, ' ' || k.t) = 0)
  ),
  tolerante as (
    select d.id
      from docs d, palabras w
     where not exists (select 1 from estricta)
       and not exists (
         select 1 from unnest(w.toks) as k(t)
          where strpos(d.d, ' ' || k.t) = 0
            and not (length(k.t) >= 4 and k.t !~ '[0-9]' and public.word_similarity(k.t, d.d) >= 0.6))
  ),
  cand as (
    select c.id
      from public.clientes c, q
     where q.tel is not null and c.telefono is not null
       and right(regexp_replace(c.telefono, '[^0-9]', '', 'g'), 10) like ('%' || q.tel)
    union
    select e.id from estricta e
    union
    select t.id from tolerante t
  )
  select c.id, c.nombre, c.email, c.telefono, c.creado_en,
         (select count(*) from public.pedidos p where p.cliente_id = c.id and p.eliminado_en is null)
    from public.clientes c
   where c.id in (select x.id from cand x)
   order by c.creado_en desc, c.id desc
   limit least(greatest(coalesce(p_limite, 30), 1), 100);
$$;
comment on function public.buscar_clientas_panel(text, integer) is
  'Buscador del panel (0051): clientas por teléfono o texto (nombre y correo), con su número de pedidos. Solo la administradora.';
revoke all on function public.buscar_clientas_panel(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.buscar_clientas_panel(text, integer) to authenticated;
```

- [ ] **Paso 4: aplicarla dos veces seguidas (R6)**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
for i in 1 2; do psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0051_buscador_panel.sql || break; done
```

Esperado: dos veces `COMMIT` sin `ERROR`.

- [ ] **Paso 5: correr y ver que pasan**

```bash
npx vitest run --project integracion tests/integracion/buscador-panel.test.ts
```

Esperado: 11 de 11 (la Tarea 1 quedó con 9 en el cierre, tarea M).

- [ ] **Paso 6: commit**

```bash
git add supabase/migrations/0051_buscador_panel.sql tests/integracion/buscador-panel.test.ts
git commit -F - <<'EOF'
feat(0051): buscar_clientas_panel con sus pruebas de integración

Clientas por teléfono (los últimos 10 dígitos) o por texto sobre nombre y
correo (prefijo; si no, word_similarity >= 0.6), con su número de pedidos de
la cuenta sin los eliminados. Solo la administradora; las más recientes
primero, con tope de 1 a 100.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 3: `pedidos_de_clienta_panel` (0051 §3) con sus pruebas

**Files:**
- Modify: `saskesita/supabase/migrations/0051_buscador_panel.sql` (insertar la §3 justo antes de `notify pgrst, 'reload schema';`)
- Modify: `saskesita/tests/integracion/buscador-panel.test.ts` (agregar al final)

**Interfaces:**
- Consumes: `public.es_administradora()`, `public.clientes`, `public.pedidos`; de las Tareas 1 y 2: `sembrar`, `pedido`, `clienta`, `tel10`, `ids`, `FilaPedido`.
- Produces: `public.pedidos_de_clienta_panel(p_cliente_id uuid)`. La migración queda completa: sus tres cuerpos tienen los md5 `0dba058a847296bab940abb47160fdb1` (buscar_pedidos_panel), `9c7d4fcad52505f4e6e5feac20a7f73b` (buscar_clientas_panel) y `0872978a93d4d7ea950d101d46939c69` (pedidos_de_clienta_panel), que usa la Tarea 6.

- [ ] **Paso 1: escribir las pruebas que fallan**

Agregar al final de `saskesita/tests/integracion/buscador-panel.test.ts`:

```ts
interface FilaFicha extends FilaPedido {
  como_invitada: boolean;
}
async function ficha(c: Client, id: string): Promise<FilaFicha[]> {
  return (await c.query<FilaFicha>("select * from public.pedidos_de_clienta_panel($1::uuid)", [id])).rows;
}

describe.skipIf(!HAY_DB)("pedidos_de_clienta_panel (0051)", () => {
  it("ficha: los de su cuenta y los de invitada por correo o teléfono, sin los de otra cuenta con el mismo teléfono", async () => {
    await enTransaccion(async (c) => {
      const t = tel10();
      const correo = `${MARCA}-carla.${L}@saskesita.test`;
      const r = await sembrar(c, async () => {
        const carla = await clienta(c, {
          nombre: `Carla ${L}`,
          email: correo,
          telefono: `(${t.slice(0, 3)}) ${t.slice(3, 6)} ${t.slice(6)}`,
        });
        const otra = await clienta(c, { nombre: `Otra ${L}`, telefono: t });
        return {
          carla,
          otra,
          cuenta: await pedido(c, { clienteId: carla, minutos: 30 }),
          porCorreo: await pedido(c, { email: ` ${correo.toUpperCase()} `, minutos: 20 }),
          porTelefono: await pedido(c, { telefono: `+52 1 ${t}`, minutos: 10 }),
          deOtra: await pedido(c, { clienteId: otra, telefono: t, minutos: 5 }),
          ajeno: await pedido(c, { telefono: tel10(), minutos: 3 }),
          eliminado: await pedido(c, { email: correo, eliminado: true }),
        };
      });
      const f = await ficha(c, r.carla);
      expect(ids(f)).toEqual([r.porTelefono, r.porCorreo, r.cuenta]);
      expect(f.map((x) => x.como_invitada)).toEqual([true, true, false]);
      // La otra cuenta con el mismo teléfono: el suyo y el de invitada con ese teléfono, nunca el de Carla.
      expect(ids(await ficha(c, r.otra))).toEqual([r.deOtra, r.porTelefono]);
    });
  });

  it("ficha: una clienta sin correo ni teléfono solo trae los de su cuenta; un id que no existe, nada", async () => {
    await enTransaccion(async (c) => {
      const r = await sembrar(c, async () => {
        const sola = await clienta(c, { nombre: `Sola ${L}`, email: null, telefono: null });
        const corta = await clienta(c, { nombre: `Corta ${L}`, email: "  ", telefono: "12345" });
        const vacia = await clienta(c, { nombre: `Vacía ${L}`, email: "", telefono: "" });
        return {
          sola,
          corta,
          vacia,
          deSola: await pedido(c, { clienteId: sola }),
          deCorta: await pedido(c, { clienteId: corta }),
          deVacia: await pedido(c, { clienteId: vacia }),
          invitada: await pedido(c, { email: `${MARCA}-x${L}@saskesita.test` }),
          // El mismo teléfono corto que Corta: con menos de 10 dígitos no se junta.
          conLaMismaCola: await pedido(c, { telefono: "12345" }),
          // Sin dígitos en el teléfono y con el correo en blanco: un dato vacío tampoco junta.
          sinDatos: await pedido(c, { telefono: "sin dato", email: "  " }),
        };
      });
      expect(ids(await ficha(c, r.sola))).toEqual([r.deSola]);
      expect(ids(await ficha(c, r.corta))).toEqual([r.deCorta]);
      expect(ids(await ficha(c, r.vacia))).toEqual([r.deVacia]);
      expect(await ficha(c, "00000000-0000-4000-8000-000000000000")).toEqual([]);
    });
  });
});
```

- [ ] **Paso 2: correr y ver que fallan**

```bash
npx vitest run --project integracion tests/integracion/buscador-panel.test.ts -t "pedidos_de_clienta_panel"
```

Esperado: las 2 fallan con `function public.pedidos_de_clienta_panel(uuid) does not exist`.

- [ ] **Paso 3: escribir la §3**

En `saskesita/supabase/migrations/0051_buscador_panel.sql`, insertar justo antes de `notify pgrst, 'reload schema';` (una línea en blanco antes y después):

```sql
-- ── §3 · Los pedidos de una clienta, para su ficha (solo la administradora) ─
create or replace function public.pedidos_de_clienta_panel(p_cliente_id uuid)
returns table (
  id uuid,
  numero text,
  nombre_destinatario text,
  email text,
  telefono text,
  estado public.estado_pedido,
  metodo_pago public.metodo_pago,
  total numeric,
  creado_en timestamptz,
  como_invitada boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  with c as (
    select cl.id,
           nullif(lower(btrim(cl.email)), '') as email,
           case when length(regexp_replace(coalesce(cl.telefono, ''), '[^0-9]', '', 'g')) >= 10
                then right(regexp_replace(cl.telefono, '[^0-9]', '', 'g'), 10) end as tel10
      from public.clientes cl
     where cl.id = p_cliente_id
       and (select public.es_administradora())
  )
  select p.id, p.numero, p.direccion_envio ->> 'nombre_destinatario', p.email, p.telefono,
         p.estado, p.metodo_pago, p.total, p.creado_en, p.cliente_id is null
    from public.pedidos p, c
   where p.eliminado_en is null
     and (p.cliente_id = c.id
          or (p.cliente_id is null
              and ((c.email is not null and lower(btrim(p.email)) = c.email)
                   or (c.tel10 is not null and p.telefono is not null
                       and right(regexp_replace(p.telefono, '[^0-9]', '', 'g'), 10) = c.tel10))))
   order by p.creado_en desc, p.id desc;
$$;
comment on function public.pedidos_de_clienta_panel(uuid) is
  'Ficha de clienta (0051): los pedidos de su cuenta y los de invitada con su mismo correo o los mismos últimos 10 dígitos de teléfono (como_invitada). Solo la administradora.';
revoke all on function public.pedidos_de_clienta_panel(uuid) from public, anon, authenticated, service_role;
grant execute on function public.pedidos_de_clienta_panel(uuid) to authenticated;
```

- [ ] **Paso 4: aplicarla dos veces y revisar los md5 de los cuerpos**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
for i in 1 2; do psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0051_buscador_panel.sql || break; done
python3 - <<'PY'
import hashlib, re
sql = open('supabase/migrations/0051_buscador_panel.sql', encoding='utf-8').read()
for n in ('buscar_pedidos_panel', 'buscar_clientas_panel', 'pedidos_de_clienta_panel'):
    i = [m.start() for m in re.finditer(r'create (or replace )?function public\.' + n + r'\(', sql)][-1]
    a = sql.index('$$', i) + 2
    print(n, hashlib.md5(sql[a:sql.index('$$', a)].encode()).hexdigest())
PY
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -X -A -t -c "select proname, md5(prosrc) from pg_proc where proname in ('buscar_pedidos_panel','buscar_clientas_panel','pedidos_de_clienta_panel') order by 1"
```

Esperado: dos veces `COMMIT`; python y psql dan los mismos tres md5: `buscar_pedidos_panel 0dba058a847296bab940abb47160fdb1`, `buscar_clientas_panel 9c7d4fcad52505f4e6e5feac20a7f73b`, `pedidos_de_clienta_panel 0872978a93d4d7ea950d101d46939c69`. Si python y psql coinciden entre sí pero no con estos, anota los que salieron: la Tarea 6 usa los reales (su prueba los compara con el archivo).

- [ ] **Paso 5: correr y ver que pasan**

```bash
npx vitest run --project integracion tests/integracion/buscador-panel.test.ts
```

Esperado: 13 de 13 (la Tarea 1 quedó con 9 en el cierre, tarea M).

- [ ] **Paso 6: commit**

```bash
git add supabase/migrations/0051_buscador_panel.sql tests/integracion/buscador-panel.test.ts
git commit -F - <<'EOF'
feat(0051): pedidos_de_clienta_panel para la ficha de clienta

Los pedidos de su cuenta y los de invitada con su mismo correo (sin importar
mayúsculas ni espacios) o los mismos últimos 10 dígitos de teléfono, marcados
como_invitada; nunca los de otra cuenta con el mismo teléfono. Una clienta sin
correo ni teléfono de 10 dígitos solo trae los suyos. Solo la administradora.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 4: Por la API y por rol (RLS) y el costo con 5,000 pedidos

**Files:**
- Create: `saskesita/tests/rls/buscador-panel.test.ts`
- Create: `saskesita/tests/integracion/buscador-panel-costo.test.ts`

**Interfaces:**
- Consumes: las tres funciones (Tareas 1–3); `crearAdmin`, `crearUsuario`, `anonimo`, `limpiarTodo`, `DB_URL` (`tests/helpers/limpieza.ts`), `comoUsuario`, `enTransaccion`.
- Produces: nada que use otra tarea; los títulos de las pruebas los usa la matriz (Tarea 12).

Son pruebas de caracterización: las funciones ya existen, así que pasan a la primera. Para ver que sí detectan un error, el Paso 3 da permiso al anónimo a propósito y la prueba debe fallar.

- [ ] **Paso 1: la prueba por la API, con la sesión de cada rol**

Crear `saskesita/tests/rls/buscador-panel.test.ts`:

```ts
/**
 * Parte 1 (0051) · RLS del buscador del panel por la API (PostgREST), con la sesión de cada rol: la
 * administradora encuentra pedidos y clientas y abre la ficha; la auxiliar, solo pedidos; el almacén y la
 * clienta reciben 0 filas (ni sus propios pedidos ni su fila: las funciones piden el rol además de la RLS);
 * el anónimo no puede llamarlas (42501). La siembra va con commit (la API lee en su propia transacción) y
 * la borra limpiarTodo por la MARCA. Se SALTA sin Supabase local.
 *   npx vitest run --project rls tests/rls/buscador-panel.test.ts
 */
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonimo, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const L = MARCA.replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)]);

/** Siembra con commit y sin triggers (réplica). */
async function sembrar(texto: string, params: unknown[]): Promise<{ id: string }[]> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    const { rows } = await c.query<{ id: string }>(texto, params);
    await c.query("commit");
    return rows;
  } finally {
    await c.end();
  }
}

interface Respuesta {
  data: unknown;
  error: { code?: string; message: string } | null;
}
function ids(r: Respuesta): string[] {
  expect(r.error, r.error?.message).toBeNull();
  return ((r.data ?? []) as { id: string }[]).map((f) => f.id);
}

describe.skipIf(!HAY_DB)("RLS · buscador del panel (0051)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let alm: UsuarioPrueba;
  let clienta: UsuarioPrueba;
  let pedidoId: string;

  beforeAll(async () => {
    jefa = await crearAdmin("administradora");
    aux = await crearAdmin("auxiliar");
    alm = await crearAdmin("almacen");
    clienta = await crearUsuario();
    const [p] = await sembrar(
      `insert into public.pedidos (numero, cliente_id, es_invitado, email, estado, subtotal, envio_costo, total,
                                   metodo_pago, paqueteria, direccion_envio)
       values ($1, $2, false, $3, 'pendiente_pago', 100, 0, 100, 'transferencia_manual', 'estafeta',
               jsonb_build_object('nombre_destinatario', $4::text))
       returning id`,
      [`${MARCA}-rls`, clienta.clienteId, clienta.email, `Rls ${L}`],
    );
    pedidoId = p.id;
  }, 60_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const pedidos = (u: UsuarioPrueba) => u.sb.rpc("buscar_pedidos_panel", { p_q: `rls ${L}` });
  // El correo de la clienta: «…-u3@…» (u0 a u2 son el personal): solo su fila.
  const clientas = (u: UsuarioPrueba) => u.sb.rpc("buscar_clientas_panel", { p_q: clienta.email });
  const ficha = (u: UsuarioPrueba) => u.sb.rpc("pedidos_de_clienta_panel", { p_cliente_id: clienta.clienteId });

  it("la administradora encuentra pedidos y clientas y abre la ficha", async () => {
    expect(ids(await pedidos(jefa))).toEqual([pedidoId]);
    expect(ids(await clientas(jefa))).toEqual([clienta.clienteId]);
    const f = await ficha(jefa);
    expect(ids(f)).toEqual([pedidoId]);
    expect((f.data as { como_invitada: boolean }[])[0].como_invitada).toBe(false);
  });

  it("la auxiliar encuentra pedidos pero 0 clientas y 0 pedidos en la ficha", async () => {
    expect(ids(await pedidos(aux))).toEqual([pedidoId]);
    expect(ids(await clientas(aux))).toEqual([]);
    expect(ids(await ficha(aux))).toEqual([]);
  });

  it("el almacén recibe 0 pedidos, 0 clientas y 0 en la ficha", async () => {
    expect(ids(await pedidos(alm))).toEqual([]);
    expect(ids(await clientas(alm))).toEqual([]);
    expect(ids(await ficha(alm))).toEqual([]);
  });

  it("la clienta recibe 0, ni sus propios pedidos ni su fila", async () => {
    expect(ids(await pedidos(clienta))).toEqual([]);
    expect(ids(await clientas(clienta))).toEqual([]);
    expect(ids(await ficha(clienta))).toEqual([]);
  });

  it("el anónimo no puede llamarlas (permiso denegado, 42501)", async () => {
    const sb = anonimo();
    for (const r of [
      await sb.rpc("buscar_pedidos_panel", { p_q: `rls ${L}` }),
      await sb.rpc("buscar_clientas_panel", { p_q: clienta.email }),
      await sb.rpc("pedidos_de_clienta_panel", { p_cliente_id: clienta.clienteId }),
    ]) {
      expect(r.error?.code).toBe("42501");
      expect(r.error?.message ?? "").toMatch(/permission denied/i);
    }
  });
});
```

- [ ] **Paso 2: correrla**

```bash
npx vitest run --project rls tests/rls/buscador-panel.test.ts
```

Esperado: 5 de 5 (caracterización).

- [ ] **Paso 3: ver que detecta un permiso de más, y dejarlo como estaba**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -c "grant execute on function public.buscar_pedidos_panel(text, integer) to anon"
npx vitest run --project rls tests/rls/buscador-panel.test.ts -t "el anónimo"
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0051_buscador_panel.sql
npx vitest run --project rls tests/rls/buscador-panel.test.ts -t "el anónimo"
```

Esperado: la primera corrida falla en el mensaje (`expected 'permission denied for function es_personal' to match /permission denied for function buscar_pedidos_panel\b/i`): con el permiso de más, el anónimo pasa la primera puerta y topa con `es_personal`, que tampoco puede ejecutar; por eso la prueba exige que el 42501 nombre la función llamada. La 0051 otra vez quita el permiso (`revoke all … from … anon`) y la segunda pasa. (Corregido por el orquestador el 2026-12-23: la versión anterior de la prueba solo pedía «permission denied» y no fallaba.)

- [ ] **Paso 4: la prueba de costo**

Crear `saskesita/tests/integracion/buscador-panel-costo.test.ts`:

```ts
/**
 * Parte 1 (0051) · Costo del buscador del panel (diseño: «Sin índices nuevos. Una prueba de costo siembra
 * 5,000 pedidos y 2,000 clientas y exige menos de 150 ms por búsqueda»). La siembra va por SQL dentro de
 * una transacción que se deshace (sin triggers): 2,000 clientas y 5,000 pedidos con nombres de 12 nombres
 * por 12 apellidos con acentos, la mitad de las clientas con teléfono, dos de cada cinco pedidos de una
 * cuenta y dos de cada tres con teléfono. Antes de medir se comprueba que las búsquedas sí encuentran (y que
 * la de «sin resultados» recorre las dos pasadas): si no, el tiempo no demostraría nada. Mide el tiempo de la
 * base (`Execution Time` de EXPLAIN ANALYZE, con la sesión de una administradora: con la RLS), la mediana
 * de 7 tras calentar; si una ronda pasa del tope se repite hasta 3 rondas y vale la mejor (como
 * tareas-hoy-rendimiento.test.ts). Se SALTA sin Supabase local.
 *   npx vitest run --project integracion tests/integracion/buscador-panel-costo.test.ts
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { comoUsuario, enTransaccion } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const TOPE_MS = 150;
const NOMBRES = "array['Ana','María','José','Sofía','Valeria','Lucía','Jorge','Luis','Carmen','Fernanda','Ximena','Daniela']";
const APELLIDOS =
  "array['López','García','Hernández','Martínez','Sánchez','Pérez','Flores','Ramírez','Cruz','Gómez','Díaz','Reyes']";
/** El nombre de la fila g: uno de 12 nombres por uno de 12 apellidos. */
const nombre = `(${NOMBRES})[1 + g % 12] || ' ' || (${APELLIDOS})[1 + (g / 12) % 12]`;

async function sembrar(c: Client): Promise<string> {
  await c.query("set local session_replication_role = replica");
  await c.query(
    `insert into public.clientes (nombre, email, telefono, creado_en)
     select ${nombre}, $1 || '-costo' || g || '@saskesita.test',
            case when g % 2 = 0 then (7000000000 + g)::text end, now() - make_interval(mins => g)
       from generate_series(1, 2000) g`,
    [MARCA],
  );
  await c.query(
    `with cl as (
       select c.id, row_number() over (order by c.creado_en desc, c.id) as n
         from public.clientes c where c.email like $1 || '-costo%'
     )
     insert into public.pedidos (numero, cliente_id, es_invitado, email, telefono, estado, subtotal, envio_costo,
                                 total, metodo_pago, paqueteria, direccion_envio, creado_en)
     select $1 || '-costo-' || g, case when g % 5 < 2 then cl.id end, g % 5 >= 2,
            $1 || '-costop' || g || '@saskesita.test',
            case when g % 3 <> 0 then '+52 ' || (7000000000 + g)::text end,
            'pendiente_pago', 100, 0, 100, 'transferencia_manual', 'estafeta',
            jsonb_build_object('nombre_destinatario', ${nombre}, 'calle', 'Calle de Prueba 1', 'ciudad', 'Acapulco',
                               'estado', 'Guerrero', 'cp', '39300'),
            now() - make_interval(mins => g)
       from generate_series(1, 5000) g
       join cl on cl.n = 1 + g % 2000`,
    [MARCA],
  );
  await c.query("set local session_replication_role = origin");
  // La clienta 2 tiene teléfono (7000000002) y el pedido 2 es de invitada con ese teléfono: su ficha usa las
  // dos ramas (la cuenta y la invitada).
  const { rows } = await c.query<{ id: string }>("select id from public.clientes where email = $1", [
    `${MARCA}-costo2@saskesita.test`,
  ]);
  return rows[0].id;
}

/** Las medianas (ms) de cada ronda de 7: hasta 3 rondas, se detiene en cuanto una cumple. */
async function medir(c: Client, sql: string): Promise<number[]> {
  await c.query(sql); // calentar
  const porRonda: number[] = [];
  for (let ronda = 0; ronda < 3 && !(Math.min(...porRonda) <= TOPE_MS); ronda++) {
    const tiempos: number[] = [];
    for (let i = 0; i < 7; i++) {
      const { rows } = await c.query<{ "QUERY PLAN": { "Execution Time": number }[] }>(
        `explain (analyze, timing off, format json) ${sql}`,
      );
      tiempos.push(rows[0]["QUERY PLAN"][0]["Execution Time"]);
    }
    porRonda.push(tiempos.sort((a, b) => a - b)[3]);
  }
  return porRonda;
}

describe.skipIf(!HAY_DB)("buscador del panel · costo (0051)", () => {
  let jefa: UsuarioPrueba;
  beforeAll(async () => {
    jefa = await crearAdmin("administradora");
  }, 60_000);
  afterAll(async () => {
    await limpiarTodo();
  });

  it("cada búsqueda responde en 150 ms o menos con 5,000 pedidos y 2,000 clientas", async () => {
    const resultados = await enTransaccion(async (c) => {
      const clientaId = await sembrar(c);
      await comoUsuario(c, jefa.userId);
      const ficha = `select * from public.pedidos_de_clienta_panel('${clientaId}')`;
      const cuantas = async (sql: string) =>
        Number((await c.query<{ n: string }>(`select count(*) as n from (${sql}) x`)).rows[0].n);
      // Lo sembrado se ve con la sesión de la administradora y las búsquedas sí encuentran.
      expect(await cuantas(`select 1 from public.pedidos where numero like '${MARCA}-costo-%'`)).toBe(5000);
      expect(await cuantas("select * from public.buscar_pedidos_panel('ana lopez', 100)")).toBeGreaterThanOrEqual(30);
      expect(await cuantas("select * from public.buscar_pedidos_panel('valeria florez')")).toBeGreaterThanOrEqual(1);
      expect(await cuantas("select * from public.buscar_pedidos_panel('700 000 1234')")).toBeGreaterThanOrEqual(1);
      expect(await cuantas("select * from public.buscar_pedidos_panel('zqxjw qpvmk')")).toBe(0);
      expect(await cuantas("select * from public.buscar_clientas_panel('sofia sanches')")).toBeGreaterThanOrEqual(1);
      expect(await cuantas(ficha)).toBeGreaterThanOrEqual(1);
      const casos: [string, string][] = [
        ["número de pedido", "select * from public.buscar_pedidos_panel('SK-04242')"],
        ["teléfono", "select * from public.buscar_pedidos_panel('700 000 1234')"],
        ["nombre («ana lopez»)", "select * from public.buscar_pedidos_panel('ana lopez')"],
        ["correo parcial", `select * from public.buscar_pedidos_panel('${MARCA}-costop12')`],
        ["error de dedo (segunda pasada)", "select * from public.buscar_pedidos_panel('valeria florez')"],
        ["sin resultados (las dos pasadas)", "select * from public.buscar_pedidos_panel('zqxjw qpvmk')"],
        ["clientas («jose garcia»)", "select * from public.buscar_clientas_panel('jose garcia')"],
        ["clientas con error de dedo", "select * from public.buscar_clientas_panel('sofia sanches')"],
        ["ficha de clienta", ficha],
      ];
      const salida: { caso: string; rondas: number[] }[] = [];
      for (const [caso, sql] of casos) salida.push({ caso, rondas: await medir(c, sql) });
      return salida;
    });
    const resumen = resultados.map((r) => `${r.caso}: ${r.rondas.map((m) => m.toFixed(1)).join(", ")} ms`).join("; ");
    expect(
      resultados.filter((r) => Math.min(...r.rondas) > TOPE_MS).map((r) => r.caso),
      resumen,
    ).toEqual([]);
  }, 300_000);
});
```

- [ ] **Paso 5: correrla**

```bash
npx vitest run --project integracion tests/integracion/buscador-panel-costo.test.ts
```

Esperado: 1 de 1. Anota en el informe de la tarea las medianas de cada caso: el mensaje sale solo si falla, así que para verlas corre además `npx vitest run --project integracion tests/integracion/buscador-panel-costo.test.ts --reporter=verbose` y, si no se imprimen, cambia por un momento `TOPE_MS` a `0`, córrela, copia la lista del mensaje y regrésalo a `150` (sin commit de ese cambio).

Si algún caso pasa de 150 ms en las 3 rondas: **no** subas el tope ni bajes las filas. Detente y avisa al orquestador con las medianas de cada caso. El diseño dice que entonces va un índice de expresión en la misma migración, pero con la RLS (funciones `SECURITY INVOKER`) Postgres no usa índices para `LIKE`, `strpos` ni `word_similarity` (no son *leakproof*); la alternativa (funciones `SECURITY DEFINER` con la misma revisión del rol y un índice GIN de trigramas) cambia la seguridad y la decide el usuario.

- [ ] **Paso 6: commit**

```bash
git add tests/rls/buscador-panel.test.ts tests/integracion/buscador-panel-costo.test.ts
git commit -F - <<'EOF'
test(0051): el buscador por la API con cada rol y su costo con 5,000 pedidos

La administradora encuentra pedidos y clientas; la auxiliar solo pedidos; el
almacén y la clienta reciben 0 filas y el anónimo, permiso denegado (42501).
Cada búsqueda (número, teléfono, nombre, correo parcial, las dos pasadas,
clientas y ficha) responde en 150 ms o menos con 5,000 pedidos y 2,000
clientas sembrados, con la RLS de la administradora.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 5: `reversa-0051.sql` con su prueba (ciclo H0/H1 y guardas) — HECHA (`644cab2`, comprobada en la tarea A)

> **Hecha en la corrección de D3 (ronda 1, 2026-12-24),** en el commit `644cab2` (`fix(d3): «Enviados sin entregar» va dentro de la 0051 …`). «Enviados sin entregar» con una sola regla (decisión del usuario del 2026-12-23) iba en una 0053 que no estaba en el plan de producción (diseño, «Producción»: solo la 0051 y la 0052); se metió en la 0051 (§4 a §6) y su reversa tenía que existir ya. Lo que quedó en la rama:
>
> - `saskesita/supabase/reversa/reversa-0051.sql` (era `reversa-0053.sql`, más las tres `drop` del buscador que este plan traía en su Paso 3): devuelve `tareas_hoy` a la de la 0049 (copia literal, con su comentario y sus permisos) y quita las cinco funciones (`enviados_sin_entregar_panel`, `_enviados_sin_entregar`, `pedidos_de_clienta_panel`, `buscar_clientas_panel` y `buscar_pedidos_panel`). Nada la detiene; re-ejecutable.
> - `saskesita/tests/integracion/reversa-0051.test.ts`: la prueba que este plan traía, con estos cambios. La forma pide las cinco funciones creadas, `tareas_hoy` redefinida y las cinco `drop`, y que la única `create` de la reversa sea `tareas_hoy`. Se suman las de D3: la `tareas_hoy` de la reversa es la de la 0049, literal; la de la 0051 es la de la 0049 salvo su cola `enviados_sin_entregar`; la regla trae el `from` y el `where` de antes, línea por línea; y el ciclo H0/H1 de `tareas_hoy` y las dos nuevas, con sus permisos. La de las guardas suma `_mas_dias_habiles` y otra `tareas_hoy` (`GUARDA_0051: tareas_hoy no es la de la 0049`) y **no** renombra el diccionario `unaccent`: es de `supabase_admin` y `postgres` no puede (`must be owner of text search dictionary unaccent`), ni dentro de una transacción.
> - `saskesita/tests/helpers/reversas.ts`: `sin0051` (antes `sin0053`), que `sin0050` corre primero.
>
> Quien llegue a esta tarea **no escribe nada**: solo comprueba con el Paso 1.
>
> **Comprobada en la tarea A (2026-12-24),** contra lo que pedía esta tarea antes de D3 (`23f9946`):
>
> - **Forma.** La 0051 crea las tres del buscador y las dos de D3 y redefine `tareas_hoy`; la reversa quita cada una de las cinco con su `drop function if exists` y su única `create` es `tareas_hoy`; ninguna de las dos toca políticas, tablas ni índices; `begin;` y `commit;` en su propia línea, los dos `set local` y `notify pgrst`. Completa.
> - **Ciclo H0/H1/H0.** El del buscador, igual al que traía esta tarea (funciones, `security invoker`, permisos de `anon`, `authenticated` y `service_role`, políticas de `pedidos` y `clientes`, `version_esquema()` en 36), y el de D3. Al de D3 le faltaba el `anon` de `_enviados_sin_entregar()` (esta tarea pedía los tres roles en cada función que crea la 0051): lo suma `2504375`. Con la revocación quitada solo en memoria y la pila armada con esa 0051, la prueba de antes pasaba y la nueva falla en esa línea.
> - **Guardas.** Sin la 0050 («Falta la 0050»), sin `es_personal`, sin `es_administradora`, sin `pedidos.eliminado_en` (`GUARDA_0051`), más las de D3 (`_mas_dias_habiles` y otra `tareas_hoy`). **Falta solo el caso del diccionario `unaccent`** (y no hay uno de `word_similarity`): los dos son de `supabase_admin` y `postgres` no los puede renombrar (`must be owner of text search dictionary unaccent`), ni en una transacción que se deshace. Esa rama de la guarda sigue en la 0051 sin prueba que la rompa; la previa a del runbook (Tarea 6) la lee igual en producción.
> - **Conteos.** El Paso 1 dio, en la pila local: `0|2a7c51ce84a3b989343b0b94195b5a1c` después de la reversa (dos veces, la segunda con los `NOTICE … does not exist, skipping`), `5|cbc2fd2f26a5c01cc76e0f0d350ef5ae` después de la 0051 (dos veces), 4 en verde y 3 saltadas sin `PRUEBA_ENCENDIDO`, y 7 de 7 con `PRUEBA_ENCENDIDO=1`. La línea nueva no cambia los conteos.

**Files:** ninguno (ya están en la rama).

- [x] **Paso 1: la reversa dos veces, la 0051 dos veces (R6), y las pruebas**

```bash
export PATH="/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:$PATH"
DB="postgresql://postgres:postgres@127.0.0.1:54332/postgres"
CUENTA="select count(*) || '|' || (select md5(prosrc) from pg_proc where oid = 'public.tareas_hoy()'::regprocedure)
          from pg_proc where pronamespace = 'public'::regnamespace
           and proname in ('buscar_pedidos_panel','buscar_clientas_panel','pedidos_de_clienta_panel',
                           '_enviados_sin_entregar','enviados_sin_entregar_panel')"
for i in 1 2; do psql "$DB" -v ON_ERROR_STOP=1 -f supabase/reversa/reversa-0051.sql || break; done
psql "$DB" -X -A -t -c "$CUENTA"
for i in 1 2; do psql "$DB" -v ON_ERROR_STOP=1 -f supabase/migrations/0051_buscador_panel.sql || break; done
psql "$DB" -X -A -t -c "$CUENTA"
npx vitest run --project integracion tests/integracion/reversa-0051.test.ts
PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0051.test.ts
```

Esperado: cada `psql` termina en `COMMIT` sin `ERROR`; las cuentas dan `0|2a7c51ce84a3b989343b0b94195b5a1c` (la `tareas_hoy` de la 0049) y después `5|cbc2fd2f26a5c01cc76e0f0d350ef5ae` (la de la 0051; si una tarea cambió el SQL, otro md5, pero distinto del de la 0049); sin `PRUEBA_ENCENDIDO`, 4 en verde y 3 saltadas; con `PRUEBA_ENCENDIDO=1` (sola), 7 de 7. Si algo falla, **detente** y avisa al orquestador.

- [x] **Paso 2: sin commit**

---

### Task 6: Runbook §0051 con su prueba

> **Enmienda D3 (corrección de la ronda 1, 2026-12-24):** la 0051 trae además «Enviados sin entregar» con una sola regla (decisión del usuario del 2026-12-23): §4 `_enviados_sin_entregar()`, §5 `enviados_sin_entregar_panel()` y §6 `tareas_hoy`, la de la 0049 con esa cola leyendo §4. Antes iba en una 0053 aparte que no estaba en el plan de producción (diseño, «Producción»: solo la 0051 y la 0052). La sección y la prueba de abajo ya la cubren: la previa c (`tareas_hoy` es la de la 0049, md5 `2a7c51ce84a3b989343b0b94195b5a1c`), cinco funciones en la verificación 1 a 3 (más la huella de `tareas_hoy`) y la reversa que trae la `tareas_hoy` de la 0049. Se probaron tal cual contra la pila local (10 de 10 con `PRUEBA_ENCENDIDO=1`) y se sacaron del árbol: esta tarea es la que los escribe y hace el commit.
>
> **Comprobada otra vez en la tarea A (2026-12-24),** con la 0051 de la rama (sin cambios desde `644cab2`; `fcde27a` solo tocó sus pruebas): las seis huellas cubren todo lo que la 0051 crea o cambia (las tres del buscador, las dos de D3 y `tareas_hoy`). El Paso 1 dio las seis líneas de abajo tal cual, y los md5 de los cuerpos del archivo son esos mismos (`2a7c51ce…` es el de `tareas_hoy` en la 0049 y en la reversa). La sección del Paso 4 y la prueba del Paso 2, puestas en el árbol y quitadas después, dieron 29 en verde y 4 saltadas (con `runbook-0050.test.ts`) y 10 de 10 con `PRUEBA_ENCENDIDO=1`; `tsc` y `eslint` (TypeScript 6 y eslint 10, del #120) sin errores. La línea de `## Etapa B · lo que falta para encender` sigue en la 2449 y la 2447 es `---`.

**Files:**
- Modify: `docs/runbooks/antes-de-encender.md` (insertar la sección justo antes de la línea `## Etapa B · lo que falta para encender`; hoy es la línea 2449 y la anterior, la 2447, es `---`)
- Create: `saskesita/tests/integracion/runbook-0051.test.ts`

**Interfaces:**
- Consumes: la migración y la reversa (Tareas 1–5); `historialComoProduccion`, `registrarFueraDeLaCadena`, `VERSION_0033` (`tests/helpers/historial.ts`); `consultaPg`, `enTransaccion`, `errorSql`, `leerSql`, `sinTransaccion`.
- Produces: las marcas en negritas de la §0051, que copia `cadena/lecturas.mjs` (Tarea 13) y que la Parte 2 da por hechas: `**a) Lo que la 0051 necesita.**`, `**b) Todavía no se aplicó.**` (esperado `t|f|0050|20261003004736`), `**c) tareas_hoy es la de la 0049.**` (esperado `t`), `**1. Las funciones nuevas.**`, `**2. Permisos de las funciones.**`, `**3. Huella por función.**`, `**4. Nada se encendió.**` (esperado `36|f`), `**i) Lo nuevo ya no está.**` (esperado `t|t`).

- [ ] **Paso 1: los atributos reales de las cinco funciones nuevas y de `tareas_hoy`**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -X -A -t -F '|' -c "
select p.oid::regprocedure::text, md5(p.prosrc),
       concat_ws(' ', case when p.prosecdef then 'definer' else 'invoker' end,
                 case p.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                 array_to_string(p.proconfig, ' '),
                 'lenguaje=' || (select l.lanname from pg_language l where l.oid = p.prolang),
                 'strict=' || p.proisstrict::text,
                 'devuelve=' || pg_get_function_result(p.oid),
                 'argumentos=' || pg_get_function_arguments(p.oid))
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('buscar_pedidos_panel','buscar_clientas_panel','pedidos_de_clienta_panel',
                     '_enviados_sin_entregar','enviados_sin_entregar_panel','tareas_hoy') order by 1"
```

Esperado (seis líneas; así salieron en la pila local el 2026-12-24):

```
_enviados_sin_entregar()|d75c7d39c383d6319f146c120d0cd172|invoker stable search_path="" lenguaje=sql strict=false devuelve=TABLE(pedido_id uuid, numero text, telefono text, enviado_en timestamp with time zone) argumentos=
buscar_clientas_panel(text,integer)|9c7d4fcad52505f4e6e5feac20a7f73b|invoker stable search_path="" lenguaje=sql strict=false devuelve=TABLE(id uuid, nombre text, email text, telefono text, creado_en timestamp with time zone, pedidos bigint) argumentos=p_q text, p_limite integer DEFAULT 30
buscar_pedidos_panel(text,integer)|0dba058a847296bab940abb47160fdb1|invoker stable search_path="" lenguaje=sql strict=false devuelve=TABLE(id uuid, numero text, nombre_destinatario text, email text, telefono text, estado estado_pedido, metodo_pago metodo_pago, total numeric, creado_en timestamp with time zone) argumentos=p_q text, p_limite integer DEFAULT 30
enviados_sin_entregar_panel()|19efaaa79377fa59b823a192b99b0b20|definer stable search_path="" lenguaje=plpgsql strict=false devuelve=TABLE(pedido_id uuid, enviado_en timestamp with time zone) argumentos=
pedidos_de_clienta_panel(uuid)|0872978a93d4d7ea950d101d46939c69|invoker stable search_path="" lenguaje=sql strict=false devuelve=TABLE(id uuid, numero text, nombre_destinatario text, email text, telefono text, estado estado_pedido, metodo_pago metodo_pago, total numeric, creado_en timestamp with time zone, como_invitada boolean) argumentos=p_cliente_id uuid
tareas_hoy()|cbc2fd2f26a5c01cc76e0f0d350ef5ae|definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=
```

Si algo sale distinto (otro md5 porque una tarea corrigió el SQL, u otro texto de atributos), en el Paso 4 usa lo que salió aquí, no lo de este plan.

- [ ] **Paso 2: la prueba que falla**

Crear `saskesita/tests/integracion/runbook-0051.test.ts`:

```ts
/**
 * Parte 1 (0051) · Las previas y la verificación del runbook §0051 (docs/runbooks/antes-de-encender.md) dan
 * lo esperado en la pila con la 0051 y ven lo que se sale de lo esperado: algo que falta, un permiso de más
 * o de menos, una función con otra definición u otros atributos. La huella por función (md5 del cuerpo) es
 * la del archivo de la 0051, también la de tareas_hoy (D3: la 0051 la redefine; la previa c y la verificación
 * tras la reversa miran que sea la de la 0049). Corre el SQL tal como está escrito en el runbook; lo que cambia el esquema va
 * en una transacción que se deshace. El caso que corre la reversa solo corre con PRUEBA_ENCENDIDO=1, solo:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0051.test.ts
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { historialComoProduccion, registrarFueraDeLaCadena, VERSION_0033 } from "../helpers/historial";
import { consultaPg, enTransaccion, errorSql } from "../helpers/pedido-confiable";

const RUNBOOK = readFileSync(
  fileURLToPath(new URL("../../../docs/runbooks/antes-de-encender.md", import.meta.url)),
  "utf8",
);
const CON_REVERSA = process.env.PRUEBA_ENCENDIDO === "1";
const A0051 = "0051_buscador_panel.sql";

/** La sección §0051 del runbook. */
function seccion0051(): string {
  if (!RUNBOOK.includes("## §0051")) throw new Error("El runbook no tiene la sección §0051");
  const desde = RUNBOOK.slice(RUNBOOK.indexOf("## §0051"));
  const fin = desde.indexOf("\n## ", 1);
  return fin < 0 ? desde : desde.slice(0, fin);
}

/** El bloque ```sql que sigue a `marca` dentro de la sección §0051. */
function consulta(marca: string): string {
  const seccion = seccion0051();
  const i = seccion.indexOf(marca);
  if (i < 0) throw new Error(`El runbook §0051 no tiene «${marca}»`);
  const bloque = /```sql\n([\s\S]*?)```/.exec(seccion.slice(i));
  if (!bloque) throw new Error(`«${marca}» no trae su consulta`);
  return bloque[1];
}

const definicion = (nombre: string) => new RegExp(`create (or replace )?function public\\.${nombre}\\(`, "g");
/** El cuerpo (prosrc) de la última definición de `nombre` en la 0051. */
function cuerpo(nombre: string): string {
  const sql = leerSql(`supabase/migrations/${A0051}`);
  const todas = [...sql.matchAll(definicion(nombre))];
  if (todas.length === 0) throw new Error(`${A0051} no define ${nombre}`);
  const desde = sql.indexOf("$$", todas[todas.length - 1].index) + 2;
  return sql.slice(desde, sql.indexOf("$$", desde));
}
const md5 = (texto: string) => createHash("md5").update(texto).digest("hex");
const nombreDe = (firma: string) => firma.slice("public.".length, firma.indexOf("("));
/** Los pares (firma, md5) de la consulta de huella del runbook. */
const huellas = (sql: string) => [...sql.matchAll(/\('(public\.[^']+)', '([0-9a-f]{32})'/g)].map((m) => [m[1], m[2]]);

const PREVIA_A = "**a) Lo que la 0051 necesita.**";
const PREVIA_B = "**b) Todavía no se aplicó.**";
const PREVIA_C = "**c) tareas_hoy es la de la 0049.**";
const FUNCIONES = "**1. Las funciones nuevas.**";
const PERMISOS = "**2. Permisos de las funciones.**";
const HUELLA = "**3. Huella por función.**";
const APAGADA = "**4. Nada se encendió.**";
const TRAS_REVERSA = "**i) Lo nuevo ya no está.**";
const NUEVAS = [
  "public._enviados_sin_entregar()",
  "public.buscar_clientas_panel(text,integer)",
  "public.buscar_pedidos_panel(text,integer)",
  "public.enviados_sin_entregar_panel()",
  "public.pedidos_de_clienta_panel(uuid)",
];
/** D3: la 0051 redefine tareas_hoy; su huella también es la del archivo. */
const CON_HUELLA = [...NUEVAS, "public.tareas_hoy()"].sort();
/** Las filas de una consulta, ordenadas en JS (el orden de `order by 1` depende de la intercalación). */
const ordenadas = <T extends object>(filas: T[]) =>
  [...filas].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

// Solo texto: corre siempre.
describe("Runbook §0051 · texto", () => {
  it("§0051 tiene qué hace, previas, aplicar, verificación, reversa y ensayo en local", () => {
    const s = seccion0051();
    for (const t of [
      "### Qué hace",
      "### Previas (solo lectura)",
      "### Aplicar",
      "### Verificación (solo lectura)",
      "### Textos nuevos",
      "### Reversa",
      "### Ensayo en local",
      "saskesita/supabase/migrations/0051_buscador_panel.sql",
      "saskesita/supabase/reversa/reversa-0051.sql",
      "`aplicar-0051.sh`",
      "`0050-verificada`",
      "`feat/panel-y-respaldo`",
      "tests/integracion/buscador-panel-costo.test.ts",
      "tests/integracion/enviados-sin-entregar.test.ts",
      "`_enviados_sin_entregar()`",
      "`enviados_sin_entregar_panel()`",
    ])
      expect(s, t).toContain(t);
    // Después de la §0050 y antes de la lista de la Etapa B (la Parte 2 pone su §0052 después de esta).
    const i0050 = RUNBOOK.indexOf("## §0050");
    const i0051 = RUNBOOK.indexOf("## §0051");
    expect(i0051).toBeGreaterThan(i0050);
    expect(RUNBOOK.indexOf("## Etapa B · lo que falta para encender")).toBeGreaterThan(i0051);
  });
});

describe.skipIf(!credencialesPresentes())("Runbook §0051 · previas y verificación", () => {
  it("previa a: ninguna fila; y ve lo que falta", async () => {
    expect(await consultaPg(consulta(PREVIA_A))).toEqual([]);
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      await c.query("alter function public.pendientes_aviso_privacidad(boolean) rename to pendientes_aviso_privacidad_x");
      await c.query("alter function public.es_administradora() rename to es_administradora_x");
      await c.query("alter function public._mas_dias_habiles(timestamptz, integer, boolean) rename to _mas_dias_habiles_x");
      expect(ordenadas((await c.query(consulta(PREVIA_A))).rows)).toEqual([
        { falta: "public._mas_dias_habiles(timestamptz,integer,boolean)" },
        { falta: "public.es_administradora()" },
        { falta: "public.pendientes_aviso_privacidad(boolean)" },
      ]);
    });
  });

  it("previa b: con la 0051 aplicada y con el historial como el de producción (0050)", async () => {
    const [b] = await consultaPg<{ sin_funciones: boolean; tienda_encendida: boolean; ultima: string }>(
      consulta(PREVIA_B),
    );
    expect(b).toMatchObject({ sin_funciones: false, tienda_encendida: false });
    // db reset registró la 0051 (o la 0050 si la 0051 se aplicó con psql).
    expect(b.ultima >= "0050", b.ultima).toBe(true);
    await enTransaccion(async (t) => {
      await historialComoProduccion(t, "0050");
      expect((await t.query(consulta(PREVIA_B))).rows[0]).toMatchObject({ ultima: "0050", ultima_larga: VERSION_0033 });
      const nueva = await registrarFueraDeLaCadena(t);
      expect((await t.query(consulta(PREVIA_B))).rows[0].ultima_larga).toBe(nueva);
    });
  });

  it("previa c: con la 0051 aplicada, su tareas_hoy ya no es la de la 0049 (false)", async () => {
    expect(await consultaPg(consulta(PREVIA_C))).toEqual([{ tareas_hoy_de_la_0049: false }]);
  });

  it("1 · las funciones nuevas están; y ve la que falta", async () => {
    expect(await consultaPg(consulta(FUNCIONES))).toEqual([]);
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      await c.query("alter function public.buscar_clientas_panel(text, integer) rename to buscar_clientas_panel_x");
      expect((await c.query(consulta(FUNCIONES))).rows).toEqual([
        { falta: "función public.buscar_clientas_panel(text,integer)" },
      ]);
    });
  });

  it("2 · permisos: solo authenticated; y ve un permiso de más o de menos", async () => {
    expect(await consultaPg(consulta(PERMISOS))).toEqual([]);
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      await c.query("grant execute on function public.buscar_pedidos_panel(text, integer) to anon");
      await c.query("revoke execute on function public.buscar_clientas_panel(text, integer) from authenticated");
      await c.query("grant execute on function public.pedidos_de_clienta_panel(uuid) to service_role");
      await c.query("grant execute on function public._enviados_sin_entregar() to authenticated");
      await c.query("revoke execute on function public.enviados_sin_entregar_panel() from authenticated");
      expect(ordenadas((await c.query(consulta(PERMISOS))).rows)).toEqual(
        ordenadas([
          { firma: "public._enviados_sin_entregar()", problema: "authenticated la ejecuta" },
          { firma: "public.buscar_clientas_panel(text,integer)", problema: "authenticated ya no la ejecuta" },
          { firma: "public.buscar_pedidos_panel(text,integer)", problema: "anon la ejecuta" },
          { firma: "public.enviados_sin_entregar_panel()", problema: "authenticated ya no la ejecuta" },
          { firma: "public.pedidos_de_clienta_panel(uuid)", problema: "service_role la ejecuta" },
        ]),
      );
    });
  });

  it("3 · la huella por función es la del archivo de la 0051 y ve otra definición u otros atributos", async () => {
    const sql = consulta(HUELLA);
    const esperadas = huellas(sql);
    expect(esperadas.map(([f]) => f).sort()).toEqual(CON_HUELLA);
    for (const [firma, h] of esperadas) expect(h, firma).toBe(md5(cuerpo(nombreDe(firma))));
    expect(await consultaPg(sql)).toEqual([]);
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      const { rows } = await c.query<{ d: string }>(
        "select pg_get_functiondef('public.pedidos_de_clienta_panel(uuid)'::regprocedure) as d",
      );
      const otra = rows[0].d.replace("order by p.creado_en desc, p.id desc", () => "order by p.creado_en, p.id");
      expect(otra).not.toBe(rows[0].d);
      await c.query(otra);
      expect((await c.query(sql)).rows).toEqual([
        { firma: "public.pedidos_de_clienta_panel(uuid)", problema: "otra definición" },
      ]);
    });
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      await c.query("alter function public.buscar_pedidos_panel(text, integer) set search_path = public");
      expect((await c.query(sql)).rows).toEqual([
        {
          firma: "public.buscar_pedidos_panel(text,integer)",
          problema: expect.stringMatching(/^otros atributos: invoker stable search_path=public lenguaje=sql strict=false devuelve=TABLE\(.*\) argumentos=p_q text, p_limite integer DEFAULT 30$/),
        },
      ]);
    });
    // D3: la tareas_hoy de la 0049 (sin leer la regla) ya no es la de la 0051.
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      const m0049 = leerSql("supabase/migrations/0049_preventas_avisame.sql");
      const desde = m0049.indexOf("create or replace function public.tareas_hoy()");
      await c.query(m0049.slice(desde, m0049.indexOf("$$;", desde) + 3));
      expect((await c.query(sql)).rows).toEqual([{ firma: "public.tareas_hoy()", problema: "otra definición" }]);
    });
  });

  it("4 · nada se encendió", async () => {
    expect(await consultaPg(consulta(APAGADA))).toEqual([{ version_esquema: 36, tienda_encendida: false }]);
  });

  it("tras la reversa: con la 0051 aplicada, i en false", async () => {
    expect(await consultaPg(consulta(TRAS_REVERSA))).toEqual([
      { sin_funciones_nuevas: false, tareas_hoy_de_la_0049: false },
    ]);
  });

  // La reversa quita funciones: corre sola, como reversa-0051.test.ts.
  it.skipIf(!CON_REVERSA)("tras la reversa: lo nuevo ya no está, y la previa b dice que no se aplicó", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      expect(await errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0051.sql")))).toBeNull();
      expect((await c.query(consulta(TRAS_REVERSA))).rows).toEqual([
        { sin_funciones_nuevas: true, tareas_hoy_de_la_0049: true },
      ]);
      expect((await c.query(consulta(PREVIA_B))).rows[0]).toMatchObject({ sin_funciones: true });
      expect((await c.query(consulta(PREVIA_C))).rows).toEqual([{ tareas_hoy_de_la_0049: true }]);
      expect((await c.query(consulta(FUNCIONES))).rows).toHaveLength(5);
    });
  });
});
```

- [ ] **Paso 3: correr y ver que falla**

```bash
npx vitest run --project integracion tests/integracion/runbook-0051.test.ts
```

Esperado: todas fallan con `El runbook no tiene la sección §0051` (la que corre la reversa se salta).

- [ ] **Paso 4: escribir la §0051**

En `docs/runbooks/antes-de-encender.md`, justo antes de la línea `## Etapa B · lo que falta para encender`, insertar este bloque (termina con `---` y una línea en blanco, como las otras secciones):

````markdown
## §0051 · Buscador del panel y ficha de clienta, y «Enviados sin entregar» con una sola regla

Archivos: `saskesita/supabase/migrations/0051_buscador_panel.sql` y su reversa, `saskesita/supabase/reversa/reversa-0051.sql`. Rama: `feat/panel-y-respaldo` (Parte 1 del diseño `docs/superpowers/specs/2026-12-23-buscador-correccion-respaldo-design.md`, y D3, la decisión del usuario del 2026-12-23 sobre «Enviados sin entregar»).

### Qué hace

Cuando una clienta escribe por WhatsApp, la dueña ya no pasa páginas de `/panel/pedidos` para dar con su pedido (inventario R15: FX-04/0, FX-04/1 y FX-04/3). Para eso la 0051 agrega tres funciones de lectura:

- **`buscar_pedidos_panel(p_q, p_limite)`.** Pedidos por número (las mismas formas que `_pedido_por_numero`: «SK-00042», «sk42», «#42» o «42»), por teléfono (7 o más dígitos con espacios, guiones, paréntesis, punto o `+52`; compara los últimos 10) o por texto: cada palabra, sin acentos ni mayúsculas, debe ser el principio de una palabra del número, el correo o el nombre de quien recibe. Si eso no da nada, una segunda pasada tolera un error de dedo (`word_similarity` de 0.6 o más, en palabras de 4 letras o más, como `buscar_catalogo`). Sin los pedidos eliminados, los más recientes primero, 30 por omisión (de 1 a 100). La usan la administradora y la auxiliar.
- **`buscar_clientas_panel(p_q, p_limite)`.** Clientas por teléfono o por texto (nombre y correo), con su número de pedidos (los de su cuenta, sin los eliminados). Solo la administradora.
- **`pedidos_de_clienta_panel(p_cliente_id)`.** Para la ficha `/panel/clientes/<id>`: los pedidos de su cuenta y los de invitada (sin cuenta) con su mismo correo (sin importar mayúsculas) o los mismos últimos 10 dígitos de teléfono, marcados `como_invitada`. No se juntan en la base: solo se muestran juntos. Solo la administradora.

Las tres son `SECURITY INVOKER` (la RLS de la 0045 decide qué filas lee cada quien) y además revisan el rol adentro: sin el rol regresan 0 filas (la RLS sola dejaría a la clienta ver sus propios pedidos). El anónimo no puede llamarlas.

Además (D3), el botón «Ver» de la tarjeta «Enviados sin entregar» de «Hoy», que abría toda la bandeja de `/panel/envios`, abre solo los atorados (`/panel/envios?estado=sin_entregar`). Para que la lista y la tarjeta cuenten lo mismo, la regla sale de `tareas_hoy()` a una función que las dos leen:

- **`_enviados_sin_entregar()`.** Enviados o en reparto cuya última entrada «→ enviado» de la bitácora es de hace más de 20 días hábiles: la misma consulta que tenía la cola, sin cambios. Es interna: no la ejecutan ni el panel (`authenticated`) ni el servidor (`service_role`).
- **`enviados_sin_entregar_panel()`.** La lista del filtro «Sin entregar» de Envíos (el pedido y cuándo salió), del envío más viejo al más reciente. `SECURITY DEFINER` con la puerta de Envíos: la administradora (con su 2FA) o la auxiliar; si no, `ROL_INSUFICIENTE`.
- **`tareas_hoy()`.** Se reemplaza por la de la 0049 con su cola «Enviados sin entregar» leyendo la regla. Nada más cambia: «Hoy» cuenta lo mismo que antes.

**Funciones.** Crea 5 y redefine 1 (`tareas_hoy`, la de la 0049). Usa sin redefinir `es_personal` (0036), `es_administradora` (0034), `word_similarity` (pg_trgm, 0018), `extensions.unaccent` (0038) y `_mas_dias_habiles` (0036). No toca tablas, índices ni políticas. `version_esquema()` sigue en 36. Sin índices nuevos: `tests/integracion/buscador-panel-costo.test.ts` pide 150 ms o menos por búsqueda con 5,000 pedidos y 2,000 clientas.

**Los dos órdenes.**

- Con el código nuevo y el SQL viejo, la caja «Buscar pedido o clienta» aparece pero `/panel/buscar`, la ficha y el filtro «Sin entregar» de Envíos muestran la página de error (las funciones no existen). Por eso el SQL va primero.
- Con el SQL nuevo y el código viejo no cambia nada: nadie llama a las funciones nuevas y «Hoy» cuenta lo mismo.

**Datos.** No hay datos que migrar.

### Previas (solo lectura)

**a) Lo que la 0051 necesita.** Esperado: **ninguna fila**. Cada fila dice qué falta; si sale alguna, **detente**: falta una migración anterior.

```sql
select falta from (
  select f as falta from unnest(array[
    'public.pendientes_aviso_privacidad(boolean)', 'public.es_personal(public.rol_admin[])',
    'public.es_administradora()', 'public.word_similarity(text,text)', 'extensions.unaccent(regdictionary,text)',
    'public.tareas_hoy()', 'public._mas_dias_habiles(timestamptz,integer,boolean)'
  ]) as f where to_regprocedure(f) is null
  union all
  select 'diccionario extensions.unaccent'
   where not exists (select 1 from pg_ts_dict d
                      where d.dictname = 'unaccent' and d.dictnamespace = 'extensions'::regnamespace)
  union all
  select 'columna pedidos.eliminado_en'
   where not exists (select 1 from pg_attribute
                      where attrelid = 'public.pedidos'::regclass and attname = 'eliminado_en' and not attisdropped)
  union all
  select 'version_esquema() >= 36' where public.version_esquema() < 36
) x order by 1;
```

**b) Todavía no se aplicó.** Esperado: `true | false | 0050 | 20261003004736`.

```sql
select to_regprocedure('public.buscar_pedidos_panel(text,integer)') is null
         and to_regprocedure('public.buscar_clientas_panel(text,integer)') is null
         and to_regprocedure('public.pedidos_de_clienta_panel(uuid)') is null
         and to_regprocedure('public._enviados_sin_entregar()') is null
         and to_regprocedure('public.enviados_sin_entregar_panel()') is null as sin_funciones,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida,
       (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') as ultima,
       (select max(version) from supabase_migrations.schema_migrations where version !~ '^\d{4}$') as ultima_larga;
```

Regla «max de 4 dígitos | max de las largas», como en la previa b de la §0045: si `ultima_larga` no es `20261003004736`, **detente** y avisa.

- Si sale `false | false | 0051 | 20261003004736`, la 0051 ya está aplicada: pasa a la verificación.
- Si `tienda_encendida` sale en `true`, **detente**: la 0051 se aplica con la tienda apagada, como la cadena.

**c) tareas_hoy es la de la 0049.** Esperado: `true`. La 0051 la reemplaza completa: si sale `false` con la 0051 sin aplicar (previa b en `true`), alguien la cambió después de la 0049; **detente** y avisa. Con la 0051 ya aplicada sale `false`: pasa a la verificación.

```sql
select md5(p.prosrc) = '2a7c51ce84a3b989343b0b94195b5a1c' as tareas_hoy_de_la_0049
  from pg_proc p
 where p.oid = to_regprocedure('public.tareas_hoy()');
```

### Aplicar

Lo hace `aplicar-0051.sh` (fuera del repositorio, en `.superpowers/scripts/`; lo corre la cadena de las mejoras del panel y también sirve suelto, con los subcomandos `respaldo`, `previas`, `aplicar`, `verificar`, `reversa` y `estado`). Candado: la marca `0050-verificada`, la tienda apagada y el PR de `feat/panel-y-respaldo` sin fusionar (primero el SQL, después el merge). Respaldo del día (roles, esquema y datos, cifrado), las previas de arriba y `psql --single-transaction -v ON_ERROR_STOP=1` sobre la copia fijada en `.superpowers/prod/0051/` (con su huella SHA-256). Registra la versión `0051` en `supabase_migrations.schema_migrations` y termina con la verificación. La migración es re-ejecutable: si se corre dos veces, el resultado es el mismo. No toca tablas, así que no espera candados de las tablas. `GUARDA_0051` o «Falta la 0050»: falta una migración anterior, o `tareas_hoy` no es la de la 0049 (previa c); **detente**.

### Verificación (solo lectura)

**1. Las funciones nuevas.** Esperado: **ninguna fila**; cada fila dice cuál falta.

```sql
select 'función ' || f as falta
  from unnest(array['public.buscar_pedidos_panel(text,integer)', 'public.buscar_clientas_panel(text,integer)',
                    'public.pedidos_de_clienta_panel(uuid)', 'public._enviados_sin_entregar()',
                    'public.enviados_sin_entregar_panel()']) as f
 where to_regprocedure(f) is null
 order by 1;
```

**2. Permisos de las funciones.** Solo el panel (`authenticated`, con la sesión de la dueña o de la auxiliar) ejecuta las cuatro que llama; `_enviados_sin_entregar` (la regla) no la ejecuta nadie de fuera. Ni el anónimo (`anon`) ni el servidor (`service_role`) ejecutan ninguna. Esperado: **ninguna fila**. Cada fila dice qué permiso sobra o falta.

```sql
with esperadas(firma, panel) as (values
  ('public._enviados_sin_entregar()', false),
  ('public.buscar_clientas_panel(text,integer)', true),
  ('public.buscar_pedidos_panel(text,integer)', true),
  ('public.enviados_sin_entregar_panel()', true),
  ('public.pedidos_de_clienta_panel(uuid)', true)
)
select e.firma, x.problema
  from esperadas e
  cross join lateral (select to_regprocedure(e.firma) as oid) p
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when has_function_privilege('anon', p.oid, 'execute') then 'anon la ejecuta' end),
    (case when e.panel and not has_function_privilege('authenticated', p.oid, 'execute') then 'authenticated ya no la ejecuta' end),
    (case when not e.panel and has_function_privilege('authenticated', p.oid, 'execute') then 'authenticated la ejecuta' end),
    (case when has_function_privilege('service_role', p.oid, 'execute') then 'service_role la ejecuta' end)
  ) as x(problema)
 where x.problema is not null
 order by 1, 2;
```

**3. Huella por función.** El md5 del cuerpo de cada función, el mismo que da el archivo de la 0051, y sus atributos (como en la §0045): las cinco nuevas y `tareas_hoy`. Esperado: **ninguna fila**.

```sql
with esperadas(firma, md5, atributos) as (values
  ('public._enviados_sin_entregar()', 'd75c7d39c383d6319f146c120d0cd172', 'invoker stable search_path="" lenguaje=sql strict=false devuelve=TABLE(pedido_id uuid, numero text, telefono text, enviado_en timestamp with time zone) argumentos='),
  ('public.buscar_clientas_panel(text,integer)', '9c7d4fcad52505f4e6e5feac20a7f73b', 'invoker stable search_path="" lenguaje=sql strict=false devuelve=TABLE(id uuid, nombre text, email text, telefono text, creado_en timestamp with time zone, pedidos bigint) argumentos=p_q text, p_limite integer DEFAULT 30'),
  ('public.buscar_pedidos_panel(text,integer)', '0dba058a847296bab940abb47160fdb1', 'invoker stable search_path="" lenguaje=sql strict=false devuelve=TABLE(id uuid, numero text, nombre_destinatario text, email text, telefono text, estado estado_pedido, metodo_pago metodo_pago, total numeric, creado_en timestamp with time zone) argumentos=p_q text, p_limite integer DEFAULT 30'),
  ('public.enviados_sin_entregar_panel()', '19efaaa79377fa59b823a192b99b0b20', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=TABLE(pedido_id uuid, enviado_en timestamp with time zone) argumentos='),
  ('public.pedidos_de_clienta_panel(uuid)', '0872978a93d4d7ea950d101d46939c69', 'invoker stable search_path="" lenguaje=sql strict=false devuelve=TABLE(id uuid, numero text, nombre_destinatario text, email text, telefono text, estado estado_pedido, metodo_pago metodo_pago, total numeric, creado_en timestamp with time zone, como_invitada boolean) argumentos=p_cliente_id uuid'),
  ('public.tareas_hoy()', 'cbc2fd2f26a5c01cc76e0f0d350ef5ae', 'definer stable search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=')
), reales as (
  select e.*, p.oid, md5(p.prosrc) as md5_real,
         concat_ws(' ', case when p.prosecdef then 'definer' else 'invoker' end,
                   case p.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end,
                   array_to_string(p.proconfig, ' '),
                   'lenguaje=' || (select l.lanname from pg_language l where l.oid = p.prolang),
                   'strict=' || p.proisstrict::text,
                   'devuelve=' || pg_get_function_result(p.oid),
                   'argumentos=' || pg_get_function_arguments(p.oid)) as atributos_reales
    from esperadas e
    left join pg_proc p on p.oid = to_regprocedure(e.firma)
)
select firma, case when oid is null then 'falta'
                   when md5_real <> md5 then 'otra definición'
                   else 'otros atributos: ' || atributos_reales end as problema
  from reales
 where oid is null or md5_real <> md5 or atributos_reales <> atributos
 order by 1;
```

**4. Nada se encendió.** Esperado: `36 | false`.

```sql
select public.version_esquema() as version_esquema,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida;
```

**5. La tienda web responde.** Después de fusionar y del despliegue de Vercel, `/api/health` está en `ok`. Además, a mano, con la sesión de la dueña:

- En «Hoy», si sale la tarjeta «Enviados sin entregar», su «Ver» abre Envíos con el filtro «Sin entregar» y el texto «Enviados sin entregar hace más de 20 días hábiles, …», con tantos pedidos como dice la tarjeta.
- La cabecera del panel muestra «Buscar pedido o clienta». Con el número de un pedido lleva directo a su detalle; con un nombre, a `/panel/buscar` con «Pedidos (n)» y «Clientas (n)».
- En `/panel/clientes`, el nombre de cada clienta abre su ficha, con «Datos», «Saldo a favor y puntos», «Direcciones guardadas» y «Pedidos (n)».
- No hay variables nuevas en Vercel.

### Textos nuevos

- **Para la clienta:** ninguno (nada va al abogado).
- **Para la dueña (panel):** en Envíos, el filtro «Sin entregar» y «Enviados sin entregar hace más de 20 días hábiles, del envío más viejo al más reciente.» (D3); la caja («Buscar pedido o clienta», «Número de pedido, correo, nombre o teléfono», «Buscar»); `/panel/buscar` («Buscar», «Escribe el número de pedido, el correo, el nombre o el teléfono (al menos 2 letras o números).», «Resultados para «…»», «Pedidos (n)», «Clientas (n)», «Mostramos los 30 más recientes. Escribe algo más para afinar la búsqueda.», «Ningún pedido coincide.», «Ninguna clienta coincide.», «No encontramos nada con "…".», las columnas «Recibe» y «Cliente», «Sin teléfono», «como invitada» y el enlace «Ver» de cada pedido); la ficha («← Volver a Clientes», «Clienta desde el …», «Datos», «Correo», «Teléfono», «Cómo se registró», «Correo y contraseña», «Google», «Alta», «Saldo a favor y puntos», «Saldo a favor vigente», «Puntos», «Vence el …», «No caduca», «Sin saldo a favor vigente.», «Direcciones guardadas», «Principal», «No tiene direcciones guardadas.», «Pedidos (n)», «Los marcados «como invitada» los hizo sin entrar a su cuenta, con su mismo correo o teléfono.» y «Todavía no tiene pedidos.»).

### Reversa

**Orden:** primero se revierte el código, si ya se fusionó, y después la base. Si solo se revierte la base con el código nuevo publicado, pasa lo de «Los dos órdenes» de arriba (`/panel/buscar`, la ficha y el filtro «Sin entregar» muestran la página de error).

- La corre `aplicar-0051.sh reversa`. Si después de la 0051 se aplicó otra migración que la necesite, la reversa de esa va primero (el script lo revisa con su marca).
- **Nada la detiene:** la 0051 no deja datos.
- Devuelve `tareas_hoy` a la de la 0049 (copia literal, con sus permisos) y borra las cinco funciones nuevas. No toca tablas, índices, políticas ni otras funciones.
- Es re-ejecutable.

**Verificación tras la reversa.** Una consulta.

**i) Lo nuevo ya no está.** Esperado: `true | true` (sin las cinco funciones y con la `tareas_hoy` de la 0049).

```sql
select to_regprocedure('public.buscar_pedidos_panel(text,integer)') is null
       and to_regprocedure('public.buscar_clientas_panel(text,integer)') is null
       and to_regprocedure('public.pedidos_de_clienta_panel(uuid)') is null
       and to_regprocedure('public._enviados_sin_entregar()') is null
       and to_regprocedure('public.enviados_sin_entregar_panel()') is null as sin_funciones_nuevas,
       (select md5(p.prosrc) = '2a7c51ce84a3b989343b0b94195b5a1c'
          from pg_proc p where p.oid = to_regprocedure('public.tareas_hoy()')) as tareas_hoy_de_la_0049;
```

### Ensayo en local

Pila local saskesita (BD 54332), con la 0051 en `saskesita/supabase/migrations/`:

- La 0051 dos veces seguidas con `psql -v ON_ERROR_STOP=1` (re-ejecutable) y `reversa-0051.sql` dos veces: sin las cinco funciones y con la `tareas_hoy` de la 0049; la 0051 otras dos veces: otra vez las cinco.
- `tests/integracion/reversa-0051.test.ts`: la 0051 crea las tres funciones del buscador y las dos de «Enviados sin entregar», y redefine `tareas_hoy` (la de la 0049 con esa cola leyendo la regla, que es la consulta de antes, línea por línea); la reversa quita las cinco y trae la `tareas_hoy` de la 0049 literal (sin políticas, con `begin;` y `commit;` en su propia línea); con `PRUEBA_ENCENDIDO=1`, en una transacción que se deshace, la reversa da H0, otra vez H0, la 0051 da H1, otra vez H1 y la reversa vuelve a H0 (funciones, permisos, políticas de `pedidos` y `clientes`, `version_esquema()` y `tareas_hoy`), y la 0051 no aplica sin la 0050, sin lo que usa ni sobre otra `tareas_hoy`.
- `tests/integracion/runbook-0051.test.ts` corre las previas a, b y c, la verificación 1 a 4 y la verificación tras la reversa tal como están escritas aquí, y ve lo que falta, un permiso de más o de menos y una función con otra definición u otros atributos. La previa b da `0050` con el historial como el de producción.
- `tests/integracion/enviados-sin-entregar.test.ts`: la lista trae lo que cuenta la cola de «Hoy» en la misma foto de la base, solo la leen la administradora (con su 2FA) y la auxiliar, y la regla cuenta los días hábiles que dicen los textos (`DIAS_HABILES_SIN_ENTREGAR`).
- `tests/integracion/buscador-panel.test.ts` (las formas del número, el correo, el nombre sin acentos, el teléfono, el error de dedo, los eliminados, el tope y la ficha con los pedidos de invitada), `tests/rls/buscador-panel.test.ts` (lo que recibe cada rol por la API) y `tests/integracion/buscador-panel-costo.test.ts` (150 ms o menos con 5,000 pedidos y 2,000 clientas).
- `aplicar-0051.sh` se ensaya contra la pila local con `.superpowers/scripts/pruebas/probar-aplicar-0051.sh` (fuera del repositorio), desde `npx supabase db reset --version 0050` y con el historial como el de producción: sus candados, el camino completo, la reversa y la vuelta hacia adelante.

---

````

- [ ] **Paso 5: correr y ver que pasa (y que las de la §0050 siguen igual)**

```bash
npx vitest run --project integracion tests/integracion/runbook-0051.test.ts tests/integracion/runbook-0050.test.ts
PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0051.test.ts
```

Esperado: la primera, todas en verde salvo las que se saltan sin `PRUEBA_ENCENDIDO` (en la 0051, la de la reversa); la segunda, 10 de 10. Si la 3 dice `otros atributos: …`, el texto de atributos del runbook no es el del Paso 1: corrige el runbook con lo que dio el Paso 1.

- [ ] **Paso 6: commit**

```bash
git add ../docs/runbooks/antes-de-encender.md tests/integracion/runbook-0051.test.ts
git commit -F - <<'EOF'
docs(0051): runbook §0051 con sus previas, verificación, reversa y ensayo

La §0051 va entre la §0050 y la lista de la Etapa B: qué hace (el buscador
y, de D3, «Enviados sin entregar» con una sola regla), las previas (lo que
necesita, que no se aplicó y que tareas_hoy es la de la 0049), cómo la
aplica aplicar-0051.sh, la
verificación (funciones, permisos, huella por función con md5 y atributos,
y que nada se encendió), los textos nuevos (solo de la dueña), la reversa y
el ensayo en local. runbook-0051.test.ts corre ese SQL tal cual.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 7: Tipos a mano y el módulo puro de la búsqueda

**Files:**
- Modify: `saskesita/src/types/supabase.ts` (3 entradas de `Functions`, a mano; R4)
- Create: `saskesita/src/lib/panel/busqueda.ts`
- Create: `saskesita/tests/unit/busqueda-panel.test.ts`

**Interfaces:**
- Consumes: nada.
- Produces: `Database["public"]["Functions"]["buscar_pedidos_panel" | "buscar_clientas_panel" | "pedidos_de_clienta_panel"]`; de `@/lib/panel/busqueda`: `TOPE_BUSQUEDA`, `limpiarBusqueda`, `caracteresUtiles`, `esNumeroDePedido`, `digitosDeNumero`, `pedidoDestino`, `comoSeRegistro` (firmas en «Interfaces que comparte todo el plan»).

- [ ] **Paso 1: la prueba que falla**

Crear `saskesita/tests/unit/busqueda-panel.test.ts`:

```ts
/**
 * Parte 1 (0051) · src/lib/panel/busqueda.ts: lo que decide la página /panel/buscar antes y después de
 * llamar a la base (las mismas reglas que buscar_pedidos_panel: el número de pedido como
 * _pedido_por_numero, «2 letras o números» como mínimo).
 */
import { describe, expect, it } from "vitest";
import {
  caracteresUtiles,
  comoSeRegistro,
  digitosDeNumero,
  esNumeroDePedido,
  limpiarBusqueda,
  pedidoDestino,
  TOPE_BUSQUEDA,
} from "@/lib/panel/busqueda";

describe("búsqueda del panel · módulo puro", () => {
  it("limpiarBusqueda: el primer valor, a lo más 200 caracteres y sin espacios en las orillas", () => {
    expect(limpiarBusqueda(undefined)).toBe("");
    expect(limpiarBusqueda("  sk42 ")).toBe("sk42");
    expect(limpiarBusqueda(["ana", "otra"])).toBe("ana");
    expect(limpiarBusqueda([])).toBe("");
    expect(limpiarBusqueda("x".repeat(250))).toHaveLength(200);
  });

  it("caracteresUtiles: solo letras y números, sin acentos", () => {
    expect(caracteresUtiles("")).toBe(0);
    expect(caracteresUtiles("¿?")).toBe(0);
    expect(caracteresUtiles("é")).toBe(1);
    expect(caracteresUtiles("#4")).toBe(1);
    expect(caracteresUtiles("ana")).toBe(3);
    expect(caracteresUtiles("Núñez")).toBe(5);
  });

  it("esNumeroDePedido: las formas de _pedido_por_numero, sin importar mayúsculas", () => {
    for (const q of ["SK-00042", "sk42", "Sk-42", "#42", "42", " sk-0042 "]) expect(esNumeroDePedido(q), q).toBe(true);
    for (const q of ["SK 42", "S42", "ana", "42a", "##42", "SK--42", ""]) expect(esNumeroDePedido(q), q).toBe(false);
  });

  it("digitosDeNumero: los dígitos sin ceros a la izquierda", () => {
    expect(digitosDeNumero("SK-00042")).toBe("42");
    expect(digitosDeNumero("#1001")).toBe("1001");
    expect(digitosDeNumero("SK-0000")).toBeNull();
  });

  it("pedidoDestino: el exacto gana; si no, uno solo con esos dígitos; si no, ninguno", () => {
    const a = { id: "a", numero: "SK-00042" };
    const b = { id: "b", numero: "#42" };
    const c = { id: "c", numero: "SK-00043" };
    expect(pedidoDestino("sk-00042", [a, b])).toBe("a");
    expect(pedidoDestino("#42", [a, b])).toBe("b");
    expect(pedidoDestino("42", [a, b])).toBeNull();
    expect(pedidoDestino("42", [a, c])).toBe("a");
    expect(pedidoDestino("sk42", [a])).toBe("a");
    expect(pedidoDestino("ana", [a])).toBeNull();
    expect(pedidoDestino("42", [])).toBeNull();
    expect(pedidoDestino("SK-0000", [a])).toBeNull();
  });

  it("comoSeRegistro y el tope de 30", () => {
    expect(comoSeRegistro("email")).toBe("Correo y contraseña");
    expect(comoSeRegistro("google")).toBe("Google");
    expect(comoSeRegistro(null)).toBe("—");
    expect(comoSeRegistro("")).toBe("—");
    expect(comoSeRegistro("facebook")).toBe("Facebook");
    expect(TOPE_BUSQUEDA).toBe(30);
  });
});
```

- [ ] **Paso 2: correr y ver que falla**

```bash
npx vitest run --project unit tests/unit/busqueda-panel.test.ts
```

Esperado: falla con `Failed to resolve import "@/lib/panel/busqueda"`.

- [ ] **Paso 3: el módulo**

Crear `saskesita/src/lib/panel/busqueda.ts`:

```ts
/**
 * Parte 1 (0051) · Lo que decide /panel/buscar sin la base. Las reglas son las de buscar_pedidos_panel
 * (supabase/migrations/0051_buscador_panel.sql): un número de pedido tiene la forma de _pedido_por_numero
 * («SK-00042», «sk42», «#42», «42», sin importar mayúsculas) y una búsqueda necesita 2 letras o números.
 */

/** Cuántas filas pide la página por sección (la función acepta de 1 a 100). */
export const TOPE_BUSQUEDA = 30;

/** El `q` de la dirección: el primer valor, a lo más 200 caracteres y sin espacios en las orillas. */
export function limpiarBusqueda(q: string | string[] | undefined): string {
  const valor = Array.isArray(q) ? q[0] : q;
  return (valor ?? "").slice(0, 200).trim();
}

/** Letras y números de la búsqueda, sin contar acentos ni signos. */
export function caracteresUtiles(q: string): number {
  return q
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]/g, "").length;
}

/** ¿Tiene la forma de un número de pedido? */
export function esNumeroDePedido(q: string): boolean {
  return /^(SK-?|#)?[0-9]+$/.test(q.trim().toUpperCase());
}

/** Los dígitos de un número de pedido, sin ceros a la izquierda; null si no queda ninguno. */
export function digitosDeNumero(q: string): string | null {
  const d = q.replace(/\D/g, "").replace(/^0+/, "");
  return d === "" ? null : d;
}

/**
 * Si la búsqueda es un número de pedido, el id del pedido al que la página lleva directo: el que se
 * escribió tal cual (sin importar mayúsculas) o, si no hay, el único con esos dígitos. Si hay dos posibles
 * («42» con SK-00042 y #42), ninguno: la página muestra la lista.
 */
export function pedidoDestino(q: string, filas: { id: string; numero: string }[]): string | null {
  if (!esNumeroDePedido(q)) return null;
  const exacto = q.trim().toUpperCase();
  const iguales = filas.filter((f) => f.numero.toUpperCase() === exacto);
  if (iguales.length === 1) return iguales[0].id;
  const digitos = digitosDeNumero(q);
  if (digitos === null) return null;
  const mismos = filas.filter((f) => digitosDeNumero(f.numero) === digitos);
  return mismos.length === 1 ? mismos[0].id : null;
}

/** `clientes.proveedor_login` en palabras para la ficha. */
export function comoSeRegistro(proveedor: string | null): string {
  if (!proveedor) return "—";
  if (proveedor === "email") return "Correo y contraseña";
  if (proveedor === "google") return "Google";
  return proveedor.charAt(0).toUpperCase() + proveedor.slice(1);
}
```

- [ ] **Paso 4: los tipos, a mano (R4)**

En `saskesita/src/types/supabase.ts`, dentro de `Functions`:

1. Justo después de la línea `      buscar_catalogo: { Args: { p_filtros: Json }; Returns: Json }`, agregar:

```ts
      buscar_clientas_panel: {
        Args: { p_limite?: number; p_q: string }
        Returns: {
          creado_en: string
          email: string
          id: string
          nombre: string
          pedidos: number
          telefono: string
        }[]
      }
      buscar_pedidos_panel: {
        Args: { p_limite?: number; p_q: string }
        Returns: {
          creado_en: string
          email: string
          estado: Database["public"]["Enums"]["estado_pedido"]
          id: string
          metodo_pago: Database["public"]["Enums"]["metodo_pago"]
          nombre_destinatario: string
          numero: string
          telefono: string
          total: number
        }[]
      }
```

2. Justo antes de la línea `      pedir_envio_existencia: {` (después del cierre de `paquetes_por_volver`), agregar:

```ts
      pedidos_de_clienta_panel: {
        Args: { p_cliente_id: string }
        Returns: {
          como_invitada: boolean
          creado_en: string
          email: string
          estado: Database["public"]["Enums"]["estado_pedido"]
          id: string
          metodo_pago: Database["public"]["Enums"]["metodo_pago"]
          nombre_destinatario: string
          numero: string
          telefono: string
          total: number
        }[]
      }
```

Para comparar (nunca `npm run types:db`): `npx supabase gen types typescript --local > /tmp/tipos-0051.ts`, revisar con `grep -n -A14 "buscar_clientas_panel\|buscar_pedidos_panel\|pedidos_de_clienta_panel" /tmp/tipos-0051.ts` que las tres entradas digan lo mismo (el generador no marca `| null` en las columnas de `RETURNS TABLE`; las capas de datos las tratan como posibles `null`) y borrar `/tmp/tipos-0051.ts`.

- [ ] **Paso 5: correr y ver que pasa; tipos y lint**

```bash
npx vitest run --project unit tests/unit/busqueda-panel.test.ts
npx tsc --noEmit
npm run lint -- src/lib/panel/busqueda.ts src/types/supabase.ts tests/unit/busqueda-panel.test.ts
```

Esperado: 6 de 6; `tsc` sin errores; lint limpio.

- [ ] **Paso 6: commit**

```bash
git add src/types/supabase.ts src/lib/panel/busqueda.ts tests/unit/busqueda-panel.test.ts
git commit -F - <<'EOF'
feat(0051): tipos de las tres funciones y el módulo puro de la búsqueda

Los tipos van a mano en supabase.ts (R4). busqueda.ts decide sin la base lo
que hace /panel/buscar: limpia el q, cuenta las letras y números útiles,
reconoce un número de pedido (las formas de _pedido_por_numero) y elige el
pedido al que lleva directo (el exacto gana; si no, el único con esos
dígitos).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 8: Las capas de datos (`buscar-panel.ts` y `clientas-admin.ts`) con su contrato

**Files:**
- Create: `saskesita/src/lib/datos/buscar-panel.ts`
- Create: `saskesita/src/lib/datos/clientas-admin.ts`
- Create: `saskesita/tests/contract/buscar-panel.test.ts`

**Interfaces:**
- Consumes: los tipos de la Tarea 7 (`supabase.rpc` tipado), `TOPE_BUSQUEDA`; `createClient` (`@/lib/supabase/server`); `hoyEnTienda` (`@/lib/checkout/entrega`); `esSaldoVigente`, `sumarSaldoVigente` (`@/lib/checkout/saldo`); `EstadoPedido`, `MetodoPago`, `DireccionRow` (`@/types/database`).
- Produces: `FilaPedidoPanel`, `FilaClientaPanel`, `FilaPedidoSql`, `filaPedidoPanel`, `buscarPedidosPanel`, `buscarClientasPanel` (de `@/lib/datos/buscar-panel`); `FichaClienta`, `obtenerFichaClienta`, `pedidosDeClientaPanel` (de `@/lib/datos/clientas-admin`). Firmas en «Interfaces que comparte todo el plan».

- [ ] **Paso 1: la prueba de contrato que falla**

Crear `saskesita/tests/contract/buscar-panel.test.ts`:

```ts
/**
 * Parte 1 (0051) · Las capas de datos del buscador y de la ficha de clienta, con el cliente de Supabase
 * simulado: llaman a las funciones de la 0051 con el texto y el tope; convierten las filas; un error de la
 * base lanza con el nombre de la función (en el panel, «sin resultados» o un saldo en $0.00 falsos son peores
 * que la página de error); la ficha suma el saldo vigente como «Mi cuenta» (sumarSaldoVigente).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

interface Respuesta {
  data: unknown;
  error: { code?: string; message: string } | null;
}
/** select().eq() se espera directo (saldos, direcciones) o con maybeSingle() (clientes, puntos). */
interface Consulta {
  select: () => Consulta;
  eq: (columna: string, valor: unknown) => Consulta;
  maybeSingle: () => Promise<Respuesta>;
  then: (ok: (v: Respuesta) => unknown, mal?: (e: unknown) => unknown) => Promise<unknown>;
}
const db = vi.hoisted(() => ({
  rpc: {} as Record<string, Respuesta>,
  tablas: {} as Record<string, Respuesta>,
  llamadas: [] as { fn: string; args: unknown }[],
  filtros: [] as string[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (fn: string, args: unknown) => {
      db.llamadas.push({ fn, args });
      return db.rpc[fn] ?? { data: [], error: null };
    },
    from: (tabla: string) => {
      const r = (): Respuesta => db.tablas[tabla] ?? { data: null, error: null };
      const q: Consulta = {
        select: () => q,
        eq: (columna: string, valor: unknown) => {
          db.filtros.push(`${tabla}.${columna}=${String(valor)}`);
          return q;
        },
        maybeSingle: async () => r(),
        then: (ok: (v: Respuesta) => unknown, mal?: (e: unknown) => unknown) => Promise.resolve(r()).then(ok, mal),
      };
      return q;
    },
  }),
}));

import { buscarClientasPanel, buscarPedidosPanel } from "@/lib/datos/buscar-panel";
import { obtenerFichaClienta, pedidosDeClientaPanel } from "@/lib/datos/clientas-admin";

const FILA_PEDIDO = {
  id: "p1",
  numero: "SK-00042",
  nombre_destinatario: "  Ana María López ",
  email: "ana@saskesita.test",
  telefono: "+52 744 123 4567",
  estado: "pendiente_pago",
  metodo_pago: "transferencia_manual",
  total: "350.50",
  creado_en: "2026-12-20T18:00:00+00:00",
};
const CLIENTA = {
  id: "c1",
  nombre: "Ana María López",
  email: "ana@saskesita.test",
  telefono: "+52 744 123 4567",
  proveedor_login: "email",
  creado_en: "2026-11-02T17:00:00+00:00",
};
const DIRECCION = (id: string, es_principal: boolean, creado_en: string) => ({
  id,
  cliente_id: "c1",
  nombre_destinatario: "Ana María López",
  calle: `Calle ${id} 1`,
  ciudad: "Acapulco",
  estado: "Guerrero",
  cp: "39300",
  telefono: null,
  es_principal,
  creado_en,
});

beforeEach(() => {
  db.rpc = {};
  db.tablas = {};
  db.llamadas = [];
  db.filtros = [];
});

describe("buscador del panel · capas de datos", () => {
  it("buscarPedidosPanel llama a buscar_pedidos_panel con el texto y el tope de 30 y convierte las filas", async () => {
    db.rpc.buscar_pedidos_panel = { data: [FILA_PEDIDO], error: null };
    await expect(buscarPedidosPanel("ana lopez")).resolves.toEqual([
      {
        id: "p1",
        numero: "SK-00042",
        nombreDestinatario: "Ana María López",
        email: "ana@saskesita.test",
        telefono: "+52 744 123 4567",
        estado: "pendiente_pago",
        metodoPago: "transferencia_manual",
        total: 350.5,
        creadoEn: "2026-12-20T18:00:00+00:00",
        comoInvitada: false,
      },
    ]);
    expect(db.llamadas).toEqual([{ fn: "buscar_pedidos_panel", args: { p_q: "ana lopez", p_limite: 30 } }]);
    db.rpc.buscar_pedidos_panel = { data: null, error: null };
    await expect(buscarPedidosPanel("zz")).resolves.toEqual([]);
  });

  it("buscarClientasPanel llama a buscar_clientas_panel con el tope de 30 y convierte las filas", async () => {
    db.rpc.buscar_clientas_panel = {
      data: [{ id: "c1", nombre: " ", email: "ana@saskesita.test", telefono: null, creado_en: "2026-11-02T17:00:00+00:00", pedidos: 3 }],
      error: null,
    };
    await expect(buscarClientasPanel("ana")).resolves.toEqual([
      { id: "c1", nombre: null, email: "ana@saskesita.test", telefono: null, creadoEn: "2026-11-02T17:00:00+00:00", pedidos: 3 },
    ]);
    expect(db.llamadas).toEqual([{ fn: "buscar_clientas_panel", args: { p_q: "ana", p_limite: 30 } }]);
  });

  it("un error de la base lanza con el nombre de la función (no es «sin resultados»)", async () => {
    const error = { code: "PGRST301", message: "JWT expired" };
    db.rpc.buscar_pedidos_panel = { data: null, error };
    db.rpc.buscar_clientas_panel = { data: null, error };
    db.rpc.pedidos_de_clienta_panel = { data: null, error };
    await expect(buscarPedidosPanel("ana")).rejects.toThrow("buscarPedidosPanel: JWT expired");
    await expect(buscarClientasPanel("ana")).rejects.toThrow("buscarClientasPanel: JWT expired");
    await expect(pedidosDeClientaPanel("c1")).rejects.toThrow("pedidosDeClientaPanel: JWT expired");
  });

  it("pedidosDeClientaPanel llama a pedidos_de_clienta_panel y marca los de invitada", async () => {
    db.rpc.pedidos_de_clienta_panel = {
      data: [
        { ...FILA_PEDIDO, como_invitada: false },
        { ...FILA_PEDIDO, id: "p2", numero: "#1001", como_invitada: true },
      ],
      error: null,
    };
    const filas = await pedidosDeClientaPanel("c1");
    expect(filas.map((f) => [f.id, f.comoInvitada])).toEqual([
      ["p1", false],
      ["p2", true],
    ]);
    expect(db.llamadas).toEqual([{ fn: "pedidos_de_clienta_panel", args: { p_cliente_id: "c1" } }]);
  });

  it("obtenerFichaClienta: sin fila o con el uuid mal escrito da null; otro error lanza", async () => {
    await expect(obtenerFichaClienta("c1")).resolves.toBeNull();
    db.tablas.clientes = { data: null, error: { code: "22P02", message: "invalid input syntax for type uuid" } };
    await expect(obtenerFichaClienta("abc")).resolves.toBeNull();
    db.tablas.clientes = { data: null, error: { code: "PGRST301", message: "JWT expired" } };
    await expect(obtenerFichaClienta("c1")).rejects.toThrow("obtenerFichaClienta: JWT expired");
    db.tablas.clientes = { data: CLIENTA, error: null };
    db.tablas.saldos_a_favor = { data: null, error: { message: "permission denied for table saldos_a_favor" } };
    await expect(obtenerFichaClienta("c1")).rejects.toThrow("obtenerFichaClienta: permission denied for table saldos_a_favor");
  });

  it("obtenerFichaClienta suma el saldo vigente como «Mi cuenta», ordena los saldos y pone la dirección principal primero", async () => {
    db.tablas.clientes = { data: CLIENTA, error: null };
    db.tablas.cuenta_puntos = { data: { puntos: 120 }, error: null };
    db.tablas.saldos_a_favor = {
      data: [
        { monto: 100, estado: "disponible", expira_en: "2999-12-31" },
        { monto: "50.50", estado: "disponible", expira_en: null },
        { monto: 30, estado: "disponible", expira_en: "2000-01-01" }, // vencido
        { monto: 20, estado: "usado", expira_en: null }, // usado
        { monto: 10, estado: "disponible", expira_en: "2998-01-01" },
      ],
      error: null,
    };
    db.tablas.direcciones = {
      data: [
        DIRECCION("d1", false, "2026-11-03T00:00:00+00:00"),
        DIRECCION("d2", true, "2026-11-05T00:00:00+00:00"),
        DIRECCION("d3", false, "2026-11-01T00:00:00+00:00"),
      ],
      error: null,
    };
    const ficha = await obtenerFichaClienta("c1");
    expect(ficha).toMatchObject({
      id: "c1",
      nombre: "Ana María López",
      email: "ana@saskesita.test",
      telefono: "+52 744 123 4567",
      proveedorLogin: "email",
      creadoEn: "2026-11-02T17:00:00+00:00",
      puntos: 120,
      saldoVigente: 160.5,
      saldos: [
        { monto: 10, expiraEn: "2998-01-01" },
        { monto: 100, expiraEn: "2999-12-31" },
        { monto: 50.5, expiraEn: null },
      ],
    });
    expect(ficha?.direcciones.map((d) => d.id)).toEqual(["d2", "d3", "d1"]);
    // Cada lectura es de esta clienta.
    expect(db.filtros.sort()).toEqual([
      "clientes.id=c1",
      "cuenta_puntos.cliente_id=c1",
      "direcciones.cliente_id=c1",
      "saldos_a_favor.cliente_id=c1",
    ]);
    // Sin fila de puntos: 0 (como «Mi cuenta»).
    db.tablas.cuenta_puntos = { data: null, error: null };
    await expect(obtenerFichaClienta("c1")).resolves.toMatchObject({ puntos: 0 });
  });
});
```

- [ ] **Paso 2: correr y ver que falla**

```bash
npx vitest run --project contract tests/contract/buscar-panel.test.ts
```

Esperado: falla con `Failed to resolve import "@/lib/datos/buscar-panel"`.

- [ ] **Paso 3: `buscar-panel.ts`**

Crear `saskesita/src/lib/datos/buscar-panel.ts`:

```ts
/**
 * Parte 1 (0051) · El buscador del panel: las filas de buscar_pedidos_panel y buscar_clientas_panel
 * (supabase/migrations/0051_buscador_panel.sql). Las funciones son SECURITY INVOKER y piden el rol: se llaman
 * con la sesión de la dueña o de la auxiliar (el cliente normal de servidor), nunca con service role. Un
 * error de lectura lanza (la página de error del panel): no se confunde con «sin resultados».
 */
import { TOPE_BUSQUEDA } from "@/lib/panel/busqueda";
import { createClient } from "@/lib/supabase/server";
import type { EstadoPedido, MetodoPago } from "@/types/database";

/** Un pedido en /panel/buscar y en la ficha de clienta. */
export interface FilaPedidoPanel {
  id: string;
  numero: string;
  nombreDestinatario: string | null;
  email: string | null;
  telefono: string | null;
  estado: EstadoPedido;
  metodoPago: MetodoPago | null;
  total: number;
  creadoEn: string;
  /** Solo en la ficha: un pedido sin cuenta que coincide por correo o por teléfono. */
  comoInvitada: boolean;
}

/** Una clienta en /panel/buscar. */
export interface FilaClientaPanel {
  id: string;
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  creadoEn: string;
  pedidos: number;
}

/** Una fila de buscar_pedidos_panel o de pedidos_de_clienta_panel tal como llega de PostgREST. */
export interface FilaPedidoSql {
  id: string;
  numero: string;
  nombre_destinatario: string | null;
  email: string | null;
  telefono: string | null;
  estado: EstadoPedido;
  metodo_pago: MetodoPago | null;
  total: number | string;
  creado_en: string;
  como_invitada?: boolean | null;
}

interface FilaClientaSql {
  id: string;
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  creado_en: string;
  pedidos: number | string;
}

export function filaPedidoPanel(f: FilaPedidoSql): FilaPedidoPanel {
  return {
    id: f.id,
    numero: f.numero,
    nombreDestinatario: f.nombre_destinatario?.trim() || null,
    email: f.email,
    telefono: f.telefono,
    estado: f.estado,
    metodoPago: f.metodo_pago,
    total: Number(f.total),
    creadoEn: f.creado_en,
    comoInvitada: f.como_invitada === true,
  };
}

/** Los pedidos que coinciden con `q` (los más recientes primero, a lo más TOPE_BUSQUEDA). */
export async function buscarPedidosPanel(q: string): Promise<FilaPedidoPanel[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("buscar_pedidos_panel", { p_q: q, p_limite: TOPE_BUSQUEDA });
  if (error) throw new Error(`buscarPedidosPanel: ${error.message}`);
  return ((data ?? []) as FilaPedidoSql[]).map((f) => filaPedidoPanel(f));
}

/** Las clientas que coinciden con `q`, con su número de pedidos (solo la administradora recibe filas). */
export async function buscarClientasPanel(q: string): Promise<FilaClientaPanel[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("buscar_clientas_panel", { p_q: q, p_limite: TOPE_BUSQUEDA });
  if (error) throw new Error(`buscarClientasPanel: ${error.message}`);
  return ((data ?? []) as FilaClientaSql[]).map((f) => ({
    id: f.id,
    nombre: f.nombre?.trim() || null,
    email: f.email,
    telefono: f.telefono,
    creadoEn: f.creado_en,
    pedidos: Number(f.pedidos),
  }));
}
```

- [ ] **Paso 4: `clientas-admin.ts`**

Crear `saskesita/src/lib/datos/clientas-admin.ts`:

```ts
/**
 * Parte 1 (0051) · La ficha de una clienta en el panel (/panel/clientes/[id]): sus datos; su saldo a favor
 * vigente y sus puntos, con las mismas lecturas que «Mi cuenta» (cuenta_puntos, y saldos_a_favor sumados con
 * sumarSaldoVigente); sus direcciones guardadas, y sus pedidos (pedidos_de_clienta_panel: los de su cuenta y
 * los de invitada con su correo o su teléfono). Estas tablas solo las lee la administradora (RLS de la 0045).
 * Un error de lectura lanza: en el panel, un saldo de $0.00 o 0 puntos falsos son peores que la página de error.
 */
import { hoyEnTienda } from "@/lib/checkout/entrega";
import { esSaldoVigente, sumarSaldoVigente } from "@/lib/checkout/saldo";
import { createClient } from "@/lib/supabase/server";
import type { DireccionRow } from "@/types/database";
import { filaPedidoPanel, type FilaPedidoPanel, type FilaPedidoSql } from "./buscar-panel";

export interface FichaClienta {
  id: string;
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  proveedorLogin: string | null;
  creadoEn: string;
  puntos: number;
  /** El saldo a favor que puede usar hoy (el mismo criterio que crear_pedido y «Mi cuenta»). */
  saldoVigente: number;
  /** Los saldos vigentes, el que vence primero arriba; los que no caducan al final. */
  saldos: { monto: number; expiraEn: string | null }[];
  /** La principal primero. */
  direcciones: DireccionRow[];
}

function porVencimiento(a: { expiraEn: string | null }, b: { expiraEn: string | null }): number {
  if (a.expiraEn === b.expiraEn) return 0;
  if (a.expiraEn === null) return 1;
  if (b.expiraEn === null) return -1;
  return a.expiraEn < b.expiraEn ? -1 : 1;
}

/** La ficha de la clienta `id`; null si no existe (o si el id no es un uuid). */
export async function obtenerFichaClienta(id: string): Promise<FichaClienta | null> {
  const supabase = await createClient();
  const { data: c, error } = await supabase
    .from("clientes")
    .select("id, nombre, email, telefono, proveedor_login, creado_en")
    .eq("id", id)
    .maybeSingle();
  // Un id mal escrito en la URL (uuid inválido, 22P02) tampoco existe; otro error no es «no existe».
  if (error?.code === "22P02") return null;
  if (error) throw new Error(`obtenerFichaClienta: ${error.message}`);
  if (!c) return null;

  const [puntos, saldos, direcciones] = await Promise.all([
    supabase.from("cuenta_puntos").select("puntos").eq("cliente_id", id).maybeSingle(),
    supabase.from("saldos_a_favor").select("monto, estado, expira_en").eq("cliente_id", id),
    supabase.from("direcciones").select("*").eq("cliente_id", id),
  ]);
  for (const r of [puntos, saldos, direcciones]) {
    if (r.error) throw new Error(`obtenerFichaClienta: ${r.error.message}`);
  }

  const hoy = hoyEnTienda();
  const filasSaldo = saldos.data ?? [];
  return {
    id: c.id,
    nombre: c.nombre?.trim() || null,
    email: c.email,
    telefono: c.telefono,
    proveedorLogin: c.proveedor_login,
    creadoEn: c.creado_en,
    puntos: puntos.data?.puntos ?? 0,
    saldoVigente: sumarSaldoVigente(filasSaldo, hoy),
    saldos: filasSaldo
      .filter((s) => esSaldoVigente(s, hoy))
      .map((s) => ({ monto: Number(s.monto), expiraEn: s.expira_en }))
      .sort(porVencimiento),
    direcciones: [...((direcciones.data ?? []) as DireccionRow[])].sort(
      (a, b) => Number(b.es_principal) - Number(a.es_principal) || a.creado_en.localeCompare(b.creado_en),
    ),
  };
}

/** Los pedidos de la ficha: los de su cuenta y los de invitada con su correo o su teléfono. */
export async function pedidosDeClientaPanel(id: string): Promise<FilaPedidoPanel[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("pedidos_de_clienta_panel", { p_cliente_id: id });
  if (error) throw new Error(`pedidosDeClientaPanel: ${error.message}`);
  return ((data ?? []) as FilaPedidoSql[]).map((f) => filaPedidoPanel(f));
}
```

- [ ] **Paso 5: correr y ver que pasa; tipos y lint**

```bash
npx vitest run --project contract tests/contract/buscar-panel.test.ts
npx tsc --noEmit
npm run lint -- src/lib/datos/buscar-panel.ts src/lib/datos/clientas-admin.ts tests/contract/buscar-panel.test.ts
```

Esperado: 6 de 6; `tsc` sin errores; lint limpio. Si `tsc` se queja de `c.nombre?.trim()` o de `puntos.data?.puntos` (tipos de `select` con columnas), revisa que las columnas del `select` estén escritas igual que en `src/types/supabase.ts` (`proveedor_login`, `creado_en`, `puntos`, `expira_en`): un nombre mal escrito hace que el tipo de la fila sea un error de PostgREST.

- [ ] **Paso 6: commit**

```bash
git add src/lib/datos/buscar-panel.ts src/lib/datos/clientas-admin.ts tests/contract/buscar-panel.test.ts
git commit -F - <<'EOF'
feat(0051): capas de datos del buscador y de la ficha de clienta

buscar-panel.ts llama a buscar_pedidos_panel y buscar_clientas_panel con el
tope de 30 y la sesión de quien busca; clientas-admin.ts arma la ficha
(datos, saldo a favor vigente como «Mi cuenta», puntos, direcciones con la
principal primero) y trae sus pedidos con pedidos_de_clienta_panel. Un
error de la base lanza con el nombre de la función; un id que no existe o
mal escrito da null.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 9: La caja en la cabecera del panel y la página `/panel/buscar`

**Files:**
- Create: `saskesita/src/app/panel/_componentes/caja-busqueda.tsx`
- Create: `saskesita/src/app/panel/_componentes/tabla-pedidos-panel.tsx`
- Modify: `saskesita/src/app/panel/layout.tsx` (imports y líneas 81–84: la caja antes de `<main id="contenido">`, fuera de él)
- Create: `saskesita/src/app/panel/buscar/page.tsx`
- Create: `saskesita/tests/unit/caja-busqueda-panel.test.ts`
- Create: `saskesita/tests/unit/panel-buscar-pagina.test.ts`

**Interfaces:**
- Consumes: `buscarPedidosPanel`, `buscarClientasPanel`, `FilaPedidoPanel`, `FilaClientaPanel` (Tarea 8); `limpiarBusqueda`, `caracteresUtiles`, `pedidoDestino`, `TOPE_BUSQUEDA` (Tarea 7); `requiereRol` (`@/lib/auth/roles`); `puedeAcceder` (`@/lib/auth/permisos`, puro: la prueba del layout simula `@/lib/auth/roles`); `BadgeEstado`, `EncabezadoPanel`, `etiquetaMetodo` (`../_componentes/etiquetas`); `formatearInstante` (`@/lib/fechas`); `pesos` (`@/lib/formato`).
- Produces: `CajaBusqueda()` y `TablaPedidosPanel({ pedidos })` (la ficha de la Tarea 10 usa la tabla); la ruta `/panel/buscar`. Los textos: «Buscar pedido o clienta», «Número de pedido, correo, nombre o teléfono», «Buscar», «Escribe el número de pedido, el correo, el nombre o el teléfono (al menos 2 letras o números).», «Resultados para «…»», «Pedidos (n)», «Clientas (n)», «Mostramos los 30 más recientes. Escribe algo más para afinar la búsqueda.», «Ningún pedido coincide.», «Ninguna clienta coincide.», «No encontramos nada con "…".», el enlace «Ver» de cada pedido con el nombre accesible `Ver el pedido #<número>`.

Antes de escribir la página, leer en fase7a `node_modules/next/dist/docs/app/api-reference/functions/redirect.md` y `node_modules/next/dist/docs/app/api-reference/file-conventions/page.md`: `redirect` lanza y va fuera de `try/catch`; `searchParams` es una promesa.

- [ ] **Paso 1: las pruebas que fallan (la caja y el layout)**

Crear `saskesita/tests/unit/caja-busqueda-panel.test.ts`:

```ts
/**
 * Parte 1 (0051) · La caja «Buscar pedido o clienta» de la cabecera del panel: un formulario GET a
 * /panel/buscar que funciona sin JavaScript, con su etiqueta. El layout la pone FUERA de <main id="contenido">
 * (las pruebas del catálogo buscan su propio role="search" dentro de #contenido) y solo para quien tiene el
 * permiso «pedidos» (administradora y auxiliar; el almacén no).
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ obtenerUsuarioAdmin: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({ obtenerUsuarioAdmin: m.obtenerUsuarioAdmin }));
// El contador de reembolsos por transferir (solo la administradora) lee `compensaciones`.
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from: () => ({ select: () => ({ eq: async () => ({ count: 0 }) }) }) }),
}));
vi.mock("@/lib/datos/alertas-panel", () => ({
  leerAlertasPanel: async () => ({ ok: true, alertas: [], porRevisar: 0 }),
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/app/panel/_componentes/nav-panel", () => ({ NavPanel: () => null }));
vi.mock("@/app/panel/_componentes/barra-inferior", () => ({ BarraInferior: () => null }));
vi.mock("@/app/panel/_componentes/refrescar-al-volver", () => ({ RefrescarAlVolver: () => null }));
vi.mock("@/app/panel/_componentes/boton-cerrar-sesion", () => ({ BotonCerrarSesion: () => null }));

import LayoutPanel from "@/app/panel/layout";
import { CajaBusqueda } from "@/app/panel/_componentes/caja-busqueda";

/** Dónde está la caja en el árbol que devuelve el layout: fuera de <main id="contenido">, dentro, o no está. */
function dondeEstaLaCaja(nodo: unknown, enMain = false): "fuera" | "dentro" | null {
  if (Array.isArray(nodo)) {
    for (const n of nodo) {
      const r = dondeEstaLaCaja(n, enMain);
      if (r) return r;
    }
    return null;
  }
  if (!nodo || typeof nodo !== "object") return null;
  const n = nodo as { type?: unknown; props?: { id?: string; children?: unknown } };
  if (n.type === CajaBusqueda) return enMain ? "dentro" : "fuera";
  return dondeEstaLaCaja(n.props?.children, enMain || (n.type === "main" && n.props?.id === "contenido"));
}

async function layoutDe(rol: "administradora" | "auxiliar" | "almacen"): Promise<unknown> {
  m.obtenerUsuarioAdmin.mockResolvedValue({ activo: true, rol, nombre: "QA" });
  return LayoutPanel({ children: null });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("caja de búsqueda del panel", () => {
  it("es un formulario GET a /panel/buscar con el campo q, su etiqueta y el botón «Buscar»", () => {
    const h = renderToStaticMarkup(createElement(CajaBusqueda));
    for (const t of [
      'method="get"',
      'action="/panel/buscar"',
      'role="search"',
      'aria-label="Buscar pedido o clienta"',
      '<label for="buscar-panel" class="sr-only">Buscar pedido o clienta</label>',
      'id="buscar-panel"',
      'name="q"',
      'type="search"',
      'maxLength="200"',
      'autoComplete="off"',
      'placeholder="Número de pedido, correo, nombre o teléfono"',
      ">Buscar</button>",
    ])
      expect(h.toLowerCase(), t).toContain(t.toLowerCase());
  });

  it("el layout la pone fuera de #contenido para la administradora y la auxiliar, y no para el almacén", async () => {
    expect(dondeEstaLaCaja(await layoutDe("administradora"))).toBe("fuera");
    expect(dondeEstaLaCaja(await layoutDe("auxiliar"))).toBe("fuera");
    expect(dondeEstaLaCaja(await layoutDe("almacen"))).toBeNull();
  });
});
```

- [ ] **Paso 2: las pruebas que fallan (la página)**

Crear `saskesita/tests/unit/panel-buscar-pagina.test.ts`:

```ts
/**
 * Parte 1 (0051) · /panel/buscar (diseño, «Pantallas» 2): sin texto útil solo la ayuda; con el número de un
 * solo pedido, directo a su detalle; si no, «Pedidos» y, solo para la administradora, «Clientas» (cada una
 * enlaza a su ficha), con la nota cuando una sección llega al tope de 30; sin resultados, «No encontramos
 * nada con "…"» y la ayuda. Las capas de datos y el redirect van simulados.
 */
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FilaClientaPanel, FilaPedidoPanel } from "@/lib/datos/buscar-panel";

const m = vi.hoisted(() => ({
  requiereRol: vi.fn(),
  buscarPedidosPanel: vi.fn(),
  buscarClientasPanel: vi.fn(),
}));
vi.mock("@/lib/auth/roles", () => ({ requiereRol: m.requiereRol }));
vi.mock("@/lib/datos/buscar-panel", () => ({
  buscarPedidosPanel: m.buscarPedidosPanel,
  buscarClientasPanel: m.buscarClientasPanel,
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
}));
vi.mock("next/link", async () => {
  const { createElement: ce } = await import("react");
  return {
    default: (p: { href: string; className?: string; "aria-label"?: string; children?: ReactNode }) =>
      ce("a", { href: p.href, className: p.className, "aria-label": p["aria-label"] }, p.children),
  };
});

const { default: PaginaBuscar } = await import("@/app/panel/buscar/page");

const AYUDA = "Escribe el número de pedido, el correo, el nombre o el teléfono (al menos 2 letras o números).";
const AFINAR = "Mostramos los 30 más recientes. Escribe algo más para afinar la búsqueda.";

function pedido(id: string, numero: string, extra: Partial<FilaPedidoPanel> = {}): FilaPedidoPanel {
  return {
    id,
    numero,
    nombreDestinatario: "Ana María López",
    email: "ana@saskesita.test",
    telefono: "+52 744 123 4567",
    estado: "pendiente_pago",
    metodoPago: "transferencia_manual",
    total: 350,
    creadoEn: "2026-12-20T18:00:00+00:00",
    comoInvitada: false,
    ...extra,
  };
}
const CLIENTA: FilaClientaPanel = {
  id: "c1",
  nombre: "Ana María López",
  email: "ana@saskesita.test",
  telefono: null,
  creadoEn: "2026-11-02T17:00:00+00:00",
  pedidos: 3,
};

async function html(q: string | string[] | undefined): Promise<string> {
  return renderToStaticMarkup(createElement("div", null, await PaginaBuscar({ searchParams: Promise.resolve({ q }) })));
}

beforeEach(() => {
  vi.clearAllMocks();
  m.requiereRol.mockResolvedValue({ activo: true, rol: "administradora" });
  m.buscarPedidosPanel.mockResolvedValue([]);
  m.buscarClientasPanel.mockResolvedValue([]);
});

describe("/panel/buscar", () => {
  it("sin texto útil: solo la ayuda y no busca", async () => {
    for (const q of [undefined, "", "   ", "¿?", "a"]) {
      const h = await html(q);
      expect(h, String(q)).toContain(AYUDA);
      expect(h).not.toContain("Resultados para");
    }
    expect(m.buscarPedidosPanel).not.toHaveBeenCalled();
    expect(m.buscarClientasPanel).not.toHaveBeenCalled();
    expect(m.requiereRol).toHaveBeenCalledWith(["administradora", "auxiliar"]);
  });

  it("un número que da un solo pedido lleva a su detalle", async () => {
    m.buscarPedidosPanel.mockResolvedValue([pedido("p1", "SK-00042")]);
    await expect(html("sk42")).rejects.toThrow("REDIRECT /panel/pedidos/p1");
    // El número escrito tal cual gana aunque haya otro con los mismos dígitos.
    m.buscarPedidosPanel.mockResolvedValue([pedido("p1", "SK-00042"), pedido("p2", "#42")]);
    await expect(html("#42")).rejects.toThrow("REDIRECT /panel/pedidos/p2");
    expect(m.buscarClientasPanel).not.toHaveBeenCalled();
  });

  it("un número con dos pedidos posibles da la lista", async () => {
    m.buscarPedidosPanel.mockResolvedValue([pedido("p1", "SK-00042"), pedido("p2", "#42")]);
    const h = await html("42");
    expect(h).toContain("Pedidos (2)");
    expect(h).toContain('href="/panel/pedidos/p1"');
    expect(h).toContain('aria-label="Ver el pedido #SK-00042"');
    expect(h).toContain('aria-label="Ver el pedido #42"');
  });

  it("la auxiliar no ve clientas ni se buscan", async () => {
    m.requiereRol.mockResolvedValue({ activo: true, rol: "auxiliar" });
    m.buscarPedidosPanel.mockResolvedValue([pedido("p1", "SK-00042")]);
    const h = await html("ana");
    expect(h).toContain("Pedidos (1)");
    expect(h).not.toContain("Clientas (");
    expect(h).not.toContain("/panel/clientes/");
    expect(m.buscarClientasPanel).not.toHaveBeenCalled();
  });

  it("la administradora ve pedidos y clientas, la nota del tope y el enlace a la ficha", async () => {
    m.buscarPedidosPanel.mockResolvedValue(Array.from({ length: 30 }, (_, i) => pedido(`p${i}`, `SK-${10000 + i}`)));
    m.buscarClientasPanel.mockResolvedValue([CLIENTA]);
    const h = await html("ana lopez");
    expect(h).toContain("Resultados para «ana lopez»");
    expect(h).toContain("Pedidos (30)");
    expect(h).toContain("Clientas (1)");
    expect(h.split(AFINAR)).toHaveLength(2); // la nota, solo en Pedidos
    expect(h).toContain('<a href="/panel/clientes/c1"');
    expect(h).toContain("Ana María López");
    expect(h).toContain("Sin teléfono");
    expect(h).toContain("Recibe");
    expect(h).toContain("$350.00");
  });

  it('sin resultados: «No encontramos nada con "…"» y la ayuda', async () => {
    const h = await html("zqxjw");
    expect(h).toContain("No encontramos nada con &quot;zqxjw&quot;.");
    expect(h).toContain(AYUDA);
    expect(h).not.toContain("Pedidos (");
  });

  it("busca con el texto recortado", async () => {
    await html(["  ana lopez  ", "otra"]);
    expect(m.buscarPedidosPanel).toHaveBeenCalledWith("ana lopez");
    expect(m.buscarClientasPanel).toHaveBeenCalledWith("ana lopez");
  });
});
```

- [ ] **Paso 3: correr y ver que fallan**

```bash
npx vitest run --project unit tests/unit/caja-busqueda-panel.test.ts tests/unit/panel-buscar-pagina.test.ts
```

Esperado: las dos fallan con `Failed to resolve import "@/app/panel/_componentes/caja-busqueda"` y `"@/app/panel/buscar/page"`.

- [ ] **Paso 4: la caja**

Crear `saskesita/src/app/panel/_componentes/caja-busqueda.tsx`:

```tsx
/**
 * Parte 1 (0051) · La caja «Buscar pedido o clienta» de la cabecera del panel: un formulario GET a
 * /panel/buscar, sin JavaScript (funciona aunque el script de la página no cargue). El layout la pone fuera
 * de <main id="contenido"> y solo para quien tiene el permiso «pedidos» (administradora y auxiliar).
 */
export function CajaBusqueda() {
  return (
    <form
      method="get"
      action="/panel/buscar"
      role="search"
      aria-label="Buscar pedido o clienta"
      className="flex items-center gap-2"
    >
      <label htmlFor="buscar-panel" className="sr-only">
        Buscar pedido o clienta
      </label>
      <input
        id="buscar-panel"
        name="q"
        type="search"
        maxLength={200}
        autoComplete="off"
        placeholder="Número de pedido, correo, nombre o teléfono"
        className="min-w-0 flex-1 rounded-sm border border-linea bg-white px-3 py-1.5 text-sm text-tinta md:max-w-md"
      />
      <button
        type="submit"
        className="rounded-sm border border-linea bg-white px-3 py-1.5 text-xs text-tinta hover:border-dorado"
      >
        Buscar
      </button>
    </form>
  );
}
```

- [ ] **Paso 5: la tabla de pedidos (la usan `/panel/buscar` y la ficha)**

Crear `saskesita/src/app/panel/_componentes/tabla-pedidos-panel.tsx`:

```tsx
import Link from "next/link";
import type { FilaPedidoPanel } from "@/lib/datos/buscar-panel";
import { formatearInstante } from "@/lib/fechas";
import { pesos } from "@/lib/formato";
import { BadgeEstado, etiquetaMetodo } from "./etiquetas";

/**
 * Parte 1 (0051) · La tabla de pedidos de /panel/buscar y de la ficha de clienta: las columnas de
 * /panel/pedidos más quién recibe, y «como invitada» en los pedidos sin cuenta que la ficha junta por correo
 * o teléfono. Cada fila enlaza a su detalle.
 */
function formatearFecha(iso: string): string {
  return formatearInstante(iso, { day: "numeric", month: "short", year: "numeric" });
}

export function TablaPedidosPanel({ pedidos }: { pedidos: FilaPedidoPanel[] }) {
  return (
    <div className="overflow-x-auto rounded-md border border-linea bg-white">
      <table className="w-full min-w-[760px] text-sm">
        <thead>
          <tr className="border-b border-linea text-left text-xs uppercase tracking-wider text-gris">
            <th className="px-4 py-3 font-semibold">Pedido</th>
            <th className="px-4 py-3 font-semibold">Recibe</th>
            <th className="px-4 py-3 font-semibold">Cliente</th>
            <th className="px-4 py-3 font-semibold">Fecha</th>
            <th className="px-4 py-3 font-semibold">Método</th>
            <th className="px-4 py-3 font-semibold">Total</th>
            <th className="px-4 py-3 font-semibold">Estado</th>
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody>
          {pedidos.map((p) => {
            const numero = p.numero.replace(/^#+/, "");
            return (
              <tr key={p.id} className="border-b border-linea last:border-0 hover:bg-crema">
                <td className="px-4 py-3">
                  <div className="font-mono text-tinta">#{numero}</div>
                  {p.comoInvitada ? (
                    <span className="mt-1 inline-block rounded-full border border-linea bg-crema px-2 py-0.5 text-xs text-gris">
                      como invitada
                    </span>
                  ) : null}
                </td>
                <td className="px-4 py-3 text-tinta">{p.nombreDestinatario ?? "—"}</td>
                <td className="px-4 py-3">
                  <div className="text-tinta">{p.email ?? "—"}</div>
                  <div className="text-xs text-gris">{p.telefono ?? "Sin teléfono"}</div>
                </td>
                <td className="px-4 py-3 text-gris">{formatearFecha(p.creadoEn)}</td>
                <td className="px-4 py-3 text-gris">{etiquetaMetodo(p.metodoPago)}</td>
                <td className="px-4 py-3 font-mono text-tinta">{pesos(p.total)}</td>
                <td className="px-4 py-3">
                  <BadgeEstado estado={p.estado} />
                </td>
                <td className="px-4 py-3 text-right">
                  <Link
                    href={`/panel/pedidos/${p.id}`}
                    aria-label={`Ver el pedido #${numero}`}
                    className="text-dorado-osc hover:underline"
                  >
                    Ver
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
```

- [ ] **Paso 6: la caja en el layout, fuera de `#contenido`**

En `saskesita/src/app/panel/layout.tsx`:

1. Después de `import { obtenerUsuarioAdmin } from "@/lib/auth/roles";` agregar `import { puedeAcceder } from "@/lib/auth/permisos";`, y después de `import { BotonCerrarSesion } from "./_componentes/boton-cerrar-sesion";` agregar `import { CajaBusqueda } from "./_componentes/caja-busqueda";`.
2. Cambiar:

```tsx
      <main id="contenido" tabIndex={-1} className="flex-1 px-5 pb-28 pt-6 md:px-8 md:py-8">
        {alertas ? <BannerAlertas lectura={alertas} /> : null}
        {children}
      </main>
```

por:

```tsx
      <div className="flex flex-1 flex-col">
        {/* Parte 1 (0051): la caja de búsqueda va fuera de #contenido (las páginas tienen su propio role="search"). */}
        {puedeAcceder(admin.rol, "pedidos") ? (
          <div className="border-b border-linea bg-white px-5 py-3 md:px-8">
            <CajaBusqueda />
          </div>
        ) : null}
        <main id="contenido" tabIndex={-1} className="flex-1 px-5 pb-28 pt-6 md:px-8 md:py-8">
          {alertas ? <BannerAlertas lectura={alertas} /> : null}
          {children}
        </main>
      </div>
```

- [ ] **Paso 7: la página `/panel/buscar`**

Crear `saskesita/src/app/panel/buscar/page.tsx`:

```tsx
import Link from "next/link";
import { redirect } from "next/navigation";
import { requiereRol } from "@/lib/auth/roles";
import { buscarClientasPanel, buscarPedidosPanel, type FilaClientaPanel } from "@/lib/datos/buscar-panel";
import { formatearInstante } from "@/lib/fechas";
import { caracteresUtiles, limpiarBusqueda, pedidoDestino, TOPE_BUSQUEDA } from "@/lib/panel/busqueda";
import { EncabezadoPanel } from "../_componentes/etiquetas";
import { TablaPedidosPanel } from "../_componentes/tabla-pedidos-panel";

/**
 * Parte 1 (0051) · Buscar un pedido o a una clienta (la caja de la cabecera manda aquí con ?q=). Con el número
 * de un solo pedido lleva directo a su detalle; si no, «Pedidos» (administradora y auxiliar) y «Clientas»
 * (solo la administradora; cada una enlaza a su ficha). La base vuelve a revisar el rol (0051).
 */

const AYUDA = "Escribe el número de pedido, el correo, el nombre o el teléfono (al menos 2 letras o números).";
const AFINAR = `Mostramos los ${TOPE_BUSQUEDA} más recientes. Escribe algo más para afinar la búsqueda.`;

function formatearFecha(iso: string): string {
  return formatearInstante(iso, { day: "numeric", month: "short", year: "numeric" });
}

function TablaClientas({ clientas }: { clientas: FilaClientaPanel[] }) {
  return (
    <div className="overflow-x-auto rounded-md border border-linea bg-white">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-linea text-left text-xs uppercase tracking-wider text-gris">
            <th className="px-4 py-3 font-semibold">Clienta</th>
            <th className="px-4 py-3 font-semibold">Contacto</th>
            <th className="px-4 py-3 font-semibold">Alta</th>
            <th className="px-4 py-3 font-semibold">Nº de pedidos</th>
          </tr>
        </thead>
        <tbody>
          {clientas.map((c) => (
            <tr key={c.id} className="border-b border-linea last:border-0 hover:bg-crema">
              <td className="px-4 py-3">
                <Link href={`/panel/clientes/${c.id}`} className="text-tinta hover:text-dorado-osc hover:underline">
                  {c.nombre ?? "Sin nombre"}
                </Link>
              </td>
              <td className="px-4 py-3">
                <div className="text-tinta">{c.email ?? "—"}</div>
                <div className="text-xs text-gris">{c.telefono ?? "Sin teléfono"}</div>
              </td>
              <td className="px-4 py-3 text-gris">{formatearFecha(c.creadoEn)}</td>
              <td className="px-4 py-3 font-serif text-tinta">{c.pedidos}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function PaginaBuscar({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const admin = await requiereRol(["administradora", "auxiliar"]);
  const q = limpiarBusqueda((await searchParams).q);

  if (caracteresUtiles(q) < 2) {
    return (
      <div>
        <EncabezadoPanel titulo="Buscar" />
        <p className="text-sm text-gris">{AYUDA}</p>
      </div>
    );
  }

  const pedidos = await buscarPedidosPanel(q);
  // redirect lanza: va fuera de cualquier try/catch.
  const destino = pedidoDestino(q, pedidos);
  if (destino) redirect(`/panel/pedidos/${destino}`);

  const veClientas = admin.rol === "administradora";
  const clientas = veClientas ? await buscarClientasPanel(q) : [];

  if (pedidos.length === 0 && clientas.length === 0) {
    return (
      <div>
        <EncabezadoPanel titulo="Buscar" subtitulo={`Resultados para «${q}»`} />
        <div className="rounded-md border border-linea bg-white px-6 py-10 text-center">
          <p className="text-sm text-tinta">{`No encontramos nada con "${q}".`}</p>
          <p className="mt-2 text-sm text-gris">{AYUDA}</p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <EncabezadoPanel titulo="Buscar" subtitulo={`Resultados para «${q}»`} />

      <section aria-labelledby="resultados-pedidos" className="mb-8">
        <h2 id="resultados-pedidos" className="mb-3 font-serif text-lg text-tinta">
          Pedidos ({pedidos.length})
        </h2>
        {pedidos.length >= TOPE_BUSQUEDA ? <p className="mb-3 text-xs text-gris">{AFINAR}</p> : null}
        {pedidos.length === 0 ? (
          <p className="text-sm text-gris">Ningún pedido coincide.</p>
        ) : (
          <TablaPedidosPanel pedidos={pedidos} />
        )}
      </section>

      {veClientas ? (
        <section aria-labelledby="resultados-clientas">
          <h2 id="resultados-clientas" className="mb-3 font-serif text-lg text-tinta">
            Clientas ({clientas.length})
          </h2>
          {clientas.length >= TOPE_BUSQUEDA ? <p className="mb-3 text-xs text-gris">{AFINAR}</p> : null}
          {clientas.length === 0 ? (
            <p className="text-sm text-gris">Ninguna clienta coincide.</p>
          ) : (
            <TablaClientas clientas={clientas} />
          )}
        </section>
      ) : null}
    </div>
  );
}
```

- [ ] **Paso 8: correr y ver que pasan; el layout de antes sigue igual; tipos y lint**

```bash
npx vitest run --project unit tests/unit/caja-busqueda-panel.test.ts tests/unit/panel-buscar-pagina.test.ts tests/unit/panel-layout-alertas.test.ts
npx tsc --noEmit
npm run lint -- src/app/panel/_componentes/caja-busqueda.tsx src/app/panel/_componentes/tabla-pedidos-panel.tsx src/app/panel/layout.tsx src/app/panel/buscar/page.tsx tests/unit/caja-busqueda-panel.test.ts tests/unit/panel-buscar-pagina.test.ts
```

Esperado: 2 + 7 en verde y `panel-layout-alertas` igual que antes; `tsc` sin errores; lint limpio. Si `caja-busqueda-panel` falla en `maxLength="200"` o `autoComplete="off"`, compara en minúsculas (la prueba ya lo hace): React escribe `maxlength` y `autocomplete`.

- [ ] **Paso 9: commit**

```bash
git add src/app/panel/_componentes/caja-busqueda.tsx src/app/panel/_componentes/tabla-pedidos-panel.tsx src/app/panel/layout.tsx src/app/panel/buscar/page.tsx tests/unit/caja-busqueda-panel.test.ts tests/unit/panel-buscar-pagina.test.ts
git commit -F - <<'EOF'
feat(0051): caja «Buscar pedido o clienta» en el panel y la página /panel/buscar

La caja es un formulario GET (sin JavaScript) en la cabecera, fuera de
#contenido, para la administradora y la auxiliar. /panel/buscar: con el
número de un solo pedido lleva a su detalle; si no, «Pedidos» y, solo para
la administradora, «Clientas» con el enlace a su ficha; la nota del tope de
30 y «No encontramos nada con "…"» con la ayuda.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 10: La ficha de clienta y el enlace desde `/panel/clientes`

**Files:**
- Create: `saskesita/src/app/panel/clientes/[id]/page.tsx`
- Modify: `saskesita/src/app/panel/clientes/page.tsx` (import de `Link`; el nombre de las líneas 76–78 enlaza a la ficha)
- Create: `saskesita/tests/unit/panel-ficha-clienta.test.ts`

**Interfaces:**
- Consumes: `obtenerFichaClienta`, `pedidosDeClientaPanel`, `FichaClienta` (Tarea 8); `TablaPedidosPanel` (Tarea 9); `comoSeRegistro` (Tarea 7); `requiereRol`; `notFound` (`next/navigation`); `formatearInstante`, `pesos`, `fechaDia` (`@/lib/plazos/formato`).
- Produces: la ruta `/panel/clientes/[id]` (`requiereRol(["administradora"])`; un id que no existe o mal escrito da `notFound()`). Los textos: «← Volver a Clientes», «Clienta desde el …», «Datos», «Correo», «Teléfono», «Cómo se registró», «Alta», «Saldo a favor y puntos», «Saldo a favor vigente», «Puntos», «Vence el …», «No caduca», «Sin saldo a favor vigente.», «Direcciones guardadas», «Principal», «No tiene direcciones guardadas.», «Pedidos (n)», «Los marcados «como invitada» los hizo sin entrar a su cuenta, con su mismo correo o teléfono.», «Todavía no tiene pedidos.».

Antes de escribir la página, leer en fase7a `node_modules/next/dist/docs/app/api-reference/functions/not-found.md` y `node_modules/next/dist/docs/app/api-reference/file-conventions/not-found.md`.

- [ ] **Paso 1: la prueba que falla**

Crear `saskesita/tests/unit/panel-ficha-clienta.test.ts`:

```ts
/**
 * Parte 1 (0051) · La ficha de clienta (/panel/clientes/[id]; diseño, «Pantallas» 3): solo la administradora;
 * un id que no existe da notFound; sus datos, el saldo a favor vigente y los puntos, las direcciones con la
 * principal marcada y todos sus pedidos, los de invitada marcados «como invitada» con su nota. Y /panel/clientes
 * enlaza el nombre de cada clienta a su ficha (diseño, «Pantallas» 4). Las capas de datos van simuladas.
 */
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FilaPedidoPanel } from "@/lib/datos/buscar-panel";
import type { FichaClienta } from "@/lib/datos/clientas-admin";

const m = vi.hoisted(() => ({
  requiereRol: vi.fn(),
  obtenerFichaClienta: vi.fn(),
  pedidosDeClientaPanel: vi.fn(),
  listarClientes: vi.fn(),
}));
vi.mock("@/lib/auth/roles", () => ({ requiereRol: m.requiereRol }));
vi.mock("@/lib/datos/clientas-admin", () => ({
  obtenerFichaClienta: m.obtenerFichaClienta,
  pedidosDeClientaPanel: m.pedidosDeClientaPanel,
}));
vi.mock("@/lib/datos/reportes-admin", () => ({ listarClientes: m.listarClientes }));
vi.mock("@/components/ui/Paginacion", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
}));
vi.mock("next/link", async () => {
  const { createElement: ce } = await import("react");
  return {
    default: (p: { href: string; className?: string; "aria-label"?: string; children?: ReactNode }) =>
      ce("a", { href: p.href, className: p.className, "aria-label": p["aria-label"] }, p.children),
  };
});

const { default: PaginaFicha } = await import("@/app/panel/clientes/[id]/page");
const { default: PaginaClientes } = await import("@/app/panel/clientes/page");

const NOTA = "Los marcados «como invitada» los hizo sin entrar a su cuenta, con su mismo correo o teléfono.";
const FICHA: FichaClienta = {
  id: "c1",
  nombre: "Ana María López",
  email: "ana@saskesita.test",
  telefono: "+52 744 123 4567",
  proveedorLogin: "google",
  creadoEn: "2026-11-02T17:00:00+00:00",
  puntos: 120,
  saldoVigente: 160.5,
  saldos: [
    { monto: 110, expiraEn: "2027-03-31" },
    { monto: 50.5, expiraEn: null },
  ],
  direcciones: [
    {
      id: "d2",
      cliente_id: "c1",
      nombre_destinatario: "Ana María López",
      calle: "Costera Miguel Alemán 123",
      ciudad: "Acapulco",
      estado: "Guerrero",
      cp: "39300",
      telefono: null,
      es_principal: true,
      creado_en: "2026-11-05T00:00:00+00:00",
    },
    {
      id: "d1",
      cliente_id: "c1",
      nombre_destinatario: "Lucía López",
      calle: "Av. Cuauhtémoc 45",
      ciudad: "Chilpancingo",
      estado: "Guerrero",
      cp: "39000",
      telefono: null,
      es_principal: false,
      creado_en: "2026-11-03T00:00:00+00:00",
    },
  ],
};
function pedido(id: string, numero: string, comoInvitada: boolean): FilaPedidoPanel {
  return {
    id,
    numero,
    nombreDestinatario: "Ana María López",
    email: "ana@saskesita.test",
    telefono: null,
    estado: "pagado",
    metodoPago: "transferencia_manual",
    total: 350,
    creadoEn: "2026-12-20T18:00:00+00:00",
    comoInvitada,
  };
}

const ficha = async (id = "c1") =>
  renderToStaticMarkup(createElement("div", null, await PaginaFicha({ params: Promise.resolve({ id }) })));

beforeEach(() => {
  vi.clearAllMocks();
  m.requiereRol.mockResolvedValue({ activo: true, rol: "administradora" });
  m.obtenerFichaClienta.mockResolvedValue(FICHA);
  m.pedidosDeClientaPanel.mockResolvedValue([]);
});

describe("ficha de clienta", () => {
  it("solo la administradora; un id que no existe da notFound y no pide los pedidos", async () => {
    m.obtenerFichaClienta.mockResolvedValue(null);
    await expect(ficha("no-existe")).rejects.toThrow("NOT_FOUND");
    expect(m.requiereRol).toHaveBeenCalledWith(["administradora"]);
    expect(m.obtenerFichaClienta).toHaveBeenCalledWith("no-existe");
    expect(m.pedidosDeClientaPanel).not.toHaveBeenCalled();
  });

  it("muestra los datos, el saldo vigente, los puntos y las direcciones con la principal marcada", async () => {
    const h = await ficha();
    for (const t of [
      '<a href="/panel/clientes"',
      "← Volver a Clientes",
      ">Ana María López</h1>",
      "Clienta desde el 2 de noviembre de 2026",
      "Datos",
      "ana@saskesita.test",
      "+52 744 123 4567",
      "Cómo se registró",
      "Google",
      "Saldo a favor y puntos",
      "Saldo a favor vigente",
      "$160.50",
      "Puntos",
      ">120<",
      "$110.00 · Vence el 31 de marzo de 2027",
      "$50.50 · No caduca",
      "Direcciones guardadas",
      "Costera Miguel Alemán 123",
      "Acapulco, Guerrero, CP 39300",
      "Principal",
      "Av. Cuauhtémoc 45",
    ])
      expect(h, t).toContain(t);
    // «Principal» va en la primera dirección, no en la segunda.
    expect(h.indexOf("Principal")).toBeLessThan(h.indexOf("Av. Cuauhtémoc 45"));
    expect(h.split(">Principal<")).toHaveLength(2);
    expect(m.pedidosDeClientaPanel).toHaveBeenCalledWith("c1");
  });

  it("los pedidos de invitada van marcados «como invitada» con la nota", async () => {
    m.pedidosDeClientaPanel.mockResolvedValue([pedido("p1", "SK-00042", false), pedido("p2", "#1001", true)]);
    const h = await ficha();
    expect(h).toContain("Pedidos (2)");
    expect(h).toContain(NOTA);
    expect(h.split(">como invitada<")).toHaveLength(2);
    expect(h).toContain('aria-label="Ver el pedido #SK-00042"');
    expect(h).toContain('aria-label="Ver el pedido #1001"');
    // Sin pedidos de invitada, sin la nota.
    m.pedidosDeClientaPanel.mockResolvedValue([pedido("p1", "SK-00042", false)]);
    expect(await ficha()).not.toContain(NOTA);
  });

  it("sin pedidos, sin saldo y sin direcciones lo dice", async () => {
    m.obtenerFichaClienta.mockResolvedValue({
      ...FICHA,
      nombre: null,
      telefono: null,
      proveedorLogin: null,
      saldoVigente: 0,
      saldos: [],
      puntos: 0,
      direcciones: [],
    });
    const h = await ficha();
    for (const t of [
      ">Sin nombre</h1>",
      "Sin teléfono",
      "Sin saldo a favor vigente.",
      "$0.00",
      "No tiene direcciones guardadas.",
      "Pedidos (0)",
      "Todavía no tiene pedidos.",
    ])
      expect(h, t).toContain(t);
  });

  it("la lista de Clientes enlaza el nombre de cada clienta a su ficha", async () => {
    m.listarClientes.mockResolvedValue({
      filas: [
        { id: "c1", nombre: "Ana María López", email: "ana@saskesita.test", telefono: null, creadoEn: "2026-11-02T17:00:00+00:00", numPedidos: 2 },
        { id: "c2", nombre: null, email: "sin-nombre@saskesita.test", telefono: null, creadoEn: "2026-11-01T17:00:00+00:00", numPedidos: 0 },
      ],
      total: 2,
    });
    const h = renderToStaticMarkup(
      createElement("div", null, await PaginaClientes({ searchParams: Promise.resolve({}) })),
    );
    expect(h).toMatch(/<a href="\/panel\/clientes\/c1"[^>]*>Ana María López<\/a>/);
    expect(h).toMatch(/<a href="\/panel\/clientes\/c2"[^>]*>Sin nombre<\/a>/);
  });
});
```

- [ ] **Paso 2: correr y ver que falla**

```bash
npx vitest run --project unit tests/unit/panel-ficha-clienta.test.ts
```

Esperado: falla con `Failed to resolve import "@/app/panel/clientes/[id]/page"`.

- [ ] **Paso 3: la ficha**

Crear `saskesita/src/app/panel/clientes/[id]/page.tsx`:

```tsx
import Link from "next/link";
import { notFound } from "next/navigation";
import { requiereRol } from "@/lib/auth/roles";
import { obtenerFichaClienta, pedidosDeClientaPanel } from "@/lib/datos/clientas-admin";
import { formatearInstante } from "@/lib/fechas";
import { pesos } from "@/lib/formato";
import { comoSeRegistro } from "@/lib/panel/busqueda";
import { fechaDia } from "@/lib/plazos/formato";
import { EncabezadoPanel } from "../../_componentes/etiquetas";
import { TablaPedidosPanel } from "../../_componentes/tabla-pedidos-panel";

/**
 * Parte 1 (0051) · La ficha de una clienta: sus datos, su saldo a favor vigente y sus puntos (las mismas
 * lecturas que «Mi cuenta»), sus direcciones guardadas y todos sus pedidos: los de su cuenta y los que hizo
 * como invitada con su mismo correo o teléfono (no se juntan en la base: solo se muestran juntos).
 * Solo la administradora (la base también lo revisa: RLS de la 0045 y pedidos_de_clienta_panel).
 */

function fechaLarga(iso: string): string {
  return formatearInstante(iso, { day: "numeric", month: "long", year: "numeric" });
}

function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-gris">{etiqueta}</dt>
      <dd className="text-tinta">{children}</dd>
    </div>
  );
}

export default async function PaginaFichaClienta({ params }: { params: Promise<{ id: string }> }) {
  await requiereRol(["administradora"]);
  const { id } = await params;

  // Primero la ficha: un id que no existe (o mal escrito) da 404 antes de pedir los pedidos.
  const ficha = await obtenerFichaClienta(id);
  if (!ficha) notFound();
  const pedidos = await pedidosDeClientaPanel(id);
  const hayDeInvitada = pedidos.some((p) => p.comoInvitada);

  return (
    <div>
      <Link href="/panel/clientes" className="mb-4 inline-block text-sm text-dorado-osc hover:underline">
        ← Volver a Clientes
      </Link>
      <EncabezadoPanel titulo={ficha.nombre ?? "Sin nombre"} subtitulo={`Clienta desde el ${fechaLarga(ficha.creadoEn)}`} />

      <div className="mb-8 grid gap-4 md:grid-cols-3">
        <section aria-labelledby="ficha-datos" className="rounded-md border border-linea bg-white p-5">
          <h2 id="ficha-datos" className="mb-3 font-serif text-lg text-tinta">
            Datos
          </h2>
          <dl className="space-y-2 text-sm">
            <Dato etiqueta="Correo">{ficha.email ?? "—"}</Dato>
            <Dato etiqueta="Teléfono">{ficha.telefono ?? "Sin teléfono"}</Dato>
            <Dato etiqueta="Cómo se registró">{comoSeRegistro(ficha.proveedorLogin)}</Dato>
            <Dato etiqueta="Alta">{fechaLarga(ficha.creadoEn)}</Dato>
          </dl>
        </section>

        <section aria-labelledby="ficha-saldo" className="rounded-md border border-linea bg-white p-5">
          <h2 id="ficha-saldo" className="mb-3 font-serif text-lg text-tinta">
            Saldo a favor y puntos
          </h2>
          <dl className="space-y-2 text-sm">
            <Dato etiqueta="Saldo a favor vigente">{pesos(ficha.saldoVigente)}</Dato>
            <Dato etiqueta="Puntos">{ficha.puntos}</Dato>
          </dl>
          {ficha.saldos.length === 0 ? (
            <p className="mt-3 text-xs text-gris">Sin saldo a favor vigente.</p>
          ) : (
            <ul className="mt-3 space-y-1 text-xs text-gris">
              {ficha.saldos.map((s, i) => (
                <li key={`${s.expiraEn ?? "sin"}-${i}`}>
                  {`${pesos(s.monto)} · ${s.expiraEn ? `Vence el ${fechaDia(s.expiraEn)}` : "No caduca"}`}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="ficha-direcciones" className="rounded-md border border-linea bg-white p-5">
          <h2 id="ficha-direcciones" className="mb-3 font-serif text-lg text-tinta">
            Direcciones guardadas
          </h2>
          {ficha.direcciones.length === 0 ? (
            <p className="text-sm text-gris">No tiene direcciones guardadas.</p>
          ) : (
            <ul className="space-y-3 text-sm">
              {ficha.direcciones.map((d) => (
                <li key={d.id}>
                  <div className="text-tinta">
                    {d.nombre_destinatario}
                    {d.es_principal ? (
                      <span className="ml-2 rounded-full border border-linea bg-crema px-2 py-0.5 text-xs text-gris">
                        Principal
                      </span>
                    ) : null}
                  </div>
                  <div className="text-gris">{d.calle}</div>
                  <div className="text-gris">{`${d.ciudad}, ${d.estado}, CP ${d.cp}`}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section aria-labelledby="ficha-pedidos">
        <h2 id="ficha-pedidos" className="mb-3 font-serif text-lg text-tinta">
          Pedidos ({pedidos.length})
        </h2>
        {hayDeInvitada ? (
          <p className="mb-3 text-xs text-gris">
            Los marcados «como invitada» los hizo sin entrar a su cuenta, con su mismo correo o teléfono.
          </p>
        ) : null}
        {pedidos.length === 0 ? (
          <p className="text-sm text-gris">Todavía no tiene pedidos.</p>
        ) : (
          <TablaPedidosPanel pedidos={pedidos} />
        )}
      </section>
    </div>
  );
}
```

- [ ] **Paso 4: el nombre de cada clienta enlaza a su ficha**

En `saskesita/src/app/panel/clientes/page.tsx`:

1. Después de `import { formatearInstante } from "@/lib/fechas";` agregar `import Link from "next/link";`.
2. Cambiar:

```tsx
                        <span className="text-tinta">
                          {c.nombre?.trim() || "Sin nombre"}
                        </span>
```

por:

```tsx
                        <Link
                          href={`/panel/clientes/${c.id}`}
                          className="text-tinta hover:text-dorado-osc hover:underline"
                        >
                          {c.nombre?.trim() || "Sin nombre"}
                        </Link>
```

- [ ] **Paso 5: correr y ver que pasa; tipos y lint**

```bash
npx vitest run --project unit tests/unit/panel-ficha-clienta.test.ts
npx tsc --noEmit
npm run lint -- "src/app/panel/clientes/[id]/page.tsx" src/app/panel/clientes/page.tsx tests/unit/panel-ficha-clienta.test.ts
```

Esperado: 5 de 5; `tsc` sin errores; lint limpio. Si `"Clienta desde el 2 de noviembre de 2026"` sale con otro día, la fecha de la prueba se recorrió por la zona: `formatearInstante` usa la hora del Centro (17:00 UTC es el mismo día); no cambies la prueba a otra hora sin revisar por qué.

- [ ] **Paso 6: commit**

```bash
git add "src/app/panel/clientes/[id]/page.tsx" src/app/panel/clientes/page.tsx tests/unit/panel-ficha-clienta.test.ts
git commit -F - <<'EOF'
feat(0051): ficha de clienta en el panel y el enlace desde Clientes

/panel/clientes/[id] (solo la administradora): datos, saldo a favor vigente
y puntos, direcciones con la principal marcada y todos sus pedidos, los de
invitada marcados «como invitada» con su nota. Un id que no existe da 404.
En /panel/clientes el nombre de cada clienta abre su ficha.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 11: E2E por rol (con axe), las guardias y el enlace de Clientes

**Files:**
- Create: `saskesita/tests/buscador-panel.dinero.spec.ts`
- Modify: `saskesita/tests/guardias.publico.spec.ts` (`RUTAS_PANEL` y `RUTAS_CON_DETALLE`)
- Modify: `saskesita/tests/admin-operacion.admin.spec.ts` (una prueba al final del `describe` «Panel · Clientes (/panel/clientes)»)

**Interfaces:**
- Consumes: todo lo anterior, ya construido; `nuevoContexto`, `entrarPorPantalla` (`tests/helpers/acceso.ts`); `axeDePagina` (`tests/helpers/axe.ts`); `crearAdmin`, `crearUsuario`; `pedir`, `sql`, `PedidoCreado` (`tests/helpers/pedido-y-pago.ts`); `asegurarConfig`, `crearVariante`, `limpiarTodo`, `telefonoPrueba` (`tests/helpers/siembra.ts`).
- Produces: los títulos que usa la matriz (Tarea 12): «administradora: el número lleva al detalle; …», «auxiliar: busca y ve pedidos, …», «almacén: no ve la caja …» y «cada fila enlaza a la ficha de la clienta».

Las pantallas ya existen (Tareas 9 y 10): estas pruebas son de caracterización y pasan a la primera. Lo que demuestra que sí miran algo: la corrida con la suite encendida (Paso 6) y que cada prueba revisa lo que NO debe verse (la sección de clientas, la caja del almacén).

- [ ] **Paso 1: el E2E por rol**

Crear `saskesita/tests/buscador-panel.dinero.spec.ts`:

```ts
/**
 * Parte 1 (0051) · E2E del buscador del panel y la ficha de clienta, por rol (diseño, «Pruebas»):
 *  - administradora: el número de un pedido la lleva directo a su detalle; el nombre de la clienta, a la lista
 *    (pedidos y clientas) y de ahí a su ficha, que muestra el pedido que hizo «como invitada» (por su
 *    teléfono); axe en /panel/buscar y en la ficha;
 *  - auxiliar: busca y ve pedidos, sin la sección de clientas; la ficha abierta a mano la regresa a /panel;
 *  - almacén: no ve la caja y /panel/buscar la regresa a /panel.
 * Cada rol es una integrante nueva (crearAdmin) que entra por la pantalla con su propia IP (nuevoContexto,
 * R14). Los pedidos se crean como la tienda web (pedir: service role con el auth_uid de la clienta): pasa igual
 * con la tienda apagada y con la suite encendida. Todo lleva la MARCA; el nombre lleva L (la MARCA solo con
 * letras), así la búsqueda solo encuentra lo de esta corrida.
 */
import "./helpers/setup-ws";
import type { Browser, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { axeDePagina } from "./helpers/axe";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { pedir, sql, type PedidoCreado } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo, telefonoPrueba } from "./helpers/siembra";

const L = MARCA.replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)]);
const NOMBRE = `Ximena ${L} Quintanar`;
const AVISO_INVITADA = "Los marcados «como invitada» los hizo sin entrar a su cuenta, con su mismo correo o teléfono.";
const sinGato = (numero: string) => numero.replace(/^#+/, "");

test.describe("E2E · buscador del panel y ficha de clienta (0051)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  // Una sola siembra para las tres pruebas (con fullyParallel, cada worker correría su propio beforeAll).
  test.describe.configure({ mode: "default" });

  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let alm: UsuarioPrueba;
  let clienta: UsuarioPrueba;
  let telefono: string;
  let deCuenta: PedidoCreado;
  let deInvitada: PedidoCreado;

  test.beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin("administradora");
    aux = await crearAdmin("auxiliar");
    alm = await crearAdmin("almacen");
    clienta = await crearUsuario();
    telefono = telefonoPrueba();
    await sql("update public.clientes set nombre = $1, telefono = $2 where id = $3", [
      NOMBRE,
      `+52 ${telefono}`,
      clienta.clienteId,
    ]);
    const v = await crearVariante({ precio: 250, stock: 5 });
    deCuenta = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], {
      sb: clienta.sb,
      email: clienta.email,
      extra: { nombre: NOMBRE },
    });
    // De invitada (sin cuenta), con otro correo y el mismo teléfono: la ficha lo junta por el teléfono.
    deInvitada = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], {
      extra: { nombre: `Recibe ${L}`, telefono },
    });
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  async function entrar(browser: Browser, u: UsuarioPrueba): Promise<Page> {
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    await entrarPorPantalla(page, u.email, u.password);
    return page;
  }
  /** Escribe en la caja de la cabecera y busca (un formulario GET: navega sin JavaScript). */
  async function buscar(page: Page, q: string): Promise<void> {
    const caja = page.getByRole("search", { name: "Buscar pedido o clienta" });
    await caja.getByRole("searchbox", { name: "Buscar pedido o clienta" }).fill(q);
    await caja.getByRole("button", { name: "Buscar" }).click();
  }
  async function sinViolaciones(page: Page): Promise<void> {
    const r = await axeDePagina(page, /Panel · Saskesita$/);
    expect(r.violations.map((x) => `${x.id} (${x.nodes.length})`)).toEqual([]);
  }
  const enlaceDe = (page: Page, p: PedidoCreado) =>
    page.getByRole("link", { name: `Ver el pedido #${sinGato(p.numero)}` });

  test("administradora: el número lleva al detalle; el nombre, a la lista y a la ficha con el pedido «como invitada»", async ({
    browser,
  }) => {
    const page = await entrar(browser, jefa);
    const main = page.locator("#contenido");

    // 1. El número, en minúsculas: directo a su detalle.
    await buscar(page, deCuenta.numero.toLowerCase());
    await page.waitForURL(new RegExp(`/panel/pedidos/${deCuenta.id}$`));

    // 2. El nombre, en mayúsculas: la lista con su pedido y su fila de clienta.
    await buscar(page, `XIMENA ${L.toUpperCase()}`);
    await page.waitForURL(/\/panel\/buscar\?q=/);
    await expect(main.getByRole("heading", { name: "Pedidos (1)", level: 2 })).toBeVisible();
    await expect(enlaceDe(page, deCuenta)).toBeVisible();
    await expect(main.getByRole("heading", { name: "Clientas (1)", level: 2 })).toBeVisible();
    await sinViolaciones(page);

    // 3. La ficha: sus datos y sus dos pedidos, el de invitada marcado.
    await main.getByRole("link", { name: NOMBRE }).click();
    await page.waitForURL(new RegExp(`/panel/clientes/${clienta.clienteId}$`));
    await expect(main.getByRole("heading", { name: NOMBRE, level: 1 })).toBeVisible();
    await expect(main.getByText(`+52 ${telefono}`, { exact: true })).toBeVisible();
    await expect(main.getByRole("heading", { name: "Pedidos (2)", level: 2 })).toBeVisible();
    const fila = (p: PedidoCreado) => main.getByRole("row").filter({ has: enlaceDe(page, p) });
    await expect(fila(deInvitada).getByText("como invitada", { exact: true })).toBeVisible();
    await expect(fila(deCuenta).getByText("como invitada", { exact: true })).toHaveCount(0);
    await expect(main.getByText(AVISO_INVITADA)).toBeVisible();
    await sinViolaciones(page);
    await page.context().close();
  });

  test("auxiliar: busca y ve pedidos, sin sección de clientas; la ficha a mano la regresa a /panel", async ({
    browser,
  }) => {
    const page = await entrar(browser, aux);
    const main = page.locator("#contenido");
    await buscar(page, `ximena ${L}`);
    await page.waitForURL(/\/panel\/buscar\?q=/);
    await expect(main.getByRole("heading", { name: "Pedidos (1)", level: 2 })).toBeVisible();
    await expect(enlaceDe(page, deCuenta)).toBeVisible();
    await expect(main.getByRole("heading", { name: /^Clientas/ })).toHaveCount(0);
    await expect(main.getByRole("link", { name: NOMBRE })).toHaveCount(0);
    await page.goto(`/panel/clientes/${clienta.clienteId}`);
    await expect(page).toHaveURL(/\/panel$/);
    await page.context().close();
  });

  test("almacén: no ve la caja y /panel/buscar la regresa a /panel", async ({ browser }) => {
    const page = await entrar(browser, alm);
    await page.goto("/panel");
    await expect(page.locator("#contenido")).toBeVisible();
    await expect(page.getByRole("search", { name: "Buscar pedido o clienta" })).toHaveCount(0);
    await expect(page.locator("#buscar-panel")).toHaveCount(0);
    await page.goto(`/panel/buscar?q=${encodeURIComponent(deCuenta.numero)}`);
    await expect(page).toHaveURL(/\/panel$/);
    await page.context().close();
  });
});
```

- [ ] **Paso 2: las guardias sin sesión**

En `saskesita/tests/guardias.publico.spec.ts`:

1. En `RUTAS_PANEL`, después de `  "/panel/preventas",` agregar `  "/panel/buscar",`.
2. En `RUTAS_CON_DETALLE`, después de `` `/panel/preventas/${ID}`, `` agregar:

```ts
  `/panel/clientes/${ID}`,
  "/panel/buscar?q=SK-00001",
```

- [ ] **Paso 3: el enlace de cada fila de Clientes (sesión compartida de la administradora, solo navega)**

En `saskesita/tests/admin-operacion.admin.spec.ts`, dentro de `test.describe("Panel · Clientes (/panel/clientes)", …)`, justo después del cierre de la prueba «la tabla lista clientes con sus columnas» (sus últimas líneas son `    const filas = page.locator("tbody tr");`, `    expect(await filas.count()).toBeGreaterThanOrEqual(1);` y `  });`), agregar:

```ts

  test("cada fila enlaza a la ficha de la clienta", async ({ page }) => {
    // Parte 1 (0051): el nombre abre /panel/clientes/<id>; la ficha solo se lee, no se cambia nada.
    const enlace = page.locator("tbody tr").first().getByRole("link");
    await expect(enlace).toHaveAttribute("href", /^\/panel\/clientes\/[0-9a-f-]{36}$/);
    await enlace.click();
    await page.waitForURL(/\/panel\/clientes\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name: "Datos", level: 2 })).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Pedidos \(\d+\)$/, level: 2 })).toBeVisible();
    await expect(page.getByRole("link", { name: "← Volver a Clientes" })).toBeVisible();
  });
```

- [ ] **Paso 4: tipos y lint**

```bash
npx tsc --noEmit
npm run lint -- tests/buscador-panel.dinero.spec.ts tests/guardias.publico.spec.ts tests/admin-operacion.admin.spec.ts
```

Esperado: sin errores.

- [ ] **Paso 5: con la tienda apagada**

```bash
lsof -ti :3100 | xargs kill -9 2>/dev/null || true
npx playwright test -c playwright.fase7a.config.ts --project=publico --project=dinero --project=admin --retries=0 tests/buscador-panel.dinero.spec.ts tests/guardias.publico.spec.ts tests/admin-operacion.admin.spec.ts
```

Esperado: todo en verde: las 3 nuevas, las guardias (3 casos nuevos: `el panel /panel/buscar redirige a /login`, `/panel/clientes/00000000-0000-0000-0000-000000000000 redirige a /login y guarda el destino exacto` y `/panel/buscar?q=SK-00001 redirige a /login y guarda el destino exacto`) y `admin-operacion` con su prueba nueva (el proyecto `admin` corre antes `setup`). La primera corrida construye la tienda web (unos minutos); las siguientes de esta tarea, si no cambió código de `src/`, pueden llevar `PW_YA_CONSTRUIDO=1`.

Si axe reporta algo en `/panel/buscar` o en la ficha, arréglalo en la pantalla (Tareas 9 y 10, con su propio commit `feat(0051): …`), no en la prueba. Si `Pedidos (2)` sale con más pedidos, otro pedido de invitada comparte el teléfono: `telefonoPrueba()` debe ser único por corrida; revisa que no se haya cambiado.

- [ ] **Paso 6: con la suite encendida**

```bash
lsof -ti :3100 | xargs kill -9 2>/dev/null || true
EXIGIR_SESION=1 TIENDA_ENCENDIDA=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-0051 RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project=publico --project=dinero --project=admin --workers 1 --retries=0 tests/buscador-panel.dinero.spec.ts tests/guardias.publico.spec.ts tests/admin-operacion.admin.spec.ts
```

Esperado: lo mismo en verde, con la tienda encendida por la suite (el `globalSetup` la enciende y el `globalTeardown` la apaga). Ninguna se salta.

- [ ] **Paso 7: commit**

```bash
git add tests/buscador-panel.dinero.spec.ts tests/guardias.publico.spec.ts tests/admin-operacion.admin.spec.ts
git commit -F - <<'EOF'
test(0051): E2E del buscador y la ficha por rol, guardias y el enlace de Clientes

La administradora va del número al detalle y del nombre a la lista y a la
ficha, que muestra el pedido «como invitada» (axe en las dos pantallas); la
auxiliar ve pedidos sin clientas y la ficha la regresa a /panel; el almacén
no ve la caja. /panel/buscar y la ficha piden sesión. En Clientes, cada
fila abre la ficha. Apagada y con la suite encendida.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

---

### Task 12: `tests/README.md` y la matriz R15 (FX-04, PANT-PANEL, FX-16 y lo de D3 en «Hoy» y Envíos)

> **Enmienda de la tarea A (2026-12-24):** (1) el `BASE` del Paso 3 ya no es el padre del primer commit `(0051):`: desde ahí, D1 (`d500599`), D3, los merges de `test/huecos-e2e` y de `main` movieron pruebas cuyas referencias la matriz ya tiene al día, y `reubicar-por-titulo.py` las leería como si fueran de esa base (con `09b5ee1`, hoy movería `F13/4` de `tests/unit/guardia-sesion.test.ts:256`, «necesitaSegundoFactor (falla cerrado)», a `:306`, «redirigirConCookies», y `verificar-referencias.py` no lo vería: las dos líneas declaran una prueba). Ahora es el padre del commit de la Tarea 11, la única de esta parte que cambia pruebas que ya existían, y el paso se detiene si algo fuera de sus dos archivos se movería. (2) El script suma las pruebas de D3 (`92a23d8` y `644cab2`) a los tres pasos que ya hablan de «Enviados sin entregar»: F1/10, P2/5 y PANT-PANEL/18 (sin pasos nuevos; las cifras del resumen no cambian por eso). (3) Las cifras de hoy del Paso 5. **Cierre, tarea M (2026-12-24):** el Paso 3 ya no corre `reubicar-por-titulo.py` (la Tarea 11 y la tarea M ya reubicaron lo que movieron): solo revisa que las Tareas 6 a 10 no hayan cambiado pruebas que ya existían y que el verificador salga en 0.

**Files:**
- Modify: `saskesita/tests/README.md` (una fila en «Pruebas que corren solas», después de la de la 0045 a la 0050; `reversa-0051.test.ts` ya va en esa fila desde la corrección de D3, así que la nueva solo lleva el runbook)
- Create (fuera de git): `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz/cierre-buscador-0051.py`
- Modify (fuera de git): `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/reorganizacion/inventario-flujos-2026-12-16.json`

**Interfaces:**
- Consumes: los títulos de prueba de las Tareas 1 a 11 (ya en commits: `resolver` lee `HEAD`); `aplicar.py` (`resolver`, `MATRIZ`), `reubicar-por-titulo.py`, `verificar-referencias.py`.
- Produces: FX-04 con 5 pasos cubiertos; PANT-PANEL con 2 pasos nuevos al final; el flujo FX-16 (5 pasos); las pruebas de D3 (la regla, la lista del filtro «Sin entregar» y el botón de «Hoy») en F1/10, P2/5 y PANT-PANEL/18, con la nota de F1/10 al día («Sin E2E de esa tarjeta» ya no es cierto desde H5) y una nota en PANT-PANEL/18. La Parte 2 solo toca FX-05: no choca.

- [ ] **Paso 1: la fila de `tests/README.md`**

```bash
python3 - <<'EOF'
p = "tests/README.md"
s = open(p, encoding="utf-8").read()
ancla = "tests/integracion/runbook-0050.test.ts tests/integracion/reversa-0051.test.ts` |"
i = s.index(ancla)
fin = s.index("\n", i)
fila = ("\n| `PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism "
        "tests/integracion/runbook-0051.test.ts` | El runbook §0051 (buscador del panel y ficha de clienta, Parte 1, "
        "y «Enviados sin entregar» con una sola regla, D3): sus previas a, b y c, la verificación 1 a 4 y la "
        "verificación tras la reversa tal como están escritas, con lo que no cuadra (una función que falta, un "
        "permiso de más o de menos, otra definición u otros atributos). La reversa de la 0051 va en la fila de "
        "arriba, con la cadena. Dentro de transacciones que se deshacen, pero quitan, redefinen y renombran "
        "funciones (candado fuerte) |")
assert s.count(ancla) == 1 and "runbook-0051.test.ts" not in s
open(p, "w", encoding="utf-8").write(s[:fin] + fila + s[fin:])
print("fila agregada")
EOF
grep -n "runbook-0051.test.ts" tests/README.md
```

Esperado: `fila agregada` y una sola línea con `runbook-0051.test.ts`, justo después de la de la 0045 a la 0051 (la cadena, que ya trae `reversa-0051.test.ts`).

- [ ] **Paso 2: commit del README**

```bash
git add tests/README.md
git commit -F - <<'EOF'
docs(0051): tests/README.md con el runbook de la 0051

Corre solo con PRUEBA_ENCENDIDO=1 (quita, redefine y renombra funciones
dentro de transacciones que se deshacen). La reversa de la 0051 ya va en la
fila de la cadena desde la corrección de D3.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
```

- [ ] **Paso 3: revisar que la matriz ya esté al día (sin correr `reubicar-por-titulo.py`)**

> **Cierre, tarea M (2026-12-24): este paso ya no reubica.** El agente de la Tarea 11 reubicó en la matriz las 19 referencias que movió `d44be63` (con `BASE` = `3f74dbd`), y la tarea M del cierre (`2d7fd32`: el recorrido de «cada fila enlaza a la ficha de la clienta» dentro de un `toPass`) reubicó las 9 que movió ella, con `BASE` = su padre. El reubicar que antes iba aquí, con `BASE` = `3f74dbd`, daría «0 movidas; 19 sin destino» y el `ALTO` (y con la tarea M encima, movería mal las suyas). Aquí solo se revisa: (1) que ninguna tarea de la 6 a la 10 haya cambiado una prueba que ya existía y que nadie reubicó (`reubicar-por-titulo.py` solo mueve lo que cambió desde su `BASE`, y si la línea vieja cae en otra prueba, ni la guarda ni el verificador lo ven: pasaría, por ejemplo, si la Tarea 9 tuviera que ajustar `tests/unit/panel-layout-alertas.test.ts`, que la matriz cita 4 veces); y (2) que el verificador salga en 0.

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
T6="$(git log -1 --format=%H -F --grep='docs(0051): runbook §0051' HEAD)"
T11="$(git log -1 --format=%H -F --grep='test(0051): E2E del buscador y la ficha por rol' HEAD)"
if [ -z "$T6" ] || [ -z "$T11" ]; then
  echo "ALTO: no encuentro los commits de las Tareas 6 y 11"
else
  CAMBIADAS="$(git diff --name-only --diff-filter=M "${T6}~1" "${T11}~1" -- saskesita/tests)"
  if [ -n "$CAMBIADAS" ]; then echo "ALTO: las Tareas 6 a 10 cambiaron pruebas que ya existían:"; echo "$CAMBIADAS"; fi
fi
python3 /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz/verificar-referencias.py
cd saskesita
```

Esperado: ningún `ALTO` (hoy, de `2434186~1` a `3f74dbd`, ninguna prueba que ya existía cambió) y `… 0 rotas; 0 pasos con estado incoherente; resumen cuadra …`. Si sale un `ALTO` o alguna referencia rota, **no escribas en la matriz**: detente y avisa al orquestador con la lista (esas pruebas se reubican con `BASE` = el padre del commit que las cambió; nota 10). **Nunca uses de base el padre del primer commit `(0051):`** (`09b5ee1`): D1, D3 y los merges de `test/huecos-e2e` y de `main` movieron después otras pruebas cuyas referencias ya están al día, y el script las movería mal (con esa base, `F13/4`: `guardia-sesion.test.ts:256` → `:306`).

- [ ] **Paso 4: el script de la matriz**

Crear `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz/cierre-buscador-0051.py`:

```python
#!/usr/bin/env python3
"""Parte 1 (0051): el buscador del panel y la ficha de clienta en la matriz R15.

- FX-04: /1, /2 y /4 pasan a cubierto (ya existe el buscador; sin «decision»), /3 cambia su nota y /5 (nuevo) es
  lo que ve cada rol.
- PANT-PANEL: /14 suma el enlace a la ficha; dos pasos nuevos al final (/panel/buscar y la ficha).
- FX-16 (nuevo): la 0051 a producción con su runbook (§0051).
- D3 (0051 §4 a §6, 92a23d8 y 644cab2): las pruebas de la regla, de la lista del filtro «Sin entregar» y del botón
  de «Hoy» en F1/10, P2/5 y PANT-PANEL/18 (sin pasos nuevos); la nota de F1/10 al día y una en PANT-PANEL/18.
Las líneas que movieron guardias y admin-operacion ya están reubicadas (Tarea 11 y tarea M del cierre): antes, solo
verificar-referencias.py en 0 (Paso 3).
Uso: python3 cierre-buscador-0051.py [--escribir]. Re-ejecutable: no duplica pasos, referencias ni notas.
"""
import json, os, sys
D = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(D, 'aplicar.py')).read().replace('\nmain()\n', '\n')
A = {'__file__': os.path.join(D, 'aplicar.py')}; exec(compile(src, 'aplicar', 'exec'), A)
resolver, MATRIZ = A['resolver'], A['MATRIZ']
T = 'tests/'
INT, RLS, COSTO = T+'integracion/buscador-panel.test.ts', T+'rls/buscador-panel.test.ts', T+'integracion/buscador-panel-costo.test.ts'
MOD, CON = T+'unit/busqueda-panel.test.ts', T+'contract/buscar-panel.test.ts'
PAG, CAJA, FICHA = T+'unit/panel-buscar-pagina.test.ts', T+'unit/caja-busqueda-panel.test.ts', T+'unit/panel-ficha-clienta.test.ts'
E2E, AO, GU = T+'buscador-panel.dinero.spec.ts', T+'admin-operacion.admin.spec.ts', T+'guardias.publico.spec.ts'
RB, RV = T+'integracion/runbook-0051.test.ts', T+'integracion/reversa-0051.test.ts'
E_JEFA, E_AUX, E_ALM = (E2E, 'administradora: el número lleva al detalle'), (E2E, 'auxiliar: busca y ve pedidos'), (E2E, 'almacén: no ve la caja')
HT, HC = T+'unit/hoy-tareas.test.ts', T+'hoy-colas.admin.spec.ts'
ESE, CES = T+'integracion/enviados-sin-entregar.test.ts', T+'contract/envios-sin-entregar.test.ts'

FX04 = {
    1: {'paso': 'Busca el pedido por número, correo, nombre o teléfono con la caja «Buscar pedido o clienta» de la cabecera del panel',
        'pantalla': '/panel/buscar',
        'pruebas': [(INT, 'número de pedido en sus cuatro formas'), (INT, 'correo completo, parcial y en mayúsculas'),
                    (INT, 'nombre sin acentos o incompleto'), (INT, 'teléfono con espacios, guiones'),
                    (INT, 'un error de dedo en el nombre'), (INT, 'la segunda pasada no tolera palabras'),
                    (INT, 'un pedido eliminado no aparece'),
                    (INT, 'el tope: 30 por omisión, de 1 a 100'), (INT, 'sin texto útil (vacía, una letra o solo signos)'),
                    (MOD, 'limpiarBusqueda: el primer valor'), (MOD, 'caracteresUtiles: solo letras'),
                    (CON, 'buscarPedidosPanel llama a buscar_pedidos_panel'), (CON, 'un error de la base lanza con el nombre de la función'),
                    (PAG, 'sin texto útil: solo la ayuda y no busca'), (PAG, 'un número con dos pedidos posibles da la lista'),
                    (PAG, 'sin resultados: «No encontramos nada con'), (PAG, 'busca con el texto recortado'),
                    (COSTO, 'cada búsqueda responde en 150 ms o menos'), E_JEFA]},
    2: {'paso': 'Con el número de un solo pedido, la búsqueda la lleva directo a su detalle (ya no pasa páginas)',
        'pantalla': '/panel/buscar',
        'pruebas': [(MOD, 'esNumeroDePedido: las formas'), (MOD, 'digitosDeNumero: los dígitos'), (MOD, 'pedidoDestino: el exacto gana'),
                    (PAG, 'un número que da un solo pedido lleva a su detalle'), E_JEFA]},
    4: {'paso': 'Busca a la clienta y abre su ficha: datos, saldo a favor, puntos, direcciones y todos sus pedidos, también los que hizo como invitada',
        'pantalla': '/panel/buscar y /panel/clientes/[id]',
        'pruebas': [(INT, 'clientas por nombre, correo y teléfono'), (INT, 'el tope de clientas'),
                    (INT, 'ficha: los de su cuenta y los de invitada'), (INT, 'ficha: una clienta sin correo ni teléfono'),
                    (CON, 'buscarClientasPanel llama a buscar_clientas_panel'), (CON, 'pedidosDeClientaPanel llama a pedidos_de_clienta_panel'),
                    (CON, 'obtenerFichaClienta: sin fila o con el uuid'), (CON, 'obtenerFichaClienta suma el saldo vigente'),
                    (MOD, 'comoSeRegistro y el tope de 30'),
                    (PAG, 'la administradora ve pedidos y clientas'), (FICHA, 'solo la administradora; un id que no existe da notFound'),
                    (FICHA, 'muestra los datos, el saldo vigente'), (FICHA, 'los pedidos de invitada van marcados'),
                    (FICHA, 'sin pedidos, sin saldo y sin direcciones'), (FICHA, 'la lista de Clientes enlaza el nombre'),
                    (AO, 'cada fila enlaza a la ficha de la clienta'), E_JEFA]},
    5: {'paso': 'La auxiliar busca pedidos pero no ve clientas ni abre la ficha; el almacén no ve la caja; la base les da 0 filas (y al anónimo, permiso denegado)',
        'pantalla': '/panel/buscar',
        'pruebas': [(RLS, 'la administradora encuentra pedidos y clientas'), (RLS, 'la auxiliar encuentra pedidos pero 0 clientas'),
                    (RLS, 'el almacén recibe 0 pedidos'), (RLS, 'la clienta recibe 0'), (RLS, 'el anónimo no puede llamarlas'),
                    (CAJA, 'es un formulario GET a /panel/buscar'), (CAJA, 'el layout la pone fuera de #contenido'),
                    (PAG, 'la auxiliar no ve clientas ni se buscan'), E_AUX, E_ALM]},
}
NOTA_FX04_3 = 'Desde la 0051 también lo encuentra la caja «Buscar pedido o clienta» de la cabecera del panel (pasos 1 y 2).'
PANT14 = [(AO, 'cada fila enlaza a la ficha de la clienta'), (FICHA, 'la lista de Clientes enlaza el nombre')]
PANT_NUEVOS = [
    ('Buscar un pedido o a una clienta con la caja de la cabecera (administradora y auxiliar)', '/panel/buscar',
     [E_JEFA, E_AUX, E_ALM, (CAJA, 'es un formulario GET a /panel/buscar'), (CAJA, 'el layout la pone fuera de #contenido'),
      (PAG, 'un número que da un solo pedido lleva a su detalle'), (PAG, 'la administradora ve pedidos y clientas'),
      (PAG, 'la auxiliar no ve clientas ni se buscan'), (GU, 'el panel ${ruta} redirige a /login'),
      (GU, '${ruta} redirige a /login y guarda el destino exacto')]),
    ('Ver la ficha de una clienta: datos, saldo a favor, puntos, direcciones y todos sus pedidos', '/panel/clientes/[id]',
     [E_JEFA, E_AUX, (FICHA, 'solo la administradora; un id que no existe da notFound'), (FICHA, 'muestra los datos, el saldo vigente'),
      (FICHA, 'los pedidos de invitada van marcados'), (AO, 'cada fila enlaza a la ficha de la clienta'),
      (GU, '${ruta} redirige a /login y guarda el destino exacto')]),
]
FX16 = {
    'id': 'FX-16',
    'nombre': 'Llevar la 0051 (buscador del panel y ficha de clienta, y «Enviados sin entregar» con una sola regla) a producción con su runbook (docs/runbooks/antes-de-encender.md §0051): previas, guarda, verificación, reversa y guía',
    'roles': ['usuario (con el script de producción)'],
    'importancia': 'alto',
    'pasos': [
        ('Antes de aplicar, las previas del runbook ven que la base tiene lo que la 0051 necesita y que todavía no se aplicó (con el historial como el de producción)',
         [(RB, 'previa a: ninguna fila'), (RB, 'previa b: con la 0051 aplicada'), (RB, 'previa c: con la 0051 aplicada')]),
        ('La 0051 aborta sin la 0050, sin lo que usa o sobre otra tareas_hoy (guardas) y se aplica dos veces seguidas sin error (re-ejecutable)',
         [(RV, 'la 0051 no aplica sin la 0050'), (RV, 'reversa → H0; reversa otra vez')]),
        ('Después de aplicar, la verificación del runbook cuadra (las funciones, sus permisos, la huella por función igual a la del archivo y nada encendido) y ve lo que no cuadra',
         [(RB, '1 · las funciones nuevas'), (RB, '2 · permisos'), (RB, '3 · la huella por función'), (RB, '4 · nada se encendió')]),
        ('La reversa quita las cinco funciones y devuelve tareas_hoy a la de la 0049 (H0 y H1), y la consulta «tras la reversa» del runbook lo comprueba',
         [(RV, 'la 0051 crea las tres funciones del buscador'), (RV, 'reversa → H0; reversa otra vez'),
          (RV, 'reversa-0051 trae la tareas_hoy de la 0049, literal'), (RV, 'D3: la reversa deja tareas_hoy como en la 0049'),
          (RB, 'tras la reversa: con la 0051 aplicada'), (RB, 'tras la reversa: lo nuevo ya no está')]),
        ('La guía del runbook explica qué hace, los dos órdenes, cómo la aplica aplicar-0051.sh, los textos nuevos, la reversa y el ensayo en local',
         [(RB, '§0051 tiene qué hace')]),
    ],
}
# D3: «Ver» de «Enviados sin entregar» abre solo los atorados; la tarjeta y la lista leen la misma regla.
D3_REGLA = [(ESE, 'la lista trae lo que cuenta la cola'), (ESE, 'la regla de la base cuenta los días hábiles que dicen los textos'),
            (ESE, 'cuenta más de DIAS_HABILES_SIN_ENTREGAR días hábiles')]
D3_BOTON = [(HT, '«Enviados sin entregar» lleva al filtro de los atorados de Envíos'), (HC, 'cada tarjeta enseña el caso sembrado')]
D3_LISTA = [(CES, 'lee la lista de la base y deja la página en su orden'), (CES, 'si la base lo niega (ROL_INSUFICIENTE)'),
            (CES, 'si la función no existe (el SQL sin aplicar)'), (ESE, 'la lista trae lo que cuenta la cola'),
            (ESE, 'el almacén, la clienta y una administradora con 2FA a medias'), (ESE, 'nadie de fuera llama la regla'),
            (ESE, 'el anónimo no puede llamar la lista'), (HC, 'cada tarjeta enseña el caso sembrado')]
NOTA_F1_10 = ('Desde H5, hoy-colas.admin abre esa tarjeta en el navegador; desde D3 (0051 §4 a §6), su «Ver» abre solo los '
              'atorados (/panel/envios?estado=sin_entregar), con la misma regla que la cola (_enviados_sin_entregar).')
NOTA_PANT18 = ('Desde D3 (0051 §5), también el filtro «Sin entregar» (/panel/envios?estado=sin_entregar): los enviados o en '
               'reparto de hace más de 20 días hábiles, los mismos que cuenta «Hoy».')
D3_PASOS = [  # (área, flujo, paso, su texto, pruebas, nota que pone o None)
    (4, 'F1', 10, 'Alerta en «Hoy» de pedidos enviados hace más de 20 días hábiles sin entregar', D3_BOTON + D3_REGLA, NOTA_F1_10),
    (5, 'P2', 5, 'Reclamaciones y devoluciones con semáforo; retrasos, liquidaciones en gracia, contra entrega de hoy y mañana, '
                 'enviados de más de 20 días hábiles', D3_BOTON + D3_REGLA, None),
    (6, 'PANT-PANEL', 18, 'Bandeja de Envíos con filtros (esperando pago, contra entrega por cobrar) y acciones en la tarjeta',
     D3_LISTA, NOTA_PANT18),
]

def refs(lista):
    out = []
    for ru, tx in lista:
        r = resolver(ru, tx)
        if r not in out: out.append(r)
    return out

def sumar(paso, nuevas):
    n = 0
    for r in nuevas:
        if r not in paso['pruebas']:
            paso['pruebas'].append(r); n += 1
    return n

def d3(m):
    """Las pruebas de D3 en los pasos que ya hablan de «Enviados sin entregar». Devuelve cuántas referencias sumó."""
    n = 0
    for ia, fid, num, texto, lista, nota in D3_PASOS:
        p = next(f for f in m['areas'][ia]['flujos'] if f['id'] == fid)['pasos'][num - 1]
        if p['paso'] != texto: raise SystemExit(f'{fid}/{num} no es «{texto[:50]}…»: revisa a mano')
        if p['estado'] != 'cubierto': raise SystemExit(f'{fid}/{num} no está cubierto: revisa a mano')
        n += sumar(p, refs(lista))
        if nota: p['nota'] = nota
    return n

def main():
    escribir = '--escribir' in sys.argv
    m = json.load(open(MATRIZ))
    agregadas = 0
    falt = m['areas'][7]
    if falt['area'] != 'faltantes': raise SystemExit('el área 7 no es «faltantes»')
    fx04 = next(f for f in falt['flujos'] if f['id'] == 'FX-04')
    if len(fx04['pasos']) not in (4, 5): raise SystemExit('FX-04 no tiene 4 o 5 pasos: revisa a mano')
    if len(fx04['pasos']) == 4: fx04['pasos'].append({'paso': '', 'pantalla': '', 'estado': 'sin_prueba', 'pruebas': [], 'falta': ''})
    for n, d in FX04.items():
        p = fx04['pasos'][n - 1]
        p['paso'], p['pantalla'], p['estado'], p['falta'] = d['paso'], d['pantalla'], 'cubierto', ''
        p.pop('decision', None); p.pop('nota', None)
        agregadas += sumar(p, refs(d['pruebas']))
    fx04['pasos'][2]['nota'] = NOTA_FX04_3

    pant = next(f for f in m['areas'][6]['flujos'] if f['id'] == 'PANT-PANEL')
    if pant['pasos'][13]['paso'] != 'Ver las clientas registradas y su número de pedidos': raise SystemExit('PANT-PANEL/14 no es el de Clientes')
    agregadas += sumar(pant['pasos'][13], refs(PANT14))
    for texto, pantalla, lista in PANT_NUEVOS:
        p = next((x for x in pant['pasos'] if x['paso'] == texto), None)
        if p is None:
            p = {'paso': texto, 'pantalla': pantalla, 'estado': 'cubierto', 'pruebas': [], 'falta': ''}
            pant['pasos'].append(p)
        agregadas += sumar(p, refs(lista))

    fx16 = next((f for f in falt['flujos'] if f['id'] == 'FX-16'), None)
    if fx16 is None:
        fx16 = {k: FX16[k] for k in ('id', 'nombre', 'roles', 'importancia')}
        fx16['pasos'] = [{'paso': t, 'pantalla': 'docs/runbooks/antes-de-encender.md', 'estado': 'cubierto', 'pruebas': [], 'falta': ''}
                         for t, _ in FX16['pasos']]
        falt['flujos'].append(fx16)
    for p, (_, lista) in zip(fx16['pasos'], FX16['pasos']):
        agregadas += sumar(p, refs(lista))
    de_d3 = d3(m)
    agregadas += de_d3

    c = {'cubierto': 0, 'parcial': 0, 'sin_prueba': 0}; total = 0
    for a in m['areas']:
        for f in a['flujos']:
            for p in f['pasos']:
                c[p['estado']] += 1; total += 1
    antes = m['resumen']
    m['resumen'] = {'pasos': total, 'cubiertos': c['cubierto'], 'parciales': c['parcial'], 'sin_prueba': c['sin_prueba']}
    print(f'{agregadas} referencias nuevas ({de_d3} de D3); FX-04 con {len(fx04["pasos"])} pasos; PANT-PANEL con {len(pant["pasos"])}; '
          f'FX-16 con {len(fx16["pasos"])}; resumen {antes} → {m["resumen"]}')
    if escribir:
        json.dump(m, open(MATRIZ, 'w'), ensure_ascii=False, indent=2)
        print('Matriz escrita.')

main()
```

- [ ] **Paso 5: correrlo, escribirlo y verificar**

```bash
M=/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz
python3 "$M/cierre-buscador-0051.py"
python3 "$M/cierre-buscador-0051.py" --escribir
python3 "$M/cierre-buscador-0051.py"
python3 "$M/verificar-referencias.py"; echo "salida: $?"
tail -c 1 /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/reorganizacion/inventario-flujos-2026-12-16.json | xxd | head -1
```

Esperado:
- la primera corrida dice `… referencias nuevas (17 de D3)` y `resumen {…} → {…}` con **+8 pasos, +11 cubiertos y −3 sin prueba** (lo de D3 no suma pasos; el 2026-12-24, sin la Parte 2: de `{'pasos': 776, 'cubiertos': 755, 'parciales': 11, 'sin_prueba': 10}` a `{'pasos': 784, 'cubiertos': 766, 'parciales': 11, 'sin_prueba': 7}`; si la matriz cambió antes, manda la diferencia), FX-04 con 5 pasos, PANT-PANEL con 27 y FX-16 con 5;
- la segunda escribe;
- la tercera dice `0 referencias nuevas (0 de D3)` y el mismo resumen (re-ejecutable);
- `verificar-referencias.py` termina con `0 rotas; 0 pasos con estado incoherente` y `salida: 0`;
- el último byte del archivo es `7d` (`}`, sin salto de línea al final, como antes).

Si `resolver` dice `DECISIÓN sin línea única`, el título de la prueba cambió (o prettier lo partió de otra forma): usa en el script un pedazo del título que sí esté en la línea de la declaración, sin tocar la prueba. Si `verificar-referencias.py` da rotas en archivos que esta parte no tocó, no son de aquí: anótalas y avisa. Si `d3` dice `… no es «…»` o `no está cubierto`, alguien cambió ese paso de la matriz: detente y avisa (no lo busques por otro número). La parte de D3 se ensayó en la tarea A sobre una copia en memoria de la matriz: 17 referencias (5 en F1/10, 4 en P2/5 y 8 en PANT-PANEL/18), y 0 la segunda vez.

- [ ] **Paso 6: sin commit**

La matriz y su script viven en `.superpowers/` (fuera de git). El README ya tiene su commit (Paso 2).

---

### Task 13: `aplicar-0051.sh` con sus lecturas fijadas, su ensayo local y el cierre del bloque (R6)

> **Enmienda D3 (corrección de la ronda 1, 2026-12-24):** la 0051 trae también «Enviados sin entregar» con una sola regla (§4 `_enviados_sin_entregar`, §5 `enviados_sin_entregar_panel` y §6 `tareas_hoy`, ver la enmienda de la Tarea 6). Lo que cambia aquí, ya escrito abajo: el `QUE_HACE` de `aplicar-0051.sh`, la previa c en `MANIFIESTO["0051"]` (`12-tareas-hoy`, esperado `t`), «Lo nuevo ya no está» con `t|t`, `funciones.md5` con seis líneas y, en el ensayo, cinco funciones nuevas y la huella de seis. Con la reversa, `tareas_hoy` vuelve a la de la 0049 literal, así que la huella de `public` sigue regresando a H0.
>
> **Comprobada en la tarea A (2026-12-24), sin correr nada de esta tarea:** las anclas de abajo existen tal cual (`lib-cadena.sh`: línea 22 `RAMA="fix/antes-de-encender"`, 229 `retirar_marca "antes-de-encender-publicada"` y 10 la de `QUE_HACE`; `lecturas.mjs`: 2 el comentario, 133 la de «B7-bis T9», 156 la de `"0050": "**3. Huella por función.**",` y 420 el mensaje final; `fijar.mjs`: 4 el comentario, 30 `RUNBOOK`, 57 el ciclo y 71 la línea de `ORIGEN.txt`), y los textos que busca el ensayo salen de `lib-cadena.sh` y `lib-prod.sh` (`falta la marca`, `no es de hoy`, `el PR de ${RAMA} está ${st}`, `no coincide`, `Huella por función: las ${n} funciones de funciones.md5`, `ya está registrada en el historial`, `quedó aplicada y verificada`, `quedó revertida`, `(ninguna todavía)`, `Candado: exige …`). Hoy `node lecturas.mjs revisar` (175 lecturas, 0045 a 0050) y `node fijar.mjs revisar` salen al día, y `aplicar-0051.sh` y `prod/0051/` no existen. Las seis líneas que tendrá `funciones.md5` son las del Paso 1 de la Tarea 6 (comprobadas contra la pila y contra el archivo).

**Files (todo fuera de git, en `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/`):**
- Modify: `scripts/lib-cadena.sh` (la rama del PR y la marca de publicada salen de `RAMA_CADENA` y `PUBLICADA_CADENA`; con los mismos nombres y el mismo texto que la Parte 2, Tarea 11, Paso 2)
- Create: `scripts/aplicar-0051.sh`
- Modify: `scripts/cadena/lecturas.mjs` (`MANIFIESTO["0051"]`, `HUELLA["0051"]`, el mensaje final)
- Modify: `scripts/cadena/fijar.mjs` (`RAMA_DE`, la 0051 en el ciclo, la rama de cada una en `ORIGEN.txt`)
- Create (lo escriben `lecturas.mjs` y `fijar.mjs`): `prod/0051/` (previas, verificar, reversa-verificar, `funciones.md5`, la migración, la reversa y `ORIGEN.txt`)
- Create: `scripts/pruebas/probar-aplicar-0051.sh`

**Interfaces:**
- Consumes: `lib-prod.sh` (sin cambios) y `lib-cadena.sh` (subcomandos `respaldo`, `previas`, `aplicar`, `verificar`, `reversa`, `estado`); las marcas en negritas de la §0051 (Tarea 6); la migración, la reversa y el runbook ya en commits (Tareas 1 a 6); `pruebas/base-como-produccion.sql`, `pruebas/falsos/gh` y `pruebas/falsos/curl`.
- Produces: `aplicar-0051.sh` (`ID="0051"`, `ANTERIOR="0050"`, `SIGUIENTE=""`, `RAMA_CADENA="feat/panel-y-respaldo"`, `PUBLICADA_CADENA="mejoras-panel-publicada"`, marcas `0051-respaldo`, `0051-previas`, `0051-aplicada`, `0051-verificada`). La Parte 2 (Tarea 11) cambia después `SIGUIENTE=""` por `SIGUIENTE="0052"`; como `lib-cadena.sh` y `fijar.mjs` ya traen sus nombres, salta su Paso 2 y la mitad de su Paso 6. El respaldo de los archivos de los depósitos no va aquí: lo hace la cadena `mejoras-panel.sh` de la Parte 2 (Tarea 12).

- [ ] **Paso 1: cómo está hoy**

```bash
SP=/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers
ls "$SP/scripts/aplicar-0050.sh" "$SP/scripts/lib-cadena.sh" "$SP/scripts/cadena/lecturas.mjs" "$SP/scripts/cadena/fijar.mjs"
ls "$SP/scripts/aplicar-0051.sh" "$SP/prod/0051" 2>&1 | head -2
grep -n 'RAMA=\|RAMA_CADENA\|antes-de-encender-publicada\|PUBLICADA' "$SP/scripts/lib-cadena.sh"
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a && git status --short && git log --oneline -1 -- docs/runbooks/antes-de-encender.md && cd saskesita
```

Esperado: los cuatro primeros existen; `aplicar-0051.sh` y `prod/0051` todavía no (`No such file or directory`); `lib-cadena.sh` dice `RAMA="fix/antes-de-encender"` (línea 22) y `retirar_marca "antes-de-encender-publicada"`; el árbol sin cambios y el último commit del runbook es el `docs(0051): runbook §0051 …` de la Tarea 6. Si `lib-cadena.sh` ya trae `RAMA_CADENA` (la Parte 2 corrió antes), salta el Paso 2.

- [ ] **Paso 2: `lib-cadena.sh` deja que el script diga su rama y su marca de publicada**

En `$SP/scripts/lib-cadena.sh` (mismo texto que la Parte 2, Tarea 11, Paso 2):

1. La línea `RAMA="fix/antes-de-encender"` queda:

```bash
# La rama del PR de la cadena y la marca de la cadena publicada (la retira la reversa). Por omisión, las de
# «antes de encender» (0045 a 0050); las cadenas de después las ponen en su script antes de cargar esta
# (aplicar-0051.sh y aplicar-0052.sh: feat/panel-y-respaldo y mejoras-panel-publicada).
RAMA="${RAMA_CADENA:-fix/antes-de-encender}"
PUBLICADA_MARCA="${PUBLICADA_CADENA:-antes-de-encender-publicada}"
```

2. En `cmd_reversa`, la línea `  retirar_marca "antes-de-encender-publicada"` queda `  retirar_marca "$PUBLICADA_MARCA"`.

3. En el encabezado, después de la línea `#   QUE_HACE   líneas «  • …» para la confirmación de aplicar`, agregar:

```bash
#   RAMA_CADENA y PUBLICADA_CADENA (opcionales) la rama del PR y la marca de publicada de su cadena
```

```bash
bash -n "$SP/scripts/lib-cadena.sh" && grep -n 'RAMA=\|PUBLICADA_MARCA\|RAMA_CADENA' "$SP/scripts/lib-cadena.sh"
```

Esperado: sin errores de sintaxis; `RAMA="${RAMA_CADENA:-fix/antes-de-encender}"`, `PUBLICADA_MARCA=…` y `retirar_marca "$PUBLICADA_MARCA"`. La 0045 a la 0050 no ponen `RAMA_CADENA` ni `PUBLICADA_CADENA`: siguen igual.

- [ ] **Paso 3: escribir `aplicar-0051.sh`**

Crear `$SP/scripts/aplicar-0051.sh` (las huellas en ceros las llena `fijar.mjs` en el Paso 5; mientras estén en ceros, `aplicar` se detiene en la revisión de huellas):

```bash
#!/bin/bash
# Lleva a producción la 0051 «Buscador del panel y ficha de clienta» (Parte 1, cadena «mejoras del panel»),
# según docs/runbooks/antes-de-encender.md §0051. Lo corre la cadena de las mejoras del panel; también suelto.
# Subcomandos: respaldo, previas, aplicar (verifica solo), verificar, reversa, estado.
# Candado: exige la 0050 verificada, la tienda apagada y el PR de feat/panel-y-respaldo sin fusionar.
# Respalda la base (roles, esquema y datos, cifrado); los archivos de los depósitos los respalda la cadena.
ID="0051"
TITULO="0051 · Buscador del panel y ficha de clienta (Parte 1)"
RUNBOOK="docs/runbooks/antes-de-encender.md §0051"
RESPALDO_PROD="${HOME}/respaldos-saskesita"
HUELLAS="0051_buscador_panel.sql|0000000000000000000000000000000000000000000000000000000000000000
reversa-0051.sql|0000000000000000000000000000000000000000000000000000000000000000
funciones.md5|0000000000000000000000000000000000000000000000000000000000000000"   # lo llena cadena/fijar.mjs
MIGRACION="0051_buscador_panel.sql"
NOMBRE="buscador_panel"
REVERSA="reversa-0051.sql"
ANTERIOR="0050"
SIGUIENTE=""
RAMA_CADENA="feat/panel-y-respaldo"
PUBLICADA_CADENA="mejoras-panel-publicada"
QUE_HACE="  • buscar_pedidos_panel y buscar_clientas_panel: el buscador del panel (número, correo, nombre o teléfono).
  • pedidos_de_clienta_panel: los pedidos de la ficha de clienta (los de su cuenta y los de invitada).
  • _enviados_sin_entregar y enviados_sin_entregar_panel: «Enviados sin entregar» con una sola regla; el «Ver» de
    esa tarjeta de «Hoy» abre solo los atorados en Envíos.
  • tareas_hoy: la de la 0049 con esa cola leyendo la regla; «Hoy» cuenta lo mismo.
  • No toca tablas ni políticas; con el código viejo no cambia nada."
. "$(cd "$(dirname "$0")" && pwd)/lib-prod.sh"
. "$(cd "$(dirname "$0")" && pwd)/lib-cadena.sh"
principal "$@"
```

```bash
chmod +x "$SP/scripts/aplicar-0051.sh"
```

- [ ] **Paso 4: las lecturas de la 0051, copiadas del runbook**

En `$SP/scripts/cadena/lecturas.mjs`:

1. Justo antes de la línea `  // B7-bis T9: la limpieza de los pedidos de prueba (limpiar-pedidos.sh). La verificación agrega además la`, agregar:

```js
  // Parte 1 (cadena «mejoras del panel», feat/panel-y-respaldo): la 0051.
  "0051": [
    ["previas", "10-necesita", "**a) Lo que la 0051 necesita.**", NADA],
    ["previas", "11-sin-aplicar", "**b) Todavía no se aplicó.**", "t|f|0050|20261003004736"],
    ["previas", "12-tareas-hoy", "**c) tareas_hoy es la de la 0049.**", "t"],
    ["verificar", "10-objetos", "**1. Las funciones nuevas.**", NADA],
    ["verificar", "11-permisos", "**2. Permisos de las funciones.**", NADA],
    ["verificar", "12-huella", "**3. Huella por función.**", NADA],
    ["verificar", "13-version", "**4. Nada se encendió.**", "36|f"],
    ["reversa-verificar", "10-lo-nuevo", "**i) Lo nuevo ya no está.**", "t|t"],
  ],
```

2. En `const HUELLA = {`, después de la línea que termina en `"0050": "**3. Huella por función.**",`, agregar:

```js
  "0051": "**3. Huella por función.**",
```

3. El mensaje final `` `Las ${esperados.size} lecturas de prod/ (0045 a 0050, la limpieza y la revisión previa) son iguales al runbook.` `` pasa a decir `(0045 en adelante, la limpieza y la revisión previa)`; y en el comentario de la línea 2, `prod/0045 … 0050` pasa a `prod/0045 … 0051`.

Después:

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/cadena
node lecturas.mjs generar
node lecturas.mjs revisar
cat ../../prod/0051/funciones.md5
cat ../../prod/0051/previas/11-sin-aplicar.esperado ../../prod/0051/previas/12-tareas-hoy.esperado ../../prod/0051/verificar/13-version.esperado ../../prod/0051/reversa-verificar/10-lo-nuevo.esperado
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
```

Esperado: `generar` escribe solo archivos de `0051/` (`10-necesita.sql` y su `.esperado` vacío, `11-sin-aplicar.sql` y `.esperado`, `12-tareas-hoy.sql` y `.esperado`, `verificar/10-objetos` a `13-version` con sus `.esperado`, `reversa-verificar/10-lo-nuevo` y `.esperado`, y `funciones.md5`); nada de la 0045 a la 0050. `revisar` termina con «… (0045 en adelante, la limpieza y la revisión previa) son iguales al runbook.» y sale en 0. `funciones.md5` trae 6 líneas de datos, iguales a las del Paso 1 de la Tarea 6 (`public.buscar_clientas_panel(text,integer)|<md5>|invoker stable search_path="" lenguaje=sql strict=false devuelve=TABLE(…) argumentos=p_q text, p_limite integer DEFAULT 30`, las otras cuatro nuevas y `public.tareas_hoy()`). Los `.esperado`: `t|f|0050|20261003004736`, `t`, `36|f` y `t|t`.

Si `generar` dice «no trae su consulta» o «tiene dos veces», la marca en negritas del runbook no es única en la §0051 o hay otra marca en negritas al inicio de una línea antes de su bloque `sql`: corrige el runbook (Tarea 6, con un commit `docs(0051): …`), no el manifiesto.

- [ ] **Paso 5: fijar las copias de la 0051 y sus huellas**

En `$SP/scripts/cadena/fijar.mjs` (mismo texto que la Parte 2, Tarea 11, Paso 6):

1. Después de `const RUNBOOK = "docs/runbooks/antes-de-encender.md";`, agregar:

```js
// La rama de cada migración, para ORIGEN.txt: la cadena «antes de encender» (0045 a 0050) o la de las mejoras del
// panel (0051 y 0052, feat/panel-y-respaldo).
const RAMA_DE = (id) => (id >= "0051" ? "feat/panel-y-respaldo" : "fix/antes-de-encender");
```

2. La línea del ciclo queda:

```js
for (const id of ["0045", "0046", "0047", "0048", "0049", "0050", "0051"]) {
```

3. En ese ciclo, la línea

```js
    + lineas.map((l) => `${l.f}|${l.h}|fix/antes-de-encender@${l.commit}|${l.ruta}${l.nota}`).join("\n") + "\n");
```

queda:

```js
    + lineas.map((l) => `${l.f}|${l.h}|${RAMA_DE(id)}@${l.commit}|${l.ruta}${l.nota}`).join("\n") + "\n");
```

4. En el comentario de arriba, `prod/0045 … 0050` pasa a `prod/0045 … 0051`.

Después (la migración, la reversa y el runbook ya tienen su commit en `feat/panel-y-respaldo`; `fijar` se niega si alguno tiene cambios sin commit):

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/cadena
node fijar.mjs revisar
node fijar.mjs fijar
node fijar.mjs revisar
grep -c '|0000000000000000' ../aplicar-0051.sh
cat ../../prod/0051/ORIGEN.txt
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
```

Esperado:
- el primer `revisar` sale en 1 con `distinta`/`distinto` de `prod/0051/…` (todavía no fijada), `distinto scripts/aplicar-0051.sh` y `distinto prod/0045/ORIGEN.txt` … `prod/0050/ORIGEN.txt`: la línea de `funciones.md5` anota el último commit del runbook, que ahora es el de la §0051. Es lo esperado;
- `fijar` escribe `fijada prod/0051/0051_buscador_panel.sql`, `fijada prod/0051/reversa-0051.sql`, `escrito prod/0051/ORIGEN.txt`, `escrito scripts/aplicar-0051.sh` y los `ORIGEN.txt` de la 0045 a la 0050 (solo cambia el commit de la línea de `funciones.md5`). **No** debe escribir ningún `scripts/aplicar-0045.sh` … `aplicar-0050.sh` (sus huellas no cambian): si los escribe, **detente** y avisa;
- el segundo `revisar`: «Las copias fijadas y sus huellas están al día con la rama.»;
- el `grep -c` da `0`;
- `ORIGEN.txt` dice `feat/panel-y-respaldo@<commit>` en sus 3 líneas.

- [ ] **Paso 6: sintaxis y ayuda**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts
bash -n lib-cadena.sh && bash -n aplicar-0051.sh && bash -n aplicar-0050.sh && echo sintaxis-ok
DESTINO=local DB_URL_LOCAL=postgresql://postgres:postgres@127.0.0.1:54332/postgres MARCAS_LOCAL="$(mktemp -d)" bash aplicar-0051.sh estado
DESTINO=local DB_URL_LOCAL=postgresql://postgres:postgres@127.0.0.1:54332/postgres MARCAS_LOCAL="$(mktemp -d)" bash aplicar-0050.sh estado | grep Candado
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
```

Esperado: `sintaxis-ok`; la ayuda de la 0051 dice `0051 · Buscador del panel y ficha de clienta (Parte 1)`, `Candado: exige 0050-verificada, la tienda apagada y el PR de feat/panel-y-respaldo sin fusionar.` y «(ninguna todavía)»; la de la 0050 sigue con `el PR de fix/antes-de-encender`.

- [ ] **Paso 7: escribir el ensayo**

Crear `$SP/scripts/pruebas/probar-aplicar-0051.sh`:

```bash
#!/bin/bash
# probar-aplicar-0051.sh · Ensayo de aplicar-0051.sh (Parte 1) SOLO contra la pila local, con el gh falso
# (PATH_PRUEBA) y marcas en una carpeta temporal. Nunca habla con producción ni con GitHub.
# Antes: la base local en 0050, como producción:
#   cd .worktrees/fase7a/saskesita && npx supabase db reset --version 0050
# Prueba: sus candados (la 0050 verificada, el respaldo de hoy, el PR de feat/panel-y-respaldo sin fusionar);
# una copia fijada alterada; respaldo, previas y aplicar (que verifica solo); aplicar otra vez; la reversa (que
# deja las funciones de public como antes y no retira la marca de la cadena anterior) y la vuelta hacia
# adelante. Al terminar la base queda con la 0051: para volver a la pila de pruebas, npx supabase db reset,
# node scripts/sembrar-qa.mjs y el setup de Playwright.
set -uo pipefail
export PATH="/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:/usr/bin:/bin"
export LC_ALL=C
DB="postgresql://postgres:postgres@127.0.0.1:54332/postgres"
SP="/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers"
SC="${SP}/scripts"
P="${SC}/pruebas"
T=$(mktemp -d "${TMPDIR:-/tmp}/probar-0051.XXXXXX")
if [ "${CONSERVAR:-}" = 1 ]; then trap 'echo "(salidas en ${T})"' EXIT; else trap 'rm -rf "$T"' EXIT; fi
FALLAS=0; N=0
psqlq() { psql "$DB" -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }
ok() { N=$((N + 1)); echo "  ✓ $1"; }
mal() { N=$((N + 1)); FALLAS=$((FALLAS + 1)); echo "  ✗ $1"; }
prueba() { echo; echo "── $1"; }
contiene() { grep -qF -- "$2" "$1"; }
ultima() { psqlq -c "select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}\$'"; }
nuevas() {
  psqlq -c "select count(*) from pg_proc where pronamespace = 'public'::regnamespace
              and proname in ('buscar_pedidos_panel', 'buscar_clientas_panel', 'pedidos_de_clienta_panel',
                              '_enviados_sin_entregar', 'enviados_sin_entregar_panel')"
}
# Huella de todas las funciones de public: firma, md5 de su definición y permisos.
huella_public() {
  psqlq -c "select md5(string_agg(p.oid::regprocedure::text || ':' || md5(pg_get_functiondef(p.oid)) || ':'
                                  || coalesce(p.proacl::text, ''), ',' order by p.oid::regprocedure::text))
              from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')"
}
pr_en() { jq --arg e "$1" '.state = $e' "$G/pr-130.json" >"$G/x" && mv "$G/x" "$G/pr-130.json"; }
corre() {   # corre SCRIPT SUBCOMANDO SALIDA  -> el código de salida
  bash "${SC}/$1" "$2" >"$3" 2>&1
}

echo "Ensayo de aplicar-0051.sh (base local ${DB#*@})"
chmod +x "${P}/falsos/gh" "${P}/falsos/curl"
[ "$(ultima)" = 0050 ] || { echo "La base local no está en 0050 (está en $(ultima)). Corre: npx supabase db reset --version 0050"; exit 2; }
[ "$(nuevas)" = 0 ] || { echo "La base local ya tiene funciones de la 0051: npx supabase db reset --version 0050"; exit 2; }
psqlq -f "${P}/base-como-produccion.sql" >/dev/null || { echo "No pude dejar el historial como el de producción."; exit 2; }
H0=$(huella_public)
M="${T}/marcas"; G="${T}/github"
mkdir -p "$M" "$G" "${T}/curl"; : >"$G/log"; : >"${T}/curl/log"
printf 'fecha_local=%s\ndestino=local\npr=119\n' "$(date '+%Y-%m-%d %H:%M:%S')" >"$M/antes-de-encender-publicada"
printf '%s\n' feat/panel-y-respaldo >"$G/ramas"
jq -n '{number: 130, state: "OPEN", isDraft: true, baseRefName: "main", headRefName: "feat/panel-y-respaldo"}' >"$G/pr-130.json"
export DESTINO=local DB_URL_LOCAL="$DB" MARCAS_LOCAL="$M" GH_FALSO="$G" CURL_FALSO="${T}/curl" \
  CONFIRMAR_LOCAL=APLICAR LISTO_LOCAL=1 SIN_DUMP_LOCAL=1 PATH_PRUEBA="${P}/falsos" EXIGIR_PR_LOCAL=1
unset PROD_PRUEBA SALIDA_LOCAL API_URL_LOCAL SERVICE_ROLE_LOCAL CADENA_CODIGO_REVERTIDO CLAVE_CIFRADO_LOCAL

prueba "1 · los candados"
corre aplicar-0051.sh previas "${T}/o1a"; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o1a" "falta la marca" && contiene "${T}/o1a" "0050-verificada" \
  && ok "sin la 0050 verificada: ALTO" || mal "rc ${rc}: $(tail -3 "${T}/o1a")"
printf 'fecha_local=%s\ndestino=local\n' "$(date '+%Y-%m-%d %H:%M:%S')" >"$M/0050-verificada"
corre aplicar-0051.sh aplicar "${T}/o1b"; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o1b" "no es de hoy" && [ "$(nuevas)" = 0 ] \
  && ok "aplicar sin el respaldo de hoy: ALTO y no aplica nada" || mal "rc ${rc}: $(tail -3 "${T}/o1b")"
pr_en MERGED
corre aplicar-0051.sh previas "${T}/o1c"; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o1c" "el PR de feat/panel-y-respaldo está MERGED" \
  && ok "con el PR ya fusionado: ALTO (primero el SQL, después el merge)" || mal "rc ${rc}: $(tail -3 "${T}/o1c")"
pr_en OPEN

prueba "2 · respaldo y previas"
for s in respaldo previas; do
  corre aplicar-0051.sh "$s" "${T}/o2-$s" || { mal "aplicar-0051.sh ${s}: $(tail -4 "${T}/o2-$s")"; break; }
done
[ -f "$M/0051-respaldo" ] && [ -f "$M/0051-previas" ] \
  && ok "respaldo y previas de hoy (la previa b vio 0050 y la versión larga de producción)" \
  || mal "sin las marcas 0051-respaldo y 0051-previas"

prueba "3 · una copia fijada alterada"
mkdir -p "${T}/prod" && cp -R "${SP}/prod/0051" "${T}/prod/0051"
echo "-- alterada" >>"${T}/prod/0051/0051_buscador_panel.sql"
(export PROD_PRUEBA="${T}/prod"; corre aplicar-0051.sh aplicar "${T}/o3"); rc=$?
[ "$rc" != 0 ] && contiene "${T}/o3" "no coincide" && [ "$(nuevas)" = 0 ] && [ "$(ultima)" = 0050 ] \
  && ok "ALTO por la huella SHA-256 y no aplicó nada" || mal "rc ${rc}: $(tail -3 "${T}/o3")"

prueba "4 · aplicar: la 0051 aplicada y verificada"
corre aplicar-0051.sh aplicar "${T}/o4"; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o4" "La 0051 quedó aplicada y verificada." && [ -f "$M/0051-verificada" ] \
  && ok "verificada: la huella por función y las lecturas del runbook cuadran" || mal "rc ${rc}: $(tail -6 "${T}/o4")"
contiene "${T}/o4" "Huella por función: las 6 funciones de funciones.md5" \
  && ok "la huella revisó las seis funciones (las cinco nuevas y tareas_hoy)" || mal "la huella no dijo 6 funciones"
[ "$(ultima)" = 0051 ] && [ "$(nuevas)" = 5 ] && ok "registrada como 0051 y con las cinco funciones nuevas" \
  || mal "historial en $(ultima); funciones: $(nuevas)"
H1=$(huella_public)

prueba "5 · aplicar otra vez"
corre aplicar-0051.sh aplicar "${T}/o5"; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o5" "ya está registrada en el historial" && [ "$(huella_public)" = "$H1" ] \
  && ok "no aplica nada y solo verifica" || mal "rc ${rc}: $(tail -3 "${T}/o5")"

prueba "6 · la reversa"
corre aplicar-0051.sh reversa "${T}/o6"; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o6" "La 0051 quedó revertida." && ok "revertida; «Lo nuevo ya no está» cuadra" \
  || mal "rc ${rc}: $(tail -5 "${T}/o6")"
[ "$(nuevas)" = 0 ] && [ "$(ultima)" = 0050 ] && ok "sin las cinco funciones y fuera del historial" \
  || mal "historial en $(ultima); funciones: $(nuevas)"
[ "$(huella_public)" = "$H0" ] && ok "las funciones de public, como antes de la 0051 (H0, con la tareas_hoy de la 0049)" || mal "la huella de public no es H0"
[ ! -f "$M/0051-verificada" ] && [ ! -f "$M/0051-aplicada" ] && [ ! -f "$M/0051-previas" ] \
  && ok "retiró sus marcas" || mal "siguen sus marcas"
[ -f "$M/antes-de-encender-publicada" ] && ok "no retiró la marca de la cadena anterior (antes-de-encender-publicada)" \
  || mal "retiró antes-de-encender-publicada"

prueba "7 · vuelta hacia adelante"
for s in previas aplicar; do
  corre aplicar-0051.sh "$s" "${T}/o7-$s" || { mal "aplicar-0051.sh ${s}: $(tail -4 "${T}/o7-$s")"; break; }
done
[ -f "$M/0051-verificada" ] && [ "$(ultima)" = 0051 ] && [ "$(huella_public)" = "$H1" ] \
  && ok "otra vez aplicada y verificada, con la misma huella (H1)" || mal "$(tail -4 "${T}/o7-aplicar")"

echo
if [ "$FALLAS" = 0 ]; then echo "✅ ${N} comprobaciones en verde."; exit 0; fi
echo "❌ ${FALLAS} de ${N} comprobaciones fallaron."; exit 1
```

```bash
chmod +x "$SP/scripts/pruebas/probar-aplicar-0051.sh"
bash -n "$SP/scripts/pruebas/probar-aplicar-0051.sh" && echo sintaxis-ok
```

- [ ] **Paso 8: correr el ensayo**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
npx supabase db reset --version 0050
bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-aplicar-0051.sh
```

Esperado: `✅ 15 comprobaciones en verde.` (3 + 1 + 1 + 3 + 1 + 5 + 1; lo que manda es que no haya ninguna `✗`). Con `CONSERVAR=1` las salidas se quedan en la carpeta temporal para revisarlas. Si falla la 6 en «retiró antes-de-encender-publicada», el Paso 2 no quedó bien (`cmd_reversa` sigue retirando la marca fija). Si falla la 1c, `RAMA_CADENA` no llega a `lib-cadena.sh` (debe ir antes de las dos líneas `. …lib-prod.sh` y `. …lib-cadena.sh`).

- [ ] **Paso 9: cierre del bloque (R6): la pila como estaba y la regresión**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
npx supabase db reset
node scripts/sembrar-qa.mjs
lsof -ti :3100 | xargs kill -9 2>/dev/null || true
npx playwright test -c playwright.fase7a.config.ts --project setup
npm run lint
npx tsc --noEmit
npm run test:unit
npm run test:contract
npm run test:db
PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0045.test.ts tests/integracion/runbook-0045.test.ts tests/integracion/reversa-0046.test.ts tests/integracion/runbook-0046.test.ts tests/integracion/reversa-0047.test.ts tests/integracion/runbook-0047.test.ts tests/integracion/reversa-0048.test.ts tests/integracion/runbook-0048.test.ts tests/integracion/reversa-0049.test.ts tests/integracion/runbook-0049.test.ts tests/integracion/guarda-0049.test.ts tests/integracion/reversa-0050.test.ts tests/integracion/runbook-0050.test.ts
PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0051.test.ts tests/integracion/runbook-0051.test.ts
lsof -ti :3100 | xargs kill -9 2>/dev/null || true
npx playwright test -c playwright.fase7a.config.ts --project=publico --project=dinero --project=cliente --project=admin --project=movil --project=a11y
lsof -ti :3100 | xargs kill -9 2>/dev/null || true
EXIGIR_SESION=1 TIENDA_ENCENDIDA=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-0051 RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project=dinero --project=encendido --project=encendido-movil --workers 1
python3 /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz/verificar-referencias.py; echo "salida: $?"
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/cadena && node lecturas.mjs revisar && node fijar.mjs revisar
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a && git status --short
```

Esperado: `db reset` deja la base en 0051 (`npx supabase db reset` aplica todas las migraciones); todo en verde; con la tienda apagada, `runbook-0051` tiene una prueba saltada (la de la reversa, que corre con `PRUEBA_ENCENDIDO=1`); la matriz y las lecturas al día; el árbol sin cambios. Si algo falla en una parte que este plan no tocó, compara con la corrida de cierre del PR #119 (en `main`); si también fallaba ahí, anótalo en el informe y avisa al orquestador: no lo arregles aquí.

- [ ] **Paso 10: sin commit**

Todo lo de esta tarea vive en `.superpowers/` (fuera de git). No empujes ni fusiones: eso lo decide el orquestador.

---

## Textos nuevos

**Para la clienta: ninguno.** Nada de esta parte llega a la clienta (ni pantallas de la tienda web ni correos), así que no hay nada que llevar al abogado.

**Para la dueña y la auxiliar (panel), en español de México:**
- Caja de la cabecera: «Buscar pedido o clienta» (etiqueta y nombre del formulario), «Número de pedido, correo, nombre o teléfono» (ejemplo dentro del campo), «Buscar».
- `/panel/buscar`: «Buscar», «Escribe el número de pedido, el correo, el nombre o el teléfono (al menos 2 letras o números).», «Resultados para «…»», «Pedidos (n)», «Clientas (n)», «Mostramos los 30 más recientes. Escribe algo más para afinar la búsqueda.», «Ningún pedido coincide.», «Ninguna clienta coincide.», «No encontramos nada con "…".»; columnas «Pedido», «Recibe», «Cliente», «Fecha», «Método», «Total», «Estado», «Clienta», «Contacto», «Alta», «Nº de pedidos»; «Sin teléfono», «Sin nombre», «como invitada», el enlace «Ver» (nombre accesible «Ver el pedido #…»).
- Ficha de clienta: «← Volver a Clientes», «Clienta desde el …», «Datos», «Correo», «Teléfono», «Cómo se registró», «Correo y contraseña», «Google», «Alta», «Saldo a favor y puntos», «Saldo a favor vigente», «Puntos», «Vence el …», «No caduca», «Sin saldo a favor vigente.», «Direcciones guardadas», «Principal», «No tiene direcciones guardadas.», «Pedidos (n)», «Los marcados «como invitada» los hizo sin entrar a su cuenta, con su mismo correo o teléfono.», «Todavía no tiene pedidos.».
- Script de producción (para el usuario, en la terminal): el `TITULO` y el `QUE_HACE` de `aplicar-0051.sh`.

## Autorrevisión

**Cobertura del diseño (Parte 1):**
- «Qué ve cada rol» (tabla): la caja solo con el permiso `pedidos` (Tarea 9, `caja-busqueda-panel`); clientas y ficha solo para la administradora (Tareas 9 y 10; en la base, Tareas 2 a 4); el almacén sin caja (Tareas 9 y 11).
- «Pantallas» 1 a 4: Tareas 9 (caja y `/panel/buscar`) y 10 (ficha y enlace desde Clientes). El `redirect` con un solo pedido por número, el tope con su nota, «No encontramos nada con "…"» y la ayuda: `panel-buscar-pagina` (Tarea 9). `notFound()` con un id que no existe: Tarea 10.
- «Base de datos»: las tres funciones, sus reglas (número, teléfono, texto con prefijo y segunda pasada con `word_similarity >= 0.6`), sin los eliminados, el orden y el tope (Tareas 1 a 3); permisos (Tareas 1 a 5); sin índices y la prueba de costo de 150 ms con 5,000 pedidos y 2,000 clientas (Tarea 4); re-ejecutable, reversa y `notify pgrst` (Tareas 1 y 5).
- «Pruebas»: integración (Tareas 1 a 3: las cuatro formas del número, correo completo y parcial, nombre sin acentos o incompleto, teléfono con espacios o `+52`, error de dedo, eliminado, tope, invitada por correo y por teléfono sin los de otra cuenta); RLS por rol (Tarea 4); E2E de la administradora, la auxiliar y el almacén con axe en `/panel/buscar` y en la ficha, apagada y encendida (Tarea 11).
- «Producción»: runbook §0051 (Tarea 6), `aplicar-0051.sh` ensayado contra la pila local (Tarea 13). El respaldo de archivos de los 4 depósitos y la cadena que fusiona el PR son de la Parte 2 (Tarea 12 de su plan).

**Lo que este plan decide distinto del diseño (para el orquestador):**
1. Las funciones revisan el rol adentro (además de la RLS): sin él regresan 0 filas. Con solo la RLS, la clienta vería sus propios pedidos y su fila, y la auxiliar su fila de `clientes`; el diseño pide 0 para la clienta.
2. El anónimo recibe `42501 permission denied` (no 0 filas): no tiene `execute`.
3. También se le quita `execute` a `service_role` (R3 lo permite); el diseño solo nombra `public, anon`.
4. La normalización va en línea en el SQL (minúsculas, `unaccent`, todo lo que no es letra o dígito a espacio), no con `normalizar_busqueda`: con su `set search_path` no se pone en línea y costaba ~0.2 ms por fila (1 s con 5,000 pedidos). Es la misma normalización sin las dos reglas del catálogo (`1/7 → 1x7`, `25cm → 25 cm`).
5. Cuerpos entre `$$` (no `begin atomic`): la huella por función del runbook compara `md5(prosrc)`.
6. Sin índice: con funciones `SECURITY INVOKER` y la RLS, Postgres no usa índices de expresión para `LIKE`, `strpos` ni `word_similarity` (no son *leakproof*). Si la prueba de costo no cumple, la salida (funciones `SECURITY DEFINER` con la misma revisión del rol y un índice GIN de trigramas) cambia la seguridad: la decide el usuario.
7. El `redirect` lo decide la página en TS (`pedidoDestino`): el número escrito tal cual gana aunque haya otro con los mismos dígitos («#42» lleva a #42 aunque exista SK-00042); con solo dígitos y dos posibles, la lista.
8. El conteo de pedidos de cada clienta y la ficha no cuentan los pedidos eliminados.
9. La caja va fuera de `<main id="contenido">`, en una franja arriba del contenido (no dentro del `aside`): una prueba del catálogo busca `role="search"` dentro de `#contenido`.
10. El runbook de la 0051 es una sección `## §0051` de `docs/runbooks/antes-de-encender.md` (como pide R8 y espera la Parte 2), no un runbook aparte.
11. `aplicar-0051.sh` respalda solo la base (roles, esquema y datos); los archivos de los 4 depósitos los respalda `mejoras-panel.sh` (Parte 2). `SIGUIENTE=""` hasta que la Parte 2 lo cambie a `"0052"`.
12. No se agrega guarda a `reversa-0050.sql` contra la 0051 puesta: lo detiene `lib-cadena.sh` por `SIGUIENTE` y las marcas, como en la cadena.
13. **D3 va dentro de la 0051 (corrección de la ronda 1, 2026-12-24).** «Enviados sin entregar» con una sola regla (decisión del usuario del 2026-12-23) se escribió primero como una 0053 aparte, que no estaba en el plan de producción (el diseño, «Producción», solo lleva la 0051 y la 0052): si el PR se fusionaba antes de aplicarla, el filtro «Sin entregar» de Envíos llamaba una función que no existe. Como la parte de producción de la 0051 (Tareas 5, 6 y 13) aún no estaba escrita, sus §1 a §3 pasaron a ser los §4 a §6 de la 0051 y `reversa-0053.sql` pasó a `reversa-0051.sql` (Tarea 5, ya hecha). La 0051 ya no es «solo tres funciones de lectura»: crea cinco y redefine `tareas_hoy` (la de la 0049, con esa cola leyendo la regla; la previa c revisa que sea esa antes de aplicar y la reversa la trae literal). La cadena de producción sigue siendo 0051 → 0052.

**Nombres que se repiten entre tareas (revisados):** `buscar_pedidos_panel(text,integer)`, `buscar_clientas_panel(text,integer)`, `pedidos_de_clienta_panel(uuid)`; `GUARDA_0051`, «Falta la 0050 (pendientes_aviso_privacidad): aplícala antes»; `TOPE_BUSQUEDA`, `limpiarBusqueda`, `caracteresUtiles`, `esNumeroDePedido`, `digitosDeNumero`, `pedidoDestino`, `comoSeRegistro`; `FilaPedidoPanel`, `FilaClientaPanel`, `FilaPedidoSql`, `filaPedidoPanel`, `buscarPedidosPanel`, `buscarClientasPanel`, `FichaClienta`, `obtenerFichaClienta`, `pedidosDeClientaPanel`; `CajaBusqueda`, `TablaPedidosPanel`; `#buscar-panel`; las marcas en negritas de la §0051 (Tarea 6) = `MANIFIESTO["0051"]` (Tarea 13); los títulos de prueba que busca la matriz (Tarea 12) = los de las Tareas 1 a 11; `aplicar-0051.sh`, `RAMA_CADENA`, `PUBLICADA_CADENA`, `PUBLICADA_MARCA`, `RAMA_DE`, `mejoras-panel-publicada` (iguales a la Parte 2).

**Sin marcadores pendientes:** cada paso con código lo trae completo; los únicos valores que se confirman al ejecutar son los md5 y los atributos de las funciones (Tarea 3, Paso 4, y Tarea 6, Paso 1: las cinco nuevas y `tareas_hoy`), que salen de la pila.

## Notas para quien ejecuta

1. **La rama y el worktree.** Se ejecuta en `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a`, en `feat/panel-y-respaldo`. Git no deja la misma rama en dos worktrees: si `.worktrees/panel-respaldo` la tiene, el orquestador la libera antes (allí solo hay documentos de diseño y planes). El Paso 0 de la Tarea 1 se detiene si la rama no es esa.
2. **Nada se midió al escribir el plan.** La pila local no se consultó: los md5 (`0dba058a…`, `9c7d4fca…`, `0872978a…`), los textos de atributos de la huella y los tiempos de la prueba de costo salen de la pila al ejecutar. Si un md5 o un atributo no coincide con el del plan, manda lo que dé la pila (Tarea 3, Paso 4; Tarea 6, Paso 1); el runbook y `funciones.md5` se llenan con eso.
3. **La prueba de costo (Tarea 4).** Si algún caso pasa de 150 ms en sus 3 rondas, no subas el tope ni cambies la siembra: detente y avisa con las medianas. La salida posible cambia la seguridad (ver «Autorrevisión», 6).
4. **Coordinación con la Parte 2.** La Tarea 13 deja `lib-cadena.sh` con `RAMA_CADENA`, `PUBLICADA_CADENA` y `PUBLICADA_MARCA`, y `fijar.mjs` con `RAMA_DE` y el `ORIGEN.txt` por rama, con el mismo texto que el plan de la Parte 2: su Tarea 11 salta el Paso 2, en el Paso 6 solo agrega `"0052"` al ciclo y en el Paso 3 cambia `SIGUIENTE=""` por `"0052"` en `aplicar-0051.sh` (las líneas `RAMA_CADENA` y `PUBLICADA_CADENA` ya están). Su §0052 va después de la §0051 y antes de `## Etapa B`. Su previa b espera `t|f|0051|20261003004736`.
5. **`ORIGEN.txt` de la 0045 a la 0050.** Después del commit del runbook (Tarea 6), `fijar.mjs revisar` dice `distinto prod/0045/ORIGEN.txt` … `0050`: anotan el último commit del runbook. Es lo esperado y lo arregla `fijar.mjs fijar` (Tarea 13, Paso 5); las huellas de `aplicar-0045.sh` … `aplicar-0050.sh` no cambian. `probar-antes-de-encender.sh` (prueba 12) revisa lo mismo: si se corre después, debe salir al día.
6. **Las pruebas también pasan por `tsc`.** `tsconfig` incluye `**/*.ts`: las pruebas se revisan con `npx tsc --noEmit` (y el hook de `pre-push` corre `npm run lint` y `npx tsc --noEmit`). Por eso cada tarea con código corre `tsc`.
7. **Next 16.** Antes de las Tareas 9 y 10, leer `saskesita/AGENTS.md` y las páginas de `redirect`, `notFound` y `page` en `node_modules/next/dist/docs/app/api-reference/`. Con `src/app/panel/loading.tsx` la página va en streaming: el `redirect` y el `requiereRol` llegan al navegador como redirección del lado del cliente; las E2E esperan la URL (`waitForURL` / `toHaveURL`), no un 307.
8. **Commits y empuje.** Un commit por tarea con código (Tareas 1 a 12; la 13 no tiene archivos en git). Nunca fusionar. Empujar y abrir el PR en borrador lo decide el orquestador.
9. **D1 y D2 (cierre anterior, revisados en la tarea A): no cambian nada de este plan.** D1 (`d500599`): con sesión, `/login` y `/registro` llevan al personal activo a `/panel` (antes, a `/cuenta`); después de entrar por la pantalla, el personal sigue llegando a `/panel`. Las E2E de la Tarea 11 abren un contexto nuevo por rol (`nuevoContexto` + `entrarPorPantalla`, que abre `/login` sin sesión) y las guardias corren sin sesión, así que no lo tocan. Si alguna prueba nueva cambiara de usuario en un contexto que ya tiene sesión, no llames otra vez a `entrarPorPantalla`: `/login` la manda a `/panel` sin formulario y el helper fallaría por tiempo al buscar el campo «Correo»; abre otro contexto. D2 (`557a257`): la acción de guardar producto rechaza dos variantes con la misma talla y el mismo color (`validarProducto`, sin migración); este plan no guarda productos desde el panel y `crearVariante` siembra directo en la base, así que no aplica.
10. **La matriz y `reubicar-por-titulo.py`.** El script mueve cada referencia de un archivo que cambió desde `BASE` como si estuviera en `BASE`: con una base vieja mueve mal las que ya estaban al día y el verificador no lo ve (ver la Tarea 12, Paso 3). Usa siempre como base el commit justo antes de las pruebas que moviste, y no escribas si sale un `MUEVE` de otro archivo o un `SIN`. **Cada tarea reubica lo suyo:** si una tarea cambia una prueba que ya existía y que la matriz cita (de la 6 a la 10 no debería pasar; la Tarea 9, por ejemplo, corre `tests/unit/panel-layout-alertas.test.ts` sin cambiarla), reubica esas referencias en esa misma tarea, con `BASE` = el padre de su commit, y lo dice en su informe: la Tarea 12 ya no reubica (cierre, tarea M).


