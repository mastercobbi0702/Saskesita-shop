/**
 * Parte 2 (0052) · E2E · «Corregir» en «Dirección de envío» del detalle del pedido: la administradora
 * corrige con motivo y el detalle, la bitácora y «Mi pedido» muestran lo nuevo; en contra entrega solo
 * Acapulco y uno de los 4 puntos; la auxiliar no ve «Corregir» y un pedido que ya salió tampoco. Corre
 * con la tienda apagada y con la suite encendida; el correo se prueba en corregir-envio.encendido.spec.ts.
 * Siembra por las RPC y limpia por MARCA. Se salta sin Supabase local o sin la sesión de admin.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { crearAdmin } from "./helpers/clientes";
import { abrirCorreccion, ENTREGA_NUEVA, llenarEntrega, zonaDireccion } from "./helpers/corregir-envio";
import { credencialesPresentes } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { pedir, sql, type PedidoCreado } from "./helpers/pedido-y-pago";
import { esperarRecarga } from "./helpers/recarga-panel";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

const FUERA_DE_ZONA =
  "La contra entrega solo es en Acapulco: para mandarlo a otra ciudad, cancela este pedido y que la clienta haga uno nuevo.";

async function pedido(metodo?: "contra_entrega"): Promise<PedidoCreado & { token: string }> {
  const v = await crearVariante({ precio: 480, stock: 3 });
  const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], metodo ? { metodo, cp: "39300" } : {});
  return { ...p, token: p.respuesta.token as string };
}

test.describe("E2E · Corregir los datos de entrega (Parte 2, 0052)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("la administradora corrige con motivo: el detalle, la bitácora y «Mi pedido» muestran lo nuevo", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const p = await pedido();
    await page.goto(`/panel/pedidos/${p.id}`);
    const zona = zonaDireccion(page);
    await abrirCorreccion(zona);
    await llenarEntrega(zona, ENTREGA_NUEVA);
    await esperarRecarga(page, () => zona.getByRole("button", { name: "Guardar datos de entrega" }).click());

    await expect(zona).toContainText("Ana Corregida");
    await expect(zona).toContainText("Av. Nueva 22");
    await expect(zona).toContainText("Chilpancingo, Guerrero");
    await expect(zona).toContainText("C.P. 39000");
    await expect(zona).toContainText("Tel. 7445551234");
    await expect(
      page.getByRole("region", { name: "Historial" }).getByRole("list", { name: "Bitácora" }).getByText("Corrigió los datos de entrega"),
    ).toBeVisible();
    const [fila] = await sql<{ telefono: string | null }>("select telefono from public.pedidos where id = $1", [p.id]);
    expect(fila.telefono).toBe("7445551234");

    const ctx = await nuevoContexto(browser);
    try {
      const clienta = await ctx.newPage();
      await clienta.goto(`/p/${p.token}`);
      await expect(clienta).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      const principal = clienta.getByRole("main");
      await expect(principal).toContainText("Ana Corregida");
      await expect(principal).toContainText("Chilpancingo · CP 39000");
    } finally {
      await ctx.close();
    }
  });

  test("contra entrega: fuera de Acapulco no se puede; con otro de los 4 puntos sí", async ({ page }) => {
    test.setTimeout(90_000);
    const p = await pedido("contra_entrega");
    await page.goto(`/panel/pedidos/${p.id}`);
    const zona = zonaDireccion(page);
    await abrirCorreccion(zona);
    await llenarEntrega(zona, { "Código postal": "39000", "Motivo de la corrección": "Cambió el punto de entrega" });
    await zona.getByLabel("Punto de entrega", { exact: true }).selectOption("Galerías Diana");
    await zona.getByRole("button", { name: "Guardar datos de entrega" }).click();
    await expect(zona).toContainText(FUERA_DE_ZONA);

    await llenarEntrega(zona, { "Código postal": "39350" });
    await esperarRecarga(page, () => zona.getByRole("button", { name: "Guardar datos de entrega" }).click());
    await expect(zona).toContainText("Punto de entrega: Galerías Diana");
    await expect(zona).toContainText("C.P. 39350");
  });

  test("la auxiliar ve la dirección pero no «Corregir»", async ({ browser }) => {
    test.setTimeout(90_000);
    const p = await pedido();
    const aux = await crearAdmin("auxiliar");
    const ctx = await nuevoContexto(browser);
    try {
      const pg = await ctx.newPage();
      await entrarPorPantalla(pg, aux.email, aux.password);
      await pg.goto(`/panel/pedidos/${p.id}`);
      const zona = zonaDireccion(pg);
      await expect(zona).toContainText("Calle de Prueba 1");
      await expect(zona.getByRole("button", { name: "Corregir", exact: true })).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });

  test("un pedido que ya salió no muestra «Corregir»", async ({ page }) => {
    const p = await pedido();
    // Sin triggers: solo se prepara el estado del caso (la misma conexión corre las 4 sentencias).
    await sql(
      `begin; set local session_replication_role = replica; update public.pedidos set estado = 'enviado' where id = '${p.id}'; commit;`,
    );
    await page.goto(`/panel/pedidos/${p.id}`);
    const zona = zonaDireccion(page);
    await expect(zona).toContainText("Calle de Prueba 1");
    await expect(zona.getByRole("button", { name: "Corregir", exact: true })).toHaveCount(0);
  });
});
