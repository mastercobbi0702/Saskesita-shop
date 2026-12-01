import { NextResponse } from "next/server";
import { esPersonal } from "@/lib/datos/resultado-panel";
import { createClient } from "@/lib/supabase/server";

/**
 * Archivo de un comprobante para el visor del panel (spec pedido confiable §3.8).
 *
 * El HTML nunca lleva una URL firmada: `<img>` y el enlace del PDF apuntan
 * aquí. Se revisa la sesión y el rol, se firma por 120 s y se responde 302 sin
 * caché. El enlace es un `<a target="_blank">` simple: en Safari móvil no hay
 * `await` entre el toque y la apertura de la pestaña.
 */
const VIGENCIA_S = 120;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIN_CACHE = { "Cache-Control": "no-store" };

function vacia(status: number) {
  return new NextResponse(null, { status, headers: SIN_CACHE });
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!UUID.test(id)) return vacia(404);

  const supabase = await createClient();
  if (!(await esPersonal(supabase))) return vacia(403);

  const { data, error } = await supabase
    .from("comprobantes")
    .select("archivo_url")
    .eq("id", id)
    .maybeSingle<{ archivo_url: string | null }>();
  if (error) return vacia(500);
  if (!data?.archivo_url) return vacia(404);

  const { data: firma } = await supabase.storage
    .from("comprobantes")
    .createSignedUrl(data.archivo_url, VIGENCIA_S);
  if (!firma?.signedUrl) return vacia(502);

  return NextResponse.redirect(firma.signedUrl, { status: 302, headers: SIN_CACHE });
}
