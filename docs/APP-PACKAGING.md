# 暮影村：獨立安裝檔與更新機制（Windows / Android / iOS）

> 2026-12 撰寫。目標：把現有的網頁版（`暮影村.html` + `media/`）包成可在電腦與手機「獨立運作、不透過瀏覽器」的 App，而且**之後改版能讓已安裝的 App 自動收到更新**。
>
> 狀態：**研究與設計文件，尚未實作**。所有指令與設定都是照官方文件（Tauri v2、`tauri-plugin-hot-update`、Android 簽章）整理，實作時要逐項驗證；本文最後一節列出「還沒實測」的部分。

---

## 0.5 實作現況（2026-12-02）

已實作並在本機驗過：

| 項目 | 狀態 |
| --- | --- |
| Tauri 專案骨架 `app/` | ✅ Windows 安裝檔 8.59 MB，首次編譯 2m45s，實跑畫面正常 |
| 內容管線 `tools/app-dist.mjs` | ✅ 產出 `dist-app/`（index.html 3.77 MB + media 5.43 MB + app-hook.js） |
| 簽章金鑰 | ✅ `~/.tauri/mistvale.key`（無密碼），公鑰已寫進 `tauri.conf.json` |
| `tauri-plugin-hot-update` 0.1.1 | ✅ 編譯並註冊成功（Assets swap 生效、遊戲素材正常載入） |
| `tauri-plugin-updater` 2.14.1 | ✅ 編譯 + 產生 `.sig` |
| App hook `app/hook/main.js` | ✅ 打包成 4.8 KB，注入 index.html，遊戲照常跑 |
| `tools/build-app.mjs` | ✅ 一鍵建殼（自動帶簽章金鑰） |
| `tools/release-desktop.mjs` | ✅ 產生 `release/desktop/{安裝檔,.sig,latest.json}` |
| `tools/release-content.mjs` | ✅ 產生 `release/content/bundle-*.tar.gz` + 簽章 manifest |
| **上傳到 GitHub Releases** | ✅ 已建 `desktop`、`content` 兩個 release（公開 repo，匿名可下載） |
| **真機 OTA 端到端測試** | ✅ 已驗：下載 → 下一次冷啟動套用 → 畫面確實是新內容、存檔保留 |
| **Android APK** | ✅ 本機可攜式 SDK 建出 release APK 13.79 MB（arm64-v8a，已簽章）—— 尚未上真機跑 |
| Android 簽章 | ✅ keystore 在 `~/.tauri/mistvale-android.jks`（密碼在 `~/.tauri/android-keystore.pw`，**兩者都要備份**） |
| GitHub Actions Android workflow | ✅ `.github/workflows/android.yml`（未實際跑過；`workflow_dispatch` 需要檔案在 main 上才按得到） |
| iOS 建置 | ⬜ 未開始（需要 Mac） |

### Android 本機建置（不需要系統管理員）

用可攜式 JDK + SDK，全部在 `C:\Users\ray\` 底下，不動系統：

| 元件 | 路徑 | 版本 |
| --- | --- | --- |
| JDK | `~/jdk17/jdk-17.0.21.1+2` | Temurin 17.0.21.1 |
| Android SDK | `~/android-sdk` | platform 35 / build-tools 35.0.0 / platform-tools |
| NDK | `~/android-sdk/ndk/27.0.12077973` | r27 |

建置指令（環境變數一定要帶，Tauri 靠 `NDK_HOME` 找交叉編譯器）：

```bash
export JAVA_HOME="C:\\Users\\ray\\jdk17\\jdk-17.0.21.1+2"
export PATH="$PATH:/c/Users/ray/jdk17/jdk-17.0.21.1+2/bin:$HOME/.cargo/bin"
export ANDROID_HOME="C:\\Users\\ray\\android-sdk"
export NDK_HOME="C:\\Users\\ray\\android-sdk\\ndk\\27.0.12077973"

