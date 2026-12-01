/**
 * 3a · Esquema de la expand 0036 (spec pedido confiable §2.1; mapa §0 H1–H3, §3.1, §4.1).
 *
 * Columnas, tablas, índices y CHECK nuevos; la guarda que aborta con la lista
 * de filas que violan una regla nueva; los marcadores del archivo y
 * version_esquema(). La parte de BD se SALTA sin Supabase local.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { credencialesPresentes } from "../helpers/entorno";
import {
  consultaPg,
  crearPedidoPrueba,
  enTransaccion,
  errorSql,
  type PedidoPrueba,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const SQL_0036 = readFileSync(
  resolve(process.cwd(), "supabase/migrations/0036_pedido_confiable.sql"),
  "utf8",
);

const T = "timestamp with time zone";
const COLUMNAS: Record<string, Record<string, string>> = {
  pedidos: {
    cancelado_origen: "text",
    regla_no_liquidada: "text",
    pena_tope: "text",
    acepto_pena_preventa_en: T,
    acepto_terminos_en: T,
    version_terminos: "text",
    entregado_en: T,
    existencia_lista_envio_en: T,
    existencia_enviada_en: T,
    guia_existencia: "text",
  },
  pagos: {
    vence_en: T,
    recordatorio_en: T,
    monto_recibido: "numeric",
    cerrado_en: T,
    cerrado_motivo: "text",
    fecha_transferencia: "date",
  },
  comprobantes: {
    estado_revision: "text",
    motivo_rechazo: "text",
    revisado_por: "uuid",
    revisado_en: T,
    ronda: "smallint",
    origen: "text",
    acceso_id: "uuid",
    subido_por: "uuid",
    mime: "text",
    tamano_bytes: "integer",
    sha256: "text",
    nota: "text",
    tipo_rechazo: "text",
    faltante: "numeric",
  },
  pedido_items: {
    llegada_prometida: "date",
    llegada_registrada_en: T,
    cancelado_en: T,
    retraso_ofrecido_en: T,
    espera_elegida_en: T,
    piezas_apartadas: "smallint",
    cancelacion_causa: "text",
    anticipo_minimo: "numeric",
    detalles_empaque: "text",
  },
  productos: { anticipo_minimo_monto: "numeric", preventa_cancelada_en: T, pais_origen: "text" },
  variantes: { detalles_empaque: "text" },
  saldos_a_favor: { monto_original: "numeric", expira_en: "date" },
};

const TABLAS = [
  "pedido_accesos",
  "codigos_acceso",
  "avisos",
  "avisos_disparos",
  "procesos_incidencias",
  "compensaciones",
  "compensacion_renglones",
  "compensacion_cuentas",
  "devoluciones",
  "dias_inhabiles",
  "terminos_versiones",
];

const INDICES = [
  "uq_pagos_inicial_pendiente",
  "uq_pagos_envio_extra_pendiente",
  "idx_pagos_vence",
  "uq_pagos_referencia_aprobada",
  "uq_comprobantes_archivo",
  "idx_comprobantes_revision",
  "idx_comprobantes_subido",
  "idx_comprobantes_sha",
  "idx_items_llegada",
  "uq_compensaciones_saldo",
  "uq_compensaciones_pago_causa",
  "idx_pedido_accesos_pedido",
  "idx_codigos_acceso_pedido",
  "idx_avisos_pendientes",
];

/** Cada uno se crea DESPUÉS de su guarda (lee columnas que ya tenían datos). */
const GUARDADOS: [string, string][] = [
  ["chk_pagos_concepto_dominio", "add constraint chk_pagos_concepto_dominio"],
  ["chk_comprobantes_archivo_o_nota", "add constraint chk_comprobantes_archivo_o_nota"],
  ["chk_pedido_items_anticipo_tope", "add constraint chk_pedido_items_anticipo_tope"],
  ["chk_anticipo_pct", "add constraint chk_anticipo_pct"],
  ["chk_preventa_anticipo", "add constraint chk_preventa_anticipo"],
  ["uq_pagos_inicial_pendiente", "create unique index if not exists uq_pagos_inicial_pendiente"],
  ["uq_pagos_referencia_aprobada", "create unique index if not exists uq_pagos_referencia_aprobada"],
  ["uq_comprobantes_archivo", "create unique index if not exists uq_comprobantes_archivo"],
];

