/* =========================================================
   طبقة البيانات — Firebase (Firestore + تسجيل الدخول بجوجل)
   بتشتغل على Firestore لو FIREBASE_CONFIG متظبط،
   وبترجع لوضع محلي (على المتصفح) لو المشروع لسه مش متعمل.
   ========================================================= */
const Data = (function () {

  const LS_FLATS = 'aqar_demo_flats';
  const LS_LEADS = 'aqar_demo_leads';
  const LS_PW = 'aqar_admin_pw';

  const FB = window.FIREBASE_CONFIG || null;
  const API = String(window.API_URL || '').trim();
  let app = null, db = null, auth = null;
  if (FB && FB.apiKey && FB.projectId && window.firebase) {
    try {
      app = firebase.initializeApp(FB);
      db = firebase.firestore();
      auth = firebase.auth();
    } catch (e) { console.warn('firebase init failed', e); db = null; auth = null; }
  }

  function isLive() { return !!(db && auth); }
  function apiMode() { return !!API; }
  function hasSheet() { return apiMode(); }
  function currentUser() { return (auth && auth.currentUser) ? auth.currentUser : null; }

  /* ---------- سيرفر Apps Script ---------- */
  function apiUrl(action) {
    return API + (API.indexOf('?') > -1 ? '&' : '?') + 'action=' + encodeURIComponent(action);
  }

  async function apiCall(action, payload) {
    const opts = payload
      ? { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ action: action }, payload)) }
      : { method: 'GET' };
    let res;
    try { res = await fetch(apiUrl(action), opts); } catch (e) { throw new Error('مش قادر أوصل للسيرفر — اتأكد من الإنترنت'); }
    const text = await res.text();
    let j = null;
    try { j = JSON.parse(text); } catch (e) { throw new Error('رد غير متوقع من السيرفر'); }
    if (j && j.ok === false) {
      const msg = String(j.error || 'خطأ');
      const err = new Error(msg === 'wrong' ? 'كلمة السر غلط' : msg === 'wrong-current' ? 'كلمة السر الحالية غلط' : msg);
      if (msg === 'first-run') err.code = 'first-run';
      throw err;
    }
    return j || {};
  }

  function rowObj(r) {
    if (!r || typeof r !== 'object') return {};
    let o = {};
    if (typeof r.json === 'string' && r.json) { try { o = JSON.parse(r.json) || {}; } catch (e) { o = {}; } }
    else o = Object.assign({}, r);
    if (r.id && !o.id) o.id = r.id;
    return o;
  }

  function driveImg(u) {
    if (typeof u !== 'string' || !u) return u;
    if (u.indexOf('drive.google.com') === -1) return u;
    const m = u.match(/id=([A-Za-z0-9_\-]+)/);
    return m ? ('https://lh3.googleusercontent.com/d/' + m[1]) : u;
  }

  async function uploadPhotoData(dataUrl, name) {
    const j = await apiCall('uploadPhoto', { dataUrl: dataUrl, name: name || 'photo.jpg' });
    if (!j.url) throw new Error('الصورة مترفعتش — جرّب صورة أصغر');
    return j.url;
  }

  function demoFlats() {
    const saved = Store.get(LS_FLATS, null);
    if (saved && Array.isArray(saved)) return saved.map(normalizeFlat);
    return (window.DEMO_FLATS || []).map(normalizeFlat);
  }

  /* ---------- hash ---------- */
  function fallbackHash(text) {
    let h1 = 0x811c9dc5, h2 = 0xc2b2ae35;
    for (let i = 0; i < text.length; i++) {
      h1 = (h1 ^ text.charCodeAt(i)) * 0x01000193 >>> 0;
      h2 = (h2 ^ (text.charCodeAt(i) + i)) * 0x85ebca6b >>> 0;
    }
    return 'fb' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
  }

  async function sha256Hex(text) {
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      try {
        const buf = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
        return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
      } catch (e) { }
    }
    return fallbackHash(text);
  }

  function demoPw() {
    const v = Store.get(LS_PW, null);
    return v && v.hash ? v : null;
  }

  /* ---------- الصور: مضغوطة وبتتحفظ في Firestore ---------- */
  async function storePhoto(dataUrl) {
    const h = await sha256Hex(dataUrl);
    const id = 'p' + h.slice(0, 40);
    const ref = db.collection('photos').doc(id);
    const snap = await ref.get();
    if (!snap.exists) await ref.set({ dataUrl: dataUrl, created: new Date().toISOString() });
    return 'fb:' + id;
  }

  async function photoSrc(v) {
    if (typeof v !== 'string' || !v) return '';
    if (v.indexOf('fb:') !== 0) return v;
    try {
      const snap = await db.collection('photos').doc(v.slice(3)).get();
      const d = snap.data();
      return d && d.dataUrl ? d.dataUrl : '';
    } catch (e) { return ''; }
  }

  async function resolveImages(list) {
    const out = [];
    for (const v of list) { const s = await photoSrc(v); if (s) out.push(s); }
    return out;
  }

  /* ---------- قراءة ---------- */
  async function loadFlats(opts) {
    opts = opts || {};
    if (apiMode()) {
      const j = await apiCall('flats');
      const rows = (Array.isArray(j.flats) ? j.flats : []).map(rowObj);
      const flats = rows.map(normalizeFlat).map(function (f) {
        if (Array.isArray(f.images)) f.images = f.images.map(driveImg);
        return f;
      });
      return { flats: flats, source: 'apps-script' };
    }
    if (isLive()) {
      try {
        const snap = await db.collection('units').get();
        const rows = [];
        snap.forEach(doc => { const d = doc.data() || {}; d.id = d.id || doc.id; rows.push(d); });
        rows.sort((a, b) => String(b.created || '').localeCompare(String(a.created || '')));
        const flats = [];
        for (const raw of rows) {
          const f = normalizeFlat(raw);
          if (Array.isArray(f.images) && f.images.length) f.images = await resolveImages(f.images);
          flats.push(f);
        }
        return { flats: flats, source: 'firestore' };
      } catch (e) {
        console.warn('firestore read failed', e);
      }
    }
    return { flats: demoFlats(), source: 'demo' };
  }

  async function authState() {
    if (apiMode()) {
      const j = await apiCall('authState');
      return { configured: !!j.configured };
    }
    if (isLive()) {
      try {
        const snap = await db.collection('settings').doc('admin').get();
        return { configured: !!(snap.exists && snap.data() && snap.data().hash) };
      } catch (e) { return { configured: true }; }
    }
    return { configured: !!demoPw() };
  }

  async function idToken() {
    const u = currentUser();
    if (!u) return '';
    try { return await u.getIdToken(); } catch (e) { return ''; }
  }

  function needGoogle() {
    const e = new Error('سجل الدخول بحساب جوجل الأول');
    e.code = 'need-google';
    return e;
  }

  async function setPassword(password, current, token) {
    if (apiMode()) {
      const j = await apiCall('setPassword', { password: password, current: current || '' });
      return { token: j.token || ('api-' + Date.now()) };
    }
    if (isLive()) {
      if (!currentUser()) throw needGoogle();
      const ref = db.collection('settings').doc('admin');
      const snap = await ref.get();
      const cur = snap.exists ? snap.data() : null;
      if (cur && cur.hash) {
        if (await sha256Hex(cur.salt + '|' + (current || '')) !== cur.hash) throw new Error('كلمة السر الحالية غلط');
      }
      const salt = Math.random().toString(36).slice(2) + Date.now().toString(36);
      await ref.set({ salt: salt, hash: await sha256Hex(salt + '|' + password), updated: new Date().toISOString() }, { merge: true });
      return { token: await idToken() };
    }
    const existing = demoPw();
    if (existing) {
      const salt = existing.salt;
      if (await sha256Hex(salt + '|' + (current || '')) !== existing.hash) throw new Error('كلمة السر الحالية غلط');
    }
    const salt = Math.random().toString(36).slice(2) + Date.now().toString(36);
    Store.set(LS_PW, { salt: salt, hash: await sha256Hex(salt + '|' + password) });
    return { token: 'demo-' + Date.now() };
  }

  /* ---------- دخول الأدمن ---------- */
  async function login(password) {
    if (apiMode()) {
      const j = await apiCall('login', { password: password });
      return j.token || ('api-' + Date.now());
    }
    if (isLive()) {
      if (!currentUser()) throw needGoogle();
      const snap = await db.collection('settings').doc('admin').get();
      const d = snap.exists ? snap.data() : null;
      if (!d || !d.hash) { const e = new Error('first-run'); e.code = 'first-run'; throw e; }
      if (await sha256Hex(d.salt + '|' + password) !== d.hash) throw new Error('كلمة السر غلط');
      return await idToken();
    }
    const existing = demoPw();
    if (!existing) { const e = new Error('first-run'); e.code = 'first-run'; throw e; }
    if (await sha256Hex(existing.salt + '|' + password) !== existing.hash) throw new Error('كلمة السر غلط');
    return 'demo-' + Date.now();
  }

  /* ---------- كتابة ---------- */
  async function saveFlat(flat, token) {
    if (apiMode()) {
      const id = String(flat.id || '').trim();
      if (!id) throw new Error('كود الوحدة مطلوب');
      const rec = Object.assign({}, flat, { id: id });
      if (Array.isArray(rec.images)) {
        const saved = [];
        for (const im of rec.images) {
          if (typeof im !== 'string' || !im) continue;
          if (im.indexOf('data:') === 0) saved.push(await uploadPhotoData(im));
          else saved.push(im);
        }
        rec.images = saved;
      }
      const j = await apiCall('saveFlat', { flat: rec });
      return normalizeFlat(j.flat || rec);
    }
    if (isLive()) {
      if (!currentUser()) throw needGoogle();
      const id = String(flat.id || '').trim();
      if (!id) throw new Error('كود الوحدة مطلوب');
      const rec = Object.assign({}, flat, { id: id });
      if (Array.isArray(rec.images)) {
        const saved = [];
        for (const im of rec.images) {
          if (typeof im !== 'string' || !im) continue;
          if (im.indexOf('data:') === 0) saved.push(await storePhoto(im));
          else saved.push(im);
        }
        rec.images = saved;
      }
      await db.collection('units').doc(id).set(rec);
      return normalizeFlat(rec);
    }
    const list = demoFlats();
    const idx = list.findIndex(f => f.id === flat.id);
    if (idx > -1) list[idx] = flat; else list.unshift(flat);
    Store.set(LS_FLATS, list);
    return flat;
  }

  async function deleteFlat(id, token) {
    if (apiMode()) {
      await apiCall('deleteFlat', { id: String(id) });
      return true;
    }
    if (isLive()) {
      if (!currentUser()) throw needGoogle();
      await db.collection('units').doc(String(id)).delete();
      return true;
    }
    Store.set(LS_FLATS, demoFlats().filter(f => f.id !== id));
    return true;
  }

  /* ---------- ضغط ورفع الصور ---------- */
  function downscale(file, maxSide) {
    maxSide = maxSide || 1400;
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = reject;
      img.src = url;
    });
  }

  async function uploadPhoto(file, token) {
    const dataUrl = await downscale(file, 1400);
    if (apiMode()) return await uploadPhotoData(dataUrl, file && file.name);
    if (isLive() && !currentUser()) throw needGoogle();
    if (dataUrl.length > 900000) throw new Error('الصورة كبيرة جدًا — جرّب صورة أصغر');
    return dataUrl;
  }

  /* ---------- العملاء ---------- */
  async function addLead(lead) {
    const record = Object.assign({ created: new Date().toISOString() }, lead);
    const u = currentUser();
    if (u) {
      record.uid = u.uid;
      record.email = u.email || '';
      if (!record.name) record.name = u.displayName || '';
    }
    if (apiMode()) {
      try {
        await apiCall('lead', { lead: record });
        return { ok: true, queued: false };
      } catch (e) {
        const q = Store.get('aqar_lead_queue', []);
        q.push(record);
        Store.set('aqar_lead_queue', q);
        return { ok: true, queued: true };
      }
    }
    if (isLive()) {
      try {
        await db.collection('leads').add(record);
        return { ok: true, queued: false };
      } catch (e) {
        const q = Store.get('aqar_lead_queue', []);
        q.push(record);
        Store.set('aqar_lead_queue', q);
        return { ok: true, queued: true };
      }
    }
    const list = Store.get(LS_LEADS, []);
    list.unshift(record);
    Store.set(LS_LEADS, list);
    return { ok: true, queued: false };
  }

  async function loadLeads(token) {
    if (apiMode()) {
      const j = await apiCall('leads');
      return (Array.isArray(j.leads) ? j.leads : []).map(rowObj);
    }
    if (isLive()) {
      if (!currentUser()) throw needGoogle();
      const snap = await db.collection('leads').orderBy('created', 'desc').limit(500).get();
      const out = [];
      snap.forEach(d => { out.push(Object.assign({ id: d.id }, d.data())); });
      return out;
    }
    return Store.get(LS_LEADS, []);
  }

  async function flushLeadQueue() {
    if (apiMode()) {
      const q0 = Store.get('aqar_lead_queue', []);
      if (!q0.length) return;
      const left0 = [];
      for (const lead of q0) { try { await apiCall('lead', { lead: lead }); } catch (e) { left0.push(lead); } }
      Store.set('aqar_lead_queue', left0);
      return;
    }
    if (!isLive()) return;
    const q = Store.get('aqar_lead_queue', []);
    if (!q.length) return;
    const left = [];
    for (const lead of q) {
      try { await db.collection('leads').add(lead); } catch (e) { left.push(lead); }
    }
    Store.set('aqar_lead_queue', left);
  }

  /* ---------- جوجل ---------- */
  async function signInGoogle() {
    if (!isLive()) throw new Error('تسجيل الدخول بجوجل هيتفعّل أول ما مشروع Firebase يشتغل');
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const res = await auth.signInWithPopup(provider);
    return res.user;
  }

  async function signOutGoogle() {
    if (isLive()) { try { await auth.signOut(); } catch (e) { } }
  }

  function onChange(cb) {
    if (!isLive()) return;
    auth.onAuthStateChanged(function (u) { try { cb(u); } catch (e) { } });
  }

  return {
    loadFlats: loadFlats, login: login, authState: authState, setPassword: setPassword,
    saveFlat: saveFlat, deleteFlat: deleteFlat, uploadPhoto: uploadPhoto,
    addLead: addLead, loadLeads: loadLeads, flushLeadQueue: flushLeadQueue,
    isLive: isLive, apiMode: apiMode, hasSheet: hasSheet, demoFlats: demoFlats,
    signInGoogle: signInGoogle, signOutGoogle: signOutGoogle,
    currentUser: currentUser, onChange: onChange
  };
})();
