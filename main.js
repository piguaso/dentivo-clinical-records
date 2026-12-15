'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const DataStore = require('./src/dataStore');
const clinicalRecordPrint = require('./src/clinicalRecordPrint');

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

  try {
    const result = store.purgeExpiredTrash();
    removePurgedPhotoFiles(result.orphanPhotos);
  } catch (error) {
    console.error('No se pudo completar la purga automática de la papelera:', error);
  }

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
ipcMain.handle('app:getDashboardSummary', wrap(() => store.getDashboardSummary()));
ipcMain.handle(
  'app:backupClinicData',
  wrap(async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Selecciona la carpeta donde guardar el respaldo',
      buttonLabel: 'Guardar respaldo aquí',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (canceled || !filePaths.length) return { canceled: true };

    const sourceRoot = fs.realpathSync(path.dirname(store.filePath));
    const destinationRoot = fs.realpathSync(filePaths[0]);
    const destinationRelativeToSource = path.relative(sourceRoot, destinationRoot);
    if (!destinationRelativeToSource || (destinationRelativeToSource !== '..'
      && !destinationRelativeToSource.startsWith(`..${path.sep}`)
      && !path.isAbsolute(destinationRelativeToSource))) {
      throw new Error('Elige una carpeta fuera de la carpeta de datos de la aplicación.');
    }

    const dataFile = store.filePath;
    if (!fs.existsSync(dataFile)) throw new Error('No se encontró historias-clinicas.json para respaldar.');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    let backupName = `dentivo-backup-${stamp}`;
    let suffix = 1;
    while (fs.existsSync(path.join(destinationRoot, backupName))
      || fs.existsSync(path.join(destinationRoot, `.${backupName}.partial`))) {
      backupName = `dentivo-backup-${stamp}-${suffix++}`;
    }
    const finalPath = path.join(destinationRoot, backupName);
    const stagingPath = path.join(destinationRoot, `.${backupName}.partial`);
    fs.mkdirSync(stagingPath);
    try {
      fs.copyFileSync(dataFile, path.join(stagingPath, 'historias-clinicas.json'), fs.constants.COPYFILE_EXCL);
      for (const [source, folder] of [[store.photosDir, 'photos'], [store.brandingDir, 'branding']]) {
        if (fs.existsSync(source)) fs.cpSync(source, path.join(stagingPath, folder), { recursive: true, errorOnExist: true });
      }
      fs.renameSync(stagingPath, finalPath);
    } catch (error) {
      try { fs.rmSync(stagingPath, { recursive: true, force: true }); }
      catch (cleanupError) { console.error('No se pudo limpiar el respaldo incompleto:', cleanupError); }
      throw new Error(`No se pudo completar el respaldo: ${error.message}`);
    }
    return { canceled: false, backupPath: finalPath };
  })
);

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
  const mime = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
    bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', svg: 'image/svg+xml',
  }[ext] || 'application/octet-stream';
  const b64 = fs.readFileSync(filePath).toString('base64');
  return `data:${mime};base64,${b64}`;
}

