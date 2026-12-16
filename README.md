# Amadeus Desktop

一个常驻桌面的「Amadeus」——牧濑红莉栖（Makise Kurisu）形态的桌面角色：
Live2D 立绘 + 日语语音 + 中文对话，无边框透明窗口，始终置顶，可拖拽、可打断。

> 同人项目，个人自用。角色形象 / 声音 / 台词版权归 **MAGES. / Nitroplus**，
> 不用于任何商业用途，不公开分发音色与立绘素材。

---

## 当前状态

**可运行（v0.2，2026-12-16）**：B0–B5 已实现，B6 有可用的绿色打包流程。
语音默认走**本地 GPT-SoVITS 微调模型**，云端零样本克隆保留为设置里的可选项。

| 里程碑 | 内容 | 状态 |
|---|---|---|
| M1 能看见 | 工程骨架 + 桌宠窗口 + Live2D 渲染 | ✅ |
| M2 能说话 | 对话内核 + 本地微调 TTS + 口型同步 | ✅ |
| M3 能聊 | 打断、记忆、台词库 | ✅（打断为点击 / Esc，无 VAD 语音打断） |

| 块 | 名称 | 状态 |
|---|---|---|
| B0 | 工程骨架（构建链、IPC、日志） | ✅ |
| B1 | 桌宠外壳（透明置顶、穿透、托盘、快捷键） | ✅ |
| B2 | 角色渲染（Live2D、表情、口型） | ✅ |
| B3 | 对话内核（流式、人格、记忆） | ✅ |
| B4 | 语音（本地微调 + 云端可选 + 台词库） | ✅ |
| B5 | 设置与数据（设置页、日志面板、导出） | ✅ |
| B6 | 打包分发（electron-builder / 绿色版） | ✅ 基本可用 |

## 文档

| 文档 | 内容 |
|---|---|
| [`docs/overview.md`](docs/overview.md) | **项目简介**：定位、架构、功能、语音方案、限制与后续 |
| [`design/00-index.md`](design/00-index.md) | 设计总纲：产品定义、技术栈、七块拆分、跨块契约、决策记录 |
| [`design/01-voice-tts.md`](design/01-voice-tts.md) | 语音与音色：路线对比、接口契约、验收标准、本地微调记录 |
| [`train/README.md`](train/README.md) | 训练工具：进度看板、启动包装器、本地 TTS 侧车接入说明 |
| [`amadeus-reuse-plan.md`](amadeus-reuse-plan.md) | 前期调研：可借鉴的开源项目与组合方案 |
| [`amadeus-architecture.png`](amadeus-architecture.png) | 目标架构图（分层视图） |

架构图由 [`tools/arch_diagram.py`](tools/arch_diagram.py) 生成，改完跑一次即可重绘：

```bash
python tools/arch_diagram.py
```

## 运行（开发）

```bash
npm install      # 首次
npm run dev      # 开发模式（热更新）
npm run app      # 跑构建产物
npm run build    # 构建到 out/
npm run typecheck
```

**最省事**：双击根目录的 `start.cmd`。它等价于 `node scripts/launch.mjs`，会：

1. 缺依赖/缺构建时自动补；
2. 按 `默认沙箱 → --disable-gpu-sandbox → --no-sandbox → --no-sandbox --disable-gpu` 逐级尝试，直到能启动；
3. 把成功的那一档写进 `launch-mode.txt`，下次直接复用；
4. 结束时停住并打印退出码与日志尾部。

启动失败时看根目录的 `launcher.log` 和应用数据目录下的 `logs/`。

启动后：

- **单击角色**打开对话面板（Enter 发送，Esc 收起；生成中按 Esc 取消）
- 角色默认在**主屏底部居中**，可拖动，位置会记住
- 空白处**鼠标穿透**，不挡桌面图标；移到角色身上才接管点击
- 按 `D` 打开调试面板（穿透状态 / FPS / 命中测试）
- 托盘图标：角色模型切换、显示收起、置顶开关、重置位置、打开日志/数据目录、退出
- 全局快捷键 `Ctrl+Alt+A` 显示/收起
- `Alt+F4` 只会收进托盘，真正退出走托盘菜单

