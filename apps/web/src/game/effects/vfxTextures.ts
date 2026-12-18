import * as THREE from "three";

let smokeTex: THREE.CanvasTexture | null = null;
let sparkTex: THREE.CanvasTexture | null = null;
let skidTex: THREE.CanvasTexture | null = null;
let underglowTex: THREE.CanvasTexture | null = null;
let contactShadowTex: THREE.CanvasTexture | null = null;
let plasmaFlameTex: THREE.CanvasTexture | null = null;
let tireTreadTex: THREE.CanvasTexture | null = null;

/**
 * Multi-lobe soft radial cloud texture for drift smoke, dust, explosions, and engine plumes.
 * Smooth alpha falloff to zero eliminates faceted low-poly particle edges.
 */
export function getSoftSmokeTexture(): THREE.CanvasTexture {
  if (smokeTex) return smokeTex;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const lobes: ReadonlyArray<[number, number, number, number]> = [
      [64, 64, 58, 0.72],
      [48, 56, 38, 0.42],
      [80, 58, 36, 0.4],
      [62, 78, 36, 0.38],
      [58, 46, 32, 0.34],
    ];
    for (const [cx, cy, r, alpha] of lobes) {
      const grad = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
      grad.addColorStop(0, `rgba(255,255,255,${alpha})`);
      grad.addColorStop(0.45, `rgba(255,255,255,${alpha * 0.55})`);
      grad.addColorStop(0.78, `rgba(255,255,255,${alpha * 0.14})`);
      grad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  smokeTex = new THREE.CanvasTexture(canvas);
  smokeTex.colorSpace = THREE.SRGBColorSpace;
  return smokeTex;
}

/**
 * Bright hot-core streak texture for additive drift sparks, boost embers, and impacts.
 */
export function getGlowSparkTexture(): THREE.CanvasTexture {
  if (sparkTex) return sparkTex;
  const w = 128;
  const h = 64;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(1, 0.42);
    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, w * 0.48);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.22, "rgba(255,255,255,0.9)");
    grad.addColorStop(0.55, "rgba(255,255,255,0.28)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, w * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  sparkTex = new THREE.CanvasTexture(canvas);
  sparkTex.colorSpace = THREE.SRGBColorSpace;
  return sparkTex;
}

/**
 * Feathered dual-rib tire rubber skid mark that blends naturally onto asphalt.
 */
export function getFeatheredSkidTexture(): THREE.CanvasTexture {
  if (skidTex) return skidTex;
  const w = 64;
  const h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    // Horizontal tread ribs with soft edge falloff
    const across = ctx.createLinearGradient(0, 0, w, 0);
    across.addColorStop(0, "rgba(10,12,16,0)");
    across.addColorStop(0.18, "rgba(10,12,16,0.72)");
    across.addColorStop(0.36, "rgba(10,12,16,0.52)");
    across.addColorStop(0.5, "rgba(10,12,16,0.32)");
    across.addColorStop(0.64, "rgba(10,12,16,0.52)");
    across.addColorStop(0.82, "rgba(10,12,16,0.72)");
    across.addColorStop(1, "rgba(10,12,16,0)");
    ctx.fillStyle = across;
    ctx.fillRect(0, 0, w, h);

    // Longitudinal feather mask at top & bottom ends
    ctx.globalCompositeOperation = "destination-in";
    const along = ctx.createLinearGradient(0, 0, 0, h);
    along.addColorStop(0, "rgba(255,255,255,0)");
    along.addColorStop(0.18, "rgba(255,255,255,1)");
    along.addColorStop(0.82, "rgba(255,255,255,1)");
    along.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = along;
    ctx.fillRect(0, 0, w, h);
  }
  skidTex = new THREE.CanvasTexture(canvas);
  skidTex.colorSpace = THREE.SRGBColorSpace;
  return skidTex;
}

/**
 * Soft elliptical underglow halo texture replacing sharp rectangular planes under vehicles.
 */
