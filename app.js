'use strict';

// ---------- Settings ----------
const STORE_KEY = 'inventory.records.v1';
const LOC_KEY = 'inventory.location';
// A barcode must leave the camera view for this long before it can count again.
// Raise it if holding an item in view double counts; lower it for faster scanning.
const GAP_MS = 800;
// Ask for a sharper camera image. The JS decoder used on iPhone needs many pixels per bar.
const VIDEO_SIZE = { width: { ideal: 1280 }, height: { ideal: 720 } };
// Only the barcode types you really use. Fewer types = faster and fewer misreads.
// Remove any you don't need. Available names: EAN_13, EAN_8, UPC_A, UPC_E, CODE_128,
// CODE_39, CODE_93, ITF, CODABAR, QR_CODE, DATA_MATRIX, PDF_417, AZTEC
const FORMAT_NAMES = ['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'CODE_128', 'CODE_39', 'ITF', 'QR_CODE', 'DATA_MATRIX'];

// ---------- State ----------
let records = loadRecords();
let scanner = null;
let scanning = false;
let audioCtx = null;
const lastSeen = new Map(); // code -> last time the camera saw it

// ---------- Elements ----------
const $ = (id) => document.getElementById(id);
const listEl = $('list');
const emptyEl = $('empty');
const titleEl = $('listTitle');
const scanBtn = $('scanBtn');
const scannerBox = $('scannerBox');
const lastScanEl = $('lastScan');
const locationEl = $('location');
const torchBtn = $('torchBtn') || document.createElement('button');
let torchOn = false;

// ---------- Storage ----------
function loadRecords() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (_) {
    return [];
  }
}

function saveRecords() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(records));
  } catch (_) {
    alert('Could not save. Storage may be full. Export your data now.');
  }
}

// ---------- Core logic ----------
function addScan(code, format, count = 1) {
  const loc = locationEl.value.trim();
  const now = new Date().toISOString();
  const existing = records.find((r) => r.code === code && r.location === loc);
  if (existing) {
    existing.quantity += count;
    existing.lastScanned = now;
  } else {
    records.unshift({
      id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
      code, format: format || '', location: loc, quantity: count, lastScanned: now,
    });
  }
  saveRecords();
  render();
}

function onDecoded(text, result) {
  const now = Date.now();
  const prev = lastSeen.get(text) || 0;
  lastSeen.set(text, now); // refresh on every frame so a held barcode never recounts
  if (now - prev < GAP_MS) return;

  const format = result?.result?.format?.formatName || '';
  addScan(text, format);
  beep();
  lastScanEl.textContent = 'Scanned: ' + text;
  lastScanEl.classList.add('hit');
  setTimeout(() => lastScanEl.classList.remove('hit'), 600);
}

// ---------- Scanner ----------
async function startScanning() {
  if (!window.Html5Qrcode) {
    alert('Scanner library not loaded. Open the app once while online, then try again.');
    return;
  }
  ensureAudio();
  scannerBox.hidden = false;
  lastScanEl.textContent = 'Starting camera...';

  const F = Html5QrcodeSupportedFormats;
  scanner = new Html5Qrcode('reader', {
    formatsToSupport: FORMAT_NAMES.map((n) => F[n]).filter((v) => v !== undefined),
    experimentalFeatures: { useBarCodeDetectorIfSupported: true },
    verbose: false,
  });

  try {
    await scanner.start(
      { facingMode: 'environment' },
      {
        fps: 10,
        qrbox: (w, h) => ({ width: Math.floor(w * 0.9), height: Math.floor(Math.min(h, w) * 0.5) }),
        videoConstraints: { facingMode: 'environment', ...VIDEO_SIZE },
      },
      onDecoded,
      () => {} // per-frame "no code found" errors are expected
    );
    scanning = true;
    scanBtn.textContent = 'Stop scanning';
    scanBtn.classList.add('stop');
    torchBtn.hidden = false;
    setTorchUi(false);
    const t = getVideoTrack();
    const st = t && t.getSettings ? t.getSettings() : {};
    const res = st.width && st.height ? ` (camera ${st.width}x${st.height})` : '';
    lastScanEl.textContent = 'Point the camera at a barcode' + res;
  } catch (err) {
    scannerBox.hidden = true;
    scanner = null;
    alert('Could not start the camera. Allow camera access for this site in Settings, then try again.\n\n' + err);
  }
}

async function stopScanning() {
  try { if (scanner) { await scanner.stop(); scanner.clear(); } } catch (_) {}
  scanner = null;
  scanning = false;
  torchOn = false;
  torchBtn.hidden = true;
  scannerBox.hidden = true;
  scanBtn.textContent = 'Start scanning';
  scanBtn.classList.remove('stop');
}

// ---------- Flashlight ----------
function getVideoTrack() {
  const v = document.querySelector('#reader video');
  const stream = v && v.srcObject;
  return stream && stream.getVideoTracks ? stream.getVideoTracks()[0] : null;
}

function setTorchUi(on) {
  torchOn = on;
  torchBtn.textContent = on ? '🔦 Light on' : '🔦 Light off';
  torchBtn.classList.toggle('on', on);
}

