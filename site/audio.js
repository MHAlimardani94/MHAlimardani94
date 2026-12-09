// Procedural audio system — engine, launch, explosion, alarm, wind (no external files)
export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.musicOn = false;
    this.musicElement = null;
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = 0.8;
    this.master.connect(c.destination);

    // ---- noise buffer (shared) ----
    const len = c.sampleRate * 2;
    this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // ---- engine loop ----
    this.engGain = c.createGain(); this.engGain.gain.value = 0;
    const engFilter = c.createBiquadFilter();
    engFilter.type = 'lowpass'; engFilter.frequency.value = 900; engFilter.Q.value = 2;

    this.osc1 = c.createOscillator(); this.osc1.type = 'sawtooth'; this.osc1.frequency.value = 82;
    this.osc2 = c.createOscillator(); this.osc2.type = 'square';   this.osc2.frequency.value = 55;
    const oscGain = c.createGain(); oscGain.gain.value = 0.35;

    const engNoise = c.createBufferSource();
    engNoise.buffer = this.noiseBuf; engNoise.loop = true;
    const nGain = c.createGain(); nGain.gain.value = 0.25;

    this.osc1.connect(oscGain); this.osc2.connect(oscGain);
    engNoise.connect(nGain);
    oscGain.connect(engFilter); nGain.connect(engFilter);
    engFilter.connect(this.engGain); this.engGain.connect(this.master);
    this.osc1.start(); this.osc2.start(); engNoise.start();
    this.engFilter = engFilter;

    // ---- wind loop ----
    this.windGain = c.createGain(); this.windGain.gain.value = 0;
    const wf = c.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 400; wf.Q.value = 0.6;
    const wn = c.createBufferSource(); wn.buffer = this.noiseBuf; wn.loop = true;
    wn.connect(wf); wf.connect(this.windGain); this.windGain.connect(this.master);
    wn.start();

    // ---- pulsing alarm loop (off by default) ----
    this.alarmGain = c.createGain(); this.alarmGain.gain.value = 0;
    const ao = c.createOscillator(); ao.type = 'square'; ao.frequency.value = 780;
    ao.connect(this.alarmGain); this.alarmGain.connect(this.master); ao.start();
    const lfo = c.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 3.6;
    const lfoGain = c.createGain(); lfoGain.gain.value = 0;
    lfo.connect(lfoGain); lfoGain.connect(this.alarmGain.gain); lfo.start();
    this.alarmOsc = ao;
    this.alarmLfoGain = lfoGain;
    this.enabled = true;
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }

  setEngine(level, pitch) { // level 0..1, pitch 0.6..1.4
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    this.engGain.gain.setTargetAtTime(0.16 * level, t, 0.15);
    this.osc1.frequency.setTargetAtTime(82 * pitch, t, 0.2);
    this.osc2.frequency.setTargetAtTime(55 * pitch, t, 0.2);
    this.engFilter.frequency.setTargetAtTime(600 + 600 * pitch, t, 0.3);
  }

  setWind(level) {
    if (!this.enabled) return;
    this.windGain.gain.setTargetAtTime(0.09 * level, this.ctx.currentTime, 0.4);
  }

  setAlarm(on) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    this.alarmGain.gain.setTargetAtTime(on ? 0.05 : 0, t, 0.05);
    this.alarmLfoGain.gain.setTargetAtTime(on ? 0.028 : 0, t, 0.05);
  }

  launchWhoosh() {
    if (!this.enabled) return;
    const c = this.ctx, t = c.currentTime;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(2200, t + 0.5);
    f.frequency.exponentialRampToValueAtTime(500, t + 1.6);
    const g = c.createGain();
    g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.8);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 2);
    // rocket booster
    const o = c.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(60, t + 1.4);
    const og = c.createGain();
    og.gain.setValueAtTime(0.001, t); og.gain.exponentialRampToValueAtTime(0.22, t + 0.2);
    og.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
    o.connect(og); og.connect(this.master); o.start(t); o.stop(t + 1.7);
  }

  boom(dist = 0, big = false) {
    if (!this.enabled) return;
    const c = this.ctx, t = c.currentTime;
    const atten = Math.max(0.05, 1 - dist / 2200);
    const dur = big ? 2.6 : 1.8;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(big ? 900 : 600, t);
    f.frequency.exponentialRampToValueAtTime(60, t + dur);
    const g = c.createGain();
    const amp = (big ? 0.9 : 0.6) * atten;
    g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(amp, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur + 0.2);
    // low thump
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(28, t + 1.2);
    const og = c.createGain();
    og.gain.setValueAtTime(amp, t); og.gain.exponentialRampToValueAtTime(0.001, t + 1.3);
    o.connect(og); og.connect(this.master); o.start(t); o.stop(t + 1.4);
  }

  missileLaunch(dist = 500) {
    if (!this.enabled) return;
    const c = this.ctx, t = c.currentTime;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 900;
    const g = c.createGain();
    const a = Math.max(0.05, 0.5 - dist / 4000);
    g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(a, t + 0.1);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 1.4);
  }

  jetFlyby(dist = 800) { // F-18 passing overhead
    if (!this.enabled) return;
    const c = this.ctx, t = c.currentTime;
    const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.5;
    f.frequency.setValueAtTime(240, t);
    f.frequency.exponentialRampToValueAtTime(950, t + 1.6);
    f.frequency.exponentialRampToValueAtTime(160, t + 4.4);
    const g = c.createGain();
    const a = Math.max(0.04, 0.38 - dist / 7000);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(a, t + 0.8);
    g.gain.setValueAtTime(a, t + 2.8);
    g.gain.exponentialRampToValueAtTime(0.001, t + 4.6);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 4.7);
  }

  cramRattle(dist = 500) { // C-RAM rapid-fire rattle
    if (!this.enabled) return;
    const c = this.ctx, t = c.currentTime;
    const atten = Math.max(0.08, 1 - dist / 1400);
    const src = c.createBufferSource(); src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 190; f.Q.value = 1.0;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    for (let i = 0; i < 6; i++) {
      const tt = t + i * 0.055;
      g.gain.setValueAtTime(0.32 * atten, tt);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.05);
    }
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 0.45);
    // high-rate whine
    const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 95;
    const og = c.createGain();
    og.gain.setValueAtTime(0.05 * atten, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.connect(og); og.connect(this.master); o.start(t); o.stop(t + 0.42);
  }

  click() {
    if (!this.enabled) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 1400;
    const g = c.createGain();
    g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.06);
  }

  beacon() { // soft target-lock beep
    if (!this.enabled) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = 1150;
    const g = c.createGain();
    g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.14);
  }

  // ---------- briefing soundtrack (user-supplied audio) ----------
  startMusic() {
    if (!this.enabled || this.musicOn) return;
    this.musicOn = true;
    // Keep the original source quality on desktop. Touch/narrow devices receive
    // the lighter 128 kbps stereo encode; both remain standard browser MP3.
    const mobilePlayback = typeof window.matchMedia === 'function'
      && window.matchMedia('(max-width: 700px), (pointer: coarse)').matches;
    const musicPath = mobilePlayback
      ? './assets/mission-theme-mobile.mp3'
      : './assets/mission-theme-desktop.mp3';
    const music = new Audio(musicPath);
    music.preload = 'auto';
    music.loop = true;
    music.volume = 0.62;
    music.playsInline = true;
    this.musicElement = music;
    music.addEventListener('error', () => {
      console.warn('Mission soundtrack file is missing or could not be decoded:', musicPath);
    }, { once: true });

    const playRequest = music.play();
    if (playRequest && typeof playRequest.catch === 'function') {
      playRequest.catch(error => {
        this.musicOn = false;
        this.musicElement = null;
        console.warn('Mission soundtrack could not start:', error);
      });
    }
  }

  stopMusic() {
    this.musicOn = false;
    if (!this.musicElement) return;
    this.musicElement.pause();
    try { this.musicElement.currentTime = 0; } catch {}
    this.musicElement.src = '';
    this.musicElement.load();
    this.musicElement = null;
  }
}
