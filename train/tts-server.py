"""Amadeus 本地 TTS 侧车：用微调的 GPT-SoVITS 提供 HTTP 合成接口。

用法：
  python tools/tts-server.py [--port 9889] [--gpt-weights ...] [--vits-weights ...]
                             [--ref-audio ...] [--ref-text ...]

接口：
  GET  /health        → {"ok": true, "gpt": "...", "vits": "...", "sr": 32000}
  POST /tts  {"text": "..."} → audio/wav（32kHz 16bit 单声道）

模型只有一套权重，推理串行（加锁），健康检查不受影响。
"""
import argparse
import io
import json
import os
import sys
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.environ.get("AMADEUS_TTS_ROOT", os.path.expanduser("~/AmadeusTTS"))
GSV = os.path.join(ROOT, "GPT-SoVITS")
os.chdir(GSV)
sys.path.insert(0, GSV)
sys.path.insert(0, os.path.join(GSV, "GPT_SoVITS"))

import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402

parser = argparse.ArgumentParser()
parser.add_argument("--port", type=int, default=int(os.environ.get("AMADEUS_LOCAL_TTS_PORT", "9889")))
parser.add_argument(
    "--gpt-weights",
    default=os.environ.get("AMADEUS_GPT_WEIGHTS", os.path.join(GSV, "GPT_weights_v2", "amadeus2-e12.ckpt")),
)
parser.add_argument(
    "--vits-weights",
    default=os.environ.get("AMADEUS_VITS_WEIGHTS", os.path.join(GSV, "SoVITS_weights_v2", "amadeus2_e8_s4472.pth")),
)
parser.add_argument(
    "--ref-audio",
    default=os.environ.get(
        "AMADEUS_TTS_REF_AUDIO",
        os.path.join(ROOT, "data", "raw", "001__game_ja_SGRE_kurisu_00604.wav"),
    ),
)
parser.add_argument(
    "--ref-text",
    default=os.environ.get("AMADEUS_TTS_REF_TEXT", "1時間前にいた座標から、私たちはそれだけ離れることになる"),
)
args = parser.parse_args()

from GPT_SoVITS.TTS_infer_pack.TTS import TTS, TTS_Config  # noqa: E402

print(f"[tts] 加载模型: {os.path.basename(args.gpt_weights)} + {os.path.basename(args.vits_weights)}", flush=True)
print(f"[tts] 参考音频: {args.ref_audio}", flush=True)
t0 = time.time()
config = {
    "custom": {
        "device": "cuda",
        "is_half": True,
        "version": "v2",
        "t2s_weights_path": args.gpt_weights,
        "vits_weights_path": args.vits_weights,
        "bert_base_path": os.path.join(GSV, "GPT_SoVITS", "pretrained_models", "chinese-roberta-wwm-ext-large"),
        "cnhuhbert_base_path": os.path.join(GSV, "GPT_SoVITS", "pretrained_models", "chinese-hubert-base"),
    }
}
tts = TTS(TTS_Config(config))
print(f"[tts] 模型就绪，用时 {time.time() - t0:.1f}s", flush=True)

lock = threading.Lock()


def synth(text):
    """合成一句，返回 wav 字节。"""
    params = {
        "text": text,
        "text_lang": "ja",
        "ref_audio_path": args.ref_audio,
        "prompt_text": args.ref_text,
        "prompt_lang": "ja",
        "top_k": 15,
        "top_p": 1,
        "temperature": 1,
        "text_split_method": "cut1",
        "batch_size": 1,
        "speed_factor": 1.0,
        "fragment_interval": 0.3,
        "seed": 1234,
        "parallel_infer": True,
        "repetition_penalty": 1.35,
    }
    with lock:
        chunks = []
        sr = 32000
        for sr_i, audio in tts.run(params):
            sr = sr_i
            chunks.append(audio)
    audio = np.concatenate(chunks)
    buf = io.BytesIO()
    sf.write(buf, audio, sr, format="WAV", subtype="PCM_16")
    return buf.getvalue(), sr


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *a):  # 精简访问日志
        sys.stdout.write("[tts] " + (fmt % a) + "\n")
        sys.stdout.flush()

    def _send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.startswith("/health"):
            self._send_json(
                200,
                {
                    "ok": True,
                    "gpt": os.path.basename(args.gpt_weights),
                    "vits": os.path.basename(args.vits_weights),
                    "sr": 32000,
                },
            )
            return
        self._send_json(404, {"ok": False, "error": "not found"})

    def do_POST(self):
        if not self.path.startswith("/tts"):
            self._send_json(404, {"ok": False, "error": "not found"})
            return
        try:
            length = int(self.headers.get("content-length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            payload = json.loads(raw.decode("utf-8"))
            text = (payload.get("text") or "").strip()
            if not text:
                self._send_json(400, {"ok": False, "error": "text 为空"})
                return
            t1 = time.time()
            wav, sr = synth(text)
            print(f"[tts] 合成 {len(wav)} 字节 / {sr}Hz / {time.time() - t1:.2f}s: {text[:40]}", flush=True)
            self.send_response(200)
            self.send_header("content-type", "audio/wav")
            self.send_header("content-length", str(len(wav)))
            self.end_headers()
            self.wfile.write(wav)
        except Exception as e:
            traceback.print_exc()
            self._send_json(500, {"ok": False, "error": str(e)})

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("access-control-allow-origin", "*")
        self.send_header("access-control-allow-headers", "content-type")
        self.send_header("access-control-allow-methods", "GET, POST, OPTIONS")
        self.end_headers()


server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
print(f"[tts] 监听 http://127.0.0.1:{args.port}", flush=True)
try:
    server.serve_forever()
except KeyboardInterrupt:
    print("[tts] 退出", flush=True)
    server.shutdown()
