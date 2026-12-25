const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createAppServer } = require('../src/server');

// Valid 1x1 transparent PNG bytes
const ONE_BY_ONE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

// Minimal ISO BMFF (MP4 ftypisom header) bytes for video magic-byte & Range test
const MINIMAL_MP4 = Buffer.from([
  0x00, 0x00, 0x00, 0x18,
  0x66, 0x74, 0x79, 0x70, // 'ftyp'
  0x69, 0x73, 0x6f, 0x6d, // 'isom'
  0x00, 0x00, 0x02, 0x00,
  0x69, 0x73, 0x6f, 0x6d,
  0x69, 0x73, 0x6f, 0x32
]);

async function startTestServer(options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-portfolio-srv-'));
  const dbPath = path.join(dir, 'portfolio.sqlite');
  const uploadsDir = path.join(dir, 'uploads');
  const app = createAppServer({
    dbPath,
    uploadsDir,
    defaultPassword: options.defaultPassword || 'admin1234',
    seed: options.seed ?? true
  });

  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    baseUrl,
    uploadsDir,
    async close() {
      await new Promise((resolve) => app.server.close(resolve));
      app.db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}

function extractSessionCookie(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')];
  for (const item of raw) {
    if (item && item.startsWith('admin_session=')) {
      return item.split(';')[0];
    }
  }
  return '';
}

test('GET /api/portfolio returns public profile and experiences, and admin routes require auth', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/portfolio`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(data.profile.display_name);
    assert.ok(Array.isArray(data.experiences));
    assert.ok(data.experiences.length >= 2);

    const unauthPost = await fetch(`${srv.baseUrl}/api/admin/experiences`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workplace_name: 'X', description: 'Y' })
    });
    assert.equal(unauthPost.status, 401);
  } finally {
    await srv.close();
  }
});

test('supports admin login, image upload validation, full experience CRUD, reorder, and password change', async () => {
  const srv = await startTestServer({ seed: false, defaultPassword: 'my-secret-password' });
  try {
    // Reject wrong password
    const badLogin = await fetch(`${srv.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong' })
    });
    assert.equal(badLogin.status, 401);

    // Valid login
    const loginRes = await fetch(`${srv.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'my-secret-password' })
    });
    assert.equal(loginRes.status, 200);
    let cookie = extractSessionCookie(loginRes);
    assert.ok(cookie.startsWith('admin_session='));

    // Reject fake non-image upload
    const fakeUpload = await fetch(`${srv.baseUrl}/api/admin/uploads`, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        'Content-Type': 'image/png'
      },
      body: Buffer.from('<script>alert(1)</script>', 'utf8')
    });
    assert.equal(fakeUpload.status, 400);

    // Accept real PNG upload
    const uploadRes = await fetch(`${srv.baseUrl}/api/admin/uploads`, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        'Content-Type': 'image/png'
      },
      body: ONE_BY_ONE_PNG
    });
    assert.equal(uploadRes.status, 201);
    const { url: uploadedUrl } = await uploadRes.json();
    assert.match(uploadedUrl, /^\/uploads\/[a-f0-9-]+\.png$/);

    // Serve uploaded image publicly
    const imgFetch = await fetch(`${srv.baseUrl}${uploadedUrl}`);
    assert.equal(imgFetch.status, 200);
    assert.equal(imgFetch.headers.get('content-type'), 'image/png');

    // Create two experiences
    const exp1Res = await fetch(`${srv.baseUrl}/api/admin/experiences`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workplace_name: 'ร้านเครื่องสำอาง BeautyBox',
        role_title: 'แอดมินตอบแชท & ปิดการขาย',
        period: '2024 - ปัจจุบัน',
        description: 'ตอบแชทลูกค้า แนะนำเฉดสี และสรุปยอดสั่งซื้อ',
        platforms: ['LINE OA', 'Facebook Page', 'Shopee'],
        images: [uploadedUrl]
      })
    });
    assert.equal(exp1Res.status, 201);
    const exp1 = await exp1Res.json();
    assert.equal(exp1.workplace_name, 'ร้านเครื่องสำอาง BeautyBox');

    const exp2Res = await fetch(`${srv.baseUrl}/api/admin/experiences`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workplace_name: 'เพจอุปกรณ์ไอที GadgetHub',
        role_title: 'แอดมินเคลมสินค้า & After-sales',
        period: '2022 - 2023',
        description: 'รับเรื่องเคลมสินค้าและติดตามสถานะขนส่ง',
        platforms: ['LINE OA', 'Lazada'],
        images: []
      })
    });
    assert.equal(exp2Res.status, 201);
    const exp2 = await exp2Res.json();

    // Update exp1
    const updateRes = await fetch(`${srv.baseUrl}/api/admin/experiences/${exp1.id}`, {
      method: 'PUT',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workplace_name: 'ร้านเครื่องสำอาง BeautyBox Official',
        role_title: 'Senior Chat Admin',
        period: '2024 - ปัจจุบัน',
        description: 'ดูแลแชททุกช่องทางและเทรนแอดมินใหม่',
        platforms: ['LINE OA', 'Shopee', 'TikTok Shop'],
        images: [uploadedUrl]
      })
    });
    assert.equal(updateRes.status, 200);
    const updatedExp1 = await updateRes.json();
    assert.equal(updatedExp1.role_title, 'Senior Chat Admin');

    // Reorder so exp1 comes first, exp2 second
    const reorderRes = await fetch(`${srv.baseUrl}/api/admin/experiences/reorder`, {
      method: 'PUT',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderedIds: [exp1.id, exp2.id] })
    });
    assert.equal(reorderRes.status, 200);
    const reordered = await reorderRes.json();
    assert.deepEqual(reordered.experiences.map((item) => item.id), [exp1.id, exp2.id]);

    // Delete exp1 and confirm orphan uploaded image is removed from disk
    const delRes = await fetch(`${srv.baseUrl}/api/admin/experiences/${exp1.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie }
    });
    assert.equal(delRes.status, 200);
    const afterDelImg = await fetch(`${srv.baseUrl}${uploadedUrl}`);
    assert.equal(afterDelImg.status, 404);

    // Change password rotates session
    const oldCookie = cookie;
    const pwRes = await fetch(`${srv.baseUrl}/api/admin/password`, {
      method: 'PUT',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currentPassword: 'my-secret-password',
        newPassword: 'brand-new-password'
      })
    });
    assert.equal(pwRes.status, 200);
    cookie = extractSessionCookie(pwRes);
    assert.ok(cookie && cookie !== oldCookie);

    const oldSessionCheck = await fetch(`${srv.baseUrl}/api/admin/session`, {
      headers: { Cookie: oldCookie }
    });
    assert.equal(oldSessionCheck.status, 401);

    const newSessionCheck = await fetch(`${srv.baseUrl}/api/admin/session`, {
      headers: { Cookie: cookie }
    });
    assert.equal(newSessionCheck.status, 200);
  } finally {
    await srv.close();
  }
});

