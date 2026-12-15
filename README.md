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

### Sprint 3 — Gameplay Systems (7/7)
- [x] **Race Manager & Mode**: pilihan mode **Race (8 Mobil)** vs **Time Trial** serta tingkat kesulitan AI (**Easy / Medium / Hard**) langsung di menu utama
- [x] **7 Lawan AI**: *roster* 7 pembalap (`KAIRO`, `NOVA`, `DRAKE`, `SORA`, `VEX`, `LYRA`, `BLITZ`) dengan *livery* & *nameplate* unik, mengikuti *spline*, menyalip, *drift* tikungan, memakai *nitro* & *boost pad*, serta *rubber-banding* ringan
- [x] **Perhitungan Posisi Real-Time**: peringkat langsung `1ST`–`8TH` dengan penjaga *wrap-around* garis start agar tidak loncat ke posisi 1 saat mundur di grid
- [x] **Tabrakan Antar Kendaraan**: *solver* kapsul 2-lingkaran deterministik berbasis massa (pemisahan, pantulan, dan *ram damage* lebih besar untuk mobil lebih berat seperti **Titan MK-7**)
- [x] **Durability, Wreck & Respawn**: *bar* HP kendaraan, status hancur (*wreck*) dengan *timer* respawn otomatis, dan *invulnerability blink* sementara pasca-respawn
- [x] **Damage VFX & Feedback**: percikan tabrakan, ledakan saat hancur, asap/bara kap mesin saat HP rendah, *vignette* merah, serta notifikasi `TAKEDOWN!`
- [x] **Klasemen P1–P8 & Minimap**: layar hasil dengan aksen podium & tabel klasemen lengkap 8 mobil (termasuk estimasi waktu `~` untuk AI yang belum finis) serta 7 titik lawan di *minimap*

### Sprint 4 — Combat System (7/7)
- [x] **Pickup Zones Aktif**: 6 zona (18 pad) kristal berputar di Neon Canyon dengan *respawn* 7 detik dan peluang senjata berbobot posisi (*rubber-band*)
- [x] **Homing Missile**: *lock-on* otomatis target di depan (retikel 3D + indikator `LOCK` HUD), jangkauan 100 m, *damage* 30, *cooldown* 2,5 dtk
- [x] **Pulse Mine**: diletakkan di belakang kendaraan dengan *arming delay* 0,45 dtk, durasi 15 dtk, cincin bahaya berdenyut, *damage* 40
- [x] **Nitro Surge**: *overdrive* 3 detik + isi penuh cadangan *boost* ke 100%, *cooldown* 8 dtk
- [x] **Aegis Shield**: kubah energi 5 detik pelindung tabrakan, misil, dan ranjau, *cooldown* 10 dtk
- [x] **AI Combat Taktis**: 7 lawan AI mengambil *pickup* dan menggunakan senjata sesuai situasi & tingkat kesulitan (`Easy / Medium / Hard`)
- [x] **VFX & HUD Combat**: jejak asap misil, ledakan, serpihan *shield block*, peringatan `MISIL MENDEKAT!`, slot senjata desktop (`E`/`F`), tombol sentuh `FIRE`, serta statistik `K.O.` & `Hit` di layar hasil

### Sprint 5 — Online Infrastructure (6/6)
- [x] **Server Colyseus 0.16 (`apps/server`)**: Express + `@colyseus/core` + `@colyseus/ws-transport` + `@colyseus/schema` di port `2567` dengan *endpoint* `GET /health` & `GET /rooms`
- [x] **Room Management (`RaceRoom`)**: mendukung `2–8` pemain per room, *lobby* interaktif (`LobbyOverlay`), ganti kendaraan langsung, status *ready-up*, pergantian host otomatis, serta opsi host **isi slot kosong dengan AI** (balapan tidak akan dimulai jika hanya 1 pemain)
- [x] **Matchmaking**: **Quick Match** (`joinOrCreate("race")`) dan **Gabung Room lewat Kode** (`joinById`), otomatis mengunci room saat *countdown* dimulai
- [x] **Protokol WebSocket Tervalidasi Zod**: `PLAYER_INPUT`, `READY`, `SELECT_VEHICLE`, `TOGGLE_BOTS`, `PING`/`PONG` (pengukur *latency* RTT)
- [x] **Simulasi Authoritative 30 Hz**: `ServerRaceSimulation` berbagi `@rumble-rush/game-logic` (fisika *arcade*, barrier, *boost pad*, checkpoint sekuensial, tabrakan kapsul, klasemen & estimasi finis)
- [x] **Sinkronisasi State 20 Hz**: *client-side prediction* lokal `60 Hz` dengan rekonsiliasi halus/snap + buffer interpolasi `100 ms` untuk kendaraan lawan di `RemoteRacers`

