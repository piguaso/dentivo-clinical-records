'use strict';

const config = require('./clinicalConfig');
const { buildOdontogramSVG, buildOdontogramTableHTML } = require('./odontogramPrint');

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
}

function value(value) {
  return esc(value || '—');
}

function fieldCell(label, fieldValue) {
  return `<div><span class="label">${esc(label)}</span><br>${value(fieldValue)}</div>`;
}

function renderRiskHistory(patient) {
  const rows = config.riskGroups.flatMap((group) => group.fields
    .filter(({ key }) => patient.medicalHistory[key] && patient.medicalHistory[key].active)
    .map(({ key, label }) => {
      const entry = patient.medicalHistory[key];
      return `<tr><td>${esc(group.title)}</td><td>${esc(label)}</td><td>${value(entry.detail)}</td></tr>`;
    }));
  return rows.length ? rows.join('') : '<tr><td colspan="3">Sin antecedentes estructurados declarados.</td></tr>';
}

function renderStructuredHistory(patient) {
  const rows = config.structuredHistoryFields.map(({ key, label, detailKey }) => {
    const entry = patient.antecedentesMedicos[key] || {};
    const detail = entry[detailKey] || entry.tipo || '';
    return `<tr><th>${esc(label)}</th><td>${esc(({ si: 'Sí', no: 'No', sin_registrar: 'Sin registrar', no_aplica: 'No aplica' })[entry.estado] || 'Sin registrar')}</td><td>${value(detail)}</td></tr>`;
  });
  return rows.join('');
}

function renderFindings(patient) {
  return buildOdontogramTableHTML(patient.odontogramaRegistros || patient.odontogramFindings || []);
}

function renderSessions(sessions) {
  return sessions.length ? sessions.map((session) => `<tr><td>${session.numero}</td><td>${esc(session.fecha)}</td>
    <td>${value(session.tratamientoSesion)}</td><td>${esc((session.dientesAtendidos || []).join(', ') || '—')}</td></tr>`).join('')
    : '<tr><td colspan="4">Sin sesiones registradas.</td></tr>';
}

function formatHistoryReviewDate(patient) {
  const date = new Date(patient.antecedentesRevisadosAt || patient.createdAt || '');
  return Number.isNaN(date.getTime()) ? 'Sin fecha' : date.toLocaleString('es-MX');
}

function validateConsentForExport(rawPatient, allowWithoutConsent = false) {
  const patient = config.normalizePatient(rawPatient);
  if (!patient.consent.accepted && !allowWithoutConsent) throw new Error('No se puede emitir la historia clínica sin consentimiento informado aceptado.');
  if (patient.consent.accepted && !patient.consent.representativeName) throw new Error('Registra el nombre del paciente o de su tutor/responsable antes de emitir la historia clínica.');
  return patient;
}

