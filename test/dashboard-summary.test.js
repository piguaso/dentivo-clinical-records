'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const DataStore = require('../src/dataStore');
const clinicalConfig = require('../src/clinicalConfig');

function createStore() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dentivo-dashboard-'));
  return { directory, store: new DataStore(path.join(directory, 'historias-clinicas.json')) };
}

function localDateKey(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function daysAgo(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() - days);
  return localDateKey(result);
}

function patient(store, name, createdAt, extra = {}) {
  return store.upsertPatient({
    nombre: name,
    telefono: `555-${name.length}`,
    costoTotal: 0,
    createdAt,
    consentimientoLegal: { aceptado: true },
    ...clinicalConfig.createClinicalDefaults(),
    ...extra,
  });
}

test('dashboard summary returns local-day appointments, recall exclusions, attention and counts', () => {
  const { directory, store } = createStore();
  try {
    const now = new Date(2026, 11, 14, 12, 0);
    const today = localDateKey(now);
    const oldCreatedAt = new Date(now);
    oldCreatedAt.setDate(oldCreatedAt.getDate() - 181);
    const old = patient(store, 'Paciente antiguo', oldCreatedAt.toISOString());
    const oldRecord = store.data.patients.find((entry) => entry.id === old.id);
    oldRecord.antecedentesRevisadosAt = oldCreatedAt.toISOString();
    oldRecord.medicalHistoryReviewedAt = oldCreatedAt.toISOString();
    const futureScheduled = patient(store, 'Con cita futura', oldCreatedAt.toISOString());
    const oldVisit = patient(store, 'Visita antigua', now.toISOString());
    store.addSession(oldVisit.id, { fecha: daysAgo(now, 181), tratamientoSesion: 'Consulta anterior' });
    const removed = patient(store, 'En papelera', oldCreatedAt.toISOString());
    store.deletePatient(removed.id, 'usuario');

    store.addCita({ patientId: old.id, fecha: today, hora: '11:00', titulo: 'Control tarde', estado: 'confirmada' });
    store.addCita({ fecha: today, hora: '9:00', titulo: 'Consulta libre', pacienteNombreLibre: 'Visita', estado: 'pendiente' });
    store.addCita({ patientId: futureScheduled.id, fecha: today, hora: '10:00', titulo: 'Control temprano', estado: 'pendiente' });
    store.addCita({
      patientId: futureScheduled.id,
      fecha: daysAgo(now, -10),
      hora: '10:00',
      titulo: 'Cita futura',
      estado: 'confirmada',
    });

    const summary = store.getDashboardSummary(now);
    assert.deepEqual(summary.todayCitas.map((cita) => cita.hora), ['9:00', '10:00', '11:00']);
    assert.equal(summary.todayCitas[0].patientId, null);
    assert.equal(summary.todayCitas[2].pacienteNombre, old.nombre);
    assert.deepEqual(summary.recallPatients.map((entry) => entry.id).sort(), [old.id, oldVisit.id].sort());
    assert.ok(summary.recallPatients.every((entry) => entry.daysSinceVisit === 181 && entry.telefono));
    assert.equal(summary.attentionPatients.some((entry) => entry.id === old.id && entry.needsHistoryReview), true);
    assert.equal(summary.attentionPatients.some((entry) => entry.id === removed.id), false);
    assert.deepEqual(summary.stats, {
      totalPacientesActivos: 3,
      citasHoy: 3,
      pacientesConSaldoPendiente: 0,
      pacientesRecall: 2,
    });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('dashboard ignores cancelled or completed future appointments for recall and handles invalid visit dates', () => {
  const { directory, store } = createStore();
  try {
    const now = new Date(2026, 11, 14, 12, 0);
    const oldCreatedAt = new Date(now);
    oldCreatedAt.setDate(oldCreatedAt.getDate() - 181);
    const old = patient(store, 'Paciente recordatorio', oldCreatedAt.toISOString(), { costoTotal: 1000 });
    store.addCita({ patientId: old.id, fecha: daysAgo(now, -2), hora: '10:00', titulo: 'Cancelada', estado: 'cancelada' });
    store.addCita({ patientId: old.id, fecha: daysAgo(now, -3), hora: '10:00', titulo: 'Completada', estado: 'completada' });
    const invalid = patient(store, 'Sin fecha confiable', '');
    store.data.patients.find((entry) => entry.id === invalid.id).createdAt = '';

    const summary = store.getDashboardSummary(now);
    assert.deepEqual(summary.recallPatients.map((entry) => entry.id), [old.id]);
    assert.equal(summary.stats.pacientesConSaldoPendiente, 1);
    assert.equal(summary.recallPatients[0].daysSinceVisit, 181);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
