/**
 * 3d · D2: llegada por renglón (spec §3.6 «Preventas», §9.2, §1.4; A.1.1).
 *   - aparta contra el DISPONIBLE, por renglón, sin arrancar el plazo;
 *   - cuando llegó todo lo activo: pago de saldo con vence_en nulo y «¡Llegó!»;
 *   - SIN_STOCK_PREVENTA es atómico; con saldo 0 se liquida solo;
 *   - las ofertas de retraso de lo que llegó quedan sin efecto;
 *   - el envío extra de un mixto ya no se presta si la preventa llega antes.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { avisosDePedido, compensacionesDe, pedidoDe, sql } from "../helpers/pedido-y-pago";
import {
  codigoDe,
  crearPreventa,
  datos,
  pagoSaldo,
  pagosDe,
  preventaVerificada,
  renglonesDe,
} from "../helpers/preventas";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("3d · llegada por renglón (0036 §D2)", () => {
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

  const llegar = (u: UsuarioPrueba, pedidoId: string, ids: string[] | null = null) =>
    u.sb.rpc("registrar_llegada", { p_pedido_id: pedidoId, p_item_ids: ids });

  it("aparta contra el disponible por renglón y no crea el saldo mientras falte algo", async () => {
    const p = await preventaVerificada(jefa, [
      { precio: 1000, preventa: true, stock: 5, cantidad: 2 },
      { precio: 400, preventa: true, stock: 5 },
    ]);

    const r = datos(await llegar(auxiliar, p.id, [p.itemIds[0]]));

    expect(r).toMatchObject({ ok: true, apartados: 1, faltan: 1, lista: false });
    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 5, stock_reservado: 2 });
    const [a, b] = await renglonesDe(p);
    expect(a.piezas_apartadas).toBe(2);
    expect(a.llegada_registrada_en).not.toBeNull();
    expect(b.llegada_registrada_en).toBeNull();
    expect(await pagoSaldo(p.id), "el plazo no arranca con una llegada parcial").toBeNull();
    expect((await pedidoDe(p.id)).preventa_lista_en).toBeNull();
  });

  it("cuando llegó todo: pago de saldo con vence_en nulo y el aviso «¡Llegó!»", async () => {
    const p = await preventaVerificada(jefa, [
      { precio: 1000, preventa: true, stock: 5, cantidad: 2 },
      { precio: 400, preventa: true, stock: 5 },
    ]);
    datos(await llegar(jefa, p.id, [p.itemIds[0]]));

    const r = datos(await llegar(jefa, p.id, [p.itemIds[1]]));

    expect(r).toMatchObject({ ok: true, faltan: 0, lista: true, liquidar_antes_de: null });
    const saldo = (await pagoSaldo(p.id))!;
    expect(saldo).toMatchObject({ monto: 1200, estado: "pendiente", vence_en: null });
    const pe = await pedidoDe(p.id);
    expect(pe.preventa_lista_en).not.toBeNull();
    expect(pe.estado).toBe("preventa_anticipo");
    const llego = (await avisosDePedido(p.id)).find((a) => a.tipo === "preventa_llego");
    expect(llego).toMatchObject({ clave_idem: `llego:${saldo.id}`, datos: { pago_id: saldo.id } });
  });

  it("SIN_STOCK_PREVENTA es atómico: si un renglón no tiene pieza, no aparta ninguno", async () => {
    const p = await preventaVerificada(jefa, [
      { precio: 1000, preventa: true, stock: 5 },
      { precio: 400, preventa: true, stock: 0 },
    ]);

    const r = await llegar(jefa, p.id);

    expect(r.error?.message).toBe("SIN_STOCK_PREVENTA");
    expect(r.error?.details ?? "").toContain(p.varianteIds[1]);
    expect((await renglonesDe(p)).map((x) => x.llegada_registrada_en)).toEqual([null, null]);
    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 5, stock_reservado: 0 });
  });

  it("suma lo que ya estaba apartado a medias (llegada parcial de la fase 5)", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 500, preventa: true, stock: 2, cantidad: 2 }]);
    await sql("update public.inventario set stock_reservado = 1 where variante_id = $1", [p.varianteIds[0]]);
    await sql("update public.pedido_items set piezas_apartadas = 1 where id = $1", [p.itemIds[0]]);

    datos(await llegar(jefa, p.id));

    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 2, stock_reservado: 2 });
    expect((await renglonesDe(p))[0].piezas_apartadas).toBe(2);
  });

  it("sin el anticipo verificado responde ANTICIPO_NO_VERIFICADO", async () => {
    const p = await crearPreventa([{ precio: 1000, preventa: true }]);
    expect(codigoDe(await llegar(jefa, p.id))).toBe("ANTICIPO_NO_VERIFICADO");
  });

  it("RENGLON_YA_LLEGO con un renglón ya registrado; RENGLON_INVALIDO con uno de existencia o ajeno", async () => {
    const p = await preventaVerificada(jefa, [
      { precio: 300 },
      { precio: 1000, preventa: true },
      { precio: 400, preventa: true },
    ]);
    datos(await llegar(jefa, p.id, [p.itemIds[1]]));

    expect(codigoDe(await llegar(jefa, p.id, [p.itemIds[1]]))).toBe("RENGLON_YA_LLEGO");
    expect(codigoDe(await llegar(jefa, p.id, [p.itemIds[0]]))).toBe("RENGLON_INVALIDO");
    const otro = await preventaVerificada(jefa, [{ precio: 800, preventa: true }]);
    expect(codigoDe(await llegar(jefa, p.id, [otro.itemIds[0]]))).toBe("RENGLON_INVALIDO");
  });

  it("la oferta de retraso del renglón queda sin efecto y el otro renglón vuelve al detector", async () => {
    const p = await preventaVerificada(jefa, [
      { precio: 1000, preventa: true },
      { precio: 400, preventa: true },
    ]);
    await sql("update public.pedido_items set retraso_ofrecido_en = now() where pedido_id = $1", [p.id]);
    const [{ id }] = await sql<{ id: string }>(
      `select public._crear_compensacion($1, 'retraso', array['reembolso','credito','esperar'],
              700, 0, null, $2::uuid[], 'propuesta') as id`,
      [p.id, p.itemIds],
    );

    datos(await llegar(jefa, p.id, [p.itemIds[0]]));

    const c = (await compensacionesDe(p.id)).find((x) => x.id === id);
    expect(c).toMatchObject({ estado: "sin_efecto", descarte_motivo: "ya_llego" });
    expect(
      await sql("select 1 from public.compensacion_renglones where compensacion_id = $1", [id]),
    ).toHaveLength(0);
    const [, b] = await renglonesDe(p);
    expect(b.retraso_ofrecido_en, "el que sigue sin llegar puede recibir otra oferta").toBeNull();
  });

  it("preventa pagada al 100 %: al llegar se liquida sola y queda pagada", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true, stock: 3, anticipoPct: 100 }]);

    const r = datos(await llegar(jefa, p.id));

    expect(r).toMatchObject({ ok: true, lista: true });
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 2, stock_reservado: 0 });
    expect(await pagosDe(p.id, "saldo")).toMatchObject([{ monto: 0, estado: "aprobado" }]);
    expect((await avisosDePedido(p.id)).map((a) => a.clave_idem)).toContain(`llego:${p.id}`);
  });

  it("mixto: el cargo de envío extra pendiente se cierra y el pagado sin enviar se compensa", async () => {
    const a = await preventaVerificada(jefa, [{ precio: 300 }, { precio: 1000, preventa: true }]);
    const [pend] = await sql<{ id: string }>(
      `insert into public.pagos (pedido_id, tipo, monto, estado, concepto, vence_en)
       values ($1, 'transferencia_manual', 200, 'pendiente', 'envio_extra', now() + interval '48 hours')
       returning id`,
      [a.id],
    );
    datos(await llegar(jefa, a.id));
    expect(await pagosDe(a.id, "envio_extra")).toMatchObject([
      { id: pend.id, estado: "pendiente", cerrado_motivo: "sistema" },
    ]);

    const b = await preventaVerificada(jefa, [{ precio: 300 }, { precio: 1000, preventa: true }]);
    const [pagado] = await sql<{ id: string }>(
      `insert into public.pagos (pedido_id, tipo, monto, estado, concepto)
       values ($1, 'transferencia_manual', 200, 'aprobado', 'envio_extra') returning id`,
      [b.id],
    );
    await sql("update public.pedidos set existencia_lista_envio_en = now() where id = $1", [b.id]);

    datos(await llegar(jefa, b.id));

    const comp = (await compensacionesDe(b.id)).find((c) => c.causa === "envio_no_prestado");
    expect(comp).toMatchObject({ monto_de_pago: 200, pago_id: pagado.id, estado: "esperando_eleccion" });
    expect(comp!.bono_pct ?? 0).toBe(0);
    expect((await pedidoDe(b.id)).existencia_lista_envio_en).toBeNull();
  });

  it("roles: auxiliar sí; almacén y clienta no", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    expect(codigoDe(await llegar(almacen, p.id))).toBe("ROL_INSUFICIENTE");
    const clienta = await crearUsuario();
    expect(codigoDe(await llegar(clienta, p.id))).toBe("ROL_INSUFICIENTE");
    datos(await llegar(auxiliar, p.id));
  });
});
