/*
 * Разбор сообщения Meshtastic об объекте в зоне действия.
 * Формат:
 *   DRONE T-000085 multirotor 20:32:08 Pos 47.37009, 38.93083 alt 307m 128km/h heading S 189* obj 'Mock object' 1.9 km
 */
(function (root) {
  'use strict';

  const RE = new RegExp(
    '^\\s*(\\w+)\\s+' +                                   // 1 класс: DRONE
    '(T-\\d+)\\s+' +                                      // 2 ID трека
    '([\\w\\-]+)\\s+' +                                   // 3 тип: multirotor
    '(\\d{1,2}:\\d{2}:\\d{2})\\s+' +                      // 4 время
    'Pos\\s+(-?\\d+(?:\\.\\d+)?)[,\\s]+(-?\\d+(?:\\.\\d+)?)\\s+' + // 5,6 lat, lon
    'alt\\s+(-?\\d+(?:\\.\\d+)?)\\s*m\\s+' +              // 7 высота, м
    '(\\d+(?:\\.\\d+)?)\\s*km\\/h\\s+' +                  // 8 скорость, км/ч
    'heading\\s+([A-Za-z]{1,3})\\s+(\\d+(?:\\.\\d+)?)\\s*[*°]?\\s+' + // 9,10 румб, азимут
    "obj\\s+'([^']*)'\\s+" +                              // 11 объект
    '(\\d+(?:\\.\\d+)?)\\s*(km|m)\\b',                    // 12,13 дистанция
    'i'
  );

  function parseMessage(text) {
    if (typeof text !== 'string') return null;
    const m = RE.exec(text.replace(/\s+/g, ' ').trim());
    if (!m) return null;
    const lat = parseFloat(m[5]);
    const lon = parseFloat(m[6]);
    if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) return null;
    const dist = parseFloat(m[12]);
    return {
      kind: m[1].toUpperCase(),
      id: m[2].toUpperCase(),
      type: m[3].toLowerCase(),
      time: m[4],
      lat: lat,
      lon: lon,
      alt: parseFloat(m[7]),
      speed: parseFloat(m[8]),
      headingName: m[9].toUpperCase(),
      heading: parseFloat(m[10]) % 360,
      object: m[11],
      distM: m[13].toLowerCase() === 'km' ? dist * 1000 : dist,
      raw: text.trim()
    };
  }

  const api = { parseMessage: parseMessage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MeshParser = api;
})(typeof self !== 'undefined' ? self : this);
