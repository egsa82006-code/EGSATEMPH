# TermoPuerto — Control Térmico de Embarcaciones y Silos

Aplicación web operativa e industrial para el control de temperatura y humedad en embarcaciones, silos y bodegas de almacenamiento (`Silo 1`, `Silo 2`, `Silo 3`, `Bodega 2 Soya`), con lectura automática de instrumentos mediante Gemini multimodal, generación de reportes PDF ejecutivos, exportación a Excel/CSV, persistencia en Firebase Firestore (`termopuerto`) y sincronización con Google Sheets y Google Calendar.

## Características Principales

- **Acceso por Perfiles y Autenticación en Servidor:**
  - **Primer ingreso configurable:** Al iniciar por primera vez, el operador y el administrador definen su contraseña personal (o se fijan mediante `OPERATOR_PASSCODE` y `ADMIN_PASSCODE` en el servidor), almacenadas con hash `scrypt` y sesiones HMAC-SHA256.
  - **Cambio y gestión de claves:** Ambos perfiles pueden actualizar su contraseña dentro de la app; el Administrador puede restablecer la clave de Operativo.
  - **Operativo:** Interfaz simplificada de 3 pasos (evidencia fotográfica del instrumento, verificación de temperatura/humedad/fecha-hora extraídas por IA y guardado rápido).
  - **Administrador:** Dashboard Ejecutivo en tiempo real, bandeja de **Asignación de Mediciones** (individual o por lote a barco y ubicación), edición/eliminación, **Reportes PDF / Impresión** y sincronización Google Workspace.
- **Extracción Automática (OCR Multimodal):** Lectura automática de termohigrómetros digitales LCD, diales analógicos y medidores de humedad de granos (como TwistGrain Pro) desde el backend usando `@google/genai`, con compresión automática de imágenes en cliente y reintentos ante alta demanda.
- **Reportes PDF e Impresión con Dashboard Integrado:**
  - Filtros por rango rápido (`Hoy`, `Últimos 7 días`, `Últimos 30 días`, `Mes actual`, `Todo`) o rango personalizado de fecha y hora, barco, ubicaciones y estado operativo.
  - Vista previa en papel con KPIs ejecutivos, gráfico de evolución térmica/humedad, comparativa por silo/bodega, tabla consolidada, detalle auditado, antetítulo opcional y firmas de conformidad.
  - Descarga directa en `.pdf` vectorial (`jspdf`) e impresión optimizada.
- **Base de Datos en la Nube Aislada (Firebase Firestore):**
  - Configurada en `firebase-applet-config.json` usando la base nombrada **`termopuerto`** para no mezclarse con otros proyectos.
  - Reglas de seguridad validadas en `firestore.rules` y esquema en `firebase-blueprint.json`.
- **Trazabilidad y Workspace:**
  - Exportación en `.xlsx` (Excel) y `.csv` con 10 columnas de auditoría.
  - Sincronización con **Google Sheets** y programación de rondas en **Google Calendar**.

## Requisitos Previos

- **Node.js** `>= 22.14.0`
- **Clave API de Gemini** (`GEMINI_API_KEY`) para el análisis de fotografías en el servidor.
- **Proyecto Firebase** configurado en `firebase-applet-config.json` con Firestore en la base `termopuerto` y autenticación Google habilitada.

## Instalación y Uso Local

1. Instalar dependencias:
   ```bash
   npm install
   ```

2. Configurar variables de entorno copiando `.env.example` a `.env`:
   ```bash
   cp .env.example .env
   ```
   Completa `GEMINI_API_KEY` con tu clave válida (y opcionalmente `ADMIN_PASSCODE`, `OPERATOR_PASSCODE` y `SESSION_SECRET`).

3. Iniciar el entorno de desarrollo (Express + Vite en el puerto `3000`):
   ```bash
   npm run dev
   ```

4. Compilar para producción e iniciar:
   ```bash
   npm run build
   NODE_ENV=production npm start
   ```

## Scripts Disponibles

