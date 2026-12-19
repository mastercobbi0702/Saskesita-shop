import { mensajeDeError } from "@/lib/errores/codigos";

/**
 * B2 T6 · A/H1 · Mensaje de `PRECIO_CAMBIO` en el checkout. `detalle` es el
 * `error.details` de crear_pedido (0046): JSON `{productos: [{producto,
 * variante_id, campo: "precio" | "anticipo"}]}`, o `productos: []` con las
 * cifras reales (`total`, `hoy`, `a_pagar`, `envio`) cuando cambió el total.
 * Sin productos con nombre, el mensaje general. Otro código: null (como
 * `errorDePreventa`).
 */
export function errorDePrecio(codigo: string, detalle: string | null | undefined): string | null {
  if (codigo !== "PRECIO_CAMBIO") return null;
  let productos: { producto?: unknown; campo?: unknown }[] = [];
  try {
    const d = JSON.parse(detalle ?? "{}") as { productos?: unknown };
    if (Array.isArray(d?.productos)) productos = d.productos.filter((p) => p && typeof p === "object");
  } catch {
    /* sin detalle legible: el mensaje general */
  }
  const cierre = "revisa tu resumen antes de confirmar.";
  if (productos.length > 1) {
    return `Cambiaron los precios de ${productos.length} piezas de tu carrito; ${cierre}`;
  }
  const [p] = productos;
  if (p && typeof p.producto === "string" && p.producto.trim()) {
    const que = p.campo === "anticipo" ? "El anticipo" : "El precio";
    return `${que} de ${p.producto.trim()} cambió; ${cierre}`;
  }
  return mensajeDeError("PRECIO_CAMBIO");
}
