use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

fn has_gnat1(bin_dir: &Path) -> bool {
    let exe = if cfg!(windows) { "gnat1.exe" } else { "gnat1" };
    if bin_dir.join(exe).exists() {
        return true;
    }
    // GNAT places gnat1 under ../libexec/gcc/<target>/<ver>/gnat1(.exe)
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

fn find_gnat_bin_dir() -> Option<PathBuf> {
    if let Ok(explicit) = env::var("GNAT_BIN_DIR") {
        let p = PathBuf::from(explicit);
        if has_gnat1(&p) {
            return Some(p);
        }
    }

    let mut search_roots = Vec::new();
    if let Ok(local_app_data) = env::var("LOCALAPPDATA") {
        search_roots.push(
            PathBuf::from(&local_app_data)
                .join("alire")
                .join("cache")
                .join("toolchains"),
        );
        search_roots.push(
            PathBuf::from(&local_app_data)
                .join("alire")
                .join("cache")
                .join("dependencies"),
        );
    }
    if let Ok(home) = env::var("USERPROFILE").or_else(|_| env::var("HOME")) {
        let h = PathBuf::from(home);
        search_roots.push(h.join(".caelus-toolchains"));
        search_roots.push(
            h.join(".local")
                .join("share")
                .join("alire")
                .join("toolchains"),
        );
    }

    for root in search_roots {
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
            if name.starts_with("gnat") {
                let b = d.join("bin");
                if has_gnat1(&b) {
                    return Some(b);
                }
            }
        }
    }

    if let Ok(path_var) = env::var("PATH") {
        for entry in env::split_paths(&path_var) {
            if has_gnat1(&entry) {
                return Some(entry);
            }
        }
    }
    None
}

fn emit_dual_static_archives(out_dir: &Path, archive_bytes: &[u8]) {
    let lib_a = out_dir.join("libcaelus_spark_gate.a");
    let lib_msvc = out_dir.join("caelus_spark_gate.lib");
    fs::write(&lib_a, archive_bytes).expect("write libcaelus_spark_gate.a");
    fs::write(&lib_msvc, archive_bytes).expect("write caelus_spark_gate.lib");
    println!("cargo:rustc-link-search=native={}", out_dir.display());
    println!("cargo:rustc-link-lib=static=caelus_spark_gate");
}

fn main() {
    println!("cargo:rustc-check-cfg=cfg(spark_ada_native)");
    println!("cargo:rerun-if-changed=ada/caelus_safety_gate.ads");
    println!("cargo:rerun-if-changed=ada/caelus_safety_gate.adb");
    println!("cargo:rerun-if-changed=c_fallback/caelus_safety_gate_c.c");
    println!("cargo:rerun-if-env-changed=GNAT_BIN_DIR");

    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR"));
    let target_os = env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();

    // 1. Prefer live GNAT Ada 2012/SPARK compilation into libcaelus_spark_gate.a
    if target_os != "none" && target_os != "wasi" {
        if let Some(gnat_bin) = find_gnat_bin_dir() {
            let gcc_exe = gnat_bin.join(if cfg!(windows) { "gcc.exe" } else { "gcc" });
            let ar_exe = gnat_bin.join(if cfg!(windows) { "ar.exe" } else { "ar" });
            let obj_path = out_dir.join("caelus_safety_gate.o");
            let archive_path = out_dir.join("libcaelus_spark_gate.a");
            let adb_path = manifest_dir.join("ada").join("caelus_safety_gate.adb");

            let path_with_gnat = match env::var_os("PATH") {
                Some(old) => {
                    let mut paths = vec![gnat_bin.clone()];
                    paths.extend(env::split_paths(&old));
                    env::join_paths(paths).unwrap_or(old)
                }
                None => gnat_bin.as_os_str().to_os_string(),
            };

            let status = Command::new(&gcc_exe)
                .env("PATH", &path_with_gnat)
                .arg("-c")
                .arg("-O3")
                .arg("-gnat2012")
                .arg("-gnatp")
                .arg(&adb_path)
                .arg("-o")
                .arg(&obj_path)
                .status();

            if matches!(status, Ok(s) if s.success()) {
                let _ = fs::remove_file(&archive_path);
                let ar_status = Command::new(&ar_exe)
                    .env("PATH", &path_with_gnat)
                    .arg("rcs")
                    .arg(&archive_path)
                    .arg(&obj_path)
                    .status();
                if matches!(ar_status, Ok(s) if s.success()) {
                    let bytes = fs::read(&archive_path).expect("read Ada archive");
                    let prebuilt_dir = manifest_dir.join("lib");
                    let _ = fs::create_dir_all(&prebuilt_dir);
                    let _ = fs::write(prebuilt_dir.join("libcaelus_spark_gate.a"), &bytes);
                    emit_dual_static_archives(&out_dir, &bytes);
                    println!("cargo:rustc-cfg=spark_ada_native");
                    println!("cargo:rustc-env=CAELUS_SPARK_BUILD_MODE=spark_ada_native");
                    return;
                }
            }
        }

        // 2. Link verified GNAT-compiled lib/libcaelus_spark_gate.a if already materialized for this OS
        let prebuilt_ada = manifest_dir.join("lib").join("libcaelus_spark_gate.a");
        if cfg!(windows) && target_os == "windows" && prebuilt_ada.exists() {
            if let Ok(bytes) = fs::read(&prebuilt_ada) {
                emit_dual_static_archives(&out_dir, &bytes);
                println!("cargo:rustc-cfg=spark_ada_native");
                println!("cargo:rustc-env=CAELUS_SPARK_BUILD_MODE=spark_ada_native");
                return;
            }
        }
    }

    // 3. Fallback: compile C99 mirror via host gcc so workspace builds remain non-blocking before GNAT bootstrap
    let c_src = manifest_dir
        .join("c_fallback")
        .join("caelus_safety_gate_c.c");
    let obj_path = out_dir.join("caelus_safety_gate_c.o");
    let archive_path = out_dir.join("libcaelus_spark_gate.a");
    let gcc_ok = Command::new("gcc")
        .arg("-c")
        .arg("-O3")
        .arg(&c_src)
        .arg("-o")
        .arg(&obj_path)
        .status();
    if matches!(gcc_ok, Ok(s) if s.success()) {
        let _ = fs::remove_file(&archive_path);
        let ar_ok = Command::new("ar")
            .arg("rcs")
            .arg(&archive_path)
            .arg(&obj_path)
            .status();
        if matches!(ar_ok, Ok(s) if s.success()) {
            let bytes = fs::read(&archive_path).expect("read fallback archive");
            emit_dual_static_archives(&out_dir, &bytes);
            println!("cargo:rustc-env=CAELUS_SPARK_BUILD_MODE=c_fallback");
            return;
        }
    }

    panic!("Failed to compile caelus_spark_gate static library via GNAT or host C compiler");
}
