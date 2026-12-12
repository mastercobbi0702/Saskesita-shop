import { redirect } from "next/navigation";

/**
 * La confirmación vieja vive ahora en «Mi pedido» (spec §3.8). `redirect()` en
 * una página responde 307 (temporal, redirect.md): se puede revertir la tienda
 * web mientras dure la ventana de compatibilidad. Conserva el query (p. ej.
 * `status` de Mercado Pago) salvo `email`, que ya no autoriza nada.
 */
export default async function ConfirmacionPage({
  params,
  searchParams,
}: {
  params: Promise<{ numero: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { numero } = await params;
  const consulta = new URLSearchParams();
  for (const [clave, valor] of Object.entries(await searchParams)) {
    if (clave === "email" || valor === undefined) continue;
    for (const v of [valor].flat()) consulta.append(clave, v);
  }
  const resto = consulta.toString();
  redirect(`/pedido/${encodeURIComponent(numero)}${resto ? `?${resto}` : ""}`);
}
