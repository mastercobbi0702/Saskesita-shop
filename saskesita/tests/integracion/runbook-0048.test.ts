/**
 * B4 T12 · Las previas y la verificación del runbook §0048
 * (docs/runbooks/antes-de-encender.md) dan lo esperado en la pila con la 0048 y
 * ven lo que se sale de lo esperado: algo que falta, un permiso de más o de
 * menos, una función con otra definición. La huella por función (md5 del
 * cuerpo) es la del archivo de la 0048. Las consultas de lo que detiene la
 * reversa listan lo que la detendría. La verificación tras la reversa da lo
 * esperado después de correr reversa-0048.sql: cada función con el md5 de su
 * definición de antes (0005, 0034, 0036, 0037, 0046 y 0047) y sus permisos. La previa b ve
 * la última migración registrada. Corre el SQL tal como está escrito en el
 * runbook; lo que cambia el esquema va en una transacción que se deshace. El
 * caso que corre la reversa toma candados fuertes y solo corre con
 * PRUEBA_ENCENDIDO=1, solo:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0048.test.ts
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { sembrarPedido } from "../helpers/avisos-sql";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { historialComoProduccion, registrarFueraDeLaCadena, VERSION_0033 } from "../helpers/historial";
import {
  consultaPg,
  enTransaccion,
  errorSql,
} from "../helpers/pedido-confiable";
import { sin0049, sinDatosDe0048 } from "../helpers/reversas";

const RUNBOOK = readFileSync(
  fileURLToPath(
    new URL("../../../docs/runbooks/antes-de-encender.md", import.meta.url),
  ),
  "utf8",
);

/** La sección §0048 del runbook. */
function seccion0048(): string {
  if (!RUNBOOK.includes("## §0048"))
    throw new Error("El runbook no tiene la sección §0048");
  const desde = RUNBOOK.slice(RUNBOOK.indexOf("## §0048"));
  const fin = desde.indexOf("\n## ", 1);
  return fin < 0 ? desde : desde.slice(0, fin);
}

/** El texto de §0048 desde `marca` hasta donde termina (`hasta`, o el final de la sección). */
function texto(marca: string, hasta = "\n### "): string {
  const seccion = seccion0048();
  const i = seccion.indexOf(marca);
  if (i < 0) throw new Error(`El runbook §0048 no tiene «${marca}»`);
  const fin = seccion.indexOf(hasta, i + marca.length);
  return seccion.slice(i, fin < 0 ? undefined : fin);
}

/** El bloque ```sql que sigue a `marca` dentro de la sección §0048. */
function consulta(marca: string): string {
  const bloque = /```sql\n([\s\S]*?)```/.exec(texto(marca, "\n## "));
  if (!bloque) throw new Error(`«${marca}» no trae su consulta`);
  return bloque[1];
}

const MIGRACIONES = fileURLToPath(
  new URL("../../supabase/migrations/", import.meta.url),
);
const definicion = (nombre: string) =>
  new RegExp(`create (or replace )?function public\\.${nombre}\\(`, "g");

/** El cuerpo (prosrc) de la última definición de `nombre` en `archivo`. */
function cuerpo(archivo: string, nombre: string): string {
  const sql = leerSql(`supabase/migrations/${archivo}`);
  const todas = [...sql.matchAll(definicion(nombre))];
  if (todas.length === 0) throw new Error(`${archivo} no define ${nombre}`);
  const desde = sql.indexOf("$$", todas[todas.length - 1].index) + 2;
  return sql.slice(desde, sql.indexOf("$$", desde));
}
const md5 = (texto: string) => createHash("md5").update(texto).digest("hex");
/** Normalizado como en la previa e: sin espacios, tabuladores ni saltos de línea. */
const sinEspacios = (texto: string) => texto.replace(/[ \t\n\r]+/g, "");