export function getSoftUnderglowTexture(): THREE.CanvasTexture {
  if (underglowTex) return underglowTex;
  const w = 256;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(1, h / w);
    const grad = ctx.createRadialGradient(0, 0, w * 0.08, 0, 0, w * 0.48);
    grad.addColorStop(0, "rgba(255,255,255,0.68)");
    grad.addColorStop(0.45, "rgba(255,255,255,0.36)");
    grad.addColorStop(0.76, "rgba(255,255,255,0.10)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, w * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  underglowTex = new THREE.CanvasTexture(canvas);
  underglowTex.colorSpace = THREE.SRGBColorSpace;
  return underglowTex;
}

/**
 * Soft ambient-occlusion ground contact shadow grounding every vehicle on asphalt.
 */
export function getContactShadowTexture(): THREE.CanvasTexture {
  if (contactShadowTex) return contactShadowTex;
  const w = 256;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w * 0.5, h * 0.5);
    ctx.scale(1, h / w);
    const grad = ctx.createRadialGradient(0, 0, w * 0.14, 0, 0, w * 0.48);
    grad.addColorStop(0, "rgba(4,7,12,0.78)");
    grad.addColorStop(0.55, "rgba(4,7,12,0.48)");
    grad.addColorStop(0.82, "rgba(4,7,12,0.14)");
    grad.addColorStop(1, "rgba(4,7,12,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, w * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  contactShadowTex = new THREE.CanvasTexture(canvas);
  contactShadowTex.colorSpace = THREE.SRGBColorSpace;
  return contactShadowTex;
}

/**
 * Smooth longitudinal plasma thruster texture with subtle shock-diamond modulation
 * and feathered alpha tip for additive LatheGeometry exhaust plumes.
 */
export function getPlasmaFlameTexture(): THREE.CanvasTexture {
  if (plasmaFlameTex) return plasmaFlameTex;
  const w = 64;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    // V=1 at nozzle throat (top of canvas), V=0 at feathered tip (bottom)
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "rgba(255,255,255,0.98)");
    grad.addColorStop(0.18, "rgba(255,255,255,0.92)");
    grad.addColorStop(0.42, "rgba(255,255,255,0.72)");
    grad.addColorStop(0.72, "rgba(255,255,255,0.28)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle shock-diamond energy bands
    for (const bandY of [48, 108, 162]) {
      const band = ctx.createLinearGradient(0, bandY - 18, 0, bandY + 18);
      band.addColorStop(0, "rgba(255,255,255,0)");
      band.addColorStop(0.5, "rgba(255,255,255,0.38)");
      band.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = band;
      ctx.fillRect(0, bandY - 18, w, 36);
    }
  }
  plasmaFlameTex = new THREE.CanvasTexture(canvas);
  plasmaFlameTex.colorSpace = THREE.SRGBColorSpace;
  return plasmaFlameTex;
}

/**
 * Subtle directional racing-slick & rain-groove bump texture for curved tire treads.
 */
export function getTireTreadTexture(): THREE.CanvasTexture {
  if (tireTreadTex) return tireTreadTex;
  const w = 256;
  const h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#888888";
    ctx.fillRect(0, 0, w, h);
    // Circumferential grooves
    ctx.fillStyle = "#353535";
    ctx.fillRect(0, 36, w, 8);
    ctx.fillRect(0, 84, w, 8);
    // Diagonal sipes
    ctx.strokeStyle = "#484848";
    ctx.lineWidth = 5;
    for (let x = -32; x < w + 32; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 6);
      ctx.lineTo(x + 14, 34);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x, 122);
      ctx.lineTo(x + 14, 94);
      ctx.stroke();
    }
  }
  tireTreadTex = new THREE.CanvasTexture(canvas);
  tireTreadTex.wrapS = THREE.RepeatWrapping;
  tireTreadTex.wrapT = THREE.ClampToEdgeWrapping;
  tireTreadTex.repeat.set(6, 1);
  return tireTreadTex;
}
