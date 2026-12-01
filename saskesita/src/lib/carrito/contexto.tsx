"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { TOPE_CANTIDAD_PREVENTA } from "@/lib/constantes";
import type { ArticuloCarrito } from "./tipos";
import { anticipoMinimo } from "@/lib/checkout/resumen";

/**
 * Estado global del carrito (cliente). Persiste en localStorage para que
 * sobreviva a recargas y navegación. Soporta compra como invitado: no
 * requiere sesión para añadir productos.
 */

const CLAVE_STORAGE = "saskesita_carrito_v1";

function redondear2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function acotar(
  articulo: { esPreventa: boolean; stockMax: number },
  cantidad: number,
): number {
  const tope = articulo.esPreventa
    ? TOPE_CANTIDAD_PREVENTA
    : Math.max(1, articulo.stockMax);
  return Math.max(1, Math.min(cantidad, tope));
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
  agregar: (
    articulo: Omit<ArticuloCarrito, "cantidad">,
    cantidad?: number,
  ) => void;
  cambiarCantidad: (varianteId: string, cantidad: number) => void;
  quitar: (varianteId: string) => void;
  vaciar: () => void;
}

const CarritoContext = createContext<CarritoValor | null>(null);

export function CarritoProvider({ children }: { children: ReactNode }) {
  const [articulos, setArticulos] = useState<ArticuloCarrito[]>([]);
  const [cargado, setCargado] = useState(false);

  // Cargar de localStorage al montar.
  useEffect(() => {
    try {
      const crudo = localStorage.getItem(CLAVE_STORAGE);
      if (crudo) {
        const datos = JSON.parse(crudo);
        if (Array.isArray(datos)) setArticulos(datos as ArticuloCarrito[]);
      }
    } catch {
      /* JSON inválido o storage no disponible: arranca vacío */
    }
    setCargado(true);
  }, []);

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
      setArticulos((prev) => {
        const i = prev.findIndex((a) => a.varianteId === articulo.varianteId);
        if (i >= 0) {
          const copia = [...prev];
          copia[i] = {
            ...copia[i],
            ...articulo,
            cantidad: acotar(articulo, copia[i].cantidad + cantidad),
          };
          return copia;
        }
        return [...prev, { ...articulo, cantidad: acotar(articulo, cantidad) }];
      });
    },
    [],
  );

  const cambiarCantidad = useCallback<CarritoValor["cambiarCantidad"]>(
    (varianteId, cantidad) => {
      setArticulos((prev) =>
        prev.map((a) =>
          a.varianteId === varianteId
            ? { ...a, cantidad: acotar(a, cantidad) }
            : a,
        ),
      );
    },
    [],
  );

  const quitar = useCallback<CarritoValor["quitar"]>((varianteId) => {
    setArticulos((prev) => prev.filter((a) => a.varianteId !== varianteId));
  }, []);

  const vaciar = useCallback(() => setArticulos([]), []);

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
    };
  }, [articulos, cargado, agregar, cambiarCantidad, quitar, vaciar]);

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
