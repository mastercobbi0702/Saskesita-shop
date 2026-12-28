/**
 * Parte 2 (0052) · Las previas y la verificación del runbook §0052
 * (docs/runbooks/antes-de-encender.md) dan lo esperado en la pila con la 0052 y ven
 * lo que se sale: la función que falta, un permiso de más, otra definición u otros
 * atributos. La huella de la 3 es la del archivo de la 0052. Corre el SQL tal como
 * está escrito en el runbook; lo que cambia el esquema va en una transacción que se
 * deshace. El caso de la reversa solo corre con PRUEBA_ENCENDIDO=1, solo:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0052.test.ts
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg, enTransaccion, errorSql } from "../helpers/pedido-confiable";

const RUNBOOK = readFileSync(
  fileURLToPath(new URL("../../../docs/runbooks/antes-de-encender.md", import.meta.url)),
  "utf8",
);
const HAY_DB = credencialesPresentes();
const CON_REVERSA = HAY_DB && process.env.PRUEBA_ENCENDIDO === "1";
const A0052 = "supabase/migrations/0052_corregir_envio.sql";
const FIRMA = "public.corregir_envio_pedido(uuid,jsonb,text)";

const PREVIA_A = "**a) Lo que la 0052 necesita.**";
const PREVIA_B = "**b) Todavía no se aplicó.**";
const PREVIA_C = "**c) El comentario de la dirección, como lo dejó la 0001.**";
const OBJETOS = "**1. La función nueva y el comentario.**";
const PERMISOS = "**2. Permisos de la función.**";
const HUELLA = "**3. Huella por función.**";
const APAGADA = "**4. Nada se encendió.**";
const TRAS_REVERSA = "**i) Lo nuevo ya no está.**";

function seccion(): string {
  const desde = RUNBOOK.indexOf("## §0052");
  if (desde < 0) throw new Error("El runbook no tiene la sección §0052");
  const fin = RUNBOOK.indexOf("\n## ", desde + 1);
  return RUNBOOK.slice(desde, fin < 0 ? undefined : fin);
}

function consulta(marca: string): string {
  const s = seccion();
  const i = s.indexOf(marca);
  if (i < 0) throw new Error(`El runbook §0052 no tiene «${marca}»`);
  if (s.indexOf(marca, i + 1) >= 0) throw new Error(`§0052 tiene dos veces «${marca}»`);
  const bloque = /```sql\n([\s\S]*?)```/.exec(s.slice(i));
  if (!bloque) throw new Error(`«${marca}» no trae su consulta`);
  return bloque[1];
}

function cuerpo(): string {
  const sql = leerSql(A0052);
  const desde = sql.indexOf("$$", sql.indexOf("function public.corregir_envio_pedido(")) + 2;
  return sql.slice(desde, sql.indexOf("$$", desde));
}
const md5 = (t: string) => createHash("md5").update(t).digest("hex");

describe("Runbook §0052 · texto", () => {
  it("tiene qué hace, previas, aplicar, verificación, reversa, ensayo en local y los textos para el abogado", () => {
    const s = seccion();
    for (const t of [
      "### Qué hace",
      "### Previas (solo lectura)",
      "### Aplicar",
      "### Verificación (solo lectura)",
      "### Reversa",
      "### Ensayo en local",
      "### Textos nuevos para el abogado",
      "saskesita/supabase/reversa/reversa-0052.sql",
    ])
      expect(s, t).toContain(t);
    for (const m of [PREVIA_A, PREVIA_B, PREVIA_C, OBJETOS, PERMISOS, HUELLA, APAGADA, TRAS_REVERSA]) consulta(m);
  });

  it("la huella de la 3 es la del cuerpo de la función en el archivo de la 0052, con sus atributos", () => {
    expect(consulta(HUELLA)).toContain(
      `('${FIRMA}', '${md5(cuerpo())}', 'definer volatile search_path="" lenguaje=plpgsql strict=false devuelve=jsonb argumentos=p_pedido_id uuid, p_datos jsonb, p_motivo text')`,
    );
  });
});

describe.skipIf(!HAY_DB)("Runbook §0052 · en la pila con la 0052", () => {
  it("previas: a sin filas; b y c dicen que ya se aplicó; verificación 1 a 3 sin filas; 4 apagada", async () => {
    expect(await consultaPg(consulta(PREVIA_A))).toEqual([]);
    const [b] = await consultaPg<{ sin_corregir_envio: boolean; tienda_encendida: boolean; ultima: string }>(
      consulta(PREVIA_B),
    );
    expect(b).toMatchObject({ sin_corregir_envio: false, tienda_encendida: false });
    expect(b.ultima).toMatch(/^\d{4}$/);
    expect(await consultaPg(consulta(PREVIA_C))).toEqual([{ comentario_de_antes: false }]);
    expect(await consultaPg(consulta(OBJETOS))).toEqual([]);
    expect(await consultaPg(consulta(PERMISOS))).toEqual([]);
    expect(await consultaPg(consulta(HUELLA))).toEqual([]);
    expect(await consultaPg(consulta(APAGADA))).toEqual([{ version_esquema: 36, tienda_encendida: false }]);
  }, 60_000);

  it("la c da true si la columna no tiene comentario (así está en producción) y false con otro", async () => {
    await enTransaccion(async (c) => {
      await c.query("comment on column public.pedidos.direccion_envio is null");
      expect((await c.query(consulta(PREVIA_C))).rows).toEqual([{ comentario_de_antes: true }]);
      await c.query("comment on column public.pedidos.direccion_envio is 'Otro comentario.'");
      expect((await c.query(consulta(PREVIA_C))).rows).toEqual([{ comentario_de_antes: false }]);
    });
  }, 60_000);

  it("la 2 ve un permiso de más; la 3, otra definición u otros atributos; la 1, la función que falta", async () => {
    await enTransaccion(async (c) => {
      await c.query("grant execute on function public.corregir_envio_pedido(uuid, jsonb, text) to anon");
      expect((await c.query(consulta(PERMISOS))).rows).toEqual([{ firma: FIRMA, problema: "anon la ejecuta" }]);
    });
    await enTransaccion(async (c) => {
      await c.query("alter function public.corregir_envio_pedido(uuid, jsonb, text) set search_path = public");
      const [fila] = (await c.query<{ firma: string; problema: string }>(consulta(HUELLA))).rows;
      expect(fila.problema).toMatch(/^otros atributos: /);
    });
    await enTransaccion(async (c) => {
      await c.query(
        `create or replace function public.corregir_envio_pedido(p_pedido_id uuid, p_datos jsonb, p_motivo text)
           returns jsonb language plpgsql security definer set search_path = ''
           as $f$ begin return '{}'::jsonb; end $f$`,
      );
      expect((await c.query(consulta(HUELLA))).rows).toEqual([{ firma: FIRMA, problema: "otra definición" }]);
    });
    await enTransaccion(async (c) => {
      await c.query("drop function public.corregir_envio_pedido(uuid, jsonb, text)");
      expect((await c.query<{ falta: string }>(consulta(OBJETOS))).rows.map((r) => r.falta)).toContain(
        `función ${FIRMA}`,
      );
    });
  }, 60_000);
});

describe.skipIf(!CON_REVERSA)("Runbook §0052 · tras la reversa (transacción que se deshace)", () => {
  it("la i da true | true y las previas b y c vuelven a lo de antes", async () => {
    await enTransaccion(async (c) => {
      const error = await errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0052.sql")));
      expect(error).toBeNull();
      expect((await c.query(consulta(TRAS_REVERSA))).rows).toEqual([
        { sin_corregir_envio: true, comentario_de_antes: true },
      ]);
      expect((await c.query(consulta(PREVIA_B))).rows[0]).toMatchObject({ sin_corregir_envio: true });
      expect((await c.query(consulta(PREVIA_C))).rows).toEqual([{ comentario_de_antes: true }]);
    });
  }, 60_000);
});
