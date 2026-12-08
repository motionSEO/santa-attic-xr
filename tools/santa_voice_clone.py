"""Santa's voice lines, v3: a heavier, deeper Nicolas, cloned from his own recording (Sound/Voice/santa_voice1.mp3).

Pocket TTS (Kyutai, CC-BY-4.0 weights; ONNX via sherpa-onnx: github.com/k2-fsa/sherpa-onnx releases
'tts-models/sherpa-onnx-pocket-tts-int8-2026-01-26') speaks each line in the voice of the first 12 s of that recording.
The reference recording is first made deeper and bigger (pitch x0.85 with the formants moved too), and the model speaks
as that voice: the depth comes out of the model itself, so the result has none of v1's pitch-shifting artefacts.
"Ho ho ho!" comes from tools/laughs (see laughs() below) and is joined to the rest of the line. No pitch shifting of the output.
Every line is generated several times; each take is transcribed (Whisper base.en) and compared with the reference voice
(WeSpeaker embedding), and the best take that says exactly the line wins. Then: a little warmth EQ, -16 LUFS, mono mp3 48 kbps.
  python tools/santa_voice_clone.py <models dir>   (pocket tts, whisper base.en, wespeaker_en_voxceleb_resnet34_LM.onnx)
"""
import json, os, re, subprocess, sys, tempfile
import numpy as np, soundfile as sf, sherpa_onnx as so

M = sys.argv[1].rstrip('/') + '/'
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'v2')
OUT = os.path.join(ROOT, 'Sound', 'Voice', 'lines')
REF = os.path.join(ROOT, 'Sound', 'Voice', 'santa_voice1.mp3')
REF_TEXT = "Hi, I'm Santa. This year, let's make Christmas a little special. Pick a feeling you want to send to a stranger. Grab the fairy sugar and star dust first, then gather the rest."
TAKES = int(os.environ.get('TAKES', 8))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from santa_voice_lines import LINES

def ff(src, sr, extra=()):
    return np.frombuffer(subprocess.check_output(['ffmpeg', '-loglevel', 'error', *extra, '-i', src, '-ac', '1', '-ar', str(sr), '-f', 'f32le', '-']), np.float32)

P = M + 'sherpa-onnx-pocket-tts-int8-2026-01-26/'
tts = so.OfflineTts(so.OfflineTtsConfig(model=so.OfflineTtsModelConfig(pocket=so.OfflineTtsPocketModelConfig(
    lm_flow=P + 'lm_flow.int8.onnx', lm_main=P + 'lm_main.int8.onnx', encoder=P + 'encoder.onnx', decoder=P + 'decoder.int8.onnx',
    text_conditioner=P + 'text_conditioner.onnx', vocab_json=P + 'vocab.json', token_scores_json=P + 'token_scores.json'), num_threads=4)))
W = M + 'sherpa-onnx-whisper-base.en/'
asr = so.OfflineRecognizer.from_whisper(encoder=W + 'base.en-encoder.int8.onnx', decoder=W + 'base.en-decoder.int8.onnx', tokens=W + 'base.en-tokens.txt', num_threads=4)
spk = so.SpeakerEmbeddingExtractor(so.SpeakerEmbeddingExtractorConfig(model=M + 'wespeaker_en_voxceleb_resnet34_LM.onnx', num_threads=4))

def emb(x16):
    s = spk.create_stream(); s.accept_waveform(16000, x16); s.input_finished(); e = np.array(spk.compute(s)); return e / np.linalg.norm(e)
def heard(x16):
    s = asr.create_stream(); s.accept_waveform(16000, x16); asr.decode_stream(s); return s.result.text
def words(t):
    t = t.lower().replace('’', "'").replace('…', ' ').replace('5', 'five')
    w = re.sub(r"[^a-z' ]", ' ', t).split()
    # little sounds the recogniser writes any which way ("Ahem" -> "Um", "Ooh" -> "Boo", the laugh as "Oh ho"): not counted
    return [x for x in w if x not in ('oh', 'ho', 'hoh', 'ahem', 'um', 'uh', 'ah', 'hmm', 'hmmm', 'hm', 'hup', 'ooh', 'oooh', 'boo', 'whoa', 'come', 'i')] if True else []
