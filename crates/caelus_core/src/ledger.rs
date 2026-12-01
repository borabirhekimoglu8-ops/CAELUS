//! Pure-Rust Double-Entry Financial Ledger chained with `BLAKE3`.
//!
//! Enforces strict debit == credit balancing per journal entry, zero negative line
//! amounts, deterministic `blake3` cryptographic chaining, and tamper detection.
//! Strictly synchronous (`#![forbid(unsafe_code)]`, zero `.unwrap()` / `.expect()` / `panic!()`).

use blake3::Hasher;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum AccountCode {
    OperatingCash = 1010,
    FreightReceivable = 1200,
    CarbonComplianceLiability = 2150,
    PortAndCanalDues = 5100,
    BunkerExpense = 5200,
    PiAndHullReserve = 5300,
    FreightRevenue = 4100,
}

impl AccountCode {
    pub const ALL: [Self; 7] = [
        Self::OperatingCash,
        Self::FreightReceivable,
        Self::CarbonComplianceLiability,
        Self::PortAndCanalDues,
        Self::BunkerExpense,
        Self::PiAndHullReserve,
        Self::FreightRevenue,
    ];

    /// Normal debit-balance accounts return `true`; normal credit-balance accounts return `false`.
    #[must_use]
    pub const fn is_debit_normal(self) -> bool {
        matches!(
            self,
            Self::OperatingCash
                | Self::FreightReceivable
                | Self::PortAndCanalDues
                | Self::BunkerExpense
                | Self::PiAndHullReserve
        )
    }