cd app
./node_modules/.bin/tauri android init --ci          # 第一次：產生 gen/android（不進版控）
node ../tools/patch-android-signing.mjs             # 補 release signingConfig（init 會覆蓋）
./node_modules/.bin/tauri android build --apk -t aarch64   # release，13.79 MB
# 或 --apk --debug -t aarch64                               # debug，168 MB（含符號，不要發這個）
```

簽章金鑰（只做一次，弄丟就不能更新已安裝的 App）：

```bash
export PATH="$PATH:/c/Users/ray/jdk17/jdk-17.0.21.1+2/bin"
node tools/android-keystore.mjs        # 產生 ~/.tauri/mistvale-android.jks + gen/android/keystore.properties
```

實作時踩到的 Android 專屬坑：

1. **crate 必須有 lib target**：`Cargo.toml` 要 `[lib] crate-type = ["staticlib", "cdylib", "rlib"]`，`src/lib.rs` 放 `#[cfg_attr(mobile, tauri::mobile_entry_point)] pub fn run()`，`src/main.rs` 呼叫 `mistvale_lib::run()`。只有 `main.rs` 會得到 `error: no library targets found`。
2. **capability 要分平台**：`updater:default` / `process:default` 在 Android 沒有對應 plugin，會讓 `cargo build` 直接失敗 → 拆成 `capabilities/default.json`（全平台：core + hot-update）與 `capabilities/desktop.json`（`"platforms": ["linux","macOS","windows"]`）。
3. **debug APK 168 MB**（未 strip、含 jni debug symbols），release 13.79 MB；發給人請用 release。
4. `gen/android/app/build.gradle.kts` 每次 `android init` 都會重寫 → signingConfig 用 `tools/patch-android-signing.mjs` 補（腳本會處理 CRLF）。

### 端到端測試紀錄（2026-12-02）

測試方式：把 `dist-app` 複製一份、在 `</body>` 前加一個紅色 `OTA 1.0.3 APPLIED` 標籤，簽成內容 1.0.3 上傳，然後用同一個 exe 啟動。

```
啟動#1 → state.json: committed:1 (1.0.2), staged:2 (1.0.3)      ← 背景下載、待套用
啟動#2 → state.json: committed:2 (1.0.3), maxVersionSeen:1.0.3   ← 套用
截圖   → 標題畫面上真的出現紅標「OTA 1.0.3 APPLIED」
         → 「繼續遊戲 8 小時 20 分 / 金幣 2,522 / 獵人 6 位」存檔完整
```

之後又簽了 1.0.4（去掉測試標籤的乾淨版）上傳，同樣一次冷啟動就換成 1.0.4，舊的 1.0.3 被自動清掉（`versions` 只留 currently committed 那包）。

狀態檔位置（Windows）：`%APPDATA%\com.mistvale.game\hot-update\state.json`，裡面有 `committed / lastGood / staged / booting / bootingStrikes / failed / maxVersionSeen / versions`。有問題先看這個檔。

### 運維要注意

- **指標檔有 CDN 快取**：`--clobber` 上傳後，`manifest.json` / `latest.json` 可能還要 1–3 分鐘才換新（實測 1.0.3 卡了約 2 分鐘，1.0.4 幾乎立即）。發布後別立刻以為失敗。
- 舊的 `bundle-*.tar.gz` 會累積在 `content` release 裡（每個約 6.6 MB），要清理用 `gh release delete-asset content <檔名>`。
- `desktop` release 裡也累積舊版安裝檔（每個 8.6 MB）。

### GitHub Releases 通道設計（重要）

不要用 `releases/latest/download/...`：內容與外殼是兩條獨立通道，誰先發誰就變成 latest，另一條的 URL 會 404。
所以用**兩個固定 tag**：

| tag | 內容 | App 裡的 URL |
| --- | --- | --- |
| `desktop` | `latest.json`、`Mistvale_<ver>_x64-setup.exe`、`.sig` | `…/releases/download/desktop/latest.json` |
| `content` | `manifest.json`、`manifest.json.minisig`、`bundle-<ver>.tar.gz` | `…/releases/download/content/manifest.json` |

每次發布用 `gh release upload --clobber` 覆蓋指標檔，舊 bundle 留著（之後可清）。

---

## 0. 結論摘要

