/**
 * B4 T1 · `ajustar_inventario` sin recorte y con bitácora (0048 §2; FX-06, P9, D14).
 *   - lo que queda en `movimientos_inventario` es exactamente lo que se aplicó,
 *     con el motivo, quién lo hizo y la nota (recortada a 300);
 *   - nunca baja de 0 (STOCK_INSUFICIENTE) ni de lo apartado (STOCK_APARTADO),
 *     y en ese caso no cambia el stock ni escribe movimiento;
 *   - el signo va con el motivo (DELTA_INVALIDO) y los motivos son cerrados
 *     (MOTIVO_INVALIDO: `venta_web` solo lo mueve el cobro);
 *   - todo el personal puede llamarla (la llegada de preventas la usa la
 *     auxiliar por `registrar_llegada_producto` → `repartir_fila`).
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { crearPreventaProducto } from "../helpers/fila";
import { sql } from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

interface Movimiento {
  delta: number;
  motivo: string;
  nota: string | null;
  quien: string | null;
}

/** Movimientos de la variante, del más viejo al más nuevo, con el auth_user_id de quien lo hizo. */
function movimientosDe(varianteId: string): Promise<Movimiento[]> {
  return sql<Movimiento>(
    `select m.delta, m.motivo::text as motivo, m.nota, ua.auth_user_id::text as quien
       from public.movimientos_inventario m
       left join public.usuarios_admin ua on ua.id = m.usuario_admin_id
      where m.variante_id = $1
      order by m.creado_en, m.id`,
    [varianteId],
  );
}

