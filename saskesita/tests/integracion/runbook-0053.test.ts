/**
 * P2·T7 · Las previas, la verificación y las lecturas de la reversa del runbook §0053
 * (docs/runbooks/antes-de-encender.md) dan lo esperado en la pila con la 0053 y ven lo que se sale.
 * La huella de la 3 es la del archivo de la 0053 (G27) y la previa c, la de las cuatro funciones de
 * antes (contrato 5.4). Corre el SQL tal como está escrito en el runbook; lo que cambia el esquema va en
 * una transacción que se deshace. Lo de la reversa solo corre con PRUEBA_ENCENDIDO=1, solo:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/runbook-0053.test.ts
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { sembrarConversacion } from "../helpers/chat";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { historialComoProduccion, VERSION_0033 } from "../helpers/historial";
import { consultaPg, enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { DE_ANTES_0053 as DE_ANTES, sin0054, vaciarChat } from "../helpers/reversas";

const RUNBOOK = readFileSync(
  fileURLToPath(new URL("../../../docs/runbooks/antes-de-encender.md", import.meta.url)),
  "utf8",
);
const HAY_DB = credencialesPresentes();
const CON_REVERSA = HAY_DB && process.env.PRUEBA_ENCENDIDO === "1";
const M0053 = leerSql("supabase/migrations/0053_chat.sql");

const PREVIA_A = "**a) Lo que la 0053 necesita.**";
const PREVIA_B = "**b) Todavía no se aplicó.**";
const PREVIA_C = "**c) Las cuatro funciones que la 0053 redefine, como las dejó la cadena.**";
const PREVIA_D = "**d) Nada del chat existe todavía.**";
const PREVIA_E = "**e) La tarea de avisos.**";
const OBJETOS = "**1. Tablas, depósito, políticas y funciones.**";
const PERMISOS = "**2. Permisos de las funciones y de las tablas.**";
const HUELLA = "**3. Huella por función.**";
const APAGADA = "**4. Nada se encendió.**";
const LO_QUE_HAY = "**i) Lo que hay en el chat.**";
const LO_NUEVO = "**i) Las funciones nuevas ya no están.**";
const FUNCIONES = "**ii) Las cuatro funciones, como antes de la 0053.**";
const SE_QUEDO = "**iii) Lo que se quedó porque tenía datos.**";
const MARCAS = [PREVIA_A, PREVIA_B, PREVIA_C, PREVIA_D, PREVIA_E, OBJETOS, PERMISOS, HUELLA, APAGADA, LO_QUE_HAY, LO_NUEVO, FUNCIONES, SE_QUEDO];

/** Las 27 de la huella (contrato 5.2), con la firma de to_regprocedure. */
const LAS_27 = [
  "public._mensajes_inmutables()",
  "public._chat_texto(text)",
  "public._chat_crear_conversacion(uuid,uuid)",
  "public._chat_conversacion_clienta(text,text,uuid,boolean)",
  "public._chat_fotos_vivas(uuid)",
  "public._chat_sin_leer_desde(uuid,text,bigint)",
  "public._chat_registrar_mensaje(uuid,text,uuid,uuid,uuid,text,uuid[],bigint)",
  "public.mensajes_clienta(text,text,uuid,bigint,bigint)",
  "public.enviar_mensaje_clienta(text,text,uuid,text,text,uuid[],bigint)",
  "public.autorizar_foto_clienta(text,text,uuid,text,integer)",
  "public.registrar_foto_clienta(text,text,uuid,text,text)",
  "public.marcar_leida_clienta(text,text,uuid,bigint)",
  "public.foto_clienta(text,text,uuid,uuid)",
  "public.bandeja_mensajes_panel(text,text,integer)",
  "public.conversacion_panel(uuid,bigint,bigint)",
  "public.enviar_mensaje_panel(uuid,uuid,text,uuid[],bigint)",
  "public.abrir_conversacion_panel(uuid,uuid)",
  "public.marcar_leida_panel(uuid,bigint)",
  "public.resolver_conversacion_panel(uuid)",
  "public.autorizar_foto_panel(uuid,text,integer)",
  "public.registrar_foto_panel(uuid,text,text)",
  "public.mensajes_de_pedido_panel(uuid,integer)",
  "public.fotos_mensajes_por_borrar(integer)",
  ...DE_ANTES.map((d) => d.firma),
];

function seccion(encabezado = "## §0053"): string {
  const desde = RUNBOOK.indexOf(encabezado);
  if (desde < 0) throw new Error(`El runbook no tiene la sección ${encabezado}`);
  const fin = RUNBOOK.indexOf("\n## ", desde + 1);
  return RUNBOOK.slice(desde, fin < 0 ? undefined : fin);
}

