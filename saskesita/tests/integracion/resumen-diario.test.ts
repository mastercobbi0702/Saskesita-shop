/**
 * B7 T6 (Faltantes 19) · el resumen diario de las 08:00 a la tienda
 * (`resumen_diario_tienda()`, 0036 §F4; lo corre el job
 * `resumen-retrasos-saskesita`, `0 14 * * *` UTC). Es lo primero que ve la
 * dueña y solo 3 de sus 16 secciones tenían prueba.
 *
 * Por cada sección se siembra lo que SÍ entra y, al lado, lo que casi entra
 * pero no: el caso sembrado aparece en su sección y el que no cumple no sale.
 * Las secciones globales (procesos que fallaron y la cuota de subidas) se
 * prueban además completas: con su dato salen y sin él la sección no existe.
 * Al final, con las 16 sembradas, el correo las lista todas y en su orden.
 *
 * Todo dentro de una transacción que se deshace (también el resumen de hoy que
 * ya hubiera, que se borra para poder volver a armarlo). Se SALTA sin Supabase
 * local.
 */
import type { Client } from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import type { Render } from "@/lib/avisos/plantillas/componer";
import { insertarAviso, sembrarPedido, type OpcionesPedido, type PedidoSql } from "../helpers/avisos-sql";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { enTransaccion } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

const hace = (horas: number) => new Date(Date.now() - horas * 3_600_000).toISOString();
const dentroDe = (horas: number) => hace(-horas);
const DIA = 24;

interface Seccion {
  clave: string;
  titulo: string;
  elementos: string[];
}

/** Borra el resumen de hoy (dentro de la transacción), lo vuelve a armar y devuelve sus secciones. */
async function resumen(c: Client): Promise<Seccion[]> {
  const { rows: k } = await c.query<{ k: string }>(
    "select 'resumen:' || ((now() at time zone 'America/Mexico_City')::date)::text as k",
  );
  await c.query("delete from public.avisos where clave_idem = $1", [k[0].k]);
  await c.query("select public.resumen_diario_tienda()");
  const { rows } = await c.query<{ datos: { secciones: Seccion[] } }>(
    "select datos from public.avisos where clave_idem = $1",
    [k[0].k],
  );
  return rows[0]?.datos.secciones ?? [];
}

const elementosDe = (secciones: Seccion[], clave: string) =>
  secciones.find((s) => s.clave === clave)?.elementos ?? [];

/** Siembra sin triggers (replica): estados, fechas y compensaciones que no pasan por las RPC. */
async function sinTriggers<T>(c: Client, siembra: () => Promise<T>): Promise<T> {
  await c.query("set local session_replication_role = replica");
  try {
    return await siembra();
  } finally {
    await c.query("set local session_replication_role = origin");
  }
}

const pedido = (c: Client, o: OpcionesPedido = {}) => sinTriggers(c, () => sembrarPedido(c, o));

async function comprobante(c: Client, p: PedidoSql, horas: number): Promise<void> {
  await c.query(
    `insert into public.comprobantes (pago_id, archivo_url, origen, nota, subido_en)
     values ($1, $2, 'panel', 'prueba B7 T6', $3)`,
    [p.pagoIds[0], `${MARCA}/panel/${p.pagoIds[0]}.png`, hace(horas)],
  );
}

interface Comp {
  estado: string;
  causa?: string;
  creadoEn?: string;
  propuestaEn?: string | null;
  elegidoEn?: string | null;
  reclamadoEn?: string | null;
}

async function compensacion(c: Client, p: PedidoSql, o: Comp): Promise<void> {
  await sinTriggers(c, () =>
    c.query(
      `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago, estado, creado_en,
                                          propuesta_en, elegido_en, disponible_desde, reclamado_en,
                                          opcion_elegida)
       values ($1, $2, array['credito', 'reembolso'], 100, $3, coalesce($4::timestamptz, now()),
               $5, $6, $6, $7, case when $3 = 'por_transferir' then 'reembolso' end)`,
      [p.id, o.causa ?? "proveedor", o.estado, o.creadoEn ?? null, o.propuestaEn ?? null, o.elegidoEn ?? null,
        o.reclamadoEn ?? null],
    ),
  );
}