| 項目 | 結論 |
| --- | --- |
| 外殼 | **Tauri 2**（Windows exe / Android APK / iOS ipa 同一份專案）；Windows 安裝檔約 20 MB（殼 3 MB + 遊戲 13.6 MB） |
| 遊戲內容 | 原封不動塞進 Tauri 的 `frontendDist`，`src/` 不需要改 |
| 內容更新 | **`tauri-plugin-hot-update`**：簽章過的 tar.gz 放任何靜態空間，App 背景下載、**下次冷啟動生效**，iOS / Android / 桌機都支援，**存檔不會掉**（origin 不變） |
| 外殼更新 | Windows：`tauri-plugin-updater`（官方，靜默安裝）／Android：Play 商店或自建 APK 自更新／iOS：只能 App Store / TestFlight |
| iOS 的現實 | 沒有 Mac + Xcode + Apple 開發者帳號（US$99/年）就做不出 ipa；短期 iOS 建議走 PWA |
| 最大風險 | `tauri-plugin-hot-update` 是 **pre-1.0 社群外掛**；官方替代方案是 CrabNebula 的付費 OTA |

---

## 1. 架構：殼 + 內容

```
mistvale/                  ← 現有 repo（不動 src/）
├── build.mjs              ← 加一個輸出模式：dist-app/
├── app/                   ← 新增：Tauri 專案
│   ├── src-tauri/
│   │   ├── tauri.conf.json
│   │   ├── Cargo.toml
│   │   └── src/main.rs
│   └── package.json       ← @tauri-apps/cli、plugin 的 JS API
└── dist-app/              ← 建置產物（不進 git）
    ├── index.html         ← 由 outputs/暮影村.html 複製改名
    └── media/             ← 9.8 MB 素材
```

- **殼（native，很少變）**：Tauri 的 Rust 二進位 + 視窗 + 更新邏輯。
- **內容（幾乎每次都在變）**：`index.html` + `media/`，走熱更新。
- 兩者版本號分開：`app.version`（殼）／`manifest.version`（內容）。見 §8。

**為什麼不用 file:// 直接開 HTML**：遊戲用 XHR 讀 `media/heroloom/character.json`、`media/monsterdoll.json` 等，`file://` 會被 CORS 擋死。Tauri 會用 `tauri://localhost`（iOS/macOS/桌機）或 `http://tauri.localhost`（Android）當 origin，相對路徑的 XHR、localStorage、WebGL 全部正常。

---

## 2. 前置需求（三平台分開看）

| 平台 | 需要裝什麼 | 本機現況 |
| --- | --- | --- |
| Windows（桌機） | Rust（rustup + MSVC Build Tools）、WebView2 Runtime（Win11 內建、Win10 多數已隨 Edge 安裝）、Node 18+ | **Node 有，Rust 沒有** |
| Android | JDK 17、Android SDK + NDK（Tauri 會給指令）、或全交給 GitHub Actions | **沒有** |
| iOS | macOS + Xcode 15+ + Apple Developer（US$99/年） | **沒有（Windows 機器）** |

裝 Rust（Windows）：

```powershell
# 1) 安裝 rustup（會順便問要不要裝 MSVC build tools）
winget install Rustlang.Rustup
# 2) 確認
rustc --version
```

Android 最小需求（Tauri 官方 `start/prerequisites`）：

```bash
# JDK 17（Temurin）
winget install EclipseAdoptium.Temurin.17.JDK
# Android Studio 裝完後，設環境變數
# ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk
# NDK_HOME=%ANDROID_HOME%\ndk\<version>
```

> 不想在本機裝 Android SDK：直接把 `tauri android build` 丟到 GitHub Actions 跑（runner 內建 SDK）。這樣本機只需 Rust。

---

## 3. 專案骨架與 `tauri.conf.json`

```bash
npm create tauri-app@latest app -- --template vanilla --manager npm
# 之後把 app/ 接到本 repo 的建置流程
cd app && npm i @tauri-apps/cli
```

`app/src-tauri/tauri.conf.json`（重點欄位）：

```json
{
  "$schema": "https://schema.tauri.app/config/2",
  "productName": "Mistvale",
  "version": "1.0.0",
  "identifier": "com.mistvale.game",
  "build": {
    "frontendDist": "../../dist-app"
  },
  "app": {
    "windows": [
      {
        "title": "暮影村",
        "width": 1280,
        "height": 800,
        "minWidth": 960,
        "minHeight": 640,
        "resizable": true,
        "url": "index.html"
      }
    ],
    "security": {
      "csp": null
    }
  },
  "bundle": {
    "active": true,
    "createUpdaterArtifacts": true,
    "icon": ["icons/32x32.png", "icons/128x128.png", "icons/icon.ico", "icons/icon.icns"],
    "windows": {
      "webviewInstallMode": { "type": "downloadBootstrapper" }
    }
  },
  "plugins": {
    "updater": {
      "pubkey": "<minisign 公鑰，見 §5.1>",
      "endpoints": ["https://updates.example.com/desktop/latest.json"],
      "windows": { "installMode": "passive" }
    },
    "hot-update": {
      "manifestUrl": "https://updates.example.com/content/manifest.json",
      "pubkeys": ["<minisign 公鑰，見 §6.1>"],
      "enabled": true
    }
  }
}
```