describe.skipIf(!HAY_DB)("B4 T1 · ajustar_inventario sin recorte y con bitácora (0048 §2)", () => {
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    [jefa, auxiliar, almacen] = await Promise.all([
      crearAdmin(),
      crearAdmin("auxiliar"),
      crearAdmin("almacen"),
    ]);
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const ajustar = (u: UsuarioPrueba, varianteId: string, delta: number, motivo: string, nota?: string) =>
    u.sb.rpc("ajustar_inventario", {
      p_variante_id: varianteId,
      p_delta: delta,
      p_motivo: motivo,
      p_nota: nota,
    });

  it("la jefa suma 3 por reabasto con nota: sube 3 y la bitácora guarda delta, motivo, quién y nota", async () => {
    const v = await crearVariante({ precio: 300, stock: 4 });

    const { data, error } = await ajustar(jefa, v.varianteId, 3, "reabasto", "Llegó caja del proveedor");

    expect(error, error?.message).toBeNull();
    const [mov] = await sql<{ id: string }>(
      "select id from public.movimientos_inventario where variante_id = $1",
      [v.varianteId],
    );
    expect(data).toEqual({ ok: true, stock_actual: 7, stock_reservado: 0, movimiento_id: mov.id });
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 7, stock_reservado: 0 });
    expect(await movimientosDe(v.varianteId)).toEqual([
      { delta: 3, motivo: "reabasto", nota: "Llegó caja del proveedor", quien: jefa.userId },
    ]);
  });

  it("con stock 4, quitar 10 por merma da STOCK_INSUFICIENTE sin tocar el stock ni la bitácora", async () => {
    const v = await crearVariante({ precio: 300, stock: 4 });

    const { error } = await ajustar(jefa, v.varianteId, -10, "merma");

    expect(error?.message ?? "").toContain("STOCK_INSUFICIENTE");
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 4, stock_reservado: 0 });
    expect(await movimientosDe(v.varianteId)).toEqual([]);
  });

  it("con stock 5 y 3 apartadas, quitar 3 por ajuste da STOCK_APARTADO", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    await sql("update public.inventario set stock_reservado = 3 where variante_id = $1", [v.varianteId]);

    const { error } = await ajustar(jefa, v.varianteId, -3, "ajuste");

    expect(error?.message ?? "").toContain("STOCK_APARTADO");
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 3 });
    expect(await movimientosDe(v.varianteId)).toEqual([]);
    // Hasta lo apartado sí se puede.
    const ok = await ajustar(jefa, v.varianteId, -2, "ajuste");
    expect(ok.error, ok.error?.message).toBeNull();
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 3, stock_reservado: 3 });
  });

  it("el signo va con el motivo y los motivos son cerrados", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const casos: [number, string, string][] = [
      [-1, "reabasto", "DELTA_INVALIDO"],
      [0, "ajuste", "DELTA_INVALIDO"],
      [1, "merma", "DELTA_INVALIDO"],
      [1, "venta_bazar", "DELTA_INVALIDO"],
      [10_000, "reabasto", "DELTA_INVALIDO"],
      [-1, "venta_web", "MOTIVO_INVALIDO"],
      [1, "hack", "MOTIVO_INVALIDO"],
    ];
    for (const [delta, motivo, codigo] of casos) {
      const { error } = await ajustar(jefa, v.varianteId, delta, motivo);
      expect(error?.message ?? "", `${delta} por ${motivo}`).toContain(codigo);
    }
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 0 });
    expect(await movimientosDe(v.varianteId)).toEqual([]);
    // La venta en bazar resta y queda con su motivo.
    const bazar = await ajustar(jefa, v.varianteId, -2, "venta_bazar");
    expect(bazar.error, bazar.error?.message).toBeNull();
    expect(await movimientosDe(v.varianteId)).toEqual([
      { delta: -2, motivo: "venta_bazar", nota: null, quien: jefa.userId },
    ]);
  });

  it("una variante que no existe da VARIANTE_INEXISTENTE", async () => {
    const { error } = await ajustar(jefa, "00000000-0000-4000-8000-000000000000", 1, "ajuste");
    expect(error?.message ?? "").toContain("VARIANTE_INEXISTENTE");
  });

  it("el almacén y la auxiliar también ajustan, cada una a su nombre", async () => {
    const v = await crearVariante({ precio: 300, stock: 2 });

    const a = await ajustar(almacen, v.varianteId, 1, "ajuste");
    const b = await ajustar(auxiliar, v.varianteId, -1, "merma", "Se rompió al acomodar");

    expect(a.error, a.error?.message).toBeNull();
    expect(b.error, b.error?.message).toBeNull();
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 2, stock_reservado: 0 });
    expect(await movimientosDe(v.varianteId)).toEqual([
      { delta: 1, motivo: "ajuste", nota: null, quien: almacen.userId },
      { delta: -1, motivo: "merma", nota: "Se rompió al acomodar", quien: auxiliar.userId },
    ]);
  });

  it("una nota de 400 caracteres se guarda recortada a 300 (y una en blanco, vacía)", async () => {
    const v = await crearVariante({ precio: 300, stock: 2 });

    const larga = await ajustar(jefa, v.varianteId, 1, "ajuste", `  ${"n".repeat(400)}  `);
    const blanca = await ajustar(jefa, v.varianteId, 1, "ajuste", "   ");

    expect(larga.error, larga.error?.message).toBeNull();
    expect(blanca.error, blanca.error?.message).toBeNull();
    const [m1, m2] = await movimientosDe(v.varianteId);
    expect(m1.nota).toBe("n".repeat(300));
    expect(m2.nota).toBeNull();
  });

  it("regresión: la llegada de preventa como auxiliar sigue sumando con motivo reabasto", async () => {
    const p = await crearPreventaProducto({ stock: 0 });

    const { error } = await auxiliar.sb.rpc("registrar_llegada_producto", {
      p_variante_id: p.varianteId,
      p_piezas_llegaron: 2,
      p_nota: "Caja 1",
    });

    expect(error, error?.message).toBeNull();
    expect((await inventarioDe(p.varianteId)).stock_actual).toBe(2);
    expect(await movimientosDe(p.varianteId)).toEqual([
      { delta: 2, motivo: "reabasto", nota: "llegada de preventa · Caja 1", quien: auxiliar.userId },
    ]);
  });
});
