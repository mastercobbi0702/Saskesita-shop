/**
 * El historial de migraciones como está en producción (B7 T10, revisión): la
 * 0033 quedó registrada como `20261003004736` (se aplicó con el MCP de
 * Supabase) y es la última de las versiones largas; las de la reorganización
 * van con 4 dígitos. La pila local registra todas con 4 dígitos. Las previas b
 * del runbook antes-de-encender revisan las dos: la última de 4 dígitos y la
 * última larga. Todo va dentro de la transacción de la prueba, que se deshace.
 */
import type { Client } from "pg";

/** La versión con que producción registró la 0033: la última larga. */
export const VERSION_0033 = "20261003004736";

/** Deja el historial como el de producción con `ultima` como la última migración de 4 dígitos. */
export async function historialComoProduccion(c: Client, ultima: string): Promise<void> {
  await c.query(
    "delete from supabase_migrations.schema_migrations where version ~ '^\\d{4}$' and version > $1",
    [ultima],
  );
  await c.query(
    "update supabase_migrations.schema_migrations set version = $1 where version = '0033'",
    [VERSION_0033],
  );
}

/** Una migración registrada fuera de la cadena con versión larga (como las del MCP). */
export async function registrarFueraDeLaCadena(c: Client): Promise<string> {
  const version = "20261220000000";
  await c.query(
    "insert into supabase_migrations.schema_migrations (version, name) values ($1, 'fuera_de_la_cadena')",
    [version],
  );
  return version;
}
