# Parte 2 · Corregir los datos de entrega de un pedido Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la administradora corrija desde el detalle del pedido (sección «Dirección de envío») quién recibe, la calle, la ciudad, el estado, el código postal, el teléfono y, en contra entrega, el punto de entrega de un pedido que todavía no sale, con motivo, constancia en la bitácora y un correo a la clienta con los datos nuevos (teléfono enmascarado); y dejar listo cómo llevarlo a producción (`aplicar-0052.sh` y la cadena `mejoras-panel.sh`).

**Architecture:** Una función SQL nueva `public.corregir_envio_pedido(uuid, jsonb, text)` (migración `0052_corregir_envio.sql`, SECURITY DEFINER, `for update`) que valida, actualiza `pedidos.direccion_envio` (solo 7 claves) y `pedidos.telefono`, deja `CORREGIR_ENVIO` en `auditoria_pedidos`, borra el `render` de lo pendiente y encola el aviso `envio_corregido`. El `render` no lleva la dirección (regla de la bandeja): el trabajador de avisos la lee de la fila de la bitácora al enviar (`src/lib/avisos/entrega-corregida.ts`, como `faltante.ts`) y la plantilla (`seguridad.ts`) solo recibe los últimos 4 dígitos del teléfono. En el panel, un módulo puro (`src/lib/panel/correccion-envio.ts`) revisa lo mismo que la BD; la Server Action `corregirEnvioAction` sigue el patrón de `corregirCorreoAction`; el componente cliente `CorregirEnvio` vive dentro de «Dirección de envío» y solo se pinta para la administradora y en los estados permitidos.

**Tech Stack:** Next.js 16 (App Router, Server Actions), Supabase local (Postgres 15+, plpgsql), Vitest (proyectos unit, contract, integracion, rls), Playwright (`playwright.fase7a.config.ts`), Mailpit, bash (scripts de producción fuera de git), node (`cadena/lecturas.mjs`, `cadena/fijar.mjs`), python3 (matriz R15).

**Spec:** `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/panel-respaldo/docs/superpowers/specs/2026-12-23-buscador-correccion-respaldo-design.md` (Parte 2 y «Producción»).

## Global Constraints

- Nunca leer, crear, copiar ni modificar archivos `.env*`.
- Nunca conectarse a producción ni al proyecto de respaldos: nada con `hnhregqfoosabkworvgt`, `*.supabase.co`, `pooler`, `saskesitashop.com.mx`, `--linked` ni `db push`. Los scripts de producción solo se ensayan con `DESTINO=local`.
- Solo la pila local saskesita: API `http://127.0.0.1:54331`, BD `postgresql://postgres:postgres@127.0.0.1:54332/postgres`, Mailpit `http://127.0.0.1:54334`. Confirmar los puertos con `npx supabase status` antes de la primera prueba (R5). Nunca los puertos 54321, 54322, 55321 ni 55322 (otro proyecto).
- Nunca `npm run types:db`: `src/types/supabase.ts` se edita a mano (R4).
- `saskesita/supabase/config.toml` no se edita ni se sube.
- Se ejecuta en el worktree `/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a`, rama `feat/panel-y-respaldo`. Todos los comandos son relativos a `saskesita/` de ese worktree salvo los que dan una ruta absoluta o un `cd`.
- `psql` está en `/opt/homebrew/opt/libpq/bin`: antes de cada comando con psql, `export PATH="/opt/homebrew/opt/libpq/bin:$PATH"`.
- Playwright SIEMPRE con `-c playwright.fase7a.config.ts --project=<nombre>` (puerto 3100); antes de cada corrida: `lsof -ti :3100 | xargs kill -9 2>/dev/null || true`. Las pruebas nuevas, con `--retries=0`.
- Toda E2E pasa con la tienda apagada y con la suite encendida: `EXIGIR_SESION=1 TIENDA_ENCENDIDA=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-0052 RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project=<nombre> --workers 1 --retries=0 <archivos>`; la que no aplica se salta con motivo y tiene su equivalente.
- Las acciones del panel terminan con `window.location.reload()` (bug de Next #86055): en E2E, `esperarRecarga(page, accion)` de `tests/helpers/recarga-panel.ts`.
- Datos de prueba con `MARCA`, candados (`tests/helpers/candado.ts`) cuando haga falta e `ipDePrueba()` (vía `nuevoContexto`); correos `@saskesita.test`. Nunca enrolar factores en la administradora compartida (R14).
- Vitest: `npm run test:unit`, `npm run test:contract`, `npm run test:db` (integracion + rls); un archivo suelto: `npx vitest run --project <proyecto> <ruta>`.
- Next.js 16 trae cambios: leer `saskesita/AGENTS.md` y `node_modules/next/dist/docs/` (en fase7a) antes de usar una API de Next; aquí solo se usan los patrones ya presentes en `src/app/panel/pedidos/[id]/` (componente cliente + Server Action con `"use server"`).
- SQL (R1–R3): `begin;` y `commit;` en su propia línea; `set local lock_timeout = '5s';` y `set local statement_timeout = '60s';`; bloque `do $$` de guarda con la guarda de cadena (`Falta la 0051`); re-ejecutable; `notify pgrst, 'reload schema';` antes de `commit;`; `revoke all … from public, anon, authenticated, service_role;` y luego el `grant`; `version_esquema()` sigue en 36.
- R6: la migración y su reversa se aplican dos veces en local con `psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f <archivo>`; al cerrar el bloque: `npx supabase db reset`, `node scripts/sembrar-qa.mjs`, `npx playwright test -c playwright.fase7a.config.ts --project setup` y la regresión.
- R8: reversa en `saskesita/supabase/reversa/reversa-0052.sql`; runbook en `docs/runbooks/antes-de-encender.md`, sección `## §0052` (qué hace, previas, aplicar, verificación con huella md5, reversa, ensayo en local).
- R10: si una Server Action invalida caché, `updateTag`; nunca `revalidateTag(tag, "max")` (esta parte no invalida etiquetas).
- R11: todo `raise exception 'X'` o `'error', 'X'` nuevo tiene su mensaje en `src/lib/errores/codigos.ts` y su lugar en `DEL_CONTRATO` de `tests/unit/errores-codigos.test.ts`.
- Commits: `git add <rutas explícitas>` (nunca `-A` ni `.`), mensaje en español que termina con una línea en blanco y `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Un commit por tarea (las tareas con solo archivos fuera de git no hacen commit). Nunca fusionar. El repositorio es PÚBLICO: nada de secretos ni datos reales.
- Textos para la clienta y la dueña en español de México, sin anglicismos; «tienda web», nunca «app». Cada texto nuevo para la clienta está en «Textos nuevos para el abogado» (al final).
- Matriz R15 (`/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/reorganizacion/inventario-flujos-2026-12-16.json`, fuera de git): se actualiza con python (`indent=2, ensure_ascii=False`) y `python3 /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz/verificar-referencias.py` debe salir en 0.
- Los mensajes de commit de esta parte empiezan con `feat(0052):`, `test(0052):` o `docs(0052):` (la Tarea 10 los usa para encontrar la base de la matriz).

## Mapa de archivos

| Archivo | Tarea | Qué |
|---|---|---|
| `saskesita/supabase/migrations/0052_corregir_envio.sql` | 1 | Crear: la función, permisos, comentarios |
| `saskesita/tests/integracion/corregir-envio.test.ts` | 1 | Crear: la función contra la pila |
| `saskesita/tests/rls/funciones-servidor.test.ts` | 1 | Modificar: `PANEL_3C` (líneas 38 y 130) |
| `saskesita/src/types/supabase.ts` | 1 | Modificar: tipo de la RPC (después de la línea 2842; era la 2833 antes de D3) |
| `saskesita/src/lib/errores/codigos.ts` | 1 | Modificar: 3 mensajes (antes de la línea 239, `} as const`) |
| `saskesita/tests/unit/errores-codigos.test.ts` | 1 | Modificar: `DEL_CONTRATO` (después de la línea 95) |
| `saskesita/supabase/reversa/reversa-0052.sql` | 2 | Crear |
| `saskesita/tests/integracion/reversa-0052.test.ts` | 2 | Crear |
| `docs/runbooks/antes-de-encender.md` | 3 | Modificar: `## §0052` antes de `## Etapa B · lo que falta para encender` |
| `saskesita/tests/integracion/runbook-0052.test.ts` | 3 | Crear |
| `saskesita/src/lib/validacion.ts` | 4 | Modificar: exportar `esCpAcapulco` |
| `saskesita/src/app/checkout/_componentes/formulario-checkout.tsx` | 4 | Modificar: usar `esCpAcapulco` de `validacion.ts` (líneas 84–87) |
| `saskesita/src/lib/panel/correccion-envio.ts` | 4 | Crear: módulo puro |
| `saskesita/tests/unit/correccion-envio.test.ts` | 4 | Crear |
| `saskesita/src/lib/avisos/plantillas/componer.ts` | 5 | Modificar: `Render.entrega_corregida` y `EntregaCorregida` |
| `saskesita/src/lib/avisos/plantillas/seguridad.ts` | 5 | Modificar: plantilla `envio_corregido` |
| `saskesita/src/lib/avisos/plantillas/index.ts` | 5 | Modificar: `TIPOS_AVISO` (línea 16) |
| `saskesita/tests/unit/plantillas-avisos.test.ts` | 5 | Modificar: `MAPA`, el bucle y 2 pruebas |
| `saskesita/src/lib/avisos/entrega-corregida.ts` | 6 | Crear |
| `saskesita/src/lib/avisos/procesar.ts` | 6 | Modificar: `SIN_ENLACE` (línea 26), cadena de la línea 82 |
| `saskesita/tests/contract/avisos-procesar.test.ts` | 6 | Modificar: 2 pruebas |
| `saskesita/src/lib/datos/acciones-enlaces-panel.ts` | 7 | Modificar: `corregirEnvioAction` |
| `saskesita/tests/contract/acciones-detalle.test.ts` | 7 | Modificar: describe nuevo y la lista de `exigirMismoOrigen` |
| `saskesita/src/lib/datos/pedido-detalle-admin.ts` | 8 | Modificar: `resumenBitacora` (línea 512) |
| `saskesita/tests/unit/pedido-detalle.test.ts` | 8 | Modificar: una línea en la prueba de la línea 51 |
| `saskesita/src/app/panel/pedidos/[id]/_componentes/corregir-envio.tsx` | 9 | Crear |
| `saskesita/src/app/panel/pedidos/[id]/page.tsx` | 9 | Modificar: imports y la sección de las líneas 381–409 |
| `saskesita/tests/helpers/corregir-envio.ts` | 9 | Crear: abrir y llenar el formulario |
| `saskesita/tests/corregir-envio.dinero.spec.ts` | 9 | Crear |
| `saskesita/tests/corregir-envio.encendido.spec.ts` | 9 | Crear |
| matriz R15 (fuera de git) | 10 | FX-05/0 y pasos nuevos |
| `.superpowers/scripts/lib-cadena.sh`, `aplicar-0051.sh`, `aplicar-0052.sh`, `cadena/lecturas.mjs`, `cadena/fijar.mjs`, `pruebas/probar-aplicar-0052.sh`, `prod/0052/` (fuera de git) | 11 | Producción de la 0052 y su ensayo |
| `scripts/respaldar-comprobantes.mjs` (raíz del worktree) | 12 | Modificar: `BUCKETS` por entorno |
| `saskesita/tests/integracion/respaldo-buckets.test.ts` | 12 | Modificar: prueba de los 4 depósitos |
| `.superpowers/scripts/lib-prod.sh`, `cadena/fijar.mjs`, `mejoras-panel.sh`, `pruebas/probar-mejoras-panel.sh`, `prod/mejoras-panel/` (fuera de git) | 12 | La cadena de producción y su ensayo |

## Interfaces que comparte todo el plan

- SQL: `public.corregir_envio_pedido(p_pedido_id uuid, p_datos jsonb, p_motivo text) returns jsonb`, SECURITY DEFINER, `search_path = ''`. Ejecuta solo `authenticated` (revisa el rol adentro). Devuelve `{ok: true, auditoria_id: <bigint>}`, `{ok: true, sin_cambio: true}` o `{ok: false, error: <código>}`; lanza `ROL_INSUFICIENTE` y `PEDIDO_INEXISTENTE`.
- `p_datos` (jsonb): `{nombre_destinatario, calle, ciudad, estado, cp, telefono, punto_entrega}` (texto). Las demás claves de `p_datos` se ignoran.
- Códigos `{ok:false}` en este orden de revisión: `ENTREGA_YA_NO_EDITABLE` → `DIRECCION_REQUERIDA` → `TELEFONO_INVALIDO` → `CONTRA_ENTREGA_FUERA_ZONA` → `PUNTO_INVALIDO` → `MOTIVO_CORRECCION_INVALIDO`.
- Bitácora: `auditoria_pedidos` con `tabla='pedidos'`, `accion='CORREGIR_ENVIO'`, `datos_antes = {direccion_envio, telefono}`, `datos_despues = {direccion_envio, telefono, motivo}`.
- Aviso: `tipo='envio_corregido'`, `para='clienta'`, `datos={auditoria_id}`, `clave_idem='seg:<pedido>:envio_corregido:<auditoria_id>'`, caduca en 24 h. Uno pendiente anterior del mismo tipo se descarta con `ultimo_error='reemplazado'`.
- TS (puro, `src/lib/panel/correccion-envio.ts`): `type DatosEntrega = { nombre_destinatario: string; calle: string; ciudad: string; estado: string; cp: string; telefono: string; punto_entrega: string }`; `type CodigoEntrega`; `ESTADOS_ENTREGA_EDITABLE`; `FUERA_DE_ZONA_PANEL`; `INCOMPLETA_PANEL`; `entregaEditable(p: { estado: EstadoPedido; existencia_enviada_en: string | null }): boolean`; `revisarEntrega(datos: DatosEntrega, motivo: string, contraEntrega: boolean | null): EntregaRevisada`; `mensajeEntregaPanel(codigo: string): string`.
- TS (`src/lib/validacion.ts`): `esCpAcapulco(cp: string): boolean`.
- Server Action: `corregirEnvioAction(pedidoId: string, datos: DatosEntrega, motivo: string): Promise<ResultadoPanel>`.
- Avisos: `interface EntregaCorregida { nombre_destinatario: string; calle: string; ciudad: string; estado: string | null; cp: string; punto_entrega: string | null; telefono_final: string | null }`; `Render.entrega_corregida?: EntregaCorregida`; `conEntregaCorregida(sb: SupabaseClient, render: Render): Promise<Render>`; plantilla `envio_corregido: Plantilla`.
- Componente: `CorregirEnvio({ pedidoId, direccion, telefono, metodoPago }: { pedidoId: string; direccion: DireccionSnapshot | null; telefono: string | null; metodoPago: MetodoPago | null })`.

---

### Task 1: Migración 0052 · `corregir_envio_pedido` con sus pruebas, su tipo y sus códigos

**Files:**
- Create: `saskesita/supabase/migrations/0052_corregir_envio.sql`
- Create: `saskesita/tests/integracion/corregir-envio.test.ts`
- Modify: `saskesita/tests/rls/funciones-servidor.test.ts:38` y `:130`
- Modify: `saskesita/src/types/supabase.ts` (después de la línea 2842, el cierre de `corregir_correo_pedido`; D3 le sumó 9 líneas antes)
- Modify: `saskesita/src/lib/errores/codigos.ts` (antes de `} as const satisfies Record<string, string>;`, hoy línea 240)
- Modify: `saskesita/tests/unit/errores-codigos.test.ts` (después de `"SALDO_PREVENTA_PENDIENTE",`, hoy línea 95)

**Interfaces:**
- Consumes: `public.es_personal(public.rol_admin[])` (0036), `public._encolar_aviso(uuid, text, text, jsonb, text, timestamptz, timestamptz)` (0036:1121, `on conflict (clave_idem) do nothing`), `public.auditoria_pedidos` (0017), `public.avisos` (0036:247), guarda de cadena `public.buscar_pedidos_panel(text,integer)` (0051, Parte 1).
- Produces: `public.corregir_envio_pedido(uuid, jsonb, text) returns jsonb` (ver «Interfaces que comparte todo el plan»); códigos nuevos `ENTREGA_YA_NO_EDITABLE`, `TELEFONO_INVALIDO`, `MOTIVO_CORRECCION_INVALIDO` (reusa `ROL_INSUFICIENTE`, `PEDIDO_INEXISTENTE`, `DIRECCION_REQUERIDA`, `CONTRA_ENTREGA_FUERA_ZONA`, `PUNTO_INVALIDO`).

- [ ] **Paso 1: confirmar la pila y que la Parte 1 ya está**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
git branch --show-current          # Esperado: feat/panel-y-respaldo
npx supabase status | grep -E "API URL|DB URL|Mailpit|Inbucket"   # Esperado: 54331, 54332 y 54334
ls supabase/migrations/0051_*.sql   # Esperado: el archivo de la Parte 1
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select to_regprocedure('public.buscar_pedidos_panel(text,integer)') is not null"
# Esperado: t
```

Si falta la 0051 o la firma no es `buscar_pedidos_panel(text,integer)`, detente y avisa (la guarda de cadena de este plan usa esa firma).

- [ ] **Paso 2: escribir la prueba de integración (falla: la función no existe)**

Crear `saskesita/tests/integracion/corregir-envio.test.ts`:

```ts
/**
 * Parte 2 (0052) · corregir_envio_pedido: la administradora corrige los datos de
 * entrega (quién recibe, calle, ciudad, estado, CP, teléfono y, en contra entrega,
 * el punto) de un pedido que todavía no sale. Deja el antes y el después en la
 * bitácora (CORREGIR_ENVIO), borra el render de los avisos pendientes, descarta el
 * envio_corregido que siguiera pendiente y encola uno nuevo. No toca el dinero.
 * Se SALTA sin Supabase local.
 */
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";
import { consultaPg, pedidoConToken, tiposDeAviso } from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();

const NUEVOS = {
  nombre_destinatario: "Ana Corregida",
  calle: "Av. Nueva 22",
  ciudad: "Chilpancingo",
  estado: "Guerrero",
  cp: "39000",
  telefono: "+52 1 744 555 1234",
  punto_entrega: "",
};
const ACAPULCO = { ...NUEVOS, ciudad: "Acapulco", cp: "39350", punto_entrega: "Galerías Diana" };
const MOTIVO = "La clienta escribió mal su dirección";

/** Prepara el caso sin disparar triggers (estado, lo de existencia enviado o el pedido eliminado). */
async function forzar(
  pedidoId: string,
  cambios: { estado?: string; existenciaEnviada?: boolean; eliminado?: boolean },
): Promise<void> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    if (cambios.estado)
      await c.query("update public.pedidos set estado = $2::public.estado_pedido where id = $1", [
        pedidoId,
        cambios.estado,
      ]);
    if (cambios.existenciaEnviada)
      await c.query("update public.pedidos set existencia_enviada_en = now() where id = $1", [pedidoId]);
    if (cambios.eliminado) await c.query("update public.pedidos set eliminado_en = now() where id = $1", [pedidoId]);
    await c.query("commit");
  } finally {
    await c.end();
  }
}

const correcciones = async (pedidoId: string) =>
  (
    await consultaPg<{ n: number }>(
      "select count(*)::int as n from public.auditoria_pedidos where registro_id = $1 and accion = 'CORREGIR_ENVIO'",
      [pedidoId],
    )
  )[0].n;

describe.skipIf(!HAY_DB)("0052 · corregir los datos de entrega de un pedido", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  let clienta: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
    clienta = await crearUsuario();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const corregir = (quien: UsuarioPrueba, pedidoId: string, datos: unknown, motivo = MOTIVO) =>
    quien.sb.rpc("corregir_envio_pedido", { p_pedido_id: pedidoId, p_datos: datos, p_motivo: motivo });

  it("solo la administradora: la auxiliar, almacén y una clienta reciben ROL_INSUFICIENTE", async () => {
    const p = await pedidoConToken();
    for (const quien of [aux, almacen, clienta]) {
      const r = await corregir(quien, p.id, NUEVOS);
      expect(r.error?.message ?? "").toContain("ROL_INSUFICIENTE");
    }
    expect(await correcciones(p.id)).toBe(0);
    const r2 = await corregir(jefa, "00000000-0000-0000-0000-000000000000", NUEVOS);
    expect(r2.error?.message ?? "").toContain("PEDIDO_INEXISTENTE");
  }, 60_000);

  it("corrige la dirección y el teléfono en los dos lugares; lo demás del snapshot y el dinero no cambian", async () => {
    const p = await pedidoConToken();
    await consultaPg(
      `update public.pedidos set direccion_envio = direccion_envio || '{"colonia": "Centro"}'::jsonb where id = $1`,
      [p.id],
    );
    const [antes] = await consultaPg<{ direccion_envio: Record<string, unknown>; envio_costo: string; total: string }>(
      "select direccion_envio, envio_costo::text as envio_costo, total::text as total from public.pedidos where id = $1",
      [p.id],
    );
    const r = await corregir(jefa, p.id, NUEVOS);
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true });
    expect(typeof (r.data as { auditoria_id: unknown }).auditoria_id).toBe("number");

    const [despues] = await consultaPg<{
      direccion_envio: Record<string, unknown>;
      telefono: string | null;
      envio_costo: string;
      total: string;
    }>(
      "select direccion_envio, telefono, envio_costo::text as envio_costo, total::text as total from public.pedidos where id = $1",
      [p.id],
    );
    expect(despues.telefono).toBe("7445551234");
    expect(despues.direccion_envio).toEqual({
      ...antes.direccion_envio,
      nombre_destinatario: "Ana Corregida",
      calle: "Av. Nueva 22",
      ciudad: "Chilpancingo",
      estado: "Guerrero",
      cp: "39000",
      telefono: "7445551234",
      colonia: "Centro",
    });
    expect([despues.envio_costo, despues.total]).toEqual([antes.envio_costo, antes.total]);
  }, 60_000);

  it("deja el antes y el después en la bitácora, borra el render de lo pendiente y encola envio_corregido", async () => {
    const p = await pedidoConToken();
    const [{ id: pendiente }] = await consultaPg<{ id: number }>(
      `insert into public.avisos (pedido_id, tipo, para, datos, clave_idem, caduca_en, render)
       values ($1, 'enviado', 'clienta', '{}'::jsonb, $2, now() + interval '1 day', '{"v": 1}'::jsonb)
       returning id`,
      [p.id, `${MARCA}-0052-${p.id}`],
    );
    const [antes] = await consultaPg<{ direccion_envio: unknown; telefono: string | null }>(
      "select direccion_envio, telefono from public.pedidos where id = $1",
      [p.id],
    );
    const r = await corregir(jefa, p.id, NUEVOS);
    expect(r.error, r.error?.message).toBeNull();
    const auditoriaId = (r.data as { auditoria_id: number }).auditoria_id;

    const { data: au } = await DB.from("auditoria_pedidos")
      .select("tabla, registro_id, accion, datos_antes, datos_despues")
      .eq("id", auditoriaId)
      .single();
    expect(au).toMatchObject({
      tabla: "pedidos",
      registro_id: p.id,
      accion: "CORREGIR_ENVIO",
      datos_antes: { direccion_envio: antes.direccion_envio, telefono: antes.telefono },
      datos_despues: {
        telefono: "7445551234",
        motivo: MOTIVO,
        direccion_envio: { nombre_destinatario: "Ana Corregida", cp: "39000", telefono: "7445551234" },
      },
    });
    const [{ render }] = await consultaPg<{ render: unknown }>("select render from public.avisos where id = $1", [
      pendiente,
    ]);
    expect(render).toBeNull();
    const { data: av } = await DB.from("avisos")
      .select("para, datos, clave_idem")
      .eq("pedido_id", p.id)
      .eq("tipo", "envio_corregido")
      .single();
    expect(av).toMatchObject({
      para: "clienta",
      datos: { auditoria_id: auditoriaId },
      clave_idem: `seg:${p.id}:envio_corregido:${auditoriaId}`,
    });
  }, 60_000);

  it("una corrección nueva descarta el envio_corregido que seguía pendiente", async () => {
    const p = await pedidoConToken();
    const r1 = await corregir(jefa, p.id, NUEVOS);
    const a1 = (r1.data as { auditoria_id: number }).auditoria_id;
    // Como con la tienda encendida: el primer aviso sigue pendiente.
    await consultaPg(
      "update public.avisos set descartado_en = null, ultimo_error = null where pedido_id = $1 and tipo = 'envio_corregido'",
      [p.id],
    );
    const r2 = await corregir(jefa, p.id, { ...NUEVOS, calle: "Calle Otra 5" });
    const a2 = (r2.data as { auditoria_id: number }).auditoria_id;
    const filas = await consultaPg<{ auditoria: number; descartado: boolean; ultimo_error: string | null }>(
      `select (datos->>'auditoria_id')::int as auditoria, descartado_en is not null as descartado, ultimo_error
         from public.avisos where pedido_id = $1 and tipo = 'envio_corregido' order by id`,
      [p.id],
    );
    expect(filas).toHaveLength(2);
    expect(filas[0]).toEqual({ auditoria: a1, descartado: true, ultimo_error: "reemplazado" });
    expect(filas[1].auditoria).toBe(a2);
  }, 60_000);

  it("se corrige en pendiente_pago, por_validar, pagado, preventa_anticipo y en_preparacion; ya no en enviado, en_reparto, entregado ni cancelado", async () => {
    const p = await pedidoConToken();
    let n = 0;
    for (const estado of ["pendiente_pago", "por_validar", "pagado", "preventa_anticipo", "en_preparacion"]) {
      await forzar(p.id, { estado });
      const r = await corregir(jefa, p.id, { ...NUEVOS, nombre_destinatario: `Ana ${++n}` });
      expect(r.error, `${estado}: ${r.error?.message}`).toBeNull();
      expect(r.data, estado).toMatchObject({ ok: true });
      expect(r.data, estado).not.toHaveProperty("sin_cambio");
    }
    for (const estado of ["enviado", "en_reparto", "entregado", "cancelado"]) {
      await forzar(p.id, { estado });
      const r = await corregir(jefa, p.id, { ...NUEVOS, nombre_destinatario: `Ana ${++n}` });
      expect(r.data, estado).toEqual({ ok: false, error: "ENTREGA_YA_NO_EDITABLE" });
    }
    expect(await correcciones(p.id)).toBe(5);
  }, 120_000);

  it("un mixto con lo de existencia ya enviado ya no se corrige; un pedido eliminado no existe", async () => {
    const m = await pedidoConToken({ tipo: "mixto" });
    await forzar(m.id, { estado: "preventa_anticipo", existenciaEnviada: true });
    expect((await corregir(jefa, m.id, NUEVOS)).data).toEqual({ ok: false, error: "ENTREGA_YA_NO_EDITABLE" });
    const e = await pedidoConToken();
    await forzar(e.id, { eliminado: true });
    expect((await corregir(jefa, e.id, NUEVOS)).error?.message ?? "").toContain("PEDIDO_INEXISTENTE");
  }, 90_000);

  it("rechaza la dirección incompleta, el teléfono que no es de México y el motivo corto o largo", async () => {
    const p = await pedidoConToken();
    const casos: [unknown, string, string][] = [
      [{ ...NUEVOS, calle: "   " }, MOTIVO, "DIRECCION_REQUERIDA"],
      [{ ...NUEVOS, ciudad: "" }, MOTIVO, "DIRECCION_REQUERIDA"],
      [{ ...NUEVOS, cp: "" }, MOTIVO, "DIRECCION_REQUERIDA"],
      [{ ...NUEVOS, nombre_destinatario: " " }, MOTIVO, "DIRECCION_REQUERIDA"],
      [[], MOTIVO, "DIRECCION_REQUERIDA"],
      [{ ...NUEVOS, telefono: "12345" }, MOTIVO, "TELEFONO_INVALIDO"],
      [{ ...NUEVOS, telefono: "1744555123" }, MOTIVO, "TELEFONO_INVALIDO"],
      [{ ...NUEVOS, telefono: "sin teléfono" }, MOTIVO, "TELEFONO_INVALIDO"],
      [NUEVOS, "abc", "MOTIVO_CORRECCION_INVALIDO"],
      [NUEVOS, "x".repeat(501), "MOTIVO_CORRECCION_INVALIDO"],
    ];
    for (const [datos, motivo, codigo] of casos) {
      const r = await corregir(jefa, p.id, datos, motivo);
      expect(r.error, r.error?.message).toBeNull();
      expect(r.data, `${JSON.stringify(datos).slice(0, 60)} · ${motivo.slice(0, 10)}`).toEqual({
        ok: false,
        error: codigo,
      });
    }
    expect(await correcciones(p.id)).toBe(0);
  }, 90_000);

  it("en transferencia el teléfono vacío lo quita de los dos lugares", async () => {
    const p = await pedidoConToken();
    expect((await corregir(jefa, p.id, NUEVOS)).data).toMatchObject({ ok: true });
    expect((await corregir(jefa, p.id, { ...NUEVOS, telefono: "" })).data).toMatchObject({ ok: true });
    const [d] = await consultaPg<{ telefono: string | null; dir_tel: string | null }>(
      "select telefono, direccion_envio->>'telefono' as dir_tel from public.pedidos where id = $1",
      [p.id],
    );
    expect(d).toEqual({ telefono: null, dir_tel: null });
  }, 60_000);

  it("contra entrega: solo en Acapulco, con uno de los 4 puntos y con teléfono", async () => {
    const p = await pedidoConToken({ metodo: "contra_entrega" });
    expect((await corregir(jefa, p.id, { ...ACAPULCO, cp: "39000" })).data).toEqual({
      ok: false,
      error: "CONTRA_ENTREGA_FUERA_ZONA",
    });
    expect((await corregir(jefa, p.id, { ...ACAPULCO, punto_entrega: "Mi casa" })).data).toEqual({
      ok: false,
      error: "PUNTO_INVALIDO",
    });
    expect((await corregir(jefa, p.id, { ...ACAPULCO, punto_entrega: "" })).data).toEqual({
      ok: false,
      error: "PUNTO_INVALIDO",
    });
    expect((await corregir(jefa, p.id, { ...ACAPULCO, telefono: "" })).data).toEqual({
      ok: false,
      error: "TELEFONO_INVALIDO",
    });
    expect((await corregir(jefa, p.id, ACAPULCO)).data).toMatchObject({ ok: true });
    const [d] = await consultaPg<{ punto: string; cp: string; telefono: string }>(
      `select direccion_envio->>'punto_entrega' as punto, direccion_envio->>'cp' as cp, telefono
         from public.pedidos where id = $1`,
      [p.id],
    );
    expect(d).toEqual({ punto: "Galerías Diana", cp: "39350", telefono: "7445551234" });
  }, 60_000);

  it("con los mismos datos no cambia nada: sin_cambio, sin bitácora ni aviso nuevo", async () => {
    const p = await pedidoConToken();
    expect((await corregir(jefa, p.id, NUEVOS)).data).toMatchObject({ ok: true });
    const r = await corregir(jefa, p.id, { ...NUEVOS, telefono: "744-555-1234", calle: "  Av. Nueva 22 " });
    expect(r.data).toEqual({ ok: true, sin_cambio: true });
    expect(await correcciones(p.id)).toBe(1);
    expect((await tiposDeAviso(p.id)).filter((t) => t === "envio_corregido")).toHaveLength(1);
  }, 60_000);

  /** Los datos de entrega de hoy, como los pinta el formulario (el teléfono aparte). */
  const mismosDatos = async (pedidoId: string, telefono: string) => {
    const [{ d }] = await consultaPg<{ d: Record<string, string> }>(
      "select direccion_envio as d from public.pedidos where id = $1",
      [pedidoId],
    );
    return {
      nombre_destinatario: d.nombre_destinatario,
      calle: d.calle,
      ciudad: d.ciudad,
      estado: d.estado,
      cp: d.cp,
      telefono,
      punto_entrega: "",
    };
  };

  it("sin teléfono, con la dirección como la deja el checkout («telefono»: null): los mismos datos son sin_cambio", async () => {
    const p = await pedidoConToken();
    await consultaPg(
      `update public.pedidos set direccion_envio = direccion_envio || '{"telefono": null}'::jsonb, telefono = null
        where id = $1`,
      [p.id],
    );
    const [antes] = await consultaPg<{ d: unknown }>("select direccion_envio as d from public.pedidos where id = $1", [
      p.id,
    ]);
    const r = await corregir(jefa, p.id, await mismosDatos(p.id, ""));
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toEqual({ ok: true, sin_cambio: true });
    expect(await correcciones(p.id)).toBe(0);
    expect(await tiposDeAviso(p.id)).not.toContain("envio_corregido");
    const [despues] = await consultaPg<{ d: unknown }>(
      "select direccion_envio as d from public.pedidos where id = $1",
      [p.id],
    );
    expect(despues.d).toEqual(antes.d);
  }, 60_000);

  it("una dirección sin la clave del teléfono y el teléfono en el pedido: el mismo es sin_cambio; quitarlo sí cambia", async () => {
    const p = await pedidoConToken();
    await consultaPg(
      "update public.pedidos set direccion_envio = direccion_envio - 'telefono', telefono = '7445551234' where id = $1",
      [p.id],
    );
    const mismos = await mismosDatos(p.id, "744 555 1234");
    expect((await corregir(jefa, p.id, mismos)).data).toEqual({ ok: true, sin_cambio: true });
    expect(await correcciones(p.id)).toBe(0);
    expect(await tiposDeAviso(p.id)).not.toContain("envio_corregido");
    expect((await corregir(jefa, p.id, { ...mismos, telefono: "" })).data).toMatchObject({ ok: true });
    expect(await correcciones(p.id)).toBe(1);
    const [d] = await consultaPg<{ telefono: string | null }>("select telefono from public.pedidos where id = $1", [
      p.id,
    ]);
    expect(d.telefono).toBeNull();
  }, 60_000);

  it("con un teléfono en la dirección y otro en el pedido, guardar el del pedido sí cambia: los empareja", async () => {
    const p = await pedidoConToken();
    await consultaPg(
      `update public.pedidos set direccion_envio = direccion_envio || '{"telefono": "7445550000"}'::jsonb,
              telefono = '7445551234' where id = $1`,
      [p.id],
    );
    const r = await corregir(jefa, p.id, await mismosDatos(p.id, "7445551234"));
    expect(r.data).toMatchObject({ ok: true });
    expect(r.data).not.toHaveProperty("sin_cambio");
    const [d] = await consultaPg<{ telefono: string | null; dir_tel: string | null }>(
      "select telefono, direccion_envio->>'telefono' as dir_tel from public.pedidos where id = $1",
      [p.id],
    );
    expect(d).toEqual({ telefono: "7445551234", dir_tel: "7445551234" });
  }, 60_000);
});
```

- [ ] **Paso 3: actualizar la prueba de permisos (falla: la función no existe)**

En `saskesita/tests/rls/funciones-servidor.test.ts`, línea 38:

```ts
const PANEL_3C = ["reenviar_enlace_pedido", "corregir_correo_pedido", "corregir_envio_pedido"];
```

y en la prueba «las de panel de 3c» (línea 130):

```ts
    expect(rows).toHaveLength(3);
