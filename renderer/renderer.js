'use strict';

/* =========================================================================
   ESTADO GLOBAL
   ========================================================================= */
let currentSettings = null;
let currentUserLabel = 'Usuario';
let loginSubmitting = false;
let currentPatientId = null; // null = paciente nuevo, aún no guardado
let stagedPatientPhotos = [];
let stagedCitaPhotos = [];
let photoLightboxReturnFocus = null;
let selectedTeeth = new Set(); // dientes del plan de tratamiento (editable)
let manualTreated = new Set(); // dientes marcados "tratado" a mano desde el diagrama
let sessions = []; // sesiones del paciente actual (server + borradores locales)
let isLocked = true;
let paintMode = 'plan'; // 'plan' | 'tratado' — qué pinta un clic en el odontograma
let clinicalPatient = window.clinicalConfig.createClinicalDefaults();
let odontogramFindings = [];
let selectedFindingTarget = null;
let selectedFindingId = null;
let signatureHasInk = false;
let signatureDirty = false;
let clinicalFormInitialized = false;
let isDirty = false;
let saveToastTimer = null;
let activityLockTimer = null;
let patientSectionsGrouped = false;
let dashboardSummaryCache = null;

/* =========================================================================
   MODO OSCURO — se aplica antes que nada para evitar parpadeo
   ========================================================================= */
const SUN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z"/></svg>';

function applyDarkMode(dark) {
  document.body.classList.toggle('dark', dark);
  const label = dark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
  const icon = dark ? SUN_ICON : MOON_ICON;
  ['themeToggleApp', 'themeToggleLogin'].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) { btn.innerHTML = icon; btn.title = label; btn.setAttribute('aria-label', label); }
  });
}
function toggleDarkMode() {
  const dark = !document.body.classList.contains('dark');
  applyDarkMode(dark);
  try { localStorage.setItem('darkMode', dark ? '1' : '0'); } catch (e) { /* sin acceso a localStorage: no pasa nada, solo no persiste */ }
}
(function initTheme() {
  let saved = '0';
  try { saved = localStorage.getItem('darkMode') || '0'; } catch (e) {}
  applyDarkMode(saved === '1');
})();

function applySidebarCollapsed(collapsed) {
  document.getElementById('screen-app').classList.toggle('sidebar-collapsed', collapsed);
  document.querySelectorAll('#view-patients .sidebar, #view-agenda .sidebar').forEach((sidebar) => {
    sidebar.inert = collapsed;
    sidebar.setAttribute('aria-hidden', String(collapsed));
  });
  const button = document.getElementById('sidebarToggleBtn');
  if (!button) return;
  button.setAttribute('aria-expanded', String(!collapsed));
  button.title = `${collapsed ? 'Mostrar' : 'Ocultar'} panel lateral (Ctrl+B)`;
}
function toggleSidebar() {
  const collapsed = !document.getElementById('screen-app').classList.contains('sidebar-collapsed');
  applySidebarCollapsed(collapsed);
  try { localStorage.setItem('sidebarCollapsed', collapsed ? '1' : '0'); } catch (e) { /* sin acceso a localStorage: el panel sigue funcionando sin persistencia */ }
}
(function initSidebar() {
  let collapsed = false;
  try { collapsed = localStorage.getItem('sidebarCollapsed') === '1'; } catch (e) {}
  applySidebarCollapsed(collapsed);
})();

function setPatientDirty(dirty) {
  isDirty = Boolean(dirty);
  const controls = document.getElementById('patientSaveControls');
  if (!controls) return;
  if (isDirty) document.getElementById('saveStatus').textContent = '';
  controls.classList.toggle('is-clean', !isDirty);
  controls.setAttribute('aria-hidden', String(!isDirty));
}
function markPatientDirty() {
  setPatientDirty(true);
}
function showSaveToast(message) {
  const toast = document.getElementById('patientSaveToast');
  toast.textContent = message;
  toast.classList.add('is-visible');
  window.clearTimeout(saveToastTimer);
  saveToastTimer = window.setTimeout(() => {
    toast.classList.remove('is-visible');
    toast.textContent = '';
  }, 2400);
}

function groupPatientRecordSections() {
  if (patientSectionsGrouped) return;
  const targets = {
    'Datos personales': 'patientPanelGeneral',
    'Antecedentes médicos y factores de riesgo': 'patientPanelHistory',
    'Examen clínico estomatológico': 'patientPanelHistory',
    'Tratamiento': 'patientPanelGeneral',
    'Odontograma clínico': 'patientPanelOdontogram',
    'Motivo de consulta': 'patientPanelGeneral',
    'Fotos y radiografías': 'patientPanelPhotos',
    'Historial de sesiones': 'patientPanelSessions',
    'Consentimiento informado y aceptación de responsabilidad del paciente': 'patientPanelHistory',
  };
  const main = document.querySelector('#view-patients > .main');
  main.querySelectorAll(':scope > .section').forEach((section) => {
    const heading = section.querySelector('.section-label h2');
    const target = heading && targets[heading.textContent.trim()];
    if (target) document.getElementById(target).appendChild(section);
  });
  const general = document.getElementById('patientPanelGeneral');
  const generalSections = Array.from(general.querySelectorAll(':scope > .section'));
  const personalSection = generalSections.find((section) => section.querySelector('.section-label h2')?.textContent.trim() === 'Datos personales');
  const vitalSection = document.getElementById('vitalSignsSection');
  if (personalSection && vitalSection) general.insertBefore(vitalSection, personalSection.nextSibling);
  patientSectionsGrouped = true;
}

function switchPatientTab(tab) {
  const tabs = {
    general: ['recordTabGeneral', 'patientPanelGeneral'],
    history: ['recordTabHistory', 'patientPanelHistory'],
    odontogram: ['recordTabOdontogram', 'patientPanelOdontogram'],
    sessions: ['recordTabSessions', 'patientPanelSessions'],
    photos: ['recordTabPhotos', 'patientPanelPhotos'],
  };
  for (const [key, [tabId, panelId]] of Object.entries(tabs)) {
    const selected = key === tab;
    const button = document.getElementById(tabId);
    const panel = document.getElementById(panelId);
    button.classList.toggle('active', selected);
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    panel.hidden = !selected;
    panel.classList.toggle('active', selected);
  }
}

async function refreshTrashButton() {
  const res = await api.listTrashPatients();
  if (!res.ok) return showFormBanner(res.error, true);
  document.getElementById('trashOpenBtn').textContent = `Papelera (${res.data.length})`;
}

async function openTrashModal() {
  const res = await api.listTrashPatients();
  if (!res.ok) return showFormBanner(res.error, true);
  const list = document.getElementById('trashPatientsList');
  if (!res.data.length) {
    list.innerHTML = '<div class="empty-sessions">La papelera está vacía.</div>';
  } else {
    list.innerHTML = res.data.map((patient) => `
      <div class="trash-patient-row">
        <div class="trash-patient-info">
          <strong>${escapeHtml(patient.nombre)} · Folio ${patient.folio}</strong>
          <span>Eliminado ${fmtDate(patient.deletedAt)} · ${patient.daysRemaining} días restantes</span>
        </div>
        <div class="trash-patient-actions">
          <button class="btn btn-ghost btn-sm" onclick="restoreTrashedPatient(${patient.id})">Restaurar</button>
          <button class="btn btn-danger btn-sm" onclick="purgeTrashedPatient(${patient.id})">Eliminar definitivamente</button>
        </div>
      </div>`).join('');
  }
  document.getElementById('trashModal').classList.remove('hidden');
}
function closeTrashModal() {
  document.getElementById('trashModal').classList.add('hidden');
}
async function restoreTrashedPatient(id) {
  const res = await api.restorePatient(id);
  if (!res.ok) return showFormBanner(res.error, true);
  if (!res.data.restored) return;
  await Promise.all([refreshPatientList(), refreshTrashButton()]);
  await openTrashModal();
}
async function purgeTrashedPatient(id) {
  const res = await api.purgePatient(id);
  if (!res.ok) {
    showFormBanner(res.error, true);
    await openTrashModal();
    return;
  }
  if (!res.data.deleted) return;
  await Promise.all([refreshPatientList(), refreshTrashButton()]);
  await openTrashModal();
}

function clinicalFieldMarkup(field, prefix, extraClass = '') {
  const id = `${prefix}-${field.key}`;
  const control = field.type === 'select'
    ? `<select id="${id}"><option value="">— Seleccionar —</option>${field.options.map((option) => `<option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`).join('')}</select>`
    : `<input id="${id}" type="${field.type || 'text'}" ${field.placeholder ? `placeholder="${escapeHtml(field.placeholder)}"` : ''}${field.min ? ` min="${escapeHtml(field.min)}"` : ''}${field.max ? ` max="${escapeHtml(field.max)}"` : ''}${field.step ? ` step="${escapeHtml(field.step)}"` : ''}>`;
  return `<div class="field-block ${extraClass}"><label for="${id}">${escapeHtml(field.label)}</label>${control}</div>`;
}

function initializeClinicalForm() {
  if (clinicalFormInitialized) return;
  const config = window.clinicalConfig;
  document.getElementById('clinicalProfileFields').innerHTML = config.profileFields.map((field) => clinicalFieldMarkup(field, 'profile')).join('');
  document.getElementById('vitalSignFields').innerHTML = config.vitalFields.map((field) => clinicalFieldMarkup(field, 'vital')).join('');
  document.getElementById('medicalDetailFields').innerHTML = '';
  document.getElementById('structuredHistoryFields').innerHTML = config.structuredHistoryFields.map((field) => {
    const source = config.detailDefaults[field.key];
    const stateOptions = ['si', 'no', 'sin_registrar', 'no_aplica'];
    const typeControl = field.types
      ? `<select id="medical-type-${field.key}"><option value="">Tipo —</option>${field.types.map((type) => `<option>${escapeHtml(type)}</option>`).join('')}</select>` : '';
    const valueControl = `<input id="medical-${field.key}" type="text" placeholder="${escapeHtml(field.detailPlaceholder || field.label)}">`;
    return `<div class="structured-history-item"><label for="medical-state-${field.key}">${escapeHtml(field.label)}</label>
      <div class="history-controls${field.types ? ' has-type' : ''}">
        <select id="medical-state-${field.key}" aria-label="Estado de ${escapeHtml(field.label)}">${stateOptions.map((state) => `<option value="${state}">${({ si: 'Sí', no: 'No', sin_registrar: 'Sin registrar', no_aplica: 'No aplica' })[state]}</option>`).join('')}</select>
        ${typeControl}${valueControl}
      </div></div>`;
  }).join('');
  document.getElementById('medicalRiskFields').innerHTML = config.riskGroups.map((group, groupIndex) => `
    <fieldset class="risk-group">
      <legend>${escapeHtml(group.title)}</legend>
      <div class="risk-group-grid">${group.fields.map((field) => `
        <div class="risk-item">
          <label for="risk-${field.key}">${escapeHtml(field.label)}${field.vital ? ' <strong>[RIESGO VITAL]</strong>' : ''}</label>
          <div class="risk-input-row">
            <select id="risk-${field.key}" onchange="refreshRiskAlerts()"><option value="false">No</option><option value="true">Sí</option></select>
            <input id="risk-detail-${field.key}" type="text" placeholder="${escapeHtml(field.detailPlaceholder)}" oninput="refreshRiskAlerts()">
          </div>
        </div>`).join('')}</div>
    </fieldset>`).join('');
  document.getElementById('clinicalExamFields').innerHTML = config.examGroups.map((group) => `
    <div class="exam-group"><h3>${escapeHtml(group.title)}</h3><div class="grid">${group.fields
      .map((field) => clinicalFieldMarkup(field, 'exam')).join('')}</div></div>`).join('');
  document.getElementById('consentTitle').textContent = config.consentTitle;
  document.getElementById('consentText').innerHTML = config.consentParagraphs
    .map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join('');
  document.getElementById('findingType').innerHTML = config.findingCatalog
    .map((finding) => `<option value="${escapeHtml(finding)}">${escapeHtml(finding)}</option>`).join('');
  const surfaceSelect = document.getElementById('findingSurface');
  surfaceSelect.innerHTML = ['Diente completo', 'Mesial', 'Distal', 'Facial', 'Vestibular', 'Lingual', 'Palatino', 'Incisal', 'Oclusal']
    .map((surface) => `<option value="${surface}">${surface}</option>`).join('');
  document.getElementById('findingStage').innerHTML = config.stageOptions
    .map((stage) => `<option value="${stage.value}">${stage.label}</option>`).join('');
  document.getElementById('odontogramStageLegend').innerHTML = config.stageOptions
    .map((stage) => `<span><i style="background:${stage.color}"></i>${stage.label}</span>`).join('');

  const canvas = document.getElementById('consentSignature');
  const context = canvas.getContext('2d');
  context.lineWidth = 2.2;
  context.lineCap = 'round';
  context.strokeStyle = '#17211F';
  canvas.addEventListener('pointerdown', (event) => {
    signatureDirty = true;
    markPatientDirty();
    canvas.setPointerCapture(event.pointerId);
    const point = canvasPoint(canvas, event);
    context.beginPath();
    context.moveTo(point.x, point.y);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!canvas.hasPointerCapture(event.pointerId)) return;
    const point = canvasPoint(canvas, event);
    context.lineTo(point.x, point.y);
    context.stroke();
    signatureHasInk = true;
  });
  canvas.addEventListener('pointerup', (event) => {
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  });
  document.getElementById('fFechaNacimiento').addEventListener('change', updatePatientAge);
  document.getElementById('structuredHistoryFields').addEventListener('input', evaluateVitalRisks);
  document.getElementById('structuredHistoryFields').addEventListener('change', evaluateVitalRisks);
  document.getElementById('surfaceOdontogram').addEventListener('click', onOdontogramSurfaceClick);
  document.getElementById('surfaceOdontogram').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (!event.target.classList.contains('tooth-surface') && !event.target.classList.contains('tooth-number')) return;
    event.preventDefault();
    event.target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  renderOdontogram();
  renderFindingsTable();
  document.getElementById('doseAnesthetic').innerHTML = window.clinicalConfig.anestheticOptions
    .map((option) => `<option value="${option.id}">${escapeHtml(option.label)}</option>`).join('');
  clinicalFormInitialized = true;
}

function canvasPoint(canvas, event) {
  const bounds = canvas.getBoundingClientRect();
  return { x: (event.clientX - bounds.left) * canvas.width / bounds.width, y: (event.clientY - bounds.top) * canvas.height / bounds.height };
}

function updatePatientAge() {
  const birthValue = val('fFechaNacimiento');
  if (!birthValue) { document.getElementById('fEdad').textContent = '—'; return; }
  const birth = new Date(`${birthValue}T00:00:00`);
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  if (today.getMonth() < birth.getMonth() || (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate())) age -= 1;
  document.getElementById('fEdad').textContent = age >= 0 ? `${age} años` : '—';
}

