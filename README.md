# Rumble Rush

3D Online Arcade Combat Racing — dibangun sebagai monorepo `pnpm` berbasis Next.js, TypeScript, React Three Fiber, Drei, Rapier 3D, dan Zustand (dengan Colyseus authoritative server + PostgreSQL + Redis mulai Sprint 5).

## Status Implementasi

### Sprint 1 — Foundation & 3D Testbed (10/10)
- [x] Monorepo `pnpm` workspace (`apps/web`, `apps/server`, `packages/shared`, `packages/game-logic`)
- [x] Next.js 16 + TypeScript + Tailwind CSS v4
- [x] Integrasi React Three Fiber, Drei & Rapier 3D
- [x] `GameCanvas`, 3D test vehicle, third-person camera, Neon Canyon scene, Zustand store terpisah, build & browser test

### Sprint 2 — 3D Racing Engine (8/8)
- [x] 3 model kendaraan *sculpted* beveled dengan pemilih mobil langsung (**Striker VX-01**, **Viper RS-04**, **Titan MK-7**)
- [x] *Handling* arcade dengan **drift mini-turbo 2-tier** (Amber → Cyan) & 4 **turbo boost pad** beranimasi
- [x] **Rapier sensor colliders** untuk 10 checkpoint & 4 boost pad + deteksi kontak dinding terpisah
- [x] **Raycast ground check** fisik Rapier untuk akurasi ramp & pendaratan
- [x] **Neon Canyon** modular yang ditingkatkan: barrier beton solid bertutup, rambu chevron tikungan otomatis berbasis kurvatur spline, 2 gapura batu ngarai raksasa, lampu gantry start yang terhubung ke countdown
- [x] **VFX pooled (`InstancedMesh`)**: asap drift, percikan mini-turbo T1/T2, bara boost, percikan benturan dinding, debu pendaratan, & *skid marks*
- [x] Kamera *third-person* v2: orbit *showcase* menu, *sweep* dramatis saat countdown, *drift swing lag*, *landing dip*, dan spion belakang (`B` / `Q`)
- [x] **Time Trial 3 lap**: countdown `3-2-1-GO`, timer total/lap/best lap, flash split checkpoint, deteksi arah salah (*wrong-way*), reset ke checkpoint terakhir (`R`), dan layar hasil + penyimpanan rekor pribadi (`localStorage`)

## Menjalankan Proyek

```bash
pnpm install
pnpm dev          # Menjalankan web client di port 3000
pnpm typecheck    # Cek TypeScript di seluruh workspace
pnpm lint         # ESLint pada apps/web
pnpm test         # Unit test Vitest (shared + game-logic)
pnpm build        # Production build
```

## Kontrol

| Aksi | Desktop | Mobile / Android |
| --- | --- | --- |
| Gas / Rem-Mundur | `W` / `S` atau `↑` / `↓` | Tombol `GAS` (atau `AUTO` jika *Auto-Gas* aktif) / `REM` |
| Belok Kiri / Kanan | `A` / `D` atau `←` / `→` | Pilih di Pengaturan: **Tombol** / **Joystick Analog** / **Gyroscope** |
| Nitro Boost | `Shift` | Tombol `NOS` |
| Drift (isi Mini-Turbo) | `Space` | Tombol `DRIFT` |
| Spion Belakang | `B` atau `Q` | Tombol ikon mata |
| Ganti Kamera (`CHASE`/`CLOSE`/`HOOD`) | `C` | Tombol ikon kamera |
| Pengaturan & Kalibrasi Gyro | Klik ikon *sliders* | Tombol ikon *sliders* |
| Wireframe Physics | `P` | Toggle di Pengaturan |
| Reset ke Checkpoint Terakhir | `R` | Tombol reset |
| Ulang Balapan Penuh | `Shift + R` | Menu / layar hasil |
| Menu | `Esc` | Tombol menu |

## Deploy ke Render (Gratis + HTTPS)

Repository ini sudah menyertakan [render.yaml](./render.yaml) untuk *deploy* klien Next.js sebagai **Render Static Site** (CDN global, tanpa *cold start*, otomatis **HTTPS** agar *gyroscope* berjalan di HP Android/iOS).

* **1-Klik Blueprint:** `https://render.com/deploy?repo=https://github.com/angga0x3/rumble-rush`
* **Atau manual di Render Dashboard → New + → Static Site:**
  * **Build Command:** `npm install -g --force pnpm@12.21.0 && pnpm install --frozen-lockfile --prod=false && pnpm build:static`
  * **Publish Directory:** `apps/web/out`
  * **Environment Variable:** `NODE_VERSION=22`
