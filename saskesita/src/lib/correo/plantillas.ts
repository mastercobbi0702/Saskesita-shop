import { pesos } from "@/lib/formato";
import type { PedidoPublico, ConfigCheckout } from "@/lib/datos/pedidos";

/**
 * Plantillas HTML de los correos transaccionales (estilo kawaii de la marca).
 * HTML "email-safe": estilos en línea, sin CSS externo.
 */

const ROSA = "#E484A8";
const FONDO = "#F2A6C6"; // fondo de página: rosa de marca un punto más claro, pero saturado (no grisáceo)
const SUAVE = "#FBEAF0"; // rosa pastel para realces dentro de la tarjeta blanca
const TINTA = "#3A2F33";
const GRIS = "#8A7E83";
const LINEA = "#F0DCE4";

const SITIO =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://saskesita-shop.vercel.app";

/**
 * Escapa los caracteres especiales de HTML para impedir inyección al
 * interpolar valores dinámicos (nombres de producto, direcciones, guías, etc.)
 * en el HTML del correo. Debe aplicarse a TODO valor que venga de datos.
 */
export function escaparHtml(valor: unknown): string {
  return String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Envoltura común: encabezado de marca + tarjeta + pie. */
export function envolver(contenido: string): string {
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"></head><body style="margin:0;padding:0;background:${FONDO};font-family:'Segoe UI',Helvetica,Arial,sans-serif;color:${TINTA};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${FONDO};padding:28px 12px;">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;">
        <tr><td align="center" style="padding:8px 0 20px;">
          <div style="font-size:26px;font-weight:700;color:${TINTA};letter-spacing:1px;">saskesita</div>
          <div style="font-size:11px;letter-spacing:4px;color:${TINTA};">サスケシタ</div>
        </td></tr>
        <tr><td style="background:#ffffff;border:1px solid ${LINEA};border-radius:18px;padding:30px;">
          ${contenido}
        </td></tr>
        <tr><td align="center" style="padding:18px 0;color:${TINTA};font-size:12px;line-height:1.6;">
          Saskesita · Coleccionables japoneses · Acapulco, México<br>
          <a href="${SITIO}" style="color:${TINTA};text-decoration:underline;">${SITIO.replace(/^https?:\/\//, "")}</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

export function boton(texto: string, href: string): string {
  // `href` se escapa para no romper el atributo si la URL trae caracteres raros.
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0;"><tr><td style="background:${ROSA};border-radius:30px;">
    <a href="${escaparHtml(href)}" style="display:inline-block;padding:13px 28px;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;">${texto}</a>
  </td></tr></table>`;
}

export function fila(etiqueta: string, valor: string, fuerte = false): string {
  return `<tr>
    <td style="padding:6px 0;color:${GRIS};font-size:14px;">${etiqueta}</td>
    <td align="right" style="padding:6px 0;font-size:${fuerte ? "18px" : "14px"};font-weight:${fuerte ? "700" : "400"};color:${TINTA};">${valor}</td>
  </tr>`;
}

interface Correo {
  asunto: string;
  html: string;
}

/** Confirmación de pedido recién creado. */
export function correoConfirmacionPedido(
  pedido: PedidoPublico,
  config: ConfigCheckout,
): Correo {
  const items = pedido.items
    .map(
      (it) => `<tr>
        <td style="padding:8px 0;border-bottom:1px solid ${LINEA};font-size:14px;">
          ${escaparHtml(it.producto_nombre)}${it.variante_desc ? ` <span style="color:${GRIS};">· ${escaparHtml(it.variante_desc)}</span>` : ""}${it.es_preventa ? ` <span style="color:${ROSA};">· Preventa</span>` : ""}
          ${it.cantidad > 1 ? ` <span style="color:${GRIS};">×${it.cantidad}</span>` : ""}
        </td>
        <td align="right" style="padding:8px 0;border-bottom:1px solid ${LINEA};font-size:14px;white-space:nowrap;">${pesos(it.precio_unitario * it.cantidad)}</td>
      </tr>`,
    )
    .join("");

  // Instrucciones de pago según el método.
  let instrucciones = "";
  const banco = config.datosBancarios;
  if (
    (pedido.metodo_pago === "transferencia_manual" ||
      pedido.metodo_pago === "spei_auto") &&
    banco
  ) {
    instrucciones = `<div style="margin-top:18px;padding:16px;background:${SUAVE};border:1px solid ${LINEA};border-radius:12px;font-size:14px;">
      <strong>Completa tu transferencia por ${pesos(pedido.a_pagar_hoy)}</strong><br>
      Banco: ${escaparHtml(banco.banco)}<br>
      CLABE: <span style="font-family:monospace;">${escaparHtml(banco.clabe)}</span><br>
      Titular: ${escaparHtml(banco.titular)}<br>
      <span style="color:${GRIS};">Luego envíanos tu comprobante por WhatsApp y validamos tu pago.</span>
    </div>`;
  } else if (pedido.metodo_pago === "mercadopago") {
    instrucciones = `<div style="margin-top:18px;padding:16px;background:${SUAVE};border:1px solid ${LINEA};border-radius:12px;font-size:14px;">En breve recibirás el enlace de pago de Mercado Pago (tarjeta, MSI u OXXO).</div>`;
  } else if (pedido.metodo_pago === "contra_entrega") {
    instrucciones = `<div style="margin-top:18px;padding:16px;background:${SUAVE};border:1px solid ${LINEA};border-radius:12px;font-size:14px;">Pagarás ${pesos(pedido.a_pagar_hoy)} en efectivo al recibir tu pedido.</div>`;
  }

  const preventa =
    pedido.saldo_posterior > 0
      ? `<p style="font-size:13px;color:${GRIS};">Llevas preventa: hoy pagas el anticipo y liquidas el saldo de <strong>${pesos(pedido.saldo_posterior)}</strong> cuando llegue tu pieza.</p>`
      : "";

  const contenido = `
    <h1 style="margin:0 0 6px;font-size:24px;color:${TINTA};">¡Gracias por tu compra! 🎀</h1>
    <p style="margin:0 0 4px;font-size:15px;">Tu pedido <strong>${escaparHtml(pedido.numero)}</strong> quedó registrado.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px;">${items}</table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;">
      ${fila("Subtotal", pesos(pedido.subtotal))}
      ${fila("Envío", pedido.envio === 0 ? "Gratis" : pesos(pedido.envio))}
      ${fila("A pagar hoy", pesos(pedido.a_pagar_hoy), true)}
    </table>
    ${preventa}
    ${instrucciones}
    ${boton("Ver mi pedido", `${SITIO}/confirmacion/${encodeURIComponent(pedido.numero)}`)}
    <p style="font-size:13px;color:${GRIS};">Te avisaremos por aquí cuando confirmemos tu pago y cuando tu pedido salga en camino.</p>`;

  return {
    asunto: `Tu pedido ${pedido.numero} · Saskesita`,
    html: envolver(contenido),
  };
}

/** Pago confirmado por el equipo. */
export function correoPagoConfirmado(numero: string): Correo {
  const contenido = `
    <h1 style="margin:0 0 6px;font-size:24px;color:${TINTA};">¡Confirmamos tu pago! 💖</h1>
    <p style="font-size:15px;">Tu pedido <strong>${escaparHtml(numero)}</strong> ya está pagado y lo estamos preparando con mucho cariño.</p>
    <p style="font-size:14px;color:${GRIS};">Te avisaremos cuando salga en camino con su número de guía.</p>
    ${boton("Ver mi pedido", `${SITIO}/confirmacion/${encodeURIComponent(numero)}`)}`;
  return {
    asunto: `Pago confirmado · Pedido ${numero}`,
    html: envolver(contenido),
  };
}

/** Aviso INTERNO al equipo: variantes con stock bajo (≤ umbral) que reabastecer. */
export function correoStockBajo(
  items: { producto: string; variante: string | null; disponible: number }[],
): Correo {
  const filas = items
    .map(
      (it) => `<tr>
        <td style="padding:8px 0;border-bottom:1px solid ${LINEA};font-size:14px;">
          ${escaparHtml(it.producto)}${it.variante ? ` <span style="color:${GRIS};">· ${escaparHtml(it.variante)}</span>` : ""}
        </td>
        <td align="right" style="padding:8px 0;border-bottom:1px solid ${LINEA};font-size:14px;font-weight:700;white-space:nowrap;color:${it.disponible <= 0 ? "#b05a5a" : TINTA};">
          ${it.disponible} ${it.disponible === 1 ? "pieza" : "piezas"}
        </td>
      </tr>`,
    )
    .join("");

  const plural = items.length === 1 ? "producto" : "productos";
  const contenido = `
    <h1 style="margin:0 0 6px;font-size:22px;color:${TINTA};">Stock bajo en ${items.length} ${plural} ⚠️</h1>
    <p style="margin:0 0 4px;font-size:14px;color:${GRIS};">Estas variantes están en o por debajo del umbral. Conviene reabastecer pronto.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;">${filas}</table>
    ${boton("Ver inventario", `${SITIO}/panel/inventario`)}`;

  return {
    asunto: `⚠️ Stock bajo: ${items.length} ${plural} · Saskesita`,
    html: envolver(contenido),
  };
}

/** Preventa lista para liquidar: la pieza llegó y el cliente debe pagar el saldo. */
export function correoPreventaLista(numero: string, saldo: number): Correo {
  const contenido = `
    <h1 style="margin:0 0 6px;font-size:24px;color:${TINTA};">¡Tu preventa llegó! 🎉</h1>
    <p style="font-size:15px;">La pieza de tu pedido <strong>${escaparHtml(numero)}</strong> ya está con nosotros.</p>
    <div style="margin-top:16px;padding:16px;background:${SUAVE};border:1px solid ${LINEA};border-radius:12px;font-size:14px;">
      Para enviártela, liquida el saldo pendiente de <strong>${pesos(saldo)}</strong> desde tu cuenta.
      <span style="color:${GRIS};display:block;margin-top:6px;">Tienes 7 días para liquidar; pasado ese plazo el anticipo se convierte en saldo a favor.</span>
    </div>
    ${boton("Liquidar mi saldo", `${SITIO}/cuenta/preventas`)}
    <p style="font-size:13px;color:${GRIS};">Cualquier duda, escríbenos por WhatsApp y con gusto te ayudamos.</p>`;
  return {
    asunto: `Tu preventa ${numero} ya llegó · Liquida tu saldo`,
    html: envolver(contenido),
  };
}

/** Pedido enviado con su guía de rastreo. */
export function correoPedidoEnviado(
  numero: string,
  paqueteria: string | null,
  guia: string | null,
): Correo {
  const detalle =
    paqueteria || guia
      ? `<div style="margin-top:16px;padding:16px;background:${SUAVE};border:1px solid ${LINEA};border-radius:12px;font-size:14px;">
          ${paqueteria ? `Paquetería: <strong>${escaparHtml(paqueteria)}</strong><br>` : ""}
          ${guia ? `Número de guía: <strong>${escaparHtml(guia)}</strong>` : ""}
        </div>`
      : "";
  const contenido = `
    <h1 style="margin:0 0 6px;font-size:24px;color:${TINTA};">¡Tu pedido va en camino! 📦</h1>
    <p style="font-size:15px;">Tu pedido <strong>${escaparHtml(numero)}</strong> ya fue enviado.</p>
    ${detalle}
    <p style="font-size:14px;color:${GRIS};margin-top:14px;">Usa tu número de guía en la página de la paquetería para rastrearlo.</p>`;
  return {
    asunto: `Tu pedido ${numero} va en camino 📦`,
    html: envolver(contenido),
  };
}
