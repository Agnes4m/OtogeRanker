# OtogeRanker (OR)

[English](README.en.md) | **简体中文**

> 跨端、本地优先的多音游数据聚合与一图流工具 —— 一个应用，装下你所有的音游成绩。

**简称：OR**（包名 `@or/*`、Android 应用 ID `com.otogeranker.or`）

OtogeRanker 让你在一个应用里绑定 maimai DX、冰与火之舞、Muse Dash、Phira 等多个音游账号，一键查看全部成绩，并生成精心排版、可分享的「一图流」成绩卡片。**你的数据只属于你**：核心逻辑全部在设备本地运行，没有账号系统、没有云端存储、不自建服务器——数据直接来自官方 API、社区查分源或本地存档，凭证也只保存在你自己的设备上。

> 本项目是独立实现，**不是** rRanker 的 fork，也不与其原作者或任何游戏官方关联。仅借鉴其经过验证的 `game × provider` 分层思想，干净室重写，不复制代码。

## 当前状态

| 能力 | 状态 |
|---|---|
| 账号页：选游戏 → 选数据源 → 填凭证 → 验证绑定 → 解绑 | ✅ |
| 账号本地持久化（重开免输入，启动自动加载） | ✅ |
| 首页从已绑定账号加载成绩、生成一图流卡片 | ✅ |
| 数据源：maimai DX（水鱼查分器 / majdata）、冰与火之舞（TUF）、Muse Dash、Phira | ✅ |
| 第三方查分源公共玩家搜索（水鱼 QQ 号搜索） | ✅ |
| Android APK 打包与设备安装 | ✅ |
| 桌面（Tauri）/ 鸿蒙（ArkTS）壳 | 🚧 预留，未实现 |
| osu! / Phigros 适配器 | 🚧 骨架预留，未接入 |

## 功能

- **多音游聚合**：一个应用管理 maimai DX、冰与火之舞、Muse Dash、Phira 等账号。
- **灵活绑定**：不同数据源有不同绑定方式（公开玩家号 / 凭证 / Token / 本地存档），账号页动态渲染对应表单。
- **本地优先**：账号、凭证、成绩缓存全部存在设备本地；不上传、不依赖自建后端。
- **一图流卡片**：SVG-first 的纯函数渲染，各端自行栅格化。
- **跨端核心**：TypeScript 纯核心（不依赖 DOM/React），一份逻辑可用于 Web、Android、未来的桌面/鸿蒙。

## 快速开始

```bash
# 前置：Node >= 20，pnpm 9
corepack enable && corepack prepare pnpm@9 --activate

pnpm install          # 安装依赖
pnpm typecheck        # 类型检查
pnpm test             # 单测
pnpm build            # 构建所有包

# 开发 Web 应用
cd apps/web && pnpm dev

# 打包 Android APK（见 docs/build-android.zh-CN.md）
pnpm cap:sync
cd android && ./gradlew assembleDebug
```

Android 构建的完整说明（JDK / SDK 版本、Capacitor 配置、常见问题）见 [docs/build-android.zh-CN.md](docs/build-android.zh-CN.md)。

## 目录结构

```
otogeranker/
├── packages/
│   ├── core/               # @or/core：Zod 模型、game×provider 契约、绑定描述符、AccountStore（平台无关）
│   ├── adapter-maimai/     # @or/adapter-maimai：maimai DX 适配器 + 水鱼查分器 provider
│   ├── adapters/           # @or/adapters：冰与火之舞 / Muse Dash / Phira / majdata 适配器与通用工具（MD5 / Cookie / HTTP）
│   ├── renderer/           # @or/renderer：统一模型 → SVG 一图流（纯函数 + 快照测试）
│   └─（osu / phigros 预留）
├── apps/
│   ├── web/                # @or/web：双视图界面（首页 / 账号页）+ Capacitor Android 壳
│   ├── desktop/            # Tauri 壳（预留）
│   ├── mobile/             # 移动端壳（预留）
│   └── harmony/            # 鸿蒙 ArkTS 壳（预留）
└── docs/
    └── build-android.zh-CN.md   # Android 构建指南
```

## 架构

核心是两条正交轴：**game（游戏语义）× provider（数据来源 / 凭据）**。

- `game` 定义领域模型与成绩语义（maimai rating、冰与火之舞 ranked score 等）。
- `provider` 定义数据从哪来、怎么认证（公开玩家号 / 凭证 / Token / 本地文件）。
- 同一游戏可有多个 provider；新增数据源不改游戏模型，反之亦然。
- 核心模型由 Zod 强校验，绑定流程由 `ProviderDescriptor` 描述（字段、绑定方式、是否支持公开玩家搜索），账号页据此动态渲染表单——新增一个数据源只需要实现一个 `BindableProvider`，UI 零改动。

## 技术路线

- **TypeScript 纯核心**：Zod 模型 + game×provider 适配器，一份逻辑复用于 Web / Android / 桌面 / 鸿蒙。
- **Rust 暂缓**：需要时用 Tauri（本身 Rust + WebView）渐进接管核心，无需推翻重来。
- **本地优先**：缓存 / 账号 / 凭据都在设备；无自建后端；接受第三方查分源。
- **一图流 SVG-first**：核心产出纯 SVG，各端自行栅格化。

## 目标游戏

优先 API 或社区工具成熟、风险可控的游戏：maimai / chunithm（水鱼 / 落雪）、osu!（官方 API）、Muse Dash、Phigros（TapTap 云存档）、Phira、冰与火之舞。Arcaea 暂缓（查分灰色地带）。

## 相关文档

- [Android 构建指南](docs/build-android.zh-CN.md)
- [Android build guide (English)](docs/build-android.md)

## 许可

核心库计划 MIT / Apache-2.0（干净室重写，无 AGPL 传染）。参考项目 rRanker-plugins 为 AGPL-3.0，仅用于提炼架构思想，其代码不在本仓库中。
