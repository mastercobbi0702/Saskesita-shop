/**
 * B6 T9 · Las previas y la verificación del runbook §0050
 * (docs/runbooks/antes-de-encender.md) dan lo esperado en la pila con la 0050 y
 * ven lo que se sale de lo esperado: algo que falta, un permiso de más o de
 * menos, una función con otra definición. La huella por función (md5 del
 * cuerpo) es la del archivo de la 0050; la previa c compara el md5 normalizado
 * (sin espacios) con la definición de antes (0024), por la deriva de formato de
 * producción. La verificación tras la reversa da lo esperado después de correr
 * reversa-0050.sql. Corre el SQL tal como está escrito en el runbook; lo que
 * cambia el esquema va en una transacción que se deshace. Los casos que corren
 * la reversa (y el que quita el índice) toman candados fuertes sobre
 * `suscriptores` y solo corren con PRUEBA_ENCENDIDO=1, solos:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0050.test.ts
 * Además, el runbook del encendido (0036-pedido-confiable.md) lista las
 * compuertas nuevas de B6 (`aviso_privacidad` y `contacto_proveedor`).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { historialComoProduccion, registrarFueraDeLaCadena, VERSION_0033 } from "../helpers/historial";
import {
  consultaPg,
  enTransaccion,
  errorSql,
} from "../helpers/pedido-confiable";

const leerDoc = (ruta: string) =>
  readFileSync(
    fileURLToPath(new URL(`../../../docs/runbooks/${ruta}`, import.meta.url)),
    "utf8",
  );
const RUNBOOK = leerDoc("antes-de-encender.md");
const RUNBOOK_0036 = leerDoc("0036-pedido-confiable.md");
const CON_REVERSA = process.env.PRUEBA_ENCENDIDO === "1";

/** La sección §0050 del runbook. */
function seccion0050(): string {
  if (!RUNBOOK.includes("## §0050"))
    throw new Error("El runbook no tiene la sección §0050");
  const desde = RUNBOOK.slice(RUNBOOK.indexOf("## §0050"));
  const fin = desde.indexOf("\n## ", 1);
  return fin < 0 ? desde : desde.slice(0, fin);
}

/** El bloque ```sql que sigue a `marca` dentro de la sección §0050. */
function consulta(marca: string): string {
  const seccion = seccion0050();
  const i = seccion.indexOf(marca);
  if (i < 0) throw new Error(`El runbook §0050 no tiene «${marca}»`);
  const bloque = /```sql\n([\s\S]*?)```/.exec(seccion.slice(i));
  if (!bloque) throw new Error(`«${marca}» no trae su consulta`);
  return bloque[1];
}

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
/** Normalizado como en la previa c: sin espacios, tabuladores ni saltos de línea. */
const sinEspacios = (texto: string) => texto.replace(/[ \t\n\r]+/g, "");
const A0024 = "0024_newsletter.sql";
const A0050 = "0050_privacidad_boletin_encendido.sql";
const nombreDe = (firma: string) =>
  firma.slice("public.".length, firma.indexOf("("));

const PREVIA_A = "**a) Lo que la 0050 necesita.**";
const PREVIA_B = "**b) Todavía no se aplicó.**";
const PREVIA_C =
  "**c) La función que la 0050 redefine, como la dejó la cadena.**";
const PREVIA_D = "**d) El boletín hoy.**";
const OBJETOS = "**1. Los objetos nuevos.**";
const PERMISOS = "**2. Permisos de las funciones.**";
const HUELLA = "**3. Huella por función.**";
const BOLETIN = "**4. El boletín, sus políticas y nada se encendió.**";
const AVISO = "**5. Lo que le falta al Aviso de privacidad.**";
const TRAS_REVERSA = "**i) Lo nuevo ya no está.**";
const TRAS_REVERSA_FUNCION =
  "**ii) suscribir_boletin, como antes de la 0050.**";

const REDEFINIDA = "public.suscribir_boletin(text)";
const NUEVAS = [
  "public.baja_boletin(uuid)",
  "public.pendientes_aviso_privacidad(boolean)",
];
const POLITICAS =
  "suscriptores_borra_administradora,suscriptores_lee_administradora";

