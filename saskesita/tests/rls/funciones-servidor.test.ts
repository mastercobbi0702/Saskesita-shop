/**
 * RLS · catálogo de funciones de servidor (fase 3c; spec §12 «RLS · Catálogo»).
 *
 * Ninguna función que reciba un token, un uid o un código (p_token, p_auth_uid,
 * p_codigo), ni ninguna marcada de servidor en el mapa de la fase 3 (§3.3
 * «Servidor [S]»), la ejecutan anon ni authenticated; service_role sí. Los
 * helpers internos (`_…`) tampoco. Las de panel de 3c sí son de authenticated
 * (revisan el rol adentro). Se SALTA sin Supabase local.
 */
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonimo, crearUsuario } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

const SERVIDOR_3C = [
  "abrir_acceso", "registrar_acceso_aviso", "revocar_acceso", "rotar_accesos",
  "reenviar_enlace_vencido", "solicitar_codigo", "marcar_envio_codigo", "canjear_codigo",
  "mi_pedido", "contexto_subida", "autorizar_subida_comprobante", "registrar_comprobante",
  "subidas_huerfanas", "anunciar_enlaces_pedidos_abiertos",
];
/** Las de servidor de 3d y 3e (mapa §3.3): se revisan en cuanto existan. */
const SERVIDOR_OTROS = [
  "pedir_envio_existencia", "solicitar_codigo_confirmacion", "elegir_compensacion",
  "reclamar_credito_pendiente", "solicitar_codigo_cancelacion", "cancelar_por_clienta",
  "solicitar_devolucion", "confirmar_recibido",
];
/** Las 7 de servidor de 3e (mapa §3.3); si una tarea posterior suma una [S], va aquí y en compensaciones-roles.test.ts. */
const SERVIDOR_3E = [
  "solicitar_codigo_cancelacion", "cancelar_por_clienta", "solicitar_devolucion", "confirmar_recibido",
  "solicitar_codigo_confirmacion", "elegir_compensacion", "reclamar_credito_pendiente",
];
/** Las 3 de servidor de 3f (mapa §3.3); programar_recordatorios es [C] pero conserva service_role (enmienda 2). */
const SERVIDOR_3F = ["tomar_avisos", "marcar_aviso", "programar_recordatorios"];
const PANEL_3C = ["reenviar_enlace_pedido", "corregir_correo_pedido", "corregir_envio_pedido"];
/** previsualizar_cupon(p_codigo, …) es pública por diseño (0025): su p_codigo es un cupón, no un código de acceso. */
const PUBLICAS_CON_P_CODIGO = ["previsualizar_cupon"];

interface Fila {
  firma: string;
  anon: boolean;
  autenticada: boolean;
  servidor: boolean;
}

const PRIVILEGIOS = `
  select p.oid::regprocedure::text as firma,
         has_function_privilege('anon', p.oid, 'execute') as anon,
         has_function_privilege('authenticated', p.oid, 'execute') as autenticada,
         has_function_privilege('service_role', p.oid, 'execute') as servidor
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace`;

describe.skipIf(!HAY_DB)("RLS · catálogo de funciones de servidor (fase 3c)", () => {
  const c = new Client({ connectionString: DB_URL });

  beforeAll(async () => {
    await c.connect();
  });

  afterAll(async () => {
    await c.end();
    await limpiarTodo();
  }, 120_000);

  it("existen las 14 funciones de servidor de 3c", async () => {
    const { rows } = await c.query<{ proname: string }>(
      "select distinct proname from pg_proc where pronamespace = 'public'::regnamespace and proname = any($1)",
      [SERVIDOR_3C],
    );
    expect(rows.map((r) => r.proname).sort()).toEqual([...SERVIDOR_3C].sort());
  });

  // El conteo de abajo cubre 3c, 3d, 3e y 3f.
  it("existe la de servidor de 3d (pedir_envio_existencia) con ese nombre", async () => {
    const { rows } = await c.query<{ proname: string }>(
      "select proname from pg_proc where pronamespace = 'public'::regnamespace and proname = 'pedir_envio_existencia'",
    );
    expect(rows).toHaveLength(1);
  });

  it("existen las 7 de servidor de 3e con ese nombre", async () => {
    const { rows } = await c.query<{ proname: string }>(
      "select distinct proname from pg_proc where pronamespace = 'public'::regnamespace and proname = any($1)",
      [SERVIDOR_3E],
    );
    expect(rows.map((r) => r.proname).sort()).toEqual([...SERVIDOR_3E].sort());
  });

  it("existen las 3 de servidor de 3f con ese nombre", async () => {
    const { rows } = await c.query<{ proname: string }>(
      "select distinct proname from pg_proc where pronamespace = 'public'::regnamespace and proname = any($1)",
      [SERVIDOR_3F],
    );
    expect(rows.map((r) => r.proname).sort()).toEqual([...SERVIDOR_3F].sort());
  });

  it("las de servidor: ni anon ni authenticated; service_role sí", async () => {
    const { rows } = await c.query<Fila>(`${PRIVILEGIOS} and p.proname = any($1)`, [
      [...SERVIDOR_3C, ...SERVIDOR_OTROS, ...SERVIDOR_3F],
    ]);
    // 14 de 3c + pedir_envio_existencia (3d) + 7 de 3e + 3 de 3f = 25: un nombre mal escrito baja la cuenta.
    expect(rows.length).toBeGreaterThanOrEqual(SERVIDOR_3C.length + 1 + SERVIDOR_3E.length + SERVIDOR_3F.length);
    expect(rows.filter((r) => r.anon || r.autenticada || !r.servidor)).toEqual([]);
  });

  it("ninguna función con p_token, p_auth_uid o p_codigo la ejecutan anon ni authenticated", async () => {
    const { rows } = await c.query<Fila>(
      `${PRIVILEGIOS} and p.proargnames && array['p_token','p_auth_uid','p_codigo']::text[]
          and p.proname <> all($1)`,
      [PUBLICAS_CON_P_CODIGO],
    );
    // 9 de 3c más _acceso_pedido (3a).
    expect(rows.length).toBeGreaterThanOrEqual(10);
    expect(rows.filter((r) => r.anon || r.autenticada)).toEqual([]);
  });

  it("ningún helper interno (_…) lo ejecutan anon ni authenticated", async () => {
    const { rows } = await c.query<Fila>(`${PRIVILEGIOS} and left(p.proname, 1) = '_'`);
    // 11 de 3c, más los de 3a y 3b.
    expect(rows.length).toBeGreaterThanOrEqual(11);
    expect(rows.filter((r) => r.anon || r.autenticada)).toEqual([]);
  });

  it("las de panel de 3c: authenticated sí (revisan el rol adentro); anon no", async () => {
    const { rows } = await c.query<Fila>(`${PRIVILEGIOS} and p.proname = any($1)`, [PANEL_3C]);
    expect(rows).toHaveLength(3);
    expect(rows.filter((r) => r.anon || !r.autenticada)).toEqual([]);
  });

  it("por la API, anon y una clienta con sesión reciben permission denied", async () => {
    const anon = await anonimo().rpc("mi_pedido", {
      p_numero: "SK-00001",
      p_token: "skp_x",
      p_auth_uid: null,
    });
    expect(anon.error?.message ?? "").toMatch(/permission denied/i);
    const u = await crearUsuario();
    const r = await u.sb.rpc("abrir_acceso", { p_token: "skp_x" });
    expect(r.error?.message ?? "").toMatch(/permission denied/i);
  }, 60_000);
});
