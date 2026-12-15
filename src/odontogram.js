'use strict';

(function exposeOdontogram(root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.odontogram = api;
})(typeof window !== 'undefined' ? window : null, () => {
  const UPPER_FDI = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
  const LOWER_FDI = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
  const UPPER_PRIMARY_FDI = [55, 54, 53, 52, 51, 61, 62, 63, 64, 65];
  const LOWER_PRIMARY_FDI = [85, 84, 83, 82, 81, 71, 72, 73, 74, 75];
  const COLORS = { initial: '#B0713C', planned: '#A8432B', completed: '#0E5C56' };
  const SYMBOLS = { Implante: 'I', Ausente: 'X', Extracción: 'X', Corona: 'C', Endodoncia: 'E', Prótesis: 'P' };

  function isAnterior(tooth) {
    const position = tooth % 10;
    return position >= 1 && position <= 3;
  }
  function surfaceNames(tooth) {
    const quadrant = Math.floor(tooth / 10) % 10;
    const right = quadrant === 1 || quadrant === 4 || quadrant === 5 || quadrant === 8;
    const anterior = isAnterior(tooth);
    const upper = quadrant === 1 || quadrant === 2 || quadrant === 5 || quadrant === 6;
    return {
      left: right ? 'Distal' : 'Mesial',
      right: right ? 'Mesial' : 'Distal',
      top: anterior ? 'Facial' : 'Vestibular',
      bottom: upper ? 'Palatino' : 'Lingual',
      center: anterior ? 'Incisal' : 'Oclusal',
    };
  }
  function stageColor(value) {
    return COLORS[value] || COLORS.initial;
  }
  function escapeXml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char]));
  }
  function buildToothMarkup(tooth, x, y, findings = [], interactive = false) {
    const size = 34;
    const centerStart = 11;
    const centerEnd = size - centerStart;
    const surfaces = surfaceNames(tooth);
    const toothFindings = findings.filter((finding) => Number(finding.tooth) === tooth);
    const fullFinding = toothFindings.filter((finding) => finding.surface === 'Diente completo').slice(-1)[0];
    const getFill = (surface) => {
      const finding = toothFindings.filter((entry) => entry.surface === surface).slice(-1)[0];
      return finding ? stageColor(finding.stage) : '#FFFFFF';
    };
    const fullColor = fullFinding ? stageColor(fullFinding.stage) : null;
    const fullSymbol = fullFinding ? (SYMBOLS[fullFinding.finding] || String(fullFinding.finding || '').slice(0, 1).toUpperCase()) : '';
    const group = [`<g class="odontogram-tooth${interactive ? ' interactive' : ''}" data-tooth="${tooth}" transform="translate(${x} ${y})">`];
    group.push(`<rect class="tooth-outline" x="0" y="0" width="${size}" height="${size}" fill="${fullColor || '#FFFFFF'}" stroke="#60706B" stroke-width="1"/>`);
    const faces = [
      { key: 'top', name: surfaces.top, points: `0,0 ${size},0 ${centerEnd},${centerStart} ${centerStart},${centerStart}` },
      { key: 'bottom', name: surfaces.bottom, points: `0,${size} ${size},${size} ${centerEnd},${centerEnd} ${centerStart},${centerEnd}` },
      { key: 'left', name: surfaces.left, points: `0,0 ${centerStart},${centerStart} ${centerStart},${centerEnd} 0,${size}` },
      { key: 'right', name: surfaces.right, points: `${size},0 ${size},${size} ${centerEnd},${centerEnd} ${centerEnd},${centerStart}` },
      { key: 'center', name: surfaces.center, points: `${centerStart},${centerStart} ${centerEnd},${centerStart} ${centerEnd},${centerEnd} ${centerStart},${centerEnd}` },
    ];
    for (const face of faces) {
      const fill = fullColor || getFill(face.name);
      group.push(`<polygon class="tooth-surface" data-surface="${escapeXml(face.name)}" points="${face.points}" fill="${fill}" stroke="#60706B" stroke-width="1"${interactive ? ' tabindex="0" role="button" aria-label="Diente ' + tooth + ', superficie ' + escapeXml(face.name) + '"' : ''}/>`);
    }
    if (fullFinding) group.push(`<text x="${size / 2}" y="${size / 2 + 5}" text-anchor="middle" font-size="15" font-weight="700" fill="#FFFFFF">${escapeXml(fullSymbol)}</text>`);
    group.push(`<text class="tooth-number${interactive ? ' interactive' : ''}" x="${size / 2}" y="-3" text-anchor="middle" font-size="9" font-family="monospace" fill="#36443F"${interactive ? ' tabindex="0" role="button" aria-label="Seleccionar diente ' + tooth + '"' : ''}>${tooth}</text>`);
    group.push('</g>');
    return group.join('');
  }
  function buildOdontogramSVG(findings = [], interactive = false, mode = 'permanente') {
    if (!['permanente', 'temporal', 'mixta'].includes(mode)) mode = 'permanente';
    const positions = (teeth, y, centered = false) => teeth.map((tooth, index) => {
      const gap = centered ? 58 : 48;
      const total = (teeth.length - 1) * gap + 34;
      const x = (810 - total) / 2 + index * gap + (!centered && index >= 8 ? 12 : 0);
      return buildToothMarkup(tooth, x, y, findings, interactive);
    }).join('');
    const hasPermanentFindings = findings.some((entry) => {
      const tooth = Number(entry.tooth ?? entry.diente);
      return UPPER_FDI.includes(tooth) || LOWER_FDI.includes(tooth);
    });
    const hasPrimaryFindings = findings.some((entry) => {
      const tooth = Number(entry.tooth ?? entry.diente);
      return UPPER_PRIMARY_FDI.includes(tooth) || LOWER_PRIMARY_FDI.includes(tooth);
    });
    const includePermanent = mode !== 'temporal' || hasPermanentFindings;
    const includePrimary = mode !== 'permanente' || hasPrimaryFindings;
    const mixedRows = includePermanent && includePrimary;
    const topRows = mixedRows
      ? `${positions(UPPER_FDI, 27)}${positions(UPPER_PRIMARY_FDI, 81, true)}`
      : positions(includePermanent ? UPPER_FDI : UPPER_PRIMARY_FDI, 48, includePrimary && !includePermanent);
    const bottomRows = mixedRows
      ? `${positions(LOWER_PRIMARY_FDI, 157, true)}${positions(LOWER_FDI, 211)}`
      : positions(includePermanent ? LOWER_FDI : LOWER_PRIMARY_FDI, 133, includePrimary && !includePermanent);
    const height = mixedRows ? 276 : 205;
    const upperLabel = includePermanent && includePrimary ? 'SUPERIOR · PERMANENTE / TEMPORAL'
      : includePermanent ? 'SUPERIOR' : 'SUPERIOR TEMPORAL';
    const lowerLabel = includePermanent && includePrimary ? 'INFERIOR · TEMPORAL / PERMANENTE'
      : includePermanent ? 'INFERIOR' : 'INFERIOR TEMPORAL';
    const pieces = [
      `<svg class="surface-odontogram" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 810 ${height}" role="img" aria-label="Odontograma clínico FDI por superficies">`,
      `<text x="405" y="12" text-anchor="middle" font-size="9" font-weight="700">${upperLabel}</text>`,
      '<text x="205" y="23" text-anchor="middle" font-size="7" font-weight="700">DERECHA</text><text x="604" y="23" text-anchor="middle" font-size="7" font-weight="700">IZQUIERDA</text>',
      topRows,
      `<line x1="403" y1="17" x2="403" y2="${mixedRows ? 125 : 108}" stroke="#AAB5B1" stroke-dasharray="3 3"/>`,
      `<line x1="20" y1="${mixedRows ? 137 : 118}" x2="790" y2="${mixedRows ? 137 : 118}" stroke="#AAB5B1" stroke-dasharray="3 3"/>`,
      `<text x="405" y="${mixedRows ? 134 : 115}" text-anchor="middle" font-size="8" font-weight="700">NOMENCLATURA FDI · SUPERFICIES DENTALES</text>`,
      bottomRows,
      `<line x1="403" y1="${mixedRows ? 146 : 148}" x2="403" y2="${height - 20}" stroke="#AAB5B1" stroke-dasharray="3 3"/>`,
      `<text x="205" y="${height - 13}" text-anchor="middle" font-size="7" font-weight="700">DERECHA</text><text x="604" y="${height - 13}" text-anchor="middle" font-size="7" font-weight="700">IZQUIERDA</text>`,
      `<text x="405" y="${height - 3}" text-anchor="middle" font-size="9" font-weight="700">${lowerLabel}</text>`,
      '</svg>',
    ];
    return pieces.join('');
  }
  function normalizeRecord(record) {
    const stage = ({ 'Situación inicial': 'initial', 'Por tratar': 'planned', Realizado: 'completed' })[record.etapa]
      || record.stage || record.etapa || 'initial';
    const date = record.fechaRegistro || '';
    const recordedAt = record.recordedAt || date;
    const formattedDate = date || (recordedAt && /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(recordedAt)
      ? recordedAt : formatDate(recordedAt));
    return {
      tooth: Number(record.tooth ?? record.diente),
      surface: record.surface || record.superficie || 'Diente completo',
      finding: record.finding || record.hallazgo || '',
      stage, stageLabel: ({ initial: 'Situación inicial', planned: 'Por tratar', completed: 'Realizado' })[stage] || stage,
      note: record.note || record.nota || '',
      operator: record.operator || record.registradoPor || '',
      date: formattedDate,
    };
  }
  function formatDate(value) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? '' : `${parsed.getDate()}/${parsed.getMonth() + 1}/${parsed.getFullYear()}`;
  }
  function escHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }
  function buildOdontogramTableHTML(records = []) {
    const sorted = records.map(normalizeRecord).sort((a, b) => a.tooth - b.tooth
      || a.surface.localeCompare(b.surface, 'es-MX') || a.date.localeCompare(b.date, 'es-MX'));
    if (!sorted.length) return '<tr><td colspan="6">Sin hallazgos registrados en el odontograma.</td></tr>';
    return sorted.map((record) => `<tr><td>${record.tooth}</td><td>${escHtml(record.surface)}</td><td>${escHtml(record.finding)}</td>
      <td>${escHtml(record.stageLabel)}</td><td>${escHtml(record.note || '—')}</td>
      <td>${escHtml(record.operator || '')}${record.operator && record.date ? ' · ' : ''}${escHtml(record.date)}</td></tr>`).join('');
  }
  return {
    UPPER_FDI, LOWER_FDI, UPPER_PRIMARY_FDI, LOWER_PRIMARY_FDI, COLORS, surfaceNames, isAnterior,
    buildToothMarkup, buildOdontogramSVG, buildOdontogramTableHTML, normalizeRecord, stageColor,
  };
});
