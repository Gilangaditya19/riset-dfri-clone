let audioCtx = null;
let cachedBuffer = null;
let isMuted = false;
let volume = 0.7;

const TAU = Math.PI * 2;

const clamp = (val, min, max) => Math.min(max, Math.max(min, val));
const db = (v) => Math.pow(10, v / 20);

function getAudioContext() {
  if (!audioCtx && typeof window !== 'undefined') {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass({ latencyHint: 'interactive' });
    }
  }
  return audioCtx;
}

function buildImpulse(ctx, decay = 1.0, predelay = 0.01, damp = 5500, seed = 81) {
  const rate = ctx.sampleRate;
  const length = Math.ceil((decay * 1.15 + predelay) * rate);
  const buffer = ctx.createBuffer(2, length, rate);
  const taps = [0.0071, 0.0113, 0.0167, 0.0229, 0.0311, 0.0373];

  let state = seed >>> 0 || 1;
  const nextRand = () => {
    state = (state + 1831565813) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let low = 0;
    let energy = 0;
    for (let i = 0; i < length; i++) {
      const time = i / rate - predelay;
      if (time < 0) continue;
      const cutoff = damp * Math.pow(0.18, time / decay) + 300;
      const a = 1 - Math.exp((-TAU * cutoff) / rate);
      low += a * (nextRand() * 2 - 1 - low);
      const swell = Math.min(1, time / 0.004);
      const val = low * Math.exp((-6.9 * time) / decay) * swell;
      data[i] = val;
      energy += val * val;
    }
    taps.forEach((tap, idx) => {
      const at = Math.round((predelay + tap * (ch ? 1.13 : 1)) * rate);
      if (at < length) {
        data[at] += (0.5 - idx * 0.06) * Math.sqrt(energy / length) * 3;
      }
    });
    let total = 0;
    for (let i = 0; i < length; i++) total += data[i] * data[i];
    const scale = 1 / Math.sqrt(Math.max(total, 1e-12));
    for (let i = 0; i < length; i++) data[i] *= scale;
  }
  return buffer;
}

async function renderDawnBuffer() {
  if (typeof window === 'undefined') return null;

  const rate = 48000;
  const duration = 1.25;
  const length = Math.ceil(duration * rate);

  const OfflineContextClass = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OfflineContextClass) return null;

  const ctx = new OfflineContextClass(2, length, rate);
  const bus = ctx.createGain();

  const l1Osc = ctx.createOscillator();
  l1Osc.type = 'triangle';
  l1Osc.frequency.setValueAtTime(392, 0);
  l1Osc.frequency.exponentialRampToValueAtTime(523.25, 0.3);

  const l1Filter = ctx.createBiquadFilter();
  l1Filter.type = 'lowpass';
  l1Filter.Q.value = 0.6;
  l1Filter.frequency.setValueAtTime(900, 0);
  l1Filter.frequency.exponentialRampToValueAtTime(4500, 0.35);

  const l1Gain = ctx.createGain();
  l1Gain.gain.setValueAtTime(0.0001, 0);
  l1Gain.gain.exponentialRampToValueAtTime(1.0, 0.12);
  l1Gain.gain.exponentialRampToValueAtTime(0.0001, 0.72);

  l1Osc.connect(l1Filter);
  l1Filter.connect(l1Gain);
  l1Gain.connect(bus);

  l1Osc.start(0);
  l1Osc.stop(0.75);

  const l2Osc = ctx.createOscillator();
  l2Osc.type = 'sine';
  l2Osc.frequency.setValueAtTime(587.33, 0);
  l2Osc.frequency.exponentialRampToValueAtTime(783.99, 0.3);

  const l2Gain = ctx.createGain();
  const l2TargetGain = db(-9);
  l2Gain.gain.setValueAtTime(0.0001, 0);
  l2Gain.gain.exponentialRampToValueAtTime(l2TargetGain, 0.14);
  l2Gain.gain.exponentialRampToValueAtTime(0.0001, 0.69);

  l2Osc.connect(l2Gain);
  l2Gain.connect(bus);

  l2Osc.start(0);
  l2Osc.stop(0.72);

  const l3Start = 0.18;
  const l3Osc = ctx.createOscillator();
  l3Osc.type = 'sine';
  l3Osc.frequency.setValueAtTime(1046.5, l3Start);

  const l3Gain = ctx.createGain();
  const l3TargetGain = db(-20);
  l3Gain.gain.setValueAtTime(0.0001, 0);
  l3Gain.gain.setValueAtTime(0.0001, l3Start);
  l3Gain.gain.exponentialRampToValueAtTime(l3TargetGain, l3Start + 0.08);
  l3Gain.gain.exponentialRampToValueAtTime(0.0001, l3Start + 0.58);

  l3Osc.connect(l3Gain);
  l3Gain.connect(bus);

  l3Osc.start(l3Start);
  l3Osc.stop(l3Start + 0.6);

  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 24;
  highpass.Q.value = 0.6;

  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 7000;
  lowpass.Q.value = 0.5;

  bus.connect(highpass);
  highpass.connect(lowpass);

  const dryGain = ctx.createGain();
  dryGain.gain.value = 1.0;
  lowpass.connect(dryGain);
  dryGain.connect(ctx.destination);

  const convolver = ctx.createConvolver();
  convolver.normalize = false;
  convolver.buffer = buildImpulse(ctx, 1.0, 0.01, 5500, 81);

  const wetGain = ctx.createGain();
  wetGain.gain.value = 0.22 * 2.2;

  lowpass.connect(convolver);
  convolver.connect(wetGain);
  wetGain.connect(ctx.destination);

  const renderedBuffer = await ctx.startRendering();
  return renderedBuffer;
}

export async function preloadDawnSound() {
  if (cachedBuffer) return cachedBuffer;
  try {
    cachedBuffer = await renderDawnBuffer();
  } catch (err) {
    cachedBuffer = null;
  }
  return cachedBuffer;
}

export async function playDawnSound() {
  if (isMuted || volume <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return;
    }
  }

  if (!cachedBuffer) {
    await preloadDawnSound();
  }

  if (!cachedBuffer) return;

  const source = ctx.createBufferSource();
  source.buffer = cachedBuffer;

  const gainNode = ctx.createGain();
  gainNode.gain.value = clamp(volume, 0, 1) * db(-17) * 2.5;

  source.connect(gainNode);
  gainNode.connect(ctx.destination);

  source.start(0);
}

export function setDawnMuted(muted) {
  isMuted = Boolean(muted);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem('kwitanku_sound_muted', isMuted ? '1' : '0');
    } catch {}
  }
}

export function getDawnMuted() {
  if (typeof window !== 'undefined') {
    try {
      return localStorage.getItem('kwitanku_sound_muted') === '1';
    } catch {}
  }
  return isMuted;
}

export function setDawnVolume(v) {
  volume = clamp(Number(v) || 0.7, 0, 1);
}

export function initGlobalClickSound() {
  if (typeof window === 'undefined') return () => {};

  isMuted = getDawnMuted();
  preloadDawnSound();

  let lastClickTime = 0;

  const handleClick = (e) => {
    const now = Date.now();
    if (now - lastClickTime < 45) return;
    lastClickTime = now;

    playDawnSound().catch(() => {});
  };

  window.addEventListener('click', handleClick, { passive: true, capture: true });

  return () => {
    window.removeEventListener('click', handleClick, { capture: true });
  };
}
