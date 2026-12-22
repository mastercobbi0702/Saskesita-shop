/**
 * B6 T7 · Compuerta del Aviso de privacidad (0050 §2; D9 y D10, D/H07 y E/P-14).
 *
 * `pendientes_aviso_privacidad(p_respaldo_con_datos)` dice qué le falta al aviso
 * publicado (`configuracion.legal_aviso_privacidad = {contenido}`) para encender:
 * - que exista (sin él la tienda muestra el aviso viejo, fijo en el código);
 * - que no tenga corchetes del borrador ([NOMBRE COMERCIAL], [SOLO SI…]);
 * - que diga «Vigente desde el {fecha}» con la fecha que citan los Términos
 *   vigentes en la cláusula 15.1 («Aviso de privacidad, versión del {fecha}»);
 * - que no prometa copias de seguridad mientras el respaldo con datos no exista
 *   (#83); con `p_respaldo_con_datos => true` sí puede.
 * Devuelve la lista de faltas con el prefijo `aviso_privacidad: ` (lo pinta
 * /panel/legales y lo junta 0036_activar.sql), o `{}` si está listo.
 *
 * B7 T0 (6): la fecha se compara sobre el texto sin el mini-formato del panel
 * (negritas `**`, subtítulos `## ` y viñetas `- `), y las faltas que ve la dueña
 * dicen en palabras qué falta y qué hacer, sin referencias internas (#83, rutas).
 *
 * Cada caso corre dentro de una transacción que se deshace: pone el aviso y
 * publica unos Términos 999.x un segundo en el futuro, para que sean los vigentes.
 */
import { describe, expect, it } from "vitest";
import type { Client } from "pg";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";

const HAY_DB = credencialesPresentes();

const CITA = "Tratamos tus datos conforme a nuestro Aviso de privacidad, versión del 15 de enero de 2027.";
const SIN_FECHA =
  "aviso_privacidad: los Términos vigentes no dicen la fecha del Aviso de privacidad (cláusula 15.1): antes de encender hay que publicar los Términos con esa fecha";
const AVISO_BIEN = "Aviso de prueba. Vigente desde el 15 de enero de 2027 · Versión 1";

/** Pone (o borra, con null) el aviso y publica unos Términos vigentes con `terminos`. */
async function preparar(c: Client, aviso: string | null, terminos: string = CITA): Promise<void> {
  await ponerAviso(c, aviso);
  await c.query(
    `insert into public.terminos_versiones (version, texto, sha256, incluye_pena_l2, publicado_en)
     values ('999.1', $1, encode(extensions.digest($1, 'sha256'), 'hex'), true, now() + interval '1 second')`,
    [terminos],
  );
}

/** Solo cambia el aviso (los Términos de `preparar` siguen vigentes). */
async function ponerAviso(c: Client, aviso: string | null): Promise<void> {
  if (aviso === null) {
    await c.query("delete from public.configuracion where clave = 'legal_aviso_privacidad'");
  } else {
    await c.query(
      `insert into public.configuracion (clave, valor) values ('legal_aviso_privacidad', jsonb_build_object('contenido', $1::text))
       on conflict (clave) do update set valor = excluded.valor`,
      [aviso],
    );
  }
}

async function pendientes(c: Client, respaldoConDatos?: boolean): Promise<string[]> {
  const r =
    respaldoConDatos === undefined
      ? await c.query<{ p: string[] }>("select public.pendientes_aviso_privacidad() as p")
      : await c.query<{ p: string[] }>("select public.pendientes_aviso_privacidad($1) as p", [respaldoConDatos]);
  return r.rows[0].p;
}

