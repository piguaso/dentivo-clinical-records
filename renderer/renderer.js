'use strict';

/* =========================================================================
   ESTADO GLOBAL
   ========================================================================= */
let currentSettings = null;
let currentPatientId = null; // null = paciente nuevo, aún no guardado
let selectedTeeth = new Set(); // dientes del plan de tratamiento (editable)
let manualTreated = new Set(); // dientes marcados "tratado" a mano desde el diagrama
let sessions = []; // sesiones del paciente actual (server + borradores locales)
let isLocked = true;
let paintMode = 'plan'; // 'plan' | 'tratado' — qué pinta un clic en el odontograma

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
    if (btn) { btn.innerHTML = icon; btn.title = label; }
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
  const cedula = val('setupCedula');
  const displayName = val('setupDisplayName');
  const username = val('setupUsername');
  const password = val('setupPassword');
  const password2 = val('setupPassword2');
  const secretQuestion = getSetupQuestion();
  const secretAnswer = val('setupSecretAnswer');
  const errBox = document.getElementById('setupError');

  if (!clinicName || !username || !password) {
    return showBanner(errBox, 'Completa al menos el nombre de la clínica, usuario y contraseña.');
  }
  if (password !== password2) return showBanner(errBox, 'Las contraseñas no coinciden.');
  if (!secretQuestion || !secretAnswer) {
    return showBanner(errBox, 'La pregunta y respuesta secreta son obligatorias — se usan para recuperar tu contraseña.');
  }
  const res = await api.setup({
    clinicName, doctorName: clinicName, cedula,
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
  if (!selectedLoginUsername) return;
  const password = val('loginPassword');
  const errBox = document.getElementById('loginError');
  const res = await api.login(selectedLoginUsername, password);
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
  document.getElementById('userLabel').textContent = myLabel;
  document.getElementById('userInitial').textContent = initials(myLabel)[0] || 'U';
  document.getElementById('todayDate').textContent = new Date().toLocaleDateString('es-MX', {
    day: '2-digit', month: 'long', year: 'numeric',
  });

  const logoRes = await api.getLogoDataUrl();
  if (logoRes.ok && logoRes.data) {
    document.getElementById('topbarBrandMark').innerHTML = `<img class="clinic-logo-img" src="${logoRes.data}">`;
  }

  buildArch('archUpper', UPPER_FDI, 125, false);
  buildArch('archLower', LOWER_FDI, 50, true);

  await refreshPatientList();
  await loadPatientDatalist();
  clearForm();

  document.getElementById('agendaDate').value = todayISO();
  switchView('patients');
}

function switchView(view) {
  document.getElementById('view-patients').classList.toggle('active', view === 'patients');
  document.getElementById('view-agenda').classList.toggle('active', view === 'agenda');
  document.getElementById('navPatientsBtn').classList.toggle('active', view === 'patients');
  document.getElementById('navAgendaBtn').classList.toggle('active', view === 'agenda');
  if (view === 'agenda') refreshAgendaList();
}

function logout() {
  document.getElementById('screen-app').classList.remove('active');
  document.getElementById('screen-login').classList.add('active');
  document.getElementById('loginPassword').value = '';
  backToUserPick();
  selectedLoginUsername = null;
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
        <div>
          <div class="pi-name">${escapeHtml(p.nombre)}</div>
          <div class="pi-meta">Folio ${p.folio} · ${escapeHtml(p.tratamiento || 'Sin tratamiento asignado')}</div>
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

  hideFormBanner();
  document.querySelectorAll('.patient-item').forEach((x) => x.classList.remove('active'));
  await refreshPatientList(document.getElementById('searchInput').value);
}

function clearForm() {
  currentPatientId = null;
  document.getElementById('rTitleName').textContent = 'Nuevo paciente';
  document.getElementById('rFolio').textContent = 'FOLIO —';
  document.getElementById('rMeta').textContent = '';

  ['fNombre', 'fFechaNacimiento', 'fTelefono', 'fNacionalidad', 'fDomicilio',
   'fPadecimientos', 'fTratamiento', 'fDuracion', 'fMotivo'].forEach((id) => setVal(id, ''));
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
  };
}

