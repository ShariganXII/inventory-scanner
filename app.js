'use strict';

// ---------- Version (bump both of these, and CACHE_VERSION in sw.js, on every change) ----------
const APP_VERSION = '1.6.1';
const APP_BUILT = '2026-12-06';

// ---------- Settings ----------
const STORE_KEY = 'inventory.records.v1';
const LOC_KEY = 'inventory.location';
// A barcode must leave the camera view for this long before it can count again.
// Raise it if holding an item in view double counts; lower it for faster scanning.
const GAP_MS = 800;
// Ask for a sharper camera image. The JS decoder used on iPhone needs many pixels per bar.
const VIDEO_SIZE = { width: { ideal: 1920 }, height: { ideal: 1080 } };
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
const versionBtn = $('versionBtn') || document.createElement('button');
// New-feature elements: tolerate an older index.html by falling back to a dummy node.
const opt = (id) => document.getElementById(id) || document.createElement('div');
const zoomBtn = opt('zoomBtn');
const photoBtn = opt('photoBtn');
const pickPhotoBtn = opt('pickPhotoBtn');
const photoInput = opt('photoInput');
const pickInput = opt('pickInput');
const photoCard = opt('photoCard');
const photoThumb = opt('photoThumb');
const photoStatus = opt('photoStatus');
const photoFound = opt('photoFound');
const photoCode = opt('photoCode');
const photoAdd = opt('photoAdd');
const photoRetry = opt('photoRetry');
const photoDiscard = opt('photoDiscard');
const photoOcr = opt('photoOcr');
const photoChips = opt('photoChips');
const photoRaw = opt('photoRaw');
const photoRawBox = opt('photoRawBox');
const ocrPrefetch = opt('ocrPrefetch');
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
    initZoom(t);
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
  zoomLevel = 1;
  zoomBtn.hidden = true;
  torchBtn.hidden = true;
  scannerBox.hidden = true;
  scanBtn.textContent = 'Start scanning';
  scanBtn.classList.remove('stop');
}

// ---------- Flashlight and zoom ----------
let zoomLevel = 1;
let zoomMax = 1;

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

// One place applies every live camera setting, because applyConstraints replaces the previous set.
async function applyTrack(torch, zoom) {
  const track = getVideoTrack();
  if (!track) throw new Error('no camera track');
  await track.applyConstraints({ ...VIDEO_SIZE, zoom: { ideal: zoom }, advanced: [{ torch }] });
}

async function toggleTorch() {
  const next = !torchOn;
  try {
    // Track the state ourselves: getSettings() can report stale torch values on iOS.
    await applyTrack(next, zoomLevel);
    setTorchUi(next);
  } catch (_) {
    lastScanEl.textContent = "This phone/browser won't let the app control the flashlight. Use an external light.";
  }
}

// Zoom helps with small serial-number barcodes: back away so the camera can focus, then zoom in.
function initZoom(track) {
  zoomLevel = 1;
  zoomMax = 1;
  zoomBtn.hidden = true;
  try {
    const caps = track && track.getCapabilities ? track.getCapabilities() : null;
    if (caps && caps.zoom && caps.zoom.max > 1) {
      zoomMax = caps.zoom.max;
      zoomBtn.textContent = '1x';
      zoomBtn.hidden = false;
    }
  } catch (_) { /* no zoom control on this device */ }
}

