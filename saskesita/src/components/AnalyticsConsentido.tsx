"use client";

import { lazy, Suspense, type ComponentType } from "react";
import { useConsentimientoAnalitico } from "@/lib/cookies/consentimiento";

/**
 * Medición de la tienda web: Vercel Analytics y Speed Insights (medición con
 * visitas reales, decisión S6-7: un mes y solo con consentimiento). Las dos
 * viajan en un solo fragmento que se pide con `import()` después de aceptar,
 * así que no suman nada al primer envío de ninguna ruta; el filtro de rutas
 * privadas va dentro del mismo fragmento. Se usa `lazy` y no `next/dynamic`
 * porque este pesa +1.2 KB br en cada ruta y el trinquete lo rechaza. Speed
 * Insights se retira con `git revert` (guía docs/runbooks/fase8-extras.md §1).
 */
const Medicion = lazy<ComponentType>(() =>
  Promise.all([
    import("@vercel/analytics/next"),
    import("@vercel/speed-insights/next"),
    import("@/lib/medicion/rutas-medidas"),
  ])
    .then(([{ Analytics }, { SpeedInsights }, { sinRutasPrivadas }]) => ({
      default: () => (
        <>
          <Analytics />
          <SpeedInsights beforeSend={sinRutasPrivadas} />
        </>
      ),
    }))
    // Si el fragmento no llega (pestaña vieja tras un despliegue o mala red),
    // no se mide y ya: vive en el layout raíz y un error tumbaría toda la página.
    .catch(() => ({ default: () => null })),
);

/**
 * Envoltorio de @vercel/analytics y Speed Insights que respeta el
 * consentimiento de cookies (PRIV-02, LFPDPPP).
 *
 * Los monta SOLO si el usuario aceptó cookies analíticas, reutilizando el hook
 * compartido `useConsentimientoAnalitico` (misma clave y eventos que el
 * banner). Si rechazó o aún no decidió, no renderiza nada.
 */
export default function AnalyticsConsentido() {
  const permitido = useConsentimientoAnalitico();

  if (!permitido) return null;

  return (
    <Suspense fallback={null}>
      <Medicion />
    </Suspense>
  );
}
