// santa-voice.js — Nicolas's recorded voice (Sound/Voice/LUSH_Santa.mp3, all his lines in one take), played from his head
// as 3D sound: an HRTF panner on the shared Web Audio context (window.Audio3D), so it comes from where he stands and moves
// with him, and the listener follows the player's head (index.html calls Audio3D.update(camera) every frame). Turn away
// from him and he talks behind you.
//
// CUES: for every line, the [start, end] second it takes in the recording. flow.js asks for a line by its key
// (OPENING lines are 'hello' and 'pick'; STAGE_LINES use their own key; the rest are named where santaSay is called).
// To re-record: replace the mp3 and fix the seconds here. A line recorded on its own: [start, end, '<its file>'].
export const VOICE_FILE = 'Sound/Voice/LUSH_Santa.mp3';
export const CUES = {
  hello: [0.00, 5.24],
  pick: [5.69, 10.23],
  pickOne: [10.67, 13.85],
  base: [14.22, 20.41],
  naturals: [20.85, 27.92],
  pound: [0, 4.92, 'Sound/Voice/santa_pound.mp3'],   // re-recorded: 'That’s everything!' from the take above + santa_pound_source.mp3
  pour: [34.76, 40.25],
  press: [40.67, 45.10],
  open: [45.47, 50.26],
  wrapPull: [50.68, 55.44],
  wrap: [55.80, 60.41],
  wrapCover: [60.90, 64.83],
  letter: [65.15, 71.46],
  give: [71.74, 77.21],
  thanks: [77.47, 84.58],
  basin: [85.03, 90.11],
  bye: [90.50, 96.77],
  chimney: [97.18, 100.84],
  door: [101.24, 107.08],
  laugh: [107.31, 109.48],
};
const VOICE_GAIN = 1.6;          // the recording peaks around -4 dB; a little lift so he is clear over the music

export class SantaVoice {
  constructor(url = VOICE_FILE) {
    this.url = url; this.buf = null; this.cur = null; this.vol = 1;
    this.ready = null; this.extra = {};                         // separately recorded lines: file -> AudioBuffer
  }
  get ctx() { return window.Audio3D?.ctx || null; }
  load() {
    return this.ready ||= fetch(this.url).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then(b => this.ctx.decodeAudioData(b)).then(b => (this.buf = b))
      .catch(e => { console.warn('santa voice', e); return null; })
      .then(async b => {                                         // plus the lines recorded on their own (paths beside the main file)
        const files = [...new Set(Object.values(CUES).map(c => c[2]).filter(Boolean))];
        await Promise.all(files.map(f => fetch(new URL(f.replace(/^Sound\/Voice\//, ''), this.url).href).then(r => r.arrayBuffer())
          .then(a => this.ctx.decodeAudioData(a)).then(x => { this.extra[f] = x; }).catch(e => console.warn('santa voice', f, e))));
        return b;
      });
  }
  bufOf(cue) { return cue && (cue[2] ? this.extra[cue[2]] : this.buf); }
  has(key) { return !!this.bufOf(CUES[key]); }
  /** seconds the line takes in the recording (0 if there is no clip for it) */
  length(key) { const c = CUES[key]; return c ? c[1] - c[0] : 0; }
  /** play one line from `pos` (a THREE.Vector3, moved every frame with at()); returns its length in seconds, or 0 */
  play(key, pos, ref = 1.0) {                                  // ref: metres at which it is at full volume
    this.stop();
    const c = this.ctx, cue = CUES[key], buf = this.bufOf(cue); if (!c || !buf) return 0;
    window.Audio3D.resume?.();
    const s = c.createBufferSource(), g = c.createGain(), p = window.Audio3D.panner(ref, 0.9);
    s.buffer = buf; g.gain.value = VOICE_GAIN * this.vol;
    if (pos) window.Audio3D.setPos(p, pos);
    s.connect(g); g.connect(p); p.connect(c.destination);       // (c.destination is the game's sound-effect master)
    const dur = cue[1] - cue[0];
    // a short fade in / out so a cut never clicks
    const t = c.currentTime + 0.02;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(VOICE_GAIN * this.vol, t + 0.03);
    g.gain.setValueAtTime(VOICE_GAIN * this.vol, t + Math.max(0.04, dur - 0.06)); g.gain.linearRampToValueAtTime(0, t + dur);
    s.start(t, cue[0], dur + 0.02);
    const cur = this.cur = { key, s, g, p, t0: t, dur, done: false };
    s.onended = () => { cur.done = true; if (this.cur === cur) this.cur = null; };
    return dur;
  }
  /** seconds into the line playing now (or -1) */
  get time() { return this.cur && this.ctx ? Math.min(this.cur.dur, Math.max(0, this.ctx.currentTime - this.cur.t0)) : -1; }
  get playing() { return !!this.cur && !this.cur.done; }
  at(pos) { if (this.cur && pos) window.Audio3D.setPos(this.cur.p, pos); }
  stop() {
    const k = this.cur; this.cur = null; if (!k) return;
    try { const t = this.ctx.currentTime; k.g.gain.cancelScheduledValues(t); k.g.gain.setValueAtTime(k.g.gain.value, t); k.g.gain.linearRampToValueAtTime(0, t + 0.05); k.s.stop(t + 0.06); } catch (e) {}
  }
}