```

- [ ] **Paso 4: correr y ver que fallan**

```bash
npx vitest run --project integracion tests/integracion/corregir-envio.test.ts
npx vitest run --project rls tests/rls/funciones-servidor.test.ts
```

Esperado: las 10 pruebas de `corregir-envio.test.ts` fallan con `Could not find the function public.corregir_envio_pedido` (o `PGRST202`) en `r.error`; en `funciones-servidor.test.ts`, «las de panel de 3c» falla con `expected [ …2 elementos… ] to have a length of 3`.

- [ ] **Paso 5: escribir la migración**

Crear `saskesita/supabase/migrations/0052_corregir_envio.sql`:

```sql
-- ============================================================================
-- Saskesita · 0052 · Corregir los datos de entrega de un pedido
-- (diseño 2026-12-23 «buscador, corrección y respaldo», Parte 2)
-- ----------------------------------------------------------------------------
-- Qué cambia y por qué:
-- - corregir_envio_pedido(p_pedido_id, p_datos, p_motivo), nueva: la
--   administradora corrige quién recibe, la calle, la ciudad, el estado, el
--   código postal, el teléfono y, en contra entrega, el punto de entrega de un
--   pedido que todavía no sale (inventario FX-05/0: antes había que editarlo
--   en Supabase). Solo esas claves de direccion_envio; las demás se quedan.
--   El teléfono cambia en pedidos.telefono y en direccion_envio. No cambia el
--   dinero (envio_costo, total), «Mis direcciones» ni los topes.
-- - Deja el antes y el después, con el motivo, en auditoria_pedidos
--   (CORREGIR_ENVIO); borra el render de los avisos pendientes del pedido (se
--   vuelven a armar con lo nuevo); descarta el envio_corregido que siguiera
--   pendiente y encola uno nuevo con el auditoria_id. El render no lleva la
--   dirección (regla de avisos, 0036): el trabajador la lee de la bitácora al
--   enviar (src/lib/avisos/entrega-corregida.ts).
-- - El comentario de pedidos.direccion_envio ya no dice «inmutable».
-- No redefine ninguna función: usa es_personal y _encolar_aviso (0036).
-- version_esquema() sigue en 36. Re-ejecutable.
-- Reversa: saskesita/supabase/reversa/reversa-0052.sql
-- Guía: docs/runbooks/antes-de-encender.md §0052
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if to_regprocedure('public.es_personal(public.rol_admin[])') is null
     or to_regprocedure('public._encolar_aviso(uuid,text,text,jsonb,text,timestamptz,timestamptz)') is null
     or to_regclass('public.auditoria_pedidos') is null
     or to_regclass('public.avisos') is null
     or not exists (select 1 from pg_attribute
                     where attrelid = 'public.pedidos'::regclass and attname = 'existencia_enviada_en'
                       and not attisdropped) then
    raise exception 'GUARDA_0052: falta es_personal, _encolar_aviso, avisos, auditoria_pedidos o pedidos.existencia_enviada_en (0017 y 0036)';
  end if;
  if to_regprocedure('public.buscar_pedidos_panel(text,integer)') is null then
    raise exception 'Falta la 0051 (buscar_pedidos_panel): aplícala antes';
  end if;
end $$;

-- 0052: nueva.
create or replace function public.corregir_envio_pedido(p_pedido_id uuid, p_datos jsonb, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_datos jsonb := coalesce(p_datos, '{}'::jsonb);
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_pe record;
  v_nombre text;
  v_calle text;
  v_ciudad text;
  v_estado text;
  v_cp text;
  v_tel_crudo text;
  v_telefono text;
  v_punto text;
  v_contra boolean;
  v_antes jsonb;
  v_dir jsonb;
  v_audit bigint;
begin
  if not public.es_personal('{administradora}'::public.rol_admin[]) then
    raise exception 'ROL_INSUFICIENTE';
  end if;

  select pe.id, pe.estado::text as estado, pe.metodo_pago::text as metodo_pago,
         pe.existencia_enviada_en, pe.direccion_envio, pe.telefono
    into v_pe
    from public.pedidos pe
   where pe.id = p_pedido_id and pe.eliminado_en is null
   for update;
  if not found then
    raise exception 'PEDIDO_INEXISTENTE';
  end if;

  -- Ya salió (o lo de existencia de un mixto ya se envió) o está cerrado.
  if v_pe.estado not in ('pendiente_pago', 'por_validar', 'pagado', 'preventa_anticipo', 'en_preparacion')
     or v_pe.existencia_enviada_en is not null then
    return jsonb_build_object('ok', false, 'error', 'ENTREGA_YA_NO_EDITABLE');
  end if;

  if jsonb_typeof(v_datos) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'DIRECCION_REQUERIDA');
  end if;
  v_nombre := btrim(coalesce(v_datos ->> 'nombre_destinatario', ''));
  v_calle := btrim(coalesce(v_datos ->> 'calle', ''));
  v_ciudad := btrim(coalesce(v_datos ->> 'ciudad', ''));
  v_estado := btrim(coalesce(v_datos ->> 'estado', ''));
  v_cp := btrim(coalesce(v_datos ->> 'cp', ''));
  if v_nombre = '' or v_calle = '' or v_ciudad = '' or v_cp = '' then
    return jsonb_build_object('ok', false, 'error', 'DIRECCION_REQUERIDA');
  end if;

  v_contra := v_pe.metodo_pago = 'contra_entrega';
  -- Teléfono de México: 10 dígitos, con o sin +52 / 521 (el criterio de crear_pedido, 0046).
  -- Vacío solo si el pedido no es contra entrega (la tienda coordina esa entrega por WhatsApp).
  v_tel_crudo := btrim(coalesce(v_datos ->> 'telefono', ''));
  if v_tel_crudo = '' then
    if v_contra then
      return jsonb_build_object('ok', false, 'error', 'TELEFONO_INVALIDO');
    end if;
    v_telefono := null;
  elsif regexp_replace(v_tel_crudo, '\D', '', 'g') !~ '^(521?)?[2-9][0-9]{9}$' then
    return jsonb_build_object('ok', false, 'error', 'TELEFONO_INVALIDO');
  else
    v_telefono := right(regexp_replace(v_tel_crudo, '\D', '', 'g'), 10);
  end if;

  if v_contra then
    if v_cp !~ '^39[3-9][0-9]{2}$' then
      return jsonb_build_object('ok', false, 'error', 'CONTRA_ENTREGA_FUERA_ZONA');
    end if;
    v_punto := btrim(coalesce(v_datos ->> 'punto_entrega', ''));
    -- Los 4 de los T&C (E), como devoluciones.punto_entrega (0036) y PUNTOS_ENTREGA_ACAPULCO.
    if v_punto not in ('Walmart Las Palmas Diamante (Colosio)', 'Zócalo de Acapulco',
                       'Galerías Acapulco', 'Galerías Diana') then
      return jsonb_build_object('ok', false, 'error', 'PUNTO_INVALIDO');
    end if;
  end if;

  if char_length(v_motivo) not between 5 and 500 then
    return jsonb_build_object('ok', false, 'error', 'MOTIVO_CORRECCION_INVALIDO');
  end if;

  -- Solo estas claves; las demás del snapshot se quedan como estaban.
  v_antes := coalesce(v_pe.direccion_envio, '{}'::jsonb);
  v_dir := v_antes || jsonb_build_object('nombre_destinatario', v_nombre, 'calle', v_calle,
                                         'ciudad', v_ciudad, 'estado', v_estado, 'cp', v_cp);
  if v_contra then
    v_dir := v_dir || jsonb_build_object('punto_entrega', v_punto);
  end if;
  v_dir := v_dir - 'telefono';
  if v_telefono is not null then
    v_dir := v_dir || jsonb_build_object('telefono', v_telefono);
  end if;

  -- El teléfono va aparte: el checkout deja "telefono": null en la dirección y una vieja puede no traer
  -- la clave. El de hoy es el de la dirección o, si no tiene, el del pedido (como lo pinta el panel).
  if (v_dir - 'telefono') = (v_antes - 'telefono')
     and v_telefono is not distinct from v_pe.telefono
     and v_telefono is not distinct from coalesce(v_antes ->> 'telefono', v_pe.telefono) then
    return jsonb_build_object('ok', true, 'sin_cambio', true);
  end if;

  update public.pedidos
     set direccion_envio = v_dir, telefono = v_telefono
   where id = p_pedido_id;

  insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
  values ('pedidos', p_pedido_id, 'CORREGIR_ENVIO',
          jsonb_build_object('direccion_envio', v_pe.direccion_envio, 'telefono', v_pe.telefono),
          jsonb_build_object('direccion_envio', v_dir, 'telefono', v_telefono, 'motivo', v_motivo))
  returning id into v_audit;

  -- Lo pendiente se vuelve a armar con los datos nuevos (como corregir_correo_pedido, 0036).
  update public.avisos set render = null
   where pedido_id = p_pedido_id and enviado_en is null and descartado_en is null;
  -- Solo sale el aviso de la última corrección.
  update public.avisos set descartado_en = now(), ultimo_error = 'reemplazado'
   where pedido_id = p_pedido_id and tipo = 'envio_corregido'
     and enviado_en is null and descartado_en is null;
  perform public._encolar_aviso(
    p_pedido_id, 'envio_corregido', 'clienta', jsonb_build_object('auditoria_id', v_audit),
    'seg:' || p_pedido_id || ':envio_corregido:' || v_audit, now() + interval '24 hours');

  return jsonb_build_object('ok', true, 'auditoria_id', v_audit);
