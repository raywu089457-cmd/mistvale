// Mistvale 桌面殼（Tauri 2）。
// 前端是 build.mjs 產出的 dist-app/（暮影村.html → index.html + media/ + app-hook.js）。
//
// 兩條更新通道（docs/APP-PACKAGING.md）:
//   1) 內容熱更新 tauri-plugin-hot-update —— iOS / Android / 桌機都有。必須在 Builder 之前
//      install()（換掉 Assets provider），否則抓不到 OTA 目錄。
//   2) 外殼更新 tauri-plugin-updater —— 只有桌機。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let mut context = tauri::generate_context!();
    let hot_update = tauri_plugin_hot_update::install(&mut context);

    let builder = tauri::Builder::default().plugin(tauri_plugin_hot_update::init(hot_update));

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build());

    builder
        .run(context)
        .expect("error while running tauri application");
}
