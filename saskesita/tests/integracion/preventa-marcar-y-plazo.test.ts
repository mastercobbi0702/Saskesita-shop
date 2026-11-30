/**
 * 3d · D3: «marcar lista» (= registrar la llegada de todo) y «Ya le avisé por
 * WhatsApp», que arranca el plazo de 7 días y encola «¡Llegó!» (spec §3.3.4,
 * §3.6 «Plazos»; A.3 COH-02).
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { avisosDePedido, pedidoDe, sql } from "../helpers/pedido-y-pago";
import { codigoDe, datos, pagoSaldo, pagosDe, preventaVerificada, renglonesDe } from "../helpers/preventas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("3d · marcar lista y «Ya le avisé» (0036 §D3)", () => {
  let jefa: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    almacen = await crearAdmin("almacen");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("marcar_preventa_lista registra la llegada de todo y deja el saldo esperando el aviso", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);

    const r = datos(await jefa.sb.rpc("marcar_preventa_lista", { p_pedido_id: p.id }));

    expect(r).toMatchObject({ ok: true, ya_marcada: false, lista: true, faltan: 0 });
    expect(await pagoSaldo(p.id)).toMatchObject({ monto: 500, vence_en: null });
    expect((await renglonesDe(p))[0].piezas_apartadas).toBe(1);
  });

  it("ya marcada antes de 0036: llena llegada_registrada_en y no crea otro pago", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    await sql("update public.pedidos set preventa_lista_en = now() - interval '2 days' where id = $1", [p.id]);

    const r = datos(await jefa.sb.rpc("marcar_preventa_lista", { p_pedido_id: p.id }));

    expect(r).toMatchObject({ ok: true, ya_marcada: true });
    const [it] = await sql<{ igual: boolean }>(
      `select i.llegada_registrada_en = pe.preventa_lista_en as igual
         from public.pedido_items i join public.pedidos pe on pe.id = i.pedido_id where i.id = $1`,
      [p.itemIds[0]],
    );
    expect(it.igual).toBe(true);
    expect(await pagosDe(p.id, "saldo")).toHaveLength(0);
  });

  it("almacén ya no puede marcarla (antes bastaba es_admin)", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    expect(codigoDe(await almacen.sb.rpc("marcar_preventa_lista", { p_pedido_id: p.id }))).toBe(
      "ROL_INSUFICIENTE",
    );
  });

  it("«Ya le avisé»: 7 días a fin de día y un «¡Llegó!» nuevo aunque ya hubiera otro", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    datos(await jefa.sb.rpc("marcar_preventa_lista", { p_pedido_id: p.id }));
    const pago = (await pagoSaldo(p.id))!.id as string;

    const r = datos<{ vence_en: string }>(
      await jefa.sb.rpc("iniciar_plazo_liquidacion", { p_pago_id: pago }),
    );

    const [ok] = await sql<{ ok: boolean }>(
      "select vence_en = public._fin_de_dia(now() + interval '7 days') as ok from public.pagos where id = $1",
      [pago],
    );
    expect(ok.ok).toBe(true);
    expect(new Date(r.vence_en).getTime()).toBeGreaterThan(Date.now());
    const claves = (await avisosDePedido(p.id))
      .filter((a) => a.tipo === "preventa_llego")
      .map((a) => a.clave_idem as string);
    expect(claves).toContain(`llego:${pago}`);
    expect(claves.some((c) => c.startsWith(`llego:${pago}:wa`))).toBe(true);

    const otra = datos(await jefa.sb.rpc("iniciar_plazo_liquidacion", { p_pago_id: pago }));
    expect(otra).toMatchObject({ ok: true, ya_iniciado: true });
  });

  it("«Ya le avisé» con un pago que no es un saldo pendiente: PAGO_NO_PENDIENTE", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    expect(codigoDe(await jefa.sb.rpc("iniciar_plazo_liquidacion", { p_pago_id: p.pagoId }))).toBe(
      "PAGO_NO_PENDIENTE",
    );
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
  });
});
