(function () {
  const DEFAULT_PROFILE = {
    display_name: 'พอร์ตโฟลิโอ แอดมินตอบแชท',
    headline: 'แอดมินตอบแชท ปิดการขาย ดูแลลูกค้าออนไลน์ครบวงจร',
    bio: '',
    availability: '',
    contact_line: '',
    contact_phone: '',
    contact_email: ''
  };

  const state = {
    profile: null,
    experiences: [],
    selectedPlatform: 'ALL'
  };

  function classifyPlatform(name) {
    const lower = String(name || '').toLowerCase();
    if (lower.includes('line')) return 'line';
    if (lower.includes('facebook') || lower.includes('fb')) return 'facebook';
    if (lower.includes('instagram') || lower === 'ig') return 'instagram';
    if (lower.includes('shopee')) return 'shopee';
    if (lower.includes('lazada')) return 'lazada';
    if (lower.includes('tiktok')) return 'tiktok';
    if (
      lower.includes('page365') ||
      lower.includes('kaojao') ||
      lower.includes('zaapi') ||
      lower.includes('oho') ||
      lower.includes('รวมแชท')
    ) {
      return 'omnichannel';
    }
    return '';
  }

  function renderProfile(profile, experiences) {
    document.title = `${profile.display_name || 'Portfolio'} | แอดมินตอบแชท`;
    document.getElementById('profile-name').textContent = profile.display_name || '';
    document.getElementById('profile-headline').textContent = profile.headline || '';
    document.getElementById('profile-bio').textContent = profile.bio || '';

    const availPill = document.getElementById('availability-pill');
    const availText = document.getElementById('profile-availability');
    if (profile.availability) {
      availText.textContent = profile.availability;
      availPill.hidden = false;
    } else {
      availPill.hidden = true;
    }

    const uniquePlatforms = new Set();
    experiences.forEach((exp) => {
      (exp.platforms || []).forEach((p) => uniquePlatforms.add(p));
    });
    document.getElementById('stat-workplaces').textContent = String(experiences.length);
    document.getElementById('stat-platforms').textContent = String(uniquePlatforms.size);

    const contactList = document.getElementById('contact-list');
    contactList.replaceChildren();

    if (profile.contact_line) {
      const lineSpan = document.createElement('span');
      lineSpan.className = 'contact-pill line';
      lineSpan.textContent = `LINE: ${profile.contact_line}`;
      contactList.appendChild(lineSpan);
    }

    if (profile.contact_phone) {
      const telLink = document.createElement('a');
      telLink.className = 'contact-pill';
      telLink.href = `tel:${profile.contact_phone.replace(/\s+/g, '')}`;
      telLink.textContent = `โทร: ${profile.contact_phone}`;
      contactList.appendChild(telLink);
    }

    if (profile.contact_email) {
      const mailLink = document.createElement('a');
      mailLink.className = 'contact-pill';
      mailLink.href = `mailto:${profile.contact_email}`;
      mailLink.textContent = profile.contact_email;
      contactList.appendChild(mailLink);
    }
  }

  function renderFilterBar(experiences) {
    const bar = document.getElementById('filter-bar');
    bar.replaceChildren();

    const counts = new Map();
    experiences.forEach((exp) => {
      (exp.platforms || []).forEach((p) => {
        counts.set(p, (counts.get(p) || 0) + 1);
      });
    });

    if (counts.size === 0) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `filter-chip${state.selectedPlatform === 'ALL' ? ' active' : ''}`;
    allBtn.textContent = `ทั้งหมด (${experiences.length})`;
    allBtn.addEventListener('click', () => {
      state.selectedPlatform = 'ALL';
      renderFilterBar(state.experiences);
      renderExperiences();
    });
    bar.appendChild(allBtn);

    for (const [platform, count] of counts.entries()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `filter-chip${state.selectedPlatform === platform ? ' active' : ''}`;
      btn.textContent = `${platform} (${count})`;
      btn.addEventListener('click', () => {
        state.selectedPlatform = platform;
        renderFilterBar(state.experiences);
        renderExperiences();
      });
      bar.appendChild(btn);
    }
  }

  function buildDescriptionNodes(descriptionText) {
    const wrapper = document.createElement('div');
    wrapper.className = 'exp-description-box';

    const lines = String(descriptionText || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    let currentList = null;
    for (const line of lines) {
      const bulletMatch = line.match(/^(?:[•\-*])\s*(.+)$/);
      if (bulletMatch) {
        if (!currentList) {
          currentList = document.createElement('ul');
          currentList.className = 'exp-bullets';
          wrapper.appendChild(currentList);
        }
        const li = document.createElement('li');
        li.textContent = bulletMatch[1];
        currentList.appendChild(li);
      } else {
        currentList = null;
        const p = document.createElement('p');
        p.textContent = line;
        wrapper.appendChild(p);
      }
    }
    return wrapper;
  }

  function openLightbox(imgUrl, captionText) {
    const modal = document.getElementById('lightbox');
    const img = document.getElementById('lightbox-img');
    const caption = document.getElementById('lightbox-caption');
    img.src = imgUrl;
    caption.textContent = captionText || '';
    modal.hidden = false;
  }

  function closeLightbox() {
    const modal = document.getElementById('lightbox');
    const img = document.getElementById('lightbox-img');
    modal.hidden = true;
    img.src = '';
  }

  function extractYouTubeId(rawUrl) {
    try {
      const u = new URL(rawUrl, window.location.origin);
      const host = u.hostname.replace(/^www\./, '').toLowerCase();
      let candidate = '';
      if (host === 'youtu.be') {
        candidate = u.pathname.split('/').filter(Boolean)[0] || '';
      } else if (host === 'youtube.com' || host === 'm.youtube.com') {
        if (u.pathname === '/watch') {
          candidate = u.searchParams.get('v') || '';
        } else {
          const parts = u.pathname.split('/').filter(Boolean);
          if ((parts[0] === 'shorts' || parts[0] === 'embed') && parts[1]) {
            candidate = parts[1];
          }
        }
      }
      return /^[a-zA-Z0-9_-]{11}$/.test(candidate) ? candidate : null;
    } catch {
      return null;
    }
  }

  function extractGoogleDriveId(rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (!u.hostname.toLowerCase().includes('drive.google.com')) return null;
      const match = u.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
      return match ? match[1] : null;
    } catch {
      return null;
    }
  }

  function isDirectVideoFile(rawUrl) {
    if (typeof rawUrl !== 'string') return false;
    if (rawUrl.startsWith('/uploads/')) return true;
    try {
      const u = new URL(rawUrl, window.location.origin);
      return /\.(mp4|webm|mov)$/i.test(u.pathname);
    } catch {
      return false;
    }
  }

  function buildVideoElement(videoUrl, workplaceName, idx) {
    if (isDirectVideoFile(videoUrl)) {
      const box = document.createElement('div');
      box.className = 'video-card';
      const video = document.createElement('video');
      video.controls = true;
      video.preload = 'metadata';
      video.playsInline = true;
      video.src = videoUrl;
      video.setAttribute('aria-label', `คลิปผลงาน ${workplaceName} คลิปที่ ${idx + 1}`);
      box.appendChild(video);
      return box;
    }

    const ytId = extractYouTubeId(videoUrl);
    if (ytId) {
      const box = document.createElement('div');
      box.className = 'video-card video-embed';
      const iframe = document.createElement('iframe');
      iframe.src = `https://www.youtube-nocookie.com/embed/${ytId}`;
      iframe.title = `คลิปผลงาน ${workplaceName} คลิปที่ ${idx + 1}`;
      iframe.loading = 'lazy';
      iframe.allow =
        'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
      iframe.allowFullscreen = true;
      box.appendChild(iframe);
      return box;
    }

    const driveId = extractGoogleDriveId(videoUrl);
    if (driveId) {
      const box = document.createElement('div');
      box.className = 'video-card video-embed';
      const iframe = document.createElement('iframe');
      iframe.src = `https://drive.google.com/file/d/${driveId}/preview`;
      iframe.title = `คลิปผลงาน ${workplaceName} คลิปที่ ${idx + 1}`;
      iframe.loading = 'lazy';
      iframe.allow = 'autoplay';
      iframe.allowFullscreen = true;
      box.appendChild(iframe);
      return box;
    }

    const link = document.createElement('a');
    link.className = 'video-link-card';
    link.href = videoUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = `🎬 เปิดดูคลิปผลงานที่ ${idx + 1} (${videoUrl})`;
    return link;
  }

  function renderExperiences() {
    const listEl = document.getElementById('experience-list');
    listEl.replaceChildren();

    const filtered =
      state.selectedPlatform === 'ALL'
        ? state.experiences
        : state.experiences.filter((exp) =>
            (exp.platforms || []).includes(state.selectedPlatform)
          );

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent =
        state.experiences.length === 0
          ? 'ยังไม่มีรายการประสบการณ์ทำงานในขณะนี้'
          : `ไม่พบที่ทำงานที่ใช้แพลตฟอร์ม "${state.selectedPlatform}"`;
      listEl.appendChild(empty);
      return;
    }

    for (const exp of filtered) {
      const card = document.createElement('article');
      card.className = 'experience-card';

      const header = document.createElement('div');
      header.className = 'exp-header';

      const titleCol = document.createElement('div');
      const h3 = document.createElement('h3');
      h3.className = 'exp-workplace';
      h3.textContent = exp.workplace_name;
      titleCol.appendChild(h3);

      if (exp.role_title) {
        const role = document.createElement('p');
        role.className = 'exp-role';
        role.textContent = exp.role_title;
        titleCol.appendChild(role);
      }
      header.appendChild(titleCol);

      if (exp.period) {
        const periodBadge = document.createElement('span');
        periodBadge.className = 'exp-period';
        periodBadge.textContent = exp.period;
        header.appendChild(periodBadge);
      }

      card.appendChild(header);

      if (Array.isArray(exp.platforms) && exp.platforms.length > 0) {
        const badgeRow = document.createElement('div');
        badgeRow.className = 'platform-badges';
        for (const platform of exp.platforms) {
          const badge = document.createElement('span');
          const cls = classifyPlatform(platform);
          badge.className = `platform-badge${cls ? ' ' + cls : ''}`;
          badge.textContent = platform;
          badgeRow.appendChild(badge);
        }
        card.appendChild(badgeRow);
      }

      card.appendChild(buildDescriptionNodes(exp.description));

      if (Array.isArray(exp.images) && exp.images.length > 0) {
        const gallery = document.createElement('div');
        gallery.className = 'exp-gallery';
        exp.images.forEach((imgUrl, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'gallery-thumb-btn';
          btn.setAttribute('aria-label', `ดูรูปประกอบของ ${exp.workplace_name} รูปที่ ${idx + 1}`);
          const img = document.createElement('img');
          img.src = imgUrl;
          img.alt = `${exp.workplace_name} - รูปที่ ${idx + 1}`;
          img.loading = 'lazy';
          btn.appendChild(img);
          btn.addEventListener('click', () => {
            openLightbox(imgUrl, `${exp.workplace_name} (${idx + 1}/${exp.images.length})`);
          });
          gallery.appendChild(btn);
        });
        card.appendChild(gallery);
      }

      if (Array.isArray(exp.videos) && exp.videos.length > 0) {
        const videoGrid = document.createElement('div');
        videoGrid.className = 'exp-videos';
        exp.videos.forEach((videoUrl, idx) => {
          videoGrid.appendChild(buildVideoElement(videoUrl, exp.workplace_name, idx));
        });
        card.appendChild(videoGrid);
      }

      listEl.appendChild(card);
    }
  }

  async function loadPortfolioData() {
    const cfg = window.PORTFOLIO_SUPABASE_CONFIG;
    if (cfg && cfg.url && cfg.publishableKey && window.supabase) {
      const sb = window.supabase.createClient(cfg.url, cfg.publishableKey);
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
      return {
        profile: profRes.data || DEFAULT_PROFILE,
        experiences: expRes.data || []
      };
    }

    const res = await fetch('/api/portfolio');
    if (!res.ok) throw new Error('ไม่สามารถโหลดข้อมูลพอร์ตโฟลิโอได้');
    return res.json();
  }

  async function init() {
    document.getElementById('print-btn').addEventListener('click', () => window.print());
    document.getElementById('lightbox-close').addEventListener('click', closeLightbox);
    document.getElementById('lightbox').addEventListener('click', (e) => {
      if (e.target.id === 'lightbox') closeLightbox();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeLightbox();
    });

    try {
      const data = await loadPortfolioData();
      state.profile = data.profile || DEFAULT_PROFILE;
      state.experiences = Array.isArray(data.experiences) ? data.experiences : [];
      renderProfile(state.profile, state.experiences);
      renderFilterBar(state.experiences);
      renderExperiences();
    } catch (err) {
      const listEl = document.getElementById('experience-list');
      listEl.replaceChildren();
      const errDiv = document.createElement('div');
      errDiv.className = 'alert alert-error';
      errDiv.textContent = err.message || 'เกิดข้อผิดพลาดในการโหลดข้อมูล';
      listEl.appendChild(errDiv);
    }
  }

  init();
})();
