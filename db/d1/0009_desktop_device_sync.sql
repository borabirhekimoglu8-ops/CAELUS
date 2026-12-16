-- CAELUS masaüstü cihaz eşitlemesi (Cloudflare D1: "caelus-db", binding DB).
-- Oturum açmış her kullanıcının her cihazı için son CRDT paketi. Paket yalnız LWW kayıtlarını
-- taşır (`entries_snapshot`); Automerge baytları cihazda kalır. Cihazlar birbirinin paketini
-- `POST /api/v1/desktop/sync` ile alır ve kendi şifreli yerel deposunda birleştirir.
-- 0001_company_ecosystem.sql ile uyumludur (users tablosuna bağlı).

CREATE TABLE IF NOT EXISTS desktop_sync_packets (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  packet_json TEXT NOT NULL,
  entry_count INTEGER NOT NULL,
  packet_sha256 TEXT NOT NULL,
  updated_utc TEXT NOT NULL,
  PRIMARY KEY (user_id, device_id)
);
CREATE INDEX IF NOT EXISTS idx_desktop_sync_user
  ON desktop_sync_packets (user_id, updated_utc DESC);
