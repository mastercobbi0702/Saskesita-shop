/**
 * Fase 4 · `avisameAction` contra la Supabase local, con los dobles de 3g
 * (next/headers y cliente admin): valida, revisa el origen y la bandera de la
 * tienda, limita por correo y apunta sin revelar si ya estaba.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", async () => (await import("../helpers/acciones-servidor")).moduloHeaders);
vi.mock("@/lib/supabase/admin", async () => (await import("../helpers/acciones-servidor")).moduloAdmin);
// La bandera de la fase 3 la decide cada prueba: la de la base local no se toca (S21).
const tienda = vi.hoisted(() => ({ activo: true }));
vi.mock("@/lib/datos/config-publica", () => ({
  obtenerConfigCheckout: async () => ({ pedidoConfiableActivo: tienda.activo }),
}));

import { avisameAction } from "@/lib/datos/acciones-avisame";
import { estado, reiniciar } from "../helpers/acciones-servidor";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { consultaPg } from "../helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "../helpers/siembra";

function datos(campos: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
}

describe.skipIf(!credencialesPresentes())("Integración · avisameAction", () => {
  let agotada = "";
  beforeAll(async () => {
    agotada = (await crearVariante({ precio: 200, stock: 0 })).varianteId;
  });
  beforeEach(() => {
    reiniciar();
    tienda.activo = true;
  });
  afterAll(async () => {
    await limpiarTodo();
  });

  it("apunta a la clienta y responde igual la segunda vez", async () => {
    const correo = `${MARCA}-accion@saskesita.test`;
    const f = datos({ tipo: "reposicion", objetivo: agotada, correo: correo.toUpperCase() });
    expect(await avisameAction({}, f)).toEqual({ ok: true });
    expect(await avisameAction({}, f)).toEqual({ ok: true });
    expect(await consultaPg("select 1 from public.avisame where email = $1", [correo])).toHaveLength(1);
  });

  it("rechaza correo, tipo u objetivo inválidos", async () => {
    const correo = `${MARCA}-x@saskesita.test`;
    expect(await avisameAction({}, datos({ tipo: "reposicion", objetivo: agotada, correo: "nada" }))).toEqual({
      error: "Escribe un correo válido.",
    });
    expect(await avisameAction({}, datos({ tipo: "otro", objetivo: agotada, correo }))).toEqual({
      error: "No pudimos identificar el producto.",
    });
    expect(await avisameAction({}, datos({ tipo: "reposicion", objetivo: "1; drop", correo }))).toEqual({
      error: "No pudimos identificar el producto.",
    });
  });

  it("con otro origen no apunta a nadie", async () => {
    estado.cabeceras.set("origin", "https://otro.example");
    const correo = `${MARCA}-origen@saskesita.test`;
    const r = await avisameAction({}, datos({ tipo: "reposicion", objetivo: agotada, correo }));
    expect(r.error).toMatch(/Recarga la página/);
    expect(await consultaPg("select 1 from public.avisame where email = $1", [correo])).toHaveLength(0);
  });

  it("con la tienda apagada no apunta a nadie (S21: sin aviso de privacidad no se recogen correos)", async () => {
    tienda.activo = false;
    const correo = `${MARCA}-apagada@saskesita.test`;
    const r = await avisameAction({}, datos({ tipo: "reposicion", objetivo: agotada, correo }));
    expect(r.error).toMatch(/todavía no está disponible/);
    expect(await consultaPg("select 1 from public.avisame where email = $1", [correo])).toHaveLength(0);
  });

  it("limita por correo: la sexta vez en el día ya no entra", async () => {
    const correo = `${MARCA}-limite@saskesita.test`;
    for (let i = 0; i < 5; i++) {
      reiniciar();
      expect((await avisameAction({}, datos({ tipo: "reposicion", objetivo: agotada, correo }))).ok).toBe(true);
    }
    reiniciar();
    const r = await avisameAction({}, datos({ tipo: "reposicion", objetivo: agotada, correo }));
    expect(r.error).toMatch(/muchos intentos/);
  });
});
