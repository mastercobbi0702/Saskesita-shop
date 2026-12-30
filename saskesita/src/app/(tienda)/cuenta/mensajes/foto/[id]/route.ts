import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { obtenerUsuario } from "@/lib/auth/session";
import { UUID } from "@/lib/chat/reglas";
import { capturarError } from "@/lib/observabilidad";
import { crearClienteAdmin } from "@/lib/supabase/admin";

/**
 * Una foto del chat para «Mi cuenta → Mensajes» (diseño 7.5; contrato 5.9). Sin sesión, 404 sin llamar a la
 * base. Con sesión, `foto_clienta` sin número ni token; se firma por 120 s y se responde 302 sin caché.
 */
const VIGENCIA_S = 120;
const SIN_CACHE = { "Cache-Control": "no-store" };

function vacia(status: number) {
  return new NextResponse(null, { status, headers: SIN_CACHE });
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return vacia(404);
  const usuario = await obtenerUsuario();
  if (!usuario) return vacia(404);
  const sb = crearClienteAdmin() as unknown as SupabaseClient | null;
  if (!sb) return vacia(404);
  const { data, error } = await sb.rpc("foto_clienta", {
    p_numero: null,
    p_token: null,
    p_auth_uid: usuario.id,
    p_foto_id: id,
  });
  if (error) capturarError("chat.foto.cuenta", error, {});
  const d = (data ?? {}) as { ok?: boolean; ruta?: unknown };
  if (error || d.ok !== true || typeof d.ruta !== "string") return vacia(404);
  const { data: firma } = await sb.storage.from("mensajes").createSignedUrl(d.ruta, VIGENCIA_S);
  if (!firma?.signedUrl) return vacia(404);
  return NextResponse.redirect(firma.signedUrl, { status: 302, headers: SIN_CACHE });
}
