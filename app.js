'use strict';

const GATT = Object.freeze({
  service: '8277f15e-7028-45e2-96ab-c1c28a5f4100',
  write: '8277f15e-7028-45e2-96ab-c1c28a5f4101',
  status: '8277f15e-7028-45e2-96ab-c1c28a5f4102',
  ack: '8277f15e-7028-45e2-96ab-c1c28a5f4103'
});

const el = id => document.getElementById(id);
const show = (id, text) => { el(id).textContent = text; };

let busy = false;

function setBusy(state) {
  busy = state;
  el('share').disabled = state;
  el('detect').disabled = state;
  el('retry').disabled = state;
}

function getPosition() {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(
      resolve,
      e => reject(Error(
        e.code === 1 ? 'Permiso de ubicación denegado.' :
        e.code === 3 ? 'La ubicación tardó demasiado. Reintenta al aire libre.' :
        'No se pudo obtener la ubicación.'
      )),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    )
  );
}

function sanitizeAutoName(str) {
  const cleaned = String(str || '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
  const enc = new TextEncoder();
  let out = '';
  for (const ch of cleaned) {
    if (enc.encode(out + ch).length > 63) break;
    out += ch;
  }
  return out.trim();
}

async function detectCityName(lat, lon) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&localityLanguage=es`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return '';
    const data = await res.json();
    const raw = data.city || data.locality || data.principalSubdivision || '';
    return sanitizeAutoName(raw);
  } catch {
    return '';
  } finally {
    clearTimeout(timeout);
  }
}

async function detectCityOnly() {
  if (busy) return;
  setBusy(true);
  el('retry').hidden = true;
  show('result', '');
  try {
    if (!window.isSecureContext) throw Error('Abre esta página mediante HTTPS.');
    if (!navigator.geolocation) throw Error('Este navegador no admite geolocalización.');
    show('geo', 'Solicitando permiso…');
    const pos = await getPosition();
    const c = pos.coords;
    show('geo', 'Ubicación obtenida · detectando ciudad…');
    const city = await detectCityName(c.latitude, c.longitude);
    if (city) {
      el('name').value = city;
      show('geo', `Ciudad detectada: ${city}`);
    } else {
      show('geo', 'Ubicación obtenida (sin nombre de ciudad)');
      show('result', 'No se pudo detectar la ciudad automáticamente. Puedes escribirla o continuar.');
    }
  } catch (e) {
    show('geo', 'Error de ubicación');
    show('result', e.message || 'No se pudo detectar la ciudad.');
  } finally {
    setBusy(false);
  }
}

async function share() {
  if (busy) return;
  setBusy(true);
  el('retry').hidden = true;
  show('result', '');
  show('connection', 'Desconectado');
  show('phase', 'Pendiente');

  let device, ack, status, timer, disconnect, ackHandler, statusHandler, settle;

  try {
    if (!window.isSecureContext) throw Error('Abre esta página mediante HTTPS.');
    if (!navigator.bluetooth || !navigator.geolocation) {
      throw Error('Necesitas Android con Chrome y permisos de ubicación y Bluetooth.');
    }

    const userTypedName = el('name').value.trim();
    if (userTypedName && (new TextEncoder().encode(userTypedName).length > 63 || /[\x00-\x1f]/.test(userTypedName))) {
      throw Error('El nombre debe tener como máximo 63 bytes y no incluir caracteres de control.');
    }

    // Abrir el selector BLE directamente en el clic para no perder la activación del usuario.
    show('geo', 'Solicitando permiso…');
    show('bt', 'Selecciona StudyBuddy');

    const gps = getPosition();
    // Si el campo está vacío, detectar la ciudad en cuanto llegue el GPS (en paralelo con el selector BLE).
    const cityPromise = userTypedName
      ? Promise.resolve(userTypedName)
      : gps.then(pos => detectCityName(pos.coords.latitude, pos.coords.longitude)).catch(() => '');

    const chooser = navigator.bluetooth.requestDevice({ filters: [{ services: [GATT.service] }] });
    const results = await Promise.allSettled([gps, chooser]);

    if (results[1].status === 'fulfilled') device = results[1].value;
    for (const r of results) {
      if (r.status === 'rejected') {
        if (r.reason && r.reason.name === 'NotFoundError') {
          throw Error('No se seleccionó ningún dispositivo StudyBuddy.');
        }
        throw r.reason;
      }
    }

    const pos = results[0].value;
    const c = pos.coords;
    if (
      !Number.isFinite(c.latitude) || Math.abs(c.latitude) > 90 ||
      !Number.isFinite(c.longitude) || Math.abs(c.longitude) > 180 ||
      !Number.isFinite(c.accuracy) || c.accuracy <= 0
    ) {
      throw Error('El teléfono devolvió una ubicación inválida.');
    }

    show('geo', 'Ubicación obtenida con permiso');
    show('bt', 'Dispositivo seleccionado');

    let name = userTypedName;
    if (!name) {
      show('phase', 'Detectando ciudad…');
      const detected = await cityPromise;
      if (detected) {
        el('name').value = detected;
        show('geo', `Ciudad detectada: ${detected}`);
        name = detected;
      } else {
        name = 'Mi ubicación';
      }
    }

    const payload = new TextEncoder().encode(JSON.stringify({
      version: 1,
      type: 'location',
      name,
      latitude: c.latitude,
      longitude: c.longitude,
      accuracy: c.accuracy
    }));
    if (payload.length > 512) throw Error('El mensaje supera 512 bytes.');

    show('connection', 'Conectando…');
    show('phase', 'Enviando datos…');

    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(GATT.service);
    const write = await service.getCharacteristic(GATT.write);
    ack = await service.getCharacteristic(GATT.ack);
    status = await service.getCharacteristic(GATT.status);

    await status.startNotifications();
    await ack.startNotifications();

    statusHandler = e => {
      try {
        const s = JSON.parse(new TextDecoder().decode(e.target.value));
        const sdText = typeof s.sd === 'boolean' ? (s.sd ? 'OK' : 'No detectada') : s.sd;
        show('connection', `Conectado · microSD: ${sdText}`);
      } catch {}
    };
    status.addEventListener('characteristicvaluechanged', statusHandler);
    show('connection', 'Conectado');

    const saved = new Promise((resolve, reject) => {
      settle = reject;
      ackHandler = e => {
        try {
          const a = JSON.parse(new TextDecoder().decode(e.target.value));
          const labels = {
            RECEIVED: 'Datos recibidos',
            VALIDATED: 'Coordenadas válidas',
            SAVED: 'Guardado verificado en microSD',
            ERROR: 'Error'
          };
          if (!labels[a.result]) return;
          show('phase', labels[a.result]);
          if (a.result === 'SAVED') resolve();
          else if (a.result === 'ERROR') reject(Error(`StudyBuddy rechazó el guardado: ${a.reason || 'error desconocido'}`));
        } catch {}
      };
      ack.addEventListener('characteristicvaluechanged', ackHandler);
      disconnect = () => reject(Error('Se perdió la conexión. No se confirmó el guardado; vuelve a intentar.'));
      device.addEventListener('gattserverdisconnected', disconnect);
      timer = setTimeout(() => reject(Error('No llegó SAVED. No se confirmó el guardado; vuelve a intentar.')), 30000);
    });

    // Una sola escritura completa con respuesta; nunca fragmentar el JSON.
    const sending = write.writeValueWithResponse(payload);
    await Promise.all([sending, saved]);
    show('result', `Ubicación guardada correctamente (${name})`);
  } catch (e) {
    show('result', e.message || 'No se pudo completar. Vuelve a intentar.');
    el('retry').hidden = false;
  } finally {
    clearTimeout(timer);
    if (settle) settle(Error('Operación finalizada'));
    if (ack && ackHandler) ack.removeEventListener('characteristicvaluechanged', ackHandler);
    if (status && statusHandler) status.removeEventListener('characteristicvaluechanged', statusHandler);
    if (device) {
      if (disconnect) device.removeEventListener('gattserverdisconnected', disconnect);
      if (device.gatt.connected) device.gatt.disconnect();
    }
    show('connection', 'Desconectado');
    setBusy(false);
  }
}

el('detect').addEventListener('click', detectCityOnly);
el('share').addEventListener('click', share);
el('retry').addEventListener('click', share);