async function cycleZoom() {
  const steps = [1, 2, 3, 4].filter((z) => z <= zoomMax + 0.01);
  const next = steps[(steps.indexOf(zoomLevel) + 1) % steps.length] || 1;
  try {
    await applyTrack(torchOn, next);
    zoomLevel = next;
    zoomBtn.textContent = next + 'x';
  } catch (_) {
    zoomBtn.hidden = true;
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

// Retail barcode types count as a UPC; every other code counts as a SKU.
const UPC_FORMATS = new Set(['UPC_A', 'UPC_E', 'EAN_13', 'EAN_8']);

function isUpc(r) {
  if (UPC_FORMATS.has(r.format)) return true;
  // Typed, photo and text-reader entries have no barcode type, so judge by the digits:
  // 8, 12 or 13 digits only looks like a UPC/EAN.
  if (!r.format || ['MANUAL', 'PHOTO', 'OCR'].includes(r.format)) {
    return /^\d+$/.test(r.code) && [8, 12, 13].includes(r.code.length);
  }
  return false;
}

// Keeps Excel from stripping leading zeros off long numbers.
function excelText(s) {
  return '="' + String(s).replace(/"/g, '""') + '"';
}

async function exportCsv() {
  if (!records.length) return;
  const rows = ['Quantity,Code,SKU,UPC,LOCATION'];
  for (const r of records) {
    const upc = isUpc(r);
    const code = csvCell(excelText(r.code));
    rows.push([
      r.quantity,
      code,
      upc ? 'N/A' : code, // SKU
      upc ? code : 'N/A', // UPC
      csvCell(r.location),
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
versionBtn.addEventListener('click', checkForUpdate);
zoomBtn.addEventListener('click', cycleZoom);
photoBtn.addEventListener('click', openPhotoCamera);
pickPhotoBtn.addEventListener('click', openPhotoLibrary);
photoInput.addEventListener('change', () => handlePhotoFile(photoInput.files && photoInput.files[0]));
pickInput.addEventListener('change', () => handlePhotoFile(pickInput.files && pickInput.files[0]));
photoAdd.addEventListener('click', addPhotoResult);
photoRetry.addEventListener('click', openPhotoCamera);
photoDiscard.addEventListener('click', closePhotoCard);
photoOcr.addEventListener('click', runOcr);
ocrPrefetch.addEventListener('click', prefetchOcr);
photoCode.addEventListener('input', () => { photoAdd.hidden = !photoCode.value.trim(); });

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

// ---------- Photo decode ----------
// A still photo has far more detail than a video frame, which matters for small,
// dense barcodes like instrument serial labels. We try several versions of the photo
// (original, resized, contrast-boosted, cropped to the centre, rotated) until one decodes.
let photoFormat = '';
let photoUrl = null;
let photoBusy = false;
let photoFile = null;

// crop = [x, y, width, height] as fractions of the photo; maxSide limits the longest edge in pixels.
const PHOTO_ATTEMPTS = [
  { raw: true },
  { crop: [0, 0, 1, 1], maxSide: 1600 },
  { crop: [0, 0, 1, 1], maxSide: 1000 },
  { crop: [0.15, 0.25, 0.7, 0.5], maxSide: 2000 },
  { crop: [0.25, 0.35, 0.5, 0.3], maxSide: 2000 },
  { crop: [0, 0, 1, 1], maxSide: 1600, rotate: true },
  { crop: [0.15, 0.25, 0.7, 0.5], maxSide: 2000, rotate: true },
  { crop: [0, 0, 1, 1], maxSide: 1600, enhance: false },
];

function openPhotoCamera() {
  ensureAudio();
  // The file picker must open straight from the tap, so don't wait for the camera to stop.
  if (scanning) stopScanning();
  photoInput.value = '';
  photoInput.click();
}

function openPhotoLibrary() {
  if (scanning) stopScanning();
  pickInput.value = '';
  pickInput.click();
}

function closePhotoCard() {
  photoCard.hidden = true;
  photoThumb.removeAttribute('src');
  photoChips.hidden = true;
  photoRawBox.hidden = true;
  photoFile = null;
  if (photoUrl) { URL.revokeObjectURL(photoUrl); photoUrl = null; }
  if (ocrWorker) { ocrWorker.terminate().catch(() => {}); ocrWorker = null; } // free memory
}

function addPhotoResult() {
  const code = photoCode.value.trim();
  if (!code) return;
  addScan(code, photoFormat || 'PHOTO');
  beep();
  closePhotoCard();
}

async function handlePhotoFile(file) {
  if (!file || photoBusy) return;
  photoBusy = true;
  photoFile = file;
  photoFormat = '';
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = URL.createObjectURL(file);
  photoThumb.src = photoUrl;
  photoCard.hidden = false;
  photoFound.hidden = true;
  photoAdd.hidden = true;
  photoOcr.hidden = true;
  photoChips.hidden = true;
  photoRawBox.hidden = true;
  photoStatus.textContent = 'Reading photo...';
  photoCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  try {
    const res = await decodePhoto(file, (i, n) => {
      photoStatus.textContent = `Reading photo... (method ${i} of ${n})`;
    });
    photoFormat = (res.result && res.result.format && res.result.format.formatName) || '';
    photoCode.value = res.decodedText;
    photoStatus.textContent = 'Barcode found. Check it, then add it.';
    photoFound.hidden = false;
    photoAdd.hidden = false;
  } catch (_) {
    photoOcr.hidden = false;
    photoStatus.textContent =
      'No barcode found. Tap "Read printed text" to read the printed serial number instead, ' +
      'or retake it closer, with the label flat, sharp and lit (use the camera flash).';
  } finally {
    photoBusy = false;
  }
}

async function loadImage(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file); } catch (_) { /* fall back below */ }
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
    img.src = url;
  });
}

async function decodePhoto(file, onProgress) {
  if (!window.Html5Qrcode) throw new Error('library missing');
  // No format list here: for a single photo we want every barcode type tried.
  const reader = new Html5Qrcode('photoReader', {
    verbose: false,
    experimentalFeatures: { useBarCodeDetectorIfSupported: true },
  });
  let img = null;
  try {
    img = await loadImage(file);
    for (let i = 0; i < PHOTO_ATTEMPTS.length; i++) {
      onProgress(i + 1, PHOTO_ATTEMPTS.length);
      await new Promise((r) => setTimeout(r, 30)); // let the screen update
      const attempt = PHOTO_ATTEMPTS[i];
      const f = attempt.raw ? file : await renderVariant(img, attempt);
      try {
        const r = reader.scanFileV2
          ? await reader.scanFileV2(f, false)
          : { decodedText: await reader.scanFile(f, false), result: {} };
        if (r && r.decodedText) return r;
      } catch (_) { /* not found in this version, try the next */ }
    }
    throw new Error('not found');
  } finally {
    try { reader.clear(); } catch (_) {}
    if (img && img.close) img.close();
  }
}

function renderVariant(img, opts) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const [cx, cy, cw, ch] = opts.crop;
  const sx = Math.round(iw * cx), sy = Math.round(ih * cy);
  const sw = Math.max(1, Math.round(iw * cw)), sh = Math.max(1, Math.round(ih * ch));
  const scale = opts.maxSide ? Math.min(1, opts.maxSide / Math.max(sw, sh)) : 1;
  const w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = opts.rotate ? h : w;
  canvas.height = opts.rotate ? w : h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (opts.rotate) { ctx.translate(h, 0); ctx.rotate(Math.PI / 2); }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  if (opts.rotate) ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (opts.enhance !== false) autoContrast(ctx, canvas.width, canvas.height);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(new File([b], 'photo.jpg', { type: 'image/jpeg' })) : reject(new Error('encode failed'))),
      'image/jpeg', 0.95
    );
  });
}

