/**
 * 3b · Vistas de revisión de comprobantes (spec pedido confiable §2.1 «Vistas»;
 * las consume la pantalla «Comprobantes» de 3i).
 *
 *   v_revisiones_por_revisar — rondas abiertas en pedidos vivos;
 *   v_pagos_tardios          — toda ronda abierta en un pedido cancelado, sin
 *                              medir la ventana de tardio_dias (la impone la subida;
 *                              `fuera_de_ventana` la marca);
 *   v_pagos_esperando        — pagos pendientes sin ronda (incluye «esperando aviso»).
 * Solo las ven la administradora y la auxiliar.
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonimo, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { conComprobante } from "../helpers/pedido-confiable";
import { cancelarComo, pedir, sql } from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
let n = 0;

/** Comprobante subido «por la clienta» (origen cuenta), directo en la BD. */
async function comprobanteDeCuenta(pagoId: string, sha256: string | null = null) {
  await sql(
    "insert into public.comprobantes(pago_id, archivo_url, origen, sha256) values ($1, $2, 'cuenta', $3)",
    [pagoId, `${MARCA}/vistas-${n++}.png`, sha256],
  );
}

describe.skipIf(!HAY_DB)("3b · vistas de revisión", () => {
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const fila = async (vista: string, pagoId: string, quien = aux) => {
    const { data, error } = await quien.sb.from(vista).select("*").eq("pago_id", pagoId);
    expect(error, error?.message).toBeNull();
    return (data ?? []) as Record<string, unknown>[];
  };

  it("un pago sin ronda sale en v_pagos_esperando; con su comprobante pasa a v_revisiones_por_revisar", async () => {
    const v = await crearVariante({ precio: 500, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);

    const esperando = await fila("v_pagos_esperando", p.pagoId);
    expect(esperando).toHaveLength(1);
    expect(esperando[0]).toMatchObject({
      numero: p.numero,
      pedido_estado: "pendiente_pago",
      tipo: "transferencia_manual",
      concepto: "completo",
      esperando_aviso: false,
      rondas_rechazadas: 0,
    });

    await conComprobante(p.pagoId);

    expect(await fila("v_pagos_esperando", p.pagoId)).toHaveLength(0);
    const rev = await fila("v_revisiones_por_revisar", p.pagoId);
    expect(rev).toHaveLength(1);
    expect(rev[0]).toMatchObject({
      numero: p.numero,
      pedido_estado: "por_validar",
      concepto: "completo",
      ronda: 1,
      rondas_rechazadas: 0,
      mismo_sha_otro_pedido: false,
    });
    expect(rev[0].comprobantes as unknown[]).toHaveLength(1);
    expect(await fila("v_pagos_tardios", p.pagoId)).toHaveLength(0);
  });

  it("marca el mismo archivo (sha256) usado en otro pedido", async () => {
    const v = await crearVariante({ precio: 500, stock: 5 });
    const a = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const b = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const sha = "ab".repeat(32);
    await comprobanteDeCuenta(a.pagoId, sha);
    await comprobanteDeCuenta(b.pagoId, sha);

    expect((await fila("v_revisiones_por_revisar", a.pagoId))[0].mismo_sha_otro_pedido).toBe(true);
  });

  it("un tardío (cancelado por plazo o por la clienta) sale en v_pagos_tardios y a los 8 días sigue, marcado fuera de ventana", async () => {
    const v = await crearVariante({ precio: 500, stock: 5 });
    const plazo = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const clienta = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await cancelarComo(plazo.id, "plazo");
    await cancelarComo(clienta.id, "clienta");
    await comprobanteDeCuenta(plazo.pagoId);
    await comprobanteDeCuenta(clienta.pagoId);

    expect(await fila("v_revisiones_por_revisar", plazo.pagoId)).toHaveLength(0);
    expect((await fila("v_pagos_tardios", plazo.pagoId))[0]).toMatchObject({
      cancelado_origen: "plazo",
      la_clienta_cancelo: false,
      fuera_de_ventana: false,
    });
    expect((await fila("v_pagos_tardios", clienta.pagoId))[0]).toMatchObject({
      cancelado_origen: "clienta",
      la_clienta_cancelo: true,
    });

    // A.5: el dinero ya recibido no se esconde al pasar la ventana; la dueña lo resuelve con
    // «Registrar el pago y compensar». La ventana solo la mide el trigger de subida.
    await sql("update public.pedidos set cancelado_en = now() - interval '8 days' where id = $1", [plazo.id]);
    expect((await fila("v_pagos_tardios", plazo.pagoId))[0]).toMatchObject({ fuera_de_ventana: true });
    expect(await fila("v_revisiones_por_revisar", plazo.pagoId)).toHaveLength(0);

    // Un cancelado con otro origen (p. ej. 'retraso', que 3d deja con la ronda abierta) también sale.
    await sql("update public.pedidos set cancelado_origen = 'retraso' where id = $1", [plazo.id]);
    expect((await fila("v_pagos_tardios", plazo.pagoId))[0]).toMatchObject({ cancelado_origen: "retraso" });
  });

  it("un saldo de preventa con vence_en nulo sale como «esperando aviso»", async () => {
    const pv = await crearVariante({ precio: 1000, stock: 0, esPreventa: true });
    const p = await pedir([{ variante_id: pv.varianteId, cantidad: 1 }]);
    await sql("update public.pedidos set estado = 'preventa_anticipo' where id = $1", [p.id]);
    const [saldo] = await sql<{ id: string }>(
      `insert into public.pagos(pedido_id, tipo, monto, estado, concepto)
       values ($1, 'transferencia_manual', 500, 'pendiente', 'saldo') returning id`,
      [p.id],
    );

    expect((await fila("v_pagos_esperando", saldo.id))[0]).toMatchObject({
      pedido_estado: "preventa_anticipo",
      concepto: "saldo",
      esperando_aviso: true,
    });
  });

  it("solo administradora y auxiliar las ven: almacén y la clienta ven 0 filas; anon no puede leerlas", async () => {
    const duena = await crearUsuario();
    const v = await crearVariante({ precio: 500, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], {
      sb: duena.sb,
      email: duena.email,
    });
    await conComprobante(p.pagoId);

    expect(await fila("v_revisiones_por_revisar", p.pagoId, aux)).toHaveLength(1);
    expect(await fila("v_revisiones_por_revisar", p.pagoId, almacen)).toHaveLength(0);
    expect(await fila("v_revisiones_por_revisar", p.pagoId, duena)).toHaveLength(0);
    for (const vista of ["v_revisiones_por_revisar", "v_pagos_tardios", "v_pagos_esperando", "v_rondas_abiertas"]) {
      const { error } = await anonimo().from(vista).select("pago_id").limit(1);
      expect(error, `anon no lee ${vista}`).not.toBeNull();
    }
  });
});
