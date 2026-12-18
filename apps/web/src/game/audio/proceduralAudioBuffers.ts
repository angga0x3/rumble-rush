export type SfxId =
  | "ui_click"
  | "countdown_beep"
  | "countdown_go"
  | "checkpoint"
  | "lap_complete"
  | "race_finish"
  | "boost_pad"
  | "mini_turbo"
  | "pickup"
  | "missile_fire"
  | "mine_drop"
  | "nitro_surge"
  | "shield_on"
  | "shield_block"
  | "explosion"
  | "wall_hit"
  | "car_bump"
  | "landing"
  | "missile_warning";

export type BgmTrackId = "menu" | "race";

export const AUDIO_SAMPLE_RATE = 22050;

const TWO_PI = Math.PI * 2;
const TABLE_SIZE = 2048;
const TABLE_MASK = TABLE_SIZE - 1;
const INV_TWO_PI_TABLE = TABLE_SIZE / TWO_PI;

const SAW_TABLE = new Float32Array(TABLE_SIZE);
const SQR_TABLE = new Float32Array(TABLE_SIZE);
for (let i = 0; i < TABLE_SIZE; i++) {
  const ph = (i / TABLE_SIZE) * TWO_PI;
  SAW_TABLE[i] =
    0.58 * Math.sin(ph) +
    0.26 * Math.sin(ph * 2) +
    0.12 * Math.sin(ph * 3) +
    0.06 * Math.sin(ph * 4);
  SQR_TABLE[i] = 0.72 * Math.sin(ph) + 0.24 * Math.sin(ph * 3) + 0.1 * Math.sin(ph * 5);
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function softSaw(phase: number): number {
  return SAW_TABLE[((phase * INV_TWO_PI_TABLE) | 0) & TABLE_MASK]!;
}

function softSquare(phase: number): number {
  return SQR_TABLE[((phase * INV_TWO_PI_TABLE) | 0) & TABLE_MASK]!;
}

function createPrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/**
 * Encodes a normalized mono Float32 PCM buffer (`[-1, 1]`) into a standard 16-bit PCM RIFF/WAVE binary.
 */
export function encodeMonoWav(samples: Float32Array, sampleRate = AUDIO_SAMPLE_RATE): Uint8Array {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, Math.tanh(samples[i]!)));
    view.setInt16(offset, Math.round(clamped * 32767), true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

function addEnvelopeFade(buf: Float32Array, fadeInSamples = 110, fadeOutSamples = 180): void {
  const n = buf.length;
  const fi = Math.min(fadeInSamples, Math.floor(n / 4));
  const fo = Math.min(fadeOutSamples, Math.floor(n / 4));
  for (let i = 0; i < fi; i++) {
    buf[i]! *= i / fi;
  }
  for (let i = 0; i < fo; i++) {
    buf[n - 1 - i]! *= i / fo;
  }
}

function renderKick(buf: Float32Array, startIdx: number, amp: number, sr: number): void {
  const len = Math.floor(sr * 0.16);
  let phase = 0;
  for (let i = 0; i < len && startIdx + i < buf.length; i++) {
    const t = i / sr;
    const freq = 46 + 118 * Math.exp(-t * 36);
    phase += (TWO_PI * freq) / sr;
    const env = Math.exp(-t * 21) * Math.min(1, i / 28);
    buf[startIdx + i]! += Math.sin(phase) * env * amp;
  }
}

function renderSnare(
  buf: Float32Array,
  startIdx: number,
  amp: number,
  sr: number,
  rand: () => number,
): void {
  const len = Math.floor(sr * 0.17);
  let lp = 0;
  let phase = 0;
  for (let i = 0; i < len && startIdx + i < buf.length; i++) {
    const t = i / sr;
    phase += (TWO_PI * (185 - t * 240)) / sr;
    const rawNoise = rand();
    lp += 0.42 * (rawNoise - lp);
    const body = Math.sin(phase) * Math.exp(-t * 26) * 0.45;
    const snap = lp * Math.exp(-t * 20) * 0.85;
    buf[startIdx + i]! += (body + snap) * amp;
  }
}

function renderHiHat(
  buf: Float32Array,
  startIdx: number,
  amp: number,
  open: boolean,
  sr: number,
  rand: () => number,
): void {
  const len = Math.floor(sr * (open ? 0.11 : 0.045));
  let prev = 0;
  for (let i = 0; i < len && startIdx + i < buf.length; i++) {
    const t = i / sr;
    const n = rand();
    // Simple high-pass character
    const hp = n - prev * 0.85;
    prev = n;
    const env = Math.exp(-t * (open ? 28 : 75));
    buf[startIdx + i]! += hp * env * amp;
  }
}

function addSynthNote(
  buf: Float32Array,
  startIdx: number,
  durSec: number,
  midi: number,
  amp: number,
  mode: "bass" | "arp" | "lead" | "pad",
  sr: number,
): void {
  const len = Math.floor(sr * durSec);
  const hz = midiToHz(midi);
  const hzDetune = hz * (mode === "pad" ? 1.004 : mode === "lead" ? 1.003 : 1.0);
  let p1 = 0;
  let p2 = 0;
  let lp = 0;
  const cutoff = mode === "pad" ? 0.12 : mode === "bass" ? 0.24 : mode === "arp" ? 0.36 : 0.48;
  const attack = mode === "pad" ? 0.08 : 0.008;
  const release = mode === "pad" ? 0.14 : 0.045;

  for (let i = 0; i < len && startIdx + i < buf.length; i++) {
    const t = i / sr;
    p1 += (TWO_PI * hz) / sr;
    p2 += (TWO_PI * hzDetune) / sr;

    let osc = 0;
    if (mode === "bass") {
      osc = softSaw(p1) * 0.65 + Math.sin(p1 * 0.5) * 0.45;
    } else if (mode === "pad") {
      osc = (softSaw(p1) + softSaw(p2)) * 0.5;
    } else if (mode === "arp") {
      osc = softSquare(p1) * 0.65 + Math.sin(p1 * 2) * 0.2;
    } else {
      osc = (softSaw(p1) + softSquare(p2)) * 0.52;
    }

    lp += cutoff * (osc - lp);
    const attEnv = Math.min(1, t / attack);
    const relEnv = t > durSec - release ? Math.max(0, (durSec - t) / release) : 1;
    const decay = mode === "arp" ? Math.exp(-t * 5.2) : mode === "bass" ? Math.exp(-t * 2.8) : 1;
    buf[startIdx + i]! += lp * attEnv * relEnv * decay * amp;
  }
}

/**
 * Generates an 8-bar seamless Neon Canyon synthwave background track (`menu` or `race`).
 */
export function synthesizeBgmSamples(track: BgmTrackId, sr = AUDIO_SAMPLE_RATE): Float32Array {
  const bpm = track === "race" ? 138 : 108;
  const stepSec = 60 / bpm / 4; // 16th-note grid
  const bars = 8;
  const totalSteps = bars * 16;
  const totalSamples = Math.round(totalSteps * stepSec * sr);
  const buf = new Float32Array(totalSamples);
  const rand = createPrng(track === "race" ? 992026 : 442026);

  if (track === "menu") {
    // Atmospheric 108 BPM Neon Synthwave (D minor: Dm - Bb - F - C x2)
    const chords = [
      { root: 38, pad: [50, 57, 62, 65], arp: [62, 65, 69, 72] }, // Dm7
      { root: 34, pad: [46, 53, 58, 62], arp: [58, 62, 65, 69] }, // Bbmaj7
      { root: 41, pad: [53, 57, 60, 65], arp: [60, 65, 69, 72] }, // F
      { root: 36, pad: [48, 55, 60, 64], arp: [60, 64, 67, 72] }, // C
    ];
    for (let bar = 0; bar < bars; bar++) {
      const ch = chords[bar % 4]!;
      const barStart = Math.round(bar * 16 * stepSec * sr);
      for (const note of ch.pad) {
        addSynthNote(buf, barStart, stepSec * 15.6, note, 0.11, "pad", sr);
      }
      for (let s = 0; s < 16; s++) {
        const idx = Math.round((bar * 16 + s) * stepSec * sr);
        if (s % 2 === 0) {
          addSynthNote(buf, idx, stepSec * 1.65, ch.root + (s % 4 === 2 ? 12 : 0), 0.24, "bass", sr);
        }
        const arpNote = ch.arp[(s + bar) % ch.arp.length]!;
        addSynthNote(buf, idx, stepSec * 0.9, arpNote, s % 2 === 0 ? 0.12 : 0.08, "arp", sr);

        if (s === 0 || s === 8 || s === 10) renderKick(buf, idx, 0.28, sr);
        if (s === 4 || s === 12) renderSnare(buf, idx, 0.17, sr, rand);
        if (s % 2 === 1) renderHiHat(buf, idx, 0.06, s === 15, sr, rand);
      }
    }
  } else {
    // High-octane 138 BPM Arcade Combat Synth-Rock (E minor: Em - C - G - D | Em - C - Am - B7)
    const prog = [
      { root: 40, pad: [52, 59, 64], arp: [64, 67, 71, 76] }, // Em
      { root: 36, pad: [48, 55, 60], arp: [60, 64, 67, 72] }, // C
      { root: 43, pad: [55, 59, 62], arp: [62, 67, 71, 74] }, // G
      { root: 38, pad: [50, 57, 62], arp: [62, 66, 69, 74] }, // D
      { root: 40, pad: [52, 59, 64], arp: [64, 67, 71, 76] }, // Em
      { root: 36, pad: [48, 55, 60], arp: [60, 64, 67, 72] }, // C
      { root: 45, pad: [57, 60, 64], arp: [64, 69, 72, 76] }, // Am
      { root: 35, pad: [47, 54, 59], arp: [63, 66, 71, 75] }, // B
    ];

    // Catchy soaring arcade lead motif (null = rest, midi note = trigger)
    const leadPattern: Array<Array<[number, number, number]>> = [
      [[0, 76, 3], [4, 79, 2], [6, 76, 2], [8, 74, 3], [12, 71, 3]],
      [[0, 72, 3], [4, 76, 3], [8, 79, 4], [12, 76, 3]],
      [[0, 79, 3], [4, 81, 2], [6, 79, 2], [8, 76, 3], [12, 74, 3]],
      [[0, 74, 6], [8, 76, 3], [12, 74, 3]],
      [[0, 76, 3], [4, 79, 2], [6, 83, 2], [8, 81, 3], [12, 79, 3]],
      [[0, 76, 3], [4, 79, 3], [8, 76, 3], [12, 72, 3]],
      [[0, 76, 3], [4, 72, 2], [6, 76, 2], [8, 81, 4], [12, 79, 3]],
      [[0, 78, 4], [4, 75, 4], [8, 78, 3], [12, 83, 3]],
    ];

    for (let bar = 0; bar < bars; bar++) {
      const ch = prog[bar]!;
      const barStart = Math.round(bar * 16 * stepSec * sr);
      for (const note of ch.pad) {
        addSynthNote(buf, barStart, stepSec * 15.2, note, 0.085, "pad", sr);
      }

      for (let s = 0; s < 16; s++) {
        const idx = Math.round((bar * 16 + s) * stepSec * sr);
        // Pumping 16th-note octave synthwave bass
        const oct = s % 2 === 1 ? 12 : 0;
        addSynthNote(buf, idx, stepSec * 0.92, ch.root + oct, s % 4 === 0 ? 0.25 : 0.19, "bass", sr);

        // Shimmering background arp
        const arpNote = ch.arp[s % 4]!;
        addSynthNote(buf, idx, stepSec * 0.78, arpNote, 0.075, "arp", sr);

        // Driving 4-on-the-floor kick + snappy snare + upbeat hi-hat
        if (s % 4 === 0) renderKick(buf, idx, 0.42, sr);
        if (s === 4 || s === 12) renderSnare(buf, idx, 0.28, sr, rand);
        if (s % 2 === 1) renderHiHat(buf, idx, 0.085, s === 14 || s === 15, sr, rand);
      }

      const barLead = leadPattern[bar]!;
      for (const [stepOff, midi, lenSteps] of barLead) {
        const idx = Math.round((bar * 16 + stepOff) * stepSec * sr);
        addSynthNote(buf, idx, stepSec * lenSteps * 0.94, midi, 0.17, "lead", sr);
      }
    }
  }

  // Smooth normalization with safe headroom & seamless loop edges
  let peak = 0;
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i]!);
    if (a > peak) peak = a;
  }
  const gain = peak > 0.01 ? 0.78 / peak : 1;
  for (let i = 0; i < buf.length; i++) {
    buf[i]! *= gain;
  }
  addEnvelopeFade(buf, 80, 120);
  return buf;
}

