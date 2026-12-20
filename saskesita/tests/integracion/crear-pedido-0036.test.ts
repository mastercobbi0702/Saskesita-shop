/**
 * 3b · crear_pedido de la 0036 (spec pedido confiable §3.3.1 a–j, A.3, A.5;
 * mapa de la fase 3 §2.3 y §3.3).
 *
 * Lo que cambia frente a 0034/0035:
 *   - toda compra nace en pendiente_pago y el plazo vive en el pago (vence_en);
 *   - el pago inicial dice su concepto (anticipo o completo);
 *   - devuelve el token del enlace privado y encola los dos avisos de creación;
 *   - topes por correo o teléfono: 3 sin pagar y 6 abiertos (COH-39);
 *   - Mercado Pago solo con su bandera; la preventa con Mercado Pago también
 *     nace en pendiente_pago con 24 h (mapa §2.3);
 *   - preventa: anticipo elegido en centavos, mínimo por % o por monto, fecha
 *     estimada obligatoria, llegada prometida a fin de mes y empaque copiado;
 *   - con la tienda activa: casillas de términos y de la pena (A.3);
 *   - copia la regla L2, el tope de la pena y la versión vigente de términos;
 *   - solo aplica saldo a favor vigente, primero el que vence antes (A.5).
 * La tarifa por piezas tiene su propia prueba (tarifa-envio.test.ts).
 *
 * Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anonimo, crearAdmin, crearUsuario } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { conComprobante } from "../helpers/pedido-confiable";
import {
  avisosDePedido,
  crearPedidoMercadoPago,
  crearPedidoSql,
  idsDe,
  pagoDe,
  pedidoDe,
  pedir,
  revertido,
  sql,
} from "../helpers/pedido-y-pago";
import {
  asegurarConfig,
  crearVariante,
  inventarioDe,
  limpiarTodo,
  payloadPedido,
} from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
const HORA = 3_600_000;

/** Horas entre dos instantes (b − a). */
function horasEntre(a: unknown, b: unknown): number {
  return (Date.parse(String(b)) - Date.parse(String(a))) / HORA;
}

/** Enciende la tienda nueva dentro de la transacción `c`. */
async function encender(c: Client) {
  await c.query(
    "update public.configuracion set valor = jsonb_set(valor, '{activo}', 'true') where clave = 'pedido_confiable'",
  );
}

/** Cambia la regla L2 vigente dentro de `c`. */
async function regla(c: Client, valor: "retener" | "saldo_a_favor") {
  await c.query(
    "update public.configuracion set valor = to_jsonb($1::text) where clave = 'preventa_no_liquidada'",
    [valor],
  );
}

/** Publica una versión de términos (queda como la más reciente) dentro de `c`. */
async function publicarVersion(c: Client, version: string, incluyePena: boolean) {
  await c.query(
    `insert into public.terminos_versiones(version, publicado_en, texto, sha256, incluye_pena_l2)
     values ($1, now() + interval '1 hour', 'Texto de prueba de 3b', md5($1) || md5($1), $2)`,
    [version, incluyePena],
  );
}

/** Columnas de un pedido leídas dentro de `c` (lo que se escribió en esa transacción). */
async function pedidoEn(c: Client, numero: unknown) {
  const { rows } = await c.query(
    `select regla_no_liquidada, pena_tope, version_terminos, acepto_terminos_en, acepto_pena_preventa_en
       from public.pedidos where numero = $1`,
    [numero],
  );
  return rows[0] as Record<string, unknown>;
}

