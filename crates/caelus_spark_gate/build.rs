use sha2::{Digest, Sha256};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

fn has_exe(bin_dir: &Path, stem: &str) -> bool {
    let exe = if cfg!(windows) {
        format!("{stem}.exe")
    } else {
        stem.to_string()
    };
    bin_dir.join(exe).is_file()
}

fn has_gnat1(bin_dir: &Path) -> bool {
    let exe = if cfg!(windows) { "gnat1.exe" } else { "gnat1" };
    if bin_dir.join(exe).exists() {
        return true;
    }
    if let Some(root) = bin_dir.parent() {
        let libexec = root.join("libexec").join("gcc");
        if let Ok(targets) = fs::read_dir(libexec) {
            for t in targets.flatten() {
                if let Ok(vers) = fs::read_dir(t.path()) {
                    for v in vers.flatten() {
                        if v.path().join(exe).exists() {
                            return true;
                        }
                    }
                }
            }
        }
    }
    false
}

fn alire_search_roots() -> Vec<PathBuf> {
    let mut search_roots = Vec::new();
    if let Ok(local_app_data) = env::var("LOCALAPPDATA") {
        let alire_cache = PathBuf::from(&local_app_data).join("alire").join("cache");
        search_roots.push(alire_cache.join("toolchains"));
        search_roots.push(alire_cache.join("releases"));
        search_roots.push(alire_cache.join("dependencies"));
    }
    if let Ok(home) = env::var("USERPROFILE").or_else(|_| env::var("HOME")) {
        let h = PathBuf::from(home);
        search_roots.push(h.join(".caelus-toolchains"));
        search_roots.push(h.join(".caelus-toolchains").join("gnatprove_extracted"));
        let share_alire = h.join(".local").join("share").join("alire");
        search_roots.push(share_alire.join("toolchains"));
        search_roots.push(share_alire.join("releases"));
        search_roots.push(share_alire.join("dependencies"));
        let cache_alire = h.join(".cache").join("alire");
        search_roots.push(cache_alire.join("toolchains"));
        search_roots.push(cache_alire.join("releases"));
        search_roots.push(cache_alire.join("dependencies"));
    }
    search_roots
}

fn find_gnat_bin_dir() -> Option<PathBuf> {
    if let Ok(explicit) = env::var("GNAT_BIN_DIR") {
        let p = PathBuf::from(explicit);
        if has_gnat1(&p) {
            return Some(p);
        }
    }
    for root in alire_search_roots() {
        let Ok(entries) = fs::read_dir(&root) else {
            continue;
        };
        let mut dirs: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
        dirs.sort();
        dirs.reverse();
        for d in dirs {
            let name = d
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if name.starts_with("gnat_native")
                || (name.starts_with("gnat") && !name.starts_with("gnatprove"))
            {
                let b = d.join("bin");
                if has_gnat1(&b) {
                    return Some(b);
                }
            }
        }
    }
    if let Ok(path_var) = env::var("PATH") {
        for entry in env::split_paths(&path_var) {
            if has_gnat1(&entry) && has_exe(&entry, "gcc") {
                return Some(entry);
            }
        }
    }
    None
}

fn find_tool_bin_dir(env_key: &str, dir_prefix: &str, exe_stem: &str) -> Option<PathBuf> {
    if let Ok(explicit) = env::var(env_key) {
        let p = PathBuf::from(explicit);
        if has_exe(&p, exe_stem) {
            return Some(p);
        }
    }
    for root in alire_search_roots() {
        let Ok(entries) = fs::read_dir(&root) else {
            continue;
        };
        let mut dirs: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
        dirs.sort();
        dirs.reverse();
        for d in dirs {
            let name = d
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if name.starts_with(dir_prefix) {
                let b = d.join("bin");
                if has_exe(&b, exe_stem) {
                    return Some(b);
                }
            }
        }
    }
    if let Ok(path_var) = env::var("PATH") {
        for entry in env::split_paths(&path_var) {
            if has_exe(&entry, exe_stem) {
                return Some(entry);
            }
        }
    }
    None
}

