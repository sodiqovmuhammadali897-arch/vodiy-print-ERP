# Mix a Reels soundtrack: python3 mix.py voice.mp3 music.mp3|mp4 DUR out.wav 'whoosh@1.0,ding@3.2,boom@14'
# The music ducks under the voice; the voice starts at 0.2 s.
import sys, subprocess, wave
import numpy as np
voice, music, DUR, out = sys.argv[1], sys.argv[2], float(sys.argv[3]), sys.argv[4]
SFX = sys.argv[5] if len(sys.argv) > 5 else ""
SR = 44100; N = int(SR * DUR); rng = np.random.default_rng(7)

def load(path, ch):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", str(ch), "-ar", str(SR), "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, ch).copy()

m = load(music, 2)
bg = m[-N:] if len(m) >= N else np.vstack([m, np.zeros((N - len(m), 2), np.float32)])  # take the end, so it finishes naturally
vo = load(voice, 1); v = np.zeros((N, 1), np.float32); s = int(.2 * SR); e = min(N, s + len(vo)); v[s:e] = vo[:e - s]
win = int(.05 * SR); env = np.sqrt(np.convolve(v[:, 0] ** 2, np.ones(win) / win, "same"))
talk = np.clip(env / 0.03, 0, 1); sm = int(.25 * SR); talk = np.convolve(talk, np.ones(sm) / sm, "same")
gain = (0.85 - 0.62 * np.clip(talk * 1.4, 0, 1))[:, None]
fade = np.ones(N); a = int(.3 * SR); fade[:a] = np.linspace(0, 1, a); b = int(.6 * SR); fade[-b:] = np.linspace(1, 0, b)
mix = bg * gain * fade[:, None] + v * 1.35

def t_(d): return np.arange(int(d * SR)) / SR
def whoosh():
    t = t_(.35); x = np.convolve(rng.standard_normal(len(t)), np.ones(30) / 30, "same"); return x * np.sin(np.pi * t / .35) ** 2 * .7
def ding():
    t = t_(.6); return (np.sin(2 * np.pi * 1760 * t) + .5 * np.sin(2 * np.pi * 2640 * t)) * np.exp(-t * 8) * .18
def boom():
    t = t_(.8); return np.sin(2 * np.pi * (70 * t - 22 * t * t)) * np.exp(-t * 5) * .6
def click():
    t = t_(.12); return rng.standard_normal(len(t)) * np.exp(-t * 110) * .5
def glitch():
    t = t_(.25); return np.sign(np.sin(2 * np.pi * 220 * t * (1 + 3 * t))) * (rng.random(len(t)) > .4) * np.exp(-t * 7) * .22
for item in filter(None, SFX.split(",")):
    name, at = item.split("@"); sig = globals()[name]().astype(np.float32)
    i = int(float(at) * SR); j = min(N, i + len(sig)); mix[i:j] += sig[:j - i, None]
mix = np.clip(mix, -1, 1)
with wave.open(out, "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype(np.int16).tobytes())