async function devolucion(
  c: Client,
  p: PedidoSql,
  o: { tipo: string; horas: number; enviadoEn?: string | null },
): Promise<void> {
  await c.query(
    `insert into public.devoluciones (pedido_id, tipo, estado, solicitada_en, avisado_en, origen_aviso, enviado_en)
     values ($1, $2, 'solicitada', $3, $3, 'correo', $4)`,
    [p.id, o.tipo, hace(o.horas), o.enviadoEn ?? null],
  );
}

/** Un pedido enviado hace `dias` días: su única fila de bitácora del envío lleva esa fecha. */
async function enviadoHace(c: Client, dias: number): Promise<PedidoSql> {
  const p = await pedido(c, { estado: "enviado", pagos: [{ estado: "aprobado" }] });
  await sinTriggers(c, () =>
    c.query(
      `insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues, creado_en)
       values ('pedidos', $1, 'UPDATE', '{"estado": "en_preparacion"}'::jsonb, '{"estado": "enviado"}'::jsonb, $2)`,
      [p.id, hace(dias * DIA)],
    ),
  );
  return p;
}

/** Una corrida de pg_cron; runid negativo para no chocar con la secuencia de pg_cron. */
let runid = -770_000;
async function corrida(c: Client, job: string, estado: string, horas: number): Promise<string> {
  const { rows } = await c.query<{ elemento: string }>(
    `insert into cron.job_run_details (jobid, runid, job_pid, database, username, command, status,
                                       return_message, start_time, end_time)
     select j.jobid, $2, 0, current_database(), 'postgres', j.command, $3, $4, $5, $5
       from cron.job j where j.jobname = $1
     returning (select j.jobname from cron.job j where j.jobid = job_run_details.jobid) || ' · '
               || to_char(start_time at time zone 'America/Mexico_City', 'DD/MM HH24:MI') as elemento`,
    [job, runid--, estado, `prueba B7 T6 ${MARCA}`, hace(horas)],
  );
  expect(rows, `el job ${job} existe`).toHaveLength(1);
  return rows[0].elemento;
}

async function subidasDeHoy(c: Client, n: number): Promise<void> {
  await c.query(
    `insert into public.rate_limits (clave, ventana_inicio, conteo)
     values ('subidas:global', to_timestamp(floor(extract(epoch from now()) / 86400) * 86400), $1)
     on conflict (clave, ventana_inicio) do update set conteo = excluded.conteo`,
    [n],
  );
}

async function cuota(c: Client): Promise<{ tope: number; al70: number; mb: string; topeMb: string }> {
  const { rows } = await c.query<{ tope: number; mb: string; tope_mb: string }>(
    `select (q->>'tope_subidas')::int as tope, q->>'mb' as mb, q->>'tope_mb' as tope_mb
       from (select public._cuota_subidas() as q) x`,
  );
  return { tope: rows[0].tope, al70: Math.ceil(0.7 * rows[0].tope), mb: rows[0].mb, topeMb: rows[0].tope_mb };
}

interface Caso {
  clave: string;
  titulo: string;
  /** Siembra el caso que entra y el que no; devuelve los elementos que deben salir y los que no. */
  sembrar: (c: Client) => Promise<{ si: string[]; no: string[] }>;
}

