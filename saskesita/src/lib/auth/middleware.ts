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

  // Usuario ya autenticado que visita login/registro → lo mandamos al panel.
  if (user && (pathname === "/login" || pathname === "/registro")) {
    const panelUrl = request.nextUrl.clone();
    panelUrl.pathname = "/panel";
    panelUrl.search = "";
    return NextResponse.redirect(panelUrl);
  }

  // Devolver SIEMPRE `supabaseResponse` para no perder las cookies renovadas.
  return supabaseResponse;
}
