# Historias Clínicas — app de escritorio

Versión moderna (Electron) del proyecto original en Visual Basic. Corre como
programa instalable en Windows/Mac/Linux, igual que Word o Excel.

## Qué trae esta primera versión funcional

- **Login / primer uso**: la primera vez que se abre, pide configurar el
  nombre de la clínica, doctor(a), cédula y crear usuario/contraseña.
  Después de eso, siempre pide login normal.
- **Pacientes**: alta, edición, búsqueda por nombre/folio, eliminación
  (con confirmación).
- **Bloqueo de datos generales**: una vez guardado un paciente, sus datos
  quedan protegidos contra edición accidental — solo Costo Total y
  Anticipo se pueden tocar libremente. Hay un botón "Editar datos
  generales" para desbloquear todo cuando de verdad se necesite corregir
  algo.
- **Odontograma interactivo FDI**: diagrama horizontal de 32 dientes con
  cinco superficies y registro de diente completo. Cada registro conserva
  hallazgo, etapa, nota, usuario y fecha; la tabla permite editar o eliminar
  registros. Los datos legacy `dientesPlan` y `dientesTratadosManual` se
  mantienen y se exponen como dientes disponibles en sesiones.
- **Sesiones**: cada sesión se guarda o cancela de forma independiente al
  resto del expediente. Cada una muestra el costo total, lo pagado antes,
  el abono de esa sesión (único campo editable) y el restante después.
- **Cálculo financiero automático**: "Pagado" = anticipo + suma de abonos
  de sesiones guardadas. "Restante" = costo total − pagado. Siempre en
  vivo.
- **Exportar (dos PDF distintos)**: "Recibo / factura" (solo el desglose de
  pagos, para entregar al paciente) e "Historia clínica completa" (datos
  personales, historial, tratamiento, el diagrama dental y el detalle de
  cada sesión — pensado como antecedente físico de respaldo). Ambos PDF
  llevan el logo de la clínica si se subió uno. Además, exportación de
  todos los pacientes a CSV.
- **Modo oscuro**: botón en la pantalla de login y en la barra superior de
  la app. Se recuerda entre sesiones.
- **Multiusuario**: el login ya no pide escribir el usuario — se elige de
  un panel con todos los usuarios configurados (doctor, recepción, etc.),
  cada quien con su propia contraseña. El ícono de "usuarios" en la barra
  superior abre un panel para agregar o eliminar usuarios, con varias
  protecciones: nunca se puede eliminar al único usuario que queda, nadie
  puede eliminar su propia cuenta mientras tiene la sesión abierta (debe
  cerrar sesión y entrar como otro usuario), y cada eliminación exige
  volver a escribir tu propia contraseña además de un diálogo de
  confirmación nativo del sistema operativo.
- **"Olvidé mi contraseña"**: cada usuario configura una pregunta secreta
  al crear su cuenta. El login permite recuperarla respondiéndola —
  la respuesta no distingue mayúsculas ni espacios. La recuperación por
  correo queda pendiente para v2 (ver abajo), pero la infraestructura de
  usuarios ya está lista para conectarla.
- **Logo de la clínica**: se sube una vez en la configuración inicial (o
  se puede resubir después) y aparece en la barra superior de la app y en
  ambos PDF exportados.
- **Fotos y radiografías**: tanto el expediente del paciente como cada
  cita en la agenda tienen su propia galería — se pueden agregar varias
  imágenes a la vez y eliminarlas individualmente. Los archivos se
  guardan aparte del JSON principal (en una carpeta `photos/`), así el
  archivo de datos no se infla.
- **Agenda de citas**: vista independiente (pestaña "Agenda" junto a
  "Pacientes"). Navegación por día, filtro por estado (pendiente /
  confirmada / completada / cancelada) y por texto (paciente o título).
  Una cita puede ligarse a un paciente ya registrado (autocompletado por
  nombre/folio) o quedar con un nombre libre para alguien que aún no
  tiene expediente. Si se borra el paciente, sus citas se conservan
  (solo se desligan) para no perder el historial de la agenda.
- **Expediente clínico ampliado**: ficha de identificación, signos vitales,
  estados estructurados para antecedentes, enfermedades y factores de riesgo,
  examen estomatológico colapsable, consentimiento con nombre/representación,
  fecha/hora y firma opcional. Los expedientes existentes reciben defaults
  seguros sin reemplazar sus datos anteriores.
- **Odontograma FDI por superficies**: permite varios hallazgos por diente y
  superficie, con etapa, nota y trazabilidad de operador/fecha. El PDF
  incluye diagrama vectorial, tabla de seis columnas, antecedentes, alerta
  clínica, sesiones, consentimiento y firmas. La emisión requiere nombre del
  firmante al aceptar el consentimiento; si no está aceptado, una confirmación
  explícita permite exportar y el PDF indica que no fue aceptado.
- **Configuración de clínica**: clínica y odontólogo responsable se capturan
  en campos separados y pueden editarse después, junto con la cédula.
- **Guardado de datos**: todo se guarda en un solo archivo JSON local en
  la carpeta de datos de la app (fácil de respaldar). No requiere
  instalar ningún motor de base de datos aparte.