function consulta(marca: string): string {
  const s = seccion();
  const i = s.indexOf(marca);
  if (i < 0) throw new Error(`El runbook §0053 no tiene «${marca}»`);
  if (s.indexOf(marca, i + 1) >= 0) throw new Error(`§0053 tiene dos veces «${marca}»`);
  const bloque = /```sql\n([\s\S]*?)```/.exec(s.slice(i));
  if (!bloque) throw new Error(`«${marca}» no trae su consulta`);
  return bloque[1];
}

const md5 = (t: string) => createHash("md5").update(t).digest("hex");
const entreDolares = (t: string, desde: number) => {
  const i = t.indexOf("$$", desde) + 2;
  return t.slice(i, t.indexOf("$$", i));
};
/** El cuerpo de una función en el archivo de la 0053. */
function cuerpo0053(firma: string): string {
  const ancla = `create or replace function ${firma.slice(0, firma.indexOf("(") + 1)}`;
  const i = M0053.indexOf(ancla);
  if (i < 0) throw new Error(`La 0053 no crea ${firma}`);
  return entreDolares(M0053, i);
}
/** El cuerpo de una de las cuatro en su versión de antes, por su rango de líneas. */
function cuerpoDeAntes(d: (typeof DE_ANTES)[number]): string {
  const bloque = leerSql(`supabase/migrations/${d.archivo}`).split("\n").slice(d.desde - 1, d.hasta).join("\n");
  return entreDolares(bloque, 0);
}
/** Los renglones `('firma', 'md5'…` de una consulta con `esperadas`. */
function renglones(sql: string): { firma: string; md5: string }[] {
  return [...sql.matchAll(/\('(public\.[^']+)', '([0-9a-f]{32})'/g)].map((m) => ({ firma: m[1], md5: m[2] }));
}

// P6·T3: con la 0054 puesta, reversa-0053.sql se niega; sin0054 la quita antes (se deshace con la transacción).
const reversa = async (c: Client) => {
  await sin0054(c);
  return errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0053.sql")));
};

describe("Runbook §0053 · texto", () => {
  it("tiene sus partes, sus 13 marcas una vez cada una y termina antes de la Etapa B", () => {
    const s = seccion();
    expect(s.startsWith("## §0053 · Chat entre clientas y la tienda\n")).toBe(true);
    for (const t of [
      "### Qué hace",
      "### Previas (solo lectura)",
      "### Aplicar",
      "### Verificación (solo lectura)",
      "### Reversa",
      "**Previas de la reversa (solo lectura).**",
      "**Verificación tras la reversa.**",
      "### Ensayo en local",
      "### Textos nuevos para el abogado",
      "saskesita/supabase/reversa/reversa-0053.sql",
      "**El día de la cuota no es uno solo.**",
    ])
      expect(s, t).toContain(t);
    for (const m of MARCAS) consulta(m);
    expect(RUNBOOK.indexOf("## §0053")).toBeLessThan(RUNBOOK.indexOf("## Etapa B · lo que falta para encender"));
    expect(s.trimEnd().endsWith("---")).toBe(true);
  });

  it("la previa c y la ii de la reversa llevan el md5 sin espacios de la versión de antes (contrato 5.4)", () => {
    const esperado = DE_ANTES.map((d) => ({ firma: d.firma, md5: md5(cuerpoDeAntes(d).replace(/[ \t\n\r]+/g, "")) })).sort(
      (a, b) => a.firma.localeCompare(b.firma),
    );
    expect(esperado.map((e) => e.md5).sort()).toEqual(
      [
        "e2e83a3b5ef061e34780c5274ede49d3",
        "6102b5d2ad183b1e9c734ddd07b33df4",
        "71de5b6d6e43ef6949cae24dd72c83eb",
        "9287fed1c912a7884601615492487cd3",
      ].sort(),
    );
    for (const marca of [PREVIA_C, FUNCIONES]) {
      expect(renglones(consulta(marca)).sort((a, b) => a.firma.localeCompare(b.firma)), marca).toEqual(esperado);
    }
  });

  it("la huella de la 3 tiene 27 renglones con el md5 del cuerpo de cada función en el archivo de la 0053 (G27)", () => {
    const filas = renglones(consulta(HUELLA));
    expect(filas.map((f) => f.firma).sort()).toEqual([...LAS_27].sort());
    for (const f of filas) expect(f.md5, f.firma).toBe(md5(cuerpo0053(f.firma)));
  });

  it("§0051 trae la frase nueva junto a su huella, una sola vez", () => {
    const s = seccion("## §0051");
    const frase =
      "las cinco nuevas y `tareas_hoy`. Vale justo después de la 0051: una migración posterior que redefina alguna de estas funciones lo dice en su sección. Esperado: **ninguna fila**.";
    expect(s.split(frase)).toHaveLength(2);
  });
});

describe.skipIf(!HAY_DB)("Runbook §0053 · en la pila con la 0053", () => {
  it("previas: a sin filas; b dice que ya se aplicó; c ve las cuatro redefinidas; d ve el chat; e sin la tarea en local", async () => {
    expect(await consultaPg(consulta(PREVIA_A))).toEqual([]);
    const [b] = await consultaPg<{ sin_chat: boolean; tienda_encendida: boolean; ultima: string }>(consulta(PREVIA_B));
    expect(b).toMatchObject({ sin_chat: false, tienda_encendida: false });
    expect(b.ultima).toMatch(/^\d{4}$/);
    expect(
      (await consultaPg<{ firma: string; problema: string }>(consulta(PREVIA_C))).sort((x, y) => x.firma.localeCompare(y.firma)),
    ).toEqual(
      DE_ANTES.map((d) => ({ firma: d.firma, problema: "otra definición" })).sort((x, y) => x.firma.localeCompare(y.firma)),
    );
    const d = (await consultaPg<{ existe: string }>(consulta(PREVIA_D))).map((r) => r.existe);
    expect(d).toEqual(
      expect.arrayContaining(["public.conversaciones", "depósito mensajes", "función public.mensajes_clienta(text,text,uuid,bigint,bigint)"]),
    );
    // En la base local no existe la tarea de avisos (el runbook lo dice): ninguna fila.
    expect(await consultaPg(consulta(PREVIA_E))).toEqual([]);
  }, 60_000);

  it("la previa b con el historial como el de producción: 0052 y la 0033 larga", async () => {
    await enTransaccion(async (t) => {
      await historialComoProduccion(t, "0052");
      expect((await t.query(consulta(PREVIA_B))).rows[0]).toMatchObject({ ultima: "0052", ultima_larga: VERSION_0033 });
    });
  }, 60_000);

  it("verificación 1 a 3 sin filas; 4 apagada; la i de la reversa informa", async () => {
    expect(await consultaPg(consulta(OBJETOS))).toEqual([]);
    expect(await consultaPg(consulta(PERMISOS))).toEqual([]);
    expect(await consultaPg(consulta(HUELLA))).toEqual([]);
    expect(await consultaPg(consulta(APAGADA))).toEqual([{ version_esquema: 36, tienda_encendida: false }]);
    const [hay] = await consultaPg<Record<string, string>>(consulta(LO_QUE_HAY));
    expect(Object.keys(hay)).toEqual(["conversaciones", "mensajes", "fotos", "fotos_en_el_deposito", "avisos_pendientes"]);
  }, 60_000);

  it("la 1 ve lo que falta; la 2, un permiso de más; la 3, otra definición u otros atributos", async () => {
    await enTransaccion(async (c) => {
      await c.query("drop policy mensajes_select_personal on storage.objects");
      await c.query("drop index public.idx_mensajes_acceso");
      // Sin depender de la intercalación de la base: se comparan ordenadas en JavaScript.
      expect((await c.query<{ falta: string }>(consulta(OBJETOS))).rows.map((r) => r.falta).sort()).toEqual(
        ["índice public.idx_mensajes_acceso", "política storage.objects.mensajes_select_personal"].sort(),
      );
    });
    await enTransaccion(async (c) => {
      await c.query("update storage.buckets set public = true where id = 'mensajes'");
      expect((await c.query<{ falta: string }>(consulta(OBJETOS))).rows.map((r) => r.falta)).toEqual(["depósito mensajes"]);
    });
    await enTransaccion(async (c) => {
      await c.query("grant execute on function public.mensajes_clienta(text,text,uuid,bigint,bigint) to anon");
      await c.query("grant insert on public.mensajes to authenticated");
      expect((await c.query(consulta(PERMISOS))).rows).toEqual(
        expect.arrayContaining([
          { firma: "public.mensajes", problema: "authenticated escribe" },
          { firma: "public.mensajes_clienta(text,text,uuid,bigint,bigint)", problema: "anon la ejecuta" },
        ]),
      );
      expect((await c.query(consulta(PERMISOS))).rows).toHaveLength(2);
    });
    await enTransaccion(async (c) => {
      await c.query("alter function public.marcar_leida_panel(uuid,bigint) set search_path = public");
      const filas = (await c.query<{ firma: string; problema: string }>(consulta(HUELLA))).rows;
      expect(filas).toHaveLength(1);
      expect(filas[0].firma).toBe("public.marcar_leida_panel(uuid,bigint)");
      expect(filas[0].problema).toMatch(/^otros atributos: /);
    });
    await enTransaccion(async (c) => {
      await c.query(
        `create or replace function public.fotos_mensajes_por_borrar(p_tope integer default 1000) returns jsonb
           language plpgsql stable security definer set search_path = ''
           as $f$ begin return '{}'::jsonb; end $f$`,
      );
      expect((await c.query(consulta(HUELLA))).rows).toEqual([
        { firma: "public.fotos_mensajes_por_borrar(integer)", problema: "otra definición" },
      ]);
    });
  }, 60_000);
});

describe.skipIf(!CON_REVERSA)("Runbook §0053 · tras la reversa (transacción que se deshace)", () => {
  it("vacío: i y ii sin filas, iii dice que no se quedó nada; las previas b, c y d vuelven a lo de antes", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      await vaciarChat(c);
      expect(await reversa(c)).toBeNull();
      expect((await c.query(consulta(LO_NUEVO))).rows).toEqual([]);
      expect((await c.query(consulta(FUNCIONES))).rows).toEqual([]);
      expect((await c.query(consulta(SE_QUEDO))).rows).toEqual([
        {
          quedan_las_tablas: false,
          queda_el_deposito: false,
          fotos_en_el_deposito: "0",
          queda_su_politica: false,
          queda_mensajes_inmutables: false,
        },
      ]);
      expect((await c.query(consulta(PREVIA_B))).rows[0]).toMatchObject({ sin_chat: true });
      expect((await c.query(consulta(PREVIA_C))).rows).toEqual([]);
      expect((await c.query(consulta(PREVIA_D))).rows).toEqual([]);
    });
  }, 120_000);

  it("con datos: la iii dice que se quedaron las tablas, el depósito, su política y _mensajes_inmutables", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      const { rows } = await c.query<{ id: string }>(
        "insert into public.clientes (nombre, email) values ('QA runbook', $1) returning id",
        [`${MARCA}-runbook-0053@saskesita.test`],
      );
      await sembrarConversacion({ clienteId: rows[0].id }, c);
      expect(await reversa(c)).toBeNull();
      expect((await c.query(consulta(LO_NUEVO))).rows).toEqual([]);
      expect((await c.query(consulta(FUNCIONES))).rows).toEqual([]);
      expect((await c.query(consulta(SE_QUEDO))).rows[0]).toMatchObject({
        quedan_las_tablas: true,
        queda_mensajes_inmutables: true,
      });
    });
  }, 120_000);
});

