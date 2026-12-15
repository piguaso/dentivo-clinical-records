'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const clinicalConfig = require('./clinicalConfig');

const TRASH_RETENTION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const HISTORY_RECALL_DAYS = 180;

function localDateKey(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dateOnlyKey(value) {
  if (!value) return '';
  const raw = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? localDateKey(parsed) : '';
}

function calendarDaysBetween(fromKey, toKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromKey) || !/^\d{4}-\d{2}-\d{2}$/.test(toKey)) return null;
  const parse = (key) => {
    const [year, month, day] = key.split('-').map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.floor((parse(toKey) - parse(fromKey)) / DAY_MS);
}

function timeOrder(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value || ''));
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/**
 * Almacén de datos en un solo archivo JSON local (metadatos) + una carpeta
 * aparte para los archivos binarios (fotos/radiografías y el logo), porque
 * esos no deben vivir dentro del JSON (lo inflarían muchísimo).
 *
 * Ver la nota de diseño original sobre por qué JSON y no SQLite en el
 * README del proyecto — sigue aplicando igual con estas tablas nuevas.
 */
class DataStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.photosDir = path.join(path.dirname(filePath), 'photos');
    this.brandingDir = path.join(path.dirname(filePath), 'branding');
    this.data = this._load();
  }

  _load() {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
    } catch (e) {
      parsed = {};
    }

    const data = {
      settings: parsed.settings || null,
      patients: parsed.patients || [],
      sessions: parsed.sessions || [],
      photos: parsed.photos || [],
      citas: parsed.citas || [],
      nextFolio: parsed.nextFolio || 1,
      nextPatientId: parsed.nextPatientId || 1,
      nextSessionId: parsed.nextSessionId || 1,
      nextUserId: parsed.nextUserId || 1,
      nextPhotoId: parsed.nextPhotoId || 1,
      nextCitaId: parsed.nextCitaId || 1,
    };

    // migración: versiones anteriores guardaban un solo usuario en
    // settings.auth = {username, salt, hash}. Lo convertimos a la lista
    // settings.users[] la primera vez que se abre un archivo viejo.
    if (data.settings && data.settings.auth && !data.settings.users) {
      const a = data.settings.auth;
      data.settings.users = [
        { id: data.nextUserId++, username: a.username, displayName: a.username, salt: a.salt, hash: a.hash, secretQuestion: '', secretSalt: '', secretHash: '' },
      ];
      delete data.settings.auth;
    }
    if (data.settings && !data.settings.users) data.settings.users = [];

    const needsPatientMigration = data.patients.some((patient) =>
      !Number.isFinite(Date.parse(patient.antecedentesRevisadosAt || patient.medicalHistoryReviewedAt || ''))
      || patient.antecedentesRevisadosPor === undefined
      || !['permanente', 'temporal', 'mixta'].includes(patient.odontogramaModo)
      || patient.signosVitales && patient.signosVitales.pesoKg === undefined);
    data.patients = data.patients.map((patient) => this._normalizePatient(patient));
    if (needsPatientMigration) {
      this.data = data;
      this._save();
    }
    return data;
  }

  _normalizePatient(patient) {
    return clinicalConfig.normalizePatient(patient);
  }

  _save() {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = this.filePath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf-8');
    fs.renameSync(tmp, this.filePath);
  }

  _hash(value, salt) {
    return crypto.scryptSync(value, salt, 64).toString('hex');
  }
  _normalizeAnswer(v) {
    return String(v || '').trim().toLowerCase();
  }

  // ---------------------------------------------------------------- ajustes
  isConfigured() {
    return !!(this.data.settings && this.data.settings.users && this.data.settings.users.length > 0);
  }

  getSettings() {
    if (!this.data.settings) return null;
    const { users, ...rest } = this.data.settings;
    return {
      ...rest,
      autoLockMinutes: this._getAutoLockMinutes(),
      users: (users || []).map((u) => ({ id: u.id, username: u.username, displayName: u.displayName })),
    };
  }

  saveClinicInfo(info) {
    const next = { ...info };
    if (next.autoLockMinutes !== undefined) {
      if (next.autoLockMinutes === null || next.autoLockMinutes === '') throw new Error('Selecciona una opción de bloqueo automático válida.');
      const minutes = Number(next.autoLockMinutes);
      if (![0, 5, 10, 15].includes(minutes)) throw new Error('El bloqueo automático debe ser 0, 5, 10 o 15 minutos.');
      next.autoLockMinutes = minutes;
    }
    this.data.settings = { ...this.data.settings, ...next };
    this._save();
    return this.getSettings();
  }

  _getAutoLockMinutes() {
    const stored = this.data.settings && this.data.settings.autoLockMinutes;
    if (stored === undefined || stored === null || stored === '') return 10;
    const minutes = Number(stored);
    return [0, 5, 10, 15].includes(minutes) ? minutes : 10;
  }

  saveLogo(storedFileName) {
    this.data.settings = this.data.settings || {};
    this.data.settings.logoFile = storedFileName;
    this._save();
    return this.getSettings();
  }

  /** Crea la clínica y su primer usuario (paso de configuración inicial). */
  setupFirstUser({ clinicName, doctorName, cedula, username, displayName, password, secretQuestion, secretAnswer }) {
    if (this.isConfigured()) throw new Error('La clínica ya está configurada.');
    // preservamos cualquier campo ya guardado antes de este paso (p. ej. el
    // logo, si el usuario lo subió durante el formulario de configuración,
    // antes de darle "Crear cuenta y continuar")
    this.data.settings = { ...this.data.settings, clinicName, doctorName, cedula, users: [] };
    this._addUserInternal({ username, displayName, password, secretQuestion, secretAnswer });
    this._save();
    return this.getSettings();
  }

  /** Agrega un usuario adicional (recepcionista, otro doctor, etc.). */
  addUser({ username, displayName, password, secretQuestion, secretAnswer }) {
    if (!this.data.settings) throw new Error('Primero configura la clínica.');
    const exists = this.data.settings.users.some((u) => u.username.toLowerCase() === String(username).toLowerCase());
    if (exists) throw new Error('Ya existe un usuario con ese nombre.');
    this._addUserInternal({ username, displayName, password, secretQuestion, secretAnswer });
    this._save();
    return this.getSettings();
  }

  _addUserInternal({ username, displayName, password, secretQuestion, secretAnswer }) {
    if (!username || !password || password.length < 4) {
      throw new Error('Usuario y contraseña son obligatorios (mínimo 4 caracteres).');
    }
    if (!secretQuestion || !secretAnswer) {
      throw new Error('La pregunta secreta es obligatoria para poder recuperar la contraseña.');
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = this._hash(password, salt);
    const secretSalt = crypto.randomBytes(16).toString('hex');
    const secretHash = this._hash(this._normalizeAnswer(secretAnswer), secretSalt);
    const user = {
      id: this.data.nextUserId++,
      username,
      displayName: displayName || username,
      salt, hash,
      secretQuestion,
      secretSalt, secretHash,
    };
    this.data.settings.users.push(user);
    return user;
  }

  listUsers() {
    if (!this.data.settings) return [];
    return this.data.settings.users.map((u) => ({ id: u.id, username: u.username, displayName: u.displayName }));
  }

  /**
   * Elimina un usuario del consultorio. Reglas de seguridad, en orden:
   * 1. Quien pide la eliminación debe autenticarse con SU PROPIA contraseña
   *    (no basta con estar dentro de la app).
   * 2. Nadie puede eliminarse a sí mismo — debe cerrar sesión y entrar
   *    como otro usuario para removerse.
   * 3. Nunca se puede eliminar al último usuario que queda (dejaría el
   *    programa sin forma de entrar).
   */
  deleteUser(requestingUsername, requestingPassword, targetUserId) {
    if (!this.verifyLogin(requestingUsername, requestingPassword)) {
      throw new Error('Tu contraseña no es correcta.');
    }
    if (this.data.settings.users.length <= 1) {
      throw new Error('No puedes eliminar al único usuario del sistema.');
    }
    const requester = this._findUser(requestingUsername);
    if (requester.id === targetUserId) {
      throw new Error('No puedes eliminar tu propia cuenta mientras tienes la sesión abierta. Cierra sesión y entra con otro usuario.');
    }
    const existed = this.data.settings.users.some((u) => u.id === targetUserId);
    this.data.settings.users = this.data.settings.users.filter((u) => u.id !== targetUserId);
    this._save();
    return { deleted: existed };
  }

  _findUser(username) {
    if (!this.data.settings) return null;
    return this.data.settings.users.find((u) => u.username.toLowerCase() === String(username).toLowerCase()) || null;
  }

  verifyLogin(username, password) {
    const u = this._findUser(username);
    if (!u) return false;
    const hash = this._hash(password, u.salt);
    return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(u.hash));
  }

  getSecretQuestion(username) {
    const u = this._findUser(username);
    if (!u) throw new Error('Usuario no encontrado.');
    if (!u.secretQuestion) throw new Error('Este usuario no tiene una pregunta secreta configurada.');
    return u.secretQuestion;
  }

  resetPasswordWithSecretAnswer(username, secretAnswer, newPassword) {
    const u = this._findUser(username);
    if (!u) throw new Error('Usuario no encontrado.');
    const hash = this._hash(this._normalizeAnswer(secretAnswer), u.secretSalt);
    const ok = crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(u.secretHash));
    if (!ok) throw new Error('La respuesta no es correcta.');
    if (!newPassword || newPassword.length < 4) throw new Error('La nueva contraseña debe tener al menos 4 caracteres.');
    u.salt = crypto.randomBytes(16).toString('hex');
    u.hash = this._hash(newPassword, u.salt);
    this._save();
    return true;
  }

  // ------------------------------------------------------------- pacientes
  listPatients(query) {
    let list = this.data.patients.filter((patient) => !patient.deletedAt);
    if (query && query.trim()) {
      const q = query.trim().toLowerCase();
      list = list.filter((p) => {
        const normalized = this._normalizePatient(p);
        const medicalSearchText = [
          p.padecimientos,
          normalized.antecedentesMedicos.notasAdicionales,
          normalized.antecedentesMedicos.enfermedades.otrosDetalle,
          ...Object.values(normalized.antecedentesMedicos.enfermedades).filter((value) => typeof value === 'string'),
          ...Object.values(normalized.antecedentesMedicos).flatMap((entry) => {
            if (!entry || typeof entry !== 'object') return [];
            return [entry.detalle, entry.tipo, entry.motivo, entry.meses, entry.frecuencia,
              ...(Array.isArray(entry.condiciones) ? entry.condiciones : [])];
          }),
        ].filter(Boolean).join(' ').toLowerCase();
        return [p.nombre, p.folio, p.telefono, p.tratamiento, medicalSearchText]
          .some((value) => String(value || '').toLowerCase().includes(q));
      });
    }
    const now = Date.now();
    return list.map((p) => {
      const patient = this._normalizePatient(p);
      const needsReview = clinicalConfig.needsHistoryReview(p, now);
      return {
        id: p.id, folio: p.folio, nombre: p.nombre, tratamiento: p.tratamiento || '',
        hasVitalRisk: clinicalConfig.getRiskAlerts(patient).length > 0,
        hasPendingBalance: (this.financeFor(p.id)?.restante || 0) > 0,
        missingConsent: !patient.consentimientoLegal.aceptado,
        needsHistoryReview: needsReview,
      };
    })
      .sort((a, b) => b.folio - a.folio);
  }

  getDashboardSummary(now = new Date()) {
    const today = localDateKey(now);
    const activePatients = this.data.patients.filter((patient) => !patient.deletedAt);
    const activeById = new Map(activePatients.map((patient) => [patient.id, patient]));
    const todayCitas = this.data.citas
      .filter((cita) => dateOnlyKey(cita.fecha) === today)
      .map((cita) => {
        const patient = activeById.get(cita.patientId);
        return {
          id: cita.id,
          patientId: patient ? patient.id : null,
          pacienteNombre: patient ? patient.nombre : (cita.pacienteNombreLibre || ''),
          hora: cita.hora || '',
          titulo: cita.titulo || '',
          estado: cita.estado || 'pendiente',
        };
      })
      .sort((a, b) => {
        const aMinutes = timeOrder(a.hora);
        const bMinutes = timeOrder(b.hora);
        return aMinutes !== null && bMinutes !== null ? aMinutes - bMinutes : a.hora.localeCompare(b.hora);
      });

    const nowTime = now.getTime();
    const hasFuturePendingAppointment = (patientId) => this.data.citas.some((cita) => {
      if (cita.patientId !== patientId || !['pendiente', 'confirmada'].includes(String(cita.estado || 'pendiente').toLowerCase())) return false;
      const dateKey = dateOnlyKey(cita.fecha);
      if (!dateKey) return false;
      if (dateKey > today) return true;
      if (dateKey < today) return false;
      const match = /^(\d{1,2}):(\d{2})/.exec(String(cita.hora || ''));
      if (!match) return false;
      const appointmentTime = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Number(match[1]), Number(match[2])).getTime();
      return Number.isFinite(appointmentTime) && appointmentTime > nowTime;
    });

    const recallPatients = [];
    const attentionPatients = [];
    let patientsWithPendingBalance = 0;
    activePatients.forEach((patient) => {
      if ((this.financeFor(patient.id)?.restante || 0) > 0) patientsWithPendingBalance += 1;
      const normalized = this._normalizePatient(patient);
      const missingConsent = !normalized.consentimientoLegal.aceptado;
      const needsHistoryReview = clinicalConfig.needsHistoryReview(patient, nowTime);
      if (missingConsent || needsHistoryReview) {
        attentionPatients.push({
          id: patient.id,
          nombre: patient.nombre,
          folio: patient.folio,
          missingConsent,
          needsHistoryReview,
        });
      }

      const sessions = this.data.sessions.filter((session) => session.patientId === patient.id);
      let lastVisitAt = '';
      if (sessions.length) {
        const validSessions = sessions.map((session) => {
          const visitKey = dateOnlyKey(session.fecha) || dateOnlyKey(session.createdAt);
          return { date: session.fecha && dateOnlyKey(session.fecha) ? session.fecha : session.createdAt || session.fecha || '', key: visitKey };
        }).filter((session) => session.key);
        validSessions.sort((a, b) => b.key.localeCompare(a.key));
        lastVisitAt = validSessions.length ? validSessions[0].date : '';
      }
      if (!lastVisitAt) lastVisitAt = patient.createdAt || '';
      const visitKey = dateOnlyKey(lastVisitAt);
      const daysSinceVisit = visitKey ? calendarDaysBetween(visitKey, today) : null;
      if (daysSinceVisit !== null && daysSinceVisit > HISTORY_RECALL_DAYS && !hasFuturePendingAppointment(patient.id)) {
        recallPatients.push({
          id: patient.id,
          nombre: patient.nombre,
          folio: patient.folio,
          telefono: patient.telefono || '',
          lastVisitAt,
          daysSinceVisit,
        });
      }
    });

    recallPatients.sort((a, b) => b.daysSinceVisit - a.daysSinceVisit);
    attentionPatients.sort((a, b) => a.nombre.localeCompare(b.nombre));
    return {
      todayCitas,
      recallPatients,
      attentionPatients,
      stats: {
        totalPacientesActivos: activePatients.length,
        citasHoy: todayCitas.length,
        pacientesConSaldoPendiente: patientsWithPendingBalance,
        pacientesRecall: recallPatients.length,
      },
    };
  }

  getPatient(id) {
    const p = this.data.patients.find((p) => p.id === id);
    if (!p || p.deletedAt) return null;
    const sessions = this.data.sessions.filter((s) => s.patientId === id).sort((a, b) => a.numero - b.numero);
    const fotos = this.listPhotos('patient', id);
    return { ...this._normalizePatient(p), sessions, fotos, finance: this.financeFor(id) };
  }

  confirmHistoryUnchanged(patientId, reviewerLabel) {
    const patient = this.data.patients.find((entry) => entry.id === patientId && !entry.deletedAt);
    if (!patient) throw new Error('Paciente no encontrado.');
    const reviewer = String(reviewerLabel || '').trim();
    if (!reviewer) throw new Error('Indica quién confirmó la revisión de antecedentes.');
    const reviewedAt = new Date().toISOString();
    patient.antecedentesRevisadosAt = reviewedAt;
    patient.antecedentesRevisadosPor = reviewer;
    patient.medicalHistoryReviewedAt = reviewedAt;
    patient.medicalHistoryReviewedBy = reviewer;
    this._save();
    return this.getPatient(patientId);
  }

  upsertPatient(payload) {
    if (!payload.nombre || payload.nombre.trim().length < 2) {
      throw new Error('El nombre del paciente es obligatorio (mínimo 2 caracteres).');
    }
    const now = new Date().toISOString();
    const clean = {
      ...payload,
      nombre: payload.nombre.trim(),
      fechaNacimiento: payload.fechaNacimiento || '',
      telefono: payload.telefono || '',
      domicilio: payload.domicilio || '',
      nacionalidad: payload.nacionalidad || '',
      padecimientos: payload.padecimientos || '',
      tratamiento: payload.tratamiento || '',
      duracionEstimada: payload.duracionEstimada || '',
      motivo: payload.motivo || '',
      costoTotal: Number(payload.costoTotal) || 0,
      anticipo: Number(payload.anticipo) || 0,
      dientesPlan: Array.isArray(payload.dientesPlan) ? payload.dientesPlan : undefined,
      dientesTratadosManual: Array.isArray(payload.dientesTratadosManual) ? payload.dientesTratadosManual : undefined,
      ...Object.fromEntries(['clinicalProfile', 'vitalSigns', 'medicalDetails', 'medicalHistory', 'exam', 'consent',
        'signosVitales', 'antecedentesMedicos', 'examenEstomatologico', 'consentimientoLegal']
        .map((key) => [key, payload[key] && typeof payload[key] === 'object' ? payload[key] : undefined])
        .filter(([, value]) => value !== undefined)),
      odontogramFindings: Array.isArray(payload.odontogramFindings) ? payload.odontogramFindings : undefined,
      odontogramaRegistros: Array.isArray(payload.odontogramaRegistros) ? payload.odontogramaRegistros : undefined,
    };

    if (payload.id) {
      const idx = this.data.patients.findIndex((p) => p.id === payload.id);
      if (idx === -1) throw new Error('Paciente no encontrado.');
      if (this.data.patients[idx].deletedAt) throw new Error('No se puede editar un expediente que está en la papelera.');
      const current = this._normalizePatient(this.data.patients[idx]);
      const nested = (key) => ({ ...(current[key] || {}), ...(clean[key] || {}) });
      const medical = nested('antecedentesMedicos');
      medical.enfermedades = { ...(current.antecedentesMedicos.enfermedades || {}), ...(clean.antecedentesMedicos && clean.antecedentesMedicos.enfermedades || {}) };
      const exam = { ...(current.examenEstomatologico || {}), ...(clean.examenEstomatologico || {}) };
      for (const key of Object.keys(current.examenEstomatologico || {})) {
        exam[key] = { ...(current.examenEstomatologico[key] || {}), ...(clean.examenEstomatologico && clean.examenEstomatologico[key] || {}) };
      }
      const medicalReviewChanged = ['medicalHistory', 'medicalDetails', 'vitalSigns', 'signosVitales', 'antecedentesMedicos']
        .some((key) => payload[key] !== undefined && JSON.stringify(clean[key]) !== JSON.stringify(current[key]));
      const reviewedAt = medicalReviewChanged ? now : current.antecedentesRevisadosAt;
      const reviewedBy = medicalReviewChanged
        ? String(payload.antecedentesRevisadosPor || '')
        : current.antecedentesRevisadosPor;
      this.data.patients[idx] = this._normalizePatient({
        ...current,
        ...clean,
        fechaNacimiento: payload.fechaNacimiento ?? current.fechaNacimiento,
        telefono: payload.telefono ?? current.telefono,
        domicilio: payload.domicilio ?? current.domicilio,
        nacionalidad: payload.nacionalidad ?? current.nacionalidad,
        padecimientos: payload.padecimientos ?? current.padecimientos,
        tratamiento: payload.tratamiento ?? current.tratamiento,
        duracionEstimada: payload.duracionEstimada ?? current.duracionEstimada,
        motivo: payload.motivo ?? current.motivo,
        costoTotal: payload.costoTotal !== undefined ? Number(payload.costoTotal) || 0 : current.costoTotal,
        anticipo: payload.anticipo !== undefined ? Number(payload.anticipo) || 0 : current.anticipo,
        dientesPlan: Array.isArray(payload.dientesPlan) ? payload.dientesPlan : current.dientesPlan,
        dientesTratadosManual: Array.isArray(payload.dientesTratadosManual) ? payload.dientesTratadosManual : current.dientesTratadosManual,
        clinicalProfile: { ...current.clinicalProfile, ...(clean.clinicalProfile || {}) },
        vitalSigns: { ...current.vitalSigns, ...(clean.vitalSigns || {}) },
        medicalDetails: { ...current.medicalDetails, ...(clean.medicalDetails || {}) },
        medicalHistory: { ...current.medicalHistory, ...(clean.medicalHistory || {}) },
        exam: { ...current.exam, ...(clean.exam || {}) },
        consent: { ...current.consent, ...(clean.consent || {}) },
        signosVitales: { ...current.signosVitales, ...(clean.signosVitales || {}) },
        antecedentesMedicos: medical,
        examenEstomatologico: exam,
        consentimientoLegal: { ...current.consentimientoLegal, ...(clean.consentimientoLegal || {}) },
        odontogramFindings: clean.odontogramFindings || current.odontogramFindings,
        odontogramaRegistros: Array.isArray(clean.odontogramaRegistros) ? clean.odontogramaRegistros
          : Array.isArray(clean.odontogramFindings) ? undefined : current.odontogramaRegistros,
        antecedentesRevisadosAt: reviewedAt,
        antecedentesRevisadosPor: reviewedBy,
        medicalHistoryReviewedAt: reviewedAt,
        medicalHistoryReviewedBy: reviewedBy,
        updatedAt: now,
      });
      this._save();
      return this.getPatient(payload.id);
    }

    const id = this.data.nextPatientId++;
    const folio = this.data.nextFolio++;
    const patient = this._normalizePatient({
      fechaNacimiento: '', telefono: '', domicilio: '', nacionalidad: '', padecimientos: '', tratamiento: '',
      duracionEstimada: '', motivo: '', costoTotal: 0, anticipo: 0, dientesPlan: [], dientesTratadosManual: [],
      id, folio, createdAt: now, updatedAt: now, ...clean,
      antecedentesRevisadosAt: clean.antecedentesRevisadosAt || now,
      antecedentesRevisadosPor: clean.antecedentesRevisadosPor || '',
      medicalHistoryReviewedAt: clean.antecedentesRevisadosAt || now,
      medicalHistoryReviewedBy: clean.antecedentesRevisadosPor || '',
    });
    this.data.patients.push(patient);
    this._save();
    return this.getPatient(id);
  }

  deletePatient(id, username = '') {
    const patient = this.data.patients.find((p) => p.id === id && !p.deletedAt);
    if (!patient) return { existed: false };
    patient.deletedAt = new Date().toISOString();
    patient.deletedBy = String(username || '');
    this._save();
    return { existed: true };
  }

  listTrashPatients() {
    const now = Date.now();
    return this.data.patients.filter((patient) => Boolean(patient.deletedAt))
      .map((patient) => {
        const deletedAt = Date.parse(patient.deletedAt);
        const ageDays = Number.isFinite(deletedAt) ? Math.max(0, Math.floor((now - deletedAt) / DAY_MS)) : 0;
        return {
          id: patient.id, folio: patient.folio, nombre: patient.nombre,
          deletedAt: patient.deletedAt, deletedBy: patient.deletedBy || '',
          daysRemaining: Math.max(0, TRASH_RETENTION_DAYS - ageDays),
        };
      })
      .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  }

  restorePatient(id) {
    const patient = this.data.patients.find((p) => p.id === id && p.deletedAt);
    if (!patient) return { restored: false };
    delete patient.deletedAt;
    delete patient.deletedBy;
    this._save();
    return { restored: true };
  }

  purgePatient(id) {
    const patient = this.data.patients.find((p) => p.id === id);
    if (!patient || !patient.deletedAt) throw new Error('El expediente debe estar en la papelera antes de eliminarlo definitivamente.');
    return this._purgePatients([patient]);
  }

  purgeExpiredTrash() {
    const cutoff = Date.now() - TRASH_RETENTION_DAYS * DAY_MS;
    const expired = this.data.patients.filter((patient) => patient.deletedAt && Date.parse(patient.deletedAt) <= cutoff);
    if (!expired.length) return { purged: 0, orphanPhotos: [] };
    return this._purgePatients(expired);
  }

  _purgePatients(patients) {
    const ids = new Set(patients.map((patient) => patient.id));
    const orphanPhotos = this.data.photos.filter((photo) => photo.ownerType === 'patient' && ids.has(photo.ownerId));
    this.data.patients = this.data.patients.filter((patient) => !ids.has(patient.id));
    this.data.sessions = this.data.sessions.filter((session) => !ids.has(session.patientId));
    this.data.photos = this.data.photos.filter((photo) => !(photo.ownerType === 'patient' && ids.has(photo.ownerId)));
    this.data.citas.forEach((appointment) => {
      if (ids.has(appointment.patientId)) appointment.patientId = null;
    });
    this._save();
    return { purged: patients.length, orphanPhotos };
  }

  // -------------------------------------------------------------- sesiones
  addSession(patientId, payload) {
    const patient = this.data.patients.find((p) => p.id === patientId);
    if (!patient || patient.deletedAt) throw new Error('Paciente no encontrado.');
    const id = this.data.nextSessionId++;
    const numero = this.data.sessions.filter((s) => s.patientId === patientId).length + 1;
    const session = {
      id, patientId, numero,
      fecha: payload.fecha || new Date().toISOString().slice(0, 10),
      tratamientoSesion: payload.tratamientoSesion || '',
      dientesAtendidos: Array.isArray(payload.dientesAtendidos) ? payload.dientesAtendidos : [],
      abono: Number(payload.abono) || 0,
      createdAt: new Date().toISOString(),
    };
    this.data.sessions.push(session);
    this._save();
    return { session, finance: this.financeFor(patientId) };
  }

  updateSession(id, payload) {
    const idx = this.data.sessions.findIndex((s) => s.id === id);
    if (idx === -1) throw new Error('Sesión no encontrada.');
    const patientId = this.data.sessions[idx].patientId;
    this.data.sessions[idx] = {
      ...this.data.sessions[idx],
      tratamientoSesion: payload.tratamientoSesion ?? this.data.sessions[idx].tratamientoSesion,
      dientesAtendidos: payload.dientesAtendidos ?? this.data.sessions[idx].dientesAtendidos,
      abono: payload.abono !== undefined ? Number(payload.abono) || 0 : this.data.sessions[idx].abono,
    };
    this._save();
    return { session: this.data.sessions[idx], finance: this.financeFor(patientId) };
  }

  deleteSession(id) {
    const s = this.data.sessions.find((s) => s.id === id);
    if (!s) return null;
    const patientId = s.patientId;
    this.data.sessions = this.data.sessions.filter((x) => x.id !== id);
    this.data.sessions
      .filter((x) => x.patientId === patientId)
      .sort((a, b) => a.numero - b.numero)
      .forEach((x, i) => (x.numero = i + 1));
    this._save();
    return this.financeFor(patientId);
  }

  financeFor(patientId) {
    const p = this.data.patients.find((p) => p.id === patientId);
    if (!p) return null;
    const abonos = this.data.sessions.filter((s) => s.patientId === patientId).reduce((a, s) => a + (s.abono || 0), 0);
    const pagado = (p.anticipo || 0) + abonos;
    const restante = (p.costoTotal || 0) - pagado;
    return { costoTotal: p.costoTotal || 0, anticipo: p.anticipo || 0, pagado, restante };
  }

  // ----------------------------------------------------------------- fotos
  addPhotoRecord(photo) {
    return this.addPhotoRecords([photo])[0];
  }
  addPhotoRecords(photos) {
    if (!Array.isArray(photos) || !photos.length) return [];
    for (const photo of photos) {
      if (!['patient', 'cita'].includes(photo.ownerType)) throw new Error('Tipo de propietario de adjunto inválido.');
      if (!Number.isSafeInteger(photo.ownerId) || photo.ownerId < 1) throw new Error('Propietario de adjunto inválido.');
      const ownerExists = photo.ownerType === 'patient'
        ? Boolean(this.getPatient(photo.ownerId))
        : Boolean(this.getCita(photo.ownerId));
      if (!ownerExists) throw new Error('No se encontró el expediente o la cita para vincular el adjunto.');
      if (!photo.storedName || path.basename(photo.storedName) !== photo.storedName) {
        throw new Error('Nombre de archivo de adjunto inválido.');
      }
    }
    const now = new Date().toISOString();
    const records = photos.map((photo) => ({
      id: this.data.nextPhotoId++,
      ownerType: photo.ownerType,
      ownerId: photo.ownerId,
      storedName: photo.storedName,
      originalName: String(photo.originalName || path.basename(photo.storedName)),
      fileExt: String(photo.fileExt || path.extname(photo.storedName)).toLowerCase(),
      mimeType: String(photo.mimeType || ''),
      caption: String(photo.caption || ''),
      addedAt: now,
    }));
    const nextPhotoId = this.data.nextPhotoId;
    this.data.photos.push(...records);
    try {
      this._save();
    } catch (error) {
      this.data.photos = this.data.photos.filter((photo) => !records.some((record) => record.id === photo.id));
      this.data.nextPhotoId = nextPhotoId - records.length;
      throw error;
    }
    return records;
  }
  listPhotos(ownerType, ownerId) {
    if (ownerType === 'patient') {
      const patient = this.data.patients.find((entry) => entry.id === ownerId);
      if (!patient) return [];
      const relatedCitas = this.data.citas.filter((cita) => cita.patientId === ownerId);
      const ownPhotos = this.data.photos
        .filter((photo) => photo.ownerType === 'patient' && photo.ownerId === ownerId)
        .map((photo) => ({ ...photo, origin: 'patient' }));
      const citaPhotos = relatedCitas.flatMap((cita) => this.data.photos
        .filter((photo) => photo.ownerType === 'cita' && photo.ownerId === cita.id)
        .map((photo) => ({
          ...photo,
          origin: 'cita',
          sourceCitaId: cita.id,
          sourceCitaFecha: cita.fecha || '',
          sourceCitaTitulo: cita.titulo || '',
        })));
      const seen = new Set();
      return [...ownPhotos, ...citaPhotos]
        .filter((photo) => {
          const key = photo.storedName || `id:${photo.id}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .sort((a, b) => new Date(a.addedAt) - new Date(b.addedAt));
    }
    return this.data.photos
      .filter((photo) => photo.ownerType === ownerType && photo.ownerId === ownerId)
      .map((photo) => ({ ...photo, origin: ownerType }))
      .sort((a, b) => new Date(a.addedAt) - new Date(b.addedAt));
  }
  getPhoto(id) {
    return this.data.photos.find((p) => p.id === id) || null;
  }
  deletePhotoRecord(id) {
    const record = this.getPhoto(id);
    if (!record) return null;
    this.data.photos = this.data.photos.filter((p) => p.id !== id);
    this._save();
    return record;
  }

  // ----------------------------------------------------------------- citas
  addCita(payload) {
    if (!payload.titulo || !payload.fecha || !payload.hora) {
      throw new Error('La cita necesita al menos título, fecha y hora.');
    }
    const id = this.data.nextCitaId++;
    const now = new Date().toISOString();
    const cita = {
      id,
      patientId: payload.patientId || null,
      pacienteNombreLibre: payload.pacienteNombreLibre || '',
      titulo: payload.titulo,
      fecha: payload.fecha,
      hora: payload.hora,
      duracionMin: Number(payload.duracionMin) || 30,
      estado: payload.estado || 'pendiente',
      notas: payload.notas || '',
      createdAt: now, updatedAt: now,
    };
    this.data.citas.push(cita);
    this._save();
    return cita;
  }

  updateCita(id, payload) {
    const idx = this.data.citas.findIndex((c) => c.id === id);
    if (idx === -1) throw new Error('Cita no encontrada.');
    this.data.citas[idx] = {
      ...this.data.citas[idx],
      ...payload,
      id, // nunca se sobreescribe
      updatedAt: new Date().toISOString(),
    };
    this._save();
    return this.data.citas[idx];
  }

  deleteCita(id) {
    const existed = this.data.citas.some((c) => c.id === id);
    this.data.citas = this.data.citas.filter((c) => c.id !== id);
    const orphanPhotos = this.data.photos.filter((ph) => ph.ownerType === 'cita' && ph.ownerId === id);
    this.data.photos = this.data.photos.filter((ph) => !(ph.ownerType === 'cita' && ph.ownerId === id));
    this._save();
    return { existed, orphanPhotos };
  }

  getCita(id) {
    const c = this.data.citas.find((c) => c.id === id);
    if (!c) return null;
    const paciente = c.patientId ? this.data.patients.find((p) => p.id === c.patientId) : null;
    return { ...c, fotos: this.listPhotos('cita', id), pacienteNombre: paciente ? paciente.nombre : c.pacienteNombreLibre };
  }

  /** filters: { fechaDesde, fechaHasta, patientId, estado, query } */
  listCitas(filters = {}) {
    let list = this.data.citas;
    if (filters.fechaDesde) list = list.filter((c) => c.fecha >= filters.fechaDesde);
    if (filters.fechaHasta) list = list.filter((c) => c.fecha <= filters.fechaHasta);
    if (filters.patientId) list = list.filter((c) => c.patientId === filters.patientId);
    if (filters.estado) list = list.filter((c) => c.estado === filters.estado);
    if (filters.query && filters.query.trim()) {
      const q = filters.query.trim().toLowerCase();
      list = list.filter((c) => {
        const paciente = c.patientId ? this.data.patients.find((p) => p.id === c.patientId) : null;
        const nombre = paciente ? paciente.nombre : c.pacienteNombreLibre;
        return c.titulo.toLowerCase().includes(q) || (nombre || '').toLowerCase().includes(q);
      });
    }
    return list
      .map((c) => {
        const paciente = c.patientId ? this.data.patients.find((p) => p.id === c.patientId) : null;
        return { ...c, pacienteNombre: paciente ? paciente.nombre : c.pacienteNombreLibre };
      })
      .sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));
  }

  // -------------------------------------------------------------- reportes
  allPatientsForExport() {
    return this.data.patients.filter((patient) => !patient.deletedAt)
      .map((p) => ({ ...p, finance: this.financeFor(p.id) }));
  }
}

module.exports = DataStore;