end;
$$;
revoke all on function public.corregir_envio_pedido(uuid, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.corregir_envio_pedido(uuid, jsonb, text) to authenticated;
comment on function public.corregir_envio_pedido(uuid, jsonb, text) is
  'Parte 2 (0052): la administradora corrige los datos de entrega de un pedido que todavía no sale; bitácora CORREGIR_ENVIO y aviso envio_corregido.';

comment on column public.pedidos.direccion_envio is
  'Snapshot JSON de la dirección de envío. Solo cambia con corregir_envio_pedido (0052), que deja el antes y el después en auditoria_pedidos (CORREGIR_ENVIO).';

notify pgrst, 'reload schema';
commit;
```

- [ ] **Paso 6: aplicarla dos veces en local (R6)**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0052_corregir_envio.sql
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -v ON_ERROR_STOP=1 -f supabase/migrations/0052_corregir_envio.sql
```

Esperado: las dos veces `BEGIN`, `SET`, `SET`, `DO`, `CREATE FUNCTION`, `REVOKE`, `GRANT`, `COMMENT`, `COMMENT`, `NOTIFY`, `COMMIT`, sin `ERROR`.

- [ ] **Paso 7: agregar el tipo de la RPC a mano (R4)**

En `saskesita/src/types/supabase.ts`, justo después del bloque de `corregir_correo_pedido` (hoy cierra en la línea 2842: D3 sumó `_enviados_sin_entregar` más arriba; manda el texto, no el número):

```ts
      corregir_envio_pedido: {
        Args: { p_datos: Json; p_motivo: string; p_pedido_id: string }
        Returns: Json
      }
```

- [ ] **Paso 8: correr y ver que pasan las de la función**

```bash
npx vitest run --project integracion tests/integracion/corregir-envio.test.ts
npx vitest run --project rls tests/rls/funciones-servidor.test.ts
```

Esperado: 10 de 10 y todas las de `funciones-servidor.test.ts` en verde.

- [ ] **Paso 9: ver que falta el mensaje de los códigos nuevos (R11)**

```bash
npx vitest run --project unit tests/unit/errores-codigos-sql.test.ts tests/unit/errores-codigos.test.ts
```

Esperado: `errores-codigos-sql.test.ts` falla y lista `ENTREGA_YA_NO_EDITABLE`, `MOTIVO_CORRECCION_INVALIDO` y `TELEFONO_INVALIDO` sin mensaje.

- [ ] **Paso 10: agregar los mensajes y el contrato**

En `saskesita/src/lib/errores/codigos.ts`, después de la línea de `SALDO_PREVENTA_PENDIENTE` y antes de `} as const satisfies Record<string, string>;`:

```ts
  // Parte 2 (0052): corregir los datos de entrega desde el panel (solo la administradora).
  ENTREGA_YA_NO_EDITABLE:
    "Este pedido ya salió o está cerrado: sus datos de entrega ya no se pueden cambiar.",
  TELEFONO_INVALIDO: "El teléfono debe tener 10 dígitos.",
  MOTIVO_CORRECCION_INVALIDO: "Escribe el motivo (de 5 a 500 caracteres).",
```

En `saskesita/tests/unit/errores-codigos.test.ts`, después de `"SALDO_PREVENTA_PENDIENTE",` dentro de `DEL_CONTRATO`:

```ts
  // Parte 2 (0052): corregir los datos de entrega de un pedido.
  "ENTREGA_YA_NO_EDITABLE", "TELEFONO_INVALIDO", "MOTIVO_CORRECCION_INVALIDO",
```

- [ ] **Paso 11: correr y ver que pasan**

```bash
npx vitest run --project unit tests/unit/errores-codigos-sql.test.ts tests/unit/errores-codigos.test.ts
npx tsc --noEmit
```

Esperado: todo en verde; `tsc` sin errores.

- [ ] **Paso 12: commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/supabase/migrations/0052_corregir_envio.sql saskesita/tests/integracion/corregir-envio.test.ts saskesita/tests/rls/funciones-servidor.test.ts saskesita/src/types/supabase.ts saskesita/src/lib/errores/codigos.ts saskesita/tests/unit/errores-codigos.test.ts
git commit -m "$(cat <<'EOF'
feat(0052): corregir_envio_pedido para corregir los datos de entrega de un pedido

Solo la administradora y solo mientras el pedido no sale. Deja el antes y el
después en la bitácora (CORREGIR_ENVIO), borra el render de lo pendiente y
encola envio_corregido. Con su tipo, sus mensajes de error y sus pruebas.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 2: Reversa de la 0052 con su prueba

**Files:**
- Create: `saskesita/supabase/reversa/reversa-0052.sql`
- Create: `saskesita/tests/integracion/reversa-0052.test.ts`

**Interfaces:**
- Consumes: `0052_corregir_envio.sql` (Tarea 1); el comentario literal de la 0001 (`0001_schema.sql:199`): `'Snapshot JSON de la dirección de envío (inmutable).'`; ayudantes `leerSql`, `sinTransaccion` (`tests/helpers/encendido-bd.ts`), `enTransaccion`, `errorSql` (`tests/helpers/pedido-confiable.ts`).
- Produces: `reversa-0052.sql`, re-ejecutable, sin guarda (es la última de la cadena).

- [ ] **Paso 1: escribir la prueba (falla: no existe la reversa)**

Crear `saskesita/tests/integracion/reversa-0052.test.ts`:

```ts
/**
 * Parte 2 (0052) · reversa-0052.sql deja la base como estaba antes de la 0052:
 * quita corregir_envio_pedido y regresa el comentario de pedidos.direccion_envio al
 * de la 0001 (copia literal). Lo que la 0052 dejó en los datos (direcciones ya
 * corregidas, filas CORREGIR_ENVIO, avisos envio_corregido) se queda.
 * Huella: md5 de pg_get_functiondef y permisos de la función, y el comentario.
 * Reversa → H0; otra vez → H0; 0052 → H1; otra vez → H1; reversa → H0. Corre DENTRO
 * de una transacción que se deshace y toma candados sobre `pedidos`, así que corre SOLA:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0052.test.ts
 */
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";
const A0052 = "supabase/migrations/0052_corregir_envio.sql";
const REVERSA = "supabase/reversa/reversa-0052.sql";
const COMENTARIO_0001 = "Snapshot JSON de la dirección de envío (inmutable).";

interface Huella {
  funcion: string | null;
  comentario: string | null;
}

async function huella(c: Client): Promise<Huella> {
  const { rows } = await c.query<Huella>(
    `select (select md5(pg_get_functiondef(p.oid)) || '|' || coalesce(array_to_string(p.proacl, ','), '')
               from pg_proc p where p.oid = to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)')) as funcion,
            col_description('public.pedidos'::regclass,
                            (select attnum from pg_attribute
                              where attrelid = 'public.pedidos'::regclass and attname = 'direccion_envio')::int) as comentario`,
  );
  return rows[0];
}

async function correr(c: Client, archivo: string): Promise<void> {
  const error = await errorSql(c, sinTransaccion(leerSql(archivo)));
  expect(error, `${archivo}: ${error}`).toBeNull();
}

describe("reversa-0052.sql · texto", () => {
  it("solo quita la función y devuelve el comentario de la 0001, copiado literal", () => {
    const reversa = leerSql(REVERSA);
    expect(reversa).toContain("drop function if exists public.corregir_envio_pedido(uuid, jsonb, text);");
    expect(reversa).toContain(`comment on column public.pedidos.direccion_envio is '${COMENTARIO_0001}';`);
    expect(leerSql("supabase/migrations/0001_schema.sql")).toContain(
      `comment on column pedidos.direccion_envio is '${COMENTARIO_0001}';`,
    );
    expect(reversa).toMatch(/^begin;$/m);
    expect(reversa).toMatch(/^commit;$/m);
    // La 0052 no crea ni redefine ninguna otra función.
    expect([...leerSql(A0052).matchAll(/create (or replace )?function public\.(\w+)\(/g)].map((m) => m[2])).toEqual([
      "corregir_envio_pedido",
    ]);
  });
});

describe.skipIf(!ACTIVA)("reversa-0052.sql · en la pila (transacción que se deshace)", () => {
  it("reversa → H0 dos veces; 0052 → H1 dos veces; reversa → H0", async () => {
    await enTransaccion(async (c) => {
      const h1 = await huella(c);
      expect(h1.funcion).not.toBeNull();
      expect(h1.comentario).toMatch(/^Snapshot JSON de la dirección de envío\. Solo cambia con corregir_envio_pedido \(0052\)/);

      await correr(c, REVERSA);
      const h0 = await huella(c);
      expect(h0).toEqual({ funcion: null, comentario: COMENTARIO_0001 });
      await correr(c, REVERSA);
      expect(await huella(c)).toEqual(h0);

      await correr(c, A0052);
      expect(await huella(c)).toEqual(h1);
      await correr(c, A0052);
      expect(await huella(c)).toEqual(h1);

      await correr(c, REVERSA);
      expect(await huella(c)).toEqual(h0);
    });
  }, 120_000);

  it("la 0052 no aplica sin la 0051", async () => {
    await enTransaccion(async (c) => {
      await c.query("drop function public.buscar_pedidos_panel(text, integer)");
      expect(await errorSql(c, sinTransaccion(leerSql(A0052)))).toContain("Falta la 0051");
    });
  }, 60_000);
});
```

- [ ] **Paso 2: correr y ver que falla**

```bash
PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0052.test.ts
```

Esperado: falla `solo quita la función…` y la del ciclo con `ENOENT … supabase/reversa/reversa-0052.sql`; «la 0052 no aplica sin la 0051» pasa (no usa la reversa).

- [ ] **Paso 3: escribir la reversa**

Crear `saskesita/supabase/reversa/reversa-0052.sql`:

```sql
-- ============================================================================
-- Reversa de 0052_corregir_envio.sql (diseño 2026-12-23, Parte 2).
-- Deja la base como estaba ANTES de la 0052:
-- - quita public.corregir_envio_pedido(uuid, jsonb, text);
-- - el comentario de pedidos.direccion_envio vuelve al de la 0001
--   (0001_schema.sql, copia literal).
-- Lo que la 0052 dejó en los datos se queda: las direcciones y los teléfonos ya
-- corregidos (así se entregan esos pedidos), sus filas CORREGIR_ENVIO de
-- auditoria_pedidos y los avisos envio_corregido. Con el código ya revertido,
-- un envio_corregido pendiente se descarta solo («sin_plantilla»).
-- Nada la detiene: es la última de la cadena. Orden: primero se revierte el
-- código y después esta reversa. Re-ejecutable.
-- Guía: docs/runbooks/antes-de-encender.md §0052
-- ============================================================================
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

drop function if exists public.corregir_envio_pedido(uuid, jsonb, text);

comment on column public.pedidos.direccion_envio is 'Snapshot JSON de la dirección de envío (inmutable).';

notify pgrst, 'reload schema';
commit;
```

- [ ] **Paso 4: correr la reversa dos veces y la 0052 dos veces en local (R6)**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
DB="postgresql://postgres:postgres@127.0.0.1:54332/postgres"
psql "$DB" -v ON_ERROR_STOP=1 -f supabase/reversa/reversa-0052.sql
psql "$DB" -v ON_ERROR_STOP=1 -f supabase/reversa/reversa-0052.sql
psql "$DB" -Atc "select to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)') is null"   # Esperado: t
psql "$DB" -v ON_ERROR_STOP=1 -f supabase/migrations/0052_corregir_envio.sql
psql "$DB" -v ON_ERROR_STOP=1 -f supabase/migrations/0052_corregir_envio.sql
psql "$DB" -Atc "select to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)') is not null" # Esperado: t
```

Esperado: ningún `ERROR`; la base queda con la 0052.

- [ ] **Paso 5: correr la prueba y ver que pasa**

```bash
PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0052.test.ts
npx vitest run --project integracion tests/integracion/reversa-0052.test.ts
```

Esperado: 3 de 3 con `PRUEBA_ENCENDIDO=1`; sin ella, 1 pasa y 2 se saltan.

- [ ] **Paso 6: commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/supabase/reversa/reversa-0052.sql saskesita/tests/integracion/reversa-0052.test.ts
git commit -m "$(cat <<'EOF'
feat(0052): reversa-0052.sql y su prueba de ida y vuelta

Quita corregir_envio_pedido y regresa el comentario de la 0001; los datos ya
corregidos se quedan. Re-ejecutable.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 3: Runbook §0052 (previas, verificación con huella md5, reversa) con su prueba

**Files:**
- Modify: `docs/runbooks/antes-de-encender.md` (insertar la sección justo antes de la línea `## Etapa B · lo que falta para encender`; si la Parte 1 ya puso `## §0051` ahí, la §0052 queda después de ella)
- Create: `saskesita/tests/integracion/runbook-0052.test.ts`

**Interfaces:**
- Consumes: la función de la Tarea 1 y la reversa de la Tarea 2.
- Produces: las marcas que copia `cadena/lecturas.mjs` en la Tarea 11, cada una única en la sección y con su bloque ```sql inmediato (sin otra marca en negritas entre la marca y su bloque):
  - `**a) Lo que la 0052 necesita.**` → ninguna fila
  - `**b) Todavía no se aplicó.**` → `t|f|0051|20261003004736`
  - `**c) El comentario de la dirección, como lo dejó la 0001.**` → `t`
  - `**1. La función nueva y el comentario.**` → ninguna fila
  - `**2. Permisos de la función.**` → ninguna fila
  - `**3. Huella por función.**` → ninguna fila
  - `**4. Nada se encendió.**` → `36|f`
  - `**i) Lo nuevo ya no está.**` → `t|t`

- [ ] **Paso 1: escribir la prueba (falla: no hay §0052)**

Crear `saskesita/tests/integracion/runbook-0052.test.ts`:

```ts
/**
 * Parte 2 (0052) · Las previas y la verificación del runbook §0052
 * (docs/runbooks/antes-de-encender.md) dan lo esperado en la pila con la 0052 y ven
 * lo que se sale: la función que falta, un permiso de más, otra definición u otros
 * atributos. La huella de la 3 es la del archivo de la 0052. Corre el SQL tal como
 * está escrito en el runbook; lo que cambia el esquema va en una transacción que se
 * deshace. El caso de la reversa solo corre con PRUEBA_ENCENDIDO=1, solo:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0052.test.ts
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg, enTransaccion, errorSql } from "../helpers/pedido-confiable";

const RUNBOOK = readFileSync(
  fileURLToPath(new URL("../../../docs/runbooks/antes-de-encender.md", import.meta.url)),
  "utf8",
);
const HAY_DB = credencialesPresentes();
const CON_REVERSA = HAY_DB && process.env.PRUEBA_ENCENDIDO === "1";
const A0052 = "supabase/migrations/0052_corregir_envio.sql";
const FIRMA = "public.corregir_envio_pedido(uuid,jsonb,text)";

const PREVIA_A = "**a) Lo que la 0052 necesita.**";
const PREVIA_B = "**b) Todavía no se aplicó.**";
const PREVIA_C = "**c) El comentario de la dirección, como lo dejó la 0001.**";
const OBJETOS = "**1. La función nueva y el comentario.**";
const PERMISOS = "**2. Permisos de la función.**";
const HUELLA = "**3. Huella por función.**";
const APAGADA = "**4. Nada se encendió.**";
const TRAS_REVERSA = "**i) Lo nuevo ya no está.**";

function seccion(): string {
  const desde = RUNBOOK.indexOf("## §0052");
  if (desde < 0) throw new Error("El runbook no tiene la sección §0052");
  const fin = RUNBOOK.indexOf("\n## ", desde + 1);
  return RUNBOOK.slice(desde, fin < 0 ? undefined : fin);
}

function consulta(marca: string): string {
  const s = seccion();
  const i = s.indexOf(marca);
  if (i < 0) throw new Error(`El runbook §0052 no tiene «${marca}»`);
  if (s.indexOf(marca, i + 1) >= 0) throw new Error(`§0052 tiene dos veces «${marca}»`);
  const bloque = /```sql\n([\s\S]*?)```/.exec(s.slice(i));
  if (!bloque) throw new Error(`«${marca}» no trae su consulta`);
  return bloque[1];
}

function cuerpo(): string {
  const sql = leerSql(A0052);
  const desde = sql.indexOf("$$", sql.indexOf("function public.corregir_envio_pedido(")) + 2;
  return sql.slice(desde, sql.indexOf("$$", desde));
}
const md5 = (t: string) => createHash("md5").update(t).digest("hex");

describe("Runbook §0052 · texto", () => {
  it("tiene qué hace, previas, aplicar, verificación, reversa, ensayo en local y los textos para el abogado", () => {
    const s = seccion();
    for (const t of [
      "### Qué hace",
      "### Previas (solo lectura)",
      "### Aplicar",
      "### Verificación (solo lectura)",
      "### Reversa",
      "### Ensayo en local",
      "### Textos nuevos para el abogado",
      "saskesita/supabase/reversa/reversa-0052.sql",
    ])
      expect(s, t).toContain(t);
    for (const m of [PREVIA_A, PREVIA_B, PREVIA_C, OBJETOS, PERMISOS, HUELLA, APAGADA, TRAS_REVERSA]) consulta(m);
  });

  it("la huella de la 3 es la del cuerpo de la función en el archivo de la 0052, con sus atributos", () => {
    expect(consulta(HUELLA)).toContain(
      `('${FIRMA}', '${md5(cuerpo())}', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_datos jsonb, p_motivo text')`,
    );
  });
});

describe.skipIf(!HAY_DB)("Runbook §0052 · en la pila con la 0052", () => {
  it("previas: a sin filas; b y c dicen que ya se aplicó; verificación 1 a 3 sin filas; 4 apagada", async () => {
    expect(await consultaPg(consulta(PREVIA_A))).toEqual([]);
    const [b] = await consultaPg<{ sin_corregir_envio: boolean; tienda_encendida: boolean; ultima: string }>(
      consulta(PREVIA_B),
    );
    expect(b).toMatchObject({ sin_corregir_envio: false, tienda_encendida: false });
    expect(b.ultima).toMatch(/^\d{4}$/);
    expect(await consultaPg(consulta(PREVIA_C))).toEqual([{ comentario_de_antes: false }]);
    expect(await consultaPg(consulta(OBJETOS))).toEqual([]);
    expect(await consultaPg(consulta(PERMISOS))).toEqual([]);
    expect(await consultaPg(consulta(HUELLA))).toEqual([]);
    expect(await consultaPg(consulta(APAGADA))).toEqual([{ version_esquema: 36, tienda_encendida: false }]);
  }, 60_000);

  it("la 2 ve un permiso de más; la 3, otra definición u otros atributos; la 1, la función que falta", async () => {
    await enTransaccion(async (c) => {
      await c.query("grant execute on function public.corregir_envio_pedido(uuid, jsonb, text) to anon");
      expect((await c.query(consulta(PERMISOS))).rows).toEqual([{ firma: FIRMA, problema: "anon la ejecuta" }]);
    });
    await enTransaccion(async (c) => {
      await c.query("alter function public.corregir_envio_pedido(uuid, jsonb, text) set search_path = public");
      const [fila] = (await c.query<{ firma: string; problema: string }>(consulta(HUELLA))).rows;
      expect(fila.problema).toMatch(/^otros atributos: /);
    });
    await enTransaccion(async (c) => {
      await c.query(
        `create or replace function public.corregir_envio_pedido(p_pedido_id uuid, p_datos jsonb, p_motivo text)
           returns jsonb language plpgsql security definer set search_path = ''
           as $f$ begin return '{}'::jsonb; end $f$`,
      );
      expect((await c.query(consulta(HUELLA))).rows).toEqual([{ firma: FIRMA, problema: "otra definición" }]);
    });
    await enTransaccion(async (c) => {
      await c.query("drop function public.corregir_envio_pedido(uuid, jsonb, text)");
      expect((await c.query<{ falta: string }>(consulta(OBJETOS))).rows.map((r) => r.falta)).toContain(
        `función ${FIRMA}`,
      );
    });
  }, 60_000);
});

describe.skipIf(!CON_REVERSA)("Runbook §0052 · tras la reversa (transacción que se deshace)", () => {
  it("la i da true | true y las previas b y c vuelven a lo de antes", async () => {
    await enTransaccion(async (c) => {
      const error = await errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0052.sql")));
      expect(error).toBeNull();
      expect((await c.query(consulta(TRAS_REVERSA))).rows).toEqual([
        { sin_corregir_envio: true, comentario_de_antes: true },
      ]);
      expect((await c.query(consulta(PREVIA_B))).rows[0]).toMatchObject({ sin_corregir_envio: true });
      expect((await c.query(consulta(PREVIA_C))).rows).toEqual([{ comentario_de_antes: true }]);
    });
  }, 60_000);
});
```

- [ ] **Paso 2: correr y ver que falla**

```bash
npx vitest run --project integracion tests/integracion/runbook-0052.test.ts
```

Esperado: todas fallan con `El runbook no tiene la sección §0052`.

- [ ] **Paso 3: escribir la sección del runbook**

En `docs/runbooks/antes-de-encender.md` (ruta desde la raíz del worktree), insertar justo antes de la línea `## Etapa B · lo que falta para encender` (dejando una línea `---` en blanco entre secciones como las demás). El marcador `MD5_CORREGIR_ENVIO` se reemplaza en el Paso 4 por el md5 real:

````markdown
## §0052 · Corregir los datos de entrega de un pedido

Archivos: `saskesita/supabase/migrations/0052_corregir_envio.sql` y su reversa, `saskesita/supabase/reversa/reversa-0052.sql`. Diseño: `docs/superpowers/specs/2026-12-23-buscador-correccion-respaldo-design.md`, Parte 2.

### Qué hace

- **`corregir_envio_pedido(p_pedido_id, p_datos, p_motivo)`, nueva (inventario FX-05/0).** Solo la administradora (la ejecuta `authenticated` y revisa el rol adentro). Corrige quién recibe, la calle, la ciudad, el estado, el código postal, el teléfono y, en contra entrega, el punto de entrega de un pedido que todavía no sale: `pendiente_pago`, `por_validar`, `pagado`, `preventa_anticipo` o `en_preparacion`, y sin lo de existencia enviado (un mixto). El teléfono cambia en `pedidos.telefono` y en `direccion_envio`; las demás claves de `direccion_envio` se quedan. No cambia el costo de envío, el total, «Mis direcciones» ni los topes de pedidos abiertos.
- **Revisa en la base** (y el panel antes): quién recibe, la calle, la ciudad y el CP no vacíos (`DIRECCION_REQUERIDA`); el teléfono de México de 10 dígitos, obligatorio en contra entrega (`TELEFONO_INVALIDO`); en contra entrega, CP de Acapulco (`CONTRA_ENTREGA_FUERA_ZONA`) y uno de los 4 puntos (`PUNTO_INVALIDO`); el motivo de 5 a 500 caracteres (`MOTIVO_CORRECCION_INVALIDO`); un pedido que ya salió o está cerrado (`ENTREGA_YA_NO_EDITABLE`). Con los mismos datos responde `{ok: true, sin_cambio: true}` y no toca nada (el teléfono de hoy es el de la dirección o, si no trae, el del pedido; vacío vale igual que `null` o que no estar).
- **Constancia y aviso.** Deja el antes y el después, con el motivo, en `auditoria_pedidos` (`CORREGIR_ENVIO`, «Corrigió los datos de entrega» en la bitácora del panel); borra el `render` de los avisos pendientes del pedido (se vuelven a armar con lo nuevo); descarta el `envio_corregido` que siguiera pendiente (`reemplazado`) y encola uno nuevo a la clienta con el `auditoria_id`. Con la tienda apagada nace descartado (`inactivo`), como todos. El correo lo arma el trabajador: lee la dirección de la bitácora al enviar y del teléfono solo pone los últimos 4 dígitos.
- **El comentario de `pedidos.direccion_envio`** ya no dice «inmutable».

**Funciones.** Crea 1: `corregir_envio_pedido(uuid, jsonb, text)`. Usa sin redefinir `es_personal` y `_encolar_aviso` (0036). No toca políticas ni tablas. `version_esquema()` sigue en 36.

**Los dos órdenes.**

- Con el código nuevo y el SQL viejo, «Guardar datos de entrega» falla con «No pudimos completar la acción. Inténtalo de nuevo.» (falta la función); lo demás del panel sigue igual. Por eso el SQL va primero.
- Con el SQL nuevo y el código viejo no cambia nada: nadie llama a la función.

**Datos.** No hay datos que migrar.

### Previas (solo lectura)

**a) Lo que la 0052 necesita.** Esperado: **ninguna fila**. Cada fila dice qué falta; si sale alguna, **detente**: falta una migración anterior (la 0017, la 0036 o la 0051).

```sql
select falta from (
  select f as falta from unnest(array[
    'public.es_personal(public.rol_admin[])',
    'public._encolar_aviso(uuid,text,text,jsonb,text,timestamptz,timestamptz)',
    'public.buscar_pedidos_panel(text,integer)'
  ]) as f where to_regprocedure(f) is null
  union all
  select t from unnest(array['public.auditoria_pedidos', 'public.avisos']) as t where to_regclass(t) is null
  union all
  select 'columna pedidos.' || c
    from unnest(array['direccion_envio', 'telefono', 'existencia_enviada_en', 'eliminado_en']) as c
   where not exists (select 1 from pg_attribute
                      where attrelid = 'public.pedidos'::regclass and attname = c and not attisdropped)
  union all
  select 'version_esquema() >= 36' where public.version_esquema() < 36
) x order by 1;
```

**b) Todavía no se aplicó.** Esperado: `true | false | 0051 | 20261003004736`.

```sql
select to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)') is null as sin_corregir_envio,
       coalesce((public._config('pedido_confiable')->>'activo')::boolean, false) as tienda_encendida,
       (select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}$') as ultima,
       (select max(version) from supabase_migrations.schema_migrations where version !~ '^\d{4}$') as ultima_larga;
```

Regla «max de 4 dígitos | max de las largas», como en la previa b de la §0045: si `ultima_larga` no es `20261003004736`, **detente** y avisa.

- Si sale `false | false | 0052 | 20261003004736`, la 0052 ya está aplicada: pasa a la verificación.
- Si `tienda_encendida` sale en `true`, **detente**: esta cadena se aplica con la tienda apagada.

**c) El comentario de la dirección, como lo dejó la 0001.** Esperado: `true`. Con la 0052 ya aplicada sale `false`.

```sql
select col_description('public.pedidos'::regclass,
         (select attnum from pg_attribute
           where attrelid = 'public.pedidos'::regclass and attname = 'direccion_envio')::int)
       = 'Snapshot JSON de la dirección de envío (inmutable).' as comentario_de_antes;
```

### Aplicar

Lo hace `mejoras-panel.sh` (o `aplicar-0052.sh` suelto): respaldo del día, previas y `psql --single-transaction -v ON_ERROR_STOP=1` sobre la copia fijada de la 0052. Registra la versión `0052` en `supabase_migrations.schema_migrations` y termina con la verificación. La migración es re-ejecutable. Espera hasta 5 segundos por los candados; si no los consigue, se cae sin dejar nada a medias y se vuelve a correr. `GUARDA_0052` o «Falta la 0051»: falta una migración anterior; **detente**.

### Verificación (solo lectura)

**1. La función nueva y el comentario.** Esperado: **ninguna fila**; cada fila dice qué falta.

```sql
select falta from (
  select 'función public.corregir_envio_pedido(uuid,jsonb,text)' as falta
   where to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)') is null
  union all
  select 'comentario nuevo de pedidos.direccion_envio'
   where coalesce(col_description('public.pedidos'::regclass,
           (select attnum from pg_attribute
             where attrelid = 'public.pedidos'::regclass and attname = 'direccion_envio')::int), '')
         not like 'Snapshot JSON de la dirección de envío. Solo cambia con corregir_envio_pedido (0052)%'
) x order by 1;
```

**2. Permisos de la función.** Nadie de fuera (`anon`) ni el servidor (`service_role`) la ejecuta; el panel sí (`authenticated`, con la sesión de la administradora: el rol se revisa adentro). Esperado: **ninguna fila**. Cada fila dice qué permiso sobra o falta.

```sql
with esperadas(firma, panel, servidor) as (values
  ('public.corregir_envio_pedido(uuid,jsonb,text)', true, false)
)
select e.firma, x.problema
  from esperadas e
  cross join lateral (select to_regprocedure(e.firma) as oid) p
  cross join lateral (values
    (case when p.oid is null then 'falta' end),
    (case when has_function_privilege('anon', p.oid, 'execute') then 'anon la ejecuta' end),
    (case when has_function_privilege('authenticated', p.oid, 'execute') <> e.panel
          then case when e.panel then 'authenticated ya no la ejecuta' else 'authenticated la ejecuta' end end),
    (case when has_function_privilege('service_role', p.oid, 'execute') <> e.servidor
          then case when e.servidor then 'service_role ya no la ejecuta' else 'service_role la ejecuta' end end)
  ) as x(problema)
 where x.problema is not null
 order by 1, 2;
```

**3. Huella por función.** El md5 del cuerpo, el mismo que da el archivo de la 0052, y sus atributos (como en la §0045). Esperado: **ninguna fila**.

```sql
with esperadas(firma, md5, atributos) as (values
  ('public.corregir_envio_pedido(uuid,jsonb,text)', 'MD5_CORREGIR_ENVIO', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_datos jsonb, p_motivo text')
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

**5. La tienda web responde.** Después de fusionar y del despliegue de Vercel, `/api/health` está en `ok` (lo revisa `mejoras-panel.sh`). A mano, con la sesión de la administradora: en `/panel/pedidos/<un pedido que no ha salido>` la sección «Dirección de envío» tiene el botón «Corregir»; en uno enviado, no.

### Reversa

**Orden:** primero se revierte el código, si ya se fusionó, y después la base. Si solo se revierte la base con el código nuevo publicado, pasa lo de «Los dos órdenes» de arriba («Guardar datos de entrega» falla con el mensaje genérico).

- La corre `mejoras-panel.sh reversa` (o `aplicar-0052.sh reversa`): es la primera, antes que la de la 0051.
- **Nada la detiene:** la 0052 no deja datos que las funciones de antes cuenten mal.
- Quita `corregir_envio_pedido` y regresa el comentario de `pedidos.direccion_envio` al de la 0001.
- **Los datos se quedan:** las direcciones y los teléfonos ya corregidos (así se entregan esos pedidos), sus filas `CORREGIR_ENVIO` de la bitácora y los avisos `envio_corregido`. Con el código revertido, un `envio_corregido` pendiente se descarta solo (`sin_plantilla`).
- Es re-ejecutable.

**i) Lo nuevo ya no está.** Esperado: `true | true`.

```sql
select to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)') is null as sin_corregir_envio,
       col_description('public.pedidos'::regclass,
         (select attnum from pg_attribute
           where attrelid = 'public.pedidos'::regclass and attname = 'direccion_envio')::int)
       = 'Snapshot JSON de la dirección de envío (inmutable).' as comentario_de_antes;
```

### Ensayo en local

- La 0052 dos veces con `psql -v ON_ERROR_STOP=1`, `reversa-0052.sql` dos veces y la 0052 dos veces más, sin errores; `npx supabase db reset` desde cero (0001 a 0052) deja la misma función.
- `tests/integracion/corregir-envio.test.ts`: roles (auxiliar, almacén y clienta: `ROL_INSUFICIENTE`), cada estado permitido y cada uno que no, el mixto con lo de existencia enviado, el pedido eliminado, cada validación, contra entrega (fuera de Acapulco, punto inválido, sin teléfono), el teléfono en los dos lugares y las demás claves intactas, `sin_cambio` (también con la dirección sin teléfono como la deja el checkout), la bitácora, el `render` borrado, el aviso encolado y el anterior reemplazado, y el dinero sin cambios.
- `tests/integracion/reversa-0052.test.ts`, en una transacción que se deshace: reversa → H0 dos veces, 0052 → H1 dos veces, reversa → H0; y la 0052 no aplica sin la 0051 («Falta la 0051»).
- `tests/integracion/runbook-0052.test.ts` corre aquí las previas a, b y c, la verificación 1 a 4 y la i tras la reversa tal como están escritas; la 1 ve la función que falta, la 2 un permiso de más y la 3 otra definición u otros atributos; el md5 de la 3 es el del archivo de la 0052.
- `aplicar-0052.sh` (respaldo, previas, aplicar, reversa y otra vez aplicar) y `mejoras-panel.sh` (plan, la cadena completa, una segunda corrida que no hace nada, el PR cambiado desde la revisión y la reversa) se ensayaron con `DESTINO=local` y gh y curl falsos (`.superpowers/scripts/pruebas/probar-mejoras-panel.sh`).

### Textos nuevos para el abogado

Para la clienta (correo «envio_corregido»):

- Asunto: «Actualizamos los datos de entrega de tu pedido {número}».
- Título: «Actualizamos los datos de entrega de tu pedido».
- «Cambiamos los datos de entrega del pedido {número}. Así quedaron:»
- Las filas «Quién recibe», «Calle y número», «Ciudad», «Estado», «Código postal», «Punto de entrega» (solo contra entrega) y «Teléfono: termina en {4 dígitos}».
- «Si tú no pediste este cambio, escríbenos por WhatsApp o desde Contacto.»

Para la dueña (panel; no van a la clienta): «Corregir», «Nombre de quien recibe», «Calle y número», «Ciudad», «Estado», «Código postal», «Teléfono (WhatsApp)», «Punto de entrega», «Elige un punto», «Motivo de la corrección», «La clienta recibe un correo con los datos nuevos. El costo de envío y el total no cambian.», «Guardar datos de entrega», «Volver», «La contra entrega solo es en Acapulco: para mandarlo a otra ciudad, cancela este pedido y que la clienta haga uno nuevo.», «Completa quién recibe, la calle y número, la ciudad y el código postal.», «Este pedido ya salió o está cerrado: sus datos de entrega ya no se pueden cambiar.», «El teléfono debe tener 10 dígitos.», «Escribe el motivo (de 5 a 500 caracteres).» y, en la bitácora, «Corrigió los datos de entrega».

Pregunta para el abogado: ¿basta con avisar por correo a la clienta cuando la tienda corrige sus datos de entrega a petición suya, o hace falta guardar algo más que el motivo escrito por la dueña?

---
````

- [ ] **Paso 4: poner el md5 real de la función en la huella**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
H=$(psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select md5(prosrc) from pg_proc where oid = to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)')")
N=$(node -e 'const s=require("fs").readFileSync("supabase/migrations/0052_corregir_envio.sql","utf8");const a=s.indexOf("$$",s.indexOf("function public.corregir_envio_pedido("))+2;console.log(require("crypto").createHash("md5").update(s.slice(a,s.indexOf("$$",a))).digest("hex"))')
echo "$H $N"            # Esperado: los dos iguales (32 hex)
[ "$H" = "$N" ] && sed -i '' "s/MD5_CORREGIR_ENVIO/$H/" ../docs/runbooks/antes-de-encender.md
grep -c "MD5_CORREGIR_ENVIO" ../docs/runbooks/antes-de-encender.md   # Esperado: 0
```

- [ ] **Paso 5: correr la prueba y ver que pasa**

```bash
npx vitest run --project integracion tests/integracion/runbook-0052.test.ts
PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0052.test.ts
npx vitest run --project integracion tests/integracion/runbook-0050.test.ts
```

Esperado: 4 de 4 sin `PRUEBA_ENCENDIDO` (la de la reversa saltada) y 5 de 5 con ella; `runbook-0050.test.ts` sigue en verde (su sección no cambió).

- [ ] **Paso 6: commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add docs/runbooks/antes-de-encender.md saskesita/tests/integracion/runbook-0052.test.ts
git commit -m "$(cat <<'EOF'
docs(0052): runbook §0052 con previas, verificación, huella md5 y reversa

Con su prueba: corre el SQL del runbook tal cual en la pila y comprueba que ve
un permiso de más, otra definición u otros atributos.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 4: Módulo puro de la corrección y `esCpAcapulco` compartido

**Files:**
- Modify: `saskesita/src/lib/validacion.ts` (después de `telefonoMx`, hoy línea 42)
- Modify: `saskesita/src/app/checkout/_componentes/formulario-checkout.tsx:84-87` (quitar la función privada) y su import
- Create: `saskesita/src/lib/panel/correccion-envio.ts`
- Create: `saskesita/tests/unit/correccion-envio.test.ts`

**Interfaces:**
- Consumes: `telefonoMx(crudo: unknown): string | null` (`src/lib/validacion.ts`), `esPuntoEntregaValido(punto: unknown)` (`src/lib/constantes.ts`), `mensajeDeError(codigo)` (`src/lib/errores/codigos.ts`), `EstadoPedido` (`src/types/database.ts`).
- Produces: `esCpAcapulco(cp: string): boolean`; `type DatosEntrega`; `type CodigoEntrega = "DIRECCION_REQUERIDA" | "TELEFONO_INVALIDO" | "CONTRA_ENTREGA_FUERA_ZONA" | "PUNTO_INVALIDO" | "MOTIVO_CORRECCION_INVALIDO"`; `type EntregaRevisada = { ok: true; datos: DatosEntrega; motivo: string } | { ok: false; codigo: CodigoEntrega }`; `ESTADOS_ENTREGA_EDITABLE: readonly EstadoPedido[]`; `FUERA_DE_ZONA_PANEL: string`; `INCOMPLETA_PANEL: string`; `entregaEditable(p): boolean`; `revisarEntrega(datos, motivo, contraEntrega: boolean | null): EntregaRevisada` (con `null`, lo de contra entrega lo revisa la BD); `mensajeEntregaPanel(codigo: string): string`.

- [ ] **Paso 1: escribir la prueba (falla: no existe el módulo)**

Crear `saskesita/tests/unit/correccion-envio.test.ts`:

```ts
/**
 * Parte 2 (0052) · Lo que revisa el panel antes de llamar a corregir_envio_pedido: lo
 * mismo que la BD y en el mismo orden (dirección, teléfono, zona, punto, motivo). Con
 * `contraEntrega = null` (la Server Action no conoce el método) lo de contra entrega
 * queda para la BD.
 */
import { describe, expect, it } from "vitest";
import {
  entregaEditable,
  FUERA_DE_ZONA_PANEL,
  INCOMPLETA_PANEL,
  mensajeEntregaPanel,
  revisarEntrega,
  type DatosEntrega,
} from "@/lib/panel/correccion-envio";
import { esCpAcapulco } from "@/lib/validacion";

const BASE: DatosEntrega = {
  nombre_destinatario: " Ana Corregida ",
  calle: "Av. Nueva 22",
  ciudad: "Chilpancingo",
  estado: "Guerrero",
  cp: " 39000 ",
  telefono: "+52 1 744 555 1234",
  punto_entrega: "",
};
const MOTIVO = "La clienta escribió mal su dirección";

describe("Parte 2 · revisarEntrega", () => {
  it("recorta todo y deja el teléfono en 10 dígitos", () => {
    expect(revisarEntrega(BASE, `  ${MOTIVO} `, false)).toEqual({
      ok: true,
      motivo: MOTIVO,
      datos: {
        nombre_destinatario: "Ana Corregida",
        calle: "Av. Nueva 22",
        ciudad: "Chilpancingo",
        estado: "Guerrero",
        cp: "39000",
        telefono: "7445551234",
        punto_entrega: "",
      },
    });
  });

  it("quién recibe, calle, ciudad y CP son obligatorios; el estado no", () => {
    for (const clave of ["nombre_destinatario", "calle", "ciudad", "cp"] as const)
      expect(revisarEntrega({ ...BASE, [clave]: "  " }, MOTIVO, false), clave).toEqual({
        ok: false,
        codigo: "DIRECCION_REQUERIDA",
      });
    expect(revisarEntrega({ ...BASE, estado: "" }, MOTIVO, false).ok).toBe(true);
  });

  it("teléfono: vacío vale fuera de contra entrega; mal escrito nunca", () => {
    expect(revisarEntrega({ ...BASE, telefono: "" }, MOTIVO, false)).toMatchObject({
      ok: true,
      datos: { telefono: "" },
    });
    for (const t of ["12345", "1744555123", "sin teléfono"])
      expect(revisarEntrega({ ...BASE, telefono: t }, MOTIVO, false), t).toEqual({
        ok: false,
        codigo: "TELEFONO_INVALIDO",
      });
  });

  it("contra entrega: teléfono obligatorio, CP de Acapulco y uno de los 4 puntos", () => {
    const aca = { ...BASE, ciudad: "Acapulco", cp: "39350", punto_entrega: "Galerías Diana" };
    expect(revisarEntrega(aca, MOTIVO, true).ok).toBe(true);
    expect(revisarEntrega({ ...aca, telefono: "" }, MOTIVO, true)).toEqual({ ok: false, codigo: "TELEFONO_INVALIDO" });
    expect(revisarEntrega({ ...aca, cp: "39000" }, MOTIVO, true)).toEqual({
      ok: false,
      codigo: "CONTRA_ENTREGA_FUERA_ZONA",
    });
    expect(revisarEntrega({ ...aca, punto_entrega: "Mi casa" }, MOTIVO, true)).toEqual({
      ok: false,
      codigo: "PUNTO_INVALIDO",
    });
  });

  it("sin saber el método (la Server Action), lo de contra entrega queda para la BD", () => {
    expect(revisarEntrega({ ...BASE, cp: "39000", punto_entrega: "" }, MOTIVO, null).ok).toBe(true);
  });

  it("si los datos no son un objeto (la Server Action llamada a mano) responde DIRECCION_REQUERIDA, como la BD", () => {
    for (const datos of [null, undefined, "Av. Nueva 22", 39000])
      expect(revisarEntrega(datos as unknown as DatosEntrega, MOTIVO, null), String(datos)).toEqual({
        ok: false,
        codigo: "DIRECCION_REQUERIDA",
      });
  });

  it("el motivo va de 5 a 500 caracteres", () => {
    expect(revisarEntrega(BASE, "abcd", false)).toEqual({ ok: false, codigo: "MOTIVO_CORRECCION_INVALIDO" });
    expect(revisarEntrega(BASE, "x".repeat(501), false)).toEqual({ ok: false, codigo: "MOTIVO_CORRECCION_INVALIDO" });
    expect(revisarEntrega(BASE, "x".repeat(500), false).ok).toBe(true);
  });
});

describe("Parte 2 · entregaEditable, textos del panel y esCpAcapulco", () => {
  it("solo antes de salir y sin lo de existencia enviado", () => {
    for (const estado of ["pendiente_pago", "por_validar", "pagado", "preventa_anticipo", "en_preparacion"] as const)
      expect(entregaEditable({ estado, existencia_enviada_en: null }), estado).toBe(true);
    for (const estado of ["enviado", "en_reparto", "entregado", "cancelado"] as const)
      expect(entregaEditable({ estado, existencia_enviada_en: null }), estado).toBe(false);
    expect(entregaEditable({ estado: "preventa_anticipo", existencia_enviada_en: "2026-12-20T10:00:00Z" })).toBe(false);
  });

  it("los textos propios del panel y el resto con mensajeDeError", () => {
    expect(FUERA_DE_ZONA_PANEL).toBe(
      "La contra entrega solo es en Acapulco: para mandarlo a otra ciudad, cancela este pedido y que la clienta haga uno nuevo.",
    );
    expect(mensajeEntregaPanel("CONTRA_ENTREGA_FUERA_ZONA")).toBe(FUERA_DE_ZONA_PANEL);
    expect(mensajeEntregaPanel("DIRECCION_REQUERIDA")).toBe(INCOMPLETA_PANEL);
    expect(mensajeEntregaPanel("TELEFONO_INVALIDO")).toBe("El teléfono debe tener 10 dígitos.");
    expect(mensajeEntregaPanel("ENTREGA_YA_NO_EDITABLE")).toBe(
      "Este pedido ya salió o está cerrado: sus datos de entrega ya no se pueden cambiar.",
    );
  });

  it("esCpAcapulco: 393xx a 399xx", () => {
    expect(esCpAcapulco("39300")).toBe(true);
    expect(esCpAcapulco(" 39999 ")).toBe(true);
    expect(esCpAcapulco("39000")).toBe(false);
    expect(esCpAcapulco("3930")).toBe(false);
    expect(esCpAcapulco("abcde")).toBe(false);
  });
});
```

- [ ] **Paso 2: correr y ver que falla**

```bash
npx vitest run --project unit tests/unit/correccion-envio.test.ts
```

Esperado: falla al importar: `Failed to resolve import "@/lib/panel/correccion-envio"`.

- [ ] **Paso 3: exportar `esCpAcapulco` desde `validacion.ts`**

En `saskesita/src/lib/validacion.ts`, después de la función `telefonoMx`:

```ts
/**
 * CP de Acapulco (zonas 393xx a 399xx): la contra entrega solo es ahí (T&C E). El mismo
 * criterio que `crear_pedido` (0046) y `corregir_envio_pedido` (0052): `'^39[3-9]\d{2}$'`.
 */
export function esCpAcapulco(cp: string): boolean {
  return /^39[3-9]\d{2}$/.test(cp.trim());
}
```

En `saskesita/src/app/checkout/_componentes/formulario-checkout.tsx`, borrar estas líneas (84–87):

```ts
/** CP de Acapulco (zonas 393xx–399xx). */
function esCpAcapulco(cp: string): boolean {
  return /^39[3-9]\d{2}$/.test(cp.trim());
}
```

y agregar `esCpAcapulco` al import que ya trae de `@/lib/validacion` (si ese archivo no importa nada de ahí, agregar `import { esCpAcapulco } from "@/lib/validacion";` junto a los demás imports de `@/lib/…`). Comprobar con:

```bash
grep -n "esCpAcapulco\|@/lib/validacion" src/app/checkout/_componentes/formulario-checkout.tsx
```

Esperado: una línea de import con `esCpAcapulco` y el uso de la línea `const acapulco = esCpAcapulco(cp);`; ninguna `function esCpAcapulco`.

- [ ] **Paso 4: escribir el módulo puro**

Crear `saskesita/src/lib/panel/correccion-envio.ts`:

```ts
/**
 * Parte 2 (0052) · Corregir los datos de entrega de un pedido desde el panel. Módulo PURO (sin
 * `server-only`): lo usan la Server Action y el formulario. Revisa lo mismo que
 * `corregir_envio_pedido` y en el mismo orden; la BD lo vuelve a revisar con el método de pago real.
 */
import { esPuntoEntregaValido } from "@/lib/constantes";
import { mensajeDeError } from "@/lib/errores/codigos";
import { esCpAcapulco, telefonoMx } from "@/lib/validacion";
import type { EstadoPedido } from "@/types/database";

/** Lo que escribe la dueña en el formulario (texto tal cual). `type` y no `interface`: va como `Json` a la RPC. */
export type DatosEntrega = {
  nombre_destinatario: string;
  calle: string;
  ciudad: string;
  estado: string;
  cp: string;
  telefono: string;
  punto_entrega: string;
};

export type CodigoEntrega =
  | "DIRECCION_REQUERIDA"
  | "TELEFONO_INVALIDO"
  | "CONTRA_ENTREGA_FUERA_ZONA"
  | "PUNTO_INVALIDO"
  | "MOTIVO_CORRECCION_INVALIDO";

export type EntregaRevisada = { ok: true; datos: DatosEntrega; motivo: string } | { ok: false; codigo: CodigoEntrega };

/** Los estados en que el pedido todavía no sale (los mismos de la 0052). */
export const ESTADOS_ENTREGA_EDITABLE: readonly EstadoPedido[] = [
  "pendiente_pago",
  "por_validar",
  "pagado",
  "preventa_anticipo",
  "en_preparacion",
];

/** Texto del panel para CONTRA_ENTREGA_FUERA_ZONA (el de codigos.ts es el de la clienta en el checkout). */
export const FUERA_DE_ZONA_PANEL =
  "La contra entrega solo es en Acapulco: para mandarlo a otra ciudad, cancela este pedido y que la clienta haga uno nuevo.";

/** Texto del panel para DIRECCION_REQUERIDA (el de codigos.ts le habla a la clienta: «Completa tu dirección…»). */
export const INCOMPLETA_PANEL = "Completa quién recibe, la calle y número, la ciudad y el código postal.";

export function entregaEditable(p: { estado: EstadoPedido; existencia_enviada_en: string | null }): boolean {
  return ESTADOS_ENTREGA_EDITABLE.includes(p.estado) && p.existencia_enviada_en === null;
}

const recortado = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/**
 * Normaliza y revisa. `contraEntrega`: true/false si se conoce el método (el formulario); null si no
 * (la Server Action: lo de contra entrega lo revisa la BD con el método real).
 */
