const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  hashPassword,
  verifyPassword,
  createSessionToken,
  verifySessionToken,
  parseCookies
} = require('../src/auth');
const { createPortfolioDb } = require('../src/db');

function makeTempDbPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-portfolio-db-'));
  return {
    dir,
    dbPath: path.join(dir, 'test.sqlite'),
    cleanup() {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}

test('hashes and verifies admin passwords safely', () => {
  const hash = hashPassword('admin1234');
  assert.notEqual(hash, 'admin1234');
  assert.equal(verifyPassword('admin1234', hash), true);
  assert.equal(verifyPassword('wrongpass', hash), false);
});

test('signs and validates session tokens and rejects expired or tampered tokens', () => {
  const secret = 'super-secret-key-for-test';
  const token = createSessionToken(secret, 60_000);
  assert.equal(verifySessionToken(token, secret), true);
  assert.equal(verifySessionToken(token, 'other-secret'), false);
  assert.equal(verifySessionToken(token + 'tamper', secret), false);

  const expired = createSessionToken(secret, -1000);
  assert.equal(verifySessionToken(expired, secret), false);

  const cookies = parseCookies('foo=bar; admin_session=' + encodeURIComponent(token));
  assert.equal(cookies.foo, 'bar');
  assert.equal(cookies.admin_session, token);
});

test('seeds initial Thai profile and experiences on first open', () => {
  const tmp = makeTempDbPath();
  const db = createPortfolioDb(tmp.dbPath, { defaultPassword: 'secret-init-pass' });
  try {
    const profile = db.getProfile();
    assert.ok(profile.display_name.length > 0);
    assert.ok(profile.headline.length > 0);

    const items = db.listExperiences();
    assert.ok(items.length >= 2);
    assert.ok(Array.isArray(items[0].platforms));
    assert.ok(items[0].workplace_name.length > 0);
    assert.ok(items[0].description.length > 0);

    assert.equal(db.verifyAdminPassword('secret-init-pass'), true);
    assert.equal(db.verifyAdminPassword('bad'), false);
  } finally {
    db.close();
    tmp.cleanup();
  }
});

test('performs CRUD and reordering on workplace experiences', () => {
  const tmp = makeTempDbPath();
  const db = createPortfolioDb(tmp.dbPath, { seed: false });
  try {
    const first = db.createExperience({
      workplace_name: 'ร้านเสื้อผ้าแฟชั่น GlowStyle',
      role_title: 'แอดมินตอบแชท & ปิดการขาย',
      period: 'ม.ค. 2024 - ปัจจุบัน',
      description: 'ตอบแชทลูกค้ากว่า 200 แชท/วัน สรุปยอดและประสานงานจัดส่ง',
      platforms: ['LINE OA', 'Facebook Page', 'Shopee'],
      images: ['/uploads/sample1.png']
    });
    assert.equal(first.workplace_name, 'ร้านเสื้อผ้าแฟชั่น GlowStyle');
    assert.deepEqual(first.platforms, ['LINE OA', 'Facebook Page', 'Shopee']);

    const second = db.createExperience({
      workplace_name: 'คลินิกความงาม Aura Clinic',
      role_title: 'แอดมินเพจ & นัดคิวลูกค้า',
      period: '2022 - 2023',
      description: 'ให้ข้อมูลโปรโมชั่นและจัดตารางนัดหมายแพทย์',
      platforms: ['LINE OA', 'Instagram'],
      images: []
    });

    const updated = db.updateExperience(first.id, {
      workplace_name: 'ร้านเสื้อผ้าแฟชั่น GlowStyle Official',
      role_title: 'หัวหน้าทีมแอดมินตอบแชท',
      period: 'ม.ค. 2024 - ปัจจุบัน',
      description: 'ดูแลทีมตอบแชทและปิดการขายทุกช่องทาง',
      platforms: ['LINE OA', 'TikTok Shop'],
      images: ['/uploads/sample1.png', '/uploads/sample2.png']
    });
    assert.equal(updated.workplace_name, 'ร้านเสื้อผ้าแฟชั่น GlowStyle Official');
    assert.deepEqual(updated.platforms, ['LINE OA', 'TikTok Shop']);

    const reordered = db.reorderExperiences([second.id, first.id]);
    assert.deepEqual(
      reordered.map((item) => item.id),
      [second.id, first.id]
    );

    const removed = db.deleteExperience(first.id);
    assert.equal(removed.id, first.id);
    assert.equal(db.getExperience(first.id), null);
    assert.equal(db.listExperiences().length, 1);
  } finally {
    db.close();
    tmp.cleanup();
  }
});

test('validates required workplace fields and updates profile and admin password', () => {
  const tmp = makeTempDbPath();
  const db = createPortfolioDb(tmp.dbPath, { seed: false, defaultPassword: 'oldpassword' });
  try {
    assert.throws(() => {
      db.createExperience({
        workplace_name: '   ',
        description: 'รายละเอียดงาน'
      });
    }, /กรุณาระบุชื่อที่ทำงาน/);

    assert.throws(() => {
      db.createExperience({
        workplace_name: 'ร้านค้า A',
        description: ''
      });
    }, /กรุณาระบุรายละเอียดงาน/);

    const updatedProfile = db.updateProfile({
      display_name: 'พิมพ์ชนก (แอดมินพิม)',
      headline: 'แอดมินตอบแชทมืออาชีพ ประสบการณ์ 3 ปี',
      bio: 'ถนัดปิดการขาย ตอบไว ใจเย็น แก้ปัญหาเฉพาะหน้าได้ดี',
      availability: 'พร้อมเริ่มงานทันที',
      contact_line: '@pimadmin',
      contact_phone: '081-234-5678',
      contact_email: 'pim@example.com'
    });
    assert.equal(updatedProfile.display_name, 'พิมพ์ชนก (แอดมินพิม)');
    assert.equal(updatedProfile.contact_line, '@pimadmin');

    db.changeAdminPassword('oldpassword', 'newpassword99');
    assert.equal(db.verifyAdminPassword('oldpassword'), false);
    assert.equal(db.verifyAdminPassword('newpassword99'), true);
  } finally {
    db.close();
    tmp.cleanup();
  }
});

test('migrates existing db and stores uploaded and external video clips safely', () => {
  const tmp = makeTempDbPath();
  const { DatabaseSync } = require('node:sqlite');
  // Simulate legacy schema without videos_json column
  const legacy = new DatabaseSync(tmp.dbPath);
  legacy.exec(`
    CREATE TABLE experiences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workplace_name TEXT NOT NULL,
      role_title TEXT NOT NULL DEFAULT '',
      period TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL,
      platforms_json TEXT NOT NULL DEFAULT '[]',
      images_json TEXT NOT NULL DEFAULT '[]',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  legacy.close();

  const db = createPortfolioDb(tmp.dbPath, { seed: false });
  try {
    const created = db.createExperience({
      workplace_name: 'ร้านแกดเจ็ต TechZone',
      description: 'ตอบแชทสาธิตวิธีใช้งานสินค้าพร้อมแนบคลิปแนะนำ',
      platforms: ['LINE OA'],
      images: [],
      videos: [
        '/uploads/demo-clip.mp4',
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        'javascript:alert(1)'
      ]
    });
    assert.deepEqual(created.videos, [
      '/uploads/demo-clip.mp4',
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
    ]);
    assert.equal(db.isImageReferenced('/uploads/demo-clip.mp4'), true);
  } finally {
    db.close();
    tmp.cleanup();
  }
});
