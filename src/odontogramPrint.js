'use strict';
// Mismo orden FDI y misma fórmula de arco que usa el diagrama interactivo
// en renderer.js — se duplica aquí (en vez de compartir un módulo con el
// renderer) porque el proceso principal y el renderer corren en contextos
// separados de Electron y no comparten `require`.
const UPPER_FDI = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
const LOWER_FDI = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

function archPoints(arr, cy, flip) {
  const cx = 280, rx = 250, ry = 90, n = arr.length;
  return arr.map((num, i) => {
    const angle = 160 - (140 / (n - 1)) * i;
    const rad = (angle * Math.PI) / 180;
    const x = cx + rx * Math.cos(rad);
    const y = flip ? cy + ry * Math.sin(rad) : cy - ry * Math.sin(rad);
    return { num, x, y };
  });
}

/**
 * Devuelve un <svg> listo para insertar en el HTML que se imprime a PDF.
 * planTeeth: dientes en el plan de tratamiento (verde claro)
 * treatedTeeth: dientes ya tratados, sea por sesión guardada o marcado manual (verde sólido)
 */
function buildOdontogramSVG(planTeeth, treatedTeeth) {
  const plan = new Set(planTeeth || []);
  const treated = new Set(treatedTeeth || []);

  function circle({ num, x, y }) {
    let fill = '#FFFFFF', stroke = '#C7D0CC', text = '#5C6B67';
    if (treated.has(num)) { fill = '#0E5C56'; stroke = '#0E5C56'; text = '#FFFFFF'; }
    else if (plan.has(num)) { fill = '#DCEBE8'; stroke = '#0E5C56'; text = '#093F3B'; }
    return `<circle cx="${x}" cy="${y}" r="13" fill="${fill}" stroke="${stroke}" stroke-width="1.3"/>` +
      `<text x="${x}" y="${y + 3.5}" text-anchor="middle" font-size="9" font-family="monospace" fill="${text}">${num}</text>`;
  }

  const upper = archPoints(UPPER_FDI, 105, false).map(circle).join('');
  const lower = archPoints(LOWER_FDI, 195, true).map(circle).join('');

  return `
  <svg width="560" height="300" viewBox="0 0 560 300" xmlns="http://www.w3.org/2000/svg" style="display:block;margin:8px auto;">
    <text x="280" y="95" text-anchor="middle" font-size="9" letter-spacing="1" fill="#93A19D" font-family="sans-serif">MAXILAR SUPERIOR</text>
    <text x="280" y="200" text-anchor="middle" font-size="9" letter-spacing="1" fill="#93A19D" font-family="sans-serif">MAXILAR INFERIOR</text>
    ${upper}
    ${lower}
  </svg>
  <div style="display:flex;justify-content:center;gap:22px;font-size:10.5px;color:#5C6B67;font-family:sans-serif;margin-top:2px;">
    <span><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:#DCEBE8;border:1px solid #0E5C56;margin-right:5px;"></span>En plan</span>
    <span><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:#0E5C56;margin-right:5px;"></span>Tratado</span>
  </div>`;
}

module.exports = { buildOdontogramSVG, UPPER_FDI, LOWER_FDI };
