/**
 * B4 T12 · reversa-0048.sql regresa las funciones que la 0048 redefine a su
 * definición vigente de antes (copia literal de la 0005, la 0034, la 0036, la
 * 0037, la 0046 y la 0047, con los mismos permisos; _render_aviso_pedido es el cuerpo de
 * _render_aviso de la 0036, que la 0039 renombró), vuelve a crear
 * cancelar_pedido_panel de 4 argumentos y registrar_bonificacion, y quita lo
 * que la 0048 creó: las 14 funciones nuevas, los 3 triggers (2 de comprobantes y 1 de pagos),
 * las columnas, los CHECKs, el índice, la clave «devoluciones» y el bucket de
 * las fotos con su política. Lo que tiene datos se queda (una columna con
 * valores, un CHECK que una fila necesita, el bucket con fotos, lo de una
 * reclamación repuesta, B4-bis T18).
 * Huella: md5 de pg_get_functiondef de las funciones (y sus permisos), las
 * columnas, los CHECKs, el índice, la clave, el bucket, la política y los
 * triggers. Reversa → H0; reversa otra vez → H0; 0048 → H1; 0048 otra vez → H1;
 * reversa → H0. No corre con un paquete por volver, con dinero registrado con
 * la 0048 (bonificación o «pago incompleto» vivos, un descuento por daño, lo
 * recibido de un pago incompleto en un pedido sin cancelar), con un paquete
 * perdido ya repuesto en un pedido sin entregar (B4-bis T18b: la función de antes
 * no conoce REPOSICION_HECHA), si con las funciones de antes la bolsa de un
 * pedido queda negativa, ni si la 0049 sigue aplicada (las demás pruebas la
 * quitan antes con sin0049, en la misma transacción). Corre todo DENTRO de una transacción que se deshace.
 * Toma candados fuertes (pedidos, compensaciones, devoluciones, comprobantes,
 * configuración y storage), así que corre SOLA:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0048.test.ts
 */
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { sembrarPedido } from "../helpers/avisos-sql";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { sin0049, sinDatosDe0048 } from "../helpers/reversas";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";

const A0005 = "0005_admin_cuenta_puntos.sql";
const A0034 = "0034_endurecimiento_auditoria.sql";
const A0036 = "0036_pedido_confiable.sql";
const A0037 = "0037_pedido_confiable_cierre.sql";
const A0046 = "0046_checkout_precios_saldo.sql";
const A0047 = "0047_pagos_comprobantes.sql";

/**
 * Las 24 que la 0048 redefine con la misma firma y la migración con su
 * definición vigente antes de la 0048 (R1). `enArchivo` es el nombre con que esa
 * migración la define: la 0039 renombró _render_aviso a _render_aviso_pedido sin
 * tocar su cuerpo.
 */
