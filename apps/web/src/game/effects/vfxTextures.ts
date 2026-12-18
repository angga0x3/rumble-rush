import { DynamicTexture, Texture, type Scene } from "@babylonjs/core";

export interface VfxTexturePack {
  softSmoke: DynamicTexture;
  glowSpark: DynamicTexture;
  featheredSkid: DynamicTexture;
  softUnderglow: DynamicTexture;
  contactShadow: DynamicTexture;
  plasmaFlame: DynamicTexture;
  tireTread: DynamicTexture;
  dispose: () => void;
}

function makeDynTex(
  name: string,
  width: number,
  height: number,
  scene: Scene,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  wrapU: number = Texture.CLAMP_ADDRESSMODE,
  wrapV: number = Texture.CLAMP_ADDRESSMODE,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width, height }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  draw(ctx, width, height);
  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = wrapU;
  tex.wrapV = wrapV;
  return tex;
}

/**
 * Generates procedural soft VFX & vehicle detail DynamicTextures scoped cleanly to a Babylon Scene:
 *  - Soft layered radial smoke clouds (zero harsh edges)
 *  - Hot-core additive spark streaks
 *  - Dual-rib feathered rubber tire skid marks
 *  - Elliptical neon underglow & ambient contact shadows
 *  - Longitudinal plasma thruster flame with shock-diamond rings
 *  - Directional racing tire tread bump map
 */
export function createVfxTexturePack(scene: Scene): VfxTexturePack {
  const softSmoke = makeDynTex("vfxSoftSmoke", 128, 128, scene, (ctx, size) => {
    ctx.clearRect(0, 0, size, size);
    const lobes = [
      { x: 64, y: 64, r: 58, a: 0.72 },
      { x: 46, y: 56, r: 38, a: 0.45 },
      { x: 82, y: 58, r: 36, a: 0.42 },
      { x: 62, y: 80, r: 36, a: 0.4 },
      { x: 66, y: 46, r: 34, a: 0.38 },
    ];
    for (const l of lobes) {
      const g = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r);
      g.addColorStop(0, `rgba(255,255,255,${l.a})`);
      g.addColorStop(0.45, `rgba(244,247,252,${l.a * 0.55})`);
      g.addColorStop(0.78, `rgba(226,232,240,${l.a * 0.16})`);
      g.addColorStop(1, "rgba(226,232,240,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }
  });

  const glowSpark = makeDynTex("vfxGlowSpark", 128, 128, scene, (ctx, size) => {
    ctx.clearRect(0, 0, size, size);
    const halo = ctx.createRadialGradient(64, 64, 0, 64, 64, 60);
    halo.addColorStop(0, "rgba(255,255,255,1)");
    halo.addColorStop(0.18, "rgba(255,250,235,0.92)");
    halo.addColorStop(0.44, "rgba(255,220,160,0.42)");
    halo.addColorStop(0.74, "rgba(255,180,90,0.10)");
    halo.addColorStop(1, "rgba(255,160,60,0)");
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, size, size);
  });

  const featheredSkid = makeDynTex("vfxFeatheredSkid", 64, 128, scene, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const vFade = ctx.createLinearGradient(0, 0, 0, h);
    vFade.addColorStop(0, "rgba(18,22,28,0)");
    vFade.addColorStop(0.18, "rgba(18,22,28,0.92)");
    vFade.addColorStop(0.82, "rgba(18,22,28,0.92)");
    vFade.addColorStop(1, "rgba(18,22,28,0)");
    ctx.fillStyle = vFade;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = "destination-in";
    const hMask = ctx.createLinearGradient(0, 0, w, 0);
    hMask.addColorStop(0, "rgba(255,255,255,0)");
    hMask.addColorStop(0.14, "rgba(255,255,255,0.95)");
    hMask.addColorStop(0.4, "rgba(255,255,255,0.85)");
    hMask.addColorStop(0.5, "rgba(255,255,255,0.28)");
    hMask.addColorStop(0.6, "rgba(255,255,255,0.85)");
    hMask.addColorStop(0.86, "rgba(255,255,255,0.95)");
    hMask.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = hMask;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
  });

  const softUnderglow = makeDynTex("vfxSoftUnderglow", 128, 256, scene, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(1, h / w);
    const g = ctx.createRadialGradient(0, 0, 4, 0, 0, w * 0.49);
    g.addColorStop(0, "rgba(255,255,255,0.85)");
    g.addColorStop(0.42, "rgba(255,255,255,0.45)");
    g.addColorStop(0.74, "rgba(255,255,255,0.12)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(-w / 2, -w / 2, w, w);
    ctx.restore();
  });

  const contactShadow = makeDynTex("vfxContactShadow", 128, 256, scene, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(1, h / w);
    const g = ctx.createRadialGradient(0, 0, 8, 0, 0, w * 0.48);
    g.addColorStop(0, "rgba(5,9,14,0.86)");
    g.addColorStop(0.54, "rgba(5,9,14,0.68)");
    g.addColorStop(0.78, "rgba(5,9,14,0.22)");
    g.addColorStop(1, "rgba(5,9,14,0)");
    ctx.fillStyle = g;
    ctx.fillRect(-w / 2, -w / 2, w, w);
    ctx.restore();
  });

  const plasmaFlame = makeDynTex("vfxPlasmaFlame", 64, 128, scene, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.24, "rgba(255,255,255,0.92)");
    g.addColorStop(0.58, "rgba(255,255,255,0.48)");
    g.addColorStop(0.85, "rgba(255,255,255,0.12)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    for (const y of [22, 50, 78]) {
      const band = ctx.createLinearGradient(0, y - 8, 0, y + 8);
      band.addColorStop(0, "rgba(255,255,255,0)");
      band.addColorStop(0.5, "rgba(255,255,255,0.34)");
      band.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = band;
      ctx.fillRect(0, y - 8, w, 16);
    }
  });

  const tireTread = makeDynTex(
    "vfxTireTread",
    256,
    256,
    scene,
    (ctx, size) => {
      ctx.fillStyle = "rgb(128,128,255)";
      ctx.fillRect(0, 0, size, size);
      ctx.strokeStyle = "rgb(128,104,248)";
      ctx.lineWidth = 6;
      for (let y = -size; y < size * 2; y += 22) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size * 0.5, y + 18);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
      ctx.fillStyle = "rgb(108,128,248)";
      ctx.fillRect(size * 0.34, 0, 7, size);
      ctx.fillRect(size * 0.64, 0, 7, size);
    },
    Texture.WRAP_ADDRESSMODE,
    Texture.WRAP_ADDRESSMODE,
  );
  tireTread.hasAlpha = false;
  tireTread.uScale = 2;
  tireTread.vScale = 6;

  return {
    softSmoke,
    glowSpark,
    featheredSkid,
    softUnderglow,
    contactShadow,
    plasmaFlame,
    tireTread,
    dispose: () => {
      softSmoke.dispose();
      glowSpark.dispose();
      featheredSkid.dispose();
      softUnderglow.dispose();
      contactShadow.dispose();
      plasmaFlame.dispose();
      tireTread.dispose();
    },
  };
}
