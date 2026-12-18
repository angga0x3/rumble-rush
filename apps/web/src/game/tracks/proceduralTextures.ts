import * as THREE from "three";

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap?: THREE.CanvasTexture;
}

/**
 * Generates high-resolution procedural PBR asphalt textures (albedo + bump + roughness)
 * with realistic rubber racing grooves, aggregate grain, and crisp anti-aliased lane markings.
 */
export function createAsphaltTextures(): PbrTextureSet {
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = 512;
  bumpCanvas.height = 512;
  const bCtx = bumpCanvas.getContext("2d");

  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = 512;
  roughCanvas.height = 512;
  const rCtx = roughCanvas.getContext("2d");

  if (ctx) {
    // Deep warm charcoal motorsport asphalt
    ctx.fillStyle = "#20242b";
    ctx.fillRect(0, 0, size, size);

    // Soft tire-rubber racing grooves along left & right wheel tracks
    const drawGroove = (x0: number, x1: number, alpha: number) => {
      const grad = ctx.createLinearGradient(size * x0, 0, size * x1, 0);
      grad.addColorStop(0, "rgba(8,10,14,0)");
      grad.addColorStop(0.5, `rgba(8,10,14,${alpha})`);
      grad.addColorStop(1, "rgba(8,10,14,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(size * x0, 0, size * (x1 - x0), size);
    };
    drawGroove(0.14, 0.44, 0.34);
    drawGroove(0.56, 0.86, 0.34);

    // Subtle dusty desert terracotta edge drift along road shoulders
    const edgeL = ctx.createLinearGradient(0, 0, size * 0.08, 0);
    edgeL.addColorStop(0, "rgba(182, 98, 60, 0.28)");
    edgeL.addColorStop(1, "rgba(182, 98, 60, 0)");
    ctx.fillStyle = edgeL;
    ctx.fillRect(0, 0, size * 0.08, size);

    const edgeR = ctx.createLinearGradient(size * 0.92, 0, size, 0);
    edgeR.addColorStop(0, "rgba(182, 98, 60, 0)");
    edgeR.addColorStop(1, "rgba(182, 98, 60, 0.28)");
    ctx.fillStyle = edgeR;
    ctx.fillRect(size * 0.92, 0, size * 0.08, size);

    // Fine deterministic mineral aggregate
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 38000; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const shade = Math.floor(24 + rand() * 38);
      ctx.fillStyle = `rgba(${shade},${shade + 2},${shade + 6},0.65)`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Crisp outer white boundary lines
    ctx.fillStyle = "rgba(241, 245, 249, 0.88)";
    ctx.fillRect(size * 0.044, 0, size * 0.017, size);
    ctx.fillRect(size * 0.939, 0, size * 0.017, size);

    // Smooth dashed amber centerline with rounded caps
    ctx.fillStyle = "rgba(247, 173, 46, 0.78)";
    const dashW = size * 0.015;
    for (const y of [56, 568]) {
      ctx.beginPath();
      ctx.roundRect((size - dashW) * 0.5, y, dashW, 210, dashW * 0.5);
      ctx.fill();
    }

    // Subtle illuminated cyan racing-guide ticks
    ctx.fillStyle = "rgba(0, 229, 255, 0.22)";
    for (const y of [130, 642]) {
      ctx.beginPath();
      ctx.roundRect(size * 0.33 - 3, y, 6, 130, 3);
      ctx.roundRect(size * 0.67 - 3, y, 6, 130, 3);
      ctx.fill();
    }
  }

  if (bCtx) {
    bCtx.fillStyle = "#808080";
    bCtx.fillRect(0, 0, 512, 512);
    let seed = 7331;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 24000; i++) {
      const v = Math.floor(92 + rand() * 72);
      bCtx.fillStyle = `rgb(${v},${v},${v})`;
      bCtx.fillRect(rand() * 512, rand() * 512, 2, 2);
    }
  }

  if (rCtx) {
    // Slightly glossier along polished rubber grooves, rougher at sandy shoulders
    rCtx.fillStyle = "#c8c8c8";
    rCtx.fillRect(0, 0, 512, 512);
    const drawSheen = (x0: number, x1: number) => {
      const g = rCtx.createLinearGradient(512 * x0, 0, 512 * x1, 0);
      g.addColorStop(0, "rgba(110,110,110,0)");
      g.addColorStop(0.5, "rgba(95,95,95,0.65)");
      g.addColorStop(1, "rgba(110,110,110,0)");
      rCtx.fillStyle = g;
      rCtx.fillRect(512 * x0, 0, 512 * (x1 - x0), 512);
    };
    drawSheen(0.14, 0.44);
    drawSheen(0.56, 0.86);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.ClampToEdgeWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap, roughnessMap };
}

export function createAsphaltTexture(): THREE.CanvasTexture {
  return createAsphaltTextures().map;
}

/**
 * Smooth painted-concrete apex rumble curb texture replacing sharp vertex-colored triangles.
 */
