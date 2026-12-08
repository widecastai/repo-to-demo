#!/usr/bin/env python3
"""tts_server.py: a small local TTS server for repo-to-demo, on VoxCPM2 (OpenBMB, Apache-2.0).

Started by `node scripts/setup-tts.mjs --start` inside its own venv. Speaks the same HTTP shape narrate.mjs uses for
any TTS server:

  GET  /tts/health                    {"ok": true, "engine": "voxcpm2", "device": "...", "voices": [...]}
  POST /tts  {text, voice, lang, seed, format: "wav"}  ->  audio/wav

Voices are synthetic, never cloned from a person. A voice is a short description ("a clear, warm narrator"). The
first time a voice is used in a language, the engine designs it from that description and keeps the result as an
anchor clip; every later line uses the anchor as its reference, so all lines of a film sound like the same speaker.
Built-in names: "default" (warm, clear narrator), "female", "male". Any other value is used as a description.
Anchors live in ~/.cache/repo-to-demo/tts/voices/ and can be deleted to redesign a voice.
"""
import hashlib, io, json, os, random, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOME = os.path.expanduser(os.environ.get("REPO_TO_DEMO_TTS_HOME", "~/.cache/repo-to-demo/tts"))
VOICES = os.path.join(HOME, "voices")
PORT = int(os.environ.get("REPO_TO_DEMO_TTS_PORT", "7317"))
MODEL = os.environ.get("REPO_TO_DEMO_TTS_MODEL", "openbmb/VoxCPM2")
os.makedirs(VOICES, exist_ok=True)

PRESETS = {
    "default": "A clear, warm and friendly narrator voice, natural pace, studio quality",
    "female": "A clear, bright young female narrator voice, natural pace, studio quality",
    "male": "A clear, calm male narrator voice, natural pace, studio quality",
}
ANCHOR_TEXT = {
    "vi": "Xin chào, mình sẽ hướng dẫn bạn từng bước một, thật đơn giản và nhanh chóng.",
    "en": "Hi there, I will walk you through it step by step, simple and quick.",
}

import numpy as np
import soundfile as sf
import torch
from voxcpm import VoxCPM

device = os.environ.get("REPO_TO_DEMO_TTS_DEVICE") or None
print(f"loading {MODEL} ...", file=sys.stderr, flush=True)
t0 = time.time()
model = VoxCPM.from_pretrained(MODEL, load_denoiser=False, optimize=False, device=device)
SR = model.tts_model.sample_rate
DEVICE = str(getattr(model.tts_model, "device", device or "auto"))
print(f"ready in {time.time() - t0:.0f} s on {DEVICE}, {SR} Hz, port {PORT}", file=sys.stderr, flush=True)
lock = threading.Lock()


def seed_all(seed):
    random.seed(seed); np.random.seed(seed); torch.manual_seed(seed)


def guess_lang(text):
    vi = "ăâđêôơưàáạảãằắặẳẵầấậẩẫèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ"
    return "vi" if any(c in vi for c in text.lower()) else "en"


def anchor(voice, lang):
    desc = PRESETS.get(voice or "default", voice)
    key = hashlib.sha1(f"{desc}|{lang}|{MODEL}".encode()).hexdigest()[:12]
    path = os.path.join(VOICES, f"{(voice or 'default') if voice in PRESETS or not voice else 'custom'}-{lang}-{key}.wav")
    if not os.path.exists(path):
        seed_all(1234)
        wav = model.generate(text=f"({desc}){ANCHOR_TEXT.get(lang, ANCHOR_TEXT['en'])}", cfg_value=2.0, inference_timesteps=10)
        sf.write(path, wav, SR)
        print(f"designed voice {voice or 'default'} ({lang}) -> {path}", file=sys.stderr, flush=True)
    return path


def speak(text, voice, lang, seed):
    lang = lang or guess_lang(text)
    ref = anchor(voice, lang)
    seed_all(int(seed or 0))
    return model.generate(text=text, reference_wav_path=ref, cfg_value=2.0, inference_timesteps=10)


class H(BaseHTTPRequestHandler):
    def _send(self, code, body, ctype="application/json", extra=None):
        self.send_response(code); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(body)))
        for k, v in (extra or {}).items(): self.send_header(k, v)
        self.end_headers(); self.wfile.write(body)

    def do_GET(self):
        if self.path.rstrip("/") in ("/tts/health", "/health"):
            return self._send(200, json.dumps({"ok": True, "engine": "voxcpm2", "model": MODEL, "device": DEVICE,
                                               "voices": list(PRESETS)}).encode())
        self._send(404, b'{"detail":"not found"}')

    def do_POST(self):
        if self.path.rstrip("/") != "/tts":
            return self._send(404, b'{"detail":"not found"}')
        try:
            req = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            text = (req.get("text") or "").strip()
            if not text:
                return self._send(400, b'{"detail":"text is empty"}')
            t = time.time()
            with lock:   # one generation at a time: the model is not re-entrant
                wav = speak(text, req.get("voice"), req.get("lang"), req.get("seed", 0))
            buf = io.BytesIO(); sf.write(buf, wav, SR, format="WAV")
            self._send(200, buf.getvalue(), "audio/wav", {"X-Seconds": f"{time.time() - t:.1f}", "X-Duration": f"{len(wav) / SR:.2f}"})
        except Exception as e:
            self._send(500, json.dumps({"detail": f"{type(e).__name__}: {e}"}).encode())

    def log_message(self, fmt, *a):
        print(f"{self.address_string()} {fmt % a}", file=sys.stderr, flush=True)


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
