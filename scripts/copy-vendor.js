// Копирует Leaflet из node_modules в www/vendor (работает офлайн в APK)
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'node_modules', 'leaflet', 'dist');
const dst = path.join(__dirname, '..', 'www', 'vendor', 'leaflet');
if (!fs.existsSync(src)) {
  console.error('Leaflet не найден. Сначала выполните: npm install');
  process.exit(1);
}
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
console.log('Leaflet скопирован в', dst);
