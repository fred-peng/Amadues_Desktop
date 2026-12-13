# -*- coding: utf-8 -*-
"""生成 Amadeus 类聊天工具的目标架构图（PNG）。

依据：amadeus-reuse-plan.md 的推荐组合。
运行：python tools/arch_diagram.py
输出：amadeus-architecture.png
"""
import os
from PIL import Image, ImageDraw, ImageFont

S = 2  # 超采样倍数
W, H = 1600, 1160

BG = (21, 23, 28)
BAND_FILL = (28, 31, 38)
BAND_LINE = (47, 52, 64)
BOX_FILL = (36, 40, 50)
BOX_LINE = (59, 65, 80)
TEXT = (240, 233, 218)
MUTED = (152, 160, 174)
TAG = (127, 135, 148)
ACCENT = (185, 75, 67)
ACCENT_FILL = (44, 32, 32)
ARROW = (122, 130, 145)
DASH = (74, 81, 96)

FONTS = r"C:\Windows\Fonts"
PATHS = {
    "bold": os.path.join(FONTS, "msyhbd.ttc"),
    "reg": os.path.join(FONTS, "msyh.ttc"),
    "mono": os.path.join(FONTS, "consola.ttf"),
}
_cache = {}


def F(kind, size):
    key = (kind, size)
    if key not in _cache:
        _cache[key] = ImageFont.truetype(PATHS[kind], size * S, index=0)
    return _cache[key]


img = Image.new("RGB", (W * S, H * S), BG)
d = ImageDraw.Draw(img)
warnings = []


def s(v):
    return int(round(v * S))


def rect(x, y, w, h, r=10, fill=BOX_FILL, line=BOX_LINE, width=1):
    d.rounded_rectangle([s(x), s(y), s(x + w), s(y + h)], radius=s(r),
                        fill=fill, outline=line, width=max(1, s(width)))


def text(x, y, t, kind="reg", size=14, color=TEXT, anchor="la"):
    d.text((s(x), s(y)), t, font=F(kind, size), fill=color, anchor=anchor)


def width_of(t, kind, size):
    return d.textlength(t, font=F(kind, size)) / S


def dashed(x1, y1, x2, y2, color=DASH, w=2, dash=6, gap=5):
    import math
    dx, dy = x2 - x1, y2 - y1
    dist = math.hypot(dx, dy)
    if dist == 0:
        return
    ux, uy = dx / dist, dy / dist
    t = 0.0
    while t < dist:
        e = min(t + dash, dist)
        d.line([s(x1 + ux * t), s(y1 + uy * t), s(x1 + ux * e), s(y1 + uy * e)],
               fill=color, width=max(1, s(w)))
        t = e + gap


def head(x, y, angle_deg, color=ARROW, size=8):
    import math
    a = math.radians(angle_deg)
    p1 = (x, y)
    p2 = (x - size * math.cos(a - 0.45), y - size * math.sin(a - 0.45))
    p3 = (x - size * math.cos(a + 0.45), y - size * math.sin(a + 0.45))
    d.polygon([(s(p1[0]), s(p1[1])), (s(p2[0]), s(p2[1])), (s(p3[0]), s(p3[1]))],
              fill=color)


def varrow(x, y1, y2, color=ARROW, dashed_line=False):
    """竖直箭头，方向由 y1/y2 决定。"""
    if dashed_line:
        dashed(x, y1, x, y2 - (4 if y2 > y1 else -4), color=DASH)
    else:
        d.line([s(x), s(y1), s(x), s(y2 - (4 if y2 > y1 else -4))],
               fill=color, width=max(1, s(2)))
    head(x, y2, 90 if y2 > y1 else -90, color=color)


def band(y, h, label):
    rect(40, y, 1520, h, r=14, fill=BAND_FILL, line=BAND_LINE, width=1)
    text(62, y + 14, label, "bold", 19, TEXT)


def box(x, y, w, h, title, details, tag=None, accent=False):
    rect(x, y, w, h, r=10,
         fill=ACCENT_FILL if accent else BOX_FILL,
         line=ACCENT if accent else BOX_LINE,
         width=2 if accent else 1)
    text(x + 16, y + 12, title, "bold", 19, TEXT)
    ty = y + 46
    for line in details:
        text(x + 16, ty, line, "reg", 14, MUTED)
        if width_of(line, "reg", 14) > w - 32:
            warnings.append(f"detail overflow in '{title}': {line}")
        ty += 22
    if tag:
        kind = "mono" if tag.isascii() else "reg"
        text(x + 16, y + h - 22, tag, kind, 12, TAG)
        if width_of(tag, kind, 12) > w - 32:
            warnings.append(f"tag overflow in '{title}': {tag}")


# ---------------- 标题 ----------------
text(60, 40, "Amadeus 类聊天工具 · 目标架构", "bold", 30, TEXT)
text(60, 84, "依据 amadeus-reuse-plan.md 的推荐组合拼装 · 分层视图", "reg", 15, MUTED)
text(1530, 46, "El Psy Kongroo.", "reg", 15, ACCENT, anchor="ra")

# ---------------- ① 交互外壳 ----------------
band(120, 152, "① 交互外壳（前端）")
b1 = [
    ("翻盖手机面板", ["上屏 Live2D 立绘 · 下屏对话"], "amadeus-for-dsh"),
    ("登录门禁", ["Amadeus / 0728 · 世界线主题"], "Lx1228"),
    ("桌面宠 / 壁纸模式", ["透明置顶 · 点击穿透"], "Open-LLM-VTuber"),
    ("设置与调试", ["语音 · 模型 · 记忆 · 日志"], "自建"),
]
for i, (t, ds, tag) in enumerate(b1):
    box(70 + i * (344 + 28), 168, 344, 88, t, ds, tag)