注意事項：

1. **`csp: null`**：目前 `暮影村.html` 有內嵌 `<script>` 與 `data:` URI 圖，設嚴格 CSP 會擋掉。要收緊的話得先讓 build 產出 nonce/hash（列為後續工作）。
2. **`frontendDist` 一定要有 `index.html`**：build 產物是 `暮影村.html`，所以要複製改名（§4）。
3. **`identifier` 決定 app 資料夾與 Android package name**，一旦發布就不要再改（改了等於另一個 App，存檔、更新都斷）。
4. **手機不需要 `bundle.windows`**；`bundle.targets` 若留空，Tauri 依平台自動決定。
5. `withGlobalTauri` 不需要開，前端用 `import` 就好。

Capability（`app/src-tauri/capabilities/default.json`）：

```json
{
  "identifier": "default",
  "windows": ["main"],
  "permissions": ["core:default", "updater:default", "hot-update:default"]
}
```

---

## 4. 內容管線（`dist-app/`）

在 `build.mjs` 加一個開關（不要影響現有的 `outputs/暮影村.html`）：

```bash
# 使用者要的打包產物（給 Tauri 用）
node build.mjs --app --out dist-app
```

要做的三件事：

1. `暮影村.html` → `dist-app/index.html`（內容不改）。
2. `media/` 整個複製到 `dist-app/media/`。
   - **建議不要打包 `media/monsterdoll/`（4.0 MB）**：只有 `?mdoll=1` 實驗旗標會用到。
   - 同理可考慮 `media/paperdoll*`（已不再產生）。
3. 在 `index.html` 結尾注入一小段 **app hook**（只在 Tauri 內執行，網頁版不受影響）：

```html
<script>
  // 只有 Tauri 殼裡才有 __TAURI_INTERNALS__
  if (window.__TAURI_INTERNALS__) {
    (async () => {
      const { notifyAppReady, check, download, apply } = await import('tauri-plugin-hot-update-api');
      await notifyAppReady();                 // 必須：提交「目前跑的這包可用」，否則下次啟動會被判失敗並回滾
      const r = await check();                // 有新版就背景下載
      if (r.status === 'available') {
        const d = await download();           // staged → 下次冷啟動生效
        if (d.status === 'staged') { /* 可以提示「下次開啟即為新版」 */ }
      }
    })();
  }
</script>
```

> 匯入路徑在打包時要能解析：`tauri-plugin-hot-update-api` 由 `app/package.json` 提供，所以這段 hook 要放在 **Tauri 專案的 index.html 產生流程**裡（build.mjs 注入 + app 有這支 dependency），或用 `window.__TAURI__` 全域呼叫（需要在 capability 開 `hot-update:default`）。實作時二選一，別兩邊都寫。

---

## 5. 簽章（四件事，都是「弄丟就完蛋」等級）

### 5.1 更新簽章金鑰（minisign）— 熱更新與桌機更新共用一把即可

```bash
npm run tauri signer generate -- -w ~/.tauri/mistvale.key
# 產生 ~/.tauri/mistvale.key（私鑰）與 ~/.tauri/mistvale.key.pub（公鑰）
```

