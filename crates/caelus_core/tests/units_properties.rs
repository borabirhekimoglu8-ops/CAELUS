//! Property tests for the IMO check-digit validator (`caelus_core::units::validate_imo_number`).
//! Written with the Trail of Bits `property-based-testing` skill.

use caelus_core::units::validate_imo_number;
use proptest::prelude::*;

/// Independent reference: IMO number = 7 digits, check digit = (7,6,5,4,3,2)-weighted sum mod 10.
fn reference_is_valid(imo: u32) -> bool {
    if !(1_000_000..=9_999_999).contains(&imo) {
        return false;
    }
    let digits: Vec<u32> = imo
        .to_string()
        .bytes()
        .map(|b| u32::from(b - b'0'))
        .collect();
    let weighted: u32 = digits[..6]
        .iter()
        .zip([7u32, 6, 5, 4, 3, 2])
        .map(|(d, w)| d * w)
        .sum();
    weighted % 10 == digits[6]
}

#[test]
fn known_real_imo_numbers() {
    // IMO 9074729 is the worked example used in the IMO scheme documentation.
    assert!(validate_imo_number(9_074_729).is_ok());
    assert!(validate_imo_number(9_074_728).is_err());
    assert!(validate_imo_number(999_999).is_err());
    assert!(validate_imo_number(10_000_000).is_err());
}

proptest! {
    #![proptest_config(ProptestConfig::with_cases(4096))]

    /// The validator agrees with an independent reference on any u32 input.
    #[test]
    fn agrees_with_reference(imo in any::<u32>()) {
        prop_assert_eq!(validate_imo_number(imo).is_ok(), reference_is_valid(imo));
    }

    /// For every six-digit prefix exactly one of the ten check digits is accepted.
    #[test]
    fn exactly_one_check_digit_per_prefix(prefix in 100_000u32..=999_999) {
        let accepted = (0..10).filter(|d| validate_imo_number(prefix * 10 + d).is_ok()).count();
        prop_assert_eq!(accepted, 1);
    }

    /// An accepted number is returned unchanged.
    #[test]
    fn ok_returns_input(prefix in 100_000u32..=999_999) {
        let imo = (0..10).map(|d| prefix * 10 + d).find(|n| validate_imo_number(*n).is_ok()).unwrap();
        prop_assert_eq!(validate_imo_number(imo), Ok(imo));
    }
}
