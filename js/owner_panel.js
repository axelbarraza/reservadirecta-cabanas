/* ==========================================================================
   ReservaDirecta Cabañas — Modo Dueño (PIN, Timeline 14d, Reservas WA, iCal, CRUD)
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
  const BookingFlow =
    typeof module === 'object' && module.exports
      ? require('./booking_flow.js')
      : root.RD && root.RD.BookingFlow;
  const CloudAdapter =
    typeof module === 'object' && module.exports
      ? require('./cloud_adapter.js')
      : root.RD && root.RD.CloudAdapter;
  const AuthManager =
    typeof module === 'object' && module.exports
      ? require('./auth_manager.js')
      : root.RD && root.RD.AuthManager;
  const api = factory(DataModels, CalendarEngine, BookingFlow, CloudAdapter, AuthManager);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.RD = root.RD || {};
  root.RD.OwnerPanel = api;
})(
  typeof window !== 'undefined' ? window : globalThis,
  function (DataModels, CalendarEngine, BookingFlow, CloudAdapter, AuthManager) {
    'use strict';

    function buildOwnerWhatsAppMessage(kind, booking, unit, complex, basePageUrl) {
      const cur = complex.currency || 'ARS';
      const unitName = unit ? unit.name : booking.unitId;
      const balance = Math.max(0, (Number(booking.totalAmount) || 0) - (Number(booking.depositAmount) || 0));
      const checkinDeepLink = (() => {
        const cleanBase = basePageUrl || 'https://tu-complejo.netlify.app/';
        const sep = cleanBase.includes('?') ? '&' : '?';
        return `${cleanBase}${sep}view=checkin&code=${encodeURIComponent(booking.code)}`;
      })();

      if (kind === 'deposit') {
        const depLbl = DataModels.getDepositLabel(cur);
        return [
          `Hola *${booking.guestName}*! 👋 Te escribimos desde *${complex.name}* (${complex.city}).`,
          `Recibimos tu solicitud de reserva *${booking.code}* para *${unitName}* del ${CalendarEngine.formatShortDate(booking.checkIn)} al ${CalendarEngine.formatShortDate(booking.checkOut)} (${booking.nights} noches).`,
          ``,
          `Para dejar tus fechas confirmadas, solo falta transferir ${depLbl.toLowerCase() === 'abono' ? 'el' : 'la'} ${depLbl.toLowerCase()} del *${complex.depositPct}%*:`,
          `💰 *${depLbl}:* ${DataModels.formatCurrency(booking.depositAmount, cur)}`,
          `🏦 *Alias:* ${complex.alias || 'Consultar'}`,
          complex.accountHolder ? `👤 *Titular:* ${complex.accountHolder}` : '',
          `📋 *Total estadía:* ${DataModels.formatCurrency(booking.totalAmount, cur)} (saldo ${DataModels.formatCurrency(balance, cur)} al ingresar)`,
          ``,
          `Apenas realices la transferencia envianos el comprobante por acá. ¡Muchas gracias!`
        ]
          .filter(Boolean)
          .join('\n');
      }

      if (kind === 'confirm') {
        const depLbl = DataModels.getDepositLabel(cur);
        return [
          `¡Hola *${booking.guestName}*! ✅ Tu reserva en *${complex.name}* está *CONFIRMADA*.`,
          ``,
          `🧾 *Recibo de Reserva ${booking.code}*`,
          `🏡 *Unidad:* ${unitName}`,
          `📅 *Check-In:* ${CalendarEngine.formatFullDate(booking.checkIn)} desde las ${complex.checkInTime} hs`,
          `📅 *Check-Out:* ${CalendarEngine.formatFullDate(booking.checkOut)} hasta las ${complex.checkOutTime} hs`,
          `✅ *${depLbl} acreditado:* ${DataModels.formatCurrency(booking.depositAmount, cur)}`,
          `💳 *Saldo pendiente al ingresar:* ${DataModels.formatCurrency(balance, cur)}`,
          ``,
          `¡Ya reservamos tu lugar en el bosque! Un día antes te enviamos ubicación exacta y enlace de Check-In Digital.`
        ].join('\n');
      }

      if (kind === 'checkin24h') {
        return [
          `¡Hola *${booking.guestName}*! 🌲 Mañana te esperamos en *${complex.name}* (*${unitName}*).`,
          ``,
          `📍 *Cómo llegar (Google Maps):* ${complex.mapsUrl || complex.city}`,
          `🕒 *Horario Check-In:* desde las ${complex.checkInTime} hs`,
          `📶 *WiFi:* ${complex.wifiInfo}`,
          ``,
          `Para ingresar directo y sin demoras, completá tu *Check-In Digital* (DNI, hora de llegada y patente) acá:`,
          `👉 ${checkinDeepLink}`,
          ``,
          `¡Buen viaje hacia ${complex.city || 'la cordillera'}!`
        ].join('\n');
      }

      // kind === 'review'
      const reviewLink = complex.reviewsUrl || complex.mapsUrl || '';
      return [
        `¡Muchas gracias *${booking.guestName}* por elegir *${complex.name}*! 🏔️`,
        `Fue un gusto recibirte en *${unitName}* y esperamos que hayas disfrutado tu descanso en ${complex.city || 'la Patagonia'}.`,
        ``,
        reviewLink
          ? `Como somos un proyecto independiente de reservas directas, una reseña de 5★ en Google Maps nos ayuda muchísimo:\n⭐ ${reviewLink}`
          : `Si querés dejarnos un comentario sobre tu estadía, ¡lo leemos con mucho cariño!`,
        ``,
        `Cuando quieras volver, escribinos directo por acá y mantenemos tu beneficio sin comisiones. ¡Hasta pronto!`
      ].join('\n');
    }

    function renderPinGate(state, ui) {
      const escape = DataModels.escapeHtml;
      const isDefaultPin = (state.complex.ownerPin || '1234') === '1234';

      return `
        <section class="owner-pin-section">
          <div class="pin-card">
            <div class="pin-crest" aria-hidden="true">🔐</div>
            <p class="section-eyebrow">Panel Privado del Anfitrión</p>
            <h2 class="pin-title">Modo Dueño · ${escape(state.complex.name)}</h2>
            <p class="pin-subtitle">
              Ingresá tu PIN de propietario para gestionar el timeline de 14 días, reservas, tarifas por temporada e importación/exportación iCal.
            </p>
            <form class="pin-form" data-action="unlock-owner-pin">
              <label class="field">
                <span>PIN de Acceso</span>
                <input
                  type="password"
                  name="pin"
                  inputmode="numeric"
                  autocomplete="current-password"
                  placeholder="••••"
                  required
                  autofocus
                  class="mono pin-input"
                />
              </label>
              ${ui.pinError ? `<p class="pin-error" role="alert">${escape(ui.pinError)}</p>` : ''}
              <button type="submit" class="btn btn-primary btn-full btn-lg">Desbloquear Panel</button>
            </form>
            ${
              isDefaultPin
                ? `<p class="pin-demo-hint">PIN inicial por defecto: <code class="mono">1234</code> (podés cambiarlo en Configuración).</p>`
                : ''
            }
            <button type="button" class="btn-link" data-action="switch-mode" data-mode="guest">
              ← Volver a Vista Huésped
            </button>
          </div>
        </section>
      `;
    }

    function renderTodayScheduleStrip(state) {
      const escape = DataModels.escapeHtml;
      const todayIso = CalendarEngine.getTodayISO();
      const horizonIso = CalendarEngine.addDays(todayIso, 7);
      const activeBookings = (state.bookings || []).filter(
        (b) => b.status === 'pending_deposit' || b.status === 'confirmed' || b.status === 'checkin_ready'
      );

      const events = [];
      activeBookings.forEach((b) => {
        const unit = (state.units || []).find((u) => u.id === b.unitId);
        const unitName = unit ? unit.name : b.unitId;
        const chk = (state.checkins || []).find(
          (c) => String(c.bookingCode || '').toUpperCase() === String(b.code || '').toUpperCase()
        );
        if (b.checkIn >= todayIso && b.checkIn <= horizonIso) {
          events.push({
            kind: 'in',
            date: b.checkIn,
            time: (chk && chk.eta) || state.complex.checkInTime || '14:00',
            isEta: Boolean(chk && chk.eta),
            booking: b,
            unitName,
          });
        }
        if (b.checkOut >= todayIso && b.checkOut <= horizonIso) {
          events.push({
            kind: 'out',
            date: b.checkOut,
            time: state.complex.checkOutTime || '10:00',
            isEta: false,
            booking: b,
            unitName,
          });
        }
      });

      events.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

      const cardsHtml = events.length
        ? events
            .slice(0, 6)
            .map(
              (ev) => `
          <button
            type="button"
            class="schedule-pill-card ${ev.kind === 'in' ? 'is-checkin' : 'is-checkout'}"
            data-action="owner-inspect-booking"
            data-booking-id="${escape(ev.booking.id)}"
          >
            <div class="sch-top">
              <span class="sch-badge">${ev.kind === 'in' ? '↓ Check-In' : '↑ Check-Out'}</span>
              <span class="mono sch-date">${ev.date === todayIso ? 'HOY' : escape(CalendarEngine.formatShortDate(ev.date))} · ${escape(ev.time)} hs${ev.isEta ? ' (ETA)' : ''}</span>
            </div>
            <strong>${escape(ev.unitName)}</strong>
            <small>${escape(ev.booking.guestName)} · ${escape(ev.booking.code)}</small>
          </button>`
            )
            .join('')
        : `<div class="schedule-empty">Sin ingresos o egresos programados para los próximos 7 días.</div>`;

      return `
        <div class="owner-schedule-strip">
          <div class="schedule-strip-head">
            <div>
              <strong style="font-size:0.9rem;">Agenda de Horarios (Próximos 7 días)</strong>
              <span style="font-size:0.78rem; color:var(--muted); margin-left:8px;">
                Check-In estándar: <strong class="mono">${escape(state.complex.checkInTime || '14:00')} hs</strong> · Check-Out: <strong class="mono">${escape(state.complex.checkOutTime || '10:00')} hs</strong>
              </span>
            </div>
            <button type="button" class="btn-link" data-action="switch-owner-tab" data-tab="complex">Editar horarios</button>
          </div>
          <div class="schedule-pills-grid">${cardsHtml}</div>
        </div>
      `;
    }

    function renderTimelineTab(state, ui) {
      const escape = DataModels.escapeHtml;
      const todayIso = CalendarEngine.getTodayISO();
      const startOffset = Number(ui.timelineOffset) || 0;
      const startIso = CalendarEngine.addDays(todayIso, startOffset);
      const days = [];
      for (let i = 0; i < 14; i += 1) {
        const iso = CalendarEngine.addDays(startIso, i);
        const d = CalendarEngine.parseISODate(iso);
        const season = CalendarEngine.getSeasonForDate(iso, state.complex.seasons);
        days.push({
          iso,
          dayNum: d.getDate(),
          weekday: CalendarEngine.WEEKDAY_SHORT[d.getDay()],
          monthShort: CalendarEngine.MONTH_SHORT[d.getMonth()],
          isToday: iso === todayIso,
          season
        });
      }

      const units = state.units || [];
      const rowsHtml = units
        .map((unit) => {
          const occMap = CalendarEngine.getUnitOccupancyMap(unit.id, state);
          const cellsHtml = days
            .map((day) => {
              const occ = occMap.get(day.iso);
              if (!occ) {
                return `
                  <td class="tl-cell is-free">
                    <button
                      type="button"
                      class="tl-btn"
                      data-action="owner-toggle-night"
                      data-unit-id="${escape(unit.id)}"
                      data-date="${day.iso}"
                      title="${escape(unit.name)} · ${CalendarEngine.formatShortDate(day.iso)} Libre — Clic para bloquear noche"
                    >
                      <span class="tl-cell-mark">Libre</span>
                    </button>
                  </td>
                `;
              }

              if (occ.type === 'blocked') {
                const isIcal = occ.source === 'ical';
                return `
                  <td class="tl-cell ${isIcal ? 'is-ical' : 'is-blocked'}">
                    <button
                      type="button"
                      class="tl-btn"
                      data-action="owner-toggle-night"
                      data-unit-id="${escape(unit.id)}"
                      data-date="${day.iso}"
                      title="${escape(occ.reason)} — Clic para liberar esta noche"
                    >
                      <span class="tl-cell-mark">${isIcal ? 'iCal' : 'Bloq.'}</span>
                    </button>
                  </td>
                `;
              }

              // Booking cell
              const statusMeta = DataModels.STATUS_META[occ.bookingStatus] || DataModels.STATUS_META.pending_deposit;
              const firstName = String(occ.guestName || '').split(' ')[0];
              return `
                <td class="tl-cell is-booking ${statusMeta.badgeClass}">
                  <button
                    type="button"
                    class="tl-btn"
                    data-action="owner-inspect-booking"
                    data-booking-id="${escape(occ.bookingId)}"
                    title="${escape(occ.bookingCode)} · ${escape(occ.guestName)} (${statusMeta.label}) — Clic para gestionar reserva"
                  >
                    <span class="tl-cell-code mono">${escape(occ.bookingCode.replace('RD-', ''))}</span>
                    <span class="tl-cell-name">${escape(firstName)}</span>
                  </button>
                </td>
              `;
            })
            .join('');

          return `
            <tr>
              <th class="tl-unit-col" scope="row">
                <div class="tl-unit-meta">
                  <strong>${escape(unit.name)}</strong>
                  <small>${unit.active === false ? 'Pausada · ' : ''}${Number(unit.maxGuests)} hués.</small>
                </div>
              </th>
              ${cellsHtml}
            </tr>
          `;
        })
        .join('');

      return `
        <div class="owner-section">
          ${renderTodayScheduleStrip(state)}

          <div class="owner-toolbar">
            <div>
              <h3>Timeline Multi-Cabaña (14 días · Anti-Overbooking)</h3>
              <p class="toolbar-desc">
                Tocá cualquier celda <strong>Libre</strong> para bloquear esa noche al instante, o tocá una celda <strong>Bloq. / iCal</strong> para liberarla. Los cambios impactan en vivo en el calendario del huésped.
              </p>
            </div>
            <div class="timeline-nav-btns">
              <button type="button" class="btn btn-outline btn-sm" data-action="timeline-shift" data-delta="-7">← 7 días</button>
              <button type="button" class="btn btn-outline btn-sm" data-action="timeline-shift" data-delta="0">Hoy</button>
              <button type="button" class="btn btn-outline btn-sm" data-action="timeline-shift" data-delta="7">+ 7 días →</button>
            </div>
          </div>

          <div class="timeline-legend">
            <span><i class="tl-dot free"></i> Libre (clic bloquea)</span>
            <span><i class="tl-dot pending"></i> Seña Pendiente</span>
            <span><i class="tl-dot confirmed"></i> Confirmada / Check-In</span>
            <span><i class="tl-dot blocked"></i> Bloqueo Manual (clic libera)</span>
            <span><i class="tl-dot ical"></i> Bloqueo iCal (clic libera)</span>
          </div>

          <div class="timeline-scroll-wrap">
            <table class="timeline-table">
              <thead>
                <tr>
                  <th class="tl-unit-col tl-corner">Cabaña</th>
                  ${days
                    .map(
                      (d) => `
                    <th class="tl-day-head ${d.isToday ? 'is-today' : ''} ${
                      d.season.key === 'high' || d.season.key === 'long_weekend' ? 'is-peak' : ''
                    }" title="${escape(d.season.label)}">
                      <span class="tl-wk">${escape(d.weekday)}</span>
                      <strong class="mono">${d.dayNum}</strong>
                      <span class="tl-mo">${escape(d.monthShort)}</span>
                    </th>`
                    )
                    .join('')}
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          </div>

          <div class="owner-accordions-stack">
            <details class="owner-accordion">
              <summary class="owner-accordion-sum">
                <span>Sincronización iCal (.ics) — Airbnb / Booking</span>
                <small>Exportar e importar calendarios externos</small>
              </summary>
              <div class="owner-accordion-body">
                ${renderIcalTab(state, ui)}
              </div>
            </details>

            <details class="owner-accordion">
              <summary class="owner-accordion-sum">
                <span>Bloquear rango de fechas</span>
                <small>Mantenimiento o uso personal por rango</small>
              </summary>
              <div class="owner-accordion-body">
                <form class="owner-mini-card" data-action="owner-block-range">
                  <div class="form-grid-4">
                    <label class="field">
                      <span>Cabaña</span>
                      <select name="unitId">
                        ${units.map((u) => `<option value="${escape(u.id)}">${escape(u.name)}</option>`).join('')}
                      </select>
                    </label>
                    <label class="field">
                      <span>Motivo</span>
                      <input type="text" name="reason" value="Mantenimiento / Uso dueño" required />
                    </label>
                    <label class="field">
                      <span>Desde (noche inclusive)</span>
                      <input type="date" name="fromDate" value="${todayIso}" required />
                    </label>
                    <label class="field">
                      <span>Hasta (check-out exclusivo)</span>
                      <input type="date" name="toDate" value="${CalendarEngine.addDays(todayIso, 2)}" required />
                    </label>
                  </div>
                  <button type="submit" class="btn btn-secondary btn-sm">Bloquear rango en calendario</button>
                </form>
              </div>
            </details>
          </div>
        </div>
      `;
    }

    function renderBookingsTab(state, ui) {
      const escape = DataModels.escapeHtml;
      const cur = state.complex.currency || 'ARS';
      const bookings = state.bookings || [];

      const activeBookings = bookings.filter((b) => ['pending_deposit', 'confirmed', 'checkin_ready'].includes(b.status));
      const pendingCount = bookings.filter((b) => b.status === 'pending_deposit').length;
      const confirmedRevenue = bookings
        .filter((b) => ['confirmed', 'checkin_ready', 'finished'].includes(b.status))
        .reduce((sum, b) => sum + (Number(b.totalAmount) || 0), 0);
      const checkinsCount = state.checkins ? state.checkins.length : 0;

      const filterStatus = ui.ownerBookingFilter || 'all';
      const searchQ = String(ui.ownerBookingSearch || '').trim().toLowerCase();

      const filtered = bookings.filter((b) => {
        if (filterStatus !== 'all' && b.status !== filterStatus) return false;
        if (searchQ) {
          const hay = `${b.code} ${b.guestName} ${b.guestWhatsapp} ${b.notes}`.toLowerCase();
          if (!hay.includes(searchQ)) return false;
        }
        return true;
      });

      const basePageUrl =
        typeof window !== 'undefined' && window.location
          ? `${window.location.origin}${window.location.pathname}`
          : '';

      const cardsHtml =
        filtered.length === 0
          ? `<div class="empty-card">No hay reservas que coincidan con el filtro seleccionado.</div>`
          : filtered
              .map((b) => {
                const unit = state.units.find((u) => u.id === b.unitId);
                const statusMeta = DataModels.STATUS_META[b.status] || DataModels.STATUS_META.pending_deposit;
                const checkinObj = (state.checkins || []).find(
                  (chk) => chk.bookingCode.toUpperCase() === b.code.toUpperCase()
                );
                const isHighlighted = ui.highlightedBookingId === b.id;

                const waDeposit = BookingFlow.buildWhatsAppUrl(
                  b.guestWhatsapp,
                  buildOwnerWhatsAppMessage('deposit', b, unit, state.complex, basePageUrl)
                );
                const waConfirm = BookingFlow.buildWhatsAppUrl(
                  b.guestWhatsapp,
                  buildOwnerWhatsAppMessage('confirm', b, unit, state.complex, basePageUrl)
                );
                const waCheckin24 = BookingFlow.buildWhatsAppUrl(
                  b.guestWhatsapp,
                  buildOwnerWhatsAppMessage('checkin24h', b, unit, state.complex, basePageUrl)
                );
                const waReview = BookingFlow.buildWhatsAppUrl(
                  b.guestWhatsapp,
                  buildOwnerWhatsAppMessage('review', b, unit, state.complex, basePageUrl)
                );

                return `
                  <article class="booking-mgmt-card ${isHighlighted ? 'is-highlighted' : ''}" id="bk-card-${escape(b.id)}">
                    <div class="bk-card-top">
                      <div class="bk-title-block">
                        <div class="bk-code-row">
                          <span class="bk-code mono">${escape(b.code)}</span>
                          <span class="status-pill ${statusMeta.badgeClass}">${escape(statusMeta.label)}</span>
                          ${
                            b.checkinCompleted || checkinObj
                              ? `<span class="status-pill status-checkin">✓ Check-In Digital</span>`
                              : ''
                          }
                        </div>
                        <h4>${escape(b.guestName)} · <span class="bk-unit-name">${escape(unit ? unit.name : b.unitId)}</span></h4>
                        <p class="bk-dates-line mono">
                          ${escape(CalendarEngine.formatFullDate(b.checkIn))} → ${escape(CalendarEngine.formatFullDate(b.checkOut))}
                          (${b.nights} ${b.nights === 1 ? 'noche' : 'noches'} · ${b.guestsCount} hués.)
                        </p>
                      </div>

                      <div class="bk-status-controls">
                        <label class="field-inline">
                          <span>Estado:</span>
                          <select data-action="owner-change-booking-status" data-booking-id="${escape(b.id)}">
                            ${Object.values(DataModels.STATUS_META)
                              .map(
                                (st) =>
                                  `<option value="${st.id}" ${st.id === b.status ? 'selected' : ''}>${escape(st.label)}</option>`
                              )
                              .join('')}
                          </select>
                        </label>
                        <div class="bk-amounts mono">
                          <strong>Total: ${escape(DataModels.formatCurrency(b.totalAmount, cur))}</strong>
                          <span>${escape(DataModels.getDepositLabel(cur))} (${state.complex.depositPct}%): ${escape(DataModels.formatCurrency(b.depositAmount, cur))}</span>
                        </div>
                      </div>
                    </div>

                    <div class="bk-details-row">
                      <span>📱 ${escape(b.guestWhatsapp || 'Sin teléfono')}</span>
                      ${b.guestEmail ? `<span>✉️ ${escape(b.guestEmail)}</span>` : ''}
                      ${
                        b.extras && b.extras.length > 0
                          ? `<span>✨ Extras: ${b.extras.map((e) => escape(e.name)).join(', ')}</span>`
                          : ''
                      }
                      ${b.notes ? `<span>📝 ${escape(b.notes)}</span>` : ''}
                    </div>

                    ${
                      checkinObj
                        ? `
                      <div class="bk-checkin-strip">
                        <strong>Datos Check-In Digital:</strong>
                        <span>DNI/Pas: <code class="mono">${escape(checkinObj.documentId)}</code></span>
                        <span>Llegada: <code class="mono">${escape(checkinObj.eta)} hs</code></span>
                        ${checkinObj.vehiclePlate ? `<span>Patente: <code class="mono">${escape(checkinObj.vehiclePlate)}</code></span>` : ''}
                        ${checkinObj.companionsNotes ? `<span>Notas: ${escape(checkinObj.companionsNotes)}</span>` : ''}
                      </div>
                    `
                        : ''
                    }

                    <div class="bk-wa-toolbar">
                      <span class="wa-toolbar-label">Seguimiento WhatsApp 1-Clic:</span>
                      <div class="wa-btn-group">
                        <a href="${escape(waDeposit)}" target="_blank" rel="noopener noreferrer" class="btn-wa-chip">
                          1. Pedir Seña + Alias
                        </a>
                        <a href="${escape(waConfirm)}" target="_blank" rel="noopener noreferrer" class="btn-wa-chip">
                          2. Confirmar + Recibo
                        </a>
                        <a href="${escape(waCheckin24)}" target="_blank" rel="noopener noreferrer" class="btn-wa-chip">
                          3. Ubicación + Check-In 24h
                        </a>
                        <a href="${escape(waReview)}" target="_blank" rel="noopener noreferrer" class="btn-wa-chip">
                          4. Agradecer + Reseña 5★
                        </a>
                      </div>
                      <button
                        type="button"
                        class="btn-danger-link"
                        data-action="owner-delete-booking"
                        data-booking-id="${escape(b.id)}"
                      >Eliminar</button>
                    </div>
                  </article>
                `;
              })
              .join('');

      return `
        <div class="owner-section">
          <div class="kpi-grid">
            <div class="kpi-card">
              <span>Reservas Activas</span>
              <strong class="mono">${activeBookings.length}</strong>
            </div>
            <div class="kpi-card">
              <span>Pendientes de Seña</span>
              <strong class="mono text-terracotta">${pendingCount}</strong>
            </div>
            <div class="kpi-card">
              <span>Ingresos Confirmados</span>
              <strong class="mono">${escape(DataModels.formatCurrency(confirmedRevenue, cur))}</strong>
            </div>
            <div class="kpi-card">
              <span>Check-Ins Digitales</span>
              <strong class="mono">${checkinsCount}</strong>
            </div>
          </div>

          <div class="owner-accordions-stack" style="margin-bottom: 18px;">
            <details class="owner-accordion owner-savings-strip">
              <summary class="owner-accordion-sum">
                <span>Ahorro Real vs Portales (${Number(state.complex.directSavingsPct) || 18}%)</span>
                <small class="mono">Simular ahorro mensual y anual</small>
              </summary>
              <div class="owner-accordion-body">
                ${renderCommissionSavingsCalculator(state, ui)}
              </div>
            </details>

            <details class="owner-accordion">
              <summary class="owner-accordion-sum">
                <span>+ Cargar reserva manual (WhatsApp / Teléfono)</span>
                <small>Bloquea fechas al instante</small>
              </summary>
              <div class="owner-accordion-body">
                <form class="owner-mini-card" data-action="owner-create-manual-booking">
                  <div class="form-grid-3">
                    <label class="field">
                      <span>Cabaña</span>
                      <select name="unitId">
                        ${(state.units || []).map((u) => `<option value="${escape(u.id)}">${escape(u.name)}</option>`).join('')}
                      </select>
                    </label>
                    <label class="field">
                      <span>Huésped *</span>
                      <input type="text" name="guestName" required placeholder="Nombre y apellido" />
                    </label>
                    <label class="field">
                      <span>WhatsApp</span>
                      <input type="tel" name="guestWhatsapp" placeholder="+54 9 ..." />
                    </label>
                  </div>
                  <div class="form-grid-3">
                    <label class="field">
                      <span>Check-In</span>
                      <input type="date" name="checkIn" value="${CalendarEngine.addDays(CalendarEngine.getTodayISO(), 1)}" required />
                    </label>
                    <label class="field">
                      <span>Check-Out</span>
                      <input type="date" name="checkOut" value="${CalendarEngine.addDays(CalendarEngine.getTodayISO(), 3)}" required />
                    </label>
                    <label class="field">
                      <span>Estado inicial</span>
                      <select name="status">
                        <option value="confirmed">Confirmada</option>
                        <option value="pending_deposit">Pendiente Seña</option>
                      </select>
                    </label>
                  </div>
                  <button type="submit" class="btn btn-primary btn-sm">Registrar reserva directa</button>
                </form>
              </div>
            </details>
          </div>

          <div class="owner-toolbar">
            <div class="filter-bar">
              ${[
                { id: 'all', label: 'Todas' },
                { id: 'pending_deposit', label: 'Pendiente Seña' },
                { id: 'confirmed', label: 'Confirmadas' },
                { id: 'checkin_ready', label: 'Check-In Listo' },
                { id: 'finished', label: 'Finalizadas' },
                { id: 'cancelled', label: 'Canceladas' }
              ]
                .map(
                  (f) => `
                <button
                  type="button"
                  class="filter-chip ${filterStatus === f.id ? 'is-active' : ''}"
                  data-action="owner-filter-bookings"
                  data-status="${f.id}"
                >${f.label}</button>`
                )
                .join('')}
            </div>

            <input
              type="search"
              class="search-input"
              placeholder="Buscar por código RD- o huésped..."
              value="${escape(ui.ownerBookingSearch || '')}"
              data-action="owner-search-bookings"
            />
          </div>

          <div class="bookings-list">
            ${cardsHtml}
          </div>
        </div>
      `;
    }

    function renderIcalTab(state, ui) {
      const escape = DataModels.escapeHtml;
      const units = state.units || [];

      const exportCardsHtml = units
        .map((u) => {
          const bookingsCount = (state.bookings || []).filter(
            (b) => b.unitId === u.id && CalendarEngine.bookingBlocksDates(b, state.complex)
          ).length;
          const icalNights = (state.blockedDates || []).filter(
            (d) => d.unitId === u.id && d.source === 'ical'
          ).length;
          const manualNights = (state.blockedDates || []).filter(
            (d) => d.unitId === u.id && d.source !== 'ical'
          ).length;

          return `
            <div class="ical-unit-card">
              <div class="ical-unit-info">
                <strong>${escape(u.name)}</strong>
                <small>
                  ${bookingsCount} reservas activas · ${manualNights} noches bloq. manual · ${icalNights} noches importadas iCal
                </small>
              </div>
              <div class="ical-unit-actions">
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  data-action="owner-export-ics"
                  data-unit-id="${escape(u.id)}"
                >
                  Exportar .ics
                </button>
                ${
                  icalNights > 0
                    ? `<button
                        type="button"
                        class="btn btn-outline btn-sm"
                        data-action="owner-clear-unit-ical"
                        data-unit-id="${escape(u.id)}"
                      >Limpiar iCal (${icalNights})</button>`
                    : ''
                }
              </div>
            </div>
          `;
        })
        .join('');

      return `
        <div class="owner-section">
          <div class="owner-two-col">
            <div class="owner-card">
              <h3>Exportar Calendario iCal (.ics)</h3>
              <p class="toolbar-desc">
                Descargá el archivo <code class="mono">.ics</code> estándar VCALENDAR de cada cabaña para importarlo en Airbnb, Booking.com o Google Calendar y evitar dobles reservas.
              </p>
              <div class="ical-units-list">
                ${exportCardsHtml}
              </div>
            </div>

            <form class="owner-card" data-action="owner-import-ics" id="owner-ical-import-form">
              <div class="ical-import-head">
                <h3>Importar .ics desde Airbnb / Booking</h3>
                <button type="button" class="btn-link" data-action="fill-sample-ics">Cargar .ics de ejemplo</button>
              </div>
              <p class="toolbar-desc">
                Subí un archivo <code class="mono">.ics</code> o pegá su contenido para bloquear automáticamente todas las fechas <code class="mono">DTSTART / DTEND</code> en tu calendario.
              </p>

              <div class="form-grid-2">
                <label class="field">
                  <span>Cabaña destino</span>
                  <select name="unitId">
                    ${units.map((u) => `<option value="${escape(u.id)}">${escape(u.name)}</option>`).join('')}
                  </select>
                </label>
                <label class="field">
                  <span>Etiqueta / Portal origen</span>
                  <input type="text" name="sourceLabel" value="Airbnb / Booking (iCal)" required />
                </label>
              </div>

              <label class="field">
                <span>Subir archivo .ics (opcional)</span>
                <input type="file" accept=".ics,text/calendar" data-action="read-ics-file" />
              </label>

              <label class="field">
                <span>O pegá aquí el texto VCALENDAR (.ics)</span>
                <textarea
                  name="icsText"
                  id="ical-paste-textarea"
                  rows="7"
                  class="mono"
                  placeholder="BEGIN:VCALENDAR&#10;VERSION:2.0&#10;BEGIN:VEVENT&#10;DTSTART;VALUE=DATE:20261215&#10;DTEND;VALUE=DATE:20261218&#10;SUMMARY:Airbnb Reserva&#10;END:VEVENT&#10;END:VCALENDAR"
                >${escape(ui.icalDraftText || '')}</textarea>
              </label>

              <button type="submit" class="btn btn-primary btn-full">
                Importar y Bloquear Fechas en el Calendario
              </button>
            </form>
          </div>
        </div>
      `;
    }

    function renderTeamUsersSection(state, ui) {
      const escape = DataModels.escapeHtml;
      const slug = state.complex.slug;
      const users = AuthManager ? AuthManager.getTeamUsers(slug) : [];
      const activeUserId = ui.currentUser ? ui.currentUser.userId : '';

      const rowsHtml =
        users.length === 0
          ? `<p class="toolbar-desc">Todavía no hay usuarios registrados para este complejo. Creá tu cuenta desde <strong>Cuenta / Dueños</strong> o agregá un integrante abajo.</p>`
          : users
              .map((u) => {
                const isSelf = activeUserId && activeUserId === u.id;
                const roleLabel = u.role === 'reception' ? 'Recepción' : 'Dueño';
                return `
                  <div class="team-user-row">
                    <div>
                      <strong>${escape(u.name)} ${isSelf ? '<small>(Tu sesión)</small>' : ''}</strong>
                      <span class="mono">${escape(u.email)}</span>
                    </div>
                    <div class="team-user-actions">
                      <span class="status-pill ${u.role === 'owner' ? 'status-confirmed' : 'status-finished'}">${escape(roleLabel)}</span>
                      ${
                        !isSelf
                          ? `<button
                              type="button"
                              class="btn-danger-link"
                              data-action="owner-remove-team-user"
                              data-user-id="${escape(u.id)}"
                            >Quitar</button>`
                          : ''
                      }
                    </div>
                  </div>
                `;
              })
              .join('');

      return `
        <div class="team-users-wrap">
          <div class="team-users-list">${rowsHtml}</div>
          <form class="owner-subform" data-action="owner-add-team-user">
            <h4>Agregar colaborador / usuario del complejo</h4>
            <div class="form-grid-4">
              <label class="field">
                <span>Nombre *</span>
                <input type="text" name="name" required placeholder="Ej. Martín Recepción" />
              </label>
              <label class="field">
                <span>Correo electrónico *</span>
                <input type="email" name="email" required placeholder="recepcion@complejo.com" />
              </label>
              <label class="field">
                <span>Contraseña (mín. 6) *</span>
                <input type="password" name="password" required minlength="6" placeholder="••••••••" />
              </label>
              <label class="field">
                <span>Rol</span>
                <select name="role">
                  <option value="reception">Recepción</option>
                  <option value="owner">Dueño</option>
                </select>
              </label>
            </div>
            <button type="submit" class="btn btn-primary btn-sm">+ Agregar Usuario</button>
          </form>
        </div>
      `;
    }

    function renderSettingsTab(state, ui, cloudCreds) {
      const escape = DataModels.escapeHtml;
      const c = state.complex;
      const cur = c.currency || 'ARS';
      const units = state.units || [];
      const editingUnit = ui.editingUnitId ? units.find((u) => u.id === ui.editingUnitId) : null;

      return `
        <div class="owner-section owner-accordions-stack">
          <!-- 1. CRUD de Cabañas -->
          <details class="owner-accordion" open>
            <summary class="owner-accordion-sum">
              <span>Cabañas & Unidades (${units.length})</span>
              <small>Agregar, editar, pausar o eliminar unidades</small>
            </summary>
            <div class="owner-accordion-body">
              <div class="units-admin-grid">
                ${units
                  .map(
                    (u) => `
                  <div class="unit-admin-item ${u.active === false ? 'is-paused' : ''}">
                    <div>
                      <div class="unit-admin-title">
                        <strong>${escape(u.name)}</strong>
                        <span class="status-pill ${u.active !== false ? 'status-confirmed' : 'status-cancelled'}">${u.active !== false ? 'Activa' : 'Pausada'}</span>
                      </div>
                      <small>${escape(u.subtitle)} · Hasta ${u.maxGuests} pers. · ${u.areaSqm} m² · Base ${escape(DataModels.formatCurrency(u.baseRate, cur))}</small>
                    </div>
                    <div class="unit-admin-btns">
                      <button type="button" class="btn btn-outline btn-sm" data-action="owner-edit-unit" data-unit-id="${escape(u.id)}">Editar</button>
                      <button type="button" class="btn btn-outline btn-sm" data-action="owner-toggle-unit-active" data-unit-id="${escape(u.id)}">${u.active !== false ? 'Pausar' : 'Activar'}</button>
                      ${
                        units.length > 1
                          ? `<button type="button" class="btn-danger-link" data-action="owner-delete-unit" data-unit-id="${escape(u.id)}">Eliminar</button>`
                          : ''
                      }
                    </div>
                  </div>`
                  )
                  .join('')}
              </div>

              <form class="owner-subform" data-action="owner-save-unit" id="owner-unit-crud-form">
                <div class="ical-import-head">
                  <h4>${editingUnit ? `Editando: ${escape(editingUnit.name)}` : 'Agregar Nueva Cabaña'}</h4>
                  ${
                    editingUnit
                      ? `<button type="button" class="btn-link" data-action="owner-cancel-edit-unit">Cancelar edición</button>`
                      : ''
                  }
                </div>
                <input type="hidden" name="unitId" value="${escape(editingUnit ? editingUnit.id : '')}" />
                <div class="form-grid-3">
                  <label class="field">
                    <span>Nombre de la cabaña *</span>
                    <input type="text" name="name" required value="${escape(editingUnit ? editingUnit.name : '')}" placeholder="Ej. Cabaña Coihue" />
                  </label>
                  <label class="field">
                    <span>Subtítulo</span>
                    <input type="text" name="subtitle" value="${escape(editingUnit ? editingUnit.subtitle : '')}" placeholder="Ej. Vista panorámica al lago" />
                  </label>
                  <label class="field">
                    <span>Tarifa Base Noche (${cur}) *</span>
                    <input type="number" name="baseRate" min="0" required class="mono" value="${editingUnit ? Number(editingUnit.baseRate) : 95000}" />
                  </label>
                </div>
                <div class="form-grid-3">
                  <label class="field">
                    <span>Capacidad máxima (huéspedes) *</span>
                    <input type="number" name="maxGuests" min="1" max="20" required class="mono" value="${editingUnit ? Number(editingUnit.maxGuests) : 4}" />
                  </label>
                  <label class="field">
                    <span>Superficie (m²)</span>
                    <input type="number" name="areaSqm" min="15" max="500" class="mono" value="${editingUnit ? Number(editingUnit.areaSqm) : 55}" />
                  </label>
                  <label class="field">
                    <span>Distribución de camas</span>
                    <input type="text" name="beds" value="${escape(editingUnit ? editingUnit.beds : '')}" placeholder="1 Queen + 2 individuales" />
                  </label>
                </div>
                <div class="form-grid-2">
                  <label class="field">
                    <span>URL de foto (opcional)</span>
                    <input type="url" name="photoUrl" value="${escape(editingUnit ? editingUnit.photoUrl : '')}" placeholder="https://..." />
                  </label>
                  <label class="field">
                    <span>Amenities (separadas por coma)</span>
                    <input type="text" name="amenities" value="${escape(editingUnit ? (editingUnit.amenities || []).join(', ') : 'Hogar a leña, WiFi Fibra, Parrilla privada')}" />
                  </label>
                </div>
                <label class="field">
                  <span>Descripción</span>
                  <textarea name="description" rows="2">${escape(editingUnit ? editingUnit.description : '')}</textarea>
                </label>
                <button type="submit" class="btn btn-primary btn-sm">
                  ${editingUnit ? 'Guardar Cambios de Cabaña' : '+ Crear Cabaña'}
                </button>
              </form>
            </div>
          </details>

          <!-- 2. Equipo y Usuarios del Complejo -->
          <details class="owner-accordion" open>
            <summary class="owner-accordion-sum">
              <span>Equipo y Usuarios del Complejo</span>
              <small>Cuentas con rol Dueño o Recepción</small>
            </summary>
            <div class="owner-accordion-body">
              ${renderTeamUsersSection(state, ui)}
            </div>
          </details>

          <!-- 3. Temporadas, Tarifas y Extras -->
          <details class="owner-accordion">
            <summary class="owner-accordion-sum">
              <span>Temporadas, Tarifas y Adicionales</span>
              <small>Multiplicadores estacionales, findes largos y extras</small>
            </summary>
            <div class="owner-accordion-body settings-stack">
              <form class="owner-card" data-action="owner-save-seasons">
                <h4>Tarifas por Temporada y Finde Largo</h4>
                <div class="form-grid-4">
                  <label class="field">
                    <span>Temporada Baja (x)</span>
                    <input type="number" step="0.05" min="0.5" max="5" name="multLow" value="${c.seasons.multipliers.low}" class="mono" />
                  </label>
                  <label class="field">
                    <span>Temporada Media (x)</span>
                    <input type="number" step="0.05" min="0.5" max="5" name="multMid" value="${c.seasons.multipliers.mid}" class="mono" />
                  </label>
                  <label class="field">
                    <span>Temporada Alta (x)</span>
                    <input type="number" step="0.05" min="0.5" max="5" name="multHigh" value="${c.seasons.multipliers.high}" class="mono" />
                  </label>
                  <label class="field">
                    <span>Finde Largo (x)</span>
                    <input type="number" step="0.05" min="0.5" max="5" name="multLongWeekend" value="${c.seasons.multipliers.long_weekend}" class="mono" />
                  </label>
                </div>

                <div class="form-grid-2">
                  <label class="field">
                    <span>Meses Temporada Alta (1-12 separados por coma)</span>
                    <input type="text" name="highMonths" value="${escape((c.seasons.highMonths || []).join(', '))}" class="mono" />
                  </label>
                  <label class="field">
                    <span>Meses Temporada Media (1-12 separados por coma)</span>
                    <input type="text" name="midMonths" value="${escape((c.seasons.midMonths || []).join(', '))}" class="mono" />
                  </label>
                </div>

                <label class="field">
                  <span>Fechas Finde Largo (YYYY-MM-DD separadas por coma)</span>
                  <textarea name="longWeekendDates" rows="2" class="mono">${escape((c.seasons.longWeekendDates || []).join(', '))}</textarea>
                </label>

                <button type="submit" class="btn btn-secondary btn-sm">Actualizar Reglas de Temporada</button>
              </form>

              <div class="owner-card">
                <h4>Extras Opcionales de Reserva</h4>
                <div class="extras-admin-list">
                  ${(c.extras || [])
                    .map(
                      (ex) => `
                    <div class="extra-admin-row">
                      <div>
                        <strong>${escape(ex.name)}</strong>
                        <span class="mono">${escape(DataModels.formatCurrency(ex.price, cur))} · ${ex.billing === 'per_night' ? 'Por noche' : 'Por estadía'}</span>
                        <small>${escape(ex.description || '')}</small>
                      </div>
                      <button
                        type="button"
                        class="btn-danger-link"
                        data-action="owner-delete-extra"
                        data-extra-id="${escape(ex.id)}"
                      >Quitar</button>
                    </div>`
                    )
                    .join('')}
                </div>

                <form class="owner-subform" data-action="owner-add-extra">
                  <h4>Agregar nuevo adicional</h4>
                  <div class="form-grid-4">
                    <label class="field">
                      <span>Nombre *</span>
                      <input type="text" name="name" required placeholder="Ej. Traslado Aeropuerto" />
                    </label>
                    <label class="field">
                      <span>Precio *</span>
                      <input type="number" name="price" min="0" required class="mono" placeholder="18000" />
                    </label>
                    <label class="field">
                      <span>Modalidad</span>
                      <select name="billing">
                        <option value="per_stay">Por estadía</option>
                        <option value="per_night">Por noche</option>
                      </select>
                    </label>
                    <label class="field">
                      <span>Descripción breve</span>
                      <input type="text" name="description" placeholder="Opcional" />
                    </label>
                  </div>
                  <button type="submit" class="btn btn-outline btn-sm">+ Agregar Extra</button>
                </form>
              </div>
            </div>
          </details>

          <!-- 4. Datos del Complejo, Alias, PIN & Nube -->
          <details class="owner-accordion">
            <summary class="owner-accordion-sum">
              <span>Datos del Complejo, Alias, PIN y Nube</span>
              <small>Pagos, políticas, enlace directo y sincronización Supabase</small>
            </summary>
            <div class="owner-accordion-body settings-stack">
              <form class="owner-card" data-action="owner-save-complex">
                <h4>Datos del Complejo, Pagos y Políticas</h4>
                <div class="form-grid-3">
                  <label class="field">
                    <span>Nombre del Complejo *</span>
                    <input type="text" name="name" value="${escape(c.name)}" required />
                  </label>
                  <label class="field">
                    <span>Ciudad / Destino</span>
                    <input type="text" name="city" value="${escape(c.city)}" />
                  </label>
                  <label class="field">
                    <span>Moneda</span>
                    <select name="currency">
                      <option value="ARS" ${cur === 'ARS' ? 'selected' : ''}>ARS ($ Pesos Arg.)</option>
                      <option value="CLP" ${cur === 'CLP' ? 'selected' : ''}>CLP ($ Pesos Ch.)</option>
                      <option value="USD" ${cur === 'USD' ? 'selected' : ''}>USD (US$ Dólares)</option>
                    </select>
                  </label>
                </div>

                <label class="field">
                  <span>Descripción / Tagline editorial</span>
                  <input type="text" name="tagline" value="${escape(c.tagline)}" />
                </label>

                <div class="form-grid-3">
                  <label class="field">
                    <span>WhatsApp del anfitrión</span>
                    <input type="text" name="whatsapp" value="${escape(c.whatsapp)}" class="mono" placeholder="5492944001122" />
                  </label>
                  <label class="field">
                    <span>Alias / CBU para señas</span>
                    <input type="text" name="alias" value="${escape(c.alias)}" class="mono" />
                  </label>
                  <label class="field">
                    <span>Titular de la cuenta</span>
                    <input type="text" name="accountHolder" value="${escape(c.accountHolder)}" />
                  </label>
                </div>

                <div class="form-grid-4">
                  <label class="field">
                    <span>Check-In</span>
                    <input type="text" name="checkInTime" value="${escape(c.checkInTime)}" class="mono" />
                  </label>
                  <label class="field">
                    <span>Check-Out</span>
                    <input type="text" name="checkOutTime" value="${escape(c.checkOutTime)}" class="mono" />
                  </label>
                  <label class="field">
                    <span>% Seña requerida</span>
                    <input type="number" name="depositPct" min="0" max="100" value="${Number(c.depositPct)}" class="mono" />
                  </label>
                  <label class="field">
                    <span>% Ahorro vs portales</span>
                    <input type="number" name="directSavingsPct" min="0" max="50" value="${Number(c.directSavingsPct || 18)}" class="mono" />
                  </label>
                </div>

                <div class="form-grid-2">
                  <label class="field">
                    <span>Link Google Maps (Ubicación)</span>
                    <input type="url" name="mapsUrl" value="${escape(c.mapsUrl)}" placeholder="https://maps.google.com/..." />
                  </label>
                  <label class="field">
                    <span>Link Reseñas Google Maps (5★)</span>
                    <input type="url" name="reviewsUrl" value="${escape(c.reviewsUrl)}" placeholder="https://g.page/r/..." />
                  </label>
                </div>

                <div class="form-grid-2">
                  <label class="field">
                    <span>Info WiFi / Home Office</span>
                    <input type="text" name="wifiInfo" value="${escape(c.wifiInfo)}" />
                  </label>
                  <label class="field">
                    <span>Estacionamiento</span>
                    <input type="text" name="parkingInfo" value="${escape(c.parkingInfo)}" />
                  </label>
                </div>

                <div class="form-grid-2">
                  <label class="field">
                    <span>Reglas Parrilla y Leña</span>
                    <textarea name="grillRules" rows="2">${escape(c.grillRules)}</textarea>
                  </label>
                  <label class="field">
                    <span>Política de Cancelación</span>
                    <textarea name="cancelPolicy" rows="2">${escape(c.cancelPolicy)}</textarea>
                  </label>
                </div>

                <div class="form-grid-2">
                  <label class="field">
                    <span>Política de Mascotas</span>
                    <input type="text" name="petsPolicy" value="${escape(c.petsPolicy)}" />
                  </label>
                  <div class="toggles-col">
                    <label class="checkbox-inline">
                      <input type="checkbox" name="petsAllowed" ${c.petsAllowed ? 'checked' : ''} />
                      <span>Se aceptan mascotas en el complejo</span>
                    </label>
                    <label class="checkbox-inline">
                      <input type="checkbox" name="pendingBlocksDates" ${c.pendingBlocksDates !== false ? 'checked' : ''} />
                      <span>Reservas "Pendiente Seña" bloquean automáticamente las fechas</span>
                    </label>
                  </div>
                </div>

                <button type="submit" class="btn btn-primary btn-sm">Guardar Datos del Complejo</button>
              </form>

              <div class="owner-two-col">
                <form class="owner-card" data-action="owner-change-pin">
                  <h4>PIN Rápido & Enlace Compartible</h4>
                  <div class="inline-input-btn">
                    <label class="field" style="flex:1">
                      <span>PIN Modo Dueño (4-12 dígitos)</span>
                      <input type="text" name="newPin" minlength="4" maxlength="12" value="${escape(c.ownerPin || '1234')}" class="mono" required />
                    </label>
                    <button type="submit" class="btn btn-secondary btn-sm">Actualizar PIN</button>
                  </div>

                  <div class="share-url-box">
                    <span>Enlace Directo del Complejo:</span>
                    <div class="share-actions">
                      <button type="button" class="btn btn-outline btn-sm" data-action="copy-share-url" data-full="0">Copiar Link Compacto</button>
                      <button type="button" class="btn btn-outline btn-sm" data-action="copy-share-url" data-full="1">Copiar Link Completo</button>
                    </div>
                  </div>

                  <div class="share-actions" style="margin-top: 12px;">
                    <button type="button" class="btn btn-outline btn-sm" data-action="owner-export-json">Backup JSON</button>
                    <button type="button" class="btn-danger-link" data-action="owner-reset-demo">Restablecer Demo</button>
                  </div>
                </form>

                <form class="owner-card" data-action="owner-save-supabase">
                  <h4>Sincronización Nube Supabase (Opcional)</h4>
                  <p class="toolbar-desc">
                    Sin credenciales funciona 100% offline/local. Agregá URL y Anon Key pública de Supabase para sincronizar en tiempo real.
                  </p>
                  <label class="field">
                    <span>Supabase Project URL</span>
                    <input type="url" name="sbUrl" value="${escape((cloudCreds && cloudCreds.sbUrl) || '')}" placeholder="https://tu-proyecto.supabase.co" class="mono" />
                  </label>
                  <label class="field">
                    <span>Supabase Anon Key (pública)</span>
                    <input type="text" name="sbKey" value="${escape((cloudCreds && cloudCreds.sbKey) || '')}" placeholder="eyJhbGciOi..." class="mono" />
                  </label>
                  <div class="share-actions">
                    <button type="submit" class="btn btn-primary btn-sm">Guardar y Sincronizar</button>
                    <button type="button" class="btn btn-outline btn-sm" data-action="owner-sync-now">Sincronizar Ahora</button>
                  </div>
                </form>
              </div>
            </div>
          </details>
        </div>
      `;
    }

    function computeCommissionSavings(bookingsPerMonth, avgStayValue, commissionPct) {
      const qty = Math.max(0, Number(bookingsPerMonth) || 0);
      const avg = Math.max(0, Number(avgStayValue) || 0);
      const pct = Math.max(0, Math.min(50, Number(commissionPct) || 18));
      const monthlyRevenue = qty * avg;
      const monthlySaved = Math.round(monthlyRevenue * (pct / 100));
      const annualSaved = monthlySaved * 12;
      return { qty, avg, pct, monthlyRevenue, monthlySaved, annualSaved };
    }

    function renderCommissionSavingsCalculator(state, ui) {
      const escape = DataModels.escapeHtml;
      const cur = state.complex.currency || 'ARS';
      const defaultAvg =
        state.units && state.units[0] ? Math.round((Number(state.units[0].baseRate) || 95000) * 3) : 285000;
      const qty = ui.calcBookingsPerMonth != null ? ui.calcBookingsPerMonth : 8;
      const avg = ui.calcAvgBookingValue != null ? ui.calcAvgBookingValue : defaultAvg;
      const pct = Number(state.complex.directSavingsPct) || 18;
      const calc = computeCommissionSavings(qty, avg, pct);

      return `
        <section class="savings-calc-card" aria-label="Calculadora de ahorro en comisiones">
          <div class="savings-calc-controls">
            <label class="field">
              <span>Reservas directas / mes</span>
              <input
                type="number"
                min="0"
                max="500"
                step="1"
                value="${Number(qty)}"
                class="mono"
                data-action="calc-savings-input"
                data-field="qty"
              />
            </label>
            <label class="field">
              <span>Estadía promedio (${escape(cur)})</span>
              <input
                type="number"
                min="0"
                step="1000"
                value="${Number(avg)}"
                class="mono"
                data-action="calc-savings-input"
                data-field="avg"
              />
            </label>
          </div>

          <div class="savings-calc-results">
            <div class="calc-stat">
              <small>Ahorro mensual (${calc.pct}%)</small>
              <strong class="mono" id="owner-calc-monthly">${escape(DataModels.formatCurrency(calc.monthlySaved, cur))}</strong>
            </div>
            <div class="calc-stat is-annual">
              <small>Ahorro anual proyectado</small>
              <strong class="mono" id="owner-calc-annual">${escape(DataModels.formatCurrency(calc.annualSaved, cur))}</strong>
            </div>
          </div>
        </section>
      `;
    }

    function normalizeOwnerTab(rawTab) {
      if (rawTab === 'bookings') return 'bookings';
      if (rawTab === 'complex' || rawTab === 'settings') return 'complex';
      return 'calendar';
    }

    function renderOwnerView(state, ui, cloudCreds) {
      const escape = DataModels.escapeHtml;
      if (!ui.ownerUnlocked) {
        return renderPinGate(state, ui);
      }

      const activeTab = normalizeOwnerTab(ui.ownerTab);
      const tabs = [
        { id: 'calendar', label: 'Calendario' },
        { id: 'bookings', label: `Reservas (${(state.bookings || []).length})` },
        { id: 'complex', label: 'Mi Complejo & Usuarios' }
      ];

      let bodyHtml = '';
      if (activeTab === 'bookings') bodyHtml = renderBookingsTab(state, ui);
      else if (activeTab === 'complex') bodyHtml = renderSettingsTab(state, ui, cloudCreds);
      else bodyHtml = renderTimelineTab(state, ui);

      return `
        <section class="owner-view">
          <div class="owner-header-bar">
            <div>
              <p class="section-eyebrow">Gestión Directa · 0% Comisión</p>
              <h2 class="owner-title">${escape(state.complex.name)}</h2>
            </div>
            <div class="owner-header-actions">
              ${
                ui.currentUser
                  ? `<span class="license-pill">${escape(ui.currentUser.name)}</span>`
                  : state.complex.licenseToken
                  ? `<span class="license-pill mono">${escape(state.complex.licenseToken)}</span>`
                  : ''
              }
              <button type="button" class="btn btn-outline btn-sm" data-action="open-auth-modal">
                Cuenta
              </button>
              <button type="button" class="btn btn-outline btn-sm" data-action="lock-owner-pin">
                Bloquear
              </button>
            </div>
          </div>

          <nav class="owner-tabs" aria-label="Secciones del panel de propietario">
            ${tabs
              .map(
                (t) => `
              <button
                type="button"
                class="owner-tab-btn ${activeTab === t.id ? 'is-active' : ''}"
                data-action="switch-owner-tab"
                data-tab="${t.id}"
              >${escape(t.label)}</button>`
              )
              .join('')}
          </nav>

          ${bodyHtml}
        </section>
      `;
    }

    return {
      buildOwnerWhatsAppMessage,
      computeCommissionSavings,
      renderOwnerView
    };
  }
);
