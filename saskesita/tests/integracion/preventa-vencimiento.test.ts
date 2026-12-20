/**
 * 3d · D5: vencimiento de la preventa no liquidada con L2 completa (spec A.3,
 * §3.3.3, §9.4; decisiones 1 y 6; COH-02, COH-03, RL-18; A.1.1 opción A).
 * Cada prueba vence SOLO su pedido y lo prepara dentro de la misma transacción
 * (`confirmado`), para que la cola de otra suite no lo tome a medias. Una prueba
 * corre la cola completa.
 * Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante } from "../helpers/pedido-confiable";
import { avisosDePedido, compensacionesDe, pedidoDe, revertido, sql, type Fila } from "../helpers/pedido-y-pago";
import {
  confirmado,
  datos,
  entregarAvisosSaldo,
  fijarRegla,
  pagoSaldo,
  preventaVerificada,
  renglonesDe,
  terminosConL2,
  vencerSaldo,
  vencerUno,
  type PedidoPreventa,
  type RenglonPrueba,
} from "../helpers/preventas";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("3d · vencimiento L2 (0036 §D5)", () => {
  let jefa: UsuarioPrueba;
  let l2: string;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    l2 = await terminosConL2(true);
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Pedido con todo llegado; su saldo todavía espera el aviso (no lo ve ninguna cola). */
  async function lista(
    renglones: RenglonPrueba[] = [{ precio: 1000, preventa: true }],
    opts: { clienta?: UsuarioPrueba } = {},
  ): Promise<{ p: PedidoPreventa; pago: string }> {
    const p = await preventaVerificada(jefa, renglones, opts);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    return { p, pago: (await pagoSaldo(p.id))!.id as string };
  }

  /** Vence el saldo (hace `dias`), aplica `preparar` y corre _vencer_preventa, todo en una transacción. */
  function vencer(
    x: { p: PedidoPreventa; pago: string },
    preparar: (c: Client) => Promise<void> = async () => undefined,
    dias = 4,
  ): Promise<string> {
    return confirmado(async (c) => {
      await vencerSaldo(x.pago, dias, c);
      await preparar(c);
      return vencerUno(x.p.id, x.pago, c);
    });
  }

  /** Todas las condiciones de la pena de A.3, con los tres avisos entregados. */
  const conPena =
    (x: { p: PedidoPreventa; pago: string }, tope: "todo_lo_adelantado" | "anticipo_minimo" = "todo_lo_adelantado") =>
    async (c: Client) => {
      await fijarRegla(x.p.id, { regla: "retener", acepto: true, version: l2, tope }, c);
      await entregarAvisosSaldo(x.p.id, x.pago, undefined, c);
    };

  const vivas = async (pedidoId: string) =>
    (await compensacionesDe(pedidoId)).filter((c) => !["cancelada", "sin_efecto"].includes(c.estado as string));

  it("sin pena: cancela y abona anticipo + envío como saldo a favor que no caduca", async () => {
    const clienta = await crearUsuario();
    const x = await lista(undefined, { clienta });

    expect(await vencer(x)).toBe("vencido");

    expect(await pedidoDe(x.p.id)).toMatchObject({
      estado: "cancelado",
      cancelado_origen: "preventa_vencida",
      credito_devuelto: true,
    });
    const [r] = await renglonesDe(x.p);
    expect(r).toMatchObject({ cancelacion_causa: "no_liquidado", piezas_apartadas: 0, saldo: 0 });
    expect(await inventarioDe(x.p.varianteIds[0]), "la pieza vuelve al inventario").toEqual({
      stock_actual: 10,
      stock_reservado: 0,
    });
    expect(await pagoSaldo(x.p.id)).toMatchObject({ estado: "pendiente", cerrado_motivo: "preventa_vencida" });
    const [c] = await vivas(x.p.id);
    expect(c).toMatchObject({
      causa: "no_liquidado",
      estado: "credito_emitido",
      sin_caducidad: true,
      opciones: ["credito"],
      monto_de_pago: 700,
    });
    const [s] = await sql<{ monto: number; expira_en: string | null }>(
      "select monto::float8 as monto, expira_en from public.saldos_a_favor where id = $1",
      [c.saldo_id],
    );
    expect(s).toEqual({ monto: 700, expira_en: null });
    const aviso = (await avisosDePedido(x.p.id)).find((a) => a.clave_idem === `vencida:${x.p.id}`);
    expect(aviso).toMatchObject({ tipo: "preventa_vencida", datos: { regla: "saldo_a_favor" } });
  });

  it("sin pena y de invitada: el saldo a favor queda pendiente de cuenta", async () => {
    const x = await lista();
    expect(await vencer(x)).toBe("vencido");
    const [c] = await vivas(x.p.id);
    expect(c).toMatchObject({ causa: "no_liquidado", estado: "credito_pendiente_cuenta", sin_caducidad: true });
  });

  it("pena con 'todo_lo_adelantado': no compensa lo adelantado y devuelve el envío sin bono", async () => {
    const x = await lista();

    expect(await vencer(x, conPena(x))).toBe("vencido");

    const comps = await vivas(x.p.id);
    expect(comps).toHaveLength(1);
    expect(comps[0]).toMatchObject({
      causa: "envio_no_prestado",
      estado: "esperando_eleccion",
      monto_de_pago: 200,
      opciones: ["reembolso", "credito"],
    });
    expect(comps[0].bono_pct ?? 0).toBe(0);
    expect((await pedidoDe(x.p.id)).estado).toBe("cancelado");
    const aviso = (await avisosDePedido(x.p.id)).find((a) => a.clave_idem === `vencida:${x.p.id}`);
    expect(aviso).toMatchObject({ datos: { regla: "retener" } });
  });

  it("pena con el respaldo 'anticipo_minimo': solo compensa lo pagado de más sobre el mínimo", async () => {
    const x = await lista([{ precio: 1000, preventa: true, anticipo: 800 }]);

    expect(await vencer(x, conPena(x, "anticipo_minimo"))).toBe("vencido");

    const comps = await vivas(x.p.id);
    const exc = comps.find((c) => c.causa === "no_liquidado")!;
    expect(exc).toMatchObject({ monto_de_pago: 300, estado: "esperando_eleccion", opciones: ["reembolso", "credito"] });
    expect(exc.bono_pct ?? 0).toBe(0);
    expect(comps.find((c) => c.causa === "envio_no_prestado")).toMatchObject({ monto_de_pago: 200 });
  });

  it("mixto sin pena: cancela la preventa, lo de existencia sigue (pagado) y el envío no se devuelve", async () => {
    const clienta = await crearUsuario();
    const x = await lista([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta });

    expect(await vencer(x)).toBe("vencido");

    expect((await pedidoDe(x.p.id)).estado).toBe("pagado");
    const [ex, pre] = await renglonesDe(x.p);
    expect(ex.cancelado_en).toBeNull();
    expect(pre.cancelacion_causa).toBe("no_liquidado");
    expect(await pagoSaldo(x.p.id)).toMatchObject({ cerrado_motivo: "mixto_vencido" });
    expect((await vivas(x.p.id)).map((c) => [c.causa, c.monto_de_pago])).toEqual([["no_liquidado", 500]]);
    const aviso = (await avisosDePedido(x.p.id)).find((a) => a.clave_idem === `vencida:${x.p.id}`);
    expect(aviso).toMatchObject({ tipo: "preventa_vencida_envio" });
  });

  it("una preventa pagada al 100 % junto a otra sin liquidar: la pagada se vende y el pedido sigue", async () => {
    const x = await lista([
      { precio: 600, preventa: true, anticipoPct: 100 },
      { precio: 1000, preventa: true },
    ]);

    expect(await vencer(x)).toBe("vencido");

    expect((await pedidoDe(x.p.id)).estado).toBe("pagado");
    const [pagada, sinLiquidar] = await renglonesDe(x.p);
    expect(pagada).toMatchObject({ cancelado_en: null, piezas_apartadas: 0 });
    expect(sinLiquidar.cancelacion_causa).toBe("no_liquidado");
    expect(await inventarioDe(x.p.varianteIds[0]), "la pagada se vendió").toEqual({
      stock_actual: 9,
      stock_reservado: 0,
    });
    expect(await inventarioDe(x.p.varianteIds[1]), "la otra volvió al inventario").toEqual({
      stock_actual: 10,
      stock_reservado: 0,
    });
  });

  it("si un aviso rebotó: no cancela, recorre 48 h, reencola y deja la alerta", async () => {
    const x = await lista();

    const r = await vencer(x, async (c) => {
      await conPena(x)(c);
      await c.query("update public.avisos set rebotado_en = now() where pedido_id = $1 and tipo = 'gracia_liquidar'", [
        x.p.id,
      ]);
    });

    expect(r).toBe("recorrido");
    expect((await pedidoDe(x.p.id)).estado).toBe("preventa_anticipo");
    expect((await renglonesDe(x.p))[0].cancelado_en).toBeNull();
    const [g] = await sql<{ ok: boolean; epoch: string }>(
      `select vence_en = public._fin_de_dia(now() + interval '48 hours') as ok,
              extract(epoch from vence_en)::bigint::text as epoch
         from public.pagos where id = $1`,
      [x.pago],
    );
    expect(g.ok).toBe(true);
    const claves = (await avisosDePedido(x.p.id)).map((a) => a.clave_idem);
    expect(claves).toContain(`gracia:${x.pago}:r1`);
    expect(claves).toContain(`rec:${x.pago}:${g.epoch}`);
    expect(claves).not.toContain(`llego:${x.pago}:r1`);
    const inc = await sql<{ error: string }>("select error from public.procesos_incidencias where pedido_id = $1", [
      x.p.id,
    ]);
    expect(inc.map((i) => i.error)).toEqual([`AVISO_NO_ENTREGADO:gracia_liquidar:${x.pago}`]);
  });

  it("si faltó «¡Llegó!»: el plazo nuevo es de 7 días y se reencola ese correo", async () => {
    const x = await lista();

    const r = await vencer(x, async (c) => {
      await fijarRegla(x.p.id, { regla: "retener", acepto: true, version: l2 }, c);
      await entregarAvisosSaldo(x.p.id, x.pago, ["recordatorio_liquidar", "gracia_liquidar"], c);
    });

    expect(r).toBe("recorrido");
    const [g] = await sql<{ ok: boolean }>(
      "select vence_en = public._fin_de_dia(now() + interval '7 days') as ok from public.pagos where id = $1",
      [x.pago],
    );
    expect(g.ok).toBe(true);
    expect((await avisosDePedido(x.p.id)).map((a) => a.clave_idem)).toContain(`llego:${x.pago}:r1`);
  });

  it("después de dos recorridos se aplica el destino sin pena", async () => {
    const clienta = await crearUsuario();
    const x = await lista(undefined, { clienta });

    const r = await vencer(x, async (c) => {
      await fijarRegla(x.p.id, { regla: "retener", acepto: true, version: l2 }, c);
      await entregarAvisosSaldo(x.p.id, x.pago, ["preventa_llego", "recordatorio_liquidar"], c);
      for (let i = 0; i < 2; i++) {
        await c.query(
          `insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
           values ('vencer_anticipos_preventa', $1, 'AVISO_NO_ENTREGADO:gracia_liquidar:' || $2, now())`,
          [x.p.id, x.pago],
        );
      }
    });

    expect(r).toBe("vencido");
    const [c] = await vivas(x.p.id);
    expect(c).toMatchObject({ causa: "no_liquidado", estado: "credito_emitido", sin_caducidad: true });
  });

  it("legado con la clave de legado en 'saldo_a_favor': saldo a favor aunque la regla del pedido diga retener", async () => {
    const x = await lista();

    const r = await vencer(x, async (c) => {
      await fijarRegla(x.p.id, { regla: "retener", acepto: true, version: null }, c);
      await entregarAvisosSaldo(x.p.id, x.pago, undefined, c);
    });

    expect(r).toBe("vencido");
    expect((await vivas(x.p.id)).map((c) => c.causa)).toEqual(["no_liquidado"]);
  });

  it("legado con preventa_no_liquidada_legado = 'retener' y los tres avisos: retiene y devuelve el envío", async () => {
    const x = await lista();

    const comps = await revertido(async (c) => {
      await c.query(
        `update public.configuracion set valor = '"retener"'::jsonb where clave = 'preventa_no_liquidada_legado'`,
      );
      await vencerSaldo(x.pago, 4, c);
      await fijarRegla(x.p.id, { version: null }, c);
      await entregarAvisosSaldo(x.p.id, x.pago, undefined, c);
      expect(await vencerUno(x.p.id, x.pago, c)).toBe("vencido");
      return (
        await c.query<Fila>(
          `select causa, monto_de_pago::float8 as monto from public.compensaciones
            where pedido_id = $1 and estado not in ('cancelada', 'sin_efecto')`,
          [x.p.id],
        )
      ).rows;
    });

    expect(comps).toEqual([{ causa: "envio_no_prestado", monto: 200 }]);
  });

  it("cambiar la regla vigente no afecta pedidos hechos (manda la copiada al pedido)", async () => {
    const x = await lista();

    const causas = await revertido(async (c) => {
      await c.query(`update public.configuracion set valor = '"retener"'::jsonb where clave = 'preventa_no_liquidada'`);
      await vencerSaldo(x.pago, 4, c);
      await fijarRegla(x.p.id, { regla: "saldo_a_favor", acepto: true, version: l2 }, c);
      await entregarAvisosSaldo(x.p.id, x.pago, undefined, c);
      await vencerUno(x.p.id, x.pago, c);
      return (await c.query<Fila>("select causa from public.compensaciones where pedido_id = $1", [x.p.id])).rows;
    });

    expect(causas.map((y) => y.causa)).toEqual(["no_liquidado"]);
  });

  it("con un comprobante del saldo en revisión, o todavía en la gracia, no vence", async () => {
    const enGracia = await lista();
    expect(await vencer(enGracia, undefined, 2)).toBe("omitido");

    const conRonda = await lista();
    await conComprobante(conRonda.pago);
    expect(await vencer(conRonda)).toBe("omitido");
    expect((await pedidoDe(conRonda.p.id)).estado).toBe("por_validar");
  });

  it("la cola: vence lo que toca, cuenta los vencidos y un error no detiene la corrida", async () => {
    const buena = await lista();
    const mala = await lista([
      { precio: 600, preventa: true, anticipoPct: 100 },
      { precio: 1000, preventa: true },
    ]);
    // Rompe la venta de la preventa pagada: ya no hay pieza física.
    await sql("update public.inventario set stock_reservado = 0, stock_actual = 0 where variante_id = $1", [
      mala.p.varianteIds[0],
    ]);
    // B7: la cola es GLOBAL. Confirmada, también cancelaba lo que otras suites tenían a medio
    // probar en paralelo (preventa-revertir-pena: una pena recién revertida, con el pago reabierto
    // y sin ronda todavía). Corre en una transacción que se deshace y se lee con esa conexión.
    const r = await revertido(async (c) => {
      await vencerSaldo(buena.pago, 4, c);
      await vencerSaldo(mala.pago, 4, c);
      const [{ n }] = (await c.query<{ n: number }>("select public.vencer_anticipos_preventa() as n")).rows;
      const estado = async (id: string) =>
        (await c.query<{ estado: string }>("select estado::text as estado from public.pedidos where id = $1", [id]))
          .rows[0].estado;
      const inc = await c.query(
        "select error from public.procesos_incidencias where pedido_id = $1 and proceso = 'vencer_anticipos_preventa'",
        [mala.p.id],
      );
      return { n, buena: await estado(buena.p.id), mala: await estado(mala.p.id), incidencias: inc.rowCount ?? 0 };
    });

    // También vence lo que otras suites tengan listo para vencer: el conteo es un entero ≥ 1.
    expect(Number.isInteger(r.n)).toBe(true);
    expect(r.n).toBeGreaterThanOrEqual(1);
    expect(r.buena).toBe("cancelado");
    expect(r.mala, "solo ese pedido se deshizo").toBe("preventa_anticipo");
    expect(r.incidencias).toBeGreaterThanOrEqual(1);
  }, 120_000);
});
