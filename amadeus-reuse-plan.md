# Amadeus 类聊天工具 · 可借鉴项目与组合方案

> 调研日期：2026-12-11　｜　目的：做一个类似《命运石之门 0》Amadeus 的聊天工具
> 本文只记录调研结论和推荐拼装方式，不含实现代码。

---

## 一、先把 Amadeus 拆成 5 个部件

| 部件 | 在 S;G0 里的样子 | 技术对应实现 |
|---|---|---|
| 人格 | 毒舌傲娇、自称不是助手、会怼冈部 | system prompt / 角色卡 / VN 台词 RAG |
| 记忆 | 记得你说过的话、跨世界线 | 摘要 + 向量库 + 事实抽取 |
| 语音 | 日语、可打断、有情绪 | ASR + 流式 TTS + VAD/AEC 打断 |
| 立绘 | 全息少女 + 嘴型同步 | Live2D / VRM / 视频帧 / 唇形驱动 |
| 界面 | 翻盖手机、CRT 终端、登录密码 0728 | 前端外壳 + 登录门禁 + 皮肤 |

绝大多数项目是"几个部件拼出来的"，没有单一来源给你落地的成品。

---

## 二、候选项目清单

### 1. yyxcnasd/amadeus-for-dsh —— DSH 插件
https://github.com/yyxcnasd/amadeus-for-dsh

翻盖手机面板：上屏 Live2D 红莉栖（呼吸/眨眼/说话嘴型），下屏聊天，暗红主题。

- 语音：Edge TTS 开箱即用，可换 VOICEVOX / Aqua-TTS / OpenAI 兼容；**词级时间戳驱动嘴型**
- 人格：红莉栖毒舌傲娇，日语语音 + 中文流式显示
- 记忆：历史 + 事实抽取落盘，跨会话跨重启
- 交互：主动来电（复古铃声 + 震屏）、空闲自动开口、任务完成/失败日语播报、语音输入
- 安装：`dsh plugin --profile desktop add github:yyxcnasd/amadeus-for-dsh`
- 数据目录：`~/.dsh/amadeus`（升级不丢）
- 许可：**MIT**（代码）；角色素材仅供个人学习

**定位：唯一能直接插进 DSH 用的，最快看到效果。**

### 2. Code-Amadeus/Amadeus —— 架构标杆
https://github.com/Code-Amadeus/Amadeus

实时多模态桌面 Agent（0.18 Alpha）。Electron + Python(uv/3.12) + PixiJS。

- 可打断实时对话：双 ASR、两级端点检测、**AEC 回声消除 + barge-in**，打断穿透 LLM/TTS/播放三层
- 语音：内嵌 GPT-SoVITS v3 流式合成，**嘴型值先于对应 PCM 窗口发布**；README 给了红莉栖 Fish Audio voice id
- 立绘：SpriteForge 图状态机 + KTX2/PixiJS，字幕/唇同步/表情同一时间轴
- Agent：Main Chat 不直接拿工具，委派给 Provider（Pi/Codex/Browser/OpenClaw）；Work 控制面含权限与恢复
- 附加：Lively Wallpaper 壁纸模式、VN Player 钩取 Galgame 文本
- 安装 T1–T4 四档；Windows 为参考平台
- 许可 **AGPL-3.0**；角色包/权重/参考音频不随源码分发

**定位：自己写代码时抄它的模块边界与打断设计。**

### 3. Lx1228/Amadeus2026 —— 产品化最好 / MIT
https://github.com/Lx1228/Amadeus2026

Tauri 2 + Next.js 16 + pixi-live2d-display + 阿里云百炼 CosyVoice。

- 三角色靠账号密码切换：`Amadeus/0728` 红莉栖、`Salieri/Maho` 真帆、`Tutturu/Mayuri` 真由理
- 一键复刻三角色音色（0.8 元/万字符）；口癖直接播原声片段
- 5 种情绪驱动 Live2D 表情
- Tauri 把 Node 运行时打进 .msi，免装 Node
- 许可 **MIT**

**定位：要发给别人装，抄它的打包方式和账号门禁。**

### 4. senkuuuuu/Amadeus —— 最"原作"的界面
https://github.com/senkuuuuu/Amadeus

pygame + pygame_gui 手工复刻第 2 集维克托·孔多利亚大学那台机器：登录窗、开机动画、终端面板、待机动画。
SQLite 登录（`salieri` / `steins;gate`），DistilBERT 情感分析（3000+ 自训）驱动动画。
局限：固定窗口、依赖 CharacterAI token、大体积、作者自述新手项目。

**定位：只借鉴视觉与交互氛围，代码别抄。**

### 5. FrancescoCaracciolo/Amadeus —— 人格资产库（软资产之王）
https://github.com/FrancescoCaracciolo/Amadeus

跑在 Nyarch Assistant 上的配置指南 + 素材集：

- `Prompts/` 打磨过的红莉栖 system prompt
- `Dialogues/SG_Dialogues_EN.md` 从 VN 提取的完整台词，做语义检索/few-shot
- `Voices/OneShot/` 一句克隆的参考音频 + 转写
- Kurisu-RVC 模型、Live2D 模型（nyarchlinux.moe/kurisu.tar.gz）
- Divergence Meter 扩展：查当前世界线变动率
- 另：amadeusproject/amadeus-8b-base-preview（Llama 3.1 微调，作者自己说不如好 prompt 的大模型）

