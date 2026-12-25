import { test, expect } from "./fixtures";

/**
 * Guardias de acceso: sin sesión, las rutas protegidas (panel admin y cuenta
 * del cliente) deben redirigir a /login. Es una verificación de seguridad.
 * Corre en el proyecto `publico` (sin sesión).
 *
 * B1 T6 (F5/1, F10/1, PANT-CUENTA/1): el login guarda en `redirect` la ruta
 * exacta, con su búsqueda, para volver ahí al entrar. Antes /cuenta no llevaba
 * `redirect` y /panel perdía la búsqueda.
 */

const RUTAS_PANEL = [
  "/panel",
  "/panel/productos",
  "/panel/productos/nuevo",
  "/panel/pedidos",
  "/panel/inventario",
  "/panel/validacion-pagos",
  "/panel/envios",
  "/panel/clientes",
  "/panel/reportes",
  "/panel/configuracion",
  // Rutas del panel añadidas después (cupones, boletín, categorías, 2FA y
  // legales): también deben quedar detrás del guardia.
  "/panel/cupones",
  "/panel/boletin",
  // B6 T4: la lista descargable del boletín (correos con su enlace de baja).
  "/panel/boletin/lista",
  "/panel/categorias",
  // Fase 7a: Series y Fabricantes también quedan detrás del guardia.
  "/panel/series",
  "/panel/fabricantes",
  "/panel/seguridad/2fa",
  "/panel/validacion-pagos/rapida",
  "/panel/portada",
  "/panel/legales",
  "/panel/reembolsos",
  "/panel/preventas",
  "/panel/buscar",
];

const RUTAS_CUENTA = [
  "/cuenta",
  "/cuenta/preventas",
  "/cuenta/puntos",
  "/cuenta/datos",
];

/** Un id cualquiera: sin sesión el guardia responde antes de buscarlo. */
const ID = "00000000-0000-0000-0000-000000000000";

/** Rutas con id o con búsqueda: el destino guardado debe ser exacto. */
const RUTAS_CON_DETALLE = [
  `/panel/pedidos/${ID}`,
  `/panel/productos/${ID}/editar`,
  `/panel/preventas/${ID}`,
  `/panel/clientes/${ID}`,
  "/panel/buscar?q=SK-00001",
  "/panel/pedidos?estado=pagado",
  "/panel/inventario?pagina=2",
  "/cuenta/pedidos/SK-00001",
  "/cuenta/pedidos/SK-00001?pago=ok",
];

/** `/login?redirect=<ruta codificada>` en el mismo origen. */
function alLogin(baseURL: string | undefined, ruta: string): string {
  return `${new URL(baseURL!).origin}/login?redirect=${encodeURIComponent(ruta)}`;
}

test.describe("Guardias de acceso (sin sesión)", () => {
  for (const ruta of RUTAS_PANEL) {
    test(`el panel ${ruta} redirige a /login`, async ({ page, baseURL }) => {
      await page.goto(ruta);
      await expect(page).toHaveURL(alLogin(baseURL, ruta));
    });
  }

  for (const ruta of RUTAS_CUENTA) {
    test(`la cuenta ${ruta} redirige a /login`, async ({ page, baseURL }) => {
      await page.goto(ruta);
      await expect(page).toHaveURL(alLogin(baseURL, ruta));
    });
  }

  for (const ruta of RUTAS_CON_DETALLE) {
    test(`${ruta} redirige a /login y guarda el destino exacto`, async ({
      page,
      baseURL,
    }) => {
      await page.goto(ruta);
      await expect(page).toHaveURL(alLogin(baseURL, ruta));
    });
  }
});