export function revisarEntrega(datos: DatosEntrega, motivo: string, contraEntrega: boolean | null): EntregaRevisada {
  // Como la BD (jsonb_typeof <> 'object'): la Server Action se puede llamar a mano con cualquier cosa.
  if (!datos || typeof datos !== "object") return { ok: false, codigo: "DIRECCION_REQUERIDA" };
  const limpio: DatosEntrega = {
    nombre_destinatario: recortado(datos.nombre_destinatario),
    calle: recortado(datos.calle),
    ciudad: recortado(datos.ciudad),
    estado: recortado(datos.estado),
    cp: recortado(datos.cp),
    telefono: "",
    punto_entrega: recortado(datos.punto_entrega),
  };
  if (!limpio.nombre_destinatario || !limpio.calle || !limpio.ciudad || !limpio.cp)
    return { ok: false, codigo: "DIRECCION_REQUERIDA" };
  const crudo = recortado(datos.telefono);
  if (crudo) {
    const tel = telefonoMx(crudo);
    if (!tel) return { ok: false, codigo: "TELEFONO_INVALIDO" };
    limpio.telefono = tel;
  } else if (contraEntrega === true) {
    return { ok: false, codigo: "TELEFONO_INVALIDO" };
  }
  if (contraEntrega === true) {
    if (!esCpAcapulco(limpio.cp)) return { ok: false, codigo: "CONTRA_ENTREGA_FUERA_ZONA" };
    if (!esPuntoEntregaValido(limpio.punto_entrega)) return { ok: false, codigo: "PUNTO_INVALIDO" };
  }
  const m = recortado(motivo);
  if (m.length < 5 || m.length > 500) return { ok: false, codigo: "MOTIVO_CORRECCION_INVALIDO" };
  return { ok: true, datos: limpio, motivo: m };
}

/** El texto que ve la dueña para un código de la corrección. */
export function mensajeEntregaPanel(codigo: string): string {
  if (codigo === "CONTRA_ENTREGA_FUERA_ZONA") return FUERA_DE_ZONA_PANEL;
  if (codigo === "DIRECCION_REQUERIDA") return INCOMPLETA_PANEL;
  return mensajeDeError(codigo);
}
```

- [ ] **Paso 5: correr y ver que pasa**

```bash
npx vitest run --project unit tests/unit/correccion-envio.test.ts tests/unit/validacion-telefono.test.ts
npx tsc --noEmit
npm run lint -- src/lib/panel/correccion-envio.ts src/lib/validacion.ts src/app/checkout/_componentes/formulario-checkout.tsx
```

Esperado: todo en verde; `tsc` y `eslint` sin errores.

- [ ] **Paso 6: commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/src/lib/validacion.ts saskesita/src/app/checkout/_componentes/formulario-checkout.tsx saskesita/src/lib/panel/correccion-envio.ts saskesita/tests/unit/correccion-envio.test.ts
git commit -m "$(cat <<'EOF'
feat(0052): revisión de los datos de entrega en el panel y esCpAcapulco compartido

Módulo puro con lo mismo que revisa corregir_envio_pedido, en el mismo orden, y
los textos propios del panel. El checkout usa ahora esCpAcapulco de validacion.ts.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 5: Plantilla del correo `envio_corregido`

**Files:**
- Modify: `saskesita/src/lib/avisos/plantillas/componer.ts` (dentro de `interface Render`, después de `saldos_devueltos?: SaldoDevuelto[];`, hoy línea 139; y la interfaz nueva después del cierre de `Render`)
- Modify: `saskesita/src/lib/avisos/plantillas/seguridad.ts` (import de la línea 1 y plantilla nueva al final)
- Modify: `saskesita/src/lib/avisos/plantillas/index.ts:16`
- Modify: `saskesita/tests/unit/plantillas-avisos.test.ts` (imports, `MAPA` líneas 22–41, el bucle de las líneas 60–81 y 2 pruebas después de la de la línea 246)

**Interfaces:**
- Consumes: `num(r)`, `PlantillaIncompleta`, `Plantilla`, `componer` (`componer.ts`); `renderCompleto` (`tests/fixtures/render-aviso.ts`).
- Produces: `interface EntregaCorregida { nombre_destinatario: string; calle: string; ciudad: string; estado: string | null; cp: string; punto_entrega: string | null; telefono_final: string | null }`; `Render.entrega_corregida?: EntregaCorregida`; `envio_corregido: Plantilla` (lanza `PlantillaIncompleta` sin `entrega_corregida`); `"envio_corregido"` en `TIPOS_AVISO`.

- [ ] **Paso 1: escribir las pruebas (fallan: no existe la plantilla)**

En `saskesita/tests/unit/plantillas-avisos.test.ts`:

1. Cambiar la línea del import de `componer`:

```ts
import { componer, fechaHora, PlantillaIncompleta, type Render } from "@/lib/avisos/plantillas/componer";
```

2. En `MAPA`, después de `"preventa_nueva_fecha",` (y antes de `];`):

```ts
  // Parte 2 (0052): los datos de entrega corregidos desde el panel.
  "envio_corregido",
```

3. Después del cierre de `DATOS_DEL_TIPO` (antes del `for (const tipo of MAPA)`):

```ts
  /** Lo que agrega el trabajador al enviar y no congela la BD (Parte 2, 0052: entrega-corregida.ts). */
  const EXTRA_DEL_TIPO: Record<string, Partial<Render>> = {
    envio_corregido: {
      entrega_corregida: {
        nombre_destinatario: "Ana <b>Corregida</b>",
        calle: "<script>alert(1)</script>",
        ciudad: "Chilpancingo",
        estado: "Guerrero",
        cp: "39000",
        punto_entrega: null,
        telefono_final: "1234",
      },
    },
  };
```

4. Dentro del bucle, cambiar la línea `const r = { ...base, datos: { ...base.datos, ...DATOS_DEL_TIPO[tipo] } };` por:

```ts
      const r = { ...base, ...EXTRA_DEL_TIPO[tipo], datos: { ...base.datos, ...DATOS_DEL_TIPO[tipo] } };
```

5. Después de la prueba «correo_corregido no lleva enlace a Mi pedido aunque haya pedido»:

```ts
  it("envio_corregido: la dirección nueva completa, del teléfono solo los últimos 4 dígitos y sin enlace a Mi pedido", () => {
    const r = renderCompleto({
      tipo: "envio_corregido",
      entrega_corregida: {
        nombre_destinatario: "Ana Corregida",
        calle: "Av. Nueva 22",
        ciudad: "Acapulco",
        estado: "Guerrero",
        cp: "39350",
        punto_entrega: "Galerías Diana",
        telefono_final: "1234",
      },
    });
    const correo = componer(PLANTILLAS.envio_corregido(r, SITIO), r, { enlace: null, sitio: SITIO, paraTienda: false });
    expect(correo.asunto).toBe(`Actualizamos los datos de entrega de tu pedido ${r.pedido!.numero}`);
    for (const t of [
      `Cambiamos los datos de entrega del pedido ${r.pedido!.numero}. Así quedaron:`,
      "Quién recibe: Ana Corregida",
      "Calle y número: Av. Nueva 22",
      "Ciudad: Acapulco",
      "Estado: Guerrero",
      "Código postal: 39350",
      "Punto de entrega: Galerías Diana",
      "Teléfono: termina en 1234",
      "Si tú no pediste este cambio, escríbenos por WhatsApp o desde Contacto.",
    ])
      expect(correo.texto, t).toContain(t);
    expect(correo.html).not.toContain("/p/skp_");
  });

  it("envio_corregido sin punto ni teléfono no los menciona; sin los datos corregidos no se arma", () => {
    const r = renderCompleto({
      tipo: "envio_corregido",
      entrega_corregida: {
        nombre_destinatario: "Ana Corregida",
        calle: "Av. Nueva 22",
        ciudad: "Chilpancingo",
        estado: null,
        cp: "39000",
        punto_entrega: null,
        telefono_final: null,
      },
    });
    const correo = componer(PLANTILLAS.envio_corregido(r, SITIO), r, { enlace: null, sitio: SITIO, paraTienda: false });
    expect(correo.texto).not.toContain("Punto de entrega:");
    expect(correo.texto).not.toContain("Teléfono:");
    expect(correo.texto).not.toContain("Estado:");
    expect(() => PLANTILLAS.envio_corregido(renderCompleto({ tipo: "envio_corregido" }), SITIO)).toThrow(
      PlantillaIncompleta,
    );
  });
```

- [ ] **Paso 2: correr y ver que fallan**

```bash
npx vitest run --project unit tests/unit/plantillas-avisos.test.ts
```

Esperado: falla «hay exactamente una plantilla por cada tipo de §3.6» (falta `envio_corregido` en `TIPOS_AVISO`/`PLANTILLAS`), la del bucle `envio_corregido: …` con `PLANTILLAS[tipo] is not a function`, y las 2 nuevas; `tsc` también reclamaría `entrega_corregida` (no existe en `Render`).

- [ ] **Paso 3: agregar el tipo al `Render`**

En `saskesita/src/lib/avisos/plantillas/componer.ts`, dentro de `interface Render`, después de `saldos_devueltos?: SaldoDevuelto[];`:

```ts
  /**
   * Parte 2 (0052): los datos de entrega corregidos del aviso `envio_corregido`. No los congela la BD
   * (el render no lleva la dirección): los agrega el trabajador al enviar, desde la fila CORREGIR_ENVIO
   * de la bitácora (`src/lib/avisos/entrega-corregida.ts`). Del teléfono, solo los últimos 4 dígitos.
   */
  entrega_corregida?: EntregaCorregida;
```

y después del cierre `}` de `interface Render`:

```ts
export interface EntregaCorregida {
  nombre_destinatario: string;
  calle: string;
  ciudad: string;
  estado: string | null;
  cp: string;
  punto_entrega: string | null;
  /** Los últimos 4 dígitos; el teléfono completo nunca llega a la plantilla. */
  telefono_final: string | null;
}
```

- [ ] **Paso 4: escribir la plantilla**

En `saskesita/src/lib/avisos/plantillas/seguridad.ts`, cambiar la línea 1 por:

```ts
import { num, PlantillaIncompleta, type Plantilla } from "./componer";
```

y agregar al final del archivo:

```ts
// Parte 2 (0052): la tienda corrigió los datos de entrega desde el panel. Va al correo del pedido con la
// dirección nueva completa y, del teléfono, solo los últimos 4 dígitos. Sin enlace a «Mi pedido»
// (procesar.ts no emite token para este tipo).
export const envio_corregido: Plantilla = (r) => {
  const e = r.entrega_corregida;
  if (!e) throw new PlantillaIncompleta("envio_corregido: faltan los datos de entrega corregidos");
  const filas: [string, string][] = [
    ["Quién recibe", e.nombre_destinatario],
    ["Calle y número", e.calle],
    ["Ciudad", e.ciudad],
    ["Estado", e.estado ?? ""],
    ["Código postal", e.cp],
    ["Punto de entrega", e.punto_entrega ?? ""],
    ["Teléfono", e.telefono_final ? `termina en ${e.telefono_final}` : ""],
  ];
  return {
    asunto: `Actualizamos los datos de entrega de tu pedido ${num(r)}`,
    titulo: "Actualizamos los datos de entrega de tu pedido",
    parrafos: [
      `Cambiamos los datos de entrega del pedido ${num(r)}. Así quedaron:`,
      "Si tú no pediste este cambio, escríbenos por WhatsApp o desde Contacto.",
    ],
    filas: filas.filter(([, valor]) => valor !== ""),
  };
};
```

- [ ] **Paso 5: registrar el tipo**

En `saskesita/src/lib/avisos/plantillas/index.ts`, línea 16:

```ts
  "enlace_pedido", "acceso_recuperado", "enlaces_revocados", "correo_corregido", "envio_corregido",
```

(`PLANTILLAS` ya junta `...seguridad`, así que la plantilla entra sola y el `satisfies Record<TipoAviso, Plantilla>` lo comprueba.)

- [ ] **Paso 6: correr y ver que pasa**

```bash
npx vitest run --project unit tests/unit/plantillas-avisos.test.ts
npx tsc --noEmit
```

Esperado: todas en verde (incluida `envio_corregido: escapa, sin token en el asunto, con su botón y texto plano` del bucle); `tsc` sin errores.

- [ ] **Paso 7: commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/src/lib/avisos/plantillas/componer.ts saskesita/src/lib/avisos/plantillas/seguridad.ts saskesita/src/lib/avisos/plantillas/index.ts saskesita/tests/unit/plantillas-avisos.test.ts
git commit -m "$(cat <<'EOF'
feat(0052): plantilla envio_corregido con la dirección nueva y el teléfono enmascarado

Del teléfono solo llegan a la plantilla los últimos 4 dígitos; sin los datos
corregidos no se arma (PlantillaIncompleta).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 6: El trabajador agrega la dirección corregida al enviar

**Files:**
- Create: `saskesita/src/lib/avisos/entrega-corregida.ts`
- Modify: `saskesita/src/lib/avisos/procesar.ts` (imports de las líneas 4–5, `SIN_ENLACE` de la línea 26 y la línea 82)
- Modify: `saskesita/tests/contract/avisos-procesar.test.ts` (2 pruebas después de «a la tienda y en correo_corregido no se emite token», hoy línea 229)

**Interfaces:**
- Consumes: `Render`, `EntregaCorregida` (Tarea 5); la fila `auditoria_pedidos` de la Tarea 1 (`accion`, `registro_id`, `datos_despues = {direccion_envio, telefono, motivo}`), leída con service role.
- Produces: `conEntregaCorregida(sb: SupabaseClient, render: Render): Promise<Render>` (sin cambios para otros tipos; lanza `Error("entrega_corregida …")` si no puede leer la fila o no es de ese pedido; el trabajador marca el aviso con error y lo reintenta); `SIN_ENLACE` incluye `"envio_corregido"`.

- [ ] **Paso 1: escribir las pruebas de contrato (fallan)**

En `saskesita/tests/contract/avisos-procesar.test.ts`, después de la prueba «a la tienda y en correo_corregido no se emite token»:

```ts
  /** Parte 2 (0052): el cliente admin con la fila CORREGIR_ENVIO de la bitácora (y nada en las demás tablas). */
  function adminConBitacora(avisos: unknown[], fila: Record<string, unknown> | null) {
    const lecturas: [string, string, unknown][] = [];
    return {
      lecturas,
      rpc: vi.fn(async (fn: string, _args?: Record<string, unknown>) =>
        fn === "tomar_avisos" ? { data: avisos, error: null } : { data: { ok: true }, error: null },
      ),
      from: vi.fn((tabla: string) => ({
        select: (_columnas: string) => ({
          eq: async (columna: string, valor: unknown) => {
            lecturas.push([tabla, columna, valor]);
            return { data: tabla === "auditoria_pedidos" && fila ? [fila] : [], error: null };
          },
        }),
      })),
    };
  }
  const PEDIDO_0052 = "00000000-0000-0000-0000-000000000052";
  const renderEnvio = () => {
    const base = renderCompleto({ tipo: "envio_corregido" });
    return { ...base, datos: { auditoria_id: 77 }, pedido: { ...base.pedido!, id: PEDIDO_0052 } };
  };
  const FILA_0052 = {
    accion: "CORREGIR_ENVIO",
    registro_id: PEDIDO_0052,
    datos_despues: {
      direccion_envio: {
        nombre_destinatario: "Ana Corregida",
        calle: "Av. Nueva 22",
        ciudad: "Chilpancingo",
        estado: "Guerrero",
        cp: "39000",
        telefono: "7445551234",
      },
      telefono: "7445551234",
      motivo: "La clienta escribió mal su dirección",
    },
  };

  it("envio_corregido: la dirección nueva sale de la bitácora, con el teléfono enmascarado y sin token", async () => {
    const sb = adminConBitacora([aviso({ id: 70, pedido_id: PEDIDO_0052, tipo: "envio_corregido", render: renderEnvio() })], FILA_0052);
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    await procesarAvisos();
    expect(sb.lecturas).toContainEqual(["auditoria_pedidos", "id", 77]);
    expect(sb.rpc.mock.calls.filter((c) => c[0] === "registrar_acceso_aviso")).toHaveLength(0);
    expect(f).toHaveBeenCalledTimes(1);
    const cuerpo = String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body);
    expect(cuerpo).toContain("Av. Nueva 22");
    expect(cuerpo).toContain("termina en 1234");
    expect(cuerpo).not.toContain("7445551234");
    expect(cuerpo).not.toContain("skp_");
  });

  it("envio_corregido con una fila de la bitácora que no es de ese pedido no sale: queda con error", async () => {
    const sb = adminConBitacora(
      [aviso({ id: 71, pedido_id: PEDIDO_0052, tipo: "envio_corregido", render: renderEnvio() })],
      { ...FILA_0052, registro_id: "00000000-0000-0000-0000-000000000099" },
    );
    crearClienteAdminMock.mockReturnValue(sb);
    const f = resend(200);
    await procesarAvisos();
    expect(f).not.toHaveBeenCalled();
    expect(sb.rpc.mock.calls.filter((c) => c[0] === "marcar_aviso").map((c) => c[1])).toContainEqual(
      expect.objectContaining({ p_id: 71, p_resultado: "error" }),
    );
  });
```

- [ ] **Paso 2: correr y ver que fallan**

```bash
npx vitest run --project contract tests/contract/avisos-procesar.test.ts
```

Esperado: la primera falla en `expect(sb.lecturas).toContainEqual(["auditoria_pedidos", "id", 77])` (nadie lee la bitácora; la plantilla lanza `PlantillaIncompleta` y no se manda nada); la segunda puede pasar por casualidad (la plantilla lanza igual): lo que importa es que la primera falle.

- [ ] **Paso 3: escribir el módulo del trabajador**

Crear `saskesita/src/lib/avisos/entrega-corregida.ts`:

```ts
import type { SupabaseClient } from "@supabase/supabase-js";

import type { EntregaCorregida, Render } from "./plantillas/componer";

/**
 * Parte 2 (0052) · «Actualizamos los datos de entrega de tu pedido». La BD congela el `render` sin la
 * dirección (regla de la bandeja de avisos, 0036): el trabajador la agrega al enviar, leyendo con service
 * role la fila CORREGIR_ENVIO de `auditoria_pedidos` que nombra el aviso (`datos.auditoria_id`). Del
 * teléfono solo pasan los últimos 4 dígitos. Si no puede leer la fila, o no es de ese pedido, lanza un
 * error: el trabajador lo marca y lo reintenta, en vez de mandar un correo sin los datos.
 */
export async function conEntregaCorregida(sb: SupabaseClient, render: Render): Promise<Render> {
  if (render.tipo !== "envio_corregido") return render;
  const auditoriaId = (render.datos as { auditoria_id?: unknown } | null)?.auditoria_id;
  if (typeof auditoriaId !== "number" || !render.pedido) throw new Error("entrega_corregida sin_auditoria");
  const { data, error } = await sb
    .from("auditoria_pedidos")
    .select("accion, registro_id, datos_despues")
    .eq("id", auditoriaId);
  if (error || !data) throw new Error(`entrega_corregida ${error?.code ?? "sin_datos"}`);
  const fila = (data as { accion: string; registro_id: string; datos_despues: unknown }[])[0];
  if (!fila || fila.accion !== "CORREGIR_ENVIO" || fila.registro_id !== render.pedido.id)
    throw new Error("entrega_corregida otra_fila");
  const despues = (fila.datos_despues ?? {}) as {
    direccion_envio?: Record<string, unknown> | null;
    telefono?: unknown;
  };
  const dir = despues.direccion_envio ?? {};
  const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const telefono = texto(despues.telefono);
  const entrega: EntregaCorregida = {
    nombre_destinatario: texto(dir.nombre_destinatario) ?? "",
    calle: texto(dir.calle) ?? "",
    ciudad: texto(dir.ciudad) ?? "",
    estado: texto(dir.estado),
    cp: texto(dir.cp) ?? "",
    punto_entrega: texto(dir.punto_entrega),
    telefono_final: telefono ? telefono.slice(-4) : null,
  };
  return { ...render, entrega_corregida: entrega };
}
```

- [ ] **Paso 4: usarlo en el trabajador**

En `saskesita/src/lib/avisos/procesar.ts`:

1. Después de `import { conSinPena } from "@/lib/avisos/sin-pena";`:

```ts
import { conEntregaCorregida } from "@/lib/avisos/entrega-corregida";
```

2. Línea 25–26 (el comentario y `SIN_ENLACE`):

```ts
// Va al correo ANTERIOR (3c): un enlace ahí abriría el pedido a quien ya no es su dueña.
// envio_corregido (0052) solo avisa del cambio: como correo_corregido, sin enlace a «Mi pedido».
const SIN_ENLACE = new Set(["correo_corregido", "envio_corregido"]);
```

3. Línea 82:

```ts
    // Parte 2 (0052): la dirección corregida se lee de la bitácora al enviar (el render no la lleva).
    const conLoQueFalta = await conEntregaCorregida(sb, await conSinPena(sb, await conFaltante(sb, render)));
```

- [ ] **Paso 5: correr y ver que pasan**

```bash
npx vitest run --project contract tests/contract/avisos-procesar.test.ts
npx vitest run --project unit tests/unit/plantillas-avisos.test.ts
npx tsc --noEmit
```

Esperado: todas en verde (las anteriores del archivo también: para los demás tipos `conEntregaCorregida` no lee nada).

- [ ] **Paso 6: commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/src/lib/avisos/entrega-corregida.ts saskesita/src/lib/avisos/procesar.ts saskesita/tests/contract/avisos-procesar.test.ts
git commit -m "$(cat <<'EOF'
feat(0052): el trabajador de avisos agrega la dirección corregida desde la bitácora

envio_corregido sale sin enlace, con la dirección de la fila CORREGIR_ENVIO del
pedido y solo los últimos 4 dígitos del teléfono; si la fila no cuadra, el aviso
queda con error y se reintenta.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 7: Server Action `corregirEnvioAction`

**Files:**
- Modify: `saskesita/src/lib/datos/acciones-enlaces-panel.ts` (import y la acción después de `corregirCorreoAction`, hoy línea 35)
- Modify: `saskesita/tests/contract/acciones-detalle.test.ts` (import de la línea 27–31, describe nuevo después del de «correo y avisos», y la lista `llamadas` de `exigirMismoOrigen`)

**Interfaces:**
- Consumes: `revisarEntrega`, `mensajeEntregaPanel`, `type DatosEntrega` (Tarea 4); `resolverRpc`, `avisarDespues`, `ResultadoPanel` (`resultado-panel.ts`); `exigirMismoOrigen`; RPC `corregir_envio_pedido` (Tarea 1, tipo en `supabase.ts`).
- Produces: `corregirEnvioAction(pedidoId: string, datos: DatosEntrega, motivo: string): Promise<ResultadoPanel>`: exige el mismo origen ANTES de todo; lo que falta o está mal no llega a la BD; los errores salen con el texto del panel (`mensajeEntregaPanel`); al terminar bien, `avisarDespues(pedidoId)`.

- [ ] **Paso 1: escribir las pruebas (fallan: no existe la acción)**

En `saskesita/tests/contract/acciones-detalle.test.ts`:

1. Cambiar el import de `acciones-enlaces-panel` y agregar el del módulo puro:

```ts
import {
  corregirCorreoAction,
  corregirEnvioAction,
  marcarAvisoRebotadoAction,
  reenviarEnlaceAction,
} from "@/lib/datos/acciones-enlaces-panel";
import { FUERA_DE_ZONA_PANEL } from "@/lib/panel/correccion-envio";
```

2. Después del cierre del `describe("correo y avisos", …)`:

```ts
/** Parte 2 (0052): «Corregir» en «Dirección de envío». */
describe("datos de entrega", () => {
  const DATOS = {
    nombre_destinatario: " Ana Corregida ",
    calle: "Av. Nueva 22",
    ciudad: "Chilpancingo",
    estado: "Guerrero",
    cp: "39000",
    telefono: "744 555 1234",
    punto_entrega: "",
  };
  const MOTIVO = "La clienta se mudó";

  it("normaliza, llama a corregir_envio_pedido y al terminar procesa los avisos", async () => {
    const sb = clienteFalso({ corregir_envio_pedido: { data: { ok: true, auditoria_id: 9 }, error: null } });
    m.createClient.mockResolvedValue(sb);
    const r = await corregirEnvioAction(PEDIDO, DATOS, `  ${MOTIVO}  `);
    expect(r).toMatchObject({ ok: true });
    expect(sb.rpc).toHaveBeenCalledWith("corregir_envio_pedido", {
      p_pedido_id: PEDIDO,
      p_datos: {
        nombre_destinatario: "Ana Corregida",
        calle: "Av. Nueva 22",
        ciudad: "Chilpancingo",
        estado: "Guerrero",
        cp: "39000",
        telefono: "7445551234",
        punto_entrega: "",
      },
      p_motivo: MOTIVO,
    });
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  it("lo que falta o está mal no llega a la BD, con el texto del panel", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    expect(await corregirEnvioAction(PEDIDO, { ...DATOS, calle: " " }, MOTIVO)).toEqual({
      ok: false,
      codigo: "DIRECCION_REQUERIDA",
      error: "Completa quién recibe, la calle y número, la ciudad y el código postal.",
    });
    expect(await corregirEnvioAction(PEDIDO, { ...DATOS, telefono: "12345" }, MOTIVO)).toEqual({
      ok: false,
      codigo: "TELEFONO_INVALIDO",
      error: "El teléfono debe tener 10 dígitos.",
    });
    expect(await corregirEnvioAction(PEDIDO, DATOS, "abc")).toEqual({
      ok: false,
      codigo: "MOTIVO_CORRECCION_INVALIDO",
      error: "Escribe el motivo (de 5 a 500 caracteres).",
    });
    expect(sb.rpc).not.toHaveBeenCalled();
    expect(m.after).not.toHaveBeenCalled();
  });

  it("fuera de Acapulco en contra entrega da el texto del panel; ya enviado, el suyo; sin avisos", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ corregir_envio_pedido: { data: { ok: false, error: "CONTRA_ENTREGA_FUERA_ZONA" }, error: null } }),
    );
    expect(await corregirEnvioAction(PEDIDO, DATOS, MOTIVO)).toEqual({
      ok: false,
      codigo: "CONTRA_ENTREGA_FUERA_ZONA",
      error: FUERA_DE_ZONA_PANEL,
    });
    m.createClient.mockResolvedValue(
      clienteFalso({ corregir_envio_pedido: { data: { ok: false, error: "ENTREGA_YA_NO_EDITABLE" }, error: null } }),
    );
    expect(await corregirEnvioAction(PEDIDO, DATOS, MOTIVO)).toEqual({
      ok: false,
      codigo: "ENTREGA_YA_NO_EDITABLE",
      error: "Este pedido ya salió o está cerrado: sus datos de entrega ya no se pueden cambiar.",
    });
    m.createClient.mockResolvedValue(
      clienteFalso({ corregir_envio_pedido: { data: null, error: { message: "ROL_INSUFICIENTE" } } }),
    );
    expect(await corregirEnvioAction(PEDIDO, DATOS, MOTIVO)).toMatchObject({ ok: false, codigo: "ROL_INSUFICIENTE" });
    expect(m.after).not.toHaveBeenCalled();
  });
});
```

3. En `describe("exigirMismoOrigen")`, en la lista `llamadas`, después de la fila de `corregirCorreoAction`:

```ts
    [
      "corregirEnvioAction",
      () =>
        corregirEnvioAction(
          PEDIDO,
          { nombre_destinatario: "Ana", calle: "Av. Nueva 22", ciudad: "Chilpancingo", estado: "Guerrero", cp: "39000", telefono: "", punto_entrega: "" },
          "La clienta se mudó",
        ),
    ],
```

- [ ] **Paso 2: correr y ver que fallan**

```bash
npx vitest run --project contract tests/contract/acciones-detalle.test.ts
```

Esperado: falla con `corregirEnvioAction is not a function` (o `does not provide an export named 'corregirEnvioAction'`) en las 3 nuevas y en las 2 filas nuevas de `exigirMismoOrigen`.

- [ ] **Paso 3: escribir la acción**

En `saskesita/src/lib/datos/acciones-enlaces-panel.ts`:

1. Después de `import { createClient } from "@/lib/supabase/server";`:

```ts
import { mensajeEntregaPanel, revisarEntrega, type DatosEntrega } from "@/lib/panel/correccion-envio";
```

2. Cambiar el comentario del archivo (líneas 7–10) por:

```ts
/**
 * Enlace privado, correo y datos de entrega del pedido desde el panel (spec §8.4; RPC de 3c y
 * Parte 2, 0052). Con la tienda nueva apagada, el aviso nace descartado («inactivo»).
 */
```

3. Después de `corregirCorreoAction`:

```ts
/**
 * «Corregir» en «Dirección de envío» (Parte 2, 0052; solo administradora: la BD lo exige). Revisa antes
 * lo que no depende del método de pago; lo de contra entrega (CP de Acapulco, punto y teléfono) lo
 * revisa la BD con el método real. Los errores salen con el texto del panel.
 */
export async function corregirEnvioAction(
  pedidoId: string,
  datos: DatosEntrega,
  motivo: string,
): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const revisado = revisarEntrega(datos, motivo, null);
  if (!revisado.ok) return { ok: false, codigo: revisado.codigo, error: mensajeEntregaPanel(revisado.codigo) };
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("corregir_envio_pedido", {
      p_pedido_id: pedidoId,
      p_datos: revisado.datos,
      p_motivo: revisado.motivo,
    }),
  );
  if (!r.ok) return { ...r, error: mensajeEntregaPanel(r.codigo) };
  avisarDespues(pedidoId);
  return r;
}
```

- [ ] **Paso 4: correr y ver que pasan**

```bash
npx vitest run --project contract tests/contract/acciones-detalle.test.ts
npx tsc --noEmit
npm run lint -- src/lib/datos/acciones-enlaces-panel.ts
```

Esperado: todo en verde.

- [ ] **Paso 5: commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/src/lib/datos/acciones-enlaces-panel.ts saskesita/tests/contract/acciones-detalle.test.ts
git commit -m "$(cat <<'EOF'
feat(0052): corregirEnvioAction con el mismo origen, revisión previa y textos del panel

Sigue a corregirCorreoAction: exige el mismo origen, no manda a la BD lo que
falta o está mal y al terminar procesa los avisos.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 8: «Corrigió los datos de entrega» en la bitácora del panel

**Files:**
- Modify: `saskesita/src/lib/datos/pedido-detalle-admin.ts:512`
- Modify: `saskesita/tests/unit/pedido-detalle.test.ts:51`

**Interfaces:**
- Consumes: `EntradaBitacora` (`pedido-detalle-admin.ts`), la fila `accion = 'CORREGIR_ENVIO'` (Tarea 1).
- Produces: `resumenBitacora(e)` devuelve `"Corrigió los datos de entrega"` para `CORREGIR_ENVIO`.

- [ ] **Paso 1: escribir la prueba (falla)**

En `saskesita/tests/unit/pedido-detalle.test.ts`, después de la línea 51 (`… accion: "CORREGIR_CORREO" })).toBe("Se corrigió el correo");`):

```ts
    expect(resumenBitacora({ ...e, tabla: "pedidos", accion: "CORREGIR_ENVIO" })).toBe("Corrigió los datos de entrega");
