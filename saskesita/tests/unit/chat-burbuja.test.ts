/**
 * Burbuja, caja y conversación del chat, pintadas en el servidor (diseño 4.3 y 15.1; contrato 5.9).
 * Lo que necesita navegador (subir, leer cada 10 s, el visor) va en las E2E.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/chat/canal", () => ({
  canalDe: () => ({
    leer: vi.fn(),
    enviar: vi.fn(),
    prepararFoto: vi.fn(),
    confirmarFoto: vi.fn(),
    marcarLeida: vi.fn(),
    urlFoto: (id: string) => `/foto/${id}`,
  }),
}));

import { Burbuja } from "@/components/chat/Burbuja";
import { Conversacion, textoTrasEnviar } from "@/components/chat/Conversacion";
import type { ClaveCanal } from "@/lib/chat/canal";
import type { PaginaClienta } from "@/lib/chat/tipos";
import { vistaDeClienta, type MensajeVista, type PaginaVista } from "@/lib/chat/vista";

const html = (e: React.ReactElement) => renderToStaticMarkup(e);
const texto = (t: string) => t.replace(/<[^>]+>/g, "");
const F1 = "3f2a1c4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const F2 = "4a5b6c7d-8e9f-4a0b-8c1d-2e3f4a5b6c7d";
const base: MensajeVista = {
  id: 1,
  mio: false,
  firma: "Saskesita",
  texto: "Hola",
  creadoEn: "2026-12-28T18:00:00Z",
  pedido: null,
  fotos: [],
};
const burbuja = (mensaje: MensajeVista) =>
  html(createElement(Burbuja, { mensaje, urlFoto: (id: string) => `/foto/${id}`, onVerFoto: () => undefined }));
const VACIA: PaginaVista = { conversacionId: null, mensajes: [], hayAnteriores: false, fotosUsadas: 0 };
const CLIENTA: ClaveCanal = { lado: "clienta", numero: "SK-01023" };
/** El lado del panel llega con P4·T4 (5.9); aquí se prueba que `Conversacion` ya lo distingue. */
const PANEL = { lado: "panel", conversacionId: "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b" } as unknown as ClaveCanal;

describe("Burbuja", () => {
  it("una dirección web sale como texto, sin <a>", () => {
    const h = burbuja({ ...base, texto: "Mira https://ejemplo.com/pago?x=1 y www.otro.mx" });
    expect(h).not.toContain("<a");
    expect(texto(h)).toContain("https://ejemplo.com/pago?x=1 y www.otro.mx");
  });

  it("el texto conserva sus saltos de línea (whitespace-pre-wrap) y se escapa", () => {
    const h = burbuja({ ...base, texto: "línea 1\nlínea 2 <b>no</b>" });
    expect(h).toContain("whitespace-pre-wrap");
    expect(h).toContain("línea 1\nlínea 2 &lt;b&gt;no&lt;/b&gt;");
  });

  it("ningún archivo de src/components/chat usa dangerouslySetInnerHTML", () => {
    const dir = join(process.cwd(), "src/components/chat");
    const usan = readdirSync(dir).filter((n) => readFileSync(join(dir, n), "utf8").includes("dangerouslySetInnerHTML"));
    expect(usan).toEqual([]);
  });

  it("la clienta ve «Saskesita», nunca el nombre del personal", () => {
    const pagina = {
      conversacion: null,
      mensajes: [
        {
          id: 5,
          autor: "tienda",
          firma: "Saskesita",
          texto: "Ya lo revisamos",
          creado_en: "2026-12-28T18:00:00Z",
          pedido_numero: null,
          fotos: [],
          personal_nombre: "Rosa Pérez",
        },
      ],
      hay_anteriores: false,
    } as unknown as PaginaClienta;
    const h = burbuja(vistaDeClienta(pagina, null).mensajes[0]);
    expect(texto(h)).toContain("Saskesita");
    expect(h).not.toContain("Rosa");
  });

  it("lo suyo dice «Tú» y lleva fecha y hora del Centro en <time>", () => {
    const h = burbuja({ ...base, mio: true, firma: "Tú" });
    expect(texto(h)).toContain("Tú");
    expect(h).toMatch(/<time datetime="2026-12-28T18:00:00Z">/i);
    expect(texto(h)).toContain("12:00");
  });

  it("un mensaje con solo fotos no pinta párrafo vacío y dice «2 fotos» a los lectores de pantalla", () => {
    const h = burbuja({ ...base, texto: "", fotos: [F1, F2] });
    expect(h).not.toContain("whitespace-pre-wrap");
    expect(h).toContain('<span class="sr-only">2 fotos</span>');
    expect(h).toContain(`src="/foto/${F1}"`);
    expect(h).toContain('alt="Foto 1 de 2"');
    expect(burbuja({ ...base, texto: "", fotos: [F1] })).toContain('<span class="sr-only">1 foto</span>');
  });

  it("con texto y fotos no repite el conteo", () => {
    expect(burbuja({ ...base, fotos: [F1] })).not.toContain("sr-only");
  });

  it("«Sobre el pedido»: con href enlaza, sin href es texto", () => {
    const con = burbuja({ ...base, pedido: { numero: "SK-01023", href: "/cuenta/pedidos/SK-01023" } });
    expect(con).toContain('<a href="/cuenta/pedidos/SK-01023"');
    expect(texto(con)).toContain("Sobre el pedido SK-01023");
    const sin = burbuja({ ...base, pedido: { numero: "SK-01023", href: null } });
    expect(sin).not.toContain("<a");
    expect(texto(sin)).toContain("Sobre el pedido SK-01023");
  });
});

