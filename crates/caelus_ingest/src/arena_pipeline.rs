//! Zero-Churn Hot-Path Telemetry Pipeline (`bumpalo` Arena + Lock-Free `crossbeam-channel` Ring Queue)
//! (`00_MASTER_PROMPT_CARBON.md` §1 & `01_SYSTEM_ARCHITECTURE_RFC.md` §1).
//!
//! Eliminates per-frame/per-tick heap allocations during burst NMEA/AIS ingestion using a reusable
//! `bumpalo::Bump` scratch arena (`reset()` in `O(1)`) paired with a bounded lock-free SPSC/MPMC
//! ring channel (`crossbeam_channel::bounded`). Target p99 latency: `< 1.5 ms`.

use bumpalo::collections::Vec as BumpVec;
use bumpalo::Bump;
use caelus_core::telemetry_parsers::{parse_aivdm_zerocopy, parse_nmea_rmc_zerocopy};
use caelus_core::units::lat_lon_to_h3_u64;
use crossbeam_channel::{bounded, Receiver, Sender, TrySendError};
use h3o::Resolution;
use serde::{Deserialize, Serialize};
use std::time::Instant;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct ZeroChurnTelemetrySample {
    pub mmsi: u32,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub sog_knots: f32,
    pub cog_deg: f32,
    pub heading_deg: u16,
    pub nav_status: u8,
    pub h3_res9: u64,
    pub observed_epoch_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct ArenaBatchMetrics {
    pub accepted_frames: usize,
    pub rejected_frames: usize,
    pub dropped_backpressure: usize,
    pub arena_allocated_bytes: usize,
    pub elapsed_micros: u64,
}

/// Bounded lock-free ring channel + reusable `bumpalo::Bump` scratch arena for zero-churn telemetry bursts.
pub struct ZeroChurnArenaIngestor {
    arena: Bump,
    tx: Sender<ZeroChurnTelemetrySample>,
    rx: Receiver<ZeroChurnTelemetrySample>,
}

impl ZeroChurnArenaIngestor {
    #[must_use]
    pub fn with_ring_capacity(ring_capacity: usize, arena_prealloc_bytes: usize) -> Self {
        let cap = ring_capacity.max(16);
        let (tx, rx) = bounded(cap);
        let arena = Bump::with_capacity(arena_prealloc_bytes.max(4_096));
        Self { arena, tx, rx }
    }

    #[must_use]
    pub fn receiver(&self) -> &Receiver<ZeroChurnTelemetrySample> {
        &self.rx
    }

    #[must_use]
    pub fn queued_len(&self) -> usize {
        self.rx.len()
    }

    /// Drains up to `max_items` validated telemetry samples from the lock-free ring queue.
    pub fn drain_batch(&self, max_items: usize, out: &mut Vec<ZeroChurnTelemetrySample>) -> usize {
        let mut count = 0usize;
        while count < max_items {
            let Ok(item) = self.rx.try_recv() else {
                break;
            };
            out.push(item);
            count += 1;
        }
        count
    }

    /// Processes a burst of raw NMEA-0183 / AIS (`!AIVDM` / `$GPRMC` / `$GNRMC`) frames inside the
    /// scratch `bumpalo::Bump` arena, pushing validated samples to the bounded lock-free channel
    /// and resetting the arena in `O(1)` before returning.
    pub fn ingest_raw_burst(
        &mut self,
        raw_payload: &[u8],
        observed_epoch_ms: i64,
    ) -> ArenaBatchMetrics {
        let start = Instant::now();
        self.arena.reset();

        let mut lines = BumpVec::with_capacity_in(64, &self.arena);
        for slice in raw_payload.split(|&b| b == b'\n') {
            if !slice.is_empty() {
                lines.push(slice);
            }
        }

        let mut accepted_frames = 0usize;
        let mut rejected_frames = 0usize;
        let mut dropped_backpressure = 0usize;

        for line in lines {
            let trimmed = trim_ascii(line);
            if trimmed.is_empty() {
                continue;
            }
            let parsed_sample = if trimmed.starts_with(b"!") {
                parse_aivdm_zerocopy(trimmed).ok().and_then(|ais| {
                    let h3_res9 =
                        lat_lon_to_h3_u64(ais.lat_deg, ais.lon_deg, Resolution::Nine).ok()?;
                    Some(ZeroChurnTelemetrySample {
                        mmsi: ais.mmsi,
                        lat_deg: ais.lat_deg,
                        lon_deg: ais.lon_deg,
                        sog_knots: ais.sog_knots,
                        cog_deg: ais.cog_deg,
                        heading_deg: ais.heading_deg,
                        nav_status: ais.nav_status_id,
                        h3_res9,
                        observed_epoch_ms,
                    })
                })
            } else if trimmed.starts_with(b"$") {
                core::str::from_utf8(trimmed)
                    .ok()
                    .and_then(|s| parse_nmea_rmc_zerocopy(s).ok())
                    .and_then(|rmc| {
                        let h3_res9 =
                            lat_lon_to_h3_u64(rmc.lat_deg, rmc.lon_deg, Resolution::Nine).ok()?;
                        Some(ZeroChurnTelemetrySample {
                            mmsi: 0,
                            lat_deg: rmc.lat_deg,
                            lon_deg: rmc.lon_deg,
                            sog_knots: rmc.sog_knots,
                            cog_deg: rmc.cog_deg,
                            heading_deg: rmc.cog_deg as u16,
                            nav_status: 0,
                            h3_res9,
                            observed_epoch_ms,
                        })
                    })
            } else {
                None
            };

            match parsed_sample {
                Some(sample) => match self.tx.try_send(sample) {
                    Ok(()) => accepted_frames += 1,
                    Err(TrySendError::Full(_) | TrySendError::Disconnected(_)) => {
                        dropped_backpressure += 1;
                    }
                },
                None => rejected_frames += 1,
            }
        }

        let arena_allocated_bytes = self.arena.allocated_bytes();
        self.arena.reset();
        let elapsed_micros = start.elapsed().as_micros() as u64;

        ArenaBatchMetrics {
            accepted_frames,
            rejected_frames,
            dropped_backpressure,
            arena_allocated_bytes,
            elapsed_micros,
        }
    }
}

#[inline]
fn trim_ascii(mut s: &[u8]) -> &[u8] {
    while let Some(&first) = s.first() {
        if first.is_ascii_whitespace() {
            s = &s[1..];
        } else {
            break;
        }
    }
    while let Some(&last) = s.last() {
        if last.is_ascii_whitespace() {
            s = &s[..s.len() - 1];
        } else {
            break;
        }
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    fn nmea_with_csum(body: &str) -> String {
        let c = body.bytes().fold(0u8, |acc, b| acc ^ b);
        format!("${body}*{c:02X}\n")
    }

    #[test]
    fn bumpalo_arena_and_lockfree_ring_ingest_burst_under_1_5ms() {
        let mut ingestor = ZeroChurnArenaIngestor::with_ring_capacity(512, 16_384);
        let valid_rmc =
            nmea_with_csum("GPRMC,082500.00,A,3811.7600,N,02650.1600,E,14.8,162.5,111125,,,A");
        let mut burst = String::with_capacity(valid_rmc.len() * 64);
        for _ in 0..50 {
            burst.push_str(&valid_rmc);
        }
        burst.push_str("$GPRMC,BAD_CHECKSUM*00\n");

        // Warm instruction/page caches once before measuring timed p99 burst
        let _ = ingestor.ingest_raw_burst(valid_rmc.as_bytes(), 1_795_999_999_000);
        let mut warm_drain = Vec::new();
        let _ = ingestor.drain_batch(8, &mut warm_drain);

        let stats = ingestor.ingest_raw_burst(burst.as_bytes(), 1_796_000_000_000);
        assert_eq!(stats.accepted_frames, 50);
        assert_eq!(stats.rejected_frames, 1);
        assert_eq!(stats.dropped_backpressure, 0);
        let target_micros = if cfg!(debug_assertions) { 5_000 } else { 1_500 };
        assert!(
            stats.elapsed_micros < target_micros,
            "p99 burst latency {} us exceeded {} us target",
            stats.elapsed_micros,
            target_micros
        );

        let mut drained = Vec::new();
        let count = ingestor.drain_batch(64, &mut drained);
        assert_eq!(count, 50);
        assert_ne!(drained[0].h3_res9, 0);
    }
}