```

- [ ] **Paso 2: correr y ver que falla**

```bash
npx vitest run --project unit tests/unit/pedido-detalle.test.ts
```

Esperado: falla con `expected 'pedidos · CORREGIR_ENVIO' to be 'Corrigió los datos de entrega'`.

- [ ] **Paso 3: implementar**

En `saskesita/src/lib/datos/pedido-detalle-admin.ts`, después de la línea `if (e.accion === "CORREGIR_CORREO") return "Se corrigió el correo";`:

```ts
  // Parte 2 (0052): el antes, el después y el motivo quedan en la fila; aquí basta el resumen.
  if (e.accion === "CORREGIR_ENVIO") return "Corrigió los datos de entrega";
```

- [ ] **Paso 4: correr y ver que pasa**

```bash
npx vitest run --project unit tests/unit/pedido-detalle.test.ts
```

Esperado: todas en verde.

- [ ] **Paso 5: commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add saskesita/src/lib/datos/pedido-detalle-admin.ts saskesita/tests/unit/pedido-detalle.test.ts
git commit -m "$(cat <<'EOF'
feat(0052): la bitácora del pedido dice «Corrigió los datos de entrega»

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 9: «Corregir» en «Dirección de envío» con sus E2E (tienda apagada, suite encendida y el correo en Mailpit)

**Files:**
- Create: `saskesita/src/app/panel/pedidos/[id]/_componentes/corregir-envio.tsx`
- Modify: `saskesita/src/app/panel/pedidos/[id]/page.tsx` (imports de las líneas 28–42 y la sección de las líneas 381–409)
- Create: `saskesita/tests/helpers/corregir-envio.ts`
- Create: `saskesita/tests/corregir-envio.dinero.spec.ts`
- Create: `saskesita/tests/corregir-envio.encendido.spec.ts`

**Interfaces:**
- Consumes: `corregirEnvioAction` (Tarea 7); `revisarEntrega`, `mensajeEntregaPanel`, `entregaEditable`, `type DatosEntrega` (Tarea 4); `useAccionPanel`, `CLASES`, `MensajesAccion` (`src/app/panel/_componentes/accion-panel.tsx`); `PUNTOS_ENTREGA_ACAPULCO` (`src/lib/constantes.ts`); `DireccionSnapshot`, `MetodoPago` (`src/types/database.ts`); el correo de las Tareas 5 y 6.
- Produces: `CorregirEnvio` (ver «Interfaces que comparte todo el plan»); la sección «Dirección de envío» queda como región con nombre (`aria-labelledby="titulo-direccion"`); ayudantes de prueba `zonaDireccion(page)`, `abrirCorreccion(zona)`, `llenarEntrega(zona, campos)`.

- [ ] **Paso 1: leer la guía de Next antes de tocar la página**

```bash
cat AGENTS.md
ls node_modules/next/dist/docs/
```

Esta tarea no usa APIs nuevas de Next: un componente cliente (`"use client"`) que llama a una Server Action ya escrita, como `enlace-y-correo.tsx`, dentro de una página que ya resuelve `params` como `Promise`.

- [ ] **Paso 2: escribir los ayudantes de prueba**

Crear `saskesita/tests/helpers/corregir-envio.ts`:

```ts
/**
 * Parte 2 (0052) · «Corregir» en «Dirección de envío» del detalle del pedido, para las E2E.
 */
import { expect, type Locator, type Page } from "@playwright/test";

/** La sección «Dirección de envío» (aria-labelledby="titulo-direccion"). */
export const zonaDireccion = (page: Page): Locator => page.getByRole("region", { name: "Dirección de envío" });

/** Abre el formulario: reintenta el clic si cae antes de hidratar (el campo solo aparece ya hidratado). */
export async function abrirCorreccion(zona: Locator): Promise<void> {
  await expect(async () => {
    if (!(await zona.getByLabel("Nombre de quien recibe", { exact: true }).isVisible())) {
      await zona.getByRole("button", { name: "Corregir", exact: true }).click({ timeout: 2_000 });
    }
    await expect(zona.getByLabel("Nombre de quien recibe", { exact: true })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

/** Llena los campos por su etiqueta exacta («Ciudad», «Código postal», «Motivo de la corrección»…). */
export async function llenarEntrega(zona: Locator, campos: Record<string, string>): Promise<void> {
  for (const [etiqueta, valor] of Object.entries(campos)) await zona.getByLabel(etiqueta, { exact: true }).fill(valor);
}

export const ENTREGA_NUEVA = {
  "Nombre de quien recibe": "Ana Corregida",
  "Calle y número": "Av. Nueva 22",
  Ciudad: "Chilpancingo",
  Estado: "Guerrero",
  "Código postal": "39000",
  "Teléfono (WhatsApp)": "744 555 1234",
  "Motivo de la corrección": "La clienta escribió mal su dirección",
};
```

- [ ] **Paso 3: escribir la E2E del panel (falla: no hay «Corregir»)**

Crear `saskesita/tests/corregir-envio.dinero.spec.ts`:

```ts
/**
 * Parte 2 (0052) · E2E · «Corregir» en «Dirección de envío» del detalle del pedido: la administradora
 * corrige con motivo y el detalle, la bitácora y «Mi pedido» muestran lo nuevo; en contra entrega solo
 * Acapulco y uno de los 4 puntos; la auxiliar no ve «Corregir» y un pedido que ya salió tampoco. Corre
 * con la tienda apagada y con la suite encendida; el correo se prueba en corregir-envio.encendido.spec.ts.
 * Siembra por las RPC y limpia por MARCA. Se salta sin Supabase local o sin la sesión de admin.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { crearAdmin } from "./helpers/clientes";
import { abrirCorreccion, ENTREGA_NUEVA, llenarEntrega, zonaDireccion } from "./helpers/corregir-envio";
import { credencialesPresentes } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { pedir, sql, type PedidoCreado } from "./helpers/pedido-y-pago";
import { esperarRecarga } from "./helpers/recarga-panel";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

const FUERA_DE_ZONA =
  "La contra entrega solo es en Acapulco: para mandarlo a otra ciudad, cancela este pedido y que la clienta haga uno nuevo.";

async function pedido(metodo?: "contra_entrega"): Promise<PedidoCreado & { token: string }> {
  const v = await crearVariante({ precio: 480, stock: 3 });
  const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], metodo ? { metodo, cp: "39300" } : {});
  return { ...p, token: p.respuesta.token as string };
}

test.describe("E2E · Corregir los datos de entrega (Parte 2, 0052)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("la administradora corrige con motivo: el detalle, la bitácora y «Mi pedido» muestran lo nuevo", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const p = await pedido();
    await page.goto(`/panel/pedidos/${p.id}`);
    const zona = zonaDireccion(page);
    await abrirCorreccion(zona);
    await llenarEntrega(zona, ENTREGA_NUEVA);
    await esperarRecarga(page, () => zona.getByRole("button", { name: "Guardar datos de entrega" }).click());

    await expect(zona).toContainText("Ana Corregida");
    await expect(zona).toContainText("Av. Nueva 22");
    await expect(zona).toContainText("Chilpancingo, Guerrero");
    await expect(zona).toContainText("C.P. 39000");
    await expect(zona).toContainText("Tel. 7445551234");
    await expect(
      page.getByRole("region", { name: "Historial" }).getByRole("list", { name: "Bitácora" }).getByText("Corrigió los datos de entrega"),
    ).toBeVisible();
    const [fila] = await sql<{ telefono: string | null }>("select telefono from public.pedidos where id = $1", [p.id]);
    expect(fila.telefono).toBe("7445551234");

    const ctx = await nuevoContexto(browser);
    try {
      const clienta = await ctx.newPage();
      await clienta.goto(`/p/${p.token}`);
      await expect(clienta).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      const principal = clienta.getByRole("main");
      await expect(principal).toContainText("Ana Corregida");
      await expect(principal).toContainText("Chilpancingo · CP 39000");
    } finally {
      await ctx.close();
    }
  });

  test("contra entrega: fuera de Acapulco no se puede; con otro de los 4 puntos sí", async ({ page }) => {
    test.setTimeout(90_000);
    const p = await pedido("contra_entrega");
    await page.goto(`/panel/pedidos/${p.id}`);
    const zona = zonaDireccion(page);
    await abrirCorreccion(zona);
    await llenarEntrega(zona, { "Código postal": "39000", "Motivo de la corrección": "Cambió el punto de entrega" });
    await zona.getByLabel("Punto de entrega", { exact: true }).selectOption("Galerías Diana");
    await zona.getByRole("button", { name: "Guardar datos de entrega" }).click();
    await expect(zona).toContainText(FUERA_DE_ZONA);

    await llenarEntrega(zona, { "Código postal": "39350" });
    await esperarRecarga(page, () => zona.getByRole("button", { name: "Guardar datos de entrega" }).click());
    await expect(zona).toContainText("Punto de entrega: Galerías Diana");
    await expect(zona).toContainText("C.P. 39350");
  });

  test("la auxiliar ve la dirección pero no «Corregir»", async ({ browser }) => {
    test.setTimeout(90_000);
    const p = await pedido();
    const aux = await crearAdmin("auxiliar");
    const ctx = await nuevoContexto(browser);
    try {
      const pg = await ctx.newPage();
      await entrarPorPantalla(pg, aux.email, aux.password);
      await pg.goto(`/panel/pedidos/${p.id}`);
      const zona = zonaDireccion(pg);
      await expect(zona).toContainText("Calle de Prueba 1");
      await expect(zona.getByRole("button", { name: "Corregir", exact: true })).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });

  test("un pedido que ya salió no muestra «Corregir»", async ({ page }) => {
    const p = await pedido();
    // Sin triggers: solo se prepara el estado del caso (la misma conexión corre las 4 sentencias).
    await sql(
      `begin; set local session_replication_role = replica; update public.pedidos set estado = 'enviado' where id = '${p.id}'; commit;`,
    );
    await page.goto(`/panel/pedidos/${p.id}`);
    const zona = zonaDireccion(page);
    await expect(zona).toContainText("Calle de Prueba 1");
    await expect(zona.getByRole("button", { name: "Corregir", exact: true })).toHaveCount(0);
  });
});
```

- [ ] **Paso 4: escribir la E2E del correo (falla: no hay «Corregir»)**

Crear `saskesita/tests/corregir-envio.encendido.spec.ts`:

```ts
/**
 * Parte 2 (0052) · E2E · El correo «Actualizamos los datos de entrega de tu pedido» con la tienda
 * encendida: tras «Guardar datos de entrega», a la clienta le llega la dirección nueva completa y del
 * teléfono solo los últimos 4 dígitos, sin enlace a «Mi pedido». La bandeja de avisos queda en pausa
 * (encenderTienda) salvo mientras corre el caso: entonces los avisos salen al Mailpit de la pila. Se salta
 * si RESEND_API_KEY no viene vacía en la orden (nunca correos reales). Con la tienda apagada, su
 * equivalente es tests/integracion/corregir-envio.test.ts (el aviso encolado) y las pruebas de la
 * plantilla y del trabajador (unit y contract).
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 --retries=0 \
 *     tests/corregir-envio.encendido.spec.ts
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { abrirCorreccion, ENTREGA_NUEVA, llenarEntrega, zonaDireccion } from "./helpers/corregir-envio";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { borrarCorreosPara, esperarCorreo } from "./helpers/mailpit";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { pedir } from "./helpers/pedido-y-pago";
import { esperarRecarga } from "./helpers/recarga-panel";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida (sin enrolar factores, R14).
test.use({ storageState: ESTADO_SESION });

const ACEPTA = { acepta_terminos: true, acepta_privacidad: true };
/** Los avisos «para la tienda» van aquí mientras la bandeja está abierta. */
const TIENDA = `${MARCA}-tienda-0052@saskesita.test`;

/** Abre la bandeja: lo que esta corrida dejó esperando se descarta (solo sale lo del paso que se prueba). */
async function abrirBandeja(): Promise<void> {
  await consultaPg(
    `update public.avisos set descartado_en = now(), ultimo_error = 'e2e_0052'
      where enviado_en is null and descartado_en is null
        and pedido_id in (select id from public.pedidos where email like $1)`,
    [`${MARCA}%`],
  );
  await consultaPg(
    `update public.configuracion
        set valor = valor || jsonb_build_object('pausado', false, 'correos_tienda', jsonb_build_array($1::text))
      where clave = 'avisos'`,
    [TIENDA],
  );
}

async function cerrarBandeja(): Promise<void> {
  await consultaPg(
    `update public.configuracion
        set valor = valor || jsonb_build_object('pausado', true, 'correos_tienda', '[]'::jsonb)
      where clave = 'avisos'`,
  );
}

test.describe("E2E · el correo de los datos de entrega corregidos (Parte 2, 0052)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");
  test.skip(
    process.env.RESEND_API_KEY !== "",
    "Pon RESEND_API_KEY= (vacía) en la orden: así los correos van al Mailpit de la pila y nunca salen de verdad.",
  );

  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
    await borrarCorreosPara(TIENDA);
  });

  test("a la clienta le llega la dirección nueva completa y el teléfono solo con sus últimos 4 dígitos", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const v = await crearVariante({ precio: 470, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { extra: ACEPTA });
    const [{ email }] = await consultaPg<{ email: string }>("select email from public.pedidos where id = $1", [p.id]);
    await borrarCorreosPara(email);
    await abrirBandeja();
    try {
      await page.goto(`/panel/pedidos/${p.id}`);
      const zona = zonaDireccion(page);
      await abrirCorreccion(zona);
      await llenarEntrega(zona, ENTREGA_NUEVA);
      await esperarRecarga(page, () => zona.getByRole("button", { name: "Guardar datos de entrega" }).click());

      const texto = await esperarCorreo(email, `Actualizamos los datos de entrega de tu pedido ${p.numero}`, 60_000);
      for (const t of [
        `Cambiamos los datos de entrega del pedido ${p.numero}. Así quedaron:`,
        "Quién recibe: Ana Corregida",
        "Calle y número: Av. Nueva 22",
        "Ciudad: Chilpancingo",
        "Estado: Guerrero",
        "Código postal: 39000",
        "Teléfono: termina en 1234",
        "Si tú no pediste este cambio, escríbenos por WhatsApp o desde Contacto.",
      ])
        expect(texto, t).toContain(t);
      expect(texto).not.toMatch(/744\D?555\D?1234/);
      expect(texto).not.toContain("/p/skp_");
    } finally {
      await cerrarBandeja();
    }
  });
});
```

- [ ] **Paso 5: correr y ver que fallan**

```bash
lsof -ti :3100 | xargs kill -9 2>/dev/null || true
npx playwright test -c playwright.fase7a.config.ts --project=dinero --retries=0 tests/corregir-envio.dinero.spec.ts
lsof -ti :3100 | xargs kill -9 2>/dev/null || true
PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-0052 RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 --retries=0 tests/corregir-envio.encendido.spec.ts
```

El proyecto `dinero` no depende de `setup`: si no existe la sesión de la administradora (`HAY_SESION_ADMIN` falso), las pruebas se saltan en vez de fallar; en ese caso correr antes `npx playwright test -c playwright.fase7a.config.ts --project setup`.

Esperado: en `dinero`, las 4 fallan porque `getByRole('region', { name: 'Dirección de envío' })` no existe todavía (la sección no tiene nombre) y no hay «Corregir»; en `encendido`, la única falla en `abrirCorreccion` por el mismo motivo.

- [ ] **Paso 6: escribir el componente**

Crear `saskesita/src/app/panel/pedidos/[id]/_componentes/corregir-envio.tsx`:

```tsx
"use client";

import { useId, useState, type ChangeEvent } from "react";
import { CLASES, MensajesAccion, useAccionPanel } from "@/app/panel/_componentes/accion-panel";
import { PUNTOS_ENTREGA_ACAPULCO } from "@/lib/constantes";
import { corregirEnvioAction } from "@/lib/datos/acciones-enlaces-panel";
import { mensajeEntregaPanel, revisarEntrega, type DatosEntrega } from "@/lib/panel/correccion-envio";
import type { DireccionSnapshot, MetodoPago } from "@/types/database";

/** Los campos de texto, en orden (el punto de entrega va aparte: solo en contra entrega). */
const CAMPOS: {
  clave: Exclude<keyof DatosEntrega, "punto_entrega">;
  etiqueta: string;
  tipo?: "text" | "tel";
  modo?: "numeric" | "tel";
}[] = [
  { clave: "nombre_destinatario", etiqueta: "Nombre de quien recibe" },
  { clave: "calle", etiqueta: "Calle y número" },
  { clave: "ciudad", etiqueta: "Ciudad" },
  { clave: "estado", etiqueta: "Estado" },
  { clave: "cp", etiqueta: "Código postal", modo: "numeric" },
  { clave: "telefono", etiqueta: "Teléfono (WhatsApp)", tipo: "tel", modo: "tel" },
];

/**
 * «Corregir» en «Dirección de envío» (Parte 2, 0052). La página solo lo pinta para la administradora y
 * mientras el pedido no sale (`entregaEditable`); la BD lo vuelve a exigir. Revisa antes lo mismo que la
 * BD (con el método de pago del pedido) y, al guardar, la página se recarga (useAccionPanel).
 */
export function CorregirEnvio({
  pedidoId,
  direccion,
  telefono,
  metodoPago,
}: {
  pedidoId: string;
  direccion: DireccionSnapshot | null;
  telefono: string | null;
  metodoPago: MetodoPago | null;
}) {
  const id = useId();
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const contraEntrega = metodoPago === "contra_entrega";
  const inicial = (): DatosEntrega => ({
    nombre_destinatario: direccion?.nombre_destinatario ?? "",
    calle: direccion?.calle ?? "",
    ciudad: direccion?.ciudad ?? "",
    estado: direccion?.estado ?? "",
    cp: direccion?.cp ?? "",
    telefono: direccion?.telefono ?? telefono ?? "",
    punto_entrega: direccion?.punto_entrega ?? "",
  });
  const [abierto, setAbierto] = useState(false);
  const [datos, setDatos] = useState<DatosEntrega>(inicial);
  const [motivo, setMotivo] = useState("");
  const cambiar = (clave: keyof DatosEntrega) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setDatos((d) => ({ ...d, [clave]: e.target.value }));

  if (!abierto) {
    return (
      <div className="mt-4">
        <button type="button" className={CLASES.secundario} onClick={() => setAbierto(true)}>
          Corregir
        </button>
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-2 border-t border-linea pt-4 text-sm">
      {CAMPOS.map((c) => (
        <div key={c.clave}>
          <label htmlFor={`${id}-${c.clave}`} className={CLASES.etiqueta}>
            {c.etiqueta}
          </label>
          <input
            id={`${id}-${c.clave}`}
            type={c.tipo ?? "text"}
            inputMode={c.modo}
            className={CLASES.campo}
            value={datos[c.clave]}
            onChange={cambiar(c.clave)}
          />
        </div>
      ))}
      {contraEntrega ? (
        <div>
          <label htmlFor={`${id}-punto`} className={CLASES.etiqueta}>
            Punto de entrega
          </label>
          <select
            id={`${id}-punto`}
            className={CLASES.campo}
            value={datos.punto_entrega}
            onChange={cambiar("punto_entrega")}
          >
            <option value="">Elige un punto</option>
            {PUNTOS_ENTREGA_ACAPULCO.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div>
        <label htmlFor={`${id}-motivo`} className={CLASES.etiqueta}>
          Motivo de la corrección
        </label>
        <input
          id={`${id}-motivo`}
          className={CLASES.campo}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
        />
      </div>
      <p className="text-xs text-gris">
        La clienta recibe un correo con los datos nuevos. El costo de envío y el total no cambian.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pendiente}
          className={CLASES.primario}
          onClick={() => {
            const r = revisarEntrega(datos, motivo, contraEntrega);
            if (!r.ok) {
              avisar(mensajeEntregaPanel(r.codigo));
              return;
            }
            ejecutar(() => corregirEnvioAction(pedidoId, datos, motivo));
          }}
        >
          Guardar datos de entrega
        </button>
        <button
          type="button"
          disabled={pendiente}
          className={CLASES.secundario}
          onClick={() => {
            setDatos(inicial());
            setMotivo("");
            avisar(null);
            setAbierto(false);
          }}
        >
          Volver
        </button>
      </div>
      <MensajesAccion pendiente={pendiente} error={error} />
    </div>
  );
}
```

- [ ] **Paso 7: ponerlo en la página**

En `saskesita/src/app/panel/pedidos/[id]/page.tsx`:

1. Imports: antes de `import { crearClienteAdmin } from "@/lib/supabase/admin";` agregar

```ts
import { entregaEditable } from "@/lib/panel/correccion-envio";
```

y después de `import { CancelarPedido } from "./_componentes/cancelar-pedido";` agregar

```ts
import { CorregirEnvio } from "./_componentes/corregir-envio";
```

2. La apertura de la sección (líneas 381–382):

```tsx
          <section className={SECCION}>
            <h2 className={TITULO}>Dirección de envío</h2>
```

queda:

```tsx
          <section aria-labelledby="titulo-direccion" className={SECCION}>
            <h2 id="titulo-direccion" className={TITULO}>
              Dirección de envío
            </h2>
```

3. El cierre de la sección (líneas 405–408):

```tsx
            ) : (
              <p className="text-sm text-gris">Sin dirección registrada.</p>
            )}
          </section>
```

queda:

```tsx
            ) : (
              <p className="text-sm text-gris">Sin dirección registrada.</p>
            )}
            {esAdministradora && entregaEditable(pedido) ? (
              <CorregirEnvio
                pedidoId={pedido.id}
                direccion={dir}
                telefono={pedido.telefono}
                metodoPago={pedido.metodo_pago}
              />
            ) : null}
          </section>
```

- [ ] **Paso 8: tipos, lint y las E2E con la tienda apagada**

```bash
npx tsc --noEmit
npm run lint -- "src/app/panel/pedidos/[id]/page.tsx" "src/app/panel/pedidos/[id]/_componentes/corregir-envio.tsx" tests/helpers/corregir-envio.ts tests/corregir-envio.dinero.spec.ts tests/corregir-envio.encendido.spec.ts
lsof -ti :3100 | xargs kill -9 2>/dev/null || true
npx playwright test -c playwright.fase7a.config.ts --project=dinero --retries=0 tests/corregir-envio.dinero.spec.ts tests/detalle-pedido.dinero.spec.ts
```

Esperado: `tsc` y `eslint` limpios; las 4 nuevas en verde y `detalle-pedido.dinero.spec.ts` sigue en verde (la sección con nombre no le cambia nada).

- [ ] **Paso 9: las E2E con la suite encendida (y el correo en Mailpit)**

```bash
lsof -ti :3100 | xargs kill -9 2>/dev/null || true
EXIGIR_SESION=1 TIENDA_ENCENDIDA=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-0052 RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project=dinero --project=encendido --workers 1 --retries=0 tests/corregir-envio.dinero.spec.ts tests/corregir-envio.encendido.spec.ts
```

Esperado: 5 de 5 en verde. Si el correo no llega en 60 s, revisar en Mailpit (`http://127.0.0.1:54334`) y en `public.avisos` (`select tipo, descartado_en, ultimo_error, enviado_en from public.avisos where tipo = 'envio_corregido' order by id desc limit 3;`) antes de tocar nada.

- [ ] **Paso 10: commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add "saskesita/src/app/panel/pedidos/[id]/_componentes/corregir-envio.tsx" "saskesita/src/app/panel/pedidos/[id]/page.tsx" saskesita/tests/helpers/corregir-envio.ts saskesita/tests/corregir-envio.dinero.spec.ts saskesita/tests/corregir-envio.encendido.spec.ts
git commit -m "$(cat <<'EOF'
feat(0052): «Corregir» en «Dirección de envío» del detalle del pedido

Solo para la administradora y mientras el pedido no sale; el punto de entrega
solo en contra entrega. E2E con la tienda apagada y encendida, y el correo con
el teléfono enmascarado en Mailpit.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

---

### Task 10: Cierre del bloque (pila desde cero y regresión) y matriz R15

**Files:**
- Modify (fuera de git): `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/reorganizacion/inventario-flujos-2026-12-16.json`

**Interfaces:**
- Consumes: todo lo de las Tareas 1–9; `verificar-referencias.py` y `reubicar-por-titulo.py` (`.superpowers/scripts/matriz/`).
- Produces: FX-05/0 `cubierto` y 5 pasos nuevos al final de FX-05 (no se insertan en medio: así FX-05/1 sigue siendo el del correo), con `resumen` recalculado; el verificador en 0.

- [ ] **Paso 1: la pila desde cero (R6)**

```bash
npx supabase db reset
node scripts/sembrar-qa.mjs
lsof -ti :3100 | xargs kill -9 2>/dev/null || true
npx playwright test -c playwright.fase7a.config.ts --project setup
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "postgresql://postgres:postgres@127.0.0.1:54332/postgres" -Atc "select max(version) from supabase_migrations.schema_migrations"
```

Esperado: el `db reset` aplica de la 0001 a la 0052 sin errores; el último `select` da `0052`.

- [ ] **Paso 2: regresión de Vitest, tipos, lint y compilación**

```bash
npm run test:unit
npm run test:contract
npm run test:db
PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0052.test.ts tests/integracion/runbook-0052.test.ts
PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0051.test.ts tests/integracion/runbook-0051.test.ts
PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0050.test.ts tests/integracion/runbook-0050.test.ts tests/integracion/reversa-0049.test.ts tests/integracion/runbook-0049.test.ts
npx tsc --noEmit
npm run lint
npm run build
```

Esperado: todo en verde. Las reversas de la 0051, la 0050 y la 0049 siguen pasando con la 0052 en la pila (la 0052 no depende de lo que esas reversas quitan: solo nombra `buscar_pedidos_panel` en su guarda, al aplicarse). Desde D3 (`644cab2`), `sin0050` de `tests/helpers/reversas.ts` corre antes `sin0051`: las pruebas de la 0049 hacia atrás (reversa y runbook de la 0046 a la 0049, por `sin0047`…`sin0050`) también quitan la 0051 (con `reversa-0051.sql`, que devuelve `tareas_hoy` a la de la 0049) dentro de su transacción, con la 0052 puesta; aquí las representan `reversa-0049` y `runbook-0049`, que recorren ese camino completo. Las de la 0050 (`reversa-0050.test.ts` y `runbook-0050.test.ts`) no usan `tests/helpers/reversas.ts`: corren `reversa-0050.sql` sin quitar antes la 0051. Las de la 0051 (Parte 1) se suman a esta corrida por eso mismo: su ciclo corre la reversa y la 0051 con la 0052 encima.

- [ ] **Paso 3: regresión de Playwright con la tienda apagada**

```bash
lsof -ti :3100 | xargs kill -9 2>/dev/null || true
npx playwright test -c playwright.fase7a.config.ts --project=publico --project=dinero --project=cliente --project=admin --project=movil --project=a11y
```

Esperado: todo en verde (las nuevas, con `--retries=0` en la Tarea 9; aquí la regresión usa los reintentos de la configuración). Ningún `*.a11y.spec.ts` abre el detalle del pedido del panel: la región nueva la cubren las E2E de la Tarea 9 por su nombre accesible.

- [ ] **Paso 4: regresión de Playwright con la suite encendida**

```bash
lsof -ti :3100 | xargs kill -9 2>/dev/null || true
EXIGIR_SESION=1 TIENDA_ENCENDIDA=1 PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-0052 RESEND_API_KEY= npx playwright test -c playwright.fase7a.config.ts --project=dinero --project=encendido --project=encendido-movil --workers 1
```

Esperado: todo en verde.

- [ ] **Paso 5: reubicar las referencias que movieron las pruebas modificadas**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
BASE="$(git log --reverse --format=%H --grep='(0052)' | head -1)~1"
M=/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz
SALIDA="$(mktemp)"
python3 "$M/reubicar-por-titulo.py" "$BASE" >"$SALIDA"; cat "$SALIDA"
# Ni un «SIN» ni un «MUEVE» fuera de las pruebas que cambió esta parte. (Sin «grep -q -v»: con la entrada vacía, el
# grep de macOS sale en 0.)
OTRAS="$(grep '^SIN' "$SALIDA"; grep '^MUEVE' "$SALIDA" | grep -v -e ' tests/unit/plantillas-avisos\.test\.ts:' \
  -e ' tests/contract/acciones-detalle\.test\.ts:' -e ' tests/contract/avisos-procesar\.test\.ts:' \
  -e ' tests/unit/pedido-detalle\.test\.ts:' -e ' tests/rls/funciones-servidor\.test\.ts:' -e ' tests/unit/errores-codigos\.test\.ts:')"
if [ -n "$OTRAS" ]; then echo "ALTO: no escribo"; else python3 "$M/reubicar-por-titulo.py" "$BASE" --escribir; fi
rm -f "$SALIDA"
```

Esperado: lista las referencias movidas en `plantillas-avisos.test.ts`, `acciones-detalle.test.ts`, `avisos-procesar.test.ts`, `pedido-detalle.test.ts`, `funciones-servidor.test.ts` y `errores-codigos.test.ts` (las que tenga la matriz), con `0 sin destino`, y las escribe (`escrita`). Si dice `ALTO`, **no escribas**: entre la Tarea 1 y esta alguien movió otras pruebas referenciadas y ya puso al día sus referencias (por ejemplo, la Tarea 11 o la 12 de la Parte 1, si corrieron después de la Tarea 1 de esta parte); el script las movería mal y `verificar-referencias.py` no lo vería (las dos líneas declaran una prueba). Detente y avisa al orquestador con la lista.

- [ ] **Paso 6: marcar FX-05/0 y agregar los pasos nuevos**

```bash
python3 - <<'PY'
import json, os, re
M = '/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/reorganizacion/inventario-flujos-2026-12-16.json'
WT = '/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita'
DECL = re.compile(r'(?<![\w.$])(test|it|describe)(\.[A-Za-z]+)*\s*\(')

def ref(ruta, titulo):
    """ruta:línea de la declaración (test(/it() de la prueba con ese título (puede ir en la línea siguiente)."""
    ls = open(os.path.join(WT, ruta), encoding='utf-8').read().split('\n')
    for i, l in enumerate(ls):
        if titulo in l:
            for j in (i, i - 1, i - 2):
                if j >= 0 and DECL.search(ls[j]):
                    return f'{ruta}:{j + 1}'
    raise SystemExit(f'No encontré «{titulo}» en {ruta}')