// ------------------------------------------------------------------ pacientes
ipcMain.handle('patients:list', wrap((query) => store.listPatients(query)));
ipcMain.handle('patients:get', wrap((id) => store.getPatient(id)));
ipcMain.handle('patients:upsert', wrap((payload) => store.upsertPatient(payload)));
ipcMain.handle(
  'patients:confirmHistoryUnchanged',
  wrap((patientId, reviewerLabel) => store.confirmHistoryUnchanged(patientId, reviewerLabel))
);
ipcMain.handle('patients:trash:list', wrap(() => store.listTrashPatients()));
ipcMain.handle('patients:trash:restore', wrap((id) => store.restorePatient(id)));
ipcMain.handle(
  'patients:trash:purge',
  wrap(async (id) => {
    const patient = store.listTrashPatients().find((entry) => entry.id === id);
    if (!patient) return { deleted: false };
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      buttons: ['Cancelar', 'Eliminar definitivamente'],
      defaultId: 0,
      cancelId: 0,
      title: 'Eliminar expediente definitivamente',
      message: `¿Eliminar definitivamente el expediente de "${patient.nombre}"?`,
      detail: 'Esta acción no se puede deshacer. También se eliminarán sus sesiones y fotos.',
    });
    if (response !== 1) return { deleted: false };
    const result = store.purgePatient(id);
    removePurgedPhotoFiles(result.orphanPhotos);
    return { deleted: result.purged > 0 };
  })
);
ipcMain.handle(
  'patients:delete',
  wrap(async (id, username) => {
    const patient = store.getPatient(id);
    if (!patient) return { deleted: false };
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      buttons: ['Cancelar', 'Mover a papelera'],
      defaultId: 0,
      cancelId: 0,
      title: 'Mover paciente a la papelera',
      message: `¿Mover el expediente de "${patient.nombre}" a la papelera?`,
      detail: 'Podrás restaurarlo durante 30 días. No se eliminarán sus fotos ni sesiones.',
    });
    if (response !== 1) return { deleted: false };
    const result = store.deletePatient(id, username);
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

function removePurgedPhotoFiles(photos = []) {
  const errors = [];
  for (const photo of photos) {
    const filePath = path.resolve(store.photosDir, photo.storedName);
    if (path.dirname(filePath) !== path.resolve(store.photosDir)) {
      errors.push(new Error(`Ruta de foto inválida al purgar: ${photo.storedName}`));
      continue;
    }
    try {
      fs.unlinkSync(filePath);
    } catch (error) {
      if (error.code !== 'ENOENT') errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, `No se pudieron eliminar ${errors.length} archivo(s) de foto de la papelera.`);
}

const PHOTO_MIME_TYPES = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.bmp': 'image/bmp', '.tif': 'image/tiff', '.tiff': 'image/tiff',
  '.pdf': 'application/pdf', '.dcm': 'application/dicom',
};
const ALLOWED_PHOTO_EXTENSIONS = new Set(Object.keys(PHOTO_MIME_TYPES));

function validatePhotoOwner(ownerType, ownerId, allowUnsaved = false) {
  if (!['patient', 'cita'].includes(ownerType)) throw new Error('Tipo de propietario de adjunto inválido.');
  if (ownerId == null && allowUnsaved) return null;
  if (!Number.isSafeInteger(ownerId) || ownerId < 1) throw new Error('Propietario de adjunto inválido.');
  const owner = ownerType === 'patient' ? store.getPatient(ownerId) : store.getCita(ownerId);
  if (!owner) throw new Error('No se encontró el expediente o la cita para vincular el adjunto.');
  return ownerId;
}

function validatedPhotoSource(filePath) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) throw new Error('Ruta de adjunto inválida.');
  const realPath = fs.realpathSync(filePath);
  const stat = fs.statSync(realPath);
  const fileExt = path.extname(realPath).toLowerCase();
  if (!stat.isFile() || !ALLOWED_PHOTO_EXTENSIONS.has(fileExt)) {
    throw new Error(`Formato de adjunto no permitido: ${path.basename(filePath)}`);
  }
  return {
    sourcePath: realPath,
    originalName: path.basename(realPath),
    fileExt,
    mimeType: PHOTO_MIME_TYPES[fileExt],
  };
}

function storedPhotoPath(record) {
  if (!record || typeof record.storedName !== 'string' || path.basename(record.storedName) !== record.storedName) {
    throw new Error('Ruta de adjunto inválida.');
  }
  const photosRoot = path.resolve(store.photosDir);
  const candidate = path.resolve(photosRoot, record.storedName);
  if (path.dirname(candidate) !== photosRoot) throw new Error('Ruta de adjunto inválida.');
  if (!fs.existsSync(candidate)) throw new Error('No se encontró el archivo adjunto en la carpeta de fotos.');
  const realPath = fs.realpathSync(candidate);
  if (path.dirname(realPath) !== photosRoot) throw new Error('Ruta de adjunto fuera de la carpeta de fotos.');
  return realPath;
}

