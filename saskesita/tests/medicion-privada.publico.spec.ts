import { test, expect } from "./fixtures";

/**
 * B6 T6 · E/P-09 y el Aviso de privacidad §7: «No medimos las páginas de tu
 * pedido, tu cuenta, el pago ni el acceso».
 *
 * `<Analytics/>` de Vercel registra su `beforeSend` con
 * `window.va("beforeSend", fn)`, que deja la entrada en la cola `window.vaq`. En
 * local el script de Vercel responde 404 y nadie vacía esa cola, así que se
 * puede tomar el filtro de ahí y probarlo con las mismas direcciones que verá en
 * producción.
 */

type Evento = { type: "pageview"; url: string };
type Cola = [string, unknown][];

const PRIVADAS = [
  "/pedido/SK-00001",
  "/p/skp_x",
  "/cuenta/pedidos/SK-1",
  "/checkout",
  "/panel",
  "/login",
  "/boletin/baja/00000000-0000-4000-8000-000000000000",
  "/avisame/baja/x",
];
const PUBLICAS = ["/catalogo", "/producto/x"];

test("la medición de visitas descarta las páginas del pedido, la cuenta, el pago y el acceso", async ({
  page,
}) => {
  await page.goto("/");
  const aviso = page.getByRole("region", { name: "Aviso de cookies" });
  await aviso.getByRole("button", { name: "Aceptar" }).click();
  await expect(aviso).toBeHidden();

  await page.waitForFunction(
    () =>
      ((window as unknown as { vaq?: Cola }).vaq ?? []).some(
        ([orden, fn]) => orden === "beforeSend" && typeof fn === "function",
      ),
    undefined,
    { timeout: 15_000 },
  );

  const resultados = await page.evaluate((rutas) => {
    const cola = (window as unknown as { vaq: Cola }).vaq;
    const filtro = cola.filter(([orden]) => orden === "beforeSend").at(-1)![1] as (
      e: Evento,
    ) => Evento | null;
    return rutas.map((ruta) => {
      const evento: Evento = { type: "pageview", url: location.origin + ruta };
      return { ruta, evento, resultado: filtro(evento) };
    });
  }, [...PRIVADAS, ...PUBLICAS]);

  for (const { ruta, evento, resultado } of resultados) {
    if (PRIVADAS.includes(ruta)) {
      expect(resultado, `no debe medir ${ruta}`).toBeNull();
    } else {
      expect(resultado, `debe medir ${ruta}`).toEqual(evento);
    }
  }
});
