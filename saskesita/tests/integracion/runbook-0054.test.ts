/**
 * Parte 6 (0054) · Las previas y la verificación del runbook §0054 (docs/runbooks/antes-de-encender.md) dan
 * lo esperado en la pila con la 0054 y ven lo que se sale: lo que falta, un permiso de más o de menos, otra
 * definición u otros atributos. La huella de la 3 es la del archivo de la 0054 (G27). Corre el SQL tal como está
 * escrito en el runbook; lo que cambia el esquema va en una transacción que se deshace. El caso de la reversa
 * solo corre con PRUEBA_ENCENDIDO=1, solo:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0054.test.ts
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { leerSql } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg, enTransaccion } from "../helpers/pedido-confiable";
import { sin0054 } from "../helpers/reversas";

const RUNBOOK = readFileSync(
  fileURLToPath(new URL("../../../docs/runbooks/antes-de-encender.md", import.meta.url)),
  "utf8",
);
const HAY_DB = credencialesPresentes();
const CON_REVERSA = HAY_DB && process.env.PRUEBA_ENCENDIDO === "1";
const A0054 = "supabase/migrations/0054_constancia_chat.sql";

const PREVIA_A = "**a) Lo que la 0054 necesita.**";
const PREVIA_B = "**b) Todavía no se aplicó.**";
const PREVIA_C = "**c) Las cinco, como las dejó la cadena.**";
const PREVIA_D = "**d) El CHECK de `devoluciones.origen_aviso`, como lo dejó la 0036.**";
const OBJETOS = "**1. Lo nuevo.**";
const PERMISOS = "**2. Permisos.**";
const HUELLA = "**3. Huella por función.**";
const APAGADA = "**4. Nada se encendió.**";
const POR_CHAT = "**i) Lo que quedó «por chat».**";
const TRAS_NUEVO = "**i) Lo nuevo ya no está.**";
const TRAS_CINCO = "**ii) Las cinco funciones, como antes de la 0054.**";
const TRAS_DEVOLUCIONES = "**iii) `devoluciones`.**";
const PREVIAS_REVERSA = "**Previas de la reversa (solo lectura).**";
const VERIFICACION_REVERSA = "**Verificación tras la reversa.**";

const CHECK_3 = "CHECK ((origen_aviso = ANY (ARRAY['mi_pedido'::text, 'correo'::text, 'whatsapp'::text])))";
const CHECK_4 =
  "CHECK ((origen_aviso = ANY (ARRAY['mi_pedido'::text, 'correo'::text, 'whatsapp'::text, 'chat'::text])))";

const CINCO = [
  "public.cancelar_pedido_panel(uuid,text,text,jsonb,text)",
  "public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])",
  "public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)",
  "public.enviar_existencia_mixto(uuid,text,timestamptz,text)",
  "public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)",
];
const NUEVAS = [
  "public._constancia_chat(uuid,text)",
  "public._mensajes_constancia(uuid)",
  "public.mensajes_para_constancia_panel(uuid,integer)",
];

function seccion(): string {
  const desde = RUNBOOK.indexOf("## §0054");
  if (desde < 0) throw new Error("El runbook no tiene la sección §0054");
  const fin = RUNBOOK.indexOf("\n## ", desde + 1);
  return RUNBOOK.slice(desde, fin < 0 ? undefined : fin);
}

function consulta(marca: string): string {
  const s = seccion();
  const i = s.indexOf(marca);
  if (i < 0) throw new Error(`El runbook §0054 no tiene «${marca}»`);
  if (s.indexOf(marca, i + 1) >= 0) throw new Error(`§0054 tiene dos veces «${marca}»`);
  const bloque = /```sql\n([\s\S]*?)```/.exec(s.slice(i));
  if (!bloque) throw new Error(`«${marca}» no trae su consulta`);
  return bloque[1];
}

/** El cuerpo entre $$ de `create or replace function public.<nombre>(` en el archivo de la 0054. */
function cuerpo(nombre: string): string {
  const sql = leerSql(A0054);
  const cabecera = `create or replace function public.${nombre}(`;
  const i = sql.indexOf(cabecera);
  if (i < 0 || sql.indexOf(cabecera, i + 1) >= 0) throw new Error(`La 0054 no define una sola vez ${nombre}`);
  const desde = sql.indexOf("$$", i) + 2;
  return sql.slice(desde, sql.indexOf("$$", desde));
}
const md5 = (t: string) => createHash("md5").update(t).digest("hex");
const nombreDe = (firma: string) => firma.slice("public.".length, firma.indexOf("("));