- 公鑰內容（`RW…` 那行）填進 `plugins.updater.pubkey` 與 `plugins.hot-update.pubkeys`。
- 私鑰**絕對不要進 git**；建置時用環境變數：

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = "C:\Users\ray\.tauri\mistvale.key"
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ""
```

- **遺失私鑰 = 已安裝的 App 永遠收不到更新**（只能請所有人重裝）。備份到密碼管理器 / 離線 USB。

### 5.2 Windows 程式碼簽章（Authenticode）— 選配但強烈建議

沒有簽章的 exe，使用者第一次執行會看到 SmartScreen「Windows 已保護您的電腦 → 仍要執行」。
要消除必須買 OV/EV 憑證（US$200–400/年），EV 憑證可直接建立 SmartScreen 信譽。

簽章指令（有憑證時）：

```powershell
signtool sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 /f cert.pfx /p <密碼> Mistvale_1.0.0_x64-setup.exe
```

第一版可以**先不簽**，在說明頁寫清楚要按「仍要執行」。

### 5.3 Android keystore

```bash
keytool -genkey -v -keystore upload-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
```

`app/src-tauri/gen/android/keystore.properties`（**不進 git**，CI 用 secret 生成）：

```
password=<密碼>
keyAlias=upload
storeFile=C:\\Users\\ray\\upload-keystore.jks
```

`gen/android/app/build.gradle.kts` 加 `signingConfigs { create("release") { … } }`，細節照官方 `distribute/sign/android`。
（這兩個檔在 `gen/` 底下，`tauri android init` 產生後要 commit，注意別把 keystore.properties 一起 commit。）

### 5.4 iOS

Xcode 自動管理 signing：需要 Apple Developer 帳號 + Team ID + Provisioning Profile。
Tauri 建置時用 `APPLE_DEVELOPMENT_TEAM`、`APPLE_CERTIFICATE`、`APPLE_CERTIFICATE_PASSWORD`、`APPLE_SIGNING_IDENTITY` 等環境變數（以 `tauri ios build --help` 為準）。

---

## 6. 內容熱更新（主要更新通道）

### 6.1 一次性設定

1. 產生 minisign 金鑰（§5.1），公鑰填 `plugins.hot-update.pubkeys`。
2. `src-tauri/src/main.rs`：**先換 assets、再註冊 plugin**（順序錯了會抓不到 OTA 目錄）：

```rust
fn main() {
    let mut context = tauri::generate_context!();
    let hot_update = tauri_plugin_hot_update::install(&mut context);   // 1) 換掉 Assets provider
    tauri::Builder::default()
        .plugin(tauri_plugin_hot_update::init(hot_update))            // 2) 註冊（要在其他 plugin 之前）
        .setup(|_app| {
            #[cfg(desktop)]
            _app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
            Ok(())
        })
        .run(context)
        .expect("error while running tauri application");
}
```

3. capability 開 `hot-update:default`（六個指令：`check`/`download`/`notify_app_ready`/`current_bundle`/`reset`/`apply`）。
4. `Cargo.toml`：

```toml
[dependencies]
tauri-plugin-hot-update = "0.1"
tauri-plugin-updater = { version = "2", optional = true }
```

### 6.2 發布一包內容

```bash
# 一次性
cargo install tauri-plugin-hot-update --features cli

# 每次改版
node build.mjs --app --out dist-app
hot-update-sign \
  --dist dist-app \
  --version 1.4.2 \
  --min-shell 1.0.0 \
  --key ~/.tauri/mistvale.key \
  --base-url https://updates.example.com/content \
  --out release/content
