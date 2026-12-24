/**
 * B5 T8 (B/PV-06; T&C 6.9): la sección «Plazo nuevo para pagar el saldo» del detalle del pedido.
 * Solo la ve la administradora; pide la causa y qué pasó (queda en la bitácora), confirma con el
 * diálogo del panel y llama a darPlazoNuevoPreventaAction. Sin renderer: el arnés de hooks.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** El fin del plazo nuevo que devuelve la BD: 26 dic 2026, fin del día en la hora del Centro. */
const VENCE = vi.hoisted(() => "2026-12-27T05:59:59.999Z");
vi.mock("react", async (o) => ({ ...(await o<typeof import("react")>()), ...(await import("./_arnes-react")).hooks }));
const dar = vi.hoisted(() =>
  vi.fn(
    async (_e: unknown) =>
      ({ ok: true, datos: { ok: true, resultado: "plazo_nuevo", vence_en: VENCE, revertida: false } }) as {
        ok: boolean;
        error?: string;
        datos?: {
          ok: true;
          resultado?: string;
          ya_aplicado?: boolean;
          monto?: number;
          vence_en?: string;
          revertida?: boolean;
        };
      },
  ),
);
vi.mock("@/lib/datos/acciones-preventa", () => ({ darPlazoNuevoPreventaAction: dar }));
const confirmar = vi.hoisted(() => vi.fn(async (_c: string | { texto: string; boton?: string }) => true));
vi.mock("@/app/panel/_componentes/confirmacion", () => ({ pedirConfirmacion: confirmar }));

import { MensajesAccion } from "@/app/panel/_componentes/accion-panel";
import { PlazoNuevoPreventa } from "@/app/panel/pedidos/[id]/_componentes/plazo-nuevo-preventa";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import { boton, buscar, esperar, montar, pulsar, reiniciar, texto } from "./_arnes-react";

type Props = Record<string, unknown>;
const props = (n: { props?: Props } | undefined) => n!.props!;
const error = (arbol: unknown) => props(buscar(arbol, (n) => n.type === MensajesAccion)[0]).error;

const recarga = vi.fn();
const guardado: Record<string, string> = {};
vi.stubGlobal("window", { location: { reload: recarga } });
// El aviso se guarda empaquetado con el origen del documento (aviso-guardado.ts): aquí importa su texto.
vi.stubGlobal("sessionStorage", { setItem: (k: string, v: string) => (guardado[k] = JSON.parse(v).t) });

const PEDIDO = "66666666-6666-4666-8666-666666666666";
const NOTA = "El sitio no le dejó subir su comprobante";
const seccion = (extra: Partial<{ esAdministradora: boolean; conPena: boolean }> = {}) =>
  montar(PlazoNuevoPreventa, { pedidoId: PEDIDO, esAdministradora: true, conPena: false, ...extra });
const radio = (arbol: unknown, valor: string) =>
  buscar(arbol, (n) => n.type === "input" && props(n).type === "radio" && props(n).value === valor)[0];
const nota = (arbol: unknown) => buscar(arbol, (n) => n.type === "textarea")[0];

beforeEach(() => {
  reiniciar();
  dar.mockClear();
  confirmar.mockClear();
  recarga.mockClear();
});
afterEach(() => esperar());

