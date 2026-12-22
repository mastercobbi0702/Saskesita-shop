"use server";

import { obtenerUsuarioAdmin } from "@/lib/auth/roles";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { createClient } from "@/lib/supabase/server";

/**
 * Baja del boletín desde el panel (B6 T4; E/P-07): la vía «o escribiéndonos»
 * del Aviso de privacidad §6. Si alguien pide la baja por correo o WhatsApp, la
 * administradora la busca en la lista y la borra (D2: se borra, no se deja
 * inactiva). Borra con la sesión: la RLS `suscriptores_borra_administradora`
 * (0045) es la barrera real; esto la repite. La lista no tiene caché pública,
 * así que no hay que invalidar ninguna etiqueta (R10).
 */

export type ResultadoBajaPanel = { ok: true } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function darDeBajaSuscriptorAction(id: string): Promise<ResultadoBajaPanel> {
  await exigirMismoOrigen();
  const yo = await obtenerUsuarioAdmin();
  if (!yo || !yo.activo || yo.rol !== "administradora") {
    return { ok: false, error: "No tienes permiso para esta acción." };
  }
  if (typeof id !== "string" || !UUID.test(id)) {
    return { ok: false, error: "No encontramos a esa persona en la lista." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.from("suscriptores").delete().eq("id", id).select("id");
  if (error) return { ok: false, error: "No pudimos dar de baja a esta persona. Inténtalo de nuevo." };
  if (!data || data.length === 0) return { ok: false, error: "Esta persona ya no estaba en la lista." };
  return { ok: true };
}
