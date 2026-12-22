/**
 * B7 T9 (Faltantes 20, decisión M12) · El calendario de días inhábiles alcanza.
 * Los plazos en días hábiles (T&C 2.5, 6.x y 8.1) salen de `public.dias_inhabiles`; un año
 * sin cargar cuenta sus festivos como hábiles sin que nadie lo note.
 * - Horizonte: los oficiales (`fijo`) llegan al menos a un año de hoy. Falla con un año de
 *   margen, antes de que la compuerta `festivos` de `0036_activar.sql` (180 días) bloquee.
 * - Cada año cargado trae los 11 oficiales (art. 74 de la LFT con sus lunes, más los
 *   inhábiles bancarios), calculados aquí aparte, Semana Santa incluida.
 * - El SQL del runbook (docs/runbooks/antes-de-encender.md, «Días inhábiles del año
 *   siguiente») carga un año completo y bien calculado, es re-ejecutable y su revisión da lo
 *   que dice. Corre en una transacción que se deshace.
 * Solo lee (salvo dentro de transacciones que se deshacen). Se SALTA sin Supabase local.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg, enTransaccion } from "../helpers/pedido-confiable";

const HAY_DB = credencialesPresentes();
const FALTA = "carga los días inhábiles del año siguiente";

const RUNBOOK = readFileSync(
  fileURLToPath(
    new URL("../../../docs/runbooks/antes-de-encender.md", import.meta.url),
  ),
  "utf8",
);
const SECCION = "## Días inhábiles del año siguiente";

/** La sección del runbook con el SQL para cargar un año. */
function seccion(): string {
  const i = RUNBOOK.indexOf(SECCION);
  if (i < 0) throw new Error(`El runbook no tiene la sección «${SECCION}»`);
  const desde = RUNBOOK.slice(i);
  const fin = desde.indexOf("\n## ", 1);
  return fin < 0 ? desde : desde.slice(0, fin);
}

