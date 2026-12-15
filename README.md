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

## Deploy ke Render (Gratis + HTTPS)

Repository ini sudah menyertakan [render.yaml](./render.yaml) untuk *deploy* klien Next.js sebagai **Render Static Site** (CDN global, tanpa *cold start*, otomatis **HTTPS** agar *gyroscope* berjalan di HP Android/iOS).

* **1-Klik Blueprint:** `https://render.com/deploy?repo=https://github.com/angga0x3/rumble-rush`
* **Atau manual di Render Dashboard → New + → Static Site:**
  * **Build Command:** `npm install -g --force pnpm@12.21.0 && pnpm install --frozen-lockfile --prod=false && pnpm build:static`
  * **Publish Directory:** `apps/web/out`
  * **Environment Variable:** `NODE_VERSION=22`