function addPhotoPaths(ownerType, ownerId, filePaths) {
  validatePhotoOwner(ownerType, ownerId, true);
  if (!Array.isArray(filePaths)) throw new Error('La selección de archivos debe ser una lista.');
  if (filePaths.length > 100) throw new Error('Puedes agregar hasta 100 archivos a la vez.');
  const seenPaths = new Set();
  const sources = filePaths.map((entry) => {
    const filePath = typeof entry === 'string' ? entry : entry && entry.path;
    const source = validatedPhotoSource(filePath);
    if (seenPaths.has(source.sourcePath)) throw new Error('La lista contiene el mismo archivo más de una vez.');
    seenPaths.add(source.sourcePath);
    return { ...source, caption: typeof entry === 'object' && entry ? String(entry.caption || '') : '' };
  });
  if (ownerId == null) {
    return {
      staged: true,
      files: sources.map((source) => ({
        path: source.sourcePath,
        originalName: source.originalName,
        fileExt: source.fileExt,
        mimeType: source.mimeType,
        caption: source.caption,
        previewDataUrl: source.mimeType.startsWith('image/') && !['.tif', '.tiff'].includes(source.fileExt)
          ? `data:${source.mimeType};base64,${fs.readFileSync(source.sourcePath).toString('base64')}` : '',
      })),
    };
  }
  if (!sources.length) return [];
  if (!fs.existsSync(store.photosDir)) fs.mkdirSync(store.photosDir, { recursive: true });
  const records = [];
  try {
    for (const source of sources) {
      const storedName = `${ownerType}_${ownerId}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}${source.fileExt}`;
      const storedPath = path.join(store.photosDir, storedName);
      fs.copyFileSync(source.sourcePath, storedPath, fs.constants.COPYFILE_EXCL);
      records.push({
        ownerType, ownerId, storedName,
        originalName: source.originalName,
        fileExt: source.fileExt,
        mimeType: source.mimeType,
        caption: source.caption,
      });
    }
    return store.addPhotoRecords(records);
  } catch (error) {
    for (const record of records) {
      const storedPath = path.resolve(store.photosDir, record.storedName);
      if (path.dirname(storedPath) === path.resolve(store.photosDir)) {
        try { fs.unlinkSync(storedPath); } catch (cleanupError) {
          if (cleanupError.code !== 'ENOENT') console.error('No se pudo limpiar un adjunto incompleto:', cleanupError);
        }
      }
    }
    throw error;
  }
}

ipcMain.handle(
  'photos:add',
  wrap(async (ownerType, ownerId) => {
    validatePhotoOwner(ownerType, ownerId, true);
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Selecciona imágenes, radiografías o documentos',
      filters: [{ name: 'Adjuntos clínicos', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'tif', 'tiff', 'pdf', 'dcm'] }],
      properties: ['openFile', 'multiSelections'],
    });
    if (canceled || !filePaths.length) return { canceled: true };
    return addPhotoPaths(ownerType, ownerId, filePaths);
  })
);

ipcMain.handle('photos:addPaths', wrap((ownerType, ownerId, filePaths) => addPhotoPaths(ownerType, ownerId, filePaths)));
ipcMain.handle('photos:list', wrap((ownerType, ownerId) => store.listPhotos(ownerType, ownerId)));

ipcMain.handle(
  'photos:getDataUrl',
  wrap((photoId) => {
    const record = store.getPhoto(photoId);
    if (!record) throw new Error('Foto no encontrada.');
    const extension = String(record.fileExt || path.extname(record.storedName)).toLowerCase();
    if (!['.jpg', '.jpeg', '.png', '.webp', '.bmp'].includes(extension)) {
      throw new Error('Este tipo de adjunto no tiene vista previa de imagen.');
    }
    const filePath = storedPhotoPath(record);
    return fileToDataUrl(filePath);
  })
);

ipcMain.handle(
  'photos:openExternal',
  wrap(async (photoId) => {
    if (!Number.isSafeInteger(photoId) || photoId < 1) throw new Error('Adjunto inválido.');
    const record = store.getPhoto(photoId);
    if (!record) throw new Error('Adjunto no encontrado.');
    const extension = String(record.fileExt || path.extname(record.storedName)).toLowerCase();
    if (!['.pdf', '.tif', '.tiff', '.dcm'].includes(extension)) throw new Error('Este adjunto no se puede abrir externamente.');
    const filePath = storedPhotoPath(record);
    if (!fs.existsSync(filePath)) {
      throw new Error('No se encontró el archivo adjunto en la carpeta de fotos.');
    }
    const openError = await shell.openPath(filePath);
    if (openError) throw new Error(`No se pudo abrir el adjunto: ${openError}`);
    return { opened: true };
  })
);

