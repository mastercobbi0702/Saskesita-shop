import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { decidirRedireccion } from "@/lib/auth/guardia";

/**
 * Refresca la sesión de Supabase en cada request y protege el panel y Mi cuenta.
 *
 * Sigue el patrón oficial de `@supabase/ssr` para el App Router de Next.js:
 * se crea un `createServerClient` con `getAll`/`setAll` operando sobre las
 * cookies del request y del response, de modo que el token se renueva y se
 * reescribe en la respuesta cuando hace falta.
 *
 * IMPORTANTE: no introducir lógica entre `createServerClient` y
 * `supabase.auth.getUser()`; un error sutil aquí provoca cierres de sesión
 * aleatorios difíciles de depurar (recomendación oficial de Supabase).
 *
 * A dónde redirigir lo decide `decidirRedireccion` (`guardia.ts`, B1 T5); aquí
 * solo se le dan las consultas a Supabase. Toda redirección sale con las
 * cookies de la sesión renovada (`redirigirConCookies`).
 */
export async function actualizarSesion(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Si faltan las variables de entorno no intentamos crear el cliente:
  // dejamos pasar el request para no romper el build ni el arranque local.
  if (!url || !anonKey) {
    return supabaseResponse;
  }

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options),
        );
      },
    },
  });

  // Renueva el token si está por expirar. Usamos getUser() (valida contra el
  // servidor de Auth) en lugar de getSession() en el servidor.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Las consultas de nivel (aal) van DESPUÉS de getUser() y solo en las rutas
  // que las necesitan: la guardia las pide cuando hacen falta.
  //
  // ENFORCE_2FA=1 lleva al personal sin factor a /panel/seguridad/2fa. Solo es
  // seguro con TOTP HABILITADO en Supabase (Auth → MFA): si no, nadie podría
  // dar de alta el factor. El candado real (es_admin pide aal2 en cuanto hay
  // un factor) viaja siempre. Para activarlo: 1) habilitar TOTP en Supabase,
  // 2) poner ENFORCE_2FA=1 en Vercel.
  const { pathname, search } = request.nextUrl;
  const destino = await decidirRedireccion({
    ruta: pathname,
    busqueda: search,
    hayUsuario: Boolean(user),
    exigir2fa: process.env.ENFORCE_2FA === "1",
    consultas: {
      requiere2fa: () => necesitaSegundoFactor(supabase),
      faltaEnrolar: () => faltaEnrolarSegundoFactor(supabase),
      soyPersonal: () => soyPersonal(supabase),
    },
  });

  if (destino) {
    return redirigirConCookies(new URL(destino, request.url), supabaseResponse);
  }

  // Devolver SIEMPRE `supabaseResponse` para no perder las cookies renovadas.
  return supabaseResponse;
}

/**
 * Redirige sin perder las cookies que Supabase acaba de renovar: un
 * `NextResponse.redirect` nuevo sale sin ellas y el navegador se quedaría con
 * el token viejo (cierre de sesión aleatorio).
 */
export function redirigirConCookies(
  url: URL,
  respuestaSupabase: NextResponse,
): NextResponse {
  const respuesta = NextResponse.redirect(url);
  for (const cookie of respuestaSupabase.cookies.getAll()) {
    respuesta.cookies.set(cookie);
  }
  return respuesta;
}

/** Lo único que la guardia usa del cliente: las consultas de MFA. */
type ClienteMfa = {
  auth: {
    mfa: Pick<
      SupabaseClient["auth"]["mfa"],
      "getAuthenticatorAssuranceLevel" | "listFactors"
    >;
  };
};

/**
 * Indica si el usuario tiene un segundo factor verificado pendiente de pasar
 * en esta sesión: `currentLevel === 'aal1'` y `nextLevel === 'aal2'`.
 *
 * FAIL-CLOSED (C-032): cuando no se puede determinar el AAL, se decide por los
 * factores enrolados:
 *
 * - AAL legible → regla normal (aal1→aal2 exige el reto; si no, no bloquea).
 * - AAL ilegible pero HAY un TOTP verificado → exige el reto (no dejamos pasar
 *   por un error transitorio a quien tiene 2FA).
 * - AAL ilegible y SIN factores verificados → no hay 2FA que exigir.
 * - Doble fallo (ni AAL ni factores) → se bloquea de forma conservadora: en un
 *   portón de admin preferimos negar el acceso a concederlo por un fallo raro.
 */
export async function necesitaSegundoFactor(
  supabase: ClienteMfa,
): Promise<boolean> {
  try {
    const { data, error } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (!error && data) {
      return data.currentLevel === "aal1" && data.nextLevel === "aal2";
    }
  } catch {
    // Cae al fallback por factores enrolados.
  }

  // No se pudo leer el AAL: decidir por los factores TOTP enrolados
  // (`totp` solo trae los verificados).
  try {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error || !data) return true; // ni AAL ni factores → bloquear
    return (data.totp ?? []).some((f) => f.status === "verified");
  } catch {
    return true; // doble fallo → bloquear (portón de admin)
  }
}

/**
 * ¿La cuenta todavía NO tiene un segundo factor enrolado? (aal1/aal1).
 * Fail-OPEN a propósito: si no se puede determinar, NO forzamos el enrolado
 * (para no arriesgar un bucle de redirección); el reto de 2FA de quien SÍ tiene
 * factor ya se cubre, fail-closed, en `necesitaSegundoFactor`.
 */
export async function faltaEnrolarSegundoFactor(
  supabase: ClienteMfa,
): Promise<boolean> {
  try {
    const { data, error } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (!error && data) {
      return data.currentLevel === "aal1" && data.nextLevel === "aal1";
    }
  } catch {
    /* no determinable */
  }
  return false;
}

/**
 * ¿La sesión es de alguien del personal activo? Usa `soy_personal()` (0045
 * §2), que no mira el nivel aal. Ante un error responde que no: así nadie es
 * empujado a la página de Seguridad por un fallo, y /login o /registro lo
 * mandan a /cuenta como a una clienta.
 */
async function soyPersonal(supabase: SupabaseClient): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc("soy_personal");
    return !error && data === true;
  } catch {
    return false;
  }
}
