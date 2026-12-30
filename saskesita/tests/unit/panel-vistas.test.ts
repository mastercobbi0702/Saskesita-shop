/**
 * 3k · Tarea 17 · Pendientes del panel (3i n.º 3, 4, 5 y 8): confirmación de
 * «Registrar el pago y compensar», topes de los campos, estado que no sobrevive
 * a «Volver», foco al cambiar de vista y un label sin control. Sin renderer:
 * los componentes corren con el arnés de hooks de `_arnes-react.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("react", async (o) => ({ ...(await o<typeof import("react")>()), ...(await import("./_arnes-react")).hooks }));
const acciones = vi.hoisted(() => ({
  aprobarRevisionAction: vi.fn(async () => ({ ok: true })),
  cerrarRevisionSinAvisoAction: vi.fn(async () => ({ ok: true })),
  rechazarRevisionAction: vi.fn(async () => ({ ok: true })),
  extenderPlazoAction: vi.fn(async () => ({ ok: true })),
  prepararAdjuntoPanelAction: vi.fn(async () => ({ ok: false, error: "no" })),
  confirmarAdjuntoPanelAction: vi.fn(async () => ({ ok: true })),
  loViEnMiBancoAction: vi.fn(async () => ({ ok: true })),
  registrarClientaEscribioAction: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/lib/datos/acciones-revision", () => acciones);
vi.mock("@/lib/datos/acciones-cancelacion", () => ({
  cancelarPedidoAction: vi.fn(async () => ({ ok: true })),
  registrarCancelacionClientaAction: vi.fn(async () => ({ ok: true })),
  cancelarSoloPreventaAction: vi.fn(async () => ({ ok: true })),
}));
// B4 T10: «Lo de existencia ya se entregó» (marcar_existencia_entregada).
const entregada = vi.hoisted(() => vi.fn(async (_i: unknown) => ({ ok: true })));
vi.mock("@/lib/datos/acciones-preventa", () => ({
  cancelarPreventaAction: vi.fn(),
  enviarLoDeExistenciaAction: vi.fn(),
  registrarLlegadaAction: vi.fn(),
  registrarPedidoExistenciaAction: vi.fn(),
  iniciarPlazoLiquidacionAction: vi.fn(),
  marcarExistenciaEntregadaAction: entregada,
}));
// B4 T2: «Paquete por volver» (registrar_regreso_paquete).
const regreso = vi.hoisted(() => vi.fn(async (_i: unknown) => ({ ok: true })));
vi.mock("@/lib/datos/acciones-envios", () => ({ registrarRegresoPaqueteAction: regreso }));
// B4 T6: «Rechazar» una devolución o una reclamación.
const rechazo = vi.hoisted(() => vi.fn(async (_i: unknown) => ({ ok: true })));
// B4 T10: «Registrar una devolución o reclamación» de un mixto atrasado.
const devolucion = vi.hoisted(() => ({
  buscarPedidoDevolucionAction: vi.fn(async (_n: string) => ({ ok: true, datos: {} as unknown })),
  registrarDevolucionAction: vi.fn(async (_e: unknown) => ({ ok: true })),
}));
vi.mock("@/lib/datos/acciones-devoluciones", () => ({
  ...devolucion,
  marcarDevolucionEnviadaAction: vi.fn(),
  marcarDevolucionRecibidaAction: vi.fn(async () => ({ ok: true })),
  rechazarDevolucionAction: rechazo,
  // B4-bis T18b: «Reponer la pieza».
  reponerPiezaAction: vi.fn(async (_i: unknown) => ({ ok: true })),
}));
// B4 T7: «Cambiar a saldo a favor», «Reabrir» y «Marcar transferido» en «Por transferir».
const compensa = vi.hoisted(() => ({
  registrarEleccionAction: vi.fn(async (_i: unknown) => ({ ok: true }) as { ok: boolean; error?: string }),
  marcarTransferidaAction: vi.fn(async (_i: unknown) => ({ ok: true }) as { ok: boolean; error?: string }),
  // B4 T9: «Registrar bonificación» en el detalle del pedido.
  // B4-bis T16: responde como la RPC (con «ya_registrada» y, si ya estaba, su monto).
  registrarBonificacionPedidoAction: vi.fn(
    async (_i: unknown) =>
      ({ ok: true, datos: { ok: true, ya_registrada: false, compensacion_id: "c1" } }) as {
        ok: boolean;
        error?: string;
        datos?: { ok: true; ya_registrada: boolean; compensacion_id: string; monto?: number };
      },
  ),
}));
vi.mock("@/lib/datos/acciones-compensaciones", () => ({
  ...compensa,
  cancelarCompensacionAction: vi.fn(),
  marcarEfectivoAction: vi.fn(),
  prepararComprobanteReembolsoAction: vi.fn(),
  reabrirCompensacionAction: vi.fn(),
}));
// Fase 6: el diálogo del panel reemplazó a window.confirm; aquí se mira lo que `ejecutar` le pide.
const confirmar = vi.hoisted(() => vi.fn(async (_c: string | { texto: string }) => true));
vi.mock("@/app/panel/_componentes/confirmacion", () => ({ pedirConfirmacion: confirmar }));
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn() }));
vi.mock("next/link", () => ({ default: () => null }));
vi.mock("@/app/panel/_componentes/botones-contra-entrega", () => ({ BotonesContraEntrega: () => null }));
vi.mock("@/app/panel/_componentes/reenviar-enlace", () => ({ ReenviarEnlace: () => null }));

import { AccionesEsperando } from "@/app/panel/validacion-pagos/_componentes/acciones-esperando";
import { AccionesRonda } from "@/app/panel/validacion-pagos/_componentes/acciones-ronda";
import { existenciaFuera } from "@/lib/datos/comprobantes-admin";
import { AdjuntarComprobante } from "@/app/panel/validacion-pagos/_componentes/adjuntar-comprobante";
import { ExtenderEnBloque } from "@/app/panel/validacion-pagos/_componentes/extender-en-bloque";
import { TarjetaEsperando } from "@/app/panel/validacion-pagos/_componentes/tarjeta-esperando";
import { TarjetaRonda } from "@/app/panel/validacion-pagos/_componentes/tarjeta-ronda";
import { HistorialRondas } from "@/app/panel/validacion-pagos/_componentes/historial-rondas";
import { VisorComprobante } from "@/app/panel/validacion-pagos/_componentes/visor-comprobante";
import { MarcarRecibida, RechazarDevolucion, ReponerPieza } from "@/app/panel/reembolsos/_componentes/acciones-devolucion";
import { RegistrarDevolucion } from "@/app/panel/reembolsos/_componentes/registrar-devolucion";
import {
  Bonificacion,
  MarcarEfectivo,
  MarcarTransferido,
  Reabrir,
  RegistrarEleccion,
  RegistrarLlegadaPropuesta,
} from "@/app/panel/reembolsos/_componentes/acciones-compensacion";
import { RegistrarBonificacion } from "@/app/panel/pedidos/[id]/_componentes/registrar-bonificacion";
import { CancelarPedido } from "@/app/panel/pedidos/[id]/_componentes/cancelar-pedido";
import { seOfreceAlVolver } from "@/app/panel/pedidos/[id]/_componentes/al-volver";
import {
  cancelarPedidoAction,
  cancelarSoloPreventaAction,
  registrarCancelacionClientaAction,
} from "@/lib/datos/acciones-cancelacion";
import { registrarPedidoExistenciaAction } from "@/lib/datos/acciones-preventa";
import { PreventaPedido } from "@/app/panel/pedidos/[id]/_componentes/preventa-pedido";
import { PaquetePorVolver } from "@/app/panel/pedidos/[id]/_componentes/paquete-por-volver";
import { MensajesAccion } from "@/app/panel/_componentes/accion-panel";
import { aLocal } from "@/app/panel/_componentes/ahora-local";
import { hoyEnTienda } from "@/lib/checkout/entrega";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import {
  boton,
  buscar,
  correrEfectos,
  esperar,
  montar,
  pulsar,
  reiniciar,
  simularPendiente,
  texto,
} from "./_arnes-react";

type Props = Record<string, unknown>;
const props = (n: { props?: Props } | undefined) => n!.props!;
const campos = (arbol: unknown, tipo: string, extra: (p: Props) => boolean = () => true) =>
  buscar(arbol, (n) => n.type === tipo && extra(props(n)));
const error = (arbol: unknown) => props(buscar(arbol, (n) => n.type === MensajesAccion)[0]).error;
const escribir = (n: { props?: Props } | undefined, valor: string) =>
  (props(n).onChange as (e: unknown) => void)({ target: { value: valor, checked: false } });
/** Salir del campo (onBlur). */
const salir = (n: { props?: Props } | undefined) => (props(n).onBlur as () => void)();

const recarga = vi.fn();
// B4-bis T17: «Registrar bonificación» limpia la dirección (history.replaceState) antes de recargar.
vi.stubGlobal("window", {
  alert: vi.fn(),
  location: { reload: recarga, pathname: "/panel" },
  history: { replaceState: vi.fn() },
});
/** Texto de la confirmación pedida al diálogo del panel (texto suelto u objeto con `texto`). */
const pedido = (i = -1) => {
  const c = confirmar.mock.calls.at(i)?.[0];
  return typeof c === "string" ? c : (c?.texto ?? "");
};

beforeEach(() => {
  reiniciar();
  confirmar.mockClear();
  recarga.mockClear();
  regreso.mockClear();
  Object.values(acciones).forEach((f) => f.mockClear());
  Object.values(compensa).forEach((f) => f.mockClear());
});
afterEach(() => esperar());

// Hoy EN LA TIENDA (America/Mexico_City), como lo calculan los calendarios del panel (useHoyTienda). Con
// la fecha de la máquina, el CI (en UTC) fallaba todos los días de las 18:00 a las 24:00 de México
// (run 51470623033: «expected '2026-12-23' to be '2026-12-24'»).
const HOY = () => hoyEnTienda(new Date());

describe("AccionesRonda · «Registrar el pago y compensar» con el pedido abierto (3i n.º 3)", () => {
  const fila = { pago_id: "pg", pedido_id: "pd", monto: 500, comprobantes: [] } as never;
  const ronda = (tardio: boolean) => montar(AccionesRonda, { fila, tardio, esAdministradora: true, motivoNoReactivable: null });

  it("dice que el pedido se cancela y se libera lo apartado, y pide confirmación", async () => {
    let a = ronda(false);
    pulsar(a, "Registrar el pago y compensar");
    a = ronda(false);
    expect(texto(a)).toMatch(/se cancela/);
    expect(texto(a)).toMatch(/libera lo apartado/);
    // B3 T11: compensar pide la fecha de la transferencia.
    escribir(campos(a, "input", (p) => p.type === "date")[0], HOY());
    a = ronda(false);
    pulsar(a, "Confirmar aprobación");
    await esperar();
    expect(confirmar).toHaveBeenCalledOnce();
    expect(pedido(0)).toMatch(/cancela.*libera lo apartado/);
    expect(acciones.aprobarRevisionAction).toHaveBeenCalledOnce();
  });

  it("en un pago tardío (el pedido ya estaba cancelado) no vuelve a decirlo ni pregunta", async () => {
    let a = ronda(true);
    pulsar(a, "Registrar el pago y compensar");
    a = ronda(true);
    expect(texto(a)).not.toMatch(/se cancela/);
    escribir(campos(a, "input", (p) => p.type === "date")[0], HOY());
    a = ronda(true);
    pulsar(a, "Confirmar aprobación");
    await esperar();
    expect(confirmar).not.toHaveBeenCalled();
    expect(acciones.aprobarRevisionAction).toHaveBeenCalledOnce();
  });

  it("aprobar un pedido abierto («Aprobar») no pregunta", async () => {
    let a = ronda(false);
    pulsar(a, "✓ Aprobar");
    a = ronda(false);
    pulsar(a, "Confirmar aprobación");
    await esperar();
    expect(confirmar).not.toHaveBeenCalled();
  });

  it("topes: clave de rastreo 120, nota 500, motivo 500 y fecha que no pasa de hoy", () => {
    let a = ronda(true);
    pulsar(a, "Registrar el pago y compensar");
    a = ronda(true);
    const textos = campos(a, "input", (p) => p.type === undefined);
    expect(props(textos[0]).maxLength).toBe(120);
    expect(props(campos(a, "input", (p) => p.type === "date")[0]).max).toBe(HOY());

    pulsar(a, "Volver");
    a = ronda(true);
    pulsar(a, "Cerrar sin aviso");
    a = ronda(true);
    expect(props(campos(a, "textarea")[0]).maxLength).toBe(500);

    pulsar(a, "Volver");
    a = ronda(true);
    pulsar(a, "✕ Rechazar");
    a = ronda(true);
    expect(props(campos(a, "textarea")[0]).maxLength).toBe(500);
  });

  it("«Cerrar sin aviso» no aparece con el pedido abierto, ni para la administradora (B3 T10, A/H2)", () => {
    expect(boton(ronda(false), "Cerrar sin aviso")).toBeUndefined();
  });

  it("en un tardío la administradora sí lo ve, solo con «No corresponde» y «Está duplicado»", () => {
    let a = ronda(true);
    pulsar(a, "Cerrar sin aviso");
    a = ronda(true);
    const opciones = buscar(a, (n) => n.type === "option").map((o) => texto(o));
    expect(opciones).toEqual(["No corresponde a este pedido", "Está duplicado"]);
    expect(texto(a)).toContain(
      "No se manda correo a la clienta. Úsalo solo si el comprobante está repetido o no es de este pedido. " +
        "Si no aparece en tu cuenta, recházalo: la clienta recibe el motivo.",
    );
  });

  it("en un tardío la auxiliar no lo ve", () => {
    const a = montar(AccionesRonda, { fila, tardio: true, esAdministradora: false, motivoNoReactivable: null });
    expect(boton(a, "Registrar el pago y compensar")).toBeDefined();
    expect(boton(a, "Cerrar sin aviso")).toBeUndefined();
  });

  it("el foco pasa a la vista nueva (no a <body>) al abrir y al volver, pero no al montar", () => {
    let a = ronda(false);
    const ref = props(a as never).ref as { current: { focus: () => void } | null };
    const foco = vi.fn();
    ref.current = { focus: foco };
    correrEfectos();
    expect(foco).not.toHaveBeenCalled();

    pulsar(a, "✕ Rechazar");
    a = ronda(false);
    expect(props(a as never).tabIndex).toBe(-1);
    (props(a as never).ref as typeof ref).current = { focus: foco };
    correrEfectos();
    expect(foco).toHaveBeenCalledOnce();

    pulsar(a, "Volver");
    a = ronda(false);
    (props(a as never).ref as typeof ref).current = { focus: foco };
    correrEfectos();
    expect(foco).toHaveBeenCalledTimes(2);
  });
});

// B7-quater T1 ([3]; D-d, T&C 6.9): el saldo de una preventa caída. Con la pena («retener»), si entró a
// tiempo se le devuelve también lo retenido; con «saldo a favor» no hubo pena: lo adelantado ya está en su
// saldo a favor y solo se devuelve lo que transfirió. Antes las dos decían «también se le devuelve todo lo
// que adelantó».
describe("AccionesRonda · el saldo de una preventa caída según la regla que se aplicó (B7-quater T1)", () => {
  const fila = { pago_id: "pg", pedido_id: "pd", monto: 500, concepto: "saldo", comprobantes: [] } as never;
  const ronda = (adelantadoEnSaldo: boolean) =>
    montar(AccionesRonda, { fila, tardio: false, esAdministradora: true, motivoNoReactivable: null, saldoCaido: true, adelantadoEnSaldo });
  const abierta = (adelantadoEnSaldo: boolean) => {
    pulsar(ronda(adelantadoEnSaldo), "Registrar el pago y compensar");
    return texto(ronda(adelantadoEnSaldo));
  };

  it("con la pena: si entró a tiempo, también lo que adelantó", () => {
    const t = abierta(false);
    expect(t).toContain("no hay pena y también se le devuelve todo lo que adelantó por la preventa");
    expect(t).not.toContain("ya está en su saldo a favor");
  });

  it("con «saldo a favor»: lo adelantado ya está en su saldo a favor; no dice que se le devuelve otra vez", () => {
    const t = abierta(true);
    expect(t).toContain("Lo que adelantó por la preventa ya está en su saldo a favor");
    expect(t).not.toContain("también se le devuelve todo lo que adelantó");
    expect(t).not.toContain("no hay pena");
  });
});

// B4-bis T15: aprobar anula el reembolso de lo recibido que ya está «por transferir» (0048 §10.3). La
// dueña podría estar transfiriéndolo en el banco: la tarjeta lo advierte antes de confirmar.
describe("AccionesRonda · aprobar con un reembolso de lo recibido «por transferir» (B4-bis T15)", () => {
  const fila = { pago_id: "pg", pedido_id: "pd", monto: 500, comprobantes: [] } as never;
  const AVISO =
    "Hay un reembolso por transferir de $300.00 de lo que ya llegó de este pago. Si lo apruebas, ese reembolso se anula y el dinero pasa al pedido: no lo transfieras. Si ya lo transferiste, márcalo primero como transferido en «Reembolsos».";

  it.each([false, true])("al abrir «Aprobar» o «Reactivar» lo advierte, antes de «Confirmar aprobación» (tardío: %s)", (tardio) => {
    const ronda = () =>
      montar(AccionesRonda, { fila, tardio, esAdministradora: true, motivoNoReactivable: null, reembolsoPorAnular: 300 });
    let a = ronda();
    pulsar(a, tardio ? "✓ Reactivar" : "✓ Aprobar");
    a = ronda();
    expect(texto(a)).toContain(AVISO);
  });

  // Revisión de T15 (ronda 2): «Reembolsos» es solo de la administradora. A la auxiliar (quien aprueba en
  // la carrera) no se le pide marcarlo ahí: se le pide confirmarlo con la administradora antes de aprobar.
  it("a la auxiliar no la manda a «Reembolsos» (no puede entrar): la manda con la administradora", () => {
    const ronda = () =>
      montar(AccionesRonda, { fila, tardio: true, esAdministradora: false, motivoNoReactivable: null, reembolsoPorAnular: 300 });
    let a = ronda();
    pulsar(a, "✓ Reactivar");
    a = ronda();
    expect(texto(a)).toContain(
      "Hay un reembolso por transferir de $300.00 de lo que ya llegó de este pago. Si lo apruebas, ese reembolso se anula y el dinero pasa al pedido. Antes de aprobar, confirma con la administradora que no lo haya transferido; si ya lo transfirió, ella lo marca primero como transferido en «Reembolsos».",
    );
    expect(texto(a)).not.toContain("márcalo primero");
  });

  it("sin reembolso por transferir, o al compensar (no anula nada), no lo dice", () => {
    let a = montar(AccionesRonda, { fila, tardio: true, esAdministradora: true, motivoNoReactivable: null });
    pulsar(a, "✓ Reactivar");
    a = montar(AccionesRonda, { fila, tardio: true, esAdministradora: true, motivoNoReactivable: null });
    expect(texto(a)).not.toContain("no lo transfieras");
    pulsar(a, "Volver");
    const conReembolso = () =>
      montar(AccionesRonda, { fila, tardio: true, esAdministradora: true, motivoNoReactivable: null, reembolsoPorAnular: 300 });
    a = conReembolso();
    pulsar(a, "Registrar el pago y compensar");
    a = conReembolso();
    expect(texto(a)).not.toContain("no lo transfieras");
  });
});

