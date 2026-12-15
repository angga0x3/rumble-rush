export interface SprintChecklistItem {
  id: string;
  label: string;
  completed: boolean;
}

export const SPRINT_1_CHECKLIST: readonly SprintChecklistItem[] = [
  { id: "monorepo", label: "Monorepo pnpm workspace", completed: true },
  { id: "nextjs", label: "Next.js + TypeScript", completed: true },
  { id: "r3f", label: "Integrasi React Three Fiber", completed: true },
  { id: "drei-rapier", label: "Integrasi Drei & Rapier 3D", completed: true },
  { id: "game-canvas", label: "GameCanvas component", completed: true },
  { id: "test-vehicle", label: "3D test vehicle (Striker VX-01)", completed: true },
  { id: "camera", label: "Third-person chase camera", completed: true },
  { id: "neon-canyon", label: "Neon Canyon placeholder scene", completed: true },
  { id: "zustand", label: "Zustand game store (decoupled)", completed: true },
  { id: "verify", label: "Build, unit test & browser test", completed: true },
] as const;

export const SPRINT_2_CHECKLIST: readonly SprintChecklistItem[] = [
  { id: "vehicles-3", label: "3 model kendaraan sculpted + pemilih mobil", completed: true },
  { id: "drift-turbo", label: "Arcade drift 2-tier mini-turbo & boost pads", completed: true },
  { id: "rapier-sensors", label: "Rapier sensor checkpoint, boost pad & kontak dinding", completed: true },
  { id: "raycast-ground", label: "Deteksi ground raycast fisik Rapier", completed: true },
  { id: "track-modular", label: "Barrier solid, chevron tikungan & gapura batu ngarai", completed: true },
  { id: "vfx-pool", label: "VFX pooled (asap drift, percikan, skid marks)", completed: true },
  { id: "camera-v2", label: "Kamera sweep countdown, drift swing & rear-view (B)", completed: true },
  { id: "timer-results", label: "Countdown 3-2-1-GO, lap timer, wrong-way & hasil race", completed: true },
] as const;

export const SPRINT_3_CHECKLIST: readonly SprintChecklistItem[] = [
  { id: "race-manager", label: "Mode Race (8 mobil) vs Time Trial & level AI", completed: true },
  { id: "ai-opponents", label: "7 lawan AI mengikuti spline, salip & pakai nitro", completed: true },
  { id: "positions", label: "Perhitungan posisi real-time (1/8 – 8/8)", completed: true },
  { id: "collisions", label: "Tabrakan antar kendaraan berbasis kapsul & massa", completed: true },
  { id: "damage", label: "Sistem durability, wreck, respawn & blink kebal", completed: true },
  { id: "damage-vfx", label: "Asap mesin rusak, percikan tabrakan & ledakan", completed: true },
  { id: "standings", label: "Klasemen akhir P1–P8, minimap 8 mobil & podium", completed: true },
] as const;

export const SPRINT_4_CHECKLIST: readonly SprintChecklistItem[] = [
  { id: "pickups", label: "6 pickup zone (18 pad) aktif dengan respawn 7 detik", completed: true },
  { id: "missile", label: "Homing Missile dengan lock-on otomatis target di depan", completed: true },
  { id: "mine", label: "Pulse Mine di lintasan dengan arming delay & radius ledak", completed: true },
  { id: "nitro", label: "Nitro Surge 3 detik + isi penuh cadangan boost", completed: true },
  { id: "shield", label: "Aegis Shield 5 detik pelindung tabrakan, misil & ranjau", completed: true },
  { id: "ai-combat", label: "7 lawan AI mengambil pickup & memakai senjata taktis", completed: true },
  { id: "combat-vfx-hud", label: "VFX proyektil/ledakan/perisai, slot senjata & tombol FIRE", completed: true },
] as const;

export const SPRINT_5_CHECKLIST: readonly SprintChecklistItem[] = [
  { id: "colyseus-server", label: "Server Colyseus 0.16 + WebSocket transport & /health", completed: true },
  { id: "room-mgmt", label: "RaceRoom 2–8 pemain, lobby, ready-up & host AI backfill", completed: true },
  { id: "matchmaking", label: "Matchmaking Quick Match & gabung lewat kode room", completed: true },
  { id: "ws-events", label: "Validasi Zod WebSocket input (PLAYER_INPUT, READY, dll.)", completed: true },
  { id: "server-sim", label: "Simulasi balapan authoritative 30 Hz di server", completed: true },
  { id: "state-sync", label: "Snapshot 20 Hz, prediksi klien & interpolasi lawan", completed: true },
] as const;
