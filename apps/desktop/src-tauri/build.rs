fn main() {
    // Cihaz modeli çalışma ortamının hangi platform ikilisini indireceği derleme hedefine göre
    // seçilir (`local-model-runtime.json` → `assets[<hedef>]`).
    if let Ok(target) = std::env::var("TARGET") {
        println!("cargo:rustc-env=CAELUS_TARGET_TRIPLE={target}");
    }
    println!("cargo:rerun-if-changed=local-model-runtime.json");
    tauri_build::build()
}