Los textos clínicos y de consentimiento se incorporan como herramientas de
documentación; no certifican cumplimiento normativo ni sustituyen la
valoración clínica, revisión legal o consentimiento específico requerido
para cada procedimiento.

## Cómo correrlo en modo desarrollo

Necesitas [Node.js](https://nodejs.org) instalado (18 o superior).

```bash
cd historias-clinicas-app
npm install
npm start
```

Se abrirá la ventana de la app. La primera vez te pedirá configurar la
clínica y crear tu usuario.

Las pruebas unitarias se ejecutan sin instalar dependencias adicionales:

```bash
npm test
```

## Cómo generar el instalador (.exe / .dmg / AppImage)

```bash
npm run dist
```

Esto usa `electron-builder` y deja el instalador en la carpeta `dist/`.
Para generar el instalador de Windows necesitas correrlo desde Windows
(o con Wine en Linux); lo mismo para el `.dmg` de Mac, que requiere macOS.

## Estructura del proyecto

```
historias-clinicas-app/
├── main.js              # proceso principal de Electron (ventana, IPC, exportación PDF/CSV)
├── preload.js            # puente seguro entre la ventana y el proceso principal
├── package.json
├── src/
│   ├── clinicalConfig.js  # campos clínicos, antecedentes, consentimientos y defaults
│   ├── clinicalRecordPrint.js # composición HTML/PDF del expediente
│   ├── dataStore.js       # datos locales y normalización retrocompatible
│   ├── odontogram.js      # geometría FDI compartida entre UI y PDF
│   └── odontogramPrint.js # adaptador de impresión del odontograma
├── renderer/
│   ├── index.html         # estructura de las pantallas (login/setup y app)
│   ├── styles.css         # diseño visual
│   └── renderer.js        # lógica de la interfaz, conectada a la API vía window.api
└── test/
    ├── clinical-record.test.js # compatibilidad legacy, riesgos y odontograma/PDF
    ├── dashboard-summary.test.js
    ├── data-store-trash.test.js
    ├── document-exports-ui.test.js
    └── renderer-structure.test.js
```

### Por qué JSON en vez de una base de datos "de verdad"

Se eligió un solo archivo JSON con escritura atómica (nunca queda a medias
si la app se cierra de golpe) en vez de SQLite/Access porque:

- Cero dependencias nativas que compilar al generar el instalador.
- Un consultorio maneja cientos o pocos miles de pacientes, no millones —
  de sobra para este formato.
- Es un solo archivo, fácil de respaldar copiándolo a una USB o a la nube.

Toda la lógica de datos vive exclusivamente en `src/dataStore.js`. Si más
adelante el consultorio crece mucho y se necesita algo más robusto
(multiusuario simultáneo en red, por ejemplo), esa clase se puede
reemplazar por una versión con SQLite sin tocar el resto del programa,
porque main.js y el renderer solo hablan con sus métodos, nunca con el
archivo directamente.

## Qué falta para una v2 (pendientes conocidos)

- Exportar a Excel real (.xlsx) en vez de CSV — se puede agregar con la
  librería SheetJS sin mucho esfuerzo.
- Ícono de la app y branding del instalador.
- Cifrado del archivo de datos en disco (hoy la contraseña se guarda
  con hash+salt, pero el resto de los datos del paciente están en
  texto plano dentro del JSON — suficiente para un solo equipo de
  confianza, pero es lo primero a reforzar si se maneja información
  más sensible o el equipo se comparte).
- Respaldo/restauración de datos con un botón (copiar el archivo JSON +
  las carpetas `photos/` y `branding/` a donde el usuario elija).
- Recuperación de contraseña por correo electrónico (ver nota abajo).
- Vista de calendario semanal/mensual para la agenda (hoy es por día).

### Nota sobre "enviar por correo" (recuperación de contraseña y envío de PDFs)

Es una buena idea para v2, pero vale la pena tener claro lo que implica
antes de construirlo:

- **Necesita un proveedor de correo real** — no se puede enviar correo
  "desde la nada". Las opciones son (a) SMTP de un correo normal como
  Gmail (requiere que el consultorio genere una "contraseña de aplicación",
  tiene límites de envíos diarios bajos) o (b) un servicio transaccional
  como Resend, SendGrid o Postmark (más confiable para esto, con plan
  gratuito para volúmenes bajos, pero requiere una cuenta y una API key).
- **La API key/credenciales del correo tendrían que vivir en la
  configuración de la app** — es información sensible que hay que
  proteger tan bien como la contraseña de acceso.
- **Deliverability**: correos con adjuntos PDF desde una cuenta nueva
  a veces caen en spam; conviene no prometerlo como 100% confiable desde
  el día uno.

Mi recomendación concreta: dejarlo para cuando el resto de la app esté
más probado en el día a día, y entonces integrar un servicio
transaccional (Resend es el más simple de configurar) en vez de SMTP
casero. Mientras tanto, ya se puede hacer manualmente — se genera el PDF
y se adjunta a mano en el correo o WhatsApp del consultorio.
