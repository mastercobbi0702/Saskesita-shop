/**
 * B7 T8 · decisión M8 en pantalla: una coleccionista con 6 preventas apartadas (anticipo verificado)
 * intenta un 7.º pedido en el checkout y ve el mensaje de la cláusula 3.7 de los Términos («hasta 6
 * pedidos abiertos (…, con preventa apartada). Si llegas al límite y quieres hacer otro pedido,
 * escríbenos y lo resolvemos contigo.»), con el enlace para escribirnos. No se crea ningún pedido ni
 * se aparta nada.
 * La regla en la base: tests/integracion/preventa-tope-abiertos.test.ts.
 * Proyecto `dinero` (sin sesión). Pasa con la tienda apagada y con toda la suite encendida.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { marcarCasillasLegales } from "./helpers/checkout";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { apartar, crearPreventaProducto, verificar } from "./helpers/fila";
import { consultaPg } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "./helpers/siembra";

const CLAVE_CARRITO = "saskesita_carrito_v1";
// Las dos primeras oraciones de la cláusula 3.7, sin quitarles nada (R12; revisión de T8).
const MENSAJE_3_7 =
  "Por seguridad, cada correo o teléfono puede tener a la vez hasta 3 pedidos esperando pago y hasta 6 pedidos abiertos (esperando pago, con comprobante en revisión o con preventa apartada). Si llegas al límite y quieres hacer otro pedido, escríbenos y lo resolvemos contigo.";

test.describe("E2E · el 7.º pedido con 6 preventas apartadas (B7 T8, M8)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("el checkout muestra el mensaje de la cláusula 3.7 y no crea el pedido", async ({ page }) => {
    test.setTimeout(120_000);
    const correo = `${MARCA}-tope-coleccionista@saskesita.test`;
    const pv = await crearPreventaProducto({ precio: 900 });
    for (let i = 0; i < 6; i++) await verificar(jefa, await apartar(pv.varianteId, 1, { email: correo }));
    const v = await crearVariante({ precio: 350, stock: 4 });
    const [{ slug }] = await consultaPg<{ slug: string }>("select slug from public.productos where id = $1", [v.productoId]);

    await page.addInitScript(
      ([clave, art]) => window.localStorage.setItem(clave as string, JSON.stringify([art])),
      [
        CLAVE_CARRITO,
        {
          varianteId: v.varianteId, slug, nombre: "Figura de existencia", categoria: "Figura", varianteDesc: null,
          precio: 350, esPreventa: false, anticipoPct: null, cantidad: 1, stockMax: 4,
        },
      ] as const,
    );
    // R14: su propia IP, para no chocar con el límite por IP de las demás compras de la corrida.
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    await page.goto("/checkout");
    await page.getByPlaceholder("Tu nombre completo").fill("QA Coleccionista");
    await page.getByPlaceholder("correo@ejemplo.com").fill(correo);
    await page.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
    await page.getByPlaceholder("Acapulco").fill("Acapulco");
    await page.getByPlaceholder("Guerrero").fill("Guerrero");
    await page.getByPlaceholder("39300").fill("39300");
    await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
    await page.getByRole("radio", { name: /Transferencia manual/ }).check({ force: true });
    await marcarCasillasLegales(page);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();

    // Next también pinta su propio role="alert" (anunciador de rutas): se acota al del formulario.
    const alerta = page.getByRole("alert").filter({ hasText: "pedidos abiertos" });
    await expect(alerta).toContainText(MENSAJE_3_7);
    // Revisión de T8: «escríbenos» trae con qué escribir: WhatsApp si la tienda lo tiene (no el marcador
    // del seed), si no, la página de Contacto.
    const [{ wa }] = await consultaPg<{ wa: string | null }>(
      "select regexp_replace(coalesce(valor->>'whatsapp', ''), '\\D', '', 'g') as wa from public.configuracion where clave = 'contacto'",
    );
    const escribenos = alerta.getByRole("link", { name: /^Escríbenos/ });
    if (wa && wa !== "527440000000") {
      await expect(escribenos).toHaveAccessibleName("Escríbenos por WhatsApp");
      await expect(escribenos).toHaveAttribute("href", new RegExp(`^https://wa\\.me/${wa}\\?text=`));
    } else {
      await expect(escribenos).toHaveAccessibleName("Escríbenos");
      await expect(escribenos).toHaveAttribute("href", "/contacto");
    }
    await expect(page).toHaveURL(/\/checkout$/);
    const pedidos = await consultaPg<{ n: number }>("select count(*)::int as n from public.pedidos where lower(email) = $1", [
      correo,
    ]);
    expect(pedidos).toEqual([{ n: 6 }]);
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 4, stock_reservado: 0 });
  });
});