/** md5 del cuerpo (prosrc) de la última definición de `nombre` en `archivo`. */
const md5Cuerpo = (archivo: string, nombre: string) =>
  md5(cuerpo(archivo, nombre));

const md5En0048 = (nombre: string) =>
  md5Cuerpo("0048_postventa_dinero.sql", nombre);

/** Dónde estaba la definición vigente antes de la 0048 (R1); _render_aviso_pedido es _render_aviso de la 0036. */
const ANTES: Record<string, string> = {
  _aplicar_eleccion: "0046_checkout_precios_saldo.sql",
  ajustar_inventario: "0005_admin_cuenta_puntos.sql",
  cancelar_pedido: "0034_endurecimiento_auditoria.sql",
  aprobar_revision: "0047_pagos_comprobantes.sql",
  liberar_reservas_vencidas: "0047_pagos_comprobantes.sql",
  _pedidos_escritura_directa: "0037_pedido_confiable_cierre.sql",
};
const cuerpoAntesDe0048 = (nombre: string) =>
  cuerpo(
    ANTES[nombre] ?? "0036_pedido_confiable.sql",
    nombre === "_render_aviso_pedido" ? "_render_aviso" : nombre,
  );
const md5AntesDe0048 = (nombre: string) => md5(cuerpoAntesDe0048(nombre));
/** El mismo cuerpo, normalizado (previa e, B7 T10). */
const md5NormalizadoAntesDe0048 = (nombre: string) =>
  md5(sinEspacios(cuerpoAntesDe0048(nombre)));

const nombreDe = (firma: string) =>
  firma.slice("public.".length, firma.indexOf("("));

/** Las firmas de la huella que una migración posterior a la 0048 vuelve a definir. */
function redefinidasDespues(firmas: string[]): string[] {
  const despues = readdirSync(MIGRACIONES)
    .filter((f) => /^\d{4}_.*\.sql$/.test(f) && f.slice(0, 4) > "0048")
    .map((f) => readFileSync(MIGRACIONES + f, "utf8"));
  return firmas
    .filter((f) => despues.some((sql) => definicion(nombreDe(f)).test(sql)))
    .sort();
}

const PREVIA_A = "**a) Lo que la 0048 necesita.**";
const PREVIA_B = "**b) Todavía no se aplicó.**";
const PREVIA_C = "**c) Lo que la 0048 cambia de sentido.**";
const PREVIA_D = "**d) Los nombres de los CHECKs.**";
const PREVIA_E =
  "**e) Las funciones que la 0048 redefine, como las dejó la cadena.**";
/** La previa e no compara ajustar_inventario: tiene deriva de formato en producción y la 0048 la reescribe completa. */
const CON_DERIVA = "public.ajustar_inventario(uuid,integer,text,text)";
const OBJETOS = "**1. Los objetos nuevos.**";
const PERMISOS = "**2. Permisos de las funciones.**";
const HUELLA = "**3. Huella por función.**";
const SE_FUERON = "**4. Lo que se fue.**";
const VERSION = "**5. Nada se encendió.**";
const PAQUETES = "**Paquetes por volver.**";
const DINERO = "**Dinero de la 0048.**";
const BOLSA = "**Bolsas que quedarían negativas.**";
const TRAS_REVERSA = "**i) Lo nuevo ya no está.**";
const SE_QUEDA = "**ii) Lo que se quedó porque tiene datos.**";
const TRAS_REVERSA_FUNCIONES = "**iii) Cada función, como antes de la 0048.**";

