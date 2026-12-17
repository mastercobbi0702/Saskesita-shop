/**
 * E2E · acceso a «Mi cuenta» (B1) contra la Supabase LOCAL.
 *
 * T2 (H-B1-N1; F8/6, F6/1): con las políticas del personal (0045 §1) la RLS ya
 * no basta para «Mi cuenta». La administradora que abre /cuenta debe ver solo
 * lo suyo: ni los pedidos ni el saldo a favor de las clientas.
 *
 * F5/7 (caracterización, T&C 11.4): el pedido hecho como invitada NO aparece
 * en /cuenta al crear después la cuenta con el mismo correo; ese pedido se
 * maneja por su enlace.
 *
 * T8 (F1/3, F1/4, PANT-AUTH/1): el registro por la pantalla llega a /cuenta
 * con la ficha de clienta; con un correo ya registrado sale el mensaje con la
 * pista de Google y el nombre y el correo no se borran.
 *
 * Cada prueba crea sus propias cuentas (MARCA), entra por la pantalla con su
 * propia IP (`nuevoContexto`) y `limpiarTodo` borra todo al final.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin, crearAdmin, crearUsuario } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { crearPedidoPrueba } from "./helpers/pedido-confiable";
import { pedir } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.describe("E2E · Acceso a Mi cuenta", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("La administradora en Mi cuenta solo ve lo suyo", async ({ browser }) => {
    // Otra clienta con un pedido y saldo a favor disponible.
    const amiga = await crearUsuario();
    const ajeno = await crearPedidoPrueba({ cliente: amiga });
    const saldo = await admin()
      .from("saldos_a_favor")
      .insert({ cliente_id: amiga.clienteId, monto: 120, origen: "otro" });
    expect(saldo.error).toBeNull();

    // Una administradora nueva, con nombre en su ficha de clienta.
    const jefa = await crearAdmin();
    const ficha = await admin()
      .from("clientes")
      .update({ nombre: "Jefa de Prueba" })
      .eq("id", jefa.clienteId!);
    expect(ficha.error).toBeNull();

    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await entrarPorPantalla(page, jefa.email, jefa.password);

      await page.goto("/cuenta");
      await expect(page.getByText("Hola, Jefa de Prueba")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Aún no tienes pedidos" })).toBeVisible();
      await expect(page.getByText(ajeno.numero)).toHaveCount(0);

      await page.goto("/cuenta/preventas");
      const tarjeta = page.getByText("Saldo a favor disponible").locator("..");
      await expect(tarjeta).toContainText("$0.00");
    } finally {
      await contexto.close();
    }
  });

  test("El pedido de invitada no aparece al crear la cuenta con su correo (F5/7, T&C 11.4)", async ({ browser }) => {
    const email = `${MARCA}-invitada-f57@saskesita.test`;
    const password = "Prueba1234!";
    const v = await crearVariante({ precio: 250, stock: 3 });
    const deInvitada = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { email });

    const { error } = await admin().auth.admin.createUser({ email, password, email_confirm: true });
    expect(error).toBeNull();

    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await entrarPorPantalla(page, email, password);
      await page.goto("/cuenta");
      await expect(page.getByRole("heading", { name: "Aún no tienes pedidos" })).toBeVisible();
      await expect(page.getByText(deInvitada.numero)).toHaveCount(0);
    } finally {
      await contexto.close();
    }
  });

  test("Contraseña equivocada: mensaje claro y el correo no se borra (F2/4, T7)", async ({ browser }) => {
    const clienta = await crearUsuario();
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await page.goto("/login");
      const correo = page.getByRole("textbox", { name: "Correo" });
      await correo.fill(clienta.email);
      await page.getByRole("textbox", { name: "Contraseña" }).fill("NoEsLaBuena9!");
      await page.getByRole("button", { name: "Iniciar sesión" }).click();

      await expect(
        page.getByRole("main").getByRole("alert").filter({ hasText: /\S/ }),
      ).toHaveText("Correo o contraseña incorrectos.");
      await expect(correo).toHaveValue(clienta.email);
      await expect(page).toHaveURL(/\/login$/);
    } finally {
      await contexto.close();
    }
  });

  test("Enlace vencido o ya usado: /login lo explica y lleva a /recuperar (F1/7, F3/4, T7)", async ({ browser }) => {
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      // Un enlace de recuperación que ya no sirve: el callback manda a /login?error=auth.
      await page.goto("/auth/callback?token_hash=vencido-o-usado&type=recovery");
      await expect(page).toHaveURL(/\/login\?error=auth$/);

      const aviso = page.getByRole("main").getByRole("alert").filter({ hasText: /\S/ });
      await expect(aviso).toHaveText(
        "El enlace que abriste ya no sirve: venció o ya se usó. Pide uno nuevo en «¿Olvidaste tu contraseña?» o inicia sesión.",
      );
      await expect(aviso.getByRole("link", { name: "¿Olvidaste tu contraseña?" })).toHaveAttribute(
        "href",
        "/recuperar",
      );
    } finally {
      await contexto.close();
    }
  });

  test("Registro por la pantalla: llega a /cuenta con su ficha de clienta (F1/3, PANT-AUTH/1, T8)", async ({ browser }) => {
    const correo = `${MARCA}-reg-${Date.now().toString(36)}@saskesita.test`;
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await page.goto("/registro");
      await page.getByRole("textbox", { name: "Nombre" }).fill("Ana Prueba");
      await page.getByRole("textbox", { name: "Correo" }).fill(correo);
      await page.getByRole("textbox", { name: "Contraseña" }).fill("Prueba1234!");
      await page.getByRole("checkbox", { name: /He leído y acepto/ }).check();
      await page.getByRole("button", { name: "Crear cuenta" }).click();

      await expect(page).toHaveURL(/\/cuenta$/);
      await expect(page.getByText("Hola, Ana")).toBeVisible();

      const { data, error } = await admin()
        .from("clientes")
        .select("nombre, proveedor_login")
        .eq("email", correo)
        .single();
      expect(error).toBeNull();
      expect(data).toEqual({ nombre: "Ana Prueba", proveedor_login: "email" });
    } finally {
      await contexto.close();
    }
  });

  test("Correo ya registrado: mensaje con la pista de Google y no se borra lo escrito (F1/4, T8)", async ({ browser }) => {
    const yaExiste = await crearUsuario();
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await page.goto("/registro");
      const nombre = page.getByRole("textbox", { name: "Nombre" });
      const correo = page.getByRole("textbox", { name: "Correo" });
      await nombre.fill("Ana Prueba");
      await correo.fill(yaExiste.email);
      await page.getByRole("textbox", { name: "Contraseña" }).fill("Prueba1234!");
      await page.getByRole("checkbox", { name: /He leído y acepto/ }).check();
      await page.getByRole("button", { name: "Crear cuenta" }).click();

      await expect(
        page.getByRole("main").getByRole("alert").filter({ hasText: /\S/ }),
      ).toHaveText(
        "Ese correo ya está registrado. Inicia sesión o recupera tu contraseña. Si te registraste con Google, usa «Continuar con Google».",
      );
      await expect(nombre).toHaveValue("Ana Prueba");
      await expect(correo).toHaveValue(yaExiste.email);
      await expect(page).toHaveURL(/\/registro$/);
    } finally {
      await contexto.close();
    }
  });
});
