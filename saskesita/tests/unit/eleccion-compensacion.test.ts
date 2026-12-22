/**
 * B4-bis T17 (n.º 1; T&C 9.4): en «Mi pedido», la CLABE de una bonificación se pide «para enviarte tu
 * bonificación», no «el reembolso». Sin renderer: el componente corre con el arnés de hooks de
 * `_arnes-react.ts` para elegir la transferencia y ver la casilla y el aviso de consentimiento.
 * Revisión de B7 T8: elegir, pasar el saldo a favor a su cuenta (B7 T5) y «Prefiero saldo a favor»
 * (B4 T7) SIEMPRE recargan «Mi pedido»: la elección cambia otras partes de la página (lo que pide de
 * un pago incompleto, el saldo por liquidar, renglones cancelados) y el «Listo» del saldo a favor lo
 * pinta «Lo que sigue» desde la base («Pasamos $… a tu saldo a favor.»).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (o) => ({ ...(await o<typeof import("react")>()), ...(await import("./_arnes-react")).hooks }));
const refrescar = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: refrescar }) }));
vi.mock("next/link", () => ({ default: () => null }));
vi.mock("@/lib/datos/acciones-mi-pedido", () => ({
  elegirCompensacionAction: vi.fn(),
  pedirCodigoConfirmacionAction: vi.fn(),
  reclamarCreditoAction: vi.fn(),
}));

import { CambiarASaldo } from "@/components/pedido/CambiarASaldo";
import { ConfirmarConCodigo } from "@/components/pedido/ConfirmarConCodigo";
import { EleccionCompensacion } from "@/components/pedido/EleccionCompensacion";
import { elegirCompensacionAction, pedirCodigoConfirmacionAction, reclamarCreditoAction } from "@/lib/datos/acciones-mi-pedido";
import type { CompensacionMiPedido } from "@/lib/mi-pedido/tipos";
import { buscar, esperar, montar, pulsar, reiniciar, texto } from "./_arnes-react";

type Props = Record<string, unknown>;
const props = (n: { props?: Props } | undefined) => n!.props!;

const comp = (extra: Partial<CompensacionMiPedido> = {}): CompensacionMiPedido => ({
  id: "c1", causa: "bonificacion", monto_de_pago: 100, monto_de_saldo: 0, bono_pct: 0,
  opciones: ["reembolso", "credito"], estado: "esperando_eleccion", requiere_codigo: true,
  requiere_sesion: false, sin_caducidad: false, reembolso_por: "transferencia", ...extra,
});
const p = (c: CompensacionMiPedido) => ({
  numero: "SK-01023", c, porSesion: false, haySesion: false, activo: true, consentimientoClabe: true,
});

/** Elige la transferencia y llena la CLABE, el titular y el banco; devuelve el árbol. */
function conTransferencia(c: CompensacionMiPedido) {
  let a = montar(EleccionCompensacion, p(c));
  const radio = buscar(a, (n) => n.type === "input" && props(n).type === "radio" && props(n).value === "reembolso")[0];
  (props(radio).onChange as () => void)();
  a = montar(EleccionCompensacion, p(c));
  const campos = buscar(a, (n) => n.type === "input" && props(n).type !== "radio" && props(n).type !== "checkbox");
  for (const [i, v] of ["012180001234567899", "Ana Pérez", "BBVA"].entries())
    (props(campos[i]).onChange as (e: unknown) => void)({ target: { value: v } });
  return montar(EleccionCompensacion, p(c));
}

beforeEach(() => {
  reiniciar();
  refrescar.mockClear();
});

describe("EleccionCompensacion · la CLABE de una bonificación (B4-bis T17)", () => {
  it("la casilla dice «para enviarme esta bonificación», no «este reembolso»", () => {
    const t = texto(conTransferencia(comp()));
    expect(t).toContain("solo para enviarme esta bonificación");
    expect(t).not.toContain("reembolso");
  });

  it("sin la casilla, el aviso dice «Para enviarte tu bonificación…»", async () => {
    const a = conTransferencia(comp());
    (props(buscar(a, (n) => n.type === "form")[0]).onSubmit as (e: unknown) => void)({ preventDefault: vi.fn() });
    await esperar();
    expect(texto(montar(EleccionCompensacion, p(comp())))).toContain(
      "Para enviarte tu bonificación necesitamos tu consentimiento para usar tu CLABE.",
    );
  });

  it("en un reembolso sigue diciendo «este reembolso»", async () => {
    const c = comp({ causa: "revocacion" });
    const a = conTransferencia(c);
    expect(texto(a)).toContain("solo para enviarme este reembolso");
    (props(buscar(a, (n) => n.type === "form")[0]).onSubmit as (e: unknown) => void)({ preventDefault: vi.fn() });
    await esperar();
    expect(texto(montar(EleccionCompensacion, p(c)))).toContain(
      "Para enviarte el reembolso necesitamos tu consentimiento para usar tu CLABE.",
    );
  });
});

