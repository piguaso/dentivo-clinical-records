'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'renderer', 'renderer.js'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'renderer', 'styles.css'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');

test('patient tabs preserve the always-visible vital warning and map all record sections', () => {
  const alertIndex = html.indexOf('id="vitalRiskBanner"');
  const tabsIndex = html.indexOf('role="tablist" aria-label="Secciones del expediente del paciente"');
  assert.ok(alertIndex >= 0 && alertIndex < tabsIndex);
  for (const [label, panel] of [
    ['General', 'patientPanelGeneral'], ['Historia médica', 'patientPanelHistory'],
    ['Odontograma', 'patientPanelOdontogram'], ['Sesiones y pagos', 'patientPanelSessions'],
    ['Fotos / Rx', 'patientPanelPhotos'],
  ]) {
    assert.ok(html.includes(`>${label}</button>`));
    assert.ok(html.includes(`id="${panel}"`));
  }
  for (const section of ['Datos personales', 'Antecedentes médicos y factores de riesgo',
    'Examen clínico estomatológico', 'Tratamiento', 'Odontograma clínico',
    'Motivo de consulta', 'Fotos y radiografías', 'Historial de sesiones',
    'Consentimiento informado y aceptación de responsabilidad del paciente']) {
    assert.ok(renderer.includes(`'${section}':`), `missing tab mapping for ${section}`);
  }
  assert.match(renderer, /function switchPatientTab\(tab\)[\s\S]*?panel\.hidden = !selected/);
});

