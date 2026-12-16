// db/d1/0009_desktop_device_sync.sql dosyasının birebir kopyası (bir test ikisini eşit tutar).
// İşçi her isolate'te bir kez çalıştırır; yeni ya da canlı D1 elle göç gerektirmez.
import type { D1DatabaseLike } from '../../_shared';
import { schemaStatements } from '../company/_schema';

export const DESKTOP_SYNC_SCHEMA_SQL = "-- CAELUS masaüstü cihaz eşitlemesi (Cloudflare D1: \"caelus-db\", binding DB).\n-- Oturum açmış her kullanıcının her cihazı için son CRDT paketi. Paket yalnız LWW kayıtlarını\n-- taşır (`entries_snapshot`); Automerge baytları cihazda kalır. Cihazlar birbirinin paketini\n-- `POST /api/v1/desktop/sync` ile alır ve kendi şifreli yerel deposunda birleştirir.\n-- 0001_company_ecosystem.sql ile uyumludur (users tablosuna bağlı).\n\nCREATE TABLE IF NOT EXISTS desktop_sync_packets (\n  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  device_id TEXT NOT NULL,\n  packet_json TEXT NOT NULL,\n  entry_count INTEGER NOT NULL,\n  packet_sha256 TEXT NOT NULL,\n  updated_utc TEXT NOT NULL,\n  PRIMARY KEY (user_id, device_id)\n);\nCREATE INDEX IF NOT EXISTS idx_desktop_sync_user\n  ON desktop_sync_packets (user_id, updated_utc DESC);\n";

const ready = new WeakSet<D1DatabaseLike>();

export async function ensureDesktopSyncSchema(db: D1DatabaseLike): Promise<void> {
  if (ready.has(db)) return;
  await db.batch(schemaStatements(DESKTOP_SYNC_SCHEMA_SQL).map((s) => db.prepare(s)));
  ready.add(db);
}
