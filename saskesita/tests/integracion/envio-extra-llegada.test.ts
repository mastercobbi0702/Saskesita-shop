/**
 * 3k · Aprobar el cargo de «envío extra» cuya ronda quedó abierta durante la llegada
 * (pendiente 3i n.º 10).
 *
 * La llegada no cierra un cargo con una ronda en revisión (_cerrar_envio_extra). Si
 * luego se aprueba esa ronda, el envío aparte ya no se presta: lo de existencia NO
 * queda «listo para enviar» y nace la compensación envio_no_prestado (sin bono, por el
 * monto del cargo). Contra-prueba: sin llegar la preventa, queda listo y no hay
 * compensación. Lo mismo si lo que pasó durante la ronda fue que la clienta canceló la
 * preventa.
 *
 * El hueco que aparenta aprobar_revision (fija existencia_lista_envio_en sin condición) lo
 * cierra trg_pedidos_existencia_lista (0036 §D, BEFORE UPDATE): sin él, los dos primeros
 * casos fallan; por eso 3k no agrega §H. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { pagar, pedir } from "../helpers/compensaciones";
import { conComprobante } from "../helpers/pedido-confiable";
import { avisosDePedido, compensacionesDe, pagoDe, pedidoDe, rondaDe, type Fila } from "../helpers/pedido-y-pago";
import { atrasar, datos, pagosDe, preventaVerificada, type PedidoPreventa } from "../helpers/preventas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("3k · aprobar_revision sobre el cargo de envío extra tras la llegada", () => {
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    auxiliar = await crearAdmin("auxiliar");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Mixto atrasado con el cargo de envío extra ya pedido y su comprobante en revisión. */
  async function cargoEnRevision(): Promise<{ p: PedidoPreventa; cargo: string }> {
    const p = await preventaVerificada(jefa, [{ precio: 300 }, { precio: 1000, preventa: true }]);
    await atrasar([p.itemIds[1]], 1);
    const r = datos<Fila>(
      await admin().rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    const cargo = r.pago_id as string;
    await conComprobante(cargo);
    return { p, cargo };
  }
  const aprobar = async (cargo: string) =>
    auxiliar.sb.rpc("aprobar_revision", {
      p_pago_id: cargo,
      p_comprobante_ids: await rondaDe(cargo),
      p_monto_recibido: Number((await pagoDe(cargo)).monto),
      p_referencia: null,
    });

  it("con la preventa ya llegada: el cargo se aprueba, lo de existencia NO queda listo y se compensa el envío (envio_no_prestado)", async () => {
    const { p, cargo } = await cargoEnRevision();
    // La ronda abierta impide que la llegada cierre el cargo (_cerrar_envio_extra).
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    expect((await pagosDe(p.id, "envio_extra"))[0].cerrado_en, "la llegada no lo cerró").toBeNull();
    const monto = Number((await pagoDe(cargo)).monto);

    const r = await aprobar(cargo);

    expect(r.error, r.error?.message).toBeNull();
    expect((await pagoDe(cargo)).estado).toBe("aprobado");
    expect((await pedidoDe(p.id)).existencia_lista_envio_en, "el envío aparte ya no se presta").toBeNull();
    const comps = (await compensacionesDe(p.id)).filter((c) => c.causa === "envio_no_prestado");
    expect(comps).toHaveLength(1);
    expect(comps[0]).toMatchObject({ pago_id: cargo, estado: "esperando_eleccion" });
    expect(Number(comps[0].monto_de_pago)).toBe(monto);
    expect(Number(comps[0].bono_pct ?? 0)).toBe(0);
    const avisos = (await avisosDePedido(p.id)).filter((a) => a.tipo === "compensacion_ofrecida");
    expect(avisos.map((a) => a.clave_idem)).toContain(`comp_of:${comps[0].id}`);
  }, 120_000);

  it("contra-prueba: con la preventa sin llegar queda listo para enviar y no hay compensación", async () => {
    const { p, cargo } = await cargoEnRevision();

    const r = await aprobar(cargo);

    expect(r.error, r.error?.message).toBeNull();
    expect((await pagoDe(cargo)).estado).toBe("aprobado");
    expect((await pedidoDe(p.id)).existencia_lista_envio_en).not.toBeNull();
    expect((await compensacionesDe(p.id)).filter((c) => c.causa === "envio_no_prestado")).toHaveLength(0);
  }, 120_000);

  it("con la preventa cancelada por la clienta durante la ronda: tampoco queda listo y se compensa el envío", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta: u });
    await pagar(jefa, p.pagoId);
    await atrasar([p.itemIds[1]], 1);
    const cargo = datos<Fila>(
      await admin().rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    ).pago_id as string;
    await conComprobante(cargo);
    datos(
      await admin().rpc("cancelar_por_clienta", {
        p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_codigo: null, p_item_ids: [p.itemIds[1]],
      }),
    );
    expect((await pagosDe(p.id, "envio_extra"))[0].cerrado_en, "la cancelación no lo cerró").toBeNull();

    const r = await aprobar(cargo);

    expect(r.error, r.error?.message).toBeNull();
    expect((await pedidoDe(p.id)).existencia_lista_envio_en).toBeNull();
    const comps = (await compensacionesDe(p.id)).filter((c) => c.causa === "envio_no_prestado");
    expect(comps).toHaveLength(1);
    expect(comps[0]).toMatchObject({ pago_id: cargo, estado: "esperando_eleccion" });
  }, 120_000);
});
