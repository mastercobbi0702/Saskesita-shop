/**
 * B7-ter T2 ([14]): el aviso corto de un solo uso que deja «¿Compartiste este enlace? Genera uno nuevo»
 * (`rotarEnlaceAction`) para que /pedido/recuperar diga «Listo: te enviamos un enlace nuevo…». Lo fija el
 * servidor (src/lib/acceso/cookie.ts) y lo borra el navegador al mostrarlo (AvisoEnlaceNuevo): por eso
 * no es httpOnly. Solo lleva el número del pedido.
 */
export const COOKIE_AVISO_ENLACE_NUEVO = "sk_enlace_nuevo";
export const RUTA_RECUPERAR = "/pedido/recuperar";
/** Lo que vive: lo justo para llegar a /pedido/recuperar después de la acción. */
export const VIDA_AVISO_ENLACE_NUEVO = 120;