describe("EleccionCompensacion · pasar el saldo a favor a su cuenta (B7 T5; revisión de T8)", () => {
  it("recarga: el «Listo» lo pinta «Lo que sigue» desde la base, junto con lo que ya no aplica de su pago", async () => {
    // Tras reclamarlo, la compensación queda en `credito_emitido` y esta tarjeta ya no sale. Sin recargar,
    // el resto de «Mi pedido» se quedaba con los datos de antes: en un `pago_incompleto` seguía pidiendo
    // «Sube el comprobante del resto … reactivamos tu pedido» (RECIBIDO_YA_DEVUELTO, B4 T14). Recarga y
    // «Lo que sigue» dice «Pasamos $… a tu saldo a favor.» (tests/unit/lo-que-sigue-acciones.test.ts).
    vi.mocked(pedirCodigoConfirmacionAction).mockResolvedValue({ ok: true, monto: 100, clabeUltimos4: null });
    vi.mocked(reclamarCreditoAction).mockResolvedValue({ ok: true, monto: 100 });
    const c = comp({ causa: "pago_incompleto", estado: "credito_pendiente_cuenta" });
    const [hijo] = buscar(montar(EleccionCompensacion, { ...p(c), haySesion: true }), (n) => n.type === ConfirmarConCodigo);
    const pc = props(hijo) as Parameters<typeof ConfirmarConCodigo>[0];

    reiniciar();
    pulsar(montar(ConfirmarConCodigo, pc), "Pasar el saldo a favor a mi cuenta");
    await esperar();
    const campo = buscar(montar(ConfirmarConCodigo, pc), (n) => n.type === "input")[0];
    (props(campo).onChange as (e: unknown) => void)({ target: { value: "123456" } });
    const form = buscar(montar(ConfirmarConCodigo, pc), (n) => n.type === "form")[0];
    (props(form).onSubmit as (e: unknown) => void)({ preventDefault: vi.fn() });
    await esperar();

    expect(reclamarCreditoAction).toHaveBeenCalledWith("c1", "123456");
    expect(texto(montar(ConfirmarConCodigo, pc))).toContain("Listo: el saldo a favor ya está en tu cuenta.");
    expect(refrescar).toHaveBeenCalledTimes(1);
  });
});

