import { NextResponse } from "next/server";
import { UUID } from "@/lib/chat/reglas";
import { esPersonal } from "@/lib/datos/resultado-panel";
import { createClient } from "@/lib/supabase/server";

/**
 * Una foto del chat para el personal (diseño 7.5 y 8; contrato 5.9). El HTML nunca lleva una URL firmada:
 * `<img>` apunta aquí. Como el archivo de un comprobante: se revisa la sesión y el rol, se lee la ruta con la
 * sesión (RLS de mensajes_fotos) y se firma con la sesión (política mensajes_select_personal del depósito), por
 * 120 s y con 302 sin caché. Una foto autorizada que todavía no se confirma (sin sha256) no se enseña: nadie ha
 * revisado sus bytes.
 */
const VIGENCIA_S = 120;
const SIN_CACHE = { "Cache-Control": "no-store" };

function vacia(status: number) {
  return new NextResponse(null, { status, headers: SIN_CACHE });
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return vacia(404);

  const supabase = await createClient();
  if (!(await esPersonal(supabase))) return vacia(403);

  const { data, error } = await supabase
    .from("mensajes_fotos")
    .select("ruta")
    .eq("id", id)
    .not("sha256", "is", null)
    .maybeSingle();
  if (error) return vacia(500);
  if (!data?.ruta) return vacia(404);

  const { data: firma } = await supabase.storage.from("mensajes").createSignedUrl(data.ruta, VIGENCIA_S);
  if (!firma?.signedUrl) return vacia(502);

  return NextResponse.redirect(firma.signedUrl, { status: 302, headers: SIN_CACHE });
}