function loadClinicalFields(patient) {
  clinicalPatient = window.clinicalConfig.normalizePatient(patient);
  const config = window.clinicalConfig;
  for (const field of config.profileFields) setVal(`profile-${field.key}`, clinicalPatient.clinicalProfile[field.key]);
  for (const field of config.vitalFields) setVal(`vital-${field.key}`, clinicalPatient.vitalSigns[field.key]);
  for (const field of config.structuredHistoryFields) {
    const entry = clinicalPatient.antecedentesMedicos[field.key] || config.detailDefaults[field.key];
    document.getElementById(`medical-state-${field.key}`).value = entry.estado || 'sin_registrar';
    setVal(`medical-${field.key}`, field.key === 'condicionesDiagnosticadas' && entry.condiciones && entry.condiciones.length
      ? entry.condiciones.join(', ') : entry[field.detailKey] || '');
    const type = document.getElementById(`medical-type-${field.key}`);
    if (type) type.value = entry.tipo || '';
  }
  for (const group of config.riskGroups) for (const field of group.fields) {
    const value = clinicalPatient.medicalHistory[field.key];
    document.getElementById(`risk-${field.key}`).value = String(Boolean(value.active));
    setVal(`risk-detail-${field.key}`, value.detail);
  }
  for (const group of config.examGroups) for (const field of group.fields) {
    const examGroup = Object.keys(config.examAliases).find((key) => config.examAliases[key].includes(field.key));
    setVal(`exam-${field.key}`, clinicalPatient.examenEstomatologico[examGroup][config.canonicalExamKey(field.key)]);
  }
  document.getElementById('fConsentAceptado').checked = clinicalPatient.consent.accepted;
  setVal('odontogramaModo', clinicalPatient.odontogramaModo || 'permanente');
  document.getElementById('consentTutor').checked = clinicalPatient.consentimientoLegal.esTutorLegal;
  setVal('fConsentNombre', clinicalPatient.consent.representativeName);
  setVal('consentRelationship', clinicalPatient.consent.relationship);
  renderConsentAcceptedAt();
  odontogramFindings = clinicalPatient.odontogramFindings.slice();
  const canvas = document.getElementById('consentSignature');
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, canvas.width, canvas.height);
  signatureHasInk = false;
  signatureDirty = false;
  if (clinicalPatient.consent.signatureDataUrl) {
    signatureHasInk = true;
    const image = new Image();
    image.onload = () => { context.drawImage(image, 0, 0, canvas.width, canvas.height); signatureHasInk = true; };
    image.src = clinicalPatient.consent.signatureDataUrl;
  }
  updatePatientAge();
  refreshRiskAlerts();
  renderOdontogram();
  renderFindingsTable();
  renderHistoryReviewStatus(clinicalPatient);
}

function collectClinicalFields() {
  const config = window.clinicalConfig;
  const antecedentesMedicos = {};
  const medicalDetails = {};
  for (const field of config.structuredHistoryFields) {
    const key = field.key;
    const entry = {
      ...(config.detailDefaults[key]),
      estado: document.getElementById(`medical-state-${key}`).value,
      [field.detailKey]: val(`medical-${key}`),
    };
    if (key === 'condicionesDiagnosticadas') entry.condiciones = val(`medical-${key}`).split(',').map((condition) => condition.trim()).filter(Boolean);
    const type = document.getElementById(`medical-type-${key}`);
    if (type) entry.tipo = type.value;
    antecedentesMedicos[key] = entry;
    medicalDetails[key] = entry[field.detailKey] || '';
  }
  const medicalHistory = {};
  for (const group of config.riskGroups) for (const field of group.fields) {
    medicalHistory[field.key] = {
      active: document.getElementById(`risk-${field.key}`).value === 'true',
      detail: val(`risk-detail-${field.key}`),
    };
  }
  const diseases = {};
  for (const [diseaseKey, legacyKey] of config.diseaseDefinitions) {
    diseases[diseaseKey] = Boolean(diseases[diseaseKey] || medicalHistory[legacyKey] && medicalHistory[legacyKey].active);
    if (medicalHistory[legacyKey] && medicalHistory[legacyKey].detail && !diseases.notas) diseases.notas = medicalHistory[legacyKey].detail;
  }
  antecedentesMedicos.enfermedades = diseases;
  antecedentesMedicos.notasAdicionales = val('fPadecimientos');
  const exam = Object.fromEntries(config.examGroups.flatMap((group) => group.fields.map((field) => [field.key, val(`exam-${field.key}`)])));
  const examenEstomatologico = Object.fromEntries(Object.entries(config.examAliases).map(([group, keys]) =>
    [group, Object.fromEntries(keys.map((key) => [config.canonicalExamKey(key), exam[key] || '']))]));
  const odontogramaRegistros = odontogramFindings.map((finding) => ({
    id: finding.id, diente: finding.tooth, superficie: finding.surface, hallazgo: finding.finding,
    etapa: ({ initial: 'Situación inicial', planned: 'Por tratar', completed: 'Realizado' })[finding.stage] || finding.stage,
    nota: finding.note || '', registradoPor: finding.operator || '', fechaRegistro: formatFindingDate(finding.recordedAt),
  }));
  const alerts = config.getRiskAlerts({ medicalHistory, antecedentesMedicos });
  return {
    clinicalProfile: Object.fromEntries(config.profileFields.map((field) => [field.key, val(`profile-${field.key}`)])),
    vitalSigns: Object.fromEntries(config.vitalFields.map((field) => [field.key, val(`vital-${field.key}`)])),
    signosVitales: {
      pesoKg: val('vital-pesoKg'),
      tensionArterial: val('vital-tensionArterial'), frecuenciaCardiaca: val('vital-frecuenciaCardiaca'),
      saturacionO2: val('vital-saturacionOxigeno'), glucemiaCapilar: val('vital-glucemiaCapilar'),
      clasificacionASA: val('vital-asa'),
    },
    medicalDetails,
    antecedentesMedicos,
    medicalHistory,
    exam,
    examenEstomatologico,
    sexo: val('profile-sexo'), ocupacion: val('profile-ocupacion'), referencia: val('profile-referencia'),
    fechaInicioTratamiento: val('profile-fechaInicioTratamiento'), fechaTerminoEstimado: val('profile-fechaEstimadaTermino'),
    tipoConsulta: val('profile-tipoConsulta'),
    medicoTratanteNombreTel: [val('profile-medicoTratante'), val('profile-telefonoMedico')].filter(Boolean).join(' · '),
    contactoEmergenciaNombre: val('profile-contactoEmergencia'), contactoEmergenciaTel: val('profile-telefonoEmergencia'),
    odontogramaRegistros,
    odontogramaModo: val('odontogramaModo') || 'permanente',
    consent: {
      accepted: document.getElementById('fConsentAceptado').checked,
      representativeName: val('fConsentNombre'),
      relationship: val('consentRelationship'),
      acceptedAt: document.getElementById('fConsentAceptado').checked
        ? (clinicalPatient.consent.acceptedAt || new Date().toISOString()) : '',
      signatureDataUrl: signatureDirty
        ? (signatureHasInk ? document.getElementById('consentSignature').toDataURL('image/png') : '')
        : clinicalPatient.consent.signatureDataUrl,
    },
    consentimientoLegal: {
      aceptado: document.getElementById('fConsentAceptado').checked,
      nombreFirmante: val('fConsentNombre'),
      esTutorLegal: document.getElementById('consentTutor').checked,
      parentesco: val('consentRelationship'),
      fechaAceptacion: document.getElementById('fConsentAceptado').checked
        ? (clinicalPatient.consent.acceptedAt || new Date().toISOString()) : '',
      firmaDataUrl: signatureDirty
        ? (signatureHasInk ? document.getElementById('consentSignature').toDataURL('image/png') : '')
        : clinicalPatient.consent.signatureDataUrl,
      riesgosInformados: alerts.map((alert) => alert.label),
    },
    odontogramFindings,
  };
}

function renderHistoryReviewStatus(patient = clinicalPatient) {
  const header = document.getElementById('historyReviewBanner');
  const inline = document.getElementById('historyReviewInline');
  const show = Boolean(currentPatientId && window.clinicalConfig.needsHistoryReview(patient));
  if (!show) {
    [header, inline].forEach((element) => { element.classList.add('hidden'); element.innerHTML = ''; });
    return;
  }
  const reviewedAt = new Date(patient.antecedentesRevisadosAt || patient.createdAt || '');
  const reviewedText = Number.isNaN(reviewedAt.getTime()) ? 'sin fecha registrada' : reviewedAt.toLocaleDateString('es-MX');
  const reviewer = patient.antecedentesRevisadosPor || 'sin responsable registrado';
  const markup = `<div class="history-review-copy"><strong>Revisión médica vencida</strong>
    Los antecedentes tienen más de 180 días (última revisión: ${escapeHtml(reviewedText)}; por: ${escapeHtml(reviewer)}).
    Confirma que siguen vigentes o actualízalos antes de la atención.</div>
    <button type="button" class="btn btn-ghost btn-sm" onclick="confirmHistoryUnchangedHandler()">Confirmar sin cambios</button>`;
  [header, inline].forEach((element) => { element.innerHTML = markup; element.classList.remove('hidden'); });
}

async function confirmHistoryUnchangedHandler() {
  if (!currentPatientId) return;
  const result = await api.confirmHistoryUnchanged(currentPatientId, currentUserLabel);
  if (!result.ok) return showFormBanner(result.error, true);
  clinicalPatient.antecedentesRevisadosAt = result.data.antecedentesRevisadosAt;
  clinicalPatient.antecedentesRevisadosPor = result.data.antecedentesRevisadosPor;
  clinicalPatient.medicalHistoryReviewedAt = result.data.antecedentesRevisadosAt;
  clinicalPatient.medicalHistoryReviewedBy = result.data.antecedentesRevisadosPor;
  renderHistoryReviewStatus(clinicalPatient);
  await refreshPatientList(document.getElementById('searchInput').value);
  showFormBanner('Revisión de antecedentes confirmada.', false);
}

function evaluateVitalRisks() {
  const medicalHistory = {};
  const antecedentesMedicos = {};
  for (const group of window.clinicalConfig.riskGroups) for (const field of group.fields) {
    const active = document.getElementById(`risk-${field.key}`);
    const detail = document.getElementById(`risk-detail-${field.key}`);
    if (active && detail) medicalHistory[field.key] = { active: active.value === 'true', detail: detail.value };
  }
  for (const field of window.clinicalConfig.structuredHistoryFields) {
    antecedentesMedicos[field.key] = {
      ...(window.clinicalConfig.detailDefaults[field.key]),
      estado: document.getElementById(`medical-state-${field.key}`).value,
      [field.detailKey]: val(`medical-${field.key}`),
    };
  }
  const alerts = window.clinicalConfig.getRiskAlerts({ medicalHistory, antecedentesMedicos });
  const banner = document.getElementById('vitalRiskBanner');
  const summary = document.getElementById('consentRiskSummary');
  if (!alerts.length) {
    banner.classList.add('hidden');
    summary.classList.add('hidden');
    banner.innerHTML = '';
    summary.innerHTML = '';
    return;
  }
  banner.classList.remove('hidden');
  banner.innerHTML = `<strong>ALERTA ROJA DE RIESGO VITAL</strong><ul>${alerts.map((alert) =>
    `<li><b>${escapeHtml(alert.label)}${alert.detail ? ` — ${escapeHtml(alert.detail)}` : ''}.</b> ${escapeHtml(alert.precaution)}</li>`).join('')}</ul>`;
  summary.classList.remove('hidden');
  summary.innerHTML = `<strong>Riesgos declarados y comentados con el paciente:</strong><ul>${alerts.map((alert) =>
    `<li>${escapeHtml(alert.label)}${alert.detail ? ` — ${escapeHtml(alert.detail)}` : ''}. ${escapeHtml(alert.precaution)}</li>`).join('')}</ul>`;
}
function refreshRiskAlerts() { return evaluateVitalRisks(); }

