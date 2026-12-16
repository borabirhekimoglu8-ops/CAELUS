//! Cihazdaki CRDT durumu: daemon'un kullandığı aynı Automerge düğümü (`caelus_pier_crdt`).
//!
//! Masaüstü ikinci bir CRDT yazmaz. `caelus_daemon`'un `/api/v1/crdt/sync` ucu ile aynı paket
//! biçimini ve aynı birleştirme kodunu kullanır; fark, durumun bellekte değil cihazdaki şifreli
//! depoda (`local_store.rs`) tutulmasıdır. Uygulama kapanıp açılınca kayıtlar geri gelir.
//!
//! Buluta eşitleme (D1) arayüzün işidir: arayüz bu uçtan aldığı paketi canlı API'ye gönderir,
//! diğer cihazların paketlerini `remote_packets` ile buraya geri verir. Birleştirme eşgüçlüdür
//! (aynı paket iki kez gelse de sonuç değişmez) ve sıradan bağımsızdır.

use crate::local_store::LocalStore;
use caelus_pier_crdt::{PierCrdtNode, PierSyncPacket};
use serde::Deserialize;
use serde_json::{json, Value};

/// Şifreli depodaki CRDT durumunun anahtarı.
pub const CRDT_STATE_KEY: &str = "pier_crdt_packet_v1";
/// Automerge aktör tohumunun sabit kısmı; aktörün geri kalanı cihaz kimliğinin özetidir.
const ACTOR_SEED: u64 = 0x4341_454C_5553_4431; // "CAELUSD1"

/// `/api/v1/crdt/sync` gövdesi: daemon'un beklediği paket ve isteğe bağlı diğer cihaz paketleri.
#[derive(Debug, Deserialize)]
pub struct CrdtSyncBody {
    #[serde(flatten)]
    pub packet: PierSyncPacket,
    #[serde(default)]
    pub remote_packets: Vec<PierSyncPacket>,
}

fn load_node(store: &LocalStore) -> Result<PierCrdtNode, String> {
    let mut node = PierCrdtNode::new(store.device_id(), ACTOR_SEED);
    if let Some(bytes) = store.get(CRDT_STATE_KEY)? {
        let saved: PierSyncPacket =
            serde_json::from_slice(&bytes).map_err(|e| format!("CRDT_STATE_DECODE:{e}"))?;
        node.merge_sync_packet(&saved)?;
    }
    Ok(node)
}

fn save_node(store: &LocalStore, node: &mut PierCrdtNode) -> Result<PierSyncPacket, String> {
    let packet = node.export_sync_packet();
    let bytes = serde_json::to_vec(&packet).map_err(|e| format!("CRDT_STATE_ENCODE:{e}"))?;
    store.put(CRDT_STATE_KEY, &bytes)?;
    Ok(packet)
}

