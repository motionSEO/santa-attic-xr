"""Generate Santa's voice lines (v2/Sound/Voice/lines/*.mp3 + v2/modules/voice-lines.js).

Kokoro-82M (Apache-2.0, ONNX build: github.com/thewh1teagle/kokoro-onnx releases, model-files-v1.0), voice am_santa blended 70/30 with am_onyx (lower, older).
Each line is cut into sentences, every sentence is spoken on its own, then they are joined with pauses of
different lengths (a longer rest after "Ho ho ho!" / "Ahem!" / "..."), and a soft inhale before a longer sentence.
Then: about 0.9 semitones lower (an older, bigger voice), a little warmth EQ, loudness -16 LUFS, mono mp3 40 kbps.
  python tools/santa_voice.py /path/kokoro-v1.0.onnx /path/voices-v1.0.bin
"""
import json, re, subprocess, sys, os, hashlib, tempfile
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'v2')
OUT = os.path.join(ROOT, 'Sound', 'Voice', 'lines')
SR = 24000
VOICE, SPEED, PITCH = {'am_santa': 0.7, 'am_onyx': 0.3}, 0.9, 0.95   # jolly am_santa, deepened with a little of am_onyx

# every English line Nicolas says, exactly as the game shows it (modules/flow.js). id -> text
LINES = {
  'open1': 'Ho ho ho! Hello there, little fairy! It’s me, Santa.',
  'open2': 'Now then, what feeling would you like to give a child this Christmas? Pick one, and we’ll make a bath bomb full of it!',
  'base': 'Ahem! Let’s begin. Tip the fairy sugar and star dust into the mortar for me.',
  'naturals': 'Ho ho, wonderful! Now let’s gather the natural ingredients from the recipe book, one at a time.',
  'pound': 'That’s everything! Give the mortar five good stirs with the pestle, just like a cauldron. Ho ho!',
  'pour': 'My, what a fine powder! Tip the mortar and pour it into the mold.',
  'press': 'Now press the lid down nice and firm with both hands. Hup!',
  'open': 'Ho ho, here comes the exciting part! Let’s lift the lid.',
  'decorPlace': 'Oh, it needs a little something. Pick up the decoration and place it on top.',
  'decorSprinkle': 'Oh, it needs a little sparkle. Tilt the shaker and sprinkle it on. Ho ho!',
  'wrapPull': 'Ho ho! Here comes the wrapping table. Pick a paper you like and pull it off the roll.',
  'wrap': 'Ooh, lovely paper! Now set the bath bomb on it.',
  'wrapCover': 'Grab the edge of the paper and fold it over, nice and snug.',
  'letter': 'Ahem! How about a letter for a Santa you’ve never met? Press Send when you’re done!',
  'basin': 'Ho ho! Now take the ribbon in both hands and pull. Let’s see what’s inside!',
  'give': 'Ho ho ho! I’ll deliver your gift and letter myself. Hand them over!',
  'receive': 'Thank you kindly! And, ahem… this one is a gift another Santa sent just for you.',
  'farewell': 'Well, I’d best be off. So many gifts to deliver! Merry Christmas, little fairy! Ho ho ho!',
  'chimney': 'Hmm... the chimney would be the quickest way out, wouldn’t it?',
  'door': 'Ho ho ho! No, no… not with this belly. The door it is!',
}
# how a word should sound (spelling only for the speech model; the bubble keeps the real text)
SAY = [(r'’', "'"), (r'…', '...'), (r'\bHup!', 'Hup!'), (r'\bHmm\.\.\.', 'Hmmm...'), (r'\bOoh,', 'Oooh,'), (r'\bAhem!', 'Ahem!')]

def sentences(text):
    t = text
    for a, b in SAY: t = re.sub(a, b, t)
    parts = re.findall(r'.+?(?:\.\.\.|[.!?](?=\s|$))|.+$', t)
    return [p.strip() for p in parts if p.strip()]

def trim(x, thr=0.01, pad=0.03):
    idx = np.where(np.abs(x) > thr)[0]
    if not len(idx): return x
    a, b = max(0, idx[0] - int(pad * SR)), min(len(x), idx[-1] + int(pad * 1.5 * SR))
    return x[a:b]