**定位："她像不像"的 80% 来自这里。优先读它的 prompt 和记忆章节。**

### 6. bysq-2006/MAHO-Amadeus —— 组件化 + 全本地
https://github.com/bysq-2006/MAHO-Amadeus

Vue 3 + Python，`config.yaml` 切 LLM/TTS/翻译；qwen3-14b Q4 微调 + Modelfile；GPT-SoVITS / GenieTTS ONNX；
中文→日文→TTS 翻译管线；全本地要 4060 级显卡。
也是真帆、真由理 Live2D 模型的源头。

**定位：学"模块可插拔 + 配置文件切换"的模式。**

### 7. Open-LLM-VTuber —— 模块化最干净的底座
https://github.com/Open-LLM-VTuber/Open-LLM-VTuber

Python 后端 + Web/桌面双端。语音打断（不用耳机）、视觉感知、触摸反馈、桌宠模式（透明/置顶/穿透）、
内心独白、主动发言、TTS 翻译；LLM/ASR/TTS 几乎全生态适配；改配置文件切换模块。
现状：v1 维护、v2.0 重写中。代码 MIT，Live2D 示例模型另有授权。

**定位：不想从零写就用它当底座；要自己写就把它的 pipeline 当标准答案。**

### 8. moeru-ai/airi —— 规模最大的"灵魂容器"
https://github.com/moeru-ai/airi

Web/macOS/Windows，VRM + Live2D，实时语音，能玩 Minecraft/Factorio。

**定位：体量大不宜直改，翻工程组织、记忆层、语音链路。**

### 补充
只想先把"像不像"调好：**SillyTavern + 红莉栖角色卡 + 世界书**，成本几乎为零，适合当 prompt 的调参对照实验场。

---

## 三、按目标选型

| 目标 | 选择 | 理由 |
|---|---|---|
| 最快看到效果 | amadeus-for-dsh | 一条命令，翻盖手机 + Live2D + 语音 + 记忆 + 主动来电 |
| 要能发给别人装 | Lx1228/Amadeus2026 | Tauri 打包 msi，MIT，三角色切换 |
| 自己写、抄架构 | Code-Amadeus/Amadeus | 打断、唇同步、权限域、Provider 分层都是工业级 |
| 二次开发底座 | Open-LLM-VTuber | 模块化最彻底 |
| 只缺人格/素材 | FrancescoCaracciolo/Amadeus | prompt + VN 台词 + 克隆音频 + RVC + Live2D |
| 全本地离线 | MAHO-Amadeus | 组件化 + 本地微调模型 |
| 原作界面 | senkuuuuu/Amadeus | 第 2 集那台机器像素级复刻 |

---

## 四、推荐组合方案

```
界面   ← amadeus-for-dsh 的翻盖手机布局 / Lx1228 的登录门禁（Amadeus + 0728）
人格   ← FrancescoCaracciolo 的 prompt + VN 台词向量检索（"像不像"的关键）
语音   ← Edge TTS 起步（零成本）→ GPT-SoVITS / Style-Bert-VITS2 克隆
        商用可直取 Fish Audio 现成的 Kurisu voice id
立绘   ← pixi-live2d-display + Live2D 模型；要"真人级"上 SpriteForge 的 KTX2 视频帧
记忆   ← 摘要 + 向量库（mem0 / LanceDB）；分层参考 Code-Amadeus 的 Eidema
实时性 ← Open-LLM-VTuber 的 pipeline + Code-Amadeus 的 AEC / barge-in
```

演进顺序建议：

1. **文本 MVP**：人格 prompt + 多轮记忆 + 翻盖手机壳
2. **加语音**：Edge TTS 先跑通（免费、零部署）
3. **加打断**：VAD + barge-in（体验分水岭）
4. **换克隆音色**：GPT-SoVITS / SBV2；再做唇同步
5. **加主动性**：空闲开口、来电、事件播报

---

## 五、必须提前知道的 5 个坑

1. **版权是最大的限制，而非技术**。角色形象、声音、台词归 MAGES./Nitroplus；Live2D 模型多为粉丝作品，作者多写"仅供个人学习交流，禁止商用"。
2. **Live2D Cubism Core 不能随源码分发**。Code-Amadeus 明确要用户按 Live2D 条款自取，这也是很多项目 clone 下来跑不起来的原因。
3. **许可证差异大**：Code-Amadeus = AGPL-3.0（分发必须开源修改）；Lx1228 / Open-LLM-VTuber 代码 = MIT；Live2D 示例模型永远单独算。
4. **打断（barge-in）是体验分水岭**，也最难。MVP 可以先不做，但它决定"像不像在打电话"。
5. **全本地很吃配置**：LLM + ASR + TTS 同机，4060 是实用下限。起步建议云端 LLM + 免费 TTS。

---

## 六、参考链接汇总

- https://github.com/yyxcnasd/amadeus-for-dsh
- https://github.com/Code-Amadeus/Amadeus
- https://github.com/Lx1228/Amadeus2026
- https://github.com/senkuuuuu/Amadeus
- https://github.com/FrancescoCaracciolo/Amadeus
- https://github.com/bysq-2006/MAHO-Amadeus
- https://github.com/Open-LLM-VTuber/Open-LLM-VTuber
- https://github.com/moeru-ai/airi