describe("EleccionCompensacion · elegir siempre recarga «Mi pedido» (revisión de T8)", () => {
  /** Elige `opcion` con la sesión de la dueña del pedido (sin código) y envía; devuelve el texto final. */
  async function elegir(c: CompensacionMiPedido, opcion: string, estado: string) {
    vi.mocked(elegirCompensacionAction).mockResolvedValue({ ok: true, estado });
    const props_ = { ...p(c), porSesion: true, haySesion: true };
    const radio = buscar(
      montar(EleccionCompensacion, props_),
      (n) => n.type === "input" && props(n).type === "radio" && props(n).value === opcion,
    )[0];
    (props(radio).onChange as () => void)();
    const form = buscar(montar(EleccionCompensacion, props_), (n) => n.type === "form")[0];
    (props(form).onSubmit as (e: unknown) => void)({ preventDefault: vi.fn() });
    await esperar();
    expect(elegirCompensacionAction).toHaveBeenCalledWith("SK-01023", "c1", opcion, null, null, null, null);
    return texto(montar(EleccionCompensacion, props_));
  }

  // elegir_compensacion no revalida nada: lo que cambia en la base solo llega a la pantalla con la recarga.
  it("lo recibido de un pago incompleto como saldo a favor (credito_emitido): recarga", async () => {
    // Si no, «Lo que sigue» seguía diciendo «Sube el comprobante del resto … reactivamos tu pedido» con el
    // control para subir, y aprobar_revision ya no lo reactiva (RECIBIDO_YA_DEVUELTO): ese dinero se devuelve.
    const c = comp({ causa: "pago_incompleto", monto_de_pago: 950, opciones: ["reembolso", "credito"] });
    expect(await elegir(c, "credito", "credito_emitido")).toContain("Listo, registramos tu elección.");
    expect(refrescar).toHaveBeenCalledTimes(1);
  });

  it("el saldo a favor de un retraso (credito_emitido): recarga (cancela renglones o el pedido y puede ofrecer el envío)", async () => {
    const c = comp({ causa: "retraso", bono_pct: 10, opciones: ["reembolso", "credito", "efectivo", "esperar"] });
    await elegir(c, "credito", "credito_emitido");
    expect(refrescar).toHaveBeenCalledTimes(1);
  });

  it("«Prefiero esperar» (sin_efecto): recarga", async () => {
    const c = comp({ causa: "retraso", opciones: ["reembolso", "credito", "efectivo", "esperar"] });
    await elegir(c, "esperar", "sin_efecto");
    expect(refrescar).toHaveBeenCalledTimes(1);
  });

  it("«Abonarlo al saldo de mi preventa» (sin_efecto): recarga, porque baja el saldo que le pedimos", async () => {
    const c = comp({ causa: "excedente", opciones: ["reembolso", "credito", "abonar_saldo"] });
    await elegir(c, "abonar_saldo", "sin_efecto");
    expect(refrescar).toHaveBeenCalledTimes(1);
  });

  it("si queda algo que hacer (por transferir), recarga para pintar lo que sigue", async () => {
    const c = comp({ causa: "retraso", opciones: ["reembolso", "credito", "efectivo", "esperar"] });
    expect(await elegir(c, "efectivo", "por_transferir")).toContain("Listo, registramos tu elección.");
    expect(refrescar).toHaveBeenCalledTimes(1);
  });

  it("el saldo a favor muestra su 10 % extra en la opción", () => {
    const c = comp({ causa: "proveedor", bono_pct: 10 });
    expect(texto(montar(EleccionCompensacion, { ...p(c), porSesion: true }))).toContain(
      "Saldo a favor en la tienda (con 10 % extra)",
    );
  });
});

describe("CambiarASaldo · «Prefiero saldo a favor» también recarga (revisión de T8)", () => {
  it("de un pago incompleto por transferir: al pasar a saldo a favor, recarga «Mi pedido»", async () => {
    // Como al elegir: credito_emitido cuenta como ya devuelto (RECIBIDO_YA_DEVUELTO) y «Lo que sigue»
    // tiene que dejar de pedir el resto; el «Listo» lo pinta la base («Pasamos $… a tu saldo a favor.»).
    vi.mocked(elegirCompensacionAction).mockResolvedValue({ ok: true, estado: "credito_emitido" });
    const c = comp({ causa: "pago_incompleto", estado: "por_transferir", monto_de_pago: 950, credito: 950 });
    const [hijo] = buscar(montar(CambiarASaldo, { numero: "SK-01023", c, porSesion: true }), (n) => n.type === ConfirmarConCodigo);
    const pc = props(hijo) as Parameters<typeof ConfirmarConCodigo>[0];

    reiniciar();
    pulsar(montar(ConfirmarConCodigo, pc), "Prefiero saldo a favor");
    pulsar(montar(ConfirmarConCodigo, pc), "Cambiar a saldo a favor");
    await esperar();

    expect(elegirCompensacionAction).toHaveBeenCalledWith("SK-01023", "c1", "credito", null, null, null, null);
    expect(refrescar).toHaveBeenCalledTimes(1);
  });
});

describe("EleccionCompensacion · el saldo a favor pendiente de cuenta muestra lo que se le dio (B7-bis T1, 3)", () => {
  it("con el 10 % extra de un retraso: titula con `credito`, no con lo que pagó", () => {
    // El título sumaba monto_de_pago + monto_de_saldo ($100.00) y el saldo a favor emitido es `credito`
    // ($110.00, con el 10 % extra de T&C 9.3): al reclamarlo recibía más de lo que «Mi pedido» le decía.
    const c = comp({ causa: "retraso", estado: "credito_pendiente_cuenta", bono_pct: 10, credito: 110 });
    const t = texto(montar(EleccionCompensacion, p(c)));
    expect(t).toContain("Tienes $110.00 de saldo a favor");
    expect(t).not.toContain("$100.00");
  });

  it("sin `credito` (dato viejo) sigue con lo que pagó", () => {
    const c = comp({ causa: "pago_incompleto", estado: "credito_pendiente_cuenta" });
    expect(texto(montar(EleccionCompensacion, p(c)))).toContain("Tienes $100.00 de saldo a favor");
  });
});
