/**
 * Fase 6 · módulo puro de «Hoy» (spec panel-hoy §1): colas por rol, tarjetas en
 * orden fijo, las de 0 no se muestran (estado vacío), peor semáforo, caso más
 * viejo con su antigüedad, enlaces según el rol y WhatsApp con el mensaje listo.
 */
import { describe, expect, it } from "vitest";
import { PERMISOS_POR_SECCION } from "@/lib/auth/permisos";
import {
  antiguedad,
  armarTarjetas,
  COLAS,
  colasVisibles,
  cuantoLleva,
  enlaceWhatsAppPago,
  TARJETAS,
  textoResumen,
  type ClaveCola,
  type Cola,
} from "@/lib/hoy/tareas";

const AHORA = Date.parse("2026-11-28T18:00:00Z");
const hace = (horas: number) => new Date(AHORA - horas * 3_600_000).toISOString();
const cola = (clave: ClaveCola, total: number, extra: Partial<Cola> = {}): Cola => ({
  clave,
  total,
  rojos: 0,
  ambar: 0,
  caso: null,
  ...extra,
});
const TODAS = Object.keys(COLAS) as ClaveCola[];

describe("colas, tarjetas y roles", () => {
  it("cada cola va en una sola tarjeta, en el mismo orden que COLAS (el de tareas_hoy)", () => {
    expect(TARJETAS.flatMap((t) => t.colas)).toEqual(TODAS);
  });

  it("cada cola pertenece a una sección con permisos", () => {
    for (const k of TODAS) expect(PERMISOS_POR_SECCION[COLAS[k].seccion], k).toBeDefined();
  });

  it("colasVisibles sigue PERMISOS_POR_SECCION (Preventas: administradora y auxiliar, como la fase 5)", () => {
    expect(colasVisibles("administradora")).toEqual(TODAS);
    expect(colasVisibles("auxiliar")).toEqual([
      "comprobantes",
      "mensajes_sin_contestar",
      "pagos_tardios",
      "cancelaciones_clienta",
      "contra_entrega",
      "por_preparar",
      "sin_guia",
      "cierres_hoy",
      "liquidaciones",
      "preventas_atrasadas",
      "preventas_sin_pieza",
      "esperando_hoy",
      "enviados_sin_entregar",
    ]);
    // El almacén no entra a Preventas mientras el usuario no lo decida: solo su inventario.
    expect(colasVisibles("almacen")).toEqual(["stock_bajo", "avisame"]);
  });

  it("Mensajes sin contestar (0053, D8): segunda tarjeta y segunda cola; la sección es de la administradora y la auxiliar", () => {
    expect(TARJETAS[1]).toEqual({
      clave: "mensajes",
      titulo: "Mensajes sin contestar",
      accion: "Ver",
      colas: ["mensajes_sin_contestar"],
    });
    expect(TODAS.slice(0, 2)).toEqual(["comprobantes", "mensajes_sin_contestar"]);
    expect(COLAS.mensajes_sin_contestar).toMatchObject({
      seccion: "mensajes",
      href: "/panel/mensajes?filtro=sin_contestar",
      caso: "conversacion",
    });
    expect(COLAS.mensajes_sin_contestar.parte(3)).toBe("3 sin contestar");
    expect(PERMISOS_POR_SECCION.mensajes).toEqual(["administradora", "auxiliar"]);
  });
});