    #[must_use]
    pub const fn code(self) -> u16 {
        self as u16
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct JournalLine {
    pub account: AccountCode,
    pub debit_cents: i64,
    pub credit_cents: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JournalEntry {
    pub seq: u64,
    pub timestamp_utc_s: u64,
    pub voyage_ref: String,
    pub memo: String,
    pub lines: Vec<JournalLine>,
    pub prev_hash: [u8; 32],
    pub entry_hash: [u8; 32],
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LedgerError {
    TooFewLines,
    NegativeAmount,
    ZeroLineAmount,
    UnbalancedEntry,
    InvalidSequence,
    ChainTamperDetected,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LedgerSummary {
    pub entry_count: u64,
    pub total_debits_cents: i64,
    pub total_credits_cents: i64,
    pub net_voyage_result_cents: i64,
    pub chain_valid: bool,
    pub head_hash_prefix: [u8; 8],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DoubleEntryLedger {
    entries: Vec<JournalEntry>,
    head_hash: [u8; 32],
}

impl Default for DoubleEntryLedger {
    fn default() -> Self {
        Self::new()
    }
}

impl DoubleEntryLedger {
    #[must_use]
    pub fn new() -> Self {
        let genesis = *blake3::hash(b"CAELUS_LEDGER_GENESIS_V1").as_bytes();
        Self {
            entries: Vec::new(),
            head_hash: genesis,
        }
    }

    #[must_use]
    pub fn entries(&self) -> &[JournalEntry] {
        &self.entries
    }

    #[must_use]
    pub fn head_hash(&self) -> [u8; 32] {
        self.head_hash
    }

    pub fn record_entry(
        &mut self,
        timestamp_utc_s: u64,
        voyage_ref: &str,
        memo: &str,
        lines: Vec<JournalLine>,
    ) -> Result<[u8; 32], LedgerError> {
        if lines.len() < 2 {
            return Err(LedgerError::TooFewLines);
        }
        let mut debit_sum: i128 = 0;
        let mut credit_sum: i128 = 0;
        for line in &lines {
            if line.debit_cents < 0 || line.credit_cents < 0 {
                return Err(LedgerError::NegativeAmount);
            }
            if line.debit_cents == 0 && line.credit_cents == 0 {
                return Err(LedgerError::ZeroLineAmount);
            }
            debit_sum += i128::from(line.debit_cents);
            credit_sum += i128::from(line.credit_cents);
        }
        if debit_sum == 0 || debit_sum != credit_sum {
            return Err(LedgerError::UnbalancedEntry);
        }

        let seq = (self.entries.len() as u64) + 1;
        let prev_hash = self.head_hash;
        let entry_hash =
            compute_entry_hash(seq, timestamp_utc_s, voyage_ref, memo, &lines, prev_hash);
        self.head_hash = entry_hash;
        self.entries.push(JournalEntry {
            seq,
            timestamp_utc_s,
            voyage_ref: voyage_ref.to_string(),
            memo: memo.to_string(),
            lines,
            prev_hash,
            entry_hash,
        });
        Ok(entry_hash)
    }

    /// Net balance for `account` in cents following normal debit/credit sign rules.
    #[must_use]
    pub fn account_balance_cents(&self, account: AccountCode) -> i64 {
        let mut debits: i128 = 0;
        let mut credits: i128 = 0;
        for entry in &self.entries {
            for line in &entry.lines {
                if line.account == account {
                    debits += i128::from(line.debit_cents);
                    credits += i128::from(line.credit_cents);
                }
            }
        }
        let net = if account.is_debit_normal() {
            debits - credits
        } else {
            credits - debits
        };
        net.clamp(i128::from(i64::MIN), i128::from(i64::MAX)) as i64
    }

    /// Verifies double-entry trial balance difference equals zero across all entries.
    #[must_use]
    pub fn trial_balance_balanced(&self) -> bool {
        let mut total_dr: i128 = 0;
        let mut total_cr: i128 = 0;
        for entry in &self.entries {
            for line in &entry.lines {
                total_dr += i128::from(line.debit_cents);
                total_cr += i128::from(line.credit_cents);
            }
        }
        total_dr == total_cr
    }

    /// Recomputes every entry hash from genesis and verifies tamper-freedom.
    pub fn verify_chain(&self) -> Result<(), LedgerError> {
        let mut expected_prev = *blake3::hash(b"CAELUS_LEDGER_GENESIS_V1").as_bytes();
        for (idx, entry) in self.entries.iter().enumerate() {
            let expected_seq = (idx as u64) + 1;
            if entry.seq != expected_seq {
                return Err(LedgerError::InvalidSequence);
            }
            if entry.prev_hash != expected_prev {
                return Err(LedgerError::ChainTamperDetected);
            }
            let digest = compute_entry_hash(
                entry.seq,
                entry.timestamp_utc_s,
                &entry.voyage_ref,
                &entry.memo,
                &entry.lines,
                entry.prev_hash,
            );
            if digest != entry.entry_hash {
                return Err(LedgerError::ChainTamperDetected);
            }
            expected_prev = entry.entry_hash;
        }
        if expected_prev != self.head_hash {
            return Err(LedgerError::ChainTamperDetected);
        }
        Ok(())
    }

    #[must_use]
    pub fn summary(&self) -> LedgerSummary {
        let mut total_debits: i128 = 0;
        let mut total_credits: i128 = 0;
        for entry in &self.entries {
            for line in &entry.lines {
                total_debits += i128::from(line.debit_cents);
                total_credits += i128::from(line.credit_cents);
            }
        }
        let revenue = self.account_balance_cents(AccountCode::FreightRevenue);
        let bunker = self.account_balance_cents(AccountCode::BunkerExpense);
        let dues = self.account_balance_cents(AccountCode::PortAndCanalDues);
        let carbon = self.account_balance_cents(AccountCode::CarbonComplianceLiability);
        let reserve = self.account_balance_cents(AccountCode::PiAndHullReserve);
        let net_voyage = revenue
            .saturating_sub(bunker)
            .saturating_sub(dues)
            .saturating_sub(carbon)
            .saturating_sub(reserve);
        let mut prefix = [0u8; 8];
        prefix.copy_from_slice(&self.head_hash[..8]);

        LedgerSummary {
            entry_count: self.entries.len() as u64,
            total_debits_cents: total_debits.clamp(0, i128::from(i64::MAX)) as i64,
            total_credits_cents: total_credits.clamp(0, i128::from(i64::MAX)) as i64,
            net_voyage_result_cents: net_voyage,
            chain_valid: self.verify_chain().is_ok() && self.trial_balance_balanced(),
            head_hash_prefix: prefix,
        }
    }
}

fn compute_entry_hash(
    seq: u64,
    timestamp_utc_s: u64,
    voyage_ref: &str,
    memo: &str,
    lines: &[JournalLine],
    prev_hash: [u8; 32],
) -> [u8; 32] {
    let mut hasher = Hasher::new();
    hasher.update(&prev_hash);
    hasher.update(&seq.to_le_bytes());
    hasher.update(&timestamp_utc_s.to_le_bytes());
    hasher.update(&(voyage_ref.len() as u32).to_le_bytes());
    hasher.update(voyage_ref.as_bytes());
    hasher.update(&(memo.len() as u32).to_le_bytes());
    hasher.update(memo.as_bytes());
    hasher.update(&(lines.len() as u32).to_le_bytes());
    for line in lines {
        hasher.update(&line.account.code().to_le_bytes());
        hasher.update(&line.debit_cents.to_le_bytes());
        hasher.update(&line.credit_cents.to_le_bytes());
    }
    *hasher.finalize().as_bytes()
}

/// Builds a deterministic double-entry voucher snapshot for the active voyage evaluation.
#[must_use]
pub fn record_voyage_voucher_snapshot(
    voyage_ref: &str,
    timestamp_utc_s: u64,
    gross_freight_cents: i64,
    bunker_cost_cents: i64,
    port_dues_cents: i64,
    carbon_cost_cents: i64,
) -> LedgerSummary {
    let mut ledger = DoubleEntryLedger::new();
    let freight = gross_freight_cents.max(100);
    let _ = ledger.record_entry(
        timestamp_utc_s,
        voyage_ref,
        "Charter freight accrual",
        vec![
            JournalLine {
                account: AccountCode::FreightReceivable,
                debit_cents: freight,
                credit_cents: 0,
            },
            JournalLine {
                account: AccountCode::FreightRevenue,
                debit_cents: 0,
                credit_cents: freight,
            },
        ],
    );

    let bunker = bunker_cost_cents.max(0);
    let dues = port_dues_cents.max(0);
    let carbon = carbon_cost_cents.max(0);
    let total_cost = bunker.saturating_add(dues).saturating_add(carbon);
    if total_cost > 0 {
        let mut cost_lines = Vec::new();
        if bunker > 0 {
            cost_lines.push(JournalLine {
                account: AccountCode::BunkerExpense,
                debit_cents: bunker,
                credit_cents: 0,
            });
        }
        if dues > 0 {
            cost_lines.push(JournalLine {
                account: AccountCode::PortAndCanalDues,
                debit_cents: dues,
                credit_cents: 0,
            });
        }
        if carbon > 0 {
            cost_lines.push(JournalLine {
                account: AccountCode::CarbonComplianceLiability,
                debit_cents: carbon,
                credit_cents: 0,
            });
        }
        cost_lines.push(JournalLine {
            account: AccountCode::OperatingCash,
            debit_cents: 0,
            credit_cents: total_cost,
        });
        if cost_lines.len() >= 2 {
            let _ = ledger.record_entry(
                timestamp_utc_s.saturating_add(1),
                voyage_ref,
                "Voyage bunker, dues and carbon settlement",
                cost_lines,
            );
        }
    }

    ledger.summary()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn balanced_entries_chain_cleanly_and_detect_tampering() -> Result<(), LedgerError> {
        let mut ledger = DoubleEntryLedger::new();
        ledger.record_entry(
            1_794_600_000,
            "TRSEF-GRSMI-01",
            "Freight booking",
            vec![
                JournalLine {
                    account: AccountCode::FreightReceivable,
                    debit_cents: 2_800_000,
                    credit_cents: 0,
                },
                JournalLine {
                    account: AccountCode::FreightRevenue,
                    debit_cents: 0,
                    credit_cents: 2_800_000,
                },
            ],
        )?;
        ledger.record_entry(
            1_794_600_060,
            "TRSEF-GRSMI-01",
            "Port & bunker outlay",
            vec![
                JournalLine {
                    account: AccountCode::BunkerExpense,
                    debit_cents: 620_000,
                    credit_cents: 0,
                },
                JournalLine {
                    account: AccountCode::PortAndCanalDues,
                    debit_cents: 240_000,
                    credit_cents: 0,
                },
                JournalLine {
                    account: AccountCode::OperatingCash,
                    debit_cents: 0,
                    credit_cents: 860_000,
                },
            ],
        )?;

        assert!(ledger.trial_balance_balanced());
        ledger.verify_chain()?;
        let sum = ledger.summary();
        assert!(sum.chain_valid);
        assert_eq!(sum.net_voyage_result_cents, 1_940_000);

        // Unbalanced entry rejected
        let bad = ledger.record_entry(
            1_794_600_120,
            "BAD",
            "Unbalanced",
            vec![
                JournalLine {
                    account: AccountCode::OperatingCash,
                    debit_cents: 100,
                    credit_cents: 0,
                },
                JournalLine {
                    account: AccountCode::FreightRevenue,
                    debit_cents: 0,
                    credit_cents: 90,
                },
            ],
        );
        assert_eq!(bad, Err(LedgerError::UnbalancedEntry));

        // Mutating an entry invalidates BLAKE3 verification
        ledger.entries[0].lines[0].debit_cents = 2_800_001;
        assert_eq!(ledger.verify_chain(), Err(LedgerError::ChainTamperDetected));
        Ok(())
    }
}