// B4-bis T18b (n.º 5): con lo de existencia ya enviado (o el pedido en camino) la BD rechaza «Registrar el
// pago y compensar» con el pedido abierto (PEDIDO_ESTADO_NO_VALIDABLE, T&C 8.3): el panel no lo ofrece y
// dice la salida que sí existe.
describe("AccionesRonda · lo de existencia ya salió: sin «Registrar el pago y compensar» (B4-bis T18b)", () => {
  const fila = { pago_id: "pg", pedido_id: "pd", monto: 500, comprobantes: [] } as never;
  const EXPLICACION =
    "Lo de existencia ya salió: aprueba el pago; la preventa se devuelve con la revocación cuando la recibas.";

  it("con el pedido abierto, la administradora no ve el botón y lee la explicación; «Aprobar» sigue", () => {
    const a = montar(AccionesRonda, { fila, tardio: false, esAdministradora: true, motivoNoReactivable: null, existenciaFuera: true });
    expect(boton(a, "Registrar el pago y compensar")).toBeUndefined();
    expect(texto(a)).toContain(EXPLICACION);
    expect(boton(a, "✓ Aprobar")).toBeDefined();
  });

  it("sin lo de existencia fuera, el botón sigue y no hay explicación", () => {
    const a = montar(AccionesRonda, { fila, tardio: false, esAdministradora: true, motivoNoReactivable: null, existenciaFuera: false });
    expect(boton(a, "Registrar el pago y compensar")).toBeDefined();
    expect(texto(a)).not.toContain(EXPLICACION);
  });

  it("en un tardío (el pedido ya está cancelado) la guarda no aplica: el botón sigue", () => {
    const a = montar(AccionesRonda, { fila, tardio: true, esAdministradora: true, motivoNoReactivable: null, existenciaFuera: true });
    expect(boton(a, "Registrar el pago y compensar")).toBeDefined();
    expect(texto(a)).not.toContain(EXPLICACION);
  });
});

// B5 T12 (6; T&C 8.2 y 8.3): con lo de existencia fuera y el comprobante del SALDO en revisión, la clienta
// solo puede cancelar su preventa escribiéndonos. B5-bis T14: eso ya no es «Registrar el pago y compensar»
// a secas (sin constancia la BD lo rechaza), sino «Cancelar solo la preventa (la clienta lo pidió)» del
// detalle del pedido, con la constancia: aquí no sale el botón y se dice a dónde ir.
describe("AccionesRonda · saldo con lo de existencia fuera: cancelar solo la preventa va por el pedido (B5 T12; B5-bis T14)", () => {
  const saldo = (pedido_estado: string, concepto = "saldo") =>
    ({ pago_id: "pg", pedido_id: "pd", monto: 50, comprobantes: [], concepto, pedido_estado }) as never;
  const ronda = (fila: never, esAdministradora = true) =>
    montar(AccionesRonda, { fila, tardio: false, esAdministradora, motivoNoReactivable: null, existenciaFuera: true });
  const AL_PEDIDO =
    "Si la clienta pidió cancelar solo la preventa, regístralo en el detalle del pedido con «Cancelar solo la preventa (la clienta lo pidió)».";

  it.each(["por_validar", "preventa_anticipo"])("pedido en %s: sin el botón, y dice a dónde ir", (estado) => {
    const a = ronda(saldo(estado));
    expect(boton(a, "Registrar el pago y compensar")).toBeUndefined();
    expect(texto(a)).toContain("Lo de existencia ya salió: aprueba el pago");
    expect(texto(a)).toContain(AL_PEDIDO);
    expect(texto(a)).not.toContain("se registra el pago y se cancela solo la preventa");
  });

  it("a la auxiliar no le manda (registrar el dinero de ese saldo es de la administradora)", () => {
    expect(texto(ronda(saldo("por_validar"), false))).not.toContain(AL_PEDIDO);
  });

  it("otro pago (no el saldo) con lo de existencia fuera sigue sin el botón (B4-bis T18b)", () => {
    const a = ronda(saldo("por_validar", "completo"));
    expect(boton(a, "Registrar el pago y compensar")).toBeUndefined();
    expect(texto(a)).toContain("Lo de existencia ya salió: aprueba el pago");
    expect(texto(a)).not.toContain(AL_PEDIDO);
  });
});

describe("existenciaFuera · la guarda de aprobar_revision (0048 §10.3), en el panel (B4-bis T18b)", () => {
  const vivo = (es_preventa: boolean) => ({ es_preventa, cancelado_en: null });
  it.each([
    ["mixto con lo de existencia enviado", { estado: "preventa_anticipo", existencia_enviada_en: "2026-12-01", pedido_items: [vivo(false), vivo(true)] }, true],
    ["mixto sin enviar", { estado: "preventa_anticipo", existencia_enviada_en: null, pedido_items: [vivo(false), vivo(true)] }, false],
    ["enviado, aunque no haya marca", { estado: "enviado", existencia_enviada_en: null, pedido_items: [vivo(false)] }, true],
    ["en reparto", { estado: "en_reparto", existencia_enviada_en: null, pedido_items: [vivo(false)] }, true],
    ["entregado", { estado: "entregado", existencia_enviada_en: null, pedido_items: [vivo(false)] }, true],
    [
      "enviado lo de existencia pero ya revocado (sin renglones vivos de existencia)",
      { estado: "pagado", existencia_enviada_en: "2026-12-01", pedido_items: [{ es_preventa: false, cancelado_en: "2026-12-02" }, vivo(true)] },
      false,
    ],
  ])("%s", (_n, pedido, esperado) => {
    expect(existenciaFuera(pedido as never)).toBe(esperado);
  });
});

describe("AccionesRonda · fecha obligatoria al reactivar o compensar (B3 T11, A/H12)", () => {
  const fila = { pago_id: "pg", pedido_id: "pd", monto: 500, comprobantes: [] } as never;
  const ronda = (tardio: boolean) => montar(AccionesRonda, { fila, tardio, esAdministradora: true, motivoNoReactivable: null });
  const fecha = (a: unknown) => campos(a, "input", (p) => p.type === "date")[0];
  const FALTA = "Escribe la fecha de la transferencia (la de tu estado de cuenta).";

  it("en un tardío, «Confirmar aprobación» sin fecha avisa y no llama a la acción; con fecha, la manda", async () => {
    let a = ronda(true);
    pulsar(a, "✓ Reactivar");
    a = ronda(true);
    pulsar(a, "Confirmar aprobación");
    await esperar();
    a = ronda(true);
    expect(error(a)).toBe(FALTA);
    expect(acciones.aprobarRevisionAction).not.toHaveBeenCalled();

    escribir(fecha(a), HOY());
    a = ronda(true);
    pulsar(a, "Confirmar aprobación");
    await esperar();
    expect(acciones.aprobarRevisionAction).toHaveBeenCalledOnce();
    expect(acciones.aprobarRevisionAction).toHaveBeenCalledWith(
      expect.objectContaining({ modo: "surtir", fechaTransferencia: HOY() }),
    );
  });

  it("igual en «Registrar el pago y compensar» con el pedido abierto", async () => {
    let a = ronda(false);
    pulsar(a, "Registrar el pago y compensar");
    a = ronda(false);
    pulsar(a, "Confirmar aprobación");
    await esperar();
    a = ronda(false);
    expect(error(a)).toBe(FALTA);
    expect(confirmar).not.toHaveBeenCalled();
    expect(acciones.aprobarRevisionAction).not.toHaveBeenCalled();

    escribir(fecha(a), HOY());
    a = ronda(false);
    pulsar(a, "Confirmar aprobación");
    await esperar();
    expect(acciones.aprobarRevisionAction).toHaveBeenCalledOnce();
    expect(acciones.aprobarRevisionAction).toHaveBeenCalledWith(
      expect.objectContaining({ modo: "registrar_y_compensar", fechaTransferencia: HOY() }),
    );
  });

  it("el campo de fecha es obligatorio (required y aria-required) en los dos casos", () => {
    let a = ronda(true);
    pulsar(a, "✓ Reactivar");
    a = ronda(true);
    expect(props(fecha(a))).toMatchObject({ required: true, "aria-required": true });

    pulsar(a, "Volver");
    a = ronda(false);
    pulsar(a, "Registrar el pago y compensar");
    a = ronda(false);
    expect(props(fecha(a))).toMatchObject({ required: true, "aria-required": true });
  });

  it("«✓ Aprobar» con el pedido abierto no pide fecha", async () => {
    let a = ronda(false);
    pulsar(a, "✓ Aprobar");
    a = ronda(false);
    expect(fecha(a)).toBeUndefined();
    pulsar(a, "Confirmar aprobación");
    await esperar();
    a = ronda(false);
    expect(error(a)).toBeNull();
    expect(acciones.aprobarRevisionAction).toHaveBeenCalledWith(
      expect.objectContaining({ modo: "surtir", fechaTransferencia: null }),
    );
  });
});

describe("AccionesRonda · «Cuánto falta» mayor que 0 y menor que el total del pago (B3-bis T22)", () => {
  const fila = { pago_id: "pg", pedido_id: "pd", monto: 500, comprobantes: [] } as never;
  const ronda = () => montar(AccionesRonda, { fila, tardio: false, esAdministradora: true, motivoNoReactivable: null });
  const MAYOR = "Lo que falta debe ser menor que el total del pago ($500.00).";

  /** Abre «Rechazar», escribe el motivo, marca «Falta dinero» y escribe cuánto falta. */
  async function rechazarConFaltante(falta: string) {
    let a = ronda();
    pulsar(a, "✕ Rechazar");
    a = ronda();
    escribir(campos(a, "textarea")[0], "Llegaron $400 de $500");
    a = ronda();
    (props(campos(a, "input", (p) => p.type === "checkbox")[0]).onChange as (e: unknown) => void)({
      target: { checked: true },
    });
    a = ronda();
    escribir(campos(a, "input", (p) => p.id === "falta-pg")[0], falta);
    a = ronda();
    pulsar(a, "Confirmar rechazo");
    await esperar();
    return ronda();
  }

  // 499.999 se redondea a centavos como la BD (500.00, igual que el total): el panel lo para antes.
  it.each(["500", "600", "499.999"])("faltante de $%s (igual o mayor que el total): avisa y no rechaza", async (falta) => {
    const a = await rechazarConFaltante(falta);
    expect(error(a)).toBe(MAYOR);
    expect(acciones.rechazarRevisionAction).not.toHaveBeenCalled();
  });

  // 0.004 en centavos es 0: la BD daría FALTANTE_INVALIDO; el panel pide escribir cuánto falta.
  it.each(["0", "0.004"])("faltante de %s: pide escribir cuánto falta y no rechaza", async (falta) => {
    const a = await rechazarConFaltante(falta);
    expect(error(a)).toBe("Escribe cuánto falta.");
    expect(acciones.rechazarRevisionAction).not.toHaveBeenCalled();
  });

  // B4-bis T18b (n.º 9): si lo que ya se le devolvió más lo nuevo llega al total, no es «monto incompleto».
  it("la ayuda de «Cuánto falta» dice qué hacer si con lo ya devuelto llega al total", async () => {
    let a = ronda();
    pulsar(a, "✕ Rechazar");
    a = ronda();
    (props(campos(a, "input", (p) => p.type === "checkbox")[0]).onChange as (e: unknown) => void)({
      target: { checked: true },
    });
    a = ronda();
    const ayuda = texto(buscar(a, (n) => n.props?.id === "falta-ayuda-pg")[0]);
    expect(ayuda).toContain("también lo que ya se le devolvió.");
    expect(ayuda).toContain(
      "Si ya se le devolvió lo que llegó y volvió a pagar una parte que, con lo devuelto, llega al total, no la rechaces por monto incompleto: recházala con «Otro…» o usa «Registrar el pago y compensar».",
    );
  });

  // B5 T13 (3): la ayuda solo recomienda «Registrar el pago y compensar» cuando ese botón se muestra y
  // compensa; si no, dice la salida que sí tiene quien la lee. Con el saldo en revisión y lo de existencia
  // fuera (B5 T12) el botón ya no se ve (B5-bis T14: cancelar solo la preventa va por el pedido).
  const saldoEnRevision = { ...(fila as object), concepto: "saldo", pedido_estado: "por_validar" } as never;
  it.each([
    {
      caso: "la auxiliar con el pedido abierto",
      props: { tardio: false, esAdministradora: false, existenciaFuera: false },
      salida: "recházala con «Otro…» o pídele a la administradora que use «Registrar el pago y compensar».",
      conBoton: false,
      recomienda: false,
    },
    {
      caso: "la administradora con el pedido abierto",
      props: { tardio: false, esAdministradora: true, existenciaFuera: false },
      salida: "recházala con «Otro…» o usa «Registrar el pago y compensar».",
      conBoton: true,
      recomienda: true,
    },
    {
      caso: "la administradora con lo de existencia ya fuera",
      props: { tardio: false, esAdministradora: true, existenciaFuera: true },
      salida: "recházala con «Otro…».",
      conBoton: false,
      recomienda: false,
    },
    {
      caso: "la administradora con lo de existencia fuera y el saldo en revisión (sin el botón: B5-bis T14)",
      props: { tardio: false, esAdministradora: true, existenciaFuera: true, fila: saldoEnRevision },
      salida: "recházala con «Otro…».",
      conBoton: false,
      recomienda: false,
    },
    {
      caso: "la auxiliar con lo de existencia fuera y el saldo en revisión",
      props: { tardio: false, esAdministradora: false, existenciaFuera: true, fila: saldoEnRevision },
      salida: "recházala con «Otro…».",
      conBoton: false,
      recomienda: false,
    },
    {
      caso: "la auxiliar con lo de existencia ya fuera",
      props: { tardio: false, esAdministradora: false, existenciaFuera: true },
      salida: "recházala con «Otro…».",
      conBoton: false,
      recomienda: false,
    },
    {
      caso: "la auxiliar en un pago tardío (ve el botón)",
      props: { tardio: true, esAdministradora: false, existenciaFuera: false },
      salida: "recházala con «Otro…» o usa «Registrar el pago y compensar».",
      conBoton: true,
      recomienda: true,
    },
  ])("la ayuda de «Cuánto falta» para $caso dice la salida que sí tiene", ({ props: p, salida, conBoton, recomienda }) => {
    const otra = () => montar(AccionesRonda, { fila, motivoNoReactivable: null, ...p });
    let a = otra();
    expect(boton(a, "Registrar el pago y compensar") !== undefined).toBe(conBoton);
    pulsar(a, "✕ Rechazar");
    a = otra();
    (props(campos(a, "input", (x) => x.type === "checkbox")[0]).onChange as (e: unknown) => void)({
      target: { checked: true },
    });
    a = otra();
    const ayuda = texto(buscar(a, (n) => n.props?.id === "falta-ayuda-pg")[0]);
    expect(ayuda).toContain(`llega al total, no la rechaces por monto incompleto: ${salida}`);
    // Solo la recomienda tal cual si el botón está a la vista y compensa (no si cancela solo la preventa).
    expect(ayuda.includes("o usa «Registrar el pago y compensar»")).toBe(recomienda);
  });

  it("faltante menor que el total: rechaza como monto incompleto con lo que falta", async () => {
    const a = await rechazarConFaltante("100");
    expect(error(a)).toBeNull();
    expect(acciones.rechazarRevisionAction).toHaveBeenCalledWith(
      expect.objectContaining({ montoIncompleto: true, faltante: 100 }),
    );
  });
});