export function createCurbTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    // 2 crisp alternating blocks per V tile
    ctx.fillStyle = "#f1f5f9";
    ctx.fillRect(0, 0, w, h * 0.5);
    ctx.fillStyle = "#e84a2a";
    ctx.fillRect(0, h * 0.5, w, h * 0.5);

    // Subtle beveled 3D shading across the curved profile
    const bevel = ctx.createLinearGradient(0, 0, w, 0);
    bevel.addColorStop(0, "rgba(15,23,42,0.32)");
    bevel.addColorStop(0.22, "rgba(255,255,255,0.14)");
    bevel.addColorStop(0.75, "rgba(255,255,255,0.06)");
    bevel.addColorStop(1, "rgba(15,23,42,0.28)");
    ctx.fillStyle = bevel;
    ctx.fillRect(0, 0, w, h);

    // Subtle expansion seam between painted blocks
    ctx.fillStyle = "rgba(15,23,42,0.28)";
    ctx.fillRect(0, h * 0.5 - 2, w, 4);
    ctx.fillRect(0, h - 2, w, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Smooth precast concrete & carbon-steel barrier texture with subtle expansion joints.
 */
export function createBarrierTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, "#1c232e");
    grad.addColorStop(0.38, "#293342");
    grad.addColorStop(0.56, "#323f52");
    grad.addColorStop(1, "#181e28");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle expansion panel seams
    ctx.fillStyle = "rgba(8, 12, 18, 0.45)";
    for (const y of [0, 128, 256, 384]) {
      ctx.fillRect(0, y, w, 3);
      ctx.fillStyle = "rgba(148, 163, 184, 0.14)";
      ctx.fillRect(0, y + 3, w, 2);
      ctx.fillStyle = "rgba(8, 12, 18, 0.45)";
    }

    // Fine brushed metal grain
    let seed = 31337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 4500; i++) {
      const shade = Math.floor(32 + rand() * 32);
      ctx.fillStyle = `rgba(${shade},${shade + 6},${shade + 14},0.22)`;
      ctx.fillRect(rand() * w, rand() * h, 2, 6);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Smooth wind-eroded horizontal desert canyon sandstone strata (albedo + bump)
 * for smooth sculpted mesas, natural arches, and rounded boulders.
 */
export function createSandstoneTextures(): PbrTextureSet {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = 256;
  bumpCanvas.height = 256;
  const bCtx = bumpCanvas.getContext("2d");

  const bands: ReadonlyArray<[number, string]> = [
    [0.0, "#7c2e20"],
    [0.14, "#9d3e28"],
    [0.26, "#c25836"],
    [0.36, "#d97848"],
    [0.45, "#a6432a"],
    [0.57, "#ce673d"],
    [0.68, "#e38c56"],
    [0.77, "#b54b2e"],
    [0.88, "#d47244"],
    [1.0, "#eb9f67"],
  ];

  if (ctx) {
    // Base vertical stratification gradient (V=0 bottom -> V=1 top)
    const base = ctx.createLinearGradient(0, size, 0, 0);
    for (const [stop, color] of bands) {
      base.addColorStop(stop, color);
    }
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);

    // Organic wavy horizontal sedimentary strata ribbons
    for (let i = 0; i < 36; i++) {
      const baseY = (i / 36) * size;
      const amp = 3 + (i % 4) * 2.2;
      const freq = 2 + (i % 3);
      ctx.beginPath();
      ctx.moveTo(0, baseY);
      for (let x = 0; x <= size; x += 8) {
        const y = baseY + Math.sin((x / size) * Math.PI * 2 * freq + i * 1.1) * amp;
        ctx.lineTo(x, y);
      }
      ctx.lineWidth = 3 + (i % 5) * 1.5;
      ctx.strokeStyle =
        i % 3 === 0
          ? "rgba(255, 206, 158, 0.17)"
          : i % 3 === 1
            ? "rgba(74, 22, 14, 0.22)"
            : "rgba(220, 118, 66, 0.16)";
      ctx.stroke();
    }

    // Soft mineral speckle
    let seed = 8842;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 6000; i++) {
      const bright = rand() > 0.5;
      ctx.fillStyle = bright ? "rgba(255,212,168,0.12)" : "rgba(62,18,12,0.14)";
      ctx.fillRect(rand() * size, rand() * size, 3, 2);
    }
  }

  if (bCtx) {
    bCtx.fillStyle = "#808080";
    bCtx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 4) {
      const v = Math.floor(128 + Math.sin(y * 0.22) * 32 + Math.cos(y * 0.57) * 18);
      bCtx.fillStyle = `rgb(${v},${v},${v})`;
      bCtx.fillRect(0, y, 256, 4);
    }
  }

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;

  return { map, bumpMap };
}

