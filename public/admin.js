(function () {
  const PRESET_PLATFORMS = [
    'LINE OA',
    'Facebook Page',
    'Instagram',
    'Shopee',
    'Lazada',
    'TikTok Shop',
    'Page365',
    'Kaojao',
    'Zaapi',
    'Oho Chat'
  ];

  const THAI_SHORT_MONTHS = [
    'ม.ค.',
    'ก.พ.',
    'มี.ค.',
    'เม.ย.',
    'พ.ค.',
    'มิ.ย.',
    'ก.ค.',
    'ส.ค.',
    'ก.ย.',
    'ต.ค.',
    'พ.ย.',
    'ธ.ค.'
  ];

  const ALLOWED_IMAGE_TYPES = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp'
  };

  const ALLOWED_VIDEO_TYPES = {
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov'
  };

  const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
  const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

  const cfg = window.PORTFOLIO_SUPABASE_CONFIG || {};
  const sb =
    cfg.url && cfg.publishableKey && window.supabase
      ? window.supabase.createClient(cfg.url, cfg.publishableKey)
      : null;
  const bucketName = cfg.bucket || 'portfolio-media';

  const state = {
    adminEmail: cfg.defaultAdminEmail || '',
    experiences: [],
    profile: {},
    avatarUrl: '',
    selectedPlatforms: new Set(),
    extraPlatforms: new Set(),
    formImages: [],
    formVideos: [],
    fallbackPeriodText: ''
  };

  const bannerEl = document.getElementById('status-banner');
  let bannerTimer = null;

  function showBanner(message, type = 'success') {
    bannerEl.textContent = message;
    bannerEl.className = `alert ${type === 'error' ? 'alert-error' : 'alert-success'}`;
    bannerEl.hidden = false;
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => {
      bannerEl.hidden = true;
    }, 5000);
  }

  function setLoggedInView(isLoggedIn) {
    document.getElementById('login-view').hidden = isLoggedIn;
    document.getElementById('dashboard-view').hidden = !isLoggedIn;
    document.getElementById('logout-btn').hidden = !isLoggedIn;
  }

  function formatIsoDateToThai(isoStr) {
    if (!isoStr || !/^\d{4}-\d{2}-\d{2}$/.test(isoStr)) return '';
    const [yStr, mStr, dStr] = isoStr.split('-');
    const yearBE = Number(yStr) + 543;
    const monthIdx = Number(mStr) - 1;
    const day = Number(dStr);
    if (monthIdx < 0 || monthIdx > 11 || !day) return '';
    return `${day} ${THAI_SHORT_MONTHS[monthIdx]} ${yearBE}`;
  }

  function parseThaiDatePartToIso(partText) {
    const clean = String(partText || '').trim();
    if (!clean) return '';
    const match = clean.match(/^(\d{1,2})\s+([^\s]+)\s+(\d{4})$/);
    if (!match) return '';
    const day = Number(match[1]);
    const monthIdx = THAI_SHORT_MONTHS.indexOf(match[2]);
    let year = Number(match[3]);
    if (monthIdx < 0 || day < 1 || day > 31) return '';
    if (year > 2400) year -= 543;
    return `${String(year).padStart(4, '0')}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  function syncPeriodFromCalendar() {
    const startVal = document.getElementById('exp-start-date').value;
    const endInput = document.getElementById('exp-end-date');
    const isPresent = document.getElementById('exp-is-present').checked;

    endInput.disabled = isPresent;
    if (isPresent) {
      endInput.value = '';
    }

    const startThai = formatIsoDateToThai(startVal);
    const endThai = isPresent ? 'ปัจจุบัน' : formatIsoDateToThai(endInput.value);

    let computed = '';
    if (startThai && endThai) {
      computed = `${startThai} – ${endThai}`;
    } else if (startThai) {
      computed = startThai;
    } else if (isPresent) {
      computed = 'ปัจจุบัน';
    } else if (endThai) {
      computed = `ถึง ${endThai}`;
    } else {
      computed = state.fallbackPeriodText || '';
    }

    document.getElementById('exp-period').value = computed;
    document.getElementById('period-preview').textContent = computed
      ? `ช่วงเวลาที่จะแสดง: ${computed}`
      : 'ยังไม่ได้ระบุช่วงเวลา (เว้นว่างได้)';
  }

  function populateCalendarFromPeriodString(periodStr) {
    const startEl = document.getElementById('exp-start-date');
    const endEl = document.getElementById('exp-end-date');
    const presentEl = document.getElementById('exp-is-present');

    startEl.value = '';
    endEl.value = '';
    presentEl.checked = false;
    state.fallbackPeriodText = '';

    const raw = String(periodStr || '').trim();
    if (!raw) {
      syncPeriodFromCalendar();
      return;
    }

    const parts = raw.split(/\s*[–-]\s*/);
    if (parts.length === 2) {
      const parsedStart = parseThaiDatePartToIso(parts[0]);
      const isPres = parts[1].trim() === 'ปัจจุบัน';
      const parsedEnd = isPres ? '' : parseThaiDatePartToIso(parts[1]);
      if (parsedStart && (isPres || parsedEnd)) {
        startEl.value = parsedStart;
        presentEl.checked = isPres;
        endEl.value = parsedEnd;
        syncPeriodFromCalendar();
        return;
      }
    } else {
      const singleIso = parseThaiDatePartToIso(raw);
      if (singleIso) {
        startEl.value = singleIso;
        syncPeriodFromCalendar();
        return;
      }
    }

    state.fallbackPeriodText = raw;
    syncPeriodFromCalendar();
  }

  function extractStoragePath(publicUrl) {
    if (typeof publicUrl !== 'string' || !cfg.url) return null;
    const prefix = `${cfg.url.replace(/\/$/, '')}/storage/v1/object/public/${bucketName}/`;
    if (!publicUrl.startsWith(prefix)) return null;
    return decodeURIComponent(publicUrl.slice(prefix.length));
  }

  async function cleanupUnusedStorageFiles(candidateUrls = [], remainingExperiences = []) {
    if (!sb || !Array.isArray(candidateUrls) || candidateUrls.length === 0) return;
    const referenced = new Set();
    if (state.profile && state.profile.avatar_url) {
      referenced.add(state.profile.avatar_url);
    }
    remainingExperiences.forEach((exp) => {
      (exp.images || []).forEach((u) => referenced.add(u));
      (exp.videos || []).forEach((u) => referenced.add(u));
    });
    const toRemove = [];
    for (const url of candidateUrls) {
      if (referenced.has(url)) continue;
      const storagePath = extractStoragePath(url);
      if (storagePath) toRemove.push(storagePath);
    }
    if (toRemove.length > 0) {
      await sb.storage.from(bucketName).remove(toRemove).catch(() => {});
    }
  }

  async function uploadMediaFile(file, kind, customFolder) {
    if (!sb) throw new Error('ยังไม่ได้เชื่อมต่อ Supabase');
    const isImage = kind === 'image';
    const ext = isImage ? ALLOWED_IMAGE_TYPES[file.type] : ALLOWED_VIDEO_TYPES[file.type];
    if (!ext) {
      throw new Error(
        isImage
          ? 'รองรับเฉพาะไฟล์รูปภาพ PNG, JPG หรือ WEBP เท่านั้น'
          : 'รองรับเฉพาะไฟล์วิดีโอ MP4, WEBM หรือ MOV เท่านั้น'
      );
    }
    const maxBytes = isImage ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
    if (file.size > maxBytes) {
      throw new Error(isImage ? 'ไฟล์รูปภาพต้องไม่เกิน 10MB' : 'ไฟล์วิดีโอต้องไม่เกิน 50MB');
    }

    const folder = customFolder || (isImage ? 'images' : 'videos');
    const uuid =
      window.crypto && window.crypto.randomUUID
        ? window.crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const objectPath = `${folder}/${uuid}.${ext}`;

    const { error } = await sb.storage.from(bucketName).upload(objectPath, file, {
      contentType: file.type,
      upsert: false
    });
    if (error) throw new Error(error.message);

    const { data } = sb.storage.from(bucketName).getPublicUrl(objectPath);
    return data.publicUrl;
  }

  function renderAvatarEditor() {
    const preview = document.getElementById('prof-avatar-preview');
    const removeBtn = document.getElementById('remove-avatar-btn');
    if (state.avatarUrl) {
      preview.src = state.avatarUrl;
      preview.hidden = false;
      removeBtn.hidden = false;
    } else {
      preview.src = '';
      preview.hidden = true;
      removeBtn.hidden = true;
    }
  }

  function renderPlatformPicker() {
    const container = document.getElementById('platform-picker');
    container.replaceChildren();

    const allOptions = [...PRESET_PLATFORMS];
    for (const custom of state.extraPlatforms) {
      if (!allOptions.includes(custom)) allOptions.push(custom);
    }

    for (const name of allOptions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = state.selectedPlatforms.has(name);
      btn.className = `platform-toggle${active ? ' selected' : ''}`;
      btn.textContent = active ? `✓ ${name}` : name;
      btn.addEventListener('click', () => {
        if (state.selectedPlatforms.has(name)) {
          state.selectedPlatforms.delete(name);
        } else {
          state.selectedPlatforms.add(name);
        }
        renderPlatformPicker();
      });
      container.appendChild(btn);
    }
  }

  function renderImagePreviews() {
    const list = document.getElementById('uploaded-preview-list');
    list.replaceChildren();

    state.formImages.forEach((url, index) => {
      const item = document.createElement('div');
      item.className = 'uploaded-preview-item';

      const img = document.createElement('img');
      img.src = url;
      img.alt = `รูปที่ ${index + 1}`;
      item.appendChild(img);

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'remove-img-btn';
      rmBtn.title = 'ลบรูปนี้';
      rmBtn.textContent = '×';
      rmBtn.addEventListener('click', () => {
        state.formImages.splice(index, 1);
        renderImagePreviews();
      });
      item.appendChild(rmBtn);

      list.appendChild(item);
    });
  }

  function isDirectPlayableVideo(url) {
    if (typeof url !== 'string') return false;
    if (url.startsWith('/uploads/')) return true;
    return /\.(mp4|webm|mov)(\?.*)?$/i.test(url);
  }

  function renderVideoPreviews() {
    const list = document.getElementById('uploaded-video-list');
    list.replaceChildren();

    state.formVideos.forEach((videoRef, index) => {
      const row = document.createElement('div');
      row.className = 'uploaded-video-item';

      const left = document.createElement('div');
      left.style.display = 'flex';
      left.style.alignItems = 'center';
      left.style.gap = '10px';
      left.style.flex = '1 1 240px';
      left.style.minWidth = '0';

      if (isDirectPlayableVideo(videoRef)) {
        const vid = document.createElement('video');
        vid.src = videoRef;
        vid.controls = true;
        vid.preload = 'metadata';
        left.appendChild(vid);

        const label = document.createElement('span');
        label.className = 'form-hint';
        label.textContent = `ไฟล์วิดีโอที่อัปโหลด #${index + 1}`;
        left.appendChild(label);
      } else {
        const link = document.createElement('a');
        link.href = videoRef;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.style.fontSize = '0.92rem';
        link.style.wordBreak = 'break-all';
        link.textContent = videoRef;
        left.appendChild(link);
      }

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'btn btn-danger btn-sm';
      rmBtn.textContent = 'ลบวิดีโอ';
      rmBtn.addEventListener('click', () => {
        state.formVideos.splice(index, 1);
        renderVideoPreviews();
      });

      row.appendChild(left);
      row.appendChild(rmBtn);
      list.appendChild(row);
    });
  }

  function resetExperienceForm() {
    document.getElementById('exp-id').value = '';
    document.getElementById('exp-workplace').value = '';
    document.getElementById('exp-role').value = '';
    document.getElementById('exp-description').value = '';
    document.getElementById('exp-image-input').value = '';
    document.getElementById('exp-video-input').value = '';
    document.getElementById('video-url-input').value = '';
    document.getElementById('form-heading').textContent = 'เพิ่มรายการประวัติการทำงาน';
    document.getElementById('save-exp-btn').textContent = 'บันทึกข้อมูล';
    document.getElementById('cancel-edit-btn').hidden = true;
    state.selectedPlatforms = new Set();
    state.formImages = [];
    state.formVideos = [];
    populateCalendarFromPeriodString('');
    renderPlatformPicker();
    renderImagePreviews();
    renderVideoPreviews();
  }

  function loadExperienceIntoForm(exp) {
    document.getElementById('exp-id').value = String(exp.id);
    document.getElementById('exp-workplace').value = exp.workplace_name || '';
    document.getElementById('exp-role').value = exp.role_title || '';
    document.getElementById('exp-description').value = exp.description || '';
    document.getElementById('form-heading').textContent = `แก้ไขรายการ: ${exp.workplace_name}`;
    document.getElementById('save-exp-btn').textContent = 'บันทึกการแก้ไข';
    document.getElementById('cancel-edit-btn').hidden = false;

    populateCalendarFromPeriodString(exp.period || '');

    state.selectedPlatforms = new Set(exp.platforms || []);
    (exp.platforms || []).forEach((p) => {
      if (!PRESET_PLATFORMS.includes(p)) state.extraPlatforms.add(p);
    });
    state.formImages = [...(exp.images || [])];
    state.formVideos = [...(exp.videos || [])];
    renderPlatformPicker();
    renderImagePreviews();
    renderVideoPreviews();
    document.getElementById('editor-card').scrollIntoView({ behavior: 'smooth' });
  }

  function fillProfileForm(profile) {
    state.avatarUrl = profile.avatar_url || '';
    renderAvatarEditor();
    document.getElementById('prof-name').value = profile.display_name || '';
    document.getElementById('prof-availability').value = profile.availability || '';
    document.getElementById('prof-headline').value = profile.headline || '';
    document.getElementById('prof-bio').value = profile.bio || '';
    document.getElementById('prof-line').value = profile.contact_line || '';
    document.getElementById('prof-phone').value = profile.contact_phone || '';
    document.getElementById('prof-email').value = profile.contact_email || '';
  }

  async function moveExperience(index, delta) {
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= state.experiences.length) return;
    const reordered = [...state.experiences];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);

    try {
      await Promise.all(
        reordered.map((item, idx) =>
          sb
            .from('experiences')
            .update({ sort_order: idx, updated_at: new Date().toISOString() })
            .eq('id', item.id)
        )
      );
      state.experiences = reordered.map((item, idx) => ({ ...item, sort_order: idx }));
      renderAdminExperienceList();
    } catch (err) {
      showBanner(err.message || 'จัดลำดับไม่สำเร็จ', 'error');
    }
  }

  async function removeExperience(exp) {
    if (!window.confirm(`ยืนยันการลบรายการ "${exp.workplace_name}" หรือไม่?`)) {
      return;
    }
    try {
      const { error } = await sb.from('experiences').delete().eq('id', exp.id);
      if (error) throw new Error(error.message);

      const remaining = state.experiences.filter((item) => item.id !== exp.id);
      state.experiences = remaining;
      await cleanupUnusedStorageFiles(
        [...(exp.images || []), ...(exp.videos || [])],
        remaining
      );

      if (document.getElementById('exp-id').value === String(exp.id)) {
        resetExperienceForm();
      }
      renderAdminExperienceList();
      showBanner('ลบรายการเรียบร้อยแล้ว');
    } catch (err) {
      showBanner(err.message, 'error');
    }
  }

  function renderAdminExperienceList() {
    const container = document.getElementById('admin-experience-list');
    document.getElementById('admin-exp-count').textContent = String(state.experiences.length);
    container.replaceChildren();

    if (state.experiences.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'ยังไม่มีรายการประวัติการทำงาน กรุณากรอกข้อมูลด้านบนเพื่อเพิ่มรายการแรก';
      container.appendChild(empty);
      return;
    }

    state.experiences.forEach((exp, idx) => {
      const row = document.createElement('div');
      row.className = 'admin-exp-item';

      const info = document.createElement('div');
      info.style.flex = '1 1 320px';

      const title = document.createElement('strong');
      title.style.fontSize = '1.08rem';
      title.textContent = exp.workplace_name;
      info.appendChild(title);

      const metaParts = [exp.role_title, exp.period].filter(Boolean);
      if (metaParts.length > 0) {
        const meta = document.createElement('div');
        meta.className = 'form-hint';
        meta.textContent = metaParts.join(' • ');
        info.appendChild(meta);
      }

      if (exp.platforms && exp.platforms.length > 0) {
        const tags = document.createElement('div');
        tags.className = 'platform-badges';
        tags.style.margin = '8px 0';
        exp.platforms.forEach((p) => {
          const span = document.createElement('span');
          span.className = 'platform-badge';
          span.textContent = p;
          tags.appendChild(span);
        });
        info.appendChild(tags);
      }

      const descPreview = document.createElement('div');
      descPreview.style.fontSize = '0.94rem';
      descPreview.style.color = 'var(--text-secondary)';
      descPreview.style.whiteSpace = 'pre-line';
      const rawDesc = exp.description || '';
      descPreview.textContent = rawDesc.length > 180 ? rawDesc.slice(0, 180) + '...' : rawDesc;
      info.appendChild(descPreview);

      const mediaParts = [];
      if (exp.images && exp.images.length > 0) {
        mediaParts.push(`รูปภาพ ${exp.images.length} ไฟล์`);
      }
      if (exp.videos && exp.videos.length > 0) {
        mediaParts.push(`วิดีโอ ${exp.videos.length} รายการ`);
      }
      if (mediaParts.length > 0) {
        const mediaNote = document.createElement('div');
        mediaNote.className = 'form-hint';
        mediaNote.style.marginTop = '6px';
        mediaNote.textContent = mediaParts.join(' • ');
        info.appendChild(mediaNote);
      }

      const actions = document.createElement('div');
      actions.className = 'admin-exp-actions';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'btn btn-outline btn-sm';
      upBtn.textContent = 'ขึ้น';
      upBtn.disabled = idx === 0;
      upBtn.addEventListener('click', () => moveExperience(idx, -1));
      actions.appendChild(upBtn);

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'btn btn-outline btn-sm';
      downBtn.textContent = 'ลง';
      downBtn.disabled = idx === state.experiences.length - 1;
      downBtn.addEventListener('click', () => moveExperience(idx, 1));
      actions.appendChild(downBtn);

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-outline btn-sm';
      editBtn.textContent = 'แก้ไข';
      editBtn.addEventListener('click', () => loadExperienceIntoForm(exp));
      actions.appendChild(editBtn);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger btn-sm';
      delBtn.textContent = 'ลบ';
      delBtn.addEventListener('click', () => removeExperience(exp));
      actions.appendChild(delBtn);

      row.appendChild(info);
      row.appendChild(actions);
      container.appendChild(row);
    });
  }

  async function loadDashboardData() {
    if (!sb) throw new Error('ไม่พบการตั้งค่า Supabase');
    const { data: sessionData, error: sessionErr } = await sb.auth.getSession();
    if (sessionErr || !sessionData?.session?.user) {
      throw new Error('ยังไม่ได้เข้าสู่ระบบ');
    }
    const user = sessionData.session.user;
    if (!user.app_metadata || user.app_metadata.is_admin !== true) {
      await sb.auth.signOut();
      throw new Error('บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ (Admin)');
    }
    state.adminEmail = user.email || state.adminEmail;

    const [profRes, expRes] = await Promise.all([
      sb.from('portfolio_profile').select('*').eq('id', 1).maybeSingle(),
      sb
        .from('experiences')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('id', { ascending: false })
    ]);
    if (profRes.error) throw new Error(profRes.error.message);
    if (expRes.error) throw new Error(expRes.error.message);

    state.profile = profRes.data || {};
    state.experiences = Array.isArray(expRes.data) ? expRes.data : [];
    state.experiences.forEach((exp) => {
      (exp.platforms || []).forEach((p) => {
        if (!PRESET_PLATFORMS.includes(p)) state.extraPlatforms.add(p);
      });
    });

    fillProfileForm(state.profile);
    renderPlatformPicker();
    renderAdminExperienceList();
    setLoggedInView(true);
  }

  function bindEvents() {
    const startDateEl = document.getElementById('exp-start-date');
    const endDateEl = document.getElementById('exp-end-date');
    const presentEl = document.getElementById('exp-is-present');

    startDateEl.addEventListener('change', () => {
      state.fallbackPeriodText = '';
      if (startDateEl.value) {
        endDateEl.min = startDateEl.value;
      } else {
        endDateEl.removeAttribute('min');
      }
      syncPeriodFromCalendar();
    });
    endDateEl.addEventListener('change', () => {
      state.fallbackPeriodText = '';
      syncPeriodFromCalendar();
    });
    presentEl.addEventListener('change', () => {
      state.fallbackPeriodText = '';
      syncPeriodFromCalendar();
    });

    [startDateEl, endDateEl].forEach((input) => {
      input.addEventListener('click', () => {
        if (!input.disabled && typeof input.showPicker === 'function') {
          try {
            input.showPicker();
          } catch {
            // ignore
          }
        }
      });
    });

    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const emailInput = document.getElementById('login-email');
      const pwInput = document.getElementById('login-password');
      try {
        const { data, error } = await sb.auth.signInWithPassword({
          email: emailInput.value.trim(),
          password: pwInput.value
        });
        if (error) {
          throw new Error('อีเมลหรือรหัสผ่านไม่ถูกต้อง');
        }
        if (!data?.user?.app_metadata || data.user.app_metadata.is_admin !== true) {
          await sb.auth.signOut();
          throw new Error('บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ');
        }
        pwInput.value = '';
        await loadDashboardData();
        showBanner('เข้าสู่ระบบสำเร็จ');
      } catch (err) {
        showBanner(err.message, 'error');
      }
    });

    document.getElementById('logout-btn').addEventListener('click', async () => {
      if (sb) await sb.auth.signOut().catch(() => {});
      setLoggedInView(false);
    });

    document.getElementById('prof-avatar-input').addEventListener('change', async (e) => {
      const file = (e.target.files || [])[0];
      if (!file) return;
      try {
        const publicUrl = await uploadMediaFile(file, 'image', 'avatars');
        state.avatarUrl = publicUrl;
        renderAvatarEditor();
        showBanner('อัปโหลดรูปโปรไฟล์แล้ว กด "บันทึกข้อมูลส่วนหัว" เพื่อยืนยัน');
      } catch (err) {
        showBanner(`อัปโหลดรูปโปรไฟล์ไม่สำเร็จ: ${err.message}`, 'error');
      }
      e.target.value = '';
    });

    document.getElementById('remove-avatar-btn').addEventListener('click', () => {
      state.avatarUrl = '';
      renderAvatarEditor();
    });

    document.getElementById('add-custom-platform-btn').addEventListener('click', () => {
      const input = document.getElementById('custom-platform-input');
      const val = input.value.trim();
      if (!val) return;
      state.extraPlatforms.add(val);
      state.selectedPlatforms.add(val);
      input.value = '';
      renderPlatformPicker();
    });

    document.getElementById('custom-platform-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        document.getElementById('add-custom-platform-btn').click();
      }
    });

    document.getElementById('exp-image-input').addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;

      for (const file of files) {
        try {
          const publicUrl = await uploadMediaFile(file, 'image');
          state.formImages.push(publicUrl);
          renderImagePreviews();
        } catch (err) {
          showBanner(`อัปโหลด "${file.name}" ไม่สำเร็จ: ${err.message}`, 'error');
        }
      }
      e.target.value = '';
    });

    document.getElementById('exp-video-input').addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;
      const statusEl = document.getElementById('video-upload-status');
      const originalText = statusEl.textContent;

      for (const file of files) {
        try {
          statusEl.textContent = `กำลังอัปโหลดวิดีโอ "${file.name}" ...`;
          const publicUrl = await uploadMediaFile(file, 'video');
          state.formVideos.push(publicUrl);
          renderVideoPreviews();
          showBanner(`อัปโหลดวิดีโอ "${file.name}" สำเร็จ`);
        } catch (err) {
          showBanner(`อัปโหลดวิดีโอ "${file.name}" ไม่สำเร็จ: ${err.message}`, 'error');
        }
      }
      statusEl.textContent = originalText;
      e.target.value = '';
    });

    document.getElementById('add-video-url-btn').addEventListener('click', () => {
      const input = document.getElementById('video-url-input');
      const val = input.value.trim();
      if (!val) return;
      try {
        const parsed = new URL(val);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          throw new Error('ลิงก์ต้องขึ้นต้นด้วย http:// หรือ https://');
        }
      } catch {
        showBanner('กรุณาวางลิงก์วิดีโอที่ถูกต้อง (ขึ้นต้นด้วย https:// หรือ http://)', 'error');
        return;
      }
      if (!state.formVideos.includes(val)) {
        state.formVideos.push(val);
        renderVideoPreviews();
      }
      input.value = '';
    });

    document.getElementById('video-url-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        document.getElementById('add-video-url-btn').click();
      }
    });

    document.getElementById('cancel-edit-btn').addEventListener('click', () => {
      resetExperienceForm();
    });

    document.getElementById('experience-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      syncPeriodFromCalendar();

      const editId = document.getElementById('exp-id').value;
      const workplace_name = document.getElementById('exp-workplace').value.trim();
      const role_title = document.getElementById('exp-role').value.trim();
      const period = document.getElementById('exp-period').value.trim();
      const description = document.getElementById('exp-description').value.trim();

      if (!workplace_name || !description) {
        showBanner('กรุณากรอกชื่อสถานที่ทำงานและรายละเอียดหน้าที่ให้ครบถ้วน', 'error');
        return;
      }

      const payload = {
        workplace_name,
        role_title,
        period,
        description,
        platforms: Array.from(state.selectedPlatforms),
        images: [...state.formImages],
        videos: [...state.formVideos],
        updated_at: new Date().toISOString()
      };

      try {
        if (editId) {
          const numId = Number(editId);
          const prev = state.experiences.find((item) => item.id === numId);
          const { data: updated, error } = await sb
            .from('experiences')
            .update(payload)
            .eq('id', numId)
            .select('*')
            .single();
          if (error) throw new Error(error.message);

          state.experiences = state.experiences.map((item) =>
            item.id === updated.id ? updated : item
          );
          if (prev) {
            const oldMedia = [...(prev.images || []), ...(prev.videos || [])];
            const currentSet = new Set([...(updated.images || []), ...(updated.videos || [])]);
            const removedMedia = oldMedia.filter((m) => !currentSet.has(m));
            await cleanupUnusedStorageFiles(removedMedia, state.experiences);
          }
          showBanner('บันทึกการแก้ไขข้อมูลเรียบร้อยแล้ว');
        } else {
          const minOrder = state.experiences.reduce(
            (min, item) => Math.min(min, item.sort_order ?? 0),
            0
          );
          const { data: created, error } = await sb
            .from('experiences')
            .insert({ ...payload, sort_order: minOrder - 1 })
            .select('*')
            .single();
          if (error) throw new Error(error.message);

          state.experiences.unshift(created);
          showBanner('บันทึกรายการใหม่เรียบร้อยแล้ว');
        }
        resetExperienceForm();
        renderAdminExperienceList();
      } catch (err) {
        showBanner(err.message, 'error');
      }
    });

    document.getElementById('profile-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const display_name = document.getElementById('prof-name').value.trim();
      if (!display_name) {
        showBanner('กรุณาระบุชื่อหรือหัวข้อหลัก', 'error');
        return;
      }

      const oldAvatar = state.profile ? state.profile.avatar_url : '';
      const payload = {
        id: 1,
        display_name,
        availability: document.getElementById('prof-availability').value.trim(),
        headline: document.getElementById('prof-headline').value.trim(),
        bio: document.getElementById('prof-bio').value.trim(),
        avatar_url: state.avatarUrl || '',
        contact_line: document.getElementById('prof-line').value.trim(),
        contact_phone: document.getElementById('prof-phone').value.trim(),
        contact_email: document.getElementById('prof-email').value.trim(),
        updated_at: new Date().toISOString()
      };

      try {
        const { data, error } = await sb
          .from('portfolio_profile')
          .upsert(payload)
          .select('*')
          .single();
        if (error) throw new Error(error.message);
        state.profile = data;
        if (oldAvatar && oldAvatar !== data.avatar_url) {
          await cleanupUnusedStorageFiles([oldAvatar], state.experiences);
        }
        fillProfileForm(state.profile);
        showBanner('บันทึกข้อมูลส่วนหัวเรียบร้อยแล้ว');
      } catch (err) {
        showBanner(err.message, 'error');
      }
    });

    document.getElementById('password-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const currentPassword = document.getElementById('current-password').value;
      const newPassword = document.getElementById('new-password').value.trim();
      if (newPassword.length < 6) {
        showBanner('รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 6 ตัวอักษร', 'error');
        return;
      }
      try {
        const verifyRes = await sb.auth.signInWithPassword({
          email: state.adminEmail,
          password: currentPassword
        });
        if (verifyRes.error) {
          throw new Error('รหัสผ่านปัจจุบันไม่ถูกต้อง');
        }
        const { error } = await sb.auth.updateUser({ password: newPassword });
        if (error) throw new Error(error.message);

        document.getElementById('current-password').value = '';
        document.getElementById('new-password').value = '';
        showBanner('เปลี่ยนรหัสผ่านเรียบร้อยแล้ว');
      } catch (err) {
        showBanner(err.message, 'error');
      }
    });
  }

  async function init() {
    const loginEmailEl = document.getElementById('login-email');
    if (loginEmailEl && state.adminEmail) {
      loginEmailEl.value = state.adminEmail;
    }
    bindEvents();
    syncPeriodFromCalendar();
    renderPlatformPicker();
    try {
      await loadDashboardData();
    } catch {
      setLoggedInView(false);
    }
  }

  init();
})();
