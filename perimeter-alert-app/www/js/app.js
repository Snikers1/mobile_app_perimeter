/* Карта и логика отображения целей. Источники сообщений:
 *  1) нативный приёмник Meshtastic (плагин MeshReceiver, событие meshMessage + очередь drain)
 *  2) поле ввода на вкладке «Ввод»
 *  3) window.injectMesh("...") из консоли / adb
 */
(() => {
  'use strict';

  const CFG = {
    critM: 1000,          // критическая зона, м
    perimM: 3000,         // периметр, м
    staleSec: 90,         // «серый» маркер без обновлений
    dropSec: 600,         // удалить трек
    center: [47.37, 38.93],
    zoom: 12
  };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- геодезия ----------
  const R = 6371000, rad = (d) => d * Math.PI / 180, deg = (r) => r * 180 / Math.PI;
  function destination(lat, lon, brg, d) {
    const a = d / R, b = rad(brg), p1 = rad(lat), l1 = rad(lon);
    const p2 = Math.asin(Math.sin(p1) * Math.cos(a) + Math.cos(p1) * Math.sin(a) * Math.cos(b));
    const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(a) * Math.cos(p1), Math.cos(a) - Math.sin(p1) * Math.sin(p2));
    return [deg(p2), ((deg(l2) + 540) % 360) - 180];
  }
  const fmtDist = (m) => m >= 1000 ? (m / 1000).toFixed(1) + ' км' : Math.round(m) + ' м';

  // ---------- классификация ----------
  function typeCode(t) {
    if (/multi|quad|rotor/.test(t)) return 'КВ';
    if (/fixed|wing|plane/.test(t)) return 'СР';
    if (/bird/.test(t)) return 'ПТИЦА';
    if (/airl|pass/.test(t)) return 'ПАСС';
    return t.slice(0, 4).toUpperCase();
  }
  function threatOf(distM) {
    if (distM < CFG.critM) return { k: 'high', t: 'ВЫСОКАЯ', c: 'var(--danger)', rank: 0 };
    if (distM < CFG.perimM) return { k: 'mid', t: 'СРЕДНЯЯ', c: 'var(--warn)', rank: 1 };
    return { k: 'low', t: 'НИЗКАЯ', c: 'var(--ok)', rank: 2 };
  }

  // ---------- карта ----------
  const map = L.map('map', { zoomControl: false, attributionControl: true }).setView(CFG.center, CFG.zoom);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  const zonesLayer = L.layerGroup().addTo(map);

  const tracks = new Map();      // id -> track
  const objects = new Map();     // имя -> {lat, lon, est, layers}
  const seenKeys = new Set();
  const events = [];
  let selectedId = null, alertId = null, unreadEvents = 0;
  const saved = JSON.parse(localStorage.getItem('objects') || '{}');

  function arrowSvg(color) {
    return `<svg viewBox="0 0 28 28"><path d="M14 2 24 25 14 19 4 25Z" fill="${color}" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
  }
  function markerHtml(tr) {
    const m = tr.last, th = tr.threat;
    const col = tr.falseAlarm ? '#7b879e' : th.c;
    return `<div class="trk ${tr.stale ? 'stale' : ''} ${tr.id === selectedId ? 'sel' : ''}" style="--c:${col}">
      <div class="arrow" style="transform:rotate(${m.heading}deg)">${arrowSvg(col)}</div>
      <div class="lbl">${esc(m.id)} · ${typeCode(m.type)}<br><i>${Math.round(m.alt)} м · ${Math.round(m.speed)} км/ч</i></div></div>`;
  }

  function ensureObject(m) {
    let o = objects.get(m.object);
    const cfg = saved[m.object];
    if (cfg) {
      if (o && !o.est && o.lat === cfg.lat && o.lon === cfg.lon) return o;
      o = { lat: cfg.lat, lon: cfg.lon, est: false };
    } else if (o) return o;
    else {
      const [lat, lon] = destination(m.lat, m.lon, m.heading, m.distM); // оценка: цель летит в сторону объекта
      o = { lat, lon, est: true };
    }
    if (objects.get(m.object)) objects.get(m.object).layers.forEach((l) => zonesLayer.removeLayer(l));
    const pin = L.marker([o.lat, o.lon], { icon: L.divIcon({ className: '', html: '<div class="obj-pin"></div>' }), zIndexOffset: -100 })
      .bindTooltip(m.object + (o.est ? ' (оценка)' : ''), { direction: 'top' });
    const crit = L.circle([o.lat, o.lon], { radius: CFG.critM, color: '#ff3b3b', weight: 1.5, fillOpacity: .08, dashArray: '4 4' });
    const perim = L.circle([o.lat, o.lon], { radius: CFG.perimM, color: '#3b9bff', weight: 1.5, fillOpacity: .03 });
    o.layers = [pin, crit, perim];
    o.layers.forEach((l) => l.addTo(zonesLayer));
    objects.set(m.object, o);
    return o;
  }

  // ---------- обработка сообщения ----------
  function handleText(text, source) {
    const m = MeshParser.parseMessage(text);
    if (!m) { setStatus('Не удалось разобрать сообщение: ' + text.slice(0, 80), true); return false; }
    const key = [m.id, m.time, m.lat, m.lon].join('|');
    if (seenKeys.has(key)) return true;
    seenKeys.add(key);
    m.receivedAt = Date.now();
    ensureObject(m);

    let tr = tracks.get(m.id);
    const th = threatOf(m.distM);
    const isNew = !tr;
    const escalated = tr && th.rank < tr.threat.rank;
    if (isNew) {
      tr = { id: m.id, trail: [], acked: false, falseAlarm: false, stale: false };
      tr.marker = L.marker([m.lat, m.lon], { icon: L.divIcon({ className: '', html: '' }), keyboard: false }).addTo(map);
      tr.line = L.polyline([], { color: '#3b9bff', weight: 2, opacity: .7, dashArray: '5 6' }).addTo(map);
      tr.marker.on('click', () => select(m.id, false));
      tracks.set(m.id, tr);
    }
    tr.last = m; tr.threat = th; tr.stale = false;
    tr.trail.push([m.lat, m.lon]);
    tr.marker.setLatLng([m.lat, m.lon]);
    tr.line.setLatLngs(tr.trail);
    tr.marker.setIcon(L.divIcon({ className: '', html: markerHtml(tr) }));

    if (isNew || escalated) {
      tr.acked = false;
      addEvent(`<b>${esc(m.id)}</b> ${isNew ? 'вошёл в зону' : 'угроза повышена'}: ${esc(m.object)}, ${fmtDist(m.distM)} · ${th.t}`);
      if (!tr.falseAlarm) showAlert(tr);
      if (isNew) map.flyTo([m.lat, m.lon], Math.max(map.getZoom(), 13), { duration: .8 });
    }
    setStatus(`Принято: ${m.id} (${source}), ${m.time}`);
    render();
    return true;
  }

  // ---------- тревога ----------
  let audio;
  function beep() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = 880; g.gain.value = .15; o.connect(g); g.connect(audio.destination);
      o.start(); o.stop(audio.currentTime + .25);
    } catch (e) { /* звук недоступен */ }
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  }
  function showAlert(tr) {
    alertId = tr.id;
    const m = tr.last, a = $('alert');
    a.className = 'alert ' + (tr.threat.k === 'mid' ? 'mid' : '');
    $('alertH').textContent = `Тревога: ${m.id} · ${typeCode(m.type)} · ${tr.threat.t}`;
    $('alertD').textContent = `${m.object} · ${fmtDist(m.distM)} · ${Math.round(m.alt)} м · ${Math.round(m.speed)} км/ч · ${m.headingName} ${Math.round(m.heading)}°`;
    a.hidden = false;
    beep();
  }
  $('aHide').onclick = () => { $('alert').hidden = true; };
  $('aOpen').onclick = () => { if (alertId) select(alertId, true); $('alert').hidden = true; setTab('targets'); };
  $('aAck').onclick = () => { const t = tracks.get(alertId); if (t) { t.acked = true; addEvent(`<b>${esc(t.id)}</b> принято оператором`); } $('alert').hidden = true; render(); };
  $('aFalse').onclick = () => { const t = tracks.get(alertId); if (t) { t.falseAlarm = true; addEvent(`<b>${esc(t.id)}</b> отмечено как ложное`); t.marker.setIcon(L.divIcon({ className: '', html: markerHtml(t) })); } $('alert').hidden = true; render(); };
  $('aDuty').onclick = async () => {
    const t = tracks.get(alertId); if (!t) return;
    const txt = t.last.raw;
    try { if (navigator.share) await navigator.share({ title: 'Тревога ' + t.id, text: txt }); else { await navigator.clipboard.writeText(txt); setStatus('Скопировано в буфер обмена'); } }
    catch (e) { /* отмена пользователем */ }
    addEvent(`<b>${esc(t.id)}</b> передано дежурному`);
  };

  // ---------- интерфейс ----------
  function addEvent(html) {
    events.unshift({ t: new Date().toLocaleTimeString('ru-RU'), html });
    if (events.length > 200) events.pop();
    if ($('sheetEvents').hidden) unreadEvents++;
    renderEvents();
  }
  function renderEvents() {
    $('eventList').innerHTML = events.length ? events.map((e) => `<div class="ev">${e.t} — ${e.html}</div>`).join('') : '<div class="empty">Событий пока нет</div>';
    const c = $('cntE'); c.textContent = unreadEvents; c.hidden = !unreadEvents;
  }
  function active() { return [...tracks.values()].filter((t) => !t.falseAlarm); }
  function render() {
    const list = active().sort((a, b) => a.threat.rank - b.threat.rank || a.last.distM - b.last.distM);
    $('sTotal').textContent = list.length;
    $('sHigh').textContent = list.filter((t) => t.threat.k === 'high').length;
    $('sCrit').textContent = list.filter((t) => t.last.distM < CFG.critM).length;
    $('tCount').textContent = list.length ? `(${list.length})` : '';
    const ct = $('cntT'); const hi = list.filter((t) => t.threat.k === 'high' && !t.acked).length; ct.textContent = hi; ct.hidden = !hi;
    $('targetList').innerHTML = list.length ? list.map((t) => {
      const m = t.last;
      return `<div class="card ${t.id === selectedId ? 'sel' : ''}" data-id="${esc(t.id)}">
        <div class="ic" style="color:${t.threat.c}">${typeCode(m.type)}</div>
        <div class="m"><b>${esc(m.id)}</b> <span>${esc(m.type)} · ${esc(m.object)} · ${fmtDist(m.distM)}</span>
        <span>${Math.round(m.alt)} м · ${Math.round(m.speed)} км/ч · ${m.headingName} ${Math.round(m.heading)}° · ${m.time}${t.acked ? ' · принято' : ''}</span></div>
        <span class="badge ${t.threat.k}">${t.threat.t}</span></div>`;
    }).join('') : '<div class="empty">Целей в зоне нет. Ожидание сообщений Meshtastic…</div>';
    document.querySelectorAll('#targetList .card').forEach((el) => { el.onclick = () => select(el.dataset.id, true); });
    tracks.forEach((t) => t.marker.setIcon(L.divIcon({ className: '', html: markerHtml(t) })));
  }
  function select(id, fly) {
    selectedId = id;
    const t = tracks.get(id);
    if (t && fly) map.flyTo(t.marker.getLatLng(), Math.max(map.getZoom(), 15), { duration: .6 });
    render();
  }

  const TABS = { targets: 'sheetTargets', events: 'sheetEvents', test: 'sheetTest' };
  function setTab(tab) {
    document.querySelectorAll('.nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    Object.values(TABS).forEach((id) => { $(id).hidden = true; });
    if (TABS[tab]) $(TABS[tab]).hidden = false;
    if (tab === 'events') { unreadEvents = 0; renderEvents(); }
    setTimeout(() => map.invalidateSize(), 50);
  }
  document.querySelectorAll('.nav button').forEach((b) => { b.onclick = () => setTab(b.dataset.tab); });

  function setStatus(msg, err) { const s = $('inputStatus'); s.textContent = msg; s.style.color = err ? 'var(--danger)' : ''; }

  $('btnSend').onclick = () => handleText($('msgInput').value, 'ввод');
  $('btnClear').onclick = () => {
    tracks.forEach((t) => { map.removeLayer(t.marker); map.removeLayer(t.line); });
    tracks.clear(); seenKeys.clear(); selectedId = null; $('alert').hidden = true; render();
  };
  $('btnObj').onclick = () => {
    const n = $('oName').value.trim(), lat = parseFloat($('oLat').value.replace(',', '.')), lon = parseFloat($('oLon').value.replace(',', '.'));
    if (!n || isNaN(lat) || isNaN(lon)) return setStatus('Укажите имя, широту и долготу', true);
    saved[n] = { lat, lon }; localStorage.setItem('objects', JSON.stringify(saved));
    setStatus(`Объект «${n}» сохранён; применится к следующему сообщению`);
  };

  // демо-пролёт: цель приближается к объекту, шаг 2 с
  $('btnDemo').onclick = () => {
    const base = MeshParser.parseMessage($('msgInput').value) || MeshParser.parseMessage("DRONE T-000085 multirotor 20:32:08 Pos 47.37009, 38.93083 alt 307m 128km/h heading S 189* obj 'Mock object' 4.2 km");
    let d = Math.max(base.distM, 3600), step = 0, lat = base.lat, lon = base.lon;
    const id = 'T-' + String(900000 + Math.floor(Math.random() * 99999));
    const tm = setInterval(() => {
      step++; d = Math.max(150, d - 380);
      [lat, lon] = destination(lat, lon, base.heading, 380);
      const t = new Date().toLocaleTimeString('ru-RU');
      handleText(`DRONE ${id} ${base.type} ${t} Pos ${lat.toFixed(5)}, ${lon.toFixed(5)} alt ${Math.round(base.alt)}m ${Math.round(base.speed)}km/h heading ${base.headingName} ${Math.round(base.heading)}* obj '${base.object}' ${(d / 1000).toFixed(2)} km`, 'демо');
      if (step >= 10) clearInterval(tm);
    }, 2000);
  };

  window.injectMesh = (t) => handleText(String(t), 'консоль');

  // ---------- устаревание треков ----------
  setInterval(() => {
    const now = Date.now();
    tracks.forEach((t, id) => {
      const age = (now - t.last.receivedAt) / 1000;
      if (age > CFG.dropSec) { map.removeLayer(t.marker); map.removeLayer(t.line); tracks.delete(id); }
      else if (age > CFG.staleSec && !t.stale) { t.stale = true; t.marker.setIcon(L.divIcon({ className: '', html: markerHtml(t) })); }
    });
    render();
  }, 15000);
  setInterval(() => { $('clock').textContent = new Date().toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }); }, 1000);

  // ---------- нативный мост (Capacitor) ----------
  const cap = window.Capacitor;
  if (cap && cap.isNativePlatform && cap.isNativePlatform()) {
    const Mesh = cap.registerPlugin('MeshReceiver');
    const drain = async () => {
      try { const r = await Mesh.drain(); (r.messages || []).forEach((t) => handleText(t, 'Meshtastic')); } catch (e) { setStatus('drain: ' + e, true); }
    };
    Mesh.addListener('meshMessage', (e) => handleText(e.text, 'Meshtastic'));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) drain(); });
    drain();
    $('conn').classList.add('live');
  } else {
    setStatus('Режим браузера: используйте поле ввода или window.injectMesh("...")');
  }

  renderEvents(); render();
})();