const REDEFINIDAS: { firma: string; archivo: string; enArchivo?: string }[] = [
  // B4-bis T16: el bloque del retraso solo en la primera elección (cambiar a saldo a favor, T&C 10.7).
  {
    firma:
      "_aplicar_eleccion(uuid,text,text,text,text,text,timestamp with time zone)",
    archivo: A0046,
  },
  { firma: "_bolsa(uuid)", archivo: A0036 },
  {
    firma: "_cancelar_renglones_preventa(uuid,uuid[],text,text)",
    archivo: A0036,
  },
  { firma: "_compensaciones_tope()", archivo: A0036 },
  { firma: "_mi_pedido_cancelacion(uuid)", archivo: A0036 },
  // B4-bis T17: «Mi pedido» dice de cuánto sería el saldo a favor (credito).
  { firma: "_mi_pedido_compensaciones(uuid,boolean)", archivo: A0036 },
  { firma: "_pagos_guarda()", archivo: A0036 },
  // B7-ter T3: tampoco deja preparar ni enviar con saldo de preventa por liquidar.
  { firma: "_pedidos_escritura_directa()", archivo: A0037 },
  {
    firma: "_render_aviso_pedido(avisos)",
    archivo: A0036,
    enArchivo: "_render_aviso",
  },
  { firma: "_vencer_preventa(uuid,uuid)", archivo: A0036 },
  { firma: "ajustar_inventario(uuid,integer,text,text)", archivo: A0005 },
  // B7-ter T1: devuelve justo lo que encoló.
  {
    firma: "anunciar_enlaces_pedidos_abiertos(timestamp with time zone)",
    archivo: A0036,
  },
  {
    firma: "aprobar_revision(uuid,uuid[],numeric,text,text,date)",
    archivo: A0047,
  },
  { firma: "cancelar_pedido(uuid,text)", archivo: A0034 },
  {
    firma: "cancelar_preventa_renglones(uuid,uuid[],text,text)",
    archivo: A0036,
  },
  { firma: "confirmar_recibido(text,text,uuid)", archivo: A0036 },
  { firma: "liberar_reservas_vencidas()", archivo: A0047 },
  // B7-ter T1 (D-a): las fechas que captura la dueña, no antes de la compra.
  {
    firma:
      "marcar_compensacion_transferida(uuid,text,text,text,timestamp with time zone,text,text)",
    archivo: A0036,
  },
  {
    firma: "marcar_devolucion_enviada(uuid,text,timestamp with time zone)",
    archivo: A0036,
  },
  { firma: "marcar_devolucion_recibida(uuid,text,text)", archivo: A0036 },
  { firma: "rechazar_devolucion(uuid,text,text)", archivo: A0036 },
  // B4-bis T15: la 0048 la topa con lo recibido sin registrar (pedido vivo).
  {
    firma:
      "registrar_compensacion_manual(uuid,text,numeric,text[],text,timestamp with time zone,uuid)",
    archivo: A0036,
  },
  // B7-ter T1 (D-b): la 0048 la hace devolver jsonb; la reversa la borra antes de crearla.
  {
    firma:
      "registrar_devolucion_panel(uuid,text,text,timestamp with time zone,uuid[],text)",
    archivo: A0036,
  },
  { firma: "solicitar_devolucion(text,text,uuid,text,uuid[])", archivo: A0036 },
];
/** Las que la 0048 borra (una cambia de firma): la reversa las vuelve a crear como en la 0036. */
const DE_ANTES = [
  "cancelar_pedido_panel(uuid,text,text,jsonb)",
  "registrar_bonificacion(uuid,numeric,text)",
];
const PANEL_5 = "cancelar_pedido_panel(uuid,text,text,jsonb,text)";
/** Las que la 0048 crea. */
const NUEVAS = [
  "_compensar_recibido(uuid,uuid,text,boolean)",
  "_comprobantes_recibido()",
  "_comprobantes_recibido_cancelado()",
  // B4-bis T15: el trigger de pagos (lo recibido de un cargo que se cierra) y la guarda de reactivación.
  "_pagos_cerrado_recibido()",
  "_pedido_reactivable(uuid,uuid)",
  "_recibido_de_pago(uuid)",
  "_recibido_sin_registrar(uuid)",
  "_recibir_devolucion(uuid,text,text,numeric,text,text[],boolean)",
  "marcar_existencia_entregada(uuid)",
  "paquetes_por_volver()",
  "recibir_devolucion_con_descuento(uuid,numeric,text,text[],text,text,boolean)",
  "registrar_bonificacion_pedido(uuid,text,numeric,timestamp with time zone,text,uuid[])",
  "registrar_regreso_paquete(uuid,boolean,text)",
  // B4-bis T18: reponer la pieza de una reclamación (T&C 7.3).
  "reponer_pieza(uuid,jsonb,text,text)",
];
const nombreDe = (firma: string) => firma.slice(0, firma.indexOf("("));
const NOMBRES = [
  ...new Set(
    [...REDEFINIDAS.map((r) => r.firma), ...DE_ANTES, ...NUEVAS].map(nombreDe),
  ),
];

