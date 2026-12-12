import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fijarCookieAcceso, fijarTokenViejo, rutaPedido } from "@/lib/acceso/cookie";
import { capturarError } from "@/lib/observabilidad";
import { limitePorIp } from "@/lib/seguridad/rate-limit";
import { crearClienteAdmin } from "@/lib/supabase/admin";

/**
 * Enlace privado del correo (spec §3.8 y §4): `https://…/p/<token>`.
 * Abre el acceso, fija `sk_token` en `/pedido/<numero>` (solo un Route Handler
 * o una Server Function pueden fijar cookies) y responde 303 a «Mi pedido»: la
 * URL final no lleva el token. Abrir el enlace no lo gasta. Con un token
 * vencido o revocado, lo guarda 15 minutos para «Envíame un enlace nuevo».
 */
export const dynamic = "force-dynamic";

const PARECE_TOKEN = /^skp_[A-Za-z0-9_-]{20,100}$/;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!(await limitePorIp("enlace", 30, 60))) {
    return new Response("Demasiados intentos. Espera un minuto y vuelve a abrir el enlace.", {
      status: 429,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const sb = crearClienteAdmin() as unknown as SupabaseClient | null;
  if (PARECE_TOKEN.test(token) && sb) {
    const { data, error } = await sb.rpc("abrir_acceso", { p_token: token });
    if (error) capturarError("enlace.abrir", error, {});
    const a = data as { numero?: string; expira_en?: string } | null;
    if (a?.numero && a.expira_en) {
      await fijarCookieAcceso(a.numero, token, a.expira_en);
      return NextResponse.redirect(new URL(rutaPedido(a.numero), req.url), 303);
    }
    await fijarTokenViejo(token);
  }
  return NextResponse.redirect(new URL("/pedido/recuperar?motivo=vencido", req.url), 303);
}