/** Las 24 que la 0048 redefine con la misma firma (ordenadas: la previa e las compara así). */
const REDEFINIDAS = [
  // B4-bis T16: el bloque del retraso solo en la primera elección (cambiar a saldo a favor, T&C 10.7).
  "public._aplicar_eleccion(uuid,text,text,text,text,text,timestamptz)",
  "public._bolsa(uuid)",
  "public._cancelar_renglones_preventa(uuid,uuid[],text,text)",
  "public._compensaciones_tope()",
  "public._mi_pedido_cancelacion(uuid)",
  // B4-bis T17: «Mi pedido» dice de cuánto sería el saldo a favor (credito).
  "public._mi_pedido_compensaciones(uuid,boolean)",
  "public._pagos_guarda()",
  // B7-ter T3: tampoco deja preparar ni enviar con saldo de preventa por liquidar.
  "public._pedidos_escritura_directa()",
  "public._render_aviso_pedido(public.avisos)",
  "public._vencer_preventa(uuid,uuid)",
  "public.ajustar_inventario(uuid,integer,text,text)",
  // B7-ter T1: devuelve justo lo que encoló.
  "public.anunciar_enlaces_pedidos_abiertos(timestamptz)",
  "public.aprobar_revision(uuid,uuid[],numeric,text,text,date)",
  "public.cancelar_pedido(uuid,text)",
  "public.cancelar_preventa_renglones(uuid,uuid[],text,text)",
  "public.confirmar_recibido(text,text,uuid)",
  "public.liberar_reservas_vencidas()",
  // B7-ter T1 (D-a): las fechas que captura la dueña, no antes de la compra.
  "public.marcar_compensacion_transferida(uuid,text,text,text,timestamptz,text,text)",
  "public.marcar_devolucion_enviada(uuid,text,timestamptz)",
  "public.marcar_devolucion_recibida(uuid,text,text)",
  "public.rechazar_devolucion(uuid,text,text)",
  // B4-bis T15: la 0048 la topa con lo recibido sin registrar (pedido vivo).
  "public.registrar_compensacion_manual(uuid,text,numeric,text[],text,timestamptz,uuid)",
  "public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)",
  "public.solicitar_devolucion(text,text,uuid,text,uuid[])",
];
const PANEL_5 = "public.cancelar_pedido_panel(uuid,text,text,jsonb,text)";
/** Las que la reversa vuelve a crear como en la 0036. */
const DE_ANTES = [
  "public.cancelar_pedido_panel(uuid,text,text,jsonb)",
  "public.registrar_bonificacion(uuid,numeric,text)",
];
const NUEVAS = [
  "public._compensar_recibido(uuid,uuid,text,boolean)",
  "public._comprobantes_recibido()",
  "public._comprobantes_recibido_cancelado()",
  "public._pagos_cerrado_recibido()",
  "public._pedido_reactivable(uuid,uuid)",
  "public._recibido_de_pago(uuid)",
  "public._recibido_sin_registrar(uuid)",
  "public._recibir_devolucion(uuid,text,text,numeric,text,text[],boolean)",
  "public.marcar_existencia_entregada(uuid)",
  "public.paquetes_por_volver()",
  "public.recibir_devolucion_con_descuento(uuid,numeric,text,text[],text,text,boolean)",
  "public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])",
  "public.registrar_regreso_paquete(uuid,boolean,text)",
  // B4-bis T18: reponer la pieza de una reclamación (T&C 7.3).
  "public.reponer_pieza(uuid,jsonb,text,text)",
];

/** Los pares (firma, md5) de una consulta de huella del runbook. */
const huellas = (sql: string) =>
  [...sql.matchAll(/\('(public\.[^']+)', '([0-9a-f]{32})'/g)].map((m) => [
    m[1],
    m[2],
  ]);
const porFirma = <T extends { firma: string }>(filas: T[]) =>
  [...filas].sort((a, b) => (a.firma < b.firma ? -1 : 1));