describe("armarTarjetas", () => {
  it("sin pendientes no hay tarjetas: es el estado vacío", () => {
    expect(armarTarjetas(TODAS.map((k) => cola(k, 0)), "administradora", AHORA)).toEqual([]);
  });

  it("suma las colas de una tarjeta, toma el peor semáforo y arma el detalle", () => {
    const [t] = armarTarjetas(
      [cola("sin_foto", 2), cola("sin_pais", 0), cola("stock_bajo", 3, { ambar: 1 })],
      "administradora",
      AHORA,
    );
    expect(t).toMatchObject({
      clave: "catalogo",
      titulo: "Catálogo",
      total: 5,
      semaforo: "ambar",
      detalle: "2 sin foto · 3 con stock bajo",
      href: "/panel/productos",
    });
  });

  // B5 T12 (3; revisión): la preventa pagada que se quedó sin su pieza al vencer (incidencia
  // PREVENTA_PAGADA_SIN_PIEZA de _vencer_preventa, 0049) ya se le muestra a quien prepara los pedidos.
  it("la preventa pagada sin su pieza va en «Preventas», en rojo y lleva a los pedidos pagados", () => {
    const [t] = armarTarjetas(
      [cola("preventas_sin_pieza", 1, { rojos: 1, caso: { id: "p9", etiqueta: "SK-00901", desde: hace(5), vence: null, telefono: null } })],
      "auxiliar",
      AHORA,
    );
    expect(t).toMatchObject({
      clave: "preventas",
      total: 1,
      semaforo: "rojo",
      detalle: "1 pedido pagado sin su pieza de preventa",
      href: "/panel/pedidos?estado=pagado",
    });
    expect(t.caso?.href).toBe("/panel/pedidos/p9");
    expect(COLAS.preventas_sin_pieza.parte(2)).toBe("2 pedidos pagados sin su pieza de preventa");
  });

  // Revisión 2 de B7-ter T1 (D-c): la cola también cuenta el recordatorio de un pago por transferencia que no
  // salió (RECORDATORIO_NO_ENTREGADO), no solo el aviso de liquidación de una preventa: dice «de pago».
  it("los avisos sin entregar dicen «de pago» (liquidación de una preventa o recordatorio del pago) y llevan a los correos", () => {
    expect(COLAS.avisos_sin_entregar.parte(1)).toBe("1 aviso de pago sin entregar");
    expect(COLAS.avisos_sin_entregar.parte(3)).toBe("3 avisos de pago sin entregar");
    expect(COLAS.avisos_sin_entregar.href).toBe("/panel/configuracion#correos");
  });

  it("el botón lleva a la primera cola con pendientes", () => {
    const [t] = armarTarjetas([cola("sin_foto", 0), cola("stock_bajo", 1)], "administradora", AHORA);
    expect(t.href).toBe("/panel/inventario");
  });

  // H5 (P2/4): las contra entregas por coordinar siguen en «pendiente de pago»; la bandeja de Envíos sin
  // filtro solo trae pagados, en preparación, enviados y en reparto. El botón abre su filtro.
  it("«Contra entregas por coordinar» lleva al filtro de contra entregas de Envíos", () => {
    const [t] = armarTarjetas([cola("contra_entrega", 2, { rojos: 1, ambar: 1 })], "auxiliar", AHORA);
    expect(t).toMatchObject({ clave: "contra_entrega", semaforo: "rojo", href: "/panel/envios?estado=contra_entrega" });
  });

  // D3 (decisión del usuario, 2026-12-23): «Ver» abre solo los atorados, no toda la bandeja de Envíos. El
  // filtro lee la misma regla que la cola (_enviados_sin_entregar, 0051 §4).
  it("«Enviados sin entregar» lleva al filtro de los atorados de Envíos", () => {
    const [t] = armarTarjetas([cola("enviados_sin_entregar", 2, { ambar: 2 })], "auxiliar", AHORA);
    expect(t).toMatchObject({
      clave: "enviados",
      semaforo: "ambar",
      detalle: "2 con más de 20 días hábiles",
      href: "/panel/envios?estado=sin_entregar",
    });
  });

  it("«Revisar» abre la revisión rápida", () => {
    const [t] = armarTarjetas([cola("comprobantes", 1)], "auxiliar", AHORA);
    expect(t.href).toBe("/panel/validacion-pagos/rapida");
  });

  it("respeta el orden fijo aunque la base mande otro, y el rojo gana", () => {
    const t = armarTarjetas([cola("stock_bajo", 1), cola("comprobantes", 1, { rojos: 1, ambar: 2 })], "administradora", AHORA);
    expect(t.map((x) => x.clave)).toEqual(["comprobantes", "catalogo"]);
    expect(t[0].semaforo).toBe("rojo");
  });

  it("el caso más viejo dice su antigüedad y enlaza al pedido", () => {
    const [t] = armarTarjetas(
      [cola("comprobantes", 3, { caso: { id: "p1", etiqueta: "SK-01019", desde: hace(49), vence: null, telefono: null } })],
      "auxiliar",
      AHORA,
    );
    expect(t.caso).toEqual({ texto: "el más viejo: SK-01019, hace 2 días", href: "/panel/pedidos/p1", whatsapp: null });
  });

  it("con fecha límite dice hasta cuándo", () => {
    const [t] = armarTarjetas(
      [cola("retrasos", 1, { caso: { id: "p2", etiqueta: "SK-00998", desde: hace(30), vence: "2026-12-02T05:59:59Z", telefono: null } })],
      "administradora",
      AHORA,
    );
    expect(t.caso?.texto).toMatch(/^SK-00998 · sale sola el /);
  });

  it("no enlaza a pantallas que el rol no puede abrir", () => {
    // La auxiliar abre pedidos, pero no el editor de productos; el almacén no abre ni uno ni otro.
    const [cierre] = armarTarjetas(
      [cola("cierres_hoy", 1, { caso: { id: "p3", etiqueta: "Figura", desde: null, vence: "2026-11-28T23:59:59Z", telefono: null } })],
      "auxiliar",
      AHORA,
    );
    expect(cierre.caso?.href).toBeNull();
    const [bajo] = armarTarjetas(
      [cola("stock_bajo", 1, { caso: { id: "x1", etiqueta: "Figura", desde: null, vence: null, telefono: null } })],
      "almacen",
      AHORA,
    );
    expect(bajo.caso).toEqual({ texto: "Figura", href: null, whatsapp: null });
    const [pedido] = armarTarjetas(
      [cola("comprobantes", 1, { caso: { id: "p5", etiqueta: "SK-00555", desde: hace(3), vence: null, telefono: null } })],
      "auxiliar",
      AHORA,
    );
    expect(pedido.caso?.href).toBe("/panel/pedidos/p5");
  });

  it("«Esperando pago que vence hoy» ofrece WhatsApp con el mensaje listo", () => {
    const [t] = armarTarjetas(
      [cola("esperando_hoy", 1, { caso: { id: "p4", etiqueta: "SK-01030", desde: null, vence: hace(-2), telefono: "744 123 4567" } })],
      "auxiliar",
      AHORA,
    );
    expect(t.caso?.whatsapp).toMatch(/^https:\/\/wa\.me\/527441234567\?text=Hola%2C%20te%20escribo%20de%20Saskesita/);
  });
});

