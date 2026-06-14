import { type NextRequest } from "next/server";
import { actualizarSesion } from "@/lib/auth/middleware";

/**
 * Proxy global (antes "middleware" en versiones previas de Next.js).
 * Refresca la sesión de Supabase en cada request y protege las rutas del panel
 * (`/panel*`). La lógica vive en `src/lib/auth/middleware.ts`.
 */
export async function proxy(request: NextRequest) {
  const respuesta = await actualizarSesion(request);
  // Id de correlación por request: reutiliza el entrante o genera uno nuevo
  // para poder correlacionar logs cliente↔servidor (SRE-03).
  const id =
    request.headers.get("x-request-id") ?? globalThis.crypto.randomUUID();
  respuesta.headers.set("x-request-id", id);
  return respuesta;
}

export const config = {
  /*
   * Se ejecuta en todas las rutas EXCEPTO archivos estáticos, optimización de
   * imágenes, favicon e imágenes comunes. Se mantiene amplio para refrescar la
   * sesión también en páginas públicas (carrito, checkout, etc.).
   */
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