# ---------------- ② 角色呈现 ----------------
band(316, 152, "② 角色呈现（渲染层）")
b2 = [
    ("Live2D 渲染", ["pixi-live2d-display + Cubism Core"], "amadeus-for-dsh"),
    ("表情与情绪", ["12+ 情绪 → 参数 / 动作"], "Lx1228"),
    ("唇形同步", ["词级时间戳 + 音频能量 双驱动"], "Code-Amadeus"),
]
for i, (t, ds, tag) in enumerate(b2):
    box(70 + i * (462 + 37), 364, 462, 88, t, ds, tag)

# ---------------- ③ 实时语音管线 ----------------
band(512, 208, "③ 实时语音管线（主数据流）")
nodes = [
    ("麦克风", "AEC 回声消除"),
    ("VAD", "端点检测 · 判停"),
    ("ASR", "Whisper / 云识别"),
    ("分句", "流式切分 · 限长"),
    ("TTS", "Edge → GPT-SoVITS"),
    ("播放", "停播 · 嘴型信号"),
]
NX, NW, NG = 70, 210, 40
for i, (t, ds) in enumerate(nodes):
    x = NX + i * (NW + NG)
    accent = (t == "TTS")
    rect(x, 556, NW, 88, r=10,
         fill=ACCENT_FILL if accent else BOX_FILL,
         line=ACCENT if accent else BOX_LINE,
         width=2 if accent else 1)
    text(x + 14, 566, t, "bold", 17, TEXT)
    text(x + 14, 598, ds, "reg", 13, MUTED)
    if width_of(ds, "reg", 13) > NW - 28:
        warnings.append(f"node detail overflow: {ds}")
    if i < len(nodes) - 1:
        ax = x + NW
        d.line([s(ax + 4), s(600), s(ax + NG - 8), s(600)], fill=ARROW, width=max(1, s(2)))
        head(ax + NG - 4, 600, 0, ARROW, 7)

# 打断回路
x_left = NX + NW / 2
x_right = NX + 5 * (NW + NG) + NW / 2
d.line([s(x_right), s(644), s(x_right), s(670)], fill=ACCENT, width=max(1, s(2)))
d.line([s(x_right), s(670), s(x_left), s(670)], fill=ACCENT, width=max(1, s(2)))
d.line([s(x_left), s(670), s(x_left), s(648)], fill=ACCENT, width=max(1, s(2)))
head(x_left, 646, -90, ACCENT, 8)
text(x_left + 12, 682,
     "打断 barge-in：立即停 TTS / 停播放 / 丢弃在途分句（靠 VAD + AEC 判断，无需耳机）",
     "reg", 14, ACCENT)

# ---------------- ④ 对话大脑 ----------------
band(764, 152, "④ 对话大脑（人格 / 记忆 / 模型 / 主动性）")
b4 = [
    ("人格 Prompt", ["红莉栖 · 毒舌傲娇 · 不认助手"], "FrancescoCaracciolo"),
    ("记忆检索", ["摘要 + 向量 + 事实抽取"], "mem0 / LanceDB"),
    ("LLM", ["DeepSeek / OpenAI 兼容 / 本地"], "DSH llm 服务"),
    ("主动性", ["来电 · 空闲开口 · 事件播报"], "amadeus-for-dsh"),
]
for i, (t, ds, tag) in enumerate(b4):
    box(70 + i * (344 + 28), 812, 344, 88, t, ds, tag, accent=(t == "LLM"))

# ---------------- ⑤ 数据与外部服务 ----------------
band(960, 152, "⑤ 数据与外部服务")
b5 = [
    ("会话与记忆库", ["SQLite / JSONL + 向量库，跨会话保存"], "持久化"),
    ("人设与素材", ["Live2D 模型 · VN 台词 · 参考音频"], "仅个人学习"),
    ("外部服务", ["DeepSeek API · Fish Audio · VOICEVOX"], "可换本地"),
]
for i, (t, ds, tag) in enumerate(b5):
    box(70 + i * (462 + 37), 1008, 462, 88, t, ds, tag)

# ---------------- 跨层箭头 ----------------
# ①↔②
varrow(300, 276, 312, dashed_line=True)
text(312, 284, "面板指令", "reg", 12, TAG)
varrow(860, 312, 276, dashed_line=True)
text(872, 284, "立绘帧 / 字幕", "reg", 12, TAG)

# ②↔③
varrow(1425, 508, 472, dashed_line=True)
text(1437, 484, "播放进度 → 唇形", "reg", 12, TAG)

# ③↔④
varrow(675, 724, 760, dashed_line=True)
text(687, 732, "转写文本", "reg", 12, TAG)
varrow(925, 760, 724, dashed_line=True)
text(937, 732, "回复文本", "reg", 12, TAG)

# ④↔⑤
varrow(300, 920, 956, dashed_line=True)
text(312, 928, "读人设 / 记忆", "reg", 12, TAG)
varrow(600, 956, 920, dashed_line=True)
text(612, 928, "写回会话 / 事实", "reg", 12, TAG)

# ---------------- 页脚 ----------------
text(60, 1126, "建议演进：文本 MVP → 加语音 → 加打断 → 换克隆音色 → 加主动性", "reg", 13, MUTED)
text(1530, 1126, "灰字 = 借鉴来源 / 技术选型　·　实线 = 主数据流　·　虚线 = 跨层调用　·　红色 = 短路与打断路径",
     "reg", 13, TAG, anchor="ra")

out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                   "amadeus-architecture.png")
img.save(out, "PNG", optimize=True)
print("saved:", out, img.size)
for w in warnings:
    print("WARN:", w)
