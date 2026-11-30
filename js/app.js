/* ==========================================================================
   ReservaDirecta Cabañas — Controlador Principal y Store Reactivo
   ========================================================================== */
(function (root) {
  'use strict';

  const { DataModels, CloudAdapter, CalendarEngine, AuthManager, Resort3D, Motion, BookingFlow, OwnerPanel } = root.RD;
  let resort3d = null;

  let urlParams = CloudAdapter.parseQueryParams();
  let activeSession = AuthManager.getSession();
  let state = activeSession
    ? CloudAdapter.loadStateBySlug(activeSession.tenantSlug, {
        tenantSlug: activeSession.tenantSlug,
        complexName: activeSession.complexName,
        name: activeSession.name
      })
    : CloudAdapter.loadLocalState(urlParams);
  let cloudCreds = CloudAdapter.getSupabaseCredentials(state.complex.slug, urlParams);
  let cloudClient = CloudAdapter.createCloudClient(cloudCreds);
  let deferredInstallPrompt = null;

  function loadSessionUnlocked(slug) {
    try {
      return sessionStorage.getItem(`rd_unlocked_${slug}`) === '1';
    } catch (_) {
      return false;
    }
  }

  function saveSessionUnlocked(slug, val) {
    try {
      if (val) sessionStorage.setItem(`rd_unlocked_${slug}`, '1');
      else sessionStorage.removeItem(`rd_unlocked_${slug}`);
    } catch (_) {}
  }

  const firstActiveUnit = (state.units || []).find((u) => u.active !== false) || state.units[0];

  const ui = {
    mode: 'guest', // 'guest' | 'owner'
    guestTab: urlParams.view === 'checkin' ? 'checkin' : 'catalog',
    guestFilter: 0,
    searchCheckIn: '',
    searchCheckOut: '',
    searchGuests: 2,
    selectedUnitId: firstActiveUnit ? firstActiveUnit.id : '',
    calendarMonthOffset: 0,
    checkIn: '',
    checkOut: '',
    selectedExtras: [],
    draftGuestName: '',
    draftGuestWhatsapp: '',
    draftGuestEmail: '',
    draftGuestsCount: 2,
    draftNotes: '',
    lastCreatedBookingId: '',
    checkinLookup: urlParams.code || '',
    lastCreatedCheckinId: '',
    conciergeOpen: false,
    conciergeMessages: [
      {
        role: 'bot',
        text: `¡Hola! Soy el asistente de **${state.complex.name}**. Consultame sobre horarios, mascotas, WiFi, leña/parrilla, seña o cómo llegar.`
      }
    ],
    currentUser: activeSession,
    authModalOpen: false,
    authTab: 'login',
    authError: '',
    authDraftEmail: urlParams.email || '',
    ownerUnlocked: Boolean(activeSession) || loadSessionUnlocked(state.complex.slug),
    pinError: '',
    ownerTab: 'calendar',
    timelineOffset: 0,
    ownerBookingFilter: 'all',
    ownerBookingSearch: '',
    highlightedBookingId: '',
    icalDraftText: '',
    editingUnitId: '',
    demoBannerDismissed: false,
    lightboxUnitId: '',
    lightboxShowSvg: false,
    calcBookingsPerMonth: 8,
    calcAvgBookingValue: firstActiveUnit ? Math.round((Number(firstActiveUnit.baseRate) || 95000) * 3) : 285000,
    syncStatus: cloudClient.isEnabled ? 'connecting' : 'local',
    resortMood: 'dusk',
    toastMessage: '',
    toastType: 'info'
  };

  function switchWorkspace(nextState, session) {
    state = nextState;
    ui.currentUser = session || null;
    cloudCreds = CloudAdapter.getSupabaseCredentials(state.complex.slug, urlParams);
    cloudClient = CloudAdapter.createCloudClient(cloudCreds);
    const activeUnit = (state.units || []).find((u) => u.active !== false) || state.units[0];
    ui.selectedUnitId = activeUnit ? activeUnit.id : '';
    ui.checkIn = '';
    ui.checkOut = '';
    ui.lastCreatedBookingId = '';
    ui.lastCreatedCheckinId = '';
    ui.editingUnitId = '';
    ui.highlightedBookingId = '';
    ui.calcAvgBookingValue = activeUnit ? Math.round((Number(activeUnit.baseRate) || 95000) * 3) : 285000;
    ui.conciergeMessages = [
      {
        role: 'bot',
        text: `¡Hola! Soy el asistente de **${state.complex.name}**. Consultame sobre horarios, mascotas, WiFi, leña/parrilla, seña o cómo llegar.`
      }
    ];
    ui.syncStatus = cloudClient.isEnabled ? 'connecting' : 'local';
  }

  let toastTimer = null;

  function showToast(message, type) {
    ui.toastMessage = message;
    ui.toastType = type || 'info';
    renderToast();
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      ui.toastMessage = '';
      renderToast();
    }, 3600);
  }

  function renderToast() {
    const el = document.getElementById('toast-container');
    if (!el) return;
    if (!ui.toastMessage) {
      el.innerHTML = '';
      return;
    }
    el.innerHTML = `<div class="toast is-${DataModels.escapeHtml(ui.toastType)}" role="status">${DataModels.escapeHtml(ui.toastMessage)}</div>`;
  }

  function persistState() {
    CloudAdapter.saveLocalState(state);
  }

  function ensureValidSelectedUnit() {
    const active = (state.units || []).filter((u) => u.active !== false);
    if (!active.some((u) => u.id === ui.selectedUnitId)) {
      ui.selectedUnitId = active[0] ? active[0].id : '';
      ui.checkIn = '';
      ui.checkOut = '';
    }
  }

  function downloadTextFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 100);
  }

  function copyToClipboard(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => showToast(successMsg || 'Copiado al portapapeles.', 'success'))
        .catch(() => fallbackCopy(text, successMsg));
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(successMsg || 'Copiado al portapapeles.', 'success');
    } catch (_) {
      showToast('No se pudo copiar automáticamente.', 'error');
    }
    ta.remove();
  }

  function renderDemoBanner() {
    const isCustomDemo = Boolean(urlParams.n) && !Boolean(urlParams.lic) && !Boolean(state.complex.licenseToken);
    if (!isCustomDemo || ui.demoBannerDismissed) return '';
    const escape = DataModels.escapeHtml;
    return `
      <div class="demo-personal-banner" role="region" aria-label="Aviso de demo personalizada">
        <div class="demo-banner-inner">
          <span class="demo-banner-copy">
            <span class="demo-banner-dot" aria-hidden="true"></span>
            Demo personalizada para <strong>${escape(state.complex.name)}</strong> · Motor 0% comisión listo para activar
          </span>
          <button
            type="button"
            class="demo-banner-close"
            data-action="dismiss-demo-banner"
            aria-label="Cerrar aviso"
          >✕</button>
        </div>
      </div>
    `;
  }

  function renderHeader() {
    const escape = DataModels.escapeHtml;
    const c = state.complex;
    const isCabinsActive = ui.mode === 'guest' && ui.guestTab !== 'checkin';
    const isCheckinActive = ui.mode === 'guest' && ui.guestTab === 'checkin';
    const isOwnerActive = ui.mode === 'owner';
    const accountBtnLabel =
      ui.mode === 'owner'
        ? 'Cuenta'
        : ui.ownerUnlocked
        ? 'Panel Dueño'
        : 'Cuenta / Dueños';

    return `
      <header class="top-header">
        <div class="header-inner">
          <a href="#top" class="brand-lockup" data-action="go-home">
            <img src="./assets/icon.svg" alt="" class="brand-crest" width="36" height="36" />
            <div class="brand-text">
              <strong class="brand-name">${escape(c.name)}</strong>
              <span class="brand-sub">${escape(c.city || 'Reserva Directa')}</span>
            </div>
          </a>

          <nav class="header-nav" aria-label="Navegación principal">
            <button
              type="button"
              class="nav-pill-btn ${isCabinsActive ? 'is-active' : ''}"
              data-action="nav-cabins"
            >${ui.mode === 'owner' ? 'Vista Huésped' : 'Cabañas'}</button>
            <button
              type="button"
              class="nav-pill-btn ${isCheckinActive ? 'is-active' : ''}"
              data-action="switch-guest-tab"
              data-tab="checkin"
            >Mi Reserva</button>
            <button
              type="button"
              class="nav-pill-btn nav-pill-account ${isOwnerActive ? 'is-active' : ''}"
              data-action="nav-account-or-owner"
            >${escape(accountBtnLabel)}</button>
          </nav>
        </div>
      </header>
    `;
  }

  function renderFooter() {
    const escape = DataModels.escapeHtml;
    const c = state.complex;
    return `
      <footer class="site-footer">
        <div class="footer-inner">
          <div>
            <strong class="footer-brand">${escape(c.name)}</strong>
            <p class="footer-copy">Reservas directas 0% comisión · ${escape(c.city || 'Patagonia')}</p>
          </div>
          <div class="footer-actions">
            ${
              deferredInstallPrompt
                ? `<button type="button" class="btn btn-outline btn-sm" data-action="install-pwa">Instalar App</button>`
                : ''
            }
            ${
              c.mapsUrl
                ? `<a href="${escape(DataModels.sanitizeUrl(c.mapsUrl))}" target="_blank" rel="noopener noreferrer" class="btn-link">Google Maps</a>`
                : ''
            }
            <button type="button" class="btn-link" data-action="open-auth-modal">Cuenta & Propietarios</button>
          </div>
        </div>
      </footer>
    `;
  }

  function mountResort3D() {
    if (resort3d) {
      resort3d.dispose();
      resort3d = null;
    }
    const canvas = document.getElementById('resort-3d-canvas');
    if (!canvas || !Resort3D || !Resort3D.Resort3DEngine) return;

    const todayIso = CalendarEngine.getTodayISO();
    const checkStart = ui.searchCheckIn || todayIso;
    const checkEnd =
      ui.searchCheckOut && CalendarEngine.diffNights(checkStart, ui.searchCheckOut) > 0
        ? ui.searchCheckOut
        : CalendarEngine.addDays(checkStart, 1);

    const availMap = {};
    (state.units || []).forEach((u) => {
      availMap[u.id] = !CalendarEngine.hasConflictInRange(u.id, checkStart, checkEnd, state).conflict;
    });

    resort3d = new Resort3D.Resort3DEngine(canvas, {
      mood: ui.resortMood || 'dusk',
      onSelectUnit: (unitId) => {
        if (unitId && unitId !== ui.selectedUnitId) {
          ui.selectedUnitId = unitId;
          ui.checkIn = '';
          ui.checkOut = '';
          ui.lastCreatedBookingId = '';
          const titleEl = document.querySelector('.r3d-unit-title');
          const subEl = document.querySelector('.r3d-unit-sub');
          const priceEl = document.querySelector('.r3d-price strong');
          const ctaEl = document.querySelector('.resort-3d-hud-card [data-action="select-unit-for-booking"]');
          const picked = state.units.find((u) => u.id === unitId);
          if (picked) {
            if (titleEl) titleEl.textContent = picked.name;
            if (subEl) subEl.textContent = picked.subtitle || '';
            if (priceEl) priceEl.textContent = DataModels.formatCurrency(picked.baseRate, state.complex.currency || 'ARS');
            if (ctaEl) ctaEl.setAttribute('data-unit-id', picked.id);
          }
          if (resort3d) resort3d.syncState(state.units, ui.selectedUnitId, availMap);
        }
      },
    });
    resort3d.syncState(state.units, ui.selectedUnitId, availMap);
  }

  function render() {
    const rootEl = document.getElementById('app-root');
    if (!rootEl) return;

    // Preserve active input focus & caret position across reactive updates
    const activeEl = document.activeElement;
    const preserveId = activeEl && activeEl.id ? activeEl.id : '';
    const preserveAction = activeEl && activeEl.dataset ? activeEl.dataset.action || '' : '';
    const selStart = activeEl && typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null;
    const selEnd = activeEl && typeof activeEl.selectionEnd === 'number' ? activeEl.selectionEnd : null;

    ensureValidSelectedUnit();

    const mainHtml =
      ui.mode === 'owner'
        ? OwnerPanel.renderOwnerView(state, ui, cloudCreds)
        : BookingFlow.renderGuestView(state, ui);

    rootEl.innerHTML = `
      <div id="scroll-progress-bar" aria-hidden="true"></div>
      <div class="app-shell" id="top">
        ${renderHeader()}
        ${renderDemoBanner()}
        <main class="main-container">
          ${mainHtml}
        </main>
        ${renderFooter()}
      </div>
      ${AuthManager.renderAuthModal(state, ui, urlParams)}
      <div id="toast-container" aria-live="polite"></div>
    `;

    renderToast();
    try {
      mountResort3D();
    } catch (err) {
      console.error('mountResort3D error:', err);
    }
    if (Motion && Motion.init) {
      Motion.init();
    }

    // Update page title with complex name
    if (typeof document !== 'undefined') {
      document.title = `${state.complex.name} — Reservas Directas (0% Comisión)`;
    }

    // Restore focus if needed (e.g. live search input)
    if (preserveId || preserveAction) {
      let target = preserveId ? document.getElementById(preserveId) : null;
      if (!target && preserveAction) {
        target = rootEl.querySelector(`[data-action="${CSS.escape(preserveAction)}"]`);
      }
      if (target && typeof target.focus === 'function') {
        target.focus();
        if (selStart !== null && typeof target.setSelectionRange === 'function') {
          try {
            target.setSelectionRange(selStart, selEnd);
          } catch (_) {}
        }
      }
    }

    // Scroll concierge messages to bottom when open
    if (ui.conciergeOpen) {
      const msgBox = document.getElementById('concierge-messages');
      if (msgBox) msgBox.scrollTop = msgBox.scrollHeight;
    }
  }

  async function syncRemotePull() {
    if (!cloudClient.isEnabled) return;
    ui.syncStatus = 'connecting';
    render();
    const res = await cloudClient.pullState(state);
    if (res.ok && res.state) {
      state = res.state;
      ui.syncStatus = 'supabase';
    } else {
      ui.syncStatus = res.mode || 'offline_fallback';
    }
    render();
  }

  function handleCalendarDatePick(dateIso) {
    saveDraftFieldsFromDom();
    const unit = state.units.find((u) => u.id === ui.selectedUnitId);
    if (!unit) return;

    // Reset if both already picked or clicking before/same as checkIn
    if (!ui.checkIn || (ui.checkIn && ui.checkOut) || dateIso <= ui.checkIn) {
      const occ = CalendarEngine.getUnitOccupancyMap(unit.id, state).get(dateIso);
      if (occ && occ.occupied) {
        showToast('Esa noche está ocupada. Elegí otra fecha de entrada.', 'error');
        return;
      }
      ui.checkIn = dateIso;
      ui.checkOut = '';
      ui.lastCreatedBookingId = '';
      render();
      return;
    }

    // Selecting checkOut > checkIn: verify zero conflicts in [checkIn, checkOut)
    const conflict = CalendarEngine.hasConflictInRange(unit.id, ui.checkIn, dateIso, state);
    if (conflict.conflict) {
      showToast(conflict.detail, 'error');
      return;
    }

    ui.checkOut = dateIso;
    ui.lastCreatedBookingId = '';
    render();
  }

  function saveDraftFieldsFromDom() {
    const form = document.getElementById('guest-checkout-form');
    if (!form) return;
    const fd = new FormData(form);
    ui.draftGuestName = String(fd.get('guestName') || '');
    ui.draftGuestWhatsapp = String(fd.get('guestWhatsapp') || '');
    ui.draftGuestEmail = String(fd.get('guestEmail') || '');
    ui.draftGuestsCount = Number(fd.get('guestsCount')) || 2;
    ui.draftNotes = String(fd.get('notes') || '');
  }

  function handleClick(event) {
    const btn = event.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === 'go-home' || action === 'nav-cabins') {
      event.preventDefault();
      ui.mode = 'guest';
      ui.guestTab = 'catalog';
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (action === 'nav-account-or-owner') {
      if (ui.mode === 'owner' || !ui.ownerUnlocked) {
        ui.authModalOpen = true;
        ui.authError = '';
        if (!ui.currentUser) ui.authTab = 'login';
        render();
      } else {
        ui.mode = 'owner';
        ui.pinError = '';
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    if (action === 'open-auth-modal') {
      ui.authModalOpen = true;
      ui.authError = '';
      if (!ui.currentUser) ui.authTab = 'login';
      render();
      return;
    }

    if (action === 'close-auth-modal') {
      ui.authModalOpen = false;
      ui.authError = '';
      render();
      return;
    }

    if (action === 'close-auth-backdrop') {
      if (event.target === btn) {
        ui.authModalOpen = false;
        ui.authError = '';
        render();
      }
      return;
    }

    if (action === 'switch-auth-tab') {
      ui.authTab = btn.dataset.tab === 'register' ? 'register' : 'login';
      ui.authError = '';
      render();
      return;
    }

    if (action === 'auth-go-owner') {
      ui.authModalOpen = false;
      ui.mode = 'owner';
      ui.ownerUnlocked = true;
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (action === 'auth-demo-owner') {
      ui.authModalOpen = false;
      ui.authError = '';
      ui.mode = 'owner';
      ui.pinError = '';
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (action === 'auth-logout') {
      AuthManager.logout();
      saveSessionUnlocked(state.complex.slug, false);
      const demoState = CloudAdapter.loadLocalState(urlParams);
      switchWorkspace(demoState, null);
      ui.ownerUnlocked = false;
      ui.authModalOpen = false;
      ui.authTab = 'login';
      ui.authError = '';
      ui.authDraftEmail = urlParams.email || '';
      ui.mode = 'guest';
      ui.guestTab = 'catalog';
      showToast('Sesión cerrada.', 'info');
      render();
      return;
    }

    if (action === 'reset-catalog-filters') {
      ui.guestFilter = 0;
      ui.searchCheckIn = '';
      ui.searchCheckOut = '';
      render();
      return;
    }

    if (action === 'switch-mode') {
      ui.mode = btn.dataset.mode === 'owner' ? 'owner' : 'guest';
      ui.pinError = '';
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (action === 'switch-guest-tab') {
      ui.mode = 'guest';
      ui.guestTab = btn.dataset.tab === 'checkin' ? 'checkin' : 'catalog';
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (action === 'scroll-to-booking') {
      const target = document.getElementById('booking-workspace');
      if (target) {
        event.preventDefault();
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }

    if (action === 'set-guest-filter') {
      ui.guestFilter = Number(btn.dataset.guests) || 0;
      render();
      return;
    }

    if (action === 'select-unit-for-booking') {
      const unitId = btn.dataset.unitId;
      if (unitId && unitId !== ui.selectedUnitId) {
        ui.selectedUnitId = unitId;
        ui.checkIn = '';
        ui.checkOut = '';
        ui.lastCreatedBookingId = '';
        render();
      }
      if (btn.closest('.cabin-card') || btn.dataset.scroll === '1') {
        const ws = document.getElementById('booking-workspace');
        if (ws) ws.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }

    if (action === 'set-3d-mood') {
      const m = btn.dataset.mood || 'dusk';
      ui.resortMood = m;
      document.querySelectorAll('.mood-btn[data-mood]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.mood === m);
      });
      if (resort3d) resort3d.setMood(m);
      return;
    }

    if (action === 'reset-3d-view') {
      if (resort3d) resort3d.resetOverview();
      return;
    }

    if (action === 'cal-prev-month') {
      ui.calendarMonthOffset = Math.max(0, ui.calendarMonthOffset - 1);
      render();
      return;
    }

    if (action === 'cal-next-month') {
      ui.calendarMonthOffset = Math.min(18, ui.calendarMonthOffset + 1);
      render();
      return;
    }

    if (action === 'pick-calendar-date') {
      handleCalendarDatePick(btn.dataset.date);
      return;
    }

    if (action === 'clear-dates' || action === 'new-guest-booking') {
      ui.checkIn = '';
      ui.checkOut = '';
      ui.lastCreatedBookingId = '';
      render();
      return;
    }

    if (action === 'copy-text') {
      copyToClipboard(btn.dataset.copy || '', 'Alias copiado listo para transferir.');
      return;
    }

    if (action === 'open-checkin-with-code') {
      ui.guestTab = 'checkin';
      ui.checkinLookup = btn.dataset.code || '';
      ui.lastCreatedCheckinId = '';
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (action === 'dismiss-demo-banner') {
      ui.demoBannerDismissed = true;
      render();
      return;
    }

    if (action === 'open-cabin-lightbox') {
      ui.lightboxUnitId = btn.dataset.unitId || '';
      ui.lightboxShowSvg = false;
      render();
      return;
    }

    if (action === 'close-cabin-lightbox') {
      ui.lightboxUnitId = '';
      render();
      return;
    }

    if (action === 'close-cabin-lightbox-backdrop') {
      if (event.target === btn) {
        ui.lightboxUnitId = '';
        render();
      }
      return;
    }

    if (action === 'set-lightbox-mode') {
      ui.lightboxShowSvg = btn.dataset.svg === '1';
      render();
      return;
    }

    if (action === 'select-unit-from-lightbox') {
      const unitId = btn.dataset.unitId;
      ui.lightboxUnitId = '';
      if (unitId && unitId !== ui.selectedUnitId) {
        ui.selectedUnitId = unitId;
        ui.checkIn = '';
        ui.checkOut = '';
        ui.lastCreatedBookingId = '';
      }
      render();
      const ws = document.getElementById('booking-workspace');
      if (ws) ws.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    if (action === 'download-booking-voucher') {
      const bk = state.bookings.find((b) => b.id === btn.dataset.bookingId);
      if (!bk) return;
      const unit = state.units.find((u) => u.id === bk.unitId);
      const htmlDoc = BookingFlow.buildBookingVoucherHtml(bk, unit, state.complex);
      downloadTextFile(`Voucher_${bk.code}.html`, htmlDoc, 'text/html;charset=utf-8');
      showToast(`Voucher_${bk.code}.html descargado.`, 'success');
      return;
    }

    if (action === 'download-guest-ics') {
      const bk = state.bookings.find((b) => b.id === btn.dataset.bookingId);
      if (!bk) return;
      const unit = state.units.find((u) => u.id === bk.unitId);
      const ics = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//ReservaDirecta Cabanas//Guest//ES',
        'BEGIN:VEVENT',
        `UID:guest-${bk.code}@reservadirecta`,
        `DTSTART;VALUE=DATE:${bk.checkIn.replace(/-/g, '')}`,
        `DTEND;VALUE=DATE:${bk.checkOut.replace(/-/g, '')}`,
        `SUMMARY:Estadía ${state.complex.name} - ${unit ? unit.name : bk.unitId} (${bk.code})`,
        `DESCRIPTION:Check-In ${state.complex.checkInTime} hs | Check-Out ${state.complex.checkOutTime} hs`,
        'END:VEVENT',
        'END:VCALENDAR'
      ].join('\r\n');
      downloadTextFile(`reserva-${bk.code}.ics`, ics, 'text/calendar;charset=utf-8');
      showToast('Evento .ics descargado.', 'success');
      return;
    }

    if (action === 'fill-demo-checkin-code') {
      ui.checkinLookup = 'RD-7R2K';
      render();
      return;
    }

    if (action === 'reset-checkin-form') {
      ui.lastCreatedCheckinId = '';
      ui.checkinLookup = '';
      render();
      return;
    }

    if (action === 'toggle-concierge') {
      ui.conciergeOpen = !ui.conciergeOpen;
      render();
      return;
    }

    if (action === 'ask-concierge-chip') {
      const q = btn.dataset.q || '';
      const reply = BookingFlow.buildConciergeReply(q, state);
      ui.conciergeMessages.push({ role: 'user', text: q }, { role: 'bot', text: reply });
      render();
      return;
    }

    // === OWNER ACTIONS ===
    if (action === 'lock-owner-pin') {
      ui.ownerUnlocked = false;
      saveSessionUnlocked(state.complex.slug, false);
      render();
      return;
    }

    if (action === 'switch-owner-tab') {
      ui.ownerTab = btn.dataset.tab || 'timeline';
      ui.highlightedBookingId = '';
      render();
      return;
    }

    if (action === 'timeline-shift') {
      const delta = Number(btn.dataset.delta);
      ui.timelineOffset = delta === 0 ? 0 : ui.timelineOffset + delta;
      render();
      return;
    }

    if (action === 'owner-toggle-night') {
      const unitId = btn.dataset.unitId;
      const dateIso = btn.dataset.date;
      if (!unitId || !dateIso) return;

      const existingIdx = state.blockedDates.findIndex(
        (b) => b.unitId === unitId && b.date === dateIso
      );

      if (existingIdx !== -1) {
        state.blockedDates.splice(existingIdx, 1);
        persistState();
        cloudClient.deleteBlockedDate(state.complex.slug, unitId, dateIso);
        showToast(`Noche ${CalendarEngine.formatShortDate(dateIso)} liberada.`, 'success');
      } else {
        const blk = {
          id: DataModels.generateId('blk'),
          unitId,
          date: dateIso,
          reason: 'Bloqueo rápido propietario',
          source: 'manual'
        };
        state.blockedDates.push(blk);
        persistState();
        cloudClient.upsertBlockedDates(state.complex.slug, [blk]);
        showToast(`Noche ${CalendarEngine.formatShortDate(dateIso)} bloqueada.`, 'info');
      }
      render();
      return;
    }

    if (action === 'owner-inspect-booking') {
      ui.ownerTab = 'bookings';
      ui.ownerBookingFilter = 'all';
      ui.ownerBookingSearch = '';
      ui.highlightedBookingId = btn.dataset.bookingId || '';
      render();
      return;
    }

    if (action === 'owner-filter-bookings') {
      ui.ownerBookingFilter = btn.dataset.status || 'all';
      render();
      return;
    }

    if (action === 'owner-delete-booking') {
      const bkId = btn.dataset.bookingId;
      const idx = state.bookings.findIndex((b) => b.id === bkId);
      if (idx === -1) return;
      const code = state.bookings[idx].code;
      state.bookings.splice(idx, 1);
      persistState();
      cloudClient.deleteBookingRemote(state.complex.slug, bkId);
      showToast(`Reserva ${code} eliminada.`, 'info');
      render();
      return;
    }

    if (action === 'owner-export-ics') {
      const unit = state.units.find((u) => u.id === btn.dataset.unitId);
      if (!unit) return;
      const icsContent = CalendarEngine.generateUnitICS(unit, state);
      const filename = `${state.complex.slug}-${DataModels.slugify(unit.name)}.ics`;
      downloadTextFile(filename, icsContent, 'text/calendar;charset=utf-8');
      showToast(`Exportado ${filename}`, 'success');
      return;
    }

    if (action === 'owner-clear-unit-ical') {
      const unitId = btn.dataset.unitId;
      const before = state.blockedDates.length;
      state.blockedDates = state.blockedDates.filter(
        (d) => !(d.unitId === unitId && d.source === 'ical')
      );
      const removed = before - state.blockedDates.length;
      persistState();
      cloudClient.deleteIcalBlockedDates(state.complex.slug, unitId);
      showToast(`Se eliminaron ${removed} noches importadas por iCal.`, 'info');
      render();
      return;
    }

    if (action === 'fill-sample-ics') {
      const todayIso = CalendarEngine.getTodayISO();
      const s1 = CalendarEngine.addDays(todayIso, 6).replace(/-/g, '');
      const e1 = CalendarEngine.addDays(todayIso, 8).replace(/-/g, '');
      const s2 = CalendarEngine.addDays(todayIso, 15).replace(/-/g, '');
      const e2 = CalendarEngine.addDays(todayIso, 17).replace(/-/g, '');
      ui.icalDraftText = [
        'BEGIN:VCALENDAR',
        'PRODID:-//Airbnb Inc//Hosting Calendar 0.8.8//EN',
        'CALSCALE:GREGORIAN',
        'VERSION:2.0',
        'BEGIN:VEVENT',
        `DTSTART;VALUE=DATE:${s1}`,
        `DTEND;VALUE=DATE:${e1}`,
        'UID:airbnb-demo-101@airbnb.com',
        'SUMMARY:Airbnb (Reserved)',
        'END:VEVENT',
        'BEGIN:VEVENT',
        `DTSTART;VALUE=DATE:${s2}`,
        `DTEND;VALUE=DATE:${e2}`,
        'UID:booking-demo-202@booking.com',
        'SUMMARY:Booking.com Reserva Externa',
        'END:VEVENT',
        'END:VCALENDAR'
      ].join('\n');
      const icalTa = document.getElementById('ical-paste-textarea');
      if (icalTa) {
        icalTa.value = ui.icalDraftText;
        showToast('Calendario .ics de ejemplo listo para importar.');
      } else {
        render();
      }
      return;
    }

    if (action === 'owner-delete-extra') {
      const extraId = btn.dataset.extraId;
      state.complex.extras = (state.complex.extras || []).filter((ex) => ex.id !== extraId);
      persistState();
      cloudClient.syncComplex(state);
      showToast('Adicional eliminado.', 'info');
      render();
      return;
    }

    if (action === 'owner-edit-unit') {
      ui.editingUnitId = btn.dataset.unitId || '';
      render();
      const formEl = document.getElementById('owner-unit-crud-form');
      if (formEl) formEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    if (action === 'owner-cancel-edit-unit') {
      ui.editingUnitId = '';
      render();
      return;
    }

    if (action === 'owner-toggle-unit-active') {
      const unit = state.units.find((u) => u.id === btn.dataset.unitId);
      if (!unit) return;
      unit.active = unit.active === false ? true : false;
      persistState();
      cloudClient.syncUnits(state.complex.slug, state.units);
      showToast(`${unit.name} ${unit.active ? 'activada' : 'pausada'}.`, 'info');
      render();
      return;
    }

    if (action === 'owner-delete-unit') {
      if (state.units.length <= 1) {
        showToast('Debe quedar al menos una cabaña activa.', 'error');
        return;
      }
      const unitId = btn.dataset.unitId;
      state.units = state.units.filter((u) => u.id !== unitId);
      if (ui.editingUnitId === unitId) ui.editingUnitId = '';
      persistState();
      cloudClient.deleteUnitRemote(state.complex.slug, unitId);
      showToast('Cabaña eliminada.', 'info');
      render();
      return;
    }

    if (action === 'copy-share-url') {
      const includeFull = btn.dataset.full === '1';
      const url = CloudAdapter.buildShareUrl(state, cloudCreds, {
        includeFull,
        includeSupabase: Boolean(cloudCreds.sbUrl && cloudCreds.sbKey)
      });
      copyToClipboard(url, 'Enlace personalizado copiado al portapapeles.');
      return;
    }

    if (action === 'owner-export-json') {
      downloadTextFile(
        `backup-${state.complex.slug}.json`,
        JSON.stringify(state, null, 2),
        'application/json;charset=utf-8'
      );
      showToast('Backup JSON descargado.', 'success');
      return;
    }

    if (action === 'owner-reset-demo') {
      const fresh = DataModels.createDefaultState();
      fresh.complex.slug = CloudAdapter.getTenantSlug(urlParams);
      state = CloudAdapter.applyOnboardingParamsToState(fresh, urlParams, {
        isFresh: true,
        cfgChanged: true
      });
      ui.editingUnitId = '';
      persistState();
      showToast('Datos demo restablecidos.', 'info');
      render();
      return;
    }

    if (action === 'owner-sync-now') {
      if (!cloudClient.isEnabled) {
        showToast('Configurá primero URL y Anon Key de Supabase.', 'error');
        return;
      }
      ui.syncStatus = 'connecting';
      render();
      cloudClient.pushFullState(state).then((res) => {
        ui.syncStatus = res.ok ? 'supabase' : 'offline_fallback';
        showToast(
          res.ok ? 'Sincronizado correctamente con Supabase.' : `Error de sync: ${res.error || 'red'}`,
          res.ok ? 'success' : 'error'
        );
        render();
      });
      return;
    }

    if (action === 'owner-remove-team-user') {
      const targetUserId = btn.dataset.userId || '';
      const activeUserId = ui.currentUser ? ui.currentUser.userId : '';
      const res = AuthManager.removeTeamUser(state.complex.slug, targetUserId, activeUserId, cloudCreds);
      if (!res.ok) {
        showToast(res.error || 'No se pudo quitar el usuario.', 'error');
        return;
      }
      showToast('Usuario quitado del equipo.', 'info');
      render();
      return;
    }

    if (action === 'install-pwa' && deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      deferredInstallPrompt.userChoice.finally(() => {
        deferredInstallPrompt = null;
        render();
      });
    }
  }

  function handleChange(event) {
    const el = event.target;
    const action = el.dataset ? el.dataset.action : '';

    if (action === 'toggle-booking-extra') {
      saveDraftFieldsFromDom();
      const val = el.value;
      const set = new Set(ui.selectedExtras);
      if (el.checked) set.add(val);
      else set.delete(val);
      ui.selectedExtras = Array.from(set);
      render();
      return;
    }

    if (action === 'owner-change-booking-status') {
      const bookingId = el.dataset.bookingId;
      const bk = state.bookings.find((b) => b.id === bookingId);
      if (!bk) return;
      bk.status = el.value;
      persistState();
      cloudClient.upsertBooking(state.complex.slug, bk);
      showToast(`Estado de ${bk.code} actualizado.`, 'success');
      render();
      return;
    }

    if (action === 'read-ics-file') {
      const file = el.files && el.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        ui.icalDraftText = String(reader.result || '');
        const ta = document.getElementById('ical-paste-textarea');
        if (ta) ta.value = ui.icalDraftText;
        showToast(`Archivo "${file.name}" cargado. Tocá "Importar y Bloquear".`, 'info');
      };
      reader.readAsText(file);
    }
  }

  function handleInput(event) {
    const el = event.target;
    const action = el.dataset ? el.dataset.action : '';

    if (action === 'checkin-lookup-change') {
      ui.checkinLookup = el.value;
      render();
      return;
    }

    if (action === 'owner-search-bookings') {
      ui.ownerBookingSearch = el.value;
      render();
      return;
    }

    if (action === 'calc-savings-input') {
      const field = el.dataset.field;
      const val = Math.max(0, Number(el.value) || 0);
      if (field === 'qty') ui.calcBookingsPerMonth = val;
      else if (field === 'avg') ui.calcAvgBookingValue = val;

      const calc = OwnerPanel.computeCommissionSavings(
        ui.calcBookingsPerMonth,
        ui.calcAvgBookingValue,
        Number(state.complex.directSavingsPct) || 18
      );
      const cur = state.complex.currency || 'ARS';
      const monthEl = document.getElementById('owner-calc-monthly');
      const yearEl = document.getElementById('owner-calc-annual');
      if (monthEl) monthEl.textContent = DataModels.formatCurrency(calc.monthlySaved, cur);
      if (yearEl) yearEl.textContent = DataModels.formatCurrency(calc.annualSaved, cur);
    }
  }

  function handleSubmit(event) {
    const form = event.target.closest('form[data-action]');
    if (!form) return;
    event.preventDefault();
    const action = form.dataset.action;
    const fd = new FormData(form);

    if (action === 'hero-search-submit') {
      const searchIn = String(fd.get('searchCheckIn') || '').trim();
      const searchOut = String(fd.get('searchCheckOut') || '').trim();
      const searchGuests = Math.max(1, Number(fd.get('searchGuests')) || 2);

      ui.searchGuests = searchGuests;
      ui.draftGuestsCount = searchGuests;
      ui.guestFilter = searchGuests;

      const activeUnits = (state.units || []).filter((u) => u.active !== false);
      if (searchIn && searchOut) {
        if (CalendarEngine.diffNights(searchIn, searchOut) <= 0) {
          showToast('La fecha de salida debe ser posterior a la entrada.', 'error');
          return;
        }
        const todayIso = CalendarEngine.getTodayISO();
        if (searchIn < todayIso) {
          showToast('Elegí una fecha de entrada desde hoy en adelante.', 'error');
          return;
        }

        ui.searchCheckIn = searchIn;
        ui.searchCheckOut = searchOut;

        const matching = activeUnits.filter(
          (u) =>
            (Number(u.maxGuests) || 1) >= searchGuests &&
            !CalendarEngine.hasConflictInRange(u.id, searchIn, searchOut, state).conflict
        );

        if (matching.length > 0) {
          ui.selectedUnitId = matching[0].id;
          ui.checkIn = searchIn;
          ui.checkOut = searchOut;
          ui.lastCreatedBookingId = '';

          const todayDate = CalendarEngine.parseISODate(todayIso);
          const inDate = CalendarEngine.parseISODate(searchIn);
          if (todayDate && inDate) {
            const monthDiff =
              (inDate.getFullYear() - todayDate.getFullYear()) * 12 +
              (inDate.getMonth() - todayDate.getMonth());
            ui.calendarMonthOffset = Math.max(0, monthDiff);
          }
          showToast(`${matching.length} ${matching.length === 1 ? 'cabaña disponible' : 'cabañas disponibles'} para tus fechas.`, 'success');
        } else {
          ui.checkIn = '';
          ui.checkOut = '';
          showToast('No hay unidades libres para todo ese rango.', 'info');
        }
      } else {
        ui.searchCheckIn = '';
        ui.searchCheckOut = '';
        const fitUnit = activeUnits.find((u) => (Number(u.maxGuests) || 1) >= searchGuests);
        if (fitUnit) ui.selectedUnitId = fitUnit.id;
      }

      render();
      const targetId = searchIn && searchOut ? 'booking-workspace' : 'cabins-catalog';
      const el = document.getElementById(targetId);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    if (action === 'auth-register-submit') {
      const email = String(fd.get('email') || '').trim();
      ui.authDraftEmail = email;
      const res = AuthManager.registerAccount(
        {
          name: fd.get('name'),
          email,
          password: fd.get('password'),
          complexName: fd.get('complexName'),
          city: fd.get('city'),
          whatsapp: fd.get('whatsapp')
        },
        cloudCreds
      );
      if (!res.ok) {
        ui.authError = res.error || 'No se pudo crear la cuenta.';
        render();
        return;
      }
      switchWorkspace(res.state, res.session);
      ui.authModalOpen = false;
      ui.authError = '';
      ui.ownerUnlocked = true;
      ui.mode = 'owner';
      ui.ownerTab = 'calendar';
      saveSessionUnlocked(state.complex.slug, true);
      showToast(`Bienvenido/a ${res.user.name} · Complejo "${state.complex.name}" creado.`, 'success');
      render();
      return;
    }

    if (action === 'auth-login-submit') {
      const email = String(fd.get('email') || '').trim();
      const password = String(fd.get('password') || '');
      ui.authDraftEmail = email;
      AuthManager.loginAccount({ email, password }, cloudCreds).then((res) => {
        if (!res.ok) {
          ui.authError = res.error || 'Credenciales inválidas.';
          render();
          return;
        }
        switchWorkspace(res.state, res.session);
        ui.authModalOpen = false;
        ui.authError = '';
        ui.ownerUnlocked = true;
        ui.mode = 'owner';
        ui.ownerTab = 'calendar';
        saveSessionUnlocked(state.complex.slug, true);
        showToast(`Sesión iniciada: ${res.user.name}`, 'success');
        render();
        syncRemotePull();
      });
      return;
    }

    if (action === 'submit-guest-booking') {
      const unit = state.units.find((u) => u.id === ui.selectedUnitId);
      if (!unit || !ui.checkIn || !ui.checkOut) {
        showToast('Seleccioná tus fechas de ingreso y salida.', 'error');
        return;
      }

      const conflict = CalendarEngine.hasConflictInRange(unit.id, ui.checkIn, ui.checkOut, state);
      if (conflict.conflict) {
        showToast(conflict.detail, 'error');
        return;
      }

      const guestName = String(fd.get('guestName') || '').trim();
      const guestWhatsapp = String(fd.get('guestWhatsapp') || '').trim();
      if (!guestName || !guestWhatsapp) {
        showToast('Completá tu nombre y WhatsApp para generar la reserva.', 'error');
        return;
      }

      const quote = CalendarEngine.calculateStayQuote(
        unit,
        ui.checkIn,
        ui.checkOut,
        ui.selectedExtras,
        state
      );

      const newBooking = {
        id: DataModels.generateId('bk'),
        code: DataModels.generateBookingCode(state.bookings),
        unitId: unit.id,
        guestName,
        guestWhatsapp,
        guestEmail: String(fd.get('guestEmail') || '').trim(),
        guestsCount: Math.max(1, Math.min(unit.maxGuests, Number(fd.get('guestsCount')) || 2)),
        checkIn: ui.checkIn,
        checkOut: ui.checkOut,
        nights: quote.nights,
        extras: quote.extrasItems.map((e) => ({ id: e.id, name: e.name, total: e.total })),
        totalAmount: quote.totalAmount,
        depositAmount: quote.depositAmount,
        status: 'pending_deposit',
        notes: String(fd.get('notes') || '').trim(),
        checkinCompleted: false,
        createdAt: new Date().toISOString()
      };

      state.bookings.unshift(newBooking);
      ui.lastCreatedBookingId = newBooking.id;
      ui.checkIn = '';
      ui.checkOut = '';
      ui.draftNotes = '';
      persistState();
      cloudClient.upsertBooking(state.complex.slug, newBooking);
      showToast(`Reserva ${newBooking.code} generada correctamente.`, 'success');
      render();
      const card = document.getElementById('booking-confirmation-card');
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    if (action === 'submit-digital-checkin') {
      const bookingCode = String(fd.get('bookingCode') || '').trim().toUpperCase();
      const guestName = String(fd.get('guestName') || '').trim();
      const documentId = String(fd.get('documentId') || '').trim();
      if (!bookingCode || !guestName || !documentId) {
        showToast('Completá código, nombre y DNI/Pasaporte.', 'error');
        return;
      }

      const matchedBooking = state.bookings.find(
        (b) => b.code.toUpperCase() === bookingCode
      );

      const checkin = {
        id: DataModels.generateId('chk'),
        bookingCode,
        unitId: matchedBooking ? matchedBooking.unitId : '',
        guestName,
        documentId,
        eta: String(fd.get('eta') || '15:00'),
        vehiclePlate: String(fd.get('vehiclePlate') || '').trim().toUpperCase(),
        companionsNotes: String(fd.get('companionsNotes') || '').trim(),
        createdAt: new Date().toISOString()
      };

      state.checkins.unshift(checkin);
      if (matchedBooking) {
        matchedBooking.checkinCompleted = true;
        if (matchedBooking.status === 'confirmed') {
          matchedBooking.status = 'checkin_ready';
        }
        cloudClient.upsertBooking(state.complex.slug, matchedBooking);
      }
      ui.lastCreatedCheckinId = checkin.id;
      persistState();
      cloudClient.upsertCheckin(state.complex.slug, checkin);
      showToast('Check-In Digital registrado con éxito.', 'success');
      render();
      return;
    }

    if (action === 'submit-concierge-question') {
      const q = String(fd.get('question') || '').trim();
      if (!q) return;
      const reply = BookingFlow.buildConciergeReply(q, state);
      ui.conciergeMessages.push({ role: 'user', text: q }, { role: 'bot', text: reply });
      render();
      return;
    }

    // === OWNER FORMS ===
    if (action === 'unlock-owner-pin') {
      const pin = String(fd.get('pin') || '').trim();
      const expected = String(state.complex.ownerPin || '1234');
      if (pin === expected) {
        ui.ownerUnlocked = true;
        ui.pinError = '';
        saveSessionUnlocked(state.complex.slug, true);
        showToast('Panel de propietario desbloqueado.', 'success');
      } else {
        ui.pinError = 'PIN incorrecto. Verificá e intentá nuevamente.';
      }
      render();
      return;
    }

    if (action === 'owner-block-range') {
      const unitId = String(fd.get('unitId') || '');
      const fromDate = String(fd.get('fromDate') || '');
      const toDate = String(fd.get('toDate') || '');
      const reason = String(fd.get('reason') || 'Bloqueo propietario').trim();
      const nights = CalendarEngine.enumerateNights(fromDate, toDate);
      if (nights.length === 0) {
        showToast('La fecha "Hasta" debe ser posterior a "Desde".', 'error');
        return;
      }

      const existingSet = new Set(
        state.blockedDates.filter((d) => d.unitId === unitId).map((d) => d.date)
      );
      const added = [];
      for (let i = 0; i < nights.length; i += 1) {
        if (!existingSet.has(nights[i])) {
          const blk = {
            id: DataModels.generateId('blk'),
            unitId,
            date: nights[i],
            reason,
            source: 'manual'
          };
          state.blockedDates.push(blk);
          added.push(blk);
        }
      }
      persistState();
      if (added.length > 0) cloudClient.upsertBlockedDates(state.complex.slug, added);
      showToast(`${added.length} noches bloqueadas en el calendario.`, 'success');
      render();
      return;
    }

    if (action === 'owner-create-manual-booking') {
      const unitId = String(fd.get('unitId') || '');
      const unit = state.units.find((u) => u.id === unitId);
      const checkIn = String(fd.get('checkIn') || '');
      const checkOut = String(fd.get('checkOut') || '');
      const guestName = String(fd.get('guestName') || '').trim();
      if (!unit || !guestName || !checkIn || !checkOut) return;

      const conflict = CalendarEngine.hasConflictInRange(unitId, checkIn, checkOut, state);
      if (conflict.conflict) {
        showToast(conflict.detail, 'error');
        return;
      }

      const quote = CalendarEngine.calculateStayQuote(unit, checkIn, checkOut, [], state);
      const bk = {
        id: DataModels.generateId('bk'),
        code: DataModels.generateBookingCode(state.bookings),
        unitId,
        guestName,
        guestWhatsapp: String(fd.get('guestWhatsapp') || '').trim(),
        guestEmail: '',
        guestsCount: Math.min(unit.maxGuests, 2),
        checkIn,
        checkOut,
        nights: quote.nights,
        extras: [],
        totalAmount: quote.totalAmount,
        depositAmount: quote.depositAmount,
        status: String(fd.get('status') || 'confirmed'),
        notes: 'Cargada manualmente por propietario',
        checkinCompleted: false,
        createdAt: new Date().toISOString()
      };
      state.bookings.unshift(bk);
      persistState();
      cloudClient.upsertBooking(state.complex.slug, bk);
      showToast(`Reserva manual ${bk.code} creada.`, 'success');
      render();
      return;
    }

    if (action === 'owner-import-ics') {
      const unitId = String(fd.get('unitId') || '');
      const sourceLabel = String(fd.get('sourceLabel') || 'iCal externo').trim();
      const icsText = String(fd.get('icsText') || '').trim();
      ui.icalDraftText = icsText;

      const parsed = CalendarEngine.parseICS(icsText);
      if (parsed.errors.length > 0 && parsed.nights.length === 0) {
        showToast(parsed.errors[0], 'error');
        return;
      }

      const existingSet = new Set(
        state.blockedDates.filter((d) => d.unitId === unitId).map((d) => d.date)
      );
      const added = [];
      for (let i = 0; i < parsed.nights.length; i += 1) {
        const n = parsed.nights[i];
        if (!existingSet.has(n.date)) {
          const blk = {
            id: DataModels.generateId('blk'),
            unitId,
            date: n.date,
            reason: `${sourceLabel}: ${n.summary}`,
            source: 'ical'
          };
          state.blockedDates.push(blk);
          existingSet.add(n.date);
          added.push(blk);
        }
      }

      persistState();
      if (added.length > 0) cloudClient.upsertBlockedDates(state.complex.slug, added);
      showToast(
        `iCal procesado: ${parsed.eventsCount} eventos · ${added.length} nuevas noches bloqueadas.`,
        'success'
      );
      render();
      return;
    }

    if (action === 'owner-save-complex') {
      const c = state.complex;
      c.name = String(fd.get('name') || c.name).trim();
      c.city = String(fd.get('city') || '').trim();
      c.currency = String(fd.get('currency') || 'ARS');
      c.tagline = String(fd.get('tagline') || '').trim();
      c.whatsapp = String(fd.get('whatsapp') || '').replace(/[^\d]/g, '').trim();
      c.alias = String(fd.get('alias') || '').trim();
      c.accountHolder = String(fd.get('accountHolder') || '').trim();
      c.checkInTime = String(fd.get('checkInTime') || '14:00').trim();
      c.checkOutTime = String(fd.get('checkOutTime') || '10:00').trim();
      c.depositPct = Math.max(0, Math.min(100, Number(fd.get('depositPct')) || 30));
      c.directSavingsPct = Math.max(0, Math.min(50, Number(fd.get('directSavingsPct')) || 18));
      c.mapsUrl = DataModels.sanitizeUrl(fd.get('mapsUrl'), '');
      c.reviewsUrl = DataModels.sanitizeUrl(fd.get('reviewsUrl'), '');
      c.wifiInfo = String(fd.get('wifiInfo') || '').trim();
      c.parkingInfo = String(fd.get('parkingInfo') || '').trim();
      c.grillRules = String(fd.get('grillRules') || '').trim();
      c.cancelPolicy = String(fd.get('cancelPolicy') || '').trim();
      c.petsPolicy = String(fd.get('petsPolicy') || '').trim();
      c.petsAllowed = form.querySelector('[name="petsAllowed"]').checked;
      c.pendingBlocksDates = form.querySelector('[name="pendingBlocksDates"]').checked;

      persistState();
      cloudClient.syncComplex(state);
      showToast('Datos del complejo guardados y aplicados en vivo.', 'success');
      render();
      return;
    }

    if (action === 'owner-save-seasons') {
      const parseMonths = (raw) =>
        String(raw || '')
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= 12);
      const parseDates = (raw) =>
        String(raw || '')
          .split(',')
          .map((s) => s.trim())
          .filter((s) => Boolean(CalendarEngine.parseISODate(s)));

      state.complex.seasons.multipliers = {
        low: Math.max(0.5, Number(fd.get('multLow')) || 1.0),
        mid: Math.max(0.5, Number(fd.get('multMid')) || 1.2),
        high: Math.max(0.5, Number(fd.get('multHigh')) || 1.45),
        long_weekend: Math.max(0.5, Number(fd.get('multLongWeekend')) || 1.55)
      };
      state.complex.seasons.highMonths = parseMonths(fd.get('highMonths'));
      state.complex.seasons.midMonths = parseMonths(fd.get('midMonths'));
      state.complex.seasons.longWeekendDates = Array.from(new Set(parseDates(fd.get('longWeekendDates'))));

      persistState();
      cloudClient.syncComplex(state);
      showToast('Tarifas por temporada actualizadas.', 'success');
      render();
      return;
    }

    if (action === 'owner-add-extra') {
      const name = String(fd.get('name') || '').trim();
      const price = Math.max(0, Number(fd.get('price')) || 0);
      if (!name) return;
      state.complex.extras.push({
        id: DataModels.generateId('extra'),
        name,
        price,
        billing: String(fd.get('billing') || 'per_stay'),
        description: String(fd.get('description') || '').trim()
      });
      persistState();
      cloudClient.syncComplex(state);
      showToast(`Extra "${name}" agregado.`, 'success');
      render();
      return;
    }

    if (action === 'owner-save-unit') {
      const unitId = String(fd.get('unitId') || '').trim();
      const name = String(fd.get('name') || '').trim();
      if (!name) return;

      const amenities = String(fd.get('amenities') || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const unitData = {
        name,
        subtitle: String(fd.get('subtitle') || '').trim(),
        baseRate: Math.max(0, Number(fd.get('baseRate')) || 0),
        maxGuests: Math.max(1, Number(fd.get('maxGuests')) || 2),
        areaSqm: Math.max(15, Number(fd.get('areaSqm')) || 45),
        beds: String(fd.get('beds') || '').trim(),
        photoUrl: DataModels.sanitizeUrl(fd.get('photoUrl'), DataModels.DEFAULT_PHOTO_URLS.arrayan),
        amenities,
        description: String(fd.get('description') || '').trim()
      };

      if (unitId) {
        const existing = state.units.find((u) => u.id === unitId);
        if (existing) {
          Object.assign(existing, unitData);
          showToast(`Cabaña "${name}" actualizada.`, 'success');
        }
      } else {
        state.units.push(
          Object.assign(unitData, {
            id: DataModels.generateId('unit'),
            active: true,
            sortOrder: state.units.length
          })
        );
        showToast(`Cabaña "${name}" creada.`, 'success');
      }

      ui.editingUnitId = '';
      persistState();
      cloudClient.syncUnits(state.complex.slug, state.units);
      render();
      return;
    }

    if (action === 'owner-change-pin') {
      const newPin = String(fd.get('newPin') || '').trim();
      if (newPin.length < 4) {
        showToast('El PIN debe tener al menos 4 caracteres.', 'error');
        return;
      }
      state.complex.ownerPin = newPin;
      persistState();
      cloudClient.syncComplex(state);
      showToast('PIN de propietario actualizado.', 'success');
      render();
      return;
    }

    if (action === 'owner-add-team-user') {
      const res = AuthManager.addTeamUser(
        state.complex.slug,
        {
          name: fd.get('name'),
          email: fd.get('email'),
          password: fd.get('password'),
          role: fd.get('role'),
          complexName: state.complex.name,
          city: state.complex.city,
          whatsapp: state.complex.whatsapp
        },
        cloudCreds
      );
      if (!res.ok) {
        showToast(res.error || 'No se pudo agregar el usuario.', 'error');
        return;
      }
      showToast(`Usuario "${res.user.name}" agregado al equipo.`, 'success');
      render();
      return;
    }

    if (action === 'owner-save-supabase') {
      const sbUrl = String(fd.get('sbUrl') || '').trim();
      const sbKey = String(fd.get('sbKey') || '').trim();
      cloudCreds = CloudAdapter.saveSupabaseCredentials(state.complex.slug, sbUrl, sbKey);
      cloudClient = CloudAdapter.createCloudClient(cloudCreds);
      if (cloudClient.isEnabled) {
        ui.syncStatus = 'connecting';
        render();
        cloudClient.pushFullState(state).then((res) => {
          ui.syncStatus = res.ok ? 'supabase' : 'offline_fallback';
          showToast(
            res.ok ? 'Supabase conectado y sincronizado.' : `No se pudo conectar: ${res.error}`,
            res.ok ? 'success' : 'error'
          );
          render();
        });
      } else {
        ui.syncStatus = 'local';
        showToast('Modo offline/local activado (sin Supabase).', 'info');
        render();
      }
    }
  }

  function registerServiceWorker() {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      }
    }
  }

  function init() {
    document.addEventListener('click', handleClick);
    document.addEventListener('change', handleChange);
    document.addEventListener('input', handleInput);
    document.addEventListener('submit', handleSubmit);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (ui.authModalOpen) {
          ui.authModalOpen = false;
          ui.authError = '';
          render();
        } else if (ui.lightboxUnitId) {
          ui.lightboxUnitId = '';
          render();
        }
      }
    });

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      render();
    });

    render();
    registerServiceWorker();
    syncRemotePull();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
