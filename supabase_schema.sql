-- =============================================================================
-- ReservaDirecta Cabañas — Esquema Multi-Tenant PostgreSQL / Supabase
-- Ejecutar en Supabase SQL Editor. Incluye tablas, índices y políticas RLS.
-- =============================================================================

-- 1. Complejos (Tenants)
CREATE TABLE IF NOT EXISTS public.complexes (
  slug          TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  city          TEXT NOT NULL DEFAULT '',
  whatsapp      TEXT NOT NULL DEFAULT '',
  alias         TEXT NOT NULL DEFAULT '',
  currency      TEXT NOT NULL DEFAULT 'ARS',
  license_token TEXT DEFAULT '',
  config        JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Unidades / Cabañas
CREATE TABLE IF NOT EXISTS public.units (
  id            TEXT NOT NULL,
  complex_slug  TEXT NOT NULL REFERENCES public.complexes(slug) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  subtitle      TEXT NOT NULL DEFAULT '',
  max_guests    INTEGER NOT NULL DEFAULT 2 CHECK (max_guests > 0),
  area_sqm      INTEGER NOT NULL DEFAULT 45,
  beds          TEXT NOT NULL DEFAULT '',
  base_rate     NUMERIC(12, 2) NOT NULL DEFAULT 95000 CHECK (base_rate >= 0),
  photo_url     TEXT NOT NULL DEFAULT '',
  amenities     JSONB NOT NULL DEFAULT '[]'::jsonb,
  description   TEXT NOT NULL DEFAULT '',
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (complex_slug, id)
);

-- 3. Reservas Directas
CREATE TABLE IF NOT EXISTS public.bookings (
  id                TEXT NOT NULL,
  complex_slug      TEXT NOT NULL REFERENCES public.complexes(slug) ON DELETE CASCADE,
  code              TEXT NOT NULL,
  unit_id           TEXT NOT NULL,
  guest_name        TEXT NOT NULL,
  guest_whatsapp    TEXT NOT NULL DEFAULT '',
  guest_email       TEXT NOT NULL DEFAULT '',
  guests_count      INTEGER NOT NULL DEFAULT 2 CHECK (guests_count > 0),
  check_in          DATE NOT NULL,
  check_out         DATE NOT NULL,
  nights            INTEGER NOT NULL DEFAULT 1 CHECK (nights > 0),
  extras            JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_amount      NUMERIC(12, 2) NOT NULL DEFAULT 0,
  deposit_amount    NUMERIC(12, 2) NOT NULL DEFAULT 0,
  status            TEXT NOT NULL DEFAULT 'pending_deposit'
                    CHECK (status IN ('pending_deposit', 'confirmed', 'checkin_ready', 'finished', 'cancelled')),
  notes             TEXT NOT NULL DEFAULT '',
  checkin_completed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (complex_slug, id),
  UNIQUE (complex_slug, code),
  CHECK (check_out > check_in)
);

-- 4. Fechas Bloqueadas (Manuales e Importación iCal .ics)
CREATE TABLE IF NOT EXISTS public.blocked_dates (
  id            TEXT NOT NULL,
  complex_slug  TEXT NOT NULL REFERENCES public.complexes(slug) ON DELETE CASCADE,
  unit_id       TEXT NOT NULL,
  date_iso      DATE NOT NULL,
  reason        TEXT NOT NULL DEFAULT 'Bloqueo propietario',
  source        TEXT NOT NULL DEFAULT 'manual',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (complex_slug, unit_id, date_iso)
);

-- 5. Check-In Digital Pre-Llegada
CREATE TABLE IF NOT EXISTS public.checkins (
  id                TEXT NOT NULL,
  complex_slug      TEXT NOT NULL REFERENCES public.complexes(slug) ON DELETE CASCADE,
  booking_code      TEXT NOT NULL,
  unit_id           TEXT DEFAULT '',
  guest_name        TEXT NOT NULL,
  document_id       TEXT NOT NULL,
  eta               TEXT NOT NULL DEFAULT '15:00',
  vehicle_plate     TEXT NOT NULL DEFAULT '',
  companions_notes  TEXT NOT NULL DEFAULT '',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (complex_slug, id)
);

-- Índices de performance para disponibilidad y búsqueda por código
CREATE INDEX IF NOT EXISTS idx_units_complex_active
  ON public.units (complex_slug, active, sort_order);

CREATE INDEX IF NOT EXISTS idx_bookings_complex_dates
  ON public.bookings (complex_slug, unit_id, check_in, check_out, status);

CREATE INDEX IF NOT EXISTS idx_bookings_complex_code
  ON public.bookings (complex_slug, code);

CREATE INDEX IF NOT EXISTS idx_blocked_dates_lookup
  ON public.blocked_dates (complex_slug, unit_id, date_iso);

CREATE INDEX IF NOT EXISTS idx_checkins_code
  ON public.checkins (complex_slug, booking_code);

-- Trigger automático de updated_at
CREATE OR REPLACE FUNCTION public.rd_set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_complexes_updated_at ON public.complexes;
CREATE TRIGGER trg_complexes_updated_at
  BEFORE UPDATE ON public.complexes
  FOR EACH ROW EXECUTE FUNCTION public.rd_set_updated_at();

DROP TRIGGER IF EXISTS trg_units_updated_at ON public.units;
CREATE TRIGGER trg_units_updated_at
  BEFORE UPDATE ON public.units
  FOR EACH ROW EXECUTE FUNCTION public.rd_set_updated_at();

DROP TRIGGER IF EXISTS trg_bookings_updated_at ON public.bookings;
CREATE TRIGGER trg_bookings_updated_at
  BEFORE UPDATE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.rd_set_updated_at();

-- =============================================================================
-- Row Level Security (RLS)
-- Nota: Esta app estática opera con la anon key pública y aislamiento por
-- `complex_slug`. En producción estricta puedes restringir INSERT/UPDATE/DELETE
-- de complexes, units y blocked_dates a usuarios autenticados (auth.uid()) o
-- validar el PIN de propietario mediante una Edge Function / RPC.
-- =============================================================================

ALTER TABLE public.complexes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocked_dates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkins ENABLE ROW LEVEL SECURITY;

-- COMPLEXES: lectura pública y escritura por tenant
DROP POLICY IF EXISTS "complexes_select_all" ON public.complexes;
CREATE POLICY "complexes_select_all" ON public.complexes
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "complexes_insert_all" ON public.complexes;
CREATE POLICY "complexes_insert_all" ON public.complexes
  FOR INSERT WITH CHECK (char_length(slug) > 0);

DROP POLICY IF EXISTS "complexes_update_all" ON public.complexes;
CREATE POLICY "complexes_update_all" ON public.complexes
  FOR UPDATE USING (char_length(slug) > 0) WITH CHECK (char_length(slug) > 0);

-- UNITS: lectura pública y administración de unidades por complejo
DROP POLICY IF EXISTS "units_select_all" ON public.units;
CREATE POLICY "units_select_all" ON public.units
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "units_insert_all" ON public.units;
CREATE POLICY "units_insert_all" ON public.units
  FOR INSERT WITH CHECK (char_length(complex_slug) > 0);

DROP POLICY IF EXISTS "units_update_all" ON public.units;
CREATE POLICY "units_update_all" ON public.units
  FOR UPDATE USING (char_length(complex_slug) > 0) WITH CHECK (char_length(complex_slug) > 0);

DROP POLICY IF EXISTS "units_delete_all" ON public.units;
CREATE POLICY "units_delete_all" ON public.units
  FOR DELETE USING (char_length(complex_slug) > 0);

-- BOOKINGS: lectura para calcular disponibilidad, alta de huésped y gestión de estados
DROP POLICY IF EXISTS "bookings_select_all" ON public.bookings;
CREATE POLICY "bookings_select_all" ON public.bookings
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "bookings_insert_all" ON public.bookings;
CREATE POLICY "bookings_insert_all" ON public.bookings
  FOR INSERT WITH CHECK (char_length(complex_slug) > 0 AND check_out > check_in);

DROP POLICY IF EXISTS "bookings_update_all" ON public.bookings;
CREATE POLICY "bookings_update_all" ON public.bookings
  FOR UPDATE USING (char_length(complex_slug) > 0) WITH CHECK (char_length(complex_slug) > 0);

DROP POLICY IF EXISTS "bookings_delete_all" ON public.bookings;
CREATE POLICY "bookings_delete_all" ON public.bookings
  FOR DELETE USING (char_length(complex_slug) > 0);

-- BLOCKED_DATES: lectura pública de disponibilidad + bloqueos manuales e iCal
DROP POLICY IF EXISTS "blocked_dates_select_all" ON public.blocked_dates;
CREATE POLICY "blocked_dates_select_all" ON public.blocked_dates
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "blocked_dates_insert_all" ON public.blocked_dates;
CREATE POLICY "blocked_dates_insert_all" ON public.blocked_dates
  FOR INSERT WITH CHECK (char_length(complex_slug) > 0);

DROP POLICY IF EXISTS "blocked_dates_update_all" ON public.blocked_dates;
CREATE POLICY "blocked_dates_update_all" ON public.blocked_dates
  FOR UPDATE USING (char_length(complex_slug) > 0) WITH CHECK (char_length(complex_slug) > 0);

DROP POLICY IF EXISTS "blocked_dates_delete_all" ON public.blocked_dates;
CREATE POLICY "blocked_dates_delete_all" ON public.blocked_dates
  FOR DELETE USING (char_length(complex_slug) > 0);

-- CHECKINS: registro pre-llegada por huéspedes y lectura en panel de propietario
DROP POLICY IF EXISTS "checkins_select_all" ON public.checkins;
CREATE POLICY "checkins_select_all" ON public.checkins
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "checkins_insert_all" ON public.checkins;
CREATE POLICY "checkins_insert_all" ON public.checkins
  FOR INSERT WITH CHECK (char_length(complex_slug) > 0 AND char_length(booking_code) > 0);

DROP POLICY IF EXISTS "checkins_update_all" ON public.checkins;
CREATE POLICY "checkins_update_all" ON public.checkins
  FOR UPDATE USING (char_length(complex_slug) > 0) WITH CHECK (char_length(complex_slug) > 0);

-- 6. Usuarios y Equipo del Complejo (Propietarios / Recepción)
CREATE TABLE IF NOT EXISTS public.app_users (
  id            TEXT NOT NULL,
  complex_slug  TEXT NOT NULL REFERENCES public.complexes(slug) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'reception')),
  password_hash TEXT NOT NULL DEFAULT '',
  salt          TEXT NOT NULL DEFAULT '',
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (complex_slug, id),
  UNIQUE (email)
);

CREATE INDEX IF NOT EXISTS idx_app_users_complex_email
  ON public.app_users (complex_slug, email);

ALTER TABLE public.app_users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "app_users_select_all" ON public.app_users;
CREATE POLICY "app_users_select_all" ON public.app_users
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "app_users_insert_all" ON public.app_users;
CREATE POLICY "app_users_insert_all" ON public.app_users
  FOR INSERT WITH CHECK (char_length(complex_slug) > 0 AND char_length(email) > 3);

DROP POLICY IF EXISTS "app_users_update_all" ON public.app_users;
CREATE POLICY "app_users_update_all" ON public.app_users
  FOR UPDATE USING (char_length(complex_slug) > 0) WITH CHECK (char_length(complex_slug) > 0);

DROP POLICY IF EXISTS "app_users_delete_all" ON public.app_users;
CREATE POLICY "app_users_delete_all" ON public.app_users
  FOR DELETE USING (char_length(complex_slug) > 0);
