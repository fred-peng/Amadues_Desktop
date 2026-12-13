# Amadeus Desktop

一个常驻桌面的「Amadeus」——牧濑红莉栖（Makise Kurisu）形态的桌面角色：
Live2D 立绘 + 日语语音 + 中文对话，无边框透明窗口，始终置顶，可拖拽、可打断。

> 同人项目，个人自用。角色形象 / 声音 / 台词版权归 **MAGES. / Nitroplus**，
> 不用于任何商业用途，不公开分发音色与立绘素材。

---

## 当前状态

**设计阶段（v0.1）**。尚无代码，只有选型调研、架构图与分块设计文档。

| 里程碑 | 内容 | 状态 |
|---|---|---|
| M1 能看见 | 工程骨架 + 桌宠窗口 + Live2D 渲染 | 未开始 |
| M2 能说话 | 对话内核 + TTS + 口型同步 | 未开始 |
| M3 能聊 | 打断、记忆、主动性 | 未开始 |

## 文档

| 文档 | 内容 |
|---|---|
| [`design/00-index.md`](design/00-index.md) | 设计总纲：产品定义、技术栈、七块拆分、跨块契约、决策记录 |
| [`design/01-voice-tts.md`](design/01-voice-tts.md) | 语音与音色：为什么通用 TTS 不像、三条替代路线、接口契约、验收标准 |
| [`amadeus-reuse-plan.md`](amadeus-reuse-plan.md) | 前期调研：8 个可借鉴的开源项目与组合方案 |
| [`amadeus-architecture.png`](amadeus-architecture.png) | 目标架构图（分层视图） |

架构图由 [`tools/arch_diagram.py`](tools/arch_diagram.py) 生成，改完跑一次即可重绘：

```bash
python tools/arch_diagram.py
```

## 目录结构

```
design/          设计文档（按块编号）
tools/           生成脚本（架构图等）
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

- `main` 只放可运行 / 可交付的状态，不直接堆半成品
- 每块工作单独分支：`feat/b1-shell`、`feat/b4-voice`，完成后合回 `main`
- 提交信息用约定式前缀：`feat:` / `fix:` / `docs:` / `chore:` / `refactor:`
- 里程碑打标签：`m1-visible`、`m2-speaking`、`m3-talking`

## 免责声明

非官方同人作品，与 MAGES. / Nitroplus 及《STEINS;GATE》版权方无任何关联。