describe("3a · archivo 0036 (sin BD)", () => {
  it("trae los 9 marcadores del mapa §4.1 (con §G de 3i), en orden", () => {
    const marcas = [
      "-- >>> 0036 §0 guardas (3a)",
      "-- <<< 0036 §0",
      "-- >>> 0036 §A esquema y helpers (3a)",
      "-- <<< 0036 §A",
      "-- >>> 0036 §B pedido y pago (3b)",
      "-- <<< 0036 §B",
      "-- >>> 0036 §C acceso y subida (3c)",
      "-- <<< 0036 §C",
      "-- >>> 0036 §D preventas (3d)",
      "-- <<< 0036 §D",
      "-- >>> 0036 §E compensaciones y L1 (3e)",
      "-- <<< 0036 §E",
      "-- >>> 0036 §F avisos y procesos (3f)",
      "-- <<< 0036 §F",
      "-- >>> 0036 §G panel de cobro (3i)",
      "-- <<< 0036 §G",
      "-- >>> 0036 §R relleno, triggers de comprobantes e informe (3a)",
      "-- <<< 0036 §R",
    ];
    const pos = marcas.map((m) => SQL_0036.indexOf(m));
    expect(pos.every((p) => p >= 0), JSON.stringify(pos)).toBe(true);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
  });

  it.each(GUARDADOS)("%s se crea después de su guarda", (nombre, creacion) => {
    const guarda = SQL_0036.indexOf(`pg_temp._guarda_0036('${nombre}'`);
    const crea = SQL_0036.indexOf(creacion);
    expect(guarda, "falta la guarda").toBeGreaterThan(0);
    expect(crea, "falta la creación").toBeGreaterThan(guarda);
  });

  it("no hace ALTER TYPE", () => {
    expect(SQL_0036).not.toMatch(/alter\s+type/i);
  });
});

