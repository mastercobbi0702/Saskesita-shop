/**
 * B7 T6 (Panel 9) · las 6 colas de «Hoy» que no tenían prueba de conteo en
 * tareas_hoy() (0049 §T12, 7): pagos tardíos, sin guía, esperando elección más
 * de 7 días, avisos de pago sin entregar, preventas sin fecha y stock
 * bajo. Si la consulta de una cola se rompe, la tarea desaparece de la bandeja y
 * la dueña no se entera.
 *
 * B7-bis T2: la de preventas sin fecha va aparte, en tareas-hoy-sin-fecha.test.ts
 * (PRUEBA_ENCENDIDO=1, sola): necesita quitar un CHECK de productos con un ALTER
 * (candado exclusivo de toda la tabla), y en `npm run test:db` detenía cualquier
 * lectura de productos de las demás suites mientras esperaba su turno.
 *
 * Cada caso siembra lo que SÍ cuenta y, al lado, lo que casi cuenta pero no
 * (con su dato sube 1; sin él, 0). Todo vive en una transacción REPEATABLE READ
 * que se deshace: una sola foto de la base, así que las suites en paralelo no
 * mueven los conteos, y no queda basura. Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Cola, ResumenHoy } from "@/lib/hoy/tareas";
import { sembrarPedido } from "../helpers/avisos-sql";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { comoPostgres, comoUsuario, enTransaccion } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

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

const hace = (horas: number) => new Date(Date.now() - horas * 3_600_000).toISOString();

/** Siembra sin triggers (replica): estados y fechas que no pasan por las RPC. */
async function sinTriggers(c: Client, siembra: () => Promise<void>): Promise<void> {
  await c.query("set local session_replication_role = replica");
  await siembra();
  await c.query("set local session_replication_role = origin");
}

/** Un comprobante en revisión del primer pago, adjuntado por el panel `horas` atrás. */
async function comprobante(c: Client, pagoId: string, horas: number): Promise<void> {
  await c.query(
    `insert into public.comprobantes (pago_id, archivo_url, origen, nota, subido_en)
     values ($1, $2, 'panel', 'prueba B7 T6', $3)`,
    [pagoId, `${MARCA}/panel/${pagoId}.png`, hace(horas)],
  );
}

/** Una compensación sembrada sin el tope (el pedido de prueba no tiene pagos aprobados). */
async function compensacion(
  c: Client,
  pedidoId: string,
  estado: string,
  creadaHaceHoras: number,
): Promise<void> {
  await sinTriggers(c, async () => {
    await c.query(
      `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago, estado, creado_en)
       values ($1, 'proveedor', array['credito', 'reembolso'], 100, $2, $3)`,
      [pedidoId, estado, hace(creadaHaceHoras)],
    );
  });
}

let nProducto = 0;
/** Un producto con una variante y su inventario, sembrado por SQL dentro de la transacción. */
async function productoConStock(
  c: Client,
  o: { stock: number; estado?: string; preventa?: boolean; varianteActiva?: boolean },
): Promise<string> {
  const k = nProducto++;
  const nombre = `${MARCA} Hoy colas ${k}`;
  const { rows } = await c.query<{ id: string }>(
    `insert into public.productos (nombre, slug, precio_base, estado, pais_origen, es_preventa, anticipo_pct,
                                   fecha_estimada_llegada)
     values ($1, $2, 300, $3::public.estado_producto, 'Japón', $4, case when $4 then 50 end,
             case when $4 then current_date + 60 end)
     returning id`,
    [nombre, `${MARCA}-hoy-colas-${k}`, o.estado ?? "activo", o.preventa ?? false],
  );
  const { rows: v } = await c.query<{ id: string }>(
    "insert into public.variantes (producto_id, sku, activo) values ($1, $2, $3) returning id",
    [rows[0].id, `${MARCA}-hoy-colas-${k}-sku`, o.varianteActiva ?? true],
  );
  await c.query("insert into public.inventario (variante_id, stock_actual, stock_reservado) values ($1, $2, 0)", [
    v[0].id,
    o.stock,
  ]);
  return nombre;
}

