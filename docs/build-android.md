# Android Build Guide

**English** | [简体中文](build-android.zh-CN.md)

OtogeRanker's mobile shell uses [Capacitor 9](https://capacitorjs.com/) to package the web app into an Android APK. All core logic lives in TypeScript (`packages/*`); the Android project is a thin shell.

## Prerequisites

| Dependency | Version | Notes |
|---|---|---|
| Node.js | ≥ 20 | required by the root `package.json` `engines` field |
| pnpm | 9.x | `corepack enable && corepack prepare pnpm@9 --activate` |
| JDK | 17 | required by Gradle 9.x; JDK 21 also works |
| Android SDK | API 35 (compileSdk) | install `platform-tools`, `build-tools;35.0.0`, `platforms;android-35` |

> During development, the JDK / SDK / Gradle distributions lived in the repository-root `_tools/` directory (~2.2 GB). That directory is **gitignored and never uploaded** — it is environment-specific. On a new machine, install the dependencies above yourself.

## Build steps

From the repository root:

```bash
# 1. Install dependencies (first time)
pnpm install

# 2. Verify: typecheck + tests + build all pass
pnpm typecheck
pnpm test
pnpm build

# 3. Sync web assets into the Android project and package
cd apps/web
pnpm cap:sync        # = vite build && cap sync android
cd android
./gradlew assembleDebug
```

Output: `apps/web/android/app/build/outputs/apk/debug/app-debug.apk`.

Install on a device or emulator:

```bash
adb install -r apps/web/android/app/build/outputs/apk/debug/app-debug.apk
```

## Capacitor configuration

`apps/web/capacitor.config.ts`:

- `appId`: `com.otogeranker.or`
- `appName`: `OtogeRanker`
- `webDir`: `dist`

Native plugin: `NativeHttpPlugin.java` (`apps/web/android/app/src/main/java/com/otogeranker/or/`) bypasses WebView CORS restrictions to reach third-party score trackers directly. `AndroidManifest.xml` declares the `INTERNET` permission.

## Troubleshooting

- **`gradlew` reports a wrong SDK path**: create `local.properties` in the Android project root with `sdk.dir=/path/to/your/sdk` (the file is already gitignored by the Android template).
- **`cap sync` cannot find the Android platform after switching machines**: run `pnpm install` first so `@capacitor/android` is present, then `pnpm cap:sync`.
- **Web assets not updating**: `cap sync` overwrites `app/src/main/assets/public`; never edit that directory by hand (it is gitignored).
