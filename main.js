'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const DataStore = require('./src/dataStore');
const { buildOdontogramSVG } = require('./src/odontogramPrint');

let mainWindow;
let store;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1040,
    minHeight: 640,
    backgroundColor: '#F3F5F3',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  const userDataDir = app.getPath('userData');
  store = new DataStore(path.join(userDataDir, 'historias-clinicas.json'));

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---------------------------------------------------------------- helpers
function wrap(fn) {
  // convierte cualquier excepción en una respuesta { ok:false, error } en
  // vez de tumbar el proceso — así el renderer siempre recibe una
  // respuesta que puede mostrar como mensaje de error al usuario.
  return async (event, ...args) => {
    try {
      const data = await fn(...args);
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  };
}

// --------------------------------------------------------------- sesión/auth
ipcMain.handle('app:isConfigured', wrap(() => store.isConfigured()));
ipcMain.handle('app:listUsers', wrap(() => store.listUsers()));

ipcMain.handle(
  'app:setup',
  wrap((info) => store.setupFirstUser(info))
);

ipcMain.handle(
  'app:addUser',
  wrap((info) => store.addUser(info))
);

ipcMain.handle(
  'app:deleteUser',
  wrap(async (requestingUsername, requestingPassword, targetUserId, targetLabel) => {
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      buttons: ['Cancelar', 'Eliminar usuario'],
      defaultId: 0,
      cancelId: 0,
      title: 'Eliminar usuario',
      message: `¿Eliminar el acceso de "${targetLabel}"?`,
      detail: 'Esta persona ya no podrá iniciar sesión. Esta acción no se puede deshacer.',
    });
    if (response !== 1) return { deleted: false };
    return store.deleteUser(requestingUsername, requestingPassword, targetUserId);
  })
);

ipcMain.handle(
  'app:login',
  wrap((username, password) => {
    const ok = store.verifyLogin(username, password);
    if (!ok) throw new Error('Usuario o contraseña incorrectos.');
    return store.getSettings();
  })
);

ipcMain.handle('app:getSecretQuestion', wrap((username) => store.getSecretQuestion(username)));
ipcMain.handle(
  'app:resetPassword',
  wrap((username, secretAnswer, newPassword) => store.resetPasswordWithSecretAnswer(username, secretAnswer, newPassword))
);

ipcMain.handle('app:getSettings', wrap(() => store.getSettings()));
ipcMain.handle('app:saveClinicInfo', wrap((info) => store.saveClinicInfo(info)));

ipcMain.handle(
  'app:uploadLogo',
  wrap(async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Selecciona el logotipo de la clínica',
      filters: [{ name: 'Imágenes', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'] }],
      properties: ['openFile'],
    });
    if (canceled || !filePaths.length) return null;

    if (!fs.existsSync(store.brandingDir)) fs.mkdirSync(store.brandingDir, { recursive: true });
    const ext = path.extname(filePaths[0]);
    const storedName = 'logo_' + Date.now() + ext;
    fs.copyFileSync(filePaths[0], path.join(store.brandingDir, storedName));
    return store.saveLogo(storedName);
  })
);

ipcMain.handle(
  'app:getLogoDataUrl',
  wrap(() => {
    const settings = store.getSettings();
    if (!settings || !settings.logoFile) return null;
    return fileToDataUrl(path.join(store.brandingDir, settings.logoFile));
  })
);

function fileToDataUrl(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' }[ext] || 'application/octet-stream';
  const b64 = fs.readFileSync(filePath).toString('base64');
  return `data:${mime};base64,${b64}`;
}

// ------------------------------------------------------------------ pacientes
ipcMain.handle('patients:list', wrap((query) => store.listPatients(query)));
ipcMain.handle('patients:get', wrap((id) => store.getPatient(id)));
ipcMain.handle('patients:upsert', wrap((payload) => store.upsertPatient(payload)));
ipcMain.handle(
  'patients:delete',
  wrap(async (id) => {
    const patient = store.getPatient(id);
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      buttons: ['Cancelar', 'Eliminar'],
      defaultId: 0,
      cancelId: 0,
      title: 'Eliminar paciente',
      message: `¿Eliminar el expediente de "${patient ? patient.nombre : 'este paciente'}"?`,
      detail: 'Esta acción no se puede deshacer. Se eliminarán también todas sus sesiones.',
    });
    if (response !== 1) return { deleted: false };
    const result = store.deletePatient(id);
    result.orphanPhotos.forEach((ph) => safeUnlink(path.join(store.photosDir, ph.storedName)));
    return { deleted: result.existed };
  })
);