describe.skipIf(!credencialesPresentes())(
  "Runbook §0048 · previas y verificación",
  () => {
    it("previas a, b, c y d: con la 0048 ya aplicada", async () => {
      expect(await consultaPg(consulta(PREVIA_A))).toEqual([]);
      const [b] = await consultaPg<{ ultima: string }>(consulta(PREVIA_B));
      expect(b).toMatchObject({
        sin_bonificacion_aparte: false,
        sin_regreso: false,
        sin_bucket: false,
        tienda_encendida: false,
      });
      // db reset registró la 0048 (o una posterior, cuando la cadena siga).
      expect(b.ultima).toMatch(/^\d{4}$/);
      expect(b.ultima >= "0048", b.ultima).toBe(true);
      // Producción antes de la 0048: la última de 4 dígitos es la 0047 y la última larga, la 0033
      // (20261003004736; regla «max de 4 dígitos | max de las largas»).
      await enTransaccion(async (t) => {
        await historialComoProduccion(t, "0047");
        expect((await t.query(consulta(PREVIA_B))).rows[0]).toMatchObject({
          ultima: "0047",
          ultima_larga: VERSION_0033,
        });
        // B7 T10 (revisión): una migración registrada fuera de la cadena con versión larga, la ve.
        const nueva = await registrarFueraDeLaCadena(t);
        expect((await t.query(consulta(PREVIA_B))).rows[0].ultima_larga).toBe(nueva);
      });
      const [c] = await consultaPg<Record<string, string>>(consulta(PREVIA_C));
      expect(Object.keys(c)).toEqual([
        "en_camino",
        "bonificacion_vieja",
        "rechazos_pieza_usada",
      ]);
      // La c ve lo que cuenta: un pedido en camino de más.
      await enTransaccion(async (t) => {
        // B7: las dos cuentas con la misma foto de la base; si no, un pedido en camino que otra
        // suite crea o borra en paralelo entre las dos cambia la cuenta (10 en lugar de 11).
        await t.query("set transaction isolation level repeatable read");
        const antes = Number(
          (await t.query(consulta(PREVIA_C))).rows[0].en_camino,
        );
        await sembrarPedido(t, {
          estado: "enviado",
          pagos: [{ estado: "aprobado" }],
        });
        expect(
          Number((await t.query(consulta(PREVIA_C))).rows[0].en_camino),
        ).toBe(antes + 1);
      });
      const d = await consultaPg<{
        tabla: string;
        conname: string;
        definicion: string;
      }>(consulta(PREVIA_D));
      expect(d.map((r) => [r.tabla, r.conname])).toEqual([
        ["compensaciones", "compensaciones_causa_check"],
        // B4-bis T18: el estado «repuesta».
        ["devoluciones", "devoluciones_estado_check"],
        ["devoluciones", "devoluciones_motivo_rechazo_check"],
      ]);
    });

    it("previa e: los md5 normalizados son los de la definición de antes (sin ajustar_inventario); con la 0048, todas tienen otra", async () => {
      const sql = consulta(PREVIA_E);
      const comparadas = REDEFINIDAS.filter((f) => f !== CON_DERIVA);
      const esperadas = huellas(sql);
      expect(esperadas.map(([f]) => f).sort()).toEqual(comparadas);
      for (const [firma, h] of esperadas)
        expect(h, firma).toBe(md5NormalizadoAntesDe0048(nombreDe(firma)));
      expect(texto(PREVIA_E, "```")).toContain("ajustar_inventario");
      const filas = await consultaPg<{ firma: string }>(sql);
      expect(filas.sort((a, b) => (a.firma < b.firma ? -1 : 1))).toEqual(
        comparadas.map((firma) => ({ firma, problema: "otra definición" })),
      );
      // Normalizado: un cambio solo de formato no la mueve; uno de fondo, sí.
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query(
          `create or replace function public.cancelar_pedido(p_pedido_id uuid, p_motivo text) returns jsonb
           language plpgsql security definer set search_path = ''
           as $x$${cuerpoAntesDe0048("cancelar_pedido").replace(/\n/g, "\n\t ")}$x$`,
        );
        const firmas = (await c.query(sql)).rows.map((r) => r.firma);
        expect(firmas).not.toContain("public.cancelar_pedido(uuid,text)");
        expect(firmas).toHaveLength(comparadas.length - 1);
      });
    });

    it("previa a: ve lo que falta", async () => {
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query(
          "alter function public._pago_sin_subida(uuid) rename to _pago_sin_subida_x",
        );
        await c.query(
          "alter function public.repartir_fila(uuid, boolean, integer, text) rename to repartir_fila_x",
        );
        expect((await c.query(consulta(PREVIA_A))).rows).toEqual([
          { falta: "public._pago_sin_subida(uuid)" },
          { falta: "public.repartir_fila(uuid,boolean,integer,text)" },
        ]);
      });
    });

    it("1 · los objetos nuevos están, y ve lo que falta", async () => {
      expect(await consultaPg(consulta(OBJETOS))).toEqual([]);
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query(
          "drop trigger trg_comprobantes_recibido_cancelado on public.comprobantes",
        );
        await c.query(
          `update public.configuracion set valor = '{"descuento_dano_tope_pct": 30}' where clave = 'devoluciones'`,
        );
        await c.query(
          "update storage.buckets set public = true where id = 'devoluciones'",
        );
        expect((await c.query(consulta(OBJETOS))).rows).toEqual([
          {
            falta:
              "bucket devoluciones privado, de 4 MB y solo PNG, JPEG y WEBP",
          },
          {
            falta:
              'configuracion.devoluciones = {"descuento_dano_tope_pct": 20}',
          },
          { falta: "trigger trg_comprobantes_recibido_cancelado" },
        ]);
      });
    });

    it("2 · permisos de las funciones: nada de más, y ve un permiso de más o de menos", async () => {
      expect(await consultaPg(consulta(PERMISOS))).toEqual([]);
      await enTransaccion(async (c) => {
        await c.query(
          "grant execute on function public._recibido_sin_registrar(uuid) to authenticated",
        );
        await c.query(
          "revoke execute on function public.registrar_bonificacion_pedido(uuid, text, numeric, timestamptz, text, uuid[]) from authenticated",
        );
        await c.query(
          "grant execute on function public.cancelar_pedido(uuid, text) to anon",
        );
        expect((await c.query(consulta(PERMISOS))).rows).toEqual([
          {
            firma: "public._recibido_sin_registrar(uuid)",
            problema: "authenticated la ejecuta",
          },
          {
            firma: "public.cancelar_pedido(uuid,text)",
            problema: "anon la ejecuta",
          },
          {
            firma:
              "public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])",
            problema: "authenticated ya no la ejecuta",
          },
        ]);
      });
    });

    it("3 · la huella por función es la del archivo de la 0048 y ve una definición distinta", async () => {
      const sql = consulta(HUELLA);
      const esperadas = huellas(sql);
      expect(esperadas.map(([f]) => f).sort()).toEqual(
        [...REDEFINIDAS, PANEL_5, ...NUEVAS].sort(),
      );
      for (const [firma, md5] of esperadas)
        expect(md5, firma).toBe(md5En0048(nombreDe(firma)));

      // En la pila, lo que ninguna migración posterior redefine cuadra con la 0048.
      const despues = redefinidasDespues(esperadas.map(([f]) => f));
      expect(
        (await consultaPg<{ firma: string }>(sql)).map((r) => r.firma),
      ).toEqual(despues);
      await enTransaccion(async (c) => {
        await c.query(
          `create or replace function public._recibido_de_pago(p_pago_id uuid) returns numeric
         language sql stable security definer set search_path = '' as $$ select 0::numeric $$`,
        );
        expect((await c.query(sql)).rows).toContainEqual({
          firma: "public._recibido_de_pago(uuid)",
          problema: "otra definición",
        });
      });
      // B7 T10 (revisión): con el mismo cuerpo, ve otros atributos (security definer, volatilidad, search_path).
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query("alter function public._recibido_de_pago(uuid) set search_path = public");
        expect((await c.query(sql)).rows).toContainEqual({
          firma: "public._recibido_de_pago(uuid)",
          problema: expect.stringMatching(
            /^otros atributos: (definer|invoker) (immutable|stable|volatile) search_path=public lenguaje=(sql|plpgsql) strict=false devuelve=\S.* argumentos=.*$/,
          ),
        });
      });
      // B7-bis T9: el mismo cuerpo con otro valor por omisión en un argumento también es otra función.
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        const [{ def }] = (
          await c.query<{ def: string }>(
            "select pg_get_functiondef('public.ajustar_inventario(uuid,integer,text,text)'::regprocedure) as def",
          )
        ).rows;
        expect(def).toContain("p_motivo text DEFAULT 'ajuste'::text");
        await c.query(def.replace("p_motivo text DEFAULT 'ajuste'::text", "p_motivo text DEFAULT 'otro'::text"));
        expect((await c.query(sql)).rows).toContainEqual({
          firma: "public.ajustar_inventario(uuid,integer,text,text)",
          problema:
            'otros atributos: definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb '
            + "argumentos=p_variante_id uuid, p_delta integer, p_motivo text DEFAULT 'otro'::text, p_nota text DEFAULT NULL::text",
        });
      });
    });

    it("4 y 5 · lo que se fue ya no está, y version_esquema sigue en 36 con la tienda apagada", async () => {
      expect(await consultaPg(consulta(SE_FUERON))).toEqual([
        { sin_bonificacion_vieja: true, sin_cancelar_de_4: true },
      ]);
      expect(await consultaPg(consulta(VERSION))).toEqual([
        { version_esquema: 36, tienda_encendida: false },
      ]);
    });

    it("reversa: las consultas de lo que la detiene listan el paquete por volver, el dinero de la 0048 (con el paquete perdido ya repuesto) y la bolsa negativa", async () => {
      await enTransaccion(async (c) => {
        await sinDatosDe0048(c);
        // B7-bis T2: las tres consultas son de toda la base y otras suites confirman pedidos a la
        // mitad de esta prueba (en `npm run test:db` corren en paralelo): solo se miran los pedidos
        // que siembra esta prueba. Que la base entera quede vacía tras sinDatosDe0048 se revisa
        // cuando corre sola (PRUEBA_ENCENDIDO=1, --no-file-parallelism), igual que las reversas.
        const sembrados = new Set<string>();
        const deLoSembrado = <T extends { numero: string }>(filas: T[]) =>
          filas.filter((f) => sembrados.has(f.numero));
        if (process.env.PRUEBA_ENCENDIDO === "1") {
          expect((await c.query(consulta(PAQUETES))).rows).toEqual([]);
          expect((await c.query(consulta(DINERO))).rows).toEqual([]);
          expect((await c.query(consulta(BOLSA))).rows).toEqual([]);
        }

        const sembrar = async (o: Parameters<typeof sembrarPedido>[1]) => {
          const p = await sembrarPedido(c, o);
          sembrados.add(p.numero);
          return p;
        };

        const regreso = await sembrar({
          estado: "cancelado",
          pagos: [],
        });
        await c.query(
          "update public.pedidos set regreso_pendiente_desde = now() where id = $1",
          [regreso.id],
        );
        const bonif = await sembrar({
          estado: "entregado",
          pagos: [{ estado: "aprobado" }],
        });
        await c.query(
          `insert into public.compensaciones (pedido_id, causa, bonificacion_supuesto, opciones, monto_de_pago,
                                            estado, reclamado_en)
         values ($1, 'bonificacion', 'entrega_tardia', '{reembolso}', 120, 'esperando_eleccion', now())`,
          [bonif.id],
        );
        const negativa = await sembrar({
          estado: "cancelado",
          pagos: [{ estado: "aprobado" }],
        });
        // B4-bis T15: lo recibido de un pago incompleto de un pedido vivo (todavía no se le ofrece).
        const vivo = await sembrar({
          estado: "pendiente_pago",
          pagos: [{ estado: "pendiente" }],
        });
        const { rows: comp } = await c.query<{ id: string }>(
          "insert into public.comprobantes (pago_id, archivo_url) values ($1, $2) returning id",
          [vivo.pagoIds[0], `t15/runbook/${vivo.pagoIds[0]}.png`],
        );
        // B4-bis T20 (por T18b): un paquete perdido ya repuesto, con el pedido sin entregar.
        const repuesto = await sembrar({
          estado: "enviado",
          pagos: [{ estado: "aprobado" }],
        });
        await c.query(
          `insert into public.devoluciones (pedido_id, tipo, estado, avisado_en, origen_aviso, repuesta_en,
                                            reposicion_piezas)
           values ($1, 'paquete_perdido', 'repuesta', now(), 'whatsapp', now(), '[]')`,
          [repuesto.id],
        );
        await c.query("set local session_replication_role = replica");
        await c.query(
          "update public.comprobantes set recibido = 250 where id = $1",
          [comp[0].id],
        );
        await c.query(
          `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago, estado)
         values ($1, 'cancelacion_con_pago', '{reembolso,credito}', 700, 'esperando_eleccion')`,
          [negativa.id],
        );
        await c.query("set local session_replication_role = origin");

        expect(
          deLoSembrado((await c.query<{ numero: string }>(consulta(PAQUETES))).rows).map((r) => r.numero),
        ).toEqual([regreso.numero]);
        expect(
          deLoSembrado((await c.query<{ numero: string; que: string }>(consulta(DINERO))).rows)
            .map((r) => [r.numero, r.que])
            .sort(),
        ).toEqual(
          [
            [bonif.numero, "compensación bonificacion (esperando_eleccion)"],
            [
              vivo.numero,
              "lo recibido de un pago incompleto, sin cancelar el pedido",
            ],
            [
              repuesto.numero,
              "paquete perdido ya repuesto, con el pedido sin entregar",
            ],
          ].sort(),
        );
        expect(
          deLoSembrado((await c.query<{ numero: string; bp: string; bs: string }>(consulta(BOLSA))).rows).map(
            (r) => [r.numero, Number(r.bp), Number(r.bs)],
          ),
        ).toEqual([[negativa.numero, -100, 0]]);
      });
    });

    // B5 T13 (6): «márcalo Entregado» no sirve en un mixto que sigue esperando su preventa: el runbook
    // dice la salida real para ese caso.
    it("reversa: el dinero de la 0048 dice qué hacer con un paquete perdido ya repuesto, también en un mixto que espera la preventa", () => {
      const parrafo = texto(DINERO).split("```sql")[0].replace(/\s+/g, " ");
      expect(parrafo).toContain(
        "si el pedido va en camino, ya que llegue la pieza nueva se marca «Entregado» en el panel y deja de salir",
      );
      expect(parrafo).toContain(
        "si sigue esperando su preventa (lo de existencia salió aparte), todavía no se puede marcar «Entregado»: la reversa espera a que la preventa salga y se entregue (o, si la preventa se cancela, a que lo de existencia quede «Entregado»)",
      );
    });

    it("tras la reversa: con la 0048 aplicada, i en false, ii en true y las funciones con otra definición o sin crear", async () => {
      expect(await consultaPg(consulta(TRAS_REVERSA))).toEqual([
        {
          sin_funciones_nuevas: false,
          firmas_de_antes: false,
          sin_columnas: false,
          sin_triggers: false,
          sin_clave: false,
        },
      ]);
      expect(await consultaPg(consulta(SE_QUEDA))).toEqual([
        {
          existencia_entregada_en: true,
          recibido: true,
          bonificacion_supuesto: true,
          causas_nuevas: true,
          no_procede: true,
          bucket: true,
          reposicion: true,
        },
      ]);
      // iii: los md5 son los de la definición vigente antes de la 0048 (lo que copia la reversa).
      const sql = consulta(TRAS_REVERSA_FUNCIONES);
      const esperadas = huellas(sql);
      expect(esperadas.map(([f]) => f).sort()).toEqual(
        [...REDEFINIDAS, ...DE_ANTES].sort(),
      );
      for (const [firma, md5] of esperadas)
        expect(md5, firma).toBe(md5AntesDe0048(nombreDe(firma)));
      // Con la 0048 aplicada, las 24 tienen otra definición, las 2 de antes faltan y ningún permiso se movió.
      expect(
        porFirma(await consultaPg<{ firma: string; problema: string }>(sql)),
      ).toEqual(
        porFirma([
          ...REDEFINIDAS.map((firma) => ({
            firma,
            problema: "otra definición",
          })),
          ...DE_ANTES.map((firma) => ({ firma, problema: "falta" })),
        ]),
      );
    });

    // La reversa toma candados fuertes: corre sola, como reversa-0048.test.ts.
    it.skipIf(process.env.PRUEBA_ENCENDIDO !== "1")(
      "tras la reversa: sin lo nuevo, nada se quedó y cada función con su cuerpo y sus permisos de antes",
      async () => {
        await enTransaccion(async (c) => {
          await sin0049(c); // la cadena se revierte de la 0050 hacia atrás
          await sinDatosDe0048(c);
          // Lo que dejan otras corridas (fotos, una reclamación que no procedió…) se queda: aquí se
          // prueba la base sin esos datos, como producción sin clientas.
          await c.query("set local session_replication_role = replica");
          await c.query(
            "update public.pedidos set existencia_entregada_en = null where existencia_entregada_en is not null",
          );
          await c.query(
            "update public.comprobantes set recibido = null where recibido is not null",
          );
          await c.query(
            "update public.devoluciones set motivo_rechazo = 'incompleta' where motivo_rechazo = 'no_procede'",
          );
          await c.query(
            "update public.compensaciones set causa = 'cancelacion_con_pago', bonificacion_supuesto = null where causa in ('bonificacion', 'pago_incompleto')",
          );
          await c.query("set local session_replication_role = origin");
          await c.query("set local storage.allow_delete_query = 'true'");
          await c.query(
            "delete from storage.objects where bucket_id = 'devoluciones'",
          );
          await c.query("set local storage.allow_delete_query = 'false'");

          expect(
            await errorSql(
              c,
              sinTransaccion(leerSql("supabase/reversa/reversa-0048.sql")),
            ),
          ).toBeNull();
          expect((await c.query(consulta(TRAS_REVERSA))).rows).toEqual([
            {
              sin_funciones_nuevas: true,
              firmas_de_antes: true,
              sin_columnas: true,
              sin_triggers: true,
              sin_clave: true,
            },
          ]);
          expect((await c.query(consulta(SE_QUEDA))).rows).toEqual([
            {
              existencia_entregada_en: false,
              recibido: false,
              bonificacion_supuesto: false,
              causas_nuevas: false,
              no_procede: false,
              bucket: false,
              reposicion: false,
            },
          ]);
          const funciones = consulta(TRAS_REVERSA_FUNCIONES);
          expect((await c.query(funciones)).rows).toEqual([]);
          // Como en producción antes de aplicar: la previa e no ve nada.
          expect((await c.query(consulta(PREVIA_E))).rows).toEqual([]);
          // iii ve un permiso de más o de menos.
          await c.query(
            "grant execute on function public._bolsa(uuid) to service_role",
          );
          await c.query(
            "revoke execute on function public.registrar_bonificacion(uuid, numeric, text) from authenticated",
          );
          expect(porFirma((await c.query(funciones)).rows)).toEqual([
            {
              firma: "public._bolsa(uuid)",
              problema: "service_role la ejecuta",
            },
            {
              firma: "public.registrar_bonificacion(uuid,numeric,text)",
              problema: "authenticated ya no la ejecuta",
            },
          ]);
        });
      },
    );
  },
);
