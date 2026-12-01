"use client";

import type { ReactNode } from "react";
import type { ArticuloCarrito } from "@/lib/carrito/tipos";
import { entregaEstimada, hoyEnTienda, llegadaEstimada } from "@/lib/checkout/entrega";
import type { Resumen } from "@/lib/checkout/resumen";
import type { ConfigCheckout } from "@/lib/datos/config-publica";
import { GRACIA_DIAS, LIQUIDAR_DIAS } from "@/lib/legales/datos-legales";
import { casillaPena, importantePreventa, listaTarifas } from "@/lib/legales/textos-checkout";
import type { MetodoPago, Paqueteria } from "@/types/database";
import { AntesDeConfirmar } from "./antes-de-confirmar";
import { CasillasLegales, type ErroresCasillas } from "./casillas-legales";

/**
 * Copia legal del checkout con la tienda encendida (A.5): «Antes de confirmar»,
 * las casillas y «Quién te vende», antes del botón. El estado de las casillas
 * vive en el formulario (lo valida `enviar()`); aquí solo se pinta. Va en su
 * propio módulo para cargarlo de forma perezosa solo con la bandera: arrastra
 * la copia legal completa y el trinquete de rendimiento mide `/checkout`
 * sin ella (H1 del preflight).
 */
export default function BloqueLegal({
  config,
  articulos,
  resumen,
  metodo,
  paqueteria,
  aceptaTerminos,
  onTerminos,
  aceptaPena,
  onPena,
  aceptaPrivacidad,
  onPrivacidad,
  pidePena,
  errores,
  avisoPrivacidad,
  quienTeVende,
}: {
  config: ConfigCheckout;
  articulos: ArticuloCarrito[];
  resumen: Resumen;
  metodo: MetodoPago;
  paqueteria: Paqueteria;
  aceptaTerminos: boolean;
  onTerminos: (v: boolean) => void;
  aceptaPena: boolean;
  onPena: (v: boolean) => void;
  aceptaPrivacidad: boolean;
  onPrivacidad: (v: boolean) => void;
  pidePena: boolean;
  errores: ErroresCasillas;
  avisoPrivacidad: ReactNode;
  quienTeVende: ReactNode;
}) {
  const minimoPreventa = resumen.preventa.reduce((s, r) => s + r.minimo, 0);
  // 3g entrega los plazos con las claves de la RPC (snake_case) y pueden venir null.
  const pp = config.plazosPublicos;
  const plazos = {
    transferenciaHoras: pp?.transferencia_horas ?? 48,
    contraEntregaHoras: pp?.contra_entrega_horas ?? 72,
    liquidarDias: pp?.liquidar_dias ?? LIQUIDAR_DIAS,
    graciaLiquidarDias: pp?.gracia_liquidar_dias ?? GRACIA_DIAS,
  };
  const textoPena = casillaPena({
    regla: config.preventaNoLiquidada,
    penaTope: config.penaTope,
    anticipo: resumen.preventa.reduce((s, r) => s + r.elegido, 0),
    saldo: resumen.saldoPosterior,
    minimo: minimoPreventa,
    liquidarDias: plazos.liquidarDias,
    graciaDias: plazos.graciaLiquidarDias,
  });
  return (
    <>
      <AntesDeConfirmar
        resumen={resumen}
        metodo={metodo}
        paqueteria={paqueteria}
        entrega={entregaEstimada({
          articulos,
          metodo,
          paqueteria,
          tiempos: config.tiemposEntrega ?? { paqueteria: {}, acapulco: "" },
          hoy: hoyEnTienda(),
        })}
        llegada={llegadaEstimada(articulos)}
        tarifas13={listaTarifas(config.tarifas)}
        tarifas4={listaTarifas(config.tarifasDesde4)}
        importante={importantePreventa({
          regla: config.preventaNoLiquidada,
          penaTope: config.penaTope,
          minimo: minimoPreventa,
        })}
        plazos={plazos}
      />
      <CasillasLegales
        aceptaTerminos={aceptaTerminos}
        onTerminos={onTerminos}
        aceptaPena={aceptaPena}
        onPena={onPena}
        aceptaPrivacidad={aceptaPrivacidad}
        onPrivacidad={onPrivacidad}
        pidePena={pidePena}
        textoPena={textoPena}
        errores={errores}
        avisoPrivacidad={avisoPrivacidad}
      />
      {/* A.5: «Quién te vende» visible antes del botón. */}
      <div className="mt-4">{quienTeVende}</div>
    </>
  );
}
