# Rumble Rush — Asset Pipeline

Struktur direktori aset untuk klien 3D (`apps/web/public/assets/`):

| Folder | Format Target | Konvensi |
| --- | --- | --- |
| `vehicles/` | `.glb` (Draco-compressed) | Skala 1 unit = 1 meter, menghadap `+Z` atau `-Z` konsisten (Sprint 1: `-Z` forward), pivot di ground center (`y = 0`). |
| `tracks/` | `.glb` modular + `.json` spline | Aset modular (straight, curve, ramp, barrier, mesa, gantry). |
| `textures/` | `.webp` / `.ktx2` | Power-of-two (`512`, `1024`, `2048`), gunakan sRGB untuk albedo dan linear untuk normal/roughness. |
| `audio/` | `.webm` (Opus) + `.mp3` fallback | Dimuat via Howler.js mulai Sprint 7. |
| `ui/` | `.svg` / `.webp` | Ikon HUD, minimap overlay, badge senjata. |

> **Sprint 1:** Semua geometri kendaraan, lintasan Neon Canyon, dan tekstur aspal dibangun secara prosedural dan terdaftar di `apps/web/src/game/assets/assetManifest.ts` agar dapat diganti ke file `.glb` pada Sprint 2 tanpa mengubah engine.
