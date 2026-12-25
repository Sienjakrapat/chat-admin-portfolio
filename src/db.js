const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword, verifyPassword } = require('./auth');

const PROFILE_KEYS = [
  'display_name',
  'headline',
  'bio',
  'availability',
  'avatar_url',
  'contact_line',
  'contact_phone',
  'contact_email'
];

const DEFAULT_PROFILE = {
  display_name: 'พอร์ตโฟลิโอ แอดมินตอบแชท',
  headline: 'แอดมินตอบแชท ปิดการขาย ดูแลลูกค้าออนไลน์ครบวงจร',
  bio: 'รวบรวมประสบการณ์ทำงานด้านแอดมินเพจและร้านค้าออนไลน์ ให้ข้อมูลสินค้าแม่นยำ ตอบไว ใจเย็น แก้ไขปัญหาเฉพาะหน้าและประสานงานจัดส่งอย่างเป็นระบบ',
  availability: 'พร้อมเริ่มงาน (Full-time / Part-time / กะดึก-กะเช้า)',
  avatar_url: '',
  contact_line: '',
  contact_phone: '',
  contact_email: ''
};

const SEED_EXPERIENCES = [
  {
    workplace_name: 'ร้านเสื้อผ้าแฟชั่นและไลฟ์สไตล์ (ตัวอย่าง)',
    role_title: 'แอดมินตอบแชท & ปิดการขาย',
    period: '2024 - ปัจจุบัน',
    description:
      '• ตอบแชทให้ข้อมูลสินค้า แนะนำไซซ์และโปรโมชั่น ปิดการขายเฉลี่ย 150-250 แชทต่อวัน\n• เปิดบิล เช็กยอดโอน สรุปออเดอร์ในระบบรวมแชท และประสานงานแพ็กของจัดส่ง\n• ติดตามสถานะพัสดุและดูแลเคสเปลี่ยนไซซ์/เคลมสินค้าอย่างสุภาพ รวดเร็ว',
    platforms: ['LINE OA', 'Facebook Page', 'Instagram', 'Shopee', 'Page365'],
    images: [],
    videos: []
  },
  {
    workplace_name: 'ร้านสกินแคร์และอาหารเสริมออนไลน์ (ตัวอย่าง)',
    role_title: 'Customer Support & Admin E-Commerce',
    period: '2023 - 2024',
    description:
      '• ให้คำแนะนำวิธีใช้สินค้า ตอบคำถามลูกค้าก่อนและหลังการขายผ่านแชททุกช่องทาง\n• ดูแลแชทร้านค้าบน Marketplace รักษาอัตราการตอบแชท (Chat Response Rate) เกิน 98%\n• รวบรวมคำถามพบบ่อย (FAQ) และจัดทำชุดข้อความตอบกลับด่วนให้ทีมแอดมินทำงานไวขึ้น',
    platforms: ['LINE OA', 'Shopee', 'Lazada', 'TikTok Shop'],
    images: [],
    videos: []
  }
];

class ValidationError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'ValidationError';
    this.statusCode = statusCode;
  }
}

function sanitizeStringArray(input, maxItems = 20, maxLen = 120) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim().slice(0, maxLen);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