describe("Runbook §0054 · texto", () => {
  it("tiene qué hace, previas, aplicar, verificación, reversa, ensayo en local y los textos para el abogado", () => {
    const s = seccion();
    expect(s.startsWith("## §0054 · El mensaje como constancia\n")).toBe(true);
    for (const t of [
      "### Qué hace",
      "### Previas (solo lectura)",
      "### Aplicar",
      "### Verificación (solo lectura)",
      "### Reversa",
      "### Ensayo en local",
      "### Textos nuevos para el abogado",
      "saskesita/supabase/migrations/0054_constancia_chat.sql",
      "saskesita/supabase/reversa/reversa-0054.sql",
      "aplicar-0048.sh verificar",
      "aplicar-0049.sh verificar",
      "Si nos escribes un mensaje en la tienda web, tu aviso cuenta desde la fecha y hora en que lo mandaste.",
      "No nos mandes tu CLABE en los mensajes de la tienda web.",
      "Si un mensaje tuyo sirvió para registrar algo de tu pedido",
    ])
      expect(s, t).toContain(t);
    for (const m of [
      PREVIA_A, PREVIA_B, PREVIA_C, PREVIA_D, OBJETOS, PERMISOS, HUELLA, APAGADA,
      POR_CHAT, TRAS_NUEVO, TRAS_CINCO, TRAS_DEVOLUCIONES,
    ])
      consulta(m);
  });

  it("en la reversa, cada línea de las previas y de la verificación va antes de sus consultas", () => {
    const s = seccion();
    const reversa = s.indexOf("### Reversa");
    const previas = s.indexOf(PREVIAS_REVERSA);
    const verificacion = s.indexOf(VERIFICACION_REVERSA);
    expect(reversa).toBeGreaterThan(0);
    expect(previas).toBeGreaterThan(reversa);
    expect(s.indexOf(POR_CHAT)).toBeGreaterThan(previas);
    expect(verificacion).toBeGreaterThan(s.indexOf(POR_CHAT));
    for (const m of [TRAS_NUEVO, TRAS_CINCO, TRAS_DEVOLUCIONES]) expect(s.indexOf(m), m).toBeGreaterThan(verificacion);
  });

  it("la huella de la 3 tiene 8 renglones con el md5 de cada cuerpo del archivo de la 0054", () => {
    const h = consulta(HUELLA);
    for (const firma of [...NUEVAS, ...CINCO]) expect(h, firma).toContain(`('${firma}', '${md5(cuerpo(nombreDe(firma)))}', '`);
    expect(h.match(/\('public\.[a-z_]+\(/g)).toHaveLength(8);
  });

  it("la previa c y la verificación ii de la reversa traen los md5 de antes de la 0054 (contrato 5.6)", () => {
    const c = consulta(PREVIA_C);
    for (const m of [
      "9583d221807ba0f288e5b0b86502cf9b",
      "c61dc7454c45d07871a436106f957beb",
      "4512a74a47fad3eff620fde636c18720",
      "8d28623b8d0c7415e5ebc2a2e7b2c8d9",
      "47d823b12337848454409a6b8a327455",
    ])
      expect(c).toContain(m);
    const ii = consulta(TRAS_CINCO);
    for (const m of [
      "baf429901d27ce3b5f27eac218d706f9",
      "cbefb689d9f067ba25fc30765ca144c5",
      "2948e30383f62915bf4b82fbd408b658",
      "cb0a42208a0d8b71820e4a419511c673",
      "12e485939137b8c44c2493e70060897b",
    ])
      expect(ii).toContain(m);
  });
});

describe.skipIf(!HAY_DB)("Runbook §0054 · en la pila con la 0054", () => {
  it("previas: a sin filas; b, c y d dicen que ya se aplicó; verificación 1 a 3 sin filas; 4 apagada", async () => {
    expect(await consultaPg(consulta(PREVIA_A))).toEqual([]);
    const [b] = await consultaPg<{ sin_0054: boolean; tienda_encendida: boolean; ultima: string }>(
      consulta(PREVIA_B),
    );
    expect(b).toMatchObject({ sin_0054: false, tienda_encendida: false });
    // Antes del `db reset` de T10 la 0054 se aplicó con psql y no está en schema_migrations (como runbook-0052.test.ts).
    expect(b.ultima).toMatch(/^\d{4}$/);
    const c = await consultaPg<{ firma: string; problema: string }>(consulta(PREVIA_C));
    expect(c).toEqual(CINCO.map((firma) => ({ firma, problema: "otra definición" })));
    expect(await consultaPg(consulta(PREVIA_D))).toEqual([{ check_origen: CHECK_4, con_mensaje_id: true }]);
    expect(await consultaPg(consulta(OBJETOS))).toEqual([]);
    expect(await consultaPg(consulta(PERMISOS))).toEqual([]);
    expect(await consultaPg(consulta(HUELLA))).toEqual([]);
    expect(await consultaPg(consulta(APAGADA))).toEqual([{ version_esquema: 36, tienda_encendida: false }]);
  }, 60_000);

  it("las de la reversa, con la 0054 puesta: la i de las previas cuenta; la i y la ii de después ven lo nuevo", async () => {
    const [i] = await consultaPg<Record<string, string>>(consulta(POR_CHAT));
    expect(Object.keys(i)).toEqual([
      "devoluciones_por_chat",
      "compensaciones_por_chat",
      "bitacora_por_chat",
      "cancelar_por_clienta",
    ]);
    const nuevo = await consultaPg<{ queda: string }>(consulta(TRAS_NUEVO));
    expect(nuevo.map((r) => r.queda)).toEqual(NUEVAS.map((f) => `función ${f}`));
    const cinco = await consultaPg<{ firma: string; problema: string }>(consulta(TRAS_CINCO));
    expect(cinco).toEqual(CINCO.map((firma) => ({ firma, problema: "otra definición" })));
    const [iii] = await consultaPg<{ con_mensaje_id: boolean; check_origen: string }>(consulta(TRAS_DEVOLUCIONES));
    expect(iii).toMatchObject({ con_mensaje_id: true, check_origen: CHECK_4 });
  }, 60_000);

  it("la 2 ve un permiso de más y uno de menos; la 3, otros atributos y otra definición", async () => {
    await enTransaccion(async (c) => {
      await c.query("grant execute on function public._constancia_chat(uuid, text) to authenticated");
      await c.query("revoke execute on function public.cancelar_pedido_panel(uuid, text, text, jsonb, text) from service_role");
      expect((await c.query(consulta(PERMISOS))).rows).toEqual([
        { firma: "public._constancia_chat(uuid,text)", problema: "authenticated la ejecuta" },
        { firma: "public.cancelar_pedido_panel(uuid,text,text,jsonb,text)", problema: "service_role ya no la ejecuta" },
      ]);
    });
    await enTransaccion(async (c) => {
      await c.query("grant execute on function public.mensajes_para_constancia_panel(uuid, integer) to anon");
      expect((await c.query(consulta(PERMISOS))).rows).toEqual([
        { firma: "public.mensajes_para_constancia_panel(uuid,integer)", problema: "anon la ejecuta" },
      ]);
    });
    await enTransaccion(async (c) => {
      await c.query("alter function public._mensajes_constancia(uuid) set search_path = public");
      const filas = (await c.query<{ firma: string; problema: string }>(consulta(HUELLA))).rows;
      expect(filas).toHaveLength(1);
      expect(filas[0].firma).toBe("public._mensajes_constancia(uuid)");
      expect(filas[0].problema).toMatch(/^otros atributos: /);
    });
    await enTransaccion(async (c) => {
      await c.query(
        `create or replace function public.enviar_existencia_mixto(p_pedido_id uuid, p_origen text, p_avisado_en timestamptz, p_nota text)
           returns jsonb language plpgsql security definer set search_path = ''
           as $f$ begin return '{}'::jsonb; end $f$`,
      );
      expect((await c.query(consulta(HUELLA))).rows).toEqual([
        { firma: "public.enviar_existencia_mixto(uuid,text,timestamptz,text)", problema: "otra definición" },
      ]);
    });
  }, 60_000);

  it("la 1 ve la función que falta, cada CHECK y el comentario", async () => {
    await enTransaccion(async (c) => {
      await c.query("drop function public.mensajes_para_constancia_panel(uuid, integer)");
      await c.query("alter table public.devoluciones drop constraint devoluciones_mensaje_chat_check");
      await c.query("comment on column public.devoluciones.mensaje_id is null");
      expect((await c.query<{ falta: string }>(consulta(OBJETOS))).rows.map((r) => r.falta)).toEqual([
        "CHECK devoluciones_mensaje_chat_check",
        "comentario de devoluciones.mensaje_id",
        "función public.mensajes_para_constancia_panel(uuid,integer)",
      ]);
    });
    await enTransaccion(async (c) => {
      // Las devoluciones «chat» que dejaron T2 y T3 en la base local no caben en el CHECK de tres valores.
      await c.query("set local session_replication_role = replica");
      await c.query("update public.devoluciones set origen_aviso = 'whatsapp', mensaje_id = null where origen_aviso = 'chat'");
      await c.query("set local session_replication_role = origin");
      await c.query(
        `alter table public.devoluciones drop constraint devoluciones_origen_aviso_check,
           add constraint devoluciones_origen_aviso_check check (origen_aviso in ('mi_pedido', 'correo', 'whatsapp'))`,
      );
      expect((await c.query<{ falta: string }>(consulta(OBJETOS))).rows.map((r) => r.falta)).toEqual([
        "CHECK devoluciones_origen_aviso_check con chat",
      ]);
    });
  }, 60_000);
});

describe.skipIf(!CON_REVERSA)("Runbook §0054 · tras la reversa (transacción que se deshace)", () => {
  it("la i y la ii sin filas, la iii con el CHECK de tres valores, y las previas b, c y d vuelven a lo de antes", async () => {
    await enTransaccion(async (c) => {
      await sin0054(c);
      expect((await c.query(consulta(TRAS_NUEVO))).rows).toEqual([]);
      expect((await c.query(consulta(TRAS_CINCO))).rows).toEqual([]);
      expect((await c.query(consulta(TRAS_DEVOLUCIONES))).rows).toEqual([
        { con_mensaje_id: false, check_origen: CHECK_3, por_chat: "0" },
      ]);
      expect((await c.query(consulta(PREVIA_B))).rows[0]).toMatchObject({ sin_0054: true });
      expect((await c.query(consulta(PREVIA_C))).rows).toEqual([]);
      expect((await c.query(consulta(PREVIA_D))).rows).toEqual([{ check_origen: CHECK_3, con_mensaje_id: false }]);
    });
  }, 60_000);
});
