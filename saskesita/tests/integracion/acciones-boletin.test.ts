/**
 * B6 T2 · `suscribirBoletinAction` contra la Supabase local, con los dobles de 3g
 * (next/headers y cliente admin), igual que `acciones-avisame.test.ts`: desde la
 * 0050 la RPC `suscribir_boletin` solo la llama el servidor, así que la acción
 * revisa el origen, la bandera de la tienda (S21: sin la tienda encendida no hay
 * Aviso de privacidad y no se recogen correos), un límite por IP y otro por
 * correo, y apunta sin revelar si el correo ya estaba.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", async () => (await import("../helpers/acciones-servidor")).moduloHeaders);
vi.mock("@/lib/supabase/admin", async () => (await import("../helpers/acciones-servidor")).moduloAdmin);
// La bandera de la fase 3 la decide cada prueba: la de la base local no se toca (S21).
const tienda = vi.hoisted(() => ({ activo: true }));
vi.mock("@/lib/datos/config-publica", () => ({
  obtenerConfigCheckout: async () => ({ pedidoConfiableActivo: tienda.activo }),
}));

import { suscribirBoletinAction } from "@/lib/datos/acciones-boletin";
import { estado, reiniciar } from "../helpers/acciones-servidor";
import { admin } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { consultaPg } from "../helpers/pedido-confiable";

function datos(correo: string): FormData {
  const f = new FormData();
  f.set("correo", correo);
  return f;
}

const filas = (correo: string) =>
  consultaPg("select baja_token from public.suscriptores where email = $1", [correo]);

describe.skipIf(!credencialesPresentes())("Integración · suscribirBoletinAction", () => {
  beforeEach(() => {
    reiniciar();
    tienda.activo = true;
  });
  afterAll(async () => {
    await admin().from("suscriptores").delete().like("email", `${MARCA}-%`);
  });

  it("apunta el correo normalizado y responde igual la segunda vez, con una sola fila", async () => {
    const correo = `${MARCA}-alta@saskesita.test`;
    const f = datos(`  ${correo.toUpperCase()} `);
    expect(await suscribirBoletinAction({}, f)).toEqual({ ok: true });
    reiniciar();
    expect(await suscribirBoletinAction({}, f)).toEqual({ ok: true });
    const r = await filas(correo);
    expect(r).toHaveLength(1);
    expect(r[0].baja_token).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("correo inválido: «Escribe un correo válido.» y sin fila", async () => {
    expect(await suscribirBoletinAction({}, datos("nada"))).toEqual({
      error: "Escribe un correo válido.",
    });
    expect(await suscribirBoletinAction({}, datos(`${MARCA}-sin-tld@invalido`))).toEqual({
      error: "Escribe un correo válido.",
    });
    expect(await filas(`${MARCA}-sin-tld@invalido`)).toHaveLength(0);
  });

  it("con otro origen no apunta a nadie", async () => {
    estado.cabeceras.set("origin", "https://otro.example");
    const correo = `${MARCA}-origen@saskesita.test`;
    expect(await suscribirBoletinAction({}, datos(correo))).toEqual({
      error: "No pudimos suscribirte. Recarga la página e inténtalo de nuevo.",
    });
    expect(await filas(correo)).toHaveLength(0);
  });

  it("con la tienda apagada no apunta a nadie (S21: sin aviso de privacidad no se recogen correos)", async () => {
    tienda.activo = false;
    const correo = `${MARCA}-apagada@saskesita.test`;
    expect(await suscribirBoletinAction({}, datos(correo))).toEqual({
      error: "El boletín todavía no está disponible.",
    });
    expect(await filas(correo)).toHaveLength(0);
  });

  it("limita por correo: la cuarta alta del mismo correo en el día ya no entra (aunque cambie la IP)", async () => {
    const correo = `${MARCA}-limite@saskesita.test`;
    for (let i = 0; i < 3; i++) {
      reiniciar();
      expect(await suscribirBoletinAction({}, datos(correo))).toEqual({ ok: true });
    }
    reiniciar();
    expect(await suscribirBoletinAction({}, datos(correo))).toEqual({
      error: "Hiciste muchos intentos. Espera un rato y vuelve a intentarlo.",
    });
  });

  it("limita por IP: la undécima alta desde la misma IP en la hora ya no entra", async () => {
    for (let i = 0; i < 10; i++) {
      expect(await suscribirBoletinAction({}, datos(`${MARCA}-ip${i}@saskesita.test`))).toEqual({ ok: true });
    }
    expect(await suscribirBoletinAction({}, datos(`${MARCA}-ip10@saskesita.test`))).toEqual({
      error: "Hiciste muchos intentos. Espera un rato y vuelve a intentarlo.",
    });
    expect(await filas(`${MARCA}-ip10@saskesita.test`)).toHaveLength(0);
  });
});
