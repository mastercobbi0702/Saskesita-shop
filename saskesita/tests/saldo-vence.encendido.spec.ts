/**
 * B7-bis T3 · F6/5 (área 1 de la matriz): con la tienda encendida, 30 días antes de vencer el
 * saldo a favor le llega a la clienta «Tu saldo a favor vence pronto», una sola vez; el saldo que
 * vence más tarde y el que no caduca no avisan (Términos 11.3). El aviso lo encola
 * `programar_recordatorios()` (el job diario de pg_cron y el respaldo de /api/cron/liberar-reservas)
 * y lo saca de la bandeja la ruta real /api/avisos/procesar con la clave del cron (lo que hace
 * pg_net cada 5 minutos). El correo se lee del Mailpit de la pila (playwright.config.ts pone
 * CORREO_PRUEBA_MAILPIT con PRUEBA_ENCENDIDO=1 y sin clave de Resend).
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/saldo-vence.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "./fixtures";
import { crearUsuario } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { borrarCorreosPara, correosPara, esperarCorreo } from "./helpers/mailpit";
import { consultaPg } from "./helpers/pedido-confiable";
import { limpiarTodo } from "./helpers/siembra";

const ASUNTO = "Tu saldo a favor vence pronto";

/** «20 de enero de 2027», escrito aquí para no copiar la plantilla. */
const diaLargo = (yyyyMmDd: string) => {
  const [a, m, d] = yyyyMmDd.split("-").map(Number);
  const meses = [
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
  ];
  return `${d} de ${meses[m - 1]} de ${a}`;
};

/** Un saldo de `monto` de la clienta que vence en `dias` días (hora del Centro); null = no caduca. */
async function saldo(clienteId: string, monto: number, dias: number | null): Promise<{ id: string; expira: string | null }> {
  const [s] = await consultaPg<{ id: string }>(
    "insert into public.saldos_a_favor (cliente_id, monto, origen) values ($1, $2, 'otro') returning id",
    [clienteId, monto],
  );
  const [f] = await consultaPg<{ expira: string | null }>(
    `update public.saldos_a_favor
        set expira_en = case when $2::int is null then null
                             else (now() at time zone 'America/Mexico_City')::date + $2::int end
      where id = $1
  returning expira_en::text as expira`,
    [s.id, dias],
  );
  return { id: s.id, expira: f.expira };
}

/** Lo que hacen pg_cron (programar) y pg_net (la bandeja) en producción, en ese orden. */
async function correrProcesos(request: APIRequestContext): Promise<void> {
  await consultaPg("select public.programar_recordatorios()");
  const r = await request.post("/api/avisos/procesar", {
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
  });
  expect(r.status()).toBe(200);
}

test.describe("E2E · «Tu saldo a favor vence pronto» con la tienda encendida (B7-bis T3, F6/5)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  // Nunca correos reales: sin `RESEND_API_KEY=` (vacía) en la orden, el servidor de prueba tomaría
  // la clave del .env.local y la bandeja abierta mandaría correos de verdad.
  test.skip(
    process.env.RESEND_API_KEY !== "",
    "Pon RESEND_API_KEY= (vacía) en la orden: así los correos van al Mailpit de la pila y nunca salen de verdad.",
  );

  test.beforeAll(async () => {
    await encenderTienda();
  });
  test.afterAll(async () => {
    await consultaPg(
      "update public.configuracion set valor = valor || jsonb_build_object('pausado', true) where clave = 'avisos'",
    );
    await apagarTienda();
    await limpiarTodo();
  });

  test("sale una sola vez, 30 días antes; el que vence después y el que no caduca no avisan", async ({ request }) => {
    test.setTimeout(120_000);
    const clienta = await crearUsuario();
    await borrarCorreosPara(clienta.email);
    const pronto = await saldo(clienta.clienteId!, 150, 20);
    const lejos = await saldo(clienta.clienteId!, 80, 40);
    const nunca = await saldo(clienta.clienteId!, 60, null);
    expect(nunca.expira).toBeNull();

    // La bandeja, abierta solo mientras corre la prueba (encenderTienda la deja en pausa).
    await consultaPg(
      "update public.configuracion set valor = valor || jsonb_build_object('pausado', false) where clave = 'avisos'",
    );
    // Cada vuelta de la bandeja saca hasta 20 avisos: se repite hasta que sale el de la clienta.
    let texto = "";
    await expect
      .poll(
        async () => {
          await correrProcesos(request);
          texto = await esperarCorreo(clienta.email, ASUNTO, 2_000).catch(() => "");
          return texto !== "";
        },
        { timeout: 60_000, intervals: [1_000] },
      )
      .toBe(true);

    expect(texto).toContain(`Tienes $150.00 de saldo a favor que vence el ${diaLargo(pronto.expira!)}.`);
    expect(texto).toContain("Úsalo al pagar un pedido con tu sesión iniciada, marcando «Usar mi saldo a favor».");
    expect(texto).toMatch(/Abrir mi cuenta: https?:\/\/\S+\/cuenta\/preventas/);
    expect(texto).not.toContain("$80.00");
    expect(texto).not.toContain("$60.00");

    // Otro día de procesos: no vuelve a salir, y los otros dos saldos no se encolaron.
    await correrProcesos(request);
    await correrProcesos(request);
    expect((await correosPara(clienta.email)).filter((c) => c.Subject === ASUNTO)).toHaveLength(1);
    const avisos = await consultaPg<{ clave_idem: string; enviado: boolean }>(
      "select clave_idem, enviado_en is not null as enviado from public.avisos where clave_idem = any($1)",
      [[`saldo_vence:${pronto.id}`, `saldo_vence:${lejos.id}`, `saldo_vence:${nunca.id}`]],
    );
    expect(avisos).toEqual([{ clave_idem: `saldo_vence:${pronto.id}`, enviado: true }]);
  });
});
