# OtogeRanker (OR)

**English** | [简体中文](README.zh-CN.md)

> Cross-platform, local-first rhythm-game stats aggregation & one-image cards — one app for all your rhythm game scores.

**Short name: OR** (packages `@or/*`, Android application ID `com.otogeranker.or`)

OtogeRanker lets you bind rhythm game accounts — maimai DX, ADOFAI, Muse Dash, Phira and more — in one app, review all your scores at a glance, and generate beautifully typeset, shareable "one-image" score cards. **Your data belongs to you**: all core logic runs on-device, with no account system, no cloud storage, and no self-hosted server. Data comes straight from official APIs, community score trackers, or local save files, and credentials never leave your device.

> This is an independent implementation — **not** a fork of rRanker, and not affiliated with its author or any game developer. It only borrows the proven `game × provider` layering idea; clean-room rewrite, no code copied.

## Current status

| Capability | Status |
|---|---|
| Account page: pick game → pick source → enter credentials → verify binding → unbind | ✅ |
| Local account persistence (no re-entry after restart, auto-load on launch) | ✅ |
| Home page loads scores from bound accounts, generates one-image cards | ✅ |
| Data sources: maimai DX (Diving-Fish / majdata), ADOFAI (TUF), Muse Dash, Phira | ✅ |
| Public player search on community trackers (Diving-Fish QQ lookup) | ✅ |
| Android APK packaging and device install | ✅ |
| Desktop (Tauri) / HarmonyOS (ArkTS) shells | 🚧 reserved, not implemented |
| osu! / Phigros adapters | 🚧 skeleton reserved, not wired up |

## Features

- **Multi-game aggregation**: manage maimai DX, ADOFAI, Muse Dash, Phira and more in one app.
- **Flexible binding**: each data source has its own binding style (public player id / credentials / token / local save), dynamically rendered by the account page.
- **Local-first**: accounts, credentials and score caches all live on your device; nothing uploaded, no backend dependency.
- **One-image cards**: SVG-first pure-function rendering, rasterized per platform.
- **Cross-platform core**: pure TypeScript core (no DOM/React dependencies), one logic base for Web, Android, and future desktop/HarmonyOS shells.

## Quick start

```bash
# Prerequisites: Node >= 20, pnpm 9
corepack enable && corepack prepare pnpm@9 --activate

pnpm install          # install dependencies
pnpm typecheck        # type check
pnpm test             # unit tests
pnpm build            # build all packages

# Develop the web app
cd apps/web && pnpm dev

# Build the Android APK (see docs/build-android.md)
pnpm cap:sync
cd android && ./gradlew assembleDebug
```

Full Android build instructions (JDK / SDK versions, Capacitor configuration, common issues) live in [docs/build-android.md](docs/build-android.md).

## Repository layout

```
otogeranker/
├── packages/
│   ├── core/               # @or/core: Zod models, game×provider contracts, binding descriptors, AccountStore (platform-agnostic)
│   ├── adapter-maimai/     # @or/adapter-maimai: maimai DX adapter + Diving-Fish provider
│   ├── adapters/           # @or/adapters: ADOFAI / Muse Dash / Phira / majdata adapters + shared utilities (MD5 / cookies / HTTP)
│   ├── renderer/           # @or/renderer: unified model → SVG one-image card (pure functions + snapshot tests)
│   └─ (osu / phigros reserved)
├── apps/
│   ├── web/                # @or/web: two-view UI (home / accounts) + Capacitor Android shell
│   ├── desktop/            # Tauri shell (reserved)
│   ├── mobile/             # mobile shell (reserved)
│   └── harmony/            # HarmonyOS ArkTS shell (reserved)
└── docs/
    └── build-android.md    # Android build guide
```

## Architecture

The core is built on two orthogonal axes: **game** (game semantics) × **provider** (data source / credentials).

- A `game` defines the domain model and score semantics (maimai rating, ADOFAI ranked score, ...).
- A `provider` defines where data comes from and how to authenticate (public player id / credentials / token / local file).
- One game can have many providers; adding a source never touches game models, and vice versa.
- Models are strictly validated with Zod. Binding flows are described by `ProviderDescriptor` (fields, binding kind, public-search support); the account page renders its forms dynamically — adding a data source means implementing one `BindableProvider`, with zero UI changes.

## Roadmap

- **Pure TypeScript core**: Zod models + game×provider adapters, one logic base reused across Web / Android / desktop / HarmonyOS.
- **Rust deferred**: when needed, Tauri (itself Rust + WebView) can gradually take over the core without a rewrite.
- **Local-first**: caches / accounts / credentials stay on-device; no self-hosted backend; community score trackers accepted.
- **SVG-first cards**: the core emits pure SVG; each platform rasterizes it.

## Target games

Prioritized by mature APIs / community tooling and controllable risk: maimai / chunithm (Diving-Fish / LXNS), osu! (official API), Muse Dash, Phigros (TapTap cloud saves), Phira, ADOFAI. Arcaea is deferred (gray-area score tracking).

## Documentation

- [Android build guide](docs/build-android.md)
- [Android 构建指南（中文）](docs/build-android.zh-CN.md)

## License

Core libraries planned under MIT / Apache-2.0 (clean-room rewrite, no AGPL contamination). The reference project rRanker-plugins is AGPL-3.0; only its architectural ideas were studied — none of its code is in this repository.
