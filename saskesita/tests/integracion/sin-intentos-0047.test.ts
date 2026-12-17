/**
 * B3 T1 · Cimientos de «sin intentos» (A/H3; T&C 4.5): la 0047 §1.
 *
 * - `pagos.clienta_escribio_en`: la marca «Me escribió a tiempo» (D3). Nace null.
 * - `plazos.sin_intentos_espera_horas = 72`: tras el último rechazo, la tienda
 *   espera 72 h más antes de cancelar sola (D2).
 * - `_pago_sin_subida(pago)`: la clienta ya no puede subir otro comprobante a ese
 *   pago (espejo del LIMITE_COMPROBANTES de `_pago_subible`): 3 rondas rechazadas
 *   que no son «monto incompleto», u 8 comprobantes en total.
 *
 * B3 T2 · Tras 3 rechazos (u 8 comprobantes) la clienta ya no puede subir, pero
 * la administradora adjunta desde el panel el comprobante bueno que le llegó tras
 * hablar con ella (T&C 4.5; V4). El tope de 3 en revisión sigue para todos.
 *
 * Siembra con pedidos reales y rechaza como la auxiliar. Se SALTA sin Supabase
 * local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { adjuntarArchivo, PNG_1X1 } from "../helpers/panel-cobro";
import { conComprobante, pedidoConToken, rpcServidor, type PedidoConToken } from "../helpers/pedido-confiable";
import { pagoDe, pedidoDe, pedir, rondaDe, sql } from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("0047 §1 · marca, espera y _pago_sin_subida", () => {
  let aux: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    aux = await crearAdmin("auxiliar");
  }, 120_000);

  /** Archivos que el panel subió al bucket: se borran al terminar. */
  const subidos: string[] = [];

  afterAll(async () => {
    if (subidos.length) await admin().storage.from("comprobantes").remove(subidos);
    await limpiarTodo();
  }, 120_000);

  async function nuevoPedido() {
    const v = await crearVariante({ precio: 400, stock: 5 });
    return pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
  }

  async function sinSubida(pagoId: string): Promise<boolean> {
    const [r] = await sql<{ s: boolean }>("select public._pago_sin_subida($1) as s", [pagoId]);
    return r.s;
  }

  /** Sube `n` comprobantes (una ronda) y la rechaza como la auxiliar. */
  async function rondaRechazada(pagoId: string, tipo: "otro" | "monto_incompleto", n = 1) {
    for (let i = 0; i < n; i++) await conComprobante(pagoId);
    const r = await aux.sb.rpc("rechazar_revision", {
      p_pago_id: pagoId,
      p_comprobante_ids: await rondaDe(pagoId),
      p_motivo: tipo === "otro" ? "No aparece en nuestra cuenta" : "Llegaron $300 de $400",
      p_tipo: tipo,
      p_faltante: tipo === "monto_incompleto" ? 100 : null,
    });
    expect(r.error, r.error?.message).toBeNull();
  }

  it("pagos.clienta_escribio_en existe y nace null en un pedido nuevo", async () => {
    const p = await nuevoPedido();
    expect(await pagoDe(p.pagoId)).toHaveProperty("clienta_escribio_en", null);
  });

  it("plazos.sin_intentos_espera_horas vale 72", async () => {
    const [r] = await sql<{ h: string | null }>(
      "select valor->>'sin_intentos_espera_horas' as h from public.configuracion where clave = 'plazos'",
    );
    expect(r.h).toBe("72");
  });

  it("_pago_sin_subida: false con 0, 1 y 2 rondas rechazadas; true con la 3.ª de tipo «otro»", async () => {
    const p = await nuevoPedido();
    expect(await sinSubida(p.pagoId), "0 rechazos").toBe(false);
    await rondaRechazada(p.pagoId, "otro");
    expect(await sinSubida(p.pagoId), "1 rechazo").toBe(false);
    await rondaRechazada(p.pagoId, "otro");
    expect(await sinSubida(p.pagoId), "2 rechazos").toBe(false);
    await rondaRechazada(p.pagoId, "otro");
    expect(await sinSubida(p.pagoId), "3 rechazos «otro»").toBe(true);
  });

  it("_pago_sin_subida: false con 3 rondas de «monto incompleto» (no gastan intento)", async () => {
    const p = await nuevoPedido();
    for (let i = 0; i < 3; i++) await rondaRechazada(p.pagoId, "monto_incompleto");
    expect(await sinSubida(p.pagoId)).toBe(false);
  });

  it("_pago_sin_subida: true con 8 comprobantes, aunque ninguno gastó intento", async () => {
    const p = await nuevoPedido();
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await conComprobante(p.pagoId);
    expect(await sinSubida(p.pagoId), "7 comprobantes").toBe(false);
    await conComprobante(p.pagoId);
    expect(await sinSubida(p.pagoId), "8 comprobantes").toBe(true);
  });

  // ── T2 · tras 3 rechazos, la administradora adjunta desde el panel (V4) ──

  /** Adjunta un PNG desde el panel como la auxiliar (Storage + adjuntar_comprobante_panel). */
  async function adjuntarDelPanel(p: PedidoConToken): Promise<void> {
    subidos.push(await adjuntarArchivo(aux, { ...p, respuesta: {} }, PNG_1X1, "image/png", "png"));
  }

  it("tras 3 rechazos la clienta ya no puede subir; el panel sí, y el pedido se puede aprobar", async () => {
    const p = await pedidoConToken();
    for (let i = 0; i < 3; i++) await rondaRechazada(p.pagoId, "otro");

    expect(
      await rpcServidor("autorizar_subida_comprobante", {
        p_numero: p.numero,
        p_token: p.token,
        p_auth_uid: null,
        p_mime: "image/png",
        p_tamano: PNG_1X1.length,
        p_modo: "agregar",
        p_reemplaza_id: null,
      }),
      "la clienta ya gastó sus 3 intentos",
    ).toEqual({ ok: false, error: "LIMITE_COMPROBANTES" });

    await adjuntarDelPanel(p);

    const [c] = await sql<{ origen: string; ronda: number; estado_revision: string }>(
      `select origen, ronda, estado_revision from public.comprobantes
        where pago_id = $1 and estado_revision = 'en_revision'`,
      [p.pagoId],
    );
    expect(c).toEqual({ origen: "panel", ronda: 4, estado_revision: "en_revision" });
    expect(await pedidoDe(p.id)).toHaveProperty("estado", "por_validar");
    const avisos = await sql<{ tipo: string; clave_idem: string }>(
      `select tipo, clave_idem from public.avisos
        where pedido_id = $1 and tipo in ('comprobante_recibido', 'tienda_comprobante')
          and datos->>'ronda' = '4'
        order by tipo`,
      [p.id],
    );
    expect(avisos).toEqual([
      { tipo: "comprobante_recibido", clave_idem: `comp:${p.pagoId}:4` },
      { tipo: "tienda_comprobante", clave_idem: `tienda_comp:${p.pagoId}:4` },
    ]);

    const pago = await pagoDe(p.pagoId);
    const r = await aux.sb.rpc("aprobar_revision", {
      p_pago_id: p.pagoId,
      p_comprobante_ids: await rondaDe(p.pagoId),
      p_monto_recibido: pago.monto,
      p_referencia: null,
    });
    expect(r.error, r.error?.message).toBeNull();
    expect(await pedidoDe(p.id)).toHaveProperty("estado", "pagado");
  });

  it("con 8 comprobantes el panel también adjunta; el tope de 3 en revisión sigue para todos", async () => {
    const p = await pedidoConToken();
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await rondaRechazada(p.pagoId, "monto_incompleto", 3);
    await rondaRechazada(p.pagoId, "monto_incompleto", 2);
    expect(await sinSubida(p.pagoId), "8 comprobantes").toBe(true);

    await adjuntarDelPanel(p);
    await adjuntarDelPanel(p);
    await adjuntarDelPanel(p);
    expect(await rondaDe(p.pagoId), "3 en revisión").toHaveLength(3);

    await expect(adjuntarDelPanel(p), "el 4.º en revisión, ni desde el panel").rejects.toThrow(
      /LIMITE_COMPROBANTES/,
    );
  });
});
