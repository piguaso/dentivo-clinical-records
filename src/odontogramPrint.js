'use strict';

const odontogram = require('./odontogram');

function buildOdontogramSVG(findings = [], mode = 'permanente') {
  return odontogram.buildOdontogramSVG(findings.map((entry) => ({
    ...entry,
    tooth: entry.tooth ?? entry.diente,
    surface: entry.surface ?? entry.superficie,
    finding: entry.finding ?? entry.hallazgo,
    stage: entry.stage ?? ({ 'Situación inicial': 'initial', 'Por tratar': 'planned', Realizado: 'completed' }[entry.etapa] || entry.etapa),
  })), false, mode);
}

function buildOdontogramTableHTML(records = []) {
  return odontogram.buildOdontogramTableHTML(records);
}

module.exports = {
  buildOdontogramSVG,
  buildOdontogramTableHTML,
  UPPER_FDI: odontogram.UPPER_FDI,
  LOWER_FDI: odontogram.LOWER_FDI,
  UPPER_PRIMARY_FDI: odontogram.UPPER_PRIMARY_FDI,
  LOWER_PRIMARY_FDI: odontogram.LOWER_PRIMARY_FDI,
};
