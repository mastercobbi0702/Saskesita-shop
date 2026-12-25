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
    const llamadas = [
      ["buscar_pedidos_panel", await sb.rpc("buscar_pedidos_panel", { p_q: `rls ${L}` })],
      ["buscar_clientas_panel", await sb.rpc("buscar_clientas_panel", { p_q: clienta.email })],
      ["pedidos_de_clienta_panel", await sb.rpc("pedidos_de_clienta_panel", { p_cliente_id: clienta.clienteId })],
    ] as const;
    for (const [funcion, r] of llamadas) {
      expect(r.error?.code, funcion).toBe("42501");
      // Negado en la función misma: con un permiso de más, el anónimo topa después con una que llama por
      // dentro (es_personal) y el 42501 nombraría a esa.
      expect(r.error?.message ?? "", funcion).toMatch(new RegExp(`permission denied for function ${funcion}\\b`, "i"));
    }
  });
});
