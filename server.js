const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const QRCode = require('qrcode');

const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const match = /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line.trim());
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2];
  }
}

const PORT = Number(process.env.PORT || 3000);
const REQUIRED_PHOTOS = 15;
const SECRET_PHRASE = process.env.SECRET_PHRASE || 'La phrase secrète est à configurer.';
const COOKIE_SECRET = process.env.COOKIE_SECRET || crypto.randomBytes(32).toString('hex');
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const MAX_BODY_BYTES = 12 * 1024 * 1024;

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function readState() {
  try {
    const value = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return { devices: value.devices || {} };
  } catch {
    return { devices: {} };
  }
}

function writeState(state) {
  const temporary = `${STATE_FILE}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(state, null, 2));
  fs.renameSync(temporary, STATE_FILE);
}

function sign(value) {
  return crypto.createHmac('sha256', COOKIE_SECRET).update(value).digest('base64url');
}

function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').filter(Boolean).map(part => {
    const index = part.indexOf('=');
    return [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1))];
  }));
}

function getDevice(req, res) {
  const cookie = parseCookies(req).photo_device;
  if (cookie) {
    const [id, signature] = cookie.split('.');
    const expected = id ? sign(id) : '';
    if (id && signature && signature.length === expected.length && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return id;
  }
  const id = crypto.randomUUID();
  res.setHeader('Set-Cookie', `photo_device=${id}.${sign(id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`);
  return id;
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function statusPayload(state, deviceId) {
  const count = Object.keys(state.devices).length;
  const unlocked = count >= REQUIRED_PHOTOS;
  return {
    count,
    required: REQUIRED_PHOTOS,
    unlocked,
    alreadySubmitted: Boolean(state.devices[deviceId]),
    phrase: unlocked ? SECRET_PHRASE : null
  };
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Photo trop volumineuse.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('Requête invalide.'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function decodeImage(dataUrl) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!match) throw Object.assign(new Error('Format accepté : JPEG, PNG ou WebP.'), { status: 400 });
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > 8 * 1024 * 1024) throw Object.assign(new Error('La photo doit faire moins de 8 Mo.'), { status: 413 });
  const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[match[1]];
  return { bytes, extension };
}

function serveStatic(req, res) {
  const requested = req.url === '/' ? 'index.html' : req.url.slice(1);
  const file = path.resolve(PUBLIC_DIR, requested);
  if (!file.startsWith(PUBLIC_DIR + path.sep) && file !== path.join(PUBLIC_DIR, 'index.html')) return false;
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
  const type = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png' }[path.extname(file)] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8` });
  fs.createReadStream(file).pipe(res);
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const deviceId = getDevice(req, res);

  if (req.method === 'GET' && url.pathname === '/api/status') {
    return sendJson(res, 200, statusPayload(readState(), deviceId));
  }

  if (req.method === 'GET' && url.pathname === '/qr.svg') {
    const publicUrl = process.env.PUBLIC_URL || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers['x-forwarded-host'] || req.headers.host}`;
    try {
      const svg = await QRCode.toString(publicUrl, { type: 'svg', width: 360, margin: 2, color: { dark: '#173c43', light: '#fff5d6' } });
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
      return res.end(svg);
    } catch {
      return sendJson(res, 500, { error: 'QR code indisponible.' });
    }
  }

  if (req.method === 'POST' && url.pathname === '/api/photo') {
    try {
      const body = await readJson(req);
      const image = decodeImage(body.photo);
      const state = readState();
      if (state.devices[deviceId]) return sendJson(res, 409, { error: 'Ce téléphone a déjà participé.' });
      if (Object.keys(state.devices).length >= REQUIRED_PHOTOS) return sendJson(res, 409, statusPayload(state, deviceId));
      const filename = `${crypto.randomUUID()}.${image.extension}`;
      fs.writeFileSync(path.join(UPLOAD_DIR, filename), image.bytes, { flag: 'wx' });
      state.devices[deviceId] = { filename, createdAt: new Date().toISOString() };
      writeState(state);
      return sendJson(res, 201, statusPayload(state, deviceId));
    } catch (error) {
      return sendJson(res, error.status || 500, { error: error.status ? error.message : 'Erreur du serveur.' });
    }
  }

  if (req.method === 'GET' && serveStatic({ ...req, url: url.pathname }, res)) return;
  res.writeHead(404).end('Not found');
});

server.listen(PORT, () => console.log(`15 Photos : http://localhost:${PORT}`));