test('serves public portfolio page, admin dashboard page, and static assets', async () => {
  const srv = await startTestServer();
  try {
    const homeRes = await fetch(`${srv.baseUrl}/`);
    assert.equal(homeRes.status, 200);
    assert.match(homeRes.headers.get('content-type') || '', /text\/html/);
    const homeHtml = await homeRes.text();
    assert.match(homeHtml, /experience-list/);
    assert.match(homeHtml, /profile-avatar/);
    assert.match(homeHtml, /\/styles\.css\?v=4/);
    assert.doesNotMatch(homeHtml, /href="\/admin"/);
    assert.doesNotMatch(homeHtml, /id="filter-bar"/);
    assert.doesNotMatch(homeHtml, /id="print-btn"/);
    assert.doesNotMatch(homeHtml, /site-footer/);

    const cssRes = await fetch(`${srv.baseUrl}/styles.css`);
    assert.equal(cssRes.status, 200);
    assert.match(cssRes.headers.get('content-type') || '', /text\/css/);
    const cssText = await cssRes.text();
    assert.match(cssText, /font-family:\s*'TH Sarabun New'/);
    assert.match(cssText, /sarabun-thai-400-normal\.woff2\?v=4/);
    assert.match(cssText, /font-feature-settings:\s*"ccmp"\s*1,\s*"mark"\s*1,\s*"mkmk"\s*1/);
    assert.doesNotMatch(cssText, /THSarabunNew-webfont|local\('TH Sarabun New'\)/);
    assert.match(cssText, /#8aaee0/i);
    assert.match(cssText, /#f0f3fa/i);

    const fontRes = await fetch(`${srv.baseUrl}/fonts/sarabun-thai-400-normal.woff2`);
    assert.equal(fontRes.status, 200);
    assert.equal(fontRes.headers.get('content-type'), 'font/woff2');

    const appJsRes = await fetch(`${srv.baseUrl}/app.js`);
    assert.equal(appJsRes.status, 200);

    const adminRes = await fetch(`${srv.baseUrl}/admin`);
    assert.equal(adminRes.status, 200);
    const adminHtml = await adminRes.text();
    assert.match(adminHtml, /login-form/);
    assert.match(adminHtml, /id="login-password"/);
    assert.doesNotMatch(adminHtml, /id="login-email"/);
    assert.match(adminHtml, /type="date"/);
    assert.match(adminHtml, /id="exp-start-date"/);
    assert.match(adminHtml, /id="exp-end-date"/);
  } finally {
    await srv.close();
  }
});

test('supports MP4 video clip upload, HTTP Range streaming, and orphan video cleanup', async () => {
  const srv = await startTestServer({ seed: false, defaultPassword: 'admin1234' });
  try {
    const loginRes = await fetch(`${srv.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'admin1234' })
    });
    const cookie = extractSessionCookie(loginRes);

    const vidUpload = await fetch(`${srv.baseUrl}/api/admin/uploads`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'video/mp4' },
      body: MINIMAL_MP4
    });
    assert.equal(vidUpload.status, 201);
    const { url: videoUrl, kind } = await vidUpload.json();
    assert.match(videoUrl, /^\/uploads\/[a-f0-9-]+\.mp4$/);
    assert.equal(kind, 'video');

    // Test partial range request for browser HTML5 video seeking
    const rangeRes = await fetch(`${srv.baseUrl}${videoUrl}`, {
      headers: { Range: 'bytes=4-7' }
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('content-type'), 'video/mp4');
    const slice = Buffer.from(await rangeRes.arrayBuffer());
    assert.equal(slice.toString('ascii'), 'ftyp');

    const expRes = await fetch(`${srv.baseUrl}/api/admin/experiences`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workplace_name: 'เพจขายอุปกรณ์ไลฟ์สด',
        description: 'ส่งคลิปสาธิตการตั้งค่าไมค์และกล้องให้ลูกค้าทางแชท',
        platforms: ['LINE OA', 'Facebook Page'],
        images: [],
        videos: [videoUrl, 'https://youtu.be/dQw4w9WgXcQ']
      })
    });
    assert.equal(expRes.status, 201);
    const created = await expRes.json();
    assert.deepEqual(created.videos, [videoUrl, 'https://youtu.be/dQw4w9WgXcQ']);

    const delRes = await fetch(`${srv.baseUrl}/api/admin/experiences/${created.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookie }
    });
    assert.equal(delRes.status, 200);

    const afterDel = await fetch(`${srv.baseUrl}${videoUrl}`);
    assert.equal(afterDel.status, 404);
  } finally {
    await srv.close();
  }
});