describe("PlazoNuevoPreventa (B5 T8)", () => {
  it("con conPena=false muestra la sección, las dos causas, qué pasó y «Dar plazo nuevo y avisarle»", () => {
    const a = seccion();
    const t = texto(a);
    expect(buscar(a, (n) => n.type === "h2").map(texto)).toEqual(["Plazo nuevo para pagar el saldo"]);
    expect(t).toContain(
      "Úsalo solo si la clienta no pudo pagar ni cancelar por una falla nuestra (por ejemplo, el sitio no le dejó subir su comprobante) o por caso fortuito o fuerza mayor (cláusula 6.9). No se aplica la pena: tiene 7 días desde hoy, más 3 de gracia, y le avisamos por correo. Si la pena ya se aplicó y la pieza ya no está, le ofrecemos devolverle todo lo que adelantó.",
    );
    expect(t).toContain("Falla nuestra");
    expect(t).toContain("Caso fortuito o fuerza mayor");
    expect(t).toContain("¿Qué pasó? (queda en la bitácora)");
    expect(props(radio(a, "falla_nuestra")).checked).toBe(true);
    expect(props(radio(a, "fuerza_mayor")).checked).toBe(false);
    expect(props(nota(a)).maxLength).toBe(500);
    expect(boton(a, "Dar plazo nuevo y avisarle")).toBeDefined();
  });

  it("sin esAdministradora no se muestra", () => {
    expect(seccion({ esAdministradora: false })).toBeNull();
  });

  it("sin nota (menos de 5 letras) no llama la acción y dice qué falta", async () => {
    let a = seccion();
    (props(nota(a)).onChange as (e: unknown) => void)({ target: { value: " abc " } });
    a = seccion();
    pulsar(a, "Dar plazo nuevo y avisarle");
    await esperar();
    a = seccion();
    expect(error(a)).toBe("Escribe qué pasó (mínimo 5 letras): queda en la bitácora.");
    expect(confirmar).not.toHaveBeenCalled();
    expect(dar).not.toHaveBeenCalled();
  });

  it("cuenta letras como la BD (char_length): tres emojis no llegan a 5 aunque JS cuente 6", async () => {
    let a = seccion();
    (props(nota(a)).onChange as (e: unknown) => void)({ target: { value: "😀😀😀" } });
    a = seccion();
    pulsar(a, "Dar plazo nuevo y avisarle");
    await esperar();
    a = seccion();
    expect(error(a)).toBe("Escribe qué pasó (mínimo 5 letras): queda en la bitácora.");
    expect(dar).not.toHaveBeenCalled();
  });

  it("con la causa y la nota, confirma y llama la acción; tras la recarga anuncia lo que pasó", async () => {
    let a = seccion();
    (props(radio(a, "fuerza_mayor")).onChange as () => void)();
    (props(nota(a)).onChange as (e: unknown) => void)({ target: { value: `  ${NOTA}  ` } });
    a = seccion();
    expect(props(radio(a, "fuerza_mayor")).checked).toBe(true);
    pulsar(a, "Dar plazo nuevo y avisarle");
    await esperar();
    await esperar();
    expect(confirmar).toHaveBeenCalledWith({
      texto: "Se le da un plazo nuevo de 7 días, más 3 de gracia, y se le avisa por correo. Queda en la bitácora con tu nota.",
      boton: "Sí, dar plazo nuevo",
    });
    expect(dar).toHaveBeenCalledWith({ pedidoId: PEDIDO, causa: "fuerza_mayor", nota: NOTA });
    expect(recarga).toHaveBeenCalledOnce();
    // B5-bis T16 (1): dice hasta qué fecha tiene el plazo nuevo.
    expect(fechaHoraPanel(VENCE)).toBe("26 dic 2026, 11:59 p.m.");
    expect(Object.values(guardado).at(-1)).toBe(
      "Listo: tiene plazo nuevo hasta el 26 dic 2026, 11:59 p.m. y se le avisó por correo.",
    );
  });

  it("con la pena ya aplicada (conPena) la confirmación dice que se revierte o se devuelve lo adelantado", async () => {
    let a = seccion({ conPena: true });
    expect(texto(a)).toContain(
      "Su preventa ya se canceló por no liquidar a tiempo: si la pieza sigue en la tienda, se revierte la pena y se le vuelve a apartar.",
    );
    (props(nota(a)).onChange as (e: unknown) => void)({ target: { value: NOTA } });
    a = seccion({ conPena: true });
    pulsar(a, "Dar plazo nuevo y avisarle");
    await esperar();
    await esperar();
    expect((confirmar.mock.calls[0][0] as { texto: string }).texto).toBe(
      "Se revierte la pena: si la pieza sigue en la tienda, se le vuelve a apartar y tiene un plazo nuevo de 7 días, más 3 de gracia; si no, le ofrecemos devolverle todo lo que adelantó. Se le avisa por correo y queda en la bitácora con tu nota.",
    );
    expect(dar).toHaveBeenCalledWith({ pedidoId: PEDIDO, causa: "falla_nuestra", nota: NOTA });
  });

  it("si su plazo ya terminaba después, lo anuncia sin decir que se le avisó", async () => {
    dar.mockResolvedValueOnce({ ok: true, datos: { ok: true, resultado: "sin_cambio" } });
    let a = seccion();
    (props(nota(a)).onChange as (e: unknown) => void)({ target: { value: NOTA } });
    a = seccion();
    pulsar(a, "Dar plazo nuevo y avisarle");
    await esperar();
    await esperar();
    expect(Object.values(guardado).at(-1)).toBe(
      "Su plazo ya terminaba después del plazo nuevo: no se cambió nada ni se le avisó.",
    );
  });

  /** Da el plazo con la respuesta `datos` de la BD y devuelve lo que se anuncia tras la recarga. */
  async function anunciado(datos: {
    ok: true;
    resultado?: string;
    ya_aplicado?: boolean;
    monto?: number;
    vence_en?: string;
    revertida?: boolean;
    sin_pieza?: boolean;
    motivo?: string;
  }) {
    dar.mockResolvedValueOnce({ ok: true, datos });
    let a = seccion({ conPena: true });
    (props(nota(a)).onChange as (e: unknown) => void)({ target: { value: NOTA } });
    a = seccion({ conPena: true });
    pulsar(a, "Dar plazo nuevo y avisarle");
    await esperar();
    await esperar();
    return Object.values(guardado).at(-1);
  }

  it("si ya se le había ofrecido devolver lo adelantado (ya_aplicado), dice que no cambió nada", async () => {
    expect(await anunciado({ ok: true, ya_aplicado: true })).toBe(
      "Ya se le había ofrecido devolverle lo que adelantó: no cambió nada.",
    );
  });

  it("sin pieza y sin nada que devolverle (monto 0) no dice que le ofrecimos devolverle algo", async () => {
    expect(await anunciado({ ok: true, resultado: "devuelto", monto: 0 })).toBe(
      "La pieza ya no estaba y no quedaba nada por devolverle (lo que adelantó ya se le había devuelto u ofrecido): no se le mandó correo.",
    );
  });

  // B5-bis T16 (1): el aviso tras la recarga dice lo que de verdad pasó.
  it("con la pena revertida dice que se le volvió a apartar la pieza y hasta qué fecha tiene el plazo nuevo", async () => {
    expect(await anunciado({ ok: true, resultado: "plazo_nuevo", vence_en: VENCE, revertida: true })).toBe(
      "Listo: se revirtió la pena y se le volvió a apartar la pieza. Tiene plazo nuevo hasta el 26 dic 2026, 11:59 p.m. y se le avisó por correo.",
    );
  });

  it("sin la pieza dice que ya no estaba y cuánto se le ofreció devolver", async () => {
    expect(await anunciado({ ok: true, resultado: "devuelto", monto: 150 })).toBe(
      "La pieza ya no estaba: no se aplica la pena y se le ofreció devolverle $150.00 de lo que adelantó. Se le avisó por correo para que elija reembolso o saldo a favor.",
    );
  });

  // B6 T10 (8): «La pieza ya no estaba» solo si la BD revisó el inventario (sin_pieza); si no, el motivo real.
  it("devuelto sin revisar la pieza: dice por qué (saldo ya registrado, lo recibido ya devuelto, sin reversa)", async () => {
    expect(
      await anunciado({ ok: true, resultado: "devuelto", monto: 150, sin_pieza: true, motivo: "sin_pieza" }),
    ).toBe(
      "La pieza ya no estaba: no se aplica la pena y se le ofreció devolverle $150.00 de lo que adelantó. Se le avisó por correo para que elija reembolso o saldo a favor.",
    );
    expect(
      await anunciado({ ok: true, resultado: "devuelto", monto: 150, sin_pieza: false, motivo: "saldo_registrado" }),
    ).toBe(
      "Su saldo ya estaba registrado con «Registrar el pago y compensar»: no se aplica la pena y se le ofreció devolverle $150.00 de lo que adelantó. Se le avisó por correo para que elija reembolso o saldo a favor.",
    );
    expect(
      await anunciado({ ok: true, resultado: "devuelto", monto: 500, sin_pieza: false, motivo: "recibido_devuelto" }),
    ).toBe(
      "Lo que llegó de su saldo ya se le había devuelto: no se aplica la pena y se le ofreció devolverle $500.00 de lo que adelantó. Se le avisó por correo para que elija reembolso o saldo a favor.",
    );
    expect(
      await anunciado({ ok: true, resultado: "devuelto", monto: 0, sin_pieza: false, motivo: "sin_reversa" }),
    ).toBe(
      "No se pudo reabrir su plazo y no quedaba nada por devolverle (lo que adelantó ya se le había devuelto u ofrecido): no se le mandó correo.",
    );
  });

  it("plazo nuevo sin fecha en la respuesta: el aviso general", async () => {
    expect(await anunciado({ ok: true, resultado: "plazo_nuevo" })).toBe(
      "Listo: si la pieza seguía en la tienda tiene plazo nuevo; si no, le ofrecimos devolverle lo que adelantó.",
    );
  });

  it("un error de la BD se queda a la vista, sin recargar", async () => {
    dar.mockResolvedValueOnce({ ok: false, error: "A este pedido no se le aplicó la pena: no hay nada que revertir." });
    let a = seccion({ conPena: true });
    (props(nota(a)).onChange as (e: unknown) => void)({ target: { value: NOTA } });
    a = seccion({ conPena: true });
    pulsar(a, "Dar plazo nuevo y avisarle");
    await esperar();
    await esperar();
    a = seccion({ conPena: true });
    expect(error(a)).toBe("A este pedido no se le aplicó la pena: no hay nada que revertir.");
    expect(recarga).not.toHaveBeenCalled();
  });
});
