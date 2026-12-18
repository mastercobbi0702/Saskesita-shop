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

/** Borra los correos de `para` (las corridas no se ensucian entre sí). */
export async function borrarCorreosPara(para: string): Promise<void> {
  await fetch(`${urlMailpit()}/api/v1/search?query=${encodeURIComponent(`to:"${para}"`)}`, { method: "DELETE" });
}
