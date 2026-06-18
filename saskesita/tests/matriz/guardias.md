## Guardias de acceso (seguridad) — `guardias.publico.spec.ts`

Sin sesión, las rutas protegidas deben redirigir a `/login`.

| Área        | Elemento                                                                                                                           | Caso               | Resultado esperado  |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------- |
| Panel admin | `/panel` y subrutas (productos, productos/nuevo, pedidos, inventario, validacion-pagos, envios, clientes, reportes, configuracion) | Acceder sin sesión | Redirige a `/login` |
| Mi cuenta   | `/cuenta`, `/cuenta/preventas`, `/cuenta/puntos`, `/cuenta/datos`                                                                  | Acceder sin sesión | Redirige a `/login` |

**Resultado:** 14/14 ✅