describe.skipIf(!HAY_DB)("3a · esquema de 0036 en la BD local", () => {
  let contado: PedidoPrueba;
  let preventa: PedidoPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    contado = await crearPedidoPrueba();
    preventa = await crearPedidoPrueba({ preventa: true, precio: 1000 });
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("version_esquema() devuelve 36", async () => {
    const [r] = await consultaPg<{ v: number }>("select public.version_esquema() as v");
    expect(r.v).toBe(36);
  });

  it("las columnas nuevas existen con su tipo (H1: expira_en sigue siendo date; H2)", async () => {
    const filas = await consultaPg<{ table_name: string; column_name: string; data_type: string }>(
      `select table_name, column_name, data_type from information_schema.columns
        where table_schema = 'public' and table_name = any ($1)`,
      [Object.keys(COLUMNAS)],
    );
    const tipo = new Map(filas.map((f) => [`${f.table_name}.${f.column_name}`, f.data_type]));
    for (const [tabla, cols] of Object.entries(COLUMNAS)) {
      for (const [col, esperado] of Object.entries(cols)) {
        expect(tipo.get(`${tabla}.${col}`), `${tabla}.${col}`).toBe(esperado);
      }
    }
    expect(tipo.has("pedido_items.reservado_llegada"), "H2: no existe").toBe(false);
  });

  it("comprobantes: archivo_url admite null y origen nace 'cuenta'", async () => {
    const [c] = await consultaPg<{ is_nullable: string; column_default: string }>(
      `select (select is_nullable from information_schema.columns
                where table_schema = 'public' and table_name = 'comprobantes' and column_name = 'archivo_url') as is_nullable,
              (select column_default from information_schema.columns
                where table_schema = 'public' and table_name = 'comprobantes' and column_name = 'origen') as column_default`,
    );
    expect(c.is_nullable).toBe("YES");
    expect(c.column_default).toContain("'cuenta'");
  });

  it("las 11 tablas nuevas existen", async () => {
    const filas = await consultaPg<{ t: string }>(
      "select t from unnest($1::text[]) t where to_regclass('public.' || t) is not null",
      [TABLAS],
    );
    expect(filas.map((f) => f.t).sort()).toEqual([...TABLAS].sort());
  });

  it("los índices nuevos existen", async () => {
    const filas = await consultaPg<{ indexname: string }>(
      "select indexname from pg_indexes where schemaname = 'public' and indexname = any ($1)",
      [INDICES],
    );
    expect(filas.map((f) => f.indexname).sort()).toEqual([...INDICES].sort());
  });

  it("los CHECK rechazan lo que está fuera de dominio y aceptan lo válido", async () => {
    await enTransaccion(async (c) => {
      // replica apaga los triggers (los de comprobantes y pagos llegan en las
      // Tareas 8 y 10) pero NO los CHECK ni los índices únicos: aquí solo se
      // prueban las restricciones.
      await c.query("set local session_replication_role = replica");
      const viola = /violates check constraint/;
      const casos: [string, unknown[], RegExp | null][] = [
        ["update public.pedidos set cancelado_origen = 'otro' where id = $1", [contado.id], viola],
        ["update public.pedidos set cancelado_origen = 'clienta' where id = $1", [contado.id], null],
        ["update public.pedidos set regla_no_liquidada = 'quizas' where id = $1", [contado.id], viola],
        ["update public.pedidos set pena_tope = 'mitad' where id = $1", [contado.id], viola],
        ["update public.pagos set concepto = 'regalo' where id = $1", [contado.pagoId], viola],
        ["update public.pagos set concepto = 'envio_extra' where id = $1", [contado.pagoId], null],
        ["update public.pagos set monto_recibido = monto - 1 where id = $1", [contado.pagoId], viola],
        ["update public.pagos set monto_recibido = monto + 50 where id = $1", [contado.pagoId], null],
        ["update public.pagos set cerrado_motivo = 'aburrida' where id = $1", [contado.pagoId], viola],
        [
          "insert into public.comprobantes (pago_id, archivo_url, estado_revision) values ($1, 'x/1.png', 'perdido')",
          [contado.pagoId],
          viola,
        ],
        [
          "insert into public.comprobantes (pago_id, archivo_url, origen) values ($1, 'x/2.png', 'correo')",
          [contado.pagoId],
          viola,
        ],
        ["insert into public.comprobantes (pago_id, archivo_url) values ($1, null)", [contado.pagoId], viola],
        [
          "insert into public.comprobantes (pago_id, archivo_url, origen, nota) values ($1, null, 'panel', 'ok')",
          [contado.pagoId],
          viola,
        ],
        [
          "insert into public.comprobantes (pago_id, archivo_url, origen) values ($1, null, 'panel')",
          [contado.pagoId],
          viola, // sin nota: el CHECK no debe aceptar el NULL
        ],
        [
          "insert into public.comprobantes (pago_id, archivo_url, origen, nota) values ($1, null, 'panel', 'Lo vi en mi banco')",
          [contado.pagoId],
          null,
        ],
        [
          "insert into public.comprobantes (pago_id, archivo_url, estado_revision) values ($1, 'x/5.png', 'rechazado')",
          [contado.pagoId],
          viola, // rechazado sin motivo
        ],
        [
          "insert into public.comprobantes (pago_id, archivo_url, estado_revision, motivo_rechazo) values ($1, 'x/6.png', 'rechazado', 'No se lee')",
          [contado.pagoId],
          null,
        ],
        [
          "insert into public.comprobantes (pago_id, archivo_url, sha256) values ($1, 'x/3.png', 'ABC')",
          [contado.pagoId],
          viola,
        ],
        [
          "insert into public.comprobantes (pago_id, archivo_url, tamano_bytes) values ($1, 'x/4.png', 5242881)",
          [contado.pagoId],
          viola,
        ],
        [
          "update public.pedido_items set piezas_apartadas = cantidad + 1 where pedido_id = $1",
          [preventa.id],
          viola,
        ],
        ["update public.pedido_items set piezas_apartadas = 1 where pedido_id = $1", [contado.id], viola],
        ["update public.pedido_items set piezas_apartadas = 1 where pedido_id = $1", [preventa.id], null],
        ["update public.pedido_items set cancelado_en = now() where pedido_id = $1", [contado.id], viola],
        [
          "update public.pedido_items set cancelado_en = now(), cancelacion_causa = 'revocacion' where pedido_id = $1",
          [contado.id],
          null,
        ],
        [
          "update public.pedido_items set anticipo_monto = precio_unitario * cantidad + 1 where pedido_id = $1",
          [preventa.id],
          viola,
        ],
        ["update public.productos set anticipo_pct = 0 where id = $1", [preventa.productoId], viola],
        ["update public.productos set anticipo_pct = 45 where id = $1", [preventa.productoId], null],
        [
          "update public.productos set anticipo_minimo_monto = 200 where id = $1",
          [preventa.productoId],
          viola,
        ],
        [
          "update public.productos set anticipo_pct = null, anticipo_minimo_monto = 200 where id = $1",
          [preventa.productoId],
          null,
        ],
        ["update public.productos set anticipo_minimo_monto = 10 where id = $1", [contado.productoId], viola],
        ["update public.productos set pais_origen = 'J' where id = $1", [contado.productoId], viola],
        ["update public.productos set pais_origen = 'Japón' where id = $1", [contado.productoId], null],
        ["update public.variantes set detalles_empaque = 'ab' where id = $1", [contado.varianteId], viola],
        [
          "update public.variantes set detalles_empaque = 'Caja con esquina golpeada' where id = $1",
          [contado.varianteId],
          null,
        ],
      ];
      for (const [texto, params, esperado] of casos) {
        const error = await errorSql(c, texto, params);
        if (esperado) expect(error, texto).toMatch(esperado);
        else expect(error, texto).toBeNull();
      }
    });
  }, 60_000);

  it("índices únicos: segundo pago inicial pendiente y archivo repetido → 23505", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local session_replication_role = replica");
      const dup =
        /duplicate key value violates unique constraint "(uq_pagos_inicial_pendiente|uq_comprobantes_archivo)"/;
      expect(
        await errorSql(
          c,
          `insert into public.pagos (pedido_id, tipo, monto, estado, concepto)
           values ($1, 'transferencia_manual', 10, 'pendiente', 'completo')`,
          [contado.id],
        ),
      ).toMatch(dup);
      await c.query("insert into public.comprobantes (pago_id, archivo_url) values ($1, 'dup/1.png')", [
        contado.pagoId,
      ]);
      expect(
        await errorSql(c, "insert into public.comprobantes (pago_id, archivo_url) values ($1, 'dup/1.png')", [
          contado.pagoId,
        ]),
      ).toMatch(dup);
    });
  });

  it("la guarda aborta con el conteo y la lista; sin filas no hace nada", async () => {
    const bloque = SQL_0036.slice(
      SQL_0036.indexOf("-- >>> 0036 §0"),
      SQL_0036.indexOf("-- <<< 0036 §0"),
    );
    await enTransaccion(async (c) => {
      await c.query(bloque);
      expect(
        await errorSql(c, "select pg_temp._guarda_0036('prueba', $q$select x from (values (7), (9)) v(x)$q$)"),
      ).toMatch(/GUARDA_0036 prueba: 2 fila\(s\).*7, 9/);
      expect(await errorSql(c, "select pg_temp._guarda_0036('vacia', $q$select 1 where false$q$)")).toBeNull();
    });
  });

  it("guarda de archivo_o_nota: re-ejecutable con comprobante «del banco»; aborta solo con filas que violan", async () => {
    const bloque = SQL_0036.slice(
      SQL_0036.indexOf("-- >>> 0036 §0"),
      SQL_0036.indexOf("-- <<< 0036 §0"),
    );
    const desde = SQL_0036.indexOf("select pg_temp._guarda_0036('chk_comprobantes_archivo_o_nota'");
    expect(desde).toBeGreaterThan(0);
    const guarda = SQL_0036.slice(desde, SQL_0036.indexOf("$q$);", desde) + 5);
    await enTransaccion(async (c) => {
      await c.query(bloque);
      // Legítimo: origen 'panel', sin archivo, con nota de 5 o más caracteres (lo permite el CHECK).
      await c.query(
        "insert into public.comprobantes (pago_id, archivo_url, origen, nota) values ($1, null, 'panel', 'Lo vi en mi banco')",
        [contado.pagoId],
      );
      expect(await errorSql(c, guarda)).toBeNull();
      // Violación (solo existe con el CHECK suelto): sin archivo y sin nota de panel.
      await c.query("alter table public.comprobantes drop constraint chk_comprobantes_archivo_o_nota");
      await c.query("insert into public.comprobantes (pago_id, archivo_url, origen) values ($1, null, 'cuenta')", [
        contado.pagoId,
      ]);
      expect(await errorSql(c, guarda)).toMatch(/GUARDA_0036 chk_comprobantes_archivo_o_nota: 1 fila\(s\)/);
    });
  });

  it("_descuadre_reservas: los pedidos de prueba cuadran (I4)", async () => {
    const filas = await consultaPg("select * from public._descuadre_reservas($1::uuid[])", [
      [contado.varianteId, preventa.varianteId],
    ]);
    expect(filas).toEqual([]);
  });
});