describe.skipIf(!HAY_DB)("pendientes_aviso_privacidad (0050, B6 T7)", () => {
  it("sin la clave (o vacía) pide publicarlo, y nada más", async () => {
    const FALTA = [
      "aviso_privacidad: falta publicar el aviso nuevo: pégalo en Textos legales → Aviso de Privacidad y guárdalo (mientras, la tienda muestra el aviso viejo)",
    ];
    await enTransaccion(async (c) => {
      await preparar(c, null);
      expect(await pendientes(c)).toEqual(FALTA);
      await ponerAviso(c, "  \n ");
      expect(await pendientes(c)).toEqual(FALTA);
    });
  });

  it("con [NOMBRE COMERCIAL] da una sola falta de corchetes", async () => {
    await enTransaccion(async (c) => {
      await preparar(c, `${AVISO_BIEN}\n\n**1. Quién es responsable de tus datos**\n[NOMBRE COMERCIAL], con domicilio en…`);
      expect(await pendientes(c)).toEqual([
        "aviso_privacidad: tiene texto entre corchetes del borrador: [NOMBRE COMERCIAL]. Cámbialo por el texto final o bórralo y guárdalo",
      ]);
    });
  });

  it("las notas del borrador en minúscula también cuentan; los enlaces no", async () => {
    await enTransaccion(async (c) => {
      await preparar(c, `${AVISO_BIEN}\n[se quita si no se activa]`);
      expect(await pendientes(c)).toEqual([
        "aviso_privacidad: tiene texto entre corchetes del borrador: [se quita si no se activa]. Cámbialo por el texto final o bórralo y guárdalo",
      ]);
      await ponerAviso(c, `${AVISO_BIEN}\nLee los [Términos](/legal/terminos) y la cláusula [1].`);
      expect(await pendientes(c)).toEqual([]);
    });
  });

  it("si los Términos vigentes no citan la fecha del aviso, lo dice", async () => {
    await enTransaccion(async (c) => {
      await preparar(c, AVISO_BIEN, "Términos sin la cláusula 15.1.");
      expect(await pendientes(c)).toEqual([SIN_FECHA]);
    });
  });

  it("con otra fecha pide la que citan los Términos", async () => {
    await enTransaccion(async (c) => {
      await preparar(c, "Aviso. Vigente desde el 16 de enero de 2027 · Versión 1");
      expect(await pendientes(c)).toEqual([
        "aviso_privacidad: debe decir «Vigente desde el 15 de enero de 2027», la fecha que citan los Términos: corrige la fecha del aviso y guárdalo",
      ]);
    });
  });

  it("solo cuentan los Términos vigentes (la versión más reciente)", async () => {
    await enTransaccion(async (c) => {
      await preparar(c, AVISO_BIEN); // 999.1 cita la fecha
      await c.query(
        `insert into public.terminos_versiones (version, texto, sha256, incluye_pena_l2, publicado_en)
         values ('999.2', 'Sin la cita.', encode(extensions.digest('Sin la cita.', 'sha256'), 'hex'), true,
                 now() + interval '2 seconds')`,
      );
      expect(await pendientes(c)).toEqual([SIN_FECHA]);
    });
  });

  it("mayúsculas y saltos de línea no cambian la fecha", async () => {
    await enTransaccion(async (c) => {
      await preparar(c, "VIGENTE DESDE EL 15 de Enero\nde 2027", "Nuestro Aviso de privacidad, versión del\n15 de enero de 2027.");
      expect(await pendientes(c)).toEqual([]);
    });
  });

  it("promete copias de seguridad: falta, salvo con p_respaldo_con_datos => true", async () => {
    const COPIAS =
      "aviso_privacidad: menciona copias de seguridad (o respaldos) y la tienda todavía no guarda copias de los datos: quita esa línea del aviso y guárdalo";
    await enTransaccion(async (c) => {
      await preparar(c, `${AVISO_BIEN}\n- **Copias de seguridad:** cifradas; se borran solas a los 90 días.`);
      expect(await pendientes(c)).toEqual([COPIAS]);
      expect(await pendientes(c, false)).toEqual([COPIAS]);
      expect(await pendientes(c, true)).toEqual([]);
      // El aviso viejo lo decía así («Contraseñas, Cifrado, Acceso restringido, Antivirus, Backups»).
      await ponerAviso(c, `${AVISO_BIEN}\nAntivirus, Backups`);
      expect(await pendientes(c)).toEqual([COPIAS]);
    });
  });

  it("«un documento que lo respalde» no cuenta como respaldo", async () => {
    await enTransaccion(async (c) => {
      await preparar(c, `${AVISO_BIEN}\nSi pides una corrección, el dato correcto y un documento que lo respalde.`);
      expect(await pendientes(c)).toEqual([]);
    });
  });

  // B7 T0 (6): el editor del panel guarda el mini-formato (src/lib/legales/formato.ts) tal cual.
  it.each([
    ["en negritas", "Aviso. Vigente desde el **15 de enero de 2027** · Versión 1"],
    ["toda la frase en negritas", "**Vigente desde el 15 de enero de 2027**"],
    ["partida por las negritas", "Vigente **desde el 15** de enero de 2027"],
    ["como subtítulo", "## Vigente desde el 15 de enero de 2027"],
    ["como viñeta", "Aviso.\n\n- Vigente desde el 15 de enero de 2027"],
    ["con CRLF y una viñeta", "Aviso.\r\n- Vigente desde el\r\n15 de enero de 2027"],
  ])("la fecha con el formato del panel (%s) cuenta igual", async (_caso, aviso) => {
    await enTransaccion(async (c) => {
      await preparar(c, aviso);
      expect(await pendientes(c)).toEqual([]);
    });
  });

  it("los Términos con negritas en la cita también cuentan", async () => {
    await enTransaccion(async (c) => {
      await preparar(c, AVISO_BIEN, "Conforme a nuestro **Aviso de privacidad, versión del 15 de enero de 2027**.");
      expect(await pendientes(c)).toEqual([]);
    });
  });

  it("quitar el formato no inventa la fecha: «Vigente desde el» sin fecha sigue faltando", async () => {
    await enTransaccion(async (c) => {
      await preparar(c, "**Vigente desde el** pronto");
      expect(await pendientes(c)).toEqual([
        "aviso_privacidad: debe decir «Vigente desde el 15 de enero de 2027», la fecha que citan los Términos: corrige la fecha del aviso y guárdalo",
      ]);
    });
  });

  it("ninguna falta lleva referencias internas (#83, rutas del panel, nombres de claves) y cada una dice qué hacer", async () => {
    await enTransaccion(async (c) => {
      const faltas: string[] = [];
      await preparar(c, null);
      faltas.push(...(await pendientes(c)));
      await ponerAviso(c, "[NOMBRE COMERCIAL]. Vigente desde el 16 de enero de 2027. Backups.");
      faltas.push(...(await pendientes(c)));
      await c.query(
        `insert into public.terminos_versiones (version, texto, sha256, incluye_pena_l2, publicado_en)
         values ('999.3', 'Sin la cita.', encode(extensions.digest('Sin la cita.', 'sha256'), 'hex'), true,
                 now() + interval '3 seconds')`,
      );
      faltas.push(...(await pendientes(c)));
      // Las 5 faltas distintas: sin publicar, corchetes, otra fecha, copias y Términos sin la fecha.
      expect(new Set(faltas.map((f) => f.slice(0, 40))).size).toBe(5);
      for (const f of faltas) {
        const visible = f.slice("aviso_privacidad: ".length);
        expect(visible, f).not.toMatch(/#\d|\/panel|legal_aviso|respaldo con datos|_/);
        expect(visible, f).toMatch(/guárdalo|publicar/);
      }
    });
  });

  it("todo correcto: lista vacía", async () => {
    await enTransaccion(async (c) => {
      await preparar(c, AVISO_BIEN);
      expect(await pendientes(c)).toEqual([]);
    });
  });

  it("el anónimo no la llama; la sesión del panel (authenticated) sí", async () => {
    await enTransaccion(async (c) => {
      await preparar(c, AVISO_BIEN);
      await c.query("set local role anon");
      expect(await errorSql(c, "select public.pendientes_aviso_privacidad()")).toMatch(/permission denied/);
      await c.query("reset role");
      await c.query("set local role authenticated");
      expect(await errorSql(c, "select public.pendientes_aviso_privacidad()")).toBeNull();
    });
  });
});