test('trash and auto-lock APIs are wired through preload and main handlers', () => {
  for (const channel of ['patients:trash:list', 'patients:trash:restore', 'patients:trash:purge']) {
    assert.ok(preload.includes(`invoke('${channel}'`), `missing preload channel ${channel}`);
    assert.ok(main.includes(`'${channel}'`), `missing main handler ${channel}`);
  }
  assert.ok(preload.includes("invoke('patients:delete', id, username)"));
  assert.match(main, /store\.purgeExpiredTrash\(\)/);
  assert.match(main, /removePurgedPhotoFiles\(result\.orphanPhotos\)/);
  assert.match(renderer, /api\.login\(selectedLoginUsername, password\)/);
  assert.doesNotMatch(renderer, /localStorage\.setItem\(['"](?:patient|clinical|password)/i);
});

test('daily dashboard API is exposed through main and preload', () => {
  assert.match(preload, /getDashboardSummary:\s*\(\)\s*=>\s*invoke\('app:getDashboardSummary'\)/);
  assert.match(main, /ipcMain\.handle\('app:getDashboardSummary',\s*wrap\(\(\)\s*=>\s*store\.getDashboardSummary\(\)\)\)/);
});

test('clinic settings view and safe backup are connected to the native API', () => {
  for (const id of ['view-settings', 'navSettingsBtn', 'clinicSettingsName', 'clinicSettingsDoctor',
    'clinicSettingsCedula', 'clinicSettingsPhone', 'clinicSettingsAddress', 'clinicSettingsLogoPreview',
    'autoLockMinutes', 'backupDataBtn']) {
    assert.ok(html.includes(`id="${id}"`), `missing settings UI ${id}`);
  }
  assert.match(preload, /backupClinicData:\s*\(\)\s*=>\s*invoke\('app:backupClinicData'\)/);
  assert.match(main, /ipcMain\.handle\(\s*'app:backupClinicData'/);
  assert.match(main, /showOpenDialog\(mainWindow,[\s\S]*?properties: \['openDirectory', 'createDirectory'\]/);
  assert.match(main, /historias-clinicas\.json/);
  assert.match(main, /store\.photosDir/);
  assert.match(main, /store\.brandingDir/);
  assert.match(main, /fs\.renameSync\(stagingPath, finalPath\)/);
  assert.match(renderer, /api\.saveClinicInfo\(\{[\s\S]*?clinicPhone:[\s\S]*?clinicAddress:/);
  assert.match(renderer, /function uploadClinicLogo\(\)[\s\S]*?api\.uploadLogo\(\)[\s\S]*?refreshClinicLogoPreview\(\)/);
  assert.match(renderer, /function refreshClinicLogoPreview\(\)[\s\S]*?api\.getLogoDataUrl\(\)[\s\S]*?topbarBrandMark/);
  assert.match(renderer, /async function saveAutoLockSetting\(\)[\s\S]*?configureAutoLock\(\)/);
  assert.match(renderer, /api\.backupClinicData\(\)/);
  assert.match(styles, /settings-active #sidebarToggleBtn/);
  const appRoot = html.indexOf('id="screen-app"');
  const settingsView = html.indexOf('id="view-settings"');
  const settingsViewEnd = html.indexOf('</main>', settingsView);
  const firstModalAfterApp = html.indexOf('id="postOpModal"');
  let divDepth = 0;
  let appDivDepth = -1;
  let appEnd = -1;
  for (const token of html.matchAll(/<div\b[^>]*>|<\/div>/g)) {
    if (token[0].startsWith('</')) {
      if (divDepth === appDivDepth) appEnd = token.index;
      divDepth -= 1;
    } else {
      divDepth += 1;
      if (/\bid="screen-app"/.test(token[0])) appDivDepth = divDepth;
    }
  }
  assert.ok(appRoot >= 0 && appRoot < settingsView && settingsView < settingsViewEnd && settingsViewEnd < firstModalAfterApp,
    'settings view must be inside screen-app and outside the agenda sidebar');
  assert.ok(appEnd > settingsViewEnd, 'screen-app must close after the settings view');
  assert.equal((html.match(/id="view-settings"/g) || []).length, 1, 'settings view ID must be unique');
});

test('Home is the post-login default and refreshes with actionable navigation', () => {
  const homeTab = html.indexOf('id="navHomeBtn"');
  const patientsTab = html.indexOf('id="navPatientsBtn"');
  const agendaTab = html.indexOf('id="navAgendaBtn"');
  assert.ok(homeTab >= 0 && homeTab < patientsTab && patientsTab < agendaTab);
  assert.match(renderer, /switchView\('home'\);[\s\S]*?configureAutoLock\(\)/);
  assert.match(renderer, /view-settings'\)\.classList\.toggle\('active', activeView === 'settings'\)/);
  assert.match(renderer, /if \(activeView === 'home'\)[\s\S]*?refreshDashboard\(\)/);
  assert.match(renderer, /function openDashboardAppointment\(id\)[\s\S]*?switchView\('agenda'\);[\s\S]*?selectCita\(validId\)/);
  assert.match(renderer, /function openDashboardAppointment\(id\)[\s\S]*?agendaDate'\)\.value = todayISO\(\)/);
  assert.match(renderer, /const patientAction = patientId === null \? '' : `[\s\S]*?openDashboardPatient\(\$\{patientId\}\)/);
  assert.match(renderer, /async function openDashboardPatient\(id\)[\s\S]*?switchView\('patients'\);[\s\S]*?selectPatient\(validId\)/);
  assert.match(renderer, /function scheduleRecallAppointment\(id\)[\s\S]*?clearCitaForm\(\)/);
  assert.match(styles, /home-active #sidebarToggleBtn/);
});

test('record markup has unique IDs and complete ARIA tab references', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate id in renderer document');
  const tabs = [...html.matchAll(/<button\b[^>]*role="tab"[^>]*>/g)].map((match) => match[0]);
  assert.equal(tabs.length, 5);
  for (const tab of tabs) {
    const controls = tab.match(/aria-controls="([^"]+)"/);
    assert.ok(controls && ids.includes(controls[1]), `tab has no existing panel: ${tab}`);
  }
});

test('history review, dentition modes, session templates, and orientative calculator are exposed', () => {
  for (const id of ['historyReviewBanner', 'historyReviewInline', 'odontogramaModo', 'doseCalculatorModal', 'doseWeightKg', 'doseAgeYears']) {
    assert.ok(html.includes(`id="${id}"`), `missing UI element ${id}`);
  }
  assert.match(renderer, /api\.confirmHistoryUnchanged\(currentPatientId, currentUserLabel\)/);
  assert.match(renderer, /function appendSessionTemplate\(index\)/);
  assert.match(renderer, /function calculateDose\(\)/);
  assert.match(html, /Calculadora orientativa de anestésico/);
  assert.match(html, /no es una prescripción/);
  for (const mode of ['permanente', 'temporal', 'mixta']) assert.ok(html.includes(`value="${mode}"`));
});

test('photo attachments support staging, drag and drop, safe external opening, and sticky save controls', () => {
  for (const owner of ['patient', 'cita']) {
    assert.ok(html.includes(`data-photo-gallery="${owner}"`));
  }
  for (const id of ['patientSaveControls', 'photoLightbox', 'photoLightboxImage',
    'photoLightboxZoom', 'photoLightboxBrightness', 'photoLightboxContrast']) {
    assert.ok(html.includes(`id="${id}"`), `missing photo/save UI ${id}`);
  }
  assert.doesNotMatch(html, /patient-bottom-bar/);
  assert.match(html, /class="bottom-bar agenda-bottom-bar"/);
  assert.match(renderer, /api\.addPhotoPaths\('patient', currentPatientId/);
  assert.match(renderer, /api\.addPhotoPaths\('cita', currentCitaId/);
  assert.match(renderer, /dataTransfer\.files/);
  assert.match(renderer, /openPhotoExternal\(photoId/);
  assert.match(renderer, /event\.key === 'Escape'[\s\S]*?closePhotoLightbox\(\)/);
  assert.match(preload, /addPhotoPaths:\s*\(ownerType, ownerId, filePaths\)\s*=>\s*invoke\('photos:addPaths'/);
  assert.match(preload, /openPhotoExternal:\s*\(photoId\)\s*=>\s*invoke\('photos:openExternal'/);
  for (const extension of ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'tif', 'tiff', 'pdf', 'dcm']) {
    assert.ok(main.includes(`'${extension}'`), `missing supported attachment extension ${extension}`);
  }
  assert.match(main, /ipcMain\.handle\('photos:addPaths'/);
  assert.match(main, /ipcMain\.handle\(\s*'photos:openExternal'/);
  assert.match(styles, /\.record-head\{[\s\S]*?position:sticky;top:0;z-index:15/);
  assert.match(styles, /\.patient-save-controls\.is-clean\{display:none;\}/);
  assert.match(styles, /\.photo-lightbox\{[\s\S]*?z-index:1100/);
  assert.match(styles, /\.screen-lock-overlay\{[\s\S]*?z-index:1200/);
});