// Greyscale and stretch contrast so faint bars on a glossy or dull label stand out.
function autoContrast(ctx, w, h) {
  const image = ctx.getImageData(0, 0, w, h);
  const d = image.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const y = ((d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000) | 0;
    d[i] = y;
    hist[y]++;
  }
  const total = w * h;
  let acc = 0, lo = 0, hi = 255;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= total * 0.01) { lo = v; break; } }
  acc = 0;
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= total * 0.01) { hi = v; break; } }
  const range = Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    let y = ((d[i] - lo) * 255) / range;
    y = y < 0 ? 0 : y > 255 ? 255 : y;
    d[i] = d[i + 1] = d[i + 2] = y;
  }
  ctx.putImageData(image, 0, 0);
}

// ---------- Printed-text reader (OCR) ----------
// Serial-number barcodes are often too small to decode, but the same number is printed beside them.
// Tesseract.js is loaded only when asked for, so it never slows down the normal app.
const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
let ocrWorker = null;
let ocrProgress = () => {};

function loadTesseract() {
  if (window.Tesseract) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = TESS_URL;
    s.crossOrigin = 'anonymous';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('offline'));
    document.head.appendChild(s);
  });
}

async function getOcrWorker() {
  if (ocrWorker) return ocrWorker;
  await loadTesseract();
  const worker = await Tesseract.createWorker('eng', 1, { logger: (m) => ocrProgress(m) });
  await worker.setParameters({
    // Serial numbers are capital letters, digits and dashes.
    tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-',
    tessedit_pageseg_mode: Tesseract.PSM ? Tesseract.PSM.SPARSE_TEXT : '11',
  });
  ocrWorker = worker;
  return worker;
}

