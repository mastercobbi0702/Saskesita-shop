"use server";

import { redirect } from "next/navigation";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { TIPOS_AVISAME, type TipoAvisame } from "@/lib/tienda/avisame";
import { normalizarCorreo } from "@/lib/validacion";

/**
 * «Avísame» (Sección 3 §7; porta `avisarmeCuandoVuelvaAction` del PR #68). El
 * alta la hace `suscribir_avisame` [S] con service role, después de revisar el
 * origen, la bandera de la tienda (S21) y un límite por IP y otro por correo
 * (los dos fallan cerrados).
 * Anti-enumeración: la respuesta es igual si el correo ya estaba apuntado.
 *
 * `origen` (→ `next/headers`), `rate-limit`, el cliente admin (→ `env.ts` → zod) y
 * `observabilidad` (→ `next/server`) se importan dentro de la acción: la ficha monta `Avisame` y, con imports estáticos, cargarían
 * todo eso en cada arranque en frío (trinquete `sinZod` y tope de servidor de `/producto/[slug]`).
 */
export interface ResultadoAvisame {
  ok?: boolean;
  error?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MUCHOS = "Hiciste muchos intentos. Espera un rato y vuelve a intentarlo.";

export async function avisameAction(
  _previo: ResultadoAvisame,
  datos: FormData,
): Promise<ResultadoAvisame> {
  const { exigirMismoOrigen } = await import("@/lib/seguridad/origen");
  try {
    await exigirMismoOrigen();
  } catch {
    return { error: "No pudimos registrarte. Recarga la página e inténtalo de nuevo." };
  }
  // S21: sin la tienda encendida no hay aviso de privacidad ni correo que salga (la bandeja lo
  // descartaría): no se recoge ninguno, aunque la página se haya abierto antes del apagado.
  if (!(await obtenerConfigCheckout()).pedidoConfiableActivo)
    return { error: "El aviso todavía no está disponible." };
  const tipo = String(datos.get("tipo") ?? "");
  const objetivo = String(datos.get("objetivo") ?? "");
  const correo = normalizarCorreo(String(datos.get("correo") ?? ""));
  if (!TIPOS_AVISAME.includes(tipo as TipoAvisame) || !UUID.test(objetivo))
    return { error: "No pudimos identificar el producto." };
  if (!correo) return { error: "Escribe un correo válido." };
  const { dentroDelLimite, limitePorIp } = await import("@/lib/seguridad/rate-limit");
  const { crearClienteAdmin } = await import("@/lib/supabase/admin");
  if (!(await limitePorIp("avisame", 10, 3600))) return { error: MUCHOS };

  // `admin` se llama así a propósito: tests/unit/rpc-revocadas.test.ts solo deja pasar `dentroDelLimite(admin`.
  const admin = crearClienteAdmin();
  if (!admin) return { error: "El aviso no está disponible en este momento." };
  if (!(await dentroDelLimite(admin, `avisame:${correo}`, 5, 86_400))) return { error: MUCHOS };

  const { data, error } = await admin.rpc("suscribir_avisame", {
    p_tipo: tipo,
    p_objetivo: objetivo,
    p_email: correo,
  });
  if (error) {
    (await import("@/lib/observabilidad")).capturarError("avisame.suscribir.fallo", error);
    return { error: "No pudimos registrarte, intenta de nuevo." };
  }
  if (data === "invalido") return { error: "Escribe un correo válido." };
  if (data === "disponible") return { error: "¡Ya hay piezas! Recarga la página para comprarla." };
  if (data !== "ok") return { error: "Ese producto ya no está disponible." };
  return { ok: true };
}

/**
 * Baja desde el enlace del correo. Es un POST con botón: un lector de correo
 * que abre el enlace (GET) no da de baja a nadie.
 */
export async function bajaAvisameAction(datos: FormData): Promise<void> {
  await (await import("@/lib/seguridad/origen")).exigirMismoOrigen();
  const token = String(datos.get("token") ?? "");
  if (UUID.test(token)) {
    const { crearClienteAdmin } = await import("@/lib/supabase/admin");
    const sb = crearClienteAdmin();
    const r = sb ? await sb.rpc("baja_avisame", { p_token: token }) : null;
    if (r?.error) (await import("@/lib/observabilidad")).capturarError("avisame.baja.fallo", r.error);
  }
  redirect(`/avisame/baja/${encodeURIComponent(token)}?hecho=1`);
}
