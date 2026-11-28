<!--
Plantilla de Pull Request de Saskesita.
Rellena cada sección. Borra los comentarios HTML antes de abrir el PR si quieres.
La app vive en saskesita/, así que los comandos se corren desde ahí.
-->

## Qué cambia

<!-- Describe en 2-3 frases qué hace este PR y por qué. Enlaza el issue/ticket si aplica. -->

## Cómo se probó

Marca lo que ejecutaste localmente (desde `saskesita/`):

- [ ] `npm run lint` — sin errores
- [ ] `npx tsc --noEmit` — sin errores de tipos
- [ ] `npm run build` — compila
- [ ] `npm run perf:presupuesto` — trinquete de rendimiento en verde (no se mergea en rojo: Vercel despliega sin esperar a Actions)
- [ ] `npm run test` — pruebas unitarias y de contrato en verde
- [ ] `npm run test:db` — pruebas de integración y RLS en verde (si toqué BD/queries)
- [ ] `npm run test:e2e` — pruebas E2E en verde (si afecta flujos de usuario)

## Checklist

- [ ] No subo secretos ni credenciales (revisado el diff; nada de claves, tokens ni `.env`).
- [ ] Si toco el esquema de la BD, incluyo la migración correspondiente (SQL idempotente con `search_path`).
- [ ] Actualicé la documentación afectada (README, AGENTS.md, comentarios, etc.).
- [ ] El cambio no rompe funcionalidad ni los tests existentes.
- [ ] El diff es pequeño y enfocado; no metí refactors innecesarios.

## Notas para quien revisa

<!-- Riesgos, decisiones de diseño, pasos manuales de despliegue, capturas, etc. -->
