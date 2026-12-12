<p align="center"><img src="public/img/logo.svg" alt="Finanzia" width="260"></p>

# Finanzia

Sistema web para análisis y predicciones financieras de pequeñas empresas.

**Stack:** Node.js + Express · PostgreSQL en Neon · Chart.js · despliegue en Render · IA (Google Gemini).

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
- Narrativa y recomendaciones con IA (opcional: con `GEMINI_API_KEY`; ver `GUIA_GEMINI.md`).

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

## Estructura

```
server.js            API Express y rutas
src/db.js            Conexión a Neon, esquema y administrador inicial
src/auth.js          Sesiones JWT y control de roles
src/questions.js     Definición del cuestionario
src/parser.js        Lectura de Excel/CSV/PDF/TXT/imágenes y detección de cifras
src/analysis.js      Razones, proyección, puntaje, alertas, simulador y comparación con el sector
src/ai-providers.js  Proveedor de IA (Gemini)
src/ai.js            IA (opcional): narrativa, chat y lectura de imágenes, con registro de uso y límites
src/services.js     Contexto del usuario, sector y seguimiento entre análisis
src/routes/          Cuenta, herramientas (simulador, chat, plan) y administración
public/              Interfaz (acceso, usuario, informe imprimible, administrador)
```