describe("Conversacion", () => {
  it("clienta sin mensajes: el texto de bienvenida, el log, la caja, sus dos líneas y el aviso", () => {
    const h = html(createElement(Conversacion, { clave: CLIENTA, inicial: VACIA }));
    const t = texto(h);
    expect(t).toContain("Todavía no hay mensajes. ¿En qué te ayudamos?");
    expect(h).toContain('role="log"');
    expect(h).toContain('aria-live="polite"');
    expect(t).toContain("Tu mensaje");
    expect(t).toContain("0/2,000");
    expect(t).toContain("Agregar fotos");
    expect(t).toContain("Enviar");
    expect(t).toContain(
      "¿Es tu comprobante de pago? Súbelo en «Subir comprobante» de tu pedido. Solo si el sitio ya no te deja, mándanos aquí una captura y lo revisamos.",
    );
    expect(t).toContain("No mandes aquí tu CLABE: tu cuenta para un reembolso va en «Mi pedido», con un código a tu correo.");
    expect(t).toContain(
      "Tus mensajes y fotos solo los ve la tienda; los usamos para atenderte y cada uno se borra 12 meses después de enviarse, como explica nuestro Aviso de privacidad.",
    );
  });

  it("la caja: sin maxLength, fotos jpeg/png/webp múltiples sin capture, y «Enviar» deshabilitado en vacío", () => {
    const h = html(createElement(Conversacion, { clave: CLIENTA, inicial: VACIA }));
    expect(h).not.toMatch(/maxlength/i);
    expect(h).toContain('accept="image/jpeg,image/png,image/webp"');
    expect(h).toContain("multiple");
    expect(h).not.toContain("capture");
    expect(h).toMatch(/<button type="submit"[^>]*disabled=""/);
  });

  it("el borrador empieza la caja y cuenta en el contador", () => {
    const h = html(
      createElement(Conversacion, { clave: CLIENTA, inicial: VACIA, borrador: "Quiero cancelar mi pedido SK-01023." }),
    );
    expect(h).toContain(">Quiero cancelar mi pedido SK-01023.</textarea>");
    expect(texto(h)).toContain("35/2,000");
    expect(h).not.toMatch(/<button type="submit"[^>]*disabled=""/);
  });

  it("cuenta con pedido: el chip «Sobre el pedido SK-01023 · Quitar»", () => {
    const h = html(
      createElement(Conversacion, { clave: { lado: "clienta", numero: null }, inicial: VACIA, pedidoInicial: "SK-01023" }),
    );
    expect(texto(h)).toContain("Sobre el pedido SK-01023 · Quitar");
  });

  it("con mensajes: las burbujas en una lista y «Ver mensajes anteriores» si hay más", () => {
    const inicial: PaginaVista = { ...VACIA, conversacionId: "c", mensajes: [base, { ...base, id: 2 }], hayAnteriores: true };
    const h = html(createElement(Conversacion, { clave: CLIENTA, inicial }));
    expect(h.match(/<li/g)?.length).toBe(2);
    expect(texto(h)).toContain("Ver mensajes anteriores");
    expect(texto(h)).not.toContain("Todavía no hay mensajes");
  });

  it("panel: su texto vacío, sin las líneas de la clienta ni el aviso, con la lista «Sobre el pedido»", () => {
    const h = html(
      createElement(Conversacion, {
        clave: PANEL,
        inicial: VACIA,
        pedidos: [{ valor: "p-1", etiqueta: "SK-01023" }],
        pedidoInicial: "p-1",
      }),
    );
    const t = texto(h);
    expect(t).toContain("Todavía no hay mensajes.");
    expect(t).not.toContain("¿En qué te ayudamos?");
    expect(t).not.toContain("No mandes aquí tu CLABE");
    expect(t).not.toContain("Tus mensajes y fotos");
    expect(h).toContain('<option value="p-1" selected="">SK-01023</option>');
    expect(h).toContain('<option value="">Ninguno</option>');
  });

  it("panel con la tienda apagada: el aviso en lugar de la caja", () => {
    const h = html(createElement(Conversacion, { clave: PANEL, inicial: VACIA, apagada: true }));
    expect(texto(h)).toContain("La tienda está apagada: por ahora no se pueden mandar mensajes.");
    expect(h).not.toContain("<textarea");
  });

  it("al terminar de enviar, la caja queda con lo que se escribió mientras se mandaba, sin repetir lo mandado", () => {
    expect(textoTrasEnviar("Hola", "Hola")).toBe("");
    expect(textoTrasEnviar("Hola\n¿Tienen talla M?", "Hola")).toBe("¿Tienen talla M?");
    // Si cambió lo ya mandado, no se adivina: se queda todo.
    expect(textoTrasEnviar("Hola, buenas", "Hola!")).toBe("Hola, buenas");
    expect(textoTrasEnviar("", "Hola")).toBe("");
    const fuente = readFileSync(join(process.cwd(), "src/components/chat/Conversacion.tsx"), "utf8");
    expect(fuente).toContain("setTexto((t) => textoTrasEnviar(t, enviado))");
    expect(fuente).not.toContain('setTexto("")');
  });
});