## Menjalankan Proyek

```bash
pnpm install
pnpm dev          # Menjalankan web client di port 3000
pnpm dev:server   # Menjalankan server Colyseus di port 2567 (untuk mode Online)
pnpm start:server # Menjalankan server Colyseus produksi
pnpm typecheck    # Cek TypeScript di seluruh workspace
pnpm lint         # ESLint pada apps/web
pnpm test         # Unit test Vitest (shared + game-logic + server)
pnpm build        # Production build web client
pnpm build:server # Cek build server Colyseus
```

Untuk menghubungkan web client (misalnya di Render Static Site) ke server multiplayer yang di-host terpisah, atur *environment variable*:
`NEXT_PUBLIC_MULTIPLAYER_URL=https://<nama-service-server>.onrender.com` (atau `wss://...`; `colyseus.js` otomatis menggunakan `https://` untuk matchmaking dan `wss://` untuk WebSocket).

## Kontrol

| Aksi | Desktop | Mobile / Android |
| --- | --- | --- |
| Gas / Rem-Mundur | `W` / `S` atau `↑` / `↓` | Tombol `GAS` (atau `AUTO` jika *Auto-Gas* aktif) / `REM` |
| Belok Kiri / Kanan | `A` / `D` atau `←` / `→` | Pilih di Pengaturan: **Tombol** / **Joystick Analog** / **Gyroscope** |
| Gunakan Senjata / Power-Up | `E` / `F` / `Enter` atau klik slot | Tombol `FIRE` (di atas `DRIFT`/`NOS`) |
| Nitro Boost | `Shift` | Tombol `NOS` |
| Drift (isi Mini-Turbo) | `Space` | Tombol `DRIFT` |
| Spion Belakang | `B` atau `Q` | Tombol ikon mata |
| Ganti Kamera (`CHASE`/`CLOSE`/`HOOD`) | `C` | Tombol ikon kamera |
| Pengaturan & Kalibrasi Gyro | Klik ikon *sliders* | Tombol ikon *sliders* |
| Wireframe Physics | `P` | Toggle di Pengaturan |
| Reset ke Checkpoint Terakhir | `R` | Tombol reset |
| Ulang Balapan Penuh | `Shift + R` | Menu / layar hasil |
| Menu | `Esc` | Tombol menu |

## Deploy ke Render (Static Site + Colyseus Server)

Repository ini menyertakan [render.yaml](./render.yaml) dengan dua *service*:

1. **`rumble-rush` (Static Site — gratis):** klien Next.js via CDN global, otomatis **HTTPS** (wajib untuk *gyroscope* di HP Android/iOS), dengan `NEXT_PUBLIC_MULTIPLAYER_URL` terhubung otomatis ke URL publik `rumble-rush-server` (`RENDER_EXTERNAL_URL`, otomatis dipakai `colyseus.js` sebagai `https://` + `wss://`).
2. **`rumble-rush-server` (Web Service Node — `0.5c-512mb` / ex-Starter, ~$7/bulan prorata):** server Colyseus authoritative di region **Singapore** (1 *instance*, *always-on*, *health check* `/health`, *port* otomatis dari `PORT` Render dengan `HOST=0.0.0.0`).

* **1-Klik / Sync Blueprint:** `https://render.com/deploy?repo=https://github.com/angga0x3/rumble-rush` (jika repo sudah terhubung sebagai Blueprint, Render akan menampilkan perubahan *service* baru saat `main` di-push).
* **Jika sebelumnya *deploy* manual (bukan Blueprint):** buat **New + → Web Service** (region **Singapore**, plan `0.5c-512mb`, **Health Check Path** `/health`), lalu salin URL `https://*.onrender.com` server ke *env var* `NEXT_PUBLIC_MULTIPLAYER_URL` pada Static Site `rumble-rush` dan klik **Save, rebuild, and deploy**:
  * **Build Command:** `npm install -g --force pnpm@12.21.0 && pnpm install --frozen-lockfile --prod=false && pnpm build:server`
  * **Start Command:** `./apps/server/node_modules/.bin/tsx apps/server/src/index.ts`
  * **Environment Variables:** `NODE_VERSION=22`, `HOST=0.0.0.0`
