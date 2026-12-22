import "server-only";
import { cookies, headers } from "next/headers";
import { COOKIE_AVISO_ENLACE_NUEVO, RUTA_RECUPERAR, VIDA_AVISO_ENLACE_NUEVO } from "./aviso-enlace-nuevo";

/**
 * Cookie del enlace privado de «Mi pedido» (spec §3.8 y §4). Una por pedido:
 * `Path=/pedido/<numero>`, así varias compras en el mismo navegador no se
 * pisan y la cookie solo viaja a ese pedido. Solo se fija en Route Handlers y
 * Server Actions (cookies.md de Next 16).
 */
const COOKIE = "sk_token";
const COOKIE_VIEJO = "sk_token_viejo";

/** El nombre del Host sin puerto ni corchetes: ¿es la propia máquina? */
function esLaPropiaMaquina(host: string | null): boolean {
  if (!host) return false;
  const nombre = host.trim().toLowerCase().replace(/:\d+$/, "").replace(/^\[(.*)\]$/, "$1");
  return (
    nombre === "localhost" ||
    nombre.endsWith(".localhost") ||
    nombre === "::1" ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(nombre)
  );
}

/**
 * `Secure` en producción. B7-quater T2: salvo cuando el build de producción corre en la propia
 * máquina por http (las E2E y el CI nocturno): el WebKit de Linux (libsoup) tira las cookies `Secure`
 * que fija un http://localhost, así que «Mi pedido» salía sin acceso en el iPhone del CI. En la propia
 * máquina nada sale a la red; la tienda de verdad nunca tiene un Host así y sin Host va `Secure`.
 */
async function seguro(): Promise<boolean> {
  if (process.env.NODE_ENV !== "production") return false;
  return !esLaPropiaMaquina((await headers()).get("host"));
}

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
    secure: await seguro(),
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
    secure: await seguro(),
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

/**
 * B7-ter T2 ([14]): «Genera uno nuevo» salió bien. Aviso corto (2 min) y de un solo uso para que
 * /pedido/recuperar diga «Listo…»: antes bastaba `?motivo=nuevo`, que cualquiera podía armar. Lo borra
 * el navegador al mostrarlo (AvisoEnlaceNuevo), por eso no es httpOnly; solo lleva el número.
 */
export async function fijarAvisoEnlaceNuevo(numero: string): Promise<void> {
  (await cookies()).set(COOKIE_AVISO_ENLACE_NUEVO, numero, {
    httpOnly: false,
    secure: await seguro(),
    sameSite: "lax",
    path: RUTA_RECUPERAR,
    maxAge: VIDA_AVISO_ENLACE_NUEVO,
  });
}

/** El número del pedido del aviso, si lo hay y tiene forma de número de pedido. */
export async function leerAvisoEnlaceNuevo(): Promise<string | null> {
  const valor = (await cookies()).get(COOKIE_AVISO_ENLACE_NUEVO)?.value;
  return valor && /^[A-Za-z0-9#-]{1,20}$/.test(valor) ? valor : null;
}