function openDoseCalculator() {
  const modal = document.getElementById('doseCalculatorModal');
  document.getElementById('doseWeightKg').value = val('vital-pesoKg') || clinicalPatient.signosVitales.pesoKg || '';
  document.getElementById('doseAgeYears').value = calculateCurrentAge() ?? '';
  const output = document.getElementById('doseCalculatorResult');
  output.classList.add('hidden');
  output.innerHTML = '';
  modal.classList.remove('hidden');
  document.getElementById('doseWeightKg').focus();
}
function closeDoseCalculator() {
  document.getElementById('doseCalculatorModal').classList.add('hidden');
}
function calculateCurrentAge() {
  const birthValue = val('fFechaNacimiento');
  if (!birthValue) return null;
  const birth = new Date(`${birthValue}T00:00:00`);
  if (Number.isNaN(birth.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  if (today.getMonth() < birth.getMonth() || (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate())) age--;
  return age >= 0 ? age : null;
}
function hasCardiovascularCaution() {
  const hasRisk = ['hipertension', 'cardiopatiaIsquemica', 'arritmias', 'marcapasos', 'valvulaProtesica']
    .some((key) => val(`risk-${key}`) === 'true');
  const diagnosedConditions = `${val('medical-condicionesDiagnosticadas') || ''} ${val('medical-state-condicionesDiagnosticadas') || ''}`;
  return hasRisk || /hipertens|cardiovascular|card[ií]aco/i.test(diagnosedConditions);
}
function calculateDose() {
  const output = document.getElementById('doseCalculatorResult');
  const weight = Number(document.getElementById('doseWeightKg').value);
  const ageValue = document.getElementById('doseAgeYears').value;
  try {
    const option = window.clinicalConfig.anestheticOptions.find((entry) => entry.id === document.getElementById('doseAnesthetic').value);
    const result = window.clinicalConfig.calculateAnestheticDose(weight, document.getElementById('doseAnesthetic').value, {
      ageYears: ageValue === '' ? undefined : Number(ageValue),
      cardiovascularRisk: hasCardiovascularCaution(),
    });
    output.innerHTML = `<strong>Resultado orientativo · ${escapeHtml(result.anesthetic)}</strong><br>
      Límite calculado: ${result.maximumDoseMg} mg (tope de ${option.mgPerKg} mg/kg y máximo absoluto de ${option.absoluteMaxMg} mg).<br>
      Máximo orientativo: ${result.maximumCartridges} cartuchos de ${option.mgPerCartridge} mg por cartucho (redondeo hacia abajo a 0.5).` +
      (option.adultReferenceMgPerKg ? `<br>Referencia adulta ASA I: ${option.adultReferenceMgPerKg} mg/kg, máximo ${option.adultReferenceMaxMg} mg; el cálculo mostrado usa el límite conservador.` : '') +
      (result.warnings.length ? `<ul>${result.warnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join('')}</ul>` : '');
    output.classList.toggle('warning', result.warnings.length > 0);
    output.classList.remove('hidden');
  } catch (error) {
    output.textContent = error.message;
    output.classList.remove('warning');
    output.classList.remove('hidden');
  }
}
function useCalculatorWeight() {
  const weight = Number(document.getElementById('doseWeightKg').value);
  try {
    window.clinicalConfig.calculateAnestheticDose(weight, document.getElementById('doseAnesthetic').value);
  } catch (error) {
    const output = document.getElementById('doseCalculatorResult');
    output.textContent = error.message;
    output.classList.remove('warning');
    output.classList.remove('hidden');
    return;
  }
  if (currentPatientId && isLocked) {
    showFormBanner('Desbloquea la edición del expediente para copiar el peso y guardarlo.', true);
    return;
  }
  setVal('vital-pesoKg', weight);
  markPatientDirty();
  showFormBanner('Peso agregado al expediente. Guarda los cambios para persistirlo como signo vital.', false);
}

function renderOdontogram() {
  document.getElementById('surfaceOdontogram').innerHTML =
    window.odontogram.buildOdontogramSVG(odontogramFindings, true, val('odontogramaModo') || 'permanente');
  refreshToothStates();
}

function onOdontogramModeChange() {
  markPatientDirty();
  renderOdontogram();
}

function onOdontogramSurfaceClick(event) {
  const toothNumber = event.target.closest('.tooth-number');
  if (toothNumber) {
    const tooth = Number(toothNumber.closest('.odontogram-tooth').dataset.tooth);
    openFindingEditor(tooth, 'Diente completo');
    return;
  }
  const surface = event.target.closest('.tooth-surface');
  if (!surface) return;
  const tooth = Number(surface.closest('.odontogram-tooth').dataset.tooth);
  openFindingEditor(tooth, surface.dataset.surface);
}
function openFindingEditor(tooth, surface, finding = null) {
  selectedFindingId = finding ? finding.id : null;
  selectedFindingTarget = { tooth, surface };
  document.getElementById('findingEditorHeading').textContent = `${finding ? 'Editar · ' : ''}Diente ${tooth} · ${surface}`;
  document.getElementById('findingTooth').textContent = tooth;
  const surfaces = ['Diente completo', ...new Set(Object.values(window.odontogram.surfaceNames(tooth)))];
  document.getElementById('findingSurface').innerHTML = surfaces
    .map((name) => `<option value="${name}">${name}</option>`).join('');
  document.getElementById('findingSurface').value = finding ? finding.surface : surface;
  document.getElementById('findingType').value = finding ? finding.finding : window.clinicalConfig.findingCatalog[0];
  document.getElementById('findingStage').value = finding ? finding.stage : 'initial';
  setVal('findingNote', finding ? finding.note : '');
  setVal('findingOperator', currentOperatorName());
  document.getElementById('findingEditor').classList.remove('hidden');
  document.getElementById('findingType').focus();
}

function currentOperatorName() {
  return currentUserLabel;
}

function closeFindingEditor() {
  selectedFindingTarget = null;
  selectedFindingId = null;
  document.getElementById('findingEditor').classList.add('hidden');
  setVal('findingNote', '');
}

function saveOdontogramFinding() {
  if (!selectedFindingTarget) return;
  const existing = selectedFindingId ? odontogramFindings.find((finding) => finding.id === selectedFindingId) : null;
  const next = {
    ...(existing || {}),
    id: selectedFindingId || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    tooth: selectedFindingTarget.tooth,
    surface: document.getElementById('findingSurface').value,
    finding: document.getElementById('findingType').value,
    stage: document.getElementById('findingStage').value,
    note: val('findingNote'),
    operator: existing ? existing.operator : currentOperatorName(),
    recordedAt: existing ? existing.recordedAt : new Date().toISOString(),
  };
  if (existing) odontogramFindings = odontogramFindings.map((finding) => finding.id === selectedFindingId ? next : finding);
  else odontogramFindings.push(next);
  markPatientDirty();
  closeFindingEditor();
  renderOdontogram();
  renderFindingsTable();
  renderSessions();
}

function renderFindingsTable() {
  const rows = odontogramFindings.map((finding, index) => ({ finding, index }))
    .sort((left, right) => left.finding.tooth - right.finding.tooth
      || left.finding.surface.localeCompare(right.finding.surface, 'es-MX')
      || String(left.finding.recordedAt).localeCompare(String(right.finding.recordedAt)));
  document.getElementById('odontogramFindingsRows').innerHTML = rows.length ? rows.map(({ finding, index }) => {
    const stage = window.clinicalConfig.stageOptions.find((entry) => entry.value === finding.stage);
    return `<tr><td>${Number(finding.tooth)}</td><td>${escapeHtml(finding.surface)}</td><td>${escapeHtml(finding.finding)}</td>
      <td>${escapeHtml(stage ? stage.label : finding.stage)}</td><td>${escapeHtml(finding.note || '—')}</td>
      <td>${escapeHtml(finding.operator || 'Usuario')} · ${escapeHtml(formatFindingDate(finding.recordedAt))}
        <span class="finding-row-actions"><button type="button" onclick="editOdontogramFinding(${index})">Editar</button>
        <button type="button" onclick="deleteOdontogramFinding(${index})">Eliminar</button></span></td></tr>`;
  }).join('') : '<tr><td colspan="6">Sin hallazgos odontológicos registrados.</td></tr>';
}
function editOdontogramFinding(index) {
  const finding = odontogramFindings[index];
  if (finding) openFindingEditor(finding.tooth, finding.surface, finding);
}
function deleteOdontogramFinding(index) {
  odontogramFindings.splice(index, 1);
  markPatientDirty();
  renderOdontogram();
  renderFindingsTable();
  renderSessions();
}

function formatFindingDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`;
}

function onConsentAcceptedChange() {
  if (document.getElementById('fConsentAceptado').checked) {
    clinicalPatient.consent.acceptedAt = new Date().toISOString();
    if (!val('fConsentNombre')) setVal('fConsentNombre', val('fNombre'));
  } else {
    clinicalPatient.consent.acceptedAt = '';
  }
  renderConsentAcceptedAt();
}

function renderConsentAcceptedAt() {
  const acceptedAt = clinicalPatient.consent.acceptedAt;
  document.getElementById('consentAcceptedAt').textContent = acceptedAt
    ? new Date(acceptedAt).toLocaleString('es-MX') : 'Pendiente';
}

function clearConsentSignature() {
  const canvas = document.getElementById('consentSignature');
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  signatureHasInk = false;
  signatureDirty = true;
  markPatientDirty();
}

/* =========================================================================
   ARRANQUE
   ========================================================================= */
async function boot() {
  const configured = await api.isConfigured();
  document.getElementById('screen-loading').classList.add('hidden');

  if (!configured.data) {
    document.getElementById('setupForm').classList.remove('hidden');
  } else {
    const settings = (await api.getSettings()).data;
    document.getElementById('loginClinicName').textContent = settings.clinicName || 'Clínica';
    const usersRes = await api.listUsers();
    renderUserPicker(usersRes.data || []);
    document.getElementById('loginForm').classList.remove('hidden');
  }
  document.getElementById('screen-login').classList.add('active');
}

/* ---------- pregunta secreta (reutilizado en setup y en agregar usuario) ---------- */
function onSecretQuestionChange(prefix) {
  const selId = prefix === 'setup' ? 'setupSecretQuestionSelect' : 'newUserQuestionSelect';
  const fieldId = prefix === 'setup' ? 'setupCustomQuestionField' : 'newUserCustomQuestionField';
  const show = document.getElementById(selId).value === '__custom__';
  document.getElementById(fieldId).classList.toggle('hidden', !show);
}
function getSetupQuestion() {
  const sel = document.getElementById('setupSecretQuestionSelect').value;
  return sel === '__custom__' ? val('setupCustomQuestion') : sel;
}
function getNewUserQuestion() {
  const sel = document.getElementById('newUserQuestionSelect').value;
  return sel === '__custom__' ? val('newUserCustomQuestion') : sel;
}

async function uploadLogoSetup() {
  const res = await api.uploadLogo();
  if (!res.ok || !res.data) return;
  const dataUrlRes = await api.getLogoDataUrl();
  if (dataUrlRes.ok && dataUrlRes.data) {
    const img = document.getElementById('setupLogoPreview');
    img.src = dataUrlRes.data;
    img.classList.remove('hidden');
  }
}

async function submitSetup() {
  const clinicName = val('setupClinicName');
  const doctorName = val('setupDoctorName');
  const cedula = val('setupCedula');
  const displayName = val('setupDisplayName');
  const username = val('setupUsername');
  const password = val('setupPassword');
  const password2 = val('setupPassword2');
  const secretQuestion = getSetupQuestion();
  const secretAnswer = val('setupSecretAnswer');
  const errBox = document.getElementById('setupError');

  if (!clinicName || !doctorName || !username || !password) {
    return showBanner(errBox, 'Completa el nombre de la clínica, el odontólogo responsable, usuario y contraseña.');
  }
  if (password !== password2) return showBanner(errBox, 'Las contraseñas no coinciden.');
  if (!secretQuestion || !secretAnswer) {
    return showBanner(errBox, 'La pregunta y respuesta secreta son obligatorias — se usan para recuperar tu contraseña.');
  }
  const res = await api.setup({
    clinicName, doctorName, cedula,
    username, displayName: displayName || username, password,
    secretQuestion, secretAnswer,
  });
  if (!res.ok) return showBanner(errBox, res.error);

  currentSettings = res.data;
  selectedLoginUsername = username;
  await goApp();
}

/* ---------- selector de usuario en login ---------- */
let selectedLoginUsername = null;
let forgotPendingAnswer = null;

function renderUserPicker(users) {
  const wrap = document.getElementById('userPicker');
  if (!users.length) { wrap.innerHTML = '<span class="chip-empty">No hay usuarios configurados.</span>'; return; }
  wrap.innerHTML = users
    .map(
      (u) => `
      <div class="user-card" data-username="${escapeHtml(u.username)}" onclick="pickUser('${encodeURIComponent(u.username)}')">
        <span class="dot">${initials(u.displayName || u.username)}</span>
        <span class="uname">${escapeHtml(u.displayName || u.username)}</span>
      </div>`
    )
    .join('');
}
function pickUser(encoded) {
  const username = decodeURIComponent(encoded);
  selectedLoginUsername = username;
  document.querySelectorAll('.user-card').forEach((c) => c.classList.toggle('active', c.dataset.username === username));
  document.getElementById('loginUserPickStep').classList.add('hidden');
  document.getElementById('loginPasswordStep').classList.remove('hidden');
  document.getElementById('loginStepLabel').textContent = 'Ingresa tu contraseña';
  document.getElementById('loginPassword').value = '';
  document.getElementById('loginError').classList.add('hidden');
  document.getElementById('loginPassword').focus();
}
function backToUserPick() {
  ['loginPasswordStep', 'forgotStep1', 'forgotStep2'].forEach((id) => document.getElementById(id).classList.add('hidden'));
  document.getElementById('loginUserPickStep').classList.remove('hidden');
  document.getElementById('loginStepLabel').textContent = 'Elige tu usuario';
  document.getElementById('loginError').classList.add('hidden');
}

async function submitLogin() {
  if (!selectedLoginUsername || loginSubmitting) return;
  const password = val('loginPassword');
  const errBox = document.getElementById('loginError');
  loginSubmitting = true;
  let res;
  try {
    res = await api.login(selectedLoginUsername, password);
  } finally {
    loginSubmitting = false;
  }
  if (!res.ok) return showBanner(errBox, res.error);
  currentSettings = res.data;
  await goApp();
}

/* ---------- olvidé mi contraseña (pregunta secreta) ---------- */
async function startForgotPassword() {
  const q = await api.getSecretQuestion(selectedLoginUsername);
  if (!q.ok) return showBanner(document.getElementById('loginError'), q.error);
  document.getElementById('loginPasswordStep').classList.add('hidden');
  document.getElementById('forgotQuestionLabel').textContent = q.data;
  document.getElementById('forgotAnswer').value = '';
  document.getElementById('forgotStep1').classList.remove('hidden');
  document.getElementById('loginStepLabel').textContent = 'Recuperar contraseña';
}
function submitForgotAnswer() {
  const answer = val('forgotAnswer');
  if (!answer) return;
  forgotPendingAnswer = answer;
  document.getElementById('forgotStep1').classList.add('hidden');
  document.getElementById('forgotNewPassword').value = '';
  document.getElementById('forgotStep2').classList.remove('hidden');
}
async function submitNewPassword() {
  const newPassword = val('forgotNewPassword');
  const res = await api.resetPassword(selectedLoginUsername, forgotPendingAnswer, newPassword);
  if (!res.ok) {
    showBanner(document.getElementById('loginError'), res.error);
    document.getElementById('forgotStep2').classList.add('hidden');
    document.getElementById('forgotStep1').classList.remove('hidden');
    return;
  }
  document.getElementById('forgotStep2').classList.add('hidden');
  document.getElementById('loginPasswordStep').classList.remove('hidden');
  document.getElementById('loginStepLabel').textContent = 'Contraseña actualizada — ingresa tu contraseña nueva';
  document.getElementById('loginPassword').value = '';
}

/* ---------- panel de usuarios del consultorio ---------- */
async function openAddUserModal() {
  document.getElementById('addUserModal').classList.remove('hidden');
  ['newUserDisplayName', 'newUserUsername', 'newUserPassword', 'newUserCustomQuestion', 'newUserSecretAnswer'].forEach((id) => setVal(id, ''));
  document.getElementById('newUserQuestionSelect').selectedIndex = 0;
  document.getElementById('newUserCustomQuestionField').classList.add('hidden');
  document.getElementById('addUserError').className = 'banner banner-error hidden';
  await renderUsersList();
}
function closeAddUserModal() {
  document.getElementById('addUserModal').classList.add('hidden');
}
function openClinicSettings() {
  switchView('settings');
  setVal('clinicSettingsName', currentSettings.clinicName || '');
  setVal('clinicSettingsDoctor', currentSettings.doctorName || '');
  setVal('clinicSettingsCedula', currentSettings.cedula || '');
  setVal('clinicSettingsPhone', currentSettings.clinicPhone || currentSettings.telefonoClinica || '');
  setVal('clinicSettingsAddress', currentSettings.clinicAddress || currentSettings.domicilioClinica || '');
  document.getElementById('autoLockMinutes').value = String(currentSettings.autoLockMinutes ?? 10);
  document.getElementById('clinicSettingsError').className = 'banner banner-error hidden';
  document.getElementById('clinicSettingsStatus').className = 'banner banner-info hidden';
  document.getElementById('backupStatus').textContent = '';
  refreshClinicLogoPreview();
}
async function saveClinicSettings() {
  const clinicName = val('clinicSettingsName');
  const doctorName = val('clinicSettingsDoctor');
  if (!clinicName || !doctorName) {
    return showBanner(document.getElementById('clinicSettingsError'), 'El nombre de la clínica y del odontólogo responsable son obligatorios.');
  }
  const res = await api.saveClinicInfo({
    clinicName, doctorName, cedula: val('clinicSettingsCedula'),
    clinicPhone: val('clinicSettingsPhone'),
    clinicAddress: val('clinicSettingsAddress'),
  });
  if (!res.ok) return showBanner(document.getElementById('clinicSettingsError'), res.error);
  currentSettings = { ...currentSettings, ...res.data };
  document.getElementById('appClinicName').textContent = currentSettings.clinicName;
  document.getElementById('appDoctorName').textContent = currentSettings.doctorName;
  document.getElementById('clinicSettingsStatus').textContent = 'Datos de la clínica guardados.';
  document.getElementById('clinicSettingsStatus').className = 'banner banner-info';
  await refreshClinicLogoPreview();
}

async function saveAutoLockSetting() {
  const minutes = Number(document.getElementById('autoLockMinutes').value);
  const res = await api.saveClinicInfo({ autoLockMinutes: minutes });
  if (!res.ok) {
    document.getElementById('autoLockMinutes').value = String(currentSettings.autoLockMinutes ?? 10);
    return showBanner(document.getElementById('clinicSettingsError'), res.error);
  }
  currentSettings = { ...currentSettings, ...res.data };
  configureAutoLock();
  const status = document.getElementById('clinicSettingsStatus');
  status.textContent = 'Preferencia de bloqueo actualizada.';
  status.className = 'banner banner-info';
}

async function uploadClinicLogo() {
  const result = await api.uploadLogo();
  if (!result.ok) return showBanner(document.getElementById('clinicSettingsError'), result.error);
  if (!result.data) return;
  currentSettings = { ...currentSettings, ...result.data };
  await refreshClinicLogoPreview();
  const status = document.getElementById('clinicSettingsStatus');
  status.textContent = 'Logotipo actualizado para próximos documentos.';
  status.className = 'banner banner-info';
}

async function refreshClinicLogoPreview() {
  const result = await api.getLogoDataUrl();
  if (!result.ok) return showBanner(document.getElementById('clinicSettingsError'), result.error);
  const preview = document.getElementById('clinicSettingsLogoPreview');
  const brand = document.getElementById('topbarBrandMark');
  if (result.data) {
    preview.src = result.data;
    preview.classList.remove('hidden');
    brand.innerHTML = `<img class="clinic-logo-img" src="${result.data}" alt="">`;
  } else {
    preview.removeAttribute('src');
    preview.classList.add('hidden');
    brand.innerHTML = '<svg viewBox="0 0 24 24" fill="none" class="brand-icon" stroke-width="1.6" aria-hidden="true"><path d="M12 3c-2.2 0-3.6 1.3-4.6 1.3C6.2 4.3 5 3.6 4 4.2c-1.4.9-1.7 3.6-1 6.2.8 3 2.4 7.6 3.7 9.2.7.9 1.3 1.4 2 1.4.9 0 1.2-1.6 1.6-3.1.3-1.1.6-1.9 1.7-1.9s1.4.8 1.7 1.9c.4 1.5.7 3.1 1.6 3.1.7 0 1.3-.5 2-1.4 1.3-1.6 2.9-6.2 3.7-9.2.7-2.6.4-5.3-1-6.2-1-.6-2.2.1-3.4 0-1-.5-2.4-1.5-4-1.5Z"/></svg>';
  }
}

async function backupClinicData() {
  const button = document.getElementById('backupDataBtn');
  const status = document.getElementById('backupStatus');
  button.disabled = true;
  status.textContent = 'Selecciona la carpeta de destino…';
  try {
    const result = await api.backupClinicData();
    if (!result.ok) {
      status.textContent = `No se pudo crear el respaldo: ${result.error}`;
      status.classList.add('is-error');
      return;
    }
    if (!result.data || result.data.canceled) {
      status.textContent = 'Respaldo cancelado.';
      status.classList.remove('is-error');
      return;
    }
    status.textContent = `Respaldo creado en: ${result.data.backupPath}`;
    status.classList.remove('is-error');
  } catch (error) {
    status.textContent = `No se pudo crear el respaldo: ${error.message || 'error inesperado'}`;
    status.classList.add('is-error');
  } finally {
    button.disabled = false;
  }
}

async function renderUsersList() {
  const res = await api.listUsers();
  const users = res.ok ? res.data : [];
  const wrap = document.getElementById('usersListWrap');
  const onlyOne = users.length <= 1;
  wrap.innerHTML = users
    .map((u) => {
      const isMe = u.username === selectedLoginUsername;
      const disabled = isMe || onlyOne;
      const tag = isMe ? 'Este eres tú' : onlyOne ? 'Único usuario' : '';
      return `
      <div class="user-row" id="userRow-${u.id}">
        <span class="dot">${initials(u.displayName || u.username)}</span>
        <div class="u-info">
          <div class="u-name">${escapeHtml(u.displayName || u.username)} ${tag ? `<span class="u-tag">· ${tag}</span>` : ''}</div>
          <div class="u-username">@${escapeHtml(u.username)}</div>
        </div>
        <button class="del-user-btn" title="${disabled ? (isMe ? 'No puedes eliminar tu propia cuenta' : 'Es el único usuario') : 'Eliminar usuario'}"
          ${disabled ? 'disabled' : ''} onclick="askDeleteUser(${u.id}, '${encodeURIComponent(u.displayName || u.username)}')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
        </button>
      </div>`;
    })
    .join('');
}

function askDeleteUser(targetUserId, encodedLabel) {
  const label = decodeURIComponent(encodedLabel);
  const row = document.getElementById('userRow-' + targetUserId);
  if (!row || row.querySelector('.del-confirm-row')) return;
  const confirmDiv = document.createElement('div');
  confirmDiv.className = 'del-confirm-row';
  confirmDiv.innerHTML = `
    <p>Para eliminar a "${escapeHtml(label)}", confirma con tu propia contraseña:</p>
    <input type="password" id="delUserPassword-${targetUserId}" placeholder="Tu contraseña">
    <div class="del-confirm-actions">
      <button class="btn btn-ghost btn-sm" onclick="this.closest('.del-confirm-row').remove()">Cancelar</button>
      <button class="btn btn-danger btn-sm" onclick="confirmDeleteUser(${targetUserId}, '${encodeURIComponent(label)}')">Confirmar eliminación</button>
    </div>`;
  row.after(confirmDiv);
}

async function confirmDeleteUser(targetUserId, encodedLabel) {
  const label = decodeURIComponent(encodedLabel);
  const myPassword = val('delUserPassword-' + targetUserId);
  const errBox = document.getElementById('addUserError');
  const res = await api.deleteUser(selectedLoginUsername, myPassword, targetUserId, label);
  if (!res.ok) return showBanner(errBox, res.error);
  if (!res.data.deleted) return; // el diálogo nativo de confirmación se canceló
  await renderUsersList();
}

async function submitAddUser() {
  const displayName = val('newUserDisplayName');
  const username = val('newUserUsername');
  const password = val('newUserPassword');
  const secretQuestion = getNewUserQuestion();
  const secretAnswer = val('newUserSecretAnswer');
  const errBox = document.getElementById('addUserError');
  if (!username || !password) return showBanner(errBox, 'Usuario y contraseña son obligatorios.');
  if (!secretQuestion || !secretAnswer) return showBanner(errBox, 'La pregunta secreta es obligatoria.');
  const res = await api.addUser({ username, displayName: displayName || username, password, secretQuestion, secretAnswer });
  if (!res.ok) return showBanner(errBox, res.error);
  ['newUserDisplayName', 'newUserUsername', 'newUserPassword', 'newUserCustomQuestion', 'newUserSecretAnswer'].forEach((id) => setVal(id, ''));
  await renderUsersList();
}

async function goApp() {
  document.getElementById('screen-login').classList.remove('active');
  document.getElementById('screen-app').classList.add('active');

  document.getElementById('appClinicName').textContent = currentSettings.clinicName || 'Clínica';
  document.getElementById('appDoctorName').textContent = currentSettings.doctorName || 'Odontología integral';
  const me = (currentSettings.users || []).find((u) => u.username === selectedLoginUsername);
  const myLabel = me ? me.displayName : selectedLoginUsername || 'usuario';
  currentUserLabel = myLabel;
  document.getElementById('userLabel').textContent = myLabel;
  document.getElementById('userInitial').textContent = initials(myLabel)[0] || 'U';
  document.getElementById('todayDate').textContent = new Date().toLocaleDateString('es-MX', {
    day: '2-digit', month: 'long', year: 'numeric',
  });

  const logoRes = await api.getLogoDataUrl();
  if (logoRes.ok && logoRes.data) {
    document.getElementById('topbarBrandMark').innerHTML = `<img class="clinic-logo-img" src="${logoRes.data}">`;
  }

  groupPatientRecordSections();
  initializeClinicalForm();

  await refreshPatientList();
  await loadPatientDatalist();
  clearForm(false);
  await refreshTrashButton();

  document.getElementById('agendaDate').value = todayISO();
  switchView('home');
  configureAutoLock();
}

function switchView(view) {
  const activeView = ['home', 'patients', 'agenda', 'settings'].includes(view) ? view : 'patients';
  document.getElementById('screen-app').classList.toggle('home-active', activeView === 'home');
  document.getElementById('screen-app').classList.toggle('settings-active', activeView === 'settings');
  document.getElementById('view-home').classList.toggle('active', activeView === 'home');
  document.getElementById('view-patients').classList.toggle('active', activeView === 'patients');
  document.getElementById('view-agenda').classList.toggle('active', activeView === 'agenda');
  document.getElementById('view-settings').classList.toggle('active', activeView === 'settings');
  document.getElementById('navHomeBtn').classList.toggle('active', activeView === 'home');
  document.getElementById('navPatientsBtn').classList.toggle('active', activeView === 'patients');
  document.getElementById('navAgendaBtn').classList.toggle('active', activeView === 'agenda');
  document.getElementById('navSettingsBtn').classList.toggle('active', activeView === 'settings');
  const sidebarToggle = document.getElementById('sidebarToggleBtn');
  const hideSidebarToggle = activeView === 'home' || activeView === 'settings';
  sidebarToggle.setAttribute('aria-hidden', String(hideSidebarToggle));
  sidebarToggle.tabIndex = hideSidebarToggle ? -1 : 0;
  if (activeView === 'home') {
    document.getElementById('homeUserName').textContent = currentUserLabel || 'usuario';
    document.getElementById('homeCurrentDate').textContent = new Date().toLocaleDateString('es-MX', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    });
    refreshDashboard();
  }
  if (activeView === 'agenda') refreshAgendaList();
}

async function refreshDashboard() {
  const error = document.getElementById('homeDashboardError');
  error.classList.add('hidden');
  try {
    const result = await api.getDashboardSummary();
    if (!result || !result.ok || !result.data) {
      throw new Error(result && result.error ? result.error : 'No fue posible obtener el resumen de la clínica.');
    }
    renderDashboard(result.data);
  } catch (err) {
    dashboardSummaryCache = null;
    document.getElementById('homeAppointments').innerHTML = '<p class="home-status">No se pudieron cargar las citas de hoy.</p>';
    document.getElementById('homeRecallPatients').innerHTML = '<p class="home-status">No se pudo cargar la lista de seguimiento.</p>';
    document.getElementById('homeAttentionPatients').innerHTML = '<p class="home-status">No se pudo cargar la lista de atención.</p>';
    ['homeActivePatients', 'homeTodayAppointments', 'homePendingBalances', 'homeRecallCount']
      .forEach((id) => { document.getElementById(id).textContent = '—'; });
    error.textContent = `No se pudo actualizar el panel: ${err && err.message ? err.message : 'error inesperado'}`;
    error.classList.remove('hidden');
  }
}

function renderDashboard(summary) {
  const data = summary && typeof summary === 'object' ? summary : {};
  dashboardSummaryCache = data;
  const stats = data.stats && typeof data.stats === 'object' ? data.stats : {};
  const safeCount = (value) => Number.isFinite(Number(value)) && Number(value) >= 0
    ? Math.floor(Number(value)).toLocaleString('es-MX') : '0';
  document.getElementById('homeActivePatients').textContent = safeCount(stats.totalPacientesActivos);
  document.getElementById('homeTodayAppointments').textContent = safeCount(stats.citasHoy);
  document.getElementById('homePendingBalances').textContent = safeCount(stats.pacientesConSaldoPendiente);
  document.getElementById('homeRecallCount').textContent = safeCount(stats.pacientesRecall);
  document.getElementById('homeUserName').textContent = currentUserLabel || 'usuario';
  document.getElementById('homeCurrentDate').textContent = new Date().toLocaleDateString('es-MX', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });

  const todayCitas = Array.isArray(data.todayCitas) ? data.todayCitas : [];
  const recallPatients = Array.isArray(data.recallPatients) ? data.recallPatients : [];
  const attentionPatients = Array.isArray(data.attentionPatients) ? data.attentionPatients : [];
  const appointmentList = todayCitas.length
    ? todayCitas.map((cita) => {
      const id = dashboardNumericId(cita && cita.id);
      const patientId = dashboardNumericId(cita && cita.patientId);
      const state = ['pendiente', 'confirmada', 'completada', 'cancelada'].includes(cita && cita.estado)
        ? cita.estado : '';
      const details = `${escapeHtml(cita && cita.pacienteNombre || 'Sin paciente')} · ${escapeHtml(cita && cita.titulo || 'Sin título')}`;
      const content = `<span class="home-appointment-time">${escapeHtml(cita && cita.hora || '—')}</span><span class="home-appointment-copy"><strong>${details}</strong>${state ? `<span class="home-state-pill ${state}">${escapeHtml(state)}</span>` : ''}</span><span class="home-row-arrow" aria-hidden="true">→</span>`;
      const appointmentAction = id === null
        ? `<div class="home-appointment-primary home-list-row-static">${content}</div>`
        : `<button type="button" class="home-appointment-primary home-list-row" aria-label="Abrir cita ${escapeHtml(cita && cita.titulo || '')} en Agenda" onclick="openDashboardAppointment(${id})">${content}</button>`;
      const patientAction = patientId === null ? '' : `<button type="button" class="home-appointment-patient" aria-label="Abrir expediente de ${escapeHtml(cita && cita.pacienteNombre || 'paciente')}" onclick="openDashboardPatient(${patientId})">Expediente</button>`;
      return `<div class="home-appointment-row" role="listitem">${appointmentAction}${patientAction}</div>`;
    }).join('')
    : '<p class="home-status">No hay citas programadas para hoy.</p>';
  document.getElementById('homeAppointments').innerHTML = appointmentList;

  const recallList = recallPatients.length
    ? recallPatients.map((patient) => {
      const id = dashboardNumericId(patient && patient.id);
      const name = escapeHtml(patient && patient.nombre || 'Paciente sin nombre');
      const days = Number.isFinite(Number(patient && patient.daysSinceVisit)) && Number(patient.daysSinceVisit) >= 0
        ? `${Math.floor(Number(patient.daysSinceVisit))} días sin visita` : 'Seguimiento pendiente';
      const phone = patient && patient.telefono ? ` · ${escapeHtml(patient.telefono)}` : '';
      const content = `<span class="home-patient-copy"><strong>${name}</strong><small>Folio ${escapeHtml(patient && patient.folio || '—')} · ${days}${phone}</small></span>`;
      const scheduleButton = id === null ? '' : `<button type="button" class="home-schedule-button" onclick="scheduleRecallAppointment(${id})" aria-label="Agendar cita para ${name}">Agendar</button>`;
      return `<div class="home-patient-row" role="listitem">${id === null ? content : `<button type="button" class="home-patient-link" onclick="openDashboardPatient(${id})">${content}</button>`}${scheduleButton}</div>`;
    }).join('')
    : '<p class="home-status">No hay pacientes pendientes de recordar.</p>';
  document.getElementById('homeRecallPatients').innerHTML = recallList;

  const attentionList = attentionPatients.length
    ? attentionPatients.map((patient) => {
      const id = dashboardNumericId(patient && patient.id);
      const issues = [];
      if (patient && patient.missingConsent) issues.push('Falta consentimiento');
      if (patient && patient.needsHistoryReview) issues.push('Revisar historia médica');
      const note = issues.length ? issues.join(' · ') : 'Revisar expediente';
      const content = `<span class="home-patient-copy"><strong>${escapeHtml(patient && patient.nombre || 'Paciente sin nombre')}</strong><small>Folio ${escapeHtml(patient && patient.folio || '—')} · ${escapeHtml(note)}</small></span><span class="home-row-arrow" aria-hidden="true">→</span>`;
      return id === null
        ? `<div class="home-attention-row" role="listitem">${content}</div>`
        : `<button type="button" class="home-attention-row" role="listitem" onclick="openDashboardPatient(${id})">${content}</button>`;
    }).join('')
    : '<p class="home-status">No hay pendientes de atención.</p>';
  document.getElementById('homeAttentionPatients').innerHTML = attentionList;
}

function dashboardNumericId(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^[1-9]\d*$/.test(value))) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function openDashboardAppointment(id) {
  const validId = dashboardNumericId(id);
  if (validId === null) return;
  document.getElementById('agendaDate').value = todayISO();
  switchView('agenda');
  selectCita(validId);
}

async function openDashboardPatient(id) {
  const validId = dashboardNumericId(id);
  if (validId === null) return;
  switchView('patients');
  await selectPatient(validId);
}

function scheduleRecallAppointment(id) {
  const validId = dashboardNumericId(id);
  if (validId === null) return;
  const patient = (dashboardSummaryCache && Array.isArray(dashboardSummaryCache.recallPatients)
    ? dashboardSummaryCache.recallPatients : []).find((item) => dashboardNumericId(item && item.id) === validId);
  if (!patient) return;
  switchView('agenda');
  clearCitaForm();
  const linked = patientsCacheForDatalist.find((item) => dashboardNumericId(item.id) === validId);
  if (linked) {
    citaSelectedPatientId = validId;
    setVal('citaPaciente', `${linked.nombre} (Folio ${linked.folio})`);
  } else {
    citaSelectedPatientId = null;
    setVal('citaPaciente', patient.nombre || '');
  }
  document.getElementById('citaTitulo').focus();
}

function logout() {
  setScreenLocked(false);
  window.clearTimeout(activityLockTimer);
  closeAddUserModal();
  closeTrashModal();
  ['newUserPassword', 'newUserSecretAnswer'].forEach((id) => setVal(id, ''));
  document.getElementById('screen-app').classList.remove('active');
  document.getElementById('screen-login').classList.add('active');
  document.getElementById('loginPassword').value = '';
  backToUserPick();
  selectedLoginUsername = null;
}

function configureAutoLock() {
  window.clearTimeout(activityLockTimer);
  const minutes = Number(currentSettings && currentSettings.autoLockMinutes);
  if ([5, 10, 15].includes(minutes)) resetAutoLockTimer();
}
function resetAutoLockTimer() {
  window.clearTimeout(activityLockTimer);
  const minutes = Number(currentSettings && currentSettings.autoLockMinutes);
  if (!selectedLoginUsername || ![5, 10, 15].includes(minutes)
      || !document.getElementById('screen-app').classList.contains('active')
      || !document.getElementById('screenLockOverlay').classList.contains('hidden')) return;
  activityLockTimer = window.setTimeout(() => setScreenLocked(true), minutes * 60 * 1000);
}
function setScreenLocked(locked) {
  const overlay = document.getElementById('screenLockOverlay');
  overlay.classList.toggle('hidden', !locked);
  const protectedElements = [
    ...document.querySelectorAll('#screen-app > .topbar, #screen-app > .arc-divider, #screen-app > .body-wrap'),
    document.getElementById('addUserModal'),
    document.getElementById('trashModal'),
  ].filter(Boolean);
  protectedElements.forEach((element) => {
    element.inert = locked;
    element.setAttribute('aria-hidden', String(locked));
  });
  if (locked) {
    window.clearTimeout(activityLockTimer);
    document.getElementById('screenLockUserLabel').textContent = `Usuario: ${currentUserLabel}`;
    document.getElementById('screenLockPassword').value = '';
    document.getElementById('screenLockError').classList.add('hidden');
    window.setTimeout(() => document.getElementById('screenLockPassword').focus(), 0);
  } else {
    document.getElementById('screenLockPassword').value = '';
    if (document.getElementById('screen-app').classList.contains('active')) resetAutoLockTimer();
  }
}
async function unlockScreen(event) {
  event.preventDefault();
  const passwordInput = document.getElementById('screenLockPassword');
  const password = passwordInput.value;
  passwordInput.value = '';
  const result = await api.login(selectedLoginUsername, password);
  if (!result.ok) {
    const error = document.getElementById('screenLockError');
    error.textContent = result.error;
    error.classList.remove('hidden');
    passwordInput.focus();
    return;
  }
  currentSettings = result.data;
  setScreenLocked(false);
}
function switchUserFromLock() {
  if (!window.confirm('Cambiar de usuario descartará los cambios clínicos y de cita que aún no se hayan guardado. ¿Continuar?')) return;
  clearForm(false);
  clearCitaForm();
  logout();
}

/* =========================================================================
   LISTA DE PACIENTES (sidebar)
   ========================================================================= */
async function refreshPatientList(query) {
  const res = await api.listPatients(query || '');
  const list = document.getElementById('patientList');
  if (!res.ok || res.data.length === 0) {
    list.innerHTML = '<div class="empty-sessions">Sin pacientes registrados aún.</div>';
    return;
  }
  list.innerHTML = res.data
    .map(
      (p) => `
      <div class="patient-item ${p.id === currentPatientId ? 'active' : ''}" onclick="selectPatient(${p.id})">
        <div class="dot">${initials(p.nombre)}</div>
        <div class="patient-item-copy">
          <div class="pi-name">${escapeHtml(p.nombre)}</div>
          <div class="pi-meta">Folio ${p.folio} · ${escapeHtml(p.tratamiento || 'Sin tratamiento asignado')}</div>
        </div>
        <div class="patient-item-indicators">
          ${p.hasVitalRisk ? '<span class="patient-indicator risk" title="Riesgo vital registrado" aria-label="Riesgo vital"></span>' : ''}
          ${p.missingConsent || p.needsHistoryReview ? `<span class="patient-indicator review" title="${[p.missingConsent ? 'Falta consentimiento' : '', p.needsHistoryReview ? 'Revisar historia médica' : ''].filter(Boolean).join(' · ')}" aria-label="Requiere revisión o consentimiento"></span>` : ''}
          ${p.hasPendingBalance ? '<span class="patient-indicator balance" title="Saldo pendiente" aria-label="Saldo pendiente">$</span>' : ''}
        </div>
      </div>`
    )
    .join('');
}
function initials(n) {
  return n.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
}

/* =========================================================================
   SELECCIONAR / CARGAR PACIENTE
   ========================================================================= */
async function selectPatient(id) {
  const res = await api.getPatient(id);
  if (!res.ok || !res.data) return showFormBanner('No se pudo cargar el paciente.', true);
  const p = res.data;

  currentPatientId = p.id;
  stagedPatientPhotos = [];
  switchPatientTab('general');
  document.getElementById('rTitleName').textContent = p.nombre;
  document.getElementById('rFolio').textContent = 'FOLIO ' + p.folio;
  document.getElementById('rMeta').textContent = 'Registrado el ' + fmtDate(p.createdAt);

  setVal('fNombre', p.nombre);
  setVal('fFechaNacimiento', p.fechaNacimiento);
  setVal('fTelefono', p.telefono);
  setVal('fNacionalidad', p.nacionalidad);
  setVal('fDomicilio', p.domicilio);
  setVal('fPadecimientos', p.padecimientos);
  setVal('fTratamiento', p.tratamiento);
  setVal('fDuracion', p.duracionEstimada);
  setVal('fMotivo', p.motivo);
  loadClinicalFields(p);
  document.getElementById('fCosto').value = Number(p.costoTotal || 0).toFixed(2);
  document.getElementById('fAnticipo').value = Number(p.anticipo || 0).toFixed(2);

  selectedTeeth = new Set(p.dientesPlan || []);
  manualTreated = new Set(p.dientesTratadosManual || []);
  sessions = (p.sessions || []).map((s) => ({ ...s, status: 'saved' }));

  renderChips();
  renderSessions();
  recalcFinance();
  refreshToothStates();
  renderPhotoGallery('patientPhotoGallery', 'patient', p.id, p.fotos || []);

  isLocked = true;
  setLock(true);
  setPatientDirty(false);

  hideFormBanner();
  document.querySelectorAll('.patient-item').forEach((x) => x.classList.remove('active'));
  await refreshPatientList(document.getElementById('searchInput').value);
}

function clearForm(markNewAsDirty = true) {
  currentPatientId = null;
  stagedPatientPhotos = [];
  switchPatientTab('general');
  document.getElementById('rTitleName').textContent = 'Nuevo paciente';
  document.getElementById('rFolio').textContent = 'FOLIO —';
  document.getElementById('rMeta').textContent = '';

  ['fNombre', 'fFechaNacimiento', 'fTelefono', 'fNacionalidad', 'fDomicilio',
   'fPadecimientos', 'fTratamiento', 'fDuracion', 'fMotivo'].forEach((id) => setVal(id, ''));
  loadClinicalFields({});
  document.getElementById('fCosto').value = '0.00';
  document.getElementById('fAnticipo').value = '0.00';

  selectedTeeth = new Set();
  manualTreated = new Set();
  sessions = [];
  renderChips();
  renderSessions();
  recalcFinance();
  refreshToothStates();
  renderPhotoGallery('patientPhotoGallery', 'patient', null, []);

  isLocked = false;
  setLock(false); // paciente nuevo: todo editable hasta el primer guardado
  setPatientDirty(markNewAsDirty);
  hideFormBanner();
  document.getElementById('saveStatus').textContent = '';
  document.querySelectorAll('.patient-item').forEach((x) => x.classList.remove('active'));
}

/* =========================================================================
   GUARDAR / CANCELAR / ELIMINAR (datos generales del paciente)
   ========================================================================= */
function collectPatientPayload() {
  return {
    id: currentPatientId || undefined,
    nombre: val('fNombre'),
    fechaNacimiento: val('fFechaNacimiento'),
    telefono: val('fTelefono'),
    nacionalidad: val('fNacionalidad'),
    domicilio: val('fDomicilio'),
    padecimientos: val('fPadecimientos'),
    tratamiento: val('fTratamiento'),
    duracionEstimada: val('fDuracion'),
    motivo: val('fMotivo'),
    costoTotal: parseMoney(document.getElementById('fCosto').value),
    anticipo: parseMoney(document.getElementById('fAnticipo').value),
    dientesPlan: selectedTeethArr(),
    dientesTratadosManual: Array.from(manualTreated).sort((a, b) => a - b),
    ...collectClinicalFields(),
  };
}

async function saveGeneral() {
  const payload = collectPatientPayload();
  const res = await api.upsertPatient(payload);
  if (!res.ok) { showFormBanner(res.error, true); return false; }

  const wasNew = !currentPatientId;
  currentPatientId = res.data.id;
  loadClinicalFields(res.data);
  document.getElementById('rFolio').textContent = 'FOLIO ' + res.data.folio;
  document.getElementById('rMeta').textContent = 'Registrado el ' + fmtDate(res.data.createdAt);
  document.getElementById('saveStatus').textContent =
    'Guardado justo ahora' + (wasNew ? ' · nuevo folio asignado' : ' · expediente actualizado');
  let photoSaveError = '';
  if (stagedPatientPhotos.length) {
    const stagedSave = await api.addPhotoPaths('patient', currentPatientId, stagedPatientPhotos.map((photo) => ({
      path: photo.path, caption: photo.caption || '',
    })));
    if (stagedSave.ok) stagedPatientPhotos = [];
    else photoSaveError = stagedSave.error || 'No se pudieron guardar los adjuntos.';
  }
  const photosRes = await api.listPhotos('patient', currentPatientId);
  renderPhotoGallery('patientPhotoGallery', 'patient', currentPatientId, photosRes.ok ? photosRes.data : []);

  isLocked = true;
  setLock(true);
  setPatientDirty(stagedPatientPhotos.length > 0);
  if (photoSaveError) showFormBanner(`El expediente se guardó, pero ${photoSaveError} Los archivos siguen pendientes; vuelve a pulsar Guardar.`, true);
  else {
    showSaveToast(wasNew ? 'Paciente guardado.' : 'Cambios guardados.');
    hideFormBanner();
  }
  await refreshPatientList(document.getElementById('searchInput').value);
  await refreshTrashButton();
  await loadPatientDatalist();
  // vuelve a marcar el paciente activo en la lista
  document.querySelectorAll('.patient-item').forEach((el) => {
    if (el.querySelector('.pi-name').textContent === res.data.nombre) el.classList.add('active');
  });
  return true;
}

async function cancelChanges() {
  stagedPatientPhotos = [];
  if (currentPatientId) {
    await selectPatient(currentPatientId); // descarta cambios locales, recarga del servidor
    document.getElementById('saveStatus').textContent = '';
  } else {
    clearForm(false);
  }
  showSaveToast('Cambios descartados.');
}

async function deletePatientHandler() {
  if (!currentPatientId) return showFormBanner('No hay ningún paciente guardado que eliminar.', true);
  const res = await api.deletePatient(currentPatientId, selectedLoginUsername);
  if (!res.ok) return showFormBanner(res.error, true);
  if (!res.data.deleted) return; // el usuario canceló el diálogo de confirmación
  clearForm(false);
  await refreshPatientList();
  await refreshTrashButton();
}

/* =========================================================================
   DINERO
   ========================================================================= */
function parseMoney(s) { return parseFloat((s || '0').toString().replace(/[^0-9.]/g, '')) || 0; }
function fmtMoney(n) { return '$' + Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function anticipoVal() { return parseMoney(document.getElementById('fAnticipo').value); }
function costoVal() { return parseMoney(document.getElementById('fCosto').value); }

function recalcFinance() {
  const pagadoSesiones = sessions.filter((s) => s.status === 'saved').reduce((a, s) => a + (s.abono || 0), 0);
  const pagado = anticipoVal() + pagadoSesiones;
  const restante = costoVal() - pagado;
  document.getElementById('fPagado').textContent = fmtMoney(pagado);
  document.getElementById('fRestante').textContent = fmtMoney(restante);
  document.getElementById('tabFinanceTotal').textContent = fmtMoney(costoVal());
  document.getElementById('tabFinanceDeposit').textContent = fmtMoney(anticipoVal());
  document.getElementById('tabFinancePaid').textContent = fmtMoney(pagado);
  document.getElementById('tabFinanceRemaining').textContent = fmtMoney(restante);
}

/* =========================================================================
   ODONTOGRAMA
   ========================================================================= */
const UPPER_FDI = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
const LOWER_FDI = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

function sessionTreatedSet() {
  const set = new Set();
  sessions.filter((s) => s.status === 'saved').forEach((s) => (s.dientesAtendidos || []).forEach((t) => set.add(t)));
  return set;
}
function treatedTeethSet() {
  return new Set([...sessionTreatedSet(), ...manualTreated]);
}
function refreshToothStates() {
  const treated = treatedTeethSet();
  document.querySelectorAll('.odontogram-tooth').forEach((tooth) => {
    const num = Number(tooth.dataset.tooth);
    tooth.classList.toggle('treated', treated.has(num));
    tooth.classList.toggle('planned', !treated.has(num) && selectedTeeth.has(num));
  });
  document.querySelectorAll('.tooth-btn').forEach((btn) => {
    const num = parseInt(btn.dataset.tooth, 10);
    btn.classList.remove('planned', 'treated');
    if (treated.has(num)) btn.classList.add('treated');
    else if (selectedTeeth.has(num)) btn.classList.add('planned');
  });
}
function buildArch(containerId, arr, cy, flip) {
  const container = document.getElementById(containerId);
  container.querySelectorAll('.tooth-btn').forEach((b) => b.remove());
  const cx = 280, rx = 250, ry = 100, n = arr.length;
  arr.forEach((num, i) => {
    const angle = 160 - (140 / (n - 1)) * i;
    const rad = (angle * Math.PI) / 180;
    const x = cx + rx * Math.cos(rad);
    const y = flip ? cy + ry * Math.sin(rad) : cy - ry * Math.sin(rad);
    const btn = document.createElement('div');
    btn.className = 'tooth-btn';
    btn.textContent = num;
    btn.style.left = x + 'px';
    btn.style.top = y + 'px';
    btn.dataset.tooth = num;
    btn.onclick = () => toggleTooth(num);
    container.appendChild(btn);
  });
}
function setPaintMode(mode) {
  paintMode = mode;
  document.getElementById('legendPlanned').classList.toggle('active', mode === 'plan');
  document.getElementById('legendTreated').classList.toggle('active', mode === 'tratado');
  document.getElementById('paintModeHint').textContent =
    mode === 'plan'
      ? 'Modo activo: marcar dientes en el plan — haz clic en un diente para agregarlo o quitarlo.'
      : 'Modo activo: marcar dientes como tratados a mano — útil para antecedentes previos a este sistema. Los que vengan de una sesión guardada no se pueden desmarcar aquí.';
}
function toggleTooth(num) {
  if (sessionTreatedSet().has(num)) return; // viene de una sesión guardada: no se edita desde el diagrama
  if (paintMode === 'tratado') {
    if (manualTreated.has(num)) manualTreated.delete(num);
    else manualTreated.add(num);
  } else {
    if (selectedTeeth.has(num)) selectedTeeth.delete(num);
    else selectedTeeth.add(num);
  }
  renderChips();
  renderSessions();
  refreshToothStates();
}
function selectedTeethArr() { return Array.from(selectedTeeth).sort((a, b) => a - b); }
function renderChips() {
  const wrap = document.getElementById('teethChips');
  const arr = selectedTeethArr();
  if (arr.length === 0) {
    wrap.innerHTML = '<span class="chip-empty">Sin dientes en el plan legacy; agrega hallazgos desde el odontograma.</span>';
    return;
  }
  wrap.innerHTML = arr.map((n) => `<span class="chip">${n}<button onclick="removeTooth(${n})">✕</button></span>`).join('');
}
function removeTooth(num) {
  selectedTeeth.delete(num);
  markPatientDirty();
  renderChips();
  renderSessions();
  refreshToothStates();
}

/* =========================================================================
   SESIONES
   ========================================================================= */
function renderSessions() {
  const list = document.getElementById('sessionsList');
  if (sessions.length === 0) {
    list.innerHTML = '<div class="empty-sessions">Aún no hay sesiones registradas para este paciente. Usa "Agregar sesión" para capturar la primera.</div>';
    return;
  }
  const costo = costoVal();
  list.innerHTML = sessions
    .map((s, i) => {
      const before = anticipoVal() + sessions.filter((x, j) => j < i && x.status === 'saved').reduce((a, x) => a + (x.abono || 0), 0);
      const isDraft = s.status === 'draft';
      const planTeeth = Array.from(new Set([...selectedTeeth, ...odontogramFindings.map((finding) => Number(finding.tooth))]))
        .sort((a, b) => a - b);
      const teethHtml = planTeeth.length
        ? planTeeth.map((t) => `<span class="session-tooth-chip ${(s.dientesAtendidos || []).includes(t) ? 'on' : ''}" onclick="toggleSessionTooth(${i},${t})">${t}</span>`).join('')
        : '<span class="chip-empty">Selecciona primero los dientes del plan, arriba</span>';
      return `
      <div class="session-card ${isDraft ? 'draft' : ''}">
        <div class="session-head">
          <div class="session-title">
            <span class="session-num">Sesión ${s.numero}</span>
            <span class="session-date mono">${s.fecha || ''}</span>
          </div>
          <span class="status-pill ${isDraft ? 'draft' : 'saved'}">${isDraft ? 'Borrador' : 'Guardada'}</span>
        </div>
        <div class="session-teeth">${teethHtml}</div>
        ${isDraft ? `<div class="session-template-row"><div class="field-block">
          <label for="sessionTemplate-${i}">Plantilla de nota (se agrega al texto actual)</label>
          <select id="sessionTemplate-${i}"><option value="">Selecciona una plantilla…</option>
            ${window.clinicalConfig.sessionNoteTemplates.map((template) => `<option value="${template.id}">${escapeHtml(template.label)}</option>`).join('')}</select>
        </div><button type="button" class="btn btn-ghost btn-sm" onclick="appendSessionTemplate(${i})">Agregar plantilla</button></div>` : ''}
        <div class="session-treat">
          <textarea ${isDraft ? '' : 'readonly'} placeholder="¿Qué se realizó en esta sesión?" oninput="sessions[${i}].tratamientoSesion=this.value">${escapeHtml(s.tratamientoSesion || '')}</textarea>
        </div>
        <div class="session-finance">
          <div class="fcell"><div class="fc-label">Costo total</div><div class="fc-val mono">${fmtMoney(costo)}</div></div>
          <div class="fcell"><div class="fc-label">Pagado antes</div><div class="fc-val mono">${fmtMoney(before)}</div></div>
          <div class="fcell editable"><div class="fc-label">Abono esta sesión</div>${
            isDraft
              ? `<input class="mono" value="${s.abono ? Number(s.abono).toFixed(2) : ''}" placeholder="0.00" onchange="updateAbono(${i}, this.value)">`
              : `<div class="fc-val mono">${fmtMoney(s.abono)}</div>`
          }</div>
          <div class="fcell"><div class="fc-label">Restante después</div><div class="fc-val mono">${fmtMoney(costo - (before + (s.abono || 0)))}</div></div>
        </div>
        <div class="session-actions">
          ${isDraft
            ? `<button class="btn btn-ghost btn-sm" onclick="cancelSession(${i})">Cancelar</button>
               <button class="btn btn-save btn-sm" onclick="saveSession(${i})">Guardar sesión</button>`
            : `<button class="btn btn-ghost btn-sm" onclick="editSession(${i})">Editar</button>
               <button class="btn btn-danger btn-sm" onclick="deleteSessionHandler(${i})">Eliminar</button>`
          }
        </div>
      </div>`;
    })
    .join('');
}
function appendSessionTemplate(index) {
  const session = sessions[index];
  if (!session || session.status !== 'draft') return;
  const selectedId = document.getElementById(`sessionTemplate-${index}`).value;
  const template = window.clinicalConfig.sessionNoteTemplates.find((entry) => entry.id === selectedId);
  if (!template) return;
  const current = session.tratamientoSesion || '';
  session.tratamientoSesion = current ? `${current.replace(/\s+$/, '')}\n\n--- ${template.label} ---\n${template.body}` : `${template.label}\n${template.body}`;
  renderSessions();
  markPatientDirty();
  const editor = document.querySelectorAll('.session-card textarea')[index];
  if (editor) { editor.focus(); editor.setSelectionRange(editor.value.length, editor.value.length); }
}
function toggleSessionTooth(i, t) {
  if (sessions[i].status !== 'draft') return;
  sessions[i].dientesAtendidos = sessions[i].dientesAtendidos || [];
  const idx = sessions[i].dientesAtendidos.indexOf(t);
  if (idx > -1) sessions[i].dientesAtendidos.splice(idx, 1);
  else sessions[i].dientesAtendidos.push(t);
  renderSessions();
}
function updateAbono(i, value) {
  sessions[i].abono = parseMoney(value);
  renderSessions();
  recalcFinance();
}
function addSessionDraft() {
  if (!currentPatientId) {
    showFormBanner('Guarda primero los datos del paciente antes de agregar una sesión.', true);
    return;
  }
  sessions.push({
    id: null,
    numero: sessions.length + 1,
    fecha: new Date().toISOString().slice(0, 10),
    status: 'draft',
    tratamientoSesion: '',
    dientesAtendidos: [],
    abono: 0,
  });
  renderSessions();
}
async function saveSession(i) {
  const s = sessions[i];
  if (!s.tratamientoSesion || !s.tratamientoSesion.trim()) {
    return showFormBanner('Describe qué se realizó en la sesión antes de guardarla.', true);
  }
  const payload = { tratamientoSesion: s.tratamientoSesion, dientesAtendidos: s.dientesAtendidos, abono: s.abono };
  const res = s.id ? await api.updateSession(s.id, payload) : await api.addSession(currentPatientId, payload);
  if (!res.ok) return showFormBanner(res.error, true);

  const saved = res.data.session;
  sessions[i] = { ...saved, status: 'saved' };
  hideFormBanner();
  renderSessions();
  recalcFinance();
  refreshToothStates();
  await refreshPatientList(document.getElementById('searchInput').value);
}
function cancelSession(i) {
  const s = sessions[i];
  if (s.id) { s.status = 'saved'; } // era una sesión guardada que se estaba editando: descarta cambios locales
  else { sessions.splice(i, 1); sessions.forEach((x, j) => (x.numero = j + 1)); }
  renderSessions();
  recalcFinance();
  refreshToothStates();
}
function editSession(i) {
  sessions[i].status = 'draft';
  renderSessions();
  refreshToothStates();
}
async function deleteSessionHandler(i) {
  const s = sessions[i];
  if (!s.id) return;
  const res = await api.deleteSession(s.id);
  if (!res.ok) return showFormBanner(res.error, true);
  sessions.splice(i, 1);
  sessions.forEach((x, j) => (x.numero = j + 1));
  renderSessions();
  recalcFinance();
  refreshToothStates();
  await refreshPatientList(document.getElementById('searchInput').value);
}

/* =========================================================================
   FOTOS / RADIOGRAFÍAS (compartido entre paciente y cita)
   ========================================================================= */
function photoMime(photo) {
  if (photo.mimeType) return photo.mimeType;
  const ext = String(photo.fileExt || photo.originalName || photo.storedName || '').split('.').pop().toLowerCase();
  return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', pdf: 'application/pdf', dcm: 'application/dicom' })[ext] || '';
}
function photoHasBrowserPreview(photo) {
  const mimeType = photoMime(photo);
  const extension = String(photo.fileExt || photo.originalName || photo.storedName || '').split('.').pop().toLowerCase();
  return mimeType.startsWith('image/') && !['tif', 'tiff'].includes(extension);
}
function photoOriginBadge(photo) {
  if (photo.origin !== 'cita') return '';
  const date = photo.sourceCitaFecha ? fmtDate(photo.sourceCitaFecha) : 'sin fecha';
  return `<span class="photo-origin-badge">Cita · ${escapeHtml(date)}</span>`;
}
function renderPhotoGallery(containerId, ownerType, ownerId, photos = []) {
  const wrap = document.getElementById(containerId);
  const staged = ownerType === 'patient' ? stagedPatientPhotos : stagedCitaPhotos;
  wrap.dataset.photoGallery = ownerType;
  const persistedHtml = photos.map((photo) => {
    const mimeType = photoMime(photo);
    const isImage = photoHasBrowserPreview(photo);
    const caption = photo.caption ? `<span class="photo-caption">${escapeHtml(photo.caption)}</span>` : '';
    const removeButton = photo.origin === 'cita' ? '' :
      `<button class="photo-del" type="button" title="Eliminar adjunto" aria-label="Eliminar ${escapeHtml(photo.originalName || 'adjunto')}" onclick="deletePhotoHandler(${photo.id}, '${ownerType}', ${ownerId})">×</button>`;
    if (isImage) {
      return `<div class="photo-card" data-photo-id="${photo.id}">
        <button class="photo-preview-button" type="button" onclick="openPhotoLightbox(${photo.id}, '${ownerType}')" aria-label="Ampliar ${escapeHtml(photo.originalName || 'imagen')}">
          <img data-photo-id="${photo.id}" alt="${escapeHtml(photo.originalName || 'Adjunto clínico')}">
          ${photoOriginBadge(photo)}
        </button>${removeButton}<span class="photo-name" title="${escapeHtml(photo.originalName || '')}">${escapeHtml(photo.originalName || 'Imagen')}</span>${caption}
      </div>`;
    }
    return `<div class="photo-card photo-file-card" data-photo-id="${photo.id}">
      <button class="photo-file-open" type="button" onclick="openPhotoExternal(${photo.id}, '${ownerType}')" aria-label="Abrir ${escapeHtml(photo.originalName || 'documento')}">
        <span class="photo-file-icon" aria-hidden="true">${mimeType === 'application/pdf' ? 'PDF' : mimeType === 'application/dicom' ? 'DCM' : 'TIF'}</span>
        <span class="photo-name" title="${escapeHtml(photo.originalName || '')}">${escapeHtml(photo.originalName || 'Adjunto')}</span>
        ${photoOriginBadge(photo)}
      </button>${removeButton}${caption}
    </div>`;
  }).join('');
  const stagedHtml = staged.map((photo, index) => {
    const isImage = photoHasBrowserPreview(photo);
    return `<div class="photo-card photo-staged">
      ${isImage && photo.previewDataUrl
        ? `<button class="photo-preview-button" type="button" onclick="openStagedPhotoLightbox('${ownerType}', ${index})" aria-label="Ampliar ${escapeHtml(photo.originalName)}"><img src="${photo.previewDataUrl}" alt="${escapeHtml(photo.originalName)}"></button>`
        : `<div class="photo-file-icon" aria-hidden="true">${photo.mimeType === 'application/pdf' ? 'PDF' : photo.mimeType === 'application/dicom' ? 'DCM' : 'TIF'}</div>`}
      <button class="photo-del" type="button" title="Quitar adjunto pendiente" aria-label="Quitar ${escapeHtml(photo.originalName)}" onclick="removeStagedPhoto('${ownerType}', ${index})">×</button>
      <span class="photo-name" title="${escapeHtml(photo.originalName)}">${escapeHtml(photo.originalName)}</span><span class="photo-pending-label">Pendiente de guardar</span>
    </div>`;
  }).join('');
  const html = `${persistedHtml}${stagedHtml}
    <button class="photo-add-tile" type="button" onclick="addPhotosHandler('${ownerType}', ${ownerId || 'null'})">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
      <span>+ Agregar imagen / Rx / PDF</span>
    </button>
    <div class="photo-dropzone" tabindex="0" role="button" aria-label="Arrastra aquí imágenes, radiografías o documentos">
      Arrastra aquí imagen, Rx, PDF, TIFF o DCM
    </div>
    <span class="photo-empty-note${!ownerId && !staged.length ? '' : ' hidden'}">Los archivos se vincularán al expediente al guardarlo.</span>
    <span class="photo-status" data-photo-status role="status" aria-live="polite"></span>`;
  wrap.innerHTML = html;
  // Thumbnails are loaded by attachment id so file contents never enter persistent patient data.
  photos.forEach((p) => {
    api.getPhotoDataUrl(p.id).then((res) => {
      if (res.ok) {
        const img = wrap.querySelector('img[data-photo-id="' + p.id + '"]');
        if (img) img.src = res.data;
      }
    });
  });
}
function setPhotoStatus(ownerType, message, isError = false) {
  const containerId = ownerType === 'patient' ? 'patientPhotoGallery' : 'citaPhotoGallery';
  const status = document.querySelector(`#${containerId} [data-photo-status]`);
  if (!status) return;
  status.textContent = message;
  status.classList.toggle('is-error', isError);
}
async function applyPhotoAddResult(ownerType, ownerId, result) {
  if (result && result.staged) {
    const staged = ownerType === 'patient' ? stagedPatientPhotos : stagedCitaPhotos;
    staged.push(...result.files);
    if (ownerType === 'patient') markPatientDirty();
    renderPhotoGallery(ownerType === 'patient' ? 'patientPhotoGallery' : 'citaPhotoGallery', ownerType, ownerId, ownerType === 'patient' ? (currentPatientId ? (await api.listPhotos(ownerType, currentPatientId)).data || [] : []) : citaPhotosCache);
    setPhotoStatus(ownerType, `${result.files.length} archivo(s) listos para guardar con el registro.`);
    return;
  }
  const refreshed = ownerId ? await api.listPhotos(ownerType, ownerId) : null;
  const photos = refreshed && refreshed.ok ? refreshed.data : [];
  if (ownerType === 'patient') renderPhotoGallery('patientPhotoGallery', ownerType, ownerId, photos);
  else { citaPhotosCache = photos; renderPhotoGallery('citaPhotoGallery', ownerType, ownerId, photos); }
  setPhotoStatus(ownerType, `${Array.isArray(result) ? result.length : 0} archivo(s) agregado(s).`);
}
async function addPhotosHandler(ownerType, ownerId) {
  const res = await api.addPhotos(ownerType, ownerId);
  if (!res.ok) return setPhotoStatus(ownerType, res.error || 'No se pudieron agregar los adjuntos.', true);
  if (res.data && res.data.canceled) return;
  await applyPhotoAddResult(ownerType, ownerId, res.data);
}
async function addDroppedPhotos(ownerType, ownerId, files) {
  const paths = Array.from(files || []).map((file) => file.path).filter(Boolean);
  if (!paths.length) return setPhotoStatus(ownerType, 'No se pudieron leer las rutas de los archivos arrastrados.', true);
  const res = await api.addPhotoPaths(ownerType, ownerId, paths);
  if (!res.ok) return setPhotoStatus(ownerType, res.error || 'No se pudieron agregar los adjuntos.', true);
  await applyPhotoAddResult(ownerType, ownerId, res.data);
}
function removeStagedPhoto(ownerType, index) {
  const staged = ownerType === 'patient' ? stagedPatientPhotos : stagedCitaPhotos;
  staged.splice(index, 1);
  if (ownerType === 'patient') markPatientDirty();
  const ownerId = ownerType === 'patient' ? currentPatientId : currentCitaId;
  if (ownerType === 'patient' && currentPatientId) {
    api.listPhotos('patient', currentPatientId).then((res) => renderPhotoGallery('patientPhotoGallery', 'patient', currentPatientId, res.ok ? res.data : []));
  } else renderPhotoGallery(ownerType === 'patient' ? 'patientPhotoGallery' : 'citaPhotoGallery', ownerType, ownerId, ownerType === 'patient' ? [] : citaPhotosCache);
}
async function openPhotoExternal(photoId, ownerType = 'patient') {
  const res = await api.openPhotoExternal(photoId);
  if (!res.ok) setPhotoStatus(ownerType, res.error || 'No se pudo abrir el archivo.', true);
}
async function openPhotoLightbox(photoId, ownerType = 'patient') {
  const result = await api.getPhotoDataUrl(photoId);
  if (!result.ok || !result.data) return setPhotoStatus(ownerType, result.error || 'No se pudo cargar la imagen.', true);
  showPhotoLightbox(result.data, 'Radiografía o imagen clínica');
}
function openStagedPhotoLightbox(ownerType, index) {
  const photo = (ownerType === 'patient' ? stagedPatientPhotos : stagedCitaPhotos)[index];
  if (photo && photo.previewDataUrl) showPhotoLightbox(photo.previewDataUrl, photo.originalName);
}
function showPhotoLightbox(src, alt) {
  const overlay = document.getElementById('photoLightbox');
  photoLightboxReturnFocus = document.activeElement;
  const image = document.getElementById('photoLightboxImage');
  image.src = src;
  image.alt = alt || 'Imagen clínica';
  document.getElementById('photoLightboxTitle').textContent = alt || 'Imagen clínica';
  document.getElementById('photoLightboxZoom').value = '1';
  document.getElementById('photoLightboxBrightness').value = '100';
  document.getElementById('photoLightboxContrast').value = '100';
  updatePhotoLightboxFilters();
  overlay.classList.remove('hidden');
  document.getElementById('photoLightboxClose').focus();
}
function updatePhotoLightboxFilters() {
  const image = document.getElementById('photoLightboxImage');
  image.style.transform = `scale(${document.getElementById('photoLightboxZoom').value})`;
  image.style.filter = `brightness(${document.getElementById('photoLightboxBrightness').value}%) contrast(${document.getElementById('photoLightboxContrast').value}%)`;
}
function closePhotoLightbox() {
  const overlay = document.getElementById('photoLightbox');
  if (overlay.classList.contains('hidden')) return;
  overlay.classList.add('hidden');
  document.getElementById('photoLightboxImage').src = '';
  if (photoLightboxReturnFocus && photoLightboxReturnFocus.focus) photoLightboxReturnFocus.focus();
}
document.addEventListener('keydown', (event) => {
  const overlay = document.getElementById('photoLightbox');
  if (overlay.classList.contains('hidden')) return;
  if (event.key === 'Escape') {
    closePhotoLightbox();
    return;
  }
  if (event.key !== 'Tab') return;
  const focusable = Array.from(overlay.querySelectorAll('button, input'))
    .filter((element) => !element.disabled);
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});
document.getElementById('photoLightbox').addEventListener('click', (event) => {
  if (event.target.id === 'photoLightbox') closePhotoLightbox();
});
['photoLightboxZoom', 'photoLightboxBrightness', 'photoLightboxContrast'].forEach((id) => {
  document.getElementById(id).addEventListener('input', updatePhotoLightboxFilters);
});
document.addEventListener('dragover', (event) => {
  const gallery = event.target.closest && event.target.closest('[data-photo-gallery]');
  if (!gallery) return;
  event.preventDefault();
  gallery.classList.add('is-dragover');
});
document.addEventListener('dragleave', (event) => {
  const gallery = event.target.closest && event.target.closest('[data-photo-gallery]');
  if (gallery && !gallery.contains(event.relatedTarget)) gallery.classList.remove('is-dragover');
});
document.addEventListener('drop', async (event) => {
  const gallery = event.target.closest && event.target.closest('[data-photo-gallery]');
  if (!gallery) return;
  event.preventDefault();
  gallery.classList.remove('is-dragover');
  const ownerType = gallery.dataset.photoGallery;
  const ownerId = ownerType === 'patient' ? currentPatientId : currentCitaId;
  await addDroppedPhotos(ownerType, ownerId, event.dataTransfer.files);
});
document.addEventListener('click', (event) => {
  const dropzone = event.target.closest && event.target.closest('.photo-dropzone');
  if (!dropzone) return;
  const gallery = dropzone.closest('[data-photo-gallery]');
  const ownerType = gallery.dataset.photoGallery;
  addPhotosHandler(ownerType, ownerType === 'patient' ? currentPatientId : currentCitaId);
});
document.addEventListener('keydown', (event) => {
  if (!['Enter', ' '].includes(event.key) || !event.target.matches('.photo-dropzone')) return;
  event.preventDefault();
  const gallery = event.target.closest('[data-photo-gallery]');
  const ownerType = gallery.dataset.photoGallery;
  addPhotosHandler(ownerType, ownerType === 'patient' ? currentPatientId : currentCitaId);
});
async function deletePhotoHandler(photoId, ownerType, ownerId) {
  const deleted = await api.deletePhoto(photoId);
  if (!deleted.ok) return setPhotoStatus(ownerType, deleted.error || 'No se pudo eliminar el adjunto.', true);
  const photosRes = await api.listPhotos(ownerType, ownerId);
  const photos = photosRes.ok ? photosRes.data : [];
  if (ownerType === 'patient') renderPhotoGallery('patientPhotoGallery', 'patient', ownerId, photos);
  else { citaPhotosCache = photos; renderPhotoGallery('citaPhotoGallery', 'cita', ownerId, photos); }
}

/* =========================================================================
   AGENDA DE CITAS
   ========================================================================= */
let currentCitaId = null;
let citaSelectedPatientId = null;
let citaPhotosCache = [];
let patientsCacheForDatalist = [];

function todayISO() { return new Date().toISOString().slice(0, 10); }

async function loadPatientDatalist() {
  const res = await api.listPatients('');
  if (!res.ok) return;
  patientsCacheForDatalist = res.data;
  document.getElementById('patientDatalist').innerHTML = res.data
    .map((p) => `<option value="${escapeHtml(p.nombre)} (Folio ${p.folio})">`)
    .join('');
}
function onCitaPatientInput() {
  const v = val('citaPaciente');
  const m = v.match(/^(.*) \(Folio (\d+)\)$/);
  if (m) {
    const folio = parseInt(m[2], 10);
    const match = patientsCacheForDatalist.find((p) => p.folio === folio);
    if (match) { citaSelectedPatientId = match.id; return; }
  }
  citaSelectedPatientId = null; // texto libre: paciente sin registrar
}

function agendaShiftDay(delta) {
  const input = document.getElementById('agendaDate');
  const d = new Date((input.value || todayISO()) + 'T00:00:00');
  d.setDate(d.getDate() + delta);
  input.value = d.toISOString().slice(0, 10);
  refreshAgendaList();
}
function agendaDateChanged() { refreshAgendaList(); }

async function refreshAgendaList() {
  const date = document.getElementById('agendaDate').value || todayISO();
  const query = val('agendaSearch');
  const estado = document.getElementById('agendaEstadoFilter').value;
  const res = await api.listCitas({ fechaDesde: date, fechaHasta: date, estado: estado || undefined, query: query || undefined });
  const list = document.getElementById('citasList');
  if (!res.ok || res.data.length === 0) {
    list.innerHTML = '<div class="empty-sessions">Sin citas para este día.</div>';
    return;
  }
  list.innerHTML = res.data
    .map(
      (c) => `
      <div class="cita-item ${c.id === currentCitaId ? 'active' : ''}" onclick="selectCita(${c.id})">
        <span class="ci-time mono">${escapeHtml(c.hora)}</span>
        <div>
          <div class="ci-title">${escapeHtml(c.titulo)}</div>
          <div class="ci-meta">${escapeHtml(c.pacienteNombre || 'Sin paciente')} · <span class="estado-pill ${c.estado}">${c.estado}</span></div>
        </div>
      </div>`
    )
    .join('');
}

function clearCitaForm() {
  currentCitaId = null;
  stagedCitaPhotos = [];
  citaSelectedPatientId = null;
  document.getElementById('citaTitleHeader').textContent = 'Nueva cita';
  document.getElementById('citaMeta').textContent = '';
  document.getElementById('citaDeleteBtn').style.display = 'none';
  setVal('citaTitulo', '');
  document.getElementById('citaEstado').value = 'pendiente';
  document.getElementById('citaFecha').value = document.getElementById('agendaDate').value || todayISO();
  setVal('citaHora', '');
  document.getElementById('citaDuracion').value = 30;
  setVal('citaPaciente', '');
  setVal('citaNotas', '');
  citaPhotosCache = [];
  renderPhotoGallery('citaPhotoGallery', 'cita', null, []);
  hideCitaBanner();
  document.getElementById('citaSaveStatus').textContent = '';
  document.querySelectorAll('.cita-item').forEach((el) => el.classList.remove('active'));
}

async function selectCita(id) {
  const res = await api.getCita(id);
  if (!res.ok || !res.data) return;
  const c = res.data;
  currentCitaId = c.id;
  stagedCitaPhotos = [];
  citaSelectedPatientId = c.patientId;
  document.getElementById('citaTitleHeader').textContent = c.titulo;
  document.getElementById('citaMeta').textContent = 'Creada el ' + fmtDate(c.createdAt);
  document.getElementById('citaDeleteBtn').style.display = '';
  setVal('citaTitulo', c.titulo);
  document.getElementById('citaEstado').value = c.estado;
  document.getElementById('citaFecha').value = c.fecha;
  setVal('citaHora', c.hora);
  document.getElementById('citaDuracion').value = c.duracionMin;
  const linkedPatient = c.patientId ? patientsCacheForDatalist.find((p) => p.id === c.patientId) : null;
  setVal('citaPaciente', linkedPatient ? `${linkedPatient.nombre} (Folio ${linkedPatient.folio})` : c.pacienteNombreLibre);
  setVal('citaNotas', c.notas);
  citaPhotosCache = c.fotos || [];
  renderPhotoGallery('citaPhotoGallery', 'cita', c.id, citaPhotosCache);
  hideCitaBanner();
  document.getElementById('citaSaveStatus').textContent = '';
  await refreshAgendaList();
}

async function saveCita() {
  const titulo = val('citaTitulo');
  const fecha = document.getElementById('citaFecha').value;
  const hora = val('citaHora');
  if (!titulo || !fecha || !hora) return showCitaBanner('Completa al menos título, fecha y hora.', true);

  const payload = {
    titulo, fecha, hora,
    duracionMin: parseInt(document.getElementById('citaDuracion').value, 10) || 30,
    estado: document.getElementById('citaEstado').value,
    notas: val('citaNotas'),
    patientId: citaSelectedPatientId || null,
    pacienteNombreLibre: citaSelectedPatientId ? '' : val('citaPaciente'),
  };

  const res = currentCitaId ? await api.updateCita(currentCitaId, payload) : await api.addCita(payload);
  if (!res.ok) return showCitaBanner(res.error, true);
  currentCitaId = res.data.id;
  document.getElementById('citaDeleteBtn').style.display = '';
  let photoSaveError = '';
  if (stagedCitaPhotos.length) {
    const stagedSave = await api.addPhotoPaths('cita', currentCitaId, stagedCitaPhotos.map((photo) => ({
      path: photo.path, caption: photo.caption || '',
    })));
    if (stagedSave.ok) stagedCitaPhotos = [];
    else photoSaveError = stagedSave.error || 'No se pudieron guardar los adjuntos.';
  }
  const photosRes = await api.listPhotos('cita', currentCitaId);
  citaPhotosCache = photosRes.ok ? photosRes.data : [];
  renderPhotoGallery('citaPhotoGallery', 'cita', currentCitaId, citaPhotosCache);
  document.getElementById('citaSaveStatus').textContent = photoSaveError
    ? `Cita guardada; ${photoSaveError} Los adjuntos siguen pendientes.`
    : 'Cita guardada.';
  if (photoSaveError) setPhotoStatus('cita', photoSaveError, true);
  else hideCitaBanner();
  await refreshAgendaList();
}

async function deleteCitaHandler() {
  if (!currentCitaId) return;
  const res = await api.deleteCita(currentCitaId);
  if (!res.ok) return showCitaBanner(res.error, true);
  if (!res.data.deleted) return;
  clearCitaForm();
  await refreshAgendaList();
}

function showCitaBanner(msg, isError) {
  const el = document.getElementById('citaBanner');
  el.textContent = msg;
  el.className = 'banner ' + (isError ? 'banner-error' : 'banner-info');
}
function hideCitaBanner() {
  document.getElementById('citaBanner').className = 'banner hidden';
}

document.getElementById('view-patients').addEventListener('input', (event) => {
  if (event.target.closest('.main') && !event.target.closest('#sessionsList')) markPatientDirty();
});
document.getElementById('view-patients').addEventListener('change', (event) => {
  if (event.target.closest('.main') && !event.target.closest('#sessionsList')) markPatientDirty();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && event.target.id === 'loginPassword'
      && !document.getElementById('loginPasswordStep').classList.contains('hidden')) {
    event.preventDefault();
    submitLogin();
    return;
  }
  if (!document.getElementById('screen-app').classList.contains('active')
      || !document.getElementById('screenLockOverlay').classList.contains('hidden')) return;
  if (event.ctrlKey && !event.altKey && !event.metaKey) {
    const key = event.key.toLowerCase();
    if (key === 'b') {
      event.preventDefault();
      toggleSidebar();
    } else if (key === 's') {
      event.preventDefault();
      if (document.getElementById('view-agenda').classList.contains('active')) saveCita();
      else saveGeneral();
    } else if (key === 'k') {
      event.preventDefault();
      switchView('patients');
      if (document.getElementById('screen-app').classList.contains('sidebar-collapsed')) toggleSidebar();
      const search = document.getElementById('searchInput');
      search.focus();
      search.select();
    }
  }
  if (!event.ctrlKey && !event.altKey && !event.metaKey
      && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
      && event.target.closest('[role="tab"]')) {
    const buttons = Array.from(document.querySelectorAll('.record-tabs [role="tab"]'));
    const currentIndex = buttons.indexOf(event.target.closest('[role="tab"]'));
    const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : (currentIndex + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
    event.preventDefault();
    buttons[nextIndex].click();
    buttons[nextIndex].focus();
  }
});
['mousemove', 'keydown', 'mousedown', 'touchstart', 'scroll'].forEach((eventName) => {
  document.addEventListener(eventName, () => {
    if (document.getElementById('screenLockOverlay').classList.contains('hidden')) resetAutoLockTimer();
  }, { passive: eventName === 'touchstart' || eventName === 'scroll' });
});

/* =========================================================================
   BLOQUEO DE DATOS GENERALES
   ========================================================================= */
function setLock(locked) {
  document.querySelector('.main').classList.toggle('record-locked', locked);
  document.querySelectorAll('.lockable input:not([type="checkbox"]):not([type="radio"]), .lockable textarea').forEach((el) => (el.readOnly = locked));
  document.querySelectorAll('.lockable select, .lockable input[type="checkbox"], .lockable input[type="radio"], .lockable button, .lockable-btn')
    .forEach((el) => (el.disabled = locked));
  document.getElementById('lockLabel').textContent = locked ? 'Editar datos generales' : 'Bloquear edición';
  document.getElementById('lockNote').style.display = locked ? 'flex' : 'none';
}
function toggleLock() {
  isLocked = !isLocked;
  setLock(isLocked);
}

/* =========================================================================
   EXPORTACIÓN
   ========================================================================= */
function toggleExportMenu(evt) {
  if (evt) evt.stopPropagation();
  document.getElementById('exportMenu').classList.toggle('hidden');
}
document.addEventListener('click', (evt) => {
  const dd = document.getElementById('exportDropdown');
  if (dd && !dd.contains(evt.target)) document.getElementById('exportMenu').classList.add('hidden');
});

async function exportInvoicePDF() {
  if (!currentPatientId) return showFormBanner('Guarda el paciente antes de exportar su recibo.', true);
  document.getElementById('exportMenu').classList.add('hidden');
  const res = await api.exportPatientInvoicePDF(currentPatientId);
  if (!res.ok) return showFormBanner(res.error, true);
  if (res.data.saved) showFormBanner('Recibo guardado correctamente.', false);
}
async function exportRecordPDF() {
  if (!currentPatientId) return showFormBanner('Guarda el paciente antes de exportar su historia clínica.', true);
  let allowWithoutConsent = false;
  if (!document.getElementById('fConsentAceptado').checked) {
    allowWithoutConsent = window.confirm('El consentimiento no está aceptado. Puedes cancelar para recabarlo o continuar y emitir el PDF indicando que no fue aceptado. ¿Continuar bajo responsabilidad del usuario?');
    if (!allowWithoutConsent) return showFormBanner('Exportación cancelada. Recaba el consentimiento antes de emitir el PDF.', true);
  }
  if (!val('fConsentNombre') && document.getElementById('fConsentAceptado').checked) return showFormBanner('Captura el nombre del paciente o de su tutor/responsable antes de emitir el PDF.', true);
  if (!await saveGeneral()) return;
  document.getElementById('exportMenu').classList.add('hidden');
  const res = await api.exportPatientRecordPDF(currentPatientId, allowWithoutConsent);
  if (!res.ok) return showFormBanner(res.error, true);
  if (res.data.saved) showFormBanner('Historia clínica exportada correctamente.', false);
}

const postOpTemplateText = {
  'Extracción dental': 'Mantenga la gasa con presión firme durante 30 minutos. No enjuague, escupa ni use popote durante las primeras 24 horas. Aplique compresas frías por intervalos y prefiera alimentos suaves y fríos. No fume ni realice esfuerzo físico intenso.',
  Endodoncia: 'Evite masticar con el diente tratado hasta que se coloque la restauración definitiva. Puede haber sensibilidad temporal; siga las indicaciones del odontólogo y comuníquese con la clínica si el dolor aumenta o aparece inflamación.',
  'Implante dental': 'Mantenga limpia la zona con cuidado y siga las instrucciones de higiene indicadas por el odontólogo. Prefiera alimentos suaves, evite fumar y no manipule el sitio quirúrgico. Acuda a sus citas de revisión programadas.',
  'Cirugía oral': 'Descanse el resto del día y evite ejercicio intenso. No enjuague ni escupa vigorosamente durante las primeras 24 horas. Use compresas frías por intervalos y siga las instrucciones de higiene y alimentación entregadas por el odontólogo.',
  'Tratamiento periodontal': 'Cepille con suavidad y siga las instrucciones específicas de higiene de la zona tratada. Evite alimentos irritantes mientras exista sensibilidad y acuda a la cita de seguimiento indicada.',
  'Restauración dental': 'Evite masticar hasta que desaparezca el efecto de la anestesia. Puede presentarse sensibilidad temporal al frío o al calor. Si la molestia persiste, aumenta o la mordida se siente irregular, comuníquese con la clínica.',
};

function todayISODate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function currentPatientDocumentSummary() {
  return {
    name: val('fNombre') || document.getElementById('rTitleName').textContent.trim(),
    folio: document.getElementById('rFolio').textContent.replace(/^FOLIO\s*/i, '').trim() || '—',
    phone: val('fTelefono') || '—',
    treatment: val('fTratamiento') || '—',
  };
}

function fillDocumentPatientSummary(elementId) {
  const summary = currentPatientDocumentSummary();
  const container = document.getElementById(elementId);
  container.replaceChildren();
  [
    ['Paciente', summary.name],
    ['Folio clínico', summary.folio],
    ['Teléfono', summary.phone],
    ['Tratamiento', summary.treatment],
  ].forEach(([label, value]) => {
    const item = document.createElement('div');
    const caption = document.createElement('span');
    const content = document.createElement('strong');
    caption.textContent = label;
    content.textContent = value;
    item.append(caption, content);
    container.appendChild(item);
  });
}

function openDocumentModal(modalId, errorId) {
  if (!currentPatientId) {
    showFormBanner('Guarda el paciente antes de preparar un documento PDF.', true);
    return false;
  }
  document.getElementById('exportMenu').classList.add('hidden');
  document.getElementById(errorId).classList.add('hidden');
  document.getElementById(errorId.replace('Error', 'Status')).classList.add('hidden');
  document.getElementById(modalId).classList.remove('hidden');
  const focusTarget = document.querySelector(`#${modalId} input:not([type="hidden"]), #${modalId} select, #${modalId} textarea`);
  if (focusTarget) focusTarget.focus();
  return true;
}

function openPostOpModal() {
  if (!openDocumentModal('postOpModal', 'postOpError')) return;
  fillDocumentPatientSummary('postOpPatientSummary');
  document.getElementById('postOpDate').value = todayISODate();
  const select = document.getElementById('postOpTemplate');
  const treatment = val('fTratamiento').toLocaleLowerCase('es-MX');
  const match = Array.from(select.options).find((option) =>
    option.value && treatment.includes(option.value.toLocaleLowerCase('es-MX')));
  select.value = match ? match.value : '';
  document.getElementById('postOpText').dataset.templateValue = select.value;
  document.getElementById('postOpText').value = select.value ? postOpTemplateText[select.value] : '';
  document.getElementById('postOpMedications').value = '';
}

function openJustificationModal() {
  if (!openDocumentModal('justificationModal', 'justificationError')) return;
  fillDocumentPatientSummary('justificationPatientSummary');
  document.getElementById('justificationDate').value = todayISODate();
  document.getElementById('justificationTimeIn').value = '';
  document.getElementById('justificationTimeOut').value = '';
  document.getElementById('justificationDestination').value = '';
  document.getElementById('justificationText').value = '';
}

function closeDocumentModal(modalId) {
  document.getElementById(modalId).classList.add('hidden');
  const exportButton = document.querySelector('#exportDropdown > button');
  if (exportButton) exportButton.focus();
}

function setDocumentSubmitting(buttonId, submitting) {
  const button = document.getElementById(buttonId);
  button.disabled = submitting;
  button.textContent = submitting ? 'Generando PDF…' : 'Guardar PDF';
}

function showDocumentStatus(statusId, message) {
  const status = document.getElementById(statusId);
  status.textContent = message;
  status.classList.remove('hidden');
}

async function submitPostOpPDF(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const buttonId = 'postOpSubmitBtn';
  const error = document.getElementById('postOpError');
  error.classList.add('hidden');
  setDocumentSubmitting(buttonId, true);
  try {
    const text = document.getElementById('postOpText').value.trim();
    const medications = document.getElementById('postOpMedications').value.trim();
    if (text.length + medications.length > 1800) {
      showBanner(error, 'El total de indicaciones y medicamentos debe ser de 1800 caracteres o menos para caber en una página.');
      document.getElementById('postOpText').focus();
      return;
    }
    if (medications.split(/\r?\n/).filter((line) => line.trim()).length > 12) {
      showBanner(error, 'La lista de medicamentos no puede tener más de 12 renglones.');
      document.getElementById('postOpMedications').focus();
      return;
    }
    const result = await api.exportPostOpPDF({
      patientId: currentPatientId,
      date: document.getElementById('postOpDate').value,
      template: document.getElementById('postOpTemplate').value,
      text,
      medications,
    });
    if (!result.ok) {
      showBanner(error, result.error || 'No se pudo generar el PDF.');
      return;
    }
    if (result.data && result.data.saved) {
      closeDocumentModal('postOpModal');
      showFormBanner('Indicaciones postoperatorias guardadas correctamente.', false);
    } else {
      showDocumentStatus('postOpStatus', 'Exportación cancelada; no se guardó ningún archivo.');
    }
  } catch (requestError) {
    showBanner(error, requestError.message || 'No se pudo generar el PDF.');
  } finally {
    setDocumentSubmitting(buttonId, false);
  }
}

async function submitJustificationPDF(event) {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const timeIn = document.getElementById('justificationTimeIn').value;
  const timeOut = document.getElementById('justificationTimeOut').value;
  const error = document.getElementById('justificationError');
  error.classList.add('hidden');
  if (timeIn && timeOut && timeOut < timeIn) {
    showBanner(error, 'La hora de salida no puede ser anterior a la hora de entrada.');
    document.getElementById('justificationTimeOut').focus();
    return;
  }
  const buttonId = 'justificationSubmitBtn';
  setDocumentSubmitting(buttonId, true);
  try {
    const result = await api.exportJustificationPDF({
      patientId: currentPatientId,
      date: document.getElementById('justificationDate').value,
      timeIn,
      timeOut,
      destination: document.getElementById('justificationDestination').value.trim(),
      text: document.getElementById('justificationText').value.trim(),
    });
    if (!result.ok) {
      showBanner(error, result.error || 'No se pudo generar el PDF.');
      return;
    }
    if (result.data && result.data.saved) {
      closeDocumentModal('justificationModal');
      showFormBanner('Justificante de asistencia guardado correctamente.', false);
    } else {
      showDocumentStatus('justificationStatus', 'Exportación cancelada; no se guardó ningún archivo.');
    }
  } catch (requestError) {
    showBanner(error, requestError.message || 'No se pudo generar el PDF.');
  } finally {
    setDocumentSubmitting(buttonId, false);
  }
}

document.getElementById('postOpTemplate').addEventListener('change', (event) => {
  const text = document.getElementById('postOpText');
  const previousTemplate = text.dataset.templateValue || '';
  const previousDefault = postOpTemplateText[previousTemplate] || '';
  if (!text.value.trim() || text.value === previousDefault) {
    text.value = postOpTemplateText[event.target.value] || '';
  }
  text.dataset.templateValue = event.target.value;
});

document.addEventListener('click', (event) => {
  if (event.target.classList.contains('modal-overlay')
      && ['postOpModal', 'justificationModal'].includes(event.target.id)) {
    closeDocumentModal(event.target.id);
  }
});

document.addEventListener('keydown', (event) => {
  const modal = document.querySelector('#postOpModal:not(.hidden), #justificationModal:not(.hidden)');
  if (!modal) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeDocumentModal(modal.id);
    return;
  }
  if (event.key !== 'Tab') return;
  const focusable = Array.from(modal.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)'))
    .filter((element) => element.offsetParent !== null);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});

async function exportCSV() {
  const res = await api.exportAllCSV();
  if (!res.ok) return showFormBanner(res.error, true);
  if (res.data.saved) showFormBanner('CSV exportado correctamente.', false);
}


/* =========================================================================
   UTILIDADES
   ========================================================================= */
function val(id) { return document.getElementById(id).value.trim(); }
function setVal(id, v) { document.getElementById(id).value = v || ''; }
function fmtDate(iso) {
  if (!iso) return '';
  try { return new Date(iso).toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' }); }
  catch (e) { return ''; }
}
function escapeHtml(v) {
  return String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
function showBanner(el, msg) {
  el.textContent = msg;
  el.classList.remove('hidden');
}
function showFormBanner(msg, isError) {
  const el = document.getElementById('formBanner');
  el.textContent = msg;
  el.className = 'banner ' + (isError ? 'banner-error' : 'banner-info');
}
function hideFormBanner() {
  document.getElementById('formBanner').className = 'banner hidden';
}

boot();
