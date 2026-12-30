/**
 * Fase 6 · tareas_hoy() (spec panel-hoy §1 y §8) contra la Supabase LOCAL: cada
 * rol recibe sus colas en el orden fijo (= colasVisibles); la puerta exige el
 * segundo factor como el resto de las RPC del panel (0034); los conteos y el
 * semáforo de cada cola suben con lo que se siembra y el caso más viejo es el
 * de la vista. Todo lo sembrado vive en una transacción REPEATABLE READ que se
 * deshace: las suites en paralelo no mueven los conteos. Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { colasVisibles, type Cola, type ResumenHoy } from "@/lib/hoy/tareas";
import { anonimo, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { comoPostgres, comoUsuario, enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { crearPedidoSql } from "../helpers/pedido-y-pago";
import { crearVariante, limpiarTodo, payloadPedido, type Variante } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
// CLABE de prueba con dígito verificador válido (la misma de 3j); no es una cuenta real.
const CLABE = "012180001234567899";

interface Respuesta {
  colas: Cola[];
  resumen: ResumenHoy | null;
}

async function tareas(c: Client, userId: string): Promise<Respuesta> {
  await comoUsuario(c, userId);
  const { rows } = await c.query<{ r: Respuesta }>("select public.tareas_hoy() as r");
  await comoPostgres(c);
  return rows[0].r;
}

const de = (t: Respuesta, clave: string) => t.colas.find((x) => x.clave === clave);
const total = (t: Respuesta, clave: string) => de(t, clave)?.total ?? Number.NaN;
const rojos = (t: Respuesta, clave: string) => de(t, clave)?.rojos ?? Number.NaN;
const ambar = (t: Respuesta, clave: string) => de(t, clave)?.ambar ?? Number.NaN;
/** Cuánto subió una cola entre dos lecturas de la misma foto de la base. */
const subio = (antes: Respuesta, despues: Respuesta, clave: string) => ({
  total: total(despues, clave) - total(antes, clave),
  rojos: rojos(despues, clave) - rojos(antes, clave),
  ambar: ambar(despues, clave) - ambar(antes, clave),
});

const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();
const dentroDe = (dias: number) => hace(-dias);

let n = 0;
/** Un pedido nuevo con su primer pago, creado con la RPC real. */
async function nuevoPedido(c: Client, varianteId: string, metodo = "transferencia_manual") {
  const r = await crearPedidoSql(c, {
    ...payloadPedido([{ variante_id: varianteId, cantidad: 1 }], { metodo }),
    telefono: `744${String(Date.now() + n++).slice(-7)}`,
    acepta_terminos: true,
    acepta_privacidad: true,
  });
  const { rows } = await c.query<{ id: string; pago_id: string; monto: string }>(
    `select pe.id, pg.id as pago_id, pg.monto
       from public.pedidos pe join public.pagos pg on pg.pedido_id = pe.id
      where pe.numero = $1 order by pg.creado_en limit 1`,
    [r.numero],
  );
  return { numero: r.numero as string, ...rows[0] };
}

/** Siembra sin triggers (replica): fechas en el pasado y bitácoras viejas no pasan por las RPC. */
async function sinTriggers(c: Client, siembra: () => Promise<void>): Promise<void> {
  await c.query("set local session_replication_role = replica");
  await siembra();
  await c.query("set local session_replication_role = origin");
}

/** Un pedido «enviado» hace `dias` días: su única fila de bitácora lleva esa fecha. */
async function pedidoEnviadoHace(c: Client, dias: number, marca: string): Promise<void> {
  await sinTriggers(c, async () => {
    const { rows } = await c.query<{ id: string }>(
      `insert into public.pedidos (numero, email, estado, subtotal, envio_costo, total, metodo_pago, paqueteria, direccion_envio, guia_tracking)
       values ($1, $2, 'enviado', 100, 0, 100, 'transferencia_manual', 'estafeta', '{}'::jsonb, 'GUIA-PRUEBA')
       returning id`,
      [`${MARCA}-env-${marca}`, `${MARCA}-env-${marca}@saskesita.test`],
    );
    await c.query(
      `insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues, creado_en)
       values ('pedidos', $1, 'UPDATE', '{"estado": "en_preparacion"}'::jsonb, '{"estado": "enviado"}'::jsonb, $2)`,
      [rows[0].id, hace(dias)],
    );
  });
}

