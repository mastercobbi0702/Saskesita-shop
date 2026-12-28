import { rutaInternaSegura } from "@/lib/auth/rutas";

/**
 * Guardia del proxy (B1 T5): decide a dónde va cada petición según la sesión.
 *
 * Es una función pura: las consultas a Supabase llegan desde fuera
 * (`actualizarSesion`) para poder probar la regla sin red. Cada consulta se
 * pide solo en las rutas que la necesitan; `requiere2fa`, una sola vez.
 *
 * Reglas, en este orden:
 *  1. Sin sesión en /panel o /cuenta: al login, con la ruta y la búsqueda en
 *     `redirect`.
 *  2. Con sesión en /panel y la 2FA pendiente (aal1 con factor): al código.
 *  3. Con ENFORCE_2FA, en /panel salvo la propia página de Seguridad: el
 *     personal sin factor va a darlo de alta. La página de Seguridad la abre
 *     todo el personal, así que no hay bucle (F13/5). A una clienta sin rol
 *     no se le manda ahí: el layout del panel la regresa a /cuenta.
 *  4. Con sesión en /login o /registro: al código si está pendiente (con el
 *     destino, si es interno); si no, al destino interno y, sin él, el
 *     personal activo a /panel y los demás a /cuenta (D1, 2026-12-23).
 *     `soyPersonal` se pide solo en ese último caso; da falso a quien se dio
 *     de baja o no tiene fila en usuarios_admin. Con ENFORCE_2FA, /panel
 *     lleva al personal sin factor a Seguridad, que ya no redirige: sin bucle.
 */
export interface ConsultasSesion {
  requiere2fa(): Promise<boolean>;
  faltaEnrolar(): Promise<boolean>;
  soyPersonal(): Promise<boolean>;
}

export interface EntradaGuardia {
  ruta: string;
  busqueda: string;
  hayUsuario: boolean;
  exigir2fa: boolean;
  consultas: ConsultasSesion;
}

const SEGURIDAD = "/panel/seguridad/2fa";

/** `/panel` y lo que cuelga de él, no `/panelito`. */
function bajo(ruta: string, raiz: string): boolean {
  return ruta === raiz || ruta.startsWith(`${raiz}/`);
}

function conRedirect(pagina: string, destino: string): string {
  return `${pagina}?redirect=${encodeURIComponent(destino)}`;
}

export async function decidirRedireccion(
  e: EntradaGuardia,
): Promise<string | null> {
  const { ruta, busqueda, consultas } = e;
  const enPanel = bajo(ruta, "/panel");

  if (!e.hayUsuario) {
    return enPanel || bajo(ruta, "/cuenta")
      ? conRedirect("/login", ruta + busqueda)
      : null;
  }

  if (enPanel) {
    if (await consultas.requiere2fa()) {
      return conRedirect("/verificar-2fa", ruta + busqueda);
    }
    if (
      e.exigir2fa &&
      ruta !== SEGURIDAD &&
      (await consultas.faltaEnrolar()) &&
      (await consultas.soyPersonal())
    ) {
      return SEGURIDAD;
    }
    return null;
  }

  if (ruta === "/login" || ruta === "/registro") {
    const destino = rutaInternaSegura(
      new URLSearchParams(busqueda).get("redirect"),
      "",
    );
    if (await consultas.requiere2fa()) {
      return destino ? conRedirect("/verificar-2fa", destino) : "/verificar-2fa";
    }
    if (destino) return destino;
    return (await consultas.soyPersonal()) ? "/panel" : "/cuenta";
  }

  return null;
}