fn discover_spark_rts_dir(gnatprove_bin: &Path) -> Option<PathBuf> {
    if let Ok(explicit) = env::var("CAELUS_SPARK_RTS") {
        let p = PathBuf::from(explicit);
        if p.join("adainclude").join("system.ads").is_file() {
            return Some(p);
        }
    }
    let root = gnatprove_bin.parent()?;
    let gcc_lib = root.join("libexec").join("spark").join("lib").join("gcc");
    let targets = fs::read_dir(gcc_lib).ok()?;
    for t in targets.flatten() {
        if let Ok(vers) = fs::read_dir(t.path()) {
            for v in vers.flatten() {
                let vp = v.path();
                if vp.join("adainclude").join("system.ads").is_file() {
                    return Some(vp);
                }
            }
        }
    }
    None
}

fn parse_gnatprove_summary(report_txt: &str) -> Result<(u32, u32, u32), String> {
    for line in report_txt.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("Total ") {
            let tokens: Vec<&str> = trimmed.split_whitespace().collect();
            if tokens.len() < 4 {
                return Err(format!("Malformed Total line in gnatprove.out: {trimmed}"));
            }
            let total: u32 = tokens[1]
                .parse()
                .map_err(|_| format!("Invalid total VC count in: {trimmed}"))?;
            let last_tok = tokens[tokens.len() - 1];
            let unproved: u32 = if last_tok == "." {
                0
            } else {
                last_tok
                    .parse()
                    .map_err(|_| format!("Invalid unproved column '{last_tok}' in: {trimmed}"))?
            };
            let proved = total.saturating_sub(unproved);
            return Ok((total, proved, unproved));
        }
    }
    Err("Missing 'Total' summary line in gnatprove.out".to_string())
}

fn is_truthy_env(key: &str) -> bool {
    env::var(key)
        .ok()
        .map(|v| {
            let t = v.trim().to_ascii_lowercase();
            !t.is_empty() && t != "0" && t != "false" && t != "no"
        })
        .unwrap_or(false)
}

fn emit_static_archives(out_dir: &Path, archive_bytes: &[u8]) {
    for fname in [
        "libcaelus_safety_gate.a",
        "caelus_safety_gate.lib",
        "libcaelus_spark_gate.a",
        "caelus_spark_gate.lib",
    ] {
        fs::write(out_dir.join(fname), archive_bytes).expect("write Ada static archive");
    }
    println!("cargo:rustc-link-search=native={}", out_dir.display());
    println!("cargo:rustc-link-lib=static=caelus_safety_gate");
}

