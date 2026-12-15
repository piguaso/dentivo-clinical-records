'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// El renderer nunca tiene acceso a Node ni a ipcRenderer directamente
// (contextIsolation + sandbox activados en main.js). Solo puede llamar
// a estas funciones explícitas, y cada una viaja por ipcMain.handle,
// que ya envuelve los errores como { ok, data } / { ok:false, error }.
const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('api', {
  isConfigured: () => invoke('app:isConfigured'),
  listUsers: () => invoke('app:listUsers'),
  setup: (info) => invoke('app:setup', info),
  addUser: (info) => invoke('app:addUser', info),
  deleteUser: (requestingUsername, requestingPassword, targetUserId, targetLabel) =>
    invoke('app:deleteUser', requestingUsername, requestingPassword, targetUserId, targetLabel),
  login: (username, password) => invoke('app:login', username, password),
  getSecretQuestion: (username) => invoke('app:getSecretQuestion', username),
  resetPassword: (username, secretAnswer, newPassword) => invoke('app:resetPassword', username, secretAnswer, newPassword),
  getSettings: () => invoke('app:getSettings'),
  getDashboardSummary: () => invoke('app:getDashboardSummary'),
  saveClinicInfo: (info) => invoke('app:saveClinicInfo', info),
  backupClinicData: () => invoke('app:backupClinicData'),
  uploadLogo: () => invoke('app:uploadLogo'),
  getLogoDataUrl: () => invoke('app:getLogoDataUrl'),

  listPatients: (query) => invoke('patients:list', query),
  getPatient: (id) => invoke('patients:get', id),
  upsertPatient: (payload) => invoke('patients:upsert', payload),
  confirmHistoryUnchanged: (patientId, reviewerLabel) =>
    invoke('patients:confirmHistoryUnchanged', patientId, reviewerLabel),
  deletePatient: (id, username) => invoke('patients:delete', id, username),
  listTrashPatients: () => invoke('patients:trash:list'),
  restorePatient: (id) => invoke('patients:trash:restore', id),
  purgePatient: (id) => invoke('patients:trash:purge', id),

  addSession: (patientId, payload) => invoke('sessions:add', patientId, payload),
  updateSession: (id, payload) => invoke('sessions:update', id, payload),
  deleteSession: (id) => invoke('sessions:delete', id),

  addPhotos: (ownerType, ownerId) => invoke('photos:add', ownerType, ownerId),
  addPhotoPaths: (ownerType, ownerId, filePaths) => invoke('photos:addPaths', ownerType, ownerId, filePaths),
  listPhotos: (ownerType, ownerId) => invoke('photos:list', ownerType, ownerId),
  getPhotoDataUrl: (photoId) => invoke('photos:getDataUrl', photoId),
  openPhotoExternal: (photoId) => invoke('photos:openExternal', photoId),
  deletePhoto: (photoId) => invoke('photos:delete', photoId),

  addCita: (payload) => invoke('citas:add', payload),
  updateCita: (id, payload) => invoke('citas:update', id, payload),
  getCita: (id) => invoke('citas:get', id),
  listCitas: (filters) => invoke('citas:list', filters),
  deleteCita: (id) => invoke('citas:delete', id),

  exportPatientRecordPDF: (patientId, allowWithoutConsent = false) => invoke('export:patientRecordPDF', patientId, allowWithoutConsent),
  exportPatientInvoicePDF: (patientId) => invoke('export:patientInvoicePDF', patientId),
  exportPostOpPDF: (request) => invoke('export:postOpPDF', request),
  exportJustificationPDF: (request) => invoke('export:justificationPDF', request),
  exportAllCSV: () => invoke('export:allCSV'),
});