describe.skipIf(!HAY_DB)("3b · crear_pedido (0036)", () => {
  beforeAll(async () => {
    await asegurarConfig();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  describe("estado inicial, plazo en el pago, token y avisos", () => {
    it("una transferencia nace en pendiente_pago, con 48 h en el pago y concepto completo", async () => {
      const v = await crearVariante({ precio: 850, stock: 5 });
      const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
      const ped = await pedidoDe(p.id);
      const pago = await pagoDe(p.pagoId);

      expect(p.respuesta.estado).toBe("pendiente_pago");
      expect(ped.estado).toBe("pendiente_pago");
      expect(pago.concepto).toBe("completo");
      expect(horasEntre(ped.creado_en, pago.vence_en)).toBeCloseTo(48, 1);
      expect(Date.parse(String(p.respuesta.pago_vence_en))).toBe(Date.parse(String(pago.vence_en)));
      expect(p.respuesta.envio_piezas).toBe(1);
      expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 1 });
    });

    it("contra entrega: 72 h corridas en el pago y sin costo de envío (A.1.2, A.5)", async () => {
      const v = await crearVariante({ precio: 300, stock: 5 });
      const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], {
        metodo: "contra_entrega",
        cp: "39300",
      });
      const ped = await pedidoDe(p.id);
      const pago = await pagoDe(p.pagoId);

      expect(ped.estado).toBe("pendiente_pago");
      expect(pago.tipo).toBe("contra_entrega");
      expect(horasEntre(ped.creado_en, pago.vence_en)).toBeCloseTo(72, 1);
      expect(Number(p.respuesta.envio)).toBe(0);
      expect(Number(p.respuesta.total)).toBe(300);
    });

    it("devuelve el token del enlace privado y guarda solo su hash, por 30 días", async () => {
      const v = await crearVariante({ precio: 200, stock: 5 });
      const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
      const token = String(p.respuesta.token);

      expect(token).toMatch(/^skp_[A-Za-z0-9_-]{40,}$/);
      const filas = await sql<{ origen: string; dias: string }>(
        `select origen, extract(epoch from expira_en - creado_en) / 86400 as dias
           from public.pedido_accesos
          where pedido_id = $1 and token_hash = extensions.digest($2, 'sha256')`,
        [p.id, token],
      );
      expect(filas).toHaveLength(1);
      expect(filas[0].origen).toBe("checkout");
      expect(Number(filas[0].dias)).toBeCloseTo(30, 1);
    });

    it("encola pedido_recibido y tienda_pedido_nuevo; con la tienda apagada nacen descartados", async () => {
      const v = await crearVariante({ precio: 200, stock: 5 });
      const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
      const avisos = await avisosDePedido(p.id);

      expect(avisos.map((a) => [a.tipo, a.para, a.clave_idem])).toEqual(
        expect.arrayContaining([
          ["pedido_recibido", "clienta", `creado:${p.id}`],
          ["tienda_pedido_nuevo", "tienda", `tienda_creado:${p.id}`],
        ]),
      );
      for (const a of avisos) {
        expect(a.ultimo_error, String(a.tipo)).toBe("inactivo");
        expect(a.descartado_en, String(a.tipo)).not.toBeNull();
      }
    });

    it("aplica solo saldo a favor vigente, primero el que vence antes; si cubre todo, el pago de $0 se aprueba solo", async () => {
      const clienta = await crearUsuario();
      const { data: saldos, error } = await DB.from("saldos_a_favor")
        .insert([
          { cliente_id: clienta.clienteId, monto: 500, origen: "otro", estado: "disponible" },
          { cliente_id: clienta.clienteId, monto: 300, origen: "otro", estado: "disponible" },
          { cliente_id: clienta.clienteId, monto: 400, origen: "otro", estado: "disponible" },
        ])
        .select("id");
      expect(error, error?.message).toBeNull();
      const [vencido, pronto, sinFecha] = (saldos ?? []).map((s) => s.id as string);
      // El trigger de 3a les pone 1 año al insertarlos; aquí se fija cada caso.
      await sql(
        "update public.saldos_a_favor set expira_en = (now() at time zone 'America/Mexico_City')::date - 1 where id = $1",
        [vencido],
      );
      await sql(
        "update public.saldos_a_favor set expira_en = (now() at time zone 'America/Mexico_City')::date + 10 where id = $1",
        [pronto],
      );
      await sql("update public.saldos_a_favor set expira_en = null where id = $1", [sinFecha]);

      const v = await crearVariante({ precio: 400, stock: 5 });
      const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], {
        sb: clienta.sb,
        email: clienta.email,
        usarSaldo: true,
      });

      // 400 + 200 de envío = 600: los 300 del que vence pronto y 300 del que no vence.
      expect(Number(p.respuesta.saldo_aplicado)).toBe(600);
      expect(Number(p.respuesta.a_pagar_hoy)).toBe(0);
      const filas = await sql<{ id: string; monto: string; estado: string; expira_en: string | null }>(
        "select id, monto::text as monto, estado::text as estado, expira_en::text as expira_en from public.saldos_a_favor where id = any($1::uuid[])",
        [[vencido, pronto, sinFecha]],
      );
      const de = (id: string) => filas.find((f) => f.id === id);
      expect(de(vencido)).toMatchObject({ estado: "disponible", monto: "500.00" });
      expect(de(pronto)?.estado).toBe("usado");
      expect(de(sinFecha)).toMatchObject({ estado: "disponible", monto: "100.00", expira_en: null });
      // A pagar 0 → el pago de $0 se aprueba solo y el pedido queda pagado (T2).
      expect((await pagoDe(p.pagoId)).estado).toBe("aprobado");
      expect((await pedidoDe(p.id)).estado).toBe("pagado");
    });

    it("dos saldos que nacieron y vencen igual: se gasta primero el de menor id (orden único de locks)", async () => {
      const clienta = await crearUsuario();
      const { data: saldos, error } = await DB.from("saldos_a_favor")
        .insert([
          { cliente_id: clienta.clienteId, monto: 500, origen: "otro", estado: "disponible" },
          { cliente_id: clienta.clienteId, monto: 500, origen: "otro", estado: "disponible" },
        ])
        .select("id");
      expect(error, error?.message).toBeNull();
      const [menor, mayor] = (saldos ?? []).map((s) => s.id as string).sort();
      // El de menor id se reescribe al final: queda detrás en el heap, así que
      // sin el desempate por id se leería (y gastaría) después.
      for (const id of [mayor, menor]) {
        await sql(
          `update public.saldos_a_favor
              set creado_en = '2026-01-01T12:00:00Z',
                  expira_en = (now() at time zone 'America/Mexico_City')::date + 30
            where id = $1`,
          [id],
        );
      }

      const v = await crearVariante({ precio: 400, stock: 5 });
      const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], {
        sb: clienta.sb,
        email: clienta.email,
        usarSaldo: true,
      });

      // 400 + 200 de envío = 600: los 500 del de menor id y 100 del otro.
      expect(Number(p.respuesta.saldo_aplicado)).toBe(600);
      const filas = await sql<{ id: string; monto: string; estado: string }>(
        "select id, monto::text as monto, estado::text as estado from public.saldos_a_favor where id = any($1::uuid[])",
        [[menor, mayor]],
      );
      const de = (id: string) => filas.find((f) => f.id === id);
      expect(de(menor)?.estado).toBe("usado");
      expect(de(mayor)).toMatchObject({ estado: "disponible", monto: "400.00" });
    });

    it("el auth_uid del payload solo cuenta con service_role", async () => {
      const clienta = await crearUsuario();
      const v = await crearVariante({ precio: 200, stock: 5 });
      const items = [{ variante_id: v.varianteId, cantidad: 1 }];

      const delServidor = await pedir(items, {
        sb: admin(),
        email: clienta.email,
        extra: { auth_uid: clienta.userId },
      });
      // A mano con el cliente anónimo: pedir() ya llama como la tienda web, con service role (B7 T2).
      const r = await anonimo().rpc("crear_pedido", { payload: { ...payloadPedido(items), auth_uid: clienta.userId } });
      expect(r.error).toBeNull();
      const deAnonimo = await idsDe(r.data as Record<string, unknown>);

      expect((await pedidoDe(delServidor.id)).cliente_id).toBe(clienta.clienteId);
      expect((await pedidoDe(deAnonimo.id)).cliente_id).toBeNull();
    });
  });

  describe("validaciones y topes", () => {
    it("valida el correo con el mismo patrón que la tienda web (REGEX_CORREO)", async () => {
      const v = await crearVariante({ precio: 200, stock: 5 });
      for (const email of ["ana@sinpunto", "ana @correo.com", "sin-arroba.com"]) {
        await expect(
          pedir([{ variante_id: v.varianteId, cantidad: 1 }], { email }),
        ).rejects.toThrow(/EMAIL_INVALIDO/);
      }
    });

    it("topes por correo: 3 sin pagar y 6 abiertos (COH-39)", async () => {
      const correo = `${MARCA}-topes@saskesita.test`;
      const v = await crearVariante({ precio: 50, stock: 20 });
      const uno = () => pedir([{ variante_id: v.varianteId, cantidad: 1 }], { email: correo });

      const a = await uno();
      const b = await uno();
      const c = await uno();
      await expect(uno()).rejects.toThrow(/DEMASIADOS_PEDIDOS_SIN_PAGO/);

      // Con su comprobante pasan a por_validar: dejan de contar como «sin pagar».
      for (const p of [a, b, c]) await conComprobante(p.pagoId);
      const d = await uno();
      await uno();
      await uno(); // 6 abiertos: 3 por_validar + 3 pendiente_pago
      await expect(uno()).rejects.toThrow(/DEMASIADOS_PEDIDOS_SIN_PAGO/);

      await conComprobante(d.pagoId); // 4 por_validar + 2 pendiente_pago = 6 abiertos
      await expect(uno()).rejects.toThrow(/DEMASIADOS_PEDIDOS_ABIERTOS/);
    }, 120_000);

    it("el tope también cuenta por teléfono, con correos distintos", async () => {
      // Único por corrida: la limpieza borra por correo (MARCA), no por teléfono.
      const telefono = `744${String(Date.now()).slice(-7)}`;
      const v = await crearVariante({ precio: 50, stock: 20 });
      const uno = () =>
        pedir([{ variante_id: v.varianteId, cantidad: 1 }], { extra: { telefono } });

      await uno();
      await uno();
      await uno();
      await expect(uno()).rejects.toThrow(/DEMASIADOS_PEDIDOS_SIN_PAGO/);
    }, 120_000);

    it("un pedido en preventa_anticipo cuenta entre los abiertos", async () => {
      const correo = `${MARCA}-topes-preventa@saskesita.test`;
      const pv = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 50 });
      const uno = () => pedir([{ variante_id: pv.varianteId, cantidad: 1 }], { email: correo });

      // 4 con el anticipo ya pagado (preventa_anticipo) + 2 sin pagar = 6 abiertos.
      for (let i = 0; i < 4; i++) {
        const p = await uno();
        await sql("update public.pedidos set estado = 'preventa_anticipo' where id = $1", [p.id]);
      }
      await uno();
      await uno();
      await expect(uno()).rejects.toThrow(/DEMASIADOS_PEDIDOS_ABIERTOS/);
    }, 120_000);
  });

  describe("Mercado Pago (decisión 9; mapa §2.3)", () => {
    it("con la bandera apagada, Mercado Pago (y SPEI, que no existe) responden METODO_NO_DISPONIBLE", async () => {
      const v = await crearVariante({ precio: 200, stock: 5 });
      for (const metodo of ["mercadopago", "spei_auto"]) {
        await expect(
          pedir([{ variante_id: v.varianteId, cantidad: 1 }], { metodo }),
        ).rejects.toThrow(/METODO_NO_DISPONIBLE/);
      }
      expect(await inventarioDe(v.varianteId), "no apartó nada").toEqual({
        stock_actual: 5,
        stock_reservado: 0,
      });
    });

    it("con la bandera encendida nace en pendiente_pago con 24 h; la preventa también y el webhook la pasa a preventa_anticipo", async () => {
      const contado = await crearVariante({ precio: 500, stock: 5 });
      const pv = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 50 });

      const c = await idsDe(
        await crearPedidoMercadoPago(payloadPedido([{ variante_id: contado.varianteId, cantidad: 1 }])),
      );
      const pedC = await pedidoDe(c.id);
      const pagoC = await pagoDe(c.pagoId);
      expect(pedC.estado).toBe("pendiente_pago");
      expect(pagoC).toMatchObject({ tipo: "mercadopago", concepto: "completo" });
      expect(horasEntre(pedC.creado_en, pagoC.vence_en)).toBeCloseTo(24, 1);

      const p = await idsDe(
        await crearPedidoMercadoPago(payloadPedido([{ variante_id: pv.varianteId, cantidad: 1 }])),
      );
      const pedP = await pedidoDe(p.id);
      const pagoP = await pagoDe(p.pagoId);
      expect(pedP.estado, "ya no nace en preventa_anticipo (T3)").toBe("pendiente_pago");
      expect(pagoP).toMatchObject({ tipo: "mercadopago", concepto: "anticipo" });
      expect(horasEntre(pedP.creado_en, pagoP.vence_en)).toBeCloseTo(24, 1);

      const ok = await DB.rpc("confirmar_pago_externo", {
        p_numero: p.numero,
        p_referencia: `${MARCA}-mp-3b`,
      });
      expect(ok.error, ok.error?.message).toBeNull();
      expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");

      const [bandera] = await sql<{ valor: { activo: boolean } }>(
        "select valor from public.configuracion where clave = 'mercadopago'",
      );
      expect(bandera.valor.activo, "el helper deja la bandera como estaba").toBe(false);
    });
  });

  describe("preventa", () => {
    it("sin anticipo elegido toma el mínimo y guarda anticipo_minimo, llegada prometida a fin de mes y el empaque", async () => {
      const pv = await crearVariante({
        precio: 1000,
        stock: 0,
        esPreventa: true,
        anticipoPct: 50,
        fechaEstimada: "2027-03-10",
        detallesEmpaque: "Caja con esquina golpeada",
      });
      const p = await pedir([{ variante_id: pv.varianteId, cantidad: 1, anticipo: null }]);
      const [r] = await sql(
        `select anticipo_monto::text as anticipo_monto, saldo_monto::text as saldo_monto,
                anticipo_minimo::text as anticipo_minimo, llegada_prometida::text as llegada_prometida,
                detalles_empaque
           from public.pedido_items where pedido_id = $1`,
        [p.id],
      );
      expect(r).toEqual({
        anticipo_monto: "500.00",
        saldo_monto: "500.00",
        anticipo_minimo: "500.00",
        llegada_prometida: "2027-03-31",
        detalles_empaque: "Caja con esquina golpeada",
      });
      expect((await pagoDe(p.pagoId)).concepto).toBe("anticipo");
      expect(Number(p.respuesta.a_pagar_hoy)).toBe(700); // 500 + 200 de envío
    });

    it("con la fecha estimada ya pasada, la llegada prometida es el día de la compra (hora del Centro)", async () => {
      const pv = await crearVariante({ precio: 800, stock: 0, esPreventa: true, fechaEstimada: "2026-01-15" });
      const p = await pedir([{ variante_id: pv.varianteId, cantidad: 1 }]);
      const [r] = await sql<{ llegada: string; hoy: string }>(
        `select i.llegada_prometida::text as llegada,
                (now() at time zone 'America/Mexico_City')::date::text as hoy
           from public.pedido_items i where i.pedido_id = $1`,
        [p.id],
      );
      expect(r.llegada).toBe(r.hoy);
    });

    it("acepta adelantar más del mínimo, con centavos exactos (§9.1)", async () => {
      const pv = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 30 });
      const p = await pedir([{ variante_id: pv.varianteId, cantidad: 1, anticipo: 700.25 }]);
      const [r] = await sql(
        `select anticipo_monto::text as anticipo_monto, saldo_monto::text as saldo_monto,
                anticipo_minimo::text as anticipo_minimo
           from public.pedido_items where pedido_id = $1`,
        [p.id],
      );
      expect(r).toEqual({ anticipo_monto: "700.25", saldo_monto: "299.75", anticipo_minimo: "300.00" });
      expect(Number(p.respuesta.saldo_posterior)).toBe(299.75);
    });

    it("rechaza un anticipo con más de 2 decimales, que no es número o que sale de [mínimo, total]", async () => {
      const pv = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 50 });
      const con = (anticipo: unknown) =>
        pedir([{ variante_id: pv.varianteId, cantidad: 1, anticipo: anticipo as number }]);

      await expect(con(500.005)).rejects.toThrow(/ANTICIPO_INVALIDO/);
      await expect(con("600")).rejects.toThrow(/ANTICIPO_INVALIDO/);
      await expect(con(499.99)).rejects.toThrow(/ANTICIPO_FUERA_DE_RANGO/);
      await expect(con(1000.01)).rejects.toThrow(/ANTICIPO_FUERA_DE_RANGO/);
      await expect(con(1000)).resolves.toBeTruthy(); // pagar completo es válido
    });

    it("con anticipo mínimo por pieza, el mínimo es monto × cantidad sin pasar del total", async () => {
      const pv = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoMinimoMonto: 150 });
      const p = await pedir([{ variante_id: pv.varianteId, cantidad: 2 }]);
      const [r] = await sql(
        "select anticipo_monto::text as a, saldo_monto::text as s, anticipo_minimo::text as m from public.pedido_items where pedido_id = $1",
        [p.id],
      );
      expect(r).toEqual({ a: "300.00", s: "1700.00", m: "300.00" });

      const barata = await crearVariante({ precio: 100, stock: 0, esPreventa: true, anticipoMinimoMonto: 150 });
      const q = await pedir([{ variante_id: barata.varianteId, cantidad: 1 }]);
      const [s] = await sql(
        "select anticipo_monto::text as a, saldo_monto::text as s from public.pedido_items where pedido_id = $1",
        [q.id],
      );
      expect(s).toEqual({ a: "100.00", s: "0.00" });
    });

    it("una preventa sin fecha estimada ya no puede existir (A.5, RL-14; desde la fase 5, el CHECK)", async () => {
      // Fase 5 (spec preventas §1): chk_productos_preventa_fecha la rechaza al guardar,
      // antes de que crear_pedido tenga que responder PREVENTA_SIN_FECHA.
      await expect(crearVariante({ precio: 900, stock: 0, esPreventa: true, fechaEstimada: null })).rejects.toThrow(
        /chk_productos_preventa_fecha/,
      );
    });
  });

  describe("términos y pena de la preventa (A.3)", () => {
    it("con la tienda apagada no pide casillas y copia la regla L2, el tope de la pena y la versión vigente", async () => {
      const pv = await crearVariante({ precio: 1000, stock: 0, esPreventa: true });
      const p = await pedir([{ variante_id: pv.varianteId, cantidad: 1 }]);
      const [vigente] = await sql<{ version: string | null }>(
        "select (select version from public.terminos_versiones order by publicado_en desc limit 1) as version",
      );

      expect(await pedidoDe(p.id)).toMatchObject({
        regla_no_liquidada: "saldo_a_favor",
        pena_tope: "todo_lo_adelantado",
        version_terminos: vigente.version,
        acepto_terminos_en: null,
        acepto_pena_preventa_en: null,
      });
      expect(p.respuesta.version_terminos).toBe(vigente.version);

      // La regla se copia al crear: cambiarla después no toca el pedido hecho.
      const otra = await revertido(async (c) => {
        await regla(c, "retener");
        const r = await crearPedidoSql(c, payloadPedido([{ variante_id: pv.varianteId, cantidad: 1 }]));
        return (await pedidoEn(c, r.numero)).regla_no_liquidada;
      });
      expect(otra).toBe("retener");
      expect((await pedidoDe(p.id)).regla_no_liquidada).toBe("saldo_a_favor");
    });

    it("con la tienda activa exige aceptar los términos y guarda cuándo y qué versión", async () => {
      const v = await crearVariante({ precio: 300, stock: 5 });
      const items = [{ variante_id: v.varianteId, cantidad: 1 }];

      await revertido(async (c) => {
        await encender(c);
        // payloadPedido trae las casillas aceptadas (B7 T2): aquí falta la de Términos.
        await expect(crearPedidoSql(c, { ...payloadPedido(items), acepta_terminos: false })).rejects.toThrow(
          /FALTA_ACEPTAR_TERMINOS/,
        );
      });

      await revertido(async (c) => {
        await encender(c);
        await publicarVersion(c, "98.1", false);
        const r = await crearPedidoSql(c, {
          ...payloadPedido(items),
          acepta_terminos: true,
          acepta_privacidad: true,
        });
        expect(r.version_terminos).toBe("98.1");
        const ped = await pedidoEn(c, r.numero);
        expect(ped.version_terminos).toBe("98.1");
        expect(ped.acepto_terminos_en).not.toBeNull();
        expect(ped.acepto_pena_preventa_en, "sin preventa no hay pena").toBeNull();
      });
    });

    it("con dos versiones publicadas en el mismo instante guarda la mayor (999.10 > 999.2), igual que obtener_config_publica", async () => {
      const jefa = await crearAdmin();
      const v = await crearVariante({ precio: 300, stock: 5 });

      await revertido(async (c) => {
        // Misma transacción → mismo now() en publicado_en.
        await c.query("select set_config('request.jwt.claims', $1, true)", [
          JSON.stringify({ sub: jefa.userId, role: "authenticated" }),
        ]);
        for (const version of ["999.2", "999.10"]) {
          await c.query("select public.publicar_terminos($1, 'Texto de prueba de 3b', false)", [version]);
        }
        await c.query("select set_config('request.jwt.claims', '', true)");

        const r = await crearPedidoSql(c, payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]));
        const { rows } = await c.query<{ vigente: string }>(
          "select public.obtener_config_publica()->>'terminos_version_vigente' as vigente",
        );
        expect(rows[0].vigente).toBe("999.10");
        expect(r.version_terminos).toBe("999.10");
        expect((await pedidoEn(c, r.numero)).version_terminos).toBe("999.10");
      });
    });

    it("en modo retener exige la casilla de la pena solo si queda saldo de preventa (COH-34)", async () => {
      const conSaldo = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 50 });
      const completa = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 100 });
      const casillas = { acepta_terminos: true, acepta_privacidad: true };

      await revertido(async (c) => {
        await encender(c);
        await regla(c, "retener");
        await expect(
          crearPedidoSql(c, {
            ...payloadPedido([{ variante_id: conSaldo.varianteId, cantidad: 1 }]),
            ...casillas,
            acepta_pena_preventa: false,
          }),
        ).rejects.toThrow(/FALTA_ACEPTAR_PENA_PREVENTA/);
      });

      await revertido(async (c) => {
        await encender(c);
        await regla(c, "retener");
        const r = await crearPedidoSql(c, {
          ...payloadPedido([{ variante_id: conSaldo.varianteId, cantidad: 1 }]),
          ...casillas,
          acepta_pena_preventa: true,
        });
        const ped = await pedidoEn(c, r.numero);
        expect(ped.regla_no_liquidada).toBe("retener");
        expect(ped.acepto_pena_preventa_en).not.toBeNull();
      });

      await revertido(async (c) => {
        await encender(c);
        await regla(c, "retener");
        const r = await crearPedidoSql(c, {
          ...payloadPedido([{ variante_id: completa.varianteId, cantidad: 1 }]),
          ...casillas,
          acepta_pena_preventa: false,
        });
        expect(r.numero, "pagada completa: sin casilla de pena").toBeTruthy();
      });
    });
  });
});
