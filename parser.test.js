const assert = require('assert');
const { parseMessage } = require('../www/js/parser.js');

const sample = "DRONE T-000085 multirotor 20:32:08 Pos 47.37009, 38.93083 alt 307m 128km/h heading S 189* obj 'Mock object' 1.9 km";
const r = parseMessage(sample);
assert.ok(r, 'сообщение должно разобраться');
assert.strictEqual(r.id, 'T-000085');
assert.strictEqual(r.type, 'multirotor');
assert.strictEqual(r.time, '20:32:08');
assert.strictEqual(r.lat, 47.37009);
assert.strictEqual(r.lon, 38.93083);
assert.strictEqual(r.alt, 307);
assert.strictEqual(r.speed, 128);
assert.strictEqual(r.headingName, 'S');
assert.strictEqual(r.heading, 189);
assert.strictEqual(r.object, 'Mock object');
assert.strictEqual(r.distM, 1900);

// метры, символ градуса, лишние пробелы
const r2 = parseMessage("DRONE T-000001 bird 01:02:03 Pos -10.5 20.25 alt 5m 30km/h heading NE 45° obj 'A  B' 350 m");
assert.ok(r2);
assert.strictEqual(r2.distM, 350);
assert.strictEqual(r2.lat, -10.5);

assert.strictEqual(parseMessage('hello world'), null);
assert.strictEqual(parseMessage("DRONE T-1 x 1:1:1 Pos 99, 0 alt 1m 1km/h heading N 0* obj 'a' 1 km"), null);
console.log('parser: все проверки пройдены');
