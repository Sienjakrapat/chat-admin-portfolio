(function () {
  const DEFAULT_PROFILE = {
    display_name: 'พอร์ตโฟลิโอ แอดมินตอบแชท',
    headline: 'แอดมินตอบแชท ปิดการขาย ดูแลลูกค้าออนไลน์ครบวงจร',
    bio: '',
    availability: '',
    avatar_url: '',
    contact_line: '',
    contact_phone: '',
    contact_email: ''
  };

  const state = {
    profile: null,
    experiences: []
  };

  function createCalendarSvg() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const rect = document.createElementNS(ns, 'rect');
    rect.setAttribute('x', '3');
    rect.setAttribute('y', '4');
    rect.setAttribute('width', '18');
    rect.setAttribute('height', '18');
    rect.setAttribute('rx', '2');
    svg.appendChild(rect);

    const lines = [
      ['16', '2', '16', '6'],
      ['8', '2', '8', '6'],
      ['3', '10', '21', '10']
    ];
    for (const [x1, y1, x2, y2] of lines) {
      const l = document.createElementNS(ns, 'line');
      l.setAttribute('x1', x1);
      l.setAttribute('y1', y1);
      l.setAttribute('x2', x2);
      l.setAttribute('y2', y2);
      svg.appendChild(l);
    }
    return svg;
  }

  function renderProfile(profile, experiences) {
    document.title = `${profile.display_name || 'Portfolio'} | ประวัติและผลงานการทำงาน`;

    const heroCard = document.getElementById('hero-card');
    const avatarWrap = document.getElementById('profile-avatar-wrap');
    const avatarImg = document.getElementById('profile-avatar');
    if (profile.avatar_url) {
      avatarImg.src = profile.avatar_url;
      avatarImg.alt = profile.display_name || 'รูปโปรไฟล์';
      avatarWrap.hidden = false;
      heroCard.classList.add('has-avatar');
    } else {
      avatarImg.src = '';
      avatarWrap.hidden = true;
      heroCard.classList.remove('has-avatar');
    }

    document.getElementById('profile-name').textContent = profile.display_name || '';

    const headlineEl = document.getElementById('profile-headline');
    headlineEl.textContent = profile.headline || '';
    headlineEl.hidden = !profile.headline;

    const bioBox = document.getElementById('hero-bio-box');
    const bioEl = document.getElementById('profile-bio');
    if (profile.bio) {
      bioEl.textContent = profile.bio;
      bioBox.hidden = false;
    } else {
      bioEl.textContent = '';
      bioBox.hidden = true;
    }

    const availPill = document.getElementById('availability-pill');
    const availText = document.getElementById('profile-availability');
    if (profile.availability) {
      availText.textContent = profile.availability;
      availPill.hidden = false;
    } else {
      availPill.hidden = true;
    }

    // Platform summary chips
    const uniquePlatforms = [];
    const seen = new Set();
    experiences.forEach((exp) => {
      (exp.platforms || []).forEach((p) => {
        if (!seen.has(p)) {
          seen.add(p);
          uniquePlatforms.push(p);
        }
      });
    });

    const summaryEl = document.getElementById('hero-platforms-summary');
    summaryEl.replaceChildren();
    if (uniquePlatforms.length > 0) {
      const lbl = document.createElement('span');
      lbl.className = 'summary-label';
      lbl.textContent = 'แพลตฟอร์มที่ดูแล:';
      summaryEl.appendChild(lbl);

      uniquePlatforms.forEach((p) => {
        const chip = document.createElement('span');
        chip.className = 'summary-chip';
        chip.textContent = p;
        summaryEl.appendChild(chip);
      });
    }

    // Contact pills
    const contactList = document.getElementById('contact-list');
    contactList.replaceChildren();

    if (profile.contact_line) {
      const lineSpan = document.createElement('span');
      lineSpan.className = 'contact-pill';
      lineSpan.textContent = `LINE: ${profile.contact_line}`;
      contactList.appendChild(lineSpan);
    }

    if (profile.contact_phone) {
      const telLink = document.createElement('a');
      telLink.className = 'contact-pill';
      telLink.href = `tel:${profile.contact_phone.replace(/\s+/g, '')}`;
      telLink.textContent = `โทรศัพท์: ${profile.contact_phone}`;
      contactList.appendChild(telLink);
    }

    if (profile.contact_email) {
      const mailLink = document.createElement('a');
      mailLink.className = 'contact-pill';
      mailLink.href = `mailto:${profile.contact_email}`;
      mailLink.textContent = `อีเมล: ${profile.contact_email}`;
      contactList.appendChild(mailLink);
    }

    const heroFooter = document.getElementById('hero-footer');
    heroFooter.hidden = uniquePlatforms.length === 0 && contactList.childElementCount === 0;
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
      video.setAttribute('aria-label', `วิดีโอประกอบผลงาน ${workplaceName} รายการที่ ${idx + 1}`);
      box.appendChild(video);
      return box;
    }

    const ytId = extractYouTubeId(videoUrl);
    if (ytId) {
      const box = document.createElement('div');
      box.className = 'video-card video-embed';
      const iframe = document.createElement('iframe');
      iframe.src = `https://www.youtube-nocookie.com/embed/${ytId}`;
      iframe.title = `วิดีโอประกอบผลงาน ${workplaceName} รายการที่ ${idx + 1}`;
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
      iframe.title = `วิดีโอประกอบผลงาน ${workplaceName} รายการที่ ${idx + 1}`;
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
    link.textContent = `เปิดดูวิดีโอประกอบผลงานรายการที่ ${idx + 1} (${videoUrl})`;
    return link;
  }

  function renderExperiences() {
    const listEl = document.getElementById('experience-list');
    listEl.replaceChildren();

    if (state.experiences.length === 0) {
      listEl.classList.add('is-empty');
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'ยังไม่มีรายการประสบการณ์ทำงานในขณะนี้';
      listEl.appendChild(empty);
      return;
    }

    listEl.classList.remove('is-empty');

    for (const exp of state.experiences) {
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
        periodBadge.appendChild(createCalendarSvg());
        const textNode = document.createElement('span');
        textNode.textContent = exp.period;
        periodBadge.appendChild(textNode);
        header.appendChild(periodBadge);
      }

      card.appendChild(header);

      if (Array.isArray(exp.platforms) && exp.platforms.length > 0) {
        const badgeRow = document.createElement('div');
        badgeRow.className = 'platform-badges';
        for (const platform of exp.platforms) {
          const badge = document.createElement('span');
          badge.className = 'platform-badge';
          badge.textContent = platform;
          badgeRow.appendChild(badge);
        }
        card.appendChild(badgeRow);
      }

      card.appendChild(buildDescriptionNodes(exp.description));

      if (Array.isArray(exp.images) && exp.images.length > 0) {
        const gallery = document.createElement('div');
        gallery.className =
          exp.images.length === 1 ? 'exp-gallery single-image' : 'exp-gallery';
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
