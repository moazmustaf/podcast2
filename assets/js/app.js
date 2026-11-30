/**
 * بودكاستك (Podcastak) — Interactive Educational Platform Script
 * Features:
 * - Bilingual AR (RTL) / EN (LTR) engine with localStorage persistence
 * - Dark / Light theme toggle with localStorage persistence
 * - In-site YouTube Embedded Video Player Modal with Favorite Star, Global Count, 3 Learning Notes & 3-Question Quiz
 * - Live search & multi-category lesson filtering + cross-search discovery of optional Skills page
 * - Global Community Favorites Ranking engine (fav.html) synchronized with Supabase via PodcastakDB
 * - FormSubmit AJAX contact form with validation & spam protection
 * - Accessible mobile drawer, copy-link toasts, and smooth back-to-top
 */

document.addEventListener('DOMContentLoaded', () => {
  const I18N = window.PODCASTAK_I18N || { ar: {}, en: {} };
  let currentLang = localStorage.getItem('podcastak_lang') || 'ar';
  let currentTheme = localStorage.getItem('podcastak_theme') || 'dark';

  const t = (key) => {
    return (I18N[currentLang] && I18N[currentLang][key]) || (I18N.ar && I18N.ar[key]) || key;
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ------------------------------------------------------------------------
     1. Toast Notification Helper
     ------------------------------------------------------------------------ */
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.setAttribute('role', 'alert');
  toast.setAttribute('aria-live', 'polite');
  document.body.appendChild(toast);

  let toastTimeout;
  window.showToast = (message, icon) => {
    toast.textContent = icon ? `${icon} ${message}` : message;
    toast.classList.add('show');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      toast.classList.remove('show');
    }, 3100);
  };

  /* ------------------------------------------------------------------------
     2. Theme Manager (Dark / Light Mode)
     ------------------------------------------------------------------------ */
  const applyTheme = (theme, announce = false) => {
    currentTheme = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', currentTheme);
    localStorage.setItem('podcastak_theme', currentTheme);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', currentTheme === 'light' ? '#f8fafc' : '#0B0F19');
    }

    if (announce) {
      window.showToast(currentTheme === 'light' ? t('toast_theme_light') : t('toast_theme_dark'));
    }
  };

  applyTheme(currentTheme, false);

  document.querySelectorAll('.theme-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyTheme(currentTheme === 'dark' ? 'light' : 'dark', true);
    });
  });

  /* ------------------------------------------------------------------------
     3. Bilingual Language Engine (Arabic RTL <-> English LTR)
     ------------------------------------------------------------------------ */
  document.querySelectorAll('[data-en]').forEach((el) => {
    if (!el.hasAttribute('data-ar')) {
      el.setAttribute('data-ar', el.textContent.trim());
    }
  });

  let filterCardsRef = null;
  let renderFavoritesPageRef = null;

  const applyLanguage = (lang, announce = false) => {
    currentLang = lang === 'en' ? 'en' : 'ar';
    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === 'en' ? 'ltr' : 'rtl';
    localStorage.setItem('podcastak_lang', currentLang);

    // 1) Translate standard [data-i18n] text elements
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      const val = t(key);
      if (val && val !== key) {
        if (el.tagName === 'TITLE') {
          document.title = val;
        } else {
          el.textContent = val;
        }
      }
    });

    // 2) Translate [data-i18n-html] elements
    document.querySelectorAll('[data-i18n-html]').forEach((el) => {
      const key = el.getAttribute('data-i18n-html');
      const val = t(key);
      if (val && val !== key) {
        el.innerHTML = val;
      }
    });

    // 3) Translate placeholders
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      const key = el.getAttribute('data-i18n-placeholder');
      const val = t(key);
      if (val && val !== key) {
        el.setAttribute('placeholder', val);
      }
    });

    // 4) Translate per-element [data-en] / [data-ar]
    document.querySelectorAll('[data-en]').forEach((el) => {
      const txt = currentLang === 'en' ? el.getAttribute('data-en') : el.getAttribute('data-ar');
      if (txt) {
        el.textContent = txt;
      }
    });

    // 5) Update language toggle buttons
    document.querySelectorAll('.lang-toggle').forEach((btn) => {
      const flag = btn.querySelector('.lang-flag');
      const label = btn.querySelector('.lang-label-text');
      if (flag) flag.textContent = t('lang_switch_flag');
      if (label) {
        label.textContent = btn.closest('.mobile-drawer') ? t('lang_switch_full') : t('lang_switch_short');
      }
    });

    // 6) Update dynamic widgets
    const backBtn = document.querySelector('.back-to-top');
    if (backBtn) backBtn.setAttribute('aria-label', t('back_to_top_aria'));

    if (typeof window.refreshNewBadges === 'function') window.refreshNewBadges();
    if (window.PodcastakDB && typeof window.PodcastakDB.refreshDom === 'function') {
      window.PodcastakDB.refreshDom();
    }

    updateModalLanguage();
    updateEmptyStateLanguage();
    if (typeof renderFavoritesPageRef === 'function') renderFavoritesPageRef();
    if (typeof filterCardsRef === 'function') filterCardsRef();

    if (announce) {
      window.showToast(t('toast_lang_changed'));
    }
  };

  document.querySelectorAll('.lang-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyLanguage(currentLang === 'ar' ? 'en' : 'ar', true);
    });
  });

  /* ------------------------------------------------------------------------
     4. Mobile Drawer Navigation
     ------------------------------------------------------------------------ */
  const mobileToggle = document.querySelector('.mobile-nav-toggle');
  const mobileDrawer = document.querySelector('.mobile-drawer');
  const mobileClose = document.querySelector('.mobile-drawer-close');

  if (mobileToggle && mobileDrawer) {
    const openDrawer = () => {
      mobileDrawer.classList.add('is-open');
      mobileToggle.setAttribute('aria-expanded', 'true');
      document.body.style.overflow = 'hidden';
      if (mobileClose) mobileClose.focus();
    };

    const closeDrawer = () => {
      mobileDrawer.classList.remove('is-open');
      mobileToggle.setAttribute('aria-expanded', 'false');
      document.body.style.overflow = '';
      mobileToggle.focus();
    };

    mobileToggle.addEventListener('click', openDrawer);
    if (mobileClose) mobileClose.addEventListener('click', closeDrawer);

    mobileDrawer.addEventListener('click', (e) => {
      if (e.target === mobileDrawer) closeDrawer();
    });

    mobileDrawer.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => {
        if (mobileDrawer.classList.contains('is-open')) closeDrawer();
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && mobileDrawer.classList.contains('is-open')) {
        closeDrawer();
      }
    });
  }

  /* ------------------------------------------------------------------------
     5. In-Site Embedded YouTube Video Player Modal (+ Favs, Learning Notes & Quiz)
     ------------------------------------------------------------------------ */
  const extractYouTubeId = (url) => {
    if (!url) return null;
    const match = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([a-zA-Z0-9_-]{11})/);
    return match ? match[1] : null;
  };

  const modal = document.createElement('div');
  modal.className = 'video-modal';
  modal.id = 'video-player-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'video-modal-title');
  modal.innerHTML = `
    <div class="video-modal-dialog">
      <div class="video-modal-header">
        <div class="video-modal-meta">
          <span class="video-modal-category" id="video-modal-category"></span>
          <h3 class="video-modal-title" id="video-modal-title"></h3>
        </div>
        <button type="button" class="video-modal-close" id="video-modal-close" aria-label="إغلاق">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>
      <div class="video-player-container">
        <iframe
          id="video-modal-iframe"
          src=""
          title="YouTube Lesson Player"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerpolicy="strict-origin-when-cross-origin"
          allowfullscreen
        ></iframe>
      </div>
      <div class="video-modal-body">
        <p class="video-modal-desc" id="video-modal-desc"></p>
        <div class="video-modal-actions">
          <span class="video-fallback-note" id="video-fallback-note"></span>
          <div class="video-modal-btns">
            <button type="button" class="modal-fav-btn" id="video-modal-fav" data-video-id="" aria-pressed="false">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
              <span id="video-modal-fav-text"></span>
              <span class="modal-fav-count-pill" id="video-modal-fav-count" data-fav-count-for="">0</span>
            </button>
            <button type="button" class="btn btn-secondary" id="video-modal-copy" style="padding: 0.5rem 0.95rem; font-size: 0.85rem;">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
              <span id="video-modal-copy-text"></span>
            </button>
            <a href="#" target="_blank" rel="noopener noreferrer" data-external="true" class="btn btn-outline" id="video-modal-fallback" style="padding: 0.5rem 0.95rem; font-size: 0.85rem;">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
              <span id="video-modal-fallback-text"></span>
            </a>
          </div>
        </div>
        <div id="modal-study-container"></div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const modalDialog = modal.querySelector('.video-modal-dialog');
  const modalIframe = document.getElementById('video-modal-iframe');
  const modalTitle = document.getElementById('video-modal-title');
  const modalCategory = document.getElementById('video-modal-category');
  const modalDesc = document.getElementById('video-modal-desc');
  const modalFallback = document.getElementById('video-modal-fallback');
  const modalCopy = document.getElementById('video-modal-copy');
  const modalFavBtn = document.getElementById('video-modal-fav');
  const modalFavText = document.getElementById('video-modal-fav-text');
  const modalFavCount = document.getElementById('video-modal-fav-count');
  const modalCloseBtn = document.getElementById('video-modal-close');
  const modalStudyContainer = document.getElementById('modal-study-container');

  let activeVideoMeta = null;
  let lastFocusedElement = null;
  let quizState = {
    videoId: null,
    expanded: false,
    selections: [-1, -1, -1],
    graded: false,
    score: 0
  };

  function updateModalFavLabel() {
    if (!modalFavBtn || !modalFavText) return;
    const vid = modalFavBtn.getAttribute('data-video-id');
    const isFav = vid && window.isFavorite ? window.isFavorite(vid) : false;
    modalFavText.textContent = isFav ? t('modal_fav_remove') : t('modal_fav_add');
    modalFavBtn.classList.toggle('is-fav', isFav);
    modalFavBtn.setAttribute('aria-pressed', isFav ? 'true' : 'false');
  }

  function renderModalStudySection() {
    if (!modalStudyContainer) return;
    if (!activeVideoMeta || !activeVideoMeta.videoId) {
      modalStudyContainer.innerHTML = '';
      return;
    }

    const dbRecord = (window.PODCASTAK_VIDEOS_BY_ID && window.PODCASTAK_VIDEOS_BY_ID[activeVideoMeta.videoId]) || null;
    if (!dbRecord) {
      modalStudyContainer.innerHTML = '';
      return;
    }

    if (dbRecord.analysisStatus !== 'analyzed') {
      modalStudyContainer.innerHTML = `
        <div class="modal-manual-review" role="note">
          <span aria-hidden="true" style="font-size: 1.15rem; flex-shrink: 0;">📝</span>
          <div>
            <strong style="display: block; color: var(--text-primary); margin-bottom: 0.2rem;">${escapeHtml(t('learn_manual_title'))}</strong>
            <span>${escapeHtml(t('learn_manual_desc'))}</span>
          </div>
        </div>
      `;
      return;
    }

    const notes = currentLang === 'en' ? (dbRecord.learningNotesEn || []) : (dbRecord.learningNotesAr || []);
    const quizList = currentLang === 'en' ? (dbRecord.quizEn || []) : (dbRecord.quizAr || []);

    const notesHtml = notes.slice(0, 3).map((note, idx) => `
      <li class="modal-learning-item">
        <span class="modal-learning-num">${idx + 1}</span>
        <span>${escapeHtml(note)}</span>
      </li>
    `).join('');

    let quizPanelHtml = '';
    if (quizList.length > 0 && quizState.expanded) {
      const optionLetters = currentLang === 'en' ? ['A', 'B', 'C', 'D'] : ['أ', 'ب', 'ج', 'د'];
      const questionsHtml = quizList.slice(0, 3).map((q, qIdx) => {
        const chosen = quizState.selections[qIdx];
        const optionsHtml = (q.options || []).slice(0, 4).map((optText, oIdx) => {
          let cls = 'quiz-option';
          let statusSymbol = '';
          if (quizState.graded) {
            if (oIdx === q.correctIndex) {
              cls += ' is-correct';
              statusSymbol = '<span class="quiz-option-status" aria-hidden="true">✓</span>';
            } else if (oIdx === chosen) {
              cls += ' is-wrong';
              statusSymbol = '<span class="quiz-option-status" aria-hidden="true">✗</span>';
            }
          } else if (oIdx === chosen) {
            cls += ' is-selected';
          }

          return `
            <button
              type="button"
              class="${cls}"
              data-quiz-q="${qIdx}"
              data-quiz-opt="${oIdx}"
              ${quizState.graded ? 'disabled' : ''}
              aria-pressed="${oIdx === chosen ? 'true' : 'false'}"
            >
              <span><strong>${optionLetters[oIdx] || (oIdx + 1)}.</strong> ${escapeHtml(optText)}</span>
              ${statusSymbol}
            </button>
          `;
        }).join('');

        let explanationHtml = '';
        if (quizState.graded && q.explanation) {
          const isQCorrect = chosen === q.correctIndex;
          explanationHtml = `
            <div class="quiz-explanation ${isQCorrect ? '' : 'is-wrong-note'}">
              <strong>${isQCorrect ? '✓' : '✗'}</strong> ${escapeHtml(q.explanation)}
            </div>
          `;
        }

        return `
          <div class="quiz-question-item">
            <div class="quiz-question-text">${qIdx + 1}. ${escapeHtml(q.question)}</div>
            <div class="quiz-options-grid">${optionsHtml}</div>
            ${explanationHtml}
          </div>
        `;
      }).join('');

      let resultBannerHtml = '';
      if (quizState.graded) {
        const encouragement = quizState.score === 3
          ? t('quiz_encouragement_3')
          : quizState.score === 2
            ? t('quiz_encouragement_2')
            : t('quiz_encouragement_low');
        resultBannerHtml = `
          <div class="quiz-result-banner" role="status" aria-live="polite">
            <div>${escapeHtml(t('quiz_score_tpl').replace('{score}', String(quizState.score)))}</div>
            <div style="font-weight: 500; font-size: 0.86rem; color: var(--text-secondary);">${escapeHtml(encouragement)}</div>
          </div>
        `;
      }

      quizPanelHtml = `
        <div class="quiz-card" id="modal-quiz-panel">
          ${questionsHtml}
          ${resultBannerHtml}
          <div class="quiz-footer-actions">
            ${!quizState.graded
              ? `<button type="button" class="btn btn-primary" id="quiz-submit-btn" style="padding: 0.55rem 1.2rem; font-size: 0.88rem;">${escapeHtml(t('quiz_submit_btn'))}</button>`
              : `<button type="button" class="btn btn-outline" id="quiz-retry-btn" style="padding: 0.55rem 1.2rem; font-size: 0.88rem;">${escapeHtml(t('quiz_retry_btn'))}</button>`
            }
          </div>
        </div>
      `;
    }

    const quizTriggerHtml = quizList.length > 0 ? `
      <div class="modal-quiz-section">
        <div class="modal-quiz-toolbar">
          <button
            type="button"
            class="modal-quiz-toggle ${quizState.expanded ? 'is-expanded' : ''}"
            id="modal-quiz-toggle-btn"
            aria-expanded="${quizState.expanded ? 'true' : 'false'}"
          >
            <span aria-hidden="true">🧠</span>
            <span>${escapeHtml(quizState.expanded ? t('quiz_close_btn') : t('quiz_start_btn'))}</span>
          </button>
          <span class="modal-quiz-pill">${escapeHtml(t('quiz_badge'))}</span>
        </div>
        ${quizPanelHtml}
      </div>
    ` : '';

    modalStudyContainer.innerHTML = `
      <div class="modal-learning-box">
        <div class="modal-learning-header">
          <h4 class="modal-learning-title">
            <span aria-hidden="true">💡</span>
            <span>${escapeHtml(t('learn_heading'))}</span>
          </h4>
        </div>
        <ol class="modal-learning-list">${notesHtml}</ol>
      </div>
      ${quizTriggerHtml}
    `;
  }

  // Event delegation for Modal Quiz & Learning section
  if (modalStudyContainer) {
    modalStudyContainer.addEventListener('click', (e) => {
      const toggleBtn = e.target.closest('#modal-quiz-toggle-btn');
      if (toggleBtn) {
        quizState.expanded = !quizState.expanded;
        renderModalStudySection();
        return;
      }

      const optBtn = e.target.closest('.quiz-option');
      if (optBtn && !quizState.graded) {
        const qIdx = Number(optBtn.getAttribute('data-quiz-q'));
        const oIdx = Number(optBtn.getAttribute('data-quiz-opt'));
        if (!Number.isNaN(qIdx) && !Number.isNaN(oIdx)) {
          quizState.selections[qIdx] = oIdx;
          renderModalStudySection();
        }
        return;
      }

      const submitBtn = e.target.closest('#quiz-submit-btn');
      if (submitBtn) {
        const dbRecord = activeVideoMeta && window.PODCASTAK_VIDEOS_BY_ID
          ? window.PODCASTAK_VIDEOS_BY_ID[activeVideoMeta.videoId]
          : null;
        const quizList = dbRecord
          ? (currentLang === 'en' ? (dbRecord.quizEn || []) : (dbRecord.quizAr || []))
          : [];
        if (quizState.selections.slice(0, quizList.length).some((s) => s < 0)) {
          window.showToast(t('quiz_answer_all'), '⚠️');
          return;
        }
        let score = 0;
        quizList.slice(0, 3).forEach((q, idx) => {
          if (quizState.selections[idx] === q.correctIndex) score++;
        });
        quizState.score = score;
        quizState.graded = true;
        renderModalStudySection();
        return;
      }

      const retryBtn = e.target.closest('#quiz-retry-btn');
      if (retryBtn) {
        quizState.selections = [-1, -1, -1];
        quizState.graded = false;
        quizState.score = 0;
        quizState.expanded = true;
        renderModalStudySection();
      }
    });
  }

  function updateModalLanguage() {
    const note = document.getElementById('video-fallback-note');
    const fbTxt = document.getElementById('video-modal-fallback-text');
    const cpTxt = document.getElementById('video-modal-copy-text');
    if (note) note.textContent = t('modal_fallback_note');
    if (fbTxt) fbTxt.textContent = t('modal_open_yt');
    if (cpTxt) cpTxt.textContent = t('modal_copy_link');
    if (modalCloseBtn) modalCloseBtn.setAttribute('aria-label', t('modal_close_aria'));

    updateModalFavLabel();

    if (activeVideoMeta && modal.classList.contains('is-open')) {
      modalTitle.textContent = currentLang === 'en' ? (activeVideoMeta.titleEn || activeVideoMeta.titleAr) : activeVideoMeta.titleAr;
      modalDesc.textContent = currentLang === 'en' ? (activeVideoMeta.descEn || activeVideoMeta.descAr) : activeVideoMeta.descAr;
      modalCategory.textContent = currentLang === 'en' ? (activeVideoMeta.catEn || activeVideoMeta.catAr) : activeVideoMeta.catAr;
      modalCategory.style.display = modalCategory.textContent ? '' : 'none';
      modalDesc.style.display = modalDesc.textContent ? '' : 'none';
      renderModalStudySection();
    }
  }

  const openVideoPlayer = (meta) => {
    if (!meta || !meta.videoId) return;
    lastFocusedElement = document.activeElement;

    const dbRecord = (window.PODCASTAK_VIDEOS_BY_ID && window.PODCASTAK_VIDEOS_BY_ID[meta.videoId]) || null;
    const enrichedMeta = {
      videoId: meta.videoId,
      url: meta.url || `https://www.youtube.com/watch?v=${meta.videoId}`,
      titleAr: (dbRecord && dbRecord.titleAr) || meta.titleAr || 'درس تعليمي',
      titleEn: (dbRecord && dbRecord.titleEn) || meta.titleEn || meta.titleAr || 'Educational Lesson',
      descAr: (dbRecord && dbRecord.descAr) || meta.descAr || '',
      descEn: (dbRecord && dbRecord.descEn) || meta.descEn || '',
      catAr: (dbRecord && dbRecord.categoryLabelAr) || meta.catAr || '',
      catEn: (dbRecord && dbRecord.categoryLabelEn) || meta.catEn || ''
    };

    activeVideoMeta = enrichedMeta;
    quizState = {
      videoId: enrichedMeta.videoId,
      expanded: false,
      selections: [-1, -1, -1],
      graded: false,
      score: 0
    };

    const title = currentLang === 'en' ? enrichedMeta.titleEn : enrichedMeta.titleAr;
    const desc = currentLang === 'en' ? enrichedMeta.descEn : enrichedMeta.descAr;
    const cat = currentLang === 'en' ? enrichedMeta.catEn : enrichedMeta.catAr;

    modalTitle.textContent = title || t('brand_name');
    modalDesc.textContent = desc || '';
    modalDesc.style.display = desc ? '' : 'none';
    modalCategory.textContent = cat || '';
    modalCategory.style.display = cat ? '' : 'none';

    modalFallback.setAttribute('href', enrichedMeta.url);
    modalCopy.setAttribute('data-url', enrichedMeta.url);

    if (modalFavBtn) {
      modalFavBtn.setAttribute('data-video-id', enrichedMeta.videoId);
      modalFavBtn.setAttribute('data-fav-id', enrichedMeta.videoId);
    }
    if (modalFavCount) {
      modalFavCount.setAttribute('data-fav-count-for', enrichedMeta.videoId);
    }

    updateModalFavLabel();
    renderModalStudySection();

    if (window.PodcastakDB && typeof window.PodcastakDB.refreshDom === 'function') {
      window.PodcastakDB.refreshDom();
    }

    modalIframe.src = `https://www.youtube.com/embed/${enrichedMeta.videoId}?autoplay=1&rel=0`;
    if (modalDialog) modalDialog.scrollTop = 0;
    modal.classList.add('is-open');
    document.body.style.overflow = 'hidden';
    modalCloseBtn.focus();
  };

  const closeVideoPlayer = () => {
    modal.classList.remove('is-open');
    modalIframe.src = '';
    document.body.style.overflow = '';
    activeVideoMeta = null;
    if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
      lastFocusedElement.focus();
    }
  };

  modalCloseBtn.addEventListener('click', closeVideoPlayer);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeVideoPlayer();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal.classList.contains('is-open')) {
      closeVideoPlayer();
    }
  });

  modalCopy.addEventListener('click', () => {
    const url = modalCopy.getAttribute('data-url');
    if (url) copyToClipboard(url);
  });

  window.addEventListener('podcastak:counts-updated', () => {
    updateModalFavLabel();
    if (typeof renderFavoritesPageRef === 'function') {
      renderFavoritesPageRef();
    }
  });

  // Global click delegation for embedded video triggers & share buttons
  document.addEventListener('click', (e) => {
    const shareBtn = e.target.closest('.share-btn');
    if (shareBtn) {
      e.preventDefault();
      e.stopPropagation();
      const url = shareBtn.getAttribute('data-url') || window.location.href;
      copyToClipboard(url);
      return;
    }

    const linkEl = e.target.closest('a, [data-video-trigger]');
    if (!linkEl) return;
    if (linkEl.getAttribute('data-external') === 'true') return;

    const explicitId = linkEl.getAttribute('data-video-id');
    const href = linkEl.getAttribute('href') || linkEl.getAttribute('data-url') || '';
    const videoId = explicitId || extractYouTubeId(href);

    if (!videoId) return;

    e.preventDefault();

    const card = linkEl.closest('.card');
    const sidebarItem = linkEl.closest('.sidebar-item');

    let titleAr = linkEl.getAttribute('data-title-ar') || '';
    let titleEn = linkEl.getAttribute('data-title-en') || '';
    let descAr = linkEl.getAttribute('data-desc-ar') || '';
    let descEn = linkEl.getAttribute('data-desc-en') || '';
    let catAr = linkEl.getAttribute('data-cat-ar') || '';
    let catEn = linkEl.getAttribute('data-cat-en') || '';

    if (card) {
      const titleEl = card.querySelector('.card-title a, .card-title');
      const descEl = card.querySelector('.card-desc');
      const tagEl = card.querySelector('.card-tag');
      if (titleEl) {
        titleAr = titleAr || titleEl.getAttribute('data-ar') || titleEl.textContent.trim();
        titleEn = titleEn || titleEl.getAttribute('data-en') || titleAr;
      }
      if (descEl) {
        descAr = descAr || descEl.getAttribute('data-ar') || descEl.textContent.trim();
        descEn = descEn || descEl.getAttribute('data-en') || descAr;
      }
      if (tagEl) {
        catAr = catAr || tagEl.getAttribute('data-ar') || tagEl.textContent.trim();
        catEn = catEn || tagEl.getAttribute('data-en') || catAr;
      }
    } else if (sidebarItem) {
      const sTitle = sidebarItem.querySelector('.sidebar-item-title');
      if (sTitle) {
        titleAr = titleAr || sTitle.getAttribute('data-ar') || sTitle.textContent.trim();
        titleEn = titleEn || sTitle.getAttribute('data-en') || titleAr;
      }
      catAr = catAr || 'مرجع مختار';
      catEn = catEn || 'Recommended Guide';
    }

    openVideoPlayer({
      videoId,
      url: href || `https://youtu.be/${videoId}`,
      titleAr: titleAr || linkEl.getAttribute('aria-label') || 'درس تعليمي',
      titleEn: titleEn || titleAr || 'Educational Lesson',
      descAr,
      descEn,
      catAr,
      catEn
    });
  });

  function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text)
        .then(() => window.showToast(t('toast_copied')))
        .catch(() => fallbackCopy(text));
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    const input = document.createElement('input');
    input.value = text;
    document.body.appendChild(input);
    input.select();
    try {
      document.execCommand('copy');
      window.showToast(t('toast_copied'));
    } catch (err) {
      window.showToast(t('toast_copy_fail'));
    }
    document.body.removeChild(input);
  }

  /* ------------------------------------------------------------------------
     6. Live Search, Multi-Category Filtering & Optional Skills Discovery
     ------------------------------------------------------------------------ */
  const searchInput = document.querySelector('.search-input');
  const filterPills = document.querySelectorAll('.filter-pill');
  const allCards = Array.from(document.querySelectorAll('.card-grid .card'));
  const contentSections = Array.from(document.querySelectorAll('.content-section'));
  const resultsMeta = document.querySelector('.search-results-meta');
  const resultsCountEl = document.querySelector('.results-count');
  const resetFilterBtn = document.querySelector('.clear-filter-btn');
  const spotlightBanners = Array.from(document.querySelectorAll('.js-hide-on-filter'));
  const skillsCrossStrip = document.getElementById('skills-search-results');

  let globalEmptyState = document.getElementById('global-empty-state');
  if (!globalEmptyState && searchInput && allCards.length > 0) {
    globalEmptyState = document.createElement('div');
    globalEmptyState.id = 'global-empty-state';
    globalEmptyState.className = 'empty-state';
    globalEmptyState.style.display = 'none';
    globalEmptyState.style.marginBottom = '3rem';
    globalEmptyState.innerHTML = `
      <div class="empty-state-icon">🔍</div>
      <h3 class="empty-state-title"></h3>
      <p class="empty-state-desc"></p>
    `;
    const controlsBar = document.querySelector('.controls-bar');
    if (controlsBar && controlsBar.parentNode) {
      controlsBar.parentNode.insertBefore(globalEmptyState, controlsBar.nextSibling);
    }
  }

  function updateEmptyStateLanguage() {
    if (!globalEmptyState) return;
    const h3 = globalEmptyState.querySelector('.empty-state-title');
    const p = globalEmptyState.querySelector('.empty-state-desc');
    if (h3) h3.textContent = t('empty_title');
    if (p) p.textContent = t('empty_desc');
  }

  function buildCatalogCardHtml(video, rankNumber) {
    const originalUrl = `https://www.youtube.com/watch?v=${video.videoId}`;
    const thumb = video.thumb || `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`;
    const titleTxt = currentLang === 'en' ? (video.titleEn || video.titleAr) : video.titleAr;
    const descTxt = currentLang === 'en' ? (video.descEn || video.descAr) : video.descAr;
    const catTxt = currentLang === 'en' ? (video.categoryLabelEn || video.categoryLabelAr) : video.categoryLabelAr;
    const addedBadge = video.addedAt && window.formatNewBadge ? window.formatNewBadge(video.addedAt, currentLang) : null;
    const addedAttr = video.addedAt ? `data-added-at="${escapeHtml(video.addedAt)}"` : '';
    const rankHtml = typeof rankNumber === 'number'
      ? `<span class="fav-rank-badge ${rankNumber <= 3 ? 'top-three' : ''}" aria-label="#${rankNumber}">#${rankNumber}</span>`
      : '';

    return `
      <article class="card" data-video-id="${escapeHtml(video.videoId)}" data-category="${escapeHtml(video.category)}">
        <div class="card-media">
          <img src="${escapeHtml(thumb)}" alt="${escapeHtml(titleTxt)}" loading="lazy" data-category="${escapeHtml(video.category)}" />
          <span class="card-tag" data-ar="${escapeHtml(video.categoryLabelAr)}" data-en="${escapeHtml(video.categoryLabelEn)}">${escapeHtml(catTxt)}</span>
          ${rankHtml}
          ${addedBadge ? `<span class="card-new-badge" ${addedAttr}>${escapeHtml(addedBadge)}</span>` : ''}
          <a
            href="${escapeHtml(originalUrl)}"
            class="card-play-overlay"
            aria-label="${escapeHtml(titleTxt)}"
            data-video-id="${escapeHtml(video.videoId)}"
            data-title-ar="${escapeHtml(video.titleAr)}"
            data-title-en="${escapeHtml(video.titleEn)}"
            data-desc-ar="${escapeHtml(video.descAr)}"
            data-desc-en="${escapeHtml(video.descEn)}"
            data-cat-ar="${escapeHtml(video.categoryLabelAr)}"
            data-cat-en="${escapeHtml(video.categoryLabelEn)}"
          >
            <div class="play-icon-circle">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
            </div>
          </a>
        </div>
        <div class="card-content">
          <h3 class="card-title">
            <a
              href="${escapeHtml(originalUrl)}"
              data-video-id="${escapeHtml(video.videoId)}"
              data-title-ar="${escapeHtml(video.titleAr)}"
              data-title-en="${escapeHtml(video.titleEn)}"
              data-desc-ar="${escapeHtml(video.descAr)}"
              data-desc-en="${escapeHtml(video.descEn)}"
              data-cat-ar="${escapeHtml(video.categoryLabelAr)}"
              data-cat-en="${escapeHtml(video.categoryLabelEn)}"
              data-ar="${escapeHtml(video.titleAr)}"
              data-en="${escapeHtml(video.titleEn)}"
            >${escapeHtml(titleTxt)}</a>
          </h3>
          <p class="card-desc" data-ar="${escapeHtml(video.descAr)}" data-en="${escapeHtml(video.descEn)}">${escapeHtml(descTxt)}</p>
          <div class="card-footer">
            <a
              href="${escapeHtml(originalUrl)}"
              class="card-cta"
              data-video-id="${escapeHtml(video.videoId)}"
              data-title-ar="${escapeHtml(video.titleAr)}"
              data-title-en="${escapeHtml(video.titleEn)}"
              data-desc-ar="${escapeHtml(video.descAr)}"
              data-desc-en="${escapeHtml(video.descEn)}"
              data-cat-ar="${escapeHtml(video.categoryLabelAr)}"
              data-cat-en="${escapeHtml(video.categoryLabelEn)}"
            >
              <span>${escapeHtml(t('watch_lesson'))}</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg>
            </a>
            <div class="card-actions-right">
              <button type="button" class="share-btn" data-url="${escapeHtml(originalUrl)}" aria-label="${escapeHtml(t('share_aria'))}">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
              </button>
            </div>
          </div>
        </div>
      </article>
    `;
  }

  function renderOptionalSkillsMatches(normQuery, renderedIdsSet) {
    if (!skillsCrossStrip) return 0;
    if (!normQuery || normQuery.length < 2) {
      skillsCrossStrip.style.display = 'none';
      skillsCrossStrip.innerHTML = '';
      return 0;
    }

    const catalog = window.PODCASTAK_VIDEOS || [];
    const skillMatches = catalog.filter((v) => {
      if (v.page !== 'skills.html') return false;
      if (renderedIdsSet.has(v.videoId)) return false;
      const hay = [
        v.titleAr, v.titleEn, v.descAr, v.descEn,
        v.authorAr, v.authorEn, v.categoryLabelAr, v.categoryLabelEn,
        (v.tags || []).join(' ')
      ].join(' ');
      const normHay = window.normalizeArabic ? window.normalizeArabic(hay) : hay.toLowerCase();
      return normHay.includes(normQuery);
    });

    if (skillMatches.length === 0) {
      skillsCrossStrip.style.display = 'none';
      skillsCrossStrip.innerHTML = '';
      return 0;
    }

    skillsCrossStrip.style.display = 'block';
    skillsCrossStrip.innerHTML = `
      <div class="skills-search-strip-head">
        <div>
          <h3 class="section-title" style="font-size: 1.15rem; margin-bottom: 0.2rem;">${escapeHtml(t('search_skills_banner_title'))}</h3>
          <p style="font-size: 0.85rem; color: var(--text-muted); margin: 0;">${escapeHtml(t('search_skills_banner_sub'))}</p>
        </div>
        <a href="skills.html" class="btn btn-outline" style="padding: 0.45rem 0.95rem; font-size: 0.85rem;">${escapeHtml(t('explore_skills'))}</a>
      </div>
      <div class="card-grid">${skillMatches.map((v) => buildCatalogCardHtml(v)).join('')}</div>
    `;

    if (typeof window.initFavoriteButtons === 'function') window.initFavoriteButtons();
    if (typeof window.initImageFallbacks === 'function') window.initImageFallbacks();

    return skillMatches.length;
  }

  if (searchInput && allCards.length > 0) {
    let activeCategory = 'all';
    const staticIds = new Set(allCards.map((c) => c.getAttribute('data-video-id')).filter(Boolean));

    const filterCards = () => {
      const rawQuery = searchInput.value.trim();
      const query = window.normalizeArabic ? window.normalizeArabic(rawQuery) : rawQuery.toLowerCase();
      let visibleCount = 0;

      allCards.forEach((card) => {
        const vId = card.getAttribute('data-video-id');
        const dbRec = vId && window.PODCASTAK_VIDEOS_BY_ID ? window.PODCASTAK_VIDEOS_BY_ID[vId] : null;
        const combinedText = [
          card.textContent,
          dbRec ? `${dbRec.authorAr || ''} ${dbRec.authorEn || ''} ${(dbRec.tags || []).join(' ')}` : '',
          ...Array.from(card.querySelectorAll('[data-ar],[data-en]')).map(
            (el) => `${el.getAttribute('data-ar') || ''} ${el.getAttribute('data-en') || ''}`
          )
        ].join(' ');

        const normCardText = window.normalizeArabic ? window.normalizeArabic(combinedText) : combinedText.toLowerCase();
        const categories = (card.getAttribute('data-category') || 'all').split(' ');
        const matchesQuery = query === '' || normCardText.includes(query);
        const matchesCategory = activeCategory === 'all' || categories.includes(activeCategory);

        if (matchesQuery && matchesCategory) {
          card.style.display = '';
          visibleCount++;
        } else {
          card.style.display = 'none';
        }
      });

      let extraSkillsCount = 0;
      if (skillsCrossStrip && activeCategory === 'all') {
        extraSkillsCount = renderOptionalSkillsMatches(query, staticIds);
      } else if (skillsCrossStrip) {
        skillsCrossStrip.style.display = 'none';
        skillsCrossStrip.innerHTML = '';
      }

      const totalFound = visibleCount + extraSkillsCount;
      const isFiltering = query !== '' || activeCategory !== 'all';

      contentSections.forEach((sec) => {
        const secCards = sec.querySelectorAll('.card');
        if (secCards.length === 0) return;
        const anyVisible = Array.from(secCards).some((c) => c.style.display !== 'none');
        sec.style.display = anyVisible ? '' : 'none';
      });

      spotlightBanners.forEach((banner) => {
        banner.style.display = isFiltering ? 'none' : '';
      });

      if (resultsMeta && resultsCountEl) {
        resultsCountEl.textContent = String(totalFound);
        resultsMeta.classList.toggle('visible', isFiltering);
      }

      if (globalEmptyState) {
        globalEmptyState.style.display = totalFound === 0 ? 'block' : 'none';
      }
    };

    filterCardsRef = filterCards;
    searchInput.addEventListener('input', filterCards);

    filterPills.forEach((pill) => {
      pill.addEventListener('click', () => {
        filterPills.forEach((p) => {
          p.classList.remove('active');
          p.setAttribute('aria-selected', 'false');
        });
        pill.classList.add('active');
        pill.setAttribute('aria-selected', 'true');
        activeCategory = pill.getAttribute('data-filter') || 'all';
        filterCards();
      });
    });

    if (resetFilterBtn) {
      resetFilterBtn.addEventListener('click', () => {
        searchInput.value = '';
        activeCategory = 'all';
        filterPills.forEach((p) => {
          const isAll = p.getAttribute('data-filter') === 'all';
          p.classList.toggle('active', isAll);
          p.setAttribute('aria-selected', isAll ? 'true' : 'false');
        });
        filterCards();
        searchInput.focus();
      });
    }
  }

  /* ------------------------------------------------------------------------
     7. Contact & Comments Form (comments.html) — FormSubmit AJAX + Fallback
     ------------------------------------------------------------------------ */
  const contactForm = document.getElementById('contact-form');
  if (contactForm) {
    const nameInput = document.getElementById('contact-name');
    const emailInput = document.getElementById('contact-email');
    const msgInput = document.getElementById('contact-message');
    const honeyInput = contactForm.querySelector('input[name="_honey"]');
    const nextInput = contactForm.querySelector('input[name="_next"]');
    const errName = document.getElementById('error-name');
    const errEmail = document.getElementById('error-email');
    const errMsg = document.getElementById('error-message');
    const statusBox = document.getElementById('form-status');
    const fallbackBar = document.getElementById('form-fallback-bar');
    const fallbackBtn = document.getElementById('form-fallback-btn');
    const submitBtn = document.getElementById('contact-submit');

    if (nextInput && window.location.protocol !== 'file:') {
      nextInput.value = `${window.location.origin}${window.location.pathname}?sent=1`;
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get('sent') === '1') {
      statusBox.className = 'form-status success';
      statusBox.textContent = t('form_success_msg');
      if (window.history && window.history.replaceState) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    const validateForm = () => {
      let valid = true;

      if (!nameInput.value.trim() || nameInput.value.trim().length < 2) {
        nameInput.classList.add('is-invalid');
        errName.classList.add('visible');
        valid = false;
      } else {
        nameInput.classList.remove('is-invalid');
        errName.classList.remove('visible');
      }

      const emailVal = emailInput.value.trim();
      if (emailVal && !emailRegex.test(emailVal)) {
        emailInput.classList.add('is-invalid');
        errEmail.classList.add('visible');
        valid = false;
      } else {
        emailInput.classList.remove('is-invalid');
        errEmail.classList.remove('visible');
      }

      if (!msgInput.value.trim() || msgInput.value.trim().length < 5) {
        msgInput.classList.add('is-invalid');
        errMsg.classList.add('visible');
        valid = false;
      } else {
        msgInput.classList.remove('is-invalid');
        errMsg.classList.remove('visible');
      }

      return valid;
    };

    [nameInput, emailInput, msgInput].forEach((input) => {
      input.addEventListener('input', () => {
        if (input.classList.contains('is-invalid')) validateForm();
      });
    });

    if (fallbackBtn) {
      fallbackBtn.addEventListener('click', () => {
        if (!validateForm()) return;
        if (!emailInput.value.trim()) {
          emailInput.disabled = true;
        }
        contactForm.submit();
      });
    }

    contactForm.addEventListener('submit', async (e) => {
      e.preventDefault();

      if (honeyInput && honeyInput.value.trim() !== '') {
        return;
      }

      statusBox.className = 'form-status';
      statusBox.textContent = '';
      if (fallbackBar) fallbackBar.classList.remove('visible');

      if (!validateForm()) return;

      if (window.location.protocol === 'file:') {
        statusBox.className = 'form-status warning';
        statusBox.textContent = t('form_error_local');
        return;
      }

      const submitLabel = submitBtn.querySelector('span');
      submitBtn.disabled = true;
      if (submitLabel) submitLabel.textContent = t('form_sending');

      try {
        const payload = {
          name: nameInput.value.trim(),
          message: msgInput.value.trim(),
          _subject: 'رسالة جديدة من منصة بودكاستك (Podcastak)',
          _template: 'table',
          _captcha: 'false'
        };
        const emailVal = emailInput.value.trim();
        if (emailVal) {
          payload.email = emailVal;
        }

        const response = await fetch('https://formsubmit.co/ajax/moazaldebawy@gmail.com', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          body: JSON.stringify(payload)
        });

        let result = {};
        try {
          result = await response.json();
        } catch (_) {
          result = {};
        }

        const rawMsg = String(result.message || '').toLowerCase();

        if (response.ok && (result.success === 'true' || result.success === true)) {
          statusBox.className = 'form-status success';
          statusBox.textContent = t('form_success_msg');
          contactForm.reset();
        } else if (rawMsg.includes('activat') || rawMsg.includes('confirm')) {
          statusBox.className = 'form-status warning';
          statusBox.textContent = t('form_activation_msg');
        } else {
          throw new Error(result.message || `HTTP ${response.status}`);
        }
      } catch (err) {
        statusBox.className = 'form-status error';
        statusBox.textContent = t('form_error_generic');
        if (fallbackBar) fallbackBar.classList.add('visible');
      } finally {
        submitBtn.disabled = false;
        if (submitLabel) submitLabel.textContent = t('form_submit');
      }
    });
  }

  /* ------------------------------------------------------------------------
     7.5 Global Community Favorites Ranking Engine (fav.html)
     ------------------------------------------------------------------------ */
  const favGrid = document.getElementById('fav-cards-grid');
  const favEmptyState = document.getElementById('fav-empty-state');
  const favLoadingState = document.getElementById('fav-loading-state');
  const favErrorState = document.getElementById('fav-error-state');
  const favRetryBtn = document.getElementById('fav-retry-btn');
  const favSearchInput = document.getElementById('fav-search-input');
  const favCountBadge = document.getElementById('fav-count-badge');
  const favScopeButtons = document.querySelectorAll('[data-fav-scope]');

  let activeFavScope = 'all';

  function applyFavSearchFilter() {
    if (!favGrid || !favSearchInput) return;
    const raw = favSearchInput.value.trim();
    const q = window.normalizeArabic ? window.normalizeArabic(raw) : raw.toLowerCase();
    const cards = favGrid.querySelectorAll('.card');
    let shown = 0;
    cards.forEach((c) => {
      const vId = c.getAttribute('data-video-id');
      const dbRec = vId && window.PODCASTAK_VIDEOS_BY_ID ? window.PODCASTAK_VIDEOS_BY_ID[vId] : null;
      const text = [
        c.textContent,
        dbRec ? `${dbRec.authorAr || ''} ${dbRec.authorEn || ''} ${(dbRec.tags || []).join(' ')}` : '',
        ...Array.from(c.querySelectorAll('[data-ar],[data-en]')).map((el) => `${el.getAttribute('data-ar') || ''} ${el.getAttribute('data-en') || ''}`)
      ].join(' ');
      const norm = window.normalizeArabic ? window.normalizeArabic(text) : text.toLowerCase();
      const match = q === '' || norm.includes(q);
      c.style.display = match ? '' : 'none';
      if (match) shown++;
    });
    if (favCountBadge && raw !== '') {
      favCountBadge.textContent = String(shown);
    }
  }

  function renderFavoritesPage() {
    if (!favGrid) return;
    const db = window.PodcastakDB;
    const hasLoaded = db && typeof db.hasLoadedCounts === 'function' ? db.hasLoadedCounts() : false;
    const errState = db && typeof db.getLastErrorState === 'function' ? db.getLastErrorState() : null;

    if (!hasLoaded && !errState) {
      favGrid.innerHTML = '';
      if (favLoadingState) favLoadingState.style.display = 'flex';
      if (favErrorState) favErrorState.style.display = 'none';
      if (favEmptyState) favEmptyState.style.display = 'none';
      return;
    }

    if (favLoadingState) favLoadingState.style.display = 'none';

    if (errState && !hasLoaded) {
      favGrid.innerHTML = '';
      if (favErrorState) favErrorState.style.display = 'flex';
      if (favEmptyState) favEmptyState.style.display = 'none';
      if (favCountBadge) favCountBadge.textContent = '0';
      return;
    }

    if (favErrorState) favErrorState.style.display = 'none';

    // Deduplicate all registered videos by videoId cleanly
    const seen = new Set();
    const uniqueVideos = [];
    (window.PODCASTAK_VIDEOS || []).forEach((v) => {
      if (v && v.videoId && !seen.has(v.videoId)) {
        seen.add(v.videoId);
        uniqueVideos.push(v);
      }
    });

    const getCount = (id) => (db && typeof db.getCount === 'function' ? db.getCount(id) : 0);
    const isMine = (id) => (db && typeof db.isVisitorFavorite === 'function' ? db.isVisitorFavorite(id) : false);

    let list;
    if (activeFavScope === 'mine') {
      list = uniqueVideos.filter((v) => isMine(v.videoId));
    } else {
      list = uniqueVideos.filter((v) => getCount(v.videoId) > 0);
    }

    list.sort((a, b) => {
      const diff = getCount(b.videoId) - getCount(a.videoId);
      if (diff !== 0) return diff;
      const mineDiff = (isMine(b.videoId) ? 1 : 0) - (isMine(a.videoId) ? 1 : 0);
      if (mineDiff !== 0) return mineDiff;
      return (b.featured ? 1 : 0) - (a.featured ? 1 : 0);
    });

    if (favCountBadge) {
      favCountBadge.textContent = String(list.length);
    }

    if (list.length === 0) {
      favGrid.innerHTML = '';
      if (favEmptyState) {
        favEmptyState.style.display = 'block';
        const emptyTitleEl = favEmptyState.querySelector('.empty-state-title');
        const emptyDescEl = favEmptyState.querySelector('.empty-state-desc');
        if (emptyTitleEl) {
          emptyTitleEl.textContent = activeFavScope === 'mine' ? t('fav_empty_mine_title') : t('fav_empty_title');
        }
        if (emptyDescEl) {
          emptyDescEl.textContent = activeFavScope === 'mine' ? t('fav_empty_mine_desc') : t('fav_empty_desc');
        }
      }
      return;
    }

    if (favEmptyState) favEmptyState.style.display = 'none';

    favGrid.innerHTML = list.map((video, idx) => buildCatalogCardHtml(video, idx + 1)).join('');

    if (typeof window.initFavoriteButtons === 'function') window.initFavoriteButtons();
    if (typeof window.initImageFallbacks === 'function') window.initImageFallbacks();
    applyFavSearchFilter();
  }

  renderFavoritesPageRef = renderFavoritesPage;

  if (favGrid) {
    renderFavoritesPage();

    if (favRetryBtn) {
      favRetryBtn.addEventListener('click', () => {
        if (favLoadingState) favLoadingState.style.display = 'flex';
        if (favErrorState) favErrorState.style.display = 'none';
        if (window.PodcastakDB && typeof window.PodcastakDB.fetchFavoriteCounts === 'function') {
          window.PodcastakDB.fetchFavoriteCounts({ force: true });
        }
      });
    }

    favScopeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        favScopeButtons.forEach((b) => {
          b.classList.remove('active');
          b.setAttribute('aria-selected', 'false');
        });
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        activeFavScope = btn.getAttribute('data-fav-scope') || 'all';
        renderFavoritesPage();
      });
    });

    if (favSearchInput) {
      favSearchInput.addEventListener('input', () => {
        if (!favSearchInput.value.trim()) {
          renderFavoritesPage();
        } else {
          applyFavSearchFilter();
        }
      });
    }
  }

  /* ------------------------------------------------------------------------
     8. Back to Top Button
     ------------------------------------------------------------------------ */
  const backToTopBtn = document.createElement('button');
  backToTopBtn.type = 'button';
  backToTopBtn.className = 'back-to-top';
  backToTopBtn.setAttribute('aria-label', t('back_to_top_aria'));
  backToTopBtn.innerHTML = `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="m18 15-6-6-6 6"/>
    </svg>
  `;
  document.body.appendChild(backToTopBtn);

  window.addEventListener('scroll', () => {
    backToTopBtn.classList.toggle('visible', window.scrollY > 400);
  }, { passive: true });

  backToTopBtn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  /* ------------------------------------------------------------------------
     9. Initialize Language State on Load
     ------------------------------------------------------------------------ */
  applyLanguage(currentLang, false);
});