describe("Runbook · la Etapa B con el chat (diseño 16.12 y sección 19)", () => {
  const etapaB = seccion("## Etapa B · lo que falta para encender");
  const plano = etapaB.replace(/\s+/g, " ");

  it("la Etapa B suma el chat antes de encender y el humo con un iPhone real después", () => {
    for (const t of [
      "**El chat (§0053 y §0054), antes de encender:**",
      "`bash chat.sh` terminada: las marcas `0053-verificada`, `0054-verificada` y `chat-publicada`",
      "`avisos-saskesita` activa: la previa e de §0053 la muestra",
      "El Aviso de privacidad publicado con «mensajes con la tienda» (12 meses por mensaje y, si se activan, hasta 90 días en las copias de seguridad)",
      "el aviso simplificado `mensajes` revisado por el abogado",
      "Los textos nuevos de «Mi pedido», de los correos (13.3 del diseño del chat, filas 1 a 9) y de las constancias por mensaje, revisados por el abogado y publicados",
      "Las filas 10 y 11 de 13.3 (la bonificación), con la versión del abogado, en un PR aparte que cambia juntos",
      "`saskesita/src/lib/avisos/plantillas/componer.ts:331-334`",
      "`saskesita/src/lib/avisos/plantillas/dinero.ts:99-102`",
      "`saskesita/src/lib/legales/politica-fase3.ts:76`",
      "esos dos correos siguen con «Ver mi pedido», sin `botonChat`",
      "Dos arreglos aparte, después del PR del chat y antes de encender",
      "la cuota en MB de los comprobantes",
      "borrar desde el panel la cuenta que una clienta pide cancelar",
      "**Humo del chat en producción (con la tienda ya encendida):**",
      "una cuenta de prueba de la dueña y un iPhone real",
      "escribir como invitada, desde el enlace de un pedido de prueba, y con la cuenta",
      "mandar solo una foto del carrete",
      "responder desde el panel",
      "«Cancelar» ofrece «Por mensaje en la tienda web» con ese mensaje, **sin registrar nada**",
    ]) {
      expect(plano, t).toContain(t);
    }
    const chat = etapaB.indexOf("11. **El chat (§0053 y §0054), antes de encender:**");
    const encender = etapaB.indexOf("12. **`bash aplicar-0036.sh encender`.**");
    const humo = etapaB.indexOf("13. **Humo del chat en producción (con la tienda ya encendida):**");
    const privado = etapaB.indexOf("14. **Cuando el repositorio vuelva a ser privado");
    expect(chat).toBeGreaterThan(etapaB.indexOf("10. **`0036_programar_avisos.sql`**"));
    expect(encender).toBeGreaterThan(chat);
    expect(humo).toBeGreaterThan(encender);
    expect(privado).toBeGreaterThan(humo);
  });
});
