/* ==========================================================================
   ReservaDirecta Cabañas — Vista Huésped: Catálogo, Calendario, Checkout,
   Check-In Digital y Concierge Inteligente
   ========================================================================== */
(function (root, factory) {
  const DataModels =
    typeof module === 'object' && module.exports
      ? require('./data_models.js')
      : root.RD && root.RD.DataModels;
  const CalendarEngine =
    typeof module === 'object' && module.exports
      ? require('./calendar_engine.js')
      : root.RD && root.RD.CalendarEngine;
  const api = factory(DataModels, CalendarEngine);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.RD = root.RD || {};
  root.RD.BookingFlow = api;
})(typeof window !== 'undefined' ? window : globalThis, function (DataModels, CalendarEngine) {
  'use strict';

  function buildWhatsAppUrl(phone, text) {
    const cleanPhone = String(phone || '').replace(/[^\d]/g, '');
    const encoded = encodeURIComponent(text || '');
    if (cleanPhone) {
      return `https://wa.me/${cleanPhone}?text=${encoded}`;
    }
    return `https://wa.me/?text=${encoded}`;
  }

  function formatBookingWhatsAppText(booking, unit, complex) {
    const cur = complex.currency || 'ARS';
    const extrasLine =
      booking.extras && booking.extras.length > 0
        ? booking.extras.map((e) => `  • ${e.name}: ${DataModels.formatCurrency(e.total, cur)}`).join('\n')
        : '  • Sin adicionales';

    const lines = [
      `Hola *${complex.name}*! 👋`,
      `Quiero confirmar mi *Reserva Directa* (0% comisión):`,
      ``,
      `📌 *Código:* ${booking.code}`,
      `🏡 *Cabaña:* ${unit ? unit.name : booking.unitId}`,
      `📅 *Check-In:* ${CalendarEngine.formatFullDate(booking.checkIn)} (${complex.checkInTime} hs)`,
      `📅 *Check-Out:* ${CalendarEngine.formatFullDate(booking.checkOut)} (${complex.checkOutTime} hs)`,
      `🌙 *Estadía:* ${booking.nights} ${booking.nights === 1 ? 'noche' : 'noches'} · ${booking.guestsCount} ${booking.guestsCount === 1 ? 'huésped' : 'huéspedes'}`,
      `👤 *Titular:* ${booking.guestName}`,
      `📱 *WhatsApp:* ${booking.guestWhatsapp}`,
      ``,
      `✨ *Extras:*`,
      extrasLine,
      ``,
      `💰 *Total estadía:* ${DataModels.formatCurrency(booking.totalAmount, cur)}`,
      `🏦 *${DataModels.getDepositLabel(cur)} (${complex.depositPct}%):* ${DataModels.formatCurrency(booking.depositAmount, cur)}`,
      `🔑 *Alias para transferir:* ${complex.alias || 'Consultar'}`,
      booking.notes ? `📝 *Notas:* ${booking.notes}` : '',
      ``,
      `Envío el comprobante de ${DataModels.getDepositLabel(cur).toLowerCase()} en cuanto realice la transferencia. ¡Gracias!`
    ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''));

    return lines.join('\n');
  }

  function formatCheckinWhatsAppText(checkin, booking, unit, complex) {
    const lines = [
      `Hola *${complex.name}*! ✅`,
      `Acabo de completar mi *Check-In Digital Pre-Llegada*:`,
      ``,
      `📌 *Reserva:* ${checkin.bookingCode}`,
      unit ? `🏡 *Cabaña:* ${unit.name}` : '',
      booking ? `📅 *Ingreso:* ${CalendarEngine.formatFullDate(booking.checkIn)} (${complex.checkInTime} hs)` : '',
      `👤 *Titular:* ${checkin.guestName}`,
      `🪪 *DNI/Pasaporte:* ${checkin.documentId}`,
      `🕒 *Hora estimada de llegada:* ${checkin.eta} hs`,
      checkin.vehiclePlate ? `🚗 *Patente vehículo:* ${checkin.vehiclePlate}` : '🚗 *Vehículo:* Sin vehículo / Transfer',
      checkin.companionsNotes ? `📝 *Acompañantes / Notas:* ${checkin.companionsNotes}` : '',
      ``,
      `¡Nos vemos pronto en ${complex.city || 'el complejo'}!`
    ].filter(Boolean);
    return lines.join('\n');
  }

  function buildConciergeReply(questionRaw, state) {
    const q = String(questionRaw || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();

    const c = state.complex;
    const units = (state.units || []).filter((u) => u.active !== false);
    const cur = c.currency || 'ARS';

    if (!q) {
      return `¡Hola! Soy el asistente de *${c.name}*. Podés consultarme sobre horarios, mascotas, WiFi, parrilla/leña, seña, cancelación o cabañas disponibles.`;
    }

    if (/(check.?in|check.?out|horario|hora|llegada|salida|ingreso|egreso|late)/.test(q)) {
      const lateExtra = (c.extras || []).find((e) => e.id.includes('late') || e.name.toLowerCase().includes('late'));
      const lateMsg = lateExtra
        ? ` También podés sumar **${lateExtra.name}** (${DataModels.formatCurrency(lateExtra.price, cur)}) al reservar.`
        : '';
      return `Nuestro **Check-In** es a partir de las **${c.checkInTime} hs** y el **Check-Out** hasta las **${c.checkOutTime} hs**.${lateMsg} Recordá que podés agilizar tu ingreso desde la pestaña *Check-In Digital*.`;
    }

    if (/(mascota|perro|gato|pet|animal)/.test(q)) {
      const status = c.petsAllowed ? '¡Sí, son bienvenidas!' : 'No admitimos mascotas por el momento.';
      return `${status} ${c.petsPolicy || ''}`.trim();
    }

    if (/(wifi|internet|fibra|starlink|trabajo|home.?office|senal|estaciona|auto|cochera|garage)/.test(q)) {
      return `**Conectividad:** ${c.wifiInfo}\n\n**Estacionamiento:** ${c.parkingInfo}`;
    }

    if (/(lena|fuego|hogar|parrilla|asado|quincho|salamandra|desayuno)/.test(q)) {
      const breakfast = (c.extras || []).find((e) => e.name.toLowerCase().includes('desayuno'));
      const extraNote = breakfast
        ? `\n\n**Desayuno:** Podés agregar *${breakfast.name}* por ${DataModels.formatCurrency(breakfast.price, cur)} por noche.`
        : '';
      return `**Parrilla y Leña:** ${c.grillRules}${extraNote}`;
    }

    if (/(sena|pago|transfer|alias|cbu|cancela|reembolso|devolucion|tarjeta|comision|descuento|ahorro)/.test(q)) {
      return `**Reserva Directa 0% Comisión:** Ahorrás aprox. **${c.directSavingsPct || 18}%** frente a portales.\n• **Seña requerida:** ${c.depositPct}% del total vía transferencia al Alias **${c.alias || 'consultar por WhatsApp'}**${c.accountHolder ? ` (${c.accountHolder})` : ''}.\n• **Política de cancelación:** ${c.cancelPolicy}`;
    }

    if (/(llegar|ubicacion|mapa|direccion|donde|como voy|ruta|gps)/.test(q)) {
      const mapLine = c.mapsUrl ? ` Abrí el pin exacto aquí: ${c.mapsUrl}` : '';
      return `Estamos en **${c.city || 'Patagonia'}**.${mapLine} Al confirmar tu reserva también te enviamos indicaciones paso a paso por WhatsApp.`;
    }

    if (/(cabana|unidad|precio|tarifa|cuanto|capacidad|personas|disponib|huesped)/.test(q)) {
      if (units.length === 0) {
        return 'Por el momento no hay unidades activas visibles. Escribinos por WhatsApp para consultar disponibilidad.';
      }
      const list = units
        .map((u) => `• **${u.name}** (hasta ${u.maxGuests} pers., ${u.areaSqm} m²): desde **${DataModels.formatCurrency(u.baseRate, cur)}**/noche base.`)
        .join('\n');
      return `Contamos con ${units.length} ${units.length === 1 ? 'unidad' : 'unidades'} activas:\n${list}\n\nSeleccioná una cabaña arriba y tocá tus fechas en el calendario para ver el cálculo exacto por temporada.`;
    }

    return `En **${c.name}** (${c.city}):\n• Check-In **${c.checkInTime} hs** / Check-Out **${c.checkOutTime} hs**\n• Seña **${c.depositPct}%** (Alias \`${c.alias || '-'}\`)\n• Mascotas: ${c.petsAllowed ? 'Permitidas con aviso' : 'No permitidas'}\n\n¿Querés preguntarme algo específico sobre WiFi, parrilla, cancelación o cómo llegar? También podés escribirnos directo al WhatsApp +${c.whatsapp}.`;
  }

  function renderHero(state, ui) {
    const c = state.complex;
    const escape = DataModels.escapeHtml;
    const heroFallback = DataModels.getCabinFallbackSvg(
      { name: c.name, maxGuests: state.units.reduce((m, u) => Math.max(m, u.maxGuests || 0), 4) },
      0
    );
    const heroSrc = DataModels.sanitizeUrl(c.heroPhotoUrl, heroFallback);
    const todayIso = CalendarEngine.getTodayISO();
    const maxCap = Math.max(2, state.units.reduce((m, u) => Math.max(m, Number(u.maxGuests) || 2), 2));
    const searchIn = (ui && ui.searchCheckIn) || '';
    const searchOut = (ui && ui.searchCheckOut) || '';
    const searchGuests = Number(ui && ui.searchGuests) || 2;
    const petsLabel = c.petsAllowed ? 'Pet-friendly' : 'Sin mascotas';
    const activeCount = (state.units || []).filter((u) => u.active !== false).length;

    return `
      <section class="hero-section">
        <div class="hero-bg-wrap" aria-hidden="true">
          <img
            src="${escape(heroSrc)}"
            alt="${escape(c.name)} en ${escape(c.city)}"
            class="hero-photo"
            loading="eager"
            onerror="this.onerror=null;this.src='${escape(heroFallback)}';"
          />
          <div class="hero-scrim"></div>
        </div>

        <div class="hero-inner">
          <div class="hero-copy">
            <div class="hero-badges-row">
              <span class="hero-badge-gold">✦ 0% Comisión · Reserva Directa</span>
              <span class="hero-badge-live"><i class="live-dot"></i> ${activeCount} cabañas verificadas online</span>
            </div>
            <p class="hero-kicker">${escape(c.city || 'Patagonia')}</p>
            <h1 class="hero-title">${escape(c.name)}</h1>
            <p class="hero-tagline">
              Explorá nuestras cabañas en 3D, consultá disponibilidad real al instante y reservá directo con el dueño al mejor precio.
            </p>
            <p class="hero-meta-line">
              <span>Check-In ${escape(c.checkInTime)} hs</span>
              <span aria-hidden="true">·</span>
              <span>Check-Out ${escape(c.checkOutTime)} hs</span>
              <span aria-hidden="true">·</span>
              <span>${escape(petsLabel)}</span>
            </p>
          </div>

          <form class="hero-search-bar" data-action="hero-search-submit" aria-label="Buscar disponibilidad">
            <label class="search-field">
              <span>Entrada</span>
              <input type="date" name="searchCheckIn" min="${todayIso}" value="${escape(searchIn)}" />
            </label>
            <label class="search-field">
              <span>Salida</span>
              <input type="date" name="searchCheckOut" min="${todayIso}" value="${escape(searchOut)}" />
            </label>
            <label class="search-field">
              <span>Huéspedes</span>
              <select name="searchGuests">
                ${Array.from({ length: maxCap }, (_, idx) => {
                  const n = idx + 1;
                  return `<option value="${n}" ${searchGuests === n ? 'selected' : ''}>${n} ${n === 1 ? 'huésped' : 'huéspedes'}</option>`;
                }).join('')}
              </select>
            </label>
            <button type="submit" class="btn btn-gold hero-search-btn">
              Ver disponibilidad →
            </button>
          </form>
        </div>
      </section>
    `;
  }

  function renderResort3DSection(state, ui) {
    const escape = DataModels.escapeHtml;
    const cur = state.complex.currency || 'ARS';
    const activeUnits = (state.units || []).filter((u) => u.active !== false);
    if (!activeUnits.length) return '';

    const selected = activeUnits.find((u) => u.id === ui.selectedUnitId) || activeUnits[0];
    const mood = ui.resortMood || 'dusk';
    const todayIso = CalendarEngine.getTodayISO();
    const checkStart = ui.searchCheckIn || todayIso;
    const checkEnd = ui.searchCheckOut && CalendarEngine.diffNights(checkStart, ui.searchCheckOut) > 0
      ? ui.searchCheckOut
      : CalendarEngine.addDays(checkStart, 1);
    const isFree = !CalendarEngine.hasConflictInRange(selected.id, checkStart, checkEnd, state).conflict;

    return `
      <section class="resort-3d-section" id="resort-3d-section" data-reveal>
        <div class="section-header-row" style="margin-bottom:14px;">
          <div>
            <p class="section-eyebrow">Experiencia Espacial</p>
            <h2 class="section-title">Recorré el Complejo en 3D</h2>
            <p class="section-subtitle">Tocá una cabaña en el mapa o rotá el entorno para ver su ubicación y disponibilidad en vivo.</p>
          </div>
          <div class="resort-mood-bar" role="group" aria-label="Iluminación del predio">
            <button type="button" class="mood-btn ${mood === 'day' ? 'is-active' : ''}" data-action="set-3d-mood" data-mood="day">☀️ Día</button>
            <button type="button" class="mood-btn ${mood === 'dusk' ? 'is-active' : ''}" data-action="set-3d-mood" data-mood="dusk">🌅 Atardecer</button>
            <button type="button" class="mood-btn ${mood === 'night' ? 'is-active' : ''}" data-action="set-3d-mood" data-mood="night">🌙 Noche</button>
            <button type="button" class="mood-btn" data-action="reset-3d-view">Vista General</button>
          </div>
        </div>

        <div class="resort-3d-stage">
          <canvas id="resort-3d-canvas"></canvas>

          <div class="resort-3d-legend">
            <span><i class="r3d-dot free"></i> Disponible</span>
            <span><i class="r3d-dot busy"></i> Ocupada</span>
            <span class="r3d-hint">Arrastrá para girar · Zoom con rueda</span>
          </div>

          <div class="resort-3d-hud-card">
            <div>
              <div class="r3d-hud-top">
                <span class="r3d-avail-pill ${isFree ? 'is-free' : 'is-busy'}">
                  ${isFree ? '● Disponible' : '● Ocupada en rango'}
                </span>
                <span class="mono" style="font-size:12px; color:rgba(246,243,236,0.78);">${Number(selected.areaSqm) || 45} m² · ${Number(selected.maxGuests)} hués.</span>
              </div>
              <h3 class="r3d-unit-title">${escape(selected.name)}</h3>
              <p class="r3d-unit-sub">${escape(selected.subtitle || '')}</p>
            </div>
            <div class="r3d-hud-cta">
              <div class="r3d-price mono">
                <strong>${escape(DataModels.formatCurrency(selected.baseRate, cur))}</strong>
                <small>/ noche base</small>
              </div>
              <button
                type="button"
                class="btn btn-gold btn-sm"
                data-action="select-unit-for-booking"
                data-unit-id="${escape(selected.id)}"
                data-scroll="1"
              >
                Elegir fechas →
              </button>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  function renderCabinsCatalog(state, ui) {
    const escape = DataModels.escapeHtml;
    const cur = state.complex.currency || 'ARS';
    const minGuests = Number(ui.guestFilter) || 0;
    const activeUnits = (state.units || []).filter((u) => u.active !== false);
    const hasDateFilter = Boolean(
      ui.searchCheckIn &&
        ui.searchCheckOut &&
        CalendarEngine.diffNights(ui.searchCheckIn, ui.searchCheckOut) > 0
    );

    const filtered = activeUnits.filter((u) => {
      if ((Number(u.maxGuests) || 1) < minGuests) return false;
      if (hasDateFilter) {
        const conflict = CalendarEngine.hasConflictInRange(
          u.id,
          ui.searchCheckIn,
          ui.searchCheckOut,
          state
        );
        if (conflict.conflict) return false;
      }
      return true;
    });

    const filterBtns = [
      { val: 0, label: 'Todas' },
      { val: 2, label: '2+ hués.' },
      { val: 4, label: '4+ hués.' },
      { val: 6, label: '6+ hués.' }
    ]
      .map(
        (f) => `
        <button
          type="button"
          class="filter-chip ${minGuests === f.val ? 'is-active' : ''}"
          data-action="set-guest-filter"
          data-guests="${f.val}"
        >${f.label}</button>`
      )
      .join('');

    const cardsHtml =
      filtered.length === 0
        ? `
          <div class="empty-card">
            <p>${
              hasDateFilter
                ? `No hay unidades disponibles para todo el rango del ${escape(CalendarEngine.formatShortDate(ui.searchCheckIn))} al ${escape(CalendarEngine.formatShortDate(ui.searchCheckOut))}.`
                : 'No hay cabañas activas para esa capacidad.'
            }</p>
            <button type="button" class="btn btn-outline btn-sm" data-action="reset-catalog-filters">
              Ver todas las cabañas
            </button>
          </div>`
        : filtered
            .map((unit, idx) => {
              const fallbackSvg = DataModels.getCabinFallbackSvg(unit, idx);
              const photoSrc = DataModels.sanitizeUrl(unit.photoUrl, fallbackSvg);
              const isSelected = ui.selectedUnitId === unit.id;
              const shortHighlights = [
                unit.beds || `${unit.maxGuests} plazas`,
                ...(unit.amenities || []).slice(0, 2)
              ].slice(0, 3);
              const todayIso = CalendarEngine.getTodayISO();
              const checkStart = hasDateFilter ? ui.searchCheckIn : todayIso;
              const checkEnd = hasDateFilter ? ui.searchCheckOut : CalendarEngine.addDays(todayIso, 1);
              const isUnitFree = !CalendarEngine.hasConflictInRange(unit.id, checkStart, checkEnd, state).conflict;

              return `
                <article class="cabin-card tilt-3d ${isSelected ? 'is-selected' : ''}" data-unit-id="${escape(unit.id)}" data-reveal>
                  <div class="cabin-media">
                    <img
                      src="${escape(photoSrc)}"
                      alt="${escape(unit.name)}"
                      loading="lazy"
                      onerror="this.onerror=null;this.src='${escape(fallbackSvg)}';"
                    />
                    <span class="cabin-avail-badge ${isUnitFree ? 'is-free' : 'is-busy'}">
                      ${isUnitFree ? (hasDateFilter ? 'Disponible en tus fechas' : 'Disponible hoy') : 'Ocupada hoy'}
                    </span>
                    <span class="cabin-cap-badge">${Number(unit.maxGuests)} hués. · ${Number(unit.areaSqm) || 45} m²</span>
                    <button
                      type="button"
                      class="cabin-zoom-btn"
                      data-action="open-cabin-lightbox"
                      data-unit-id="${escape(unit.id)}"
                      aria-label="Ampliar foto de ${escape(unit.name)}"
                    >Ampliar foto</button>
                  </div>
                  <div class="cabin-body">
                    <div class="cabin-head">
                      <div>
                        <h3 class="cabin-name">${escape(unit.name)}</h3>
                        <p class="cabin-subtitle">${escape(unit.subtitle || '')}</p>
                      </div>
                      <div class="cabin-price-tag">
                        <strong class="mono">${escape(DataModels.formatCurrency(unit.baseRate, cur))}</strong>
                        <span class="price-kicker">/ noche</span>
                      </div>
                    </div>
                    <ul class="cabin-key-list" aria-label="Destacados">
                      ${shortHighlights.map((item) => `<li>${escape(item)}</li>`).join('')}
                    </ul>
                    <div class="cabin-footer">
                      <button
                        type="button"
                        class="btn ${isSelected ? 'btn-primary' : 'btn-outline'} btn-full"
                        data-action="select-unit-for-booking"
                        data-unit-id="${escape(unit.id)}"
                      >
                        ${isSelected ? '✓ Seleccionada · Elegir fechas →' : 'Elegir fechas →'}
                      </button>
                    </div>
                  </div>
                </article>
              `;
            })
            .join('');

    return `
      <section class="catalog-section" id="cabins-catalog" data-reveal>
        <div class="section-header-row">
          <div>
            <p class="section-eyebrow">Alojamientos</p>
            <h2 class="section-title">Nuestras Cabañas</h2>
            ${
              hasDateFilter
                ? `<p class="search-active-note">
                    Disponibles del <strong>${escape(CalendarEngine.formatShortDate(ui.searchCheckIn))}</strong> al <strong>${escape(CalendarEngine.formatShortDate(ui.searchCheckOut))}</strong>
                    · <button type="button" class="btn-link" data-action="reset-catalog-filters">Limpiar búsqueda</button>
                  </p>`
                : ''
            }
          </div>
          <div class="filter-bar" role="group" aria-label="Filtrar por capacidad">${filterBtns}</div>
        </div>
        <div class="cabins-grid">
          ${cardsHtml}
        </div>
      </section>
    `;
  }

  function renderSingleMonthCalendar(year, monthIndex, unit, occupancyMap, state, ui, todayIso) {
    const grid = CalendarEngine.getMonthGrid(year, monthIndex);
    const checkIn = ui.checkIn;
    const checkOut = ui.checkOut;

    const weekdaysHtml = CalendarEngine.WEEKDAY_MON_FIRST.map(
      (w) => `<div class="cal-weekday">${w}</div>`
    ).join('');

    const cellsHtml = grid.cells
      .map((cell) => {
        if (!cell) return `<div class="cal-day is-empty" aria-hidden="true"></div>`;

        const iso = cell.iso;
        const isPast = iso < todayIso;
        const occ = occupancyMap.get(iso);
        const isOccupied = Boolean(occ && occ.occupied);

        // Allow selecting an occupied day ONLY as Check-Out turnover when checkIn is chosen & no conflicts before it
        let isValidTurnoverCheckout = false;
        if (isOccupied && !isPast && checkIn && !checkOut && iso > checkIn) {
          const checkConflict = CalendarEngine.hasConflictInRange(unit.id, checkIn, iso, state);
          if (!checkConflict.conflict) {
            isValidTurnoverCheckout = true;
          }
        }

        const isCheckIn = checkIn === iso;
        const isCheckOut = checkOut === iso;
        const isInRange = Boolean(checkIn && checkOut && iso > checkIn && iso < checkOut);

        const season = CalendarEngine.getSeasonForDate(iso, state.complex.seasons);
        const isHighOrHoliday = season.key === 'high' || season.key === 'long_weekend';

        const classes = ['cal-day'];
        if (isPast) classes.push('is-past');
        if (isOccupied && !isValidTurnoverCheckout) classes.push('is-occupied');
        if (isValidTurnoverCheckout) classes.push('is-turnover-checkout');
        if (!isOccupied && !isPast && isHighOrHoliday) classes.push(`is-season-${season.key}`);
        if (isCheckIn) classes.push('is-selected-start');
        if (isCheckOut) classes.push('is-selected-end');
        if (isInRange) classes.push('is-in-range');
        if (iso === todayIso) classes.push('is-today');

        const disabled = isPast || (isOccupied && !isValidTurnoverCheckout);
        const rateObj = CalendarEngine.getNightlyRate(unit, iso, state.complex);
        const titleHint = isPast
          ? 'Fecha pasada'
          : isValidTurnoverCheckout
          ? `${CalendarEngine.formatShortDate(iso)} · Disponible para Check-Out (${state.complex.checkOutTime} hs)`
          : isOccupied
          ? `${CalendarEngine.formatShortDate(iso)} · Ocupado (${occ.reason})`
          : `${CalendarEngine.formatShortDate(iso)} · ${season.label} (${DataModels.formatCurrency(rateObj.rate, state.complex.currency)})`;

        return `
          <button
            type="button"
            class="${classes.join(' ')}"
            data-action="pick-calendar-date"
            data-date="${iso}"
            title="${DataModels.escapeHtml(titleHint)}"
            ${disabled ? 'disabled aria-disabled="true"' : ''}
          >
            <span class="cal-day-num mono">${cell.day}</span>
            ${
              !isPast && (!isOccupied || isValidTurnoverCheckout)
                ? `<span class="cal-day-dot" aria-hidden="true"></span>`
                : ''
            }
          </button>
        `;
      })
      .join('');

    return `
      <div class="cal-month-card">
        <h3 class="cal-month-title">${DataModels.escapeHtml(grid.title)}</h3>
        <div class="cal-weekdays">${weekdaysHtml}</div>
        <div class="cal-days-grid">${cellsHtml}</div>
      </div>
    `;
  }

  function renderBookingWorkspace(state, ui) {
    const escape = DataModels.escapeHtml;
    const cur = state.complex.currency || 'ARS';
    const activeUnits = (state.units || []).filter((u) => u.active !== false);
    if (activeUnits.length === 0) {
      return `<section class="booking-workspace" id="booking-workspace"><div class="empty-card">No hay cabañas activas configuradas en este momento.</div></section>`;
    }

    const selectedUnit = activeUnits.find((u) => u.id === ui.selectedUnitId) || activeUnits[0];
    const todayIso = CalendarEngine.getTodayISO();
    const todayDate = CalendarEngine.parseISODate(todayIso);
    const offset = Math.max(0, Number(ui.calendarMonthOffset) || 0);

    const m1Date = new Date(todayDate.getFullYear(), todayDate.getMonth() + offset, 1, 12, 0, 0);

    const occupancyMap = CalendarEngine.getUnitOccupancyMap(selectedUnit.id, state);

    const unitTabsHtml = activeUnits
      .map(
        (u) => `
        <button
          type="button"
          class="unit-switch-btn ${u.id === selectedUnit.id ? 'is-active' : ''}"
          data-action="select-unit-for-booking"
          data-unit-id="${escape(u.id)}"
        >
          <span>${escape(u.name)}</span>
          <small class="mono">${escape(DataModels.formatCurrency(u.baseRate, cur))}</small>
        </button>`
      )
      .join('');

    const hasValidRange = Boolean(
      ui.checkIn &&
        ui.checkOut &&
        CalendarEngine.diffNights(ui.checkIn, ui.checkOut) > 0 &&
        !CalendarEngine.hasConflictInRange(selectedUnit.id, ui.checkIn, ui.checkOut, state).conflict
    );

    const quote = hasValidRange
      ? CalendarEngine.calculateStayQuote(selectedUnit, ui.checkIn, ui.checkOut, ui.selectedExtras, state)
      : null;

    const confirmedBooking =
      ui.lastCreatedBookingId &&
      state.bookings.find((b) => b.id === ui.lastCreatedBookingId);

    const extrasHtml = (state.complex.extras || [])
      .map((ex) => {
        const checked = Array.isArray(ui.selectedExtras) && ui.selectedExtras.includes(ex.id);
        const billingLabel = ex.billing === 'per_night' ? 'noche' : 'estadía';
        return `
          <label class="extra-option ${checked ? 'is-checked' : ''}">
            <input
              type="checkbox"
              data-action="toggle-booking-extra"
              value="${escape(ex.id)}"
              ${checked ? 'checked' : ''}
            />
            <span class="extra-name">${escape(ex.name)}</span>
            <span class="extra-price mono">
              +${escape(DataModels.formatCurrency(ex.price, cur))} <small>/ ${billingLabel}</small>
            </span>
          </label>
        `;
      })
      .join('');

    const rightPanelHtml = confirmedBooking
      ? renderBookingConfirmationCard(confirmedBooking, state)
      : `
        <div class="quote-panel">
          <div class="quote-header">
            <div>
              <span class="quote-eyebrow">Tu Estadía</span>
              <h3 class="quote-unit-name">${escape(selectedUnit.name)}</h3>
            </div>
            ${
              ui.checkIn || ui.checkOut
                ? `<button type="button" class="btn-link" data-action="clear-dates">Limpiar</button>`
                : ''
            }
          </div>

          <div class="selected-dates-box">
            <div class="date-slot ${ui.checkIn ? 'is-filled' : ''}">
              <span class="date-slot-label">Entrada (${escape(state.complex.checkInTime)})</span>
              <strong class="mono">${ui.checkIn ? escape(CalendarEngine.formatShortDate(ui.checkIn)) : 'Elegir fecha'}</strong>
            </div>
            <div class="date-arrow" aria-hidden="true">→</div>
            <div class="date-slot ${ui.checkOut ? 'is-filled' : ''}">
              <span class="date-slot-label">Salida (${escape(state.complex.checkOutTime)})</span>
              <strong class="mono">${ui.checkOut ? escape(CalendarEngine.formatShortDate(ui.checkOut)) : ui.checkIn ? 'Elegir salida' : '—'}</strong>
            </div>
          </div>

          ${
            quote
              ? `
            <div class="extras-block">
              <div class="extras-list">${extrasHtml}</div>
            </div>

            <div class="quote-totals">
              <div class="quote-summary-line">
                <span>${quote.nights} ${quote.nights === 1 ? 'noche' : 'noches'} de alojamiento${quote.extrasItems.length ? ` + ${quote.extrasItems.length} adicional(es)` : ''}</span>
                <span class="mono">${escape(DataModels.formatCurrency(quote.totalAmount, cur))}</span>
              </div>
              <div class="total-row">
                <span>Total Estadía</span>
                <strong class="total-amount-serif">${escape(DataModels.formatCurrency(quote.totalAmount, cur))}</strong>
              </div>
              <div class="deposit-row">
                <span>${escape(DataModels.getDepositLabel(cur))} requerida (${quote.depositPct}%)</span>
                <strong class="mono">${escape(DataModels.formatCurrency(quote.depositAmount, cur))}</strong>
              </div>
              <p class="savings-sober-line">
                Ahorrás <strong class="mono">${escape(DataModels.formatCurrency(quote.directSavingsAmount, cur))}</strong> frente a Booking/Airbnb
              </p>
            </div>

            <form class="checkout-form" id="guest-checkout-form" data-action="submit-guest-booking">
              <label class="field">
                <span>Nombre y Apellido *</span>
                <input type="text" name="guestName" required placeholder="Ej. Sofía Martínez" value="${escape(ui.draftGuestName || '')}" />
              </label>
              <div class="form-grid-2">
                <label class="field">
                  <span>WhatsApp *</span>
                  <input type="tel" name="guestWhatsapp" required placeholder="+54 9 11 5555 1234" value="${escape(ui.draftGuestWhatsapp || '')}" />
                </label>
                <label class="field">
                  <span>Huéspedes *</span>
                  <select name="guestsCount">
                    ${Array.from({ length: Number(selectedUnit.maxGuests) || 4 }, (_, idx) => {
                      const val = idx + 1;
                      const sel = (Number(ui.draftGuestsCount) || 2) === val ? 'selected' : '';
                      return `<option value="${val}" ${sel}>${val} ${val === 1 ? 'huésped' : 'huéspedes'}</option>`;
                    }).join('')}
                  </select>
                </label>
              </div>
              <details class="optional-checkout-details">
                <summary>Agregar email o notas (opcional)</summary>
                <div class="optional-checkout-body">
                  <label class="field">
                    <span>Email</span>
                    <input type="email" name="guestEmail" placeholder="tu@email.com" value="${escape(ui.draftGuestEmail || '')}" />
                  </label>
                  <label class="field">
                    <span>Notas o horario de llegada</span>
                    <textarea name="notes" rows="2" placeholder="Hora estimada, cuna, mascota...">${escape(ui.draftNotes || '')}</textarea>
                  </label>
                </div>
              </details>

              <button type="submit" class="btn btn-primary btn-full btn-lg">
                Confirmar Reserva Directa
              </button>
            </form>
          `
              : `
            <div class="quote-placeholder">
              <p>
                Tocá tu día de entrada y salida en el calendario de <strong>${escape(selectedUnit.name)}</strong> para calcular tu estadía sin comisiones.
              </p>
              <div class="mini-rate-card">
                <span>Tarifa base</span>
                <strong class="mono">${escape(DataModels.formatCurrency(selectedUnit.baseRate, cur))} / noche</strong>
              </div>
            </div>
          `
          }
        </div>
      `;

    return `
      <section class="booking-workspace" id="booking-workspace" data-reveal>
        <div class="section-header-row">
          <div>
            <p class="section-eyebrow">Reserva Directa</p>
            <h2 class="section-title">Disponibilidad & Cotización</h2>
          </div>
          <div class="unit-switcher" role="tablist" aria-label="Seleccionar cabaña">
            ${unitTabsHtml}
          </div>
        </div>

        <div class="workspace-grid">
          <div class="calendar-column">
            <div class="calendar-toolbar">
              <button
                type="button"
                class="cal-nav-btn"
                data-action="cal-prev-month"
                aria-label="Mes anterior"
                ${offset <= 0 ? 'disabled' : ''}
              >‹</button>
              <span class="cal-unit-indicator">${escape(selectedUnit.name)}</span>
              <button
                type="button"
                class="cal-nav-btn"
                data-action="cal-next-month"
                aria-label="Mes siguiente"
              >›</button>
            </div>

            <div class="calendar-single-wrap">
              ${renderSingleMonthCalendar(m1Date.getFullYear(), m1Date.getMonth(), selectedUnit, occupancyMap, state, ui, todayIso)}
            </div>

            <div class="calendar-legend" aria-label="Referencias del calendario">
              <span class="legend-item"><i class="dot dot-free"></i> Libre</span>
              <span class="legend-item"><i class="dot dot-occupied"></i> Ocupado</span>
              <span class="legend-item"><i class="dot dot-selected"></i> Tu estadía</span>
            </div>

            <p class="calendar-helper-note">${escape(state.complex.cancelPolicy)}</p>
          </div>

          <div class="quote-column">
            ${rightPanelHtml}
          </div>
        </div>
      </section>
    `;
  }

  function buildBookingVoucherHtml(booking, unit, complex) {
    const escape = DataModels.escapeHtml;
    const c = complex || {};
    const cur = c.currency || 'ARS';
    const balance = Math.max(0, (Number(booking.totalAmount) || 0) - (Number(booking.depositAmount) || 0));
    const unitName = unit ? unit.name : booking.unitId;
    const unitMeta = unit
      ? `Hasta ${Number(unit.maxGuests) || 2} huéspedes · ${Number(unit.areaSqm) || 45} m² · ${unit.beds || ''}`
      : '';
    const extrasRows =
      booking.extras && booking.extras.length > 0
        ? booking.extras
            .map(
              (ex) => `
            <tr>
              <td>${escape(ex.name)}</td>
              <td class="mono right">${escape(DataModels.formatCurrency(ex.total, cur))}</td>
            </tr>`
            )
            .join('')
        : `<tr><td colspan="2" class="muted">Sin adicionales seleccionados</td></tr>`;

    const statusMeta = DataModels.STATUS_META[booking.status] || DataModels.STATUS_META.pending_deposit;

    return `<!DOCTYPE html>
<html lang="es-AR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Voucher ${escape(booking.code)} — ${escape(c.name)}</title>
  <style>
    :root { --stone:#F8F6F1; --sand:#F2ECE1; --pine:#1B4332; --terra:#B4532A; --ink:#1E1B18; --muted:#5F5850; }
    * { box-sizing:border-box; }
    body { margin:0; padding:28px 16px; background:var(--stone); color:var(--ink); font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; line-height:1.5; }
    .sheet { max-width:740px; margin:0 auto; background:#FFF; border:1px solid rgba(30,27,24,0.12); border-radius:18px; overflow:hidden; box-shadow:0 14px 36px rgba(30,27,24,0.08); }
    .head { background:var(--pine); color:var(--stone); padding:28px 30px; display:flex; justify-content:space-between; align-items:flex-start; gap:18px; flex-wrap:wrap; }
    .kicker { font-size:11px; letter-spacing:0.14em; text-transform:uppercase; opacity:0.8; margin:0 0 4px; }
    h1 { margin:0; font-family:Georgia,serif; font-size:30px; font-weight:600; line-height:1.1; }
    .city { margin:4px 0 0; font-size:13px; opacity:0.88; }
    .code-box { text-align:right; background:rgba(248,246,241,0.12); border:1px solid rgba(248,246,241,0.28); padding:10px 14px; border-radius:10px; }
    .code-box small { display:block; font-size:10px; text-transform:uppercase; letter-spacing:0.1em; opacity:0.82; }
    .code-box strong { font-family:ui-monospace,monospace; font-size:20px; letter-spacing:0.06em; }
    .body { padding:26px 30px; }
    .status-row { display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding-bottom:16px; border-bottom:1px solid rgba(30,27,24,0.1); margin-bottom:18px; }
    .pill { display:inline-block; padding:4px 11px; border-radius:999px; font-size:12px; font-weight:700; background:#EFE3D7; color:var(--terra); }
    .grid { display:grid; grid-template-columns:repeat(2,1fr); gap:14px; margin-bottom:20px; }
    .cell { background:var(--stone); border:1px solid rgba(30,27,24,0.08); border-radius:10px; padding:12px 14px; }
    .cell small { display:block; font-size:11px; text-transform:uppercase; letter-spacing:0.06em; color:var(--muted); margin-bottom:2px; }
    .cell strong { font-size:14px; }
    .mono { font-family:ui-monospace,SFMono-Regular,monospace; font-variant-numeric:tabular-nums; }
    table { width:100%; border-collapse:collapse; margin-bottom:18px; }
    th, td { padding:9px 10px; border-bottom:1px solid rgba(30,27,24,0.09); font-size:14px; text-align:left; }
    th { font-size:11px; text-transform:uppercase; letter-spacing:0.06em; color:var(--muted); }
    .right { text-align:right; }
    .muted { color:var(--muted); }
    .totals { background:var(--sand); border:1px solid rgba(30,27,24,0.14); border-radius:12px; padding:16px 18px; margin-bottom:20px; }
    .t-row { display:flex; justify-content:space-between; margin-bottom:6px; font-size:14px; }
    .t-row.grand { font-size:18px; font-weight:700; color:var(--pine); border-bottom:1px solid rgba(30,27,24,0.1); padding-bottom:8px; margin-bottom:10px; }
    .t-row.deposit { color:var(--terra); font-weight:700; }
    .alias-box { margin-top:10px; padding-top:10px; border-top:1px dashed rgba(30,27,24,0.2); font-size:13px; }
    .notes { background:var(--stone); border-left:3px solid var(--pine); padding:12px 14px; border-radius:0 8px 8px 0; font-size:13px; color:var(--muted); margin-bottom:18px; }
    .footer { display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; padding:16px 30px; background:var(--stone); border-top:1px solid rgba(30,27,24,0.09); font-size:12px; color:var(--muted); }
    .print-btn { background:var(--pine); color:var(--stone); border:0; padding:10px 18px; border-radius:8px; font-weight:600; cursor:pointer; }
    @media (max-width:560px) { .grid { grid-template-columns:1fr; } .head, .body, .footer { padding:20px 18px; } }
    @media print { body { background:#FFF; padding:0; } .sheet { box-shadow:none; border:0; } .no-print { display:none; } }
  </style>
</head>
<body>
  <article class="sheet">
    <header class="head">
      <div>
        <p class="kicker">Voucher Boutique · Reserva Directa 0% Comisión</p>
        <h1>${escape(c.name || 'ReservaDirecta Cabañas')}</h1>
        <p class="city">${escape(c.city || '')}${c.whatsapp ? ` · WhatsApp +${escape(c.whatsapp)}` : ''}</p>
      </div>
      <div class="code-box">
        <small>Código de Reserva</small>
        <strong>${escape(booking.code)}</strong>
      </div>
    </header>
    <div class="body">
      <div class="status-row">
        <div><strong>Titular:</strong> ${escape(booking.guestName)} · ${Number(booking.guestsCount)} ${Number(booking.guestsCount) === 1 ? 'huésped' : 'huéspedes'}</div>
        <span class="pill">${escape(statusMeta.label)}</span>
      </div>

      <div class="grid">
        <div class="cell">
          <small>Cabaña Asignada</small>
          <strong>${escape(unitName)}</strong>
          ${unitMeta ? `<div style="font-size:12px;color:#5F5850;margin-top:2px;">${escape(unitMeta)}</div>` : ''}
        </div>
        <div class="cell">
          <small>Duración de Estadía</small>
          <strong class="mono">${Number(booking.nights)} ${Number(booking.nights) === 1 ? 'noche' : 'noches'}</strong>
          <div style="font-size:12px;color:#5F5850;margin-top:2px;">Tarifa directa sin comisiones</div>
        </div>
        <div class="cell">
          <small>Check-In (Ingreso)</small>
          <strong class="mono">${escape(CalendarEngine.formatFullDate(booking.checkIn))}</strong>
          <div style="font-size:12px;color:#5F5850;margin-top:2px;">A partir de las ${escape(c.checkInTime || '14:00')} hs</div>
        </div>
        <div class="cell">
          <small>Check-Out (Salida)</small>
          <strong class="mono">${escape(CalendarEngine.formatFullDate(booking.checkOut))}</strong>
          <div style="font-size:12px;color:#5F5850;margin-top:2px;">Hasta las ${escape(c.checkOutTime || '10:00')} hs</div>
        </div>
      </div>

      <table>
        <thead>
          <tr><th>Adicionales Opcionales</th><th class="right">Importe</th></tr>
        </thead>
        <tbody>${extrasRows}</tbody>
      </table>

      <div class="totals">
        <div class="t-row grand"><span>Total de la Estadía</span><span class="mono">${escape(DataModels.formatCurrency(booking.totalAmount, cur))}</span></div>
        <div class="t-row deposit"><span>${escape(DataModels.getDepositLabel(cur))} requerida (${Number(c.depositPct) || 30}%)</span><span class="mono">${escape(DataModels.formatCurrency(booking.depositAmount, cur))}</span></div>
        <div class="t-row"><span>Saldo pendiente al Check-In</span><span class="mono">${escape(DataModels.formatCurrency(balance, cur))}</span></div>
        <div class="alias-box">
          <strong>Datos para transferencia de ${escape(DataModels.getDepositLabel(cur).toLowerCase())}:</strong> Alias <span class="mono">${escape(c.alias || 'Consultar por WhatsApp')}</span>
          ${c.accountHolder ? ` · Titular: ${escape(c.accountHolder)}` : ''}
        </div>
      </div>

      <div class="notes">
        <strong>Bienvenido/a a ${escape(c.name)}.</strong> ${escape(c.parkingInfo || '')} ${escape(c.wifiInfo || '')}
        ${booking.notes ? `<br /><em>Notas de tu reserva: ${escape(booking.notes)}</em>` : ''}
      </div>

      <div class="no-print" style="text-align:right;">
        <button type="button" class="print-btn" onclick="window.print()">Imprimir / Guardar en PDF</button>
      </div>
    </div>
    <footer class="footer">
      <span>Generado el ${escape(new Date().toLocaleDateString('es-AR'))} · ReservaDirecta Cabañas</span>
      ${c.mapsUrl ? `<span>Ubicación: ${escape(c.mapsUrl)}</span>` : ''}
    </footer>
  </article>
</body>
</html>`;
  }

  function renderBookingConfirmationCard(booking, state) {
    const escape = DataModels.escapeHtml;
    const c = state.complex;
    const cur = c.currency || 'ARS';
    const unit = state.units.find((u) => u.id === booking.unitId);
    const waText = formatBookingWhatsAppText(booking, unit, c);
    const waHref = buildWhatsAppUrl(c.whatsapp, waText);

    return `
      <div class="confirmation-card" id="booking-confirmation-card">
        <div class="confirm-banner">
          <span class="confirm-check" aria-hidden="true">✓</span>
          <div>
            <p class="confirm-kicker">Solicitud Registrada</p>
            <h3>Reserva <span class="mono">${escape(booking.code)}</span></h3>
          </div>
        </div>

        <div class="confirm-summary-grid">
          <div>
            <small>Cabaña</small>
            <strong>${escape(unit ? unit.name : booking.unitId)}</strong>
          </div>
          <div>
            <small>Estadía (${booking.nights} noches)</small>
            <strong class="mono">${escape(CalendarEngine.formatShortDate(booking.checkIn))} → ${escape(CalendarEngine.formatShortDate(booking.checkOut))}</strong>
          </div>
          <div>
            <small>Total Estadía</small>
            <strong class="mono">${escape(DataModels.formatCurrency(booking.totalAmount, cur))}</strong>
          </div>
          <div>
            <small>${escape(DataModels.getDepositLabel(cur))} a transferir (${c.depositPct}%)</small>
            <strong class="mono text-terracotta">${escape(DataModels.formatCurrency(booking.depositAmount, cur))}</strong>
          </div>
        </div>

        <div class="alias-transfer-card">
          <div class="alias-top">
            <div>
              <span class="alias-label">Alias / CBU para transferir ${escape(DataModels.getDepositLabel(cur).toLowerCase())}</span>
              <strong class="alias-code mono">${escape(c.alias || 'Consultar por WhatsApp')}</strong>
              ${c.accountHolder ? `<small class="alias-holder">Titular: ${escape(c.accountHolder)}</small>` : ''}
            </div>
            ${
              c.alias
                ? `<button type="button" class="btn btn-secondary btn-sm" data-action="copy-text" data-copy="${escape(c.alias)}">Copiar Alias</button>`
                : ''
            }
          </div>
        </div>

        <div class="confirm-actions-stack">
          <a href="${escape(waHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-whatsapp btn-full btn-lg">
            Enviar Reserva por WhatsApp
          </a>
          <button
            type="button"
            class="btn btn-secondary btn-full"
            data-action="download-booking-voucher"
            data-booking-id="${escape(booking.id)}"
          >
            Descargar Voucher Boutique (HTML / PDF)
          </button>
          <div class="confirm-secondary-row">
            <button
              type="button"
              class="btn btn-outline btn-sm"
              data-action="open-checkin-with-code"
              data-code="${escape(booking.code)}"
            >
              Completar Check-In Digital
            </button>
            <button
              type="button"
              class="btn btn-outline btn-sm"
              data-action="download-guest-ics"
              data-booking-id="${escape(booking.id)}"
            >
              Guardar en Calendario (.ics)
            </button>
          </div>
          <button type="button" class="btn-link" data-action="new-guest-booking">
            ← Cotizar otras fechas o cabaña
          </button>
        </div>
      </div>
    `;
  }

  function renderCheckinView(state, ui) {
    const escape = DataModels.escapeHtml;
    const c = state.complex;
    const searchQuery = String(ui.checkinLookup || '').trim();
    const matchedBooking = searchQuery
      ? state.bookings.find(
          (b) =>
            b.code.toUpperCase() === searchQuery.toUpperCase() ||
            b.guestName.toLowerCase().includes(searchQuery.toLowerCase())
        )
      : null;
    const matchedUnit = matchedBooking
      ? state.units.find((u) => u.id === matchedBooking.unitId)
      : null;

    const latestCheckin =
      ui.lastCreatedCheckinId &&
      state.checkins.find((chk) => chk.id === ui.lastCreatedCheckinId);

    const checkinWaHref = latestCheckin
      ? buildWhatsAppUrl(
          c.whatsapp,
          formatCheckinWhatsAppText(
            latestCheckin,
            state.bookings.find((b) => b.code === latestCheckin.bookingCode),
            state.units.find((u) => u.id === latestCheckin.unitId),
            c
          )
        )
      : '';

    return `
      <section class="checkin-section" id="checkin-view">
        <div class="checkin-container">
          <div class="section-header-row">
            <div>
              <p class="section-eyebrow">Registro Rápido Pre-Llegada</p>
              <h2 class="section-title">Check-In Digital — ${escape(c.name)}</h2>
              <p class="section-subtitle">
                Completá tus datos antes de llegar para recibir las indicaciones de acceso directo sin esperas en recepción.
              </p>
            </div>
            <button type="button" class="btn btn-outline btn-sm" data-action="switch-guest-tab" data-tab="catalog">
              ← Volver a Reservas
            </button>
          </div>

          ${
            latestCheckin
              ? `
            <div class="checkin-success-card">
              <div class="confirm-banner">
                <span class="confirm-check">✓</span>
                <div>
                  <p class="confirm-kicker">Check-In Digital Guardado</p>
                  <h3>Reserva <span class="mono">${escape(latestCheckin.bookingCode)}</span> · ${escape(latestCheckin.guestName)}</h3>
                </div>
              </div>
              <p>
                Registramos tu documento (<span class="mono">${escape(latestCheckin.documentId)}</span>), llegada estimada a las
                <strong class="mono">${escape(latestCheckin.eta)} hs</strong>
                ${latestCheckin.vehiclePlate ? ` y patente <strong class="mono">${escape(latestCheckin.vehiclePlate)}</strong>` : ''}.
              </p>
              <div class="checkin-success-actions">
                <a href="${escape(checkinWaHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-whatsapp">
                  Avisar Llegada por WhatsApp al Anfitrión
                </a>
                ${
                  c.mapsUrl
                    ? `<a href="${escape(DataModels.sanitizeUrl(c.mapsUrl))}" target="_blank" rel="noopener noreferrer" class="btn btn-outline">Abrir Ubicación en Google Maps</a>`
                    : ''
                }
                <button type="button" class="btn-link" data-action="reset-checkin-form">Registrar otro huésped</button>
              </div>
            </div>
          `
              : `
            <div class="checkin-grid">
              <div class="checkin-lookup-box">
                <label class="field">
                  <span>Buscar tu reserva por Código (ej. RD-4M8P) o Nombre</span>
                  <div class="inline-input-btn">
                    <input
                      type="text"
                      id="checkin-lookup-input"
                      placeholder="Ej. RD-4M8P o Lucía Fernández"
                      value="${escape(searchQuery)}"
                      data-action="checkin-lookup-change"
                    />
                  </div>
                </label>

                ${
                  matchedBooking
                    ? `
                  <div class="matched-booking-pill">
                    <strong>✓ Reserva encontrada: <span class="mono">${escape(matchedBooking.code)}</span></strong>
                    <span>${escape(matchedBooking.guestName)} · ${escape(matchedUnit ? matchedUnit.name : matchedBooking.unitId)}</span>
                    <span class="mono">${escape(CalendarEngine.formatShortDate(matchedBooking.checkIn))} → ${escape(CalendarEngine.formatShortDate(matchedBooking.checkOut))}</span>
                  </div>
                `
                    : searchQuery
                    ? `<p class="lookup-hint">No encontramos "${escape(searchQuery)}" en la base local, pero podés completar el formulario igual indicando tu código.</p>`
                    : `<p class="lookup-hint">¿Ya tenés código? Escribilo arriba para autocompletar tu estadía (ejemplo demo: <button type="button" class="btn-inline-code mono" data-action="fill-demo-checkin-code">RD-7R2K</button>).</p>`
                }

                <div class="checkin-rules-card">
                  <h4>Información útil para tu llegada</h4>
                  <ul>
                    <li><strong>Horario Check-In:</strong> desde las ${escape(c.checkInTime)} hs</li>
                    <li><strong>Estacionamiento:</strong> ${escape(c.parkingInfo)}</li>
                    <li><strong>WiFi:</strong> ${escape(c.wifiInfo)}</li>
                  </ul>
                </div>
              </div>

              <form class="checkin-form-card" id="digital-checkin-form" data-action="submit-digital-checkin">
                <div class="form-grid-2">
                  <label class="field">
                    <span>Código de Reserva *</span>
                    <input
                      type="text"
                      name="bookingCode"
                      required
                      placeholder="RD-XXXX"
                      class="mono"
                      value="${escape(matchedBooking ? matchedBooking.code : searchQuery.toUpperCase().startsWith('RD-') ? searchQuery.toUpperCase() : '')}"
                    />
                  </label>
                  <label class="field">
                    <span>Hora estimada de llegada *</span>
                    <select name="eta">
                      ${['14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00']
                        .map((h) => `<option value="${h}" ${h === '15:00' ? 'selected' : ''}>${h} hs</option>`)
                        .join('')}
                    </select>
                  </label>
                </div>

                <label class="field">
                  <span>Nombre y Apellido del titular *</span>
                  <input
                    type="text"
                    name="guestName"
                    required
                    placeholder="Nombre completo tal como figura en DNI/Pasaporte"
                    value="${escape(matchedBooking ? matchedBooking.guestName : '')}"
                  />
                </label>

                <div class="form-grid-2">
                  <label class="field">
                    <span>DNI o Pasaporte *</span>
                    <input type="text" name="documentId" required placeholder="Ej. 35.123.456" class="mono" />
                  </label>
                  <label class="field">
                    <span>Patente del vehículo (opcional)</span>
                    <input type="text" name="vehiclePlate" placeholder="Ej. AE 123 BC" class="mono" />
                  </label>
                </div>

                <label class="field">
                  <span>Acompañantes / Comentarios de llegada</span>
                  <textarea name="companionsNotes" rows="2" placeholder="Nombres de acompañantes, cuna, mascota o consulta de ruta..."></textarea>
                </label>

                <button type="submit" class="btn btn-primary btn-full btn-lg">
                  Registrar Check-In Digital
                </button>
              </form>
            </div>
          `
          }
        </div>
      </section>
    `;
  }

  function renderConciergeWidget(state, ui) {
    const escape = DataModels.escapeHtml;
    const isOpen = Boolean(ui.conciergeOpen);
    const messages = Array.isArray(ui.conciergeMessages) ? ui.conciergeMessages : [];

    const quickPrompts = [
      '¿Horarios de check-in y check-out?',
      '¿Aceptan mascotas?',
      'WiFi y estacionamiento',
      '¿Cómo funciona la seña y cancelación?',
      'Leña y parrilla',
      '¿Cómo llegar?'
    ];

    const msgsHtml = messages
      .map(
        (m) => `
        <div class="concierge-msg is-${m.role}">
          <div class="concierge-bubble">${escape(m.text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>')}</div>
        </div>`
      )
      .join('');

    return `
      <div class="concierge-root">
        ${
          isOpen
            ? `
          <div class="concierge-panel" role="dialog" aria-label="Concierge del complejo">
            <div class="concierge-head">
              <div>
                <span class="concierge-kicker">Anfitrión Digital</span>
                <strong>Concierge · ${escape(state.complex.name)}</strong>
              </div>
              <button type="button" class="concierge-close" data-action="toggle-concierge" aria-label="Cerrar asistente">✕</button>
            </div>
            <div class="concierge-messages" id="concierge-messages">
              ${msgsHtml}
            </div>
            <div class="concierge-chips">
              ${quickPrompts
                .map(
                  (p) =>
                    `<button type="button" class="concierge-chip" data-action="ask-concierge-chip" data-q="${escape(p)}">${escape(p)}</button>`
                )
                .join('')}
            </div>
            <form class="concierge-form" data-action="submit-concierge-question">
              <input type="text" name="question" placeholder="Preguntá por horarios, mascotas, leña..." autocomplete="off" />
              <button type="submit" class="btn btn-primary btn-sm">Enviar</button>
            </form>
          </div>
        `
            : ''
        }

        <button
          type="button"
          class="concierge-fab ${isOpen ? 'is-open' : ''}"
          data-action="toggle-concierge"
          aria-expanded="${isOpen ? 'true' : 'false'}"
        >
          <span class="concierge-fab-icon" aria-hidden="true">✦</span>
          <span>Ayuda</span>
        </button>
      </div>
    `;
  }

  function renderCabinLightbox(state, ui) {
    if (!ui.lightboxUnitId) return '';
    const idx = (state.units || []).findIndex((u) => u.id === ui.lightboxUnitId);
    if (idx === -1) return '';
    const unit = state.units[idx];
    const escape = DataModels.escapeHtml;
    const cur = state.complex.currency || 'ARS';
    const fallbackSvg = DataModels.getCabinFallbackSvg(unit, idx);
    const photoSrc = ui.lightboxShowSvg
      ? fallbackSvg
      : DataModels.sanitizeUrl(unit.photoUrl, fallbackSvg);

    return `
      <div class="lightbox-backdrop" role="dialog" aria-modal="true" aria-label="Vista ampliada de ${escape(unit.name)}" data-action="close-cabin-lightbox-backdrop">
        <div class="lightbox-card">
          <div class="lightbox-head">
            <div>
              <span class="section-eyebrow">${Number(unit.areaSqm) || 45} m² · Máx. ${Number(unit.maxGuests)} hués.</span>
              <h3>${escape(unit.name)}</h3>
            </div>
            <button type="button" class="lightbox-close" data-action="close-cabin-lightbox" aria-label="Cerrar vista ampliada">✕</button>
          </div>
          <div class="lightbox-media">
            <img
              src="${escape(photoSrc)}"
              alt="${escape(unit.name)}"
              onerror="this.onerror=null;this.src='${escape(fallbackSvg)}';"
            />
          </div>
          <div class="lightbox-foot">
            <div class="lightbox-toggle-row">
              <button type="button" class="filter-chip ${!ui.lightboxShowSvg ? 'is-active' : ''}" data-action="set-lightbox-mode" data-svg="0">Fotografía</button>
              <button type="button" class="filter-chip ${ui.lightboxShowSvg ? 'is-active' : ''}" data-action="set-lightbox-mode" data-svg="1">Ilustración</button>
            </div>
            <div class="lightbox-cta-row">
              <span class="mono"><strong>${escape(DataModels.formatCurrency(unit.baseRate, cur))}</strong> / noche</span>
              <button type="button" class="btn btn-primary btn-sm" data-action="select-unit-from-lightbox" data-unit-id="${escape(unit.id)}">
                Elegir fechas →
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderGuestView(state, ui) {
    const subTab = ui.guestTab === 'checkin' ? 'checkin' : 'catalog';
    return `
      <div class="guest-view">
        ${
          subTab === 'checkin'
            ? renderCheckinView(state, ui)
            : `${renderHero(state, ui)}${renderResort3DSection(state, ui)}${renderCabinsCatalog(state, ui)}${renderBookingWorkspace(state, ui)}`
        }
        ${renderCabinLightbox(state, ui)}
        ${renderConciergeWidget(state, ui)}
      </div>
    `;
  }

  return {
    buildWhatsAppUrl,
    formatBookingWhatsAppText,
    formatCheckinWhatsAppText,
    buildBookingVoucherHtml,
    buildConciergeReply,
    renderGuestView
  };
});