// ------------------------------------------------------------------- sesiones
ipcMain.handle('sessions:add', wrap((patientId, payload) => store.addSession(patientId, payload)));
ipcMain.handle('sessions:update', wrap((id, payload) => store.updateSession(id, payload)));
ipcMain.handle('sessions:delete', wrap((id) => store.deleteSession(id)));

// --------------------------------------------------------------------- fotos
function safeUnlink(p) {
  try { fs.unlinkSync(p); } catch (e) { /* si ya no existe, no pasa nada */ }
}

ipcMain.handle(
  'photos:add',
  wrap(async (ownerType, ownerId) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Selecciona fotos o radiografías',
      filters: [{ name: 'Imágenes', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      properties: ['openFile', 'multiSelections'],
    });
    if (canceled || !filePaths.length) return [];

    if (!fs.existsSync(store.photosDir)) fs.mkdirSync(store.photosDir, { recursive: true });
    const added = [];
    for (const filePath of filePaths) {
      const ext = path.extname(filePath);
      const storedName = `${ownerType}_${ownerId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${ext}`;
      fs.copyFileSync(filePath, path.join(store.photosDir, storedName));
      added.push(
        store.addPhotoRecord({ ownerType, ownerId, storedName, originalName: path.basename(filePath) })
      );
    }
    return added;
  })
);

ipcMain.handle('photos:list', wrap((ownerType, ownerId) => store.listPhotos(ownerType, ownerId)));

ipcMain.handle(
  'photos:getDataUrl',
  wrap((photoId) => {
    const record = store.getPhoto(photoId);
    if (!record) throw new Error('Foto no encontrada.');
    return fileToDataUrl(path.join(store.photosDir, record.storedName));
  })
);

ipcMain.handle(
  'photos:delete',
  wrap((photoId) => {
    const record = store.deletePhotoRecord(photoId);
    if (record) safeUnlink(path.join(store.photosDir, record.storedName));
    return { deleted: !!record };
  })
);

// --------------------------------------------------------------------- citas
ipcMain.handle('citas:add', wrap((payload) => store.addCita(payload)));
ipcMain.handle('citas:update', wrap((id, payload) => store.updateCita(id, payload)));
ipcMain.handle('citas:get', wrap((id) => store.getCita(id)));
ipcMain.handle('citas:list', wrap((filters) => store.listCitas(filters)));
ipcMain.handle(
  'citas:delete',
  wrap(async (id) => {
    const cita = store.getCita(id);
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      buttons: ['Cancelar', 'Eliminar'],
      defaultId: 0,
      cancelId: 0,
      title: 'Eliminar cita',
      message: `¿Eliminar la cita "${cita ? cita.titulo : ''}"?`,
      detail: 'Esta acción no se puede deshacer.',
    });
    if (response !== 1) return { deleted: false };
    const result = store.deleteCita(id);
    result.orphanPhotos.forEach((ph) => safeUnlink(path.join(store.photosDir, ph.storedName)));
    return { deleted: result.existed };
  })
);

// ------------------------------------------------------------------- reportes
ipcMain.handle(
  'export:patientRecordPDF',
  wrap(async (patientId) => {
    const patient = store.getPatient(patientId);
    if (!patient) throw new Error('Paciente no encontrado.');

    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Guardar historia clínica como PDF',
      defaultPath: `Historia_Clinica_${patient.folio}_${patient.nombre.replace(/\s+/g, '_')}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) return { saved: false };

    const settings = store.getSettings() || {};
    const html = buildClinicalRecordHTML(patient, settings);
    await savePrintedHTMLAsPDF(html, filePath);
    shell.showItemInFolder(filePath);
    return { saved: true, filePath };
  })
);

ipcMain.handle(
  'export:patientInvoicePDF',
  wrap(async (patientId) => {
    const patient = store.getPatient(patientId);
    if (!patient) throw new Error('Paciente no encontrado.');

    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Guardar recibo / factura como PDF',
      defaultPath: `Recibo_${patient.folio}_${patient.nombre.replace(/\s+/g, '_')}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) return { saved: false };

    const settings = store.getSettings() || {};
    const html = buildInvoiceHTML(patient, settings);
    await savePrintedHTMLAsPDF(html, filePath);
    shell.showItemInFolder(filePath);
    return { saved: true, filePath };
  })
);

