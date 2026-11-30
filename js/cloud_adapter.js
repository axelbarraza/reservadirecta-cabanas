/* ==========================================================================
   ReservaDirecta Cabañas — Multi-Tenant URL Codec + Supabase REST / Offline Adapter
   ========================================================================== */
(function (root, factory) {
  const DataModels =
    typeof module === 'object' && module.exports
      ? require('./data_models.js')
      : root.RD && root.RD.DataModels;
  const api = factory(DataModels);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.RD = root.RD || {};
  root.RD.CloudAdapter = api;
})(typeof window !== 'undefined' ? window : globalThis, function (DataModels) {
  'use strict';

  const STORAGE_PREFIX = 'rd_v1_';

  function decodeBase64UrlToString(b64url) {
    if (!b64url) return '';
    let base64 = String(b64url).replace(/-/g, '+').replace(/_/g, '/').trim();
    const pad = base64.length % 4;
    if (pad === 2) base64 += '==';
    else if (pad === 3) base64 += '=';
    else if (pad === 1) throw new Error('Base64URL inválido');

    if (typeof Buffer !== 'undefined' && typeof atob === 'undefined') {
      return Buffer.from(base64, 'base64').toString('utf8');
    }
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8').decode(bytes);
    }
    let escaped = '';
    for (let i = 0; i < bytes.length; i += 1) {
      escaped += '%' + ('00' + bytes[i].toString(16)).slice(-2);
    }
    return decodeURIComponent(escaped);
  }

  function encodeStringToBase64Url(str) {
    let base64 = '';
    if (typeof Buffer !== 'undefined' && typeof btoa === 'undefined') {
      base64 = Buffer.from(String(str), 'utf8').toString('base64');
    } else if (typeof TextEncoder !== 'undefined') {
      const bytes = new TextEncoder().encode(String(str));
      let binary = '';
      for (let i = 0; i < bytes.length; i += 1) {
        binary += String.fromCharCode(bytes[i]);
      }
      base64 = btoa(binary);
    } else {
      base64 = btoa(unescape(encodeURIComponent(String(str))));
    }
    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeConfigParam(cfgRaw) {
    if (!cfgRaw) return null;
    try {
      const jsonStr = decodeBase64UrlToString(cfgRaw);
      const parsed = JSON.parse(jsonStr);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function encodeConfigParam(cfgObj) {
    return encodeStringToBase64Url(JSON.stringify(cfgObj || {}));
  }

  function parseQueryParams(searchStr) {
    const rawSearch =
      typeof searchStr === 'string'
        ? searchStr
        : typeof window !== 'undefined' && window.location
        ? window.location.search
        : '';

    const params = new URLSearchParams(rawSearch);
    const n = (params.get('n') || '').trim();
    const c = (params.get('c') || '').trim();
    const wa = (params.get('wa') || '').replace(/[^\d+]/g, '').trim();
    const alias = (params.get('alias') || '').trim();
    const curRaw = (params.get('cur') || '').trim().toUpperCase();
    const cur = DataModels.CURRENCY_CONFIG[curRaw] ? curRaw : '';
    const lic = (params.get('lic') || '').trim();
    const cfgRaw = (params.get('cfg') || '').trim();
    const cfg = decodeConfigParam(cfgRaw);
    const sbUrl = (params.get('sb_url') || '').trim().replace(/\/+$/, '');
    const sbKey = (params.get('sb_key') || '').trim();
    const view = (params.get('view') || '').trim().toLowerCase();
    const code = (params.get('code') || '').trim().toUpperCase();
    const email = (params.get('email') || '').trim().toLowerCase();

    return {
      n,
      c,
      wa,
      alias,
      cur,
      lic,
      cfgRaw,
      cfg,
      sbUrl,
      sbKey,
      view,
      code,
      email
    };
  }

  function getTenantSlug(urlParams) {
    if (urlParams && urlParams.n) {
      return DataModels.slugify(urlParams.n);
    }
    return 'cabanas-del-lago';
  }

  function storageKey(slug) {
    return `${STORAGE_PREFIX}${slug}_state`;
  }

  function sbStorageKey(slug) {
    return `${STORAGE_PREFIX}${slug}_sb`;
  }

  function safeLocalStorageGet(key) {
    return DataModels.safeStorageGet(key);
  }

  function safeLocalStorageSet(key, val) {
    return DataModels.safeStorageSet(key, val);
  }

  function applyOnboardingParamsToState(baseState, urlParams, options) {
    const state = JSON.parse(JSON.stringify(baseState));
    const opts = options || {};
    const isFresh = Boolean(opts.isFresh);
    const cfgChanged = Boolean(opts.cfgChanged);

    if (!urlParams) return state;

    if (urlParams.n) {
      state.complex.name = urlParams.n;
      state.complex.slug = DataModels.slugify(urlParams.n);
    }
    if (urlParams.c) state.complex.city = urlParams.c;
    if (urlParams.wa) state.complex.whatsapp = urlParams.wa.replace(/^\+/, '');
    if (urlParams.alias) state.complex.alias = urlParams.alias;
    if (urlParams.cur) {
      const oldCurrency = state.complex.currency;
      state.complex.currency = urlParams.cur;
      if (isFresh && oldCurrency !== urlParams.cur) {
        state.complex.extras = DataModels.createDefaultExtras(urlParams.cur);
      }
    }
    if (urlParams.lic) {
      state.complex.licenseToken = urlParams.lic;
    }

    const cfg = urlParams.cfg;
    if (cfg && (isFresh || cfgChanged)) {
      if (typeof cfg.depositPct === 'number' && cfg.depositPct >= 0 && cfg.depositPct <= 100) {
        state.complex.depositPct = cfg.depositPct;
      }
      if (typeof cfg.checkInTime === 'string' && cfg.checkInTime.trim()) {
        state.complex.checkInTime = cfg.checkInTime.trim();
      }
      if (typeof cfg.checkOutTime === 'string' && cfg.checkOutTime.trim()) {
        state.complex.checkOutTime = cfg.checkOutTime.trim();
      }
      if (typeof cfg.petsAllowed === 'boolean') {
        state.complex.petsAllowed = cfg.petsAllowed;
        if (!cfg.petsAllowed && !cfg.petsPolicy) {
          state.complex.petsPolicy = 'Por tranquilidad de los huéspedes, en este complejo no se admiten mascotas.';
        }
      }
      if (typeof cfg.mapsUrl === 'string' && cfg.mapsUrl.trim()) {
        state.complex.mapsUrl = DataModels.sanitizeUrl(cfg.mapsUrl, state.complex.mapsUrl);
      }
      if (typeof cfg.reviewsUrl === 'string' && cfg.reviewsUrl.trim()) {
        state.complex.reviewsUrl = DataModels.sanitizeUrl(cfg.reviewsUrl, state.complex.reviewsUrl);
      }
      if (typeof cfg.tagline === 'string' && cfg.tagline.trim()) {
        state.complex.tagline = cfg.tagline.trim();
      }
      if (typeof cfg.accountHolder === 'string' && cfg.accountHolder.trim()) {
        state.complex.accountHolder = cfg.accountHolder.trim();
      }
      if (typeof cfg.wifiInfo === 'string' && cfg.wifiInfo.trim()) {
        state.complex.wifiInfo = cfg.wifiInfo.trim();
      }
      if (typeof cfg.parkingInfo === 'string' && cfg.parkingInfo.trim()) {
        state.complex.parkingInfo = cfg.parkingInfo.trim();
      }
      if (typeof cfg.grillRules === 'string' && cfg.grillRules.trim()) {
        state.complex.grillRules = cfg.grillRules.trim();
      }
      if (typeof cfg.cancelPolicy === 'string' && cfg.cancelPolicy.trim()) {
        state.complex.cancelPolicy = cfg.cancelPolicy.trim();
      }
      if (typeof cfg.petsPolicy === 'string' && cfg.petsPolicy.trim()) {
        state.complex.petsPolicy = cfg.petsPolicy.trim();
      }
      if (typeof cfg.pendingBlocksDates === 'boolean') {
        state.complex.pendingBlocksDates = cfg.pendingBlocksDates;
      }
      if (typeof cfg.directSavingsPct === 'number' && cfg.directSavingsPct >= 0 && cfg.directSavingsPct <= 50) {
        state.complex.directSavingsPct = cfg.directSavingsPct;
      }

      // Regenerate or scale units when unitsCount or baseRate comes from onboarding cfg
      const hasCustomUnitsArray = Array.isArray(cfg.units) && cfg.units.length > 0;
      if (hasCustomUnitsArray) {
        state.units = cfg.units.map((u, idx) => ({
          id: u.id || DataModels.generateId('unit'),
          name: String(u.name || `Cabaña ${idx + 1}`),
          subtitle: String(u.subtitle || ''),
          maxGuests: Math.max(1, Number(u.maxGuests) || 2),
          areaSqm: Math.max(15, Number(u.areaSqm) || 45),
          beds: String(u.beds || ''),
          baseRate: Math.max(0, Number(u.baseRate) || 95000),
          photoUrl: DataModels.sanitizeUrl(u.photoUrl, DataModels.DEFAULT_PHOTO_URLS.arrayan),
          amenities: Array.isArray(u.amenities) ? u.amenities : [],
          description: String(u.description || ''),
          active: u.active !== false,
          sortOrder: idx
        }));
      } else if (cfg.unitsCount || cfg.baseRate) {
        const anchorRate = Number(cfg.baseRate) > 0 ? Number(cfg.baseRate) : (state.units[0] ? state.units[0].baseRate : 95000);
        const targetCount = Number(cfg.unitsCount) > 0 ? Number(cfg.unitsCount) : state.units.length;
        state.units = DataModels.createDefaultUnits(anchorRate, targetCount);

        // Keep demo bookings & blocks consistent with current units
        const validUnitIds = new Set(state.units.map((u) => u.id));
        state.bookings = state.bookings.filter((b) => validUnitIds.has(b.unitId));
        state.blockedDates = state.blockedDates.filter((d) => validUnitIds.has(d.unitId));
      }

      if (Array.isArray(cfg.extras) && cfg.extras.length > 0) {
        state.complex.extras = cfg.extras;
      }
      if (cfg.seasons && typeof cfg.seasons === 'object') {
        state.complex.seasons = Object.assign({}, state.complex.seasons, cfg.seasons);
      }
    }

    if (urlParams.cfgRaw) {
      state.meta = state.meta || {};
      state.meta.appliedCfgHash = urlParams.cfgRaw;
    }

    return state;
  }

  function loadLocalState(urlParams) {
    const slug = getTenantSlug(urlParams);
    const raw = safeLocalStorageGet(storageKey(slug));
    if (!raw) {
      const fresh = DataModels.createDefaultState();
      fresh.complex.slug = slug;
      const initialized = applyOnboardingParamsToState(fresh, urlParams, { isFresh: true, cfgChanged: true });
      saveLocalState(initialized);
      return initialized;
    }

    try {
      const parsed = JSON.parse(raw);
      DataModels.migrateLegacyPhotoUrls(parsed);
      const prevCfgHash = parsed && parsed.meta ? parsed.meta.appliedCfgHash : '';
      const cfgChanged = Boolean(urlParams && urlParams.cfgRaw && urlParams.cfgRaw !== prevCfgHash);
      const merged = applyOnboardingParamsToState(parsed, urlParams, { isFresh: false, cfgChanged });
      if (cfgChanged) saveLocalState(merged);
      return merged;
    } catch (_) {
      const fallback = DataModels.createDefaultState();
      fallback.complex.slug = slug;
      return applyOnboardingParamsToState(fallback, urlParams, { isFresh: true, cfgChanged: true });
    }
  }

  function loadStateBySlug(slug, userProfile) {
    const cleanSlug = DataModels.slugify(slug || 'cabanas-del-lago');
    const raw = safeLocalStorageGet(storageKey(cleanSlug));
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        DataModels.migrateLegacyPhotoUrls(parsed);
        if (parsed && parsed.complex) {
          parsed.complex.slug = cleanSlug;
          return parsed;
        }
      } catch (_) {}
    }
    const created = DataModels.createWorkspaceStateForUser(
      Object.assign({}, userProfile || {}, { tenantSlug: cleanSlug })
    );
    saveLocalState(created);
    return created;
  }

  function saveLocalState(state) {
    if (!state || !state.complex) return false;
    const slug = state.complex.slug || 'cabanas-del-lago';
    return safeLocalStorageSet(storageKey(slug), JSON.stringify(state));
  }

  function getSupabaseCredentials(slug, urlParams) {
    if (urlParams && urlParams.sbUrl && urlParams.sbKey) {
      const creds = { sbUrl: urlParams.sbUrl, sbKey: urlParams.sbKey, source: 'url' };
      safeLocalStorageSet(sbStorageKey(slug), JSON.stringify({ sbUrl: creds.sbUrl, sbKey: creds.sbKey }));
      return creds;
    }
    const storedRaw = safeLocalStorageGet(sbStorageKey(slug));
    if (storedRaw) {
      try {
        const parsed = JSON.parse(storedRaw);
        if (parsed && parsed.sbUrl && parsed.sbKey) {
          return {
            sbUrl: String(parsed.sbUrl).replace(/\/+$/, ''),
            sbKey: String(parsed.sbKey).trim(),
            source: 'local'
          };
        }
      } catch (_) {
        // ignore
      }
    }
    return { sbUrl: '', sbKey: '', source: 'none' };
  }

  function saveSupabaseCredentials(slug, sbUrl, sbKey) {
    const cleanUrl = String(sbUrl || '').trim().replace(/\/+$/, '');
    const cleanKey = String(sbKey || '').trim();
    if (!cleanUrl || !cleanKey) {
      DataModels.safeStorageRemove(sbStorageKey(slug));
      return { sbUrl: '', sbKey: '', source: 'none' };
    }
    safeLocalStorageSet(sbStorageKey(slug), JSON.stringify({ sbUrl: cleanUrl, sbKey: cleanKey }));
    return { sbUrl: cleanUrl, sbKey: cleanKey, source: 'local' };
  }

  function createCloudClient(creds) {
    const isEnabled = Boolean(creds && creds.sbUrl && creds.sbKey && creds.sbUrl.startsWith('http'));

    async function restFetch(path, options) {
      if (!isEnabled) {
        return { ok: false, offline: true, data: null, error: 'Sin credenciales Supabase' };
      }
      const opts = options || {};
      const url = `${creds.sbUrl}/rest/v1/${path}`;
      const headers = Object.assign(
        {
          apikey: creds.sbKey,
          Authorization: `Bearer ${creds.sbKey}`,
          'Content-Type': 'application/json'
        },
        opts.headers || {}
      );

      try {
        const res = await fetch(url, {
          method: opts.method || 'GET',
          headers,
          body: opts.body ? JSON.stringify(opts.body) : undefined
        });
        const text = await res.text();
        let data = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch (_) {
          data = text;
        }
        if (!res.ok) {
          return { ok: false, status: res.status, data, error: (data && data.message) || `HTTP ${res.status}` };
        }
        return { ok: true, status: res.status, data };
      } catch (err) {
        return { ok: false, offline: true, data: null, error: err && err.message ? err.message : 'Error de red' };
      }
    }

    function complexToRow(complex) {
      return {
        slug: complex.slug,
        name: complex.name,
        city: complex.city,
        whatsapp: complex.whatsapp,
        alias: complex.alias,
        currency: complex.currency,
        license_token: complex.licenseToken || '',
        config: {
          tagline: complex.tagline,
          accountHolder: complex.accountHolder,
          depositPct: complex.depositPct,
          directSavingsPct: complex.directSavingsPct,
          checkInTime: complex.checkInTime,
          checkOutTime: complex.checkOutTime,
          petsAllowed: complex.petsAllowed,
          petsPolicy: complex.petsPolicy,
          parkingInfo: complex.parkingInfo,
          wifiInfo: complex.wifiInfo,
          grillRules: complex.grillRules,
          cancelPolicy: complex.cancelPolicy,
          mapsUrl: complex.mapsUrl,
          reviewsUrl: complex.reviewsUrl,
          pendingBlocksDates: complex.pendingBlocksDates,
          ownerPin: complex.ownerPin,
          heroPhotoUrl: complex.heroPhotoUrl,
          seasons: complex.seasons,
          extras: complex.extras
        }
      };
    }

    function rowToComplex(row, fallbackComplex) {
      const cfg = (row && row.config) || {};
      return Object.assign({}, fallbackComplex, {
        slug: row.slug || fallbackComplex.slug,
        name: row.name || fallbackComplex.name,
        city: row.city != null ? row.city : fallbackComplex.city,
        whatsapp: row.whatsapp != null ? row.whatsapp : fallbackComplex.whatsapp,
        alias: row.alias != null ? row.alias : fallbackComplex.alias,
        currency: row.currency || fallbackComplex.currency,
        licenseToken: row.license_token != null ? row.license_token : fallbackComplex.licenseToken,
        tagline: cfg.tagline != null ? cfg.tagline : fallbackComplex.tagline,
        accountHolder: cfg.accountHolder != null ? cfg.accountHolder : fallbackComplex.accountHolder,
        depositPct: typeof cfg.depositPct === 'number' ? cfg.depositPct : fallbackComplex.depositPct,
        directSavingsPct: typeof cfg.directSavingsPct === 'number' ? cfg.directSavingsPct : fallbackComplex.directSavingsPct,
        checkInTime: cfg.checkInTime || fallbackComplex.checkInTime,
        checkOutTime: cfg.checkOutTime || fallbackComplex.checkOutTime,
        petsAllowed: typeof cfg.petsAllowed === 'boolean' ? cfg.petsAllowed : fallbackComplex.petsAllowed,
        petsPolicy: cfg.petsPolicy || fallbackComplex.petsPolicy,
        parkingInfo: cfg.parkingInfo || fallbackComplex.parkingInfo,
        wifiInfo: cfg.wifiInfo || fallbackComplex.wifiInfo,
        grillRules: cfg.grillRules || fallbackComplex.grillRules,
        cancelPolicy: cfg.cancelPolicy || fallbackComplex.cancelPolicy,
        mapsUrl: cfg.mapsUrl || fallbackComplex.mapsUrl,
        reviewsUrl: cfg.reviewsUrl || fallbackComplex.reviewsUrl,
        pendingBlocksDates: typeof cfg.pendingBlocksDates === 'boolean' ? cfg.pendingBlocksDates : fallbackComplex.pendingBlocksDates,
        ownerPin: cfg.ownerPin || fallbackComplex.ownerPin,
        heroPhotoUrl: cfg.heroPhotoUrl || fallbackComplex.heroPhotoUrl,
        seasons: cfg.seasons || fallbackComplex.seasons,
        extras: Array.isArray(cfg.extras) ? cfg.extras : fallbackComplex.extras
      });
    }

    function unitToRow(slug, u, idx) {
      return {
        id: u.id,
        complex_slug: slug,
        name: u.name,
        subtitle: u.subtitle || '',
        max_guests: Number(u.maxGuests) || 2,
        area_sqm: Number(u.areaSqm) || 45,
        beds: u.beds || '',
        base_rate: Number(u.baseRate) || 0,
        photo_url: u.photoUrl || '',
        amenities: Array.isArray(u.amenities) ? u.amenities : [],
        description: u.description || '',
        active: u.active !== false,
        sort_order: typeof u.sortOrder === 'number' ? u.sortOrder : idx
      };
    }

    function rowToUnit(row) {
      return {
        id: row.id,
        name: row.name,
        subtitle: row.subtitle || '',
        maxGuests: Number(row.max_guests) || 2,
        areaSqm: Number(row.area_sqm) || 45,
        beds: row.beds || '',
        baseRate: Number(row.base_rate) || 0,
        photoUrl: row.photo_url || '',
        amenities: Array.isArray(row.amenities) ? row.amenities : [],
        description: row.description || '',
        active: row.active !== false,
        sortOrder: Number(row.sort_order) || 0
      };
    }

    function bookingToRow(slug, b) {
      return {
        id: b.id,
        complex_slug: slug,
        code: b.code,
        unit_id: b.unitId,
        guest_name: b.guestName,
        guest_whatsapp: b.guestWhatsapp || '',
        guest_email: b.guestEmail || '',
        guests_count: Number(b.guestsCount) || 1,
        check_in: b.checkIn,
        check_out: b.checkOut,
        nights: Number(b.nights) || 1,
        extras: Array.isArray(b.extras) ? b.extras : [],
        total_amount: Number(b.totalAmount) || 0,
        deposit_amount: Number(b.depositAmount) || 0,
        status: b.status || 'pending_deposit',
        notes: b.notes || '',
        checkin_completed: Boolean(b.checkinCompleted),
        created_at: b.createdAt || new Date().toISOString()
      };
    }

    function rowToBooking(row) {
      return {
        id: row.id,
        code: row.code,
        unitId: row.unit_id,
        guestName: row.guest_name,
        guestWhatsapp: row.guest_whatsapp || '',
        guestEmail: row.guest_email || '',
        guestsCount: Number(row.guests_count) || 1,
        checkIn: String(row.check_in).slice(0, 10),
        checkOut: String(row.check_out).slice(0, 10),
        nights: Number(row.nights) || 1,
        extras: Array.isArray(row.extras) ? row.extras : [],
        totalAmount: Number(row.total_amount) || 0,
        depositAmount: Number(row.deposit_amount) || 0,
        status: row.status || 'pending_deposit',
        notes: row.notes || '',
        checkinCompleted: Boolean(row.checkin_completed),
        createdAt: row.created_at || new Date().toISOString()
      };
    }

    function blockedToRow(slug, item) {
      return {
        id: item.id || DataModels.generateId('blk'),
        complex_slug: slug,
        unit_id: item.unitId,
        date_iso: item.date,
        reason: item.reason || 'Bloqueo propietario',
        source: item.source || 'manual'
      };
    }

    function rowToBlocked(row) {
      return {
        id: row.id,
        unitId: row.unit_id,
        date: String(row.date_iso).slice(0, 10),
        reason: row.reason || 'Bloqueo propietario',
        source: row.source || 'manual'
      };
    }

    function checkinToRow(slug, chk) {
      return {
        id: chk.id || DataModels.generateId('chk'),
        complex_slug: slug,
        booking_code: chk.bookingCode,
        unit_id: chk.unitId || '',
        guest_name: chk.guestName,
        document_id: chk.documentId,
        eta: chk.eta || '15:00',
        vehicle_plate: chk.vehiclePlate || '',
        companions_notes: chk.companionsNotes || '',
        created_at: chk.createdAt || new Date().toISOString()
      };
    }

    function rowToCheckin(row) {
      return {
        id: row.id,
        bookingCode: row.booking_code,
        unitId: row.unit_id || '',
        guestName: row.guest_name,
        documentId: row.document_id,
        eta: row.eta || '15:00',
        vehiclePlate: row.vehicle_plate || '',
        companionsNotes: row.companions_notes || '',
        createdAt: row.created_at || new Date().toISOString()
      };
    }

    async function pullState(localState) {
      if (!isEnabled) return { ok: false, mode: 'local', state: localState };
      const slug = encodeURIComponent(localState.complex.slug);

      const resComplex = await restFetch(`complexes?slug=eq.${slug}&select=*`);
      if (!resComplex.ok) {
        return { ok: false, mode: 'offline_fallback', error: resComplex.error, state: localState };
      }

      // First time tenant in Supabase -> bootstrap initial local state upward
      if (!Array.isArray(resComplex.data) || resComplex.data.length === 0) {
        const pushRes = await pushFullState(localState);
        return {
          ok: pushRes.ok,
          mode: pushRes.ok ? 'supabase' : 'offline_fallback',
          error: pushRes.error,
          state: localState
        };
      }

      const [resUnits, resBookings, resBlocked, resCheckins] = await Promise.all([
        restFetch(`units?complex_slug=eq.${slug}&order=sort_order.asc&select=*`),
        restFetch(`bookings?complex_slug=eq.${slug}&order=created_at.desc&select=*`),
        restFetch(`blocked_dates?complex_slug=eq.${slug}&order=date_iso.asc&select=*`),
        restFetch(`checkins?complex_slug=eq.${slug}&order=created_at.desc&select=*`)
      ]);

      const nextState = JSON.parse(JSON.stringify(localState));
      nextState.complex = rowToComplex(resComplex.data[0], localState.complex);
      if (resUnits.ok && Array.isArray(resUnits.data) && resUnits.data.length > 0) {
        nextState.units = resUnits.data.map(rowToUnit);
      }
      if (resBookings.ok && Array.isArray(resBookings.data)) {
        nextState.bookings = resBookings.data.map(rowToBooking);
      }
      if (resBlocked.ok && Array.isArray(resBlocked.data)) {
        nextState.blockedDates = resBlocked.data.map(rowToBlocked);
      }
      if (resCheckins.ok && Array.isArray(resCheckins.data)) {
        nextState.checkins = resCheckins.data.map(rowToCheckin);
      }

      saveLocalState(nextState);
      return { ok: true, mode: 'supabase', state: nextState };
    }

    async function pushFullState(state) {
      if (!isEnabled) return { ok: false, mode: 'local' };
      const slug = state.complex.slug;

      const r1 = await restFetch('complexes?on_conflict=slug', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: [complexToRow(state.complex)]
      });
      if (!r1.ok) return r1;

      if (state.units.length > 0) {
        const r2 = await restFetch('units?on_conflict=complex_slug,id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: state.units.map((u, idx) => unitToRow(slug, u, idx))
        });
        if (!r2.ok) return r2;
      }

      if (state.bookings.length > 0) {
        const r3 = await restFetch('bookings?on_conflict=complex_slug,id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: state.bookings.map((b) => bookingToRow(slug, b))
        });
        if (!r3.ok) return r3;
      }

      if (state.blockedDates.length > 0) {
        const r4 = await restFetch('blocked_dates?on_conflict=complex_slug,unit_id,date_iso', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: state.blockedDates.map((d) => blockedToRow(slug, d))
        });
        if (!r4.ok) return r4;
      }

      if (state.checkins.length > 0) {
        const r5 = await restFetch('checkins?on_conflict=complex_slug,id', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: state.checkins.map((c) => checkinToRow(slug, c))
        });
        if (!r5.ok) return r5;
      }

      return { ok: true, mode: 'supabase' };
    }

    async function syncComplex(state) {
      if (!isEnabled) return { ok: false, mode: 'local' };
      return restFetch('complexes?on_conflict=slug', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: [complexToRow(state.complex)]
      });
    }

    async function syncUnits(slug, units) {
      if (!isEnabled || !units.length) return { ok: false, mode: 'local' };
      return restFetch('units?on_conflict=complex_slug,id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: units.map((u, idx) => unitToRow(slug, u, idx))
      });
    }

    async function deleteUnitRemote(slug, unitId) {
      if (!isEnabled) return { ok: false, mode: 'local' };
      return restFetch(
        `units?complex_slug=eq.${encodeURIComponent(slug)}&id=eq.${encodeURIComponent(unitId)}`,
        { method: 'DELETE' }
      );
    }

    async function upsertBooking(slug, booking) {
      if (!isEnabled) return { ok: false, mode: 'local' };
      return restFetch('bookings?on_conflict=complex_slug,id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: [bookingToRow(slug, booking)]
      });
    }

    async function deleteBookingRemote(slug, bookingId) {
      if (!isEnabled) return { ok: false, mode: 'local' };
      return restFetch(
        `bookings?complex_slug=eq.${encodeURIComponent(slug)}&id=eq.${encodeURIComponent(bookingId)}`,
        { method: 'DELETE' }
      );
    }

    async function upsertBlockedDates(slug, items) {
      if (!isEnabled || !items.length) return { ok: false, mode: 'local' };
      return restFetch('blocked_dates?on_conflict=complex_slug,unit_id,date_iso', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: items.map((d) => blockedToRow(slug, d))
      });
    }

    async function deleteBlockedDate(slug, unitId, dateIso) {
      if (!isEnabled) return { ok: false, mode: 'local' };
      return restFetch(
        `blocked_dates?complex_slug=eq.${encodeURIComponent(slug)}&unit_id=eq.${encodeURIComponent(unitId)}&date_iso=eq.${encodeURIComponent(dateIso)}`,
        { method: 'DELETE' }
      );
    }

    async function deleteIcalBlockedDates(slug, unitId) {
      if (!isEnabled) return { ok: false, mode: 'local' };
      return restFetch(
        `blocked_dates?complex_slug=eq.${encodeURIComponent(slug)}&unit_id=eq.${encodeURIComponent(unitId)}&source=eq.ical`,
        { method: 'DELETE' }
      );
    }

    async function upsertCheckin(slug, checkin) {
      if (!isEnabled) return { ok: false, mode: 'local' };
      return restFetch('checkins?on_conflict=complex_slug,id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: [checkinToRow(slug, checkin)]
      });
    }

    return {
      isEnabled,
      creds,
      pullState,
      pushFullState,
      syncComplex,
      syncUnits,
      deleteUnitRemote,
      upsertBooking,
      deleteBookingRemote,
      upsertBlockedDates,
      deleteBlockedDate,
      deleteIcalBlockedDates,
      upsertCheckin
    };
  }

  function buildShareUrl(state, creds, options) {
    const opts = options || {};
    const baseHref =
      typeof window !== 'undefined' && window.location
        ? `${window.location.origin}${window.location.pathname}`
        : 'https://tu-dominio.netlify.app/';
    const c = state.complex;
    const params = new URLSearchParams();
    params.set('n', c.name);
    if (c.city) params.set('c', c.city);
    if (c.whatsapp) params.set('wa', c.whatsapp);
    if (c.alias) params.set('alias', c.alias);
    if (c.currency) params.set('cur', c.currency);
    if (c.licenseToken) params.set('lic', c.licenseToken);

    const compactCfg = {
      unitsCount: state.units.length,
      baseRate: state.units[0] ? state.units[0].baseRate : 95000,
      depositPct: c.depositPct,
      checkInTime: c.checkInTime,
      checkOutTime: c.checkOutTime,
      petsAllowed: c.petsAllowed,
      mapsUrl: c.mapsUrl || ''
    };
    if (opts.includeFull) {
      compactCfg.tagline = c.tagline;
      compactCfg.accountHolder = c.accountHolder;
      compactCfg.wifiInfo = c.wifiInfo;
      compactCfg.parkingInfo = c.parkingInfo;
      compactCfg.grillRules = c.grillRules;
      compactCfg.cancelPolicy = c.cancelPolicy;
      compactCfg.petsPolicy = c.petsPolicy;
      compactCfg.reviewsUrl = c.reviewsUrl;
      compactCfg.pendingBlocksDates = c.pendingBlocksDates;
      compactCfg.directSavingsPct = c.directSavingsPct;
      compactCfg.units = state.units;
      compactCfg.extras = c.extras;
    }

    params.set('cfg', encodeConfigParam(compactCfg));

    if (opts.includeSupabase && creds && creds.sbUrl && creds.sbKey) {
      params.set('sb_url', creds.sbUrl);
      params.set('sb_key', creds.sbKey);
    }

    return `${baseHref}?${params.toString()}`;
  }

  return {
    decodeBase64UrlToString,
    encodeStringToBase64Url,
    decodeConfigParam,
    encodeConfigParam,
    parseQueryParams,
    getTenantSlug,
    applyOnboardingParamsToState,
    loadLocalState,
    loadStateBySlug,
    saveLocalState,
    getSupabaseCredentials,
    saveSupabaseCredentials,
    createCloudClient,
    buildShareUrl
  };
});
