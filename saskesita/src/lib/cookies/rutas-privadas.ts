/**
 * Páginas que la medición de visitas no envía (B6 T6, E/P-09). Aviso de
 * privacidad §7: «No medimos las páginas de tu pedido, tu cuenta, el pago ni
 * el acceso».
 *
 * Son las páginas con datos de una persona: su pedido (y el enlace corto
 * `/p/…`), su cuenta, el pago, el acceso, el panel, y las bajas de «Avísame» y
 * del boletín, que llevan un código en la ruta. Lo usa el `beforeSend` de
 * `<Analytics/>` en `AnalyticsConsentido`.
 *
 * Vive aquí, y no en `src/lib/medicion/` de la fase 8, porque esa guía retira
 * Speed Insights con un `git revert` que borra su archivo: este filtro tiene que
 * sobrevivir a ese retiro.
 */
const PRIVADAS =
  /^\/(pedido|p|cuenta|panel|checkout|confirmacion|verificar-2fa|login|registro|recuperar|restablecer|revisa-tu-correo|avisame|boletin|auth)(\/|$)/;

/** true si la ruta (solo el `pathname`) no se debe medir. */
export function esRutaPrivada(pathname: string): boolean {
  return PRIVADAS.test(pathname);
}

/**
 * `beforeSend` de la medición: devuelve el evento, o null para descartarlo.
 * Si la dirección no se puede leer, tampoco se mide.
 */
export function sinRutasPrivadas<T extends { url: string }>(evento: T): T | null {
  try {
    return esRutaPrivada(new URL(evento.url, "https://x.invalid").pathname)
      ? null
      : evento;
  } catch {
    return null;
  }
}
