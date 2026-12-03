// 產生 Android 上架/簽章用的 keystore 與密碼檔（只寫到 ~/.tauri，不進 repo、不印出密碼）。
// 用法：node tools/android-keystore.mjs [--force]
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FORCE = process.argv.includes('--force');
const dir = path.join(os.homedir(), '.tauri');
const jks = path.join(dir, 'mistvale-android.jks');
const pwFile = path.join(dir, 'android-keystore.pw');
const alias = 'upload';

fs.mkdirSync(dir, { recursive: true });
if (fs.existsSync(jks) && !FORCE) {
  console.log('keystore 已存在：' + jks);
  console.log('要重做請加 --force（重做後舊 APK 不能再更新，務必先備份）');
  process.exit(0);
}

const pw = crypto.randomBytes(18).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 20);
const keytool = process.platform === 'win32' ? 'keytool.exe' : 'keytool';

execFileSync(keytool, [
  '-genkeypair', '-v',
  '-keystore', jks,
  '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
  '-alias', alias,
  '-dname', 'CN=Mistvale, O=Mistvale, C=TW',
  '-storepass', pw, '-keypass', pw,
], { stdio: ['ignore', 'ignore', 'inherit'] });

fs.writeFileSync(pwFile, pw, { mode: 0o600 });

// gen/android 給 gradle 讀的檔（已 gitignore）
const propsPath = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')),
  '../app/src-tauri/gen/android/keystore.properties');
fs.writeFileSync(propsPath, [
  'password=' + pw,
  'keyAlias=' + alias,
  'storeFile=' + jks.replace(/\\/g, '\\\\'),
].join('\n') + '\n', 'utf8');

console.log('keystore:  ' + jks);
console.log('密碼檔：  ' + pwFile + '（不要進 git、不要外流）');
console.log('gradle:   ' + propsPath);
