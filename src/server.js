const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { createPortfolioDb, ValidationError } = require('./db');
const { createSessionToken, verifySessionToken, parseCookies } = require('./auth');

const SESSION_COOKIE = 'admin_session';
const MAX_JSON_BYTES = 512 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

const STATIC_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.ico': 'image/x-icon'
};

function detectImageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { kind: 'image', ext: '.png', mime: 'image/png' };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { kind: 'image', ext: '.jpg', mime: 'image/jpeg' };
  }
  // WEBP: RIFF....WEBP
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { kind: 'image', ext: '.webp', mime: 'image/webp' };
  }
  return null;
}

function detectMediaType(buf) {
  const image = detectImageType(buf);
  if (image) return image;
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;

  // ISO BMFF (MP4 / QuickTime MOV): bytes 4..8 === 'ftyp'
  if (buf.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buf.toString('ascii', 8, 12);
    if (brand === 'qt  ') {
      return { kind: 'video', ext: '.mov', mime: 'video/quicktime' };
    }
    return { kind: 'video', ext: '.mp4', mime: 'video/mp4' };
  }

  // WebM (EBML header 1A 45 DF A3 containing 'webm')
  if (
    buf[0] === 0x1a &&
    buf[1] === 0x45 &&
    buf[2] === 0xdf &&
    buf[3] === 0xa3 &&
    buf.subarray(0, Math.min(buf.length, 64)).toString('ascii').toLowerCase().includes('webm')
  ) {
    return { kind: 'video', ext: '.webm', mime: 'video/webm' };
  }

  return null;
}