| Comando | Descripción |
| --- | --- |
| `npm run dev` | Inicia el servidor Express + middleware de Vite con `tsx`. |
| `npm run build` | Genera el bundle de producción en `dist/`. |
| `npm start` | Ejecuta `server.ts` en Node.js (usa `PORT` de entorno o `3000`). |
| `npm run lint` | Verifica tipos TypeScript sin emitir archivos (`tsc --noEmit`). |
| `npm test` | Ejecuta la suite de pruebas unitarias, de API y reportes (`tests/app.test.ts`). |
| `npx eslint firestore.rules` | Valida las reglas de seguridad de Firestore. |

## Publicar en un Repositorio Dedicado de GitHub

Este proyecto ya cuenta con su propio repositorio Git independiente (`main`) y `.gitignore` configurado para excluir secretos (`.env*`, `data/`, `node_modules/`, `.aistudio/`). Para subirlo a un repositorio **exclusivo** en GitHub sin mezclarlo con otros proyectos:

1. En GitHub, crea un repositorio nuevo y vacío (por ejemplo, `termopuerto`, **sin** marcar README ni `.gitignore`).
2. Conecta este proyecto local a ese repositorio y sube la rama `main`:
   ```bash
   git remote add origin https://github.com/TU_USUARIO/termopuerto.git
   git push -u origin main
   ```

## Despliegue en Vercel (Frontend + API Serverless)

El proyecto incluye `vercel.json` y el adaptador serverless `api/index.ts` para ejecutar tanto el frontend Vite (`dist/`) como toda la API `/api/*` en Vercel:

1. En **Vercel**, importa tu repositorio exclusivo de GitHub (`Add New... -> Project -> Import`).
2. Antes o después del primer deploy, ve a **Settings → Environment Variables** y agrega:
   - `GEMINI_API_KEY`: Tu clave de Gemini para lectura automática de instrumentos.
   - `OPERATOR_PASSCODE`: Contraseña de acceso para el perfil **Operativo** (ej. tu clave elegida).
   - `ADMIN_PASSCODE`: Contraseña de acceso para el perfil **Administrador**.
   - `SESSION_SECRET`: Cadena aleatoria de al menos 16–32 caracteres para mantener sesiones válidas entre invocaciones serverless.
3. Haz **Redeploy** si agregaste variables después del primer build.
4. En **Firebase Console → Authentication → Settings → Authorized domains**, agrega tu dominio de Vercel (por ejemplo, `tu-proyecto.vercel.app`) para que **Conectar Firestore / Google** funcione sin error de dominio no autorizado.

## Estructura del Proyecto

```text
├── api/
│   └── index.ts                     # Función serverless de Vercel para rutas /api/*
├── vercel.json                      # Configuración de build, rewrites /api/* y SPA fallback
├── server.ts                        # Servidor Express, API REST, auth scrypt/HMAC, OCR Gemini y Vite
├── firestore.rules                  # Reglas de seguridad RBAC de Firestore (base termopuerto)
├── firebase-blueprint.json          # Esquema de colecciones Firestore
├── firebase-applet-config.json      # Configuración cliente Firebase (base termopuerto)
├── src/
│   ├── App.tsx                      # Navegación por roles, Firestore sync y tema claro/oscuro
│   ├── components/
│   │   ├── PinLoginScreen.tsx       # Acceso por perfil y primer ingreso
│   │   ├── ChangePasswordModal.tsx  # Cambio y administración de contraseñas
│   │   ├── OperatorCaptureView.tsx  # Captura en campo + OCR
│   │   ├── AdminDashboardView.tsx   # Dashboard ejecutivo y tabla de auditoría
│   │   ├── AdminAssignmentView.tsx  # Asignación por lote a barcos y silos
│   │   ├── ReportBuilderView.tsx    # Constructor de reportes PDF e impresión
│   │   └── GoogleWorkspacePanel.tsx # Integración Sheets y Calendar
│   ├── lib/
│   │   ├── appSession.ts            # Sesión Bearer en memoria
│   │   └── firebaseAuth.ts          # Auth Google + Firestore (termopuerto)
│   ├── services/
│   │   ├── firestoreRecords.ts      # Suscripción y CRUD en Firestore
│   │   └── googleWorkspace.ts       # Cliente Sheets y Calendar
│   ├── types/inventory.ts
│   └── utils/
│       ├── exportExcel.ts
│       └── reportPdf.ts             # Motor de filtrado, analítica y PDF vectorial
└── tests/
    └── app.test.ts                  # Pruebas de dominio, auth/RBAC, reportes PDF y Vercel handler
```