/// Gelen paketi ve diğer cihazların paketlerini birleştirir, sonucu şifreli depoya yazar.
/// Yanıt, daemon yanıtıyla aynı alanları taşır (`updatedEntries`, `crdtRootBlake3`, `syncPacket`).
/// `syncPacket` içindeki Automerge baytları boş döner: tam durum zaten cihazda saklı ve arayüz
/// yalnız `entries_snapshot` kullanır.
pub fn sync(store: &LocalStore, body: &CrdtSyncBody) -> Result<Value, String> {
    let mut node = load_node(store)?;
    let mut updated = node.merge_sync_packet(&body.packet)?;
    for remote in &body.remote_packets {
        updated += node.merge_sync_packet(remote)?;
    }
    let mut packet = save_node(store, &mut node)?;
    packet.automerge_save_bytes.clear();
    Ok(json!({
        "updatedEntries": updated,
        "crdtRootBlake3": node.blake3_root_hex(),
        "syncPacket": packet,
        "deviceId": store.device_id(),
        "savedAtUtc": store.updated_utc(CRDT_STATE_KEY)?,
        "answered_by": "cihazda",
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local_store::tests::temp_dir;
    use caelus_pier_crdt::{PierCrdtEntry, PierCrdtNamespace};

    fn ui_packet(origin: &str, entries: &[(&str, &str, u64)]) -> PierSyncPacket {
        PierSyncPacket {
            origin_pier_id: origin.into(),
            automerge_save_bytes: Vec::new(),
            entries_snapshot: entries
                .iter()
                .map(|(k, v, hlc)| {
                    (
                        PierCrdtNamespace::M15CaptainMemos,
                        PierCrdtEntry {
                            record_key: (*k).into(),
                            payload_json: (*v).into(),
                            hlc_ms: *hlc,
                            author_pier_id: origin.into(),
                        },
                    )
                })
                .collect(),
        }
    }

    fn body(packet: PierSyncPacket, remote: Vec<PierSyncPacket>) -> CrdtSyncBody {
        CrdtSyncBody {
            packet,
            remote_packets: remote,
        }
    }

    fn cloud_copy(resp: &Value) -> PierSyncPacket {
        serde_json::from_value(resp["syncPacket"].clone()).expect("packet")
    }

    #[test]
    fn ui_json_from_existing_client_parses() {
        // `syncReplicaWithCarbonDaemon` (crdt-vessel-office.ts) bu biçimi gönderir.
        let raw = r#"{"origin_pier_id":"ofis","automerge_save_bytes":[],
          "entries_snapshot":[["M15_CAPTAIN_MEMOS",{"recordKey":"memo:1","payloadJson":"{\"a\":1}","hlcMs":5,"authorPierId":"ofis"}]]}"#;
        let b: CrdtSyncBody = serde_json::from_str(raw).expect("parse");
        assert_eq!(b.packet.entries_snapshot.len(), 1);
        assert!(b.remote_packets.is_empty());
    }

    #[test]
    fn state_survives_restart_offline() {
        let dir = temp_dir("crdt-restart");
        {
            let store = LocalStore::open(&dir).expect("open");
            let r = sync(
                &store,
                &body(ui_packet("ui", &[("memo:1", "\"E2\"", 10)]), vec![]),
            )
            .expect("sync");
            assert_eq!(r["updatedEntries"], json!(1));
        }
        let store = LocalStore::open(&dir).expect("reopen");
        let r = sync(&store, &body(ui_packet("ui", &[]), vec![])).expect("sync");
        let entries = r["syncPacket"]["entries_snapshot"].as_array().expect("arr");
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0][1]["payloadJson"], json!("\"E2\""));
        assert_eq!(r["syncPacket"]["automerge_save_bytes"], json!([]));
    }

    /// İki cihaz testi: her cihaz kendi şifreli deposuyla çevrimdışı yazar, sonra paketlerini
    /// bulut üzerinden (burada doğrudan) değiş tokuş eder. İki cihaz aynı köke yakınsar; daha
    /// yeni yazım kazanır; aynı paketin tekrar gelmesi sonucu değiştirmez.
    #[test]
    fn two_devices_converge_through_cloud_packets() {
        let a = LocalStore::open(&temp_dir("dev-a")).expect("a");
        let b = LocalStore::open(&temp_dir("dev-b")).expect("b");
        assert_ne!(a.device_id(), b.device_id());

        let ra = sync(
            &a,
            &body(
                ui_packet(
                    "ui-a",
                    &[("memo:1", "\"rihtim E2\"", 100), ("memo:2", "\"A\"", 100)],
                ),
                vec![],
            ),
        )
        .expect("a1");
        let rb = sync(
            &b,
            &body(
                ui_packet(
                    "ui-b",
                    &[("memo:1", "\"rihtim E3\"", 200), ("memo:3", "\"B\"", 150)],
                ),
                vec![],
            ),
        )
        .expect("b1");

        let (pa, pb) = (cloud_copy(&ra), cloud_copy(&rb));
        let ra2 = sync(&a, &body(ui_packet("ui-a", &[]), vec![pb.clone(), pb])).expect("a2");
        let rb2 = sync(&b, &body(ui_packet("ui-b", &[]), vec![pa])).expect("b2");

        assert_eq!(ra2["crdtRootBlake3"], rb2["crdtRootBlake3"]);
        let entries = ra2["syncPacket"]["entries_snapshot"]
            .as_array()
            .expect("arr");
        assert_eq!(entries.len(), 3);
        let memo1 = entries
            .iter()
            .find(|e| e[1]["recordKey"] == json!("memo:1"))
            .expect("memo:1");
        assert_eq!(memo1[1]["payloadJson"], json!("\"rihtim E3\""));

        // Yeniden açılan cihaz aynı kökü korur.
        let root_before = ra2["crdtRootBlake3"].clone();
        let r = sync(&a, &body(ui_packet("ui-a", &[]), vec![])).expect("a3");
        assert_eq!(r["crdtRootBlake3"], root_before);
        assert_eq!(r["updatedEntries"], json!(0));
    }
}