/**
 * Generates crisp, punchy procedural arcade combat racing SFX PCM buffers.
 */
export function synthesizeSfxSamples(id: SfxId, sr = AUDIO_SAMPLE_RATE): Float32Array {
  const rand = createPrng(id.split("").reduce((acc, c) => acc * 31 + c.charCodeAt(0), 7));

  const make = (durSec: number, fn: (t: number, i: number, n: number) => number): Float32Array => {
    const n = Math.max(128, Math.floor(sr * durSec));
    const buf = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      buf[i] = fn(i / sr, i, n);
    }
    addEnvelopeFade(buf, 40, 120);
    return buf;
  };

  switch (id) {
    case "ui_click": {
      let ph = 0;
      return make(0.055, (t) => {
        const f = 880 + 520 * Math.exp(-t * 60);
        ph += (TWO_PI * f) / sr;
        return Math.sin(ph) * Math.exp(-t * 58) * 0.55;
      });
    }

    case "countdown_beep": {
      let ph = 0;
      return make(0.24, (t) => {
        ph += (TWO_PI * 523.25) / sr; // C5
        const env = Math.exp(-t * 9) * Math.min(1, t / 0.008);
        return (Math.sin(ph) * 0.7 + softSquare(ph) * 0.25) * env * 0.65;
      });
    }

    case "countdown_go": {
      let p1 = 0;
      let p2 = 0;
      return make(0.52, (t) => {
        p1 += (TWO_PI * 1046.5) / sr; // C6
        p2 += (TWO_PI * 1567.98) / sr; // G6
        const env = Math.exp(-t * 4.5) * Math.min(1, t / 0.01);
        return (Math.sin(p1) * 0.55 + softSaw(p2) * 0.35) * env * 0.72;
      });
    }

    case "checkpoint": {
      const buf = new Float32Array(Math.floor(sr * 0.28));
      addSynthNote(buf, 0, 0.12, 76, 0.5, "arp", sr); // E5
      addSynthNote(buf, Math.floor(sr * 0.07), 0.19, 83, 0.55, "arp", sr); // B5
      addEnvelopeFade(buf, 30, 120);
      return buf;
    }

    case "lap_complete": {
      const buf = new Float32Array(Math.floor(sr * 0.58));
      addSynthNote(buf, 0, 0.16, 72, 0.48, "lead", sr); // C5
      addSynthNote(buf, Math.floor(sr * 0.1), 0.18, 76, 0.5, "lead", sr); // E5
      addSynthNote(buf, Math.floor(sr * 0.2), 0.36, 79, 0.55, "lead", sr); // G5
      addSynthNote(buf, Math.floor(sr * 0.2), 0.36, 84, 0.45, "arp", sr); // C6
      addEnvelopeFade(buf, 40, 200);
      return buf;
    }

    case "race_finish": {
      const buf = new Float32Array(Math.floor(sr * 1.15));
      const notes: Array<[number, number, number]> = [
        [0.0, 72, 0.15],
        [0.12, 76, 0.15],
        [0.24, 79, 0.15],
        [0.36, 84, 0.72],
        [0.36, 76, 0.72],
        [0.36, 79, 0.72],
      ];
      for (const [st, midi, dur] of notes) {
        addSynthNote(buf, Math.floor(st * sr), dur, midi, 0.38, "lead", sr);
      }
      addEnvelopeFade(buf, 50, 350);
      return buf;
    }

    case "boost_pad": {
      let ph = 0;
      let lp = 0;
      return make(0.55, (t) => {
        const f = 220 + t * 1450;
        ph += (TWO_PI * f) / sr;
        lp += 0.25 * (rand() - lp);
        const env = Math.sin(Math.min(1, t / 0.55) * Math.PI) * Math.exp(-t * 1.8);
        return (softSaw(ph) * 0.52 + lp * 0.45) * env * 0.8;
      });
    }

    case "mini_turbo": {
      let ph = 0;
      let lp = 0;
      return make(0.38, (t) => {
        const f = 320 + 980 * Math.pow(t / 0.38, 0.7);
        ph += (TWO_PI * f) / sr;
        lp += 0.32 * (rand() - lp);
        const pop = Math.sin(TWO_PI * 160 * t) * Math.exp(-t * 32) * 0.5;
        const env = Math.exp(-t * 5.2) * Math.min(1, t / 0.012);
        return (softSaw(ph) * 0.42 + lp * 0.32 + pop) * env * 0.78;
      });
    }

    case "pickup": {
      const buf = new Float32Array(Math.floor(sr * 0.34));
      addSynthNote(buf, 0, 0.09, 74, 0.45, "arp", sr);
      addSynthNote(buf, Math.floor(sr * 0.055), 0.09, 79, 0.48, "arp", sr);
      addSynthNote(buf, Math.floor(sr * 0.11), 0.2, 86, 0.52, "arp", sr);
      addEnvelopeFade(buf, 30, 120);
      return buf;
    }

    case "missile_fire": {
      let ph = 0;
      let lp = 0;
      return make(0.46, (t) => {
        const f = 980 * Math.exp(-t * 6.5) + 190;
        ph += (TWO_PI * f) / sr;
        lp += (0.14 + 0.35 * Math.exp(-t * 4)) * (rand() - lp);
        const env = Math.exp(-t * 4.4) * Math.min(1, t / 0.01);
        return (softSaw(ph) * 0.35 + lp * 0.75) * env * 0.82;
      });
    }

    case "mine_drop": {
      let p1 = 0;
      let p2 = 0;
      return make(0.36, (t) => {
        p1 += (TWO_PI * (150 - t * 180)) / sr;
        p2 += (TWO_PI * 1320) / sr;
        const clunk = Math.sin(p1) * Math.exp(-t * 24) * 0.72;
        const beep = t > 0.11 ? Math.sin(p2) * Math.exp(-(t - 0.11) * 18) * 0.42 : 0;
        return clunk + beep;
      });
    }

    case "nitro_surge": {
      let p1 = 0;
      let p2 = 0;
      let lp = 0;
      return make(0.75, (t) => {
        const f = 140 + 780 * Math.min(1, t * 2.2);
        p1 += (TWO_PI * f) / sr;
        p2 += (TWO_PI * f * 1.5) / sr;
        lp += 0.22 * (rand() - lp);
        const env = Math.min(1, t / 0.04) * Math.exp(-t * 2.1);
        return (softSaw(p1) * 0.4 + softSaw(p2) * 0.25 + lp * 0.5) * env * 0.82;
      });
    }

    case "shield_on": {
      const buf = new Float32Array(Math.floor(sr * 0.54));
      addSynthNote(buf, 0, 0.45, 67, 0.36, "pad", sr); // G4
      addSynthNote(buf, Math.floor(sr * 0.04), 0.45, 74, 0.38, "pad", sr); // D5
      addSynthNote(buf, Math.floor(sr * 0.09), 0.42, 79, 0.42, "arp", sr); // G5
      addSynthNote(buf, Math.floor(sr * 0.14), 0.36, 83, 0.38, "arp", sr); // B5
      addEnvelopeFade(buf, 40, 220);
      return buf;
    }

    case "shield_block": {
      let p1 = 0;
      let p2 = 0;
      return make(0.32, (t) => {
        p1 += (TWO_PI * (760 + 260 * Math.exp(-t * 16))) / sr;
        p2 += (TWO_PI * 1520) / sr;
        const env = Math.exp(-t * 9.5) * Math.min(1, t / 0.005);
        return (Math.sin(p1) * 0.58 + Math.sin(p2) * 0.32) * env * 0.72;
      });
    }

    case "explosion": {
      let ph = 0;
      let lp = 0;
      return make(0.82, (t) => {
        const subF = 92 * Math.exp(-t * 6.5) + 28;
        ph += (TWO_PI * subF) / sr;
        lp += (0.06 + 0.28 * Math.exp(-t * 4.5)) * (rand() - lp);
        const boom = Math.sin(ph) * Math.exp(-t * 4.2) * 0.85;
        const blast = lp * Math.exp(-t * 3.1) * 1.1;
        return (boom + blast) * 0.78;
      });
    }

    case "wall_hit": {
      let ph = 0;
      let lp = 0;
      return make(0.25, (t) => {
        ph += (TWO_PI * (145 * Math.exp(-t * 14) + 55)) / sr;
        lp += 0.38 * (rand() - lp);
        const thud = Math.sin(ph) * Math.exp(-t * 19) * 0.68;
        const scrape = lp * Math.exp(-t * 13) * 0.58;
        return (thud + scrape) * 0.75;
      });
    }

    case "car_bump": {
      let ph = 0;
      let lp = 0;
      return make(0.2, (t) => {
        ph += (TWO_PI * (120 * Math.exp(-t * 18) + 48)) / sr;
        lp += 0.25 * (rand() - lp);
        return (Math.sin(ph) * 0.75 + lp * 0.4) * Math.exp(-t * 20) * 0.78;
      });
    }

    case "landing": {
      let ph = 0;
      let lp = 0;
      return make(0.23, (t) => {
        ph += (TWO_PI * (86 * Math.exp(-t * 12) + 34)) / sr;
        lp += 0.14 * (rand() - lp);
        return (Math.sin(ph) * 0.85 + lp * 0.32) * Math.exp(-t * 16) * 0.75;
      });
    }

    case "missile_warning": {
      let ph = 0;
      return make(0.24, (t) => {
        ph += (TWO_PI * 1480) / sr;
        const pulse = t < 0.085 ? 1 : t > 0.12 && t < 0.21 ? 1 : 0;
        return Math.sin(ph) * pulse * 0.42;
      });
    }
  }
}

export const ALL_SFX_IDS: readonly SfxId[] = [
  "ui_click",
  "countdown_beep",
  "countdown_go",
  "checkpoint",
  "lap_complete",
  "race_finish",
  "boost_pad",
  "mini_turbo",
  "pickup",
  "missile_fire",
  "mine_drop",
  "nitro_surge",
  "shield_on",
  "shield_block",
  "explosion",
  "wall_hit",
  "car_bump",
  "landing",
  "missile_warning",
] as const;
