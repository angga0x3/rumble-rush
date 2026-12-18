import { describe, expect, it } from "vitest";
import {
  ALL_SFX_IDS,
  AUDIO_SAMPLE_RATE,
  encodeMonoWav,
  synthesizeBgmSamples,
  synthesizeSfxSamples,
} from "../src/game/audio/proceduralAudioBuffers";

function readAscii(bytes: Uint8Array, offset: number, len: number): string {
  return String.fromCharCode(...bytes.slice(offset, offset + len));
}

describe("Procedural Howler.js Audio Buffers (SFX & Synthwave BGM)", () => {
  it("generates valid RIFF/WAVE 16-bit PCM buffers for both Menu and Race synthwave BGM tracks", () => {
    const startMs = performance.now();
    for (const track of ["menu", "race"] as const) {
      const pcm = synthesizeBgmSamples(track, AUDIO_SAMPLE_RATE);
      expect(pcm.length).toBeGreaterThan(AUDIO_SAMPLE_RATE * 10);

      let maxAbs = 0;
      let nonFinite = 0;
      for (let i = 0; i < pcm.length; i++) {
        const s = pcm[i]!;
        if (!Number.isFinite(s)) nonFinite++;
        const a = Math.abs(s);
        if (a > maxAbs) maxAbs = a;
      }
      expect(nonFinite).toBe(0);
      expect(maxAbs).toBeGreaterThan(0.2);
      expect(maxAbs).toBeLessThanOrEqual(1.0);

      const wav = encodeMonoWav(pcm, AUDIO_SAMPLE_RATE);
      expect(wav.byteLength).toBe(44 + pcm.length * 2);
      expect(readAscii(wav, 0, 4)).toBe("RIFF");
      expect(readAscii(wav, 8, 4)).toBe("WAVE");
      expect(readAscii(wav, 12, 4)).toBe("fmt ");
      expect(readAscii(wav, 36, 4)).toBe("data");
    }
    // Ensure fast synthesis budget (< 800 ms for both full tracks even in Node CI)
    expect(performance.now() - startMs).toBeLessThan(800);
  });

  it("generates non-silent, finite, properly encoded WAV buffers for all 19 arcade combat SFX", () => {
    expect(ALL_SFX_IDS.length).toBe(19);
    for (const id of ALL_SFX_IDS) {
      const pcm = synthesizeSfxSamples(id, AUDIO_SAMPLE_RATE);
      expect(pcm.length, `${id} sample length`).toBeGreaterThan(500);

      let energy = 0;
      let nonFinite = 0;
      for (let i = 0; i < pcm.length; i++) {
        const s = pcm[i]!;
        if (!Number.isFinite(s)) nonFinite++;
        energy += s * s;
      }
      expect(nonFinite, `${id} finite samples`).toBe(0);
      expect(energy, `${id} non-silent energy`).toBeGreaterThan(0.05);

      const wav = encodeMonoWav(pcm, AUDIO_SAMPLE_RATE);
      expect(wav.byteLength).toBe(44 + pcm.length * 2);
      expect(readAscii(wav, 0, 4)).toBe("RIFF");
      expect(readAscii(wav, 8, 4)).toBe("WAVE");
    }
  });
});