/** Las 16 secciones, en el orden del resumen (0036 §F4). */
const CASOS: Caso[] = [
  {
    clave: "revisiones_24h",
    titulo: "Comprobantes en revisión hace más de 24 h",
    sembrar: async (c) => {
      const si = await pedido(c);
      await comprobante(c, si, 25);
      const no = await pedido(c);
      await comprobante(c, no, 23);
      return { si: [si.numero], no: [no.numero] };
    },
  },
  {
    clave: "vencen_hoy",
    titulo: "Pagos por transferencia que vencen hoy",
    sembrar: async (c) => {
      // A la mitad entre ahora y el fin del día de la tienda (hora del Centro): siempre «hoy».
      const { rows } = await c.query<{ hoy: string; manana: string }>(
        `with f as (select (((now() at time zone 'America/Mexico_City')::date + 1)::timestamp
                             at time zone 'America/Mexico_City') as fin)
         select (now() + (f.fin - now()) / 2)::text as hoy, (f.fin + interval '2 hours')::text as manana from f`,
      );
      const si = await pedido(c, { pagos: [{ venceEn: rows[0].hoy }] });
      const manana = await pedido(c, { pagos: [{ venceEn: rows[0].manana }] });
      const contraEntrega = await pedido(c, { metodo: "contra_entrega", paqueteria: null, pagos: [{ venceEn: rows[0].hoy }] });
      return { si: [si.numero], no: [manana.numero, contraEntrega.numero] };
    },
  },
  {
    clave: "contra_entrega_24h",
    titulo: "Contra entregas cuyo apartado vence en las próximas 24 h",
    sembrar: async (c) => {
      const si = await pedido(c, { metodo: "contra_entrega", paqueteria: null, pagos: [{ venceEn: dentroDe(2) }] });
      const no = await pedido(c, { metodo: "contra_entrega", paqueteria: null, pagos: [{ venceEn: dentroDe(30) }] });
      return { si: [si.numero], no: [no.numero] };
    },
  },
  {
    clave: "en_gracia",
    titulo: "Saldos de preventa en sus días de gracia",
    sembrar: async (c) => {
      const { rows } = await c.query<{ g: number }>("select public._plazo('gracia_liquidar_dias')::int as g");
      const saldo = (venceEn: string) =>
        pedido(c, {
          estado: "preventa_anticipo",
          renglones: [{ preventa: true }],
          pagos: [{ concepto: "saldo", monto: 250, venceEn }],
        });
      const si = await saldo(hace(1));
      const pasada = await saldo(hace((rows[0].g + 1) * DIA)); // ya pasó la gracia
      const futura = await saldo(dentroDe(DIA)); // todavía no vence
      return { si: [si.numero], no: [pasada.numero, futura.numero] };
    },
  },
  {
    clave: "esperando_aviso",
    titulo: "Saldos de preventa esperando el aviso «¡Llegó!»",
    sembrar: async (c) => {
      const saldo = (estado: string) =>
        pedido(c, {
          estado,
          renglones: [{ preventa: true }],
          pagos: [{ concepto: "saldo", monto: 250, venceEn: null }],
        });
      const si = await saldo("preventa_anticipo");
      const no = await saldo("cancelado");
      return { si: [si.numero], no: [no.numero] };
    },
  },
  {
    clave: "propuestas_retraso",
    titulo: "Ofertas por retraso sin confirmar",
    sembrar: async (c) => {
      const si = await pedido(c, { estado: "preventa_anticipo", pagos: [] });
      await compensacion(c, si, { estado: "propuesta", causa: "retraso", propuestaEn: hace(1) });
      const no = await pedido(c, { estado: "preventa_anticipo", pagos: [] });
      await compensacion(c, no, { estado: "esperando_eleccion", causa: "retraso", propuestaEn: hace(1) });
      return { si: [si.numero], no: [no.numero] };
    },
  },
  {
    clave: "propuestas_manana",
    titulo: "Ofertas por retraso que saldrán solas mañana",
    sembrar: async (c) => {
      const si = await pedido(c, { estado: "preventa_anticipo", pagos: [] });
      await compensacion(c, si, { estado: "propuesta", causa: "retraso", propuestaEn: hace(10 * DIA) });
      const no = await pedido(c, { estado: "preventa_anticipo", pagos: [] });
      await compensacion(c, no, { estado: "propuesta", causa: "retraso", propuestaEn: hace(0) });
      return { si: [si.numero], no: [no.numero] };
    },
  },
  {
    clave: "reembolsos_3_dias",
    titulo: "Reembolsos por transferir con 3 días hábiles o más",
    sembrar: async (c) => {
      const si = await pedido(c, { estado: "cancelado", pagos: [] });
      await compensacion(c, si, { estado: "por_transferir", elegidoEn: hace(10 * DIA) });
      const no = await pedido(c, { estado: "cancelado", pagos: [] });
      await compensacion(c, no, { estado: "por_transferir", elegidoEn: hace(0) });
      return { si: [si.numero], no: [no.numero] };
    },
  },
  {
    clave: "eleccion_7_dias",
    titulo: "Compensaciones esperando la elección de la clienta hace más de 7 días",
    sembrar: async (c) => {
      const si = await pedido(c, { estado: "cancelado", pagos: [] });
      await compensacion(c, si, { estado: "esperando_eleccion", creadoEn: hace(8 * DIA) });
      const no = await pedido(c, { estado: "cancelado", pagos: [] });
      await compensacion(c, no, { estado: "esperando_eleccion", creadoEn: hace(6 * DIA) });
      return { si: [si.numero], no: [no.numero] };
    },
  },
  {
    clave: "sin_entregar_20",
    titulo: "Pedidos enviados hace más de 20 días hábiles sin marcar «Entregado»",
    sembrar: async (c) => {
      const si = await enviadoHace(c, 45);
      const no = await enviadoHace(c, 5);
      return { si: [si.numero], no: [no.numero] };
    },
  },
  {
    clave: "devoluciones_sin_guia",
    titulo: "Devoluciones sin envío de la pieza después de 10 días hábiles",
    sembrar: async (c) => {
      const si = await pedido(c, { estado: "entregado", pagos: [{ estado: "aprobado" }] });
      await devolucion(c, si, { tipo: "revocacion", horas: 30 * DIA });
      const reciente = await pedido(c, { estado: "entregado", pagos: [{ estado: "aprobado" }] });
      await devolucion(c, reciente, { tipo: "revocacion", horas: 2 * DIA });
      const yaLaMando = await pedido(c, { estado: "entregado", pagos: [{ estado: "aprobado" }] });
      await devolucion(c, yaLaMando, { tipo: "revocacion", horas: 30 * DIA, enviadoEn: hace(5 * DIA) });
      return { si: [si.numero], no: [reciente.numero, yaLaMando.numero] };
    },
  },
  {
    clave: "reclamaciones_10_dias",
    titulo: "Reclamaciones con 10 días o más (el plazo legal es de 15)",
    sembrar: async (c) => {
      const entregado = () => pedido(c, { estado: "entregado", pagos: [{ estado: "aprobado" }] });
      const porDevolucion = await entregado();
      await devolucion(c, porDevolucion, { tipo: "defecto", horas: 11 * DIA });
      const porCompensacion = await entregado();
      await compensacion(c, porCompensacion, {
        estado: "esperando_eleccion",
        causa: "defecto",
        reclamadoEn: hace(11 * DIA),
      });
      const reciente = await entregado();
      await devolucion(c, reciente, { tipo: "defecto", horas: 9 * DIA });
      const arrepentimiento = await entregado(); // revocación: no es reclamación
      await devolucion(c, arrepentimiento, { tipo: "revocacion", horas: 11 * DIA });
      return {
        si: [porDevolucion.numero, porCompensacion.numero],
        no: [reciente.numero, arrepentimiento.numero],
      };
    },
  },
  {
    clave: "avisos_fallidos",
    titulo: "Correos con fallas en las últimas 24 h",
    sembrar: async (c) => {
      async function aviso(horas: number, ultimoError: string, descartado: boolean): Promise<string> {
        const id = await insertarAviso(c, {
          pedidoId: null,
          tipo: "prueba",
          para: "tienda",
          creadoEn: hace(horas),
          caducaEn: dentroDe(DIA),
        });
        await c.query(
          "update public.avisos set ultimo_error = $2, descartado_en = case when $3 then now() end where id = $1",
          [id, ultimoError, descartado],
        );
        return `#${id} prueba`;
      }
      return {
        si: [await aviso(1, "proveedor caído", false), await aviso(1, "rebotó", true)],
        no: [
          await aviso(1, "premisa", true), // descartado a propósito: no es falla
          await aviso(1, `agrupado:${MARCA}`, true),
          await aviso(25, "proveedor caído", false), // de antes de las 24 h
        ],
      };
    },
  },
  {
    clave: "corridas_fallidas",
    titulo: "Procesos automáticos que fallaron en 24 h",
    sembrar: async (c) => ({
      si: [await corrida(c, "mantenimiento-saskesita", "failed", 1)],
      no: [
        await corrida(c, "liberar-reservas-saskesita", "failed", 25),
        await corrida(c, "recordatorios-saskesita", "succeeded", 1),
      ],
    }),
  },
  {
    clave: "incidencias",
    titulo: "Incidencias de los procesos en 24 h",
    sembrar: async (c) => {
      async function incidencia(horas: number): Promise<string> {
        const error = `${MARCA}-incidencia-${horas}h`;
        await c.query(
          "insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en) values ('liberar_reservas', null, $1, $2)",
          [error, hace(horas)],
        );
        return `liberar_reservas: ${error}`;
      }
      return { si: [await incidencia(1)], no: [await incidencia(25)] };
    },
  },
  {
    clave: "cuota_subidas",
    titulo: "Cuota diaria de subidas de comprobantes al 70 %",
    sembrar: async (c) => {
      const { al70 } = await cuota(c);
      await subidasDeHoy(c, al70);
      const q = await cuota(c);
      return { si: [`Subidas: ${al70} de ${q.tope} · MB: ${q.mb} de ${q.topeMb}`], no: [] };
    },
  },
];

