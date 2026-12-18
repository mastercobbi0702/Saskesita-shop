/**
 * 3b · Rechazar una ronda de comprobantes y cerrarla sin aviso (spec pedido
 * confiable §1.3, §3.6; A.5 COH-19 y «Pago tardío»).
 *
 * El rechazo es de la revisión, no del pago: el pago sigue pendiente, conserva
 * su reserva y recibe 48 h más. «monto_incompleto» dice cuánto falta y no gasta
 * intento.
 *
 * B3 T5 (0047; A/H2, D1, D8): «Cerrar sin aviso» solo en pagos tardíos (pedido
 * ya cancelado) y solo con «Está duplicado» o «No corresponde a este pedido». En
 * un pedido abierto todo comprobante malo se rechaza: la clienta recibe el motivo
 * y 48 h más (T&C 4.5). El rechazo de un tardío avisa con la ventana de 7 días,
 * no con el plazo ya vencido. El 3.er rechazo encola el recordatorio «escríbenos».
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante, vencerPago } from "../helpers/pedido-confiable";
import {
  avisosDePedido,
  cancelarComo,
  comprobantesDe,
  envejecerPedido,
  pagoDe,
  pedidoDe,
  pedir,
  rondaDe,
  sql,
} from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const HORA = 3_600_000;

describe.skipIf(!HAY_DB)("3b · rechazar_revision y cerrar_revision_sin_aviso", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const rechazar = async (
    quien: UsuarioPrueba,
    pagoId: string,
    extra: Record<string, unknown> = {},
    ids?: string[],
  ) =>
    quien.sb.rpc("rechazar_revision", {
      p_pago_id: pagoId,
      p_comprobante_ids: ids ?? (await rondaDe(pagoId)),
      p_motivo: "El monto no coincide con el pedido",
      ...extra,
    });

  it("rechaza toda la ronda: el pedido vuelve a pendiente_pago, el plazo pasa a 48 h y la reserva se queda", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 2 }]);
    await conComprobante(p.pagoId);
    await conComprobante(p.pagoId); // «Agregar otro comprobante»: la ronda tiene dos
    await envejecerPedido(p.id, 40); // le quedaban 8 h

    const r = await rechazar(aux, p.pagoId);
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, intentos_restantes: 2 });

    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");
    const comps = await comprobantesDe(p.pagoId);
    expect(comps.map((c) => c.estado_revision)).toEqual(["rechazado", "rechazado"]);
    expect(comps[0].motivo_rechazo).toBe("El monto no coincide con el pedido");
    const pago = await pagoDe(p.pagoId);
    expect(pago.estado).toBe("pendiente");
    expect((Date.parse(String(pago.vence_en)) - Date.now()) / HORA).toBeGreaterThan(47.5);
    expect(await inventarioDe(v.varianteId), "rechazar no libera la reserva").toEqual({
      stock_actual: 5,
      stock_reservado: 2,
    });
    const aviso = (await avisosDePedido(p.id)).find((a) => a.tipo === "comprobante_rechazado");
    expect(aviso?.clave_idem).toBe(`rech:${p.pagoId}:1`);
    expect(aviso?.datos).toMatchObject({ pago_id: p.pagoId, intentos_restantes: 2 });
  });

  it("es idempotente y detecta que la ronda cambió", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);
    const viejos = await rondaDe(p.pagoId);
    expect((await rechazar(aux, p.pagoId, {}, viejos)).error).toBeNull();

    const otra = await rechazar(aux, p.pagoId, {}, viejos);
    expect(otra.error, otra.error?.message).toBeNull();
    expect(otra.data).toEqual({ ok: false, ya_revisado: true });

    await conComprobante(p.pagoId); // ronda 2
    const cambio = await rechazar(aux, p.pagoId, {}, viejos);
    expect(cambio.error?.message ?? "").toContain("REVISION_CAMBIO");
  });

  it("valida el motivo y el tipo de rechazo", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);

    for (const extra of [
      { p_motivo: "No" },
      { p_tipo: "otra_cosa" },
      { p_tipo: "monto_incompleto" },
      { p_tipo: "monto_incompleto", p_faltante: 0 },
    ]) {
      const r = await rechazar(aux, p.pagoId, extra);
      expect(r.error?.message ?? "", JSON.stringify(extra)).toContain("MOTIVO_INVALIDO");
    }
  });

  it("monto_incompleto dice cuánto falta y no gasta intento (A.5, COH-19)", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);

    const r = await rechazar(aux, p.pagoId, {
      p_motivo: "Llegaron $450 de $600",
      p_tipo: "monto_incompleto",
      p_faltante: 150,
    });
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, intentos_restantes: 3 });
    const [c] = await comprobantesDe(p.pagoId);
    expect(c).toMatchObject({ estado_revision: "rechazado", tipo_rechazo: "monto_incompleto" });
    expect(Number(c.faltante)).toBe(150);
    const aviso = (await avisosDePedido(p.id)).find((a) => a.tipo === "comprobante_rechazado");
    expect(aviso?.datos).toMatchObject({ faltante: 150, intentos_restantes: 3 });
  });

  // B3-bis T22 (c): «Recibimos $X; faltan $Y» no tiene sentido si lo que falta es todo el pago o más.
  it("monto_incompleto con un faltante igual o mayor que el monto del pago da FALTANTE_INVALIDO y no toca nada", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);
    const monto = Number((await pagoDe(p.pagoId)).monto);
    const antes = (await pagoDe(p.pagoId)).vence_en;

    // La BD redondea a centavos antes de comparar: 0.004 queda en 0 y monto − 0.001 en el total.
    for (const faltante of [monto, monto + 50, 0.004, monto - 0.001]) {
      const r = await rechazar(aux, p.pagoId, {
        p_motivo: "Llegó menos de lo esperado",
        p_tipo: "monto_incompleto",
        p_faltante: faltante,
      });
      expect(r.error?.message ?? "", `faltante ${faltante} de ${monto}`).toContain("FALTANTE_INVALIDO");
    }
    expect((await comprobantesDe(p.pagoId)).map((c) => c.estado_revision)).toEqual(["en_revision"]);
    expect((await pedidoDe(p.id)).estado).toBe("por_validar");
    expect((await pagoDe(p.pagoId)).vence_en).toBe(antes);
    expect((await avisosDePedido(p.id)).some((a) => a.tipo === "comprobante_rechazado")).toBe(false);

    // Un centavo menos que el total sí vale.
    const ok = await rechazar(aux, p.pagoId, {
      p_motivo: "Llegó menos de lo esperado",
      p_tipo: "monto_incompleto",
      p_faltante: monto - 0.01,
    });
    expect(ok.error, ok.error?.message).toBeNull();
    expect(Number((await comprobantesDe(p.pagoId))[0].faltante)).toBe(monto - 0.01);
  });

  it("en un pago tardío solo rechaza y avisa: el pedido sigue cancelado y el plazo no cambia", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await cancelarComo(p.id, "plazo");
    await conComprobante(p.pagoId);
    const antes = (await pagoDe(p.pagoId)).vence_en;

    expect((await rechazar(aux, p.pagoId)).error).toBeNull();
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    expect((await pagoDe(p.pagoId)).vence_en).toBe(antes);
    expect((await avisosDePedido(p.id)).some((a) => a.tipo === "comprobante_rechazado")).toBe(true);
  });

  it("el saldo de una preventa rechazado regresa el pedido a preventa_anticipo", async () => {
    const pv = await crearVariante({ precio: 1000, stock: 0, esPreventa: true });
    const p = await pedir([{ variante_id: pv.varianteId, cantidad: 1 }]);
    await sql("update public.pedidos set estado = 'preventa_anticipo' where id = $1", [p.id]);
    const [saldo] = await sql<{ id: string }>(
      `insert into public.pagos(pedido_id, tipo, monto, estado, concepto, vence_en)
       values ($1, 'transferencia_manual', 500, 'pendiente', 'saldo', now() + interval '7 days') returning id`,
      [p.id],
    );
    await conComprobante(saldo.id);
    expect((await pedidoDe(p.id)).estado).toBe("por_validar");

    expect((await rechazar(aux, saldo.id)).error).toBeNull();
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
  });

  it("almacén no puede rechazar", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);
    const r = await rechazar(almacen, p.pagoId);
    expect(r.error?.message ?? "").toContain("ROL_INSUFICIENTE");
  });

  // ── B3 T5 (0047): «Cerrar sin aviso» solo en tardíos; el rechazo dice la verdad ──

  /** Texto del chip «No aparece en mi cuenta» (B3 T10). */
  const NO_APARECE =
    "La transferencia no aparece en nuestra cuenta. Revisa con tu banco que se haya completado.";

  const cerrar = (quien: UsuarioPrueba, pagoId: string, motivo: string) =>
    quien.sb.rpc("cerrar_revision_sin_aviso", {
      p_pago_id: pagoId,
      p_motivo: motivo,
      p_nota: "Es el mismo comprobante del pedido anterior",
    });

  /** Pedido abierto con su comprobante en revisión (por_validar). */
  async function abiertoEnRevision() {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);
    expect((await pedidoDe(p.id)).estado).toBe("por_validar");
    return p;
  }

  /**
   * Tardío por el camino real: vence el plazo, el proceso cancela el pedido
   * (origen «plazo») y luego llega el comprobante. Reintenta el proceso porque
   * otras suites lo corren en paralelo y pueden tener tomado el pedido.
   */
  async function tardioEnRevision() {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await vencerPago(p.pagoId);
    for (let i = 0; i < 15 && (await pedidoDe(p.id)).estado !== "cancelado"; i++) {
      await sql("select public.liberar_reservas_vencidas()");
      await new Promise((ok) => setTimeout(ok, 200));
    }
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "plazo" });
    await conComprobante(p.pagoId);
    return p;
  }

  it("cerrar sin aviso en un pedido abierto da SOLO_TARDIOS: la ronda y el pedido siguen igual, sin avisos", async () => {
    const p = await abiertoEnRevision();
    const antes = (await avisosDePedido(p.id)).length;

    expect((await cerrar(jefa, p.pagoId, "duplicado")).error?.message ?? "").toContain("SOLO_TARDIOS");

    expect((await comprobantesDe(p.pagoId)).map((c) => c.estado_revision)).toEqual(["en_revision"]);
    expect((await pedidoDe(p.id)).estado).toBe("por_validar");
    expect((await avisosDePedido(p.id)).length, "no hay avisos nuevos").toBe(antes);
  });

  it("«No aparece en mi estado de cuenta» ya no es motivo de cierre, tampoco en un tardío", async () => {
    const abierto = await abiertoEnRevision();
    const tardio = await tardioEnRevision();

    for (const p of [abierto, tardio]) {
      for (const motivo of ["sin_deposito_en_estado_de_cuenta", "otro"]) {
        const r = await cerrar(jefa, p.pagoId, motivo);
        expect(r.error?.message ?? "", motivo).toContain("MOTIVO_INVALIDO");
      }
    }
    expect((await comprobantesDe(tardio.pagoId)).map((c) => c.estado_revision)).toEqual(["en_revision"]);
  }, 60_000);

  it("en un tardío: solo la administradora cierra sin aviso; archiva la ronda sin correo y es idempotente", async () => {
    const p = await tardioEnRevision();

    expect((await cerrar(aux, p.pagoId, "duplicado")).error?.message ?? "").toContain("ROL_INSUFICIENTE");
    const ok = await cerrar(jefa, p.pagoId, "duplicado");
    expect(ok.error, ok.error?.message).toBeNull();
    expect(ok.data).toEqual({ ok: true });

    const [c] = await comprobantesDe(p.pagoId);
    expect(c.estado_revision).toBe("archivado");
    expect(String(c.motivo_rechazo)).toContain("duplicado");
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    expect((await avisosDePedido(p.id)).some((a) => a.tipo === "comprobante_rechazado")).toBe(false);
    expect((await cerrar(jefa, p.pagoId, "duplicado")).data).toEqual({ ok: false, ya_revisado: true });
  }, 60_000);

  it("rechazar un tardío avisa con la ventana de 7 días y sin el plazo vencido; vence_en no cambia", async () => {
    const p = await tardioEnRevision();
    const antes = (await pagoDe(p.pagoId)).vence_en;

    const r = await rechazar(aux, p.pagoId);
    expect(r.error, r.error?.message).toBeNull();

    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    expect((await pagoDe(p.pagoId)).vence_en, "pagos.vence_en no cambia").toBe(antes);
    const aviso = (await avisosDePedido(p.id)).find((a) => a.tipo === "comprobante_rechazado");
    expect(aviso?.datos).toEqual({
      pago_id: p.pagoId,
      motivo: "El monto no coincide con el pedido",
      tardio: true,
      tardio_hasta: expect.any(String),
      intentos_restantes: 2,
    });
    const [ventana] = await sql<{ ok: boolean }>(
      `select (a.datos->>'tardio_hasta')::timestamptz = pe.cancelado_en + interval '7 days' as ok
         from public.avisos a join public.pedidos pe on pe.id = a.pedido_id
        where a.pedido_id = $1 and a.tipo = 'comprobante_rechazado'`,
      [p.id],
    );
    expect(ventana.ok, "tardio_hasta = cancelado_en + 7 días").toBe(true);
  }, 60_000);

  it("rechazar en un pedido cancelado fuera de la ventana: el aviso no lleva el plazo vencido ni la ventana", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await cancelarComo(p.id, "plazo");
    await conComprobante(p.pagoId);
    // La ronda se abrió dentro de la ventana; se revisa ya pasados los 7 días.
    await sql("update public.pedidos set cancelado_en = now() - interval '8 days' where id = $1", [p.id]);

    expect((await rechazar(aux, p.pagoId)).error).toBeNull();

    const aviso = (await avisosDePedido(p.id)).find((a) => a.tipo === "comprobante_rechazado");
    expect(aviso?.datos).toEqual({
      pago_id: p.pagoId,
      motivo: "El monto no coincide con el pedido",
      intentos_restantes: 2,
    });
  });

  it("en un pedido abierto todo rechazo avisa y da 48 h: «No aparece en mi cuenta»", async () => {
    const p = await abiertoEnRevision();

    const r = await rechazar(aux, p.pagoId, { p_motivo: NO_APARECE });
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, intentos_restantes: 2 });

    const pago = await pagoDe(p.pagoId);
    expect((Date.parse(String(pago.vence_en)) - Date.now()) / HORA).toBeGreaterThan(47.5);
    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");
    const aviso = (await avisosDePedido(p.id)).find((a) => a.tipo === "comprobante_rechazado");
    expect(aviso?.datos).toMatchObject({ motivo: NO_APARECE, intentos_restantes: 2, vence_en: expect.any(String) });
    expect(aviso?.datos).not.toHaveProperty("tardio");
  });

  it("el 3.er rechazo encola «escríbenos»: recordatorio_pago con sin_subida, clave rec:<pago>:<epoch> y 24 h antes", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const recordatorios = async () =>
      sql<{ para: string; datos: Record<string, unknown>; clave_ok: boolean; desde_ok: boolean; caduca_ok: boolean }>(
        `select a.para, a.datos,
                a.clave_idem = 'rec:' || pg.id || ':' || extract(epoch from pg.vence_en)::bigint as clave_ok,
                a.enviar_desde = pg.vence_en - interval '24 hours' as desde_ok,
                a.caduca_en = pg.vence_en as caduca_ok
           from public.avisos a join public.pagos pg on pg.id = $2
          where a.pedido_id = $1 and a.tipo = 'recordatorio_pago'`,
        [p.id, p.pagoId],
      );

    for (let i = 0; i < 2; i++) {
      await conComprobante(p.pagoId);
      expect((await rechazar(aux, p.pagoId)).error).toBeNull();
    }
    expect(await recordatorios(), "con intentos no se encola «escríbenos»").toEqual([]);

    await conComprobante(p.pagoId);
    const r = await rechazar(aux, p.pagoId);
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, intentos_restantes: 0 });

    expect(await recordatorios()).toEqual([
      {
        para: "clienta",
        datos: { pago_id: p.pagoId, sin_subida: true },
        clave_ok: true,
        desde_ok: true,
        caduca_ok: true,
      },
    ]);
  }, 60_000);
});
