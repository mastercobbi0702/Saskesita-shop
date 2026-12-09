import "server-only";
import { cookies } from "next/headers";

/**
 * Cookie del enlace privado de «Mi pedido» (spec §3.8 y §4). Una por pedido:
 * `Path=/pedido/<numero>`, así varias compras en el mismo navegador no se
 * pisan y la cookie solo viaja a ese pedido. Solo se fija en Route Handlers y
 * Server Actions (cookies.md de Next 16).
 */
const COOKIE = "sk_token";
const COOKIE_VIEJO = "sk_token_viejo";
const RUTA_RECUPERAR = "/pedido/recuperar";

const seguro = () => process.env.NODE_ENV === "production";

export function rutaPedido(numero: string): string {
  return `/pedido/${encodeURIComponent(numero)}`;
}

/** Fija `sk_token` con la vida que le queda al acceso; si ya venció, nada. */
export async function fijarCookieAcceso(
  numero: string,
  token: string,
  expiraEn: string,
): Promise<void> {
  const maxAge = Math.floor((Date.parse(expiraEn) - Date.now()) / 1000);
  if (!(maxAge > 0)) return;
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: seguro(),
    sameSite: "lax",
    path: rutaPedido(numero),
    maxAge,
  });
}

/** Token de este pedido. La ruta de la cookie ya la acota a `/pedido/<numero>`. */
export async function leerTokenPedido(_numero: string): Promise<string | null> {
  const valor = (await cookies()).get(COOKIE)?.value;
  return valor?.startsWith("skp_") ? valor : null;
}

export async function olvidarCookie(numero: string): Promise<void> {
  (await cookies()).set(COOKIE, "", { path: rutaPedido(numero), maxAge: 0 });
}

/** Token vencido o revocado: 15 min, solo para «Envíame un enlace nuevo». */
export async function fijarTokenViejo(token: string): Promise<void> {
  (await cookies()).set(COOKIE_VIEJO, token, {
    httpOnly: true,
    secure: seguro(),
    sameSite: "lax",
    path: RUTA_RECUPERAR,
    maxAge: 900,
  });
}

export async function leerTokenViejo(): Promise<string | null> {
  const valor = (await cookies()).get(COOKIE_VIEJO)?.value;
  return valor?.startsWith("skp_") ? valor : null;
}

export async function olvidarTokenViejo(): Promise<void> {
  (await cookies()).set(COOKIE_VIEJO, "", { path: RUTA_RECUPERAR, maxAge: 0 });
}
