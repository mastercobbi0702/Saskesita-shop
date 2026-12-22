/**
 * 3e · L1 registrada desde el panel por correo o WhatsApp (A.2, COH-10, COH-21).
 * (No se llama cancelar-panel.test.ts: ese nombre es de las pruebas de 3b.)
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import {
  codigoDe,
  compensacionesDe,
  datos,
  pagar,
  pedidoDe,
  pedir,
  sql,
  type PedidoPrueba,
} from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("cancelar_por_clienta_panel (0036 §E5)", () => {
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    auxiliar = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const hace = (horas: number) => new Date(Date.now() - horas * 3600_000).toISOString();

  async function registrar(
    quien: UsuarioPrueba,
    p: PedidoPrueba,
    o: { origen?: string; avisado?: string | null; tel?: boolean; nota?: string; ids?: string[] | null } = {},
  ) {
    // B6 T10 (2): el aviso no puede ser anterior a la compra; aquí se avisa «hace horas» de una compra
    // de hace un mes.
    await sql("update public.pedidos set creado_en = least(creado_en, now() - interval '30 days') where id = $1", [p.id]);
    return quien.sb.rpc("cancelar_por_clienta_panel", {
      p_pedido_id: p.id,
      p_origen: o.origen ?? "whatsapp",
      // B7-quater T1 ([7]): `avisado: null` es «Cuándo avisó» vacío (lo pone la base).
      p_avisado_en: o.avisado === undefined ? hace(2) : (o.avisado as string),
      p_telefono_coincide: o.tel ?? true,
      p_nota: o.nota ?? "Me escribió: «ya no la quiero, cancélenla»",
      p_item_ids: o.ids ?? null,
    });
  }

  it("la auxiliar la registra con la hora del mensaje y la constancia queda en la compensación", async () => {
    const p = await pedir([{ precio: 500 }]);
    await pagar(jefa, p.pagoId);
    const avisado = hace(5);

    const r = datos<{ ok: boolean; compensacion_id: string }>(
      await registrar(auxiliar, p, { avisado }),
    );

    const ped = await pedidoDe(p.id);
    expect(ped.estado).toBe("cancelado");
    expect(ped.cancelado_origen).toBe("clienta");
    expect(new Date(ped.cancelado_en!).toISOString()).toBe(avisado);
    const [c] = await compensacionesDe(p.id);
    expect(c.id).toBe(r.compensacion_id);
    expect(c.estado).toBe("esperando_eleccion");
    expect(c.constancia).toMatchObject({
      medio: "whatsapp",
      telefono_coincide: true,
      registrado_por: auxiliar.userId,
    });
    expect(new Date(c.constancia!.fecha as string).toISOString()).toBe(avisado);
  });

  // B7-quater T1 ([7]): «Cuándo avisó (vacío = ahora)» llega nulo: la hora la pone la BASE (now()), no el
  // reloj de la computadora de la dueña, que adelantado daba AVISO_FUTURO.
  it("sin «Cuándo avisó» (nulo) cuenta desde ahora, con el reloj de la base", async () => {
    const p = await pedir([{ precio: 500 }]);
    await pagar(jefa, p.pagoId);
    const [{ antes }] = await sql<{ antes: Date }>("select now() as antes");
    expect(datos<{ ok: boolean }>(await registrar(auxiliar, p, { avisado: null }))).toMatchObject({ ok: true });
    const [{ despues }] = await sql<{ despues: Date }>("select now() as despues");

    const ped = await pedidoDe(p.id);
    expect(ped.estado).toBe("cancelado");
    const cancelado = new Date(ped.cancelado_en!).getTime();
    expect(cancelado).toBeGreaterThanOrEqual(antes.getTime());
    expect(cancelado).toBeLessThanOrEqual(despues.getTime());
    const [c] = await compensacionesDe(p.id);
    expect(new Date(c.constancia!.fecha as string).getTime()).toBe(cancelado);
  });

  it("aviso futuro → AVISO_FUTURO", async () => {
    const p = await pedir();
    const futuro = new Date(Date.now() + 3600_000).toISOString();
    expect(codigoDe(await registrar(jefa, p, { avisado: futuro }))).toBe("AVISO_FUTURO");
    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");
  });

  it("si el mensaje no vino del teléfono o correo del pedido → TELEFONO_NO_COINCIDE", async () => {
    const p = await pedir();
    expect(codigoDe(await registrar(jefa, p, { tel: false }))).toBe("TELEFONO_NO_COINCIDE");
  });

  it("sin nota → CONSTANCIA_REQUERIDA; origen raro → MOTIVO_INVALIDO", async () => {
    const p = await pedir();
    expect(codigoDe(await registrar(jefa, p, { nota: "ok" }))).toBe("CONSTANCIA_REQUERIDA");
    expect(codigoDe(await registrar(jefa, p, { origen: "llamada" }))).toBe("MOTIVO_INVALIDO");
  });

  it("almacén y una clienta no pueden → ROL_INSUFICIENTE", async () => {
    const p = await pedir();
    const clienta = await crearUsuario();
    expect(codigoDe(await registrar(almacen, p))).toBe("ROL_INSUFICIENTE");
    expect(codigoDe(await registrar(clienta, p))).toBe("ROL_INSUFICIENTE");
  });

  it("solo la preventa desde el panel", async () => {
    const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }]);
    await pagar(jefa, p.pagoId);
    datos(await registrar(jefa, p, { ids: [p.itemIds[1]] }));
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect((await compensacionesDe(p.id)).map((c) => [c.causa, c.monto_de_pago])).toEqual([
      ["revocacion", 500],
    ]);
  });

  it("dos clics registran una sola cancelación", async () => {
    const p = await pedir([{ precio: 500 }]);
    await pagar(jefa, p.pagoId);
    datos(await registrar(jefa, p));
    expect(datos<{ ya_cancelado: boolean }>(await registrar(jefa, p)).ya_cancelado).toBe(true);
    expect(await compensacionesDe(p.id)).toHaveLength(1);
  });

  it("un pedido que no existe → PEDIDO_INEXISTENTE", async () => {
    const p = await pedir();
    expect(
      codigoDe(await registrar(jefa, { ...p, id: "00000000-0000-4000-8000-000000000000" })),
    ).toBe("PEDIDO_INEXISTENTE");
  });
});