rng = np.random.default_rng(7)
def inhale(sec=0.32, level=0.035):
    n = int(sec * SR)
    w = np.cumsum(rng.standard_normal(n)); w -= np.convolve(w, np.ones(400) / 400, 'same')   # brown-ish noise, low end removed
    w /= np.abs(w).max() + 1e-9
    k = np.convolve(rng.standard_normal(n), np.ones(6) / 6, 'same'); k /= np.abs(k).max()  # some air on top
    s = 0.7 * w + 0.3 * k
    t = np.linspace(0, 1, n); env = np.sin(np.pi * np.clip(t * 1.15, 0, 1)) ** 1.6
    return (s * env * level).astype(np.float32)

INTERJ = re.compile(r'^(ho ho( ho)?|ahem|hmmm?|oh|hup)\b', re.I)
def deeper(a, ratio):
    # short words ("Ho ho ho!", "Ahem!") come out high and bright from the model: bring them down to a belly laugh
    with tempfile.TemporaryDirectory() as d:
        i, o = os.path.join(d, 'i.wav'), os.path.join(d, 'o.wav'); sf.write(i, a, SR)
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', i, '-af', f'rubberband=pitch={ratio}:formant=preserved', o], check=True)
        return sf.read(o, dtype='float32')[0]

def rest_after(sent):
    s = sent.lower()
    if s.endswith('...'): return 0.55
    if INTERJ.match(s) and len(s) < 12: return 0.38
    if s.endswith('?'): return 0.42
    if s.endswith('!'): return 0.3
    return 0.32

def build(k, text):
    style = sum(k.get_voice_style(v) * w for v, w in VOICE.items())
    out = [np.zeros(int(0.05 * SR), np.float32)]
    ss = sentences(text)
    for i, s in enumerate(ss):
        a, sr = k.create(s, voice=style, speed=SPEED, lang='en-us'); assert sr == SR
        a = trim(a.astype(np.float32))
        if INTERJ.match(s) and len(s) < 12: a = deeper(a, 0.82)
        if i and len(s.split()) >= 5: out.append(inhale(0.3, 0.045))          # breathes in before a longer sentence
        out.append(a)
        if i < len(ss) - 1: out.append(np.zeros(int(rest_after(s) * SR), np.float32))
    out.append(np.zeros(int(0.12 * SR), np.float32))
    return np.concatenate(out)

def main():
    k = Kokoro(sys.argv[1], sys.argv[2])
    os.makedirs(OUT, exist_ok=True)
    meta = {}
    with tempfile.TemporaryDirectory() as tmp:
        for id_, text in LINES.items():
            wav = os.path.join(tmp, id_ + '.wav'); sf.write(wav, build(k, text), SR)
            mp3 = os.path.join(OUT, id_ + '.mp3')
            af = (f'rubberband=pitch={PITCH}:formant=shifted,'
                  'equalizer=f=140:t=q:w=0.9:g=2.5,equalizer=f=3200:t=q:w=1.2:g=-1.5,highpass=f=70,'
                  'loudnorm=I=-16:TP=-1.5:LRA=9')
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-af', af, '-ac', '1', '-ar', '24000',
                            '-c:a', 'libmp3lame', '-b:a', '40k', mp3], check=True)
            d = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp3]))
            meta[text] = {'f': f'Sound/Voice/lines/{id_}.mp3', 'd': round(d, 2)}
            print(f'{id_:14s} {d:5.2f}s {os.path.getsize(mp3)//1024:3d} KB')
    js = ('// generated by tools/santa_voice.py: Nicolas\'s recorded line for each bubble text (file, seconds).\n'
          '// A line whose text is changed in flow.js no longer matches and simply plays without a voice.\n'
          'export const VOICE_LINES = ' + json.dumps(meta, ensure_ascii=False, indent=1) + ';\n')
    open(os.path.join(ROOT, 'modules', 'voice-lines.js'), 'w').write(js)

main()
