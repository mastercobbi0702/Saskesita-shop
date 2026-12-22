/**
 * El Mailpit de la pila local (B4-bis T18). Con `PRUEBA_ENCENDIDO=1` y sin clave de Resend,
 * playwright.config.ts pone `CORREO_PRUEBA_MAILPIT` y el servidor de prueba manda ahí los avisos
 * (src/lib/correo/resend.ts); las E2E con la tienda encendida los leen con esto.
 * El puerto sale de `[local_smtp]` (o `[inbucket]`) de `supabase/config.toml`, como en
 * cuenta-acceso.dinero.spec.ts: aquí es 54334, no el 54324 por defecto.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

export function urlMailpit(raiz = process.cwd()): string {
  const toml = readFileSync(join(raiz, "supabase/config.toml"), "utf8");
  const seccion = toml.split(/^\[(?:local_smtp|inbucket)\]\s*$/m)[1]?.split(/^\[/m)[0] ?? "";
  const puerto = seccion.match(/^\s*port\s*=\s*(\d+)/m)?.[1] ?? "54324";
  return `http://127.0.0.1:${puerto}`;
}

export interface CorreoMailpit {
  ID: string;
  Subject: string;
}

/** Los correos que recibió `para` (el más reciente primero). */
export async function correosPara(para: string): Promise<CorreoMailpit[]> {
  const r = await fetch(`${urlMailpit()}/api/v1/search?query=${encodeURIComponent(`to:"${para}"`)}`);
  const { messages } = (await r.json()) as { messages: CorreoMailpit[] };
  return messages ?? [];
}

/** El texto plano de un correo. */
export async function textoDe(id: string): Promise<string> {
  const r = await fetch(`${urlMailpit()}/api/v1/message/${id}`);
  return ((await r.json()) as { Text: string }).Text;
}

/**
 * B4-bis T19: espera el correo más reciente de `para` con el asunto exacto `asunto` y devuelve su
 * texto plano. Falla si no llega en `ms`.
 */
export async function esperarCorreo(para: string, asunto: string, ms = 30_000): Promise<string> {
  const hasta = Date.now() + ms;
  for (;;) {
    const correo = (await correosPara(para)).find((c) => c.Subject === asunto);
    if (correo) return textoDe(correo.ID);
    if (Date.now() > hasta) throw new Error(`No llegó «${asunto}» a ${para} en Mailpit`);
    await new Promise((listo) => setTimeout(listo, 500));
  }
}

/** B4-bis T19: el código de 6 dígitos del correo más reciente de `para` con ese asunto. */
export async function codigoDelCorreo(para: string, asunto: string): Promise<string> {
  const codigo = (await esperarCorreo(para, asunto)).match(/Tu código es: (\d{6})/)?.[1];
  if (!codigo) throw new Error(`«${asunto}» no trae el código`);
  return codigo;
}

/** Borra los correos de `para` (las corridas no se ensucian entre sí). */
export async function borrarCorreosPara(para: string): Promise<void> {
  await fetch(`${urlMailpit()}/api/v1/search?query=${encodeURIComponent(`to:"${para}"`)}`, { method: "DELETE" });
}
