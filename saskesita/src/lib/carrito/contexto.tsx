"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ArticuloCarrito } from "./tipos";
import { anticipoMinimo } from "@/lib/checkout/resumen";
import type { Refresco } from "./refresco";
import {
  AVISO_TOPE_PIEZAS,
  acotarPedido,
  agregarAlCarrito,
  cambiarCantidadEnCarrito,
} from "./tope";

/**
 * Estado global del carrito (cliente). Persiste en localStorage para que
 * sobreviva a recargas y navegación. Soporta compra como invitado: no
 * requiere sesión para añadir productos.
 */

const CLAVE_STORAGE = "saskesita_carrito_v1";

function redondear2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

interface CarritoValor {
  articulos: ArticuloCarrito[];
  /** true cuando ya se leyó localStorage (evita parpadeos/hidratación). */
  cargado: boolean;
  /** Unidades totales en el carrito. */
  conteo: number;
  /** Suma de precio × cantidad de todos los renglones. */
  subtotal: number;
  /** Lo que se paga hoy (anticipos de preventa + total de productos normales), sin envío. */
  anticipoHoy: number;
  /** Saldo de preventa que se liquidará después. */
  saldoPosterior: number;
  /**
   * Agrega piezas sin pasar del tope del renglón ni del pedido (T&C 3.7).
   * Devuelve cuántas entraron y si el tope de 20 dejó alguna fuera.
   */
  agregar: (
    articulo: Omit<ArticuloCarrito, "cantidad">,
    cantidad?: number,
  ) => { agregadas: number; topado: boolean };
  cambiarCantidad: (varianteId: string, cantidad: number) => void;
  quitar: (varianteId: string) => void;
  vaciar: () => void;
  /**
   * «Cada pedido puede llevar hasta 20 piezas.» si el último cambio (o el
   * carrito guardado) chocó con el tope del pedido; si no, null.
   */
  avisoTope: string | null;
  /**
   * B2 T7: pone el carrito al día con lo que dice la BD y devuelve los avisos.
   * Recibe el cálculo (`(actuales) => aplicarRefresco(actuales, frescos)`) en
   * vez de importarlo: así `refresco.ts` solo pesa en /carrito y /checkout, no
   * en todas las páginas que montan este contexto.
   */
  sincronizar: (aplicar: (actuales: ArticuloCarrito[]) => Refresco) => string[];
}

const CarritoContext = createContext<CarritoValor | null>(null);

export function CarritoProvider({ children }: { children: ReactNode }) {
  const [articulos, setArticulos] = useState<ArticuloCarrito[]>([]);
  const [cargado, setCargado] = useState(false);
  const [avisoTope, setAvisoTope] = useState<string | null>(null);
  // Copia síncrona de `articulos`: las operaciones calculan el carrito nuevo
  // fuera del updater de React (sin efectos dentro) y pueden devolver su resultado.
  const actual = useRef<ArticuloCarrito[]>([]);
  const fijar = useCallback((siguiente: ArticuloCarrito[]) => {
    if (siguiente === actual.current) return;
    actual.current = siguiente;
    setArticulos(siguiente);
  }, []);

  // Cargar de localStorage al montar. Un carrito guardado con más de 20 piezas
  // (pestaña vieja o editado a mano) se recorta y avisa (T&C 3.7).
  useEffect(() => {
    try {
      const crudo = localStorage.getItem(CLAVE_STORAGE);
      if (crudo) {
        const datos = JSON.parse(crudo);
        if (Array.isArray(datos)) {
          const r = acotarPedido(datos as ArticuloCarrito[]);
          fijar(r.articulos);
          if (r.topado) setAvisoTope(AVISO_TOPE_PIEZAS);
        }
      }
    } catch {
      /* JSON inválido o storage no disponible: arranca vacío */
    }
    setCargado(true);
  }, [fijar]);

  // Guardar en cada cambio (solo después de haber cargado).
  useEffect(() => {
    if (!cargado) return;
    try {
      localStorage.setItem(CLAVE_STORAGE, JSON.stringify(articulos));
    } catch {
      /* storage lleno o no disponible */
    }
  }, [articulos, cargado]);

  const agregar = useCallback<CarritoValor["agregar"]>(
    (articulo, cantidad = 1) => {
      const r = agregarAlCarrito(actual.current, articulo, cantidad);
      fijar(r.articulos);
      setAvisoTope(r.topado ? AVISO_TOPE_PIEZAS : null);
      return { agregadas: r.agregadas, topado: r.topado };
    },
    [fijar],
  );

  const cambiarCantidad = useCallback<CarritoValor["cambiarCantidad"]>(
    (varianteId, cantidad) => {
      const r = cambiarCantidadEnCarrito(actual.current, varianteId, cantidad);
      fijar(r.articulos);
      setAvisoTope(r.topado ? AVISO_TOPE_PIEZAS : null);
    },
    [fijar],
  );

  const quitar = useCallback<CarritoValor["quitar"]>(
    (varianteId) => {
      fijar(actual.current.filter((a) => a.varianteId !== varianteId));
      setAvisoTope(null);
    },
    [fijar],
  );

  const vaciar = useCallback(() => {
    fijar([]);
    setAvisoTope(null);
  }, [fijar]);

  const sincronizar = useCallback<CarritoValor["sincronizar"]>(
    (aplicar) => {
      const r = aplicar(actual.current);
      fijar(r.articulos);
      return r.avisos;
    },
    [fijar],
  );

  const valor = useMemo<CarritoValor>(() => {
    let conteo = 0;
    let subtotal = 0;
    let anticipoHoy = 0;
    let saldoPosterior = 0;

    for (const a of articulos) {
      const totalLinea = a.precio * a.cantidad;
      conteo += a.cantidad;
      subtotal += totalLinea;
      if (a.esPreventa) {
        // Mismo mínimo que crear_pedido (porcentaje o monto por pieza, §9.1).
        const anticipo = anticipoMinimo(a);
        anticipoHoy += anticipo;
        saldoPosterior += totalLinea - anticipo;
      } else {
        anticipoHoy += totalLinea;
      }
    }

    return {
      articulos,
      cargado,
      conteo,
      subtotal: redondear2(subtotal),
      anticipoHoy: redondear2(anticipoHoy),
      saldoPosterior: redondear2(saldoPosterior),
      agregar,
      cambiarCantidad,
      quitar,
      vaciar,
      avisoTope,
      sincronizar,
    };
  }, [articulos, cargado, agregar, cambiarCantidad, quitar, vaciar, avisoTope, sincronizar]);

  return (
    <CarritoContext.Provider value={valor}>{children}</CarritoContext.Provider>
  );
}

/** Hook para consumir el carrito. Debe usarse dentro de <CarritoProvider>. */
export function useCarrito(): CarritoValor {
  const ctx = useContext(CarritoContext);
  if (!ctx)
    throw new Error("useCarrito debe usarse dentro de <CarritoProvider>");
  return ctx;
}
