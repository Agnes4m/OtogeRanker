# Android 构建指南

OtogeRanker 的移动壳基于 [Capacitor 9](https://capacitorjs.com/) 把 Web 应用打包成 Android APK。核心逻辑全部在 TypeScript（`packages/*`），Android 工程只是薄壳。

## 前置条件

| 依赖 | 版本 | 说明 |
|---|---|---|
| Node.js | ≥ 20 | 根目录 `package.json` 的 `engines` 要求 |
| pnpm | 9.x | `corepack enable && corepack prepare pnpm@9 --activate` |
| JDK | 17 | Gradle 9.x 需要；JDK 21 亦可 |
| Android SDK | API 35（compileSdk） | 需安装 `platform-tools`、`build-tools;35.0.0`、`platforms;android-35` |

> 本机开发中，JDK / SDK / Gradle 都放在仓库根的 `_tools/` 目录（约 2.2 GB）。该目录**已加入 `.gitignore`，不会上传**——它是环境相关的本地工具链，换台机器需自行安装上述依赖。

## 构建步骤

在仓库根目录执行：

```bash
# 1. 安装依赖（首次）
pnpm install

# 2. 校验：类型检查 + 测试 + 构建全部通过
pnpm typecheck
pnpm test
pnpm build

# 3. 同步 Web 产物到 Android 工程并打包
cd apps/web
pnpm cap:sync        # = vite build && cap sync android
cd android
./gradlew assembleDebug
```

产物位置：`apps/web/android/app/build/outputs/apk/debug/app-debug.apk`。

安装到设备/模拟器：

```bash
adb install -r apps/web/android/app/build/outputs/apk/debug/app-debug.apk
```

## 本机 _tools 工具链（未入库）

若沿用本机环境，根目录 `_tools/` 内含：

- `jdk/`、`jdk21dir/`：JDK 17 / 21
- `sdk/`：Android SDK（cmdline-tools、platforms、build-tools）
- `gradle-9.8.2-all.zip`：Gradle 发行包
- `shim/`：本地包装脚本
- 若干调试截图与探针脚本（`*.png`、`fetch_probe*`、`serve_probe.js` 等）

这些均为临时/环境产物，不入库。新环境按「前置条件」自行安装即可。

## Capacitor 配置

`apps/web/capacitor.config.ts`：

- `appId`: `com.otogeranker.or`
- `appName`: `OtogeRanker`
- `webDir`: `dist`

原生插件：`NativeHttpPlugin.java`（`apps/web/android/app/src/main/java/com/otogeranker/or/`），用于绕过 WebView 的 CORS 限制直连第三方查分源。`AndroidManifest.xml` 已声明 `INTERNET` 权限。

## 常见问题

- **`gradlew` 报 SDK 路径错误**：在项目根创建 `local.properties` 写入 `sdk.dir=/你的/SDK/路径`（该文件已被 Android 的 `.gitignore` 忽略）。
- **切换机器后 `cap sync` 找不到 Android 平台**：先 `pnpm install` 确保 `@capacitor/android` 已安装，再执行 `pnpm cap:sync`。
- **Web 资源未更新**：`cap sync` 会覆盖 `app/src/main/assets/public`，勿手动改动该目录（已 gitignore）。