async function toggleTorch() {
  const track = getVideoTrack();
  if (!track) return;
  try {
    // Track the state ourselves: getSettings() can report stale torch values on iOS.
    await track.applyConstraints({ ...VIDEO_SIZE, advanced: [{ torch: !torchOn }] });
    setTorchUi(!torchOn);
  } catch (_) {
    lastScanEl.textContent = "This phone/browser won't let the app control the flashlight. Use an external light.";
  }
}

// ---------- Feedback ----------
function ensureAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}

function beep() {
  if (!audioCtx) return;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = 'sine';
  o.frequency.value = 1100;
  g.gain.value = 0.15;
  o.connect(g); g.connect(audioCtx.destination);
  o.start();
  o.stop(audioCtx.currentTime + 0.08);
  if (navigator.vibrate) navigator.vibrate(40);
}

// ---------- Rendering ----------
function render() {
  titleEl.textContent = `Counted (${records.length} item${records.length === 1 ? '' : 's'})`;
  emptyEl.hidden = records.length > 0;
  listEl.replaceChildren(...records.map(rowFor));
}

function rowFor(r) {
  const li = document.createElement('li');
  li.dataset.id = r.id;

  const info = document.createElement('div');
  info.className = 'info';
  const code = document.createElement('div');
  code.className = 'code';
  code.textContent = r.code;
  const meta = document.createElement('div');
  meta.className = 'meta';
  meta.textContent = [r.location, prettyFormat(r.format)].filter(Boolean).join(' · ');
  info.append(code, meta);

  const qty = document.createElement('div');
  qty.className = 'qty';
  const minus = btn('−', 'dec');
  const input = document.createElement('input');
  input.type = 'number';
  input.inputMode = 'numeric';
  input.min = '0';
  input.value = r.quantity;
  input.dataset.action = 'set';
  const plus = btn('+', 'inc');
  qty.append(minus, input, plus);

  const del = btn('✕', 'del');
  del.className = 'del';
  del.setAttribute('aria-label', 'Delete');

  li.append(info, qty, del);
  return li;
}

function btn(label, action) {
  const b = document.createElement('button');
  b.textContent = label;
  b.dataset.action = action;
  return b;
}

function prettyFormat(f) {
  return (f || '').replace(/_/g, ' ');
}

// ---------- Export ----------
function csvCell(s) {
  s = String(s);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

async function exportCsv() {
  if (!records.length) return;
  const rows = ['Code,Format,Location,Quantity,Last Scanned'];
  for (const r of records) {
    rows.push([
      csvCell(`="${r.code}"`), // keeps Excel from stripping leading zeros
      csvCell(prettyFormat(r.format)),
      csvCell(r.location),
      r.quantity,
      r.lastScanned,
    ].join(','));
  }
  const text = '\uFEFF' + rows.join('\r\n'); // BOM so Excel reads UTF-8
  const name = `inventory-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`;
  const file = new File([text], name, { type: 'text/csv' });

  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Events ----------
scanBtn.addEventListener('click', () => (scanning ? stopScanning() : startScanning()));
$('exportBtn').addEventListener('click', exportCsv);
torchBtn.addEventListener('click', toggleTorch);

$('clearBtn').addEventListener('click', () => {
  if (!records.length) return;
  if (confirm('Delete all scans? Export first if you need them.')) {
    records = [];
    saveRecords();
    render();
  }
});

$('manualAdd').addEventListener('click', () => {
  const input = $('manualCode');
  const code = input.value.trim();
  if (!code) return;
  addScan(code, 'MANUAL');
  input.value = '';
});

locationEl.value = localStorage.getItem(LOC_KEY) || '';
locationEl.addEventListener('input', () => localStorage.setItem(LOC_KEY, locationEl.value));

listEl.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  const li = e.target.closest('li');
  if (!b || !li) return;
  const rec = records.find((r) => r.id === li.dataset.id);
  if (!rec) return;
  const action = b.dataset.action;
  if (action === 'inc') rec.quantity += 1;
  else if (action === 'dec') rec.quantity = Math.max(0, rec.quantity - 1);
  else if (action === 'del') {
    if (!confirm(`Delete ${rec.code}?`)) return;
    records = records.filter((r) => r !== rec);
  } else return;
  saveRecords();
  render();
});

listEl.addEventListener('change', (e) => {
  if (e.target.dataset.action !== 'set') return;
  const li = e.target.closest('li');
  const rec = records.find((r) => r.id === li.dataset.id);
  if (!rec) return;
  const v = parseInt(e.target.value, 10);
  rec.quantity = Number.isFinite(v) && v >= 0 ? v : rec.quantity;
  saveRecords();
  render();
});

// ---------- Startup ----------
const isStandalone = window.navigator.standalone === true ||
  window.matchMedia('(display-mode: standalone)').matches;
if (!isStandalone && /iphone|ipad|ipod/i.test(navigator.userAgent)) {
  $('installHint').hidden = false;
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {});
}

render();
