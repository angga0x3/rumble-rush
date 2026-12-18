import { DynamicTexture, Texture, type Scene } from "@babylonjs/core";

export interface TrackTexturePack {
  asphaltMap: DynamicTexture;
  asphaltBump: DynamicTexture;
  asphaltRoughness: DynamicTexture;
  curb: DynamicTexture;
  barrier: DynamicTexture;
  sandstoneMap: DynamicTexture;
  sandstoneBump: DynamicTexture;
  sand: DynamicTexture;
  checker: DynamicTexture;
  ramp: DynamicTexture;
  gantryBanner: DynamicTexture;
  boostPad: DynamicTexture;
  chevronRight: DynamicTexture;
  chevronLeft: DynamicTexture;
  dispose: () => void;
}

function makeTex(
  name: string,
  width: number,
  height: number,
  scene: Scene,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  opts: {
    wrapU?: number;
    wrapV?: number;
    hasAlpha?: boolean;
    anisotropy?: number;
  } = {},
): DynamicTexture {
  const tex = new DynamicTexture(
    name,
    { width, height },
    scene,
    true,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  draw(ctx, width, height);
  tex.update(true);
  tex.wrapU = opts.wrapU ?? Texture.WRAP_ADDRESSMODE;
  tex.wrapV = opts.wrapV ?? Texture.WRAP_ADDRESSMODE;
  tex.hasAlpha = opts.hasAlpha ?? false;
  tex.anisotropicFilteringLevel = opts.anisotropy ?? 4;
  return tex;
}

/**
 * Generates high-resolution procedural PBR textures for Neon Canyon in Babylon.js:
 * asphalt (albedo + bump + roughness), beveled apex curbs, concrete barriers,
 * wind-eroded canyon sandstone strata, desert sand ripples, finish checker,
 * jump ramp chevrons, start gantry banner, boost pads, and turn warning signs.
 */
export function createTrackTexturePack(scene: Scene): TrackTexturePack {
  // 1. PBR Racing Asphalt (albedo, bump, roughness)
  const asphaltMap = makeTex(
    "trackAsphaltMap",
    1024,
    1024,
    scene,
    (ctx, size) => {
      const roadGrad = ctx.createLinearGradient(0, 0, size, 0);
      roadGrad.addColorStop(0, "#3d3938");
      roadGrad.addColorStop(0.06, "#2c313b");
      roadGrad.addColorStop(0.24, "#232831");
      roadGrad.addColorStop(0.5, "#282e38");
      roadGrad.addColorStop(0.76, "#232831");
      roadGrad.addColorStop(0.94, "#2c313b");
      roadGrad.addColorStop(1, "#3d3938");
      ctx.fillStyle = roadGrad;
      ctx.fillRect(0, 0, size, size);

      for (const cx of [0.27, 0.73]) {
        const g = ctx.createLinearGradient(size * (cx - 0.14), 0, size * (cx + 0.14), 0);
        g.addColorStop(0, "rgba(12,15,21,0)");
        g.addColorStop(0.5, "rgba(12,15,21,0.34)");
        g.addColorStop(1, "rgba(12,15,21,0)");
        ctx.fillStyle = g;
        ctx.fillRect(size * (cx - 0.14), 0, size * 0.28, size);
      }

      let seed = 1337;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      for (let i = 0; i < 22000; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const lum = Math.floor(24 + rand() * 38);
        ctx.fillStyle = `rgba(${lum},${lum + 2},${lum + 6},0.28)`;
        ctx.fillRect(x, y, 2 + rand() * 2, 2 + rand() * 2);
      }

      const dustLeft = ctx.createLinearGradient(0, 0, size * 0.08, 0);
      dustLeft.addColorStop(0, "rgba(202, 118, 72, 0.44)");
      dustLeft.addColorStop(1, "rgba(202, 118, 72, 0)");
      ctx.fillStyle = dustLeft;
      ctx.fillRect(0, 0, size * 0.08, size);

      const dustRight = ctx.createLinearGradient(size, 0, size * 0.92, 0);
      dustRight.addColorStop(0, "rgba(202, 118, 72, 0.44)");
      dustRight.addColorStop(1, "rgba(202, 118, 72, 0)");
      ctx.fillStyle = dustRight;
      ctx.fillRect(size * 0.92, 0, size * 0.08, size);

      ctx.fillStyle = "#f4f7fb";
      ctx.fillRect(size * 0.045, 0, size * 0.02, size);
      ctx.fillRect(size * 0.935, 0, size * 0.02, size);

      ctx.fillStyle = "#ffc234";
      const dashCount = 4;
      const dashStep = size / dashCount;
      for (let i = 0; i < dashCount; i++) {
        ctx.fillRect(size * 0.493, i * dashStep + 26, size * 0.014, dashStep * 0.56);
      }
    },
    { wrapU: Texture.CLAMP_ADDRESSMODE, wrapV: Texture.WRAP_ADDRESSMODE, anisotropy: 8 },
  );

  const asphaltBump = makeTex(
    "trackAsphaltBump",
    512,
    512,
    scene,
    (ctx, size) => {
      // Babylon bumpTexture expects tangent-space RGB normals centered at (128, 128, 255)
      ctx.fillStyle = "rgb(128,128,255)";
      ctx.fillRect(0, 0, size, size);
      let seed = 9001;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      for (let i = 0; i < 14000; i++) {
        const nx = Math.floor(118 + rand() * 20);
        const ny = Math.floor(118 + rand() * 20);
        ctx.fillStyle = `rgb(${nx},${ny},255)`;
        ctx.fillRect(rand() * size, rand() * size, 2, 2);
      }
    },
    { wrapU: Texture.CLAMP_ADDRESSMODE, wrapV: Texture.WRAP_ADDRESSMODE },
  );

  const asphaltRoughness = makeTex(
    "trackAsphaltRoughness",
    512,
    512,
    scene,
    (ctx, size) => {
      ctx.fillStyle = "#c8c8c8";
      ctx.fillRect(0, 0, size, size);
      for (const cx of [0.27, 0.73]) {
        const g = ctx.createLinearGradient(size * (cx - 0.14), 0, size * (cx + 0.14), 0);
        g.addColorStop(0, "rgba(130,130,130,0)");
        g.addColorStop(0.5, "rgba(110,110,110,0.8)");
        g.addColorStop(1, "rgba(130,130,130,0)");
        ctx.fillStyle = g;
        ctx.fillRect(size * (cx - 0.14), 0, size * 0.28, size);
      }
      ctx.fillStyle = "#e6e6e6";
      ctx.fillRect(0, 0, size * 0.06, size);
      ctx.fillRect(size * 0.94, 0, size * 0.06, size);
    },
    { wrapU: Texture.CLAMP_ADDRESSMODE, wrapV: Texture.WRAP_ADDRESSMODE },
  );

  // 2. Smooth painted concrete red/white apex curb
  const curb = makeTex(
    "trackCurb",
    128,
    256,
    scene,
    (ctx, w, h) => {
      ctx.fillStyle = "#e84a2a";
      ctx.fillRect(0, 0, w, h * 0.5);
      ctx.fillStyle = "#f1f5f9";
      ctx.fillRect(0, h * 0.5, w, h * 0.5);

      const bevel = ctx.createLinearGradient(0, 0, w, 0);
      bevel.addColorStop(0, "rgba(15,23,42,0.32)");
      bevel.addColorStop(0.22, "rgba(255,255,255,0.14)");
      bevel.addColorStop(0.75, "rgba(255,255,255,0.06)");
      bevel.addColorStop(1, "rgba(15,23,42,0.28)");
      ctx.fillStyle = bevel;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = "rgba(15,23,42,0.28)";
      ctx.fillRect(0, h * 0.5 - 2, w, 4);
      ctx.fillRect(0, h - 2, w, 2);
    },
    { wrapU: Texture.CLAMP_ADDRESSMODE, wrapV: Texture.WRAP_ADDRESSMODE, anisotropy: 8 },
  );

  // 3. Brushed concrete & carbon-steel Jersey barrier
  const barrier = makeTex(
    "trackBarrier",
    256,
    512,
    scene,
    (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, "#1c232e");
      grad.addColorStop(0.38, "#293342");
      grad.addColorStop(0.56, "#323f52");
      grad.addColorStop(1, "#181e28");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      for (const y of [0, 128, 256, 384]) {
        ctx.fillStyle = "rgba(8, 12, 18, 0.45)";
        ctx.fillRect(0, y, w, 3);
        ctx.fillStyle = "rgba(148, 163, 184, 0.14)";
        ctx.fillRect(0, y + 3, w, 2);
      }

      let seed = 31337;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      for (let i = 0; i < 4000; i++) {
        const shade = Math.floor(32 + rand() * 32);
        ctx.fillStyle = `rgba(${shade},${shade + 6},${shade + 14},0.22)`;
        ctx.fillRect(rand() * w, rand() * h, 2, 6);
      }
    },
    { wrapU: Texture.CLAMP_ADDRESSMODE, wrapV: Texture.WRAP_ADDRESSMODE },
  );

  // 4. Wind-eroded stratified desert canyon sandstone
  const sandstoneMap = makeTex(
    "canyonSandstoneMap",
    512,
    512,
    scene,
    (ctx, size) => {
      const base = ctx.createLinearGradient(0, 0, 0, size);
      base.addColorStop(0, "#d87d52");
      base.addColorStop(0.28, "#b75234");
      base.addColorStop(0.56, "#ca6742");
      base.addColorStop(0.8, "#943b27");
      base.addColorStop(1, "#6f2a1d");
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, size, size);

      const bands = [
        { y: 0.08, h: 0.07, col: "rgba(244, 174, 122, 0.46)" },
        { y: 0.19, h: 0.05, col: "rgba(92, 34, 22, 0.34)" },
        { y: 0.31, h: 0.09, col: "rgba(222, 118, 74, 0.42)" },
        { y: 0.45, h: 0.04, col: "rgba(74, 24, 16, 0.38)" },
        { y: 0.57, h: 0.08, col: "rgba(238, 154, 102, 0.38)" },
        { y: 0.71, h: 0.06, col: "rgba(86, 30, 19, 0.36)" },
        { y: 0.84, h: 0.07, col: "rgba(206, 98, 58, 0.34)" },
      ];
      for (const b of bands) {
        const y0 = b.y * size;
        const bh = b.h * size;
        ctx.beginPath();
        ctx.moveTo(0, y0);
        for (let x = 0; x <= size; x += 32) {
          const wave = Math.sin((x / size) * Math.PI * 2 * 2 + b.y * 14) * 6;
          ctx.lineTo(x, y0 + wave);
        }
        for (let x = size; x >= 0; x -= 32) {
          const wave = Math.sin((x / size) * Math.PI * 2 * 2 + b.y * 14 + 0.8) * 6;
          ctx.lineTo(x, y0 + bh + wave);
        }
        ctx.closePath();
        ctx.fillStyle = b.col;
        ctx.fill();
      }

      let seed = 7717;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      for (let i = 0; i < 6500; i++) {
        const bright = rand() > 0.45;
        ctx.fillStyle = bright ? "rgba(255, 204, 158, 0.14)" : "rgba(62, 20, 12, 0.16)";
        ctx.fillRect(rand() * size, rand() * size, 2 + rand() * 3, 2);
      }
    },
    { wrapU: Texture.WRAP_ADDRESSMODE, wrapV: Texture.CLAMP_ADDRESSMODE },
  );

  const sandstoneBump = makeTex(
    "canyonSandstoneBump",
    256,
    256,
    scene,
    (ctx, size) => {
      ctx.fillStyle = "rgb(128,128,255)";
      ctx.fillRect(0, 0, size, size);
      for (let y = 0; y < size; y += 4) {
        const ny = Math.floor(128 + Math.sin(y * 0.24) * 26 + Math.cos(y * 0.09) * 14);
        ctx.fillStyle = `rgb(128,${ny},250)`;
        ctx.fillRect(0, y, size, 4);
      }
    },
    { wrapU: Texture.WRAP_ADDRESSMODE, wrapV: Texture.CLAMP_ADDRESSMODE },
  );

  // 5. Desert sand ripples
  const sand = makeTex(
    "canyonDesertSand",
    512,
    512,
    scene,
    (ctx, size) => {
      ctx.fillStyle = "#ba623e";
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 24; i++) {
        const baseY = (i / 24) * size;
        ctx.beginPath();
        ctx.moveTo(0, baseY);
        for (let x = 0; x <= size; x += 16) {
          const y = baseY + Math.sin((x / size) * Math.PI * 2 * 2 + i * 0.6) * 5;
          ctx.lineTo(x, y);
        }
        ctx.lineWidth = 10;
        ctx.strokeStyle = i % 2 === 0 ? "rgba(244, 174, 118, 0.16)" : "rgba(108, 38, 22, 0.14)";
        ctx.stroke();
      }
      let seed = 4242;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      for (let i = 0; i < 9000; i++) {
        ctx.fillStyle = rand() > 0.5 ? "rgba(248, 188, 134, 0.18)" : "rgba(88, 30, 18, 0.16)";
        ctx.fillRect(rand() * size, rand() * size, 2, 2);
      }
    },
    { wrapU: Texture.WRAP_ADDRESSMODE, wrapV: Texture.WRAP_ADDRESSMODE },
  );
  sand.uScale = 85;
  sand.vScale = 85;

  // 6. Start / Finish Checkerboard
  const checker = makeTex(
    "trackFinishChecker",
    512,
    128,
    scene,
    (ctx, w, h) => {
      const cols = 16;
      const rows = 4;
      const cw = w / cols;
      const ch = h / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? "#f8fafc" : "#111827";
          ctx.fillRect(c * cw, r * ch, cw, ch);
        }
      }
    },
    { wrapU: Texture.CLAMP_ADDRESSMODE, wrapV: Texture.CLAMP_ADDRESSMODE },
  );

  // 7. Curved Jump Ramp Deck
  const ramp = makeTex(
    "trackRampChevron",
    256,
    512,
    scene,
    (ctx, w, h) => {
      const deckGrad = ctx.createLinearGradient(0, 0, w, 0);
      deckGrad.addColorStop(0, "#141c27");
      deckGrad.addColorStop(0.5, "#233042");
      deckGrad.addColorStop(1, "#141c27");
      ctx.fillStyle = deckGrad;
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = "#ffae1c";
      ctx.lineWidth = 22;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (let y = 78; y < h; y += 116) {
        ctx.beginPath();
        ctx.moveTo(46, y + 54);
        ctx.lineTo(w / 2, y);
        ctx.lineTo(w - 46, y + 54);
        ctx.stroke();
      }
      ctx.fillStyle = "#00e5ff";
      ctx.fillRect(0, 0, 14, h);
      ctx.fillRect(w - 14, 0, 14, h);
    },
    { wrapU: Texture.CLAMP_ADDRESSMODE, wrapV: Texture.CLAMP_ADDRESSMODE },
  );

  // 8. Start Gantry Banner
  const gantryBanner = makeTex(
    "trackGantryBanner",
    1024,
    192,
    scene,
    (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, "#0b1522");
      grad.addColorStop(0.5, "#172b42");
      grad.addColorStop(1, "#0b1522");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = "#ff9f1c";
      ctx.fillRect(0, 0, w, 12);
      ctx.fillStyle = "#00e5ff";
      ctx.fillRect(0, h - 12, w, 12);

      ctx.fillStyle = "#f8fafc";
      ctx.font = "italic 900 72px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("RUMBLE RUSH  \u00b7  NEON CANYON", w / 2, h / 2 + 2);
    },
    { wrapU: Texture.CLAMP_ADDRESSMODE, wrapV: Texture.CLAMP_ADDRESSMODE },
  );

  // 9. Animated Turbo Boost Pad
  const boostPad = makeTex(
    "trackBoostPad",
    256,
    512,
    scene,
    (ctx, w, h) => {
      const bg = ctx.createLinearGradient(0, 0, w, 0);
      bg.addColorStop(0, "#041624");
      bg.addColorStop(0.5, "#092a40");
      bg.addColorStop(1, "#041624");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (let i = 0; i < 4; i++) {
        const y = i * 128 + 38;
        ctx.strokeStyle = i % 2 === 0 ? "#00f0ff" : "#56f7ff";
        ctx.lineWidth = 22;
        ctx.beginPath();
        ctx.moveTo(42, y + 60);
        ctx.lineTo(w / 2, y);
        ctx.lineTo(w - 42, y + 60);
        ctx.stroke();
      }
      ctx.fillStyle = "#00f0ff";
      ctx.fillRect(0, 0, 12, h);
      ctx.fillRect(w - 12, 0, 12, h);
    },
    { wrapU: Texture.CLAMP_ADDRESSMODE, wrapV: Texture.WRAP_ADDRESSMODE },
  );

  // 10. Rounded Corner Chevron Warning Signs
  const makeChevron = (name: string, direction: -1 | 1) =>
    makeTex(
      name,
      256,
      128,
      scene,
      (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = "#101620";
        ctx.beginPath();
        ctx.roundRect(6, 6, w - 12, h - 12, 18);
        ctx.fill();

        ctx.strokeStyle = "#ff9f1c";
        ctx.lineWidth = 7;
        ctx.stroke();

        ctx.strokeStyle = "#ffbe2e";
        ctx.lineWidth = 18;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (const cx of [74, 140, 204]) {
          ctx.beginPath();
          if (direction > 0) {
            ctx.moveTo(cx - 24, 30);
            ctx.lineTo(cx + 12, 64);
            ctx.lineTo(cx - 24, 98);
          } else {
            ctx.moveTo(cx + 24, 30);
            ctx.lineTo(cx - 12, 64);
            ctx.lineTo(cx + 24, 98);
          }
          ctx.stroke();
        }
      },
      { wrapU: Texture.CLAMP_ADDRESSMODE, wrapV: Texture.CLAMP_ADDRESSMODE, hasAlpha: true },
    );

  const chevronRight = makeChevron("trackChevronRight", 1);
  const chevronLeft = makeChevron("trackChevronLeft", -1);

  return {
    asphaltMap,
    asphaltBump,
    asphaltRoughness,
    curb,
    barrier,
    sandstoneMap,
    sandstoneBump,
    sand,
    checker,
    ramp,
    gantryBanner,
    boostPad,
    chevronRight,
    chevronLeft,
    dispose: () => {
      asphaltMap.dispose();
      asphaltBump.dispose();
      asphaltRoughness.dispose();
      curb.dispose();
      barrier.dispose();
      sandstoneMap.dispose();
      sandstoneBump.dispose();
      sand.dispose();
      checker.dispose();
      ramp.dispose();
      gantryBanner.dispose();
      boostPad.dispose();
      chevronRight.dispose();
      chevronLeft.dispose();
    },
  };
}