function buildClinicalRecordHTML(rawPatient, settings = {}, logoDataUrl = '', emittedAt = new Date()) {
  const patient = config.normalizePatient(rawPatient);
  const alerts = config.getRiskAlerts(patient);
  const emitted = new Date(emittedAt);
  const emittedDate = emitted.toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const emittedTime = emitted.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
  const profile = patient.clinicalProfile;
  const signedBy = patient.consent.representativeName || patient.nombre;
  const logo = logoDataUrl && /^data:image\/[a-zA-Z0-9.+-]+;base64,/.test(logoDataUrl)
    ? `<img class="brand-logo" src="${esc(logoDataUrl)}" alt="Logotipo de la clínica">` : '';
  const alertHTML = alerts.length
    ? `<div class="safety-alert"><strong>ALERTA DE SEGURIDAD CLÍNICA — RIESGO VITAL</strong><ul>${alerts.map((alert) =>
      `<li><b>${esc(alert.label)}${alert.detail ? ` — ${esc(alert.detail)}` : ''}.</b> ${esc(alert.precaution)}</li>`).join('')}</ul></div>`
    : '';
  const riskSummary = alerts.length
    ? `<p class="consent-risk"><strong>Riesgos declarados y comentados con el paciente:</strong> ${alerts.map((alert) =>
      `${esc(alert.label)}${alert.detail ? ` — ${esc(alert.detail)}` : ''}`).join('; ')}.</p>` : '';
  const examFields = config.examGroups.flatMap((group) => group.fields.map(({ key, label }) => [label, patient.exam[key]]))
    .map(([label, examValue]) => `<tr><th>${esc(label)}</th><td>${value(examValue)}</td></tr>`).join('');
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><style>
    @page{size:Letter;margin:17mm 15mm 19mm}
    *{box-sizing:border-box}
    body{font-family:Arial,sans-serif;color:#17211F;font-size:10pt;line-height:1.35;margin:0}
    h1{font-size:20pt;margin:0 0 2mm;letter-spacing:.3pt;color:#165B50}
    h2{font-size:11.5pt;margin:0 0 2mm}
    h3{font-size:10pt;margin:3mm 0 1.5mm;color:#165B50}
    p{margin:1.5mm 0 2mm}
    .header{display:flex;justify-content:space-between;align-items:center;padding-bottom:5mm;border-bottom:1px solid #D7E0DC;margin-bottom:6mm}
    .brand{display:flex;align-items:center;gap:4mm}.brand-logo{max-width:31mm;max-height:22mm;object-fit:contain}
    .brand-copy{font-size:8pt;color:#5C6B67}.brand-copy strong{display:block;color:#165B50;font-size:13pt;letter-spacing:.6pt}
    .folio-card{border:1px solid #C7D5D0;border-left:3px solid #165B50;padding:3mm 4mm;min-width:42mm}
    .folio-card strong{display:block;font-size:12pt}.folio-card span{display:block;font-size:8pt;color:#5C6B67;margin-top:1mm}
    .section-title{border-left:3px solid #0E5C56;background:#EDF4F2;padding:1.5mm 0 1.5mm 2.5mm;margin:5mm 0 2mm;break-after:avoid}
    .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:2mm 4mm;margin:2mm 0 3mm}
    .label{font-size:7.5pt;text-transform:uppercase;letter-spacing:.35pt;color:#65736F}
    table{width:100%;border-collapse:collapse;margin:2mm 0 4mm;break-inside:auto}
    thead{display:table-header-group}tr{break-inside:avoid}
    th,td{border:1px solid #DDE4E1;padding:1.5mm 2mm;text-align:left;vertical-align:top;font-size:8.5pt}
    th{background:#EDF1EF;font-weight:700}
    .safety-alert{border:1px solid #B74B42;border-left:4px solid #9E3B33;background:#FFF3F0;padding:3mm;margin:2mm 0 4mm;break-inside:avoid}
    .safety-alert strong{color:#8D2720}.safety-alert ul{margin:1mm 0 0;padding-left:5mm}
    .safety-alert li{margin:1mm 0}
    .odontogram-wrap{border:1px solid #DDE4E1;padding:2mm 2mm 1mm;break-inside:avoid}
    .surface-odontogram{display:block;width:100%;height:auto}
    .legend{display:flex;justify-content:center;gap:7mm;margin-top:2mm;font-size:8pt}
    .legend span:before{content:"";display:inline-block;width:3mm;height:3mm;margin-right:1.5mm;border-radius:1mm;background:var(--stage)}
    .findings th,.findings td{font-size:7.5pt;padding:1.3mm}
    .odontogram-page{page-break-before:always;break-before:page;position:relative}
    .watermark{position:absolute;inset:30mm 0 auto;z-index:-1;opacity:.06;text-align:center;color:#0E5C56;font-weight:bold;font-size:22pt;letter-spacing:1pt}
    .watermark img{display:block;max-height:24mm;max-width:48mm;object-fit:contain;margin:0 auto 2mm}
    .consent-page{break-before:auto}
    .consent-box{border:1px solid #C9D4D0;border-radius:2mm;padding:4mm 5mm;break-inside:avoid}
    .consent-box h2{font-size:10.5pt;text-align:center;margin:0 0 3mm}
    .consent-box p{font-size:8.8pt;text-align:justify;margin:2mm 0}
    .consent-risk{background:#FFF3F0;border-left:3px solid #9E3B33;padding:2mm}
    .signatures{display:grid;grid-template-columns:1fr 1fr;gap:12mm;margin-top:15mm;break-inside:avoid}
    .signature-cell{border-top:1px solid #66736F;padding-top:2mm;text-align:center;font-size:8pt;min-height:16mm}
    .signature-image{max-height:19mm;max-width:60mm;display:block;margin:0 auto 1mm}
    .signature-name{font-weight:bold;font-size:9pt}
    .muted{color:#65736F;font-size:8pt}
  </style></head><body>
    <header class="header">
      <div class="brand">${logo}<div class="brand-copy"><strong>${esc(settings.clinicName || 'Clínica dental')}</strong>ODONTOLOGÍA INTEGRAL<br>
        Responsable: ${esc(settings.doctorName || 'Odontólogo responsable')}<br>Cédula profesional ${esc(settings.cedula || '—')}</div></div>
      <div class="folio-card"><strong>HISTORIA CLÍNICA</strong><span>FOLIO ${esc(patient.folio)}</span><span>Emitido ${emittedDate}</span></div>
    </header>

    <section>
      <div class="section-title"><h2>Datos del paciente</h2></div>
      <div class="grid">
        ${fieldCell('Nombre', patient.nombre)}${fieldCell('Fecha de nacimiento', patient.fechaNacimiento)}
        ${fieldCell('Edad', ageFromBirth(patient.fechaNacimiento))}${fieldCell('Teléfono', patient.telefono)}
        ${fieldCell('Sexo', patient.sexo || profile.sexo)}${fieldCell('Nacionalidad', patient.nacionalidad)}
        ${fieldCell('Ocupación', profile.ocupacion)}${fieldCell('Referencia', profile.referencia)}
        ${fieldCell('Domicilio', patient.domicilio)}${fieldCell('Contacto de emergencia', patient.contactoEmergenciaNombre || profile.contactoEmergencia)}
        ${fieldCell('Teléfono de emergencia', patient.contactoEmergenciaTel || profile.telefonoEmergencia)}${fieldCell('Tipo de consulta', Array.isArray(patient.tipoConsulta) ? patient.tipoConsulta.join(', ') : profile.tipoConsulta)}
        ${fieldCell('Médico tratante y teléfono', patient.medicoTratanteNombreTel)}${fieldCell('Fecha de inicio de tratamiento', patient.fechaInicioTratamiento || profile.fechaInicioTratamiento)}
        ${fieldCell('Fecha estimada de término', patient.fechaTerminoEstimado || profile.fechaEstimadaTermino)}
      </div>
      <div class="grid">${Object.entries(patient.signosVitales || {}).filter(([, fieldValue]) => fieldValue).map(([key, fieldValue]) =>
        fieldCell(({ pesoKg: 'Peso (kg)', tensionArterial: 'Tensión arterial', frecuenciaCardiaca: 'Frecuencia cardíaca', saturacionO2: 'Saturación O₂',
          glucemiaCapilar: 'Glucemia capilar', clasificacionASA: 'Clasificación ASA' })[key] || key, fieldValue)).join('')}</div>
    </section>

    <section>
      <div class="section-title"><h2>Antecedentes médicos y factores de riesgo</h2></div>
      <div class="grid">${fieldCell('Antecedentes revisados', formatHistoryReviewDate(patient))}
        ${fieldCell('Revisado por', patient.antecedentesRevisadosPor || 'No registrado')}</div>
      ${alertHTML}
      <table><thead><tr><th>Antecedente</th><th>Estado</th><th>Detalle</th></tr></thead><tbody>${renderStructuredHistory(patient)}</tbody></table>
      <table><thead><tr><th>Grupo</th><th>Antecedente</th><th>Detalle</th></tr></thead><tbody>${renderRiskHistory(patient)}</tbody></table>
      ${fieldCell('Condiciones diagnosticadas', patient.antecedentesMedicos.condicionesDiagnosticadas.detalle)}
      ${fieldCell('Notas adicionales', patient.antecedentesMedicos.notasAdicionales || patient.padecimientos)}
    </section>

    <section>
      <div class="section-title"><h2>Examen clínico estomatológico</h2></div>
      <table><tbody>${examFields}</tbody></table>
    </section>

    <section>
      <div class="section-title"><h2>Tratamiento</h2></div>
      <div class="grid">
        ${fieldCell('Motivo de consulta', patient.motivo)}${fieldCell('Tratamiento a realizar', patient.tratamiento)}
        ${fieldCell('Duración estimada', patient.duracionEstimada)}
      </div>
    </section>

    <section class="odontogram-page">
      <div class="watermark">${logo}<div>${esc(settings.clinicName || 'CLÍNICA')} · ODONTOLOGÍA INTEGRAL</div></div>
      <div class="section-title"><h2>Odontograma clínico · dentición ${patient.odontogramaModo || 'permanente'}</h2></div>
      <div class="odontogram-wrap">${buildOdontogramSVG(patient.odontogramaRegistros || patient.odontogramFindings, patient.odontogramaModo)}
        <div class="legend">${config.stageOptions.map((stage) => `<span style="--stage:${stage.color}">${esc(stage.label)}</span>`).join('')}</div>
      </div>
      <table class="findings"><thead><tr><th>Diente</th><th>Superficie</th><th>Hallazgo</th><th>Etapa</th><th>Nota</th><th>Registro</th></tr></thead>
        <tbody>${renderFindings(patient)}</tbody></table>
    </section>

    <section>
      <div class="section-title"><h2>Historial de sesiones</h2></div>
      <table><thead><tr><th>#</th><th>Fecha</th><th>Tratamiento realizado</th><th>Dientes atendidos</th></tr></thead>
        <tbody>${renderSessions(patient.sessions || [])}</tbody></table>
    </section>

    <section class="consent-page">
      <div class="section-title"><h2>Declaración y consentimiento informado</h2></div>
      <div class="consent-box">
        ${riskSummary}
        <h2>${esc(config.consentTitle)}</h2>
        ${config.consentParagraphs.map((paragraph) => `<p>${esc(paragraph)}</p>`).join('')}
        <p class="muted">Aceptación registrada: ${patient.consent.accepted ? esc(new Date(patient.consent.acceptedAt || emitted.toISOString()).toLocaleString('es-MX')) : 'No aceptada'}.</p>
        <div class="signatures">
          <div class="signature-cell">${patient.consent.signatureDataUrl ? `<img class="signature-image" src="${esc(patient.consent.signatureDataUrl)}" alt="Firma digital">` : '<div style="height:16mm"></div>'}
            <div class="signature-name">${esc(signedBy)}</div>
            ${patient.consent.relationship ? `<div>${esc(patient.consent.relationship)}</div>` : ''}
            <div>${patient.consentimientoLegal.esTutorLegal ? 'Tutor o responsable legal de menor de edad' : 'Paciente o responsable legal'}</div>
            <div>Declaro que lo que suscribo es verdad y acepto los términos anteriores.</div>
          </div>
          <div class="signature-cell"><div style="height:16mm"></div>
            <div class="signature-name">${esc(settings.doctorName || 'Odontólogo responsable')}</div>
            <div>Cédula profesional ${esc(settings.cedula || '—')} · Firma del responsable</div>
          </div>
        </div>
      </div>
    </section>
  </body></html>`;
}

function buildClinicalRecordFooter(rawPatient, emittedAt = new Date()) {
  const patient = config.normalizePatient(rawPatient);
  const emitted = new Date(emittedAt);
  const date = emitted.toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = emitted.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
  return `<div style="width:100%;margin:0 15mm;padding-top:2mm;border-top:1px solid #DDE4E1;display:flex;justify-content:space-between;font:7.5px Arial,sans-serif;color:#5C6B67">
    <span>Dentivo · Historia clínica · Folio ${esc(patient.folio)}</span>
    <span>Emitido ${date}, ${time} · Página <span class="pageNumber"></span> de <span class="totalPages"></span></span>
  </div>`;
}

function ageFromBirth(dateValue) {
  if (!dateValue) return '';
  const birth = new Date(`${dateValue}T00:00:00`);
  if (Number.isNaN(birth.getTime())) return '';
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  if (now.getMonth() < birth.getMonth() || (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate())) age--;
  return age >= 0 ? `${age} años` : '';
}

module.exports = { buildClinicalRecordHTML, buildClinicalRecordFooter, ageFromBirth, validateConsentForExport };