// B3-bis T23 (c): cuando llega el comprobante del resto, el panel no espera el total otra vez
// (la administradora podría rechazar un pago correcto): espera lo que falta según la regla única.
describe("Por revisar · el comprobante del resto (B3-bis T23)", () => {
  const previas = [
    { ronda: 1, motivo_rechazo: "Llegaron $950.", tipo_rechazo: "monto_incompleto", revisado_en: "2026-12-01T18:00:00Z", faltante: 100 },
    { ronda: 2, motivo_rechazo: "No se lee.", tipo_rechazo: "otro", revisado_en: "2026-12-02T18:00:00Z", faltante: null },
  ];
  const fila = (extra: Record<string, unknown> = {}) =>
    ({
      pago_id: "pg", pedido_id: "pd", numero: "SK-01000", concepto: "completo", monto: 1050, ronda: 3,
      comprobantes: [], ronda_desde: new Date().toISOString(), rondas_rechazadas: 1, previas,
      pedido_estado: "por_validar", la_clienta_cancelo: false, mismo_sha_otro_pedido: false, ...extra,
    }) as never;
  const RESTO = "Se esperan $100.00 (el resto; ya llegaron $950.00 en la ronda 1)";
  const ronda = (f: never) => montar(AccionesRonda, { fila: f, tardio: false, esAdministradora: true, motivoNoReactivable: null });

  it("TarjetaRonda: «Se esperan $Y (el resto; ya llegaron $X en la ronda n)», no el total", () => {
    const t = texto(montar(TarjetaRonda, { fila: fila() }));
    expect(t).toContain(`Pago de pedido · ${RESTO}`);
    expect(t).not.toContain("$1,050.00");
  });

  it("TarjetaRonda sin faltante: sigue esperando el total", () => {
    const t = texto(montar(TarjetaRonda, { fila: fila({ previas: [previas[1]] }) }));
    expect(t).toContain("Pago de pedido · $1,050.00 esperado");
    expect(t).not.toContain("Se esperan");
  });

  it("HistorialRondas: la ronda de «monto incompleto» dice cuánto faltaba", () => {
    const t = texto(montar(HistorialRondas, { previas }));
    expect(t).toMatch(/Ronda 1 .*monto incompleto \(no gasta intento\) · Faltaban \$100\.00: Llegaron \$950\./);
    expect(t).not.toMatch(/Ronda 2 [^R]*Faltaban/);
  });

  it("AccionesRonda: «¿El monto coincide? Se esperan $Y (el resto…)» y aprueba con el total del pago", async () => {
    let a = ronda(fila());
    pulsar(a, "✓ Aprobar");
    a = ronda(fila());
    expect(texto(a)).toContain(`¿El monto coincide? ${RESTO}`);
    expect(texto(a)).not.toContain("Se esperaban");
    pulsar(a, "Confirmar aprobación");
    await esperar();
    expect(acciones.aprobarRevisionAction).toHaveBeenCalledWith(expect.objectContaining({ montoRecibido: 1050 }));
  });

  it("AccionesRonda: si no coincide, captura lo de esta ronda y le suma lo que ya llegó", async () => {
    let a = ronda(fila());
    pulsar(a, "✓ Aprobar");
    a = ronda(fila());
    (props(campos(a, "input", (p) => p.type === "checkbox")[0]).onChange as (e: unknown) => void)({
      target: { checked: false },
    });
    a = ronda(fila());
    expect(texto(a)).toContain("Monto recibido en esta ronda");
    escribir(campos(a, "input", (p) => p.type === "number")[0], "100");
    a = ronda(fila());
    expect(texto(a)).toContain("✓ Cuadra con lo esperado.");
    pulsar(a, "Confirmar aprobación");
    await esperar();
    expect(acciones.aprobarRevisionAction).toHaveBeenCalledWith(expect.objectContaining({ montoRecibido: 1050 }));
  });

  it("AccionesRonda sin faltante: «Se esperaban $total» y el monto recibido es el total", () => {
    let a = ronda(fila({ previas: [] }));
    pulsar(a, "✓ Aprobar");
    a = ronda(fila({ previas: [] }));
    expect(texto(a)).toContain("¿El monto coincide? Se esperaban $1,050.00");
  });
});

describe("Esperando pago · sin intentos y «Me escribió a tiempo» (B3 T12, A/H3)", () => {
  const VENCE = "2026-12-20T18:00:00Z";
  const ESCRIBIO = "2026-12-19T16:30:00Z";
  const base = {
    pago_id: "pg", pedido_id: "pd", numero: "SK-01000", tipo: "transferencia_manual", concepto: "completo",
    monto: 500, esperando_aviso: false, pedido_estado: "pendiente_pago", vence_en: VENCE, rondas_rechazadas: 3,
    ultimo_rechazo: "No se lee", previas: [], sin_subida: true, clienta_escribio_en: null,
  };
  const fila = (extra: Record<string, unknown> = {}) => ({ ...base, ...extra }) as never;
  const SIN_INTENTOS =
    `Sin intentos: ya no puede subir comprobantes desde el sitio. Si te escribe antes del ${fechaHoraPanel(VENCE)}, ` +
    "márcalo y adjunta su comprobante. Si no te escribe, el pedido se cancela solo 72 h después de vencer.";
  const CON_MARCA =
    `Te escribió el ${fechaHoraPanel(ESCRIBIO)} y el pedido ya no se cancela solo: ` +
    "adjunta su comprobante o cancélalo cuando lo resuelvas.";
  const acciones_ = (f: never) => montar(AccionesEsperando, { fila: f });
  const hora = (a: unknown) => campos(a, "input", (p) => p.type === "datetime-local")[0];
  const nota = (a: unknown) => campos(a, "textarea")[0];

  it("TarjetaEsperando sin intentos: lo dice y explica la marca y la espera de 72 h", () => {
    const t = texto(montar(TarjetaEsperando, { fila: fila() }));
    expect(t).toContain("Sin intentos · último motivo: No se lee");
    expect(t).toContain(SIN_INTENTOS);
    expect(t).not.toContain("Te escribió");
  });

  it("TarjetaEsperando con la marca: dice cuándo escribió y que ya no se cancela solo", () => {
    const t = texto(montar(TarjetaEsperando, { fila: fila({ clienta_escribio_en: ESCRIBIO }) }));
    expect(t).toContain(CON_MARCA);
    expect(t).not.toContain(SIN_INTENTOS);
  });

  it("TarjetaEsperando con intentos no habla de la marca", () => {
    const t = texto(montar(TarjetaEsperando, { fila: fila({ rondas_rechazadas: 2, sin_subida: false }) }));
    expect(t).toContain("Intento 3 de 3 · último motivo: No se lee");
    expect(t).not.toContain("Sin intentos");
  });

  it("AccionesEsperando sin intentos: «Me escribió a tiempo» en lugar de «Extender plazo»", () => {
    const a = acciones_(fila());
    expect(boton(a, "Me escribió a tiempo")).toBeDefined();
    expect(boton(a, "Extender plazo")).toBeUndefined();
    // Con intentos, como antes: se extiende y no hay marca.
    reiniciar();
    const b = acciones_(fila({ sin_subida: false, rondas_rechazadas: 2 }));
    expect(boton(b, "Extender plazo")).toBeDefined();
    expect(boton(b, "Me escribió a tiempo")).toBeUndefined();
  });

  it("el formulario pide la hora y una nota de 5 caracteres o más, y manda la hora en ISO", async () => {
    const f = fila();
    let a = acciones_(f);
    pulsar(a, "Me escribió a tiempo");
    a = acciones_(f);
    expect(props(hora(a)).max).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(props(nota(a)).maxLength).toBe(500);

    pulsar(a, "Guardar la marca");
    await esperar();
    a = acciones_(f);
    expect(error(a)).toBe("Escribe la fecha y la hora de su mensaje.");

    escribir(hora(a), "2026-12-19T10:30");
    escribir(nota(a), "ok");
    a = acciones_(f);
    pulsar(a, "Guardar la marca");
    await esperar();
    a = acciones_(f);
    expect(error(a)).toBe("Escribe una nota (5 caracteres o más).");
    expect(acciones.registrarClientaEscribioAction).not.toHaveBeenCalled();

    escribir(nota(a), "Me mandó su comprobante por WhatsApp");
    a = acciones_(f);
    pulsar(a, "Guardar la marca");
    await esperar();
    expect(confirmar).toHaveBeenCalledOnce();
    expect(pedido()).toMatch(/ya no se cancela solo/);
    expect(acciones.registrarClientaEscribioAction).toHaveBeenCalledWith({
      pagoId: "pg",
      escribioEn: new Date("2026-12-19T10:30").toISOString(),
      nota: "Me mandó su comprobante por WhatsApp",
    });
  });

  it("con la marca ya puesta no la ofrece otra vez ni ofrece extender", () => {
    const a = acciones_(fila({ clienta_escribio_en: ESCRIBIO }));
    expect(boton(a, "Me escribió a tiempo")).toBeUndefined();
    expect(boton(a, "Extender plazo")).toBeUndefined();
    // Adjuntar sigue: es como se resuelve el pedido marcado.
    expect(buscar(a, (n) => n.type === AdjuntarComprobante)).toHaveLength(1);
  });

  // ── B3-bis T20 (a) y (b) · detalles de la revisión de B3 ──

  it("TarjetaEsperando con 8 comprobantes y menos de 3 rechazos dice «Sin intentos», no «Intento n de 3»", () => {
    const t = texto(montar(TarjetaEsperando, { fila: fila({ rondas_rechazadas: 1 }) }));
    expect(t).toContain("Sin intentos · último motivo: No se lee");
    expect(t).not.toMatch(/Intento \d de 3/);
  });

  it("TarjetaEsperando sin intentos y 0 rondas rechazadas (8 de «monto incompleto») pinta la línea", () => {
    const f = fila({ rondas_rechazadas: 0, ultimo_rechazo: "Llegaron $300 de $400" });
    const t = texto(montar(TarjetaEsperando, { fila: f }));
    expect(t).toContain("Sin intentos · último motivo: Llegaron $300 de $400");
    expect(t).not.toMatch(/Intento \d de 3/);
  });

  it("«Me escribió a tiempo» se apaga mientras hay una acción en curso, como los demás botones", () => {
    simularPendiente();
    const a = acciones_(fila());
    expect(props(boton(a, "Me escribió a tiempo")).disabled).toBe(true);
  });

  it("la hora del mensaje no pasa de ahora ni del fin del plazo: max es la menor de las dos", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-19T18:00:00Z"));
    try {
      const maxCon = (venceEn: string | null) => {
        reiniciar();
        const f = fila({ vence_en: venceEn });
        pulsar(acciones_(f), "Me escribió a tiempo");
        return props(hora(acciones_(f))).max;
      };
      const ahora = aLocal("2026-12-19T18:00:00Z");
      // Plazo ya vencido: no puede haber escrito después de él.
      expect(maxCon("2026-12-18T10:00:00Z")).toBe(aLocal("2026-12-18T10:00:00Z"));
      // Plazo por vencer: tampoco en el futuro.
      expect(maxCon(VENCE)).toBe(ahora);
      expect(maxCon(null)).toBe(ahora);
    } finally {
      vi.useRealTimers();
    }
  });

  it("la marca es solo del pago inicial (D3): el saldo de una preventa sin intentos no la ofrece", () => {
    const f = fila({ concepto: "saldo", pedido_estado: "preventa_anticipo" });
    expect(boton(acciones_(f), "Me escribió a tiempo")).toBeUndefined();
    const t = texto(montar(TarjetaEsperando, { fila: f }));
    expect(t).toContain("Sin intentos · último motivo");
    expect(t).not.toContain("márcalo");
  });
});

describe("campos de texto con tope (3i n.º 3)", () => {
  it("AccionesEsperando: motivo del plazo con 500", () => {
    const fila = { pago_id: "pg", pedido_id: "pd", tipo: "transferencia_manual", esperando_aviso: false, pedido_estado: "pendiente_pago" } as never;
    let a = montar(AccionesEsperando, { fila });
    pulsar(a, "Extender plazo");
    a = montar(AccionesEsperando, { fila });
    const motivo = campos(a, "input", (p) => p.type === undefined);
    expect(props(motivo[0]).maxLength).toBe(500);
  });

  it("ExtenderEnBloque: motivo con 500", () => {
    let a = montar(ExtenderEnBloque, {});
    pulsar(a, "Extender en bloque");
    a = montar(ExtenderEnBloque, {});
    expect(props(campos(a, "input", (p) => p.type === undefined)[0]).maxLength).toBe(500);
  });

  it("AdjuntarComprobante: nota 500 en las dos vistas y fecha con max de hoy", () => {
    const m = () => montar(AdjuntarComprobante, { pagoId: "pg", pedidoId: "pd" });
    let a = m();
    pulsar(a, "Adjuntar comprobante de WhatsApp");
    a = m();
    expect(props(campos(a, "input", (p) => p.type === undefined)[0]).maxLength).toBe(500);
    expect(props(campos(a, "input", (p) => p.type === "date")[0]).max).toBe(HOY());
    pulsar(a, "Volver");
    a = m();
    pulsar(a, "Lo vi en mi banco");
    a = m();
    expect(props(campos(a, "textarea")[0]).maxLength).toBe(500);
  });
});

