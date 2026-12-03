/**
 * Qué se mide con visitas reales (decisión S6-7). Las páginas con datos de
 * una persona (su pedido, su cuenta, el pago, el acceso, el panel y la baja de
 * «Avísame», que lleva un token en la ruta) no se envían a Speed Insights: no
 * aportan a la tienda pública y gastan el cupo gratuito (10 000 eventos en 30
 * días).
 */
const PRIVADAS =
  /^\/(pedido|p|cuenta|panel|checkout|confirmacion|verificar-2fa|login|registro|recuperar|restablecer|revisa-tu-correo|avisame)(\/|$)/;

/** `beforeSend` de Speed Insights: devuelve el evento, o null para descartarlo. */
export function sinRutasPrivadas<T extends { url: string }>(evento: T): T | null {
  return PRIVADAS.test(new URL(evento.url, "https://x.invalid").pathname)
    ? null
    : evento;
}
