/**
 * 3k · Invariantes I1–I9 (spec pedido confiable §1.7) con el MISMO SQL que el runbook
 * (supabase/snippets/invariantes_pedido_confiable.sql). Vacío = todo bien.
 * `desde` es el corte de I8 e I9 (lo creado antes puede ser legado).
 * Con `c`, corre en esa conexión (por ejemplo, dentro de enTransaccion).
 * Lo usan Vitest y Playwright (B7 T3): la ruta sale de la carpeta del proyecto, como en
 * limpieza.ts, porque Playwright carga los ayudantes sin `import.meta`.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "pg";
import { DB_URL } from "./limpieza";

export interface Violacion {
  invariante: string;
  clave: string;
  detalle: string;
}

export const SQL_INVARIANTES = readFileSync(
  resolve(process.cwd(), "supabase/snippets/invariantes_pedido_confiable.sql"),
  "utf8",
);

export async function violacionesInvariantes(desde: Date, c?: Client): Promise<Violacion[]> {
  const propia = !c;
  const cx = c ?? new Client({ connectionString: DB_URL });
  if (propia) await cx.connect();
  try {
    await cx.query("select set_config('saskesita.invariantes_desde', $1, $2)", [desde.toISOString(), !propia]);
    return (await cx.query<Violacion>(SQL_INVARIANTES)).rows;
  } finally {
    if (propia) await cx.end();
  }
}

/** C1 a C6 del chat (diseño 15.3; supabase/snippets/invariantes_chat.sql). */
export const SQL_INVARIANTES_CHAT = readFileSync(resolve(process.cwd(), "supabase/snippets/invariantes_chat.sql"), "utf8");

/** C1 a C6 (diseño 15.3) en toda la base. `clave` es siempre el id de la conversación. */
export async function violacionesChat(c?: Client): Promise<Violacion[]> {
  const propia = !c;
  const cx = c ?? new Client({ connectionString: DB_URL });
  if (propia) await cx.connect();
  try {
    return (await cx.query<Violacion>(SQL_INVARIANTES_CHAT)).rows;
  } finally {
    if (propia) await cx.end();
  }
}
