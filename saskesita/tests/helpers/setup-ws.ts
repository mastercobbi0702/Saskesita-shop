/**
 * Polyfill de WebSocket para las suites de integración / RLS.
 *
 * `@supabase/supabase-js` instancia un cliente Realtime al construirse, y en
 * Node < 22 no existe `WebSocket` global, lo que rompe `createClient`. No usamos
 * Realtime en las pruebas, pero basta con exponer el constructor de `ws` como
 * global para que la inicialización no falle.
 */
import WebSocket from "ws";

if (!(globalThis as { WebSocket?: unknown }).WebSocket) {
  (globalThis as { WebSocket?: unknown }).WebSocket = WebSocket;
}
