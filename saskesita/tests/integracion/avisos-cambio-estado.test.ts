/**
 * Fase 3f · trigger 7 (`trg_pedidos_avisos` → `_aviso_por_cambio`).
 * Cada cambio de estado (o de guía) encola UN aviso a la clienta con la tabla
 * de §7, salvo con `saskesita.aviso_especifico = 'on'` y salvo el pago de
 * Mercado Pago (el webhook manda su propio correo). Con la tienda apagada el
 * aviso nace descartado («inactivo»). Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it } from "vitest";
import { credencialesPresentes } from "../helpers/entorno";
import {
  avisosSql,
  conectar,
  fijarActivo,
  insertarAviso,
  sembrarPedido,
  type OpcionesPedido,
} from "../helpers/avisos-sql";

const hay = credencialesPresentes();
let c: Client;

beforeAll(async () => {
  if (hay) c = await conectar();
});
afterAll(async () => {
  await c?.end();
});
// Todo dentro de una transacción que se deshace: no ensucia la base compartida.
beforeEach(async () => {
  if (!hay) return;
  await c.query("begin");
  await fijarActivo(c, true);
});
afterEach(async () => {
  if (hay) await c.query("rollback");
});

async function cambiar(id: string, set: string): Promise<void> {
  await c.query(`update public.pedidos set ${set} where id = $1`, [id]);
}

const CASOS: {
  nombre: string;
  pedido: OpcionesPedido;
  set: string;
  esperado: string | null;
}[] = [
  {
    nombre: "por_validar → pagado (contado) = pago_verificado",
    pedido: { estado: "por_validar", pagos: [{ estado: "aprobado" }] },
    set: "estado = 'pagado'",
    esperado: "pago_verificado",
  },
  {
    nombre: "por_validar → pagado con saldo aprobado = preventa_liquidada",
    pedido: {
      estado: "por_validar",
      renglones: [{ preventa: true }],
      pagos: [
        { concepto: "anticipo", estado: "aprobado", monto: 250 },
        { concepto: "saldo", estado: "aprobado", monto: 250 },
      ],
    },
    set: "estado = 'pagado'",
    esperado: "preventa_liquidada",
  },
  {
    nombre: "preventa_anticipo → pagado con saldo aprobado (pena revertida, 3d) = preventa_liquidada",
    pedido: {
      estado: "preventa_anticipo",
      renglones: [{ preventa: true }],
      pagos: [
        { concepto: "anticipo", estado: "aprobado", monto: 250 },
        { concepto: "saldo", estado: "aprobado", monto: 250 },
      ],
    },
    set: "estado = 'pagado'",
    esperado: "preventa_liquidada",
  },
  {
    // H5 · D7 «ya estaba lista»: al cancelar un renglón el saldo restante es $0, el saldo se
    // aprueba sin que nadie pague nada y el pedido pasa a pagado. «Verificamos el pago de tu
    // saldo» sería falso; lo explica el correo de la cancelación o de la oferta.
    nombre: "preventa_anticipo → pagado con saldo aprobado de $0 (D7, «ya estaba lista») = nada",
    pedido: {
      estado: "preventa_anticipo",
      renglones: [{ preventa: true }],
      pagos: [
        { concepto: "anticipo", estado: "aprobado", monto: 250 },
        { concepto: "saldo", estado: "aprobado", monto: 0 },
      ],
    },
    set: "estado = 'pagado'",
    esperado: null,
  },
  {
    nombre: "contra entrega pendiente_pago → pagado = pago_recibido_contra_entrega",
    pedido: { metodo: "contra_entrega", paqueteria: null },
    set: "estado = 'pagado'",
    esperado: "pago_recibido_contra_entrega",
  },
  {
    nombre: "cancelado → pagado = pedido_reactivado",
    pedido: { estado: "cancelado", pagos: [{ estado: "aprobado" }] },
    set: "estado = 'pagado'",
    esperado: "pedido_reactivado",
  },
  {
    nombre: "por_validar → preventa_anticipo (anticipo) = apartado",
    pedido: {
      estado: "por_validar",
      renglones: [{ preventa: true }],
      pagos: [{ concepto: "anticipo", estado: "aprobado", monto: 250 }],
    },
    set: "estado = 'preventa_anticipo'",
    esperado: "apartado",
  },
  {
    nombre: "por_validar → preventa_anticipo con saldo pendiente (rechazo) = nada",
    pedido: {
      estado: "por_validar",
      renglones: [{ preventa: true }],
      pagos: [
        { concepto: "anticipo", estado: "aprobado", monto: 250 },
        { concepto: "saldo", estado: "pendiente", monto: 250 },
      ],
    },
    set: "estado = 'preventa_anticipo'",
    esperado: null,
  },
  {
    nombre: "pagado → en_preparacion = preparando",
    pedido: { estado: "pagado", pagos: [{ estado: "aprobado" }] },
    set: "estado = 'en_preparacion'",
    esperado: "preparando",
  },
  {
    nombre: "en_preparacion → enviado = enviado",
    pedido: { estado: "en_preparacion", pagos: [{ estado: "aprobado" }] },
    set: "estado = 'enviado', guia_tracking = 'G1'",
    esperado: "enviado",
  },
  {
    nombre: "enviado → en_reparto = en_camino",
    pedido: { estado: "enviado", pagos: [{ estado: "aprobado" }] },
    set: "estado = 'en_reparto'",
    esperado: "en_camino",
  },
  {
    nombre: "en_reparto → entregado = entregado",
    pedido: { estado: "en_reparto", pagos: [{ estado: "aprobado" }] },
    set: "estado = 'entregado'",
    esperado: "entregado",
  },
  {
    nombre: "pendiente_pago → cancelado = cancelado",
    pedido: {},
    set: "estado = 'cancelado', motivo_cancelacion = 'QA'",
    esperado: "cancelado",
  },
  {
    nombre: "pendiente_pago → por_validar = nada (lo avisa el trigger de comprobantes)",
    pedido: {},
    set: "estado = 'por_validar'",
    esperado: null,
  },
  {
    nombre: "solo cambia la guía en enviado = guia_actualizada",
    pedido: { estado: "enviado", pagos: [{ estado: "aprobado" }] },
    set: "guia_tracking = 'G2'",
    esperado: "guia_actualizada",
  },
  {
    nombre: "Mercado Pago pendiente_pago → pagado = nada (correo del webhook)",
    pedido: {
      metodo: "mercadopago",
      pagos: [{ tipo: "mercadopago", estado: "aprobado" }],
    },
    set: "estado = 'pagado'",
    esperado: null,
  },
  {
    nombre: "Mercado Pago con preventa → preventa_anticipo = nada",
    pedido: {
      metodo: "mercadopago",
      renglones: [{ preventa: true }],
      pagos: [{ tipo: "mercadopago", concepto: "anticipo", estado: "aprobado", monto: 250 }],
    },
    set: "estado = 'preventa_anticipo'",
    esperado: null,
  },
];

describe.skipIf(!hay)("trigger 7 · aviso por cambio de estado", () => {
  for (const caso of CASOS) {
    it(caso.nombre, async () => {
      const p = await sembrarPedido(c, caso.pedido);
      await cambiar(p.id, caso.set);
      const avisos = await avisosSql(c, p.id);
      if (caso.esperado === null) {
        expect(avisos).toHaveLength(0);
        return;
      }
      expect(avisos).toHaveLength(1);
      const a = avisos[0];
      expect(a.tipo).toBe(caso.esperado);
      expect(a.para).toBe("clienta");
      expect(a.datos).toEqual({});
      expect(a.descartado_en).toBeNull();
      expect(a.clave_idem).toMatch(
        new RegExp(`^estado:${p.id}:(\\w+|guia):\\d+$`),
      );
      // Caduca a las 48 h (§7).
      const horas =
        (a.caduca_en.getTime() - Date.now()) / 3600e3;
      expect(horas).toBeGreaterThan(47);
      expect(horas).toBeLessThan(49);
    });
  }

  it("con saskesita.aviso_especifico = 'on' no encola nada", async () => {
    const p = await sembrarPedido(c, { estado: "por_validar", pagos: [{ estado: "aprobado" }] });
    await c.query("select set_config('saskesita.aviso_especifico', 'on', true)");
    await cambiar(p.id, "estado = 'pagado'");
    expect(await avisosSql(c, p.id)).toHaveLength(0);
    await c.query("select set_config('saskesita.aviso_especifico', '', true)");
  });

  it("con la tienda apagada el aviso nace descartado («inactivo»)", async () => {
    await fijarActivo(c, false);
    const p = await sembrarPedido(c, { estado: "por_validar", pagos: [{ estado: "aprobado" }] });
    await cambiar(p.id, "estado = 'pagado'");
    const [a] = await avisosSql(c, p.id);
    expect(a.tipo).toBe("pago_verificado");
    expect(a.descartado_en).not.toBeNull();
    expect(a.ultimo_error).toBe("inactivo");
  });

  // H7 · n.º 23 de 3d: `vencida:<pedido>` es contrato (la reversa de la pena lee la regla que
  // quedó ahí), así que no cambia de nombre al encolarse. Se renombra al REVERTIR, y un segundo
  // vencimiento deja su propio aviso con su propia regla y sus propias compensaciones.
  describe("reversa de la pena y segundo vencimiento (H7)", () => {
    const encolarVencida = (id: string, datos: object) =>
      c.query(
        `select public._encolar_aviso($1::uuid, 'preventa_vencida', 'clienta', $2::jsonb,
                                      'vencida:' || $1::text, now() + interval '48 hours')`,
        [id, JSON.stringify(datos)],
      );

    it("al volver a preventa_anticipo el aviso vencida: se archiva y el segundo vencimiento encola uno nuevo", async () => {
      const p = await sembrarPedido(c, {
        estado: "cancelado",
        renglones: [{ preventa: true }],
        pagos: [{ concepto: "anticipo", estado: "aprobado", monto: 250 }],
      });
      const viejo = await insertarAviso(c, {
        pedidoId: p.id,
        tipo: "preventa_vencida",
        clave: `vencida:${p.id}`,
        datos: { regla: "retener", compensacion_ids: ["11111111-1111-1111-1111-111111111111"] },
        enviadoEn: new Date().toISOString(),
      });
      const ajeno = await insertarAviso(c, {
        pedidoId: p.id,
        tipo: "recordatorio_liquidar",
        clave: `rec:${p.id}:1`,
      });
      // Igual que `_revertir_pena_preventa`: con la bandera puesta, sin aviso del trigger.
      await c.query("select set_config('saskesita.aviso_especifico', 'on', true)");
      await cambiar(p.id, "estado = 'preventa_anticipo', cancelado_en = null");
      await c.query("select set_config('saskesita.aviso_especifico', '', true)");

      // Segundo vencimiento (otra ronda rechazada, otra regla): ya no choca con la clave vieja.
      await encolarVencida(p.id, {
        regla: "saldo_a_favor",
        compensacion_ids: ["22222222-2222-2222-2222-222222222222"],
      });

      const avisos = await avisosSql(c, p.id);
      const vencidas = avisos.filter((a) => a.tipo === "preventa_vencida");
      expect(vencidas).toHaveLength(2);
      const [primero, segundo] = vencidas;
      expect(Number(primero.id)).toBe(viejo);
      expect(primero.clave_idem).toMatch(new RegExp(`^vencida:${p.id}:rev\\d+$`));
      expect(primero.datos.regla).toBe("retener");
      expect(segundo.clave_idem).toBe(`vencida:${p.id}`);
      expect(segundo.datos.regla).toBe("saldo_a_favor");
      expect(segundo.datos.compensacion_ids).toEqual(["22222222-2222-2222-2222-222222222222"]);
      // Solo se toca ese aviso, y la bandera siguió suprimiendo el aviso genérico.
      expect(avisos.find((a) => Number(a.id) === ajeno)?.clave_idem).toBe(`rec:${p.id}:1`);
      expect(avisos.some((a) => a.clave_idem.startsWith("estado:"))).toBe(false);
    });

    it("un cambio a preventa_anticipo sin aviso vencida: no renombra nada", async () => {
      const p = await sembrarPedido(c, {
        estado: "por_validar",
        renglones: [{ preventa: true }],
        pagos: [{ concepto: "anticipo", estado: "aprobado", monto: 250 }],
      });
      const otro = await insertarAviso(c, { pedidoId: p.id, tipo: "preventa_llego", clave: `llego:${p.id}` });
      await cambiar(p.id, "estado = 'preventa_anticipo'");
      const claves = (await avisosSql(c, p.id)).map((a) => a.clave_idem);
      expect(claves).toContain(`llego:${p.id}`);
      expect(claves.filter((k) => k.startsWith("vencida:"))).toHaveLength(0);
      expect(otro).toBeGreaterThan(0);
    });
  });
});
