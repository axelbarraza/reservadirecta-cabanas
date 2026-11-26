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
      `🏦 *Seña (${complex.depositPct}%):* ${DataModels.formatCurrency(booking.depositAmount, cur)}`,
      `🔑 *Alias para transferir:* ${complex.alias || 'Consultar'}`,
      booking.notes ? `📝 *Notas:* ${booking.notes}` : '',
      ``,
      `Envío el comprobante de seña en cuanto realice la transferencia. ¡Gracias!`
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

  function renderHero(state) {
    const c = state.complex;
    const escape = DataModels.escapeHtml;
    const heroFallback = DataModels.getCabinFallbackSvg(
      { name: c.name, maxGuests: state.units.reduce((m, u) => Math.max(m, u.maxGuests || 0), 4) },
      0
    );
    const heroSrc = DataModels.sanitizeUrl(c.heroPhotoUrl, heroFallback);
    const petsText = c.petsAllowed ? 'Mascotas bienvenidas' : 'Sin mascotas';

    return `
      <section class="hero-section">
        <div class="hero-grid">
          <div class="hero-copy">
            <div class="hero-badge-row">
              <span class="badge-direct">
                <span class="badge-dot" aria-hidden="true"></span>
                Reserva Directa · Ahorrá hasta ${Number(c.directSavingsPct) || 18}% vs portales
              </span>
              <span class="badge-zero">0% Comisión</span>
            </div>
            <p class="hero-kicker">${escape(c.city || 'Patagonia Argentina')}</p>
            <h1 class="hero-title">${escape(c.name)}</h1>
            <p class="hero-tagline">${escape(c.tagline || 'Refugios boutique rodeados de bosque nativo y calma patagónica.')}</p>

            <div class="hero-facts-grid" aria-label="Información rápida del complejo">
              <div class="hero-fact">
                <span class="fact-label">Check-In</span>
                <strong class="fact-value mono">${escape(c.checkInTime)} hs</strong>
              </div>
              <div class="hero-fact">
                <span class="fact-label">Check-Out</span>
                <strong class="fact-value mono">${escape(c.checkOutTime)} hs</strong>
              </div>
              <div class="hero-fact">
                <span class="fact-label">Mascotas</span>
                <strong class="fact-value">${escape(petsText)}</strong>
              </div>
              <div class="hero-fact">
                <span class="fact-label">Estacionamiento</span>
                <strong class="fact-value">Privado incluido</strong>
              </div>
            </div>

            <div class="hero-actions">
              <a href="#booking-workspace" class="btn btn-primary" data-action="scroll-to-booking">
                Ver disponibilidad y tarifas
              </a>
              <button type="button" class="btn btn-secondary" data-action="switch-guest-tab" data-tab="checkin">
                Check-In Digital Pre-Llegada
              </button>
            </div>
          </div>

          <div class="hero-visual">
            <div class="hero-photo-frame">
              <img
                src="${escape(heroSrc)}"
                alt="${escape(c.name)} en ${escape(c.city)}"
                class="hero-photo"
                loading="eager"
                onerror="this.onerror=null;this.src='${escape(heroFallback)}';"
              />
              <div class="hero-photo-caption">
                <span>Tarifa directa garantizada</span>
                <span class="mono">Seña ${Number(c.depositPct) || 30}% · Transferencia</span>
              </div>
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
    const filtered = activeUnits.filter((u) => (Number(u.maxGuests) || 1) >= minGuests);

    const filterBtns = [
      { val: 0, label: 'Todas' },
      { val: 2, label: '2+ huéspedes' },
      { val: 4, label: '4+ huéspedes' },
      { val: 6, label: '6+ huéspedes' }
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
        ? `<div class="empty-card"><p>No hay cabañas activas para esa capacidad. Probá seleccionando "Todas".</p></div>`
        : filtered
            .map((unit, idx) => {
              const fallbackSvg = DataModels.getCabinFallbackSvg(unit, idx);
              const photoSrc = DataModels.sanitizeUrl(unit.photoUrl, fallbackSvg);
              const isSelected = ui.selectedUnitId === unit.id;
              const amenitiesHtml = (unit.amenities || [])
                .slice(0, 5)
                .map((am) => `<span class="amenity-pill">${escape(am)}</span>`)
                .join('');

              return `
                <article class="cabin-card ${isSelected ? 'is-selected' : ''}" data-unit-id="${escape(unit.id)}">
                  <div class="cabin-media">
                    <img
                      src="${escape(photoSrc)}"
                      alt="${escape(unit.name)}"
                      loading="lazy"
                      onerror="this.onerror=null;this.src='${escape(fallbackSvg)}';"
                    />
                    <span class="cabin-cap-badge">Hasta ${Number(unit.maxGuests)} huéspedes · ${Number(unit.areaSqm) || 45} m²</span>
                  </div>
                  <div class="cabin-body">
                    <div class="cabin-head">
                      <div>
                        <h3 class="cabin-name">${escape(unit.name)}</h3>
                        <p class="cabin-subtitle">${escape(unit.subtitle || unit.beds || '')}</p>
                      </div>
                      <div class="cabin-price-tag">
                        <span class="price-kicker">Base noche</span>
                        <strong class="mono">${escape(DataModels.formatCurrency(unit.baseRate, cur))}</strong>
                      </div>
                    </div>
                    <p class="cabin-desc">${escape(unit.description || '')}</p>
                    <div class="cabin-meta-row">
                      <span class="cabin-beds">🛏️ ${escape(unit.beds || `${unit.maxGuests} plazas`)}</span>
                    </div>
                    <div class="amenities-row">${amenitiesHtml}</div>
                    <div class="cabin-footer">
                      <button
                        type="button"
                        class="btn ${isSelected ? 'btn-primary' : 'btn-outline'} btn-full"
                        data-action="select-unit-for-booking"
                        data-unit-id="${escape(unit.id)}"
                      >
                        ${isSelected ? '✓ Seleccionada · Elegir fechas ↓' : 'Elegir fechas y reservar'}
                      </button>
                    </div>
                  </div>
                </article>
              `;
            })
            .join('');

    return `
      <section class="catalog-section" id="cabins-catalog">
        <div class="section-header-row">
          <div>
            <p class="section-eyebrow">Nuestras Unidades</p>
            <h2 class="section-title">Elegí tu refugio en ${escape(state.complex.city || 'la montaña')}</h2>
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
    const m2Date = new Date(todayDate.getFullYear(), todayDate.getMonth() + offset + 1, 1, 12, 0, 0);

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

    // Last submitted booking confirmation panel?
    const confirmedBooking =
      ui.lastCreatedBookingId &&
      state.bookings.find((b) => b.id === ui.lastCreatedBookingId);

    const extrasHtml = (state.complex.extras || [])
      .map((ex) => {
        const checked = Array.isArray(ui.selectedExtras) && ui.selectedExtras.includes(ex.id);
        const billingLabel = ex.billing === 'per_night' ? 'por noche' : 'por estadía';
        return `
          <label class="extra-option ${checked ? 'is-checked' : ''}">
            <input
              type="checkbox"
              data-action="toggle-booking-extra"
              value="${escape(ex.id)}"
              ${checked ? 'checked' : ''}
            />
            <div class="extra-info">
              <span class="extra-name">${escape(ex.name)}</span>
              ${ex.description ? `<small class="extra-desc">${escape(ex.description)}</small>` : ''}
            </div>
            <span class="extra-price mono">
              +${escape(DataModels.formatCurrency(ex.price, cur))}
              <small>${billingLabel}</small>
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
              <span class="quote-eyebrow">Tu Estadía en</span>
              <h3 class="quote-unit-name">${escape(selectedUnit.name)}</h3>
            </div>
            ${
              ui.checkIn || ui.checkOut
                ? `<button type="button" class="btn-link" data-action="clear-dates">Limpiar fechas</button>`
                : ''
            }
          </div>

          <div class="selected-dates-box">
            <div class="date-slot ${ui.checkIn ? 'is-filled' : ''}">
              <span class="date-slot-label">Check-In (${escape(state.complex.checkInTime)} hs)</span>
              <strong class="mono">${ui.checkIn ? escape(CalendarEngine.formatFullDate(ui.checkIn)) : 'Tocá fecha en el calendario'}</strong>
            </div>
            <div class="date-arrow" aria-hidden="true">→</div>
            <div class="date-slot ${ui.checkOut ? 'is-filled' : ''}">
              <span class="date-slot-label">Check-Out (${escape(state.complex.checkOutTime)} hs)</span>
              <strong class="mono">${ui.checkOut ? escape(CalendarEngine.formatFullDate(ui.checkOut)) : ui.checkIn ? 'Ahora tocá salida' : '—'}</strong>
            </div>
          </div>

          ${
            quote
              ? `
            <div class="extras-block">
              <h4 class="sub-heading">Adicionales opcionales</h4>
              <div class="extras-list">${extrasHtml}</div>
            </div>

            <div class="quote-breakdown">
              <h4 class="sub-heading">Detalle noche por noche (${quote.nights} ${quote.nights === 1 ? 'noche' : 'noches'})</h4>
              <div class="season-rows">
                ${quote.seasonBreakdown
                  .map(
                    (sb) => `
                  <div class="breakdown-row">
                    <span>${sb.nights} ${sb.nights === 1 ? 'noche' : 'noches'} · ${escape(sb.label)}</span>
                    <span class="mono">${escape(DataModels.formatCurrency(sb.subtotal, cur))}</span>
                  </div>`
                  )
                  .join('')}
                ${quote.extrasItems
                  .map(
                    (ex) => `
                  <div class="breakdown-row is-extra">
                    <span>+ ${escape(ex.name)}</span>
                    <span class="mono">${escape(DataModels.formatCurrency(ex.total, cur))}</span>
                  </div>`
                  )
                  .join('')}
              </div>

              <details class="nightly-details">
                <summary>Ver tarifa de cada noche</summary>
                <div class="nightly-list">
                  ${quote.nightlyItems
                    .map(
                      (n) => `
                    <div class="nightly-item">
                      <span class="mono">${escape(CalendarEngine.formatShortDate(n.date))}</span>
                      <span>${escape(n.seasonLabel)}</span>
                      <strong class="mono">${escape(DataModels.formatCurrency(n.rate, cur))}</strong>
                    </div>`
                    )
                    .join('')}
                </div>
              </details>

              <div class="quote-totals">
                <div class="total-row">
                  <span>Total Estadía</span>
                  <strong class="mono total-amount">${escape(DataModels.formatCurrency(quote.totalAmount, cur))}</strong>
                </div>
                <div class="deposit-row">
                  <span>Seña requerida (${quote.depositPct}%)</span>
                  <strong class="mono">${escape(DataModels.formatCurrency(quote.depositAmount, cur))}</strong>
                </div>
                <div class="balance-row">
                  <span>Saldo al ingresar</span>
                  <span class="mono">${escape(DataModels.formatCurrency(quote.balanceAmount, cur))}</span>
                </div>
              </div>

              <div class="savings-callout">
                <div>
                  <strong>Ahorro Directo vs Booking / Airbnb (~${quote.directSavingsPct}%)</strong>
                  <span>Evitás comisiones de portales (${escape(DataModels.formatCurrency(quote.portalEstimatedTotal, cur))} est. en portales)</span>
                </div>
                <strong class="mono savings-pill">-${escape(DataModels.formatCurrency(quote.directSavingsAmount, cur))}</strong>
              </div>
            </div>

            <form class="checkout-form" id="guest-checkout-form" data-action="submit-guest-booking">
              <h4 class="sub-heading">Completar Solicitud de Reserva</h4>
              <div class="form-grid-2">
                <label class="field">
                  <span>Nombre y Apellido *</span>
                  <input type="text" name="guestName" required placeholder="Ej. Sofía Martínez" value="${escape(ui.draftGuestName || '')}" />
                </label>
                <label class="field">
                  <span>WhatsApp *</span>
                  <input type="tel" name="guestWhatsapp" required placeholder="Ej. +54 9 11 5555 1234" value="${escape(ui.draftGuestWhatsapp || '')}" />
                </label>
              </div>
              <div class="form-grid-2">
                <label class="field">
                  <span>Cantidad de huéspedes *</span>
                  <select name="guestsCount">
                    ${Array.from({ length: Number(selectedUnit.maxGuests) || 4 }, (_, idx) => {
                      const val = idx + 1;
                      const sel = (Number(ui.draftGuestsCount) || 2) === val ? 'selected' : '';
                      return `<option value="${val}" ${sel}>${val} ${val === 1 ? 'huésped' : 'huéspedes'}</option>`;
                    }).join('')}
                  </select>
                </label>
                <label class="field">
                  <span>Email (opcional)</span>
                  <input type="email" name="guestEmail" placeholder="tu@email.com" value="${escape(ui.draftGuestEmail || '')}" />
                </label>
              </div>
              <label class="field">
                <span>Notas o pedidos especiales (opcional)</span>
                <textarea name="notes" rows="2" placeholder="Hora estimada de llegada, cuna, viaje con mascota, etc.">${escape(ui.draftNotes || '')}</textarea>
              </label>

              <button type="submit" class="btn btn-primary btn-full btn-lg">
                Confirmar Reserva y Ver Alias de Seña
              </button>
              <p class="checkout-footnote">
                Genera tu código único <strong>RD-XXXX</strong> y te muestra el Alias para transferir la seña y enviarla por WhatsApp.
              </p>
            </form>
          `
              : `
            <div class="quote-placeholder">
              <div class="placeholder-icon" aria-hidden="true">📅</div>
              <h4>Seleccioná Check-In y Check-Out</h4>
              <p>
                Tocá tu día de llegada y tu día de salida en el calendario de <strong>${escape(selectedUnit.name)}</strong>.
                Calculamos al instante la tarifa por temporada, adicionales y tu ahorro directo del ${Number(state.complex.directSavingsPct) || 18}%.
              </p>
              <div class="mini-rate-card">
                <span>Tarifa base (${escape(state.complex.seasons.labels.low)})</span>
                <strong class="mono">${escape(DataModels.formatCurrency(selectedUnit.baseRate, cur))} / noche</strong>
              </div>
            </div>
          `
          }
        </div>
      `;

    return `
      <section class="booking-workspace" id="booking-workspace">
        <div class="section-header-row">
          <div>
            <p class="section-eyebrow">Disponibilidad Real en Vivo</p>
            <h2 class="section-title">Calendario & Cotizador Directo</h2>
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
                class="btn btn-outline btn-sm"
                data-action="cal-prev-month"
                ${offset <= 0 ? 'disabled' : ''}
              >← Mes anterior</button>
              <span class="cal-unit-indicator">Mostrando disponibilidad de <strong>${escape(selectedUnit.name)}</strong></span>
              <button
                type="button"
                class="btn btn-outline btn-sm"
                data-action="cal-next-month"
              >Mes siguiente →</button>
            </div>

            <div class="calendar-legend" aria-label="Referencias del calendario">
              <span class="legend-item"><i class="dot dot-free"></i> Disponible</span>
              <span class="legend-item"><i class="dot dot-high"></i> Temp. Alta / Finde Largo</span>
              <span class="legend-item"><i class="dot dot-occupied"></i> Ocupado / Bloqueado</span>
              <span class="legend-item"><i class="dot dot-selected"></i> Tu estadía</span>
            </div>

            <div class="calendars-dual">
              ${renderSingleMonthCalendar(m1Date.getFullYear(), m1Date.getMonth(), selectedUnit, occupancyMap, state, ui, todayIso)}
              ${renderSingleMonthCalendar(m2Date.getFullYear(), m2Date.getMonth(), selectedUnit, occupancyMap, state, ui, todayIso)}
            </div>

            <div class="calendar-helper-note">
              <strong>Política de estadía:</strong> ${escape(state.complex.cancelPolicy)}
            </div>
          </div>

          <div class="quote-column">
            ${rightPanelHtml}
          </div>
        </div>
      </section>
    `;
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
            <small>Seña a transferir (${c.depositPct}%)</small>
            <strong class="mono text-terracotta">${escape(DataModels.formatCurrency(booking.depositAmount, cur))}</strong>
          </div>
        </div>

        <div class="alias-transfer-card">
          <div class="alias-top">
            <div>
              <span class="alias-label">Alias / CBU para transferir la seña</span>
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
          <span>Concierge & Reglas</span>
        </button>
      </div>
    `;
  }

  function renderGuestView(state, ui) {
    const subTab = ui.guestTab === 'checkin' ? 'checkin' : 'catalog';
    return `
      <div class="guest-view">
        ${renderHero(state)}
        ${
          subTab === 'checkin'
            ? renderCheckinView(state, ui)
            : `${renderCabinsCatalog(state, ui)}${renderBookingWorkspace(state, ui)}`
        }
        ${renderConciergeWidget(state, ui)}
      </div>
    `;
  }

  return {
    buildWhatsAppUrl,
    formatBookingWhatsAppText,
    formatCheckinWhatsAppText,
    buildConciergeReply,
    renderGuestView
  };
});
