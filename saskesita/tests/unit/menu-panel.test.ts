/**
 * Fase 6 · menú del panel (spec panel-hoy §2): 5 grupos en la computadora; en
 * el celular, barra de hasta 5 botones por rol y «Más» con el resto, agrupado igual.
 */
import { describe, expect, it } from "vitest";
import { esActivo, menuPara } from "@/lib/panel/menu";

const C = { porRevisar: 3, porTransferir: 1, sinLeer: 2 };
const nombres = (lista: { etiqueta: string }[]) => lista.map((e) => e.etiqueta);

describe("menú del panel", () => {
  it("la administradora ve los 5 grupos en orden, con sus entradas", () => {
    const m = menuPara("administradora", C);
    expect(m.grupos.map((g) => g.titulo)).toEqual(["Hoy", "Ventas", "Catálogo", "Tienda", "Ajustes"]);
    expect(nombres(m.grupos[0].enlaces)).toEqual(["Hoy"]);
    expect(nombres(m.grupos[1].enlaces)).toEqual([
      "Pedidos",
      "Comprobantes",
      "Mensajes",
      "Envíos",
      "Reembolsos y créditos",
      "Clientes",
    ]);
    expect(nombres(m.grupos[2].enlaces)).toEqual(["Productos", "Preventas", "Inventario", "Categorías", "Series", "Fabricantes"]);
    expect(nombres(m.grupos[3].enlaces)).toEqual(["Portada", "Cupones", "Boletín"]);
    expect(nombres(m.grupos[4].enlaces)).toEqual(["Configuración", "Textos legales", "Seguridad", "Reportes"]);
  });

  it("los contadores llevan su leyenda", () => {
    const ventas = menuPara("administradora", C).grupos[1].enlaces;
    expect(ventas.find((e) => e.etiqueta === "Comprobantes")).toMatchObject({ contador: 3, leyenda: "por revisar" });
    expect(ventas.find((e) => e.etiqueta === "Reembolsos y créditos")).toMatchObject({ contador: 1, leyenda: "por transferir" });
    expect(ventas.find((e) => e.etiqueta === "Pedidos")?.contador).toBeUndefined();
    // Chat (diseño 5.2; D29): «Mensajes» con su contador «sin leer» y el 💬.
    expect(ventas.find((e) => e.etiqueta === "Mensajes")).toMatchObject({
      href: "/panel/mensajes",
      icono: "💬",
      contador: 2,
      leyenda: "sin leer",
    });
  });

  it("barra de la administradora: Hoy · Comprobantes · Pedidos · Preventas, y lo demás en «Más»", () => {
    const m = menuPara("administradora", C);
    expect(nombres(m.barra)).toEqual(["Hoy", "Comprobantes", "Pedidos", "Preventas"]);
    const enMas = m.mas.flatMap((g) => nombres(g.enlaces));
    expect(enMas).not.toContain("Pedidos");
    expect(enMas).toContain("Configuración");
    expect(enMas).toContain("Mensajes");
    expect(m.mas.map((g) => g.titulo)).toEqual(["Ventas", "Catálogo", "Tienda", "Ajustes"]);
  });

  it("barra de la auxiliar: Hoy · Comprobantes · Pedidos · Envíos, y «Más» con Mensajes y Preventas", () => {
    const m = menuPara("auxiliar", C);
    expect(nombres(m.barra)).toEqual(["Hoy", "Comprobantes", "Pedidos", "Envíos"]);
    // Chat (diseño 5.2): la barra ya está llena; «Mensajes» va en «Más», con su contador.
    expect(m.mas.map((g) => g.titulo)).toEqual(["Ventas", "Catálogo"]);
    expect(m.mas.flatMap((g) => nombres(g.enlaces))).toEqual(["Mensajes", "Preventas"]);
    expect(m.mas[0].enlaces[0]).toMatchObject({ contador: 2, leyenda: "sin leer" });
  });

  it("barra del almacén: Hoy · Inventario, sin «Más» y sin Preventas (decisión abierta del usuario)", () => {
    const m = menuPara("almacen", C);
    expect(nombres(m.barra)).toEqual(["Hoy", "Inventario"]);
    expect(m.mas).toEqual([]);
    const todos = m.grupos.flatMap((g) => nombres(g.enlaces));
    expect(todos).toEqual(["Hoy", "Inventario"]);
    expect(todos).not.toContain("Preventas");
    expect(todos).not.toContain("Comprobantes");
    expect(todos).not.toContain("Mensajes");
  });

  it("esActivo: «Hoy» solo en /panel; las demás también en sus subrutas", () => {
    expect(esActivo("/panel", "/panel")).toBe(true);
    expect(esActivo("/panel", "/panel/pedidos")).toBe(false);
    expect(esActivo("/panel/validacion-pagos", "/panel/validacion-pagos/rapida")).toBe(true);
    expect(esActivo("/panel/pedidos", "/panel/pedidos-viejos")).toBe(false);
  });
});