async function savePrintedHTMLAsPDF(html, filePath) {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  const pdfBuffer = await win.webContents.printToPDF({ printBackground: true, pageSize: 'Letter' });
  fs.writeFileSync(filePath, pdfBuffer);
  win.close();
}

ipcMain.handle(
  'export:allCSV',
  wrap(async () => {
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Exportar todos los pacientes (CSV)',
      defaultPath: 'pacientes.csv',
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (canceled || !filePath) return { saved: false };

    const rows = store.allPatientsForExport();
    const headers = [
      'Folio', 'Nombre', 'Fecha de nacimiento', 'Telefono', 'Domicilio', 'Nacionalidad',
      'Tratamiento', 'Costo total', 'Anticipo', 'Pagado', 'Restante',
    ];
    const csvLines = [headers.join(',')];
    for (const p of rows) {
      csvLines.push(
        [
          p.folio, esc(p.nombre), esc(p.fechaNacimiento), esc(p.telefono), esc(p.domicilio),
          esc(p.nacionalidad), esc(p.tratamiento), p.finance.costoTotal, p.finance.anticipo,
          p.finance.pagado, p.finance.restante,
        ].join(',')
      );
    }
    fs.writeFileSync(filePath, csvLines.join('\n'), 'utf-8');
    shell.showItemInFolder(filePath);
    return { saved: true, filePath };

    function esc(v) {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
  })
);

/**
 * Historia clínica completa — pensada como antecedente físico: todos los
 * datos personales, historial, tratamiento, el diagrama de dientes y el
 * detalle clínico (no financiero) de cada sesión.
 */
function buildLetterheadHTML(settings) {
  let logoImg = '';
  if (settings.logoFile) {
    const dataUrl = fileToDataUrl(path.join(store.brandingDir, settings.logoFile));
    if (dataUrl) logoImg = `<img src="${dataUrl}" style="height:52px;max-width:160px;object-fit:contain;margin-bottom:8px;">`;
  }
  return `
    ${logoImg}
    <h1>${escHtml(settings.clinicName || 'Clínica dental')}</h1>
    <div class="sub">${escHtml(settings.doctorName || '')} ${settings.cedula ? '· Céd. ' + escHtml(settings.cedula) : ''}</div>`;
}

function buildClinicalRecordHTML(patient, settings) {
  const treatedTeeth = new Set(patient.dientesTratadosManual || []);
  patient.sessions.forEach((s) => (s.dientesAtendidos || []).forEach((t) => treatedTeeth.add(t)));
  const odontogramSVG = buildOdontogramSVG(patient.dientesPlan || [], Array.from(treatedTeeth));

  const sessionsHTML = patient.sessions
    .map(
      (s) => `
      <tr>
        <td>${s.numero}</td>
        <td>${s.fecha}</td>
        <td>${escHtml(s.tratamientoSesion)}</td>
        <td>${(s.dientesAtendidos || []).join(', ') || '—'}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body{font-family: -apple-system, Arial, sans-serif; color:#17211F; padding:36px;}
    h1{font-size:20px;margin:0 0 2px;}
    .sub{color:#5C6B67;font-size:12px;margin-bottom:20px;}
    table{width:100%;border-collapse:collapse;margin-top:10px;}
    th,td{border:1px solid #DEE4E1;padding:6px 8px;font-size:12px;text-align:left;}
    th{background:#EDF1EF;}
    .grid{display:grid;grid-template-columns:1fr 1fr;gap:6px 24px;font-size:12.5px;margin:14px 0;}
    .label{color:#5C6B67;font-size:10.5px;text-transform:uppercase;}
    .section-title{font-size:13px;font-weight:bold;margin:18px 0 6px;border-bottom:1px solid #DEE4E1;padding-bottom:4px;}
    .doc-tag{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#B0713C;font-weight:bold;}
  </style></head><body>
    <div class="doc-tag">Antecedente físico — historia clínica</div>
    ${buildLetterheadHTML(settings)}

    <div class="section-title">Datos del paciente — Folio ${patient.folio}</div>
    <div class="grid">
      <div><span class="label">Nombre</span><br>${escHtml(patient.nombre)}</div>
      <div><span class="label">Fecha de nacimiento</span><br>${escHtml(patient.fechaNacimiento) || '—'}</div>
      <div><span class="label">Teléfono</span><br>${escHtml(patient.telefono) || '—'}</div>
      <div><span class="label">Nacionalidad</span><br>${escHtml(patient.nacionalidad) || '—'}</div>
      <div style="grid-column:1/-1"><span class="label">Domicilio</span><br>${escHtml(patient.domicilio) || '—'}</div>
      <div style="grid-column:1/-1"><span class="label">Padecimientos / alergias</span><br>${escHtml(patient.padecimientos) || '—'}</div>
    </div>

    <div class="section-title">Tratamiento</div>
    <div class="grid">
      <div><span class="label">Tratamiento a realizar</span><br>${escHtml(patient.tratamiento) || '—'}</div>
      <div><span class="label">Duración estimada</span><br>${escHtml(patient.duracionEstimada) || '—'}</div>
      <div style="grid-column:1/-1"><span class="label">Motivo de consulta</span><br>${escHtml(patient.motivo) || '—'}</div>
    </div>

    <div class="section-title">Diagrama dental</div>
    ${odontogramSVG}

    <div class="section-title">Historial de sesiones</div>
    <table>
      <thead><tr><th>#</th><th>Fecha</th><th>Tratamiento realizado</th><th>Dientes atendidos</th></tr></thead>
      <tbody>${sessionsHTML || '<tr><td colspan="4">Sin sesiones registradas.</td></tr>'}</tbody>
    </table>
  </body></html>`;
}

/**
 * Recibo / factura — solo el desglose financiero, pensado para entregar
 * al paciente como comprobante de pago.
 */
function buildInvoiceHTML(patient, settings) {
  const finance = patient.finance;
  const fmt = (n) => '$' + Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 });

  const conceptRows = [];
  if (finance.anticipo > 0) {
    conceptRows.push({ concepto: 'Anticipo', fecha: fmtDatePrint(patient.createdAt), monto: finance.anticipo });
  }
  patient.sessions.forEach((s) => {
    if (s.abono > 0) conceptRows.push({ concepto: `Abono — sesión ${s.numero}`, fecha: s.fecha, monto: s.abono });
  });

  const rowsHTML = conceptRows
    .map((r) => `<tr><td>${escHtml(r.concepto)}</td><td>${escHtml(r.fecha)}</td><td style="text-align:right">${fmt(r.monto)}</td></tr>`)
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body{font-family: -apple-system, Arial, sans-serif; color:#17211F; padding:36px;}
    h1{font-size:20px;margin:0 0 2px;}
    .sub{color:#5C6B67;font-size:12px;margin-bottom:20px;}
    table{width:100%;border-collapse:collapse;margin-top:10px;}
    th,td{border:1px solid #DEE4E1;padding:7px 9px;font-size:12.5px;text-align:left;}
    th{background:#EDF1EF;}
    .totals{width:320px;margin-left:auto;margin-top:18px;font-size:13px;}
    .totals div{display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid #EDF1EF;}
    .totals .grand{font-weight:bold;border-bottom:none;border-top:2px solid #17211F;margin-top:4px;padding-top:10px;}
    .doc-tag{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#B0713C;font-weight:bold;}
    .patient-line{font-size:12.5px;color:#5C6B67;margin-top:10px;}
  </style></head><body>
    <div class="doc-tag">Recibo / comprobante de pago</div>
    ${buildLetterheadHTML(settings)}
    <div class="patient-line">
      <strong>${escHtml(patient.nombre)}</strong> · Folio ${patient.folio} · ${escHtml(patient.tratamiento) || 'Tratamiento no especificado'}
    </div>

    <table>
      <thead><tr><th>Concepto</th><th>Fecha</th><th style="text-align:right">Monto</th></tr></thead>
      <tbody>${rowsHTML || '<tr><td colspan="3">Sin pagos registrados.</td></tr>'}</tbody>
    </table>

    <div class="totals">
      <div><span>Costo total</span><span>${fmt(finance.costoTotal)}</span></div>
      <div><span>Total pagado</span><span>${fmt(finance.pagado)}</span></div>
      <div class="grand"><span>Saldo restante</span><span>${fmt(finance.restante)}</span></div>
    </div>
  </body></html>`;
}

function fmtDatePrint(iso) {
  if (!iso) return '';
  try { return new Date(iso).toISOString().slice(0, 10); } catch (e) { return ''; }
}

function escHtml(v) {
  return String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
