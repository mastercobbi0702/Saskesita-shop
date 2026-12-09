import type { ConfigCheckout } from "@/lib/datos/config-publica";

/**
 * «Quién te vende» (A.5 · L4; texto de docs/legal §4.3). Va en el checkout
 * antes del botón, en el pie, en el ticket y arriba de Términos y Devoluciones.
 * No se inserta en el texto editable. Solo con la tienda activa y con el
 * proveedor capturado (la activación lo exige).
 */
export function QuienTeVende({
  config,
  className = "text-[12.5px] text-gris",
}: {
  config: Pick<ConfigCheckout, "proveedor" | "horario" | "pedidoConfiableActivo">;
  className?: string;
}) {
  const p = config.proveedor;
  // config-publica acepta el proveedor con solo el titular; sin domicilio, el pie no debe reventar la tienda web.
  if (!config.pedidoConfiableActivo || !p?.domicilio) return null;
  const d = p.domicilio;
  const domicilio = [
    `${d.calle} ${d.numero}`.trim(),
    d.colonia,
    `C.P. ${d.cp}`,
    d.municipio,
    d.estado,
  ]
    .filter(Boolean)
    .join(", ");
  const partes = [
    `${p.titular_o_razon_social} (${p.nombre_comercial})`,
    `RFC ${p.rfc}`,
    domicilio,
    `Teléfono y WhatsApp ${p.telefono}`,
    p.correo,
    config.horario ? `Atención: ${config.horario}` : null,
  ].filter(Boolean);
  return (
    <p className={className}>
      <b>Te vende:</b> {partes.join(" · ")}
    </p>
  );
}