/** Columnas que crea la 0048. */
const COLUMNAS = [
  "comprobantes.recibido",
  "compensaciones.bonificacion_supuesto",
  "devoluciones.descuento_dano",
  "devoluciones.descuento_motivo",
  "devoluciones.descuento_retenido_pago",
  "devoluciones.descuento_retenido_saldo",
  "devoluciones.fotos_dano",
  // B4-bis T18: la reposición de una reclamación.
  "devoluciones.reposicion_guia",
  "devoluciones.reposicion_paqueteria",
  "devoluciones.reposicion_piezas",
  "devoluciones.repuesta_en",
  "pedidos.existencia_entregada_en",
  "pedidos.regreso_pendiente_desde",
];
/** Los CHECKs de tabla que la 0048 cambia o crea. */
const CHECKS = [
  "chk_compensaciones_bonificacion",
  "chk_devoluciones_descuento_completo",
  // B4-bis T18: la reposición y el estado «repuesta».
  "chk_devoluciones_reposicion",
  "compensaciones_causa_check",
  "devoluciones_estado_check",
  "devoluciones_motivo_rechazo_check",
];
/** Los tres CHECKs como los dejó la 0036 (0036:314-316, 0036:301 y 0036:290). */
const CAUSA_0036 =
  "CHECK ((causa = ANY (ARRAY['proveedor'::text, 'retraso'::text, 'no_liquidado'::text, 'pago_tardio'::text, " +
  "'cancelacion_con_pago'::text, 'excedente'::text, 'revocacion'::text, 'defecto'::text, 'paqueteria'::text, " +
  "'envio_no_prestado'::text])))";
const MOTIVO_0036 =
  "CHECK ((motivo_rechazo = ANY (ARRAY['pieza_usada'::text, 'incompleta'::text, 'sin_empaque'::text])))";
const ESTADO_0036 =
  "CHECK ((estado = ANY (ARRAY['solicitada'::text, 'recibida'::text, 'compensada'::text, 'rechazada'::text])))";

const definicion = (nombre: string) =>
  new RegExp(`create (or replace )?function public\\.${nombre}\\(`, "g");

/** La sentencia completa (de `create` a `$$;`) de la ÚLTIMA definición de `nombre` en `sql`. */
function sentencia(sql: string, nombre: string): string {
  const todas = [...sql.matchAll(definicion(nombre))];
  if (todas.length === 0) throw new Error(`No hay definición de ${nombre}`);
  const desde = todas[todas.length - 1].index;
  const cierre = sql.indexOf("$$", sql.indexOf("$$", desde) + 2);
  return sql.slice(desde, sql.indexOf(";", cierre) + 1);
}

/** El cuerpo (lo que Postgres guarda en prosrc) de la ÚLTIMA definición de `nombre` en `sql`. */
function cuerpo(sql: string, nombre: string): string {
  const todas = [...sql.matchAll(definicion(nombre))];
  if (todas.length === 0) throw new Error(`No hay definición de ${nombre}`);
  const desde = sql.indexOf("$$", todas[todas.length - 1].index) + 2;
  return sql.slice(desde, sql.indexOf("$$", desde));
}

/** La última migración anterior a la 0048 que define `nombre`. */
function ultimaAntesDe0048(nombre: string): string | undefined {
  return readdirSync(new URL("../../supabase/migrations/", import.meta.url))
    .filter((f) => /^\d{4}_.*\.sql$/.test(f) && f < "0048")
    .sort()
    .filter((f) => definicion(nombre).test(leerSql(`supabase/migrations/${f}`)))
    .pop();
}

interface Funcion {
  firma: string;
  md5: string;
  acl: string;
  definer: boolean;
  config: string;
}
interface Huella {
  funciones: Funcion[];
  columnas: string[];
  checks: Record<string, string>;
  indice: boolean;
  clave: boolean;
  bucket: boolean;
  politica: boolean;
  triggers: string[];
  version: number;
}

async function huella(c: Client): Promise<Huella> {
  const funciones = (
    await c.query<Funcion>(
      `select p.oid::regprocedure::text as firma, md5(pg_get_functiondef(p.oid)) as md5,
              p.proacl::text as acl, p.prosecdef as definer, p.proconfig::text as config
         from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.proname = any($1)
        order by 1`,
      [NOMBRES],
    )
  ).rows;
  const { rows } = await c.query<Omit<Huella, "funciones">>(
    `select
       coalesce((select array_agg(c.relname || '.' || a.attname order by c.relname || '.' || a.attname collate "C")
                   from pg_attribute a join pg_class c on c.oid = a.attrelid
                  where c.relnamespace = 'public'::regnamespace and not a.attisdropped
                    and (c.relname || '.' || a.attname) = any($1)), '{}') as columnas,
       coalesce((select jsonb_object_agg(conname, pg_get_constraintdef(oid))
                   from pg_constraint
                  where connamespace = 'public'::regnamespace and conname = any($2)), '{}') as checks,
       to_regclass('public.uq_compensaciones_bonificacion') is not null as indice,
       exists (select 1 from public.configuracion where clave = 'devoluciones') as clave,
       exists (select 1 from storage.buckets where id = 'devoluciones') as bucket,
       exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
                and policyname = 'devoluciones_select_administradora') as politica,
       coalesce((select array_agg(tgname::text order by tgname::text collate "C") from pg_trigger
                  where tgrelid in ('public.comprobantes'::regclass, 'public.pagos'::regclass)
                    and tgname in ('trg_comprobantes_recibido', 'trg_comprobantes_recibido_cancelado',
                                   'trg_pagos_cerrado_recibido')), '{}') as triggers,
       public.version_esquema() as version`,
    [COLUMNAS, CHECKS],
  );
  return { funciones, ...rows[0] };
}