export function createDesertSandTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return new THREE.CanvasTexture(canvas);
  }

  ctx.fillStyle = "#ba623e";
  ctx.fillRect(0, 0, size, size);

  // Smooth wind-swept curved desert ripples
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
  for (let i = 0; i < 10000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const bright = rand() > 0.5;
    ctx.fillStyle = bright ? "rgba(248, 188, 134, 0.18)" : "rgba(88, 30, 18, 0.16)";
    ctx.fillRect(x, y, 2, 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(85, 85);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function createCheckerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);

  const cols = 16;
  const rows = 4;
  const cw = canvas.width / cols;
  const ch = canvas.height / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? "#f8fafc" : "#111827";
      ctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function createRampChevronTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);

  const bg = ctx.createLinearGradient(0, 0, 256, 0);
  bg.addColorStop(0, "#141d26");
  bg.addColorStop(0.5, "#1d2936");
  bg.addColorStop(1, "#141d26");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 512);

  // Side amber rails
  ctx.fillStyle = "#ff9f1c";
  ctx.fillRect(0, 0, 16, 512);
  ctx.fillRect(240, 0, 16, 512);

  // Smooth rounded glowing cyan speed chevrons
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let y = 90; y <= 460; y += 110) {
    ctx.strokeStyle = "rgba(0, 229, 255, 0.35)";
    ctx.lineWidth = 34;
    ctx.beginPath();
    ctx.moveTo(46, y + 44);
    ctx.lineTo(128, y - 22);
    ctx.lineTo(210, y + 44);
    ctx.stroke();

    ctx.strokeStyle = "#00e5ff";
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(46, y + 44);
    ctx.lineTo(128, y - 22);
    ctx.lineTo(210, y + 44);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function createGantryBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 160;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);

  const grad = ctx.createLinearGradient(0, 0, 1024, 0);
  grad.addColorStop(0, "#0c131b");
  grad.addColorStop(0.5, "#15212f");
  grad.addColorStop(1, "#0c131b");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 160);

  // Diagonal motorsport amber accent strips on both ends
  ctx.fillStyle = "#ff8c1a";
  for (let i = 0; i < 3; i++) {
    const x = 26 + i * 24;
    ctx.beginPath();
    ctx.moveTo(x, 128);
    ctx.lineTo(x + 13, 128);
    ctx.lineTo(x + 33, 32);
    ctx.lineTo(x + 20, 32);
    ctx.closePath();
    ctx.fill();

    const rx = 998 - i * 24;
    ctx.beginPath();
    ctx.moveTo(rx, 128);
    ctx.lineTo(rx - 13, 128);
    ctx.lineTo(rx - 33, 32);
    ctx.lineTo(rx - 20, 32);
    ctx.closePath();
    ctx.fill();
  }

  // Crisp cyan bottom rule
  ctx.fillStyle = "#00e5ff";
  ctx.fillRect(0, 148, 1024, 12);

  // Title text
  ctx.fillStyle = "#f8fafc";
  ctx.font = "italic 900 52px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("RUMBLE RUSH  //  NEON CANYON", 512, 76);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function createBoostPadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);

  const bg = ctx.createLinearGradient(0, 0, 256, 0);
  bg.addColorStop(0, "#051924");
  bg.addColorStop(0.5, "#0b2e42");
  bg.addColorStop(1, "#051924");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 512);

  // Soft glowing side borders
  ctx.fillStyle = "#00e5ff";
  ctx.fillRect(0, 0, 12, 512);
  ctx.fillRect(244, 0, 12, 512);

  // Smooth rounded stacked forward chevron energy bars (tileable for UV scrolling)
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (let i = 0; i < 4; i++) {
    const y = i * 128 + 64;
    ctx.strokeStyle = "rgba(0, 245, 255, 0.35)";
    ctx.lineWidth = 36;
    ctx.beginPath();
    ctx.moveTo(42, y + 36);
    ctx.lineTo(128, y - 28);
    ctx.lineTo(214, y + 36);
    ctx.stroke();

    ctx.strokeStyle = i % 2 === 0 ? "#00f5ff" : "#7df9ff";
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(42, y + 36);
    ctx.lineTo(128, y - 28);
    ctx.lineTo(214, y + 36);
    ctx.stroke();

    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(64, y + 26);
    ctx.lineTo(128, y - 22);
    ctx.lineTo(192, y + 26);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function createTurnChevronTexture(direction: -1 | 1): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);

  ctx.clearRect(0, 0, 256, 128);
  ctx.fillStyle = "#141a22";
  ctx.beginPath();
  ctx.roundRect(4, 4, 248, 120, 18);
  ctx.fill();

  ctx.strokeStyle = "#ff9f1c";
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(8, 8, 240, 112, 14);
  ctx.stroke();

  // Two smooth rounded bold chevrons pointing right (+1) or left (-1)
  ctx.strokeStyle = "#ff9f1c";
  ctx.lineWidth = 20;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const centers = [88, 168];
  for (const cx of centers) {
    ctx.beginPath();
    if (direction > 0) {
      ctx.moveTo(cx - 24, 28);
      ctx.lineTo(cx + 22, 64);
      ctx.lineTo(cx - 24, 100);
    } else {
      ctx.moveTo(cx + 24, 28);
      ctx.lineTo(cx - 22, 64);
      ctx.lineTo(cx + 24, 100);
    }
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
