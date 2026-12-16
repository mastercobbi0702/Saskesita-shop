"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Al volver a la pestaña se relee el panel (contador, título «(3) Panel · Saskesita»
 * y las tareas de «Hoy»). Sin sondeo: en Hobby cada sondeo sería una invocación.
 */
export function RefrescarAlVolver() {
  const router = useRouter();
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", alVolver);
    return () => document.removeEventListener("visibilitychange", alVolver);
  }, [router]);
  return null;
}
