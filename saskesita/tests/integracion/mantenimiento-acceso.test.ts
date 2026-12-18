/**
 * Fase 3c · Mantenimiento del enlace y de la subida (0036 §C).
 *
 * subidas_huerfanas: solo `pedidos/`, objetos sin fila con esa ruta; con más
 * del tope, vacío y una alerta. anunciar_enlaces_pedidos_abiertos: un
 * enlace_pedido por pedido abierto, idempotente, y solo con la tienda
 * encendida. Esta última se prueba dentro de una transacción que se deshace
 * (`enTransaccion`), para no encolar avisos a pedidos de otros archivos de
 * prueba ni dejar encendida la tienda. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import {
  borrarSubidasDePrueba,
  enTransaccion,
  errorSql,
  pedidoConToken,
  rpcServidor,
  subirComprobanteDePrueba,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { CAUSA_PRUEBA } from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();
const DB = admin();

interface Huerfanas {
  rutas: string[];
  alerta: string | null;
}

describe.skipIf(!HAY_DB)("Mantenimiento: huérfanos y anuncio de enlaces (0036 §C)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);

  afterAll(async () => {
    await borrarSubidasDePrueba();
    await limpiarTodo();
  }, 120_000);

  it("subidas_huerfanas lista lo de pedidos/ sin fila, nunca lo registrado ni lo de otra carpeta", async () => {
    const p = await pedidoConToken();
    const registrado = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
    const r = await rpcServidor<{ ok: boolean }>("registrar_comprobante", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: null,
      p_ruta: registrado.ruta, p_sha256: registrado.sha256, p_modo: "agregar", p_reemplaza_id: null,
    });
    expect(r.ok).toBe(true);
    const huerfano = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
    const fuera = await subirComprobanteDePrueba({
      pedidoId: p.id,
      pagoId: p.pagoId,
      ruta: `pruebas-huerfanos/${MARCA}/suelto.png`,
    });

    const todo = await rpcServidor<Huerfanas>("subidas_huerfanas", { p_dias: 0, p_tope: 100_000 });
    expect(todo.alerta).toBeNull();
    expect(todo.rutas).toContain(huerfano.ruta);
    expect(todo.rutas).not.toContain(registrado.ruta);
    expect(todo.rutas).not.toContain(fuera.ruta);

    const viejos = await rpcServidor<Huerfanas>("subidas_huerfanas", { p_dias: 7, p_tope: 100_000 });
    expect(viejos.rutas, "un archivo de hoy no es huérfano con 7 días").not.toContain(huerfano.ruta);
  }, 60_000);

  it("con más huérfanos que el tope devuelve vacío y una alerta", async () => {
    const p = await pedidoConToken();
    await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
    const r = await rpcServidor<Huerfanas>("subidas_huerfanas", { p_dias: 0, p_tope: 0 });
    expect(r.rutas).toEqual([]);
    expect(r.alerta).toMatch(/huérfanos/);
  }, 60_000);

  it("anunciar_enlaces_pedidos_abiertos encola un enlace por pedido abierto, una sola vez", async () => {
    const abierto = await pedidoConToken();
    const cancelado = await pedidoConToken();
    const c0 = await jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: cancelado.id,
      p_motivo: CAUSA_PRUEBA,
    });
    expect(c0.error, c0.error?.message).toBeNull();
    const { data: ped } = await DB.from("pedidos").select("creado_en").eq("id", abierto.id).single();

    await enTransaccion(async (c) => {
      const apagada = await errorSql(c, "select public.anunciar_enlaces_pedidos_abiertos($1)", [ped!.creado_en]);
      expect(apagada, "con la tienda apagada no anuncia").toContain("PEDIDO_CONFIABLE_INACTIVO");

      // Solo dentro de esta transacción: la tienda encendida.
      await c.query(
        `update public.configuracion set valor = jsonb_set(valor, '{activo}', 'true')
          where clave = 'pedido_confiable'`,
      );
      const n1 = Number((await c.query<{ n: number }>(
        "select public.anunciar_enlaces_pedidos_abiertos($1) as n", [ped!.creado_en],
      )).rows[0].n);
      expect(n1).toBeGreaterThanOrEqual(1);

      const deAbierto = await c.query<{ clave_idem: string }>(
        "select clave_idem from public.avisos where pedido_id = $1 and tipo = 'enlace_pedido'", [abierto.id],
      );
      expect(deAbierto.rows).toHaveLength(1);
      expect(deAbierto.rows[0].clave_idem).toMatch(new RegExp(`^seg:${abierto.id}:enlace_pedido:\\d+$`));
      const deCancelado = await c.query(
        "select 1 from public.avisos where pedido_id = $1 and tipo = 'enlace_pedido'", [cancelado.id],
      );
      expect(deCancelado.rows).toHaveLength(0);

      // Otras suites crean pedidos y emiten avisos de seguridad en paralelo (con el
      // mismo epoch si caen en el mismo segundo): n2 puede no ser 0, y solo cuentan
      // las filas de esta transacción (creado_en = now()) con la clave de este corte.
      const conCorte = async () =>
        Number((await c.query<{ n: string }>(
          `select count(*) as n from public.avisos
            where creado_en = now()
              and clave_idem like '%:enlace_pedido:' || floor(extract(epoch from $1::timestamptz))::bigint`,
          [ped!.creado_en],
        )).rows[0].n);
      const antes = await conCorte();
      expect(antes).toBe(n1);
      const n2 = Number((await c.query<{ n: number }>(
        "select public.anunciar_enlaces_pedidos_abiertos($1) as n", [ped!.creado_en],
      )).rows[0].n);
      expect(n2, "solo cuenta los avisos nuevos").toBe((await conCorte()) - antes);
      const otraVez = await c.query(
        "select 1 from public.avisos where pedido_id = $1 and tipo = 'enlace_pedido'", [abierto.id],
      );
      expect(otraVez.rows, "idempotente").toHaveLength(1);
    });
  }, 60_000);
});
