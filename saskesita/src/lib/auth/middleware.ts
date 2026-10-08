import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Refresca la sesión de Supabase en cada request y protege las rutas del panel.
 *
 * Sigue el patrón oficial de `@supabase/ssr` para el App Router de Next.js:
 * se crea un `createServerClient` con `getAll`/`setAll` operando sobre las
 * cookies del request y del response, de modo que el token se renueva y se
 * reescribe en la respuesta cuando hace falta.
 *
 * IMPORTANTE: no introducir lógica entre `createServerClient` y
 * `supabase.auth.getUser()`; un error sutil aquí provoca cierres de sesión
 * aleatorios difíciles de depurar (recomendación oficial de Supabase).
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

  const { pathname } = request.nextUrl;

  // Rutas protegidas del panel: sin sesión → al login (guardando el destino).
  if (!user && pathname.startsWith("/panel")) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // ¿El usuario enroló un segundo factor (TOTP) pero aún no lo ha pasado en
  // esta sesión? Es decir, currentLevel = 'aal1' y nextLevel = 'aal2'. En ese
  // caso debe completar el reto 2FA antes de tocar el panel.
  //
  // - Sin MFA → currentLevel y nextLevel coinciden ('aal1'/'aal1'): no bloquea.
  // - Con MFA ya verificada en la sesión → 'aal2'/'aal2': no bloquea.
  // - Si NO se puede determinar el AAL → se decide por los factores enrolados
  //   (fail-closed, C-032): con un TOTP verificado, exige el reto.
  //
  // La consulta de AAL va DESPUÉS de getUser() para no romper el patrón
  // oficial de @supabase/ssr (nada de lógica entre createServerClient y
  // getUser). Solo la lanzamos si hay usuario, para no gastar red de más.
  if (user) {
    const requiere2fa = await necesitaSegundoFactor(supabase);

    // Panel: exigir el reto cuando todavía no se ha alcanzado aal2.
    // No redirigimos si ya estamos en la propia página de verificación.
    if (
      requiere2fa &&
      pathname.startsWith("/panel") &&
      pathname !== "/verificar-2fa"
    ) {
      const retoUrl = request.nextUrl.clone();
      retoUrl.pathname = "/verificar-2fa";
      retoUrl.search = "";
      retoUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(retoUrl);
    }

    // 2FA OBLIGATORIO (0034): el personal que todavía NO enroló un segundo
    // factor es llevado a la página para configurarlo antes de usar el panel.
    // La base también lo exige (es_admin pide aal2 en cuanto hay un factor), así
    // que esto solo es el empujón de UI. Se exceptúa la propia página de 2FA
    // para no hacer bucle; un cliente sin rol será rebotado a /cuenta por el
    // layout del panel.
    //
    // DETRÁS DE UN FLAG (ENFORCE_2FA=1) a propósito: este redirect SOLO es seguro
    // cuando TOTP está HABILITADO en Supabase (Auth → MFA). Si estuviera
    // deshabilitado, la admin no podría enrolar y quedaría atrapada en el bucle
    // de esta pantalla. El gate real (es_admin exige aal2) ya viaja siempre y NO
    // encierra a nadie: una cuenta sin factor sigue entrando. Pasos para activar:
    // 1) habilitar TOTP en Supabase, 2) poner ENFORCE_2FA=1 en Vercel.
    if (
      process.env.ENFORCE_2FA === "1" &&
      !requiere2fa &&
      pathname.startsWith("/panel") &&
      pathname !== "/panel/seguridad/2fa" &&
      (await faltaEnrolarSegundoFactor(supabase))
    ) {
      const enrolarUrl = request.nextUrl.clone();
      enrolarUrl.pathname = "/panel/seguridad/2fa";
      enrolarUrl.search = "";
      return NextResponse.redirect(enrolarUrl);
    }

    // Usuario autenticado que visita login/registro: ya tiene sesión, así que
    // lo enviamos a su área de cuenta. NO al panel: el panel es solo para el
    // personal (`usuarios_admin`), y un cliente normal sería rebotado por el
    // layout de `/panel` de vuelta a `/login`, formando un bucle infinito de
    // redirecciones. El login por formulario (Server Action `iniciarSesion`)
    // ya manda al staff a `/panel` según su rol; aquí solo cubrimos el caso de
    // visitar /login estando ya autenticado (p. ej. tras recuperar contraseña).
    if (pathname === "/login" || pathname === "/registro") {
      const destinoUrl = request.nextUrl.clone();
      // Si le falta el segundo factor (staff con 2FA) lo mandamos al reto.
      destinoUrl.pathname = requiere2fa ? "/verificar-2fa" : "/cuenta";
      destinoUrl.search = "";
      return NextResponse.redirect(destinoUrl);
    }
  }

  // Devolver SIEMPRE `supabaseResponse` para no perder las cookies renovadas.
  return supabaseResponse;
}

/**
 * Indica si el usuario tiene un segundo factor verificado pendiente de pasar
 * en esta sesión: `currentLevel === 'aal1'` y `nextLevel === 'aal2'`.
 *
 * FAIL-CLOSED (C-032): antes, ante cualquier error o respuesta vacía de la
 * consulta de AAL se devolvía `false` (= "no requiere 2FA"), de modo que un
 * fallo transitorio dejaba entrar al panel SALTÁNDOSE el segundo factor. Ahora,
 * cuando no se puede determinar el AAL, se decide por los factores enrolados:
 *
 * - AAL legible → regla normal (aal1→aal2 exige el reto; si no, no bloquea).
 * - AAL ilegible pero HAY un TOTP verificado → exige el reto (no dejamos pasar
 *   por un error transitorio a quien tiene 2FA).
 * - AAL ilegible y SIN factores verificados → no hay 2FA que exigir.
 * - Doble fallo (ni AAL ni factores) → se bloquea de forma conservadora: en un
 *   portón de admin preferimos negar el acceso a concederlo por un fallo raro.
 */
async function necesitaSegundoFactor(
  supabase: ReturnType<typeof createServerClient>,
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

  // No se pudo leer el AAL: decidir por los factores TOTP enrolados.
  try {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error || !data) return true; // ni AAL ni factores → bloquear
    return (data.totp ?? []).some(
      (f: { status: string }) => f.status === "verified",
    );
  } catch {
    return true; // doble fallo → bloquear (portón de admin)
  }
}

/**
 * ¿La cuenta todavía NO tiene un segundo factor enrolado? (nextLevel 'aal1').
 * Fail-OPEN a propósito: si no se puede determinar, NO forzamos el enrolado
 * (para no arriesgar un bucle de redirección); el reto de 2FA de quien SÍ tiene
 * factor ya se cubre, fail-closed, en `necesitaSegundoFactor`.
 */
async function faltaEnrolarSegundoFactor(
  supabase: ReturnType<typeof createServerClient>,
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
