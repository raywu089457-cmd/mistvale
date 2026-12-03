// Windows / macOS / Linux 的入口。Android/iOS 走 src/lib.rs 的 mobile_entry_point。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    mistvale_lib::run()
}
