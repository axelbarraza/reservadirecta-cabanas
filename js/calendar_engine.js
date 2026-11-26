/* ==========================================================================
   ReservaDirecta Cabañas — Motor de Calendario, Temporadas, Tarifas e iCal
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
  root.RD.CalendarEngine = api;
})(typeof window !== 'undefined' ? window : globalThis, function (DataModels) {
  'use strict';

  const MONTH_NAMES = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];

  const MONTH_SHORT = [
    'ene', 'feb', 'mar', 'abr', 'may', 'jun',
    'jul', 'ago', 'sep', 'oct', 'nov', 'dic'
  ];

  const WEEKDAY_SHORT = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const WEEKDAY_MON_FIRST = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

  function parseISODate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
    if (Number.isNaN(d.getTime())) return null;
    return d;
  }

  function toISODate(dateObj) {
    return DataModels.toLocalISODate(dateObj);
  }

  function getTodayISO(nowDate) {
    return toISODate(nowDate || new Date());
  }

  function addDays(iso, deltaDays) {
    return DataModels.addDaysISO(iso, deltaDays);
  }

  function diffNights(checkIn, checkOut) {
    const d1 = parseISODate(checkIn);
    const d2 = parseISODate(checkOut);
    if (!d1 || !d2) return 0;
    return Math.round((d2.getTime() - d1.getTime()) / 86400000);
  }

  function enumerateNights(checkIn, checkOut) {
    const nightsCount = diffNights(checkIn, checkOut);
    if (nightsCount <= 0) return [];
    const list = [];
    for (let i = 0; i < nightsCount; i += 1) {
      list.push(addDays(checkIn, i));
    }
    return list;
  }

  function formatShortDate(iso) {
    const d = parseISODate(iso);
    if (!d) return String(iso || '');
    return `${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;
  }

  function formatFullDate(iso) {
    const d = parseISODate(iso);
    if (!d) return String(iso || '');
    return `${WEEKDAY_SHORT[d.getDay()]} ${d.getDate()} ${MONTH_SHORT[d.getMonth()]} ${d.getFullYear()}`;
  }

  function getMonthGrid(year, monthIndex) {
    const first = new Date(year, monthIndex, 1, 12, 0, 0);
    const daysInMonth = new Date(year, monthIndex + 1, 0, 12, 0, 0).getDate();
    // Convert JS getDay() (0=Sun..6=Sat) to Monday-first (0=Mon..6=Sun)
    const leadingBlanks = (first.getDay() + 6) % 7;
    const cells = [];
    for (let i = 0; i < leadingBlanks; i += 1) {
      cells.push(null);
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const iso = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      cells.push({
        day,
        iso,
        isWeekend: (() => {
          const dow = new Date(year, monthIndex, day, 12, 0, 0).getDay();
          return dow === 5 || dow === 6; // Vie / Sáb nights
        })()
      });
    }
    return {
      year,
      monthIndex,
      title: `${MONTH_NAMES[monthIndex]} ${year}`,
      cells
    };
  }

  function getSeasonForDate(dateIso, seasonsConfig) {
    const cfg = seasonsConfig || {};
    const multipliers = cfg.multipliers || { low: 1.0, mid: 1.2, high: 1.45, long_weekend: 1.55 };
    const labels = cfg.labels || {
      low: 'Temporada Baja',
      mid: 'Temporada Media',
      high: 'Temporada Alta',
      long_weekend: 'Finde Largo'
    };

    const longWeekendSet = new Set(Array.isArray(cfg.longWeekendDates) ? cfg.longWeekendDates : []);
    if (longWeekendSet.has(dateIso)) {
      return {
        key: 'long_weekend',
        label: labels.long_weekend || 'Finde Largo',
        multiplier: Number(multipliers.long_weekend) || 1.55
      };
    }

    const highRanges = Array.isArray(cfg.highRanges) ? cfg.highRanges : [];
    for (let i = 0; i < highRanges.length; i += 1) {
      const r = highRanges[i];
      if (r && r.start && r.end && dateIso >= r.start && dateIso <= r.end) {
        return {
          key: 'high',
          label: labels.high || 'Temporada Alta',
          multiplier: Number(multipliers.high) || 1.45
        };
      }
    }

    const d = parseISODate(dateIso);
    const monthNum = d ? d.getMonth() + 1 : 1;
    const highMonths = Array.isArray(cfg.highMonths) ? cfg.highMonths : [1, 2, 7];
    if (highMonths.includes(monthNum)) {
      return {
        key: 'high',
        label: labels.high || 'Temporada Alta',
        multiplier: Number(multipliers.high) || 1.45
      };
    }

    const midMonths = Array.isArray(cfg.midMonths) ? cfg.midMonths : [3, 10, 11, 12];
    if (midMonths.includes(monthNum)) {
      return {
        key: 'mid',
        label: labels.mid || 'Temporada Media',
        multiplier: Number(multipliers.mid) || 1.2
      };
    }

    return {
      key: 'low',
      label: labels.low || 'Temporada Baja',
      multiplier: Number(multipliers.low) || 1.0
    };
  }

  function bookingBlocksDates(booking, complexConfig) {
    if (!booking) return false;
    const status = booking.status || 'pending_deposit';
    if (status === 'cancelled' || status === 'finished') return false;
    if (status === 'pending_deposit') {
      return !complexConfig || complexConfig.pendingBlocksDates !== false;
    }
    return status === 'confirmed' || status === 'checkin_ready';
  }

  function getUnitOccupancyMap(unitId, state, excludeBookingId) {
    const map = new Map();
    if (!state || !unitId) return map;

    const blocked = Array.isArray(state.blockedDates) ? state.blockedDates : [];
    for (let i = 0; i < blocked.length; i += 1) {
      const blk = blocked[i];
      if (blk.unitId === unitId && blk.date) {
        map.set(blk.date, {
          occupied: true,
          type: 'blocked',
          source: blk.source || 'manual',
          reason: blk.reason || 'Bloqueo propietario',
          blockId: blk.id
        });
      }
    }

    const bookings = Array.isArray(state.bookings) ? state.bookings : [];
    for (let i = 0; i < bookings.length; i += 1) {
      const b = bookings[i];
      if (excludeBookingId && b.id === excludeBookingId) continue;
      if (b.unitId !== unitId) continue;
      if (!bookingBlocksDates(b, state.complex)) continue;

      const nights = enumerateNights(b.checkIn, b.checkOut);
      for (let j = 0; j < nights.length; j += 1) {
        map.set(nights[j], {
          occupied: true,
          type: 'booking',
          bookingId: b.id,
          bookingCode: b.code,
          bookingStatus: b.status,
          guestName: b.guestName,
          reason: `Reserva ${b.code}`
        });
      }
    }

    return map;
  }

  function hasConflictInRange(unitId, checkIn, checkOut, state, excludeBookingId) {
    const nights = enumerateNights(checkIn, checkOut);
    if (nights.length === 0) {
      return { conflict: true, conflictDate: checkIn, detail: 'El check-out debe ser posterior al check-in.' };
    }
    const occupancyMap = getUnitOccupancyMap(unitId, state, excludeBookingId);
    for (let i = 0; i < nights.length; i += 1) {
      const hit = occupancyMap.get(nights[i]);
      if (hit && hit.occupied) {
        return {
          conflict: true,
          conflictDate: nights[i],
          detail: `La noche del ${formatShortDate(nights[i])} no está disponible (${hit.reason}).`
        };
      }
    }
    return { conflict: false, conflictDate: null, detail: '' };
  }

  function getNightlyRate(unit, dateIso, complexConfig) {
    const base = Number(unit && unit.baseRate) || 0;
    const season = getSeasonForDate(dateIso, complexConfig && complexConfig.seasons);
    const raw = base * season.multiplier;
    const rate = DataModels.roundRate(raw);
    return {
      date: dateIso,
      seasonKey: season.key,
      seasonLabel: season.label,
      multiplier: season.multiplier,
      rate
    };
  }

  function calculateStayQuote(unit, checkIn, checkOut, selectedExtraIds, state) {
    const nightsList = enumerateNights(checkIn, checkOut);
    const nightsCount = nightsList.length;
    const complex = (state && state.complex) || {};
    const extrasCatalog = Array.isArray(complex.extras) ? complex.extras : [];
    const selectedSet = new Set(Array.isArray(selectedExtraIds) ? selectedExtraIds : []);

    const nightlyItems = [];
    const seasonBreakdownMap = {};
    let lodgingTotal = 0;

    for (let i = 0; i < nightsList.length; i += 1) {
      const item = getNightlyRate(unit, nightsList[i], complex);
      nightlyItems.push(item);
      lodgingTotal += item.rate;

      if (!seasonBreakdownMap[item.seasonKey]) {
        seasonBreakdownMap[item.seasonKey] = {
          key: item.seasonKey,
          label: item.seasonLabel,
          nights: 0,
          subtotal: 0
        };
      }
      seasonBreakdownMap[item.seasonKey].nights += 1;
      seasonBreakdownMap[item.seasonKey].subtotal += item.rate;
    }

    const extrasItems = [];
    let extrasTotal = 0;
    for (let i = 0; i < extrasCatalog.length; i += 1) {
      const ex = extrasCatalog[i];
      if (!selectedSet.has(ex.id)) continue;
      const unitPrice = Number(ex.price) || 0;
      const total = ex.billing === 'per_night' ? unitPrice * nightsCount : unitPrice;
      extrasTotal += total;
      extrasItems.push({
        id: ex.id,
        name: ex.name,
        billing: ex.billing,
        unitPrice,
        total
      });
    }

    const totalAmount = lodgingTotal + extrasTotal;
    const depositPct = Math.max(0, Math.min(100, Number(complex.depositPct != null ? complex.depositPct : 30)));
    const depositAmount = Math.round(totalAmount * (depositPct / 100));
    const balanceAmount = Math.max(0, totalAmount - depositAmount);

    const directSavingsPct = Math.max(0, Math.min(50, Number(complex.directSavingsPct != null ? complex.directSavingsPct : 18)));
    const directSavingsAmount = Math.round(totalAmount * (directSavingsPct / 100));
    const portalEstimatedTotal = totalAmount + directSavingsAmount;

    return {
      nights: nightsCount,
      checkIn,
      checkOut,
      nightlyItems,
      seasonBreakdown: Object.values(seasonBreakdownMap),
      lodgingTotal,
      extrasItems,
      extrasTotal,
      totalAmount,
      depositPct,
      depositAmount,
      balanceAmount,
      directSavingsPct,
      directSavingsAmount,
      portalEstimatedTotal
    };
  }

  function escapeIcalText(str) {
    return String(str || '')
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,');
  }

  function toIcalDateCompact(isoDate) {
    return String(isoDate || '').replace(/-/g, '');
  }

  function toIcalUtcStamp(dateObj) {
    const d = dateObj || new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return (
      d.getUTCFullYear() +
      pad(d.getUTCMonth() + 1) +
      pad(d.getUTCDate()) +
      'T' +
      pad(d.getUTCHours()) +
      pad(d.getUTCMinutes()) +
      pad(d.getUTCSeconds()) +
      'Z'
    );
  }

  function groupContiguousBlockedDates(blockedList) {
    const sorted = blockedList
      .slice()
      .filter((b) => Boolean(parseISODate(b.date)))
      .sort((a, b) => a.date.localeCompare(b.date));

    const spans = [];
    for (let i = 0; i < sorted.length; i += 1) {
      const curr = sorted[i];
      const prevSpan = spans[spans.length - 1];
      if (
        prevSpan &&
        prevSpan.endExclusive === curr.date &&
        prevSpan.reason === (curr.reason || 'Bloqueo propietario')
      ) {
        prevSpan.endExclusive = addDays(curr.date, 1);
      } else {
        spans.push({
          start: curr.date,
          endExclusive: addDays(curr.date, 1),
          reason: curr.reason || 'Bloqueo propietario',
          source: curr.source || 'manual'
        });
      }
    }
    return spans;
  }

  function generateUnitICS(unit, state) {
    const complex = (state && state.complex) || {};
    const slug = complex.slug || 'complejo';
    const dtStamp = toIcalUtcStamp(new Date());

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      `PRODID:-//ReservaDirecta Cabanas//${escapeIcalText(complex.name || 'PMS')}//ES`,
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapeIcalText(`${complex.name || 'Complejo'} - ${unit.name}`)}`
    ];

    const bookings = (state && Array.isArray(state.bookings) ? state.bookings : []).filter(
      (b) => b.unitId === unit.id && bookingBlocksDates(b, complex)
    );

    for (let i = 0; i < bookings.length; i += 1) {
      const b = bookings[i];
      const uid = `booking-${b.code}-${slug}@reservadirecta`;
      const summary = `Reserva ${b.code} (${b.guestName})`;
      const desc = `Huéspedes: ${b.guestsCount} | Estado: ${b.status}`;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART;VALUE=DATE:${toIcalDateCompact(b.checkIn)}`,
        `DTEND;VALUE=DATE:${toIcalDateCompact(b.checkOut)}`,
        `SUMMARY:${escapeIcalText(summary)}`,
        `DESCRIPTION:${escapeIcalText(desc)}`,
        'STATUS:CONFIRMED',
        'TRANSP:OPAQUE',
        'END:VEVENT'
      );
    }

    const unitBlocked = (state && Array.isArray(state.blockedDates) ? state.blockedDates : []).filter(
      (blk) => blk.unitId === unit.id
    );
    const spans = groupContiguousBlockedDates(unitBlocked);
    for (let i = 0; i < spans.length; i += 1) {
      const sp = spans[i];
      const uid = `block-${unit.id}-${toIcalDateCompact(sp.start)}-${slug}@reservadirecta`;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART;VALUE=DATE:${toIcalDateCompact(sp.start)}`,
        `DTEND;VALUE=DATE:${toIcalDateCompact(sp.endExclusive)}`,
        `SUMMARY:${escapeIcalText(sp.reason)}`,
        `DESCRIPTION:${escapeIcalText(`Origen: ${sp.source}`)}`,
        'STATUS:CONFIRMED',
        'TRANSP:OPAQUE',
        'END:VEVENT'
      );
    }

    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }

  function parseIcalDateToken(rawVal) {
    const val = String(rawVal || '').trim();
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(val);
    if (!m) return null;
    const iso = `${m[1]}-${m[2]}-${m[3]}`;
    return parseISODate(iso) ? iso : null;
  }

  function unescapeIcalText(str) {
    return String(str || '')
      .replace(/\\n/gi, ' ')
      .replace(/\\,/g, ',')
      .replace(/\\;/g, ';')
      .replace(/\\\\/g, '\\')
      .trim();
  }

  function parseICS(icsText) {
    const raw = String(icsText || '');
    if (!raw.trim()) {
      return { eventsCount: 0, nights: [], errors: ['El contenido iCal está vacío.'] };
    }

    // RFC 5545 unfolding: CRLF or LF followed by single space or tab
    const unfolded = raw.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
    const lines = unfolded.split(/\r?\n/);

    const nightsMap = new Map();
    const errors = [];
    let eventsCount = 0;
    let inEvent = false;
    let curr = null;

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (!line) continue;

      if (line.toUpperCase() === 'BEGIN:VEVENT') {
        inEvent = true;
        curr = { start: null, end: null, summary: '', status: 'CONFIRMED', uid: '' };
        continue;
      }

      if (line.toUpperCase() === 'END:VEVENT') {
        if (inEvent && curr) {
          if (String(curr.status).toUpperCase() !== 'CANCELLED' && curr.start) {
            eventsCount += 1;
            const effectiveEnd =
              curr.end && diffNights(curr.start, curr.end) > 0 ? curr.end : addDays(curr.start, 1);
            const spanNights = Math.min(365, diffNights(curr.start, effectiveEnd));
            for (let n = 0; n < spanNights; n += 1) {
              const dateIso = addDays(curr.start, n);
              nightsMap.set(dateIso, {
                date: dateIso,
                summary: curr.summary || 'Reserva externa (iCal)',
                uid: curr.uid || ''
              });
            }
          }
        }
        inEvent = false;
        curr = null;
        continue;
      }

      if (!inEvent || !curr) continue;

      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;
      const keyPart = line.slice(0, colonIdx).toUpperCase();
      const propName = keyPart.split(';')[0];
      const propVal = line.slice(colonIdx + 1);

      if (propName === 'DTSTART') {
        curr.start = parseIcalDateToken(propVal);
      } else if (propName === 'DTEND') {
        curr.end = parseIcalDateToken(propVal);
      } else if (propName === 'SUMMARY') {
        curr.summary = unescapeIcalText(propVal);
      } else if (propName === 'STATUS') {
        curr.status = propVal.trim();
      } else if (propName === 'UID') {
        curr.uid = propVal.trim();
      }
    }

    if (eventsCount === 0 && nightsMap.size === 0) {
      errors.push('No se encontraron eventos VEVENT válidos con DTSTART en el archivo .ics.');
    }

    return {
      eventsCount,
      nights: Array.from(nightsMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
      errors
    };
  }

  return {
    MONTH_NAMES,
    MONTH_SHORT,
    WEEKDAY_SHORT,
    WEEKDAY_MON_FIRST,
    parseISODate,
    toISODate,
    getTodayISO,
    addDays,
    diffNights,
    enumerateNights,
    formatShortDate,
    formatFullDate,
    getMonthGrid,
    getSeasonForDate,
    bookingBlocksDates,
    getUnitOccupancyMap,
    hasConflictInRange,
    getNightlyRate,
    calculateStayQuote,
    generateUnitICS,
    parseICS
  };
});
