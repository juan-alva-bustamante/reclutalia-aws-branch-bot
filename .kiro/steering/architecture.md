---
inclusion: always
---

# Arquitectura del Proyecto

## Descripción

Script de Node.js que automatiza la creación de ramas en repositorios de AWS CodeCommit usando browser automation (Playwright).

## Flujo principal

1. Lee repositorios desde `src/data/repos.txt`
2. Filtra repos ya procesados (`src/data/completed.txt`) y no encontrados (`src/data/not-found.txt`)
3. Inicia Chromium con Playwright
4. Login en AWS Console (soporta MFA manual)
5. Cross-account switch al rol `devops/Manager`
6. Para cada repo: navega a la página de branches, crea la rama configurada desde la rama origen
7. Registra resultados en los archivos de control
8. El browser queda abierto hasta Ctrl+C

## Estructura de archivos

```
src/
├── main.ts              # Entry point — orquesta el flujo completo
├── config.ts            # Configuración desde .env con validación
├── types.ts             # Interfaces (BranchResult)
├── logger.ts            # Logger con Winston
├── aws/
│   └── browser.ts       # Clase AWSBrowser — login, switch role, crear rama (Playwright)
└── data/
    ├── repos.txt        # Lista de repos a procesar (uno por línea)
    ├── completed.txt    # Repos donde se creó la rama exitosamente (auto-generado)
    └── not-found.txt    # Repos que no existen en CodeCommit (auto-generado)
```

## Stack técnico

- **Runtime:** Node.js con TypeScript (ES2022, Node16 modules)
- **Browser automation:** Playwright (Chromium)
- **Logger:** Winston
- **Config:** dotenv
- **Build:** tsc → dist/

## Patrones clave

- `AWSBrowser` es una clase stateful que mantiene la instancia del browser, context y page
- Los selectores usan múltiples estrategias (Cloudscape/AWSUI selectors → Playwright locators → evaluate JS) con fallbacks
- Los archivos de control (`completed.txt`, `not-found.txt`) permiten re-ejecución idempotente
- El script es fire-and-forget: se ejecuta una vez, procesa todo, y queda en espera

## Variables de entorno requeridas

- `AWS_LOGIN_URL` — URL de login de AWS
- `AWS_USERNAME` — Usuario
- `AWS_PASSWORD` — Contraseña
- `ROLE_MANAGER_URL` — URL de switch role (opcional, tiene default)
- `BRANCH_NAME` — Nombre de rama a crear (default: `feature/dsi-2026`)
- `BRANCH_FROM` — Rama origen (default: `dev`)
- `AWS_REGION` — Región (default: `us-east-1`)