def wer(a, b):
    d = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        p, d[0] = d[0], i
        for j in range(1, len(b) + 1): p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] != b[j - 1]))
    return d[len(b)] / max(1, len(a))

DEEPEN = 'rubberband=pitch=0.85:formant=shifted'
def ffa(src, sr, af, extra=()):
    return np.frombuffer(subprocess.check_output(['ffmpeg', '-loglevel', 'error', *extra, '-i', src, '-af', af, '-ac', '1', '-ar', str(sr), '-f', 'f32le', '-']), np.float32)
ref24 = ffa(REF, 24000, DEEPEN, ['-t', '12.3']); ref_e = emb(ffa(REF, 16000, DEEPEN))
import librosa
def f0(x16):
    f = librosa.yin(x16, fmin=60, fmax=400, sr=16000, frame_length=1024, hop_length=256)
    r = librosa.feature.rms(y=x16, frame_length=1024, hop_length=256)[0][:len(f)]
    f = f[r > 0.25 * r.max()]; return float(np.median(f)) if len(f) else 999.0
# spelling hints for words the model tends to swallow (only what it reads; the bubble keeps the real text)
HINTS = [('Tilt the shaker', 'Now, tilt the shaker'), ('Press Send', 'Press the Send button'), ('Hand them over!', 'Hand them over to me!'),
         ('Now press the lid', 'Now then, press the lid'), ('Tip the', 'Now, tip the')]
def speak(text):
    t = text.replace('’', "'").replace('…', '...')
    for a, b in HINTS: t = t.replace(a, b)
    return t

def gen(text):
    g = so.GenerationConfig(); g.reference_audio = ref24; g.reference_sample_rate = 24000; g.reference_text = REF_TEXT
    a = tts.generate(text, g); return np.array(a.samples, np.float32), a.sample_rate

def trim(x, sr, thr=0.02):
    i = np.where(np.abs(x) > thr * np.abs(x).max())[0]
    return x[max(0, i[0] - int(0.03 * sr)): i[-1] + int(0.06 * sr)] if len(i) else x

TEMPO = 0.9                    # a little slower than the model speaks (time only, the pitch stays)
def slower(x, sr):
    with tempfile.TemporaryDirectory() as d:
        i, o = os.path.join(d, 'i.wav'), os.path.join(d, 'o.wav'); sf.write(i, x, sr)
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', i, '-af', f'rubberband=tempo={TEMPO}:window=long', o], check=True)
        return sf.read(o, dtype='float32')[0]

def sentences(text):
    # whole sentences; a bare "Ahem!" / "Hup!" stays with its neighbour (said alone it comes out garbled)
    raw = [p.strip() for p in re.findall(r'.+?(?:(?:\.\.\.|…)(?=\s+[A-Z]|$)|[.!?](?=\s|$))|.+$', text) if p.strip()]   # "no, no… not" stays one
    out = []
    for p in raw:
        if out and len(words(p)) < (3 if 'thump' in p.lower() else 2): out[-1] += ' ' + p   # ("Thump, thump!" alone gets lost)
        elif out and len(words(out[-1])) < 2: out[-1] += ' ' + p
        else: out.append(p)
    return out

def rest_after(sent):
    if sent.endswith(('...', '…')): return 0.8
    if sent.endswith('?'): return 0.7
    return 0.6

LAUGH = re.compile(r"^(Ho ho(?: ho)?)[!,]\s*|\s*(Ho ho(?: ho)?)!$")
_laughs = []
def laughs(n):
    # Pocket TTS can't laugh: its "Ho ho ho" comes out high and mumbled. So the belly laughs in tools/laughs were put
    # together from single deep "Ho." syllables the model said (~100 Hz), strong-softer-longest, 0.13 s apart.
    # Every laugh in the game is one of them (a full "Ho ho ho", also where the line says "Ho ho").
    if not _laughs:
        d = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'laughs')
        for f in sorted(os.listdir(d)):
            x, sr = sf.read(os.path.join(d, f), dtype='float32'); _laughs.append((0, x, sr))
    return _laughs