fn query_version_line(exe: &Path, path_env: &std::ffi::OsStr) -> Option<String> {
    let out = Command::new(exe)
        .env("PATH", path_env)
        .arg("--version")
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .next()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn main() {
    println!("cargo:rustc-check-cfg=cfg(spark_ada_native)");
    println!("cargo:rerun-if-changed=ada/caelus_safety_gate.ads");
    println!("cargo:rerun-if-changed=ada/caelus_safety_gate.adb");
    println!("cargo:rerun-if-changed=caelus_safety_gate.gpr");
    println!("cargo:rerun-if-env-changed=GNAT_BIN_DIR");
    println!("cargo:rerun-if-env-changed=GPRBUILD_BIN_DIR");
    println!("cargo:rerun-if-env-changed=GNATPROVE_BIN_DIR");
    println!("cargo:rerun-if-env-changed=CAELUS_SPARK_RTS");
    println!("cargo:rerun-if-env-changed=CAELUS_REQUIRE_NATIVE_SPARK");

    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR"));
    let profile = env::var("PROFILE").unwrap_or_default();

    let strict_native_required =
        is_truthy_env("CAELUS_REQUIRE_NATIVE_SPARK") || profile == "release" || is_truthy_env("CI");

    let gnat_bin_opt = find_gnat_bin_dir();
    let gpr_bin_opt = find_tool_bin_dir("GPRBUILD_BIN_DIR", "gprbuild", "gprbuild");
    let prove_bin_opt = find_tool_bin_dir("GNATPROVE_BIN_DIR", "gnatprove", "gnatprove");

    if strict_native_required && (gnat_bin_opt.is_none() || gpr_bin_opt.is_none()) {
        panic!(
            "FAIL-CLOSED ADA SPARK 2014 GATE: GNAT (gnat1) and/or GPRbuild not found while \
             CAELUS_REQUIRE_NATIVE_SPARK=1 / --release / CI is active. Silent fallback is strictly \
             prohibited. Run `powershell -ExecutionPolicy Bypass -File scripts/setup-ada-spark.ps1` \
             (Windows) or `bash scripts/setup-ada-spark.sh` (Linux)."
        );
    }

    let ads_path = manifest_dir.join("ada").join("caelus_safety_gate.ads");
    let adb_path = manifest_dir.join("ada").join("caelus_safety_gate.adb");
    let gpr_path = manifest_dir.join("caelus_safety_gate.gpr");
    let prove_out_path = manifest_dir
        .join("obj")
        .join("gnatprove")
        .join("gnatprove.out");

    let mut compiler_version = String::from("GNAT Ada SPARK 2014");

    if let Some(ref gnat_bin) = gnat_bin_opt {
        let mut path_entries = Vec::new();
        if let Some(ref pb) = prove_bin_opt {
            path_entries.push(pb.clone());
        }
        if let Some(ref gb) = gpr_bin_opt {
            path_entries.push(gb.clone());
        }
        path_entries.push(gnat_bin.clone());
        if let Some(old_path) = env::var_os("PATH") {
            path_entries.extend(env::split_paths(&old_path));
        }
        let composite_path = env::join_paths(path_entries).expect("join PATH");

        let gcc_exe = gnat_bin.join(if cfg!(windows) { "gcc.exe" } else { "gcc" });
        let ar_exe = gnat_bin.join(if cfg!(windows) { "ar.exe" } else { "ar" });

        if let Some(ver) = query_version_line(&gcc_exe, &composite_path) {
            compiler_version = ver;
        }

        let obj_path = out_dir.join("caelus_safety_gate.o");
        let archive_path = out_dir.join("libcaelus_safety_gate.a");

        let status = Command::new(&gcc_exe)
            .env("PATH", &composite_path)
            .arg("-c")
            .arg("-O3")
            .arg("-gnat2012")
            .arg("-gnatwa")
            .arg("-gnatp")
            .arg(&adb_path)
            .arg("-o")
            .arg(&obj_path)
            .status()
            .expect("invoke GNAT gcc on caelus_safety_gate.adb");
        if !status.success() {
            panic!("FAIL-CLOSED: GNAT failed compiling ada/caelus_safety_gate.adb");
        }

        let _ = fs::remove_file(&archive_path);
        let ar_status = Command::new(&ar_exe)
            .env("PATH", &composite_path)
            .arg("rcs")
            .arg(&archive_path)
            .arg(&obj_path)
            .status()
            .expect("invoke GNAT ar");
        if !ar_status.success() {
            panic!("FAIL-CLOSED: GNAT ar failed creating libcaelus_safety_gate.a");
        }

        let archive_bytes = fs::read(&archive_path).expect("read libcaelus_safety_gate.a");
        let prebuilt_dir = manifest_dir.join("lib");
        let _ = fs::create_dir_all(&prebuilt_dir);
        let _ = fs::write(prebuilt_dir.join("libcaelus_safety_gate.a"), &archive_bytes);
        let _ = fs::write(prebuilt_dir.join("libcaelus_spark_gate.a"), &archive_bytes);
        emit_static_archives(&out_dir, &archive_bytes);

        // Run live gnatprove --level=2 --prover=z3,cvc5,altergo when gnatprove is available
        // and either strict mode is requested or gnatprove.out is missing/stale.
        let need_prove = !prove_out_path.is_file() || {
            let prove_mtime = fs::metadata(&prove_out_path)
                .and_then(|m| m.modified())
                .ok();
            let ads_mtime = fs::metadata(&ads_path).and_then(|m| m.modified()).ok();
            let adb_mtime = fs::metadata(&adb_path).and_then(|m| m.modified()).ok();
            match (prove_mtime, ads_mtime, adb_mtime) {
                (Some(pm), Some(sm), Some(bm)) => pm < sm || pm < bm,
                _ => true,
            }
        };

        if let Some(ref prove_bin) = prove_bin_opt {
            let prove_exe = prove_bin.join(if cfg!(windows) {
                "gnatprove.exe"
            } else {
                "gnatprove"
            });
            if let Some(pver) = query_version_line(&prove_exe, &composite_path) {
                compiler_version = format!("{compiler_version} | GNATprove {pver}");
            }
            if need_prove {
                let mut cmd = Command::new(&prove_exe);
                cmd.env("PATH", &composite_path)
                    .arg("-P")
                    .arg(&gpr_path)
                    .arg("--level=2")
                    .arg("--prover=z3,cvc5,altergo");
                if let Some(rts_dir) = discover_spark_rts_dir(prove_bin) {
                    cmd.env("CAELUS_SPARK_RTS", &rts_dir);
                    cmd.arg(format!("--RTS={}", rts_dir.display()));
                }
                let prove_out = cmd.output().expect("execute gnatprove --level=2");
                if !prove_out.status.success() {
                    let stdout_s = String::from_utf8_lossy(&prove_out.stdout);
                    let stderr_s = String::from_utf8_lossy(&prove_out.stderr);
                    panic!(
                        "FAIL-CLOSED: gnatprove --level=2 failed:\nSTDOUT:\n{stdout_s}\nSTDERR:\n{stderr_s}"
                    );
                }
            }
        } else if strict_native_required {
            panic!(
                "FAIL-CLOSED: gnatprove binary not found while strict native SPARK mode is active."
            );
        }
    } else {
        panic!(
            "FAIL-CLOSED: Native GNAT Ada SPARK compiler not found. Run scripts/setup-ada-spark.ps1 or scripts/setup-ada-spark.sh."
        );
    }

    let report_txt = fs::read_to_string(&prove_out_path).unwrap_or_else(|e| {
        panic!(
            "FAIL-CLOSED: Missing GNATprove verification report at {}: {e}",
            prove_out_path.display()
        )
    });
    let (vcs_total, vcs_proved, unproved_vcs) = parse_gnatprove_summary(&report_txt)
        .unwrap_or_else(|e| panic!("FAIL-CLOSED: Invalid gnatprove.out report: {e}"));
    if vcs_total == 0 || unproved_vcs != 0 || vcs_proved != vcs_total {
        panic!(
            "FAIL-CLOSED: Ada SPARK verification incomplete (total={vcs_total}, proved={vcs_proved}, unproved={unproved_vcs})"
        );
    }

    let ads_bytes = fs::read(&ads_path).expect("read caelus_safety_gate.ads");
    let adb_bytes = fs::read(&adb_path).expect("read caelus_safety_gate.adb");
    let mut hasher = Sha256::new();
    hasher.update(b"CAELUS_ADA_SPARK_2014_PROOF_V2|");
    hasher.update(&ads_bytes);
    hasher.update(b"|");
    hasher.update(&adb_bytes);
    hasher.update(b"|");
    hasher.update(report_txt.as_bytes());
    let proof_sha256 = hex::encode(hasher.finalize());

    let metadata_rs = format!(
        r#"pub const SPARK_ADA_NATIVE: bool = true;
pub const GNATPROVE_VCS_TOTAL: u32 = {vcs_total};
pub const GNATPROVE_VCS_PROVED: u32 = {vcs_proved};
pub const GNATPROVE_UNPROVED_VCS: u32 = {unproved_vcs};
pub const SPARK_PROOF_SHA256: &str = {proof_sha256:?};
pub const SPARK_COMPILER_VERSION: &str = {compiler_version:?};
"#
    );
    fs::write(out_dir.join("spark_proof_metadata.rs"), metadata_rs)
        .expect("write spark_proof_metadata.rs");

    println!("cargo:rustc-cfg=spark_ada_native");
    println!("cargo:rustc-env=CAELUS_SPARK_BUILD_MODE=spark_ada_native");
}