// Read the photo twice (whole photo, then the centre) and return the raw text of each pass.
async function ocrTexts(file, onProgress) {
  const worker = await getOcrWorker();
  const img = await loadImage(file);
  const variants = [
    { crop: [0, 0, 1, 1], maxSide: 2400 },
    { crop: [0.1, 0.2, 0.8, 0.6], maxSide: 2400 },
  ];
  const texts = [];
  try {
    for (let i = 0; i < variants.length; i++) {
      onProgress(i + 1, variants.length);
      const f = await renderVariant(img, variants[i]); // greyscale + contrast stretch
      const { data } = await worker.recognize(f);
      texts.push((data && data.text) || '');
    }
  } finally {
    if (img && img.close) img.close();
  }
  return texts;
}

// Pull serial-looking tokens out of the raw text, best guesses first.
function serialCandidates(texts) {
  const score = new Map();
  for (const t of texts) {
    for (const raw of t.toUpperCase().split(/\s+/)) {
      const tok = raw.replace(/[^A-Z0-9-]/g, '').replace(/^-+|-+$/g, '');
      if (tok.length < 5 || tok.length > 24) continue;
      const hasDigit = /\d/.test(tok);
      const hasLetter = /[A-Z]/.test(tok);
      let s = 1;
      if (hasDigit) s += 2;
      if (hasDigit && hasLetter) s += 1;
      if (tok.length >= 7 && tok.length <= 14) s += 1;
      score.set(tok, (score.get(tok) || 0) + s); // seen in both passes = higher score
    }
  }
  return [...score.entries()].sort((x, y) => y[1] - x[1]).map(([tok]) => tok).slice(0, 8);
}

function showChips(list) {
  photoChips.replaceChildren(...list.map((tok) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.textContent = tok;
    b.addEventListener('click', () => {
      photoCode.value = tok;
      photoFormat = 'OCR';
      photoFound.hidden = false;
      photoAdd.hidden = false;
    });
    return b;
  }));
  photoChips.hidden = false;
}

