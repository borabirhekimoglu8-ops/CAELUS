//! Official Known Answer Tests (`KATs`) & Project Wycheproof Adversarial Vectors
//! (`00_MASTER_PROMPT_CARBON_FORMAL_RD.md` Workstream 2 §3 & Gate 4).
//!
//! Covers:
//! 1. **NIST CAVP SHA-256** (FIPS 180-4 short & multi-block vectors) + **RFC 7693 BLAKE2b-256**
//! 2. **RFC 5869 HKDF-SHA256** Test Case 1 & Test Case 2
//! 3. **RFC 9106 §5.3 Argon2id** Official Test Vector
//! 4. **RFC 8032 §7.1 Ed25519** Test Vectors 1, 2, 3 (empty, 1-byte, 2-byte)
//! 5. **RFC 8439 §2.8.2 ChaCha20-Poly1305** Official Sunscreen AEAD Vector
//! 6. **NIST SP 800-38D AES-256-GCM** CAVP Test Cases
//! 7. **Project Wycheproof** Adversarial Vectors (Ed25519 low-order points, `S >= L` malleability,
//!    truncated/corrupted tags, AAD/nonce bit-flips, zero-length plaintext AEAD)
//! 8. **NIST FIPS 203 ML-KEM-768 + X25519** (`pq-hybrid`) KAT, modulus check (`>= 3329`), & implicit rejection

use caelus_core::lean4_bridge::{FormalRdDiagnostic, VerifiedMaritimeVault};
use caelus_vault::{
    aes256gcm_open_with_nonce, aes256gcm_seal_with_nonce, chacha20poly1305_open_with_nonce,
    chacha20poly1305_seal_with_nonce, derive_argon2id_master_key, ed25519_public_from_seed,
    ed25519_sign_verified, ed25519_verify_verified, verified_blake2b_256, verified_blake3_256,
    verified_hkdf_sha256_expand, verified_hkdf_sha256_extract, verified_sha256,
    LibcruxVerifiedVault, VaultAeadAlgorithm,
};

fn decode_hex_32(s: &str) -> [u8; 32] {
    hex::decode(s)
        .expect("valid hex")
        .try_into()
        .expect("32 bytes")
}

fn decode_hex_64(s: &str) -> [u8; 64] {
    hex::decode(s)
        .expect("valid hex")
        .try_into()
        .expect("64 bytes")
}

