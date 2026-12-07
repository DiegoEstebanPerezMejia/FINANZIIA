<p align="center"><img src="public/img/logo.svg" alt="Finanzia" width="260"></p>

# Finanzia

Sistema web para análisis y predicciones financieras de pequeñas empresas.

**Stack:** Node.js + Express · PostgreSQL en Neon · Chart.js · despliegue en Render · IA opcional (Gemini gratuito, Groq, OpenRouter, cualquier API compatible con OpenAI, o Claude).

## Funcionalidades

**Cuentas y acceso**
- Inicio de sesión con roles usuario y administrador (cookie `httpOnly`, contraseñas con bcrypt, límite de intentos).
- Registro público en `/register.html` (siempre rol usuario; límite por conexión y campo trampa contra bots). Se puede cerrar con `ALLOW_REGISTRATION=false`.
- Si un usuario olvida su contraseña, el administrador la restablece desde su panel.
- «Mi cuenta»: nombre de la empresa.

**Análisis**
- Cuestionario financiero y carga de estados financieros (Excel, CSV, PDF, TXT, y fotos/PDF escaneados leídos con IA).
- Razones financieras, proyección de ventas y caja a 6 meses en 3 escenarios, puntaje de salud 0–100 y alertas con una acción sugerida cada una.
- Comparación con rangos de referencia del sector (orientativos, editables por el administrador).
- Narrativa y recomendaciones con IA (opcional: con `GEMINI_API_KEY` u otro proveedor; ver `GUIA_IA_GRATUITA.md`).

**Interactividad**
- **Simulador «¿qué pasaría si…?»**: precios, volumen, costos, gastos fijos y días de cobro; recalcula indicadores y caja al instante sin tocar tus datos.
- **Historial**: gráfica de evolución del puntaje y comparación lado a lado de dos análisis.
- **Asistente (chat)**: preguntas en lenguaje natural sobre tu último análisis.

**Funcionalidad**
- **Informe en PDF** (vista imprimible: «Guardar como PDF» en el cuadro de impresión).
- **Plan de acción**: crea tareas desde las alertas, con fecha y prioridad; el siguiente análisis muestra el seguimiento (cambio de puntaje y acciones completadas).

**Administración**
- Crear usuarios, restablecer contraseñas, activar/desactivar y eliminar.
- Panel de métricas: usuarios, análisis, documentos, actividad de 14 días, uso y tokens de IA, usuarios con más consumo.
- Control de abuso: límite diario de IA por usuario y bloqueo de IA por cuenta.
- Edición de los rangos de referencia por sector.

## Ejecución local

```bash
npm install
cp .env.example .env     # edita DATABASE_URL, JWT_SECRET y ADMIN_PASSWORD
npm start                # http://localhost:3000
```

Las tablas se crean automáticamente al arrancar y el administrador inicial se crea con `ADMIN_USER` / `ADMIN_PASSWORD`.

## Neon (base de datos)

1. Crea un proyecto en https://neon.tech.
2. Copia la *connection string* (incluye `sslmode=require`) y úsala como `DATABASE_URL`.

## Despliegue en Render

1. Sube esta carpeta a un repositorio de GitHub.
2. En Render: **New → Blueprint** y selecciona el repositorio (usa `render.yaml`), o **New → Web Service** con build `npm install` y start `npm start`.
3. Configura las variables de entorno: `DATABASE_URL`, `ADMIN_PASSWORD` (y opcionalmente `ANTHROPIC_API_KEY`). `JWT_SECRET` se genera solo con el blueprint.
4. Entra a la URL de Render con el usuario `admin` y cambia la contraseña inicial.

> En el plan gratuito de Render el servicio se suspende por inactividad y tarda unos segundos en despertar. Los archivos subidos **no** se guardan en disco: solo se almacenan las cifras extraídas y un extracto de texto en Neon.

## Estructura

```
server.js            API Express y rutas
src/db.js            Conexión a Neon, esquema y administrador inicial
src/auth.js          Sesiones JWT y control de roles
src/questions.js     Definición del cuestionario
src/parser.js        Lectura de Excel/CSV/PDF/TXT/imágenes y detección de cifras
src/analysis.js      Razones, proyección, puntaje, alertas, simulador y comparación con el sector
src/ai-providers.js  Proveedores de IA (Gemini, Groq, OpenRouter, compatible con OpenAI, Anthropic)
src/ai.js            IA (opcional): narrativa, chat y lectura de imágenes, con registro de uso y límites
src/services.js     Contexto del usuario, sector y seguimiento entre análisis
src/routes/          Cuenta, herramientas (simulador, chat, plan) y administración
public/              Interfaz (acceso, usuario, informe imprimible, administrador)
```

## Notas y límites

- Los PDF escaneados y las fotos se leen con IA (requiere un modelo con visión: Gemini o Claude; con Groq/OpenRouter solo si defines `AI_VISION=true` y un modelo con imágenes); el archivo se envía al proveedor de IA solo para extraer las cifras. Sin IA, usa Excel/CSV o PDF con texto.
- Los rangos de referencia por sector son reglas generales orientativas, no estadísticas oficiales: ajústalos con datos en los que confíes.
- La IA gratuita se configura con `GUIA_IA_GRATUITA.md`; la de pago de Anthropic, con `GUIA_ANTHROPIC_API.md`. Los niveles gratuitos tienen límites que cambian y pueden usar tus datos para mejorar sus productos: revisa los términos. `AI_DAILY_LIMIT` y el bloqueo por cuenta ayudan a controlar el gasto.
- Al actualizar una base existente, las tablas y columnas nuevas se crean solas al arrancar.
- La detección de cifras se basa en etiquetas en español/inglés (p. ej. "Ventas netas", "Utilidad neta", "Total activo"). Toma la primera columna numérica como periodo más reciente.
- Las proyecciones son orientativas y no sustituyen asesoría contable o financiera.
