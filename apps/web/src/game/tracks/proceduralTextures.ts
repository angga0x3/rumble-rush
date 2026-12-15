import * as THREE from "three";

/**
 * Generates crisp procedural canvas textures so the Sprint 1 scene has genuine
 * surface grain, speed cues, and motorsport signage without external network requests.
 */
export function createAsphaltTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return new THREE.CanvasTexture(canvas);
  }

  // Deep warm charcoal asphalt base
  ctx.fillStyle = "#22252b";
  ctx.fillRect(0, 0, size, size);

  // Subtle darker racing-line rubber grooves
  const grooveLeft = ctx.createLinearGradient(size * 0.18, 0, size * 0.42, 0);
  grooveLeft.addColorStop(0, "rgba(10,12,15,0)");
  grooveLeft.addColorStop(0.5, "rgba(10,12,15,0.28)");
  grooveLeft.addColorStop(1, "rgba(10,12,15,0)");
  ctx.fillStyle = grooveLeft;
  ctx.fillRect(0, 0, size, size);

  const grooveRight = ctx.createLinearGradient(size * 0.58, 0, size * 0.82, 0);
  grooveRight.addColorStop(0, "rgba(10,12,15,0)");
  grooveRight.addColorStop(0.5, "rgba(10,12,15,0.28)");
  grooveRight.addColorStop(1, "rgba(10,12,15,0)");
  ctx.fillStyle = grooveRight;
  ctx.fillRect(0, 0, size, size);

  // Deterministic mineral speckle for speed perception
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 14000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const shade = Math.floor(28 + rand() * 34);
    ctx.fillStyle = `rgb(${shade},${shade + 1},${shade + 4})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Clean outer white shoulder lines
  ctx.fillStyle = "rgba(241, 245, 249, 0.85)";
  ctx.fillRect(size * 0.045, 0, size * 0.018, size);
  ctx.fillRect(size * 0.937, 0, size * 0.018, size);

  // Subtle dashed amber center lane markings
  ctx.fillStyle = "rgba(245, 166, 35, 0.72)";
  const dashW = size * 0.016;
  ctx.fillRect((size - dashW) / 2, 28, dashW, 110);
  ctx.fillRect((size - dashW) / 2, 284, dashW, 110);

  // Faint forward-guide lane ticks
  ctx.fillStyle = "rgba(0, 229, 255, 0.18)";
  ctx.fillRect(size * 0.33, 60, 4, 70);
  ctx.fillRect(size * 0.67, 60, 4, 70);
  ctx.fillRect(size * 0.33, 316, 4, 70);
  ctx.fillRect(size * 0.67, 316, 4, 70);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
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

  ctx.fillStyle = "#b55d3c";
  ctx.fillRect(0, 0, size, size);

  // Wind-swept terracotta ripples
  for (let y = 0; y < size; y += 16) {
    const grad = ctx.createLinearGradient(0, y, 0, y + 16);
    grad.addColorStop(0, "rgba(235, 152, 96, 0.16)");
    grad.addColorStop(0.5, "rgba(112, 42, 24, 0.14)");
    grad.addColorStop(1, "rgba(235, 152, 96, 0.16)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, y, size, 16);
  }

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 9000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const bright = rand() > 0.5;
    ctx.fillStyle = bright ? "rgba(244, 179, 124, 0.22)" : "rgba(88, 30, 18, 0.2)";
    ctx.fillRect(x, y, 3, 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(90, 90);
  texture.colorSpace = THREE.SRGBColorSpace;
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
  return texture;
}

export function createRampChevronTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);

  ctx.fillStyle = "#16202a";
  ctx.fillRect(0, 0, 256, 512);

  // Side amber rails
  ctx.fillStyle = "#ff9f1c";
  ctx.fillRect(0, 0, 18, 512);
  ctx.fillRect(238, 0, 18, 512);

  // Glowing cyan speed chevrons pointing forward
  ctx.strokeStyle = "#00e5ff";
  ctx.lineWidth = 22;
  ctx.lineCap = "square";
  ctx.lineJoin = "miter";
  for (let y = 90; y <= 460; y += 110) {
    ctx.beginPath();
    ctx.moveTo(46, y + 44);
    ctx.lineTo(128, y - 22);
    ctx.lineTo(210, y + 44);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createGantryBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 160;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);

  ctx.fillStyle = "#10161e";
  ctx.fillRect(0, 0, 1024, 160);

  // Diagonal motorsport amber accent strips on both ends
  ctx.fillStyle = "#ff8c1a";
  for (let i = 0; i < 3; i++) {
    const x = 18 + i * 24;
    ctx.beginPath();
    ctx.moveTo(x, 128);
    ctx.lineTo(x + 13, 128);
    ctx.lineTo(x + 33, 32);
    ctx.lineTo(x + 20, 32);
    ctx.closePath();
    ctx.fill();

    const rx = 1006 - i * 24;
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
  ctx.font = "italic 900 50px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("RUMBLE RUSH  //  START", 512, 76);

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

  ctx.fillStyle = "#091822";
  ctx.fillRect(0, 0, 256, 512);

  // Glowing side borders
  ctx.fillStyle = "#00e5ff";
  ctx.fillRect(0, 0, 14, 512);
  ctx.fillRect(242, 0, 14, 512);

  // Repeating stacked forward chevron energy bars (tileable for UV scrolling)
  for (let i = 0; i < 4; i++) {
    const y = i * 128 + 64;
    ctx.strokeStyle = i % 2 === 0 ? "#00f5ff" : "#7df9ff";
    ctx.lineWidth = 22;
    ctx.lineCap = "square";
    ctx.beginPath();
    ctx.moveTo(42, y + 36);
    ctx.lineTo(128, y - 28);
    ctx.lineTo(214, y + 36);
    ctx.stroke();

    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 7;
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

  ctx.fillStyle = "#141a22";
  ctx.fillRect(0, 0, 256, 128);

  ctx.strokeStyle = "#ff9f1c";
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 246, 118);

  // Draw two bold chevrons pointing right (+1) or left (-1)
  ctx.strokeStyle = "#ff9f1c";
  ctx.lineWidth = 22;
  ctx.lineCap = "square";
  const centers = [88, 168];
  for (const cx of centers) {
    ctx.beginPath();
    if (direction > 0) {
      ctx.moveTo(cx - 26, 26);
      ctx.lineTo(cx + 22, 64);
      ctx.lineTo(cx - 26, 102);
    } else {
      ctx.moveTo(cx + 26, 26);
      ctx.lineTo(cx - 22, 64);
      ctx.lineTo(cx + 26, 102);
    }
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