function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        reject(new ValidationError('ขนาดไฟล์หรือข้อมูลใหญ่เกินกำหนด', 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

async function readJsonBody(req) {
  const buf = await readRawBody(req, MAX_JSON_BYTES);
  if (buf.length === 0) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new ValidationError('รูปแบบข้อมูล JSON ไม่ถูกต้อง', 400);
  }
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function buildSessionCookie(token, maxAgeSeconds = 7 * 24 * 60 * 60) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function serveFile(req, res, filePath, contentTypeOverride) {
  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const contentType = contentTypeOverride || STATIC_MIME[ext] || 'application/octet-stream';
  const total = stat.size;
  const rangeHeader = req.headers.range;

  if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
    const [startStr, endStr] = rangeHeader.replace(/^bytes=/, '').split('-');
    const start = startStr ? Number(startStr) : 0;
    const end = endStr ? Math.min(Number(endStr), total - 1) : total - 1;

    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      res.end();
      return;
    }

    res.writeHead(206, {
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${total}`,
      'Content-Length': end - start + 1,
      'X-Content-Type-Options': 'nosniff'
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': total,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff'
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

function createAppServer(options = {}) {
  const rootDir = path.resolve(__dirname, '..');
  const dbPath = options.dbPath || path.join(rootDir, 'data', 'portfolio.sqlite');
  const uploadsDir = path.resolve(options.uploadsDir || path.join(rootDir, 'data', 'uploads'));
  const publicDir = path.resolve(options.publicDir || path.join(rootDir, 'public'));

  fs.mkdirSync(uploadsDir, { recursive: true });
  const db = createPortfolioDb(dbPath, {
    defaultPassword: options.defaultPassword,
    seed: options.seed
  });

  function isAdminRequest(req) {
    const cookies = parseCookies(req.headers.cookie || '');
    const token = cookies[SESSION_COOKIE];
    if (!token) return false;
    return verifySessionToken(token, db.getSessionSecret());
  }

  function removeUnusedImages(imageUrls = []) {
    for (const url of imageUrls) {
      if (typeof url !== 'string' || !url.startsWith('/uploads/')) continue;
      if (db.isImageReferenced(url)) continue;
      const baseName = path.basename(url);
      const target = path.resolve(uploadsDir, baseName);
      if (target.startsWith(uploadsDir + path.sep) && fs.existsSync(target)) {
        try {
          fs.unlinkSync(target);
        } catch {
          // ignore file unlink race
        }
      }
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const parsedUrl = new URL(req.url || '/', 'http://localhost');
      const pathname = decodeURIComponent(parsedUrl.pathname);
      const method = req.method || 'GET';

      // Public API
      if (method === 'GET' && pathname === '/api/portfolio') {
        sendJson(res, 200, {
          profile: db.getProfile(),
          experiences: db.listExperiences()
        });
        return;
      }

      // Admin login / logout / session check
      if (method === 'POST' && pathname === '/api/admin/login') {
        const body = await readJsonBody(req);
        if (!db.verifyAdminPassword(body.password || '')) {
          sendJson(res, 401, { error: 'รหัสผ่านไม่ถูกต้อง' });
          return;
        }
        const token = createSessionToken(db.getSessionSecret());
        sendJson(
          res,
          200,
          { authenticated: true },
          { 'Set-Cookie': buildSessionCookie(token) }
        );
        return;
      }

      if (method === 'POST' && pathname === '/api/admin/logout') {
        sendJson(res, 200, { authenticated: false }, { 'Set-Cookie': clearSessionCookie() });
        return;
      }

      if (pathname.startsWith('/api/admin/')) {
        if (!isAdminRequest(req)) {
          sendJson(res, 401, { error: 'กรุณาเข้าสู่ระบบแอดมินก่อนทำรายการ' });
          return;
        }

        if (method === 'GET' && pathname === '/api/admin/session') {
          sendJson(res, 200, {
            authenticated: true,
            profile: db.getProfile(),
            experiences: db.listExperiences()
          });
          return;
        }

        if (method === 'PUT' && pathname === '/api/admin/profile') {
          const body = await readJsonBody(req);
          const profile = db.updateProfile(body);
          sendJson(res, 200, { profile });
          return;
        }

        if (method === 'PUT' && pathname === '/api/admin/password') {
          const body = await readJsonBody(req);
          db.changeAdminPassword(body.currentPassword || '', body.newPassword || '');
          const freshToken = createSessionToken(db.getSessionSecret());
          sendJson(
            res,
            200,
            { ok: true },
            { 'Set-Cookie': buildSessionCookie(freshToken) }
          );
          return;
        }

        if (method === 'POST' && pathname === '/api/admin/uploads') {
          const rawBuf = await readRawBody(req, MAX_VIDEO_BYTES);
          const detected = detectMediaType(rawBuf);
          if (!detected) {
            throw new ValidationError(
              'รองรับเฉพาะรูปภาพ (PNG, JPG, WEBP) หรือคลิปวิดีโอ (MP4, WEBM, MOV) เท่านั้น',
              400
            );
          }
          if (detected.kind === 'image' && rawBuf.length > MAX_IMAGE_BYTES) {
            throw new ValidationError('ไฟล์รูปภาพต้องมีขนาดไม่เกิน 10MB', 413);
          }
          const filename = `${crypto.randomUUID()}${detected.ext}`;
          const destPath = path.join(uploadsDir, filename);
          fs.writeFileSync(destPath, rawBuf);
          sendJson(res, 201, {
            url: `/uploads/${filename}`,
            kind: detected.kind,
            mime: detected.mime
          });
          return;
        }

        if (method === 'POST' && pathname === '/api/admin/experiences') {
          const body = await readJsonBody(req);
          const created = db.createExperience(body);
          sendJson(res, 201, created);
          return;
        }

        if (method === 'PUT' && pathname === '/api/admin/experiences/reorder') {
          const body = await readJsonBody(req);
          const experiences = db.reorderExperiences(body.orderedIds);
          sendJson(res, 200, { experiences });
          return;
        }

        const expMatch = pathname.match(/^\/api\/admin\/experiences\/(\d+)$/);
        if (expMatch) {
          const expId = Number(expMatch[1]);
          if (method === 'PUT') {
            const previous = db.getExperience(expId);
            if (!previous) {
              sendJson(res, 404, { error: 'ไม่พบรายการที่ทำงานนี้' });
              return;
            }
            const body = await readJsonBody(req);
            const updated = db.updateExperience(expId, body);
            const prevMedia = [...previous.images, ...(previous.videos || [])];
            const nextMedia = new Set([...updated.images, ...(updated.videos || [])]);
            const removedMedia = prevMedia.filter((m) => !nextMedia.has(m));
            removeUnusedImages(removedMedia);
            sendJson(res, 200, updated);
            return;
          }

          if (method === 'DELETE') {
            const deleted = db.deleteExperience(expId);
            if (!deleted) {
              sendJson(res, 404, { error: 'ไม่พบรายการที่ทำงานนี้' });
              return;
            }
            removeUnusedImages([...deleted.images, ...(deleted.videos || [])]);
            sendJson(res, 200, { deletedId: expId });
            return;
          }
        }

        sendJson(res, 404, { error: 'ไม่พบ API ที่เรียกใช้งาน' });
        return;
      }

      // Uploaded images & videos
      if ((method === 'GET' || method === 'HEAD') && pathname.startsWith('/uploads/')) {
        const rel = pathname.slice('/uploads/'.length);
        if (!rel || rel.includes('/') || rel.includes('\\') || rel.includes('..')) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        const target = path.resolve(uploadsDir, rel);
        if (!target.startsWith(uploadsDir + path.sep)) {
          res.writeHead(404);
          res.end('Not Found');
          return;
        }
        serveFile(req, res, target);
        return;
      }

      // Static frontend routes
      if (method === 'GET' || method === 'HEAD') {
        if (pathname === '/' || pathname === '/index.html') {
          serveFile(req, res, path.join(publicDir, 'index.html'));
          return;
        }
        if (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin.html') {
          serveFile(req, res, path.join(publicDir, 'admin.html'));
          return;
        }
        const relAsset = pathname.replace(/^\/+/, '');
        const assetPath = path.resolve(publicDir, relAsset);
        if (assetPath.startsWith(publicDir + path.sep)) {
          serveFile(req, res, assetPath);
          return;
        }
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    } catch (err) {
      if (err instanceof ValidationError) {
        sendJson(res, err.statusCode || 400, { error: err.message });
        return;
      }
      if (err instanceof URIError) {
        sendJson(res, 400, { error: 'URL ไม่ถูกต้อง' });
        return;
      }
      console.error('[chat-admin-portfolio]', err);
      sendJson(res, 500, { error: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์' });
    }
  });

  return { server, db, uploadsDir, publicDir };
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3050;
  const host = process.env.HOST || '0.0.0.0';
  const app = createAppServer();
  app.server.listen(port, host, () => {
    console.log(`Chat Admin Portfolio running at http://localhost:${port}`);
    console.log(`Admin dashboard available at http://localhost:${port}/admin`);
  });
}

module.exports = {
  createAppServer,
  detectImageType,
  detectMediaType
};
