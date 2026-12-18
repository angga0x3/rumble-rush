import {
  Color3,
  Constants,
  Effect,
  MeshBuilder,
  ShaderMaterial,
  type Mesh,
  type Scene,
  type TransformNode,
} from "@babylonjs/core";

const SHIELD_SHADER_NAME = "rumbleAegisFresnelShield";

function ensureShieldShaderRegistered(): void {
  if (Effect.ShadersStore[`${SHIELD_SHADER_NAME}VertexShader`]) return;
  Effect.ShadersStore[`${SHIELD_SHADER_NAME}VertexShader`] = `
    precision highp float;
    attribute vec3 position;
    attribute vec3 normal;
    uniform mat4 world;
    uniform mat4 worldViewProjection;
    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;
    varying vec3 vLocalPos;
    void main() {
      vLocalPos = position;
      vec4 wp = world * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      vWorldNormal = normalize(mat3(world) * normal);
      gl_Position = worldViewProjection * vec4(position, 1.0);
    }
  `;
  Effect.ShadersStore[`${SHIELD_SHADER_NAME}FragmentShader`] = `
    precision highp float;
    uniform float uTime;
    uniform float uOpacity;
    uniform float uFlash;
    uniform vec3 uCameraPos;
    uniform vec3 uColorA;
    uniform vec3 uColorB;
    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;
    varying vec3 vLocalPos;

    void main() {
      vec3 viewDir = normalize(uCameraPos - vWorldPos);
      vec3 norm = normalize(vWorldNormal);
      float ndotv = abs(dot(norm, viewDir));
      float fresnel = pow(1.0 - ndotv, 2.35);

      float waveA = sin(vLocalPos.z * 9.0 - uTime * 5.2 + vLocalPos.y * 5.0) * 0.5 + 0.5;
      float waveB = cos(vLocalPos.x * 11.0 + uTime * 3.8 - vLocalPos.y * 6.5) * 0.5 + 0.5;
      float energy = smoothstep(0.68, 0.96, waveA * 0.58 + waveB * 0.42);

      vec3 col = mix(uColorA, uColorB, fresnel * 0.72 + energy * 0.28);
      col = mix(col, vec3(1.0, 1.0, 1.0), uFlash * 0.78);

      float alpha = (0.07 + fresnel * 0.8 + energy * 0.22 + uFlash * 0.36) * uOpacity;
      gl_FragColor = vec4(col * (1.2 + uFlash * 0.8), clamp(alpha, 0.0, 0.92));
    }
  `;
}

/**
 * Smooth additive Fresnel energy-field Aegis Shield dome for Babylon.js vehicles.
 */
export class BabylonShieldDome {
  public readonly mesh: Mesh;
  private readonly mat: ShaderMaterial;

  constructor(
    name: string,
    parent: TransformNode,
    scale: [number, number, number],
    scene: Scene,
  ) {
    ensureShieldShaderRegistered();
    this.mesh = MeshBuilder.CreateSphere(name, { diameter: 2, segments: 18 }, scene);
    this.mesh.position.set(0, 0.78, 0.08);
    this.mesh.scaling.set(scale[0], scale[1], scale[2]);
    this.mesh.isPickable = false;
    this.mesh.isVisible = false;
    this.mesh.parent = parent;

    this.mat = new ShaderMaterial(
      `${name}_mat`,
      scene,
      { vertex: SHIELD_SHADER_NAME, fragment: SHIELD_SHADER_NAME },
      {
        attributes: ["position", "normal"],
        uniforms: [
          "world",
          "worldViewProjection",
          "uTime",
          "uOpacity",
          "uFlash",
          "uCameraPos",
          "uColorA",
          "uColorB",
        ],
        needAlphaBlending: true,
      },
    );
    this.mat.alphaMode = Constants.ALPHA_ADD;
    this.mat.backFaceCulling = false;
    this.mat.disableDepthWrite = true;
    this.mat.setFloat("uTime", 0);
    this.mat.setFloat("uOpacity", 0);
    this.mat.setFloat("uFlash", 0);
    this.mat.setColor3("uColorA", Color3.FromHexString("#10b981"));
    this.mat.setColor3("uColorB", Color3.FromHexString("#38bdf8"));
    this.mesh.material = this.mat;
  }

  public update(
    remaining: number,
    flash: number,
    elapsedSeconds: number,
    cameraPos: { x: number; y: number; z: number },
  ): void {
    const active = remaining > 0;
    this.mesh.isVisible = active;
    if (!active) return;

    const flicker = remaining < 1.2 ? 0.55 + 0.45 * Math.sin(elapsedSeconds * 26) : 1;
    const pulse = 1 + Math.sin(elapsedSeconds * 5.2) * 0.02 + flash * 0.07;
    this.mesh.scaling.set(
      this.baseScaleX * pulse,
      this.baseScaleY * pulse,
      this.baseScaleZ * pulse,
    );
    this.mat.setFloat("uTime", elapsedSeconds);
    this.mat.setFloat("uOpacity", flicker);
    this.mat.setFloat("uFlash", Math.min(1, flash));
    this.mat.setVector3("uCameraPos", cameraPos as never);
  }

  private get baseScaleX(): number {
    return this._baseScale[0];
  }
  private get baseScaleY(): number {
    return this._baseScale[1];
  }
  private get baseScaleZ(): number {
    return this._baseScale[2];
  }
  private readonly _baseScale: [number, number, number] = [1.85, 1.35, 3.1];

  public setBaseScale(scale: [number, number, number]): void {
    this._baseScale[0] = scale[0];
    this._baseScale[1] = scale[1];
    this._baseScale[2] = scale[2];
  }

  public dispose(): void {
    this.mesh.dispose();
    this.mat.dispose();
  }
}
