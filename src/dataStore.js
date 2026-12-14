'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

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

    return data;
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
      users: (users || []).map((u) => ({ id: u.id, username: u.username, displayName: u.displayName })),
    };
  }

  saveClinicInfo(info) {
    this.data.settings = { ...this.data.settings, ...info };
    this._save();
    return this.getSettings();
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
    let list = this.data.patients;
    if (query && query.trim()) {
      const q = query.trim().toLowerCase();
      list = list.filter((p) => p.nombre.toLowerCase().includes(q) || String(p.folio).includes(q));
    }
    return list
      .map((p) => ({ id: p.id, folio: p.folio, nombre: p.nombre, tratamiento: p.tratamiento || '' }))
      .sort((a, b) => b.folio - a.folio);
  }

  getPatient(id) {
    const p = this.data.patients.find((p) => p.id === id);
    if (!p) return null;
    const sessions = this.data.sessions.filter((s) => s.patientId === id).sort((a, b) => a.numero - b.numero);
    const fotos = this.listPhotos('patient', id);
    return { ...p, sessions, fotos, finance: this.financeFor(id) };
  }

  upsertPatient(payload) {
    if (!payload.nombre || payload.nombre.trim().length < 2) {
      throw new Error('El nombre del paciente es obligatorio (mínimo 2 caracteres).');
    }
    const now = new Date().toISOString();
    const clean = {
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
      dientesPlan: Array.isArray(payload.dientesPlan) ? payload.dientesPlan : [],
      dientesTratadosManual: Array.isArray(payload.dientesTratadosManual) ? payload.dientesTratadosManual : [],
    };

    if (payload.id) {
      const idx = this.data.patients.findIndex((p) => p.id === payload.id);
      if (idx === -1) throw new Error('Paciente no encontrado.');
      this.data.patients[idx] = { ...this.data.patients[idx], ...clean, updatedAt: now };
      this._save();
      return this.getPatient(payload.id);
    }

    const id = this.data.nextPatientId++;
    const folio = this.data.nextFolio++;
    const patient = { id, folio, createdAt: now, updatedAt: now, ...clean };
    this.data.patients.push(patient);
    this._save();
    return this.getPatient(id);
  }

  deletePatient(id) {
    const existed = this.data.patients.some((p) => p.id === id);
    this.data.patients = this.data.patients.filter((p) => p.id !== id);
    this.data.sessions = this.data.sessions.filter((s) => s.patientId !== id);
    const orphanPhotos = this.data.photos.filter((ph) => ph.ownerType === 'patient' && ph.ownerId === id);
    this.data.photos = this.data.photos.filter((ph) => !(ph.ownerType === 'patient' && ph.ownerId === id));
    // las citas de un paciente eliminado se conservan pero se desligan (no se borra el historial de la agenda)
    this.data.citas.forEach((c) => { if (c.patientId === id) c.patientId = null; });
    this._save();
    return { existed, orphanPhotos }; // orphanPhotos: para que main.js borre también los archivos en disco
  }

  // -------------------------------------------------------------- sesiones
  addSession(patientId, payload) {
    const patient = this.data.patients.find((p) => p.id === patientId);
    if (!patient) throw new Error('Paciente no encontrado.');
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
  addPhotoRecord({ ownerType, ownerId, storedName, originalName, caption }) {
    const id = this.data.nextPhotoId++;
    const record = { id, ownerType, ownerId, storedName, originalName, caption: caption || '', addedAt: new Date().toISOString() };
    this.data.photos.push(record);
    this._save();
    return record;
  }
  listPhotos(ownerType, ownerId) {
    return this.data.photos
      .filter((p) => p.ownerType === ownerType && p.ownerId === ownerId)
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
    return this.data.patients.map((p) => ({ ...p, finance: this.financeFor(p.id) }));
  }
}

module.exports = DataStore;