describe("estado que no sobrevive a «Volver» (3i n.º 4)", () => {
  it("AdjuntarComprobante: al reabrir, archivo y nota vuelven vacíos", async () => {
    const m = () => montar(AdjuntarComprobante, { pagoId: "pg", pedidoId: "pd" });
    let a = m();
    pulsar(a, "Adjuntar comprobante de WhatsApp");
    a = m();
    (props(campos(a, "input", (p) => p.type === "file")[0]).onChange as (e: unknown) => void)({
      target: { files: [{ type: "image/png", size: 10 }] },
    });
    escribir(campos(a, "input", (p) => p.type === undefined)[0], "una nota");
    pulsar(a, "Volver");
    a = m();
    pulsar(a, "Lo vi en mi banco");
    a = m();
    expect(props(campos(a, "textarea")[0]).value).toBe("");
    pulsar(a, "Volver");
    a = m();
    pulsar(a, "Adjuntar comprobante de WhatsApp");
    a = m();
    expect(props(campos(a, "input", (p) => p.type === undefined)[0]).value).toBe("");
    pulsar(a, "Adjuntar");
    await esperar();
    expect(error(m())).toBe("Elige el archivo.");
    expect(acciones.prepararAdjuntoPanelAction).not.toHaveBeenCalled();
  });

  it("CancelarPedido: la fecha-hora de «La clienta canceló» no se arrastra al date de la constancia", () => {
    const m = () =>
      montar(CancelarPedido, {
        pedidoId: "pd", rondaEnRevision: false, conPagoAprobado: true, esAdministradora: true, preventaIds: [],
      });
    let a = m();
    pulsar(a, "La clienta canceló…");
    a = m();
    escribir(campos(a, "input", (p) => p.type === "datetime-local")[0], "2026-12-01T10:30");
    pulsar(a, "Volver");
    a = m();
    pulsar(a, "✕ Cancelar pedido");
    a = m();
    (props(campos(a, "select", (p) => p.value === "ofrecer_eleccion")[0]).onChange as (e: unknown) => void)({
      target: { value: "credito" },
    });
    a = m();
    expect(props(campos(a, "input", (p) => p.type === "date")[0]).value).toBe("");
    // y al revés: la fecha de la constancia no llena el datetime-local
    escribir(campos(a, "input", (p) => p.type === "date")[0], "2026-11-30");
    pulsar(a, "Volver");
    a = m();
    pulsar(a, "La clienta canceló…");
    a = m();
    expect(props(campos(a, "input", (p) => p.type === "datetime-local")[0]).value).toBe("2026-12-01T10:30");
  });

  it("CancelarPedido: los campos de fecha no pasan de hoy", () => {
    const m = () =>
      montar(CancelarPedido, {
        pedidoId: "pd", rondaEnRevision: false, conPagoAprobado: true, esAdministradora: true, preventaIds: [],
      });
    let a = m();
    pulsar(a, "La clienta canceló…");
    a = m();
    expect(String(props(campos(a, "input", (p) => p.type === "datetime-local")[0]).max)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });
});

/** B4 T3: el select de causas y la casilla del teléfono de «Cancelar pedido». */
const campoPorId = (arbol: unknown, tipo: string, id: string) => campos(arbol, tipo, (p) => p.id === id)[0];
const elegirCausa = (arbol: unknown, causa: string) =>
  (props(campoPorId(arbol, "select", "id-causa")).onChange as (e: unknown) => void)({ target: { value: causa } });
const marcarTelefono = (arbol: unknown) =>
  (props(campos(arbol, "input", (p) => p.type === "checkbox")[0]).onChange as (e: unknown) => void)({
    target: { checked: true },
  });

describe("CancelarPedido · causas cerradas (B4 T3, C/H17 y D9)", () => {
  const base = { pedidoId: "pd", rondaEnRevision: false, conPagoAprobado: false, esAdministradora: true, preventaIds: [] };
  const cancelar = vi.mocked(cancelarPedidoAction);
  beforeEach(() => cancelar.mockClear());

  function abrirTienda(p: Props) {
    const a = montar(CancelarPedido, p as Parameters<typeof CancelarPedido>[0]);
    pulsar(a, "✕ Cancelar pedido");
    return montar(CancelarPedido, p as Parameters<typeof CancelarPedido>[0]);
  }
  const causas = (arbol: unknown) =>
    buscar(campoPorId(arbol, "select", "id-causa"), (n) => n.type === "option" && props(n).value !== "").map(
      (n) => props(n).value,
    );

  it("antes del envío: un select con las 2 causas de 9.1 a) y b); la única caja de texto es la nota interna", () => {
    const a = abrirTienda(base);
    expect(causas(a)).toEqual(["danada_antes_envio", "error_inventario"]);
    const cajas = campos(a, "textarea");
    expect(cajas.map((c) => props(c).id)).toEqual(["id-nota-interna"]);
    expect(props(cajas[0]).maxLength).toBe(500);
    expect(texto(a)).toContain("Nota interna (no le llega a la clienta)");
    expect(texto(a)).not.toContain("Motivo de la cancelación");
  });

  it("en camino: las 2 causas de 7.3 y 7.4", () => {
    const a = abrirTienda({ ...base, enCamino: true });
    expect(causas(a)).toEqual(["paquete_perdido", "paquete_regreso"]);
  });

  it("en camino la auxiliar no ve el botón (ni «La clienta canceló…»)", () => {
    const a = montar(CancelarPedido, { ...base, esAdministradora: false, enCamino: true });
    expect(boton(a, "✕ Cancelar pedido")).toBeUndefined();
    expect(boton(a, "La clienta canceló…")).toBeUndefined();
  });

  it("en camino la administradora no ve «La clienta canceló…»: se le dice que registre una devolución", () => {
    const a = montar(CancelarPedido, { ...base, enCamino: true });
    expect(boton(a, "✕ Cancelar pedido")).toBeDefined();
    expect(boton(a, "La clienta canceló…")).toBeUndefined();
    expect(texto(a)).toContain("Si la clienta ya no quiere el paquete en camino, registra una devolución");
  });

  it("antes del envío la auxiliar sigue viendo los dos botones si no hay pagos", () => {
    const a = montar(CancelarPedido, { ...base, esAdministradora: false });
    expect(boton(a, "✕ Cancelar pedido")).toBeDefined();
    expect(boton(a, "La clienta canceló…")).toBeDefined();
  });

  it("con preventa, enlaza a Preventa para cuando el proveedor canceló (9.1 c)", () => {
    const a = abrirTienda({ ...base, conPreventa: true });
    expect(buscar(a, (n) => n.type === "a" && props(n).href === "#preventa")).toHaveLength(1);
    expect(texto(a)).toContain("Si el proveedor canceló la preventa");
    expect(texto(a)).toContain("«Cancelar lo marcado…»");
  });

  it("sin preventa no muestra ese enlace", () => {
    const a = abrirTienda(base);
    expect(buscar(a, (n) => n.type === "a" && props(n).href === "#preventa")).toHaveLength(0);
  });

  it("a la auxiliar no le manda a Preventa: «Cancelar lo marcado…» solo lo ve la administradora", () => {
    const a = abrirTienda({ ...base, esAdministradora: false, conPreventa: true });
    expect(buscar(a, (n) => n.type === "a" && props(n).href === "#preventa")).toHaveLength(0);
    expect(texto(a)).not.toContain("Si el proveedor canceló la preventa");
  });

  it("con dinero de un pago incompleto la auxiliar no cancela, aunque no haya pagos aprobados", () => {
    const a = montar(CancelarPedido, { ...base, esAdministradora: false, recibidoParcial: 300 });
    expect(boton(a, "✕ Cancelar pedido")).toBeUndefined();
    expect(texto(a)).toContain("La clienta ya transfirió parte de un pago: solo la administradora puede cancelarlo.");
  });

  it("con dinero de un pago incompleto la administradora ve cuánto llegó y que se le ofrece devolverlo (B4 T14)", () => {
    const a = abrirTienda({ ...base, recibidoParcial: 300 });
    expect(texto(a)).toContain(
      "La clienta ya transfirió $300.00 de un pago incompleto. Al cancelar se le ofrece devolverlo en la tienda web: ella elige reembolso o saldo a favor en «Mi pedido».",
    );
    expect(texto(a)).not.toContain("por fuera");
    reiniciar();
    expect(texto(abrirTienda(base))).not.toContain("ya transfirió");
  });

  it("sin causa no manda nada; con causa manda el código y la nota interna", async () => {
    let a = abrirTienda(base);
    pulsar(a, "✕ Confirmar cancelación");
    await esperar();
    a = montar(CancelarPedido, base);
    expect(error(a)).toBe("Elige la causa de la cancelación.");
    expect(confirmar).not.toHaveBeenCalled();

    elegirCausa(a, "error_inventario");
    a = montar(CancelarPedido, base);
    escribir(campoPorId(a, "textarea", "id-nota-interna"), "Se vendió en el bazar y no se descontó");
    a = montar(CancelarPedido, base);
    pulsar(a, "✕ Confirmar cancelación");
    await esperar();
    expect(cancelar).toHaveBeenCalledWith({
      pedidoId: "pd",
      causa: "error_inventario",
      notaInterna: "Se vendió en el bazar y no se descontó",
      destino: "ofrecer_eleccion",
      constancia: null,
    });
  });

  it("en camino pide la constancia de lo que eligió la clienta, aunque no haya pagos", async () => {
    const p = { ...base, enCamino: true };
    let a = abrirTienda(p);
    elegirCausa(a, "paquete_regreso");
    a = montar(CancelarPedido, p);
    expect(campoPorId(a, "select", "id-medio")).toBeDefined();
    pulsar(a, "✕ Confirmar cancelación");
    await esperar();
    a = montar(CancelarPedido, p);
    expect(error(a)).toBe("Copia lo que eligió la clienta (mínimo 5 letras).");

    escribir(campoPorId(a, "textarea", "id-nota"), "Que mejor se cancele, no voy a estar");
    a = montar(CancelarPedido, p);
    pulsar(a, "✕ Confirmar cancelación");
    await esperar();
    a = montar(CancelarPedido, p);
    expect(error(a)).toBe("Confirma que el teléfono del mensaje coincide con el del pedido.");
    expect(cancelar).not.toHaveBeenCalled();

    marcarTelefono(a);
    a = montar(CancelarPedido, p);
    pulsar(a, "✕ Confirmar cancelación");
    await esperar();
    expect(cancelar).toHaveBeenCalledWith({
      pedidoId: "pd",
      causa: "paquete_regreso",
      notaInterna: "",
      destino: "ofrecer_eleccion",
      constancia: {
        medio: "whatsapp",
        // B7-ter T2 ([6]): vacía la manda vacía; «hoy» lo pone la base (B7-quater T1, [8]; la acción la manda nula).
        fecha: "",
        telefono_coincide: true,
        nota: "Que mejor se cancele, no voy a estar",
      },
    });
  });
});

describe("textos del panel (3i n.º 9)", () => {
  const base = { pedidoId: "pd", rondaEnRevision: false, conPagoAprobado: false, esAdministradora: true, preventaIds: [] };

  it("cancelar un pedido que ya salió no promete que el inventario vuelve solo", () => {
    const p = { ...base, enCamino: true };
    let a = montar(CancelarPedido, p);
    pulsar(a, "✕ Cancelar pedido");
    a = montar(CancelarPedido, p);
    expect(texto(a)).toMatch(/paquete ya salió/);
    // B4 T3: en camino hace falta la causa y la constancia de lo que eligió la clienta.
    elegirCausa(a, "paquete_regreso");
    a = montar(CancelarPedido, p);
    escribir(campoPorId(a, "textarea", "id-nota"), "Que mejor se cancele, no voy a estar");
    marcarTelefono(a);
    a = montar(CancelarPedido, p);
    pulsar(a, "✕ Confirmar cancelación");
    expect(pedido()).toMatch(/paquete ya salió/);
  });

  it("pagado en camino: el inventario se repone cuando la pieza vuelva y se registre (B4 T2, D11)", () => {
    const p = { ...base, enCamino: true, conPagoAprobado: true };
    let a = montar(CancelarPedido, p);
    pulsar(a, "✕ Cancelar pedido");
    a = montar(CancelarPedido, p);
    expect(texto(a)).toContain(
      "El paquete ya salió: el inventario se repone cuando la pieza vuelva y lo registres en «Paquete por volver».",
    );
    expect(texto(a)).not.toMatch(/el sistema repone el inventario igual/);
  });

  it("contra entrega en camino sin cobro: la pieza deja de contar, no se repone (B4 T3)", () => {
    const p = { ...base, enCamino: true, contraEntregaSinCobro: true };
    let a = montar(CancelarPedido, p);
    pulsar(a, "✕ Cancelar pedido");
    a = montar(CancelarPedido, p);
    expect(texto(a)).toMatch(/paquete ya salió/);
    expect(texto(a)).toContain("la pieza deja de contar en el inventario");
    expect(texto(a)).not.toMatch(/repone el inventario/);
    // B4 T2: ya no se suma a mano; se registra en «Paquete por volver».
    expect(texto(a)).toContain("cuando vuelva, regístralo en «Paquete por volver»");
    expect(texto(a)).not.toMatch(/ajuste en Inventario/);
  });

  it("cancelar un pedido sin enviar sigue diciendo que se repone el inventario", () => {
    let a = montar(CancelarPedido, base);
    pulsar(a, "✕ Cancelar pedido");
    a = montar(CancelarPedido, base);
    expect(texto(a)).toMatch(/se repone el inventario/);
    expect(texto(a)).not.toMatch(/paquete ya salió/);
  });

  it("PreventaPedido: sin casilla (pedido cerrado) el renglón no lleva un label sin control", () => {
    const renglon = {
      id: "r1", producto_nombre: "Pluma", variante_desc: null, cantidad: 1, es_preventa: true, saldo_monto: 10,
      llegada_prometida: null, llegada_registrada_en: null, cancelado_en: null, cancelacion_causa: null,
    };
    const resumen = { preventa: [renglon], porLlegar: [renglon], mixto: false, atrasado: false };
    const existencia = { listaEn: null, enviadaEn: null, guia: null, cargoPendiente: false };
    for (const estado of ["entregado", "cancelado", "preventa_anticipo"]) {
      reiniciar();
      const a = montar(PreventaPedido, {
        pedidoId: "pd", estado, esAdministradora: true, resumen, existencia, paqueteria: null,
      } as never);
      const ids = new Set(buscar(a, (n) => props(n).id !== undefined).map((n) => props(n).id));
      for (const l of buscar(a, (n) => n.type === "label")) {
        expect(ids.has(props(l).htmlFor), `${estado}: label para ${String(props(l).htmlFor)}`).toBe(true);
      }
    }
  });
});

// B4 T10 (C/H8; nota del orquestador): en un mixto atrasado con lo de existencia ya enviado, esas
// piezas están en camino (o ya con la clienta) aunque el pedido siga esperando la preventa.
describe("CancelarPedido · mixto con lo de existencia fuera (B4 T10)", () => {
  const base = {
    pedidoId: "pd", rondaEnRevision: false, conPagoAprobado: true, esAdministradora: true,
    preventaIds: ["r-pv"], conPreventa: true,
  };
  const causas = (arbol: unknown) =>
    buscar(campoPorId(arbol, "select", "id-causa"), (n) => n.type === "option" && props(n).value !== "").map(
      (n) => props(n).value,
    );
  const registrar = vi.mocked(cancelarSoloPreventaAction);
  beforeEach(() => registrar.mockClear());

  it("en camino: solo las causas de 7.3 y 7.4, con la constancia, y lo de existencia vuelve cuando regrese", () => {
    const p = { ...base, existencia: "en_camino" as const };
    let a = montar(CancelarPedido, p);
    pulsar(a, "✕ Cancelar pedido");
    a = montar(CancelarPedido, p);
    expect(causas(a)).toEqual(["paquete_perdido", "paquete_regreso"]);
    expect(campoPorId(a, "select", "id-medio")).toBeDefined();
    expect(texto(a)).toContain(
      "Lo de existencia ya salió: esas piezas vuelven al inventario cuando regresen y lo registres en «Paquete por volver».",
    );
  });

  // B5-bis T14: lo que pidió la clienta va por «Cancelar solo la preventa (la clienta lo pidió)».
  it("en camino la clienta todavía puede cancelar su preventa desde aquí, y solo la preventa", async () => {
    const p = { ...base, existencia: "en_camino" as const };
    let a = montar(CancelarPedido, p);
    expect(boton(a, "La clienta canceló…")).toBeUndefined();
    pulsar(a, SOLO_PREVENTA);
    a = montar(CancelarPedido, p);
    expect(texto(a)).not.toContain("Todo el pedido");
    escribir(campoPorId(a, "textarea", "id-dijo"), "Ya no quiero la preventa");
    marcarTelefono(a);
    a = montar(CancelarPedido, p);
    pulsar(a, "Registrar que canceló la preventa");
    await esperar();
    expect(registrar).toHaveBeenCalledWith(expect.objectContaining({ pedidoId: "pd", recibido: null }));
  });

  it("en camino la auxiliar no cancela por la tienda, pero sí registra lo que pidió la clienta", () => {
    const a = montar(CancelarPedido, { ...base, conPagoAprobado: false, esAdministradora: false, existencia: "en_camino" });
    expect(boton(a, "✕ Cancelar pedido")).toBeUndefined();
    expect(boton(a, SOLO_PREVENTA)).toBeDefined();
  });

  it("ya entregada: no se cancela por la tienda; lo dice y deja cancelar solo la preventa", () => {
    const a = montar(CancelarPedido, { ...base, existencia: "entregada" });
    expect(boton(a, "✕ Cancelar pedido")).toBeUndefined();
    expect(texto(a)).toContain(
      "Lo de existencia ya se entregó: para cancelar todo, la clienta las devuelve (regístralo en Reembolsos) y la preventa se cancela aparte.",
    );
    expect(boton(a, SOLO_PREVENTA)).toBeDefined();
  });
});

const SOLO_PREVENTA = "Cancelar solo la preventa (la clienta lo pidió)";

describe("CancelarPedido · cancelar solo la preventa (B5-bis T14; T&C 8.2, 8.3 y 7.4)", () => {
  const base = {
    pedidoId: "pd", rondaEnRevision: false, conPagoAprobado: true, esAdministradora: true,
    preventaIds: ["r-pv"], conPreventa: false, existencia: "en_camino" as const,
  };
  const solo = vi.mocked(cancelarSoloPreventaAction);
  beforeEach(() => solo.mockClear());
  const abrir = (p: Props) => {
    const a = montar(CancelarPedido, p as Parameters<typeof CancelarPedido>[0]);
    pulsar(a, SOLO_PREVENTA);
    return montar(CancelarPedido, p as Parameters<typeof CancelarPedido>[0]);
  };

  it("pide la constancia (medio, cuándo avisó, teléfono y su mensaje) y manda la fecha del aviso", async () => {
    let a = abrir(base);
    expect(campoPorId(a, "select", "id-medio")).toBeDefined();
    expect(campos(a, "input", (q) => q.type === "datetime-local")).toHaveLength(1);
    // Sin comprobante en revisión no pide lo que llegó.
    expect(campoPorId(a, "input", "id-recibido")).toBeUndefined();
    expect(texto(a)).toContain("se le devuelve lo que pagó por ella");
    pulsar(a, "Registrar que canceló la preventa");
    await esperar();
    expect(error(montar(CancelarPedido, base))).toBe("Copia lo que dijo la clienta (mínimo 5 letras).");
    a = montar(CancelarPedido, base);
    escribir(campoPorId(a, "textarea", "id-dijo"), "Ya no quiero la preventa");
    a = montar(CancelarPedido, base);
    pulsar(a, "Registrar que canceló la preventa");
    await esperar();
    expect(error(montar(CancelarPedido, base))).toBe("Confirma que el teléfono del mensaje coincide con el del pedido.");
    expect(solo).not.toHaveBeenCalled();
    a = montar(CancelarPedido, base);
    (props(campoPorId(a, "select", "id-medio")).onChange as (e: unknown) => void)({ target: { value: "correo" } });
    escribir(campos(a, "input", (q) => q.type === "datetime-local")[0], "2026-12-01T10:30");
    marcarTelefono(a);
    a = montar(CancelarPedido, base);
    pulsar(a, "Registrar que canceló la preventa");
    await esperar();
    expect(solo).toHaveBeenCalledWith({
      pedidoId: "pd",
      origen: "correo",
      avisadoEn: new Date("2026-12-01T10:30").toISOString(),
      telefonoCoincide: true,
      nota: "Ya no quiero la preventa",
      recibido: null,
    });
  });

  it("con el comprobante del saldo en revisión: la administradora registra lo que llegó y cancela solo la preventa", async () => {
    const p = { ...base, rondaEnRevision: true, saldoEnRevision: 50 };
    let a = montar(CancelarPedido, p);
    // Sigue diciendo que hay un comprobante por revisar.
    expect(texto(a)).toContain("Hay un comprobante por revisar");
    expect(boton(a, "La clienta canceló…")).toBeUndefined();
    a = abrir(p);
    expect(props(campoPorId(a, "input", "id-recibido")).value).toBe("50");
    expect(campoPorId(a, "input", "id-fecha-transferencia")).toBeDefined();
    escribir(campoPorId(a, "input", "id-recibido"), "");
    escribir(campoPorId(a, "textarea", "id-dijo"), "Ya no quiero la preventa");
    marcarTelefono(a);
    a = montar(CancelarPedido, p);
    pulsar(a, "Registrar que canceló la preventa");
    await esperar();
    expect(error(montar(CancelarPedido, p))).toBe("Escribe cuánto llegó del saldo en total.");
    a = montar(CancelarPedido, p);
    escribir(campoPorId(a, "input", "id-recibido"), "50");
    escribir(campoPorId(a, "input", "id-fecha-transferencia"), "2026-12-18");
    escribir(campoPorId(a, "input", "id-referencia-saldo"), "REF-9");
    a = montar(CancelarPedido, p);
    pulsar(a, "Registrar que canceló la preventa");
    await esperar();
    expect(solo).toHaveBeenCalledWith(
      expect.objectContaining({ recibido: { monto: 50, fechaTransferencia: "2026-12-18", referencia: "REF-9" } }),
    );
  });

  // B7-ter T2 ([6]): «Fecha de la transferencia (vacío = hoy)» vacía se manda vacía: «hoy» lo pone la
  // base con su reloj y la fecha de la tienda (B7-quater T1, [8]), no el navegador.
  it("con la fecha de la transferencia vacía la manda vacía (la pone la base)", async () => {
    const p = { ...base, rondaEnRevision: true, saldoEnRevision: 50 };
    let a = abrir(p);
    expect(props(campoPorId(a, "input", "id-fecha-transferencia")).value).toBe("");
    escribir(campoPorId(a, "textarea", "id-dijo"), "Ya no quiero la preventa");
    marcarTelefono(a);
    a = montar(CancelarPedido, p);
    pulsar(a, "Registrar que canceló la preventa");
    await esperar();
    expect(solo).toHaveBeenCalledWith(
      expect.objectContaining({ recibido: { monto: 50, fechaTransferencia: "", referencia: undefined } }),
    );
  });

  // B6 T10 (5): aprobar_revision compara con el saldo completo lo que llegó EN TOTAL (como «Aprobar» en
  // Comprobantes, que suma lo de la ronda a lo que ya llegó). La etiqueta lo pide así y dice lo de antes.
  it("con rondas anteriores de «monto incompleto»: pide y rellena el total que llegó del saldo, sumando todas sus transferencias", async () => {
    const p = { ...base, rondaEnRevision: true, saldoEnRevision: 500, saldoYaLlego: 200 };
    const a = abrir(p);
    expect(texto(a)).toContain("Cuánto llegó del saldo en total (suma todas sus transferencias)");
    expect(texto(a)).not.toContain("Cuánto llegó de la transferencia del saldo");
    expect(texto(a)).toContain(
      "Antes de esta transferencia ya habían llegado $200.00 de este saldo: van incluidos en el total.",
    );
    expect(props(campoPorId(a, "input", "id-recibido")).value, "el saldo completo: lo de antes y lo de esta").toBe("500");
    escribir(campoPorId(a, "textarea", "id-dijo"), "Ya no quiero la preventa");
    marcarTelefono(a);
    pulsar(montar(CancelarPedido, p), "Registrar que canceló la preventa");
    await esperar();
    expect(solo).toHaveBeenCalledWith(expect.objectContaining({ recibido: expect.objectContaining({ monto: 500 }) }));
    reiniciar();
    // Sin rondas anteriores no hay nada que sumar: no lo dice.
    expect(texto(abrir({ ...p, saldoYaLlego: 0 }))).not.toContain("Antes de esta transferencia");
  });

  it("con el comprobante del saldo en revisión la auxiliar no lo ve (registrar dinero es de la administradora)", () => {
    const a = montar(CancelarPedido, { ...base, esAdministradora: false, rondaEnRevision: true, saldoEnRevision: 50 });
    expect(texto(a)).toContain("Hay un comprobante por revisar");
    expect(boton(a, SOLO_PREVENTA)).toBeUndefined();
  });

  it("con otro comprobante en revisión (no el del saldo) no aparece", () => {
    const a = montar(CancelarPedido, { ...base, rondaEnRevision: true, saldoEnRevision: null });
    expect(boton(a, SOLO_PREVENTA)).toBeUndefined();
  });

  // B5-bis T16 (4): con un comprobante en revisión y lo de existencia fuera, la ficha dice qué usar.
  describe("con un comprobante en revisión y lo de existencia fuera, dice que use «Cancelar solo la preventa» (B5-bis T16)", () => {
    const LUEGO =
      "Lo de existencia ya salió: si la clienta pidió cancelar solo la preventa, revisa primero ese comprobante y luego usa «Cancelar solo la preventa (la clienta lo pidió)».";
    const LA_ADMINISTRADORA =
      "Lo de existencia ya salió: si la clienta pidió cancelar solo la preventa, la administradora lo registra aquí con «Cancelar solo la preventa (la clienta lo pidió)» y lo que llegó del saldo.";

    it("otro comprobante (no el del saldo): primero se revisa y luego se usa la acción", () => {
      for (const esAdministradora of [true, false]) {
        reiniciar();
        const a = montar(CancelarPedido, { ...base, esAdministradora, rondaEnRevision: true, saldoEnRevision: null });
        expect(texto(a)).toContain("Hay un comprobante por revisar");
        expect(texto(a)).toContain(LUEGO);
      }
    });

    it("también con lo de existencia ya entregado", () => {
      const a = montar(CancelarPedido, { ...base, existencia: "entregada", rondaEnRevision: true, saldoEnRevision: null });
      expect(texto(a)).toContain(LUEGO);
    });

    it("el del saldo, a la auxiliar: lo registra la administradora", () => {
      const a = montar(CancelarPedido, { ...base, esAdministradora: false, rondaEnRevision: true, saldoEnRevision: 50 });
      expect(texto(a)).toContain(LA_ADMINISTRADORA);
      expect(texto(a)).not.toContain(LUEGO);
    });

    it("el del saldo, a la administradora: el botón, sin repetir el texto", () => {
      const a = montar(CancelarPedido, { ...base, rondaEnRevision: true, saldoEnRevision: 50 });
      expect(boton(a, SOLO_PREVENTA)).toBeDefined();
      expect(texto(a)).not.toContain(LUEGO);
      expect(texto(a)).not.toContain(LA_ADMINISTRADORA);
    });

    // B6 T10 (10): en camino la ficha no monta «Cancelar pedido» para la auxiliar (page.tsx,
    // pedidoCancelable), así que «luego la administradora usa…» nunca se veía: se quitó.
    it("el paquete de la preventa en camino (7.4): primero se revisa y luego se usa la acción", () => {
      const p = { ...base, existencia: null, enCamino: true, paqueteDeLaPreventa: true, rondaEnRevision: true, saldoEnRevision: null };
      expect(texto(montar(CancelarPedido, p))).toContain(LUEGO);
    });

    it("sin lo de existencia fuera, o sin preventa viva, no lo dice", () => {
      const sinFuera = montar(CancelarPedido, { ...base, existencia: null, rondaEnRevision: true, saldoEnRevision: null });
      expect(texto(sinFuera)).toContain("Hay un comprobante por revisar");
      expect(texto(sinFuera)).not.toContain("Lo de existencia ya salió");
      reiniciar();
      const sinPreventa = montar(CancelarPedido, { ...base, preventaIds: [], rondaEnRevision: true, saldoEnRevision: null });
      expect(texto(sinPreventa)).not.toContain("Lo de existencia ya salió");
    });
  });

  it("paquete de la preventa en camino (7.4): solo la administradora, y el dinero y el inventario vuelven con «Paquete por volver»", async () => {
    const p = { ...base, existencia: null, enCamino: true, paqueteDeLaPreventa: true, envioCosto: 150 };
    const a = abrir(p);
    expect(texto(a)).toContain(
      "El inventario de la preventa se repone cuando el paquete vuelva y lo registres en «Paquete por volver». Lo de existencia se queda con ella.",
    );
    // B6 T10 (1; T&C 8.7): con el paquete en camino no se ofrece nada todavía.
    const AL_VOLVER =
      "Se cancela solo la preventa. El reembolso se ofrece cuando registres que el paquete volvió (o que no volvió) en «Paquete por volver»: lo que pagó por ella y el envío; ella elige reembolso o saldo a favor en «Mi pedido».";
    expect(texto(a)).toContain(AL_VOLVER);
    expect(texto(a)).not.toContain("se le devuelve lo que pagó por ella");
    escribir(campoPorId(a, "textarea", "id-dijo"), "Ya no quiero la preventa");
    marcarTelefono(a);
    pulsar(montar(CancelarPedido, p), "Registrar que canceló la preventa");
    await esperar();
    expect(pedido()).toContain(AL_VOLVER);
    reiniciar();
    expect(montar(CancelarPedido, { ...p, esAdministradora: false })).toBeNull();
  });

  // B7 T0 (3): con el envío gratis no hay envío que devolver (registrar_regreso_paquete solo lo ofrece si
  // envio_costo > 0): el aviso no lo promete.
  it("paquete de la preventa en camino con el envío gratis: no dice «y el envío»", async () => {
    const p = { ...base, existencia: null, enCamino: true, paqueteDeLaPreventa: true, envioCosto: 0 };
    const a = abrir(p);
    const AL_VOLVER_SIN_ENVIO =
      "Se cancela solo la preventa. El reembolso se ofrece cuando registres que el paquete volvió (o que no volvió) en «Paquete por volver»: lo que pagó por ella; ella elige reembolso o saldo a favor en «Mi pedido».";
    expect(texto(a)).toContain(AL_VOLVER_SIN_ENVIO);
    expect(texto(a)).not.toContain("y el envío");
    escribir(campoPorId(a, "textarea", "id-dijo"), "Ya no quiero la preventa");
    marcarTelefono(a);
    pulsar(montar(CancelarPedido, p), "Registrar que canceló la preventa");
    await esperar();
    expect(pedido()).toContain(AL_VOLVER_SIN_ENVIO);
  });

  it("«Paquete por volver»: lo que se ofrece al marcarlo dice el envío solo si costó", () => {
    expect(seOfreceAlVolver(150)).toBe("lo que pagó por la preventa y el envío");
    expect(seOfreceAlVolver(0)).toBe("lo que pagó por la preventa");
  });

  it("sin renglones de preventa vivos no aparece", () => {
    expect(boton(montar(CancelarPedido, { ...base, preventaIds: [] }), SOLO_PREVENTA)).toBeUndefined();
    reiniciar();
    expect(
      boton(montar(CancelarPedido, { ...base, existencia: null, enCamino: true, paqueteDeLaPreventa: false }), SOLO_PREVENTA),
    ).toBeUndefined();
  });
});

/**
 * B7-quater T1 ([7]): «Cuándo avisó (vacío = ahora)» y «Cuándo lo pidió (vacío = ahora)» vacíos se mandan
 * nulos: la hora la pone la base (`now()`), no el reloj de la computadora de la dueña. Con el reloj
 * adelantado más que los segundos que llevaba el minuto, la base veía la hora como futura (AVISO_FUTURO).
 */
describe("«vacío = ahora» lo pone la base: el panel manda nulo (B7-quater T1, [7])", () => {
  const base = { pedidoId: "pd", rondaEnRevision: false, conPagoAprobado: true, esAdministradora: true, preventaIds: [] };
  const clienta = vi.mocked(registrarCancelacionClientaAction);
  const solo = vi.mocked(cancelarSoloPreventaAction);
  const existencia = vi.mocked(registrarPedidoExistenciaAction);
  beforeEach(() => {
    clienta.mockClear();
    solo.mockClear();
    existencia.mockClear();
    existencia.mockResolvedValue({ ok: true, datos: {} });
    vi.useFakeTimers({ toFake: ["Date"] });
    // El reloj de la computadora va un día adelante: lo que mande no puede salir de aquí.
    vi.setSystemTime(new Date("2030-01-01T12:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("«La clienta canceló…» sin «Cuándo avisó» manda avisadoEn nulo; escrito, la hora escrita", async () => {
    let a = montar(CancelarPedido, base);
    pulsar(a, "La clienta canceló…");
    a = montar(CancelarPedido, base);
    expect(props(campos(a, "input", (p) => p.type === "datetime-local")[0]).value).toBe("");
    escribir(campoPorId(a, "textarea", "id-dijo"), "Escribió que ya no lo quiere");
    marcarTelefono(a);
    a = montar(CancelarPedido, base);
    pulsar(a, "Registrar cancelación de la clienta");
    await esperar();
    expect(clienta).toHaveBeenCalledWith(expect.objectContaining({ avisadoEn: null }));
    a = montar(CancelarPedido, base);
    escribir(campos(a, "input", (p) => p.type === "datetime-local")[0], "2026-12-01T10:30");
    a = montar(CancelarPedido, base);
    pulsar(a, "Registrar cancelación de la clienta");
    await esperar();
    expect(clienta).toHaveBeenLastCalledWith(
      expect.objectContaining({ avisadoEn: new Date("2026-12-01T10:30").toISOString() }),
    );
  });

  it("«Cancelar solo la preventa» sin «Cuándo avisó» manda avisadoEn nulo", async () => {
    const p = { ...base, preventaIds: ["r-pv"], conPreventa: false, existencia: "en_camino" as const };
    let a = montar(CancelarPedido, p);
    pulsar(a, SOLO_PREVENTA);
    a = montar(CancelarPedido, p);
    escribir(campoPorId(a, "textarea", "id-dijo"), "Ya no quiero la preventa");
    marcarTelefono(a);
    a = montar(CancelarPedido, p);
    pulsar(a, "Registrar que canceló la preventa");
    await esperar();
    expect(solo).toHaveBeenCalledWith(expect.objectContaining({ avisadoEn: null, recibido: null }));
  });

  it("«Registrar lo que pidió» (lo de existencia) sin «Cuándo lo pidió» manda avisadoEn nulo", async () => {
    const renglon = {
      id: "r1", producto_nombre: "Pluma", variante_desc: null, cantidad: 1, es_preventa: true, saldo_monto: 10,
      llegada_prometida: null, llegada_registrada_en: null, cancelado_en: null, cancelacion_causa: null,
    };
    const p = {
      pedidoId: "pd", estado: "preventa_anticipo", esAdministradora: true, paqueteria: null,
      resumen: { preventa: [renglon], porLlegar: [renglon], mixto: true, atrasado: true },
      existencia: { listaEn: null, guia: null, cargoPendiente: false, enviadaEn: null, entregadaEn: null },
    } as never;
    let a = montar(PreventaPedido, p);
    expect(texto(a)).toContain("Cuándo lo pidió (vacío = ahora)");
    escribir(campoPorId(a, "input", "id-nota"), "Que me manden ya lo de existencia");
    a = montar(PreventaPedido, p);
    pulsar(a, "Registrar lo que pidió");
    await esperar();
    expect(existencia).toHaveBeenCalledWith({
      pedidoId: "pd",
      origen: "whatsapp",
      avisadoEn: null,
      nota: "Que me manden ya lo de existencia",
    });
  });
});

describe("PreventaPedido · «Lo de existencia ya se entregó» (B4 T10, C/H8)", () => {
  const renglon = {
    id: "r1", producto_nombre: "Pluma", variante_desc: null, cantidad: 1, es_preventa: true, saldo_monto: 10,
    llegada_prometida: null, llegada_registrada_en: null, cancelado_en: null, cancelacion_causa: null,
  };
  const resumen = { preventa: [renglon], porLlegar: [renglon], mixto: true, atrasado: true };
  const montarCon = (existencia: Record<string, unknown>, estado = "preventa_anticipo") =>
    montar(PreventaPedido, {
      pedidoId: "pd", estado, esAdministradora: false, resumen, paqueteria: null,
      existencia: { listaEn: "2026-12-01T18:00:00Z", guia: "GUIA-1", cargoPendiente: false, ...existencia },
    } as never);
  beforeEach(() => entregada.mockClear());

  it("con lo de existencia enviado y sin fecha, ofrece marcarla (también a la auxiliar) y confirma", async () => {
    const a = montarCon({ enviadaEn: "2026-12-02T18:00:00Z", entregadaEn: null });
    pulsar(a, "Lo de existencia ya se entregó");
    await esperar();
    expect(pedido()).toMatch(/5 días hábiles/);
    expect(entregada).toHaveBeenCalledWith("pd");
  });

  it("ya marcada: dice cuándo y no repite el botón", () => {
    const a = montarCon({ enviadaEn: "2026-12-02T18:00:00Z", entregadaEn: "2026-12-04T18:00:00Z" });
    expect(boton(a, "Lo de existencia ya se entregó")).toBeUndefined();
    expect(texto(a)).toContain(`Se entregó el ${fechaHoraPanel("2026-12-04T18:00:00Z")}`);
  });

  it("sin lo de existencia enviado, o ya enviada la preventa, no aparece", () => {
    expect(boton(montarCon({ enviadaEn: null, entregadaEn: null }), "Lo de existencia ya se entregó")).toBeUndefined();
    reiniciar();
    expect(
      boton(montarCon({ enviadaEn: "2026-12-02T18:00:00Z", entregadaEn: null }, "enviado"), "Lo de existencia ya se entregó"),
    ).toBeUndefined();
  });
});

describe("PaquetePorVolver · «Ya volvió» y «No volvió» (B4 T2, D11)", () => {
  const base = { pedidoId: "pd" };
  const nota = (a: unknown) => campos(a, "textarea")[0];

  it("sin nota (5 letras o más) no registra nada y lo dice", async () => {
    let a = montar(PaquetePorVolver, base);
    escribir(nota(a), "  ok ");
    a = montar(PaquetePorVolver, base);
    pulsar(a, "Ya volvió");
    await esperar();
    a = montar(PaquetePorVolver, base);
    expect(error(a)).toBe("Escribe qué pasó con el paquete (de 5 a 300 letras).");
    expect(confirmar).not.toHaveBeenCalled();
    expect(regreso).not.toHaveBeenCalled();
  });

  it("«Ya volvió» confirma que las piezas vuelven al inventario y manda la nota", async () => {
    let a = montar(PaquetePorVolver, base);
    expect(props(nota(a)).maxLength).toBe(300);
    escribir(nota(a), "Llegó por Estafeta, caja completa");
    a = montar(PaquetePorVolver, base);
    pulsar(a, "Ya volvió");
    await esperar();
    expect(pedido()).toMatch(/vuelven al inventario/);
    expect(regreso).toHaveBeenCalledWith({ pedidoId: "pd", volvio: true, nota: "Llegó por Estafeta, caja completa" });
  });

  it("«No volvió» confirma que el inventario no cambia", async () => {
    let a = montar(PaquetePorVolver, base);
    escribir(nota(a), "La paquetería lo dio por perdido");
    a = montar(PaquetePorVolver, base);
    pulsar(a, "No volvió");
    await esperar();
    expect(pedido()).toMatch(/inventario no cambia/);
    // B4 T11 (revisión de T2): registrar_regreso_paquete responde ya_registrado después;
    // el diálogo lo dice y explica qué hacer si el paquete llega luego.
    expect(pedido()).toMatch(/No se puede deshacer/);
    expect(pedido()).toMatch(/suma sus piezas a mano en Inventario/);
    expect(regreso).toHaveBeenCalledWith({ pedidoId: "pd", volvio: false, nota: "La paquetería lo dio por perdido" });
  });
});

describe("MarcarRecibida · el texto sigue a la regla de la BD (3j hallazgo 6)", () => {
  const enviar = (cancela: boolean, esRevocacion = true) => {
    const a = montar(MarcarRecibida, { devolucionId: "d", pedidoId: "p", esRevocacion, cancela });
    const form = campos(a, "form")[0];
    // los campos de la recepción son «required»; la prueba solo mira el texto de la confirmación
    (props(form).onSubmit as (e: unknown) => void)({ preventDefault: vi.fn() });
    return pedido();
  };

  it("cancela: avisa que se cancela el pedido y nace el reembolso de lo pagado", () => {
    expect(enviar(true)).toMatch(/se cancela el pedido/);
  });

  it("no cancela (parcial, o todas las piezas con espera de preventa): habla solo de esas piezas", () => {
    const texto = enviar(false);
    expect(texto).toMatch(/Esas piezas regresan al inventario/);
    expect(texto).not.toMatch(/se cancela el pedido/);
  });

  it("una reclamación (no revocación) no pregunta", () => {
    confirmar.mockClear();
    enviar(false, false);
    expect(confirmar).not.toHaveBeenCalled();
  });
});

// B4 T6 (C/H3; T&C 8.4, D2, D3): una revocación se rechaza solo si llegó incompleta o sin empaque (la
// pieza usada va por descuento con fotos) y la tienda paga regresar las piezas; una reclamación solo
// «no procede», con la explicación que lee la clienta.
describe("RechazarDevolucion · motivos por tipo y el regreso a cargo de la tienda (B4 T6)", () => {
  const valores = (a: unknown) => campos(a, "option").map((o) => props(o).value);
  const enviar = async (a: unknown) => {
    (props(campos(a, "form")[0]).onSubmit as (e: unknown) => void)({ preventDefault: vi.fn() });
    await esperar();
  };

  it("revocación: solo «incompleta» y «sin empaque»; la confirmación dice que la tienda paga el envío", async () => {
    rechazo.mockClear();
    const props_ = { devolucionId: "d", pedidoId: "p", esRevocacion: true };
    let a = montar(RechazarDevolucion, props_);
    expect(valores(a)).toEqual(["incompleta", "sin_empaque"]);
    // La nota no viaja en el correo (solo el motivo de la lista): que no parezca que la lee la clienta.
    expect(texto(a)).toContain("Nota interna (la clienta no la ve)");
    expect(texto(a)).not.toContain("la lee la clienta");
    escribir(campos(a, "textarea")[0], "Faltó la caja");
    a = montar(RechazarDevolucion, props_);
    await enviar(a);
    expect(pedido()).toContain("Le escribes por WhatsApp para regresarle sus piezas; la tienda paga ese envío.");
    expect(pedido()).not.toMatch(/a su costo/);
    expect(rechazo).toHaveBeenCalledWith({ devolucionId: "d", pedidoId: "p", motivo: "incompleta", nota: "Faltó la caja" });
  });

  it("reclamación: solo «no procede», con una explicación de 10 a 300 caracteres que lee la clienta", async () => {
    rechazo.mockClear();
    const props_ = { devolucionId: "d", pedidoId: "p", esRevocacion: false };
    let a = montar(RechazarDevolucion, props_);
    expect(valores(a)).toEqual(["no_procede"]);
    const nota = campos(a, "textarea")[0];
    expect(props(nota)).toMatchObject({ required: true, minLength: 10, maxLength: 300 });
    expect(texto(a)).toContain("la lee la clienta");
    escribir(nota, "El rayón no viene de fábrica");
    a = montar(RechazarDevolucion, props_);
    await enviar(a);
    expect(pedido()).toContain("la tienda paga ese envío");
    expect(rechazo).toHaveBeenCalledWith({
      devolucionId: "d",
      pedidoId: "p",
      motivo: "no_procede",
      nota: "El rayón no viene de fábrica",
    });
  });
});

// B4 T7 (C/H4; T&C 10.7, D7): en «Por transferir», la administradora registra el cambio a saldo a
// favor que la clienta pidió por WhatsApp, sin «Reabrir» (que le manda el correo de un rechazo
// bancario que no pasó); si la clienta cambió mientras tanto, «Marcar transferido» lo dice.
// B4-bis T18b (n.º 10): cada renglón arranca en lo que dice piezasAReponer (1, o 0 si la reclamación
// nombra varias piezas), no en todas las que compró.
describe("ReponerPieza · cuántas de cada renglón al abrir (B4-bis T18b)", () => {
  it("arranca en el inicial de cada renglón y solo manda las que tienen más de 0", async () => {
    const renglones = [
      { id: "a", descripcion: "Figura Rosa", cantidad: 3, inicial: 1 },
      { id: "b", descripcion: "Peluche", cantidad: 2, inicial: 0 },
    ];
    const abrir = () => montar(ReponerPieza, { devolucionId: "d1", pedidoId: "p1", renglones });
    const a = abrir();
    const campo = (n: string) => campos(a, "input", (p) => p["aria-label"] === `Piezas de ${n}`)[0];
    expect(props(campo("Figura Rosa")).value).toBe(1);
    expect(props(campo("Peluche")).value).toBe(0);
    (props(campos(a, "form")[0]).onSubmit as (e: unknown) => void)({ preventDefault: vi.fn() });
    await esperar();
    expect(pedido()).toContain("Sale del inventario 1 pieza para mandársela a la clienta.");
  });
});

describe("Por transferir · cambiar a saldo a favor (B4 T7)", () => {
  const ids = { compensacionId: "c1", pedidoId: "p1" };

  it("RegistrarEleccion en por_transferir solo ofrece «Saldo a favor», sin CLABE, y lo registra", async () => {
    let a = montar(RegistrarEleccion, { ...ids, opciones: ["credito"], telefono: "744 000 1234", cambioASaldo: true });
    expect(texto(a)).toContain("Cambiar a saldo a favor (lo pidió por WhatsApp)");
    expect(texto(a)).toMatch(/se borra la CLABE y ya no se transfiere/);
    const opciones = campos(a, "option");
    expect(opciones.map((o) => props(o).value)).toEqual(["credito"]);
    expect(texto(opciones[0])).toBe("Saldo a favor");
    expect(texto(a)).not.toContain("CLABE (18 dígitos)");
    (props(campos(a, "input", (p) => p.type === "checkbox")[0]).onChange as (e: unknown) => void)({
      target: { checked: true },
    });
    a = montar(RegistrarEleccion, { ...ids, opciones: ["credito"], telefono: "744 000 1234", cambioASaldo: true });
    escribir(campos(a, "textarea")[0], "Me pidió saldo a favor por WhatsApp");
    a = montar(RegistrarEleccion, { ...ids, opciones: ["credito"], telefono: "744 000 1234", cambioASaldo: true });
    (props(campos(a, "form")[0]).onSubmit as (e: unknown) => void)({ preventDefault: vi.fn() });
    await esperar();
    expect(compensa.registrarEleccionAction).toHaveBeenCalledWith(
      expect.objectContaining({ compensacionId: "c1", opcion: "credito", telefonoCoincide: true, clabe: "" }),
    );
  });

  it("«Marcar entregado en efectivo» también pide marcarlo en cuanto se entregue", () => {
    const MARCALO = "Márcalo en cuanto se lo entregues: mientras no lo marques, la clienta puede cambiar a saldo a favor.";
    expect(texto(montar(MarcarEfectivo, { ...ids, puedeCambiarASaldo: true }))).toContain(MARCALO);
    reiniciar();
    expect(texto(montar(MarcarEfectivo, ids))).not.toContain(MARCALO);
  });

  it("sin cambioASaldo sigue siendo «Registrar lo que eligió por WhatsApp»", () => {
    const a = montar(RegistrarEleccion, { ...ids, opciones: ["reembolso", "credito"], telefono: null });
    expect(texto(a)).toContain("Registrar lo que eligió por WhatsApp");
    expect(texto(a)).not.toContain("ya no se transfiere");
  });

  it("«Reabrir» dice que es solo si el banco rechazó la transferencia", () => {
    const envoltura = montar(Reabrir, ids) as { type: (p: unknown) => unknown; props: Props };
    const a = montar(envoltura.type, envoltura.props);
    expect(texto(a)).toContain("Solo si el banco rechazó la transferencia");
  });

  it("«Marcar transferido» pide marcarlo en cuanto se transfiera y avisa si la clienta ya cambió", async () => {
    const MARCALO = "Márcalo en cuanto transfieras: mientras no lo marques, la clienta puede cambiar a saldo a favor.";
    // Sin «saldo a favor» entre las opciones no puede cambiar: no se dice.
    expect(texto(montar(MarcarTransferido, { ...ids, disponible: true, numero: "SK-01023" }))).not.toContain(MARCALO);
    reiniciar();
    const a = () =>
      montar(MarcarTransferido, {
        ...ids, disponible: true, numero: "SK-01023", medioPropuesto: "transferencia" as const, puedeCambiarASaldo: true,
      });
    expect(texto(a())).toContain(MARCALO);
    compensa.marcarTransferidaAction.mockResolvedValueOnce({
      ok: false,
      error: "La clienta cambió a saldo a favor; no transfieras ni entregues el efectivo. Si ya se lo diste, escríbele por WhatsApp para resolverlo.",
    });
    escribir(campos(a(), "input", (p) => p.minLength === 4)[0], "BNET01234567");
    (props(campos(a(), "form")[0]).onSubmit as (e: unknown) => void)({ preventDefault: vi.fn() });
    await esperar();
    await esperar();
    expect(compensa.marcarTransferidaAction).toHaveBeenCalledOnce();
    expect(error(a())).toMatch(/^La clienta cambió a saldo a favor; no transfieras/);
  });
});

// B4 T9 (C/H5; T&C 9.4, D8): la bonificación se registra en el detalle del pedido, aparte de la bolsa.
describe("RegistrarBonificacion · supuesto, 20 % prellenado, piezas y diálogo (B4 T9)", () => {
  const datos = {
    pagos: [{ estado: "aprobado", monto: 450, monto_recibido: null }],
    saldoAplicado: 50,
    recibidoParcial: 0,
    subtotal: 500,
    descuento: 0,
    renglones: [
      { id: "r1", nombre: "Figura Rosa", precio_unitario: 300, cantidad: 1, cancelado_en: null },
      { id: "r2", nombre: "Peluche", precio_unitario: 100, cantidad: 2, cancelado_en: null },
    ],
  };
  const base = { pedidoId: "p1", numero: "SK-01023", datos, supuestoInicial: null };
  // B4-bis T16: el de «¿Cuántas?» de un renglón también es numérico (name «piezas-…»).
  const monto = (a: unknown) => campos(a, "input", (p) => p.type === "number" && !p.name)[0];
  const enviar = (a: unknown) => (props(campos(a, "form")[0]).onSubmit as (e: unknown) => void)({ preventDefault: vi.fn() });

  it("cerrado y sin supuesto si no viene del enlace; abierto y preseleccionado si viene", () => {
    let a = montar(RegistrarBonificacion, base);
    expect(props(campos(a, "details")[0]).open).toBe(false);
    expect(props(campos(a, "select")[0]).value).toBe("");
    reiniciar();
    a = montar(RegistrarBonificacion, { ...base, supuestoInicial: "entrega_tardia" });
    expect(props(campos(a, "details")[0]).open).toBe(true);
    expect(props(campos(a, "select")[0]).value).toBe("entrega_tardia");
    expect(campos(a, "option").map((o) => texto(o))).toEqual([
      "Elige el supuesto",
      "Entrega tardía",
      "Cancelamos su compra",
      "Paquete perdido o dañado",
      "Pieza con defecto, incompleta o distinta",
    ]);
  });

  it("prellena el 20 % de lo pagado y dice el rango; con piezas lo recalcula", () => {
    let a = montar(RegistrarBonificacion, base);
    expect(props(monto(a)).value).toBe("100.00");
    expect(texto(a)).toContain("De $100.00 (el 20 %) a $500.00 (lo pagado).");
    expect(texto(a)).toMatch(/no se descuenta/);
    expect(texto(a)).toMatch(/3 días hábiles.*15 días/);
    const casilla = campos(a, "input", (p) => p.type === "checkbox" && p.value === "r1")[0];
    (props(casilla).onChange as () => void)();
    a = montar(RegistrarBonificacion, base);
    expect(props(monto(a)).value).toBe("60.00");
    expect(texto(a)).toContain("De $60.00 (el 20 %) a $300.00 (lo pagado por esas piezas).");
  });

  it("manda supuesto, monto, fecha, nota y piezas tras el diálogo del panel", async () => {
    let a = montar(RegistrarBonificacion, { ...base, supuestoInicial: "defecto" });
    (props(campos(a, "input", (p) => p.type === "checkbox" && p.value === "r2")[0]).onChange as () => void)();
    a = montar(RegistrarBonificacion, { ...base, supuestoInicial: "defecto" });
    escribir(monto(a), "45.5");
    // B4-bis T16 (n.º 5): la fecha y la hora completas, con segundos.
    const fecha = campos(a, "input", (p) => p.type === "datetime-local")[0];
    expect(props(fecha).step).toBe(1);
    escribir(fecha, "2026-11-20T09:30:15");
    escribir(campos(a, "textarea")[0], "La caja llegó rota; la pidió por WhatsApp");
    a = montar(RegistrarBonificacion, { ...base, supuestoInicial: "defecto" });
    expect(props(campos(a, "textarea")[0]).maxLength).toBe(500);
    enviar(a);
    await esperar();
    expect(pedido()).toMatch(/bonificación de \$45\.50 en el pedido SK-01023/);
    expect(pedido()).toMatch(/No se descuenta de lo que se le devuelve/);
    expect(compensa.registrarBonificacionPedidoAction).toHaveBeenCalledWith({
      pedidoId: "p1",
      supuesto: "defecto",
      monto: 45.5,
      reclamadoEn: new Date("2026-11-20T09:30:15").toISOString(),
      nota: "La caja llegó rota; la pidió por WhatsApp",
      // B4-bis T16 (n.º 4): cada id es una pieza; marcar el renglón elige todas (r2 trae 2).
      itemIds: ["r2", "r2"],
    });
    await esperar(); // el trabajo de la transición nace tras el diálogo
    expect(recarga).toHaveBeenCalled();
  });

  // B4-bis T16 (n.º 4): en un renglón de varias piezas se elige cuántas; la base y el 20 % lo siguen.
  it("renglón de varias piezas: marcarlo elige todas y se puede bajar a menos", async () => {
    let a = montar(RegistrarBonificacion, { ...base, supuestoInicial: "defecto" });
    expect(campos(a, "input", (p) => p.name === "piezas-r2")).toHaveLength(0);
    (props(campos(a, "input", (p) => p.type === "checkbox" && p.value === "r2")[0]).onChange as () => void)();
    a = montar(RegistrarBonificacion, { ...base, supuestoInicial: "defecto" });
    // La de una sola pieza no pide cuántas.
    expect(campos(a, "input", (p) => p.name === "piezas-r1")).toHaveLength(0);
    const cuantas = campos(a, "input", (p) => p.name === "piezas-r2")[0];
    expect(props(cuantas)).toMatchObject({ type: "number", min: 1, max: 2, value: 2 });
    expect(texto(a)).toContain("De $40.00 (el 20 %) a $200.00 (lo pagado por esas piezas).");
    escribir(cuantas, "1");
    a = montar(RegistrarBonificacion, { ...base, supuestoInicial: "defecto" });
    salir(campos(a, "input", (p) => p.name === "piezas-r2")[0]);
    a = montar(RegistrarBonificacion, { ...base, supuestoInicial: "defecto" });
    expect(props(campos(a, "input", (p) => p.name === "piezas-r2")[0]).value).toBe(1);
    expect(props(monto(a)).value).toBe("20.00");
    expect(texto(a)).toContain("De $20.00 (el 20 %) a $100.00 (lo pagado por esas piezas).");
    // Fuera de rango, al salir del campo se queda entre 1 y la cantidad del renglón.
    escribir(campos(a, "input", (p) => p.name === "piezas-r2")[0], "9");
    a = montar(RegistrarBonificacion, { ...base, supuestoInicial: "defecto" });
    salir(campos(a, "input", (p) => p.name === "piezas-r2")[0]);
    a = montar(RegistrarBonificacion, { ...base, supuestoInicial: "defecto" });
    expect(props(campos(a, "input", (p) => p.name === "piezas-r2")[0]).value).toBe(2);
  });

  // B4-bis T18b (n.º 7): antes cada tecla se topaba al instante (borrar para escribir «2» saltaba a 1 y
  // quedaba «12»). Ahora guarda lo que se escribe y topa al salir del campo; su nombre dice de qué pieza es.
  it("«¿Cuántas?» guarda lo que se escribe, lo topa al salir del campo y dice de qué pieza es", async () => {
    const otra = () => montar(RegistrarBonificacion, { ...base, supuestoInicial: "defecto" });
    let a = otra();
    (props(campos(a, "input", (p) => p.type === "checkbox" && p.value === "r2")[0]).onChange as () => void)();
    a = otra();
    const campo = () => campos(a, "input", (p) => p.name === "piezas-r2")[0];
    expect(props(campo())["aria-label"]).toBe("¿Cuántas de Peluche?");
    escribir(campo(), "");
    a = otra();
    expect(props(campo()).value).toBe("");
    expect(props(monto(a)).value).toBe("40.00"); // mientras escribe, el monto no salta
    escribir(campo(), "1");
    a = otra();
    expect(props(campo()).value).toBe("1");
    salir(campo());
    a = otra();
    expect(props(campo()).value).toBe(1);
    expect(props(monto(a)).value).toBe("20.00");
    // Vacío al salir: la mínima (1).
    escribir(campo(), "");
    a = otra();
    salir(campo());
    a = otra();
    expect(props(campo()).value).toBe(1);
    // Si envía sin salir del campo, manda lo escrito ya topado.
    escribir(campo(), "7");
    a = otra();
    escribir(campos(a, "input", (p) => p.type === "datetime-local")[0], "2026-11-20T09:30:15");
    escribir(campos(a, "textarea")[0], "La caja llegó rota; la pidió por WhatsApp");
    a = otra();
    enviar(a);
    await esperar();
    expect(compensa.registrarBonificacionPedidoAction).toHaveBeenCalledWith(
      expect.objectContaining({ itemIds: ["r2", "r2"] }),
    );
  });

  // B5 T13 (4): al enviar con Enter sin salir de «¿Cuántas?», el monto se calculaba con las piezas de
  // antes (de 1 a 2 piezas: $20, fuera del rango $40–$200, BONIFICACION_FUERA_DE_RANGO). Ahora se topa y
  // se recalcula igual que al salir del campo: el diálogo y la acción llevan el 20 % de las piezas nuevas.
  it("«¿Cuántas?» con Enter sin salir del campo: topa, recalcula el monto y manda ese", async () => {
    const otra = () => montar(RegistrarBonificacion, { ...base, supuestoInicial: "defecto" });
    let a = otra();
    (props(campos(a, "input", (p) => p.type === "checkbox" && p.value === "r2")[0]).onChange as () => void)();
    a = otra();
    const campo = () => campos(a, "input", (p) => p.name === "piezas-r2")[0];
    escribir(campo(), "1");
    a = otra();
    salir(campo());
    a = otra();
    expect(props(monto(a)).value).toBe("20.00");
    escribir(campos(a, "input", (p) => p.type === "datetime-local")[0], "2026-11-20T09:30:15");
    escribir(campos(a, "textarea")[0], "La caja llegó rota; la pidió por WhatsApp");
    // Vuelve a «¿Cuántas?», escribe 2 (o más: se topa a 2) y pulsa Enter sin salir del campo.
    a = otra();
    escribir(campo(), "5");
    a = otra();
    enviar(a);
    await esperar();
    expect(pedido()).toMatch(/bonificación de \$40\.00 en el pedido SK-01023/);
    expect(compensa.registrarBonificacionPedidoAction).toHaveBeenCalledWith(
      expect.objectContaining({ monto: 40, itemIds: ["r2", "r2"] }),
    );
    // La pantalla también queda con las piezas, el monto y el rango que se mandaron.
    a = otra();
    expect(props(campo()).value).toBe(2);
    expect(props(monto(a)).value).toBe("40.00");
    expect(texto(a)).toContain("De $40.00 (el 20 %) a $200.00 (lo pagado por esas piezas).");
  });

  // B4-bis T16 (n.º 5): si ese reclamo ya estaba registrado, el panel lo dice con su monto (no un éxito sin más).
  it("ya registrada: dice «Ya estaba registrada una bonificación de $X» y no recarga", async () => {
    compensa.registrarBonificacionPedidoAction.mockResolvedValueOnce({
      ok: true,
      datos: { ok: true, ya_registrada: true, compensacion_id: "c0", monto: 120 },
    });
    let a = montar(RegistrarBonificacion, { ...base, supuestoInicial: "defecto" });
    escribir(campos(a, "input", (p) => p.type === "datetime-local")[0], "2026-11-20T09:30:15");
    escribir(campos(a, "textarea")[0], "La caja llegó rota; la pidió por WhatsApp");
    a = montar(RegistrarBonificacion, { ...base, supuestoInicial: "defecto" });
    enviar(a);
    await esperar();
    await esperar(); // el trabajo de la transición nace tras el diálogo
    expect(error(montar(RegistrarBonificacion, { ...base, supuestoInicial: "defecto" }))).toMatch(
      /^Ya estaba registrada una bonificación de \$120\.00/,
    );
    expect(recarga).not.toHaveBeenCalled();
  });

  it("sin supuesto no manda nada y lo dice", async () => {
    const a = montar(RegistrarBonificacion, base);
    enviar(a);
    await esperar();
    expect(error(montar(RegistrarBonificacion, base))).toBe("Elige el supuesto de la bonificación.");
    expect(compensa.registrarBonificacionPedidoAction).not.toHaveBeenCalled();
  });
});

describe("Bonificacion en «Reembolsos y créditos» · enlace al pedido (B4 T9)", () => {
  const enlace = (causa: string) =>
    buscar(montar(Bonificacion, { compensacionId: "c1", pedidoId: "p1", causa }), (n) => typeof n.props?.href === "string")[0];

  it.each([
    ["retraso", "entrega_tardia"],
    ["proveedor", "cancelacion_tienda"],
    ["cancelacion_con_pago", "cancelacion_tienda"],
    ["paqueteria", "paqueteria"],
    ["defecto", "defecto"],
  ])("%s preselecciona %s", (causa, supuesto) => {
    const e = enlace(causa);
    expect(props(e).href).toBe(`/panel/pedidos/p1?supuesto=${supuesto}#bonificacion`);
    expect(texto(e)).toBe("Registrar bonificación");
  });

  it("otra causa enlaza sin supuesto; una bonificación no enlaza a otra", () => {
    expect(props(enlace("revocacion")).href).toBe("/panel/pedidos/p1#bonificacion");
    expect(montar(Bonificacion, { compensacionId: "c1", pedidoId: "p1", causa: "bonificacion" })).toBeNull();
  });
});

// B5-bis T16 (5): la propuesta de retraso también termina sola si llegan piezas nuevas (Preventas reparte
// en orden con registrar_llegada); el enlace lleva a la preventa de ese producto.
describe("RegistrarLlegadaPropuesta · piezas nuevas en Preventas (B5-bis T16)", () => {
  const FRASE = "Si llegaron piezas nuevas, regístralas en Preventas; se reparten en orden y la propuesta termina sola.";
  const enlaces = (a: unknown) =>
    buscar(a, (n) => typeof n.props?.href === "string").map((n) => [props(n).href, texto(n)]);

  it("con un producto: la frase y el enlace a /panel/preventas/<producto_id>; sigue «Registrar la llegada»", () => {
    const a = montar(RegistrarLlegadaPropuesta, { pedidoId: "p1", productos: [{ id: "pr1", nombre: "Peluche Saske" }] });
    expect(texto(a)).toContain(FRASE);
    expect(enlaces(a)).toEqual([
      ["/panel/pedidos/p1", "Registrar la llegada"],
      ["/panel/preventas/pr1", "Preventas"],
    ]);
  });

  it("con dos productos: un enlace por producto, con su nombre", () => {
    const a = montar(RegistrarLlegadaPropuesta, {
      pedidoId: "p1",
      productos: [
        { id: "pr1", nombre: "Peluche Saske" },
        { id: "pr2", nombre: "Llavero Mushi" },
      ],
    });
    expect(texto(a)).toContain(
      "Si llegaron piezas nuevas, regístralas en Preventas (Peluche Saske), Preventas (Llavero Mushi); se reparten en orden y la propuesta termina sola.",
    );
    expect(enlaces(a).slice(1)).toEqual([
      ["/panel/preventas/pr1", "Preventas (Peluche Saske)"],
      ["/panel/preventas/pr2", "Preventas (Llavero Mushi)"],
    ]);
  });

  it("sin el producto (la variante ya no existe): la frase con el enlace a la lista de Preventas", () => {
    const a = montar(RegistrarLlegadaPropuesta, { pedidoId: "p1", productos: [] });
    expect(texto(a)).toContain(FRASE);
    expect(enlaces(a)[1]).toEqual(["/panel/preventas", "Preventas"]);
  });
});

describe("VisorComprobante (3i n.º 8)", () => {
  it("el botón de zoom cambia de rótulo: no puede además llevar aria-pressed", () => {
    const c = { id: "c1", archivo_url: "x", mime: "image/png", nota: null } as never;
    const a = montar(VisorComprobante, { comprobante: c });
    const b = buscar(a, (n) => n.type === "button")[0];
    expect(props(b)["aria-label"]).toBe("Ampliar comprobante");
    expect(props(b)).not.toHaveProperty("aria-pressed");
  });
});

// B4 T10 (C/H8): un mixto atrasado con lo de existencia ya enviado espera la preventa. Al registrar
// una devolución o reclamación solo se ofrecen las piezas de existencia (la BD rechaza la preventa).
describe("RegistrarDevolucion · mixto que espera la preventa (B4 T10)", () => {
  const datos = (soloExistencia: boolean) => ({
    pedidoId: "pd",
    numero: "SK-01023",
    estado: "preventa_anticipo",
    soloExistencia,
    renglones: [
      { id: "r-ex", descripcion: "Figura Kuromi", cantidad: 1, esPreventa: false },
      { id: "r-pv", descripcion: "Figura Pochacco", cantidad: 1, esPreventa: true },
    ],
  });
  const formularios = (a: unknown) => campos(a, "form");
  const enviar = (f: { props?: Props } | undefined) => (props(f).onSubmit as (e: unknown) => void)({ preventDefault() {} });

  async function buscarPedido(soloExistencia: boolean) {
    devolucion.buscarPedidoDevolucionAction.mockResolvedValueOnce({ ok: true, datos: datos(soloExistencia) });
    let a = montar(RegistrarDevolucion, {});
    escribir(campos(a, "input")[0], "SK-01023");
    a = montar(RegistrarDevolucion, {});
    enviar(formularios(a)[0]);
    await esperar();
    return montar(RegistrarDevolucion, {});
  }
  const casillas = (a: unknown) => campos(a, "input", (p) => p.type === "checkbox");

  beforeEach(() => devolucion.registrarDevolucionAction.mockClear());

  it("solo muestra las piezas de existencia y lo explica", async () => {
    const a = await buscarPedido(true);
    expect(casillas(a)).toHaveLength(1);
    expect(texto(a)).toContain("Figura Kuromi");
    expect(texto(a)).not.toContain("Figura Pochacco");
    expect(texto(a)).toContain("la preventa todavía no sale");
  });

  it("marcar todas las de existencia manda null (la BD toma solo las de existencia)", async () => {
    let a = await buscarPedido(true);
    (props(casillas(a)[0]).onChange as () => void)();
    a = montar(RegistrarDevolucion, {});
    escribir(campos(a, "input", (p) => p.type === "datetime-local")[0], "2026-12-15T10:00");
    escribir(campos(a, "textarea")[0], "Llegó rota la figura");
    a = montar(RegistrarDevolucion, {});
    enviar(formularios(a)[1]);
    await esperar();
    expect(devolucion.registrarDevolucionAction).toHaveBeenCalledWith(
      expect.objectContaining({ pedidoId: "pd", itemIds: null }),
    );
  });

  it("sin soloExistencia muestra todas las piezas, como antes", async () => {
    const a = await buscarPedido(false);
    expect(casillas(a)).toHaveLength(2);
    expect(texto(a)).not.toContain("la preventa todavía no sale");
  });
});

// B4-bis T17: textos del panel que decían algo falso o confuso.
describe("B4-bis T17 · textos del panel de postventa", () => {
  const ids = { compensacionId: "c1", pedidoId: "p1" };

  it("n.º 4: el botón dice «Rechazar reclamación» si no es una revocación", () => {
    expect(boton(montar(RechazarDevolucion, { devolucionId: "d", pedidoId: "p", esRevocacion: false }), "Rechazar reclamación")).toBeTruthy();
    reiniciar();
    const revocacion = montar(RechazarDevolucion, { devolucionId: "d", pedidoId: "p", esRevocacion: true });
    expect(boton(revocacion, "Rechazar devolución")).toBeTruthy();
    expect(boton(revocacion, "Rechazar reclamación")).toBeUndefined();
  });

  it("n.º 5: cambiar a saldo una compensación en efectivo no habla de CLABE ni de transferencia", () => {
    const t = texto(
      montar(RegistrarEleccion, { ...ids, opciones: ["credito"], telefono: null, cambioASaldo: true, medio: "efectivo" }),
    );
    expect(t).toContain("Cambiar a saldo a favor (lo pidió por WhatsApp)");
    expect(t).toMatch(/Mientras no se lo hayas entregado/);
    expect(t).toMatch(/ya no se le entrega el efectivo/);
    expect(t).not.toMatch(/CLABE|transfer/i);
    // Por transferencia sigue igual.
    reiniciar();
    expect(texto(montar(RegistrarEleccion, { ...ids, opciones: ["credito"], telefono: null, cambioASaldo: true }))).toMatch(
      /se borra la CLABE y ya no se transfiere/,
    );
  });

  describe("n.º 6: al registrar una bonificación", () => {
    const datos = {
      pagos: [{ estado: "aprobado", monto: 450, monto_recibido: null }],
      saldoAplicado: 50,
      recibidoParcial: 0,
      subtotal: 500,
      descuento: 0,
      renglones: [{ id: "r1", nombre: "Figura Rosa", precio_unitario: 300, cantidad: 1, cancelado_en: null }],
    };
    const base = { pedidoId: "p1", numero: "SK-01023", datos, supuestoInicial: "defecto" as const };
    const reemplazar = vi.fn();
    const guardar = vi.fn();
    beforeEach(() => {
      reemplazar.mockClear();
      guardar.mockClear();
      Object.assign(window, { history: { replaceState: reemplazar } });
      Object.assign(window.location, { pathname: "/panel/pedidos/p1" });
      // El aviso se guarda empaquetado con el origen del documento (aviso-guardado.ts): aquí importa su texto.
      vi.stubGlobal("sessionStorage", {
        setItem: (k: string, v: string) => guardar(k, JSON.parse(v).t),
        getItem: vi.fn(),
        removeItem: vi.fn(),
      });
    });

    const registrar = async () => {
      let a = montar(RegistrarBonificacion, base);
      escribir(campos(a, "input", (p) => p.type === "datetime-local")[0], "2026-11-20T09:30:15");
      escribir(campos(a, "textarea")[0], "La caja llegó rota; la pidió por WhatsApp");
      a = montar(RegistrarBonificacion, base);
      (props(campos(a, "form")[0]).onSubmit as (e: unknown) => void)({ preventDefault: vi.fn() });
      await esperar();
      await esperar(); // el trabajo de la transición nace tras el diálogo
    };

    it("anuncia lo que se hizo tras la recarga y recarga sin ?supuesto=…#bonificacion", async () => {
      await registrar();
      expect(guardar).toHaveBeenCalledWith(
        "sk-panel-aviso",
        "Se registró una bonificación de $100.00 en el pedido SK-01023. A la clienta le llega un correo para que elija cómo recibirla.",
      );
      expect(reemplazar).toHaveBeenCalledWith(null, "", "/panel/pedidos/p1");
      expect(recarga).toHaveBeenCalled();
      // El detalle del pedido pinta el aviso guardado (AvisoTrasRecarga).
      const pagina = readFileSync(join(process.cwd(), "src/app/panel/pedidos/[id]/page.tsx"), "utf8");
      expect(pagina).toMatch(/<AvisoTrasRecarga\b/);
    });

    it("con «ya registrada» no limpia la dirección ni recarga: lo dice en el formulario", async () => {
      compensa.registrarBonificacionPedidoAction.mockResolvedValueOnce({
        ok: true,
        datos: { ok: true, ya_registrada: true, compensacion_id: "c0", monto: 120 },
      });
      await registrar();
      expect(reemplazar).not.toHaveBeenCalled();
      expect(guardar).not.toHaveBeenCalled();
      expect(recarga).not.toHaveBeenCalled();
    });
  });
});

describe("«Paquete por volver» del 7.4: el pedido no se canceló, solo la preventa (revisión de B5-bis T14)", () => {
  const fuente = (ruta: string) => readFileSync(join(process.cwd(), ruta), "utf8").replace(/\s+/g, " ");

  it("el detalle del pedido dice que se canceló la preventa si el pedido sigue vivo", () => {
    const pagina = fuente("src/app/panel/pedidos/[id]/page.tsx");
    expect(pagina).toContain('pedido.estado === "cancelado" ? "Se canceló con el paquete en camino" : "Se canceló la preventa con su paquete en camino"');
  });

  it("la lista de Inventario nombra las preventas canceladas y no dice «cancelado el» de un pedido vivo", () => {
    const pagina = fuente("src/app/panel/inventario/page.tsx");
    expect(pagina).toContain("Pedidos que se cancelaron, o cuya preventa se canceló, con el paquete en camino.");
    expect(pagina).toContain('p.canceladoEn ? ` · cancelado el ${fechaHoraPanel(p.canceladoEn)}` : ` · preventa cancelada el ${fechaHoraPanel(p.desde)}`');
  });
});

// P4·T7 · «Escribirle a la clienta» y «Mensajes de este pedido» (diseño 5.5; D17, D41). vi.mock se iza: el
// doble de las acciones del chat del panel vale para todo el archivo (P6·T7 lo cambia).
const chatPanel = vi.hoisted(() => ({
  // P6·T7: «Elegir su mensaje» de «Me escribió a tiempo».
  mensajesParaConstanciaAction: vi.fn(
    async (_p: string) =>
      ({ ok: true, datos: { mensajes: [] } }) as {
        ok: boolean;
        datos?: { mensajes: unknown[] };
        codigo?: string;
        error?: string;
      },
  ),
  abrirConversacionAction: vi.fn(
    async (_e: unknown) =>
      ({ ok: true, datos: { id: "c1" } }) as { ok: boolean; datos?: { id: string }; codigo?: string; error?: string },
  ),
}));
vi.mock("@/lib/datos/acciones-chat-panel", () => chatPanel);

const { EscribirleClienta, destinoConversacion } = await import("@/app/panel/_componentes/escribirle-clienta");
const { MensajesPedido } = await import("@/app/panel/pedidos/[id]/_componentes/mensajes-pedido");

describe("Chat · «Escribirle a la clienta» y «Mensajes de este pedido» (P4·T7)", () => {
  const asignar = vi.fn();
  beforeEach(() => {
    asignar.mockClear();
    chatPanel.abrirConversacionAction.mockClear();
    (window.location as unknown as { assign: (u: string) => void }).assign = asignar;
  });

  it("desde el pedido: abre (o reutiliza) la conversación y lleva a ella con el pedido marcado, sin recargar", async () => {
    const a = montar(EscribirleClienta, { clienteId: null, pedidoId: "p1" });
    pulsar(a, "Escribirle a la clienta");
    await esperar();
    expect(chatPanel.abrirConversacionAction).toHaveBeenCalledWith({ clienteId: null, pedidoId: "p1" });
    expect(asignar).toHaveBeenCalledWith("/panel/mensajes/c1?pedido=p1");
    expect(recarga).not.toHaveBeenCalled();
  });

  it("desde la ficha: con la clienta y sin pedido", async () => {
    pulsar(montar(EscribirleClienta, { clienteId: "cl1", pedidoId: null }), "Escribirle a la clienta");
    await esperar();
    expect(chatPanel.abrirConversacionAction).toHaveBeenCalledWith({ clienteId: "cl1", pedidoId: null });
    expect(asignar).toHaveBeenCalledWith("/panel/mensajes/c1");
  });

  it("si falla, dice por qué bajo el botón y no navega; si la acción rechaza, el texto genérico", async () => {
    chatPanel.abrirConversacionAction.mockResolvedValueOnce({
      ok: false,
      codigo: "CHAT_NO_DISPONIBLE",
      error: "Los mensajes todavía no están disponibles. Escríbenos por WhatsApp.",
    });
    pulsar(montar(EscribirleClienta, { clienteId: null, pedidoId: "p1" }), "Escribirle a la clienta");
    await esperar();
    let a = montar(EscribirleClienta, { clienteId: null, pedidoId: "p1" });
    expect(error(a)).toBe("Los mensajes todavía no están disponibles. Escríbenos por WhatsApp.");

    chatPanel.abrirConversacionAction.mockRejectedValueOnce(new Error("red caída"));
    pulsar(a, "Escribirle a la clienta");
    await esperar();
    a = montar(EscribirleClienta, { clienteId: null, pedidoId: "p1" });
    expect(error(a)).toBe("No pudimos completar la acción. Inténtalo de nuevo.");
    expect(asignar).not.toHaveBeenCalled();
  });

  it("destinoConversacion: con el pedido en ?pedido=, sin él la conversación sola", () => {
    expect(destinoConversacion("c1", "p 1")).toBe("/panel/mensajes/c1?pedido=p%201");
    expect(destinoConversacion("c1", null)).toBe("/panel/mensajes/c1");
  });

  it("«Mensajes de este pedido»: quién escribió, el texto o «Foto»/«N fotos», «Abrir la conversación» y el botón", () => {
    const arbol = MensajesPedido({
      pedidoId: "p1",
      encendida: true,
      datos: {
        conversacion_id: "c1",
        mensajes: [
          { id: 3, autor: "tienda", personal_nombre: "Luz", texto: "Ya va en camino.", creado_en: "2026-12-24T16:20:00Z", fotos: 0 },
          { id: 2, autor: "clienta", personal_nombre: null, texto: "", creado_en: "2026-12-24T16:10:00Z", fotos: 1 },
          { id: 1, autor: "clienta", personal_nombre: null, texto: "Mira la caja", creado_en: "2026-12-24T16:05:00Z", fotos: 2 },
        ],
      },
    });
    const t = texto(arbol);
    for (const s of [
      "Mensajes de este pedido",
      `Saskesita · contestó Luz · ${fechaHoraPanel("2026-12-24T16:20:00Z")}`,
      "Ya va en camino.",
      `La clienta · ${fechaHoraPanel("2026-12-24T16:10:00Z")}`,
      "Foto",
      "Mira la caja · 2 fotos",
    ]) {
      expect(t, s).toContain(s);
    }
    const [abrirla] = buscar(arbol, (n) => n.props?.href === "/panel/mensajes/c1?pedido=p1");
    expect(texto(abrirla)).toBe("Abrir la conversación");
    const [boton] = buscar(arbol, (n) => n.type === EscribirleClienta);
    expect(props(boton)).toEqual({ clienteId: null, pedidoId: "p1" });
  });

  it("«Mensajes de este pedido» vacío, sin conversación, con la tienda apagada o con la lectura caída", () => {
    let arbol = MensajesPedido({ pedidoId: "p1", encendida: false, datos: { conversacion_id: null, mensajes: [] } });
    expect(texto(arbol)).toContain("Todavía no hay mensajes sobre este pedido.");
    expect(buscar(arbol, (n) => typeof n.props?.href === "string")).toEqual([]);
    expect(buscar(arbol, (n) => n.type === EscribirleClienta)).toEqual([]);
    arbol = MensajesPedido({ pedidoId: "p1", encendida: true, datos: null });
    expect(texto(arbol)).toContain("No se pudieron leer los mensajes de este pedido.");
    expect(buscar(arbol, (n) => n.type === EscribirleClienta)).toHaveLength(1);
  });

  it("el detalle del pedido lee los mensajes y la configuración en su Promise.all y pone el recuadro antes de «Acciones» (D41)", () => {
    const pagina = readFileSync(join(process.cwd(), "src/app/panel/pedidos/[id]/page.tsx"), "utf8").replace(/\s+/g, " ");
    // P6·T7 suma `paraConstancia` al final de los dos: la prueba lo deja pasar.
    expect(pagina).toMatch(/const \[extras, accesos, mensajesPedido, config(, \w+)*\] = await Promise\.all\(\[/);
    expect(pagina).toContain("resumirAccesos(servidor, pedido.id), mensajesDePedidoPanel(pedido.id), obtenerConfigCheckout(),");
    expect(pagina).toContain(
      '<MensajesPedido datos={mensajesPedido} pedidoId={pedido.id} encendida={config.pedidoConfiableActivo} /> <section className={SECCION}> <h2 className={TITULO}>Acciones</h2>',
    );
  });
});

// P6·T7 · «Por mensaje en la tienda web» en los formularios de constancias (diseño 17.6; P6-5 y P6-8).
const { ElegirMensaje } = await import("@/app/panel/_componentes/elegir-mensaje");
const { notaDeMensaje } = await import("@/lib/chat/reglas");
const { mensajeDeError } = await import("@/lib/errores/codigos");

describe("Constancia por mensaje en la tienda web (P6·T7)", () => {
  const MENSAJE = {
    id: 42,
    conversacion_id: "c1",
    creado_en: "2026-12-28T18:30:00Z",
    texto: "Quiero cancelar mi pedido",
    sobre_este_pedido: true,
    fotos: 0,
  };
  const NOTA = notaDeMensaje(42, "Quiero cancelar mi pedido");
  const ELIGE = "Elige el mensaje de la clienta.";
  const elegirEn = (a: unknown) =>
    (props(buscar(a, (n) => n.type === ElegirMensaje)[0]).onElegir as (m: unknown) => void)(MENSAJE);
  const opciones = (a: unknown, id: string) =>
    buscar(props(campoPorId(a, "select", id)).children, (n) => n.type === "option").map((o) => props(o).value);
  const horas = (a: unknown) => campos(a, "input", (p) => p.type === "datetime-local" || p.type === "date");

  const cancelar = vi.mocked(cancelarPedidoAction);
  const clienta = vi.mocked(registrarCancelacionClientaAction);
  const existencia = vi.mocked(registrarPedidoExistenciaAction);
  beforeEach(() => {
    cancelar.mockClear();
    clienta.mockClear();
    existencia.mockClear();
    existencia.mockResolvedValue({ ok: true, datos: {} });
    devolucion.registrarDevolucionAction.mockClear();
    acciones.registrarClientaEscribioAction.mockClear();
    chatPanel.mensajesParaConstanciaAction.mockClear();
  });

  const base = {
    pedidoId: "pd",
    rondaEnRevision: false,
    conPagoAprobado: true,
    esAdministradora: true,
    preventaIds: [],
  };

  it("sin mensajes, CancelarPedido queda como hoy: solo WhatsApp y correo", () => {
    let a = montar(CancelarPedido, base);
    pulsar(a, "La clienta canceló…");
    a = montar(CancelarPedido, base);
    expect(opciones(a, "id-medio")).toEqual(["whatsapp", "correo"]);
    expect(buscar(a, (n) => n.type === ElegirMensaje)).toHaveLength(0);
  });

  it("«La clienta canceló…»: el mensaje va primero y elegido; sin fecha ni teléfono; pide elegir uno; manda chat:<id>", async () => {
    const p = { ...base, paraConstancia: [MENSAJE] };
    let a = montar(CancelarPedido, p);
    pulsar(a, "La clienta canceló…");
    a = montar(CancelarPedido, p);
    expect(opciones(a, "id-medio")).toEqual(["chat", "whatsapp", "correo"]);
    expect(props(campoPorId(a, "select", "id-medio")).value).toBe("chat");
    expect(texto(a)).toContain("Por mensaje en la tienda web");
    expect(horas(a)).toHaveLength(0);
    expect(campos(a, "input", (x) => x.type === "checkbox")).toHaveLength(0);

    pulsar(a, "Registrar cancelación de la clienta");
    a = montar(CancelarPedido, p);
    expect(error(a)).toBe(ELIGE);
    expect(clienta).not.toHaveBeenCalled();

    elegirEn(a);
    a = montar(CancelarPedido, p);
    expect(props(campoPorId(a, "textarea", "id-dijo")).value).toBe(NOTA);
    pulsar(a, "Registrar cancelación de la clienta");
    await esperar();
    expect(clienta).toHaveBeenCalledWith({
      pedidoId: "pd",
      origen: "chat:42",
      avisadoEn: null,
      telefonoCoincide: false,
      nota: NOTA,
      itemIds: null,
    });
  });

  it("con WhatsApp en el mismo pedido vuelven la fecha y la casilla, como hoy", () => {
    const p = { ...base, paraConstancia: [MENSAJE] };
    let a = montar(CancelarPedido, p);
    pulsar(a, "La clienta canceló…");
    a = montar(CancelarPedido, p);
    escribir(campoPorId(a, "select", "id-medio"), "whatsapp");
    a = montar(CancelarPedido, p);
    expect(buscar(a, (n) => n.type === ElegirMensaje)).toHaveLength(0);
    expect(horas(a)).toHaveLength(1);
    expect(campos(a, "input", (x) => x.type === "checkbox")).toHaveLength(1);
  });

  it("«Cancelar pedido» con «Reembolso» y un mensaje: sin CLABE, avisa y ofrece «Ofrecerle elegir»; con saldo a favor manda chat:<id>", async () => {
    const p = { ...base, paraConstancia: [MENSAJE] };
    let a = montar(CancelarPedido, p);
    pulsar(a, "✕ Cancelar pedido");
    a = montar(CancelarPedido, p);
    elegirCausa(a, "error_inventario");
    escribir(campoPorId(a, "select", "id-destino"), "reembolso");
    a = montar(CancelarPedido, p);
    elegirEn(a);
    a = montar(CancelarPedido, p);
    expect(texto(a)).toContain(mensajeDeError("REEMBOLSO_POR_MENSAJE"));
    expect(campoPorId(a, "input", "id-clabe")).toBeUndefined();
    expect(horas(a)).toHaveLength(0);

    pulsar(a, "✕ Confirmar cancelación");
    a = montar(CancelarPedido, p);
    expect(error(a)).toBe(mensajeDeError("REEMBOLSO_POR_MENSAJE"));
    expect(cancelar).not.toHaveBeenCalled();

    pulsar(a, "Ofrecerle elegir");
    a = montar(CancelarPedido, p);
    expect(props(campoPorId(a, "select", "id-destino")).value).toBe("ofrecer_eleccion");

    escribir(campoPorId(a, "select", "id-destino"), "credito");
    a = montar(CancelarPedido, p);
    pulsar(a, "✕ Confirmar cancelación");
    await esperar();
    expect(cancelar).toHaveBeenCalledWith(
      expect.objectContaining({
        destino: "credito",
        constancia: { medio: "chat:42", fecha: "", telefono_coincide: false, nota: NOTA },
      }),
    );
  });

  it("«Ya se resolvió fuera de la tienda web» (selector escondido): WhatsApp y sin teléfono, como hoy", async () => {
    const p = { ...base, paraConstancia: [MENSAJE] };
    let a = montar(CancelarPedido, p);
    pulsar(a, "✕ Cancelar pedido");
    a = montar(CancelarPedido, p);
    elegirCausa(a, "error_inventario");
    escribir(campoPorId(a, "select", "id-destino"), "fuera_del_sitio");
    a = montar(CancelarPedido, p);
    expect(campoPorId(a, "select", "id-medio")).toBeUndefined();
    escribir(campoPorId(a, "textarea", "id-nota"), "Le devolví en efectivo en la tienda");
    escribir(campoPorId(a, "input", "id-referencia"), "Recibo 12");
    a = montar(CancelarPedido, p);
    pulsar(a, "✕ Confirmar cancelación");
    await esperar();
    expect(cancelar).toHaveBeenCalledWith(
      expect.objectContaining({
        destino: "fuera_del_sitio",
        constancia: expect.objectContaining({ medio: "whatsapp", telefono_coincide: false }),
      }),
    );
  });

  it("PreventaPedido «¿Por dónde lo pidió?»: con el mensaje se esconde «Cuándo lo pidió» y manda chat:<id>", async () => {
    const renglon = {
      id: "r1", producto_nombre: "Pluma", variante_desc: null, cantidad: 1, es_preventa: true, saldo_monto: 10,
      llegada_prometida: null, llegada_registrada_en: null, cancelado_en: null, cancelacion_causa: null,
    };
    const p = {
      pedidoId: "pd", estado: "preventa_anticipo", esAdministradora: true, paqueteria: null,
      resumen: { preventa: [renglon], porLlegar: [renglon], mixto: true, atrasado: true },
      existencia: { listaEn: null, guia: null, cargoPendiente: false, enviadaEn: null, entregadaEn: null },
      paraConstancia: [MENSAJE],
    } as never;
    let a = montar(PreventaPedido, p);
    expect(opciones(a, "id-medio")).toEqual(["chat", "whatsapp", "correo"]);
    expect(texto(a)).not.toContain("Cuándo lo pidió");
    pulsar(a, "Registrar lo que pidió");
    a = montar(PreventaPedido, p);
    expect(error(a)).toBe(ELIGE);
    elegirEn(a);
    a = montar(PreventaPedido, p);
    expect(props(campoPorId(a, "input", "id-nota")).value).toBe(NOTA);
    pulsar(a, "Registrar lo que pidió");
    await esperar();
    expect(existencia).toHaveBeenCalledWith({ pedidoId: "pd", origen: "chat:42", avisadoEn: null, nota: NOTA });
  });

  it("RegistrarDevolucion «Llegó por»: con mensajes va primero; sin fecha; manda chat:<id> y la hora nula", async () => {
    devolucion.buscarPedidoDevolucionAction.mockResolvedValueOnce({
      ok: true,
      datos: {
        pedidoId: "pd",
        numero: "SK-01023",
        estado: "entregado",
        soloExistencia: false,
        renglones: [{ id: "r-ex", descripcion: "Figura Kuromi", cantidad: 1, esPreventa: false }],
        mensajes: [MENSAJE],
      },
    });
    let a = montar(RegistrarDevolucion, {});
    escribir(campos(a, "input")[0], "SK-01023");
    a = montar(RegistrarDevolucion, {});
    (props(campos(a, "form")[0]).onSubmit as (e: unknown) => void)({ preventDefault() {} });
    await esperar();
    a = montar(RegistrarDevolucion, {});
    const llego = campos(a, "select")[1];
    expect(buscar(props(llego).children, (n) => n.type === "option").map((o) => props(o).value)).toEqual([
      "chat",
      "whatsapp",
      "correo",
    ]);
    expect(props(llego).value).toBe("chat");
    expect(horas(a)).toHaveLength(0);

    const enviar = () => (props(campos(a, "form")[1]).onSubmit as (e: unknown) => void)({ preventDefault() {} });
    enviar();
    a = montar(RegistrarDevolucion, {});
    expect(error(a)).toBe(ELIGE);
    expect(devolucion.registrarDevolucionAction).not.toHaveBeenCalled();

    elegirEn(a);
    a = montar(RegistrarDevolucion, {});
    expect(props(campos(a, "textarea")[0]).value).toBe(NOTA);
    enviar();
    await esperar();
    expect(devolucion.registrarDevolucionAction).toHaveBeenCalledWith(
      expect.objectContaining({ pedidoId: "pd", origen: "chat:42", avisadoEn: null, nota: NOTA }),
    );
  });

  describe("«Me escribió a tiempo» · «Elegir su mensaje»", () => {
    const fila = {
      pago_id: "pg", pedido_id: "pd", numero: "SK-01000", tipo: "transferencia_manual", concepto: "completo",
      monto: 500, esperando_aviso: false, pedido_estado: "pendiente_pago", vence_en: "2026-12-29T18:00:00Z",
      rondas_rechazadas: 3, ultimo_rechazo: "No se lee", previas: [], sin_subida: true, clienta_escribio_en: null,
    } as never;
    async function abrirYBuscar() {
      let a = montar(AccionesEsperando, { fila });
      pulsar(a, "Me escribió a tiempo");
      a = montar(AccionesEsperando, { fila });
      pulsar(a, "Elegir su mensaje");
      await esperar();
      return montar(AccionesEsperando, { fila });
    }

    it("carga los mensajes del pedido; al elegir uno se esconde la hora y se manda la del mensaje", async () => {
      chatPanel.mensajesParaConstanciaAction.mockResolvedValueOnce({ ok: true, datos: { mensajes: [MENSAJE] } });
      let a = await abrirYBuscar();
      expect(chatPanel.mensajesParaConstanciaAction).toHaveBeenCalledWith("pd");
      expect(props(buscar(a, (n) => n.type === ElegirMensaje)[0]).mensajes).toEqual([MENSAJE]);
      expect(horas(a)).toHaveLength(1);
      elegirEn(a);
      a = montar(AccionesEsperando, { fila });
      expect(horas(a)).toHaveLength(0);
      expect(props(campos(a, "textarea")[0]).value).toBe(NOTA);
      pulsar(a, "Guardar la marca");
      await esperar();
      expect(acciones.registrarClientaEscribioAction).toHaveBeenCalledWith({
        pagoId: "pg",
        escribioEn: MENSAJE.creado_en,
        nota: NOTA,
      });
    });

    it("sin mensajes, ElegirMensaje recibe [] (dice que no hay) y la hora se teclea como hoy", async () => {
      const a = await abrirYBuscar();
      expect(props(buscar(a, (n) => n.type === ElegirMensaje)[0]).mensajes).toEqual([]);
      expect(horas(a)).toHaveLength(1);
    });

    it("un error de la lectura sale bajo el botón", async () => {
      chatPanel.mensajesParaConstanciaAction.mockResolvedValueOnce({
        ok: false,
        codigo: "ROL_INSUFICIENTE",
        error: mensajeDeError("ROL_INSUFICIENTE"),
      });
      const a = await abrirYBuscar();
      expect(error(a)).toBe(mensajeDeError("ROL_INSUFICIENTE"));
      expect(buscar(a, (n) => n.type === ElegirMensaje)).toHaveLength(0);
      expect(boton(a, "Elegir su mensaje")).toBeDefined();
    });
  });
});

// P6·T8 · Lo que se muestra después en «Reembolsos» (diseño 17.6).
const { origenDeAviso } = await import("@/app/panel/reembolsos/_componentes/tarjeta-devolucion");
const { quienRegistro } = await import("@/app/panel/reembolsos/_componentes/tarjeta-compensacion");

describe("Reembolsos · la constancia por mensaje en las tarjetas (P6·T8)", () => {
  it("la devolución dice por dónde avisó, con el número del mensaje", () => {
    expect(origenDeAviso({ origen_aviso: "chat", mensaje_id: 42 })).toBe("mensaje en la tienda web (n.º 42)");
    expect(origenDeAviso({ origen_aviso: "chat", mensaje_id: null })).toBe("mensaje en la tienda web");
    expect(origenDeAviso({ origen_aviso: "whatsapp" })).toBe("WhatsApp");
    expect(origenDeAviso({ origen_aviso: "correo" })).toBe("correo");
    expect(origenDeAviso({ origen_aviso: "mi_pedido" })).toBe("«Mi pedido»");
  });

  it("la compensación que registró la tienda dice por qué medio (ya no «WhatsApp» con correo)", () => {
    expect(quienRegistro({ elegido_por: "tienda_whatsapp", medio_constancia: "chat" })).toBe(
      " (lo registró la tienda por mensaje en la tienda web)",
    );
    expect(quienRegistro({ elegido_por: "tienda_whatsapp", medio_constancia: "correo" })).toBe(
      " (lo registró la tienda por correo)",
    );
    expect(quienRegistro({ elegido_por: "tienda_whatsapp", medio_constancia: "whatsapp" })).toBe(
      " (lo registró la tienda por WhatsApp)",
    );
    expect(quienRegistro({ elegido_por: "tienda_whatsapp", medio_constancia: null })).toBe(" (lo registró la tienda)");
    expect(quienRegistro({ elegido_por: "clienta", medio_constancia: "chat" })).toBe("");
    expect(quienRegistro({ elegido_por: null })).toBe("");
  });
});
