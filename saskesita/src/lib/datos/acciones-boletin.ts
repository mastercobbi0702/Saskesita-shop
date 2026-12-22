"use server";

import { redirect } from "next/navigation";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { normalizarCorreo } from "@/lib/validacion";

/**
 * Boletín del pie (B6 T2; mismo orden que `avisameAction`). Desde la 0050,
 * `suscribir_boletin` y `baja_boletin` solo las llama el servidor (service role):
 * el alta revisa antes el origen, la bandera de la tienda (S21) y un límite por
 * IP y otro por correo (los dos fallan cerrados).
 * Anti-enumeración: la respuesta es igual si el correo ya estaba suscrito.
 *
 * `origen` (→ `next/headers`), `rate-limit`, el cliente admin (→ `env.ts` → zod) y
 * `observabilidad` (→ `next/server`) se importan dentro de cada acción: el pie
 * monta el formulario en cada página y, con imports estáticos, cargarían todo
 * eso en cada arranque en frío (trinquete `sinZod`).
 */

export interface ResultadoBoletin {
  ok?: boolean;
  error?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MUCHOS = "Hiciste muchos intentos. Espera un rato y vuelve a intentarlo.";

export async function suscribirBoletinAction(
  _prev: ResultadoBoletin,
  formData: FormData,
): Promise<ResultadoBoletin> {
  const { exigirMismoOrigen } = await import("@/lib/seguridad/origen");
  try {
    await exigirMismoOrigen();
  } catch {
    return { error: "No pudimos suscribirte. Recarga la página e inténtalo de nuevo." };
  }
  // S21: sin la tienda encendida no hay Aviso de privacidad que mostrar: no se
  // recoge ningún correo, aunque la página se haya abierto antes del apagado.
  if (!(await obtenerConfigCheckout()).pedidoConfiableActivo)
    return { error: "El boletín todavía no está disponible." };
  const correo = normalizarCorreo(String(formData.get("correo") ?? ""));
  if (!correo) return { error: "Escribe un correo válido." };

  const { dentroDelLimite, limitePorIp } = await import("@/lib/seguridad/rate-limit");
  const { crearClienteAdmin } = await import("@/lib/supabase/admin");
  if (!(await limitePorIp("boletin", 10, 3600))) return { error: MUCHOS };

  // `admin` se llama así a propósito: tests/unit/rpc-revocadas.test.ts solo deja pasar `dentroDelLimite(admin`.
  const admin = crearClienteAdmin();
  if (!admin) return { error: "El boletín no está disponible en este momento." };
  if (!(await dentroDelLimite(admin, `boletin:${correo}`, 3, 86_400))) return { error: MUCHOS };

  const { data, error } = await admin.rpc("suscribir_boletin", { p_email: correo });
  if (error) {
    (await import("@/lib/observabilidad")).capturarError("boletin.suscribir.fallo", error);
    return { error: "No pudimos suscribirte, intenta de nuevo." };
  }
  if (data === "invalido") return { error: "Escribe un correo válido." };
  return { ok: true };
}

/**
 * Baja desde el enlace «Darme de baja» de cada boletín. Es un POST con botón: un
 * lector de correo que abre el enlace (GET) no da de baja a nadie. Un token que
 * no es uuid, o que no existe, responde igual que una baja hecha (no revela qué
 * tokens existen); si la baja no se pudo hacer, la página lo dice (`?error=1`).
 */
export async function bajaBoletinAction(datos: FormData): Promise<void> {
  await (await import("@/lib/seguridad/origen")).exigirMismoOrigen();
  const token = String(datos.get("token") ?? "");
  const pagina = `/boletin/baja/${encodeURIComponent(token)}`;
  if (UUID.test(token)) {
    const { crearClienteAdmin } = await import("@/lib/supabase/admin");
    const sb = crearClienteAdmin();
    const r = sb
      ? await sb.rpc("baja_boletin", { p_token: token })
      : { error: new Error("falta SUPABASE_SERVICE_ROLE_KEY") };
    if (r.error) {
      (await import("@/lib/observabilidad")).capturarError("boletin.baja.fallo", r.error);
      redirect(`${pagina}?error=1`);
    }
  }
  redirect(`${pagina}?hecho=1`);
}
