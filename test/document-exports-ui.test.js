'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'renderer', 'renderer.js'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'renderer', 'styles.css'), 'utf8');

test('post-operative and attendance PDF forms expose their required fields and six care templates', () => {
  for (const id of [
    'postOpModal', 'postOpTemplate', 'postOpDate', 'postOpText', 'postOpMedications',
    'justificationModal', 'justificationDate', 'justificationTimeIn', 'justificationTimeOut',
    'justificationDestination', 'justificationText',
  ]) {
    assert.ok(html.includes(`id="${id}"`), `missing document export field ${id}`);
  }
  const postOpOptions = html.match(/<option value="(?:Extracción dental|Endodoncia|Implante dental|Cirugía oral|Tratamiento periodontal|Restauración dental)">/g) || [];
  assert.equal(postOpOptions.length, 6);
  assert.match(html, /onclick="openPostOpModal\(\)"/);
  assert.match(html, /onclick="openJustificationModal\(\)"/);
  assert.match(html, /role="dialog" aria-modal="true"[^>]*aria-labelledby=/);
  assert.match(styles, /\.document-modal-card[\s\S]*?background:var\(--panel\)/);
});

test('document export forms validate and submit patient-specific requests through the exposed API', () => {
  assert.match(renderer, /api\.exportPostOpPDF\(\{[\s\S]*?patientId:\s*currentPatientId[\s\S]*?template:[\s\S]*?medications,/);
  assert.match(renderer, /api\.exportJustificationPDF\(\{[\s\S]*?patientId:\s*currentPatientId[\s\S]*?timeIn,[\s\S]*?timeOut,[\s\S]*?destination:/);
  assert.match(renderer, /form\.reportValidity\(\)/);
  assert.match(renderer, /timeOut < timeIn/);
  assert.match(renderer, /Indicaciones postoperatorias guardadas correctamente/);
  assert.match(renderer, /Justificante de asistencia guardado correctamente/);
  assert.match(renderer, /Exportación cancelada; no se guardó ningún archivo/);
  assert.match(renderer, /event\.key === 'Escape'[\s\S]*?closeDocumentModal/);
});