E2E = 'tests/corregir-envio.dinero.spec.ts'
CORREO = 'tests/corregir-envio.encendido.spec.ts'
INT = 'tests/integracion/corregir-envio.test.ts'
corrige = ref(E2E, 'la administradora corrige con motivo: el detalle, la bitácora y «Mi pedido» muestran lo nuevo')
contra_e2e = ref(E2E, 'contra entrega: fuera de Acapulco no se puede; con otro de los 4 puntos sí')
aux_e2e = ref(E2E, 'la auxiliar ve la dirección pero no «Corregir»')
salio_e2e = ref(E2E, 'un pedido que ya salió no muestra «Corregir»')
correo = ref(CORREO, 'a la clienta le llega la dirección nueva completa y el teléfono solo con sus últimos 4 dígitos')
int_dos = ref(INT, 'corrige la dirección y el teléfono en los dos lugares; lo demás del snapshot y el dinero no cambian')
int_bitacora = ref(INT, 'deja el antes y el después en la bitácora, borra el render de lo pendiente y encola envio_corregido')
int_roles = ref(INT, 'solo la administradora: la auxiliar, almacén y una clienta reciben ROL_INSUFICIENTE')
int_estados = ref(INT, 'se corrige en pendiente_pago, por_validar, pagado, preventa_anticipo y en_preparacion')
int_contra = ref(INT, 'contra entrega: solo en Acapulco, con uno de los 4 puntos y con teléfono')
plantilla = ref('tests/unit/plantillas-avisos.test.ts', 'envio_corregido: la dirección nueva completa, del teléfono solo los últimos 4 dígitos')
trabajador = ref('tests/contract/avisos-procesar.test.ts', 'envio_corregido: la dirección nueva sale de la bitácora, con el teléfono enmascarado y sin token')

d = json.load(open(M, encoding='utf-8'))
fx = next(f for a in d['areas'] for f in a['flujos'] if f['id'] == 'FX-05')
p0 = fx['pasos'][0]
assert p0['paso'].startswith('La clienta avisa que la dirección'), p0['paso']
assert not any(p['paso'].startswith('La dueña corrige la dirección') for p in fx['pasos']), 'ya estaban los pasos nuevos'
p0.update({'estado': 'cubierto', 'pruebas': [corrige, int_dos], 'falta': ''})
p0.pop('decision', None)
PANEL = '/panel/pedidos/<id>'
fx['pasos'] += [
    {'paso': 'La dueña corrige la dirección y el teléfono con motivo; la bitácora dice «Corrigió los datos de entrega»',
     'pantalla': PANEL, 'estado': 'cubierto', 'pruebas': [corrige, int_bitacora], 'falta': ''},
    {'paso': 'A la clienta le llega «Actualizamos los datos de entrega de tu pedido» con la dirección nueva y solo los últimos 4 dígitos del teléfono',
     'pantalla': 'correo', 'estado': 'cubierto', 'pruebas': [correo, plantilla, trabajador], 'falta': ''},
    {'paso': '«Mi pedido» muestra la dirección nueva', 'pantalla': '/pedido/<numero>',
     'estado': 'cubierto', 'pruebas': [corrige], 'falta': ''},
    {'paso': 'En contra entrega solo se corrige dentro de Acapulco y a uno de los 4 puntos',
     'pantalla': PANEL, 'estado': 'cubierto', 'pruebas': [contra_e2e, int_contra], 'falta': ''},
    {'paso': 'La auxiliar no ve «Corregir» y un pedido que ya salió ya no se corrige',
     'pantalla': PANEL, 'estado': 'cubierto', 'pruebas': [aux_e2e, salio_e2e, int_roles, int_estados], 'falta': ''},
]
cuenta = {'cubierto': 0, 'parcial': 0, 'sin_prueba': 0}
for a in d['areas']:
    for f in a['flujos']:
        for p in f['pasos']:
            cuenta[p['estado']] += 1
d['resumen'] = {'pasos': sum(cuenta.values()), 'cubiertos': cuenta['cubierto'],
                'parciales': cuenta['parcial'], 'sin_prueba': cuenta['sin_prueba']}
json.dump(d, open(M, 'w', encoding='utf-8'), indent=2, ensure_ascii=False)
open(M, 'a', encoding='utf-8').write('\n')
print(d['resumen'])
PY
```

Esperado: imprime el `resumen` con 5 pasos más que antes, un `sin_prueba` menos y 6 `cubiertos` más (si la Parte 1 ya cambió la matriz, sobre sus cifras). Antes de escribir, comprobar si el archivo original termina en salto de línea (`tail -c1 "$M" | xxd`); si no, quitar la línea `open(M, 'a'…)`.

- [ ] **Paso 7: el verificador en 0**

```bash
python3 /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz/verificar-referencias.py; echo "salida=$?"
```

Esperado: `0 rotas; 0 pasos con estado incoherente; resumen cuadra …` y `salida=0`.

- [ ] **Paso 8: sin commit**

La matriz vive fuera de git. Si la regresión obligó a cambiar algo del repositorio, ese cambio va con su propio commit (`test(0052): …` o `feat(0052): …`) con las rutas explícitas que tocó.

---

### Task 11: `aplicar-0052.sh` (fuera de git) con sus lecturas, sus copias fijadas y su ensayo local

Todo lo de esta tarea vive fuera de git, en `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/`: no hay commit. Nunca se corre contra producción: el ensayo es con `DESTINO=local` sobre la pila saskesita (BD 54332) y el `gh` falso.

**Files:**
- Modify (fuera de git): `.superpowers/scripts/lib-cadena.sh` (la rama del PR y la marca de «publicada» salen del script que la carga)
- Modify (fuera de git): `.superpowers/scripts/aplicar-0051.sh` (de la Parte 1: su rama, su marca de publicada y `SIGUIENTE="0052"`)
- Create (fuera de git): `.superpowers/scripts/aplicar-0052.sh`
- Modify (fuera de git): `.superpowers/scripts/cadena/lecturas.mjs` (`MANIFIESTO["0052"]` y `HUELLA["0052"]`)
- Modify (fuera de git): `.superpowers/scripts/cadena/fijar.mjs` (la 0051 y la 0052 en el ciclo; la rama de cada una en `ORIGEN.txt`)
- Create (fuera de git, lo escriben `lecturas.mjs` y `fijar.mjs`): `.superpowers/prod/0052/` (previas, verificar, reversa-verificar, `funciones.md5`, la migración, la reversa y `ORIGEN.txt`)
- Create (fuera de git): `.superpowers/scripts/pruebas/probar-aplicar-0052.sh`

**Interfaces:**
- Consumes: `lib-prod.sh` y `lib-cadena.sh` (subcomandos `respaldo`, `previas`, `aplicar`, `verificar`, `reversa`, `estado`); `aplicar-0051.sh` y `.superpowers/prod/0051/` de la Parte 1, con la misma forma que `aplicar-0050.sh` (`ID`, `ANTERIOR="0050"`, marcas `0051-…`); la §0052 del runbook (Tarea 3); la migración y la reversa ya en commits (Tareas 1 y 2).
- Produces: `aplicar-0052.sh` (`ID="0052"`, `ANTERIOR="0051"`, `SIGUIENTE=""`, rama `feat/panel-y-respaldo`, marca de publicada `mejoras-panel-publicada`), que usa `mejoras-panel.sh` (Tarea 12); en `lib-cadena.sh`, las variables `RAMA_CADENA` y `PUBLICADA_CADENA` (con los valores de antes por omisión).

> **Cruce con la Parte 1 (revisión del orquestador, 2026-12-23):** la Tarea 13 de la Parte 1 ya aplica en `lib-cadena.sh` este mismo texto (`RAMA_CADENA`, `PUBLICADA_CADENA`, `PUBLICADA_MARCA`, el `retirar_marca "$PUBLICADA_MARCA"` y la línea del encabezado) y, en `fijar.mjs`, `RAMA_DE`, la `"0051"` en el ciclo y la línea de `ORIGEN.txt`; y deja en `aplicar-0051.sh` las líneas `RAMA_CADENA`/`PUBLICADA_CADENA`. Por eso, si el `grep` del Paso 1 ya las encuentra: **saltar el Paso 2**; en el **Paso 3** solo cambiar `SIGUIENTE=""` por `SIGUIENTE="0052"` (y el comentario); en el **Paso 6** solo agregar `"0052"` al ciclo de `fijar.mjs`. Si alguna falta, aplicarla como dicen esos pasos. Las cifras exactas de la matriz (`resumen`) pueden haber cambiado por el workflow de huecos: lo que se comprueba es la diferencia (+pasos, +cubiertos), no el número absoluto.

- [ ] **Paso 1: lo que tiene que estar antes (Parte 1) y cómo está hoy**

```bash
SP=/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers
ls "$SP/scripts/aplicar-0051.sh" "$SP/prod/0051/funciones.md5" "$SP/prod/0051/previas" "$SP/prod/0051/verificar"
grep -n "^## §0051\|^## §0052\|^## Etapa B" /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/docs/runbooks/antes-de-encender.md
grep -n '^ID=\|^ANTERIOR=\|^SIGUIENTE=\|RAMA\|PUBLICADA' "$SP/scripts/aplicar-0051.sh"
grep -n 'RAMA=\|RAMA_CADENA\|antes-de-encender-publicada\|PUBLICADA' "$SP/scripts/lib-cadena.sh"
cd "$SP/scripts/cadena" && node lecturas.mjs revisar; node fijar.mjs revisar
```

Esperado: existen `aplicar-0051.sh` y `prod/0051/`; el runbook tiene `## §0051`, después `## §0052` y después `## Etapa B`; `aplicar-0051.sh` dice `ID="0051"` y `ANTERIOR="0050"`. `lecturas.mjs revisar` sale en 0 (lo de la 0052 todavía no está en el manifiesto: no lo revisa). `fijar.mjs revisar` puede decir `distinto prod/00NN/ORIGEN.txt` de la 0045 a la 0050 (o a la 0051): la línea de `funciones.md5` anota el último commit del runbook, que ahora es el de la §0052; se arregla en el Paso 6.

Si falta `aplicar-0051.sh` o `prod/0051/`, **detente**: primero va la tarea de producción de la Parte 1. Si `lib-cadena.sh` ya trae `RAMA_CADENA` (o la Parte 1 lo resolvió con otros nombres), salta el Paso 2 y usa sus nombres en los Pasos 3 y 4: lo que importa es que la 0051 y la 0052 revisen el PR de `feat/panel-y-respaldo` y que su reversa no retire `antes-de-encender-publicada`.

- [ ] **Paso 2: `lib-cadena.sh` deja que el script diga su rama y su marca de publicada**

En `$SP/scripts/lib-cadena.sh`:

1. La línea

```bash
RAMA="fix/antes-de-encender"
```

queda:

```bash
# La rama del PR de la cadena y la marca de la cadena publicada (la retira la reversa). Por omisión, las de
# «antes de encender» (0045 a 0050); las cadenas de después las ponen en su script antes de cargar esta
# (aplicar-0051.sh y aplicar-0052.sh: feat/panel-y-respaldo y mejoras-panel-publicada).
RAMA="${RAMA_CADENA:-fix/antes-de-encender}"
PUBLICADA_MARCA="${PUBLICADA_CADENA:-antes-de-encender-publicada}"
```

2. En `cmd_reversa`, la línea

```bash
  retirar_marca "antes-de-encender-publicada"
```

queda:

```bash
  retirar_marca "$PUBLICADA_MARCA"
```

3. En el encabezado, después de la línea `#   QUE_HACE   líneas «  • …» para la confirmación de aplicar`, agregar:

```bash
#   RAMA_CADENA y PUBLICADA_CADENA (opcionales) la rama del PR y la marca de publicada de su cadena
```

- [ ] **Paso 3: `aplicar-0051.sh` es de la cadena «mejoras del panel» y su siguiente es la 0052**

En `$SP/scripts/aplicar-0051.sh` (de la Parte 1), cambiar `SIGUIENTE=""` por `SIGUIENTE="0052"` y, justo antes de la línea `. "$(cd "$(dirname "$0")" && pwd)/lib-prod.sh"`, agregar (si no están ya):

```bash
RAMA_CADENA="feat/panel-y-respaldo"
PUBLICADA_CADENA="mejoras-panel-publicada"
```

Si su comentario de arriba dice que es la última de la cadena, cambiarlo por: `# Candado: exige la 0050 verificada, la tienda apagada y el PR de feat/panel-y-respaldo sin fusionar. Después va la 0052 (aplicar-0052.sh).`

- [ ] **Paso 4: escribir `aplicar-0052.sh`**

Crear `$SP/scripts/aplicar-0052.sh` (las huellas en ceros las llena `fijar.mjs` en el Paso 6; mientras estén en ceros, `aplicar` se detiene en la revisión de huellas):

```bash
#!/bin/bash
# Lleva a producción la 0052 «Corregir los datos de entrega de un pedido» (Parte 2, cadena «mejoras del panel»),
# según docs/runbooks/antes-de-encender.md §0052. Lo corre mejoras-panel.sh; también suelto.
# Subcomandos: respaldo, previas, aplicar (verifica solo), verificar, reversa, estado.
# Candado: exige la 0051 verificada, la tienda apagada y el PR de feat/panel-y-respaldo sin fusionar. Es la última
# de la cadena: después de su verificación, mejoras-panel.sh fusiona el PR.
ID="0052"
TITULO="0052 · Corregir los datos de entrega de un pedido (Parte 2)"
RUNBOOK="docs/runbooks/antes-de-encender.md §0052"
RESPALDO_PROD="${HOME}/respaldos-saskesita"
HUELLAS="0052_corregir_envio.sql|0000000000000000000000000000000000000000000000000000000000000000
reversa-0052.sql|0000000000000000000000000000000000000000000000000000000000000000
funciones.md5|0000000000000000000000000000000000000000000000000000000000000000"   # lo llena cadena/fijar.mjs
MIGRACION="0052_corregir_envio.sql"
NOMBRE="corregir_envio"
REVERSA="reversa-0052.sql"
ANTERIOR="0051"
SIGUIENTE=""
RAMA_CADENA="feat/panel-y-respaldo"
PUBLICADA_CADENA="mejoras-panel-publicada"
QUE_HACE="  • corregir_envio_pedido: la administradora corrige quién recibe, la dirección, el teléfono y, en contra
    entrega, el punto de entrega de un pedido que no ha salido; deja el antes y el después en la bitácora y le
    avisa a la clienta por correo.
  • El comentario de pedidos.direccion_envio ya no dice «inmutable».
  • Con el código viejo todavía publicado no cambia nada: nadie llama a la función nueva."
. "$(cd "$(dirname "$0")" && pwd)/lib-prod.sh"
. "$(cd "$(dirname "$0")" && pwd)/lib-cadena.sh"
principal "$@"
```

```bash
chmod +x "$SP/scripts/aplicar-0052.sh"
```

- [ ] **Paso 5: las lecturas de la 0052, copiadas del runbook**

En `$SP/scripts/cadena/lecturas.mjs`:

1. Justo antes de la línea `  // B7-bis T9: la limpieza de los pedidos de prueba (limpiar-pedidos.sh). La verificación agrega además la`, agregar:

```js
  // Parte 2 (cadena «mejoras del panel», feat/panel-y-respaldo): la 0052.
  "0052": [
    ["previas", "10-necesita", "**a) Lo que la 0052 necesita.**", NADA],
    ["previas", "11-sin-aplicar", "**b) Todavía no se aplicó.**", "t|f|0051|20261003004736"],
    ["previas", "12-comentario", "**c) El comentario de la dirección, como lo dejó la 0001.**", "t"],
    ["verificar", "10-objetos", "**1. La función nueva y el comentario.**", NADA],
    ["verificar", "11-permisos", "**2. Permisos de la función.**", NADA],
    ["verificar", "12-huella", "**3. Huella por función.**", NADA],
    ["verificar", "13-apagada", "**4. Nada se encendió.**", "36|f"],
    ["reversa-verificar", "10-lo-nuevo", "**i) Lo nuevo ya no está.**", "t|t"],
  ],
```

2. En `const HUELLA = {`, después de la línea que termina en `"0050": "**3. Huella por función.**",`, agregar:

```js
  "0052": "**3. Huella por función.**",
```

Después:

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/cadena
node lecturas.mjs generar
node lecturas.mjs revisar
cat ../../prod/0052/funciones.md5
cat ../../prod/0052/previas/11-sin-aplicar.esperado ../../prod/0052/verificar/13-apagada.esperado
```

Esperado: `generar` escribe (`falta …`) `0052/previas/10-necesita.sql`, `11-sin-aplicar.sql` y `.esperado`, `12-comentario.sql` y `.esperado`, `0052/verificar/10-objetos.sql` a `13-apagada.sql` (con sus `.esperado`), `0052/reversa-verificar/10-lo-nuevo.sql` y `.esperado`, y `0052/funciones.md5`; `revisar` termina con «… son iguales al runbook.» y sale en 0. `funciones.md5` trae una sola línea de datos: `public.corregir_envio_pedido(uuid,jsonb,text)|<el md5 de la Tarea 3>|definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_datos jsonb, p_motivo text`. Los `.esperado`: `t|f|0051|20261003004736` y `36|f`.

Si `generar` dice «no trae su consulta» o «tiene dos veces», la marca en negritas del runbook no es única en la §0052 o tiene otra marca en negritas al inicio de una línea antes de su bloque `sql`: corregir el runbook (Tarea 3, con su propio commit `docs(0052): …`), no el manifiesto.

- [ ] **Paso 6: fijar las copias de la 0051 y la 0052 y sus huellas**

En `$SP/scripts/cadena/fijar.mjs`:

1. Después de `const RUNBOOK = "docs/runbooks/antes-de-encender.md";`, agregar:

```js
// La rama de cada migración, para ORIGEN.txt: la cadena «antes de encender» (0045 a 0050) o la de las mejoras del
// panel (0051 y 0052, feat/panel-y-respaldo).
const RAMA_DE = (id) => (id >= "0051" ? "feat/panel-y-respaldo" : "fix/antes-de-encender");
```

2. La línea del ciclo queda (si la Parte 1 ya agregó `"0051"`, solo falta `"0052"`):

```js
for (const id of ["0045", "0046", "0047", "0048", "0049", "0050", "0051", "0052"]) {
```

3. En ese ciclo, la línea

```js
    + lineas.map((l) => `${l.f}|${l.h}|fix/antes-de-encender@${l.commit}|${l.ruta}${l.nota}`).join("\n") + "\n");
```

queda:

```js
    + lineas.map((l) => `${l.f}|${l.h}|${RAMA_DE(id)}@${l.commit}|${l.ruta}${l.nota}`).join("\n") + "\n");
```

4. En el comentario de arriba, `prod/0045 … 0050` pasa a `prod/0045 … 0052`.

Después (la migración, la reversa y el runbook ya tienen su commit en `feat/panel-y-respaldo`; `fijar` se niega si alguno tiene cambios sin commit):

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/cadena
node fijar.mjs fijar
node fijar.mjs revisar
grep -c '|0000000000000000' ../aplicar-0052.sh
cat ../../prod/0052/ORIGEN.txt
```

Esperado: `fijar` escribe `fijada prod/0052/0052_corregir_envio.sql`, `fijada prod/0052/reversa-0052.sql`, `escrito prod/0052/ORIGEN.txt` y `escrito scripts/aplicar-0052.sh` (y, si cambiaron, los `ORIGEN.txt` de las anteriores: solo el commit del runbook en la línea de `funciones.md5`); **no** debe escribir ningún `scripts/aplicar-0045.sh` … `aplicar-0050.sh` (sus huellas no cambian). `revisar`: «Las copias fijadas y sus huellas están al día con la rama.». El `grep -c` da `0`. `ORIGEN.txt` dice `feat/panel-y-respaldo@<commit>` en sus 3 líneas.

- [ ] **Paso 7: sintaxis y ayuda**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts
bash -n lib-cadena.sh && bash -n aplicar-0051.sh && bash -n aplicar-0052.sh && echo sintaxis-ok
DESTINO=local DB_URL_LOCAL=postgresql://postgres:postgres@127.0.0.1:54332/postgres MARCAS_LOCAL="$(mktemp -d)" bash aplicar-0052.sh estado
```

Esperado: `sintaxis-ok`; la ayuda dice `0052 · Corregir los datos de entrega de un pedido (Parte 2)`, `Candado: exige 0051-verificada, la tienda apagada y el PR de feat/panel-y-respaldo sin fusionar.` y «(ninguna todavía)».

- [ ] **Paso 8: escribir el ensayo**

Crear `$SP/scripts/pruebas/probar-aplicar-0052.sh`:

```bash
#!/bin/bash
# probar-aplicar-0052.sh · Ensayo de aplicar-0052.sh (Parte 2) SOLO contra la pila local, con el gh falso
# (PATH_PRUEBA) y marcas en una carpeta temporal. Nunca habla con producción ni con GitHub.
# Antes: la base local en 0050, como producción:
#   cd .worktrees/fase7a/saskesita && npx supabase db reset --version 0050
# Aplica la 0051 con aplicar-0051.sh (Parte 1) y prueba la 0052: sus candados; respaldo, previas y aplicar (que
# verifica solo); que la 0051 no se revierte con la 0052 puesta; la reversa, que no retira la marca de la cadena
# anterior; y la vuelta hacia adelante. Al terminar la base queda con la 0051 y la 0052: para volver a la pila de
# pruebas, npx supabase db reset, node scripts/sembrar-qa.mjs y el setup de Playwright.
set -uo pipefail
export PATH="/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:/usr/bin:/bin"
export LC_ALL=C
DB="postgresql://postgres:postgres@127.0.0.1:54332/postgres"
SP="/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers"
SC="${SP}/scripts"
P="${SC}/pruebas"
T=$(mktemp -d "${TMPDIR:-/tmp}/probar-0052.XXXXXX")
if [ "${CONSERVAR:-}" = 1 ]; then trap 'echo "(salidas en ${T})"' EXIT; else trap 'rm -rf "$T"' EXIT; fi
FALLAS=0; N=0
psqlq() { psql "$DB" -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }
ok() { N=$((N + 1)); echo "  ✓ $1"; }
mal() { N=$((N + 1)); FALLAS=$((FALLAS + 1)); echo "  ✗ $1"; }
prueba() { echo; echo "── $1"; }
contiene() { grep -qF -- "$2" "$1"; }
ultima() { psqlq -c "select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}\$'"; }
hay_funcion() { psqlq -c "select to_regprocedure('public.corregir_envio_pedido(uuid,jsonb,text)') is not null"; }
pr_en() { jq --arg e "$1" '.state = $e' "$G/pr-130.json" >"$G/x" && mv "$G/x" "$G/pr-130.json"; }
corre() {   # corre SCRIPT SUBCOMANDO SALIDA  -> el código de salida
  bash "${SC}/$1" "$2" >"$3" 2>&1
}

echo "Ensayo de aplicar-0052.sh (base local ${DB#*@})"
chmod +x "${P}/falsos/gh" "${P}/falsos/curl"
[ "$(ultima)" = 0050 ] || { echo "La base local no está en 0050 (está en $(ultima)). Corre: npx supabase db reset --version 0050"; exit 2; }
psqlq -f "${P}/base-como-produccion.sql" >/dev/null || { echo "No pude dejar el historial como el de producción."; exit 2; }
M="${T}/marcas"; G="${T}/github"
mkdir -p "$M" "$G" "${T}/curl"; : >"$G/log"; : >"${T}/curl/log"
printf 'fecha_local=%s\ndestino=local\n' "$(date '+%Y-%m-%d %H:%M:%S')" >"$M/0050-verificada"
printf 'fecha_local=%s\ndestino=local\npr=119\n' "$(date '+%Y-%m-%d %H:%M:%S')" >"$M/antes-de-encender-publicada"
printf '%s\n' feat/panel-y-respaldo >"$G/ramas"
jq -n '{number: 130, state: "OPEN", isDraft: true, baseRefName: "main", headRefName: "feat/panel-y-respaldo"}' >"$G/pr-130.json"
export DESTINO=local DB_URL_LOCAL="$DB" MARCAS_LOCAL="$M" GH_FALSO="$G" CURL_FALSO="${T}/curl" \
  CONFIRMAR_LOCAL=APLICAR LISTO_LOCAL=1 SIN_DUMP_LOCAL=1 PATH_PRUEBA="${P}/falsos" EXIGIR_PR_LOCAL=1
unset PROD_PRUEBA SALIDA_LOCAL API_URL_LOCAL SERVICE_ROLE_LOCAL CADENA_CODIGO_REVERTIDO CLAVE_CIFRADO_LOCAL

prueba "1 · la 0051 con aplicar-0051.sh (Parte 1)"
for s in respaldo previas aplicar; do
  corre aplicar-0051.sh "$s" "${T}/o1-$s" || { mal "aplicar-0051.sh ${s}: $(tail -4 "${T}/o1-$s")"; break; }
done
[ -f "$M/0051-verificada" ] && ok "la 0051 aplicada y verificada" || mal "sin la marca 0051-verificada"

prueba "2 · los candados de la 0052"
mv "$M/0051-verificada" "${T}/0051-verificada"
corre aplicar-0052.sh previas "${T}/o2a"; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o2a" "falta la marca" && contiene "${T}/o2a" "0051-verificada" \
  && ok "sin la 0051 verificada: ALTO" || mal "rc ${rc}: $(tail -3 "${T}/o2a")"
mv "${T}/0051-verificada" "$M/0051-verificada"
corre aplicar-0052.sh aplicar "${T}/o2b"; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o2b" "no es de hoy" && [ "$(hay_funcion)" = f ] \
  && ok "aplicar sin el respaldo de hoy: ALTO y no aplica nada" || mal "rc ${rc}: $(tail -3 "${T}/o2b")"
pr_en MERGED
corre aplicar-0052.sh previas "${T}/o2c"; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o2c" "el PR de feat/panel-y-respaldo está MERGED" \
  && ok "con el PR ya fusionado: ALTO (primero el SQL, después el merge)" || mal "rc ${rc}: $(tail -3 "${T}/o2c")"
pr_en OPEN

prueba "3 · respaldo, previas y aplicar: la 0052 aplicada y verificada"
for s in respaldo previas aplicar; do
  corre aplicar-0052.sh "$s" "${T}/o3-$s" || { mal "aplicar-0052.sh ${s}: $(tail -4 "${T}/o3-$s")"; break; }
done
contiene "${T}/o3-aplicar" "La 0052 quedó aplicada y verificada." && [ -f "$M/0052-verificada" ] \
  && ok "verificada: la huella por función y las lecturas del runbook cuadran" || mal "$(tail -6 "${T}/o3-aplicar")"
contiene "${T}/o3-aplicar" "Huella por función: las 1 funciones de funciones.md5" \
  && ok "la huella revisó corregir_envio_pedido" || mal "la huella no dijo 1 función"
[ "$(ultima)" = 0052 ] && [ "$(hay_funcion)" = t ] && ok "registrada como 0052 y con corregir_envio_pedido" \
  || mal "historial en $(ultima); función: $(hay_funcion)"
corre aplicar-0052.sh aplicar "${T}/o3b"; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o3b" "ya está registrada en el historial" \
  && ok "otra vez: no aplica nada y solo verifica" || mal "rc ${rc}: $(tail -3 "${T}/o3b")"

prueba "4 · la 0051 no se revierte con la 0052 puesta"
corre aplicar-0051.sh reversa "${T}/o4"; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o4" "la 0052 sigue aplicada" && [ "$(hay_funcion)" = t ] \
  && ok "ALTO: primero la reversa de la 0052" || mal "rc ${rc}: $(tail -3 "${T}/o4")"

prueba "5 · la reversa de la 0052"
corre aplicar-0052.sh reversa "${T}/o5"; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o5" "La 0052 quedó revertida." && ok "revertida; «Lo nuevo ya no está» cuadra" \
  || mal "rc ${rc}: $(tail -5 "${T}/o5")"
[ "$(hay_funcion)" = f ] && [ "$(ultima)" = 0051 ] && ok "sin la función y fuera del historial" \
  || mal "historial en $(ultima); función: $(hay_funcion)"
[ "$(psqlq -c "select col_description('public.pedidos'::regclass, (select attnum from pg_attribute where attrelid = 'public.pedidos'::regclass and attname = 'direccion_envio')::int)")" \
  = "Snapshot JSON de la dirección de envío (inmutable)." ] && ok "el comentario de la 0001 de vuelta" || mal "otro comentario"
[ ! -f "$M/0052-verificada" ] && [ ! -f "$M/0052-aplicada" ] && ok "retiró sus marcas" || mal "siguen sus marcas"
[ -f "$M/antes-de-encender-publicada" ] && ok "no retiró la marca de la cadena anterior (antes-de-encender-publicada)" \
  || mal "retiró antes-de-encender-publicada"

prueba "6 · vuelta hacia adelante"
for s in previas aplicar; do
  corre aplicar-0052.sh "$s" "${T}/o6-$s" || { mal "aplicar-0052.sh ${s}: $(tail -4 "${T}/o6-$s")"; break; }
done
[ -f "$M/0052-verificada" ] && [ "$(hay_funcion)" = t ] && [ "$(ultima)" = 0052 ] \
  && ok "otra vez aplicada y verificada" || mal "$(tail -4 "${T}/o6-aplicar")"

echo
if [ "$FALLAS" = 0 ]; then echo "✅ ${N} comprobaciones en verde."; exit 0; fi
echo "❌ ${FALLAS} de ${N} comprobaciones fallaron."; exit 1
```

```bash
chmod +x "$SP/scripts/pruebas/probar-aplicar-0052.sh"
bash -n "$SP/scripts/pruebas/probar-aplicar-0052.sh" && echo sintaxis-ok
```

- [ ] **Paso 9: correr el ensayo y dejar la pila como estaba**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
npx supabase db reset --version 0050
bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-aplicar-0052.sh
npx supabase db reset
node scripts/sembrar-qa.mjs
lsof -ti :3100 | xargs kill -9 2>/dev/null || true
npx playwright test -c playwright.fase7a.config.ts --project setup
```

Esperado: `✅ 15 comprobaciones en verde.` (1 + 3 + 4 + 1 + 5 + 1; lo que manda es que no haya ninguna `✗`). Si la prueba 1 falla, el problema es de `aplicar-0051.sh` o de `prod/0051/` (Parte 1): **detente** y avisa al orquestador con la salida (`CONSERVAR=1` deja las salidas en la carpeta temporal).

- [ ] **Paso 10: sin commit**

Todo vive en `.superpowers/` (fuera de git).

---

### Task 12: Cadena `mejoras-panel.sh` (respaldo con los 4 depósitos → 0051 → 0052 → merge) con su ensayo local

**Files:**
- Modify: `scripts/respaldar-comprobantes.mjs` (raíz del worktree: acepta `BUCKETS`)
- Modify: `saskesita/tests/integracion/respaldo-buckets.test.ts` (una prueba más)
- Modify (fuera de git): `.superpowers/scripts/lib-prod.sh` (`respaldar_archivos` pasa y revisa `RESPALDO_BUCKETS`)
- Modify (fuera de git): `.superpowers/scripts/cadena/fijar.mjs` (la copia fijada del respaldo de archivos de la cadena)
- Create (fuera de git): `.superpowers/scripts/mejoras-panel.sh`
- Create (fuera de git, lo escribe `fijar.mjs`): `.superpowers/prod/mejoras-panel/respaldar-comprobantes.mjs` y `ORIGEN.txt`
- Create (fuera de git): `.superpowers/scripts/pruebas/probar-mejoras-panel.sh`

