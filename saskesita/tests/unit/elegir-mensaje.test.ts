/**
 * Parte 6 (0054) · «¿Cuál mensaje?» (diseño 7.5 y 17.6). El componente no tiene estado: se monta como función
 * con el arnés de `_arnes-react.ts` y se revisa el árbol que devuelve.
 */
import { describe, expect, it, vi } from "vitest";
import { ElegirMensaje } from "@/app/panel/_componentes/elegir-mensaje";
import type { MensajeConstancia } from "@/lib/chat/tipos";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import { buscar, montar, texto } from "./_arnes-react";

const CONV = "11111111-1111-4111-8111-111111111111";
const NUEVO: MensajeConstancia = {
  id: 42,
  conversacion_id: CONV,
  creado_en: "2026-12-28T18:30:00Z",
  texto: "Quiero cancelar mi pedido.\nGracias",
  sobre_este_pedido: true,
  fotos: 2,
};
const VIEJO: MensajeConstancia = {
  id: 7,
  conversacion_id: CONV,
  creado_en: "2026-12-27T10:00:00Z",
  texto: "",
  sobre_este_pedido: false,
  fotos: 1,
};

const radios = (a: unknown) => buscar(a, (n) => n.type === "input" && n.props?.type === "radio");

describe("ElegirMensaje (P6·T6)", () => {
  it("sin mensajes lo dice y no pinta radios", () => {
    const a = montar(ElegirMensaje, { nombre: "m", mensajes: [], elegido: null, onElegir: vi.fn() });
    expect(texto(a)).toBe("Este pedido no tiene mensajes de la clienta en la tienda web.");
    expect(radios(a)).toHaveLength(0);
  });

  it("un fieldset «¿Cuál mensaje?» con un radio por mensaje, en el orden en que llegan (del más nuevo al más viejo)", () => {
    const a = montar(ElegirMensaje, { nombre: "m", mensajes: [NUEVO, VIEJO], elegido: 42, onElegir: vi.fn() });
    expect(buscar(a, (n) => n.type === "fieldset")).toHaveLength(1);
    expect(texto(buscar(a, (n) => n.type === "legend")[0])).toBe("¿Cuál mensaje?");
    const r = radios(a);
    expect(r.map((x) => x.props?.value)).toEqual([42, 7]);
    expect(r.map((x) => x.props?.name)).toEqual(["m", "m"]);
    expect(r.map((x) => x.props?.checked)).toEqual([true, false]);
  });

  it("cada uno lleva fecha y hora, «Sobre este pedido», las fotos, el texto o «(solo fotos)», y «Ver la conversación»", () => {
    const a = montar(ElegirMensaje, { nombre: "m", mensajes: [NUEVO, VIEJO], elegido: null, onElegir: vi.fn() });
    const t = texto(a);
    expect(t).toContain(`${fechaHoraPanel(NUEVO.creado_en)} · Sobre este pedido · 2 fotos`);
    expect(t).toContain(`${fechaHoraPanel(VIEJO.creado_en)} · 1 foto`);
    expect(t.match(/Sobre este pedido/g)).toHaveLength(1);
    expect(t).toContain("Quiero cancelar mi pedido.\nGracias");
    expect(t).toContain("(solo fotos)");
    const enlaces = buscar(a, (n) => n.type === "a");
    expect(enlaces.map((e) => [texto(e), e.props?.href, e.props?.target, e.props?.rel])).toEqual([
      ["Ver la conversación", `/panel/mensajes/${CONV}`, "_blank", "noopener"],
      ["Ver la conversación", `/panel/mensajes/${CONV}`, "_blank", "noopener"],
    ]);
    expect(buscar(a, (n) => typeof n.props?.className === "string" && n.props.className.includes("whitespace-pre-wrap"))).toHaveLength(2);
    expect(t).not.toMatch(/\bapp\b/i);
  });

  it("elegir un radio llama onElegir con ese mensaje", () => {
    const onElegir = vi.fn();
    const a = montar(ElegirMensaje, { nombre: "m", mensajes: [NUEVO, VIEJO], elegido: null, onElegir });
    (radios(a)[1].props?.onChange as () => void)();
    expect(onElegir).toHaveBeenCalledWith(VIEJO);
  });
});