日志与配置在**工作区的 `.data\`**（`logs/`、`config.json`、`memory/`），已加入 `.gitignore`，
不会写到 C 盘。可用环境变量 `AMADEUS_DATA_DIR` 覆盖。

## 配置对话模型

复制 `.env.example` 为 `.env`，填入 Key（任意 OpenAI 兼容接口）：

```bash
cp .env.example .env
# AMADEUS_LLM_API_KEY=sk-...
# 可选：AMADEUS_LLM_BASE_URL / AMADEUS_LLM_MODEL
```

也可以直接改 `.data/config.json` 的 `llm` 段。环境变量优先级更高。

记忆存在 `.data/memory/amadeus-memory.json`：最近 20 轮作为上下文，
每 6 轮用户发言后台整理一次「长期事实 + 一句话摘要」。

## 语音

三条路都在，默认本地：

| 方式 | provider | 说明 |
|---|---|---|
| **本地 GPT-SoVITS 微调模型** | `local`（默认） | 第二轮微调权重，离线，自动拉起侧车 |
| 云端零样本克隆 | `siliconflow` | 硅基流动 CosyVoice2，需要 Key |
| mock | `mock` | 合成「哔哔」声，验证播放/口型链路 |
| 关闭 | `none` | 不出声 |

> 文字是中文、语音是日语（双输出）：LLM 一次输出 `<emotion>`/`<zh>`/`<speech>` 三份，
> `<zh>` 上屏、`<speech>` 进 TTS。**汉字名会被合成器读错**，所以 TTS 前统一做假名规范化
> （`牧瀬紅莉栖 → まきせクリス` 等），训练数据里也按同样规则替换过。

### 本地 GPT-SoVITS（默认）

- **侧车**：`$AMADEUS_TTS_HOME/tools/tts-server.py`（源码在 `train/tts-server.py`），
  加载模型后监听 `http://127.0.0.1:9889`（`GET /health`、`POST /tts`）
- **权重**：`GPT_weights_v2/amadeus2-e12.ckpt` + `SoVITS_weights_v2/amadeus2_e8_s4472.pth`
- **训练数据**：2295 条日语片段（原 267 条的两轮扩充，训练前把姓名汉字换成假名）
- **参考音频**：`data/raw/001__game_ja_SGRE_kurisu_00604.wav`（推理参数与 A/B 一致）
- **应用行为**：启动时先探测 `/health`，没有就自动拉起侧车（等模型加载完，约 4~5 秒），
  退出时停掉；侧车日志写 `.data/logs/local-tts.log`
- **首句延迟**：实测 4~7 秒（非流式，整句合成完才返回），比云端慢
- **显存**：应用 + 侧车约 **1.8 GB**；训练时另算（峰值约 5.9 GB）

训练环境放在训练目录（不在本仓库），默认 `~/AmadeusTTS`，可用环境变量
`AMADEUS_TTS_HOME` 覆盖；`tts.localHome`、`tts.localServerUrl` 也可在 `.data/config.json` 里改。
更多细节（训练、看板、权重、踩坑）见 [`train/README.md`](train/README.md)。

### 云端（可选）

设置页把提供方切回「硅基流动（克隆音色）」即可：

```bash
AMADEUS_SILICONFLOW_API_KEY=sk-...
# 可选：AMADEUS_TTS_MODEL=FunAudioLLM/CosyVoice2-0.5B
```

参考音频在 `assets/voice/kurisu-ja.wav`（10 秒日语）+ 对应转写 `kurisu-ja.txt`，
两者都不入库。**首次朗读会自动上传参考音频克隆音色**，拿到的 `uri` 会被缓存进
`.data/config.json` 的 `tts.siliconflowVoice`，之后不再重复上传。
想换音色：换掉 `assets/voice/` 里的两个文件，清空 `tts.siliconflowVoice`，重启即可。

### 台词库与打断

- 招牌台词（`assets/clips/`）会优先匹配原声播放，不经过 TTS
- 说话时**点她一下**、按 `Esc`，或发新消息都会立刻打断
- 口型用播放音频的 RMS 包络驱动 `ParamMouthOpenY`，不依赖词级时间戳

## 设置、日志与数据（B5）

托盘 → **设置…**：