describe("textos", () => {
  it("antiguedad", () => {
    expect(antiguedad(hace(0.5), AHORA)).toBe("hace 30 min");
    expect(antiguedad(hace(5), AHORA)).toBe("hace 5 h");
    expect(antiguedad(hace(24), AHORA)).toBe("hace 1 día");
    expect(antiguedad(hace(72), AHORA)).toBe("hace 3 días");
  });

  it("sin teléfono o con el marcador del seed no arma enlace de WhatsApp", () => {
    expect(enlaceWhatsAppPago(null, "SK-00001")).toBeNull();
    expect(enlaceWhatsAppPago("527440000000", "SK-00001")).toBeNull();
  });

  it("resumen del día del estado vacío", () => {
    expect(textoResumen({ pedidos_nuevos: 4, comprobantes_aprobados: 1, envios: 5 })).toBe(
      "No tienes pendientes. Hoy: 4 pedidos nuevos, 1 comprobante aprobado y 5 paquetes enviados.",
    );
    expect(textoResumen(null)).toBe("No tienes pendientes.");
  });
});

// P4·T8 · el caso de «Mensajes sin contestar» (diseño 11; contrato 5.10).
describe("el caso de «Mensajes sin contestar»", () => {
  const sinContestar = (desde: string | null) =>
    cola("mensajes_sin_contestar", 3, {
      rojos: 1,
      caso: { id: "c9", etiqueta: null, desde, vence: null, telefono: null },
    });

  it("cuantoLleva es antiguedad sin «hace»", () => {
    expect(cuantoLleva(hace(0.5), AHORA)).toBe("30 min");
    expect(cuantoLleva(hace(5), AHORA)).toBe("5 h");
    expect(cuantoLleva(hace(30), AHORA)).toBe("1 día");
    expect(cuantoLleva(hace(73), AHORA)).toBe("3 días");
    // Un reloj adelantado no da minutos negativos (como antiguedad).
    expect(cuantoLleva(hace(-1), AHORA)).toBe("0 min");
  });

  it("dice cuánto lleva el más viejo y enlaza a su conversación, para la administradora y la auxiliar", () => {
    for (const rol of ["administradora", "auxiliar"] as const) {
      const [t] = armarTarjetas([sinContestar(hace(5))], rol, AHORA);
      expect(t, rol).toMatchObject({
        clave: "mensajes",
        titulo: "Mensajes sin contestar",
        accion: "Ver",
        href: "/panel/mensajes?filtro=sin_contestar",
        total: 3,
        semaforo: "rojo",
        detalle: "3 sin contestar",
      });
      expect(t.caso, rol).toEqual({ texto: "el más viejo lleva 5 h", href: "/panel/mensajes/c9", whatsapp: null });
    }
  });

  it("al almacén no le enlaza la conversación (Mensajes no es suyo)", () => {
    const [t] = armarTarjetas([sinContestar(hace(49))], "almacen", AHORA);
    expect(t.caso).toEqual({ texto: "el más viejo lleva 2 días", href: null, whatsapp: null });
  });

  it("los casos de pedido y de producto dicen y enlazan lo mismo que antes del chat", () => {
    const caso = { etiqueta: "SK-01019", desde: hace(49), vence: null, telefono: null };
    const pedido = (rol: "administradora" | "auxiliar" | "almacen") =>
      armarTarjetas([cola("comprobantes", 1, { caso: { id: "p1", ...caso } })], rol, AHORA)[0].caso;
    expect(pedido("administradora")).toEqual({ texto: "el más viejo: SK-01019, hace 2 días", href: "/panel/pedidos/p1", whatsapp: null });
    expect(pedido("auxiliar")?.href).toBe("/panel/pedidos/p1");
    expect(pedido("almacen")?.href).toBeNull();

    const producto = (rol: "administradora" | "auxiliar" | "almacen") =>
      armarTarjetas([cola("sin_foto", 1, { caso: { id: "x1", ...caso, etiqueta: "Figura" } })], rol, AHORA)[0].caso;
    expect(producto("administradora")).toEqual({
      texto: "el más viejo: Figura, hace 2 días",
      href: "/panel/productos/x1/editar",
      whatsapp: null,
    });
    expect(producto("auxiliar")?.href).toBeNull();
    expect(producto("almacen")?.href).toBeNull();
  });
});
