/* ==========================================================================
   ReservaDirecta Cabañas — Sistema Real de Cuentas, SHA-256 y Equipos
   ========================================================================== */
(function (root, factory) {
  const DataModels =
    typeof module === 'object' && module.exports
      ? require('./data_models.js')
      : root.RD && root.RD.DataModels;
  const CloudAdapter =
    typeof module === 'object' && module.exports
      ? require('./cloud_adapter.js')
      : root.RD && root.RD.CloudAdapter;
  const api = factory(DataModels, CloudAdapter);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.RD = root.RD || {};
  root.RD.AuthManager = api;
})(typeof window !== 'undefined' ? window : globalThis, function (DataModels, CloudAdapter) {
  'use strict';

  const ACCOUNTS_KEY = 'rd_v1_accounts';
  const SESSION_KEY = 'rd_v1_active_session';

  const SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  function utf8ToBytes(str) {
    const s = String(str || '');
    if (typeof TextEncoder !== 'undefined') {
      return Array.from(new TextEncoder().encode(s));
    }
    const bytes = [];
    for (let i = 0; i < s.length; i += 1) {
      let code = s.charCodeAt(i);
      if (code < 0x80) {
        bytes.push(code);
      } else if (code < 0x800) {
        bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else if (code < 0xd800 || code >= 0xe000) {
        bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      } else {
        i += 1;
        code = 0x10000 + (((code & 0x3ff) << 10) | (s.charCodeAt(i) & 0x3ff));
        bytes.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f)
        );
      }
    }
    return bytes;
  }

  function rotr(value, shift) {
    return (value >>> shift) | (value << (32 - shift));
  }

  function sha256Hex(message) {
    const bytes = utf8ToBytes(message);
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while ((bytes.length % 64) !== 56) {
      bytes.push(0);
    }
    const highBits = Math.floor(bitLen / 0x100000000);
    const lowBits = bitLen >>> 0;
    bytes.push(
      (highBits >>> 24) & 0xff, (highBits >>> 16) & 0xff, (highBits >>> 8) & 0xff, highBits & 0xff,
      (lowBits >>> 24) & 0xff, (lowBits >>> 16) & 0xff, (lowBits >>> 8) & 0xff, lowBits & 0xff
    );

    let h0 = 0x6a09e667;
    let h1 = 0xbb67ae85;
    let h2 = 0x3c6ef372;
    let h3 = 0xa54ff53a;
    let h4 = 0x510e527f;
    let h5 = 0x9b05688c;
    let h6 = 0x1f83d9ab;
    let h7 = 0x5be0cd19;

    const w = new Array(64);
    for (let i = 0; i < bytes.length; i += 64) {
      for (let t = 0; t < 16; t += 1) {
        const j = i + t * 4;
        w[t] = ((bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]) >>> 0;
      }
      for (let t = 16; t < 64; t += 1) {
        const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }

      let a = h0;
      let b = h1;
      let c = h2;
      let d = h3;
      let e = h4;
      let f = h5;
      let g = h6;
      let h = h7;

      for (let t = 0; t < 64; t += 1) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ ((~e) & g);
        const temp1 = (h + S1 + ch + SHA256_K[t] + w[t]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) >>> 0;

        h = g;
        g = f;
        f = e;
        e = (d + temp1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (temp1 + temp2) >>> 0;
      }

      h0 = (h0 + a) >>> 0;
      h1 = (h1 + b) >>> 0;
      h2 = (h2 + c) >>> 0;
      h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0;
      h5 = (h5 + f) >>> 0;
      h6 = (h6 + g) >>> 0;
      h7 = (h7 + h) >>> 0;
    }

    return [h0, h1, h2, h3, h4, h5, h6, h7]
      .map((n) => ('00000000' + n.toString(16)).slice(-8))
      .join('');
  }

  function generateSalt() {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const arr = new Uint8Array(12);
      crypto.getRandomValues(arr);
      return Array.from(arr, (b) => ('00' + b.toString(16)).slice(-2)).join('');
    }
    return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 12)}`;
  }

  function hashPassword(password, salt) {
    return sha256Hex(`${salt}:${String(password || '')}`);
  }

  function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  }

  function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizeEmail(email));
  }

  function readAccounts() {
    const raw = DataModels.safeStorageGet(ACCOUNTS_KEY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function writeAccounts(list) {
    DataModels.safeStorageSet(ACCOUNTS_KEY, JSON.stringify(list || []));
  }

  function getSession() {
    const raw = DataModels.safeStorageGet(SESSION_KEY);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return parsed && parsed.userId && parsed.tenantSlug ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function setSession(user) {
    if (!user) {
      DataModels.safeStorageRemove(SESSION_KEY);
      return null;
    }
    const session = {
      userId: user.id,
      name: user.name,
      email: user.email,
      role: user.role || 'owner',
      tenantSlug: user.tenantSlug,
      complexName: user.complexName || '',
      loggedInAt: new Date().toISOString()
    };
    DataModels.safeStorageSet(SESSION_KEY, JSON.stringify(session));
    return session;
  }

  function logout() {
    DataModels.safeStorageRemove(SESSION_KEY);
  }

  function allocateTenantSlug(complexName, existingAccounts) {
    const base = DataModels.slugify(complexName || 'mi-complejo');
    const used = new Set((existingAccounts || []).map((a) => a.tenantSlug));
    used.add('cabanas-del-lago');
    if (!used.has(base)) return base;
    for (let i = 0; i < 30; i += 1) {
      const suffix = Math.random().toString(36).slice(2, 6);
      const candidate = `${base}-${suffix}`;
      if (!used.has(candidate)) return candidate;
    }
    return `${base}-${Date.now().toString(36).slice(-4)}`;
  }

  async function supabaseAuthSignup(email, password, metadata, creds) {
    if (!creds || !creds.sbUrl || !creds.sbKey || typeof fetch === 'undefined') return null;
    try {
      const res = await fetch(`${creds.sbUrl}/auth/v1/signup`, {
        method: 'POST',
        headers: {
          apikey: creds.sbKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          email,
          password,
          data: metadata || {}
        })
      });
      return res.ok ? await res.json() : null;
    } catch (_) {
      return null;
    }
  }

  async function supabaseAuthLogin(email, password, creds) {
    if (!creds || !creds.sbUrl || !creds.sbKey || typeof fetch === 'undefined') return null;
    try {
      const res = await fetch(`${creds.sbUrl}/auth/v1/token?grant_type=password`, {
        method: 'POST',
        headers: {
          apikey: creds.sbKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ email, password })
      });
      return res.ok ? await res.json() : null;
    } catch (_) {
      return null;
    }
  }

  async function syncAppUserToSupabase(user, creds) {
    if (!creds || !creds.sbUrl || !creds.sbKey || typeof fetch === 'undefined') return false;
    try {
      const res = await fetch(`${creds.sbUrl}/rest/v1/app_users?on_conflict=email`, {
        method: 'POST',
        headers: {
          apikey: creds.sbKey,
          Authorization: `Bearer ${creds.sbKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal'
        },
        body: JSON.stringify([
          {
            id: user.id,
            complex_slug: user.tenantSlug,
            name: user.name,
            email: user.email,
            role: user.role,
            password_hash: user.passwordHash,
            salt: user.salt,
            active: user.active !== false
          }
        ])
      });
      return res.ok;
    } catch (_) {
      return false;
    }
  }

  async function fetchAppUserFromSupabase(email, creds) {
    if (!creds || !creds.sbUrl || !creds.sbKey || typeof fetch === 'undefined') return null;
    try {
      const res = await fetch(
        `${creds.sbUrl}/rest/v1/app_users?email=eq.${encodeURIComponent(email)}&select=*`,
        {
          headers: {
            apikey: creds.sbKey,
            Authorization: `Bearer ${creds.sbKey}`
          }
        }
      );
      if (!res.ok) return null;
      const rows = await res.json();
      if (!Array.isArray(rows) || rows.length === 0) return null;
      const r = rows[0];
      return {
        id: r.id,
        name: r.name,
        email: normalizeEmail(r.email),
        role: r.role || 'owner',
        salt: r.salt,
        passwordHash: r.password_hash,
        tenantSlug: r.complex_slug,
        complexName: r.complex_slug,
        active: r.active !== false,
        createdAt: r.created_at
      };
    } catch (_) {
      return null;
    }
  }

  function registerAccount(payload, cloudCreds) {
    const p = payload || {};
    const name = String(p.name || '').trim();
    const email = normalizeEmail(p.email);
    const password = String(p.password || '');
    const complexName = String(p.complexName || '').trim();
    const city = String(p.city || 'Patagonia').trim();
    const whatsapp = String(p.whatsapp || '').replace(/[^\d]/g, '').trim();

    if (!name) return { ok: false, error: 'Ingresá tu nombre completo.' };
    if (!isValidEmail(email)) return { ok: false, error: 'Ingresá un correo electrónico válido.' };
    if (password.length < 6) {
      return { ok: false, error: 'La contraseña debe tener al menos 6 caracteres.' };
    }
    if (!complexName) return { ok: false, error: 'Ingresá el nombre de tu complejo o cabañas.' };

    const accounts = readAccounts();
    if (accounts.some((a) => normalizeEmail(a.email) === email)) {
      return { ok: false, error: 'Ya existe una cuenta registrada con ese correo.' };
    }

    const salt = generateSalt();
    const passwordHash = hashPassword(password, salt);
    const tenantSlug = allocateTenantSlug(complexName, accounts);

    const user = {
      id: DataModels.generateId('usr'),
      name,
      email,
      role: 'owner',
      salt,
      passwordHash,
      tenantSlug,
      complexName,
      city,
      whatsapp,
      active: true,
      createdAt: new Date().toISOString()
    };

    accounts.push(user);
    writeAccounts(accounts);

    // Initialize isolated complex workspace immediately
    const workspaceState = CloudAdapter.loadStateBySlug(tenantSlug, {
      tenantSlug,
      complexName,
      city,
      whatsapp,
      name
    });

    const session = setSession(user);

    if (cloudCreds && cloudCreds.sbUrl && cloudCreds.sbKey) {
      supabaseAuthSignup(email, password, { name, tenantSlug, complexName }, cloudCreds);
      const client = CloudAdapter.createCloudClient(cloudCreds);
      client.pushFullState(workspaceState).then(() => {
        syncAppUserToSupabase(user, cloudCreds);
      });
    }

    return { ok: true, user, session, state: workspaceState };
  }

  async function loginAccount(payload, cloudCreds) {
    const p = payload || {};
    const email = normalizeEmail(p.email);
    const password = String(p.password || '');

    if (!isValidEmail(email) || !password) {
      return { ok: false, error: 'Completá tu correo y contraseña.' };
    }

    const accounts = readAccounts();
    let user = accounts.find((a) => normalizeEmail(a.email) === email);

    if (!user && cloudCreds && cloudCreds.sbUrl && cloudCreds.sbKey) {
      const remoteUser = await fetchAppUserFromSupabase(email, cloudCreds);
      if (remoteUser) {
        user = remoteUser;
        accounts.push(remoteUser);
        writeAccounts(accounts);
      }
    }

    if (!user) {
      return { ok: false, error: 'No encontramos una cuenta con ese correo.' };
    }
    if (user.active === false) {
      return { ok: false, error: 'Esta cuenta de usuario fue desactivada por el propietario.' };
    }

    const expectedHash = hashPassword(password, user.salt);
    if (expectedHash !== user.passwordHash) {
      return { ok: false, error: 'Contraseña incorrecta. Verificá e intentá nuevamente.' };
    }

    if (cloudCreds && cloudCreds.sbUrl && cloudCreds.sbKey) {
      supabaseAuthLogin(email, password, cloudCreds);
    }

    const session = setSession(user);
    const workspaceState = CloudAdapter.loadStateBySlug(user.tenantSlug, {
      tenantSlug: user.tenantSlug,
      complexName: user.complexName,
      city: user.city,
      whatsapp: user.whatsapp,
      name: user.name
    });

    return { ok: true, user, session, state: workspaceState };
  }

  function getTeamUsers(tenantSlug) {
    const cleanSlug = DataModels.slugify(tenantSlug || 'cabanas-del-lago');
    return readAccounts()
      .filter((a) => a.tenantSlug === cleanSlug && a.active !== false)
      .map((a) => ({
        id: a.id,
        name: a.name,
        email: a.email,
        role: a.role || 'owner',
        createdAt: a.createdAt
      }));
  }

  function addTeamUser(tenantSlug, payload, cloudCreds) {
    const cleanSlug = DataModels.slugify(tenantSlug || 'cabanas-del-lago');
    const p = payload || {};
    const name = String(p.name || '').trim();
    const email = normalizeEmail(p.email);
    const password = String(p.password || '');
    const role = p.role === 'reception' ? 'reception' : 'owner';

    if (!name) return { ok: false, error: 'Ingresá el nombre del integrante.' };
    if (!isValidEmail(email)) return { ok: false, error: 'Ingresá un correo electrónico válido.' };
    if (password.length < 6) {
      return { ok: false, error: 'La contraseña debe tener al menos 6 caracteres.' };
    }

    const accounts = readAccounts();
    if (accounts.some((a) => normalizeEmail(a.email) === email)) {
      return { ok: false, error: 'Ese correo ya está registrado en el sistema.' };
    }

    const salt = generateSalt();
    const user = {
      id: DataModels.generateId('usr'),
      name,
      email,
      role,
      salt,
      passwordHash: hashPassword(password, salt),
      tenantSlug: cleanSlug,
      complexName: p.complexName || '',
      city: p.city || '',
      whatsapp: p.whatsapp || '',
      active: true,
      createdAt: new Date().toISOString()
    };

    accounts.push(user);
    writeAccounts(accounts);

    if (cloudCreds && cloudCreds.sbUrl && cloudCreds.sbKey) {
      syncAppUserToSupabase(user, cloudCreds);
    }

    return { ok: true, user };
  }

  function removeTeamUser(tenantSlug, targetUserId, activeSessionUserId, cloudCreds) {
    const cleanSlug = DataModels.slugify(tenantSlug || 'cabanas-del-lago');
    if (activeSessionUserId && targetUserId === activeSessionUserId) {
      return { ok: false, error: 'No podés eliminar tu propia sesión activa.' };
    }

    const accounts = readAccounts();
    const tenantUsers = accounts.filter((a) => a.tenantSlug === cleanSlug && a.active !== false);
    const target = tenantUsers.find((a) => a.id === targetUserId);
    if (!target) return { ok: false, error: 'Usuario no encontrado.' };

    const ownersLeft = tenantUsers.filter((a) => a.role === 'owner' && a.id !== targetUserId);
    if (target.role === 'owner' && ownersLeft.length === 0) {
      return { ok: false, error: 'Debe quedar al menos un usuario con rol Dueño.' };
    }

    const updated = accounts.filter((a) => a.id !== targetUserId);
    writeAccounts(updated);

    if (cloudCreds && cloudCreds.sbUrl && cloudCreds.sbKey && typeof fetch !== 'undefined') {
      fetch(
        `${cloudCreds.sbUrl}/rest/v1/app_users?complex_slug=eq.${encodeURIComponent(cleanSlug)}&id=eq.${encodeURIComponent(targetUserId)}`,
        {
          method: 'DELETE',
          headers: {
            apikey: cloudCreds.sbKey,
            Authorization: `Bearer ${cloudCreds.sbKey}`
          }
        }
      ).catch(() => {});
    }

    return { ok: true };
  }

  function renderAuthModal(state, ui, urlParams) {
    if (!ui.authModalOpen) return '';
    const escape = DataModels.escapeHtml;
    const session = ui.currentUser || null;
    const activeTab = ui.authTab === 'register' ? 'register' : 'login';
    const prefillEmail = ui.authDraftEmail || (urlParams && urlParams.email) || '';

    if (session) {
      const roleLabel = session.role === 'reception' ? 'Recepción' : 'Dueño';
      const initials = String(session.name || 'U')
        .split(' ')
        .map((s) => s[0])
        .slice(0, 2)
        .join('')
        .toUpperCase();

      return `
        <div class="modal-backdrop" id="auth-modal" role="dialog" aria-modal="true" aria-label="Cuenta y acceso" data-action="close-auth-backdrop">
          <div class="modal-card auth-modal-card">
            <div class="modal-head">
              <div>
                <span class="section-eyebrow">Sesión Activa</span>
                <h3>Cuenta & Acceso</h3>
              </div>
              <button type="button" class="modal-close" data-action="close-auth-modal" aria-label="Cerrar">✕</button>
            </div>
            <div class="auth-profile-box">
              <div class="auth-avatar" aria-hidden="true">${escape(initials)}</div>
              <div>
                <strong>${escape(session.name)}</strong>
                <span class="auth-email mono">${escape(session.email)}</span>
                <span class="auth-role-pill">${escape(roleLabel)} · ${escape(state.complex.name)}</span>
              </div>
            </div>
            <div class="auth-modal-actions">
              <button type="button" class="btn btn-primary btn-full" data-action="auth-go-owner">
                Ir al Panel Dueño
              </button>
              <button type="button" class="btn btn-outline btn-full" data-action="auth-logout">
                Cerrar Sesión
              </button>
            </div>
          </div>
        </div>
      `;
    }

    return `
      <div class="modal-backdrop" id="auth-modal" role="dialog" aria-modal="true" aria-label="Cuenta y acceso" data-action="close-auth-backdrop">
        <div class="modal-card auth-modal-card">
          <div class="modal-head">
            <div>
              <span class="section-eyebrow">Propietarios & Equipo</span>
              <h3>Cuenta & Acceso</h3>
            </div>
            <button type="button" class="modal-close" data-action="close-auth-modal" aria-label="Cerrar">✕</button>
          </div>

          <div class="auth-tabs" role="tablist">
            <button
              type="button"
              class="auth-tab-btn ${activeTab === 'login' ? 'is-active' : ''}"
              data-action="switch-auth-tab"
              data-tab="login"
            >Ingresar</button>
            <button
              type="button"
              class="auth-tab-btn ${activeTab === 'register' ? 'is-active' : ''}"
              data-action="switch-auth-tab"
              data-tab="register"
            >Crear Cuenta</button>
          </div>

          ${
            ui.authError
              ? `<p class="auth-error" role="alert">${escape(ui.authError)}</p>`
              : ''
          }

          ${
            activeTab === 'login'
              ? `
            <form class="auth-form" data-action="auth-login-submit">
              <label class="field">
                <span>Correo electrónico *</span>
                <input type="email" name="email" required value="${escape(prefillEmail)}" placeholder="propietario@micomplejo.com" autocomplete="email" />
              </label>
              <label class="field">
                <span>Contraseña *</span>
                <input type="password" name="password" required minlength="6" placeholder="••••••••" autocomplete="current-password" />
              </label>
              <button type="submit" class="btn btn-primary btn-full">Ingresar a mi Complejo</button>
            </form>
          `
              : `
            <form class="auth-form" data-action="auth-register-submit">
              <div class="form-grid-2">
                <label class="field">
                  <span>Tu Nombre *</span>
                  <input type="text" name="name" required placeholder="Ej. Laura Gómez" autocomplete="name" />
                </label>
                <label class="field">
                  <span>Correo electrónico *</span>
                  <input type="email" name="email" required value="${escape(prefillEmail)}" placeholder="laura@complejo.com" autocomplete="email" />
                </label>
              </div>
              <div class="form-grid-2">
                <label class="field">
                  <span>Nombre del Complejo *</span>
                  <input type="text" name="complexName" required placeholder="Ej. Cabañas Los Alerces" />
                </label>
                <label class="field">
                  <span>Ciudad / Destino</span>
                  <input type="text" name="city" placeholder="Ej. Villa La Angostura" />
                </label>
              </div>
              <div class="form-grid-2">
                <label class="field">
                  <span>WhatsApp</span>
                  <input type="tel" name="whatsapp" placeholder="+54 9 2944 001122" />
                </label>
                <label class="field">
                  <span>Contraseña (mín. 6) *</span>
                  <input type="password" name="password" required minlength="6" placeholder="Mínimo 6 caracteres" autocomplete="new-password" />
                </label>
              </div>
              <button type="submit" class="btn btn-primary btn-full">Crear Cuenta y Abrir Panel</button>
            </form>
          `
          }

          <div class="auth-demo-divider">
            <span>o probá la demo sin registrarte</span>
          </div>
          <button type="button" class="btn btn-outline btn-full" data-action="auth-demo-owner">
            Acceso Demo Dueño (PIN 1234)
          </button>
        </div>
      </div>
    `;
  }

  return {
    sha256Hex,
    generateSalt,
    hashPassword,
    normalizeEmail,
    isValidEmail,
    getSession,
    setSession,
    logout,
    registerAccount,
    loginAccount,
    getTeamUsers,
    addTeamUser,
    removeTeamUser,
    renderAuthModal
  };
});