describe.skipIf(!HAY_DB)("tareas_hoy(): las colas sin prueba de conteo (B7 T6)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    [jefa, aux, almacen] = await Promise.all([
      crearAdmin("administradora"),
      crearAdmin("auxiliar"),
      crearAdmin("almacen"),
    ]);
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  });

  it("pagos tardíos: la ronda abierta de un pedido cancelado cuenta (ámbar a las 24 h); la de uno vivo no", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const antes = await tareas(c, jefa.userId);
      const antesAux = await tareas(c, aux.userId);

      const tardio = await sembrarPedido(c, { estado: "cancelado" });
      await c.query("update public.pedidos set cancelado_origen = 'plazo', cancelado_en = now() where id = $1", [
        tardio.id,
      ]);
      await comprobante(c, tardio.pagoIds[0], 30);
      // Vivo: su ronda va a «Comprobantes», no a «Pagos tardíos».
      const vivo = await sembrarPedido(c);
      await comprobante(c, vivo.pagoIds[0], 30);

      const despues = await tareas(c, jefa.userId);
      expect(subio(antes, despues, "pagos_tardios")).toEqual({ total: 1, rojos: 0, ambar: 1 });
      expect(subio(antes, despues, "comprobantes").total).toBe(1);
      if (total(antes, "pagos_tardios") === 0) {
        expect(de(despues, "pagos_tardios")?.caso?.etiqueta).toBe(tardio.numero);
      }
      // La auxiliar revisa cobros: también la ve.
      expect(subio(antesAux, await tareas(c, aux.userId), "pagos_tardios").total).toBe(1);
    });
  }, 60_000);

  it("sin guía: en preparación sin guía (o con espacios) cuenta; con guía no", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const antes = await tareas(c, jefa.userId);

      const sinGuia = await sembrarPedido(c, { estado: "en_preparacion" });
      const enBlanco = await sembrarPedido(c, { estado: "en_preparacion" });
      const conGuia = await sembrarPedido(c, { estado: "en_preparacion" });
      await sinTriggers(c, async () => {
        await c.query("update public.pedidos set guia_tracking = '   ' where id = $1", [enBlanco.id]);
        await c.query("update public.pedidos set guia_tracking = 'GUIA-B7-T6' where id = $1", [conGuia.id]);
      });

      const despues = await tareas(c, jefa.userId);
      expect(subio(antes, despues, "sin_guia")).toEqual({ total: 2, rojos: 0, ambar: 0 });
      // Ninguno está «pagado»: «Por preparar» no se mueve.
      expect(subio(antes, despues, "por_preparar").total).toBe(0);
      if (total(antes, "sin_guia") === 0) {
        expect([sinGuia.numero, enBlanco.numero]).toContain(de(despues, "sin_guia")?.caso?.etiqueta);
      }
    });
  }, 60_000);

  it("esperando elección: con más de 7 días cuenta en ámbar; con 6 días, o ya propuesta, no", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const antes = await tareas(c, jefa.userId);
      const antesAux = await tareas(c, aux.userId);

      const vieja = await sembrarPedido(c, { estado: "pagado", pagos: [] });
      await compensacion(c, vieja.id, "esperando_eleccion", 8 * 24);
      const reciente = await sembrarPedido(c, { estado: "pagado", pagos: [] });
      await compensacion(c, reciente.id, "esperando_eleccion", 6 * 24);
      const propuesta = await sembrarPedido(c, { estado: "pagado", pagos: [] });
      await compensacion(c, propuesta.id, "propuesta", 8 * 24);

      const despues = await tareas(c, jefa.userId);
      expect(subio(antes, despues, "esperando_eleccion")).toEqual({ total: 1, rojos: 0, ambar: 1 });
      if (total(antes, "esperando_eleccion") === 0) {
        expect(de(despues, "esperando_eleccion")?.caso?.etiqueta).toBe(vieja.numero);
      }
      // Es dinero de las clientas: la auxiliar no la recibe.
      expect(de(antesAux, "esperando_eleccion")).toBeUndefined();
      expect(de(await tareas(c, aux.userId), "esperando_eleccion")).toBeUndefined();
    });
  }, 60_000);

  it("avisos de liquidación sin entregar: la incidencia de los últimos 14 días cuenta en rojo; la vieja u otra no", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const antes = await tareas(c, jefa.userId);

      async function incidencia(error: string, horas: number): Promise<string> {
        const p = await sembrarPedido(c, { estado: "preventa_anticipo", renglones: [{ preventa: true }] });
        await c.query(
          `insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
           values ('vencer_anticipos_preventa', $1, $2, $3)`,
          [p.id, error, hace(horas)],
        );
        return p.numero;
      }
      const reciente = await incidencia(`AVISO_NO_ENTREGADO:gracia_liquidar:${MARCA}`, 24);
      await incidencia(`AVISO_NO_ENTREGADO:gracia_liquidar:${MARCA}`, 15 * 24); // pasó la ventana de 14 días
      await incidencia(`OTRO_ERROR:${MARCA}`, 24); // no es un aviso sin entregar

      const despues = await tareas(c, jefa.userId);
      expect(subio(antes, despues, "avisos_sin_entregar")).toEqual({ total: 1, rojos: 1, ambar: 0 });
      if (total(antes, "avisos_sin_entregar") === 0) {
        expect(de(despues, "avisos_sin_entregar")?.caso?.etiqueta).toBe(reciente);
      }
      // Su tarjeta lleva a Configuración (correos): solo la administradora.
      expect(de(await tareas(c, aux.userId), "avisos_sin_entregar")).toBeUndefined();
    });
  }, 60_000);

  // Revisión 2 de B7-ter T1 (D-c; T&C 4.2): liberar_reservas_vencidas (0048) le recorre el plazo a un pago por
  // transferencia cuyo recordatorio no salió y deja RECORDATORIO_NO_ENTREGADO. Como el aviso de liquidación,
  // sale en «Hoy» para que la dueña busque a la clienta por WhatsApp (antes solo quedaba en las incidencias).
  it("el recordatorio de pago que no salió (RECORDATORIO_NO_ENTREGADO) también cuenta, en los últimos 14 días", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const antes = await tareas(c, jefa.userId);

      async function incidencia(horas: number): Promise<string> {
        const p = await sembrarPedido(c, { estado: "pendiente_pago" });
        await c.query(
          `insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
           values ('liberar_reservas_vencidas', $1, 'RECORDATORIO_NO_ENTREGADO:recordatorio_pago:' || gen_random_uuid(), $2)`,
          [p.id, hace(horas)],
        );
        return p.numero;
      }
      const reciente = await incidencia(2);
      await incidencia(15 * 24); // pasó la ventana de 14 días

      const despues = await tareas(c, jefa.userId);
      expect(subio(antes, despues, "avisos_sin_entregar")).toEqual({ total: 1, rojos: 1, ambar: 0 });
      if (total(antes, "avisos_sin_entregar") === 0) {
        expect(de(despues, "avisos_sin_entregar")?.caso?.etiqueta).toBe(reciente);
      }
      expect(de(await tareas(c, aux.userId), "avisos_sin_entregar")).toBeUndefined();
    });
  }, 60_000);

  it("stock bajo: 3 piezas o menos de un producto activo de existencia cuentan; 4, una preventa o lo retirado no", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const antes = await tareas(c, jefa.userId);
      const antesAlmacen = await tareas(c, almacen.userId);

      const cero = await productoConStock(c, { stock: 0 });
      await productoConStock(c, { stock: 3 });
      await productoConStock(c, { stock: 4 }); // arriba del umbral (UMBRAL_STOCK_BAJO = 3)
      await productoConStock(c, { stock: 1, preventa: true }); // las preventas no tienen existencias
      await productoConStock(c, { stock: 1, estado: "inactivo" });
      await productoConStock(c, { stock: 1, estado: "borrador" });
      await productoConStock(c, { stock: 1, varianteActiva: false });

      const despues = await tareas(c, jefa.userId);
      expect(subio(antes, despues, "stock_bajo")).toEqual({ total: 2, rojos: 0, ambar: 0 });
      // El caso es el de menos piezas: si no había otro, el sembrado en 0.
      if (total(antes, "stock_bajo") === 0) expect(de(despues, "stock_bajo")?.caso?.etiqueta).toBe(cero);
      // El almacén la ve (inventario); la auxiliar no.
      expect(subio(antesAlmacen, await tareas(c, almacen.userId), "stock_bajo").total).toBe(2);
      expect(de(await tareas(c, aux.userId), "stock_bajo")).toBeUndefined();
    });
  }, 60_000);

  it("mensajes sin contestar (0053): cuenta la que espera respuesta; la contestada, la que solo está sin leer y la resuelta no", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const antes = await tareas(c, jefa.userId);
      const antesAux = await tareas(c, aux.userId);
      const sembrar = async (
        sufijo: string,
        o: { esperando: string | null; sinLeer: string | null; estado: "abierta" | "resuelta"; autor: "clienta" | "tienda" },
      ) => {
        const { rows: cl } = await c.query<{ id: string }>(
          "insert into public.clientes (nombre, email) values ('QA Hoy', $1) returning id",
          [`${MARCA}-colas-chat-${sufijo}@saskesita.test`],
        );
        await c.query(
          `insert into public.conversaciones (cliente_id, estado, esperando_desde, tienda_sin_leer_desde,
                                              ultimo_mensaje_en, ultimo_autor)
           values ($1, $2, $3::timestamptz, $4::timestamptz, now(), $5)`,
          [cl[0].id, o.estado, o.esperando, o.sinLeer, o.autor],
        );
      };
      await sembrar("espera", { esperando: hace(2), sinLeer: hace(2), estado: "abierta", autor: "clienta" }); // cuenta
      await sembrar("contestada", { esperando: null, sinLeer: null, estado: "abierta", autor: "tienda" });
      await sembrar("sin-leer", { esperando: null, sinLeer: hace(3), estado: "abierta", autor: "tienda" }); // contestó sin leer
      await sembrar("resuelta", { esperando: null, sinLeer: null, estado: "resuelta", autor: "clienta" });

      expect(subio(antes, await tareas(c, jefa.userId), "mensajes_sin_contestar")).toEqual({ total: 1, rojos: 0, ambar: 0 });
      expect(subio(antesAux, await tareas(c, aux.userId), "mensajes_sin_contestar").total).toBe(1);
      expect(de(await tareas(c, almacen.userId), "mensajes_sin_contestar")).toBeUndefined();
    });
  }, 60_000);
});