```

產出：`bundle-1.4.2.tar.gz`、`manifest.json`、`manifest.json.minisig`，三個一起上傳到靜態空間即可。
（金鑰有密碼時用 `HOT_UPDATE_KEY_PASSWORD` 環境變數。）

manifest 長這樣：

```json
{
  "version": "1.4.2",
  "createdAt": "2026-12-02T00:00:00Z",
  "minShellVersion": "1.0.0",
  "archive": {
    "url": "https://updates.example.com/content/bundle-1.4.2.tar.gz",
    "sha256": "…64 hex…",
    "size": 4194304
  }
}
```

規則：
- `version` 必須**嚴格遞增**（防降級重放）。
- `minShellVersion`：內容需要的最小殼版本，老殼會自動停在原地等商店更新。
- 壞包防護：簽章驗不過不套用；套用後前端沒呼叫 `notifyAppReady()`（白屏/崩潰）→ 該包雜湊被拉黑、回退上一包，最終兜底到「內建在 exe/APK 裡的版本」。
- `?doll=` / `?mdoll=` 這類旗標照舊可用，不受影響。

### 6.3 前端呼叫時機（給我們的實作規範）

| 時機 | 呼叫 | 備註 |
| --- | --- | --- |
| 每次啟動、標題畫面出現後 | `notifyAppReady()` | **一定要**，不然新包會被判失敗回滾 |
| 標題畫面、每 6 小時、`visibilitychange` 回前景 | `check()` → `download()` | 下載在背景，不要擋遊戲 |
| 使用者按「重新啟動套用」 | `apply()`（0.2.0+） | 沒有這個 API 就等下次冷啟動 |

### 6.4 暗推（dark ship）

`plugins.hot-update.enabled = false` → 外掛註冊但完全不動作，純跑內建內容。第一次上商店可以用這個模式，確認沒問題後再開。

---

## 7. 外殼更新（三平台三種做法）

### 7.1 Windows：`tauri-plugin-updater`

```bash
npm run tauri build
# 產出：src-tauri/target/release/bundle/nsis/Mistvale_1.0.0_x64-setup.exe(.sig)
#       src-tauri/target/release/bundle/msi/Mistvale_1.0.0_x64_en-US.msi(.sig)
```

靜態 `latest.json`（放 GitHub Releases 或自家主機）：

```json
{
  "version": "1.0.1",
  "notes": "修正雨天天氣時的效能",
  "pub_date": "2026-12-02T12:00:00Z",
  "platforms": {
    "windows-x86_64": {
      "signature": "<Mistvale_1.0.1_x64-setup.exe.sig 的內容>",
      "url": "https://updates.example.com/desktop/Mistvale_1.0.1_x64-setup.exe"
    }
  }
}
```

`endpoints` 指向這支 json；`installMode: passive` = 進度條跑完自動裝、自動重啟，使用者不用做任何事。
TLS 強制（`https://`），自簽憑證或 http 要另外開 `dangerousInsecureTransportProtocol`（不建議）。

### 7.2 Android

| 發佈方式 | 更新方式 |
| --- | --- |
| Google Play（AAB） | 商店自動更新；也可以用 Play In-App Updates API 提示 |
| 側載（直接發 APK） | **沒有自動更新**，要自己做：manifest 帶 `versionCode` + `sha256` + `apk_url` → App 下載 → 驗 hash → `PackageInstaller` 安裝 |

側載自更新的前置：
- `AndroidManifest.xml` 加 `<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />`
- 使用者要授權一次「允許安裝未知的應用程式」
- **不要**用舊的 `ACTION_VIEW` + FileProvider，改用 `PackageInstaller` session API

用 Tauri 做的話，這段 Kotlin 要寫成一個小 plugin（或找現成社群 plugin），是本文件裡**工作量最大、最不確定**的一塊。第一版建議：側載 + App 內「發現新版 → 下載 APK → 跳轉安裝」，先不做全自動。

### 7.3 iOS

- Apple 不允許 App 自我更新原生碼，殼只能透過 **App Store / TestFlight** 更新。
- TestFlight 內部測試版最多 100 人、90 天；外部測試要過一次輕審核，但通常幾小時～1 天。
- 內容層仍可熱更新（Apple DPAA §3.3.1(B) 允許更新 WebView 裡的解釋型程式碼，前提是不改變 App 的主要用途）。

---

## 8. 版本號規則（三條線，別搞混）

| 名字 | 位置 | 什麼時候動 |
| --- | --- | --- |
| **殼版本** `app.version` | `tauri.conf.json` | 動到 Rust/原生、Tauri/plugin 升級、權限變更 |
| **內容版本** `manifest.version` | `hot-update-sign --version` | 幾乎每次遊戲改版 |
| **`minShellVersion`** | `hot-update-sign --min-shell` | 內容用到新殼才有的能力時 |

建議號碼：殼 `1.0.x`（很少動），內容 `1.<大版>.<小版>`，例如殼 1.0.3、內容 1.5.2。
Windows 更新器的 `version` 只跟殼有關，**不要**拿內容版號去填。

---

## 9. 更新託管選項

| 選項 | 費用 | 適不適合 |
| --- | --- | --- |
| **GitHub Releases** | 免費（公開 repo）／需要 token（私有） | 最省事，Tauri 官方 `tauri-action` 會自動產生 `latest.json` |
| **Cloudflare R2 / Backblaze B2** | 幾乎免費（流量便宜） | 內容包約 10 MB × 人數，最推薦自架 |
| **自家 nginx / VPS** | 固定月費 | 可以，但要處理 TLS 憑證 |
| **目前的 tailscale `100.79.149.0:5024`** | 免費 | **不行**，那是私有網段，別人的手機連不到 |