describe.skipIf(!HAY_DB)("tareas_hoy() (fase 6)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  let v: Variante;

  beforeAll(async () => {
    jefa = await crearAdmin("administradora");
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
    v = await crearVariante({ precio: 400, stock: 60 });
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  });

  it.each(["administradora", "auxiliar", "almacen"] as const)(
    "%s recibe sus colas, en el orden fijo y con las de 0 incluidas",
    async (rol) => {
      const u = { administradora: jefa, auxiliar: aux, almacen }[rol];
      const t = await enTransaccion((c) => tareas(c, u.userId));
      expect(t.colas.map((x) => x.clave)).toEqual(colasVisibles(rol));
      for (const x of t.colas) {
        expect(x.total, x.clave).toBeGreaterThanOrEqual(x.rojos + x.ambar);
        if (x.total === 0) expect(x.caso, x.clave).toBeNull();
      }
      if (rol === "almacen") expect(t.resumen).toBeNull();
      else expect(t.resumen).toEqual(expect.objectContaining({ pedidos_nuevos: expect.any(Number) }));
    },
  );

  it("sin sesión de personal no hay tareas", async () => {
    const r = await anonimo().rpc("tareas_hoy");
    expect(r.error).not.toBeNull();
  });

  it("con 2FA enrolado, una sesión aal1 no recibe tareas y una aal2 sí (la misma puerta que es_admin, 0034)", async () => {
    const protegida = await crearAdmin("administradora");
    await enTransaccion(async (c) => {
      // Un factor verificado, como lo dejaría Supabase Auth (igual que endurecimiento-0034.test.ts).
      await c.query(
        `insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
         values (gen_random_uuid(), $1, 'QA fase 6', 'totp', 'verified', now(), now())`,
        [protegida.userId],
      );
      await comoUsuario(c, protegida.userId); // aal1: solo la contraseña
      expect(await errorSql(c, "select public.tareas_hoy()")).toMatch(/ROL_INSUFICIENTE/);
      await comoPostgres(c);
      await c.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: protegida.userId, role: "authenticated", aal: "aal2" }),
      ]);
      await c.query("set local role authenticated");
      const { rows } = await c.query<{ r: Respuesta }>("select public.tareas_hoy() as r");
      await comoPostgres(c);
      expect(rows[0].r.colas.length).toBeGreaterThan(0);
    });
  }, 60_000);

  it("cuenta lo que se siembra, toma el caso más viejo de la vista y pinta en rojo lo vencido", async () => {
    await enTransaccion(async (c) => {
      // Una sola foto de la base para toda la prueba: los conteos no se mueven por otras suites.
      await c.query("set transaction isolation level repeatable read");
      const antes = await tareas(c, jefa.userId);

      // 1) Una ronda por revisar.
      const a = await nuevoPedido(c, v.varianteId);
      const { rows: comp } = await c.query<{ id: string }>(
        `insert into public.comprobantes (pago_id, archivo_url, origen, nota)
         values ($1, $2, 'panel', 'prueba fase 6') returning id`,
        [a.pago_id, `${MARCA}/panel/${a.pago_id}.png`],
      );
      // 2) Un pago que vence hoy.
      const b = await nuevoPedido(c, v.varianteId);
      await c.query("update public.pagos set vence_en = public._fin_de_dia(now()) where id = $1", [b.pago_id]);
      // 3) La clienta canceló.
      const k = await nuevoPedido(c, v.varianteId);
      await c.query(
        `update public.pedidos set estado = 'cancelado', cancelado_origen = 'clienta', cancelado_en = now()
          where id = $1`,
        [k.id],
      );
      // 4) Un producto activo sin foto ni país.
      await c.query(
        `insert into public.productos (nombre, slug, precio_base, estado) values ($1, $2, 100, 'activo')`,
        [`${MARCA} Sin foto`, `${MARCA}-sin-foto-hoy`],
      );

      const medio = await tareas(c, jefa.userId);
      expect(total(medio, "comprobantes") - total(antes, "comprobantes")).toBe(1);
      expect(total(medio, "esperando_hoy") - total(antes, "esperando_hoy")).toBe(1);
      expect(total(medio, "cancelaciones_clienta") - total(antes, "cancelaciones_clienta")).toBe(1);
      expect(rojos(medio, "cancelaciones_clienta") - rojos(antes, "cancelaciones_clienta")).toBe(1);
      expect(total(medio, "sin_foto") - total(antes, "sin_foto")).toBe(1);
      expect(total(medio, "sin_pais") - total(antes, "sin_pais")).toBe(1);

      await comoUsuario(c, jefa.userId);
      const { rows: viejo } = await c.query<{ numero: string }>(
        "select numero from public.v_revisiones_por_revisar order by ronda_desde, numero limit 1",
      );
      await comoPostgres(c);
      expect(de(medio, "comprobantes")?.caso?.etiqueta).toBe(viejo[0].numero);

      // 5) Aprobar con $50 de más: el pedido pasa a «por preparar» y nace un pago de más.
      await comoUsuario(c, jefa.userId);
      const { rows: ap } = await c.query<{ r: { excedente_id: string } }>(
        "select public.aprobar_revision($1, array[$2]::uuid[], $3, null) as r",
        [a.pago_id, comp[0].id, Number(a.monto) + 50],
      );
      await c.query(
        "select public.registrar_eleccion_compensacion($1, 'reembolso', $2, 'Ana Prueba', 'BBVA', true, $3)",
        [ap[0].r.excedente_id, CLABE, "Lo pidió por WhatsApp (prueba fase 6)"],
      );
      await comoPostgres(c);
      await c.query(
        `update public.compensaciones
            set elegido_en = now() - interval '10 days', disponible_desde = now() - interval '9 days',
                transferir_antes_de = now() - interval '1 day'
          where id = $1`,
        [ap[0].r.excedente_id],
      );

      const despues = await tareas(c, jefa.userId);
      expect(total(despues, "comprobantes") - total(antes, "comprobantes")).toBe(0);
      expect(total(despues, "por_preparar") - total(antes, "por_preparar")).toBe(1);
      expect(total(despues, "pagos_de_mas") - total(antes, "pagos_de_mas")).toBe(1);
      expect(rojos(despues, "pagos_de_mas") - rojos(antes, "pagos_de_mas")).toBe(1);
      // La auxiliar no ve dinero.
      const deAux = await tareas(c, aux.userId);
      expect(de(deAux, "pagos_de_mas")).toBeUndefined();
      expect(total(deAux, "por_preparar")).toBe(total(despues, "por_preparar"));
    });
  }, 90_000);

  it("reclamaciones: rojo pasado responder_antes_de y ámbar a los 10 días; devoluciones sin guía en ámbar", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const antes = await tareas(c, jefa.userId);

      async function devolucion(tipo: string, dias: number, responderAntesDe: string | null, enviadoEn: string | null) {
        const p = await nuevoPedido(c, v.varianteId);
        await c.query(
          `insert into public.devoluciones
             (pedido_id, tipo, estado, solicitada_en, avisado_en, origen_aviso, responder_antes_de, enviado_en)
           values ($1, $2, 'solicitada', $3, $3, 'correo', $4, $5)`,
          [p.id, tipo, hace(dias), responderAntesDe, enviadoEn],
        );
      }
      await devolucion("defecto", 20, hace(1), null); // pasó responder_antes_de: rojo
      await devolucion("defecto", 11, dentroDe(4), null); // 11 días y aún en plazo: ámbar
      await devolucion("defecto", 2, dentroDe(13), null); // reciente: sin semáforo
      await devolucion("revocacion", 30, null, null); // sin guía de regreso pasados 10 hábiles: ámbar
      await devolucion("revocacion", 30, null, hace(5)); // ya mandó su guía: sin semáforo

      const despues = await tareas(c, jefa.userId);
      expect(subio(antes, despues, "reclamaciones")).toEqual({ total: 3, rojos: 1, ambar: 1 });
      expect(subio(antes, despues, "devoluciones")).toEqual({ total: 2, rojos: 0, ambar: 1 });
    });
  }, 90_000);

  // B5 T12 (7): una reclamación «repuesta» (reponer_pieza, 0048 §13) sin la guía de la pieza nueva
  // sigue siendo tarea: nada más le recordaba a la dueña mandar la guía prometida. Con la guía, sale.
  it("reclamaciones: la repuesta sin guía de la pieza nueva cuenta; con guía, no (B5 T12)", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const antes = await tareas(c, jefa.userId);

      async function repuesta(guia: string | null): Promise<string> {
        const p = await nuevoPedido(c, v.varianteId);
        await c.query(
          `insert into public.devoluciones
             (pedido_id, tipo, estado, solicitada_en, avisado_en, origen_aviso, repuesta_en, reposicion_piezas,
              reposicion_guia, reposicion_paqueteria)
           values ($1, 'defecto', 'repuesta', $2, $2, 'correo', $3, '[]'::jsonb, $4::text,
                   case when $4::text is null then null else 'estafeta'::public.paqueteria end)`,
          [p.id, hace(5), hace(2), guia],
        );
        return p.numero;
      }
      await repuesta("GUIA-REPUESTA-T12");
      const sinGuia = await repuesta(null);

      const despues = await tareas(c, jefa.userId);
      expect(subio(antes, despues, "reclamaciones")).toEqual({ total: 1, rojos: 0, ambar: 0 });
      // Si no hay otra más vieja, es el caso que se muestra (desde que se repuso).
      if (total(antes, "reclamaciones") === 0) expect(de(despues, "reclamaciones")?.caso?.etiqueta).toBe(sinGuia);
    });
  }, 90_000);

  // B5 T12 (3; revisión): _vencer_preventa deja la incidencia PREVENTA_PAGADA_SIN_PIEZA cuando una
  // preventa pagada completa no tiene su pieza en el inventario (datos legados). El pedido pasa a
  // «pagado» (listo para preparar) y nada se lo mostraba a la dueña: ahora es una tarea mientras el
  // pedido no sale (pagado o en preparación), una por pedido.
  it("preventas: la preventa pagada sin su pieza cuenta en rojo mientras el pedido no sale (B5 T12)", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const antes = await tareas(c, jefa.userId);
      const antesAux = await tareas(c, aux.userId);

      async function sinPieza(estado: string, veces = 1): Promise<string> {
        const p = await nuevoPedido(c, v.varianteId);
        await sinTriggers(c, async () => {
          await c.query("update public.pedidos set estado = $2::public.estado_pedido where id = $1", [p.id, estado]);
        });
        for (let i = 0; i < veces; i++) {
          await c.query(
            `insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
             values ('vencer_anticipos_preventa', $1, 'PREVENTA_PAGADA_SIN_PIEZA:' || $2 || ':1', $3)`,
            [p.id, v.varianteId, hace(3 - i)],
          );
        }
        return p.numero;
      }
      const pagado = await sinPieza("pagado", 2); // dos incidencias del mismo pedido: una tarea
      await sinPieza("en_preparacion");
      await sinPieza("enviado"); // ya salió: no cuenta

      const despues = await tareas(c, jefa.userId);
      expect(subio(antes, despues, "preventas_sin_pieza")).toEqual({ total: 2, rojos: 2, ambar: 0 });
      if (total(antes, "preventas_sin_pieza") === 0) {
        expect(de(despues, "preventas_sin_pieza")?.caso?.etiqueta).toBe(pagado);
      }
      // La auxiliar prepara los pedidos: también la ve.
      expect(subio(antesAux, await tareas(c, aux.userId), "preventas_sin_pieza")).toEqual({
        total: 2,
        rojos: 2,
        ambar: 0,
      });
    });
  }, 90_000);

  it("retraso a menos de 24 h, liquidación en gracia, contra entrega de hoy y enviado a más de 20 días hábiles", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const antes = await tareas(c, jefa.userId);

      // Propuestas de retraso: la de hace 10 días sale sola ya (ámbar); la de ahora, hasta dentro de 3 hábiles.
      for (const dias of [10, 0]) {
        const p = await nuevoPedido(c, v.varianteId);
        await c.query(
          `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago, estado, propuesta_en)
           values ($1, 'retraso', array['credito', 'reembolso'], 100, 'propuesta', $2)`,
          [p.id, hace(dias)],
        );
      }
      // Liquidaciones: una pasó su fecha y va en gracia (rojo); otra vence hoy (ámbar).
      for (const vence of [hace(1), null]) {
        const p = await nuevoPedido(c, v.varianteId);
        await c.query("update public.pedidos set estado = 'preventa_anticipo' where id = $1", [p.id]);
        await c.query(
          `insert into public.pagos (pedido_id, tipo, monto, concepto, vence_en)
           values ($1, 'transferencia_manual', 100, 'saldo', coalesce($2::timestamptz, public._fin_de_dia(now())))`,
          [p.id, vence],
        );
      }
      // Contra entrega: el apartado de 72 h termina hoy (rojo) y mañana (ámbar).
      for (const dia of [0, 1]) {
        const p = await nuevoPedido(c, v.varianteId, "contra_entrega");
        await c.query("update public.pagos set vence_en = public._fin_de_dia(now() + make_interval(days => $2)) where id = $1", [
          p.pago_id,
          dia,
        ]);
      }
      // Enviados: uno hace 45 días (más de 20 hábiles) y otro hace 5.
      await pedidoEnviadoHace(c, 45, "viejo");
      await pedidoEnviadoHace(c, 5, "reciente");

      const despues = await tareas(c, jefa.userId);
      expect(subio(antes, despues, "retrasos")).toEqual({ total: 2, rojos: 0, ambar: 1 });
      expect(subio(antes, despues, "liquidaciones")).toEqual({ total: 2, rojos: 1, ambar: 1 });
      expect(subio(antes, despues, "contra_entrega")).toEqual({ total: 2, rojos: 1, ambar: 1 });
      expect(subio(antes, despues, "enviados_sin_entregar")).toEqual({ total: 1, rojos: 0, ambar: 1 });
    });
  }, 90_000);

  it("preventas: cierra hoy y una clienta espera piezas cuya fecha estimada ya pasó", async () => {
    const pv = await crearVariante({ precio: 500, stock: 0, esPreventa: true, anticipoPct: 50 });
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const antes = await tareas(c, jefa.userId);

      // Cierra hoy a las 23:59 (hora del Centro); mientras sigue abierta, la clienta aparta una pieza.
      await sinTriggers(c, async () => {
        await c.query("update public.productos set preventa_cierre_en = public._fin_de_dia(now()) where id = $1", [
          pv.productoId,
        ]);
      });
      await nuevoPedido(c, pv.varianteId);
      // Después la fecha estimada se queda en el pasado.
      await sinTriggers(c, async () => {
        await c.query(
          `update public.productos
              set fecha_estimada_llegada = (now() at time zone 'America/Mexico_City')::date - 5
            where id = $1`,
          [pv.productoId],
        );
      });

      const despues = await tareas(c, jefa.userId);
      expect(subio(antes, despues, "cierres_hoy")).toEqual({ total: 1, rojos: 0, ambar: 1 });
      expect(subio(antes, despues, "preventas_atrasadas")).toEqual({ total: 1, rojos: 0, ambar: 1 });
    });
  }, 90_000);

  it("«Avísame»: cuenta a quien espera algo que ya es comprable (fase 4)", async () => {
    const conStock = await crearVariante({ precio: 150, stock: 4 });
    const sinStock = await crearVariante({ precio: 150, stock: 0 });
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const antes = await tareas(c, jefa.userId);
      await c.query(
        `insert into public.avisame (tipo, variante_id, email)
         values ('reposicion', $1, $3), ('reposicion', $2, $4)`,
        [conStock.varianteId, sinStock.varianteId, `${MARCA}-avisame-a@saskesita.test`, `${MARCA}-avisame-b@saskesita.test`],
      );
      const despues = await tareas(c, jefa.userId);
      // Solo cuenta el de la variante con piezas; el otro espera, pero no hay nada que avisar.
      expect(subio(antes, despues, "avisame")).toEqual({ total: 1, rojos: 0, ambar: 0 });
      // El almacén también la ve (inventario).
      expect(de(await tareas(c, almacen.userId), "avisame")).toBeDefined();
    });
  }, 60_000);

  // B7-bis T7 (P2/9): el resumen de «Todo al día» cuenta lo de HOY (hora del Centro), contra la base.
  it("resumen del día: pedidos nuevos, comprobantes aprobados y envíos de hoy; lo de ayer y lo que no cambió de estado no cuentan", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const antes = await tareas(c, aux.userId);

      // +1 pedido nuevo (creado ahora).
      const p = await nuevoPedido(c, v.varianteId);
      await sinTriggers(c, async () => {
        // +1 comprobante aprobado hoy; el aprobado hace 2 días no cuenta.
        for (const [revisado, sufijo] of [
          [new Date().toISOString(), "hoy"],
          [hace(2), "antier"],
        ]) {
          await c.query(
            `insert into public.comprobantes (pago_id, archivo_url, origen, estado_revision, revisado_en)
             values ($1, $2, 'panel', 'aceptado', $3)`,
            [p.pago_id, `${MARCA}/panel/${p.pago_id}-${sufijo}.png`, revisado],
          );
        }
        // +1 envío de hoy (en preparación → enviado); el de hace 2 días y el que ya estaba enviado, no.
        for (const [antesEstado, cuando] of [
          ["en_preparacion", new Date().toISOString()],
          ["en_preparacion", hace(2)],
          ["enviado", new Date().toISOString()],
        ]) {
          await c.query(
            `insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues, creado_en)
             values ('pedidos', $1, 'UPDATE', jsonb_build_object('estado', $2::text), '{"estado": "enviado"}'::jsonb, $3)`,
            [p.id, antesEstado, cuando],
          );
        }
      });

      const despues = await tareas(c, aux.userId);
      const r0 = antes.resumen!;
      const r1 = despues.resumen!;
      expect({
        pedidos_nuevos: r1.pedidos_nuevos - r0.pedidos_nuevos,
        comprobantes_aprobados: r1.comprobantes_aprobados - r0.comprobantes_aprobados,
        envios: r1.envios - r0.envios,
      }).toEqual({ pedidos_nuevos: 1, comprobantes_aprobados: 1, envios: 1 });

      // Y las cifras son las de la base desde la medianoche del Centro.
      const { rows } = await c.query<{ pedidos: number; comprobantes: number; envios: number }>(
        `with hoy as (select (date_trunc('day', now() at time zone 'America/Mexico_City')
                              at time zone 'America/Mexico_City') as ini)
         select (select count(*)::int from public.pedidos, hoy where creado_en >= hoy.ini) as pedidos,
                (select count(*)::int from public.comprobantes, hoy
                  where estado_revision = 'aceptado' and revisado_en >= hoy.ini) as comprobantes,
                (select count(*)::int from public.auditoria_pedidos a, hoy
                  where a.tabla = 'pedidos' and a.creado_en >= hoy.ini and a.datos_despues->>'estado' = 'enviado'
                    and a.datos_antes->>'estado' is distinct from 'enviado') as envios`,
      );
      expect(r1).toEqual({
        pedidos_nuevos: rows[0].pedidos,
        comprobantes_aprobados: rows[0].comprobantes,
        envios: rows[0].envios,
      });
      // El almacén no tiene resumen: su «Todo al día» dice «No tienes pendientes.».
      expect((await tareas(c, almacen.userId)).resumen).toBeNull();
    });
  }, 60_000);

  it("mensajes sin contestar (0053): ámbar a las 24 h y rojo a las 48 h; el caso más viejo sin nombre ni teléfono; el almacén no la ve", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const antes = await tareas(c, aux.userId);
      const conversaciones: string[] = [];
      for (const horas of [1, 30, 50]) {
        const { rows: cl } = await c.query<{ id: string }>(
          "insert into public.clientes (nombre, email) values ('QA Hoy', $1) returning id",
          [`${MARCA}-hoy-chat-${horas}@saskesita.test`],
        );
        const { rows } = await c.query<{ id: string }>(
          `insert into public.conversaciones (cliente_id, esperando_desde, ultimo_mensaje_en, ultimo_autor)
           values ($1, now() - make_interval(hours => $2), now() - make_interval(hours => $2), 'clienta')
           returning id`,
          [cl[0].id, horas],
        );
        conversaciones.push(rows[0].id);
      }
      const despues = await tareas(c, aux.userId);
      expect(subio(antes, despues, "mensajes_sin_contestar")).toEqual({ total: 3, rojos: 1, ambar: 1 });
      const caso = de(despues, "mensajes_sin_contestar")!.caso!;
      if (total(antes, "mensajes_sin_contestar") === 0) expect(caso.id).toBe(conversaciones[2]);
      expect(caso).toMatchObject({ etiqueta: null, vence: null, telefono: null });
      expect(total(await tareas(c, jefa.userId), "mensajes_sin_contestar")).toBe(total(despues, "mensajes_sin_contestar"));
      expect(de(await tareas(c, almacen.userId), "mensajes_sin_contestar")).toBeUndefined();
    });
  }, 60_000);
});