async function runOcr() {
  if (!photoFile || photoBusy) return;
  photoBusy = true;
  photoOcr.disabled = true;
  photoChips.hidden = true;
  photoRawBox.hidden = true;
  photoStatus.textContent = 'Preparing text reader (the first time it downloads about 15 MB)...';
  ocrProgress = (m) => {
    if (m.status === 'recognizing text') {
      photoStatus.textContent = `Reading printed text... ${Math.round((m.progress || 0) * 100)}%`;
    }
  };
  try {
    const texts = await ocrTexts(photoFile, (i, n) => {
      photoStatus.textContent = `Reading printed text... (pass ${i} of ${n})`;
    });
    photoRaw.textContent = texts.join('\n------\n').trim() || '(nothing was read)';
    photoRawBox.hidden = false;
    const found = serialCandidates(texts);
    if (found.length) {
      showChips(found);
      photoStatus.textContent =
        'Tap the serial number, then check it character by character (0 vs O, 1 vs I, 5 vs S, 8 vs B) before adding it.';
    } else {
      photoFound.hidden = false;
      photoStatus.textContent =
        'No serial-like text found. Retake it closer with the printed number sharp and well lit, ' +
        'or type it in the box below.';
    }
  } catch (err) {
    photoStatus.textContent = err && err.message === 'offline'
      ? 'The text reader needs a one-time download. Connect to the internet and tap again.'
      : 'The text reader could not start. If you are offline, open the app online once and use ' +
        '"Download text reader" under Add a code manually.';
  } finally {
    photoBusy = false;
    photoOcr.disabled = false;
    ocrProgress = () => {};
  }
}

// Optional: download the text reader ahead of time so it works offline in the warehouse.
async function prefetchOcr() {
  const label = ocrPrefetch.textContent;
  ocrPrefetch.disabled = true;
  ocrPrefetch.textContent = 'Downloading...';
  ocrProgress = (m) => {
    if (typeof m.progress === 'number') {
      ocrPrefetch.textContent = `Downloading... ${Math.round(m.progress * 100)}%`;
    }
  };
  try {
    await getOcrWorker();
    ocrPrefetch.textContent = 'Text reader ready for offline use ✓';
  } catch (_) {
    ocrPrefetch.textContent = 'Download failed. Check your connection and tap to retry';
    ocrPrefetch.disabled = false;
    setTimeout(() => { ocrPrefetch.textContent = label; }, 5000);
  } finally {
    ocrProgress = () => {};
    if (ocrWorker) { ocrWorker.terminate().catch(() => {}); ocrWorker = null; } // free memory
  }
}

// ---------- Version and updates ----------
let updateReady = false;
let reloadingForUpdate = false;

function setVersionText(extra) {
  versionBtn.textContent = `v${APP_VERSION} · ${APP_BUILT}` + (extra ? ` · ${extra}` : '');
}

function markUpdateReady() {
  updateReady = true;
  versionBtn.classList.add('update');
  setVersionText('update ready, tap to reload');
}

// Tap the version label to look for a newer deployed version.
async function checkForUpdate() {
  if (updateReady) { location.reload(); return; }
  if (!('serviceWorker' in navigator)) return;
  setVersionText('checking...');
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) { setVersionText('no offline cache yet'); return; }
    await reg.update();
    await new Promise((r) => setTimeout(r, 2500)); // give a new version time to install
    if (updateReady || reloadingForUpdate) return;
    if (reg.installing || reg.waiting) { setVersionText('updating...'); return; }
    const keys = await caches.keys();
    if (keys.length && !keys.includes('inventory-' + APP_VERSION)) {
      markUpdateReady();
    } else {
      setVersionText('no newer version found');
      setTimeout(() => { if (!updateReady) setVersionText(); }, 4000);
    }
  } catch (_) {
    setVersionText("offline, can't check");
    setTimeout(() => { if (!updateReady) setVersionText(); }, 4000);
  }
}

// ---------- Startup ----------
const isStandalone = window.navigator.standalone === true ||
  window.matchMedia('(display-mode: standalone)').matches;
if (!isStandalone && /iphone|ipad|ipod/i.test(navigator.userAgent)) {
  $('installHint').hidden = false;
}

if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  // When a new version takes over, reload to use it (unless mid-scan: then ask).
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloadingForUpdate) return;
    if (scanning) { markUpdateReady(); return; }
    reloadingForUpdate = true;
    location.reload();
  });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {});
}

setVersionText();
render();
