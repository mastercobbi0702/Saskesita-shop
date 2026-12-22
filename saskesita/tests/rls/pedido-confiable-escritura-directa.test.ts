/**
 * 3a · Escritura directa del personal y de la clienta (spec pedido confiable
 * §1.7 y §12 «Escritura directa»). Como auxiliar, cambiar el estado fuera de la
 * matriz, el correo, la clienta, el saldo aplicado, los pagos, el stock
 * reservado o la identidad de la cuenta → error. Desde la 0045 el almacén ni
 * siquiera ve los pedidos: su cambio afecta 0 filas. Lo que usa el panel viejo
 * (estado en la matriz, paquetería y guía; stock real) sigue funcionando.
 * B7-ter T3 (0048 §14.4): preparar o enviar un «pagado» con saldo de preventa
 * por liquidar → SALDO_PREVENTA_PENDIENTE; B7-quater T2 ([14]): también enviar uno
 * «en preparación».
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import {
  conComprobante,
  consultaPg,
  crearPedidoPrueba,
  rpcComoPersonal,
  type PedidoPrueba,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const NO = /TRANSICION_SOLO_POR_RPC/;

describe.skipIf(!HAY_DB)("3a · escritura directa (TRANSICION_SOLO_POR_RPC)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  let clienta: UsuarioPrueba;
  let abierto: PedidoPrueba;
  let pagado: PedidoPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
    clienta = await crearUsuario();
    abierto = await crearPedidoPrueba({ cliente: clienta });
    pagado = await crearPedidoPrueba();
    await conComprobante(pagado.pagoId);
    expect((await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: pagado.pagoId, aprobar: true })).error).toBeNull();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const estado = async (id: string) =>
    (await consultaPg<{ estado: string }>("select estado from public.pedidos where id = $1", [id]))[0].estado;

  const fueraDeLaMatriz = () => [
    // Con la MARCA: si la defensa fallara (fase roja), limpiarTodo() aún lo encuentra.
    { email: `${MARCA}-otra@saskesita.test` },
    { cliente_id: null },
    { saldo_aplicado: 1 },
    { telefono: "7440000000" },
    { motivo_cancelacion: "x" },
    { preventa_lista_en: new Date().toISOString() },
  ];
  const fila = async (id: string) =>
    (await consultaPg<{ p: unknown }>("select to_jsonb(p) as p from public.pedidos p where id = $1", [id]))[0].p;

  it("como auxiliar: columnas fuera de estado, paquetería y guía → error", async () => {
    for (const cambio of fueraDeLaMatriz()) {
      const r = await aux.sb.from("pedidos").update(cambio).eq("id", abierto.id);
      expect(r.error?.message ?? "", JSON.stringify(cambio)).toMatch(NO);
    }
  });

  it("como almacén (0045): ya no ve el pedido; nada cambia y el pedido sigue igual", async () => {
    const antes = await fila(abierto.id);
    for (const cambio of fueraDeLaMatriz()) {
      const r = await almacen.sb.from("pedidos").update(cambio).eq("id", abierto.id).select("id");
      expect(r.error, `${JSON.stringify(cambio)}: ${r.error?.message}`).toBeNull();
      expect(r.data, JSON.stringify(cambio)).toEqual([]);
    }
    expect(await fila(abierto.id)).toEqual(antes);
  });

  it("estado fuera de la matriz → error (incluye cancelar directo y preventa_anticipo → en_preparacion)", async () => {
    expect((await aux.sb.from("pedidos").update({ estado: "pagado" }).eq("id", abierto.id)).error?.message).toMatch(NO);
    expect((await aux.sb.from("pedidos").update({ estado: "cancelado" }).eq("id", abierto.id)).error?.message).toMatch(
      NO,
    );
    const pv = await crearPedidoPrueba({ preventa: true, precio: 1000 });
    await conComprobante(pv.pagoId);
    expect((await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: pv.pagoId, aprobar: true })).error).toBeNull();
    expect(await estado(pv.id)).toBe("preventa_anticipo");
    const r = await aux.sb.from("pedidos").update({ estado: "en_preparacion" }).eq("id", pv.id);
    expect(r.error?.message ?? "").toMatch(NO);
  });

  it("«pagado» con saldo de preventa por liquidar: preparar o enviar directo → SALDO_PREVENTA_PENDIENTE; sin saldo, sí (B7-ter T3)", async () => {
    const pv = await crearPedidoPrueba({ preventa: true, precio: 1000 });
    await conComprobante(pv.pagoId);
    expect((await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: pv.pagoId, aprobar: true })).error).toBeNull();
    // Ningún camino deja un pedido «pagado» con saldo de preventa; se fuerza para probar la defensa de la
    // base, que antes solo miraba el paso de estado (pagado → en_preparacion/enviado está en la matriz).
    await consultaPg("update public.pedidos set estado = 'pagado' where id = $1", [pv.id]);
    const [{ saldo }] = await consultaPg<{ saldo: number }>(
      "select sum(saldo_monto)::float8 as saldo from public.pedido_items where pedido_id = $1 and es_preventa",
      [pv.id],
    );
    expect(saldo).toBeGreaterThan(0);
    for (const cambio of [
      { estado: "en_preparacion" },
      { estado: "enviado", paqueteria: "estafeta", guia_tracking: `${MARCA}-NO-SALE` },
    ]) {
      const r = await aux.sb.from("pedidos").update(cambio).eq("id", pv.id);
      expect(r.error?.message ?? "", JSON.stringify(cambio)).toMatch(/SALDO_PREVENTA_PENDIENTE/);
    }
    expect(await estado(pv.id)).toBe("pagado");
    // B7-quater T2 ([14]): el tercer paso que cubre la guarda, «En preparación» → «Enviado», con el saldo
    // todavía por liquidar (se fuerza igual que arriba).
    await consultaPg("update public.pedidos set estado = 'en_preparacion' where id = $1", [pv.id]);
    const envio = await aux.sb
      .from("pedidos")
      .update({ estado: "enviado", paqueteria: "estafeta", guia_tracking: `${MARCA}-NO-SALE-2` })
      .eq("id", pv.id);
    expect(envio.error?.message ?? "", "en_preparacion → enviado").toMatch(/SALDO_PREVENTA_PENDIENTE/);
    expect(await estado(pv.id)).toBe("en_preparacion");
    await consultaPg("update public.pedidos set estado = 'pagado' where id = $1", [pv.id]);
    // Liquidado (saldo en cero), el mismo paso sí pasa.
    await consultaPg("update public.pedido_items set saldo_monto = 0 where pedido_id = $1 and es_preventa", [pv.id]);
    const ok = await aux.sb.from("pedidos").update({ estado: "en_preparacion" }).eq("id", pv.id);
    expect(ok.error, ok.error?.message).toBeNull();
    expect(await estado(pv.id)).toBe("en_preparacion");
  });

  it("la matriz de logística: preparar, enviar con guía, en reparto y entregar (sin regresar a enviado desde la 0037)", async () => {
    const atras = { estado: "enviado", guia_tracking: "GUIA-2" };
    const pasos: Record<string, unknown>[] = [
      { estado: "en_preparacion" },
      { estado: "enviado", paqueteria: "estafeta", guia_tracking: "GUIA-1" },
      { estado: "en_reparto" },
      { estado: "entregado" },
    ];
    // La 0037 quitó la rama del formulario viejo de guía (en_reparto → enviado).
    const desdeReparto = async () => {
      const r = await aux.sb.from("pedidos").update(atras).eq("id", pagado.id);
      expect(r.error?.message ?? "").toMatch(NO);
    };
    for (const paso of pasos) {
      if (paso.estado === "entregado") await desdeReparto();
      const r = await aux.sb.from("pedidos").update(paso).eq("id", pagado.id);
      expect(r.error, `${JSON.stringify(paso)}: ${r.error?.message}`).toBeNull();
    }
    const [p] = await consultaPg<{ estado: string; entregado: boolean }>(
      "select estado, entregado_en is not null as entregado from public.pedidos where id = $1",
      [pagado.id],
    );
    expect(p).toEqual({ estado: "entregado", entregado: true });
  });

  it("pagos y renglones: el personal ya no los cambia directo", async () => {
    const g = await jefa.sb.from("pagos").update({ estado: "aprobado" }).eq("id", abierto.pagoId).select("id");
    expect(g.data ?? []).toEqual([]);
    expect(await estado(abierto.id)).not.toBe("pagado");
  });

  it("inventario: stock_reservado no se toca directo; stock_actual sí (editor de productos)", async () => {
    const r = await jefa.sb.from("inventario").update({ stock_reservado: 0 }).eq("variante_id", abierto.varianteId);
    expect(r.error?.message ?? "").toMatch(NO);
    const ok = await jefa.sb
      .from("inventario")
      .upsert({ variante_id: abierto.varianteId, stock_actual: 6, actualizado_en: new Date().toISOString() }, {
        onConflict: "variante_id",
      });
    expect(ok.error, ok.error?.message).toBeNull();
    await admin().from("inventario").update({ stock_actual: 5 }).eq("variante_id", abierto.varianteId);
  });

  it("clientes: la clienta edita nombre y teléfono, nunca su correo ni su cuenta", async () => {
    const id = clienta.clienteId!;
    expect((await clienta.sb.from("clientes").update({ nombre: "Nombre Nuevo", telefono: "7441112233" }).eq("id", id)).error).toBeNull();
    expect(
      (await clienta.sb.from("clientes").update({ email: `${MARCA}-otro@saskesita.test` }).eq("id", id)).error?.message,
    ).toMatch(NO);
    expect(
      (await clienta.sb.from("clientes").update({ auth_user_id: aux.userId }).eq("id", id)).error?.message,
    ).toMatch(NO);
  });
});