需要的東西只有靜態檔：
- `https://…/desktop/latest.json`（殼）
- `https://…/content/manifest.json` + `manifest.json.minisig` + `bundle-*.tar.gz`（內容）

---

## 10. 存檔與相容

- 熱更新**不改 origin**（`tauri://localhost` / `http://tauri.localhost`），所以 `localStorage` 存檔在更新後**不會掉**。這是選這個外掛最主要的原因之一。
- 但「網頁版 → App」是不同 origin，存檔不會自動帶過去。玩家可在設定頁用現成的 **匯出存檔 / 匯入存檔 JSON** 自己搬（`src/pixel-ui.js` 已有 `exportSaveFile()` / `openImportPicker()`）。
- **絕對不要**在發布後改 `identifier`，那等於換 App：存檔、更新通道、授權全部歸零。
- Android/iOS 的 `localStorage` 可能被系統在儲存空間不足時清掉；存檔只有一份在 localStorage 的風險建議之後另案處理（例：定期把存檔寫進 App data 目錄）。

---

## 11. 發布 Checklist（內容改版，最常見的情境）

```text
[ ] 1. npm test && npm run verify:quick
[ ] 2. npm run app:dist                 # = node tools/app-dist.mjs（dist-app/ + hook）
[ ] 3. npm run content:release -- --version <x.y.z>            # 產生 release/content/
[ ] 4. npm run content:release -- --version <x.y.z> --upload   # 上傳（需要 gh auth login）
[ ] 5. 舊版 App 冷啟動兩次驗證：第一次下載、第二次套用；標題畫面版本號有變
[ ] 6. 驗證壞包回滾：故意上傳一個會白屏的包 → 應自動退回上一版（做完立即還原）
[ ] 7. 驗證存檔沒掉（村莊進度、獵人、金幣）
```

外殼改版（罕見）：

```text
[ ] 1. 改 app.version（例：1.0.3 → 1.0.4）
[ ] 2. npm run app:build                 # 建殼（自動帶簽章金鑰）+ .sig
[ ] 3. npm run app:release -- --upload   # latest.json + 安裝檔上傳
[ ] 4. （Android/iOS 則上商店）
[ ] 5. 確認舊內容包在新殼上仍可跑（minShellVersion 沒擋到）
```

---

## 12. 測試清單（App 特有，網頁版不會測到）

- [ ] 完全離線啟動（拔網路）：內建內容可玩
- [ ] 熱更新流程：下載 → 冷啟動 → 版本號變 → `notifyAppReady` 後不再回滾
- [ ] 壞包回滾：白屏包自動退回（見 §11.6）
- [ ] `reset()` 能回到內建版
- [ ] 存檔跨更新保留；匯出/匯入可用
- [ ] Windows：視窗縮放/全螢幕、滑鼠滾輪縮放、鍵盤快速鍵、WebView2 缺 runtime 的提示
- [ ] Android：返回鍵（不要直接退出遊戲）、safe-area、鎖螢幕暫停、觸控捲動不誤觸、低階機 fps 與 `quality` 設定
- [ ] iOS：Safari PWA 版（若走 PWA）加到主畫面的離線啟動
- [ ] 素材路徑：確認 `media/heroloom/*`、`media/heroloom-monsters3/*` 在殼裡都載得到（XHR/Image 同 origin）

---

## 13. 風險與未決

| 風險 | 說明 | 對策 |
| --- | --- | --- |
| `tauri-plugin-hot-update` pre-1.0 | 社群外掛、單一維護者、作者自稱 pre-1.0 | 先用 `enabled:false` 暗推觀察；必要時換 CrabNebula 官方付費 OTA |
| iOS 審核 | 熱更新雖在政策允許範圍，仍可能被要求說明 | 只在「同一用途的內容更新」範圍內用，不做功能大改 |
| Windows SmartScreen | 無程式碼簽章會警告 | 第一版寫說明；有預算再買 OV/EV |
| Android 側載自更新 | 要自己寫 Kotlin + `PackageInstaller` | 第一版先做半自動（跳轉安裝），或考慮上 Play |
| iOS 無 Mac | 做不出 ipa | 短期走 PWA（Safari 加到主畫面 + 現有 `sw.js`） |
| 素材體積 | `media/` 9.8 MB，其中 monsterdoll 4 MB 幾乎不用 | 打包時排除 `monsterdoll/`，內容包縮到約 6 MB |
| CSP | 目前 `csp:null` 等於不設限 | 後續把內嵌 script 改成外部檔 + nonce |

