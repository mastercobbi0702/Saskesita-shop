/**
 * 3a · Triggers de comprobantes (spec pedido confiable §1.3 y §2.1, triggers
 * 1–3) y la vía vieja de subida que sigue viva hasta la activación (§11
 * «Ventana»). Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import {
  avisosDe,
  comoPostgres,
  comoUsuario,
  conComprobante,
  consultaPg,
  crearPedidoPrueba,
  enTransaccion,
  errorSql,
  type PedidoPrueba,
  rpcComoPersonal,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
/** Avisos que `crear_pedido` encola al crear (3b); no son parte de lo que estas pruebas miden. */
const CREACION = ["pedido_recibido", "tienda_pedido_nuevo"];

describe.skipIf(!HAY_DB)("3a · triggers de comprobantes y vía vieja", () => {
  let jefa: UsuarioPrueba;
  let clienta: UsuarioPrueba;
  let preventa: PedidoPrueba;
  const subidos: string[] = [];

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    clienta = await crearUsuario();
    preventa = await crearPedidoPrueba({ cliente: clienta, preventa: true, precio: 1000 });
    await conComprobante(preventa.pagoId);
    expect((await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: preventa.pagoId, aprobar: true })).error).toBeNull();
  }, 120_000);

  afterAll(async () => {
    if (subidos.length) await admin().storage.from("comprobantes").remove(subidos);
    await limpiarTodo();
  }, 120_000);

  /**
   * La subida de la cuenta de hoy: Storage con la sesión de `u` y luego el INSERT
   * como authenticated. Cada prueba usa su propia clienta: crear_pedido (0034)
   * no deja más de 3 pedidos abiertos por correo.
   */
  async function subirVieja(u: UsuarioPrueba, p: PedidoPrueba, extra: Record<string, unknown> = {}, subir = true) {
    const ruta = `${u.userId}/${p.pagoId}-${Date.now()}-${subidos.length}.png`;
    if (subir) {
      const s = await u.sb.storage
        .from("comprobantes")
        .upload(ruta, new Blob([PNG], { type: "image/png" }), { contentType: "image/png" });
      expect(s.error, s.error?.message).toBeNull();
      subidos.push(ruta);
    }
    return u.sb
      .from("comprobantes")
      .insert({ pago_id: p.pagoId, archivo_url: ruta, ...extra })
      .select("id, origen, nota, estado_revision, ronda, subido_por")
      .single();
  }

  async function cancelarComo(p: PedidoPrueba, origen: string, haceDias: number) {
    const { error } = await admin()
      .from("pedidos")
      .update({
        estado: "cancelado",
        cancelado_origen: origen,
        cancelado_en: new Date(Date.now() - haceDias * 86_400_000).toISOString(),
      })
      .eq("id", p.id);
    expect(error, error?.message).toBeNull();
  }

  it("vía vieja: origen 'cuenta' sin nota, el pedido pasa a por_validar y hay un aviso por ronda", async () => {
    const u = await crearUsuario();
    const p = await crearPedidoPrueba({ cliente: u });
    // 3b hará nacer la transferencia en pendiente_pago; aquí se fuerza ese estado.
    expect((await admin().from("pedidos").update({ estado: "pendiente_pago" }).eq("id", p.id)).error).toBeNull();

    const r = await subirVieja(u, p, { nota: "me la salto", origen: "panel" });
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({
      origen: "cuenta",
      nota: null,
      estado_revision: "en_revision",
      ronda: 1,
      subido_por: u.userId,
    });
    const [ped] = await consultaPg<{ estado: string }>("select estado from public.pedidos where id = $1", [p.id]);
    expect(ped.estado).toBe("por_validar");

    expect((await subirVieja(u, p)).data?.ronda, "misma ronda").toBe(1);
    // 3b: crear_pedido ya encola sus dos avisos de creación; aquí solo cuentan los del comprobante.
    const avisos = (await avisosDe(p.id)).filter((a) => !CREACION.includes(String(a.tipo)));
    expect(avisos.map((a) => [a.tipo, a.para, a.clave_idem, a.ultimo_error])).toEqual([
      ["comprobante_recibido", "clienta", `comp:${p.pagoId}:1`, "inactivo"],
      ["tienda_comprobante", "tienda", `tienda_comp:${p.pagoId}:1`, "inactivo"],
    ]);
    expect(avisos[0].datos).toEqual({ pago_id: p.pagoId, ronda: 1 });
  });

  it("vía vieja: sin el archivo en Storage o fuera de su carpeta → RUTA_INVALIDA", async () => {
    const u = await crearUsuario();
    const p = await crearPedidoPrueba({ cliente: u });
    const sinArchivo = await subirVieja(u, p, {}, false);
    expect(sinArchivo.error?.message ?? "").toContain("RUTA_INVALIDA");
    const ajena = await u.sb.from("comprobantes").insert({ pago_id: p.pagoId, archivo_url: "otra/x.png" });
    expect(ajena.error?.message ?? "").toContain("RUTA_INVALIDA");
  });

  it("solo pagos de transferencia pendientes y sin cerrar → PAGO_NO_ACEPTA_COMPROBANTE", async () => {
    const ce = await crearPedidoPrueba({ metodo: "contra_entrega" });
    const abierto = await crearPedidoPrueba();
    await enTransaccion(async (c) => {
      const ins = (pago: string, n: number) =>
        errorSql(c, "insert into public.comprobantes (pago_id, archivo_url) values ($1, $2)", [
          pago,
          `cerrado/${pago}-${n}.png`,
        ]);
      expect(await ins(ce.pagoId, 1)).toMatch(/PAGO_NO_ACEPTA_COMPROBANTE/);
      expect(await ins(preventa.pagoId, 2), "pago ya aprobado").toMatch(/PAGO_NO_ACEPTA_COMPROBANTE/);
      await c.query("update public.pagos set cerrado_en = now(), cerrado_motivo = 'sistema' where id = $1", [
        abierto.pagoId,
      ]);
      expect(await ins(abierto.pagoId, 3), "pago cerrado").toMatch(/PAGO_NO_ACEPTA_COMPROBANTE/);
    });
  });

  it("topes: 3 en revisión, 8 en total y 3 rondas rechazadas (sin contar monto_incompleto)", async () => {
    const enRevision = await crearPedidoPrueba();
    const total = await crearPedidoPrueba();
    const rondas = await crearPedidoPrueba();
    await enTransaccion(async (c) => {
      let n = 0;
      const ins = (pago: string) =>
        c.query("insert into public.comprobantes (pago_id, archivo_url) values ($1, $2) returning ronda", [
          pago,
          `tope/${pago}-${n++}.png`,
        ]);
      const rechazar = (pago: string, tipo: string) =>
        c.query(
          `update public.comprobantes set estado_revision = 'rechazado', motivo_rechazo = 'No se lee el monto',
                  tipo_rechazo = $2, revisado_en = now()
            where pago_id = $1 and estado_revision = 'en_revision'`,
          [pago, tipo],
        );
      const limite = /LIMITE_COMPROBANTES/;

      for (let i = 0; i < 3; i++) await ins(enRevision.pagoId);
      expect(await errorSql(c, "insert into public.comprobantes (pago_id, archivo_url) values ($1, 'tope/x1.png')", [enRevision.pagoId])).toMatch(limite);

      for (const tipo of ["monto_incompleto", "monto_incompleto"]) {
        for (let i = 0; i < 3; i++) await ins(total.pagoId);
        await rechazar(total.pagoId, tipo);
      }
      await ins(total.pagoId);
      const ultima = await ins(total.pagoId);
      expect(ultima.rows[0].ronda, "tras dos rondas rechazadas, la tercera").toBe(3);
      expect(await errorSql(c, "insert into public.comprobantes (pago_id, archivo_url) values ($1, 'tope/x2.png')", [total.pagoId])).toMatch(limite);

      for (let r = 1; r <= 3; r++) {
        expect((await ins(rondas.pagoId)).rows[0].ronda).toBe(r);
        await rechazar(rondas.pagoId, "otro");
      }
      expect(await errorSql(c, "insert into public.comprobantes (pago_id, archivo_url) values ($1, 'tope/x3.png')", [rondas.pagoId])).toMatch(limite);
      await c.query("update public.comprobantes set tipo_rechazo = 'monto_incompleto' where pago_id = $1 and ronda = 2", [
        rondas.pagoId,
      ]);
      expect((await ins(rondas.pagoId)).rows[0].ronda, "monto_incompleto no consume intento").toBe(4);
    });
  });

  it("tardío: cancelado por plazo hace ≤ 7 días lo acepta; por el panel, hace 8 días o por la vía vieja con otro origen → PEDIDO_CERRADO", async () => {
    // Se crean y cancelan uno por uno: así la clienta nunca tiene más de un pedido abierto.
    const u = await crearUsuario();
    const crearCancelado = async (origen: string, haceDias: number) => {
      const p = await crearPedidoPrueba({ cliente: u });
      await cancelarComo(p, origen, haceDias);
      return p;
    };
    const plazo = await crearCancelado("plazo", 1);
    const panel = await crearCancelado("panel", 1);
    const viejo = await crearCancelado("plazo", 8);
    const proveedor = await crearCancelado("proveedor", 1);

    expect((await subirVieja(u, plazo)).error).toBeNull();
    // El `cancelado` de `cancelarComo` ya lo encola el trigger 7 (3f, `estado:*`): no es de este flujo.
    expect(
      (await avisosDe(plazo.id))
        .filter((a) => !CREACION.includes(String(a.tipo)) && !String(a.clave_idem).startsWith("estado:"))
        .map((a) => a.clave_idem),
    ).toEqual([
      `tardio:${plazo.pagoId}:1`,
      `tienda_comp:${plazo.pagoId}:1`,
    ]);
    for (const p of [panel, viejo, proveedor]) {
      expect((await subirVieja(u, p)).error?.message ?? "", p.numero).toContain("PEDIDO_CERRADO");
    }
    await enTransaccion(async (c) => {
      expect(
        await errorSql(c, "insert into public.comprobantes (pago_id, archivo_url) values ($1, $2)", [
          proveedor.pagoId,
          `tardio/${proveedor.pagoId}.png`,
        ]),
        "las RPC nuevas sí aceptan el tardío de proveedor",
      ).toBeNull();
      expect(
        await errorSql(
          c,
          "insert into public.comprobantes (pago_id, archivo_url, origen, nota) values ($1, null, 'panel', 'Lo vi en mi banco')",
          [panel.pagoId],
        ),
        "el panel adjunta en cualquier cancelado",
      ).toBeNull();
    });
  });

  it("el comprobante del saldo pasa la preventa a por_validar; el del envío extra no cambia el estado", async () => {
    for (const concepto of ["saldo", "envio_extra"]) {
      await enTransaccion(async (c) => {
        const pago = (
          await c.query(
            `insert into public.pagos (pedido_id, tipo, monto, estado, concepto)
             values ($1, 'transferencia_manual', 150, 'pendiente', $2) returning id`,
            [preventa.id, concepto],
          )
        ).rows[0].id;
        await c.query("insert into public.comprobantes (pago_id, archivo_url) values ($1, $2)", [
          pago,
          `${concepto}/${pago}.png`,
        ]);
        const { rows } = await c.query("select estado from public.pedidos where id = $1", [preventa.id]);
        expect(rows[0].estado, concepto).toBe(concepto === "saldo" ? "por_validar" : "preventa_anticipo");
      });
    }
  });

  it("inmutables: archivo, ronda y origen no cambian; un comprobante resuelto no vuelve a revisión", async () => {
    const p = await crearPedidoPrueba();
    await enTransaccion(async (c) => {
      const id = (
        await c.query("insert into public.comprobantes (pago_id, archivo_url) values ($1, $2) returning id", [
          p.pagoId,
          `inmutable/${p.pagoId}.png`,
        ])
      ).rows[0].id;
      const no = /TRANSICION_SOLO_POR_RPC/;
      expect(await errorSql(c, "update public.comprobantes set archivo_url = 'otro.png' where id = $1", [id])).toMatch(no);
      expect(await errorSql(c, "update public.comprobantes set ronda = 2 where id = $1", [id])).toMatch(no);
      expect(await errorSql(c, "update public.comprobantes set origen = 'panel' where id = $1", [id])).toMatch(no);
      expect(await errorSql(c, "update public.comprobantes set estado_revision = 'aceptado' where id = $1", [id])).toBeNull();
      expect(
        await errorSql(c, "update public.comprobantes set estado_revision = 'en_revision' where id = $1", [id]),
      ).toMatch(no);
    });
  });

  it("con saskesita.via_rpc = 'on' (las RPC de 3c) no aplica la vía vieja", async () => {
    const u = await crearUsuario();
    const p = await crearPedidoPrueba({ cliente: u });
    await enTransaccion(async (c) => {
      await comoUsuario(c, u.userId);
      await c.query("select set_config('saskesita.via_rpc', 'on', true)");
      await c.query(
        "insert into public.comprobantes (pago_id, archivo_url, origen, nota) values ($1, $2, 'enlace', 'por enlace')",
        [p.pagoId, `pedidos/${p.pagoId}/enlace.png`],
      );
      await comoPostgres(c);
      const { rows } = await c.query("select origen, nota from public.comprobantes where pago_id = $1", [p.pagoId]);
      expect(rows).toEqual([{ origen: "enlace", nota: "por enlace" }]);
    });
  });
});