| 区块 | 内容 |
|---|---|
| 对话模型 | 接口地址、模型名、API Key、温度 |
| 语音 | 提供方（本地 / 硅基流动 / Fish / mock / 关闭）、模型、Key、**试听**、**重设音色** |
| 行为 | **开机自启（默认关闭）**、关闭窗口收进托盘、全局快捷键 |
| 数据 | 记忆概况、导出对话、清空记忆、打开日志窗口 |
| 调试 | 性能计时开关 |

密钥字段留空表示「不修改」，不会覆盖已有 Key。

托盘 → **日志…** 打开日志面板（自动刷新，2 秒一次），不用再翻文件。

行为项都是开关，且立刻生效：

- **开机自启默认关闭**，只有你在设置里勾选才会写进系统
- 关掉「关闭窗口时收进托盘」后，关闭窗口即退出应用
- 全局快捷键留空表示不注册（默认 `Ctrl+Alt+A`，被占用时日志会告警）

每次回答会带一个 `<emotion>`，映射到模型自带的 10 个表情
（`anger / joy / neutral / sadness / shy / shy2 / smile1 / smile2 / surprise / unhappy`）。
发新消息时会先回到 `neutral`。

性能计时默认关闭，需要时打开（**托盘 → 性能计时（写日志）**，或设 `AMADEUS_PERF=1`），
之后日志里会出现：

```
[perf] 对话 firstToken=xxxms total=xxxms
[perf] 首段音频 sinceSend=xxxms
[perf] 朗读总耗时 total=xxxms
[perf] 打断(click) 2ms
```

## 训练工具

本地 GPT-SoVITS 微调用的进度看板、启动包装器、权重说明与踩坑记录在
[`train/README.md`](train/README.md)。训练目录（`AMADEUS_TTS_HOME`）下的脚本
（本仓库 `train/` 里保留了源码副本）：`fetch-data-*.mjs`、`make-list2.mjs`、
`make-train-configs2.mjs`、`progress-board.mjs`、`run-train.mjs`、`s1-status.py`、`tts-server.py`。

## 打包（B6）

打包前先准备图标（生成物 `build/` 不入库，需要 `vendor/` 里的原作 logo）：

```bash
python tools/make-icons.py   # → build/icon.ico、build/icon.png、托盘图标 b64
```

```bash
npm run dist:portable   # 单文件 portable（推荐，双击即用）
npm run dist:zip        # 免安装 zip
npm run dist            # NSIS 安装包（需要在**交互式终端**里跑）
```

产物在 `dist/`。

### 必须知道的几件事

1. **安装包不含 `assets/`**。模型、参考音频、台词片段都受版权限制且体积大，
   需要手动放到 **exe 同级的 `assets/`** 目录：

   ```
   Amadeus 0.1.0.exe
   assets/
     live2d/   runtime/   voice/   clips/
   ```

   portable 版会读 `PORTABLE_EXECUTABLE_DIR`，所以 assets 要和 exe 放在同一层。

2. **打包版的数据目录是 `%APPDATA%\Amadeus`**，与开发时用的 `.data/` 相互独立。
   首次运行请在托盘 → 设置里填 API Key；也可以把 `.data/config.json` 复制过去。

3. **本地语音不随打包分发**：侧车脚本和模型在训练目录（`AMADEUS_TTS_HOME` / `tts.localHome`），
   `tts.localHome` 默认指向它。换机器时要么带上训练目录，要么在设置里切到云端。

4. **`npm run dist`（NSIS）在受限或非交互环境里会失败**：electron-builder 需要
   静默执行一次刚生成的安装包来提取卸载程序，这一步在无 UAC 交互的会话里会
   卡住或返回错码。用 `dist:portable` / `dist:zip` 可以绕开。

5. **产物不能放在带低完整性标签的目录里**。这个仓库位于 DSH 打过
   `Low Mandatory Level` 的目录树，`dist/` 里的 exe 会继承该标签，Chromium
   从这种路径启动会被直接中止——表现就是**双击没反应、也没有任何日志**。

   ```bash
   npm run dist:stage
   ```

   它会把 `dist/win-unpacked` 和 `assets/` 复制成一份**绿色版**到
   工作区上两级的 `AmadeusApp` 目录（标签之外），双击其中的 `Amadeus.exe` 即可。
   默认目标可用 `AMADEUS_STAGE_DIR` 覆盖。

   之所以不用 portable 单文件：NSIS 自解压在部分机器上会报
   `Error writing temporary file`（杀软拦截自解压很常见），
   解压好的目录没有这个环节，最稳。

