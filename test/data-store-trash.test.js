'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const DataStore = require('../src/dataStore');
const clinicalConfig = require('../src/clinicalConfig');

function createStore() {
  const directory = path.join(__dirname, `.test-data-trash-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  fs.mkdirSync(directory, { recursive: true });
  const store = new DataStore(path.join(directory, 'historias-clinicas.json'));
  return { directory, store };
}

function createPatient(store, overrides = {}) {
  const defaults = clinicalConfig.createClinicalDefaults();
  return store.upsertPatient({
    nombre: 'Paciente de prueba',
    telefono: '5551234567',
    tratamiento: 'Revisión dental',
    costoTotal: 1000,
    padecimientos: 'Alergia al látex',
    ...defaults,
    ...overrides,
  });
}

test('listPatients searches legacy and clinical fields but returns only summarized flags', () => {
  const { directory, store } = createStore();
  try {
    const clinical = clinicalConfig.createClinicalDefaults();
    clinical.medicalHistory.hipertension = { active: true, detail: 'En control' };
    clinical.antecedentesMedicos = {
      condicionesDiagnosticadas: { estado: 'si', condiciones: ['Hipertensión'], detalle: 'En control' },
      enfermedades: { hipertension: true },
      alergias: { estado: 'si', detalle: 'Látex' },
    };
    const patient = createPatient(store, clinical);
    const result = store.listPatients('555123');
    assert.equal(result.length, 1);
    assert.deepEqual(
      Object.keys(result[0]).sort(),
      ['folio', 'hasPendingBalance', 'hasVitalRisk', 'id', 'missingConsent', 'needsHistoryReview', 'nombre', 'tratamiento'].sort()
    );
    assert.equal(result[0].hasVitalRisk, true);
    assert.equal(result[0].hasPendingBalance, true);
    assert.equal(result[0].missingConsent, true);
    assert.equal(result[0].needsHistoryReview, false);
    assert.equal(store.listPatients('Látex').length, 1);
    assert.equal(store.listPatients('Revisión dental').length, 1);
    store.data.patients.find((entry) => entry.id === patient.id).medicalHistoryReviewedAt =
      new Date(Date.now() - 181 * 24 * 60 * 60 * 1000).toISOString();
    assert.equal(store.listPatients('Paciente de prueba')[0].needsHistoryReview, true);
    assert.equal(store.listPatients('555123')[0].missingConsent, true);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('clinic settings persist contact details and apply supported inactivity lock values', () => {
  const { directory, store } = createStore();
  try {
    store.data.settings = { clinicName: 'Clínica inicial', doctorName: 'Responsable', users: [] };
    const saved = store.saveClinicInfo({
      clinicName: 'Dentivo Centro',
      doctorName: 'Dra. Ejemplo',
      cedula: '12345',
      clinicPhone: '5551234567',
      clinicAddress: 'Calle Salud 10',
      autoLockMinutes: 5,
    });
    assert.equal(saved.clinicName, 'Dentivo Centro');
    assert.equal(saved.doctorName, 'Dra. Ejemplo');
    assert.equal(saved.cedula, '12345');
    assert.equal(saved.clinicPhone, '5551234567');
    assert.equal(saved.clinicAddress, 'Calle Salud 10');
    assert.equal(saved.autoLockMinutes, 5);
    const reopened = new DataStore(store.filePath).getSettings();
    assert.equal(reopened.clinicPhone, '5551234567');
    assert.equal(reopened.clinicAddress, 'Calle Salud 10');
    assert.equal(reopened.autoLockMinutes, 5);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('patient trash restores records and keeps sessions and photos until permanent purge', () => {
  const { directory, store } = createStore();
  try {
    const patient = createPatient(store);
    const session = store.addSession(patient.id, { tratamientoSesion: 'Consulta', abono: 100 }).session;
    store.addPhotoRecord({ ownerType: 'patient', ownerId: patient.id, storedName: 'patient-test.png', originalName: 'test.png' });
    const originalReviewAt = store.data.patients[0].medicalHistoryReviewedAt;
    const removed = store.deletePatient(patient.id, 'odontologa');
    assert.equal(removed.existed, true);
    assert.equal(store.getPatient(patient.id), null);
    assert.deepEqual(store.listPatients('Paciente de prueba'), []);
    assert.equal(store.listTrashPatients()[0].deletedBy, 'odontologa');
    assert.ok(store.listTrashPatients()[0].daysRemaining <= 30);
    assert.equal(store.data.sessions.some((entry) => entry.id === session.id), true);
    assert.equal(store.listPhotos('patient', patient.id).length, 1);
    assert.equal(store.data.patients[0].medicalHistoryReviewedAt, originalReviewAt);
    assert.throws(() => store.addSession(patient.id, { tratamientoSesion: 'No permitido' }), /Paciente no encontrado/);

    assert.equal(store.restorePatient(patient.id).restored, true);
    assert.equal(store.getPatient(patient.id).nombre, 'Paciente de prueba');
    assert.equal(store.data.patients[0].medicalHistoryReviewedAt, originalReviewAt);
    store.deletePatient(patient.id, 'odontologa');
    const purge = store.purgePatient(patient.id);
    assert.equal(purge.purged, 1);
    assert.equal(purge.orphanPhotos.length, 1);
    assert.equal(store.getPatient(patient.id), null);
    assert.equal(store.data.sessions.some((entry) => entry.patientId === patient.id), false);
    assert.equal(store.listPhotos('patient', patient.id).length, 0);
    assert.equal(store.listTrashPatients().length, 0);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('purgeExpiredTrash removes only records past 30 days and returns their photos', () => {
  const { directory, store } = createStore();
  try {
    const expired = createPatient(store, { nombre: 'Expirado' });
    const recent = createPatient(store, { nombre: 'Reciente' });
    store.addPhotoRecord({ ownerType: 'patient', ownerId: expired.id, storedName: 'expired.png', originalName: 'expired.png' });
    store.addPhotoRecord({ ownerType: 'patient', ownerId: recent.id, storedName: 'recent.png', originalName: 'recent.png' });
    store.deletePatient(expired.id, 'test');
    store.deletePatient(recent.id, 'test');
    store.data.patients.find((patient) => patient.id === expired.id).deletedAt =
      new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();
    store._save();

    const result = store.purgeExpiredTrash();
    assert.equal(result.purged, 1);
    assert.equal(result.orphanPhotos.length, 1);
    assert.equal(result.orphanPhotos[0].ownerId, expired.id);
    assert.deepEqual(store.listTrashPatients().map((patient) => patient.id), [recent.id]);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('partial edits do not reset medical-history review age', () => {
  const { directory, store } = createStore();
  try {
    const patient = createPatient(store);
    const reviewedAt = new Date(Date.now() - 181 * 24 * 60 * 60 * 1000).toISOString();
    const storedPatient = store.data.patients.find((entry) => entry.id === patient.id);
    storedPatient.antecedentesRevisadosAt = reviewedAt;
    storedPatient.medicalHistoryReviewedAt = reviewedAt;
    store._save();
    store.upsertPatient({ id: patient.id, nombre: 'Paciente actualizado' });
    assert.equal(store.listPatients('Paciente actualizado')[0].needsHistoryReview, true);

    store.upsertPatient({
      id: patient.id,
      nombre: 'Paciente actualizado',
      medicalHistory: {
        ...patient.medicalHistory,
        hipertension: { active: true, detail: 'En control' },
      },
    });
    assert.equal(store.listPatients('Paciente actualizado')[0].needsHistoryReview, false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('confirmHistoryUnchanged atomically records the review date and reviewer', () => {
  const { directory, store } = createStore();
  try {
    const patient = createPatient(store, { createdAt: '2024-01-01T00:00:00.000Z' });
    const before = store.data.patients.find((entry) => entry.id === patient.id).antecedentesRevisadosAt;
    assert.throws(() => store.confirmHistoryUnchanged(patient.id, ''), /quién confirmó/);
    const reviewed = store.confirmHistoryUnchanged(patient.id, ' Dra. Ejemplo ');
    assert.equal(reviewed.antecedentesRevisadosPor, 'Dra. Ejemplo');
    assert.equal(reviewed.medicalHistoryReviewedBy, 'Dra. Ejemplo');
    assert.ok(Date.parse(reviewed.antecedentesRevisadosAt) > Date.parse(before));
    const persisted = JSON.parse(fs.readFileSync(store.filePath, 'utf8')).patients.find((entry) => entry.id === patient.id);
    assert.equal(persisted.antecedentesRevisadosAt, reviewed.antecedentesRevisadosAt);
    assert.equal(persisted.antecedentesRevisadosPor, 'Dra. Ejemplo');
    assert.equal(store.listPatients('Paciente de prueba')[0].needsHistoryReview, false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('auto lock settings default to ten minutes and accept only supported values', () => {
  const { directory, store } = createStore();
  try {
    store.saveClinicInfo({ clinicName: 'Clínica' });
    assert.equal(store.getSettings().autoLockMinutes, 10);
    assert.equal(store.saveClinicInfo({ autoLockMinutes: 5 }).autoLockMinutes, 5);
    assert.equal(store.saveClinicInfo({ autoLockMinutes: 0 }).autoLockMinutes, 0);
    assert.throws(() => store.saveClinicInfo({ autoLockMinutes: 7 }), /0, 5, 10 o 15/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