/** Los pares (firma, md5) de una consulta de huella del runbook. */
const huellas = (sql: string) =>
  [...sql.matchAll(/\('(public\.[^']+)', '([0-9a-f]{32})'/g)].map((m) => [
    m[1],
    m[2],
  ]);
const porFirma = <T extends { firma: string }>(filas: T[]) =>
  [...filas].sort((a, b) => (a.firma < b.firma ? -1 : 1));

// Solo texto: corre siempre.
describe("Runbook §0050 y runbook del encendido · texto", () => {
  it("§0050 tiene qué hace, previas, aplicar, verificación, Etapa B, reversa y ensayo en local", () => {
    const s = seccion0050();
    for (const t of [
      "### Qué hace",
      "### Previas (solo lectura)",
      "### Aplicar",
      "### Verificación (solo lectura)",
      "### Etapa B (al encender)",
      "### Reversa",
      "### Ensayo en local",
    ])
      expect(s, t).toContain(t);
    expect(s).toContain("saskesita/supabase/reversa/reversa-0050.sql");
  });

  it("0036-pedido-confiable.md lista la compuerta del Aviso de privacidad (y la del contacto) en la tabla y en el Paso 5", () => {
    const fila = RUNBOOK_0036.split("\n").find((l) =>
      l.startsWith("| Textos legales revisados por el abogado"),
    );
    expect(fila).toContain("Aviso de privacidad (`aviso_privacidad`)");
    const paso5 = RUNBOOK_0036.slice(RUNBOOK_0036.indexOf("## Paso 5 ·"));
    const punto3 = paso5.slice(
      paso5.indexOf("3. Abre `saskesita/supabase/snippets/0036_activar.sql`"),
      paso5.indexOf("4. Invalida"),
    );
    expect(punto3).toContain("Aviso de privacidad (`aviso_privacidad`)");
    expect(punto3).toContain("`contacto_proveedor`");
  });

  // B7 T0, 4: GA4 manda la vista de página él mismo (con el referente
  // limpio); la medición mejorada de GA4 mandaría otra por su cuenta en cada
  // cambio del historial, con la dirección completa. Se apaga a mano en la
  // consola de GA4 antes de poner el ID (D8).
  it("Etapa B: el paso manual de D8 en la consola de GA4, con la ruta exacta", () => {
    const s = seccion0050();
    const etapaB = s.slice(s.indexOf("### Etapa B (al encender)"), s.indexOf("### Reversa"));
    const paso = etapaB.split("\n").find((l) => l.includes("GA4 (D8)"));
    expect(paso, "falta el paso de GA4 en la Etapa B").toBeDefined();
    for (const t of [
      "NEXT_PUBLIC_GA_MEASUREMENT_ID",
      "Administrar",
      "Recogida y modificación de datos",
      "Flujos de datos",
      "Medición mejorada",
      "Visitas a páginas",
      "Mostrar configuración avanzada",
      "Cambios de página basados en eventos del historial del navegador",
      "Page changes based on browser history events",
      "Guardar",
    ])
      expect(paso, t).toContain(t);
  });

  // B7 T0, 12.
  it("Etapa B: los textos nuevos para el abogado traen el «¡Gracias!» del boletín, la pregunta de la razón social y las preguntas 39 y 46", () => {
    const s = seccion0050();
    const etapaB = s.slice(s.indexOf("### Etapa B (al encender)"), s.indexOf("### Reversa"));
    const textos = etapaB.slice(
      etapaB.indexOf("- **Textos nuevos para el abogado"),
      etapaB.indexOf("- **Para la dueña (panel):**"),
    );
    expect(textos).toContain("«¡Gracias! Te avisaremos de novedades, preventas y ofertas.»");
    expect(textos).toMatch(/Pregunta para el abogado[^\n]*razón social[^\n]*\?/);
    expect(textos).toMatch(/la 39 \(/);
    expect(textos).toMatch(/la 46 \(/);
    expect(textos).toContain("«Usamos lo necesario para que la tienda funcione. Si aceptas, también medimos visitas con Vercel y Google Analytics, que usa cookies.»");
  });

  // B7 T0, 13: desde B2 el país de origen sí bloquea (`productos_sin_pais`).
  it("0036-pedido-confiable.md: el país de origen bloquea el encendido (productos_sin_pais)", () => {
    const fila = RUNBOOK_0036.split("\n").find((l) => l.includes("país de origen"));
    expect(fila).toBeDefined();
    expect(fila).not.toMatch(/no bloquea/);
    expect(fila).toContain("`productos_sin_pais`");
  });

  // B7 T10: la guía dice cómo corre el script y cierra con la lista de la Etapa B.
  it("la guía explica el script (plan, la cadena y la reversa) y su ensayo en local", () => {
    const s = RUNBOOK.slice(RUNBOOK.indexOf("## El script `antes-de-encender.sh`"), RUNBOOK.indexOf("## §0045"));
    expect(s.length, "falta la sección del script, antes de §0045").toBeGreaterThan(0);
    for (const t of [
      "`bash antes-de-encender.sh plan`",
      "`bash antes-de-encender.sh`",
      "`bash antes-de-encender.sh reversa`",
      "`gh pr view fix/antes-de-encender`",
      "/boletin/baja/00000000-0000-4000-8000-000000000000",
      "/login?error=auth",
      "`antes-de-encender-publicada`",
      "`0043-0044-verificada`",
      "`funciones.md5`",
      "`NOT VALID`",
      "probar-antes-de-encender.sh",
      "npx supabase db reset --version 0044",
      // B7 T10 (revisión): antes del primer respaldo, el PR revisado y la revisión previa de los datos.
      "`.superpowers/estado/cadena-revisada.txt`",
      "**Revisión previa (solo lectura).**",
      "#1001 a #1005",
      "`0003_seed.sql`",
      "no pide los datos de acceso",
      "pide LISTO una sola vez",
    ])
      expect(s, t).toContain(t);
  });

  it("la lista de la Etapa B trae las compuertas del encendido y las dos lecturas de antes de encender", () => {
    const desde = RUNBOOK.indexOf("## Etapa B · lo que falta para encender");
    expect(desde, "falta la lista de la Etapa B").toBeGreaterThan(RUNBOOK.indexOf("## §0050"));
    const s = RUNBOOK.slice(desde, RUNBOOK.indexOf("\n## ", desde + 1));
    for (const t of [
      "`productos_sin_pais`",
      "`aviso_privacidad`",
      "`contacto_proveedor`",
      "`festivos`",
      "`12-aviso.sql`",
      "`select public.pendientes_aviso_privacidad();`",
      "`13-avisame.sql`",
      "`0036_programar_avisos.sql`",
      "`bash aplicar-0036.sh encender`",
      "`0045-verificada`",
      "`0050-verificada`",
      "`antes-de-encender-publicada`",
      "`ENFORCE_2FA=1`",
      "`suscriptores`",
    ])
      expect(s, t).toContain(t);
    // La cuenta de «Avísame» es la misma consulta de la §0049.
    const cuenta = "select count(*) from public.avisame a where a.avisado_en is null and public._avisame_comprable(a);";
    expect(RUNBOOK.slice(RUNBOOK.indexOf("## §0049"), RUNBOOK.indexOf("## §0050"))).toContain(cuenta);
    expect(s).toContain(cuenta.replace("count(*)", "count(*) as avisame_al_encender"));
    // B7 T10 (revisión): los datos de prueba se borran ANTES de encender (Anexo J de cmd_encender), y
    // los «Avísame» no salen de golpe: el barrido toma a lo más 200 por corrida (0049, B7 T0).
    const borrar = s.indexOf("**Borrar los datos de prueba");
    expect(borrar, "falta «Borrar los datos de prueba»").toBeGreaterThan(0);
    expect(borrar).toBeLessThan(s.indexOf("`bash aplicar-0036.sh encender`"));
    const s0049 = RUNBOOK.slice(RUNBOOK.indexOf("## §0049"), RUNBOOK.indexOf("## §0050"));
    for (const texto of [s, s0049]) {
      expect(texto).toContain("a lo más 200 por corrida");
      expect(texto).not.toContain("de golpe");
    }
  });

  // B7-bis T9: antes de encender va el merge del #107, y los avisos programados ya quedaron en la Etapa A.
  it("Etapa B: el merge del #107 (con Speed Insights antes) va antes de encender; 0036_programar_avisos ya está hecho", () => {
    const desde = RUNBOOK.indexOf("## Etapa B · lo que falta para encender");
    const s = RUNBOOK.slice(desde, RUNBOOK.indexOf("\n## ", desde + 1));
    const merge = s.indexOf("`bash fusionar-cadena.sh 107`");
    expect(merge, "falta el merge del #107").toBeGreaterThan(0);
    expect(merge).toBeLessThan(s.indexOf("`bash aplicar-0036.sh encender`"));
    const parrafo = s.slice(s.lastIndexOf("\n", merge), s.indexOf("\n", merge + 1));
    expect(parrafo).toContain("Speed Insights");
    const avisos = s.slice(s.indexOf("`0036_programar_avisos.sql`"));
    expect(avisos.slice(0, avisos.indexOf("\n"))).toContain("`0036-avisos-verificada`");
    expect(avisos.slice(0, avisos.indexOf("\n"))).toContain("Etapa A");
  });

  // B7-bis T9: la revisión previa completa, los pedidos y su limpieza (fuera del repositorio, en
  // .superpowers/scripts/; la guía es la que dice qué hacen).
  it("la guía explica la revisión previa completa, la lista de pedidos y su limpieza", () => {
    const s = RUNBOOK.slice(RUNBOOK.indexOf("## El script `antes-de-encender.sh`"), RUNBOOK.indexOf("## §0045"));
    for (const t of [
      "`.superpowers/prod/antes-de-encender/revision-previa/`",
      "ninguna migración de la cadena todavía pendiente",
      "los tres CHECK",
      "`compensaciones_descarte_motivo_check`",
      "número, estado, fecha y total",
      "nunca el correo, el teléfono, el nombre ni la dirección",
      "`limpiar-pedidos.sh`",
      "«BORRAR <n>»",
      "`.superpowers/prod/limpiar-pedidos/`",
      "`TRUNCATE … CASCADE`",
      "`trg_impedir_borrado_*`",
      "`stock_reservado`",
      "## Limpieza de los pedidos de prueba",
      "puntos canjeados",
    ])
      expect(s, t).toContain(t);
    // La decisión de los pedidos ya no queda pendiente: la toma el script con «BORRAR <n>».
    expect(s).not.toContain("lo decide el usuario con Claude");
    expect(s).not.toContain("resolver-pedidos-de-demostracion.sql");
    // Las lecturas de la limpieza traen su consulta (cadena/lecturas.mjs las copia a prod/limpiar-pedidos/).
    const l = s.slice(s.indexOf("## Limpieza de los pedidos de prueba"));
    for (const marca of [
      "**a) Los pedidos.**",
      "**b) Lo que cuelga de ellos.**",
      "**1. Sin pedidos ni nada que cuelgue de ellos.**",
      "**2. `stock_reservado` cuadrado.**",
      "**3. Ningún candado colgado.**",
      "**4. Lo que queda para la Etapa B.**",
    ]) {
      const i = l.indexOf(marca);
      expect(i, marca).toBeGreaterThan(0);
      expect(/```sql\n[\s\S]*?```/.exec(l.slice(i)), marca).not.toBeNull();
    }
    // La lista de pedidos no trae datos personales.
    const lista = /```sql\n([\s\S]*?)```/.exec(l.slice(l.indexOf("**a) Los pedidos.**")))![1];
    for (const campo of ["email", "telefono", "nombre", "direccion"]) expect(lista).not.toContain(campo);
  });

  // B7-ter T4: la revisión previa también corre lo que piden las previas a) «Lo que la 00NN necesita» de antes de la
  // cadena; la limpieza recuenta los usos de los cupones (no se fía de credito_devuelto), dice en la Terminal qué
  // recalcula y su ensayo cubre la base en 0050 (saldo_consumos) y cualquier hora del día.
  it("la guía explica lo que la revisión previa pide de antes de la cadena, el recuento de los cupones y el ensayo nuevo", () => {
    const s = RUNBOOK.slice(RUNBOOK.indexOf("## El script `antes-de-encender.sh`"), RUNBOOK.indexOf("## §0045"));
    for (const t of [
      "`11-necesita-de-antes`",
      "«Lo que la 00NN necesita»",
      "recontados contra los pedidos que quedan",
      "`credito_devuelto`",
      "`LIMPIEZA_INCOMPLETA`",
      "No borro productos, cuentas ni configuración.",
      "`saldo_consumos`",
      "a cualquier hora",
    ])
      expect(s, t).toContain(t);
    expect(s).not.toContain("los usos de los cupones que usaron (si no se habían devuelto)");
    // El snippet recuenta los usos contra los pedidos que quedan: credito_devuelto no dice si el uso se devolvió
    // (_vencer_preventa y la revocación de marcar_devolucion_recibida lo ponen sin restarlo).
    const limpieza = readFileSync(
      fileURLToPath(new URL("../../supabase/snippets/limpiar_pedidos_de_prueba.sql", import.meta.url)),
      "utf8",
    );
    expect(limpieza.replace(/--.*$/gm, "")).not.toContain("credito_devuelto");
    expect(limpieza).toContain("set usos_actuales = (select count(*) from public.pedidos p where p.cupon_id = c.id)");
  });

  // B7-bis T9: qué copia del snippet de invariantes vale en cada sección, y las filas I4 sin darlas por hechas.
  it("§0045 a §0047: la versión del snippet de invariantes es la copia fijada de prod/, y las filas I4 no se dan por hechas", () => {
    const seccion = (id: string) => {
      const d = RUNBOOK.indexOf(`## §${id}`);
      return RUNBOOK.slice(d, RUNBOOK.indexOf("\n## ", d + 1));
    };
    for (const [id, copia] of [
      ["0045", ".superpowers/prod/0045/verificar/16-invariantes.sql"],
      ["0046", ".superpowers/prod/0046/verificar/16-invariantes.sql"],
      ["0047", ".superpowers/prod/0047/verificar/17-invariantes.sql"],
    ]) {
      const s = seccion(id);
      const inv = s.slice(s.indexOf("Invariantes del dinero"));
      expect(inv.slice(0, inv.indexOf("\n\n**")), id).toContain(`\`${copia}\``);
    }
    const s0045 = seccion("0045");
    expect(s0045).toContain("2026-12-12");
    expect(s0045).not.toContain("Producción tiene esos mismos pedidos de demostración");
  });
});

describe.skipIf(!credencialesPresentes())(
  "Runbook §0050 · previas y verificación",
  () => {
    it("previas a, b y d: con la 0050 ya aplicada", async () => {
      expect(await consultaPg(consulta(PREVIA_A))).toEqual([]);
      const [b] = await consultaPg<{ ultima: string }>(consulta(PREVIA_B));
      expect(b).toMatchObject({
        sin_baja_boletin: false,
        sin_baja_token: false,
        tienda_encendida: false,
      });
      // db reset registró la 0050 (o la 0049 si la 0050 se aplicó con psql).
      expect(b.ultima).toMatch(/^\d{4}$/);
      expect(b.ultima >= "0049", b.ultima).toBe(true);
      // Producción antes de la 0050: la última de 4 dígitos es la 0049 y la última larga, la 0033
      // (20261003004736; regla «max de 4 dígitos | max de las largas»).
      await enTransaccion(async (t) => {
        await historialComoProduccion(t, "0049");
        expect((await t.query(consulta(PREVIA_B))).rows[0]).toMatchObject({
          ultima: "0049",
          ultima_larga: VERSION_0033,
        });
        // B7 T10 (revisión): una migración registrada fuera de la cadena con versión larga, la ve.
        const nueva = await registrarFueraDeLaCadena(t);
        expect((await t.query(consulta(PREVIA_B))).rows[0].ultima_larga).toBe(nueva);
      });
      const [d] = await consultaPg<Record<string, unknown>>(consulta(PREVIA_D));
      expect(Object.keys(d)).toEqual(["suscriptores", "activas", "politicas"]);
      expect(d.politicas).toBe(POLITICAS);
      expect(Number(d.activas)).toBeLessThanOrEqual(Number(d.suscriptores));
    });

    it("previa a: ve lo que falta", async () => {
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query(
          "alter function public.dar_plazo_nuevo_preventa(uuid, text, text) rename to dar_plazo_nuevo_preventa_x",
        );
        await c.query(
          "alter function public._config(text) rename to _config_x",
        );
        expect((await c.query(consulta(PREVIA_A))).rows).toEqual([
          { falta: "public._config(text)" },
          { falta: "public.dar_plazo_nuevo_preventa(uuid,text,text)" },
        ]);
      });
    });

    it("previa c: el md5 normalizado es el de la 0024; con la 0050, otra definición", async () => {
      const sql = consulta(PREVIA_C);
      const esperadas = huellas(sql);
      expect(esperadas.map(([f]) => f)).toEqual([REDEFINIDA]);
      expect(esperadas[0][1]).toBe(
        md5(sinEspacios(cuerpo(A0024, "suscribir_boletin"))),
      );
      expect(await consultaPg(sql)).toEqual([
        { firma: REDEFINIDA, problema: "otra definición" },
      ]);
    });

    it.skipIf(!CON_REVERSA)(
      "previa c: tras la reversa (como en producción antes de aplicar), ninguna fila",
      async () => {
        await enTransaccion(async (c) => {
          expect(
            await errorSql(
              c,
              sinTransaccion(leerSql("supabase/reversa/reversa-0050.sql")),
            ),
          ).toBeNull();
          expect((await c.query(consulta(PREVIA_C))).rows).toEqual([]);
          expect((await c.query(consulta(PREVIA_B))).rows[0]).toMatchObject({
            sin_baja_boletin: true,
            sin_baja_token: true,
          });
          // Normalizado: un cambio de formato no la mueve.
          await c.query(
            `create or replace function public.suscribir_boletin(p_email text) returns text
         language plpgsql security definer set search_path = public
         as $x$${cuerpo(A0024, "suscribir_boletin").replace(/\n/g, "\n\t ")}$x$`,
          );
          expect((await c.query(consulta(PREVIA_C))).rows).toEqual([]);
        });
      },
    );

    it("1 · los objetos nuevos están", async () => {
      expect(await consultaPg(consulta(OBJETOS))).toEqual([]);
    });

    // Quitar el índice toma un candado fuerte sobre suscriptores: corre sola, con la reversa.
    it.skipIf(!CON_REVERSA)("1 · ve lo que falta", async () => {
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query("drop index public.suscriptores_baja_token_key");
        await c.query("drop function public.baja_boletin(uuid)");
        expect((await c.query(consulta(OBJETOS))).rows).toEqual([
          { falta: "función public.baja_boletin(uuid)" },
          { falta: "índice único suscriptores_baja_token_key" },
        ]);
      });
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query(
          "alter table public.suscriptores alter column baja_token drop default",
        );
        expect((await c.query(consulta(OBJETOS))).rows).toEqual([
          {
            falta:
              "columna suscriptores.baja_token (uuid, not null, gen_random_uuid())",
          },
        ]);
      });
    });

    it("2 · permisos de las funciones: nada de más, y ve un permiso de más o de menos", async () => {
      expect(await consultaPg(consulta(PERMISOS))).toEqual([]);
      await enTransaccion(async (c) => {
        await c.query(
          "grant execute on function public.baja_boletin(uuid) to anon",
        );
        await c.query(
          "revoke execute on function public.pendientes_aviso_privacidad(boolean) from authenticated",
        );
        await c.query(
          "grant execute on function public.suscribir_boletin(text) to authenticated",
        );
        expect(porFirma((await c.query(consulta(PERMISOS))).rows)).toEqual([
          { firma: "public.baja_boletin(uuid)", problema: "anon la ejecuta" },
          {
            firma: "public.pendientes_aviso_privacidad(boolean)",
            problema: "authenticated ya no la ejecuta",
          },
          {
            firma: "public.suscribir_boletin(text)",
            problema: "authenticated la ejecuta",
          },
        ]);
      });
    });

    it("3 · la huella por función es la del archivo de la 0050 y ve una definición distinta", async () => {
      const sql = consulta(HUELLA);
      const esperadas = huellas(sql);
      expect(esperadas.map(([f]) => f).sort()).toEqual(
        [REDEFINIDA, ...NUEVAS].sort(),
      );
      for (const [firma, h] of esperadas)
        expect(h, firma).toBe(md5(cuerpo(A0050, nombreDe(firma))));
      expect(await consultaPg(sql)).toEqual([]);
      await enTransaccion(async (c) => {
        await c.query(
          `create or replace function public.baja_boletin(p_token uuid) returns boolean
         language plpgsql volatile security definer set search_path = '' as $$ begin return false; end; $$`,
        );
        expect((await c.query(sql)).rows).toEqual([
          { firma: "public.baja_boletin(uuid)", problema: "otra definición" },
        ]);
      });
      // B7 T10 (revisión): con el mismo cuerpo, ve otros atributos (security definer, volatilidad, search_path).
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query("alter function public.baja_boletin(uuid) set search_path = public");
        expect((await c.query(sql)).rows).toContainEqual({
          firma: "public.baja_boletin(uuid)",
          problema: expect.stringMatching(
            /^otros atributos: (definer|invoker) (immutable|stable|volatile) search_path=public lenguaje=(sql|plpgsql) strict=false devuelve=\S.* argumentos=.*$/,
          ),
        });
      });
    });

    it("4 · cada suscriptora con su token, las políticas de la 0045 y la tienda apagada", async () => {
      expect(await consultaPg(consulta(BOLETIN))).toEqual([
        {
          todos_con_token: true,
          tokens_distintos: true,
          politicas: POLITICAS,
          version_esquema: 36,
          tienda_encendida: false,
        },
      ]);
    });

    it("5 · lo que le falta al Aviso de privacidad: sin publicarlo, lo dice", async () => {
      const [fila] = await consultaPg<{ pendientes: string[] }>(
        consulta(AVISO),
      );
      expect(Array.isArray(fila.pendientes)).toBe(true);
      await enTransaccion(async (c) => {
        await c.query(
          "delete from public.configuracion where clave = 'legal_aviso_privacidad'",
        );
        expect((await c.query(consulta(AVISO))).rows[0].pendientes).toEqual([
          "aviso_privacidad: falta publicar el aviso nuevo: pégalo en Textos legales → Aviso de Privacidad y guárdalo (mientras, la tienda muestra el aviso viejo)",
        ]);
      });
    });

    it("tras la reversa: con la 0050 aplicada, i en false y ii ve la definición y los permisos de la 0050", async () => {
      expect(await consultaPg(consulta(TRAS_REVERSA))).toEqual([
        {
          sin_funciones_nuevas: false,
          sin_baja_token: false,
          sin_indice: false,
          politicas: POLITICAS,
        },
      ]);
      const sql = consulta(TRAS_REVERSA_FUNCION);
      const esperadas = huellas(sql);
      expect(esperadas.map(([f]) => f)).toEqual([REDEFINIDA]);
      expect(esperadas[0][1]).toBe(md5(cuerpo(A0024, "suscribir_boletin")));
      expect(
        (await consultaPg<{ problema: string }>(sql)).map((r) => r.problema),
      ).toEqual([
        "anon ya no la ejecuta",
        "authenticated ya no la ejecuta",
        "otra definición",
        "otro search_path",
      ]);
    });

    // La reversa toma candados fuertes: corre sola, como reversa-0050.test.ts.
    it.skipIf(!CON_REVERSA)(
      "tras la reversa: sin lo nuevo y suscribir_boletin con su cuerpo y sus permisos de antes",
      async () => {
        await enTransaccion(async (c) => {
          expect(
            await errorSql(
              c,
              sinTransaccion(leerSql("supabase/reversa/reversa-0050.sql")),
            ),
          ).toBeNull();
          expect((await c.query(consulta(TRAS_REVERSA))).rows).toEqual([
            {
              sin_funciones_nuevas: true,
              sin_baja_token: true,
              sin_indice: true,
              politicas: POLITICAS,
            },
          ]);
          const funcion = consulta(TRAS_REVERSA_FUNCION);
          expect((await c.query(funcion)).rows).toEqual([]);
          // ii ve un permiso de menos.
          await c.query(
            "revoke execute on function public.suscribir_boletin(text) from service_role",
          );
          expect((await c.query(funcion)).rows).toEqual([
            { problema: "service_role ya no la ejecuta" },
          ]);
        });
      },
    );
  },
);