## 已知环境限制

- **项目目录带「低完整性」标签时，Chromium 应用必崩**。本仓库所在目录树
  被 DSH 的 workspace-write 打了
  `Mandatory Label\Low Mandatory Level`，且可继承。放在这个树里的 Electron 应用会：
  1. 沙箱初始化检查失败 → `0x80000003`（STATUS_BREAKPOINT，进程 int3 自杀）
  2. 加 `--no-sandbox` 绕过第一道检查 → 继续死在 crashpad → `0xFFFF7003`（-36861）
  3. 表现是：不执行任何 JS、不建 `userData`、几乎无输出

  因此 `scripts/launch.mjs` 会先把运行时镜像到工作区上两级的 `AmadeusRun` 目录（标签之外）再启动，
  应用数据则通过 `AMADEUS_DATA_DIR` 指回工作区的 `.data\`。
  **如果把仓库移到不带低完整性标签的目录，这层镜像就不再必要。**
- **不能在 DSH 这类低完整性（Low IL）shell 里启动 GUI**：低完整性进程写不了 `%APPDATA%`，Chromium 的沙箱与崩溃上报也起不来。请从资源管理器或普通终端（中完整性）启动。
- DSH 会给子进程注入 `ELECTRON_RUN_AS_NODE=1`，这会让 Electron 退化成纯 Node 运行（`electron.app` 为 undefined）。若在 DSH 终端里调试，先 `Remove-Item Env:ELECTRON_RUN_AS_NODE`。
- 在受限环境里可用 `--no-sandbox` 让 Chromium 起来，但正常桌面环境**不要**加这个参数。

## 目录结构

```
assets/          立绘 / 参考音频 / 台词库（多数不入库，见 .gitignore）
build/           electron-builder 图标等资源（生成物，不入库）
design/          设计文档（按块编号）
docs/            项目简介等对外文档
scripts/         启动器（launch.mjs）、打包暂存（stage-dist.mjs）、立绘下载等
src/main/        主进程：窗口、托盘、IPC、配置、日志、对话、TTS
src/preload/     contextBridge 桥接
src/renderer/    渲染进程：界面、Live2D、音频播放、设置/日志页
src/shared/      主/渲染共享的类型契约
tools/           生成脚本（架构图等）
train/           训练工具源码副本（看板、包装器、侧车）与说明
vendor/          第三方插件本地副本（不入库，见下）
```

### vendor/

`vendor/amadeus-for-dsh/` 是 [amadeus-for-dsh](https://github.com/yyxcnasd/amadeus-for-dsh)
的本地克隆，作为参考实现，**已加入 .gitignore**（它自带 .git，且并非本项目代码）。

该副本打了两处本地补丁（让 TTS 在 workspace-write 沙箱下能出声），
详见 `vendor/amadeus-for-dsh/LOCAL-PATCH.md`。重新克隆后需要重打。

## 参考项目

- [Code-Amadeus/Amadeus](https://github.com/Code-Amadeus/Amadeus) — 实时语音、打断、渲染架构
- [Open-LLM-VTuber](https://github.com/Open-LLM-VTuber/Open-LLM-VTuber) — 模块化伴侣框架
- [Lx1228/Amadeus2026](https://github.com/Lx1228/Amadeus2026) — Tauri 桌面版、三角色切换
- [FrancescoCaracciolo/Amadeus](https://github.com/FrancescoCaracciolo/Amadeus) — 人格 prompt、VN 台词、参考音频
- [yyxcnasd/amadeus-for-dsh](https://github.com/yyxcnasd/amadeus-for-dsh) — DSH 插件版

更完整的对比见 [`amadeus-reuse-plan.md`](amadeus-reuse-plan.md)。

## Git 约定

- `main` 只放可运行 / 可交付的状态（当前唯一分支）
- 每块工作单独分支：`feat/b1-shell`、`feat/b4-voice`，完成后合回 `main` 并删除
- 提交信息用约定式前缀：`feat:` / `fix:` / `docs:` / `chore:` / `refactor:`
- 里程碑打标签：`m1-visible`、`m2-speaking`、`m3-talking`

## 免责声明

非官方同人作品，与 MAGES. / Nitroplus 及《STEINS;GATE》版权方无任何关联。