def best_take(text):
    m = LAUGH.search(text)
    if m:                                                   # the laugh on its own + the rest of the line
        lead = m.start() == 0; n = (m.group(1) or m.group(2)).count('o ') + 1
        rest = (text[m.end():] if lead else text[:m.start()]).strip()
        L = laughs(n); lx, lsr = L[len(text) % len(L)][1:]
        score, x, sr, e, h = best_take(rest)
        if len(sentences(rest)) == 1: x = slower(trim(x, sr), sr)
        gap = np.zeros(int(0.5 * sr), np.float32)
        x = np.concatenate([lx, gap, trim(x, sr)] if lead else [trim(x, sr), gap, lx])
        return score, x, sr, e, h
    parts = sentences(text)
    if len(parts) > 1:                                      # sentence by sentence, with a rest between them
        out, es, hs, sc = [], [], [], 0
        for i, p in enumerate(parts):
            score, x, sr, e, h = best_take(p); x = slower(trim(x, sr), sr)
            out.append(x); es.append(e); hs.append(h); sc += score
            if i < len(parts) - 1: out.append(np.zeros(int(rest_after(p) * sr), np.float32))
        return sc, np.concatenate(out), sr, max(es), float(np.mean(hs))
    best = None
    for k in range(TAKES):
        x, sr = gen(speak(text)); x16 = librosa_resample(x, sr)
        e, h = wer(words(speak(text)), words(heard(x16))), float(emb(x16) @ ref_e)
        rate = len(words(speak(text)) or [1]) / max(0.3, len(trim(x, sr)) / sr)
        score = h - 4 * e - 0.006 * max(0.0, f0(x16) - 115) - 0.08 * max(0.0, rate - 2.3)   # + the unhurried takes       # right words first, then the deeper, more like the (deepened) reference
        if best is None or score > best[0]: best = (score, x, sr, e, h)
        if e == 0 and h > 0.5 and k >= 5: break
    return best

def librosa_resample(x, sr):
    with tempfile.NamedTemporaryFile(suffix='.wav') as f:
        sf.write(f.name, x, sr); return ff(f.name, 16000)

def check(mp3, text):   # the finished file, heard again
    x = ff(mp3, 16000); return wer(words(speak(text)), words(heard(x))), float(emb(x) @ ref_e)

def main():
    os.makedirs(OUT, exist_ok=True); meta = {}
    only = [x for x in os.environ.get('ONLY', '').split(',') if x]      # remake just these lines, keep the others
    if only:
        src = open(os.path.join(ROOT, 'modules', 'voice-lines.js')).read(); meta = json.loads(src[src.index('{'):src.rindex('}') + 1])
    with tempfile.TemporaryDirectory() as tmp:
        for id_, text in LINES.items():
            if only and id_ not in only: continue
            score, x, sr, e, h = best_take(text)
            if not LAUGH.search(text) and len(sentences(text)) == 1: x = slower(trim(x, sr), sr)
            wav = os.path.join(tmp, id_ + '.wav'); sf.write(wav, np.concatenate([np.zeros(int(0.05 * sr), np.float32), x]), sr)
            mp3 = os.path.join(OUT, id_ + '.mp3')
            af = ('highpass=f=60,equalizer=f=160:t=q:w=1:g=1.5,'
                  'apad=pad_dur=0.12,loudnorm=I=-16:TP=-1.5:LRA=11')
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-af', af, '-ac', '1', '-ar', '24000', '-c:a', 'libmp3lame', '-b:a', '48k', mp3], check=True)
            d = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp3]))
            meta[text] = {'f': f'Sound/Voice/lines/{id_}.mp3', 'd': round(d, 2)}
            e2, h2 = check(mp3, text)
            print(f'{id_:14s} {d:5.2f}s {os.path.getsize(mp3)//1024:3d} KB  wer={e:.2f}/{e2:.2f} sim={h:.2f}', flush=True)
    js = ('// generated by tools/santa_voice_clone.py: Nicolas\'s recorded line for each bubble text (file, seconds).\n'
          '// A line whose text is changed in flow.js no longer matches and simply plays without a voice.\n'
          'export const VOICE_LINES = ' + json.dumps(meta, ensure_ascii=False, indent=1) + ';\n')
    open(os.path.join(ROOT, 'modules', 'voice-lines.js'), 'w').write(js)

main()
