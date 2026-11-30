/**
 * ============================================================================
 * بودكاستك (Podcastak) — Centralized Supabase Integration & Global Favorites
 * ============================================================================
 * Connects static frontend (GitHub Pages compatible) to Supabase without any
 * backend server or exposed secret keys. Uses ONLY the public Publishable Key
 * and strict SECURITY DEFINER RPC functions defined in supabase/schema.sql.
 *
 * Security & Privacy Notes:
 * - Visitor identity uses a random anonymous UUID v4 stored in localStorage
 *   under `podcastak_visitor_id` (no IP tracking, no accounts, no PII).
 * - Clearing browser storage or switching devices creates a new visitor ID.
 * - Counts come authoritatively from Supabase; UI never confirms a favorite
 *   change if the database request fails or is rejected.
 */

(function () {
  'use strict';

  const SUPABASE_URL = 'https://flispiiaobcbburcslvd.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_zeVQFpBBP_df6x7-Ldq47Q_ipiaQSYW';

  const VISITOR_KEY = 'podcastak_visitor_id';
  const VISITOR_FAVS_KEY = 'podcastak_favs';
  const YT_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
  const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  let supabaseClient = null;
  const countsMap = Object.create(null); // Authoritative { [videoId]: number }
  const inFlightSet = new Set();        // Prevent duplicate concurrent mutations
  let countsLoaded = false;
  let lastFetchTimestamp = 0;
  let lastErrorState = null;            // null | 'sdk_missing' | 'offline' | 'schema_missing' | 'rpc_error'

  /* --------------------------------------------------------------------------
     1. Anonymous Visitor UUID Management
     -------------------------------------------------------------------------- */
  function generateUuidV4() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
      bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant RFC 4122
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return (
        hex.slice(0, 8) + '-' +
        hex.slice(8, 12) + '-' +
        hex.slice(12, 16) + '-' +
        hex.slice(16, 20) + '-' +
        hex.slice(20)
      );
    }
    // Minimal fallback only if Web Crypto is completely unavailable
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function getVisitorId() {
    try {
      const existing = localStorage.getItem(VISITOR_KEY);
      if (existing && UUID_V4_REGEX.test(existing.trim())) {
        return existing.trim();
      }
      const fresh = generateUuidV4();
      localStorage.setItem(VISITOR_KEY, fresh);
      return fresh;
    } catch (_) {
      // In-memory ephemeral ID if storage is blocked
      if (!window.__podcastakEphemeralVisitorId) {
        window.__podcastakEphemeralVisitorId = generateUuidV4();
      }
      return window.__podcastakEphemeralVisitorId;
    }
  }

  // Ensure visitor ID is created immediately on first visit
  const currentVisitorId = getVisitorId();

  /* --------------------------------------------------------------------------
     2. Supabase Client Initialization
     -------------------------------------------------------------------------- */
  function getClient() {
    if (supabaseClient) return supabaseClient;
    if (window.supabase && typeof window.supabase.createClient === 'function') {
      try {
        supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
          auth: {
            persistSession: false,
            autoRefreshToken: false
          }
        });
        return supabaseClient;
      } catch (err) {
        console.warn('Supabase init failed:', err);
        lastErrorState = 'sdk_missing';
        return null;
      }
    }
    lastErrorState = 'sdk_missing';
    return null;
  }

  /* --------------------------------------------------------------------------
     3. Visitor Local Star Cache Helpers (strictly confirmed by DB writes)
     -------------------------------------------------------------------------- */
  function readLocalVisitorFavs() {
    try {
      const raw = localStorage.getItem(VISITOR_FAVS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((id) => YT_ID_REGEX.test(id)) : [];
    } catch (_) {
      return [];
    }
  }

  function writeLocalVisitorFavs(list) {
    try {
      const unique = Array.from(new Set(list)).filter((id) => YT_ID_REGEX.test(id));
      localStorage.setItem(VISITOR_FAVS_KEY, JSON.stringify(unique));
    } catch (err) {
      console.warn('Could not persist local visitor favorites:', err);
    }
  }

  function reconcileStaleLocalFavs() {
    if (!countsLoaded) return;
    // If authoritative Supabase count for a video across ALL visitors is 0,
    // this browser cannot have an active confirmed favorite for it in Supabase.
    const current = readLocalVisitorFavs();
    const cleaned = current.filter((vid) => (countsMap[vid] || 0) > 0);
    if (cleaned.length !== current.length) {
      writeLocalVisitorFavs(cleaned);
    }
  }

  function isVisitorFavorite(videoId) {
    if (!videoId) return false;
    return readLocalVisitorFavs().includes(videoId);
  }

  /* --------------------------------------------------------------------------
     4. DOM UI Synchronization Helpers
     -------------------------------------------------------------------------- */
  function getCurrentLang() {
    return (document.documentElement.getAttribute('lang') || 'ar').toLowerCase() === 'en' ? 'en' : 'ar';
  }

  function formatCountLabel(count, lang) {
    if (count === null || count === undefined) return '—';
    return String(count);
  }

  function updateFavoriteDomForVideo(videoId) {
    const isFav = isVisitorFavorite(videoId);
    const isLoading = inFlightSet.has(videoId);
    const lang = getCurrentLang();
    const countVal = countsLoaded ? (countsMap[videoId] || 0) : null;

    // Update all star buttons (cards, fav page, modal)
    const btnSelector = `[data-fav-id="${videoId}"], .card-fav-btn[data-video-id="${videoId}"], .modal-fav-btn[data-video-id="${videoId}"]`;
    document.querySelectorAll(btnSelector).forEach((btn) => {
      if (!btn.classList.contains('card-fav-btn') && !btn.classList.contains('modal-fav-btn')) return;
      btn.classList.toggle('is-fav', isFav);
      btn.classList.toggle('is-loading', isLoading);
      btn.disabled = isLoading;
      btn.setAttribute('aria-pressed', isFav ? 'true' : 'false');
      btn.setAttribute('aria-busy', isLoading ? 'true' : 'false');

      const label = isFav
        ? (lang === 'en' ? 'Remove from favorites' : 'إزالة من المفضلة')
        : (lang === 'en' ? 'Add to favorites' : 'إضافة إلى المفضلة');
      btn.setAttribute('title', label);
      btn.setAttribute('aria-label', label);
    });

    // Update all global count badges across cards & modal
    document.querySelectorAll(`[data-fav-count-for="${videoId}"]`).forEach((badge) => {
      badge.textContent = formatCountLabel(countVal, lang);
      badge.setAttribute('data-count', countVal === null ? '' : String(countVal));
      if (countVal !== null && countVal > 0) {
        badge.classList.add('has-votes');
      } else {
        badge.classList.remove('has-votes');
      }
    });
  }

  function updateAllDomFromCounts() {
    const lang = getCurrentLang();
    // Update every video badge present in DOM
    document.querySelectorAll('[data-fav-count-for]').forEach((badge) => {
      const vid = badge.getAttribute('data-fav-count-for');
      if (!vid) return;
      const countVal = countsLoaded ? (countsMap[vid] || 0) : null;
      badge.textContent = formatCountLabel(countVal, lang);
      badge.setAttribute('data-count', countVal === null ? '' : String(countVal));
      badge.classList.toggle('has-votes', Boolean(countVal && countVal > 0));
    });

    // Sync star button states across DOM
    document.querySelectorAll('.card-fav-btn, .modal-fav-btn').forEach((btn) => {
      const vid = btn.getAttribute('data-video-id') || btn.getAttribute('data-fav-id');
      if (!vid) return;
      const isFav = isVisitorFavorite(vid);
      const isLoading = inFlightSet.has(vid);
      btn.classList.toggle('is-fav', isFav);
      btn.classList.toggle('is-loading', isLoading);
      btn.disabled = isLoading;
      btn.setAttribute('aria-pressed', isFav ? 'true' : 'false');
      const label = isFav
        ? (lang === 'en' ? 'Remove from favorites' : 'إزالة من المفضلة')
        : (lang === 'en' ? 'Add to favorites' : 'إضافة إلى المفضلة');
      btn.setAttribute('title', label);
      btn.setAttribute('aria-label', label);
    });
  }

  function classifyError(error) {
    if (!navigator.onLine) return 'offline';
    const msg = String((error && (error.message || error.details || error.hint)) || '').toLowerCase();
    const code = String((error && error.code) || '');
    if (
      code === 'PGRST202' ||
      code === 'PGRST205' ||
      code === '42883' ||
      code === '42P01' ||
      msg.includes('could not find the function') ||
      msg.includes('could not find the table') ||
      msg.includes('does not exist')
    ) {
      return 'schema_missing';
    }
    if (msg.includes('failed to fetch') || msg.includes('network') || msg.includes('timeout')) {
      return 'offline';
    }
    return 'rpc_error';
  }

  function notifyError(errorKind) {
    const lang = getCurrentLang();
    let msg;
    if (errorKind === 'offline' || errorKind === 'sdk_missing') {
      msg = lang === 'en'
        ? 'Could not reach the favorites database. Check your connection and try again.'
        : 'تعذر الاتصال بقاعدة بيانات المفضلة حالياً. تأكد من اتصالك وحاول مرة أخرى.';
    } else if (errorKind === 'schema_missing') {
      msg = lang === 'en'
        ? 'Favorites database table/functions are not configured in Supabase yet (run supabase/schema.sql).'
        : 'جدول ودوال المفضلة لم تُنشأ بعد في Supabase (يرجى تنفيذ ملف supabase/schema.sql أولاً).';
    } else {
      msg = lang === 'en'
        ? 'Could not update favorite right now. Please try again.'
        : 'تعذر حفظ المفضلة حالياً في قاعدة البيانات. يرجى المحاولة مرة أخرى.';
    }
    if (typeof window.showToast === 'function') {
      window.showToast(msg, '⚠️');
    }
  }

  /* --------------------------------------------------------------------------
     5. Supabase Queries & Mutations (RPC Calls)
     -------------------------------------------------------------------------- */
  async function fetchFavoriteCounts(force) {
    const now = Date.now();
    if (!force && now - lastFetchTimestamp < 3000) {
      return { ok: true, counts: { ...countsMap }, cachedRecent: true };
    }

    const client = getClient();
    if (!client) {
      lastErrorState = 'sdk_missing';
      updateAllDomFromCounts();
      window.dispatchEvent(new CustomEvent('podcastak:counts-updated', {
        detail: { ok: false, errorState: lastErrorState, counts: {} }
      }));
      return { ok: false, errorState: lastErrorState };
    }

    try {
      const { data, error } = await client.rpc('get_video_favorite_counts');
      if (error) {
        lastErrorState = classifyError(error);
        countsLoaded = false;
        console.warn('Supabase get_video_favorite_counts failed:', error.message || error);
        updateAllDomFromCounts();
        window.dispatchEvent(new CustomEvent('podcastak:counts-updated', {
          detail: { ok: false, errorState: lastErrorState, errorMessage: error.message }
        }));
        return { ok: false, errorState: lastErrorState, error };
      }

      // Reset map cleanly from authoritative server state
      Object.keys(countsMap).forEach((k) => delete countsMap[k]);
      if (Array.isArray(data)) {
        data.forEach((row) => {
          if (row && YT_ID_REGEX.test(row.video_id)) {
            countsMap[row.video_id] = Math.max(0, Number(row.favorite_count) || 0);
          }
        });
      }

      countsLoaded = true;
      lastFetchTimestamp = Date.now();
      lastErrorState = null;
      reconcileStaleLocalFavs();
      updateAllDomFromCounts();

      window.dispatchEvent(new CustomEvent('podcastak:counts-updated', {
        detail: { ok: true, counts: { ...countsMap } }
      }));
      return { ok: true, counts: { ...countsMap } };
    } catch (err) {
      lastErrorState = classifyError(err);
      countsLoaded = false;
      console.warn('Supabase fetchFavoriteCounts exception:', err);
      updateAllDomFromCounts();
      window.dispatchEvent(new CustomEvent('podcastak:counts-updated', {
        detail: { ok: false, errorState: lastErrorState, errorMessage: err.message }
      }));
      return { ok: false, errorState: lastErrorState, error: err };
    }
  }

  async function toggleFavorite(videoId) {
    if (!videoId || !YT_ID_REGEX.test(videoId)) {
      return { ok: false, errorState: 'invalid_video_id' };
    }
    if (inFlightSet.has(videoId)) {
      return { ok: false, errorState: 'in_flight' };
    }

    const client = getClient();
    if (!client) {
      notifyError('sdk_missing');
      return { ok: false, errorState: 'sdk_missing' };
    }

    const currentlyFav = isVisitorFavorite(videoId);
    const rpcName = currentlyFav ? 'remove_video_favorite' : 'add_video_favorite';

    inFlightSet.add(videoId);
    updateFavoriteDomForVideo(videoId);

    try {
      const { data, error } = await client.rpc(rpcName, {
        p_video_id: videoId,
        p_visitor_id: currentVisitorId
      });

      if (error || !data || data.success !== true) {
        const errKind = classifyError(error || { message: 'Invalid RPC response' });
        lastErrorState = errKind;
        notifyError(errKind);
        return { ok: false, errorState: errKind, error };
      }

      // Database confirmed the mutation — ONLY NOW update local visitor state & UI
      const authoritativeCount = Math.max(0, Number(data.favorite_count) || 0);
      const isNowFav = Boolean(data.favorited);

      countsMap[videoId] = authoritativeCount;
      countsLoaded = true;
      lastErrorState = null;

      let localFavs = readLocalVisitorFavs();
      if (isNowFav) {
        if (!localFavs.includes(videoId)) localFavs.push(videoId);
      } else {
        localFavs = localFavs.filter((id) => id !== videoId);
      }
      writeLocalVisitorFavs(localFavs);

      // Update global count badges and star states
      inFlightSet.delete(videoId);
      updateFavoriteDomForVideo(videoId);

      // Trigger subtle pop animation on matching stars
      document.querySelectorAll(`.card-fav-btn[data-video-id="${videoId}"], .modal-fav-btn[data-video-id="${videoId}"]`).forEach((btn) => {
        btn.classList.remove('fav-pop');
        void btn.offsetWidth; // trigger reflow safely for restartable micro-animation
        btn.classList.add('fav-pop');
      });

      const lang = getCurrentLang();
      const msg = isNowFav
        ? (lang === 'en' ? 'Added to community favorites ⭐' : 'تمت الإضافة للمفضلة وتحديث الإجمالي ⭐')
        : (lang === 'en' ? 'Removed from your favorites' : 'تمت الإزالة من المفضلة');
      if (typeof window.showToast === 'function') {
        window.showToast(msg, isNowFav ? '⭐' : '🗑️');
      }

      window.dispatchEvent(new CustomEvent('podcastak:counts-updated', {
        detail: { ok: true, counts: { ...countsMap }, mutatedVideoId: videoId, favorited: isNowFav }
      }));
      window.dispatchEvent(new CustomEvent('favoritesUpdated', {
        detail: { videoId, isFavorite: isNowFav, favoriteCount: authoritativeCount, total: localFavs.length }
      }));

      return { ok: true, favorited: isNowFav, favoriteCount: authoritativeCount };
    } catch (err) {
      const errKind = classifyError(err);
      lastErrorState = errKind;
      notifyError(errKind);
      return { ok: false, errorState: errKind, error: err };
    } finally {
      inFlightSet.delete(videoId);
      updateFavoriteDomForVideo(videoId);
    }
  }

  /* --------------------------------------------------------------------------
     6. Visibility-Aware Periodic Sync (Efficient, Never Excessive)
     -------------------------------------------------------------------------- */
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastFetchTimestamp > 20000) {
      fetchFavoriteCounts(false);
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      fetchFavoriteCounts(true);
    });
  } else {
    fetchFavoriteCounts(true);
  }

  /* --------------------------------------------------------------------------
     7. Public API Export
     -------------------------------------------------------------------------- */
  window.PodcastakDB = {
    SUPABASE_URL,
    getVisitorId,
    getClient,
    fetchFavoriteCounts,
    toggleFavorite,
    isVisitorFavorite,
    getVisitorFavorites: readLocalVisitorFavs,
    getCount: (videoId) => (countsLoaded ? (countsMap[videoId] || 0) : null),
    getAllCounts: () => ({ ...countsMap }),
    hasLoadedCounts: () => countsLoaded,
    getLastErrorState: () => lastErrorState,
    isInFlight: (videoId) => inFlightSet.has(videoId),
    refreshDom: updateAllDomFromCounts
  };
})();
