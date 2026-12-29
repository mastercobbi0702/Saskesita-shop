/**
 * `vistaDeClienta` y `canalClienta` (contrato 5.9). P4·T4 agrega al final el `describe` de `vistaDePanel`
 * y `canalPanel`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  leer: vi.fn(),
  enviar: vi.fn(),
  preparar: vi.fn(),
  confirmar: vi.fn(),
  marcar: vi.fn(),
}));
vi.mock("@/lib/datos/acciones-chat", () => ({
  leerMensajesAction: m.leer,
  enviarMensajeAction: m.enviar,
  prepararFotoAction: m.preparar,
  confirmarFotoAction: m.confirmar,
  marcarLeidaAction: m.marcar,
}));

import { canalClienta, canalDe } from "@/lib/chat/canal";
import type { PaginaClienta } from "@/lib/chat/tipos";
import { vistaDeClienta } from "@/lib/chat/vista";

const CONV = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const FOTO = "3f2a1c4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const PAGINA: PaginaClienta = {
  conversacion: { id: CONV, estado: "abierta", sin_leer: 1, fotos_usadas: 4, clienta_escribio: true },
  mensajes: [
    { id: 1, autor: "clienta", firma: null, texto: "Hola", creado_en: "2026-12-28T18:00:00Z", pedido_numero: "SK-01023", fotos: [FOTO] },
    { id: 2, autor: "tienda", firma: "Saskesita", texto: "¡Hola!", creado_en: "2026-12-28T18:05:00Z", pedido_numero: null, fotos: [] },
  ],
  hay_anteriores: true,
};

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
});

describe("vistaDeClienta", () => {
  it("en la cuenta (sin número): «Tú» y «Saskesita», y la etiqueta del pedido enlaza a /cuenta/pedidos", () => {
    expect(vistaDeClienta(PAGINA, null)).toEqual({
      conversacionId: CONV,
      hayAnteriores: true,
      fotosUsadas: 4,
      mensajes: [
        {
          id: 1,
          mio: true,
          firma: "Tú",
          texto: "Hola",
          creadoEn: "2026-12-28T18:00:00Z",
          pedido: { numero: "SK-01023", href: "/cuenta/pedidos/SK-01023" },
          fotos: [FOTO],
        },
        {
          id: 2,
          mio: false,
          firma: "Saskesita",
          texto: "¡Hola!",
          creadoEn: "2026-12-28T18:05:00Z",
          pedido: null,
          fotos: [],
        },
      ],
    });
  });

  it("en el enlace (con número): la etiqueta va sin enlace", () => {
    expect(vistaDeClienta(PAGINA, "SK-01023").mensajes[0].pedido).toEqual({ numero: "SK-01023", href: null });
  });

  it("el número del pedido va codificado en el enlace", () => {
    const p = { ...PAGINA, mensajes: [{ ...PAGINA.mensajes[0], pedido_numero: "SK 1/2" }] };
    expect(vistaDeClienta(p, null).mensajes[0].pedido?.href).toBe("/cuenta/pedidos/SK%201%2F2");
  });

  it("la tienda siempre firma «Saskesita», aunque la base mandara otra cosa", () => {
    const p = { ...PAGINA, mensajes: [{ ...PAGINA.mensajes[1], firma: null }] };
    expect(vistaDeClienta(p, null).mensajes[0].firma).toBe("Saskesita");
  });

  it("sin conversación: sin id, sin mensajes y 0 fotos usadas", () => {
    expect(vistaDeClienta({ conversacion: null, mensajes: [], hay_anteriores: false }, null)).toEqual({
      conversacionId: null,
      mensajes: [],
      hayAnteriores: false,
      fotosUsadas: 0,
    });
  });
});

describe("canalClienta", () => {
  it("urlFoto: la del pedido con número (codificado) y la de la cuenta sin él", () => {
    expect(canalClienta("SK-01023").urlFoto(FOTO)).toBe(`/pedido/SK-01023/mensajes/foto/${FOTO}`);
    expect(canalClienta("SK 1/2").urlFoto(FOTO)).toBe(`/pedido/SK%201%2F2/mensajes/foto/${FOTO}`);
    expect(canalClienta(null).urlFoto(FOTO)).toBe(`/cuenta/mensajes/foto/${FOTO}`);
  });

  it("canalDe con lado clienta es canalClienta con su número", () => {
    expect(canalDe({ lado: "clienta", numero: null }).urlFoto(FOTO)).toBe(`/cuenta/mensajes/foto/${FOTO}`);
  });

  it("leer: llama la acción con su número y convierte con vistaDeClienta", async () => {
    m.leer.mockResolvedValue({ ok: true, pagina: PAGINA });
    expect(await canalClienta("SK-01023").leer({ desdeId: 2 })).toEqual({
      ok: true,
      datos: vistaDeClienta(PAGINA, "SK-01023"),
    });
    expect(m.leer).toHaveBeenCalledWith({ numero: "SK-01023", desdeId: 2 });
  });

  it("enviar, prepararFoto y confirmarFoto pasan sus datos y sus errores", async () => {
    const c = canalClienta(null);
    m.enviar.mockResolvedValue({ ok: true, mensajeId: 9 });
    expect(await c.enviar({ pedido: "SK-01023", texto: "Hola", fotos: [FOTO], vistoHasta: 2 })).toEqual({
      ok: true,
      datos: { mensajeId: 9 },
    });
    expect(m.enviar).toHaveBeenCalledWith({ numero: null, pedido: "SK-01023", texto: "Hola", fotos: [FOTO], vistoHasta: 2 });
    m.preparar.mockResolvedValue({ ok: true, ruta: `${CONV}/${FOTO}.jpg`, token: "t" });
    expect(await c.prepararFoto({ mime: "image/jpeg", tamano: 10 })).toEqual({
      ok: true,
      datos: { ruta: `${CONV}/${FOTO}.jpg`, token: "t" },
    });
    m.confirmar.mockResolvedValue({ ok: false, codigo: "CHAT_FOTO_INVALIDA", error: "x" });
    expect(await c.confirmarFoto(`${CONV}/${FOTO}.jpg`)).toEqual({ ok: false, codigo: "CHAT_FOTO_INVALIDA", error: "x" });
    expect(m.confirmar).toHaveBeenCalledWith({ numero: null, ruta: `${CONV}/${FOTO}.jpg` });
  });

  it("marcarLeida nunca falla a la vista", async () => {
    m.marcar.mockRejectedValue(new Error("red caída"));
    await expect(canalClienta("SK-01023").marcarLeida(2)).resolves.toBeUndefined();
    expect(m.marcar).toHaveBeenCalledWith({ numero: "SK-01023", hastaId: 2 });
  });

  it("marcarLeida que falla (ok: false o excepción) se reintenta tras la siguiente lectura buena, hasta el mayor", async () => {
    const c = canalClienta("SK-01023");
    const tanda = () => new Promise((r) => setTimeout(r, 0));
    m.marcar.mockRejectedValueOnce(new Error("red caída")).mockResolvedValueOnce({ ok: false, codigo: "X", error: "x" });
    await c.marcarLeida(3);
    await c.marcarLeida(5);
    // Una lectura que falla no reintenta.
    m.leer.mockResolvedValueOnce({ ok: false, codigo: "ERROR_DESCONOCIDO", error: "x" });
    await c.leer({ desdeId: 5 });
    await tanda();
    expect(m.marcar).toHaveBeenCalledTimes(2);
    // La siguiente buena reintenta con el mayor pendiente; al dar ok, se limpia.
    m.leer.mockResolvedValue({ ok: true, pagina: PAGINA });
    m.marcar.mockResolvedValue({ ok: true });
    await c.leer({ desdeId: 5 });
    await tanda();
    expect(m.marcar).toHaveBeenCalledTimes(3);
    expect(m.marcar).toHaveBeenLastCalledWith({ numero: "SK-01023", hastaId: 5 });
    await c.leer({ desdeId: 5 });
    await tanda();
    expect(m.marcar).toHaveBeenCalledTimes(3);
  });

  it("una marca buena limpia lo pendiente: la lectura no vuelve a marcar", async () => {
    const c = canalClienta(null);
    m.marcar.mockResolvedValueOnce({ ok: false, codigo: "X", error: "x" }).mockResolvedValue({ ok: true });
    await c.marcarLeida(4);
    await c.marcarLeida(6);
    m.leer.mockResolvedValue({ ok: true, pagina: PAGINA });
    await c.leer({});
    await new Promise((r) => setTimeout(r, 0));
    expect(m.marcar).toHaveBeenCalledTimes(2);
  });
});