async function prosrc(c: Client, firma: string): Promise<string> {
  const { rows } = await c.query<{ src: string }>(
    "select prosrc as src from pg_proc where oid = $1::regprocedure",
    [`public.${firma}`],
  );
  return rows[0].src;
}

// Solo lee archivos: corre siempre, con o sin la base local y sin PRUEBA_ENCENDIDO (B5-bis T17).
describe("reversa-0048.sql · copia literal (R1)", () => {
  const REVERSA_SQL = leerSql("supabase/reversa/reversa-0048.sql");

  it("la definición vigente de cada función antes de la 0048 es la que copia la reversa, literal (R1)", () => {
    const todas: { firma: string; archivo: string; enArchivo?: string }[] = [
      ...REDEFINIDAS,
      ...DE_ANTES.map((firma) => ({ firma, archivo: A0036 })),
    ];
    for (const r of todas) {
      const nombre = nombreDe(r.firma);
      const enArchivo = r.enArchivo;
      // Letra por letra: la sentencia entera de su definición de antes (con el nombre de hoy si la
      // 0039 la renombró), no solo un cuerpo parecido.
      const antes = sentencia(
        leerSql(`supabase/migrations/${r.archivo}`),
        enArchivo ?? nombre,
      );
      expect(REVERSA_SQL, r.firma).toContain(
        enArchivo
          ? antes.replace(
              `function public.${enArchivo}(`,
              `function public.${nombre}(`,
            )
          : antes,
      );
      if (!enArchivo) {
        expect(ultimaAntesDe0048(nombre), r.firma).toBe(r.archivo);
        continue;
      }
      // _render_aviso_pedido nace del rename de la 0039: nadie la define con create antes de la 0048,
      // y la última definición de _render_aviso antes del rename es la de la 0036.
      expect(ultimaAntesDe0048(nombre), r.firma).toBeUndefined();
      expect(leerSql("supabase/migrations/0039_avisame.sql")).toContain(
        `alter function public.${enArchivo}(public.avisos) rename to ${nombre};`,
      );
      const antesDel0039 = readdirSync(
        new URL("../../supabase/migrations/", import.meta.url),
      )
        .filter((f) => /^\d{4}_.*\.sql$/.test(f) && f < "0039")
        .sort()
        .filter((f) =>
          definicion(enArchivo).test(leerSql(`supabase/migrations/${f}`)),
        )
        .pop();
      expect(antesDel0039, r.firma).toBe(r.archivo);
    }
  });
});

