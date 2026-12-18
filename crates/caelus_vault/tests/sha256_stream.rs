//! Akışlı SHA-256 tek atımlık özetle ve FIPS 180-2 bilinen yanıtıyla aynı sonucu vermeli.
use caelus_vault::{verified_sha256, VerifiedSha256Stream};

fn hex(d: &[u8]) -> String {
    d.iter().map(|b| format!("{b:02x}")).collect()
}

#[test]
fn stream_matches_known_answer_abc() {
    let mut s = VerifiedSha256Stream::new();
    s.update(b"a").unwrap();
    s.update(b"bc").unwrap();
    assert_eq!(
        hex(&s.finish()),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
}

#[test]
fn stream_matches_one_shot_over_uneven_chunks() {
    let data: Vec<u8> = (0..200_000u32).map(|i| (i % 251) as u8).collect();
    let mut s = VerifiedSha256Stream::default();
    for chunk in data.chunks(7_919) {
        s.update(chunk).unwrap();
    }
    assert_eq!(s.finish(), verified_sha256(&data).unwrap());
}

#[test]
fn empty_stream_is_sha256_of_nothing() {
    assert_eq!(
        hex(&VerifiedSha256Stream::new().finish()),
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
}