/** El bloque ```sql que sigue a `marca` dentro de la sección. */
function consulta(marca: string): string {
  const s = seccion();
  const i = s.indexOf(marca);
  if (i < 0) throw new Error(`La sección no tiene «${marca}»`);
  const bloque = /```sql\n([\s\S]*?)```/.exec(s.slice(i));
  if (!bloque) throw new Error(`«${marca}» no trae su consulta`);
  return bloque[1];
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (a: number, m: number, d: number) =>
  new Date(Date.UTC(a, m - 1, d));

/** Domingo de Pascua (algoritmo anónimo gregoriano, de Meeus). */
function pascua(a: number): Date {
  const x = a % 19;
  const b = Math.floor(a / 100);
  const c = a % 100;
  const h =
    (19 * x +
      b -
      Math.floor(b / 4) -
      Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) +
      15) %
    30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((x + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  return utc(a, mes, ((h + l - 7 * m + 114) % 31) + 1);
}

/** El n-ésimo lunes del mes. */
function lunes(a: number, mes: number, n: number): string {
  const primero = utc(a, mes, 1);
  return iso(utc(a, mes, 1 + ((8 - primero.getUTCDay()) % 7) + 7 * (n - 1)));
}

/** Los 11 oficiales del año: art. 74 de la LFT y los inhábiles bancarios, como la semilla de la 0036. */
function oficiales(a: number): string[] {
  const p = pascua(a).getTime();
  const antes = (dias: number) => iso(new Date(p - dias * 86_400_000));
  return [
    `${a}-01-01`,
    lunes(a, 2, 1),
    lunes(a, 3, 3),
    antes(3), // Jueves Santo
    antes(2), // Viernes Santo
    `${a}-05-01`,
    `${a}-09-16`,
    `${a}-11-02`,
    lunes(a, 11, 3),
    `${a}-12-12`,
    `${a}-12-25`,
  ].sort();
}

/** null si los oficiales llegan a un año de hoy; si no, qué falta. */
async function faltaHorizonte(c: Client): Promise<string | null> {
  const { rows } = await c.query<{ hasta: string | null; minimo: string }>(
    `select (select max(fecha) from public.dias_inhabiles where fijo)::text as hasta,
            (current_date + 365)::text as minimo`,
  );
  const { hasta, minimo } = rows[0];
  return hasta !== null && hasta >= minimo
    ? null
    : `${FALTA} (public.dias_inhabiles): los oficiales llegan al ${hasta ?? "—"} y deben llegar al menos al ${minimo}. ` +
        "En producción, con el SQL del runbook (docs/runbooks/antes-de-encender.md, «Días inhábiles del año siguiente»); " +
        "en local, con una migración nueva que traiga el mismo SQL.";
}

describe("El SQL de ejemplo del runbook · texto", () => {
  it("el año del ejemplo trae los 11 oficiales bien calculados, como días fijos", () => {
    const sql = consulta("**Cargar el año.**");
    const fechas = [
      ...sql.matchAll(/\('(\d{4}-\d{2}-\d{2})', '[^']+', true\)/g),
    ].map((m) => m[1]);
    expect(fechas).toHaveLength(11);
    const anio = Number(fechas[0].slice(0, 4));
    expect([...fechas].sort()).toEqual(oficiales(anio));
    expect(sql).toMatch(/on conflict \(fecha\) do update/);
  });

  it("dice con qué comparar el año y qué agregar en 2030", () => {
    const s = seccion();
    expect(s).toContain("CNBV");
    expect(s).toContain("1 de octubre de 2030");
  });

  it("el runbook del encendido (0036-pedido-confiable.md) lista la compuerta `festivos` en la tabla y en el Paso 5", () => {
    const r0036 = readFileSync(
      fileURLToPath(
        new URL(
          "../../../docs/runbooks/0036-pedido-confiable.md",
          import.meta.url,
        ),
      ),
      "utf8",
    );
    const fila = r0036
      .split("\n")
      .find((l) => l.startsWith("| Días inhábiles oficiales"));
    expect(fila).toContain("Paso 5 (`festivos`)");
    expect(fila).toContain("«Días inhábiles del año siguiente»");
    const paso5 = r0036.slice(r0036.indexOf("## Paso 5 ·"));
    const punto3 = paso5.slice(
      paso5.indexOf("3. Abre `saskesita/supabase/snippets/0036_activar.sql`"),
      paso5.indexOf("4. Invalida"),
    );
    expect(punto3).toContain("días inhábiles del año siguiente (`festivos`)");
  });
});

describe.skipIf(!HAY_DB)("Calendario de días inhábiles (B7 T9, M12)", () => {
  it(`los oficiales llegan al menos a un año de hoy (si no: «${FALTA}»)`, async () => {
    await enTransaccion(async (c) => {
      expect(await faltaHorizonte(c)).toBeNull();
    });
  });

  it("sin los días que vienen, la revisión lo dice; un día propio lejano no cuenta como oficial", async () => {
    await enTransaccion(async (c) => {
      await c.query(
        "delete from public.dias_inhabiles where fecha > current_date + 200",
      );
      expect(await faltaHorizonte(c)).toMatch(
        new RegExp(`^${FALTA} \\(public\\.dias_inhabiles\\)`),
      );
      // Vacaciones que la administradora carga lejos (agregar_dia_inhabil, fijo = false).
      await c.query(
        "insert into public.dias_inhabiles (fecha, motivo, fijo) values (current_date + 500, 'Vacaciones (prueba B7 T9)', false)",
      );
      expect(await faltaHorizonte(c)).toMatch(new RegExp(`^${FALTA}`));
    });
  });

  it("cada año cargado, de este al último, trae sus 11 oficiales", async () => {
    const filas = await consultaPg<{ fecha: string }>(
      `select fecha::text as fecha from public.dias_inhabiles
        where fijo and fecha >= date_trunc('year', current_date)::date order by fecha`,
    );
    const cargadas = new Set(filas.map((f) => f.fecha));
    const desde = new Date().getUTCFullYear();
    const hasta = Number(filas.at(-1)!.fecha.slice(0, 4));
    for (let a = desde; a <= hasta; a++) {
      expect(
        oficiales(a).filter((d) => !cargadas.has(d)),
        `faltan oficiales de ${a}`,
      ).toEqual([]);
    }
  });

  it("el cálculo de esta prueba da la semilla de la 0036 (2026 a 2028)", async () => {
    const filas = await consultaPg<{ fecha: string }>(
      `select fecha::text as fecha from public.dias_inhabiles
        where fijo and fecha between '2026-01-01' and '2028-12-31' order by fecha`,
    );
    expect(filas.map((f) => f.fecha)).toEqual([
      ...oficiales(2026),
      ...oficiales(2027),
      ...oficiales(2028),
    ]);
  });

  it("el SQL del runbook carga el año, es re-ejecutable y la revisión da lo esperado", async () => {
    const cargar = consulta("**Cargar el año.**");
    const revisar = consulta("**Revisar.**");
    const anio = Number(/\('(\d{4})-01-01'/.exec(cargar)![1]);
    const esperado = /Esperado: `(\d+) \| (\d{4}-\d{2}-\d{2})`/.exec(
      seccion().slice(seccion().indexOf("**Revisar.**")),
    );
    expect(esperado, "la revisión dice lo esperado").not.toBeNull();
    await enTransaccion(async (c) => {
      // Desde una base sin ese año (como producción hoy) y con un día propio de la
      // administradora en un festivo de ese año: queda oficial (fijo).
      await c.query(
        "delete from public.dias_inhabiles where extract(year from fecha) = $1",
        [anio],
      );
      await c.query(
        "insert into public.dias_inhabiles (fecha, motivo, fijo) values ($1, 'Vacaciones (prueba B7 T9)', false)",
        [`${anio}-12-25`],
      );
      await c.query(cargar);
      const primero = await c.query<{
        fecha: string;
        fijo: boolean;
        motivo: string;
      }>(
        "select fecha::text as fecha, fijo, motivo from public.dias_inhabiles where extract(year from fecha) = $1 order by fecha",
        [anio],
      );
      expect(primero.rows.map((r) => r.fecha)).toEqual(oficiales(anio));
      expect(primero.rows.every((r) => r.fijo)).toBe(true);
      expect(primero.rows.at(-1)!.motivo).toBe("Navidad (LFT art. 74)");

      await c.query(cargar);
      const segundo = await c.query(
        "select fecha::text as fecha, fijo, motivo from public.dias_inhabiles where extract(year from fecha) = $1 order by fecha",
        [anio],
      );
      expect(segundo.rows).toEqual(primero.rows);

      // Como lo pinta el SQL Editor: la fecha en texto (pg la daría como Date).
      const r = await c.query<{ fila: Record<string, unknown> }>(
        `select to_json(x) as fila from (${revisar.trim().replace(/;$/, "")}) x`,
      );
      expect(Object.values(r.rows[0].fila).join(" | ")).toBe(
        `${esperado![1]} | ${esperado![2]}`,
      );
    });
  });
});
