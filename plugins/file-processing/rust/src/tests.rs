use super::*;

// Independent Node crypto + zlib.crc32 test vectors for i % 251.
#[test]
fn stream_matches_reference_including_padding_boundaries() {
    for (n, expected) in [
        (
            0,
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b85500000000",
        ),
        (
            3,
            "ae4b3280e56e2faf83f414a6e3dabe9d5fbe18976544c05fed121accb85b53fc0854897f",
        ),
        (
            9,
            "f8348e0b1df00833cbbbd08f07abdecc10c0efb78829d7828c62a7f36d0cc549bce14302",
        ),
        (
            55,
            "463eb28e72f82e0a96c0a4cc53690c571281131f672aa229e0d45ae59b598b59fd4fdad4",
        ),
        (
            56,
            "da2ae4d6b36748f2a318f23e7ab1dfdf45acdc9d049bd80e59de82a60895f562ebfc1395",
        ),
        (
            63,
            "29af2686fd53374a36b0846694cc342177e428d1647515f078784d69cdb9e488dbdea683",
        ),
        (
            64,
            "fdeab9acf3710362bd2658cdc9a29e8f9c757fcf9811603a8c447cd1d9151108100ece8c",
        ),
        (
            65,
            "4bfd2c8b6f1eec7a2afeb48b934ee4b2694182027e6d0fc075074f2fabb3178140c06fd8",
        ),
        (
            127,
            "92ca0fa6651ee2f97b884b7246a562fa71250fedefe5ebf270d31c546bfea976dec481aa",
        ),
        (
            128,
            "471fb943aa23c511f6f72f8d1652d9c880cfa392ad80503120547703e56a2be524650d57",
        ),
        (
            129,
            "5099c6a56203f9687f7d33f4bfdf576d31dc91f6b695ecea38b2770c87631135ca91cdf7",
        ),
        (
            65537,
            "237356e18b503616912abb8ffaed3a72591e397d4ac294c4637917d48a3f529da9cc6e73",
        ),
    ] {
        let bytes: Vec<u8> = (0..n).map(|i| (i % 251) as u8).collect();
        for chunk in [1, 17, 63, 64, 65, 65536] {
            let mut mem = [0; BYTES + 1];
            let state = mem[1..].as_mut_ptr();
            let mut out = [0; 36];
            unsafe {
                assert_eq!(mizar_file_init(state), 0);
                for part in bytes.chunks(chunk) {
                    assert_eq!(mizar_file_update(state, part.as_ptr(), part.len()), 0);
                }
                assert_eq!(mizar_file_finish(state, out.as_mut_ptr()), 0);
                assert_eq!(mizar_file_finish(state, out.as_mut_ptr()), INVALID);
            }
            assert_eq!(
                out.iter().map(|b| format!("{b:02x}")).collect::<String>(),
                expected
            );
            assert!(mem.iter().all(|&x| x == 0));
        }
    }
}

#[test]
fn checkpoint_sha_matches_combined_hash() {
    let mut mem = [0u8; BYTES];
    let mut out = [0u8; 36];
    let bytes = [19u8; 65537];
    unsafe {
        assert_eq!(mizar_file_init(mem.as_mut_ptr()), 0);
        assert_eq!(
            mizar_file_update(mem.as_mut_ptr(), bytes.as_ptr(), bytes.len()),
            0
        );
        assert_eq!(mizar_file_finish(mem.as_mut_ptr(), out.as_mut_ptr()), 0);
        let combined = out;
        assert_eq!(mizar_file_sha_init(mem.as_mut_ptr()), 0);
        for part in bytes.chunks(32768) {
            assert_eq!(
                mizar_file_update(mem.as_mut_ptr(), part.as_ptr(), part.len()),
                0
            );
        }
        assert_eq!(mizar_file_finish(mem.as_mut_ptr(), out.as_mut_ptr()), 0);
        assert_eq!(out[..32], combined[..32]);
        assert_eq!(out[32..], [0; 4]);
    }
}

#[test]
fn rejects_alias_and_over_budget() {
    let mut mem = [0u8; BYTES];
    let p = mem.as_mut_ptr();
    unsafe {
        assert_eq!(mizar_file_init(p), 0);
        assert_eq!(mizar_file_update(p, p, 1), INVALID);
        assert_eq!(mizar_file_finish(p, p), INVALID);
        mem[4..8].copy_from_slice(&(CAP as u32).to_ne_bytes());
        assert_eq!(mizar_file_update(p, [0u8].as_ptr(), 1), LIMIT);
    }
}
