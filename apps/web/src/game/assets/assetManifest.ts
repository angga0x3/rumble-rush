export interface AssetEntry {
  id: string;
  category: "vehicle" | "track" | "texture" | "audio";
  source: "procedural" | "gltf";
  targetPath: string;
  sprint: number;
}

/**
 * Central asset registry bridging sculpted procedural Sprint 2 assets
 * with optional Draco-compressed GLB/KTX2 production overrides.
 */
export const ASSET_MANIFEST: readonly AssetEntry[] = [
  {
    id: "vx-01-striker",
    category: "vehicle",
    source: "procedural",
    targetPath: "/assets/vehicles/vx-01-striker.glb",
    sprint: 2,
  },
  {
    id: "rs-04-viper",
    category: "vehicle",
    source: "procedural",
    targetPath: "/assets/vehicles/rs-04-viper.glb",
    sprint: 2,
  },
  {
    id: "mk-07-titan",
    category: "vehicle",
    source: "procedural",
    targetPath: "/assets/vehicles/mk-07-titan.glb",
    sprint: 2,
  },
  {
    id: "neon-canyon-circuit",
    category: "track",
    source: "procedural",
    targetPath: "/assets/tracks/neon-canyon.glb",
    sprint: 2,
  },
  {
    id: "neon-canyon-boost-pad",
    category: "track",
    source: "procedural",
    targetPath: "/assets/tracks/boost-pad.glb",
    sprint: 2,
  },
  {
    id: "neon-canyon-arch",
    category: "track",
    source: "procedural",
    targetPath: "/assets/tracks/canyon-arch.glb",
    sprint: 2,
  },
  {
    id: "asphalt-racing-albedo",
    category: "texture",
    source: "procedural",
    targetPath: "/assets/textures/asphalt-racing.webp",
    sprint: 2,
  },
  {
    id: "desert-sand-albedo",
    category: "texture",
    source: "procedural",
    targetPath: "/assets/textures/desert-sand.webp",
    sprint: 2,
  },
] as const;