---

## 14. 還沒實測的部分（實作時要逐一驗）

已驗掉（2026-12-02）：

- ~~`install(&mut context)` 的簽名~~ → 就是 `install(&mut context)` 回傳 handle，再 `init(handle)`；已在 0.1.1 編譯通過。
- ~~`frontendDist` 對中文檔名~~ → 我們改成 `index.html`，沒問題。
- ~~XHR 在 `tauri://localhost` 能不能讀 `media/*.json`~~ → 可以，村莊與素材都正常載入。

實作時踩到、已解掉的坑：

1. `generate_context!` 需要 `serde_json` 依賴，否則 `error[E0433]: could not find serde_json`。
2. `tauri signer generate` 產生的 `.key` 是 **base64 包起來**的 minisign 私鑰；`hot-update-sign` 要原文 → `release-content.mjs` 會自動解碼到暫存檔再刪掉。
3. `hot-update-sign` 對加密格式金鑰會**互動問密碼**，非互動執行會中止 → 必須給 `HOT_UPDATE_KEY_PASSWORD`（沒密碼給空字串）。
4. npm 11 預設擋 install script，`esbuild` 的 postinstall 沒跑 → 改用主 repo 既有的 esbuild 來併 hook。
5. Windows 上 `spawn(..., {shell:true})` 配 `C:\Program Files\node.exe` 會被拆開 → 腳本一律 `node + tauri.js` 直接執行、不經 shell。

還沒驗：

1. `apply()` 是否在這個外掛版本可用（README 寫 0.2.0+；我們用 0.1.1 → 只能等下次冷啟動）。
2. GitHub Releases 的 302 重導向能不能被 hot-update 的 reqwest 正常跟隨（**要上傳後實測**）。
3. `tauri android build` 產生 APK 的旗標（預設 AAB，APK 要 `--apk`）。
4. 遊戲在 Android WebView / WKWebView 的實際 fps。
5. iOS 的 `tauri ios build`（需要 Mac）。

---

## 附錄 A：指令速查

```bash
# 開發（桌機，熱重載）
cd app && npm run tauri dev

# 產出 Windows 安裝檔
cd ../ && node build.mjs --app --out dist-app
cd app && npm run tauri build

# 簽章環境變數
export TAURI_SIGNING_PRIVATE_KEY=~/.tauri/mistvale.key
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD=
```

```bash
# Android（第一次）
cd app && npm run tauri android init
npm run tauri android build -- --apk        # 產生 APK（不上商店）
npm run tauri android build                # 產生 AAB（上商店）

# iOS（只能在 macOS）
cd app && npm run tauri ios init
npm run tauri ios build
```

```bash
# 內容熱更新
cargo install tauri-plugin-hot-update --features cli
hot-update-sign --dist dist-app --version 1.5.0 --min-shell 1.0.0 \
  --key ~/.tauri/mistvale.key \
  --base-url https://updates.example.com/content \
  --out release/content
```

## 附錄 B：檔案清單（實作時要新增／修改的）

| 檔案 | 動作 |
| --- | --- |
| `build.mjs` | 未改動；`--out dist-app` 本來就支援 |
| `tools/app-dist.mjs` | ✅ 新增（dist-app + hook 注入） |
| `tools/build-app.mjs` | ✅ 新增（帶簽章金鑰建殼） |
| `tools/release-desktop.mjs` | ✅ 新增（latest.json + 上傳指令） |
| `tools/release-content.mjs` | ✅ 新增（hot-update-sign + 上傳指令） |
| `tools/android-keystore.mjs` | ✅ 新增（產生 Android keystore + keystore.properties，不印密碼） |
| `tools/patch-android-signing.mjs` | ✅ 新增（init 後補 release signingConfig） |
| `.github/workflows/android.yml` | ✅ 新增（雲端建 APK；需要放在 main 才按得到） |
| `app/**` | ✅ 新增（Tauri 2.13 專案；`target/`、`gen/` 不 commit） |
| `.gitignore` | ✅ 已加 `dist-app/`、`app/src-tauri/{target,gen}/`、`release/`、`*.key`、`*.jks`、`keystore.properties` |
| `package.json` | ✅ 新增 `app:dist` / `app:build` / `app:release` / `content:release` |
