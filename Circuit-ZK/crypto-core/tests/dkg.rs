#![allow(clippy::expect_used, clippy::unwrap_used)]

use crypto_core::{DkgCeremony, BJJ_PK_BYTES, FR_BYTES};

fn split_operational_keypair(bytes: &[u8]) -> ([u8; FR_BYTES], [u8; BJJ_PK_BYTES]) {
    assert_eq!(bytes.len(), FR_BYTES + BJJ_PK_BYTES);

    let mut secret_key = [0u8; FR_BYTES];
    secret_key.copy_from_slice(&bytes[..FR_BYTES]);

    let mut public_key = [0u8; BJJ_PK_BYTES];
    public_key.copy_from_slice(&bytes[FR_BYTES..]);

    (secret_key, public_key)
}

fn split_polynomial_bundle(bytes: &[u8], threshold: usize) -> (&[u8], &[u8]) {
    let coeff_bytes = threshold * FR_BYTES;
    assert_eq!(bytes.len(), coeff_bytes + threshold * BJJ_PK_BYTES);
    (&bytes[..coeff_bytes], &bytes[coeff_bytes..])
}

#[test]
fn dkg_share_lifecycle_roundtrips_through_public_api() {
    let ceremony = DkgCeremony::new();
    let sender_keypair = ceremony.generate_keypair();
    let recipient_keypair = ceremony.generate_keypair();
    let (sender_sk, sender_pk) = split_operational_keypair(&sender_keypair);
    let (recipient_sk, recipient_pk) = split_operational_keypair(&recipient_keypair);

    let threshold = 2usize;
    let polynomial_bundle = ceremony
        .generate_polynomial(threshold as u32)
        .expect("polynomial bundle");
    let (coefficients, commitments) = split_polynomial_bundle(&polynomial_bundle, threshold);

    let share = ceremony
        .evaluate_share(coefficients, threshold as u32, 2)
        .expect("share");
    assert_eq!(share.len(), FR_BYTES);
    assert!(
        ceremony
            .verify_share(&share, 2, commitments, threshold as u32)
            .expect("share verification")
    );

    let mut tampered_share = share.clone();
    tampered_share[0] ^= 0x01;
    assert!(
        !ceremony
            .verify_share(&tampered_share, 2, commitments, threshold as u32)
            .expect("tampered share verification")
    );

    let encrypted = ceremony
        .encrypt_share(&share, &sender_sk, &recipient_pk, b"dkg-session")
        .expect("encrypted share");
    assert_eq!(encrypted.len(), 80);

    let decrypted = ceremony
        .decrypt_share(&encrypted, &recipient_sk, &sender_pk, b"dkg-session")
        .expect("decrypted share");
    assert_eq!(decrypted, share);
    assert_eq!(
        ceremony.share_to_tally_key(&share).expect("share to tally key"),
        share,
    );

    assert!(ceremony
        .decrypt_share(&encrypted, &recipient_sk, &sender_pk, b"wrong-session")
        .is_err());

    let wrong_keypair = ceremony.generate_keypair();
    let (wrong_sk, _) = split_operational_keypair(&wrong_keypair);
    assert!(ceremony
        .decrypt_share(&encrypted, &wrong_sk, &sender_pk, b"dkg-session")
        .is_err());
}

#[test]
fn dkg_accumulates_verified_shares_and_computes_joint_public_key() {
    let ceremony = DkgCeremony::new();
    let threshold = 2usize;
    let trustee_count = 3usize;

    let operational_keypairs: Vec<Vec<u8>> = (0..trustee_count)
        .map(|_| ceremony.generate_keypair())
        .collect();
    let polynomial_bundles: Vec<Vec<u8>> = (0..trustee_count)
        .map(|_| {
            ceremony
                .generate_polynomial(threshold as u32)
                .expect("polynomial bundle")
        })
        .collect();

    let constant_commitments_flat: Vec<u8> = polynomial_bundles
        .iter()
        .flat_map(|bundle| {
            let (_, commitments) = split_polynomial_bundle(bundle, threshold);
            commitments[..BJJ_PK_BYTES].iter().copied()
        })
        .collect();

    let first_constant = constant_commitments_flat[..BJJ_PK_BYTES].to_vec();
    assert_eq!(
        ceremony
            .compute_joint_public_key(&first_constant)
            .expect("single commitment joint key"),
        first_constant,
    );

    let joint_public_key = ceremony
        .compute_joint_public_key(&constant_commitments_flat)
        .expect("joint public key");
    assert_eq!(joint_public_key.len(), BJJ_PK_BYTES);
    assert_ne!(joint_public_key, vec![0u8; BJJ_PK_BYTES]);

    for recipient_index in 0..trustee_count {
        let (recipient_sk, recipient_pk) =
            split_operational_keypair(&operational_keypairs[recipient_index]);
        let mut decrypted_shares = Vec::with_capacity(trustee_count * FR_BYTES);

        for sender_index in 0..trustee_count {
            let (sender_sk, sender_pk) = split_operational_keypair(&operational_keypairs[sender_index]);
            let (coefficients, commitments) =
                split_polynomial_bundle(&polynomial_bundles[sender_index], threshold);
            let share = ceremony
                .evaluate_share(coefficients, threshold as u32, (recipient_index + 1) as u32)
                .expect("share");
            assert!(
                ceremony
                    .verify_share(
                        &share,
                        (recipient_index + 1) as u32,
                        commitments,
                        threshold as u32,
                    )
                    .expect("share verification")
            );

            let context = format!("ceremony-{}-{}", sender_index, recipient_index);
            let encrypted = ceremony
                .encrypt_share(&share, &sender_sk, &recipient_pk, context.as_bytes())
                .expect("encrypted share");
            let decrypted = ceremony
                .decrypt_share(&encrypted, &recipient_sk, &sender_pk, context.as_bytes())
                .expect("decrypted share");
            assert_eq!(decrypted, share);

            decrypted_shares.extend_from_slice(&decrypted);
        }

        let accumulated = ceremony
            .accumulate_shares(&decrypted_shares)
            .expect("accumulated shares");
        assert_eq!(accumulated.len(), FR_BYTES);
        assert_eq!(
            ceremony
                .share_to_tally_key(&accumulated)
                .expect("accumulated tally key")
                .len(),
            FR_BYTES
        );

        let mut reversed_shares = Vec::with_capacity(decrypted_shares.len());
        for chunk in decrypted_shares.chunks_exact(FR_BYTES).rev() {
            reversed_shares.extend_from_slice(chunk);
        }
        let accumulated_reversed = ceremony
            .accumulate_shares(&reversed_shares)
            .expect("reversed accumulated shares");
        assert_eq!(accumulated, accumulated_reversed);
    }
}
