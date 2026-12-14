'use strict';
// Borra la carpeta de datos de la app (data.json + fotos + logo) para
// volver al estado de "recién instalada". Uso: npm run reset
//
// No toca nada dentro de la carpeta del proyecto — los datos de verdad
// viven en la carpeta de datos de usuario del sistema operativo, no aquí.
const fs = require('fs');
const path = require('path');
const os = require('os');

function userDataDirFor(appName) {
  const home = os.homedir();
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), appName);
  }
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', appName);
  }
  return path.join(home, '.config', appName);
}

// Electron puede usar el "name" o el "productName" del package.json según
// el sistema operativo y la versión, así que probamos ambos por seguridad.
const candidates = ['historias-clinicas', 'Historias Clínicas'];

let removedAny = false;
for (const name of candidates) {
  const dir = userDataDirFor(name);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
    console.log('✔ Eliminado:', dir);
    removedAny = true;
  }
}

if (!removedAny) {
  console.log('No se encontró ninguna carpeta de datos que borrar (¿ya estaba limpia?).');
} else {
  console.log('\nListo. La próxima vez que corras "npm start" verás la pantalla de configuración inicial.');
}
