/* ==========================================================================
   ReservaDirecta Cabañas — Modelos de Datos, Defaults y Utilidades
   ========================================================================== */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.RD = root.RD || {};
  root.RD.DataModels = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const DEFAULT_PHOTO_URLS = {
    hero: './assets/hero_lodge.jpg',
    arrayan: './assets/cabin_arrayan.jpg',
    cipres: './assets/cabin_cipres.jpg',
    bosque: './assets/cabin_bosque.jpg',
    lago: './assets/cabin_lago.jpg',
    cumbre: './assets/cabin_cumbre.jpg'
  };

  function getDepositLabel(currency) {
    return String(currency || 'ARS').toUpperCase() === 'CLP' ? 'Abono' : 'Seña';
  }

  function migrateLegacyPhotoUrls(st) {
    if (!st || !st.complex) return st;
    const isLegacy = (u) => typeof u === 'string' && u.includes('images.unsplash.com');
    if (!st.complex.heroPhotoUrl || isLegacy(st.complex.heroPhotoUrl)) {
      st.complex.heroPhotoUrl = DEFAULT_PHOTO_URLS.hero;
    }
    const pool = [
      DEFAULT_PHOTO_URLS.arrayan,
      DEFAULT_PHOTO_URLS.cipres,
      DEFAULT_PHOTO_URLS.bosque,
      DEFAULT_PHOTO_URLS.lago,
      DEFAULT_PHOTO_URLS.cumbre
    ];
    if (Array.isArray(st.units)) {
      st.units.forEach((u, idx) => {
        if (!u.photoUrl || isLegacy(u.photoUrl)) {
          u.photoUrl = pool[idx % pool.length];
        }
      });
    }
    return st;
  }

  const STATUS_META = {
    pending_deposit: {
      id: 'pending_deposit',
      label: 'Pendiente Seña',
      short: 'Seña Pend.',
      badgeClass: 'status-pending',
      blocksByDefault: true
    },
    confirmed: {
      id: 'confirmed',
      label: 'Confirmada',
      short: 'Confirmada',
      badgeClass: 'status-confirmed',
      blocksByDefault: true
    },
    checkin_ready: {
      id: 'checkin_ready',
      label: 'Check-In Listo',
      short: 'Check-In OK',
      badgeClass: 'status-checkin',
      blocksByDefault: true
    },
    finished: {
      id: 'finished',
      label: 'Finalizada',
      short: 'Finalizada',
      badgeClass: 'status-finished',
      blocksByDefault: false
    },
    cancelled: {
      id: 'cancelled',
      label: 'Cancelada',
      short: 'Cancelada',
      badgeClass: 'status-cancelled',
      blocksByDefault: false
    }
  };

  const CURRENCY_CONFIG = {
    ARS: { code: 'ARS', symbol: '$', locale: 'es-AR', decimals: 0 },
    CLP: { code: 'CLP', symbol: '$', locale: 'es-CL', decimals: 0 },
    USD: { code: 'USD', symbol: 'US$', locale: 'en-US', decimals: 0 }
  };

  function slugify(value) {
    return String(value || 'complejo-patagonia')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'complejo-patagonia';
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeUrl(url, fallback) {
    const raw = String(url || '').trim();
    if (!raw) return fallback || '';
    if (
      raw.startsWith('https://') ||
      raw.startsWith('http://') ||
      raw.startsWith('data:image/') ||
      raw.startsWith('./') ||
      raw.startsWith('/')
    ) {
      return raw;
    }
    return fallback || '';
  }

  function formatCurrency(amount, currency) {
    const curKey = CURRENCY_CONFIG[currency] ? currency : 'ARS';
    const cfg = CURRENCY_CONFIG[curKey];
    const num = Math.round(Number(amount) || 0);
    try {
      const formatted = new Intl.NumberFormat(cfg.locale, {
        minimumFractionDigits: cfg.decimals,
        maximumFractionDigits: cfg.decimals
      }).format(num);
      return `${cfg.symbol} ${formatted}`;
    } catch (_) {
      return `${cfg.symbol} ${num}`;
    }
  }

  function toLocalISODate(dateObj) {
    const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function addDaysISO(isoDate, deltaDays) {
    const parts = String(isoDate).split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
    d.setDate(d.getDate() + deltaDays);
    return toLocalISODate(d);
  }

  function generateBookingCode(existingBookings) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const used = new Set((existingBookings || []).map((b) => String(b.code || '').toUpperCase()));
    for (let attempt = 0; attempt < 40; attempt += 1) {
      let suffix = '';
      for (let i = 0; i < 4; i += 1) {
        suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
      }
      const code = `RD-${suffix}`;
      if (!used.has(code)) return code;
    }
    return `RD-${Date.now().toString(36).slice(-4).toUpperCase()}`;
  }

  function generateId(prefix) {
    const rand = Math.random().toString(36).slice(2, 7);
    return `${prefix || 'id'}-${Date.now().toString(36)}-${rand}`;
  }

  const MEMORY_STORAGE = new Map();

  function safeStorageGet(key) {
    try {
      if (typeof localStorage !== 'undefined') {
        const val = localStorage.getItem(key);
        if (val !== null) return val;
      }
    } catch (_) {}
    return MEMORY_STORAGE.has(key) ? MEMORY_STORAGE.get(key) : null;
  }

  function safeStorageSet(key, val) {
    const str = String(val);
    MEMORY_STORAGE.set(key, str);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, str);
        return true;
      }
    } catch (_) {}
    return true;
  }

  function safeStorageRemove(key) {
    MEMORY_STORAGE.delete(key);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch (_) {}
  }

  function getCabinFallbackSvg(unit, variantIndex) {
    const name = escapeHtml((unit && unit.name) || 'Refugio Patagonia');
    const cap = Number(unit && unit.maxGuests) || 4;
    const variant = typeof variantIndex === 'number' ? variantIndex % 3 : 0;

    const skies = ['#EFECE4', '#EBE6DC', '#F2EEE6'];
    const ridgeBack = ['#C9C1B4', '#C3BAAC', '#CEC6B8'];
    const ridgeFront = ['#244C3A', '#1B4332', '#2B5642'];
    const sky = skies[variant];

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 520">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${sky}"/>
          <stop offset="100%" stop-color="#F7F5F0"/>
        </linearGradient>
      </defs>
      <rect width="800" height="520" fill="url(#g)"/>
      <circle cx="625" cy="128" r="38" fill="#B4532A" fill-opacity="0.82"/>
      <path d="M0 330L170 190L315 290L485 165L660 280L800 205V520H0Z" fill="${ridgeBack[variant]}"/>
      <path d="M0 375L140 270L280 355L430 245L610 340L800 275V520H0Z" fill="${ridgeFront[variant]}"/>
      <rect x="0" y="388" width="800" height="132" fill="#1B4332"/>
      <!-- Timber Cabin Silhouette -->
      <path d="M265 388L400 232L535 388H265Z" fill="#F7F5F0"/>
      <path d="M400 232L535 388H500L400 272L300 388H265L400 232Z" fill="#DED7CA"/>
      <rect x="378" y="324" width="44" height="64" rx="22" fill="#B4532A"/>
      <polygon points="400,268 424,302 376,302" fill="#1B4332"/>
      <!-- Pines -->
      <path d="M165 388V320M165 320L138 354M165 320L192 354M165 294L144 326M165 294L186 326" stroke="#EFECE4" stroke-opacity="0.65" stroke-width="5" stroke-linecap="round"/>
      <path d="M635 388V312M635 312L605 348M635 312L665 348M635 282L612 316M635 282L658 316" stroke="#EFECE4" stroke-opacity="0.65" stroke-width="5" stroke-linecap="round"/>
      <text x="48" y="458" font-family="Georgia, serif" font-size="28" fill="#F7F5F0" letter-spacing="0.5">${name}</text>
      <text x="48" y="486" font-family="sans-serif" font-size="14" fill="#EFECE4" fill-opacity="0.82" letter-spacing="1.6">RESERVA DIRECTA · HASTA ${cap} HUÉSPEDES</text>
    </svg>`;

    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg).replace(/'/g, '%27')}`;
  }

  function roundRate(value) {
    const n = Number(value) || 0;
    if (n <= 0) return 0;
    if (n >= 10000) return Math.round(n / 500) * 500;
    if (n >= 1000) return Math.round(n / 50) * 50;
    return Math.round(n);
  }

  const EXTRA_UNIT_TEMPLATES = [
    {
      id: 'unit-coihue',
      name: 'Lodge Coihue',
      subtitle: 'Vista abierta al cordón montañoso',
      maxGuests: 4,
      areaSqm: 68,
      beds: '1 Queen + 2 individuales',
      factor: 1.12,
      photoUrl: DEFAULT_PHOTO_URLS.arrayan,
      amenities: ['Hogar a leña', 'Deck panorámico', 'WiFi Fibra', 'Parrilla privada', 'Estacionamiento'],
      description: 'Cabaña luminosa en madera de ciprés con amplios ventanales orientados al cerro.'
    },
    {
      id: 'unit-nire',
      name: 'Refugio Ñire',
      subtitle: 'Suite alpina para parejas',
      maxGuests: 2,
      areaSqm: 44,
      beds: '1 King',
      factor: 0.88,
      photoUrl: DEFAULT_PHOTO_URLS.cipres,
      amenities: ['Bañera profunda', 'Salamandra', 'WiFi Fibra', 'Cocina boutique', 'Balcón al bosque'],
      description: 'Espacio íntimo diseñado para descansar entre lengas y despertar con el canto del bosque.'
    },
    {
      id: 'unit-lenga',
      name: 'Casona Lenga',
      subtitle: 'Ideal para familias grandes o dos parejas',
      maxGuests: 6,
      areaSqm: 112,
      beds: '2 Matrimoniales + 2 individuales',
      factor: 1.5,
      photoUrl: DEFAULT_PHOTO_URLS.bosque,
      amenities: ['Quincho cubierto', '2 Baños', 'Hogar central', 'WiFi Starlink', 'Jardín privado'],
      description: 'Amplia casona patagónica con estar doble altura, mesa de roble y salida directa al sendero.'
    }
  ];

  function createDefaultUnits(baseRateAnchor, unitsCount) {
    const anchor = Number(baseRateAnchor) > 0 ? Number(baseRateAnchor) : 95000;
    const count = Math.max(1, Math.min(24, Number(unitsCount) || 4));

    const core = [
      {
        id: 'unit-arrayan',
        name: 'Cabaña Arrayán',
        subtitle: 'Refugio A-Frame de cedro con deck panorámico y fogonero',
        maxGuests: 4,
        areaSqm: 68,
        beds: '1 cama Queen + 2 individuales en loft',
        baseRate: roundRate(anchor),
        photoUrl: DEFAULT_PHOTO_URLS.arrayan,
        mapPos: { x: -4.2, z: -2.1, rotY: 0.25, style: 'aframe' },
        amenities: ['Fogonero privado', 'Deck al bosque', 'WiFi Starlink', 'Hogar a leña', 'Cocina equipada', 'Estacionamiento'],
        description:
          'Arquitectura en madera noble y piedra laja. Living cálido con hogar a leña, cocina completa y deck elevado rodeado de arrayanes.',
        active: true,
        sortOrder: 0
      },
      {
        id: 'unit-cipres',
        name: 'Refugio Ciprés',
        subtitle: 'Suite alpina vidriada para dos con vista al bosque',
        maxGuests: 2,
        areaSqm: 44,
        beds: '1 cama King',
        baseRate: roundRate(anchor * 0.85),
        photoUrl: DEFAULT_PHOTO_URLS.cipres,
        mapPos: { x: -1.4, z: -3.6, rotY: -0.15, style: 'suite' },
        amenities: ['Pared vidriada', 'Salamandra', 'WiFi Fibra', 'Cafetera Nespresso', 'Balcón privado', 'Estacionamiento'],
        description:
          'Refugio boutique para parejas. Ventanales de piso a techo, salamandra a leña, ropa de cama de algodón egipcio y desayuno al amanecer.',
        active: true,
        sortOrder: 1
      },
      {
        id: 'unit-bosque',
        name: 'Lodge del Bosque',
        subtitle: 'Chalet familiar con hot tub de cedro climatizado',
        maxGuests: 6,
        areaSqm: 108,
        beds: '2 habitaciones Queen + 2 camas en entrepiso',
        baseRate: roundRate(anchor * 1.45),
        photoUrl: DEFAULT_PHOTO_URLS.bosque,
        mapPos: { x: 2.3, z: -2.4, rotY: -0.35, style: 'chalet' },
        amenities: ['Hot tub privado', 'Quincho cerrado', '2 Baños completos', 'WiFi Starlink', 'Lavarropas', 'Jardín cercado'],
        description:
          'Pensada para familias o grupos que valoran el confort total. Tinaja caliente privada, parrilla cubierta y amplio comedor de ciprés.',
        active: true,
        sortOrder: 2
      },
      {
        id: 'unit-lago',
        name: 'Mirador del Lago',
        subtitle: 'Muelle privado y terraza volada sobre el agua',
        maxGuests: 4,
        areaSqm: 74,
        beds: '1 King + 1 sofá cama doble',
        baseRate: roundRate(anchor * 1.25),
        photoUrl: DEFAULT_PHOTO_URLS.lago,
        mapPos: { x: 4.5, z: 0.4, rotY: -0.65, style: 'lodge' },
        amenities: ['Muelle sobre lago', 'Vista 180°', 'Hogar central', 'Kayaks incluidos', 'WiFi Starlink', 'Cochera cubierta'],
        description:
          'Refugio minimalista al borde del lago con reflejos al atardecer, terraza suspendida y acceso directo al agua cristalina.',
        active: true,
        sortOrder: 3
      }
    ];

    if (count <= 4) {
      return core.slice(0, count);
    }

    const result = core.slice();
    for (let i = 4; i < count; i += 1) {
      const tpl = EXTRA_UNIT_TEMPLATES[(i - 4) % EXTRA_UNIT_TEMPLATES.length];
      const suffix = i >= 7 ? ` ${i - 3}` : '';
      result.push({
        id: `${tpl.id}-${i + 1}`,
        name: `${tpl.name}${suffix}`,
        subtitle: tpl.subtitle,
        maxGuests: tpl.maxGuests,
        areaSqm: tpl.areaSqm,
        beds: tpl.beds,
        baseRate: roundRate(anchor * tpl.factor),
        photoUrl: tpl.photoUrl || DEFAULT_PHOTO_URLS.cumbre,
        mapPos: { x: ((i % 3) - 1) * 3.5, z: 1.5 + Math.floor(i / 3) * 2.2, rotY: 0.1, style: 'aframe' },
        amenities: tpl.amenities.slice(),
        description: tpl.description,
        active: true,
        sortOrder: i
      });
    }
    return result;
  }

  function createDefaultSeasons(referenceDate) {
    const today = referenceDate ? new Date(referenceDate) : new Date();
    const todayIso = toLocalISODate(today);

    // Build realistic upcoming long weekend dates relative to today + fixed seasonal anchors
    const upcomingWeekendAnchor = addDaysISO(todayIso, 18);
    const yr = today.getFullYear();
    const nextYr = yr + 1;

    const longWeekendDates = [
      upcomingWeekendAnchor,
      addDaysISO(upcomingWeekendAnchor, 1),
      addDaysISO(upcomingWeekendAnchor, 2),
      `${yr}-05-24`, `${yr}-05-25`,
      `${yr}-06-19`, `${yr}-06-20`,
      `${yr}-08-15`, `${yr}-08-16`,
      `${yr}-10-10`, `${yr}-10-11`,
      `${yr}-12-07`, `${yr}-12-08`,
      `${nextYr}-02-15`, `${nextYr}-02-16`,
      `${nextYr}-03-23`, `${nextYr}-03-24`,
      `${nextYr}-04-01`, `${nextYr}-04-02`
    ];

    return {
      multipliers: {
        low: 1.0,
        mid: 1.2,
        high: 1.45,
        long_weekend: 1.55
      },
      labels: {
        low: 'Temporada Baja',
        mid: 'Temporada Media',
        high: 'Temporada Alta',
        long_weekend: 'Finde Largo'
      },
      highMonths: [1, 2, 7],
      midMonths: [3, 10, 11, 12],
      highRanges: [
        {
          id: 'winter-break',
          label: 'Vacaciones de Invierno',
          start: `${yr}-07-10`,
          end: `${yr}-07-28`
        },
        {
          id: 'summer-peak',
          label: 'Verano Cordillera',
          start: `${yr}-12-26`,
          end: `${nextYr}-02-20`
        }
      ],
      longWeekendDates: Array.from(new Set(longWeekendDates))
    };
  }

  function createDefaultExtras(currency) {
    const factor = currency === 'USD' ? 0.001 : currency === 'CLP' ? 1.0 : 1.0;
    const price = (arsVal) => (currency === 'USD' ? Math.max(8, Math.round(arsVal * factor)) : Math.round(arsVal));

    return [
      {
        id: 'extra-breakfast',
        name: 'Desayuno artesanal regional',
        price: price(8500),
        billing: 'per_night',
        description: 'Pan de masa madre, dulces patagónicos, budín casero y café de especialidad en tu cabaña.'
      },
      {
        id: 'extra-firewood',
        name: 'Canasto extra de leña de lenga',
        price: price(5500),
        billing: 'per_stay',
        description: 'Leña seca estacionada + astillas para hogar a leña o parrilla (primer canasto de cortesía incluido).'
      },
      {
        id: 'extra-pet',
        name: 'Mascota bienvenida',
        price: price(12000),
        billing: 'per_stay',
        description: 'Kit pet-friendly con manta, bebedero y limpieza especial post-estadía.'
      },
      {
        id: 'extra-late-checkout',
        name: 'Late Check-Out hasta las 14:00 hs',
        price: price(22000),
        billing: 'per_stay',
        description: 'Disfrutá la última mañana sin apuros (sujeto a confirmación operativa).'
      }
    ];
  }

  function createDefaultState(referenceDate) {
    const now = referenceDate ? new Date(referenceDate) : new Date();
    const todayIso = toLocalISODate(now);
    const units = createDefaultUnits(95000, 4);

    const b1In = addDaysISO(todayIso, 2);
    const b1Out = addDaysISO(todayIso, 5);
    const b2In = addDaysISO(todayIso, 8);
    const b2Out = addDaysISO(todayIso, 11);
    const b3In = addDaysISO(todayIso, 4);
    const b3Out = addDaysISO(todayIso, 7);

    const bookings = [
      {
        id: 'bk-demo-1',
        code: 'RD-4M8P',
        unitId: units[0].id,
        guestName: 'Lucía Fernández',
        guestWhatsapp: '5491158429011',
        guestEmail: 'lucia.fernandez@ejemplo.com',
        guestsCount: 3,
        checkIn: b1In,
        checkOut: b1Out,
        nights: 3,
        extras: [{ id: 'extra-breakfast', name: 'Desayuno artesanal regional', total: 25500 }],
        totalAmount: 367500,
        depositAmount: 110250,
        status: 'checkin_ready',
        notes: 'Llegamos en auto desde Neuquén, solicitamos cuna practicuna si hay disponible.',
        checkinCompleted: true,
        createdAt: new Date(now.getTime() - 86400000 * 4).toISOString()
      },
      {
        id: 'bk-demo-2',
        code: 'RD-7R2K',
        unitId: units[1] ? units[1].id : units[0].id,
        guestName: 'Martín & Sofía Álvarez',
        guestWhatsapp: '5493516234410',
        guestEmail: '',
        guestsCount: 2,
        checkIn: b2In,
        checkOut: b2Out,
        nights: 3,
        extras: [{ id: 'extra-firewood', name: 'Canasto extra de leña de lenga', total: 5500 }],
        totalAmount: 286300,
        depositAmount: 85890,
        status: 'pending_deposit',
        notes: 'Aniversario, preferencia vista despejada.',
        checkinCompleted: false,
        createdAt: new Date(now.getTime() - 3600000 * 10).toISOString()
      },
      {
        id: 'bk-demo-3',
        code: 'RD-9X5T',
        unitId: units[2] ? units[2].id : units[0].id,
        guestName: 'Familia Etcheverry',
        guestWhatsapp: '5492994107788',
        guestEmail: '',
        guestsCount: 5,
        checkIn: b3In,
        checkOut: b3Out,
        nights: 3,
        extras: [{ id: 'extra-pet', name: 'Mascota bienvenida', total: 12000 }],
        totalAmount: 508800,
        depositAmount: 152640,
        status: 'confirmed',
        notes: 'Viajamos con un golden retriever tranquilo.',
        checkinCompleted: false,
        createdAt: new Date(now.getTime() - 86400000 * 2).toISOString()
      }
    ];

    const blockedDates = [
      {
        id: 'blk-demo-1',
        unitId: units[0].id,
        date: addDaysISO(todayIso, 13),
        reason: 'Mantenimiento preventivo hogar',
        source: 'manual'
      },
      {
        id: 'blk-demo-2',
        unitId: units[1] ? units[1].id : units[0].id,
        date: addDaysISO(todayIso, 1),
        reason: 'Bloqueo sincronizado Airbnb (iCal)',
        source: 'ical'
      }
    ];

    const checkins = [
      {
        id: 'chk-demo-1',
        bookingCode: 'RD-4M8P',
        unitId: units[0].id,
        guestName: 'Lucía Fernández',
        documentId: '36.842.190',
        eta: '15:30',
        vehiclePlate: 'AF 482 KL',
        companionsNotes: '2 adultos + 1 menor (6 años)',
        createdAt: new Date(now.getTime() - 3600000 * 6).toISOString()
      }
    ];

    return {
      complex: {
        slug: 'cabanas-del-lago',
        name: 'Cabañas del Lago',
        city: 'San Carlos de Bariloche',
        tagline: 'Refugios de arquitectura alpina entre bosques nativos y aire de cordillera.',
        whatsapp: '5492944001122',
        alias: 'cabanas.lago.mp',
        accountHolder: 'Complejo del Lago Patagonia',
        currency: 'ARS',
        depositPct: 30,
        directSavingsPct: 18,
        checkInTime: '14:00',
        checkOutTime: '10:00',
        petsAllowed: true,
        petsPolicy: 'Aceptamos mascotas pequeñas y medianas con aviso previo (adicional único por estadía).',
        parkingInfo: 'Estacionamiento privado sin cargo junto a cada cabaña.',
        wifiInfo: 'WiFi Fibra / Starlink 150 Mbps con buena señal para videollamadas.',
        grillRules: 'Parrilla individual y primer canasto de leña incluido. Prohibido hacer fuego fuera del asador.',
        cancelPolicy: 'Cancelación gratuita hasta 14 días antes del ingreso. Luego la seña queda como crédito por 6 meses.',
        mapsUrl: 'https://maps.google.com/?q=San+Carlos+de+Bariloche',
        reviewsUrl: 'https://maps.google.com/?q=San+Carlos+de+Bariloche',
        pendingBlocksDates: true,
        ownerPin: '1234',
        licenseToken: '',
        heroPhotoUrl: DEFAULT_PHOTO_URLS.hero,
        seasons: createDefaultSeasons(now),
        extras: createDefaultExtras('ARS')
      },
      units,
      bookings,
      blockedDates,
      checkins
    };
  }

  function createWorkspaceStateForUser(profile) {
    const base = createDefaultState();
    const p = profile || {};
    const slug = p.tenantSlug || slugify(p.complexName || 'mi-complejo');
    base.complex.slug = slug;
    base.complex.name = String(p.complexName || 'Mi Complejo').trim();
    base.complex.city = String(p.city || 'Patagonia').trim();
    base.complex.whatsapp = String(p.whatsapp || '').replace(/[^\d]/g, '').trim();
    base.complex.accountHolder = String(p.name || base.complex.name).trim();
    base.complex.alias = `${slug.replace(/-/g, '.')}.mp`;
    base.bookings = [];
    base.blockedDates = [];
    base.checkins = [];
    return base;
  }

  return {
    DEFAULT_PHOTO_URLS,
    STATUS_META,
    CURRENCY_CONFIG,
    getDepositLabel,
    migrateLegacyPhotoUrls,
    slugify,
    escapeHtml,
    sanitizeUrl,
    formatCurrency,
    toLocalISODate,
    addDaysISO,
    generateBookingCode,
    generateId,
    safeStorageGet,
    safeStorageSet,
    safeStorageRemove,
    getCabinFallbackSvg,
    roundRate,
    createDefaultUnits,
    createDefaultSeasons,
    createDefaultExtras,
    createDefaultState,
    createWorkspaceStateForUser
  };
});