describe.skipIf(!HAY_DB)("resumen_diario_tienda(): las 16 secciones del resumen de las 08:00 (B7 T6)", () => {
  afterAll(async () => {
    await limpiarTodo();
  });

  it.each(CASOS.map((k) => [k.clave, k] as const))(
    "%s: el caso sembrado aparece y el que no cumple no sale",
    async (_clave, caso) => {
      await enTransaccion(async (c) => {
        const { si, no } = await caso.sembrar(c);
        const secciones = await resumen(c);
        const seccion = secciones.find((s) => s.clave === caso.clave);
        expect(seccion?.titulo).toBe(caso.titulo);
        for (const e of si) expect(seccion?.elementos, `«${e}» en ${caso.clave}`).toContain(e);
        for (const e of no) expect(seccion?.elementos ?? [], `«${e}» fuera de ${caso.clave}`).not.toContain(e);
      });
    },
    60_000,
  );

  it("procesos que fallaron: sin una falla en 24 h la sección no sale", async () => {
    await enTransaccion(async (c) => {
      await c.query("delete from cron.job_run_details where status = 'failed' and start_time > now() - interval '24 hours'");
      await corrida(c, "liberar-reservas-saskesita", "failed", 25);
      await corrida(c, "recordatorios-saskesita", "succeeded", 1);
      expect(elementosDe(await resumen(c), "corridas_fallidas")).toEqual([]);
      const falla = await corrida(c, "mantenimiento-saskesita", "failed", 1);
      expect(elementosDe(await resumen(c), "corridas_fallidas")).toEqual([falla]);
    });
  }, 60_000);

  it("cuota de subidas: debajo del 70 % la sección no sale; al 70 %, sí", async () => {
    await enTransaccion(async (c) => {
      const { al70 } = await cuota(c);
      await subidasDeHoy(c, al70 - 1);
      expect(elementosDe(await resumen(c), "cuota_subidas")).toEqual([]);
      await subidasDeHoy(c, al70);
      expect(elementosDe(await resumen(c), "cuota_subidas")).toHaveLength(1);
    });
  }, 60_000);

  it("con las 16 sembradas, el correo de la mañana las lista todas, en su orden", async () => {
    await enTransaccion(async (c) => {
      for (const caso of CASOS) await caso.sembrar(c);
      const secciones = await resumen(c);
      expect(secciones.map((s) => s.clave)).toEqual(CASOS.map((k) => k.clave));

      const { rows } = await c.query<{ fecha: string }>(
        "select ((now() at time zone 'America/Mexico_City')::date)::text as fecha",
      );
      const correo = PLANTILLAS.tienda_resumen(
        { datos: { fecha: rows[0].fecha, secciones } } as unknown as Render,
        "http://localhost:3100",
      );
      expect(correo.titulo).toBe("Pendientes de hoy");
      expect(correo.parrafos).toHaveLength(16);
      CASOS.forEach((k, i) =>
        expect(correo.parrafos[i]).toMatch(new RegExp(`^${k.titulo.replace(/[()«»%.*+?^$|[\]\\]/g, "\\$&")} \\(\\d+\\): `)),
      );
    });
  }, 90_000);
});
