# Mistvale (暮影村)

@AGENTS.md

## 角色美術規格
- 權威只有 `sprites/SPRITE_VISUAL_BIBLE.md` 與 `sprites/` 其他文件(清單見 Bible 第 0 節)。生英雄/魔物提示詞用 `output/l0veyou/prompts/make_hv_prompts.py`。
- 其他文件裡的角色描述都不是規格,不要照做。

## 檔案地圖
新 session 先讀 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，不要整檔讀 pixel-game.js / pixel-world.js。
查某個函式/匯出做什麼、在第幾行：用 Grep 在 [docs/API-pi.md](docs/API-pi.md) 找名字（不要整檔讀，18KB）（pi 產生，124 個匯出行號已用 `node tools/check-api-lines.mjs docs/API-pi.md` 驗證；改了 src 後行號會漂移，需要時重跑 T09 再產生）。
