/**
 * 3d · D4: ¿aplica la pena de L2? (spec A.3; decisiones 1 y 6; COH-02, RL-04, RL-05).
 * Solo lee: las pruebas preparan el pedido y preguntan a _pena_preventa.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { revertido, sql, type Fila } from "../helpers/pedido-y-pago";
import {
  datos,
  entregarAvisosSaldo,
  fijarRegla,
  pagoSaldo,
  preventaVerificada,
  terminosConL2,
  vencerSaldo,
} from "../helpers/preventas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("3d · condiciones de la pena (0036 §D4)", () => {
  let jefa: UsuarioPrueba;
  let l2: string;
  let sinL2: string;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    l2 = await terminosConL2(true);
    sinL2 = await terminosConL2(false);
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /**
   * Preventa con el saldo con plazo (dentro de 2 días). _pena_preventa no mira
   * fechas, y así la cola de otra suite nunca toma este pedido a medio preparar.
   */
  async function saldoConPlazo() {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const pago = (await pagoSaldo(p.id))!.id as string;
    await vencerSaldo(pago, -2);
    return { p, pago };
  }

  async function pena(pedidoId: string, pagoId: string | null, c?: Client): Promise<Fila> {
    const q = "select public._pena_preventa($1, $2) as r";
    const filas = c ? (await c.query(q, [pedidoId, pagoId])).rows : await sql(q, [pedidoId, pagoId]);
    return filas[0].r as Fila;
  }

  it("regla 'saldo_a_favor' (la que copia crear_pedido por omisión) → sin pena", async () => {
    const { p, pago } = await saldoConPlazo();
    await fijarRegla(p.id, { version: l2, acepto: true });
    await entregarAvisosSaldo(p.id, pago);
    expect(await pena(p.id, pago)).toMatchObject({ retener: false, recorrer: false, l2: true });
  });

  it("L2 + 'retener' + casilla aceptada + los tres avisos entregados → retiene todo lo adelantado", async () => {
    const { p, pago } = await saldoConPlazo();
    await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2, tope: "todo_lo_adelantado" });
    await entregarAvisosSaldo(p.id, pago);
    expect(await pena(p.id, pago)).toEqual({
      retener: true,
      recorrer: false,
      faltan: [],
      tope: "todo_lo_adelantado",
      recorridos: 0,
      l2: true,
    });
  });

  it("sin regla guardada (null) cuenta como 'saldo_a_favor' → sin pena aunque se cumpla lo demás", async () => {
    const { p, pago } = await saldoConPlazo();
    await fijarRegla(p.id, { version: l2, acepto: true });
    await sql("update public.pedidos set regla_no_liquidada = null where id = $1", [p.id]);
    await entregarAvisosSaldo(p.id, pago);
    expect(await pena(p.id, pago)).toMatchObject({ retener: false, recorrer: false, l2: true });
  });

  it("'retener' sin la casilla aceptada → sin pena", async () => {
    const { p, pago } = await saldoConPlazo();
    await fijarRegla(p.id, { regla: "retener", acepto: false, version: l2 });
    await entregarAvisosSaldo(p.id, pago);
    expect(await pena(p.id, pago)).toMatchObject({ retener: false, recorrer: false });
  });

  it("términos sin L2: manda preventa_no_liquidada_legado ('saldo_a_favor' por omisión)", async () => {
    const { p, pago } = await saldoConPlazo();
    await fijarRegla(p.id, { regla: "retener", acepto: true, version: sinL2 });
    await entregarAvisosSaldo(p.id, pago);
    expect(await pena(p.id, pago)).toMatchObject({ retener: false, recorrer: false, l2: false });
  });

  it("un aviso rebotado o descartado no cuenta: se recorre el plazo", async () => {
    const { p, pago } = await saldoConPlazo();
    await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2 });
    await entregarAvisosSaldo(p.id, pago);
    await sql(
      "update public.avisos set rebotado_en = now() where pedido_id = $1 and tipo = 'gracia_liquidar'",
      [p.id],
    );
    expect(await pena(p.id, pago)).toMatchObject({
      retener: false,
      recorrer: true,
      faltan: ["gracia_liquidar"],
    });

    await sql(
      "update public.avisos set descartado_en = now() where pedido_id = $1 and tipo = 'preventa_llego'",
      [p.id],
    );
    expect((await pena(p.id, pago)).faltan).toEqual(["preventa_llego", "gracia_liquidar"]);
  });

  it("el recordatorio cuenta solo si es del plazo vigente", async () => {
    const { p, pago } = await saldoConPlazo();
    await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2 });
    await entregarAvisosSaldo(p.id, pago);
    await vencerSaldo(pago, -3); // el plazo cambió después de mandar el recordatorio
    expect((await pena(p.id, pago)).faltan).toContain("recordatorio_liquidar");
  });

  it("después de dos recorridos ya no se recorre ni se retiene", async () => {
    const { p, pago } = await saldoConPlazo();
    await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2 });
    await entregarAvisosSaldo(p.id, pago, ["preventa_llego", "recordatorio_liquidar"]);
    for (let i = 0; i < 2; i++) {
      await sql(
        `insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
         values ('vencer_anticipos_preventa', $1, 'AVISO_NO_ENTREGADO:gracia_liquidar:' || $2, now())`,
        [p.id, pago],
      );
    }
    expect(await pena(p.id, pago)).toMatchObject({ retener: false, recorrer: false, recorridos: 2 });
  });

  it("legado con preventa_no_liquidada_legado = 'retener' y los tres avisos → retiene (decisión 6)", async () => {
    const { p, pago } = await saldoConPlazo();
    await fijarRegla(p.id, { version: null });
    await sql("update public.pedidos set pena_tope = null where id = $1", [p.id]);
    await entregarAvisosSaldo(p.id, pago);
    expect(await pena(p.id, pago), "con la clave en 'saldo_a_favor' no hay pena").toMatchObject({
      retener: false,
    });

    const r = await revertido(async (c) => {
      await c.query(
        `update public.configuracion set valor = '"retener"'::jsonb where clave = 'preventa_no_liquidada_legado'`,
      );
      return pena(p.id, pago, c);
    });
    expect(r).toMatchObject({ retener: true, tope: "todo_lo_adelantado", l2: false });
  });

  it("copia el tope del pedido y nunca retiene sin pago de saldo (legado)", async () => {
    const { p, pago } = await saldoConPlazo();
    await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2, tope: "anticipo_minimo" });
    await entregarAvisosSaldo(p.id, pago);
    expect((await pena(p.id, pago)).tope).toBe("anticipo_minimo");
    expect(await pena(p.id, null)).toMatchObject({ retener: false, recorrer: false });
  });
});