describe.skipIf(!ACTIVA)("reversa-0048.sql", () => {
  const MIGRACION = sinTransaccion(
    leerSql("supabase/migrations/0048_postventa_dinero.sql"),
  );
  const REVERSA = sinTransaccion(leerSql("supabase/reversa/reversa-0048.sql"));

  it("reversa → H0; reversa otra vez → H0; 0048 → H1; 0048 otra vez → H1; reversa → H0", async () => {
    await enTransaccion(async (c) => {
      await sin0049(c); // la cadena se revierte de la 0050 hacia atrás
      await sinDatosDe0048(c); // lo que otras corridas dejaron en la base local
      const h1 = await huella(c);
      expect(h1.funciones.map((f) => f.firma).sort()).toEqual(
        [...REDEFINIDAS.map((r) => r.firma), PANEL_5, ...NUEVAS].sort(),
      );
      expect(h1).toMatchObject({
        columnas: [...COLUMNAS].sort(),
        indice: true,
        clave: true,
        bucket: true,
        politica: true,
        triggers: [
          "trg_comprobantes_recibido",
          "trg_comprobantes_recibido_cancelado",
          "trg_pagos_cerrado_recibido",
        ],
        version: 36,
      });
      expect(Object.keys(h1.checks).sort()).toEqual(CHECKS);

      expect(await errorSql(c, REVERSA)).toBeNull();
      const h0 = await huella(c);
      expect(h0).toMatchObject({
        columnas: [],
        checks: {
          compensaciones_causa_check: CAUSA_0036,
          devoluciones_estado_check: ESTADO_0036,
          devoluciones_motivo_rechazo_check: MOTIVO_0036,
        },
        indice: false,
        clave: false,
        bucket: false,
        politica: false,
        triggers: [],
        version: 36,
      });
      expect(Object.keys(h0.checks).sort()).toEqual([
        "compensaciones_causa_check",
        "devoluciones_estado_check",
        "devoluciones_motivo_rechazo_check",
      ]);
      expect(h0.funciones.map((f) => f.firma).sort()).toEqual(
        [...REDEFINIDAS.map((r) => r.firma), ...DE_ANTES].sort(),
      );
      // Cada función, con el cuerpo exacto de su definición de antes.
      for (const r of REDEFINIDAS)
        expect(await prosrc(c, r.firma), r.firma).toBe(
          cuerpo(
            leerSql(`supabase/migrations/${r.archivo}`),
            r.enArchivo ?? nombreDe(r.firma),
          ),
        );
      for (const firma of DE_ANTES)
        expect(await prosrc(c, firma), firma).toBe(
          cuerpo(leerSql(`supabase/migrations/${A0036}`), nombreDe(firma)),
        );

      // Mismos permisos y security definer que con la 0048, que los repitió (R3). El search_path
      // también, salvo ajustar_inventario: la 0048 la pasó de «public» (0005) a ''.
      const de = (h: Huella, firma: string) =>
        h.funciones.find((f) => f.firma === firma)!;
      for (const r of REDEFINIDAS) {
        const antes = de(h0, r.firma);
        const con = de(h1, r.firma);
        expect({ acl: antes.acl, definer: antes.definer }, r.firma).toEqual({
          acl: con.acl,
          definer: con.definer,
        });
        if (r.firma.startsWith("ajustar_inventario")) {
          expect(antes.config).toBe("{search_path=public}");
          expect(con.config).toBe('{"search_path=\\"\\""}');
        } else expect(antes.config, r.firma).toBe(con.config);
      }
      // Las dos de la 0036, con los permisos de la 0036 (2710-2711 y 8046-8047): el panel las ejecuta.
      for (const firma of DE_ANTES)
        expect(
          { acl: de(h0, firma).acl, definer: de(h0, firma).definer },
          firma,
        ).toEqual({
          acl: de(h1, PANEL_5).acl,
          definer: true,
        });

      expect(await errorSql(c, REVERSA)).toBeNull();
      expect(await huella(c)).toEqual(h0);

      expect(await errorSql(c, MIGRACION)).toBeNull();
      expect(await huella(c)).toEqual(h1);
      expect(await errorSql(c, MIGRACION)).toBeNull();
      expect(await huella(c)).toEqual(h1);

      expect(await errorSql(c, REVERSA)).toBeNull();
      expect(await huella(c)).toEqual(h0);
    });
  });

  it("deja lo que tiene datos: la columna con valores, el CHECK que una fila necesita y el bucket con fotos", async () => {
    await enTransaccion(async (c) => {
      await sin0049(c);
      await sinDatosDe0048(c);
      // Un mixto cuya existencia ya recibió la clienta, una reclamación que no procedió, una
      // bonificación cancelada (con su supuesto), una foto en el bucket y una reclamación repuesta
      // (B4-bis T18).
      const p = await sembrarPedido(c, {
        estado: "pagado",
        pagos: [{ estado: "aprobado" }],
      });
      await c.query(
        "update public.pedidos set existencia_entregada_en = now() where id = $1",
        [p.id],
      );
      await c.query(
        `insert into public.devoluciones (pedido_id, tipo, estado, avisado_en, origen_aviso, motivo_rechazo)
         values ($1, 'defecto', 'rechazada', now(), 'correo', 'no_procede')`,
        [p.id],
      );
      await c.query(
        `insert into public.compensaciones (pedido_id, causa, bonificacion_supuesto, opciones, monto_de_pago,
                                            estado, reclamado_en)
         values ($1, 'bonificacion', 'entrega_tardia', '{reembolso}', 100, 'cancelada', now())`,
        [p.id],
      );
      await c.query(
        "insert into storage.objects (bucket_id, name) values ('devoluciones', $1)",
        [`${randomUUID()}/${randomUUID()}.jpg`],
      );
      await c.query(
        `insert into public.devoluciones (pedido_id, tipo, estado, avisado_en, origen_aviso, repuesta_en,
                                          reposicion_piezas, reposicion_guia, reposicion_paqueteria)
         values ($1, 'distinto', 'repuesta', now(), 'whatsapp', now(), '[]', 'GUIA-REVERSA', 'fedex')`,
        [p.id],
      );

      expect(await errorSql(c, REVERSA)).toBeNull();
      const h = await huella(c);
      expect(h.columnas).toEqual([
        "compensaciones.bonificacion_supuesto",
        "devoluciones.reposicion_guia",
        "devoluciones.reposicion_paqueteria",
        "devoluciones.reposicion_piezas",
        "devoluciones.repuesta_en",
        "pedidos.existencia_entregada_en",
      ]);
      expect(Object.keys(h.checks).sort()).toEqual([
        "chk_compensaciones_bonificacion",
        "chk_devoluciones_reposicion",
        "compensaciones_causa_check",
        "devoluciones_estado_check",
        "devoluciones_motivo_rechazo_check",
      ]);
      expect(h.checks.devoluciones_estado_check).toContain("'repuesta'::text");
      expect(h.checks.compensaciones_causa_check).toContain(
        "'bonificacion'::text",
      );
      expect(h.checks.devoluciones_motivo_rechazo_check).toContain(
        "'no_procede'::text",
      );
      expect(h).toMatchObject({
        indice: true,
        bucket: true,
        politica: true,
        clave: false,
        triggers: [],
      });
      // Las funciones sí vuelven: lo que queda son datos.
      expect(h.funciones.map((f) => f.firma)).not.toContain(PANEL_5);
      expect(h.funciones.map((f) => f.firma)).toContain(
        "registrar_bonificacion(uuid,numeric,text)",
      );

      // Re-ejecutable, y la 0048 se vuelve a aplicar encima.
      expect(await errorSql(c, REVERSA)).toBeNull();
      expect(await huella(c)).toEqual(h);
      expect(await errorSql(c, MIGRACION)).toBeNull();
      expect((await huella(c)).columnas).toEqual([...COLUMNAS].sort());
    });
  });

  it("no corre con un paquete por volver", async () => {
    await enTransaccion(async (c) => {
      await sin0049(c);
      await sinDatosDe0048(c);
      const p = await sembrarPedido(c, { estado: "cancelado", pagos: [] });
      await c.query(
        "update public.pedidos set regreso_pendiente_desde = now() where id = $1",
        [p.id],
      );
      expect(await errorSql(c, REVERSA)).toMatch(
        /Hay 1 paquete\(s\) por volver/,
      );
      expect((await huella(c)).columnas).toContain(
        "pedidos.regreso_pendiente_desde",
      );

      await c.query(
        "update public.pedidos set regreso_pendiente_desde = null where id = $1",
        [p.id],
      );
      expect(await errorSql(c, REVERSA)).toBeNull();
    });
  });

  it("no corre con dinero registrado con la 0048: bonificación o «pago incompleto» vivos, o un descuento por daño", async () => {
    await enTransaccion(async (c) => {
      await sin0049(c);
      await sinDatosDe0048(c);
      const p = await sembrarPedido(c, {
        estado: "entregado",
        pagos: [{ estado: "aprobado" }],
      });
      const { rows } = await c.query<{ id: string }>(
        `insert into public.compensaciones (pedido_id, causa, bonificacion_supuesto, opciones, monto_de_pago,
                                            estado, reclamado_en)
         values ($1, 'bonificacion', 'entrega_tardia', '{reembolso}', 120, 'esperando_eleccion', now())
         returning id`,
        [p.id],
      );
      expect(await errorSql(c, REVERSA)).toMatch(
        /Hay 1 compensación\(es\) de la 0048/,
      );
      // Ya transferida también: la bolsa de antes la contaría dentro de lo devuelto.
      await c.query(
        "update public.compensaciones set estado = 'transferido' where id = $1",
        [rows[0].id],
      );
      expect(await errorSql(c, REVERSA)).toMatch(
        /Hay 1 compensación\(es\) de la 0048/,
      );
      await c.query(
        "update public.compensaciones set estado = 'cancelada' where id = $1",
        [rows[0].id],
      );

      // Las devoluciones no se borran (registro legal, 0017): se siembra dentro de un savepoint.
      await c.query("savepoint con_descuento");
      await c.query(
        `insert into public.devoluciones (pedido_id, tipo, estado, avisado_en, origen_aviso, recibida_en,
                                          descuento_dano, descuento_motivo, fotos_dano,
                                          descuento_retenido_pago, descuento_retenido_saldo)
         values ($1, 'revocacion', 'recibida', now(), 'mi_pedido', now(), 40, 'Rayón profundo en el frente',
                 array[gen_random_uuid() || '/' || gen_random_uuid() || '.jpg'], 40, 0)`,
        [p.id],
      );
      expect(await errorSql(c, REVERSA)).toMatch(
        /Hay 1 devolución\(es\) con descuento por daño/,
      );
      await c.query("rollback to savepoint con_descuento");

      expect(await errorSql(c, REVERSA)).toBeNull();
    });
  });

  // B4-bis T15: lo que llegó en una ronda de «monto incompleto» de un pedido vivo todavía no se ofrece
  // (se ofrece al cancelar). La bolsa de antes no lo cuenta: con las funciones de antes nadie lo devolvería.
  it("no corre con lo recibido de un pago incompleto en un pedido sin cancelar", async () => {
    await enTransaccion(async (c) => {
      await sin0049(c);
      await sinDatosDe0048(c);
      const p = await sembrarPedido(c, {
        estado: "pendiente_pago",
        pagos: [{ estado: "pendiente" }],
      });
      const { rows } = await c.query<{ id: string }>(
        "insert into public.comprobantes (pago_id, archivo_url) values ($1, $2) returning id",
        [p.pagoIds[0], `t15/reversa/${p.pagoIds[0]}.png`],
      );
      // Sin triggers: así lo deja el rechazo por «monto incompleto» (_comprobantes_recibido).
      await c.query("set local session_replication_role = replica");
      await c.query(
        "update public.comprobantes set recibido = 250 where id = $1",
        [rows[0].id],
      );
      await c.query("set local session_replication_role = origin");
      expect(await errorSql(c, REVERSA)).toMatch(
        /Hay 1 pedido\(s\) sin cancelar con lo recibido de un pago incompleto/,
      );
      expect((await huella(c)).columnas).toContain("comprobantes.recibido");

      // Cancelado, ya se le ofreció (y la guarda del dinero lo ve si sigue vivo): no lo detiene esta.
      await c.query("set local session_replication_role = replica");
      await c.query(
        "update public.pedidos set estado = 'cancelado' where id = $1",
        [p.id],
      );
      await c.query("set local session_replication_role = origin");
      expect(await errorSql(c, REVERSA)).toBeNull();
    });
  });

  // B4-bis T20 (por T18b): cancelar_pedido_panel de antes no conoce REPOSICION_HECHA. Con un paquete perdido
  // ya repuesto en un pedido en camino, lo cancelaría por «paquete perdido» y ofrecería también el reembolso
  // (T&C 7.3: la pieza nueva o el reembolso, no los dos).
  it("no corre con un paquete perdido ya repuesto en un pedido en camino", async () => {
    await enTransaccion(async (c) => {
      await sin0049(c);
      await sinDatosDe0048(c);
      const p = await sembrarPedido(c, {
        estado: "enviado",
        pagos: [{ estado: "aprobado" }],
      });
      await c.query(
        `insert into public.devoluciones (pedido_id, tipo, estado, avisado_en, origen_aviso, repuesta_en,
                                          reposicion_piezas)
         values ($1, 'paquete_perdido', 'repuesta', now(), 'whatsapp', now(), '[]')`,
        [p.id],
      );
      expect(await errorSql(c, REVERSA)).toMatch(
        /Hay 1 paquete\(s\) perdido\(s\) ya repuesto\(s\) en un pedido sin entregar/,
      );
      expect((await huella(c)).funciones.map((f) => f.firma)).toContain(
        PANEL_5,
      );

      // Entregado, cancelar_pedido_panel de antes ya no lo cancela (PEDIDO_ESTADO_NO_VALIDABLE): no la detiene.
      await c.query("set local session_replication_role = replica");
      await c.query(
        "update public.pedidos set estado = 'entregado' where id = $1",
        [p.id],
      );
      await c.query("set local session_replication_role = origin");
      expect(await errorSql(c, REVERSA)).toBeNull();
    });
  });

  // B5 T13 (6): en un mixto que espera su preventa (lo de existencia salió aparte, se perdió y se repuso),
  // «márcalo Entregado» no sirve todavía: el mensaje dice la salida real para ese caso.
  it("con un mixto que espera la preventa, el mensaje dice que no se puede marcar «Entregado» todavía y qué esperar", async () => {
    await enTransaccion(async (c) => {
      await sin0049(c);
      await sinDatosDe0048(c);
      const p = await sembrarPedido(c, {
        estado: "preventa_anticipo",
        pagos: [{ estado: "aprobado" }],
        renglones: [{ precio: 300 }, { precio: 100, preventa: true }],
      });
      await c.query(
        "update public.pedidos set existencia_enviada_en = now() where id = $1",
        [p.id],
      );
      await c.query(
        `insert into public.devoluciones (pedido_id, tipo, estado, avisado_en, origen_aviso, repuesta_en,
                                          reposicion_piezas)
         values ($1, 'paquete_perdido', 'repuesta', now(), 'whatsapp', now(), '[]')`,
        [p.id],
      );
      const error = await errorSql(c, REVERSA);
      expect(error).toMatch(
        /Hay 1 paquete\(s\) perdido\(s\) ya repuesto\(s\) en un pedido sin entregar/,
      );
      expect(error).toContain(
        "Si sigue esperando su preventa (lo de existencia salió aparte), todavía no se puede marcar «Entregado»: la reversa espera a que la preventa salga y se entregue (o, si la preventa se cancela, a que lo de existencia quede «Entregado»)",
      );
    });
  });

  it("no corre si con las funciones de antes la bolsa de un pedido queda negativa", async () => {
    await enTransaccion(async (c) => {
      await sin0049(c);
      await sinDatosDe0048(c);
      // Lo recibido en una ronda de «monto incompleto» (T14) ya se ofreció: la bolsa de antes no lo
      // cuenta en R y quedaría en 600 − 700. Se siembra sin triggers (el tope de la 0048 sí lo cuenta).
      const p = await sembrarPedido(c, {
        estado: "cancelado",
        pagos: [{ estado: "aprobado" }],
      });
      await c.query("set local session_replication_role = replica");
      await c.query(
        `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago, estado)
         values ($1, 'cancelacion_con_pago', '{reembolso,credito}', 700, 'esperando_eleccion')`,
        [p.id],
      );
      await c.query("set local session_replication_role = origin");
      expect(await errorSql(c, REVERSA)).toMatch(
        /Hay 1 pedido\(s\) cuya bolsa quedaría negativa/,
      );

      await c.query(
        "update public.compensaciones set monto_de_pago = 600 where pedido_id = $1",
        [p.id],
      );
      expect(await errorSql(c, REVERSA)).toBeNull();
    });
  });

  it("no corre si la 0049 sigue aplicada", async () => {
    await enTransaccion(async (c) => {
      await c.query(
        `do $$ begin
           if to_regprocedure('public.dar_plazo_nuevo_preventa(uuid,text,text)') is null then
             create function public.dar_plazo_nuevo_preventa(uuid, text, text)
               returns jsonb language sql as 'select null::jsonb';
           end if;
         end $$`,
      );
      expect(await errorSql(c, REVERSA)).toMatch(/0049/);
      expect((await huella(c)).columnas).toEqual([...COLUMNAS].sort());
    });
  });
});