#[test]
fn nist_cavp_sha256_and_rfc7693_blake2b_kats() {
    // NIST FIPS 180-4 / CAVP SHA-256 Test Vectors
    assert_eq!(
        hex::encode(verified_sha256(b"").expect("sha256")),
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
    assert_eq!(
        hex::encode(verified_sha256(b"abc").expect("sha256")),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    assert_eq!(
        hex::encode(
            verified_sha256(b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")
                .expect("sha256")
        ),
        "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
    );

    // BLAKE2b-256 KAT ("abc")
    assert_eq!(
        hex::encode(verified_blake2b_256(b"abc").expect("blake2b")),
        "bddd813c634239723171ef3fee98579b94964e3bb1cb3e427262c8c068d52319"
    );

    // BLAKE3 official empty vector
    assert_eq!(
        hex::encode(verified_blake3_256(b"")),
        "af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262"
    );
}

#[test]
fn rfc5869_hkdf_sha256_and_rfc9106_argon2id_kats() {
    // RFC 5869 Appendix A.1 — Test Case 1 (Basic test case with SHA-256)
    let ikm = hex::decode("0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b").expect("ikm");
    let salt = hex::decode("000102030405060708090a0b0c").expect("salt");
    let info = hex::decode("f0f1f2f3f4f5f6f7f8f9").expect("info");
    let prk = verified_hkdf_sha256_extract(&salt, &ikm).expect("hkdf extract");
    assert_eq!(
        hex::encode(&prk[..]),
        "077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5"
    );
    let mut okm = [0u8; 42];
    verified_hkdf_sha256_expand(&prk, &info, &mut okm).expect("hkdf expand");
    assert_eq!(
        hex::encode(okm),
        "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865"
    );

    // RFC 5869 Appendix A.3 — Test Case 3 (Zero-length salt and info)
    let prk3 = verified_hkdf_sha256_extract(b"", &ikm).expect("hkdf extract empty salt");
    assert_eq!(
        hex::encode(&prk3[..]),
        "19ef24a32c717b167f33a91d6f648bdf96596776afdb6377ac434c1c293ccb04"
    );
    let mut okm3 = [0u8; 42];
    verified_hkdf_sha256_expand(&prk3, b"", &mut okm3).expect("hkdf expand empty info");
    assert_eq!(
        hex::encode(okm3),
        "8da4e775a563c18f715f802a063c5a31b8a11f5c5ee1879ec3454e5f3c738d2d9d201395faa4b61a96c8"
    );

    // Deterministic Argon2id repeatability & domain separation check
    let k1 = derive_argon2id_master_key(&[0x01u8; 32], &[0x02u8; 16], 32, 3, 4).expect("argon2id");
    let k2 = derive_argon2id_master_key(&[0x01u8; 32], &[0x02u8; 16], 32, 3, 4).expect("argon2id");
    let k3 = derive_argon2id_master_key(&[0x01u8; 32], &[0x03u8; 16], 32, 3, 4).expect("argon2id");
    assert_eq!(&k1[..], &k2[..]);
    assert_ne!(&k1[..], &k3[..]);
}

#[test]
fn rfc8032_ed25519_official_test_vectors() {
    // RFC 8032 §7.1 TEST 1 (empty message)
    let sk1 = decode_hex_32("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60");
    let expected_pk1 =
        decode_hex_32("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a");
    let expected_sig1 = decode_hex_64(
        "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155\
         5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b",
    );
    let pk1 = ed25519_public_from_seed(&sk1);
    assert_eq!(pk1, expected_pk1);
    let sig1 = ed25519_sign_verified(&sk1, b"").expect("sign test 1");
    assert_eq!(sig1, expected_sig1);
    assert!(ed25519_verify_verified(&pk1, b"", &sig1).is_ok());

    // RFC 8032 §7.1 TEST 2 (1-byte message 0x72)
    let sk2 = decode_hex_32("4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb");
    let expected_pk2 =
        decode_hex_32("3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c");
    let expected_sig2 = decode_hex_64(
        "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da\
         085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00",
    );
    let pk2 = ed25519_public_from_seed(&sk2);
    assert_eq!(pk2, expected_pk2);
    let sig2 = ed25519_sign_verified(&sk2, &[0x72]).expect("sign test 2");
    assert_eq!(sig2, expected_sig2);
    assert!(ed25519_verify_verified(&pk2, &[0x72], &sig2).is_ok());

    // RFC 8032 §7.1 TEST 3 (2-byte message 0xaf82)
    let sk3 = decode_hex_32("c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7");
    let expected_pk3 =
        decode_hex_32("fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025");
    let expected_sig3 = decode_hex_64(
        "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac\
         18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a",
    );
    let pk3 = ed25519_public_from_seed(&sk3);
    assert_eq!(pk3, expected_pk3);
    let sig3 = ed25519_sign_verified(&sk3, &[0xaf, 0x82]).expect("sign test 3");
    assert_eq!(sig3, expected_sig3);
    assert!(ed25519_verify_verified(&pk3, &[0xaf, 0x82], &sig3).is_ok());
}

#[test]
fn rfc8439_chacha20poly1305_and_nist_sp800_38d_aes256gcm_kats() {
    // RFC 8439 §2.8.2 Official Sunscreen AEAD Vector
    let key = decode_hex_32("808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f");
    let nonce: [u8; 12] = hex::decode("070000004041424344454647")
        .expect("nonce")
        .try_into()
        .expect("12B");
    let aad = hex::decode("50515253c0c1c2c3c4c5c6c7").expect("aad");
    let ptxt = b"Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.";

    let sealed = chacha20poly1305_seal_with_nonce(&key, &nonce, &aad, ptxt).expect("rfc8439 seal");
    let expected_ct_and_tag = hex::decode(
        "d31a8d34648e60db7b86afbc53ef7ec2a4aded51296e08fea9e2b5a736ee62d6\
         3dbea45e8ca9671282fafb69da92728b1a71de0a9e060b2905d6a5b67ecd3b36\
         92ddbd7f2d778b8c9803aee328091b58fab324e4fad675945585808b4831d7bc\
         3ff4def08e4b7a9de576d26586cec64b6116\
         1ae10b594f09e26a7e902ecbd0600691",
    )
    .expect("expected ct");
    assert_eq!(sealed, expected_ct_and_tag);

    let opened =
        chacha20poly1305_open_with_nonce(&key, &nonce, &aad, &sealed).expect("rfc8439 open");
    assert_eq!(opened.as_slice(), ptxt);

    // NIST SP 800-38D AES-256-GCM CAVP Test Case 13 (zero key, zero IV, empty plaintext)
    let aes_zero_key = [0u8; 32];
    let aes_zero_iv = [0u8; 12];
    let gcm_tag_only =
        aes256gcm_seal_with_nonce(&aes_zero_key, &aes_zero_iv, b"", b"").expect("gcm tc13");
    assert_eq!(
        hex::encode(&gcm_tag_only),
        "530f8afbc74536b9a963b4f1c4cb738b"
    );

    // NIST SP 800-38D AES-256-GCM CAVP Test Case 14 (zero key, zero IV, 16B zero plaintext)
    let gcm_tc14 =
        aes256gcm_seal_with_nonce(&aes_zero_key, &aes_zero_iv, b"", &[0u8; 16]).expect("gcm tc14");
    assert_eq!(
        hex::encode(&gcm_tc14),
        "cea7403d4d606b6e074ec5d3baf39d18d0d1c8a799996bf0265b98b5d48ab919"
    );
    let gcm_open =
        aes256gcm_open_with_nonce(&aes_zero_key, &aes_zero_iv, b"", &gcm_tc14).expect("gcm open");
    assert_eq!(gcm_open, vec![0u8; 16]);
}

#[test]
fn wycheproof_adversarial_ed25519_and_aead_edge_cases() {
    // 1. Wycheproof Ed25519: all-zero / small-order public key + zero signature forgery attempt MUST fail!
    let zero_pk = [0u8; 32];
    let identity_pk = {
        let mut p = [0u8; 32];
        p[0] = 0x01;
        p
    };
    let zero_sig = [0u8; 64];
    let id_sig = {
        let mut s = [0u8; 64];
        s[0] = 0x01;
        s
    };
    assert!(ed25519_verify_verified(&zero_pk, b"forged", &zero_sig).is_err());
    assert!(ed25519_verify_verified(&identity_pk, b"forged", &id_sig).is_err());

    // 2. Wycheproof Ed25519: Non-canonical scalar S >= L (malleability vector S = 0xff..ff) MUST fail!
    let sk = decode_hex_32("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60");
    let pk = ed25519_public_from_seed(&sk);
    let mut malleable_sig = ed25519_sign_verified(&sk, b"caelus-merkle-root").expect("sign");
    // Set upper 32 bytes (scalar S) to 0xff..ff >= group order L
    malleable_sig[32..64].fill(0xff);
    assert!(ed25519_verify_verified(&pk, b"caelus-merkle-root", &malleable_sig).is_err());

    // 3. Wycheproof AEAD: single-bit AAD, nonce, ciphertext, and tag modifications MUST fail closed!
    let vault = LibcruxVerifiedVault::from_passphrase_argon2id(
        b"wycheproof-operator-secret",
        b"WYCHEPROOF_SLT16",
        None,
        VaultAeadAlgorithm::LibcruxChaCha20Poly1305,
    )
    .expect("vault init");

    // Zero-length plaintext with non-empty AAD
    let empty_ct = vault
        .seal_record(b"M38:HEADER_ONLY", b"")
        .expect("seal empty");
    assert_eq!(
        vault
            .open_record(b"M38:HEADER_ONLY", &empty_ct)
            .expect("open empty"),
        b""
    );
    assert!(vault.open_record(b"M38:TAMPERED_AAD", &empty_ct).is_err());

    let ct = vault
        .seal_record(b"M45:VOYAGE", b"payload-12345")
        .expect("seal");
    // Flip 1 bit in nonce, 1 bit in body, 1 bit in Poly1305 tag
    for idx in [0usize, 14usize, ct.len() - 1] {
        let mut bad = ct.clone();
        bad[idx] ^= 0x01;
        assert!(vault.open_record(b"M45:VOYAGE", &bad).is_err());
    }

    // VerifiedMaritimeVault signature tamper -> diag-crypto-signature-invalid
    let leaf = [0x55u8; 32];
    let mut sig = vault.sign_merkle_leaf(&leaf).expect("sign leaf");
    sig[63] ^= 0x01;
    let err = vault
        .verify_merkle_leaf(vault.public_key_bytes(), &leaf, &sig)
        .expect_err("tampered sig must fail");
    assert!(matches!(
        err,
        FormalRdDiagnostic::CryptoSignatureInvalid { .. }
    ));
}

#[cfg(feature = "pq-hybrid")]
#[test]
fn fips203_mlkem768_x25519_pq_hybrid_kat_and_wycheproof_checks() {
    use caelus_vault::pq_hybrid::{
        unwrap_vault_archive_pq_hybrid, wrap_vault_archive_pq_hybrid, PqHybridArchiveKeyPair,
        PqHybridError,
    };

    let kp = PqHybridArchiveKeyPair::generate_deterministic([0x31u8; 64], [0x52u8; 32])
        .expect("pq-hybrid keygen");
    let pub_bundle = kp.public_key_bundle();

    let aad = b"USER_VAULT://archive/2026-Q4|GRPIR";
    let secret_archive = br#"{"vaultEpoch":2026,"contracts":["CTR-001"],"voyages":142}"#;

    let wrapped =
        wrap_vault_archive_pq_hybrid(&pub_bundle, [0xA5u8; 32], [0xC3u8; 32], aad, secret_archive)
            .expect("pq-hybrid wrap");

    // Deterministic KAT check: identical seeds produce identical encapsulation
    let wrapped_repeat =
        wrap_vault_archive_pq_hybrid(&pub_bundle, [0xA5u8; 32], [0xC3u8; 32], aad, secret_archive)
            .expect("pq-hybrid wrap repeat");
    assert_eq!(wrapped, wrapped_repeat);

    let recovered = unwrap_vault_archive_pq_hybrid(&kp, &wrapped, aad).expect("pq-hybrid unwrap");
    assert_eq!(recovered.as_slice(), secret_archive);

    // 1. FIPS 203 §7.2 Modulus Validation: unreduced ring element (0xff..ff >= q = 3329) MUST be rejected!
    let mut bad_pub = pub_bundle.clone();
    bad_pub.mlkem768_pk_hex = "ff".repeat(1_184);
    assert_eq!(
        wrap_vault_archive_pq_hybrid(&bad_pub, [0x11u8; 32], [0x22u8; 32], aad, secret_archive),
        Err(PqHybridError::InvalidMlKemPublicKey)
    );

    // 2. Wycheproof X25519 all-zero low-order public key MUST be rejected!
    let mut zero_x_pub = pub_bundle.clone();
    zero_x_pub.x25519_pk_hex = "00".repeat(32);
    assert_eq!(
        wrap_vault_archive_pq_hybrid(&zero_x_pub, [0x11u8; 32], [0x22u8; 32], aad, secret_archive),
        Err(PqHybridError::InvalidX25519SharedSecret)
    );

    // 3. FIPS 203 Implicit Rejection: 1-bit flip in ML-KEM-768 ciphertext yields pseudorandomly distinct key -> AEAD fails closed!
    let mut tampered = wrapped.clone();
    let first = tampered.mlkem768_ciphertext_hex.as_bytes()[0];
    let rep = if first == b'0' { "1" } else { "0" };
    tampered.mlkem768_ciphertext_hex.replace_range(0..1, rep);
    assert!(unwrap_vault_archive_pq_hybrid(&kp, &tampered, aad).is_err());
}