async function saveGeneral() {
  const payload = collectPatientPayload();
  const res = await api.upsertPatient(payload);
  if (!res.ok) return showFormBanner(res.error, true);

  const wasNew = !currentPatientId;
  currentPatientId = res.data.id;
  document.getElementById('rFolio').textContent = 'FOLIO ' + res.data.folio;
  document.getElementById('rMeta').textContent = 'Registrado el ' + fmtDate(res.data.createdAt);
  document.getElementById('saveStatus').textContent =
    'Guardado justo ahora' + (wasNew ? ' · nuevo folio asignado' : ' · expediente actualizado');
  if (wasNew) renderPhotoGallery('patientPhotoGallery', 'patient', currentPatientId, []);

  isLocked = true;
  setLock(true);
  hideFormBanner();
  await refreshPatientList(document.getElementById('searchInput').value);
  await loadPatientDatalist();
  // vuelve a marcar el paciente activo en la lista
  document.querySelectorAll('.patient-item').forEach((el) => {
    if (el.querySelector('.pi-name').textContent === res.data.nombre) el.classList.add('active');
  });
}

async function cancelChanges() {
  if (currentPatientId) {
    await selectPatient(currentPatientId); // descarta cambios locales, recarga del servidor
    document.getElementById('saveStatus').textContent = 'Cambios descartados';
  } else {
    clearForm();
  }
}

async function deletePatientHandler() {
  if (!currentPatientId) return showFormBanner('No hay ningún paciente guardado que eliminar.', true);
  const res = await api.deletePatient(currentPatientId);
  if (!res.ok) return showFormBanner(res.error, true);
  if (!res.data.deleted) return; // el usuario canceló el diálogo de confirmación
  clearForm();
  await refreshPatientList();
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
    wrap.innerHTML = '<span class="chip-empty">Ningún diente seleccionado — haz clic en el diagrama</span>';
    return;
  }
  wrap.innerHTML = arr.map((n) => `<span class="chip">${n}<button onclick="removeTooth(${n})">✕</button></span>`).join('');
}
function removeTooth(num) {
  selectedTeeth.delete(num);
  renderChips();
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
      const planTeeth = selectedTeethArr();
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
function renderPhotoGallery(containerId, ownerType, ownerId, photos) {
  const wrap = document.getElementById(containerId);
  if (!ownerId) {
    wrap.innerHTML = '<span class="photo-empty-note">Guarda primero para poder agregar fotos.</span>';
    return;
  }
  let html = photos
    .map(
      (p) => `
      <div class="photo-thumb" data-photo-id="${p.id}">
        <img data-photo-id="${p.id}" alt="${escapeHtml(p.originalName || '')}">
        <button class="photo-del" title="Eliminar" onclick="deletePhotoHandler(${p.id}, '${ownerType}', ${ownerId})">✕</button>
      </div>`
    )
    .join('');
  html += `<div class="photo-add-tile" onclick="addPhotosHandler('${ownerType}', ${ownerId})">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
    Agregar
  </div>`;
  wrap.innerHTML = html;
  // las miniaturas se cargan de forma perezosa (cada una es un archivo aparte en disco)
  photos.forEach((p) => {
    api.getPhotoDataUrl(p.id).then((res) => {
      if (res.ok) {
        const img = wrap.querySelector('img[data-photo-id="' + p.id + '"]');
        if (img) img.src = res.data;
      }
    });
  });
}
async function addPhotosHandler(ownerType, ownerId) {
  if (!ownerId) return;
  const res = await api.addPhotos(ownerType, ownerId);
  if (!res.ok) return;
  const photosRes = await api.listPhotos(ownerType, ownerId);
  const photos = photosRes.ok ? photosRes.data : [];
  if (ownerType === 'patient') renderPhotoGallery('patientPhotoGallery', 'patient', ownerId, photos);
  else { citaPhotosCache = photos; renderPhotoGallery('citaPhotoGallery', 'cita', ownerId, photos); }
}
async function deletePhotoHandler(photoId, ownerType, ownerId) {
  await api.deletePhoto(photoId);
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
  document.getElementById('citaSaveStatus').textContent = 'Guardado justo ahora';
  renderPhotoGallery('citaPhotoGallery', 'cita', currentCitaId, citaPhotosCache);
  hideCitaBanner();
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

/* =========================================================================
   BLOQUEO DE DATOS GENERALES
   ========================================================================= */
function setLock(locked) {
  document.querySelector('.main').classList.toggle('record-locked', locked);
  document.querySelectorAll('.lockable input, .lockable textarea').forEach((el) => (el.readOnly = locked));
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
  document.getElementById('exportMenu').classList.add('hidden');
  const res = await api.exportPatientRecordPDF(currentPatientId);
  if (!res.ok) return showFormBanner(res.error, true);
  if (res.data.saved) showFormBanner('Historia clínica exportada correctamente.', false);
}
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
