import "server-only";
import { cookies } from "next/headers";

/**
 * Cookie de sesión de Supabase: `sb-<ref>-auth-token`, o partida en `.0`,
 * `.1`… cuando no cabe en una sola. El verificador PKCE
 * (`…-auth-token-code-verifier`) no es una sesión.
 */
const COOKIE_SESION = /^sb-.+-auth-token(\.\d+)?$/;

/** ¿El request trae cookie de sesión? Sin ella no hay usuario que consultar. */
export async function tieneCookieDeSesion(): Promise<boolean> {
  return (await cookies()).getAll().some((c) => COOKIE_SESION.test(c.name));
}
