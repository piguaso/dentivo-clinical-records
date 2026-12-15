'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const DataStore = require('../src/dataStore');
const clinicalConfig = require('../src/clinicalConfig');
const odontogram = require('../src/odontogram');
const { buildClinicalRecordHTML, buildClinicalRecordFooter, validateConsentForExport } = require('../src/clinicalRecordPrint');
const { buildOdontogramTableHTML } = require('../src/odontogramPrint');

function createLegacyStore() {
  const directory = path.join(__dirname, `.test-data-clinical-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, 'historias-clinicas.json');
  fs.writeFileSync(file, JSON.stringify({
    settings: null,
    patients: [{
      id: 1, folio: 8, nombre: 'Paciente legado', fechaNacimiento: '1990-01-15',
      padecimientos: 'Alergia registrada en versión anterior', tratamiento: 'Revisión',
      costoTotal: 500, anticipo: 100, dientesPlan: [15],
    }],
    sessions: [], photos: [], citas: [], nextFolio: 9, nextPatientId: 2,
  }));
  return { directory, store: new DataStore(file) };
}

test('normaliza expedientes antiguos sin perder sus datos existentes', () => {
  const { directory, store } = createLegacyStore();
  try {
    const patient = store.getPatient(1);
    assert.equal(patient.nombre, 'Paciente legado');
    assert.equal(patient.padecimientos, 'Alergia registrada en versión anterior');
    assert.equal(patient.tratamiento, 'Revisión');
    assert.equal(patient.clinicalProfile.sexo, '');
    assert.equal(patient.consent.accepted, false);
    assert.equal(patient.antecedentesMedicos.notasAdicionales, 'Alergia registrada en versión anterior');
    assert.equal(patient.antecedentesMedicos.enfermedades.otrosDetalle, 'Alergia registrada en versión anterior');
    assert.equal(patient.odontogramaRegistros.length, 1);
    assert.equal(patient.odontogramaRegistros[0].diente, 15);
    assert.equal(patient.odontogramaRegistros[0].etapa, 'Por tratar');
    assert.equal(patient.medicalHistory.endocarditis.active, false);
    const persisted = JSON.parse(fs.readFileSync(store.filePath, 'utf8')).patients[0];
    assert.ok(Number.isFinite(Date.parse(persisted.antecedentesRevisadosAt)));
    assert.equal(persisted.odontogramaModo, 'permanente');
    assert.equal(persisted.signosVitales.pesoKg, '');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('proyecta adjuntos de citas ligadas en el expediente sin duplicar archivos', () => {
  const { directory, store } = createLegacyStore();
  try {
    const cita = store.addCita({
      patientId: 1, titulo: 'Consulta', fecha: '2026-03-01', hora: '10:00',
    });
    store.addPhotoRecords([
      {
        ownerType: 'patient', ownerId: 1, storedName: 'patient-1.jpg',
        originalName: 'intraoral.jpg', fileExt: '.jpg', mimeType: 'image/jpeg', caption: 'Vista frontal',
      },
      {
        ownerType: 'cita', ownerId: cita.id, storedName: 'cita-1.pdf',
        originalName: 'radiografia.pdf', fileExt: '.pdf', mimeType: 'application/pdf',
      },
      {
        ownerType: 'cita', ownerId: cita.id, storedName: 'patient-1.jpg',
        originalName: 'duplicado.jpg', fileExt: '.jpg', mimeType: 'image/jpeg',
      },
    ]);

    const photos = store.getPatient(1).fotos;
    assert.equal(photos.length, 2);
    assert.equal(photos.find((photo) => photo.origin === 'patient').caption, 'Vista frontal');
    const linkedPhoto = photos.find((photo) => photo.origin === 'cita');
    assert.equal(linkedPhoto.originalName, 'radiografia.pdf');
    assert.equal(linkedPhoto.sourceCitaFecha, '2026-03-01');
    assert.equal(linkedPhoto.sourceCitaId, cita.id);
    assert.equal(store.listPhotos('cita', cita.id)[0].mimeType, 'application/pdf');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('inicializa la revisión de antecedentes desde createdAt y aplica el umbral de 180 días', () => {
  const createdAt = '2025-01-01T10:00:00.000Z';
  const patient = clinicalConfig.normalizePatient({ createdAt });
  assert.equal(patient.antecedentesRevisadosAt, createdAt);
  assert.equal(patient.antecedentesRevisadosPor, '');
  assert.equal(clinicalConfig.needsHistoryReview(patient, Date.parse(createdAt) + 180 * 24 * 60 * 60 * 1000), false);
  assert.equal(clinicalConfig.needsHistoryReview(patient, Date.parse(createdAt) + 181 * 24 * 60 * 60 * 1000), true);
  const migratedReview = clinicalConfig.normalizePatient({
    createdAt, medicalHistoryReviewedAt: '2025-04-02T10:00:00.000Z', medicalHistoryReviewedBy: 'Dra. Test',
  });
  assert.equal(migratedReview.antecedentesRevisadosAt, '2025-04-02T10:00:00.000Z');
  assert.equal(migratedReview.antecedentesRevisadosPor, 'Dra. Test');
});

test('deriva odontograma legacy de dientesPlan y dientesTratadosManual', () => {
  const patient = clinicalConfig.normalizePatient({
    nombre: 'Paciente legacy',
    dientesPlan: [15],
    dientesTratadosManual: [37],
  });
  assert.deepEqual(patient.odontogramaRegistros.map(({ diente, etapa }) => [diente, etapa]), [
    [15, 'Por tratar'], [37, 'Realizado'],
  ]);
});

test('conserva múltiples hallazgos independientes y guarda su trazabilidad', () => {
  const { directory, store } = createLegacyStore();
  try {
    const clinical = clinicalConfig.createClinicalDefaults();
    const findings = [
      { id: 'a', tooth: 22, surface: 'Incisal', finding: 'Sellador', stage: 'initial', note: '', operator: 'Pachis', recordedAt: '2026-07-17T12:00:00.000Z' },
      { id: 'b', tooth: 22, surface: 'Facial', finding: 'Sellador', stage: 'initial', note: '', operator: 'Pachis', recordedAt: '2026-07-17T12:01:00.000Z' },
      { id: 'c', tooth: 22, surface: 'Facial', finding: 'Caries', stage: 'planned', note: 'Revisar', operator: 'Pachis', recordedAt: '2026-07-17T12:02:00.000Z' },
    ];
    const saved = store.upsertPatient({
      id: 1, nombre: 'Paciente legado', dientesPlan: [15], ...clinical,
      odontogramFindings: findings,
    });
    assert.equal(saved.odontogramFindings.length, 4);
    assert.equal(saved.odontogramFindings.filter((entry) => entry.surface === 'Facial').length, 2);
    assert.equal(saved.odontogramFindings[0].operator, 'Pachis');
    assert.equal(saved.odontogramaRegistros.length, 4);
    assert.equal(saved.odontogramaRegistros.some((entry) => entry.diente === 15 && entry.etapa === 'Por tratar'), true);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('acepta el esquema canónico y conserva los datos legacy en actualizaciones parciales', () => {
  const { directory, store } = createLegacyStore();
  try {
    const saved = store.upsertPatient({
      id: 1,
      nombre: 'Paciente legado',
      sexo: 'Femenino',
      signosVitales: { tensionArterial: '150/95', saturacionO2: '98', clasificacionASA: 'ASA III' },
      antecedentesMedicos: {
        condicionesDiagnosticadas: { estado: 'si', condiciones: ['Hipertensión'], detalle: 'En control' },
        medicamentoGLP1: { estado: 'si', detalle: 'Semaglutida' },
        enfermedades: { hipertension: true },
      },
      examenEstomatologico: { tejidosDuros: { esmalte: 'Íntegro', observaciones: 'Sin lesión' } },
      consentimientoLegal: { aceptado: false, esTutorLegal: false, riesgosInformados: ['Hipertensión'] },
    });
    assert.equal(saved.sexo, 'Femenino');
    assert.equal(saved.signosVitales.tensionArterial, '150/95');
    assert.equal(saved.signosVitales.clasificacionASA, 'ASA III');
    assert.deepEqual(saved.antecedentesMedicos.condicionesDiagnosticadas.condiciones, ['Hipertensión']);
    assert.equal(saved.antecedentesMedicos.medicamentoGLP1.estado, 'si');
    assert.equal(saved.examenEstomatologico.tejidosDuros.observaciones, 'Sin lesión');
    assert.equal(saved.consentimientoLegal.aceptado, false);
    assert.equal(saved.padecimientos, 'Alergia registrada en versión anterior');
    assert.deepEqual(saved.dientesPlan, [15]);
    const alertLabels = clinicalConfig.getRiskAlerts(saved).map((alert) => alert.label);
    assert.equal(alertLabels.some((label) => label.includes('Hipertensión')), true);
    assert.equal(alertLabels.some((label) => label.includes('GLP-1')), true);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('mapea las superficies FDI y dibuja implante completo con símbolo', () => {
  assert.equal(new Set([...odontogram.UPPER_FDI, ...odontogram.LOWER_FDI]).size, 32);
  assert.deepEqual(odontogram.surfaceNames(15), {
    left: 'Distal', right: 'Mesial', top: 'Vestibular', bottom: 'Palatino', center: 'Oclusal',
  });
  assert.deepEqual(odontogram.surfaceNames(22), {
    left: 'Mesial', right: 'Distal', top: 'Facial', bottom: 'Palatino', center: 'Incisal',
  });
  assert.equal(odontogram.surfaceNames(35).bottom, 'Lingual');
  assert.equal(odontogram.surfaceNames(45).center, 'Oclusal');
  assert.deepEqual(odontogram.COLORS, { initial: '#B0713C', planned: '#A8432B', completed: '#0E5C56' });
  const svg = odontogram.buildOdontogramSVG([
    { tooth: 37, surface: 'Diente completo', finding: 'Implante', stage: 'initial' },
  ]);
  assert.match(svg, /<text[^>]*>I<\/text>/);
  assert.match(svg, /NOMENCLATURA FDI · SUPERFICIES DENTALES/);
  assert.ok(svg.indexOf('>18</text>') < svg.indexOf('>17</text>'));
  assert.ok(svg.indexOf('>11</text>') < svg.indexOf('>21</text>'));
});

test('genera dentición temporal y mixta sin ocultar hallazgos permanentes al cambiar de modo', () => {
  assert.deepEqual(odontogram.UPPER_PRIMARY_FDI, [55, 54, 53, 52, 51, 61, 62, 63, 64, 65]);
  assert.deepEqual(odontogram.LOWER_PRIMARY_FDI, [85, 84, 83, 82, 81, 71, 72, 73, 74, 75]);
  assert.deepEqual(odontogram.surfaceNames(51), {
    left: 'Distal', right: 'Mesial', top: 'Facial', bottom: 'Palatino', center: 'Incisal',
  });
  assert.deepEqual(odontogram.surfaceNames(85), {
    left: 'Distal', right: 'Mesial', top: 'Vestibular', bottom: 'Lingual', center: 'Oclusal',
  });
  const permanentFinding = { tooth: 15, surface: 'Distal', finding: 'Caries', stage: 'planned' };
  const temporal = odontogram.buildOdontogramSVG([permanentFinding], true, 'temporal');
  assert.match(temporal, /data-tooth="15"/);
  assert.match(temporal, /data-tooth="55"/);
  assert.match(temporal, /data-surface="Distal"/);
  const mixed = odontogram.buildOdontogramSVG([permanentFinding], true, 'mixta');
  assert.match(mixed, /data-tooth="75"/);
  assert.match(mixed, /data-tooth="48"/);
  assert.match(odontogram.buildOdontogramSVG([{ tooth: 51, surface: 'Incisal', finding: 'Sellador' }], true, 'permanente'), /data-tooth="51"/);
});

test('calcula límites orientativos con validación, medio cartucho y advertencias', () => {
  assert.equal(clinicalConfig.HISTORY_REVIEW_DAYS, 180);
  assert.deepEqual(clinicalConfig.sessionNoteTemplates.map((template) => template.label), [
    'Profilaxis y detartraje',
    'Restauración con resina',
    'Extracción simple',
    'Curetaje / Raspado radicular',
    'Sellador de fosetas y fisuras',
    'Control / Revisión postoperatoria',
  ]);
  assert.deepEqual(clinicalConfig.anestheticOptions.map((option) => option.label), [
    'Lidocaína 2% con epinefrina',
    'Lidocaína 2% sin vasoconstrictor',
    'Articaína 4% con epinefrina',
    'Mepivacaína 3% sin vasoconstrictor',
    'Mepivacaína 2% con vasoconstrictor',
  ]);
  assert.deepEqual(clinicalConfig.anestheticOptions.map(({ mgPerKg, absoluteMaxMg, mgPerCartridge }) =>
    [mgPerKg, absoluteMaxMg, mgPerCartridge]), [
    [4.4, 300, 36], [4.4, 300, 36], [7, 500, 72], [4.4, 300, 54], [4.4, 300, 36],
  ]);
  assert.deepEqual([
    clinicalConfig.anestheticOptions[0].adultReferenceMgPerKg,
    clinicalConfig.anestheticOptions[0].adultReferenceMaxMg,
  ], [7, 500]);
  const articaine = clinicalConfig.calculateAnestheticDose(50, 'articaine-4-epi', { ageYears: 3, cardiovascularRisk: true });
  assert.equal(articaine.maximumDoseMg, 350);
  assert.equal(articaine.maximumCartridges, 4.5);
  assert.match(articaine.warnings.join(' '), /menores de 4 años/);
  assert.match(articaine.warnings.join(' '), /hipertensión/);
  assert.match(articaine.warnings.join(' '), /epinefrina 0\.04 mg.*2 cartuchos/);
  assert.equal(clinicalConfig.calculateAnestheticDose(50, 'lidocaine-2-plain').maximumDoseMg, 220);
  assert.equal(clinicalConfig.calculateAnestheticDose(50, 'mepivacaine-3-plain').maximumCartridges, 4);
  assert.equal(clinicalConfig.calculateAnestheticDose(50, 'mepivacaine-2-epi').maximumCartridges, 6);
  const capped = clinicalConfig.calculateAnestheticDose(100, 'lidocaine-2-epi');
  assert.equal(capped.maximumDoseMg, 300);
  assert.equal(capped.maximumCartridges, 8);
  assert.throws(() => clinicalConfig.calculateAnestheticDose(0, 'lidocaine-2-epi'), /peso válido/);
  assert.throws(() => clinicalConfig.calculateAnestheticDose(40, 'articaine-4-epi', { ageYears: 121 }), /edad válida/);
});

test('marca alertas vitales y exporta el resumen clínico, tabla de seis columnas y consentimiento', () => {
  const defaults = clinicalConfig.createClinicalDefaults();
  defaults.medicalHistory.hipertension = { active: true, detail: 'Descompensada' };
  defaults.consent = { accepted: true, representativeName: 'Paciente legado', relationship: '', acceptedAt: '2026-07-17T12:00:00.000Z', signatureDataUrl: '' };
  const patient = {
    id: 1, folio: 8, nombre: 'Paciente legado', fechaNacimiento: '1990-01-15',
    antecedentesRevisadosAt: '2026-07-17T11:00:00.000Z', antecedentesRevisadosPor: 'Pachis',
    odontogramaModo: 'mixta',
    padecimientos: '', sesiones: [], ...defaults,
    odontogramFindings: [
      { tooth: 15, surface: 'Distal', finding: 'Vigilancia', stage: 'initial', note: '', operator: 'Pachis', recordedAt: '2026-07-17T12:00:00.000Z' },
      { tooth: 51, surface: 'Incisal', finding: 'Sellador', stage: 'planned', note: '', operator: 'Pachis', recordedAt: '2026-07-17T12:01:00.000Z' },
    ],
  };
  const alerts = clinicalConfig.getRiskAlerts(patient);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].label, 'Hipertensión arterial');
  assert.throws(() => validateConsentForExport({ nombre: 'Sin consentimiento' }), /sin consentimiento informado aceptado/);
  assert.throws(() => validateConsentForExport({ nombre: 'Sin representante', consent: { accepted: true } }), /Registra el nombre/);
  assert.equal(validateConsentForExport({ nombre: 'Sin consentimiento' }, true).consent.accepted, false);
  assert.equal(validateConsentForExport(patient).nombre, 'Paciente legado');
  const html = buildClinicalRecordHTML(patient, { clinicName: 'ODOINTEGRA', doctorName: 'Alejandra Gomez', cedula: '42345124' });
  const findingsTable = html.match(/<table class="findings">[\s\S]*?<\/table>/)[0];
  const footer = buildClinicalRecordFooter(patient, new Date('2026-07-17T12:00:00.000Z'));
  for (const text of [
    'ALERTA DE SEGURIDAD CLÍNICA', 'DECLARACIÓN DE VERACIDAD, CONSENTIMIENTO INFORMADO',
    'NOM-004-SSA3-2012', 'NOM-013-SSA2-2015', 'ODOINTEGRA', 'Pachis · 17/7/2026',
    'Diente</th><th>Superficie</th><th>Hallazgo</th><th>Etapa</th><th>Nota</th><th>Registro',
    'Alejandra Gomez', '42345124', 'watermark', 'Condiciones diagnosticadas',
    'Antecedentes revisados', 'Pachis', 'dentición mixta', 'data-tooth="51"',
  ]) assert.ok(html.includes(text), `missing PDF content: ${text}`);
  assert.equal((findingsTable.match(/<th>/g) || []).length, 6);
  const table = buildOdontogramTableHTML([{ diente: 15, superficie: 'Distal', hallazgo: 'Vigilancia', etapa: 'Situación inicial', nota: '', registradoPor: 'Pachis', fechaRegistro: '17/7/2026' }]);
  assert.match(table, /<td>—<\/td>/);
  assert.match(table, /Pachis · 17\/7\/2026/);
  assert.match(buildOdontogramTableHTML([]), /Sin hallazgos registrados en el odontograma/);
  assert.match(footer, /Dentivo · Historia clínica · Folio 8/);
  assert.match(footer, /class="pageNumber"/);
  assert.match(footer, /class="totalPages"/);
  assert.match(footer, /Página/);
});
