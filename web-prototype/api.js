/* ============================================================
   Pet Health Passport & Emergency Hub — API client
   ------------------------------------------------------------
   - ต่อ backend (Cloudflare Workers) จริง
   - เก็บ JWT ใน localStorage
   - ping /health เพื่อให้ app.js สลับ Live/DEMO อัตโนมัติ
   - geolocation ของ browser + fallback กรุงเทพฯ
   - normalize เครื่องหมายลบ Unicode (−, U+2212) -> ASCII '-'
     เพราะ UI ใช้ '−' แต่ backend ต้องการ 'DEA 1.1-'
   ============================================================ */
(function (global) {
  'use strict';

  // ---- config ----
  // ตั้ง base อื่นได้ด้วย window.PET_API_BASE หรือ localStorage 'pet_api_base'
  const DEFAULT_BASE = 'http://localhost:8787';
  function getBase() {
    const b = localStorage.getItem('pet_api_base') || global.PET_API_BASE || DEFAULT_BASE;
    return b.replace(/\/+$/, '');
  }

  const TOKEN_KEY = 'pet_health_token';
  const UID_KEY = 'pet_health_uid';
  const getToken = () => localStorage.getItem(TOKEN_KEY) || '';
  const setToken = (t) => t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY);
  const getUid = () => localStorage.getItem(UID_KEY) || '';
  const setUid = (u) => u ? localStorage.setItem(UID_KEY, u) : localStorage.removeItem(UID_KEY);
  const isAuthed = () => !!getToken();
  const logout = () => { setToken(''); setUid(''); };

  class ApiError extends Error {
    constructor(status, data) {
      super((data && (data.message || data.error)) || ('HTTP ' + status));
      this.name = 'ApiError';
      this.status = status;
      this.data = data || {};
    }
  }

  /** normalize กรุ๊ปเลือด: '−' (U+2212) -> '-' และตัดช่องว่างหัวท้าย */
  function normBlood(s) {
    return typeof s === 'string' ? s.replace(/−/g, '-').trim() : s;
  }

  /** สร้าง query string จาก object (ข้ามค่า null/undefined/'') — ใช้กับ filter + cursor pagination */
  function qs(params) {
    if (!params) return '';
    const parts = [];
    Object.keys(params).forEach((k) => {
      const v = params[k];
      if (v !== undefined && v !== null && v !== '') {
        parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
      }
    });
    return parts.length ? ('?' + parts.join('&')) : '';
  }

  /** core fetch — แนบ Authorization, จัดการ JSON/FormData, โยน ApiError เมื่อ !ok */
  async function req(path, opts) {
    opts = opts || {};
    const method = opts.method || 'GET';
    const auth = opts.auth !== false; // ค่าเริ่มต้น = แนบ token
    const headers = Object.assign({}, opts.headers);
    if (auth && getToken()) headers['Authorization'] = 'Bearer ' + getToken();

    let payload;
    if (opts.form) {
      payload = opts.form; // FormData: ปล่อยให้ browser ตั้ง Content-Type + boundary เอง
    } else if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(opts.body);
    }

    let res;
    try {
      res = await fetch(getBase() + path, { method, headers, body: payload });
    } catch (e) {
      throw new ApiError(0, { error: 'network_error', message: String(e) });
    }

    let data = null;
    const ct = res.headers.get('content-type') || '';
    if (ct.indexOf('application/json') !== -1) {
      data = await res.json().catch(() => null);
    }
    if (!res.ok) {
      // token หมดอายุ/ไม่ถูกต้อง -> เคลียร์ออกเพื่อให้ผู้ใช้ login ใหม่
      if (res.status === 401) logout();
      throw new ApiError(res.status, data);
    }
    return data;
  }

  // ---- health check / online state ----
  let _online = null;
  async function ping() {
    try {
      const r = await fetch(getBase() + '/health', { method: 'GET' });
      _online = r.ok;
    } catch {
      _online = false;
    }
    return _online;
  }
  const online = () => _online;

  // ---- geolocation (browser + fallback กรุงเทพฯ) ----
  const BANGKOK = { lat: 13.7563, lng: 100.5018 };
  function getLocation(timeoutMs) {
    timeoutMs = timeoutMs || 6000;
    return new Promise((resolve) => {
      if (!global.navigator || !navigator.geolocation) {
        return resolve(Object.assign({ fallback: true }, BANGKOK));
      }
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      const timer = setTimeout(() => finish(Object.assign({ fallback: true }, BANGKOK)), timeoutMs);
      navigator.geolocation.getCurrentPosition(
        (pos) => { clearTimeout(timer); finish({ lat: pos.coords.latitude, lng: pos.coords.longitude, fallback: false }); },
        () => { clearTimeout(timer); finish(Object.assign({ fallback: true }, BANGKOK)); },
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 }
      );
    });
  }

  // ---- endpoint wrappers ----
  const API = {
    ApiError, getBase, getToken, getUid, isAuthed, logout, ping, online, getLocation, normBlood, BANGKOK,

    auth: {
      otpRequest: (phone) => req('/auth/otp/request', { method: 'POST', auth: false, body: { phone } }),
      otpVerify: async (phone, code) => {
        const r = await req('/auth/otp/verify', { method: 'POST', auth: false, body: { phone, code } });
        if (r && r.token) { setToken(r.token); setUid(r.user_id); }
        return r;
      },
      me: () => req('/auth/me'),
      deviceToken: (token, platform) => req('/auth/device-token', { method: 'POST', body: { token, platform } }),
    },

    pets: {
      list: () => req('/pets'),
      create: (p) => req('/pets', { method: 'POST', body: p }),
      get: (id) => req('/pets/' + encodeURIComponent(id)),
      patch: (id, p) => req('/pets/' + encodeURIComponent(id), { method: 'PATCH', body: p }),
      donor: (id, d) => req('/pets/' + encodeURIComponent(id) + '/donor', { method: 'PUT', body: d }),
      location: (lat, lng) => req('/pets/location', { method: 'POST', body: { lat, lng } }),
    },

    vaccines: {
      scan: (petId, file) => {
        const fd = new FormData();
        fd.append('image', file);
        return req('/pets/' + encodeURIComponent(petId) + '/vaccines/scan', { method: 'POST', form: fd });
      },
      list: (petId, pending) => req('/pets/' + encodeURIComponent(petId) + '/vaccines' + (pending ? '?pending=1' : '')),
      add: (petId, v) => req('/pets/' + encodeURIComponent(petId) + '/vaccines', { method: 'POST', body: v }),
      confirm: (id, patch) => req('/vaccines/' + encodeURIComponent(id) + '/confirm', { method: 'PATCH', body: patch || {} }),
      remove: (id) => req('/vaccines/' + encodeURIComponent(id), { method: 'DELETE' }),
    },

    sos: {
      create: (p) => req('/sos', { method: 'POST', body: p }),
      get: (id) => req('/sos/' + encodeURIComponent(id)),
      mine: () => req('/sos'),
      inbox: () => req('/sos/inbox/alerts'),
      respond: (matchId, response) => req('/sos/match/' + encodeURIComponent(matchId) + '/respond', { method: 'POST', body: { response } }),
      cancel: (id, status) => req('/sos/' + encodeURIComponent(id) + '/cancel', { method: 'POST', body: { status } }),
    },

    clinics: {
      nearby: (lat, lng, radius, open24) =>
        req('/clinics/nearby?lat=' + lat + '&lng=' + lng + '&radius=' + (radius || 20) + (open24 ? '&open24=1' : ''), { auth: false }),
      all: () => req('/clinics', { auth: false }),
    },

    master: {
      bloodTypes: (species) => req('/master/blood-types' + (species ? '?species=' + encodeURIComponent(species) : ''), { auth: false }),
    },

    /* -------- Marketplace / Ads (SPEC-ads.md) -------- */
    ads: {
      // GET /ads/categories — public
      categories: () => req('/ads/categories', { auth: false }),
      // GET /ads — public; params: q, category, min_price, max_price, condition, species, province, sort, limit, cursor
      list: (params) => req('/ads' + qs(params), { auth: false }),
      // GET /ads/:id — public (increment view_count)
      get: (id) => req('/ads/' + encodeURIComponent(id), { auth: false }),
      // POST /ads — auth
      create: (b) => req('/ads', { method: 'POST', body: b }),
      // POST /ads/:id/images — multipart field `image`
      uploadImage: (id, file) => {
        const fd = new FormData();
        fd.append('image', file);
        return req('/ads/' + encodeURIComponent(id) + '/images', { method: 'POST', form: fd });
      },
      // PATCH /ads/:id — partial (รวม status:'sold', renew:true)
      patch: (id, b) => req('/ads/' + encodeURIComponent(id), { method: 'PATCH', body: b }),
      deleteImage: (id, imageId) => req('/ads/' + encodeURIComponent(id) + '/images/' + encodeURIComponent(imageId), { method: 'DELETE' }),
      remove: (id) => req('/ads/' + encodeURIComponent(id), { method: 'DELETE' }),
      // POST /ads/:id/report — { reason, detail? }
      report: (id, b) => req('/ads/' + encodeURIComponent(id) + '/report', { method: 'POST', body: b }),
    },

    /* -------- Owner Diary (SPEC-diary.md) — owner-only -------- */
    diary: {
      // GET /diary — params: pet_id, tag, from, to, q, limit, cursor
      list: (params) => req('/diary' + qs(params)),
      get: (id) => req('/diary/' + encodeURIComponent(id)),
      // POST /diary — { body, title?, pet_id?, mood?, tags?, entry_date? }
      create: (b) => req('/diary', { method: 'POST', body: b }),
      patch: (id, b) => req('/diary/' + encodeURIComponent(id), { method: 'PATCH', body: b }),
      uploadMedia: (id, file) => {
        const fd = new FormData();
        fd.append('image', file);
        return req('/diary/' + encodeURIComponent(id) + '/media', { method: 'POST', form: fd });
      },
      deleteMedia: (id, mediaId) => req('/diary/' + encodeURIComponent(id) + '/media/' + encodeURIComponent(mediaId), { method: 'DELETE' }),
      remove: (id) => req('/diary/' + encodeURIComponent(id), { method: 'DELETE' }),
    },

    /* -------- Social Feed (SPEC-social.md) -------- */
    social: {
      // GET /feed — timeline; params: limit, cursor
      feed: (params) => req('/feed' + qs(params)),
      getPost: (id) => req('/posts/' + encodeURIComponent(id)),
      // POST /posts — { body?, pet_id?, visibility? }
      createPost: (b) => req('/posts', { method: 'POST', body: b }),
      patchPost: (id, b) => req('/posts/' + encodeURIComponent(id), { method: 'PATCH', body: b }),
      deletePost: (id) => req('/posts/' + encodeURIComponent(id), { method: 'DELETE' }),
      uploadPostMedia: (id, file) => {
        const fd = new FormData();
        fd.append('image', file);
        return req('/posts/' + encodeURIComponent(id) + '/media', { method: 'POST', form: fd });
      },
      like: (id) => req('/posts/' + encodeURIComponent(id) + '/like', { method: 'POST' }),
      unlike: (id) => req('/posts/' + encodeURIComponent(id) + '/like', { method: 'DELETE' }),
      // POST /posts/:id/share — { body?, visibility? }
      share: (id, b) => req('/posts/' + encodeURIComponent(id) + '/share', { method: 'POST', body: b || {} }),
      comments: (id, params) => req('/posts/' + encodeURIComponent(id) + '/comments' + qs(params)),
      addComment: (id, b) => req('/posts/' + encodeURIComponent(id) + '/comments', { method: 'POST', body: b }),
      deleteComment: (commentId) => req('/comments/' + encodeURIComponent(commentId), { method: 'DELETE' }),
      reportPost: (id, b) => req('/posts/' + encodeURIComponent(id) + '/report', { method: 'POST', body: b }),
      // Stories
      stories: () => req('/stories'),
      // POST /stories — multipart: image + caption?, pet_id?, visibility?
      createStory: (file, fields) => {
        const fd = new FormData();
        fd.append('image', file);
        if (fields) Object.keys(fields).forEach((k) => { if (fields[k] != null) fd.append(k, fields[k]); });
        return req('/stories', { method: 'POST', form: fd });
      },
      deleteStory: (id) => req('/stories/' + encodeURIComponent(id), { method: 'DELETE' }),
      viewStory: (id) => req('/stories/' + encodeURIComponent(id) + '/view', { method: 'POST' }),
      // Friends
      friends: (status) => req('/friends' + (status ? ('?status=' + encodeURIComponent(status)) : '')),
      friendRequest: (userId) => req('/friends/' + encodeURIComponent(userId) + '/request', { method: 'POST' }),
      friendUpdate: (userId, action) => req('/friends/' + encodeURIComponent(userId), { method: 'PATCH', body: { action } }),
      friendRemove: (userId) => req('/friends/' + encodeURIComponent(userId), { method: 'DELETE' }),
    },

    /* -------- Media (R2 key -> URL) — GET /media/:key เป็นเฟสถัดไป (SPEC-overview §2.2) -------- */
    media: {
      // แปลง object key ที่เก็บใน DB เป็น URL สำหรับ <img>; ยังไม่มี endpoint จริง -> คืน '' ถ้าไม่มี key
      url: (key) => (key ? (getBase() + '/media/' + encodeURIComponent(key)) : ''),
    },
  };

  global.API = API;
})(window);