function isValidVideoRef(value) {
  if (typeof value !== 'string') return false;
  if (value.startsWith('/uploads/')) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function mapExperienceRow(row) {
  if (!row) return null;
  let platforms = [];
  let images = [];
  let videos = [];
  try {
    platforms = JSON.parse(row.platforms_json || '[]');
  } catch {
    platforms = [];
  }
  try {
    images = JSON.parse(row.images_json || '[]');
  } catch {
    images = [];
  }
  try {
    videos = JSON.parse(row.videos_json || '[]');
  } catch {
    videos = [];
  }
  return {
    id: row.id,
    workplace_name: row.workplace_name,
    role_title: row.role_title,
    period: row.period,
    description: row.description,
    platforms: Array.isArray(platforms) ? platforms : [],
    images: Array.isArray(images) ? images : [],
    videos: Array.isArray(videos) ? videos : [],
    sort_order: row.sort_order,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function createPortfolioDb(dbPath, options = {}) {
  const dir = path.dirname(dbPath);
  fs.mkdirSync(dir, { recursive: true });

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS experiences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workplace_name TEXT NOT NULL,
      role_title TEXT NOT NULL DEFAULT '',
      period TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL,
      platforms_json TEXT NOT NULL DEFAULT '[]',
      images_json TEXT NOT NULL DEFAULT '[]',
      videos_json TEXT NOT NULL DEFAULT '[]',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  const columns = db.prepare('PRAGMA table_info(experiences)').all();
  if (!columns.some((col) => col.name === 'videos_json')) {
    db.exec("ALTER TABLE experiences ADD COLUMN videos_json TEXT NOT NULL DEFAULT '[]'");
  }

  // Clean legacy seed title mentioning Admin if untouched
  db.prepare(`
    UPDATE experiences
    SET workplace_name = 'ร้านเสื้อผ้าแฟชั่นและไลฟ์สไตล์ (ตัวอย่าง)'
    WHERE workplace_name = 'ร้านเสื้อผ้าแฟชั่นและไลฟ์สไตล์ (ตัวอย่าง - แก้ไขได้ที่หน้า Admin)'
  `).run();

  const getSettingStmt = db.prepare('SELECT value FROM settings WHERE key = ?');
  const upsertSettingStmt = db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);

  function getSetting(key) {
    const row = getSettingStmt.get(key);
    return row ? row.value : null;
  }

  function setSetting(key, value) {
    upsertSettingStmt.run(key, String(value ?? ''));
  }

  // Initialize profile defaults
  for (const key of PROFILE_KEYS) {
    if (getSetting(key) === null) {
      setSetting(key, DEFAULT_PROFILE[key]);
    }
  }

  // Initialize password & session secret
  const defaultPassword = options.defaultPassword || process.env.ADMIN_PASSWORD || 'admin1234';
  if (getSetting('admin_password_hash') === null) {
    setSetting('admin_password_hash', hashPassword(defaultPassword));
  }
  if (getSetting('session_secret') === null) {
    setSetting('session_secret', crypto.randomBytes(32).toString('hex'));
  }

  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM experiences').get();
  if (options.seed !== false && countRow.cnt === 0 && getSetting('seeded_initial') === null) {
    const now = new Date().toISOString();
    const insertSeed = db.prepare(`
      INSERT INTO experiences (
        workplace_name, role_title, period, description,
        platforms_json, images_json, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    SEED_EXPERIENCES.forEach((item, index) => {
      insertSeed.run(
        item.workplace_name,
        item.role_title,
        item.period,
        item.description,
        JSON.stringify(item.platforms),
        JSON.stringify(item.images),
        index,
        now,
        now
      );
    });
    setSetting('seeded_initial', '1');
  }

  function getProfile() {
    const profile = {};
    for (const key of PROFILE_KEYS) {
      profile[key] = getSetting(key) ?? DEFAULT_PROFILE[key];
    }
    return profile;
  }

  function updateProfile(patch = {}) {
    for (const key of PROFILE_KEYS) {
      if (Object.prototype.hasOwnProperty.call(patch, key) && typeof patch[key] === 'string') {
        const cleaned = patch[key].trim().slice(0, key === 'bio' ? 1000 : 200);
        if (key === 'display_name' && !cleaned) {
          throw new ValidationError('กรุณาระบุชื่อที่ต้องการแสดงบนหัวเว็บ');
        }
        setSetting(key, cleaned);
      }
    }
    return getProfile();
  }

  function listExperiences() {
    const rows = db
      .prepare('SELECT * FROM experiences ORDER BY sort_order ASC, id DESC')
      .all();
    return rows.map(mapExperienceRow);
  }

  function getExperience(id) {
    const numId = Number(id);
    if (!Number.isInteger(numId) || numId <= 0) return null;
    const row = db.prepare('SELECT * FROM experiences WHERE id = ?').get(numId);
    return mapExperienceRow(row);
  }

  function validateExperiencePayload(payload = {}) {
    const workplace_name =
      typeof payload.workplace_name === 'string' ? payload.workplace_name.trim().slice(0, 200) : '';
    const role_title =
      typeof payload.role_title === 'string' ? payload.role_title.trim().slice(0, 200) : '';
    const period =
      typeof payload.period === 'string' ? payload.period.trim().slice(0, 120) : '';
    const description =
      typeof payload.description === 'string' ? payload.description.trim().slice(0, 5000) : '';

    if (!workplace_name) {
      throw new ValidationError('กรุณาระบุชื่อที่ทำงาน');
    }
    if (!description) {
      throw new ValidationError('กรุณาระบุรายละเอียดงาน (Description)');
    }

    const platforms = sanitizeStringArray(payload.platforms, 25, 60);
    const images = sanitizeStringArray(payload.images, 12, 260).filter((url) =>
      url.startsWith('/uploads/')
    );
    const videos = sanitizeStringArray(payload.videos, 12, 500).filter(isValidVideoRef);

    return { workplace_name, role_title, period, description, platforms, images, videos };
  }

  function createExperience(payload) {
    const clean = validateExperiencePayload(payload);
    const minRow = db.prepare('SELECT COALESCE(MIN(sort_order), 0) AS minOrder FROM experiences').get();
    const nextOrder = (minRow ? minRow.minOrder : 0) - 1;
    const now = new Date().toISOString();

    const info = db
      .prepare(`
        INSERT INTO experiences (
          workplace_name, role_title, period, description,
          platforms_json, images_json, videos_json, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        clean.workplace_name,
        clean.role_title,
        clean.period,
        clean.description,
        JSON.stringify(clean.platforms),
        JSON.stringify(clean.images),
        JSON.stringify(clean.videos),
        nextOrder,
        now,
        now
      );

    return getExperience(Number(info.lastInsertRowid));
  }

  function updateExperience(id, payload) {
    const existing = getExperience(id);
    if (!existing) return null;

    const clean = validateExperiencePayload(payload);
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE experiences
      SET workplace_name = ?,
          role_title = ?,
          period = ?,
          description = ?,
          platforms_json = ?,
          images_json = ?,
          videos_json = ?,
          updated_at = ?
      WHERE id = ?
    `).run(
      clean.workplace_name,
      clean.role_title,
      clean.period,
      clean.description,
      JSON.stringify(clean.platforms),
      JSON.stringify(clean.images),
      JSON.stringify(clean.videos),
      now,
      existing.id
    );

    return getExperience(existing.id);
  }

  function deleteExperience(id) {
    const existing = getExperience(id);
    if (!existing) return null;
    db.prepare('DELETE FROM experiences WHERE id = ?').run(existing.id);
    return existing;
  }

  function reorderExperiences(orderedIds) {
    if (!Array.isArray(orderedIds)) {
      throw new ValidationError('รูปแบบลำดับรายการไม่ถูกต้อง');
    }
    const updateOrderStmt = db.prepare('UPDATE experiences SET sort_order = ? WHERE id = ?');
    db.exec('BEGIN');
    try {
      orderedIds.forEach((rawId, idx) => {
        const numId = Number(rawId);
        if (Number.isInteger(numId) && numId > 0) {
          updateOrderStmt.run(idx, numId);
        }
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return listExperiences();
  }

  function verifyAdminPassword(password) {
    const stored = getSetting('admin_password_hash');
    return verifyPassword(password, stored);
  }

  function changeAdminPassword(currentPassword, newPassword) {
    if (!verifyAdminPassword(currentPassword)) {
      throw new ValidationError('รหัสผ่านปัจจุบันไม่ถูกต้อง', 401);
    }
    if (typeof newPassword !== 'string' || newPassword.trim().length < 4) {
      throw new ValidationError('รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 4 ตัวอักษร', 400);
    }
    setSetting('admin_password_hash', hashPassword(newPassword.trim()));
    // Rotate session secret so stolen old sessions are invalidated
    setSetting('session_secret', crypto.randomBytes(32).toString('hex'));
    return { ok: true };
  }

  function getSessionSecret() {
    return getSetting('session_secret');
  }

  function isMediaReferenced(mediaUrl) {
    const all = listExperiences();
    return all.some(
      (exp) => exp.images.includes(mediaUrl) || exp.videos.includes(mediaUrl)
    );
  }

  function close() {
    db.close();
  }

  return {
    getProfile,
    updateProfile,
    listExperiences,
    getExperience,
    createExperience,
    updateExperience,
    deleteExperience,
    reorderExperiences,
    verifyAdminPassword,
    changeAdminPassword,
    getSessionSecret,
    isImageReferenced: isMediaReferenced,
    isMediaReferenced,
    close
  };
}

module.exports = {
  createPortfolioDb,
  ValidationError
};