**Interfaces:**
- Consumes: `aplicar-0051.sh` (Parte 1) y `aplicar-0052.sh` (Tarea 11); de `lib-prod.sh`: `respaldo_completo`, `conectar`, `pedir_uri`, `partir_uri`, `leer_oculto`, `leer_linea`, `esperar_listo`, `marca`, `tiene_marca`, `valor_marca`, `retirar_marca`, `fila`; el `gh` y el `curl` falsos de `pruebas/falsos/`.
- Produces: `scripts/respaldar-comprobantes.mjs` con `BUCKETS` (coma; por omisión `comprobantes,reembolsos`, como hoy); en `lib-prod.sh`, `RESPALDO_BUCKETS` (por omisión, lo de hoy); `mejoras-panel.sh plan|correr|reversa` con las marcas `mejoras-panel-respaldo` y `mejoras-panel-publicada` (`pr=<N>`).

- [ ] **Paso 1: la prueba de los 4 depósitos (falla)**

En `saskesita/tests/integracion/respaldo-buckets.test.ts`, dentro del `describe`, después de la prueba `"sin PREFIJO baja cada bucket desde la raíz, como el respaldo real"`, agregar:

```ts
  it("con BUCKETS baja los depósitos que se le piden (la cadena «mejoras del panel» pide los 4)", async () => {
    const a = admin();
    const extra = { devoluciones: `${MARCA}/respaldo/d.png`, productos: `${MARCA}/respaldo/p.png` };
    for (const [bucket, ruta] of Object.entries(extra)) {
      const r = await a.storage.from(bucket).upload(ruta, PNG, { contentType: "image/png", upsert: true });
      expect(r.error, r.error?.message).toBeNull();
    }
    try {
      const destino = join(trabajo, "salida-cuatro");
      const salida = execFileSync(process.execPath, [copiaDelScript()], {
        env: {
          ...process.env,
          SUPABASE_URL: entorno.url,
          SUPABASE_SERVICE_ROLE_KEY: entorno.serviceKey,
          DESTINO: destino,
          PREFIJO: MARCA,
          BUCKETS: "comprobantes, reembolsos,devoluciones,productos",
        },
        encoding: "utf8",
        timeout: 120_000,
      });
      expect(salida).toContain("Respaldando comprobantes, reembolsos, devoluciones y productos de ");
      for (const b of ["comprobantes", "reembolsos", "devoluciones", "productos"])
        expect(salida).toMatch(new RegExp(`Bucket '${b}': bajados (\\d+)/\\1\\.`));
      expect(readFileSync(join(destino, "comprobantes", rutas.comprobantes))).toEqual(PNG);
      expect(readFileSync(join(destino, "reembolsos", rutas.reembolsos))).toEqual(PDF);
      expect(readFileSync(join(destino, "devoluciones", extra.devoluciones))).toEqual(PNG);
      expect(readFileSync(join(destino, "productos", extra.productos))).toEqual(PNG);
    } finally {
      await a.storage.from("devoluciones").remove([extra.devoluciones]);
      await a.storage.from("productos").remove([extra.productos]);
    }
  }, 150_000);
```

```bash
npx vitest run --project integracion tests/integracion/respaldo-buckets.test.ts
```

Esperado: la nueva falla (`expected … to contain "Respaldando comprobantes, reembolsos, devoluciones y productos de "`: el script ignora `BUCKETS` y solo baja dos); las otras dos, en verde.

- [ ] **Paso 2: `BUCKETS` en el script**

En `scripts/respaldar-comprobantes.mjs` (raíz del worktree):

1. En el comentario de arriba, después del párrafo de `PREFIJO` (la línea ` *                               (respaldo-buckets.test.ts) para bajar solo lo suyo.`), agregar:

```js
 *   BUCKETS                   — opcional: los buckets, separados por comas (la cadena «mejoras
 *                               del panel» pide comprobantes,reembolsos,devoluciones,productos).
 *                               Sin él, comprobantes y reembolsos.
```

2. La línea

```js
const BUCKETS = ["comprobantes", "reembolsos"];
```

queda:

```js
const POR_OMISION = ["comprobantes", "reembolsos"];
const BUCKETS = process.env.BUCKETS
  ? process.env.BUCKETS.split(",").map((b) => b.trim()).filter(Boolean)
  : POR_OMISION;
```

3. En `main()`, la línea

```js
  console.log(`Respaldando ${BUCKETS.join(" y ")} de ${host} → ${DESTINO}/`);
```

queda:

```js
  console.log(`Respaldando ${BUCKETS.join(", ").replace(/, ([^,]*)$/, " y $1")} de ${host} → ${DESTINO}/`);
```

(con dos depósitos sigue diciendo «comprobantes y reembolsos»).

```bash
npx vitest run --project integracion tests/integracion/respaldo-buckets.test.ts
npx vitest run --project unit tests/unit/respaldo-workflow.test.ts
npm run lint -- tests/integracion/respaldo-buckets.test.ts
```

Esperado: las 3 de `respaldo-buckets` en verde; `respaldo-workflow` sigue en verde (`["comprobantes", "reembolsos"]` sigue escrito tal cual); lint limpio.

- [ ] **Paso 3: commit**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a
git add scripts/respaldar-comprobantes.mjs saskesita/tests/integracion/respaldo-buckets.test.ts
git commit -m "$(cat <<'EOF'
feat(0052): el respaldo de archivos acepta BUCKETS para bajar los 4 depósitos

Sin la variable baja comprobantes y reembolsos, como hasta hoy. La cadena de
producción de las mejoras del panel pide además devoluciones y productos.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
EOF
)"
```

- [ ] **Paso 4: `lib-prod.sh` pasa y revisa los depósitos que pide el script**

En `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/lib-prod.sh`, en `respaldar_archivos`:

1. El comentario `# Baja los buckets comprobantes y reembolsos con scripts/respaldar-comprobantes.mjs (copia fijada),` queda:

```bash
# Baja los buckets de RESPALDO_BUCKETS (por omisión comprobantes y reembolsos; mejoras-panel.sh pide los 4) con
# scripts/respaldar-comprobantes.mjs (copia fijada),
```

2. `  local dest=$1 nodo w url rc=0` queda `  local dest=$1 nodo w url rc=0 b`.

3. La línea `Ahora los archivos de Storage (comprobantes y reembolsos). Necesito la clave service_role:` queda:

```bash
Ahora los archivos de Storage (${RESPALDO_BUCKETS:-comprobantes,reembolsos}). Necesito la clave service_role:
```

4. La línea

```bash
      SUPABASE_URL="$url" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_KEY" DESTINO="$dest" \
```

queda:

```bash
      SUPABASE_URL="$url" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_KEY" DESTINO="$dest" \
      BUCKETS="${RESPALDO_BUCKETS:-comprobantes,reembolsos}" \
```

5. Las tres líneas

```bash
  grep -q "^Bucket 'comprobantes': bajados " "${TMP}/archivos.log" \
    || grep -q "^Bucket 'comprobantes' no existe" "${TMP}/archivos.log" \
    || alto "no vi la línea «Bucket 'comprobantes': bajados N/N»."
```

quedan:

```bash
  # Cada depósito pedido tiene su línea (una copia fijada vieja, que no sabe de BUCKETS, no la daría).
  for b in $(printf '%s' "${RESPALDO_BUCKETS:-comprobantes}" | tr ',' ' '); do
    grep -q "^Bucket '${b}': bajados " "${TMP}/archivos.log" \
      || grep -q "^Bucket '${b}' no existe" "${TMP}/archivos.log" \
      || alto "no vi la línea «Bucket '${b}': bajados N/N»."
  done
```

```bash
bash -n /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/lib-prod.sh && echo sintaxis-ok
```

Sin `RESPALDO_BUCKETS` (todos los scripts de antes), lo que corre y lo que revisa es lo de hoy.

- [ ] **Paso 5: `fijar.mjs` fija la copia del respaldo de archivos de la cadena**

En `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/cadena/fijar.mjs`, justo antes de `if (modo === "revisar") {` (al final), agregar:

```js
// Parte 2 (0052): el respaldo de archivos de la cadena «mejoras del panel» (los 4 depósitos), con su huella en
// HUELLAS de mejoras-panel.sh y en ORIGEN.txt.
{
  const f = "respaldar-comprobantes.mjs";
  const ruta = `scripts/${f}`;
  const dir = join(SP, "prod", "mejoras-panel");
  mkdirSync(dir, { recursive: true });
  copiar(join(WT, ruta), join(dir, f));
  const h = sha(join(WT, ruta)); // la huella de lo que debe estar fijado
  escribir(join(dir, "ORIGEN.txt"),
    "# archivo|sha256|rama@commit (el último que cambió su origen)|ruta en el repositorio (Parte 2, 0052)\n"
    + `${f}|${h}|feat/panel-y-respaldo@${commitDe(ruta)}|${ruta}\n`);
  const script = join(SP, "scripts", "mejoras-panel.sh");
  const texto = readFileSync(script, "utf8");
  if (!/HUELLAS="[^"]*"/.test(texto)) throw new Error("mejoras-panel.sh no tiene HUELLAS");
  escribir(script, texto.replace(/HUELLAS="[^"]*"/, `HUELLAS="${f}|${h}"`));
}
```

(Se corre en el Paso 7, cuando ya existe `mejoras-panel.sh`.)

- [ ] **Paso 6: escribir `mejoras-panel.sh`**

Crear `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/mejoras-panel.sh`:

```bash
#!/bin/bash
# mejoras-panel.sh · Corre DE CORRIDO la cadena «mejoras del panel» (tienda APAGADA), una detrás de otra:
#   respaldo con los archivos de los 4 depósitos → 0051 → 0052 → merge del PR de feat/panel-y-respaldo
# Antes de tocar la base (mientras falte alguna): revisa en GitHub que el PR sea el commit revisado
# (estado/cadena-revisada.txt), con base main, los checks en verde y sin conflictos.
# El respaldo de la cadena (una vez al día): roles, esquema y datos, y los archivos de comprobantes, reembolsos,
# devoluciones y productos, todo cifrado (marca mejoras-panel-respaldo). Después, por migración: el respaldo de la
# base de hoy, las lecturas previas de hoy y aplicar (que verifica solo: huella por función y las lecturas de
# docs/runbooks/antes-de-encender.md §0051 y §0052). Con la 0052 verificada, el merge del PR (escribes FUSIONAR),
# espera a que Vercel publique y revisa /api/health.
# Pide la cadena de conexión, la contraseña de la base y la contraseña de los respaldos UNA sola vez (y la clave
# service_role una vez, para los archivos). Sigues escribiendo APLICAR en cada migración y FUSIONAR en el merge.
# Se detiene al primer ❌ ALTO. Se puede volver a correr: salta lo que ya quedó verificado.
# Uso:
#   bash mejoras-panel.sh           -> corre la cadena
#   bash mejoras-panel.sh plan      -> solo dice qué haría (no se conecta a la base ni cambia nada)
#   bash mejoras-panel.sh reversa   -> (primero el código) revierte la 0052 y después la 0051
set -- "${1:-correr}"
case "$1" in correr|plan|reversa) ;; *) echo "Uso: bash $0 [plan|reversa]" >&2; exit 1 ;; esac
ID="mejoras-panel"; TITULO="Cadena mejoras del panel (0051 y 0052)"
RUNBOOK="docs/runbooks/antes-de-encender.md §0051 y §0052"
HUELLAS="respaldar-comprobantes.mjs|0000000000000000000000000000000000000000000000000000000000000000"   # lo llena cadena/fijar.mjs
RESPALDO_PROD="${HOME}/respaldos-saskesita"
RESPALDO_BUCKETS="comprobantes,reembolsos,devoluciones,productos"
. "$(cd "$(dirname "$0")" && pwd)/lib-prod.sh"

S="$(cd "$(dirname "$0")" && pwd)"
REPO="mastercobbi0702/Saskesita-shop"
CI="Build, tipos y lint"
RAMA="feat/panel-y-respaldo"
PUBLICADA="mejoras-panel-publicada"
CADENA="0051 0052"
# En el ensayo local solo se habla con GitHub y con la tienda web a través de gh y curl falsos (PATH_PRUEBA):
# sin ellos, el ensayo aplica y verifica las 2 y se detiene antes del merge.
if [ "$MODO" = local ]; then
  S="${SCRIPTS_PRUEBA:-$S}"
  PAUSA="${PAUSA_PRUEBA:-20}"
  if [ -n "${PATH_PRUEBA:-}" ]; then
    [ "$(command -v gh)" = "${PATH_PRUEBA%/}/gh" ] && [ "$(command -v curl)" = "${PATH_PRUEBA%/}/curl" ] \
      || alto "(ensayo local) PATH_PRUEBA=${PATH_PRUEBA} tiene que traer un gh y un curl falsos (pruebas/falsos)."
    CON_GITHUB=1
  else
    CON_GITHUB=0
  fi
else
  PAUSA=20; CON_GITHUB=1
fi

de_hoy() { [ "$(valor_marca "$1" fecha_local | cut -c1-10)" = "$(date +%Y-%m-%d)" ]; }
pendientes() {   # las migraciones de la cadena que todavía no tienen la marca de verificada
  local m
  for m in $CADENA; do tiene_marca "${m}-verificada" || echo "$m"; done
}
aplicada() { tiene_marca "${1}-aplicada" || tiene_marca "${1}-verificada"; }
pr_de_la_rama() {   # imprime «número|estado» del PR de la rama
  (cd ~ && gh pr view "$RAMA" -R "$REPO" --json number,state,headRefName \
     --jq 'select(.headRefName == "feat/panel-y-respaldo") | "\(.number)|\(.state)"') 2>/dev/null
}
estado_pr() { (cd ~ && gh pr view "$1" -R "$REPO" --json state --jq .state 2>/dev/null) || echo "?"; }
correr() {   # correr SCRIPT SUBCOMANDO
  echo; echo "▶︎ bash $(basename "$1") $2"
  /bin/bash "$1" "$2" || alto "se detuvo «$(basename "$1") $2» (arriba está su mensaje). Lo que ya terminó sigue hecho:
cuando esté resuelto vuelve a correr  bash ${YO}  y sigue desde ahí."
}

migracion() {   # migracion ID
  local m=$1 sc="${S}/aplicar-$1.sh" vuelta
  paso "Migración ${m}"
  if tiene_marca "${m}-verificada"; then bien "${m} ya está aplicada y verificada; la salto."; return 0; fi
  if tiene_marca "${m}-aplicada"; then correr "$sc" verificar; return 0; fi
  for vuelta in 1 2; do   # la 2.ª vuelta solo si dieron las 12 de la noche entre el respaldo y el aplicar
    de_hoy "${m}-respaldo" || correr "$sc" respaldo
    de_hoy "${m}-previas" || correr "$sc" previas
    if de_hoy "${m}-respaldo" && de_hoy "${m}-previas"; then correr "$sc" aplicar; return 0; fi
    ojo "Cambió el día a la mitad: repito el respaldo y las lecturas previas de hoy."
  done
  alto "no pude dejar el respaldo y las lecturas previas de ${m} con la fecha de hoy."
}

# El respaldo de la cadena, con los archivos de los 4 depósitos: una vez al día, antes de la primera migración.
respaldo_de_la_cadena() {
  local a
  paso "Respaldo de la cadena (base y archivos de los 4 depósitos)"
  if de_hoy "${ID}-respaldo" && [ -s "$(valor_marca "${ID}-respaldo" archivo)" ]; then
    bien "El respaldo de la cadena de hoy ya está: $(valor_marca "${ID}-respaldo" archivo)"; return 0
  fi
  a=$(fila "la revisión de la tienda" "select coalesce((public._config('pedido_confiable')->>'activo')::boolean, false)") || exit 1
  [ "$a" = f ] || alto "la tienda está ENCENDIDA. Esta cadena se aplica con la tienda apagada: detente y avísale a Claude."
  bien "La tienda está apagada."
  respaldo_completo 1
  bien "Archivos en el respaldo: $(valor_marca "${ID}-respaldo" archivos)"
}

esperar_publicacion() {   # esperar_publicacion PR
  local sha st="" h="" i
  sha=$(cd ~ && gh pr view "$1" -R "$REPO" --json mergeCommit --jq .mergeCommit.oid 2>/dev/null) || sha=""
  [ -n "$sha" ] || alto "no pude saber el commit del merge del #$1 en GitHub (¿hay Internet?)."
  echo "Espero a que Vercel publique el #$1 (commit ${sha:0:7}; suele tardar de 3 a 5 minutos)…"
  for i in $(seq 1 60); do
    st=$(cd ~ && gh api "repos/${REPO}/commits/${sha}/status" \
           --jq '[.statuses[] | select(.context == "Vercel") | .state] | first // ""' 2>/dev/null) || st=""
    case "$st" in
      success) break ;;
      failure|error) alto "Vercel no pudo publicar el #$1 (estado: ${st}). Mira ${VERCEL}/deployments: la tienda sigue con el despliegue anterior." ;;
    esac
    sleep "$PAUSA"
  done
  [ "$st" = success ] || alto "Vercel no terminó de publicar el #$1 en 20 minutos. Mira ${VERCEL}/deployments y vuelve a correr cuando diga Ready."
  bien "Vercel publicó el #$1."
  for i in $(seq 1 10); do
    h=$(curl -s --max-time 20 "${SITIO}/api/health" 2>/dev/null) || h=""
    [ "$(printf '%s' "$h" | jq -r '.status // ""' 2>/dev/null)" = ok ] && break
    sleep "$PAUSA"
  done
  printf '%s' "$h" | jq -e '.status == "ok"' >/dev/null 2>&1 \
    || alto "después del #$1, ${SITIO}/api/health no dice \"status\":\"ok\". Respondió: $(printf '%s' "$h" | head -c 400)
Si dice PGRST200, PGRST202, PGRST204 o PGRST205: en ${SUPA}/sql/new corre  notify pgrst, 'reload schema';  y vuelve a correr."
  bien "/api/health: $(printf '%s' "$h" | jq -c . 2>/dev/null || printf '%s' "$h")"
}

# El PR antes de tocar la base y otra vez justo antes del merge (solo GitHub, solo lectura): el commit revisado,
# la base main, los checks en verde y sin conflictos.
revisar_pr() {   # revisar_pr PR
  local rev sha info head base c pend malos tiene res mg i
  paso "El PR #$1 (solo GitHub)"
  rev="${ESTADO}/cadena-revisada.txt"
  [ -f "$rev" ] || alto "no encuentro ${rev} (la lista de commits revisados). No toqué la base: avísale a Claude."
  sha=$(awk -F'|' -v n="$1" '$1==n {print $3}' "$rev")
  [ -n "$sha" ] || alto "el #$1 no está en ${rev}. No toqué la base: avísale a Claude."
  info=$(cd ~ && gh pr view "$1" -R "$REPO" --json headRefOid,baseRefName,mergeable,statusCheckRollup 2>/dev/null) \
    || alto "no pude leer el #$1 en GitHub (¿hay Internet? ¿«gh auth status» dice que entraste?). No toqué la base."
  head=$(printf '%s' "$info" | jq -r '.headRefOid // ""')
  [ "$head" = "$sha" ] || alto "el #$1 cambió desde la revisión (HEAD ${head:0:7}; revisado ${sha:0:7}). No toqué la base: avísale a Claude para que lo revise antes de aplicar nada."
  base=$(printf '%s' "$info" | jq -r '.baseRefName // ""')
  [ "$base" = main ] || alto "el #$1 tiene base ${base:-?}; debería ser main. No toqué la base: avísale a Claude."
  c=$(printf '%s' "$info" | jq -r --arg ci "$CI" '
    [(.statusCheckRollup // [])[] | {n: (.name // .context),
       r: ((.conclusion // "") as $c | (.state // "") as $s
           | if $c != "" then $c elif ($s != "" and $s != "PENDING" and $s != "EXPECTED") then $s else "PENDIENTE" end)}]
    | "\([.[] | select(.r == "PENDIENTE")] | length)|\([.[] | select(.r != "SUCCESS" and .r != "NEUTRAL" and .r != "SKIPPED" and .r != "PENDIENTE") | "\(.n)=\(.r)"] | join(", "))|\(any(.[]; .n == $ci))|\([.[] | select(.n == $ci) | .r] | last // "")"')
  IFS='|' read -r pend malos tiene res <<EOS
$c
EOS
  [ -z "$malos" ] || alto "el #$1 tiene checks que no están en verde: ${malos}. Ábrelo en https://github.com/${REPO}/pull/$1/checks. No toqué la base: avísale a Claude."
  [ "$pend" = 0 ] || alto "el #$1 tiene ${pend} check(s) todavía corriendo. Espera a que terminen (https://github.com/${REPO}/pull/$1/checks) y vuelve a correr. No toqué la base."
  { [ "$tiene" = true ] && [ "$res" = SUCCESS ]; } \
    || alto "el check «${CI}» del #$1 no está en SUCCESS (${res:-no corrió}). No toqué la base: avísale a Claude."
  mg=""
  for i in $(seq 1 12); do
    mg=$(cd ~ && gh pr view "$1" -R "$REPO" --json mergeable --jq .mergeable 2>/dev/null) || mg=""
    [ "$mg" = UNKNOWN ] || break
    echo "   GitHub todavía está revisando conflictos… (espero ${PAUSA} s)"; sleep "$PAUSA"
  done
  [ "$mg" = MERGEABLE ] || alto "el #$1 tiene conflictos o GitHub no pudo revisarlo (mergeable: ${mg:-?}). No toqué la base: avísale a Claude."
  bien "PR #$1 de ${RAMA}: el revisado (${sha:0:7}), con base main, los checks en verde y sin conflictos."
}

# El merge, con merge commit y solo del commit revisado. Escribes FUSIONAR.
fusion() {   # fusion PR
  local sha draft resp=""
  paso "Merge del #$1 (${RAMA})"
  if [ "$(estado_pr "$1")" = MERGED ]; then
    bien "Ya estaba fusionado."
  else
    revisar_pr "$1"
    sha=$(awk -F'|' -v n="$1" '$1==n {print $3}' "${ESTADO}/cadena-revisada.txt")
    echo
    echo "   La 0051 y la 0052 quedaron aplicadas y verificadas. Ahora el merge del #$1 a main (merge commit)."
    if [ "$MODO" = local ] && [ -n "${CONFIRMAR_PRUEBA:-}" ]; then
      resp=$CONFIRMAR_PRUEBA; echo "(ensayo local: respuesta automática «${resp}»)"
    else
      leer_linea resp "   ¿Fusionar el #$1 a main con merge commit? Escribe FUSIONAR y Enter: "
    fi
    [ "$resp" = FUSIONAR ] || alto "cancelaste el merge del #$1. La 0051 y la 0052 siguen aplicadas y verificadas; vuelve a correr  bash ${YO}  para fusionar."
    draft=$(cd ~ && gh pr view "$1" -R "$REPO" --json isDraft --jq .isDraft 2>/dev/null) || draft=""
    if [ "$draft" = true ]; then
      (cd ~ && gh pr ready "$1" -R "$REPO") >/dev/null 2>"$ERR" || alto "no pude quitarle el borrador al #$1: $(head -3 "$ERR")"
    fi
    (cd ~ && gh pr merge "$1" -R "$REPO" --merge --match-head-commit "$sha") >/dev/null 2>"$ERR" \
      || alto "GitHub no fusionó el #$1: $(head -3 "$ERR"). La 0051 y la 0052 siguen aplicadas: avísale a Claude."
    [ "$(estado_pr "$1")" = MERGED ] || alto "el #$1 no quedó fusionado."
    bien "#$1 fusionado a main."
  fi
  esperar_publicacion "$1"
  marca "$PUBLICADA" "pr=$1"
}

# ── plan: solo marcas y GitHub (no se conecta a la base) ─────────────────────
if [ "$1" = plan ]; then
  paso "Qué haría hoy ($(date '+%Y-%m-%d %H:%M'))"
  if tiene_marca "$PUBLICADA"; then
    echo "  La cadena ya terminó: la 0051 y la 0052 verificadas y el #$(valor_marca "$PUBLICADA" pr) publicado."
    exit 0
  fi
  if [ -n "$(pendientes)" ]; then
    echo "  Antes de tocar la base: el PR (el revisado, en verde y sin conflictos)."
    if de_hoy "${ID}-respaldo"; then echo "  Respaldo de la cadena: el de hoy ya está"
    else echo "  Respaldo de la cadena: base y archivos de comprobantes, reembolsos, devoluciones y productos"; fi
  fi
  for m in $CADENA; do
    if tiene_marca "${m}-verificada"; then echo "  ${m}: ya verificada (la salto)"
    elif tiene_marca "${m}-aplicada"; then echo "  ${m}: aplicada sin verificar → verificar"
    else
      echo "  ${m}: $(de_hoy "${m}-respaldo" && echo "respaldo de hoy ya hecho" || echo respaldo)," \
           "$(de_hoy "${m}-previas" && echo "previas de hoy ya hechas" || echo previas), aplicar y verificar"
    fi
  done
  if [ "$CON_GITHUB" = 1 ]; then
    pr=$(pr_de_la_rama) || pr=""
    if [ -z "$pr" ]; then echo "  PR de ${RAMA}: no lo encontré en GitHub (¿hay Internet? ¿gh auth status?)"
    else
      case "${pr#*|}" in
        MERGED) echo "  #${pr%%|*} (${RAMA}): ya fusionado → solo revisa la publicación" ;;
        *) echo "  #${pr%%|*} (${RAMA}): fusionar (escribes FUSIONAR) → esperar a Vercel → /api/health" ;;
      esac
    fi
  else
    echo "  PR de ${RAMA}: (ensayo local sin gh falso) no se fusiona"
  fi
  echo; echo "La tienda sigue apagada: el encendido es la Etapa B."
  exit 0
fi
if [ "$1" = correr ] && tiene_marca "$PUBLICADA"; then
  bien "La cadena ya terminó: la 0051 y la 0052 verificadas y el #$(valor_marca "$PUBLICADA" pr) publicado. No hago nada."
  exit 0
fi
# ── El PR (solo GitHub, antes de tocar la base) ──────────────────────────────
PR=""; pr=""
if [ "$CON_GITHUB" = 1 ]; then
  command -v gh >/dev/null || alto "no encuentro gh (GitHub CLI). Instálalo con: brew install gh"
  pr=$(pr_de_la_rama) || pr=""
  [ -n "$pr" ] || alto "no encontré el PR de ${RAMA} en GitHub (¿hay Internet? ¿«gh auth status» dice que entraste?)."
  PR=${pr%%|*}
  case "${pr#*|}" in
    OPEN)
      bien "PR #${PR} de ${RAMA}: abierto, sin fusionar."
      if [ "$1" = correr ] && [ -n "$(pendientes)" ]; then revisar_pr "$PR"; fi ;;
    MERGED)
      if [ "$1" = correr ] && ! tiene_marca 0052-verificada; then
        alto "el #${PR} ya está fusionado y la 0052 no está verificada. El orden es primero el SQL y después el merge: avísale a Claude."
      fi ;;
    *) alto "el #${PR} está ${pr#*|} (no abierto ni fusionado). No lo reabras: avísale a Claude." ;;
  esac
fi
# ── reversa: primero el código, con un solo LISTO para las 2 ────────────────
if [ "$1" = reversa ]; then
  if [ "$CON_GITHUB" != 1 ] || [ "${pr#*|}" != OPEN ]; then
    esperar_listo "Primero el código, si ya se fusionó el PR de ${RAMA}: en GitHub abre el PR fusionado y pulsa «Revert»;
fusiona ese revert y espera a que Vercel publique (${VERCEL}/deployments, «Ready»).
Si el PR NO se fusionó, no hay código que revertir: escribe LISTO. (Se pide una sola vez para las 2 reversas.)"
  fi
  export CADENA_CODIGO_REVERTIDO=1   # cada aplicar-005N.sh reversa ya no lo vuelve a pedir
fi
# ── Datos de acceso, una sola vez ────────────────────────────────────────────
PEND=$(pendientes)
NECESITA_RESPALDO=0
for m in $PEND; do aplicada "$m" || NECESITA_RESPALDO=1; done
if [ "$1" = correr ] && [ -z "$PEND" ]; then
  bien "La 0051 y la 0052 ya están verificadas: no hace falta conectarse a la base (no pido los datos de acceso)."
else
  paso "Datos de acceso (se piden una sola vez para toda la cadena)"
  if [ "$MODO" = produccion ]; then
    pedir_uri
    partir_uri "$URI_PEGADO"
    if [ -z "$CLAVE" ] || [ "$CLAVE" = "[YOUR-PASSWORD]" ]; then
      leer_oculto CLAVE 'Ahora escribe o pega la contraseña de la base y pulsa Enter (no se verá nada): ' \
        || alto "no pude leer la contraseña."
      [ -n "$CLAVE" ] || alto "no escribiste la contraseña."
    fi
    export CADENA_URI="$URI_PEGADO" CADENA_CLAVE="$CLAVE"
    conectar   # prueba la conexión ya (con lo de arriba no vuelve a preguntar)
    bien "Me conecté bien a producción."
    if [ "$1" = correr ] && [ "$NECESITA_RESPALDO" = 1 ]; then
      echo
      echo "La contraseña de los respaldos: la MISMA de los respaldos anteriores (la de tu gestor de contraseñas)."
      while :; do
        p1=""; p2=""
        leer_oculto p1 'Contraseña de los respaldos: ' || alto "no pude leer la contraseña."
        leer_oculto p2 'Escríbela otra vez: ' || alto "no pude leer la contraseña."
        if [ "$p1" != "$p2" ]; then echo "No coinciden; otra vez."; continue; fi
        if [ ${#p1} -lt 12 ]; then echo "Muy corta (mínimo 12); otra vez."; continue; fi
        break
      done
      export CADENA_FRASE="$p1"; p1=""; p2=""
    fi
  else
    ojo "(ensayo local) no pido datos de acceso."
    conectar
  fi
fi
# ── reversa: la 0052 y después la 0051 ───────────────────────────────────────
if [ "$1" = reversa ]; then
  for m in 0052 0051; do
    paso "Reversa de la ${m}"
    if aplicada "$m"; then correr "${S}/aplicar-${m}.sh" reversa </dev/null
    else bien "${m}: sin marca de aplicada; la salto."; fi
  done
  retirar_marca "$PUBLICADA"
  unset CADENA_URI CADENA_CLAVE CADENA_FRASE
  echo
  echo "✅ Reversa terminada: la base quedó como antes de la 0051. Mándale a Claude estas últimas líneas."
  exit 0
fi
# ── La cadena ────────────────────────────────────────────────────────────────
if [ "$NECESITA_RESPALDO" = 1 ]; then respaldo_de_la_cadena; fi
for m in $CADENA; do migracion "$m" </dev/null; done
if [ "$CON_GITHUB" = 1 ]; then
  fusion "$PR"
else
  ojo "(ensayo local sin gh ni curl falsos) no fusiono el PR ni reviso la publicación."
fi
unset CADENA_URI CADENA_CLAVE CADENA_FRASE
echo
echo "✅ Cadena «mejoras del panel» terminada: 0051 y 0052 verificadas$([ -n "$PR" ] && echo " y el #${PR} publicado"), con la tienda APAGADA."
echo "Mándale a Claude estas últimas líneas."
```

```bash
chmod +x /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/mejoras-panel.sh
bash -n /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/mejoras-panel.sh && echo sintaxis-ok
```

