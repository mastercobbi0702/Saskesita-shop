import type { SupabaseClient } from "@supabase/supabase-js";

type Uno<T> = T | T[] | null;
const uno = <T,>(x: Uno<T>): T | null => (Array.isArray(x) ? (x[0] ?? null) : x);

/**
 * «Mismo archivo que SK-…» (spec panel-hoy §3): la vista de 3b solo dice si el
 * sha256 se repite en otro pedido; aquí se buscan los números. Solo se llama
 * cuando `mismo_sha_otro_pedido` es true.
 */
export async function numerosConMismoArchivo(
  sb: SupabaseClient,
  fila: { pedido_id: string; comprobantes: { id: string }[] },
): Promise<string[]> {
  const { data: propios } = await sb
    .from("comprobantes")
    .select("sha256")
    .in(
      "id",
      fila.comprobantes.map((c) => c.id),
    );
  const shas = ((propios ?? []) as { sha256: string | null }[]).map((c) => c.sha256).filter((s): s is string => !!s);
  if (shas.length === 0) return [];
  const { data } = await sb.from("comprobantes").select("pagos!inner(pedidos!inner(id, numero))").in("sha256", shas);
  const numeros = new Set<string>();
  for (const f of (data ?? []) as { pagos: Uno<{ pedidos: Uno<{ id: string; numero: string }> }> }[]) {
    const pedido = uno(uno(f.pagos)?.pedidos ?? null);
    if (pedido && pedido.id !== fila.pedido_id) numeros.add(pedido.numero);
  }
  return [...numeros].sort();
}