ipcMain.handle(
  'photos:delete',
  wrap((photoId) => {
    const record = store.getPhoto(photoId);
    if (record) {
      if (typeof record.storedName !== 'string' || path.basename(record.storedName) !== record.storedName) {
        throw new Error('Ruta de adjunto inválida.');
      }
      const candidate = path.resolve(store.photosDir, record.storedName);
      if (path.dirname(candidate) !== path.resolve(store.photosDir)) throw new Error('Ruta de adjunto inválida.');
      if (fs.existsSync(candidate)) storedPhotoPath(record);
    }
    const deleted = store.deletePhotoRecord(photoId);
    if (deleted) {
      try {
        fs.unlinkSync(path.join(store.photosDir, deleted.storedName));
      } catch (error) {
        if (error.code !== 'ENOENT') throw new Error(`El registro del adjunto se eliminó, pero el archivo no pudo borrarse: ${error.message}`);
      }
    }
    return { deleted: !!deleted };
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
  wrap(async (patientId, allowWithoutConsent = false) => {
    const patient = store.getPatient(patientId);
    if (!patient) throw new Error('Paciente no encontrado.');
    clinicalRecordPrint.validateConsentForExport(patient, allowWithoutConsent);

    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Guardar historia clínica como PDF',
      defaultPath: `Historia_Clinica_${patient.folio}_${patient.nombre.replace(/\s+/g, '_')}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) return { saved: false };

    const settings = store.getSettings() || {};
    const logoDataUrl = settings.logoFile ? fileToDataUrl(path.join(store.brandingDir, settings.logoFile)) : '';
    const emittedAt = new Date();
    const html = clinicalRecordPrint.buildClinicalRecordHTML(patient, settings, logoDataUrl, emittedAt);
    await savePrintedHTMLAsPDF(html, filePath, {
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate: clinicalRecordPrint.buildClinicalRecordFooter(patient, emittedAt),
      margins: { top: 0.67, bottom: 0.75, left: 0.59, right: 0.59 },
    });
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

ipcMain.handle(
  'export:postOpPDF',
  wrap(async (request) => {
    const input = validateDocumentRequest(request, 'postOp');
    const patient = store.getPatient(input.patientId);
    if (!patient) throw new Error('Paciente no encontrado.');

    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Guardar indicaciones postoperatorias como PDF',
      defaultPath: `Indicaciones_Postoperatorias_${safeFilePart(patient.folio)}_${safeFilePart(patient.nombre)}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) return { saved: false };
    if (!path.isAbsolute(filePath)) throw new Error('La ruta seleccionada para el PDF no es válida.');

    const settings = store.getSettings() || {};
    const html = buildPostOpHTML(patient, settings, input);
    await savePrintedHTMLAsPDF(html, filePath, onePageDocumentOptions());
    shell.showItemInFolder(filePath);
    return { saved: true, filePath };
  })
);

ipcMain.handle(
  'export:justificationPDF',
  wrap(async (request) => {
    const input = validateDocumentRequest(request, 'justification');
    const patient = store.getPatient(input.patientId);
    if (!patient) throw new Error('Paciente no encontrado.');

    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Guardar justificante de asistencia como PDF',
      defaultPath: `Justificante_Asistencia_${safeFilePart(patient.folio)}_${safeFilePart(patient.nombre)}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (canceled || !filePath) return { saved: false };
    if (!path.isAbsolute(filePath)) throw new Error('La ruta seleccionada para el PDF no es válida.');

    const settings = store.getSettings() || {};
    const html = buildJustificationHTML(patient, settings, input);
    await savePrintedHTMLAsPDF(html, filePath, onePageDocumentOptions());
    shell.showItemInFolder(filePath);
    return { saved: true, filePath };
  })
);

async function savePrintedHTMLAsPDF(html, filePath, options = {}) {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  try {
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    const pdfBuffer = await win.webContents.printToPDF({ printBackground: true, pageSize: 'Letter', ...options });
    fs.writeFileSync(filePath, pdfBuffer);
  } finally {
    if (!win.isDestroyed()) win.close();
  }
}

function onePageDocumentOptions() {
  return {
    preferCSSPageSize: true,
    scale: 0.9,
    margins: { top: 0.45, bottom: 0.55, left: 0.65, right: 0.65 },
  };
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
 * Recibo / factura — solo el desglose financiero, pensado para entregar
 * al paciente como comprobante de pago.
 */
function buildLetterheadHTML(settings, includeContact = false) {
  let logoImg = '';
  if (settings.logoFile) {
    const dataUrl = fileToDataUrl(path.join(store.brandingDir, settings.logoFile));
    if (dataUrl) {
      logoImg = includeContact
        ? `<img src="${escHtml(dataUrl)}" alt="Logotipo de la clínica">`
        : `<img src="${dataUrl}" style="height:52px;max-width:160px;object-fit:contain;margin-bottom:8px;">`;
    }
  }
  if (!includeContact) {
    return `
      ${logoImg}
      <h1>${escHtml(settings.clinicName || 'Clínica dental')}</h1>
      <div class="sub">${escHtml(settings.doctorName || '')} ${settings.cedula ? '· Céd. ' + escHtml(settings.cedula) : ''}</div>`;
  }
  const contact = [
    settings.clinicAddress || settings.address || settings.domicilioClinica,
    settings.clinicPhone || settings.phone || settings.phoneNumber || settings.telefonoClinica,
    settings.clinicEmail || settings.email || settings.correoClinica,
  ].filter((value) => typeof value === 'string' && value.trim())
    .map((value) => escHtml(value.trim()));
  return `
    <div class="letterhead">${logoImg}<div class="letterhead-copy">
      <h1>${escHtml(settings.clinicName || 'Clínica dental')}</h1>
      <div class="sub">${escHtml(settings.doctorName || 'Odontólogo responsable')}${settings.cedula ? ' · Céd. profesional ' + escHtml(settings.cedula) : ''}</div>
      ${contact.length ? `<div class="clinic-contact">${contact.join(' · ')}</div>` : ''}
    </div></div>`;
}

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

function validateDocumentRequest(request, type) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    throw new Error('Los datos del documento no son válidos.');
  }
  const patientId = typeof request.patientId === 'string' ? request.patientId.trim() : '';
  if (!patientId || patientId.length > 120) throw new Error('Selecciona un paciente válido.');

  const text = (key, label, { required = false, max = 500, maxLines = 100 } = {}) => {
    const raw = request[key];
    if (raw == null) {
      if (required) throw new Error(`${label} es obligatorio.`);
      return '';
    }
    if (typeof raw !== 'string') throw new Error(`${label} no es válido.`);
    const result = raw.trim().replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n');
    if (required && !result) throw new Error(`${label} es obligatorio.`);
    if (result.length > max) throw new Error(`${label} excede el límite de ${max} caracteres.`);
    if (result.split('\n').length > maxLines) throw new Error(`${label} tiene demasiadas líneas para un documento de una página.`);
    return result;
  };
  const date = text('date', 'La fecha', { required: type === 'justification', max: 10 }) || localISODate();
  if (!isValidISODate(date)) throw new Error('La fecha debe ser válida y tener el formato AAAA-MM-DD.');

  if (type === 'postOp') {
    const medications = normalizeMedications(request.medications, text);
    const instructions = text('text', 'Las indicaciones', { max: 1800, maxLines: 20 })
      || text('instructions', 'Las indicaciones', { max: 1800, maxLines: 20 });
    if (!instructions && !medications) throw new Error('Agrega las indicaciones o los medicamentos.');
    if (instructions.length + medications.length > 1800) {
      throw new Error('El contenido es demasiado extenso para una sola página.');
    }
    return {
      patientId,
      date,
      template: text('template', 'La plantilla', { max: 80 }),
      text: instructions,
      medications,
      // Retain the previous request contract for the currently integrating renderer.
      procedure: text('procedure', 'El procedimiento', { max: 160 }),
      instructions,
    };
  }

  const timeIn = text('timeIn', 'La hora de entrada', { max: 5 }) || text('arrivalTime', 'La hora de entrada', { max: 5 });
  const timeOut = text('timeOut', 'La hora de salida', { max: 5 }) || text('departureTime', 'La hora de salida', { max: 5 });
  if (timeIn && !isValidTime(timeIn)) throw new Error('La hora de entrada debe tener el formato HH:MM.');
  if (timeOut && !isValidTime(timeOut)) throw new Error('La hora de salida debe tener el formato HH:MM.');
  if (timeIn && timeOut && timeIn > timeOut) {
    throw new Error('La hora de salida no puede ser anterior a la hora de llegada.');
  }
  const textContent = text('text', 'El texto del justificante', { max: 600 }) || text('note', 'La nota', { max: 600 });
  const destination = text('destination', 'El destinatario', { max: 120 });
  const controlFolio = text('controlFolio', 'El folio de control', { max: 40 });
  return {
    patientId,
    date,
    timeIn,
    timeOut,
    text: textContent,
    destination,
    controlFolio,
    arrivalTime: timeIn,
    departureTime: timeOut,
    note: textContent,
  };
}

function normalizeMedications(value) {
  if (value == null || value === '') return '';
  if (typeof value === 'string') {
    const normalized = value.trim().replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n');
    if (normalized.length > 900) throw new Error('Los medicamentos exceden el límite de 900 caracteres.');
    if (normalized.split('\n').length > 12) throw new Error('La lista de medicamentos tiene demasiadas líneas.');
    return normalized;
  }
  if (!Array.isArray(value) || value.length > 10) throw new Error('La lista de medicamentos no es válida.');
  const lines = value.map((medication, index) => {
    if (typeof medication === 'string') {
      const line = medication.trim();
      if (line.length > 160) throw new Error(`El medicamento ${index + 1} excede el límite de 160 caracteres.`);
      return line;
    }
    if (!medication || typeof medication !== 'object' || Array.isArray(medication)) {
      throw new Error(`El medicamento ${index + 1} no es válido.`);
    }
    const name = typeof medication.name === 'string' ? medication.name.trim() : '';
    const dose = typeof medication.dose === 'string' ? medication.dose.trim() : '';
    const instructions = typeof medication.instructions === 'string' ? medication.instructions.trim() : '';
    if (name.length > 90 || dose.length > 60 || instructions.length > 100) {
      throw new Error(`Los datos del medicamento ${index + 1} exceden el límite permitido.`);
    }
    const parts = [name, dose, instructions].filter(Boolean);
    if (!parts.length) throw new Error(`El medicamento ${index + 1} está vacío.`);
    return parts.join(' — ');
  });
  const result = lines.filter(Boolean).join('\n');
  if (result.length > 900) throw new Error('Los medicamentos exceden el límite de 900 caracteres.');
  return result;
}

function isValidISODate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function isValidTime(value) {
  if (!/^\d{2}:\d{2}$/.test(value)) return false;
  const [hours, minutes] = value.split(':').map(Number);
  return hours < 24 && minutes < 60;
}

function safeFilePart(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'Paciente';
}

function documentDate(value) {
  return new Date(`${value}T00:00:00`).toLocaleDateString('es-MX', {
    day: '2-digit', month: 'long', year: 'numeric',
  });
}

function localISODate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function buildDocumentStyles() {
  return `<style>
    @page{size:Letter;margin:14mm 17mm}
    *{box-sizing:border-box}
    body{font-family:Arial,sans-serif;color:#17211F;font-size:10.5pt;line-height:1.38;margin:0}
    h1{font-size:20px;margin:0 0 2px}
    .sub{color:#5C6B67;font-size:10px;margin-bottom:8px}
    .letterhead{display:flex;align-items:center;gap:14px;border-bottom:1px solid #D7E0DC;padding-bottom:10px;margin-bottom:15px}
    .letterhead img{max-height:58px;max-width:130px;object-fit:contain}
    .letterhead-copy{min-width:0}
    .clinic-contact{font-size:9px;color:#5C6B67;line-height:1.35}
    .doc-tag{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#B0713C;font-weight:bold}
    .patient-card{display:grid;grid-template-columns:1.35fr .65fr;gap:4px 16px;background:#F3F6F4;border-left:3px solid #165B50;padding:9px 12px;margin:14px 0 18px;font-size:9.5pt}
    .patient-card span{color:#5C6B67}
    h2{color:#165B50;font-size:16pt;margin:0 0 6px}
    .date{color:#5C6B67;margin:0 0 14px}
    .instructions{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.45}
    .template-label{display:inline-block;background:#EDF4F2;color:#165B50;border-radius:3px;padding:3px 7px;font-size:8.5pt;margin:0 0 8px}
    .medications{margin:12px 0 0;padding:9px 11px;background:#F7F8F7;border:1px solid #E1E7E4}
    .medications strong{display:block;color:#165B50;margin-bottom:4px}
    .notice{font-size:8.5pt;color:#5C6B67;margin-top:12px}
    .signature{margin:34px auto 0;border-top:1px solid #66736F;padding-top:6px;text-align:center;width:64%;font-size:9pt}
    .signature strong{display:block}
    .footer{position:fixed;bottom:0;left:0;right:0;border-top:1px solid #DDE4E1;padding-top:5px;color:#5C6B67;font-size:8pt;text-align:center}
  </style>`;
}

function patientDetailsHTML(patient) {
  return `<div class="patient-card">
    <div><span>Paciente</span><br><strong>${escHtml(patient.nombre)}</strong></div>
    <div><span>Folio clínico</span><br><strong>${escHtml(patient.folio)}</strong></div>
    <div><span>Teléfono</span><br>${escHtml(patient.telefono || '—')}</div>
    <div><span>Tratamiento</span><br>${escHtml(patient.tratamiento || '—')}</div>
  </div>`;
}

function buildPostOpHTML(patient, settings, input) {
  const text = input.text || input.instructions || '';
  const medications = input.medications
    ? `<div class="medications"><strong>Medicamentos</strong><div class="instructions">${escHtml(input.medications)}</div></div>`
    : '';
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">${buildDocumentStyles()}</head><body>
    <div class="doc-tag">Cuidados posteriores a la atención odontológica</div>
    ${buildLetterheadHTML(settings, true)}
    ${patientDetailsHTML(patient)}
    <h2>Indicaciones postoperatorias</h2>
    <p class="date">Fecha: ${escHtml(documentDate(input.date))}</p>
    ${input.template ? `<div class="template-label">${escHtml(input.template)}</div>` : ''}
    ${input.procedure ? `<p><strong>Procedimiento:</strong> ${escHtml(input.procedure)}</p>` : ''}
    <div class="instructions">${escHtml(text)}</div>
    ${medications}
    <p class="notice">Siga estas indicaciones y las instrucciones específicas de su odontólogo. Si presenta una reacción inesperada o una urgencia, comuníquese con la clínica o busque atención médica.</p>
    <div class="signature"><strong>${escHtml(settings.doctorName || 'Odontólogo responsable')}</strong>
      Cédula profesional ${escHtml(settings.cedula || '—')}<br>Firma y sello</div>
    <div class="footer">${escHtml(settings.clinicName || 'Clínica dental')} · Documento para el paciente</div>
  </body></html>`;
}

function buildJustificationHTML(patient, settings, input) {
  const timeIn = input.timeIn || input.arrivalTime;
  const timeOut = input.timeOut || input.departureTime;
  const schedule = timeIn || timeOut
    ? `${timeIn ? `de las ${escHtml(timeIn)}` : ''}${timeIn && timeOut ? ' a ' : ''}${timeOut ? `a las ${escHtml(timeOut)}` : ''}`
    : '';
  const attendanceDate = escHtml(documentDate(input.date));
  const destination = input.destination ? `Para: ${escHtml(input.destination)}` : 'A quien corresponda';
  const controlFolio = input.controlFolio || patient.folio;
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">${buildDocumentStyles()}</head><body>
    <div class="doc-tag">Constancia de asistencia</div>
    ${buildLetterheadHTML(settings, true)}
    <p class="date" style="text-align:right">Fecha de emisión: ${escHtml(documentDate(localISODate()))}</p>
    <p class="date" style="margin-top:-10px">Control: ${escHtml(controlFolio)}</p>
    <h2>Justificante de asistencia</h2>
    <p>${destination}</p>
    ${patientDetailsHTML(patient)}
    <p>Por medio de la presente se hace constar que <strong>${escHtml(patient.nombre)}</strong> acudió a esta clínica dental el día <strong>${attendanceDate}</strong>${schedule ? `, ${schedule}` : ''}, para recibir atención odontológica.</p>
    ${input.text || input.note ? `<p class="instructions">${escHtml(input.text || input.note)}</p>` : ''}
    <p>Se extiende esta constancia a solicitud de la persona interesada para los fines que estime pertinentes.</p>
    <div class="signature"><strong>${escHtml(settings.doctorName || 'Odontólogo responsable')}</strong>
      Cédula profesional ${escHtml(settings.cedula || '—')}<br>Firma y sello</div>
    <div class="footer">${escHtml(settings.clinicName || 'Clínica dental')} · Constancia de asistencia</div>
  </body></html>`;
}

function fmtDatePrint(iso) {
  if (!iso) return '';
  try { return new Date(iso).toISOString().slice(0, 10); } catch (e) { return ''; }
}

function escHtml(v) {
  return String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