- [ ] **Paso 7: fijar la copia del respaldo de archivos y su huella**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/cadena
node fijar.mjs fijar
node fijar.mjs revisar
grep -c '|0000000000000000' ../mejoras-panel.sh
cat ../../prod/mejoras-panel/ORIGEN.txt
```

Esperado: `fijada prod/mejoras-panel/respaldar-comprobantes.mjs`, `escrito prod/mejoras-panel/ORIGEN.txt`, `escrito scripts/mejoras-panel.sh`; `revisar` al día; el `grep -c` da `0`; `ORIGEN.txt` dice `feat/panel-y-respaldo@<el commit del Paso 3>`.

- [ ] **Paso 8: escribir el ensayo de la cadena**

Crear `/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-mejoras-panel.sh`:

```bash
#!/bin/bash
# probar-mejoras-panel.sh · Pruebas de la cadena «mejoras del panel» (Parte 2) SOLO contra la pila local, con gh y
# curl falsos (PATH_PRUEBA) y marcas en carpetas temporales. Nunca habla con producción, GitHub ni la tienda
# publicada: el respaldo de archivos va a la API local (127.0.0.1:54331) con la clave de la pila local.
# Antes: la base local en 0050, como producción:
#   cd .worktrees/fase7a/saskesita && npx supabase db reset --version 0050
# Pruebas:
#   1. «plan» lista la 0051, la 0052, el respaldo de los 4 depósitos y el PR, sin conectarse a la base.
#   2. El PR cambiado desde la revisión: ALTO antes de tocar la base (ni respaldo ni migraciones).
#   3. Corrida completa: el respaldo de la cadena (cifrado) trae un archivo de cada uno de los 4 depósitos; aplica
#      y verifica la 0051 y la 0052; quita el borrador y fusiona el commit revisado con el gh falso; espera la
#      publicación y /api/health con el curl falso; deja la marca de publicada.
#   4. Una segunda corrida no hace nada (ni le pregunta a GitHub).
#   5. La reversa (un solo LISTO) revierte la 0052 y después la 0051: la huella por función y el historial vuelven a
#      los de antes de la cadena; la marca de la cadena anterior (antes-de-encender-publicada) sigue.
# Al terminar la base queda en 0050: para volver a la pila de pruebas, npx supabase db reset,
# node scripts/sembrar-qa.mjs y el setup de Playwright.
set -uo pipefail
export PATH="/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:/usr/local/bin:/usr/bin:/bin"
export LC_ALL=C
DB="postgresql://postgres:postgres@127.0.0.1:54332/postgres"
API="http://127.0.0.1:54331"
SP="/Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers"
SK="/Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita"
SC="${SP}/scripts"
P="${SC}/pruebas"
T=$(mktemp -d "${TMPDIR:-/tmp}/probar-mejoras.XXXXXX")
if [ "${CONSERVAR:-}" = 1 ]; then trap 'echo "(salidas en ${T})"' EXIT; else trap 'rm -rf "$T"' EXIT; fi
FALLAS=0; N=0
psqlq() { psql "$DB" -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }
ok() { N=$((N + 1)); echo "  ✓ $1"; }
mal() { N=$((N + 1)); FALLAS=$((FALLAS + 1)); echo "  ✗ $1"; }
prueba() { echo; echo "── $1"; }
contiene() { grep -qF -- "$2" "$1"; }
ultima() { psqlq -c "select max(version) from supabase_migrations.schema_migrations where version ~ '^\d{4}\$'"; }
historial() { psqlq -c "select string_agg(version, ',' order by version) from supabase_migrations.schema_migrations"; }
# La huella por función de todo public: firma, md5 de pg_get_functiondef y permisos (ordenados).
huella() {
  psqlq -c "select p.oid::regprocedure::text || '|' || md5(pg_get_functiondef(p.oid)) || '|'
                   || coalesce((select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a), '')
              from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
             order by 1" >"$1"
}
SHA=$(printf '1%.0s' $(seq 1 40))
marcas_nuevas() {   # marcas_nuevas DIR: la cadena anterior terminada (como producción) y el #130 revisado
  mkdir -p "$1"
  printf 'fecha_local=%s\ndestino=local\n' "$(date '+%Y-%m-%d %H:%M:%S')" >"$1/0050-verificada"
  printf 'fecha_local=%s\ndestino=local\npr=119\n' "$(date '+%Y-%m-%d %H:%M:%S')" >"$1/antes-de-encender-publicada"
  echo "130|feat/panel-y-respaldo|${SHA}" >"$1/cadena-revisada.txt"
}
github_nuevo() {   # github_nuevo DIR: el #130 en borrador, en verde y sin conflictos
  mkdir -p "$1"; : >"$1/log"
  printf '%s\n' feat/panel-y-respaldo >"$1/ramas"
  jq -n --arg sha "$SHA" '{number: 130, state: "OPEN", isDraft: true, baseRefName: "main",
     headRefName: "feat/panel-y-respaldo", headRefOid: $sha, title: "feat: buscador, corregir envío y respaldo",
     url: "https://github.com/ejemplo/pull/130", mergeable: "MERGEABLE", mergeCommit: null,
     statusCheckRollup: [{name: "Build, tipos y lint", conclusion: "SUCCESS", startedAt: "2026-12-23T10:00:00Z"}]}' >"$1/pr-130.json"
}
entorno() {   # entorno MARCAS GITHUB CURL  (todo el ensayo local con respuestas automáticas)
  export DESTINO=local DB_URL_LOCAL="$DB" MARCAS_LOCAL="$1" GH_FALSO="$2" CURL_FALSO="$3" \
    CONFIRMAR_LOCAL=APLICAR LISTO_LOCAL=1 SIN_DUMP_LOCAL=1 PATH_PRUEBA="${P}/falsos" PAUSA_PRUEBA=0 \
    EXIGIR_PR_LOCAL=1 CONFIRMAR_PRUEBA=FUSIONAR \
    API_URL_LOCAL="$API" SERVICE_ROLE_LOCAL="$SR" NODE_MODULES_LOCAL="${SK}/node_modules"
  unset ESTADO_PRUEBA PROD_PRUEBA SALIDA_LOCAL CURL_FALSO_MAL CADENA_CODIGO_REVERTIDO CLAVE_CIFRADO_LOCAL
  mkdir -p "$3"; : >"$3/log"
}
# Un archivo de prueba en cada depósito (la API local, con la clave de la pila local; no se imprime).
PREF="probar-mejoras-$(date +%s)"
DEPOSITOS="comprobantes reembolsos devoluciones productos"
printf '%s' "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" \
  | base64 -d >"${T}/p.png"
subir() {   # subir DEPÓSITO -> el código HTTP
  curl -s -o /dev/null -w '%{http_code}' -X POST "${API}/storage/v1/object/$1/${PREF}/a.png" \
    -H "Authorization: Bearer ${SR}" -H "apikey: ${SR}" -H "Content-Type: image/png" -H "x-upsert: true" \
    --data-binary @"${T}/p.png"
}
borrar() {   # borrar DEPÓSITO
  curl -s -o /dev/null -X DELETE "${API}/storage/v1/object/$1" -H "Authorization: Bearer ${SR}" -H "apikey: ${SR}" \
    -H "Content-Type: application/json" -d "{\"prefixes\":[\"${PREF}/a.png\"]}"
}

echo "Pruebas de la cadena «mejoras del panel» (base local ${DB#*@})"
chmod +x "${P}/falsos/gh" "${P}/falsos/curl"
[ "$(ultima)" = 0050 ] || { echo "La base local no está en 0050 (está en $(ultima)). Corre: npx supabase db reset --version 0050"; exit 2; }
SR=$(cd "$SK" && npx supabase status -o env 2>/dev/null | sed -n 's/^SERVICE_ROLE_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')
[ -n "$SR" ] || { echo "No pude leer la clave service_role de la pila local (npx supabase status -o env)."; exit 2; }
psqlq -f "${P}/base-como-produccion.sql" >/dev/null || { echo "No pude dejar el historial como el de producción."; exit 2; }
for d in $DEPOSITOS; do
  [ "$(subir "$d")" = 200 ] || { echo "No pude subir el archivo de prueba a ${d} (API local)."; exit 2; }
done
huella "${T}/h0"; SM0=$(historial)

# ── 1 ──────────────────────────────────────────────────────────────────────────
prueba "1 · plan: la 0051, la 0052, el respaldo y el PR, sin conectarse"
marcas_nuevas "${T}/m1"; github_nuevo "${T}/g1"; entorno "${T}/m1" "${T}/g1" "${T}/c1"
DB_URL_LOCAL="postgresql://postgres:postgres@127.0.0.1:1/postgres" bash "${SC}/mejoras-panel.sh" plan >"${T}/o1" 2>&1; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o1" "0051: respaldo, previas, aplicar y verificar" \
  && contiene "${T}/o1" "0052: respaldo, previas, aplicar y verificar" \
  && contiene "${T}/o1" "comprobantes, reembolsos, devoluciones y productos" \
  && contiene "${T}/o1" "#130 (feat/panel-y-respaldo): fusionar" && ! contiene "${T}/o1" "Conectado" \
  && ok "dice qué haría y no se conecta" || mal "rc ${rc}: $(tail -8 "${T}/o1")"

# ── 2 ──────────────────────────────────────────────────────────────────────────
prueba "2 · el PR cambiado desde la revisión: ALTO antes de tocar la base"
marcas_nuevas "${T}/m2"; github_nuevo "${T}/g2"; entorno "${T}/m2" "${T}/g2" "${T}/c2"
jq '.headRefOid = "2222222222222222222222222222222222222222"' "${T}/g2/pr-130.json" >"${T}/x" && mv "${T}/x" "${T}/g2/pr-130.json"
bash "${SC}/mejoras-panel.sh" >"${T}/o2" 2>&1; rc=$?
[ "$rc" != 0 ] && contiene "${T}/o2" "cambió desde la revisión" && [ ! -e "${T}/m2/mejoras-panel-respaldo" ] \
  && [ ! -e "${T}/m2/0051-respaldo" ] && [ "$(ultima)" = 0050 ] \
  && ok "ALTO sin respaldo ni migraciones" || mal "rc ${rc}: $(tail -4 "${T}/o2")"

# ── 3 ──────────────────────────────────────────────────────────────────────────
prueba "3 · corrida completa: respaldo con los 4 depósitos, 0051, 0052, merge y publicación"
marcas_nuevas "${T}/m3"; github_nuevo "${T}/g3"; entorno "${T}/m3" "${T}/g3" "${T}/c3"
bash "${SC}/mejoras-panel.sh" >"${T}/o3" 2>&1; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o3" "Cadena «mejoras del panel» terminada: 0051 y 0052 verificadas y el #130 publicado" \
  && ok "terminó" || mal "rc ${rc}: $(tail -10 "${T}/o3")"
[ -f "${T}/m3/0051-verificada" ] && [ -f "${T}/m3/0052-verificada" ] && [ "$(ultima)" = 0052 ] \
  && ok "la 0051 y la 0052 aplicadas y verificadas" || mal "marcas o historial: $(ultima)"
ARCH=$(sed -n 's/^archivo=//p' "${T}/m3/mejoras-panel-respaldo" 2>/dev/null)
if [ -n "$ARCH" ] && [ -s "$ARCH" ]; then
  printf '%s' "ensayo-local-no-es-secreto" \
    | gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-fd 0 -d "$ARCH" 2>/dev/null \
    | tar tzf - >"${T}/contenido" 2>/dev/null
  faltan=""
  for d in $DEPOSITOS; do grep -q "archivos/${d}/${PREF}/a.png$" "${T}/contenido" || faltan="${faltan} ${d}"; done
  [ -z "$faltan" ] && ok "el respaldo cifrado trae el archivo de los 4 depósitos" || mal "al respaldo le faltan:${faltan}"
else
  mal "sin el respaldo de la cadena (marca mejoras-panel-respaldo)"
fi
grep -q "^gh pr ready 130 " "${T}/g3/log" \
  && grep -qF "gh pr merge 130 -R mastercobbi0702/Saskesita-shop --merge --match-head-commit ${SHA}" "${T}/g3/log" \
  && ok "quitó el borrador y fusionó el commit revisado con merge commit" || mal "gh: $(grep 'pr ready\|pr merge' "${T}/g3/log")"
contiene "${T}/c3/log" "/api/health" && [ "$(sed -n 's/^pr=//p' "${T}/m3/mejoras-panel-publicada" 2>/dev/null)" = 130 ] \
  && ok "esperó la publicación, revisó /api/health y dejó la marca de publicada" || mal "sin /api/health o sin la marca"
huella "${T}/h1"
grep -q '^corregir_envio_pedido(uuid,jsonb,text)|' "${T}/h1" && ! grep -q '^corregir_envio_pedido(' "${T}/h0" \
  && ok "la 0052 creó corregir_envio_pedido" || mal "sin corregir_envio_pedido después de la cadena"

# ── 4 ──────────────────────────────────────────────────────────────────────────
prueba "4 · una segunda corrida no hace nada"
lineas_gh=$(wc -l <"${T}/g3/log")
bash "${SC}/mejoras-panel.sh" >"${T}/o4" 2>&1; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o4" "No hago nada" && ok "dice que ya terminó" || mal "rc ${rc}: $(tail -4 "${T}/o4")"
[ "$(wc -l <"${T}/g3/log")" = "$lineas_gh" ] && ok "ni le preguntó a GitHub" || mal "habló con GitHub"
huella "${T}/h1b"; cmp -s "${T}/h1" "${T}/h1b" && ok "la base no cambió" || mal "la base cambió"

# ── 5 ──────────────────────────────────────────────────────────────────────────
prueba "5 · reversa: la 0052 y después la 0051, con un solo LISTO"
bash "${SC}/mejoras-panel.sh" reversa >"${T}/o5" 2>&1; rc=$?
[ "$rc" = 0 ] && contiene "${T}/o5" "Reversa terminada" && ok "terminó" || mal "rc ${rc}: $(tail -8 "${T}/o5")"
[ "$(grep -c 'LISTO automático' "${T}/o5")" = 1 ] && ok "pidió el LISTO del código una sola vez" \
  || mal "LISTO: $(grep -c 'LISTO automático' "${T}/o5") veces"
[ "$(grep -n 'Reversa de la 0052' "${T}/o5" | head -1 | cut -d: -f1)" -lt "$(grep -n 'Reversa de la 0051' "${T}/o5" | head -1 | cut -d: -f1)" ] \
  && ok "primero la 0052" || mal "el orden de las reversas"
huella "${T}/h2"
cmp -s "${T}/h0" "${T}/h2" && [ "$(historial)" = "$SM0" ] \
  && ok "la huella por función y el historial, como antes de la cadena" || mal "$(diff "${T}/h0" "${T}/h2" | head -6)"
[ ! -f "${T}/m3/0051-verificada" ] && [ ! -f "${T}/m3/0052-verificada" ] && [ ! -f "${T}/m3/mejoras-panel-publicada" ] \
  && ok "retiró las marcas de la cadena" || mal "siguen marcas de la cadena"
[ -f "${T}/m3/antes-de-encender-publicada" ] && ok "la marca de la cadena anterior sigue" || mal "retiró antes-de-encender-publicada"

for d in $DEPOSITOS; do borrar "$d"; done
echo
if [ "$FALLAS" = 0 ]; then echo "✅ ${N} comprobaciones en verde."; exit 0; fi
echo "❌ ${FALLAS} de ${N} comprobaciones fallaron."; exit 1
```

```bash
chmod +x /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-mejoras-panel.sh
bash -n /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-mejoras-panel.sh && echo sintaxis-ok
```

- [ ] **Paso 9: correr el ensayo de la cadena**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
npx supabase db reset --version 0050
bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-mejoras-panel.sh
```

Esperado: `✅ 17 comprobaciones en verde.` (lo que manda: ninguna `✗`). Si falla la 3 en «respaldo», correr con `CONSERVAR=1` y leer `o3`: con `Bucket 'devoluciones'` ausente, la copia fijada no es la del Paso 3 (volver a `node fijar.mjs fijar`). Si falla la 5 en la huella, el `diff` dice qué función no volvió como estaba: si es de la 0051, es de la reversa de la Parte 1 (avisar al orquestador).

- [ ] **Paso 10: regresión de la cadena anterior (lib-cadena.sh y lib-prod.sh cambiaron)**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
npx supabase db reset --version 0044
bash /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/pruebas/probar-antes-de-encender.sh
```

Esperado: `✅ … comprobaciones en verde.` como antes del cambio (la 0045 a la 0050 no ponen `RAMA_CADENA` ni `RESPALDO_BUCKETS`: siguen con `fix/antes-de-encender`, `antes-de-encender-publicada` y lo de hoy en el respaldo de archivos). Su prueba 12 corre `lecturas.mjs revisar` y `fijar.mjs revisar`: tienen que salir al día.

- [ ] **Paso 11: dejar la pila de pruebas como estaba y la matriz en 0**

```bash
cd /Users/charlycn/Desktop/Proyectos/saskesitashop/.worktrees/fase7a/saskesita
npx supabase db reset
node scripts/sembrar-qa.mjs
lsof -ti :3100 | xargs kill -9 2>/dev/null || true
npx playwright test -c playwright.fase7a.config.ts --project setup
python3 /Users/charlycn/Desktop/Proyectos/saskesitashop/.superpowers/scripts/matriz/verificar-referencias.py; echo "salida=$?"
```

Esperado: el setup en verde y `salida=0` (la prueba nueva de `respaldo-buckets.test.ts` va al final de su `describe`: no movió ninguna referencia).

- [ ] **Paso 12: sin más commits**

Lo de `.superpowers/` vive fuera de git. El único commit de esta tarea es el del Paso 3.

---

## Textos nuevos para el abogado

Todos en español de México y sin anglicismos. Los mismos quedan en el runbook, §0052 «Textos nuevos para el abogado» (Tarea 3).

**Para la clienta (correo `envio_corregido`, Tarea 5):**

1. Asunto: «Actualizamos los datos de entrega de tu pedido {número}».
2. Título: «Actualizamos los datos de entrega de tu pedido».
3. «Cambiamos los datos de entrega del pedido {número}. Así quedaron:»
4. Renglones (solo los que traen dato): «Quién recibe: …», «Calle y número: …», «Ciudad: …», «Estado: …», «Código postal: …», «Punto de entrega: …» (solo contra entrega) y «Teléfono: termina en {últimos 4 dígitos}».
5. «Si tú no pediste este cambio, escríbenos por WhatsApp o desde Contacto.»

El correo no lleva enlace a «Mi pedido» ni el teléfono completo, y usa el pie de siempre de los avisos (no cambia).

**Para la dueña en el panel (no los ve la clienta; van por si el abogado quiere revisar lo que se le promete a la clienta):**

6. Botón «Corregir»; campos «Nombre de quien recibe», «Calle y número», «Ciudad», «Estado», «Código postal», «Teléfono (WhatsApp)», «Punto de entrega» (con «Elige un punto»), «Motivo de la corrección»; botones «Guardar datos de entrega» y «Volver».
7. Ayuda: «La clienta recibe un correo con los datos nuevos. El costo de envío y el total no cambian.»
8. Errores: «Este pedido ya salió o está cerrado: sus datos de entrega ya no se pueden cambiar.», «El teléfono debe tener 10 dígitos.», «Escribe el motivo (de 5 a 500 caracteres).», «Completa quién recibe, la calle y número, la ciudad y el código postal.» y, el que pide el diseño para el abogado, «La contra entrega solo es en Acapulco: para mandarlo a otra ciudad, cancela este pedido y que la clienta haga uno nuevo.»
9. Bitácora: «Corrigió los datos de entrega».

---

## Autorrevisión

**Cobertura del diseño (Parte 2 y «Producción»):**

| Lo que pide el diseño | Dónde |
|---|---|
| Solo la administradora (`ROL_INSUFICIENTE`) | Tarea 1 (función y prueba de roles), Tarea 9 (auxiliar sin botón) |
| Cuándo: 5 estados, mixto con existencia enviada, no eliminado (`ENTREGA_YA_NO_EDITABLE`) | Tarea 1 (pruebas por estado y mixto), Tarea 4 (`entregaEditable`), Tarea 9 (pedido enviado sin botón) |
| Qué se corrige: 7 claves, las demás se quedan | Tarea 1 (`v_dir = old || …`, prueba de «lo demás del snapshot») |
| Validación igual que el checkout y `crear_pedido`, en la base y en la acción | Tarea 1 (BD), Tarea 4 (`revisarEntrega`, `esCpAcapulco` compartido con el checkout), Tarea 7 (acción) |
| Contra entrega: CP de Acapulco y 4 puntos (lista literal en la BD) | Tareas 1, 4, 9 |
| Motivo de 5 a 500 | Tareas 1, 4, 7 |
| Teléfono en los dos lugares | Tarea 1 (prueba), Tarea 9 (BD y detalle) |
| Sin cambios de dinero (`envio_costo`, total), «Mis direcciones», topes | Tarea 1 (prueba de dinero); la función no toca otras tablas |
| `sin_cambio` | Tarea 1 |
| Bitácora `CORREGIR_ENVIO` antes/después + motivo | Tarea 1; «Corrigió los datos de entrega»: Tarea 8 |
| `render = null` en avisos pendientes | Tarea 1 |
| Aviso `envio_corregido` con `auditoria_id` | Tarea 1 (encolado), Tareas 5 y 6 (plantilla y trabajador) |
| Correo sin enlace, dirección completa, teléfono con 4 dígitos, texto de «no pediste» | Tareas 5, 6 y 9 (Mailpit) |
| Pantalla: «Corregir» en «Dirección de envío», datos actuales y motivo, punto solo en contra entrega | Tarea 9 |
| Acción con `exigirMismoOrigen`, RPC, `resolverRpc`, `avisarDespues`, recarga | Tarea 7 (y `useAccionPanel` en la Tarea 9) |
| Pruebas: integración, contrato, E2E (admin, «Mi pedido», Mailpit, auxiliar, enviado) | Tareas 1, 6, 7, 9 |
| Re-ejecutable, reversa y runbook con huella md5 | Tareas 1, 2, 3 |
| Producción: respaldo previo con archivos de los 4 depósitos, previas, aplicar, verificar, reversa con scripts | Tareas 11 y 12 |
| Matriz R15 (FX-05/0 y pasos nuevos) | Tarea 10 |
| Lista para el abogado | Tarea 3 (runbook) y la sección de arriba |

**Marcadores que no son huecos:** `MD5_CORREGIR_ENVIO` (runbook) lo reemplaza un paso explícito de la Tarea 3 con el md5 que da la base local; las huellas en ceros de `aplicar-0052.sh` y `mejoras-panel.sh` las llena `fijar.mjs` en pasos explícitos (Tarea 11 Paso 6 y Tarea 12 Paso 7), y cada paso revisa con `grep -c` que no quede ninguna. El PR `#130` y el SHA `111…` de los ensayos son del `gh` falso, no de GitHub.

**Nombres que se repiten entre tareas (revisados):** `corregir_envio_pedido(uuid,jsonb,text)`; `CORREGIR_ENVIO`; `envio_corregido`; `ENTREGA_YA_NO_EDITABLE`, `TELEFONO_INVALIDO`, `MOTIVO_CORRECCION_INVALIDO`; `DatosEntrega`, `revisarEntrega`, `mensajeEntregaPanel`, `entregaEditable`, `FUERA_DE_ZONA_PANEL`, `INCOMPLETA_PANEL`; `esCpAcapulco`; `EntregaCorregida`, `entrega_corregida`, `conEntregaCorregida`; `corregirEnvioAction`; `CorregirEnvio`; `zonaDireccion`, `abrirCorreccion`, `llenarEntrega`, `ENTREGA_NUEVA`; `aplicar-0052.sh`, `RAMA_CADENA`, `PUBLICADA_CADENA`, `PUBLICADA_MARCA`, `mejoras-panel-publicada`, `mejoras-panel-respaldo`, `RESPALDO_BUCKETS`, `BUCKETS`. Las marcas en negritas del runbook (Tarea 3) son las mismas que el `MANIFIESTO["0052"]` (Tarea 11) y los títulos de prueba que busca la matriz (Tarea 10) son los de las Tareas 1, 5, 6 y 9.

---

## Notas para quien ejecuta

1. **Orden con las otras partes.** La Tarea 1 necesita la 0051 de la Parte 1 en la pila (guarda de cadena con `to_regprocedure('public.buscar_pedidos_panel(text,integer)')`; la misma firma en la previa a de la §0052). Si la Parte 1 dejó otra firma, cámbiala en las dos partes de la 0052 (migración y runbook) y en la prueba «la 0052 no aplica sin la 0051» antes de seguir. La §0052 va en `docs/runbooks/antes-de-encender.md` después de la §0051 y antes de «## Etapa B».
2. **Las Tareas 11 y 12 dependen de la tarea de producción de la Parte 1** (`aplicar-0051.sh` y `prod/0051/` con la forma de `aplicar-0050.sh`). La Tarea 11 cambia `aplicar-0051.sh` (`SIGUIENTE="0052"`, `RAMA_CADENA`, `PUBLICADA_CADENA`) y `lib-cadena.sh`; si la Parte 1 ya resolvió la rama del PR de otra manera, usa la suya y no dupliques. La reversa de la 0051 no lleva guarda SQL contra la 0052 puesta: la detiene `lib-cadena.sh` por `SIGUIENTE` (marcas y `schema_migrations`).
3. **Parte 3.** `mejoras-panel.sh` respalda los 4 depósitos con `scripts/respaldar-comprobantes.mjs` (con `BUCKETS`). Si la Parte 3 quita o renombra ese script, la copia fijada en `prod/mejoras-panel/` sigue sirviendo, pero `fijar.mjs revisar` dará problema: en ese caso apunta el bloque de la Tarea 12 Paso 5 al script nuevo solo si acepta las mismas variables (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DESTINO`, `BUCKETS`) y escribe las mismas líneas «Bucket '…': bajados N/M.».
4. **Antes de que el usuario corra la cadena** (fuera de este plan): Claude revisa el PR de `feat/panel-y-respaldo` y agrega a `.superpowers/estado/cadena-revisada.txt` la línea `<número>|feat/panel-y-respaldo|<sha revisado>`; sin ella `mejoras-panel.sh` se detiene antes de tocar la base. La cadena se corre con la tienda apagada y pide, una sola vez, el URI, la contraseña de la base y la de los respaldos (y la clave service_role para los archivos). En producción no hay que borrar ninguna rama.
5. **Desvíos del diseño que este plan toma (avisar si no se aceptan):**
   - El teléfono vacío se acepta fuera de contra entrega (lo quita de los dos lugares); el diseño dice «10 dígitos» sin esa excepción. Hoy `crear_pedido` lo deja vacío en transferencia, y exigirlo impediría corregir solo la calle de esos pedidos.
   - «Quién recibe» es obligatorio (además de la calle, la ciudad y el CP): el detalle y el correo lo muestran.
   - El aviso no se encola con `_aviso_seguridad` (su clave es por segundo y dos correcciones seguidas perderían el segundo correo): usa `_encolar_aviso` con la clave por `auditoria_id`, y descarta el `envio_corregido` que siguiera pendiente (`reemplazado`).
   - El `render` del aviso no lleva la dirección (regla de la bandeja): el trabajador la lee de la bitácora al enviar (`conEntregaCorregida`), como el faltante y la pena.
   - `render = null` se pone en todos los avisos pendientes del pedido (para la clienta y para la tienda).
   - Los textos de los códigos nuevos llevan punto final; `DIRECCION_REQUERIDA` y `CONTRA_ENTREGA_FUERA_ZONA` tienen texto propio en el panel (`mensajeEntregaPanel`).
   - «Mi pedido» por enlace no muestra la calle (solo con sesión): la E2E revisa quién recibe, la ciudad y el CP. «Mis direcciones» no se prueba aparte: la función no toca esa tabla.
   - El respaldo de los 4 depósitos se hace con `BUCKETS` en el script de hoy, no con un script nuevo.
6. **Comandos con la suite encendida**: `CRON_SECRET=desechable-0052` es un valor de prueba, no un secreto. Nunca quites `RESEND_API_KEY=` de la orden: sin eso, la E2E del correo se salta (para no mandar correos de verdad).
7. **Commits:** uno por tarea (1–9 y el Paso 3 de la 12), con `git add` de rutas explícitas desde `.worktrees/fase7a`; la 10, la 11 y el resto de la 12 no tienen commit (fuera de git). Nada se fusiona: el merge lo hace el usuario con `mejoras-panel.sh` (escribe FUSIONAR).
8. **La 0051 desde D3 (revisado en la tarea A de la Parte 1, 2026-12-24).** La 0051 ya no son solo las tres funciones del buscador: desde `644cab2` también trae «Enviados sin entregar» con una sola regla (§4 `_enviados_sin_entregar()`, §5 `enviados_sin_entregar_panel()` y §6 `tareas_hoy`, la de la 0049 con esa cola leyendo §4), y su reversa devuelve `tareas_hoy` a la de la 0049. Lo que este plan da por hecho de la 0051 sigue igual: la guarda de cadena y la previa a de la §0052 usan `buscar_pedidos_panel(text,integer)`, que la 0051 sigue creando; la previa b espera `0051`; la §0052 va después de la §0051 y antes de `## Etapa B`; `aplicar-0051.sh` tiene la forma de `aplicar-0050.sh` (su `funciones.md5` trae seis funciones, que no tocan las huellas de la 0052); y en los ensayos, después de la reversa de la 0051 la huella de `public` vuelve a la de antes, porque `tareas_hoy` regresa literal. Lo único que cambió aquí: la línea de `corregir_correo_pedido` en `src/types/supabase.ts` (2842, antes 2833) y la regresión de la Tarea 10, Paso 2 (`sin0050` corre antes `sin0051`; se suman las pruebas de la 0051).
9. **D1 y D2 (cierre anterior, revisados): no cambian nada de este plan.** D1 (`d500599`): con sesión, `/login` y `/registro` llevan al personal activo a `/panel` (antes, a `/cuenta`). La E2E de la Tarea 9 usa la sesión compartida de la administradora para `page` y abre un contexto nuevo para la auxiliar (`nuevoContexto` + `entrarPorPantalla`, que abre `/login` sin sesión), así que no lo toca. Si una prueba nueva cambiara de usuario en un contexto que ya tiene sesión, no llames otra vez a `entrarPorPantalla`: `/login` la manda a `/panel` sin formulario y el helper fallaría por tiempo al buscar «Correo»; abre otro contexto. D2 (`557a257`): guardar un producto en el panel rechaza dos variantes con la misma talla y el mismo color (`validarProducto`, sin migración); este plan no guarda productos desde el panel y `crearVariante` siembra directo en la base, así que no aplica.
10. **La matriz y `reubicar-por-titulo.py`.** El script mueve cada referencia de un archivo que cambió desde `BASE` como si estuviera en `BASE`: si alguien movió otras pruebas referenciadas después de la Tarea 1 y ya las puso al día, las movería mal sin que el verificador lo vea. Por eso la Tarea 10, Paso 5, no escribe si sale un `MUEVE` de otro archivo o un `SIN` (en la Parte 1, con `09b5ee1` de base, movía mal `F13/4`).
