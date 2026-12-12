// Tiny WebAudio synth. No files, no network: every sound is oscillators and
// filtered noise. The AudioContext is created only after a user gesture.

export function createAudio() {
  let ctx = null;
  let master = null;
  let muted = false;
  let noiseBuffer = null;

  function ensure() {
    if (typeof window === 'undefined') return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.55;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function now() {
    return ctx ? ctx.currentTime : 0;
  }

  function envGain(peak, attack, decay, startAt) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, startAt);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), startAt + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, startAt + attack + decay);
    return g;
  }

  /** A pitched blip. */
  function tone({ freq = 440, dur = 0.2, type = 'sine', gain = 0.12, slide = 0, delay = 0, attack = 0.008 }) {
    const c = ensure();
    if (!c || muted) return;
    const start = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = envGain(gain, attack, dur, start);
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), start + dur);
    osc.connect(g).connect(master);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }

  function getNoise() {
    if (!noiseBuffer) {
      const length = Math.floor(ctx.sampleRate * 0.5);
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    return noiseBuffer;
  }

  /** Filtered noise, for steps and airy sparkles. */
  function noise({ dur = 0.12, gain = 0.05, freq = 700, q = 0.8, type = 'bandpass', delay = 0 }) {
    const c = ensure();
    if (!c || muted) return;
    const start = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = getNoise();
    const filter = c.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = envGain(gain, 0.004, dur, start);
    src.connect(filter).connect(g).connect(master);
    src.start(start);
    src.stop(start + dur + 0.05);
  }

  const api = {
    ensure,
    get muted() {
      return muted;
    },
    setMuted(value) {
      muted = !!value;
      if (master) master.gain.setTargetAtTime(muted ? 0 : 0.55, ctx.currentTime, 0.02);
    },
    toggleMuted() {
      api.setMuted(!muted);
      if (!muted) api.click();
      return muted;
    },
    click() {
      tone({ freq: 620, dur: 0.07, type: 'triangle', gain: 0.05, slide: 160 });
    },
    /** Soft footfall: a low body plus a brush of stone. */
    step(alternate = false) {
      const base = alternate ? 82 : 96;
      tone({ freq: base, dur: 0.13, type: 'sine', gain: 0.055, slide: -22 });
      noise({ dur: 0.075, gain: 0.018, freq: 480, q: 0.6 });
    },
    bump() {
      tone({ freq: 130, dur: 0.09, type: 'square', gain: 0.025, slide: -40 });
    },
    shard() {
      const notes = [880, 1174.66, 1567.98];
      notes.forEach((f, i) => {
        tone({ freq: f, dur: 0.5 - i * 0.07, type: 'sine', gain: 0.09, delay: i * 0.045 });
        tone({ freq: f * 2, dur: 0.32, type: 'triangle', gain: 0.025, delay: i * 0.045 });
      });
      noise({ dur: 0.3, gain: 0.018, freq: 3200, q: 1.2, delay: 0.02 });
    },
    unlock() {
      const notes = [261.63, 329.63, 392.0, 523.25, 659.25, 783.99];
      notes.forEach((f, i) => {
        tone({ freq: f, dur: 0.75, type: 'triangle', gain: 0.07, delay: i * 0.075 });
        tone({ freq: f * 2, dur: 0.5, type: 'sine', gain: 0.025, delay: i * 0.075 + 0.02 });
      });
      noise({ dur: 0.9, gain: 0.02, freq: 1800, q: 0.5, delay: 0.2 });
    },
    win() {
      const melody = [
        [523.25, 0],
        [659.25, 0.12],
        [783.99, 0.24],
        [1046.5, 0.4],
        [783.99, 0.62],
        [1046.5, 0.74],
        [1318.5, 0.92],
      ];
      for (const [f, delay] of melody) {
        tone({ freq: f, dur: 0.7, type: 'triangle', gain: 0.08, delay });
        tone({ freq: f * 2, dur: 0.4, type: 'sine', gain: 0.02, delay });
      }
      const chord = [523.25, 659.25, 783.99, 1046.5];
      for (const f of chord) tone({ freq: f, dur: 1.6, type: 'sine', gain: 0.035, delay: 1.05 });
    },
    sealed() {
      tone({ freq: 196, dur: 0.3, type: 'sine', gain: 0.055, slide: -30 });
      tone({ freq: 146.8, dur: 0.4, type: 'triangle', gain: 0.03, slide: -20, delay: 0.06 });
    },
  };

  return api;
}
