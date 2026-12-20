/**
 * B5 T10 · el ciclo completo de una preventa, con lo que usa la tienda web hoy
 * (inv:preventas/PV-03/9, PV-08/3, PV-08/5 y PV-08/8):
 *  1. la clienta aparta con crear_pedido y las tres aceptaciones; la dueña verifica
 *     el anticipo (comprobante + aprobar_revision): preventa_anticipo;
 *  2. llega la pieza (registrar_llegada_producto, como «Confirmar llegada» del panel):
 *     el renglón queda con su llegada, nace el pago del saldo sin plazo y su aviso
 *     «preventa_llego» (antes de «Ya le avisé»);
 *  3. «Ya le avisé» (iniciar_plazo_liquidacion): el saldo vence en 7 días;
 *  4. la clienta sube el comprobante del saldo (por_validar) y la dueña lo aprueba
 *     (pagado); la pieza sale del inventario;
 *  5. el envío como lo escribe el panel (acciones-envios.ts, update directo sobre
 *     pedidos): en preparación y luego enviado con paquetería y guía (FedEx: el
 *     checkout la dejó en Estafeta, así se ve que el panel la escribió);
 *  6. cada paso dejó su aviso (descartado 'inactivo' con la tienda apagada, pero creado).
 * No usa marcar_preventa_lista ni crear_pago_saldo_preventa. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { apartar, crearPreventaProducto, renglonDe, verificar } from "../helpers/fila";
import { avisosDe, conComprobante, consultaPg, reservasCuadran } from "../helpers/pedido-confiable";
import { pagoDe, pedidoDe } from "../helpers/pedido-y-pago";
import { datos, pagoSaldo } from "../helpers/preventas";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";

/** Las tres casillas del checkout de una preventa (términos, privacidad y condiciones de la preventa). */
const TRES_ACEPTACIONES = { acepta_terminos: true, acepta_privacidad: true, acepta_pena_preventa: true };

describe.skipIf(!credencialesPresentes())("B5 T10 · ciclo completo de una preventa (PV-03/9, PV-08/3, PV-08/5, PV-08/8)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 90_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("apartar, verificar, llegar, avisar, liquidar, aprobar y enviar", async () => {
    // 1. Aparta y la dueña verifica el anticipo (PV-03/9).
    const prod = await crearPreventaProducto();
    const p = await apartar(prod.varianteId, 1, { extra: TRES_ACEPTACIONES });
    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");
    await verificar(jefa, p);
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
    expect(await pagoSaldo(p.id), "el saldo no existe hasta que llega la pieza").toBeNull();

    // 2. Llega la pieza: el renglón queda con su llegada y nace el saldo, esperando el aviso.
    datos(
      await jefa.sb.rpc("registrar_llegada_producto", {
        p_variante_id: prod.varianteId,
        p_piezas_llegaron: 1,
        p_nota: null,
      }),
    );
    expect(await renglonDe(p.id, prod.varianteId)).toMatchObject({ llegada: true, piezas_apartadas: 1 });
    const saldo = await pagoSaldo(p.id);
    expect(saldo).toMatchObject({ estado: "pendiente", vence_en: null, monto: 500 });
    const pagoId = saldo!.id as string;
    // El aviso «¡Llegó!» nace con la llegada, antes de «Ya le avisé», atado a ese saldo.
    const llego = (await avisosDe(p.id)).filter((a) => a.tipo === "preventa_llego");
    expect(llego).toHaveLength(1);
    expect(llego[0]).toMatchObject({ para: "clienta", clave_idem: `llego:${pagoId}`, datos: { pago_id: pagoId } });
    const trasLlegada = await inventarioDe(prod.varianteId);
    expect(trasLlegada).toEqual({ stock_actual: 1, stock_reservado: 1 });
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");

    // 3. «Ya le avisé»: el plazo para liquidar corre desde hoy, 7 días. Se mide antes y
    //    después de la llamada: si cae justo en la medianoche del Centro, vale cualquiera.
    const sieteDias = async () =>
      (
        await consultaPg<{ siete: Date }>("select public._fin_de_dia(now() + interval '7 days') as siete")
      )[0].siete.getTime();
    const antes = await sieteDias();
    datos(await jefa.sb.rpc("iniciar_plazo_liquidacion", { p_pago_id: pagoId }));
    expect([antes, await sieteDias()]).toContain(new Date((await pagoDe(pagoId)).vence_en as string).getTime());

    // 4. La clienta sube el comprobante del saldo (PV-08/3) y la dueña lo aprueba (PV-08/5).
    const comp = await conComprobante(pagoId);
    expect((await pedidoDe(p.id)).estado).toBe("por_validar");
    datos(
      await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: pagoId,
        p_comprobante_ids: [comp],
        p_monto_recibido: 500,
        p_referencia: `${MARCA}-ciclo-saldo`,
      }),
    );
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect((await pagoDe(pagoId)).estado).toBe("aprobado");
    // La pieza sale del inventario: baja de las existencias y deja de estar apartada.
    expect(await inventarioDe(prod.varianteId)).toEqual({
      stock_actual: trasLlegada.stock_actual - 1,
      stock_reservado: trasLlegada.stock_reservado - 1,
    });
    expect(await reservasCuadran([prod.varianteId])).toEqual([]);

    // 5. El envío, como lo escribe el panel (PV-08/8), con otra paquetería que la del checkout.
    expect((await pedidoDe(p.id)).paqueteria).toBe("estafeta");
    const guia = `${MARCA}-CICLO-1`;
    for (const paso of [
      { estado: "en_preparacion" },
      { paqueteria: "fedex", guia_tracking: guia, estado: "enviado" },
    ]) {
      const u = await jefa.sb.from("pedidos").update(paso).eq("id", p.id);
      expect(u.error, `${JSON.stringify(paso)}: ${u.error?.message}`).toBeNull();
    }
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "enviado", paqueteria: "fedex", guia_tracking: guia });

    // 6. Cada paso dejó su aviso: con la tienda apagada nacen descartados, pero nacen.
    const avisos = await avisosDe(p.id);
    const tipos = avisos.map((a) => a.tipo);
    for (const tipo of ["apartado", "preventa_llego", "preventa_liquidada", "enviado"]) {
      expect(tipos, `aviso «${tipo}»`).toContain(tipo);
    }
    for (const a of avisos.filter((x) => ["apartado", "preventa_llego", "preventa_liquidada", "enviado"].includes(x.tipo))) {
      expect(a.ultimo_error, `aviso «${a.tipo}» con la tienda apagada`).toBe("inactivo");
    }
  }, 120_000);
});
