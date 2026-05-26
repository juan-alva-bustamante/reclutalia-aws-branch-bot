---
inclusion: always
---

# Restricciones de comandos

## Prohibido ejecutar

NO ejecutes ningún comando `npm` ni `npx` bajo ninguna circunstancia. El usuario los ejecuta manualmente.

Esto incluye pero no se limita a:

- `npm run dev` — Inicia el script con el browser, requiere interacción manual (MFA)
- `npm run start` — Igual que dev pero con build previo
- `npm run build` — El usuario lo ejecuta manualmente
- `npm install` — El usuario gestiona sus dependencias
- `npm run lint` — El usuario lo ejecuta cuando lo necesita
- `npx playwright install` — Instalación de browsers, solo manual
- `npx tsc --noEmit` — Validación de TypeScript
- Cualquier otro comando `npm` o `npx`

## Razón

El usuario prefiere ejecutar todos los comandos de terminal manualmente. Si necesitas que se ejecute algo, **indícale al usuario qué comando ejecutar** en lugar de ejecutarlo tú.

Además, este proyecto interactúa con AWS Console via browser automation y requiere:
- Credenciales reales en `.env`
- Ingreso manual de MFA en el browser
- Sesión activa de AWS

## Lo que sí puedes hacer

- Leer y editar archivos
- Analizar código y sugerir cambios
- **Indicarle al usuario** qué comandos ejecutar (ej: "Ejecuta `npx tsc --noEmit` para validar")
