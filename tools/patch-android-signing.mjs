// gen/android 的 signingConfig 補丁（tools/patch-android-signing.mjs 套用）。
// 因為 gen/android/app/build.gradle.kts 是 tauri android init 產生的，重跑 init 會被覆蓋，
// 所以把「讀 keystore.properties + release signingConfig」做成獨立腳本。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gradle = path.join(ROOT, 'app/src-tauri/gen/android/app/build.gradle.kts');
let src = fs.readFileSync(gradle, 'utf8');

if (src.includes('mistvaleSigningConfig')) {
  console.log('已經補過 signingConfig，略過');
  process.exit(0);
}

// 1) 最上面加 FileInputStream import（沒有就補）
if (!src.includes('import java.io.FileInputStream')) {
  src = src.replace(/^import /m, 'import java.io.FileInputStream\nimport ');
}

// 2) android { ... } 內最前面加 signingConfigs
const signingBlock = `
    signingConfigs {
        create("mistvaleSigningConfig") {
            val propsFile = rootProject.file("keystore.properties")
            if (propsFile.exists()) {
                val props = Properties()
                propsFile.inputStream().use { props.load(it) }
                storeFile = file(props.getProperty("storeFile"))
                storePassword = props.getProperty("password")
                keyAlias = props.getProperty("keyAlias")
                keyPassword = props.getProperty("password")
            }
        }
    }
`;
src = src.replace(/(\nandroid \{\n)/, `$1${signingBlock}`);

// 3) release buildType 用這個 signingConfig
src = src.replace(/(getByName\("release"\) \{\n)/, `$1            signingConfig = signingConfigs.getByName("mistvaleSigningConfig")\n`);

fs.writeFileSync(gradle, src, 'utf8');
console.log('已補 signingConfig：' + gradle);
