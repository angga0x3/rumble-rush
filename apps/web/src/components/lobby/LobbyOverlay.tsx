"use client";

import { useState } from "react";
import { Bot, Check, CheckCircle2, Copy, Crown, LogOut, Users } from "lucide-react";
import { VEHICLE_CATALOG, getVehicleById } from "@rumble-rush/shared";
import { useGameStore } from "@/stores/useGameStore";

/**
 * Online multiplayer waiting lobby shown once connected to a Colyseus RaceRoom.
 * Enforces the blueprint's 2-player minimum before countdown starts and supports
 * live vehicle switching, ready-up toggle, room code copy, and host AI backfill.
 */
export function LobbyOverlay() {
  const phase = useGameStore((s) => s.phase);
  const lobby = useGameStore((s) => s.lobbyState);
  const mySessionId = useGameStore((s) => s.onlineSessionId);
  const pingMs = useGameStore((s) => s.pingMs);
  const selectedVehicleId = useGameStore((s) => s.selectedVehicleId);
  const selectVehicle = useGameStore((s) => s.selectVehicle);
  const toggleOnlineReady = useGameStore((s) => s.toggleOnlineReady);
  const toggleOnlineBots = useGameStore((s) => s.toggleOnlineBots);
  const leaveOnlineRoom = useGameStore((s) => s.leaveOnlineRoom);

  const [copied, setCopied] = useState(false);

  if (phase !== "lobby" || !lobby) return null;

  const humans = lobby.players.filter((p) => !p.isBot);
  const me = humans.find((p) => p.sessionId === mySessionId);
  const isHost = Boolean(mySessionId && lobby.hostSessionId === mySessionId);
  const readyCount = humans.filter((p) => p.ready).length;
  const needsMorePlayers = humans.length < lobby.minPlayers;

  const copyRoomId = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(lobby.roomId).then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      });
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#091520]/72 p-4 backdrop-blur-sm sm:p-6">
      <section
        id="online-lobby-panel"
        aria-label="Lobby Multiplayer Online"
        className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-[#0c141d]/95 p-6 text-slate-100 shadow-2xl sm:p-7"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.22em] text-[#00e5ff]">
              <Users className="h-3.5 w-3.5" />
              <span>Online Race Lobby · Neon Canyon</span>
            </p>
            <h2 className="mt-1 font-display text-3xl leading-none font-bold italic uppercase text-white sm:text-4xl">
              Menunggu Pembalap
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {pingMs !== null && (
              <span
                id="lobby-ping"
                className="rounded-lg bg-slate-900/80 px-2.5 py-2 font-mono text-xs tabular-nums text-emerald-300"
              >
                {pingMs} ms
              </span>
            )}
            <button
              id="btn-copy-room-code"
              type="button"
              onClick={copyRoomId}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-slate-800/90 px-3 py-2 font-mono text-xs font-semibold text-white transition hover:bg-slate-700"
              title="Salin kode room"
            >
              <span className="text-slate-400">ROOM</span>
              <span id="lobby-room-id" className="text-[#ffae00]">
                {lobby.roomId}
              </span>
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-slate-300" />
              )}
            </button>
          </div>
        </div>

        {/* Status banner */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900/80 px-4 py-2.5 font-mono text-xs">
          <span id="lobby-player-count" className="text-slate-200 tabular-nums">
            Pemain: <strong className="text-white">{humans.length}</strong>/{lobby.maxPlayers} ·
            Siap: <strong className="text-emerald-300">{readyCount}</strong>/{humans.length}
          </span>
          <span
            id="lobby-status-hint"
            className={needsMorePlayers ? "text-amber-300" : "text-emerald-300"}
          >
            {needsMorePlayers
              ? `Minimal ${lobby.minPlayers} pemain untuk mulai`
              : readyCount === humans.length
                ? "Memulai countdown..."
                : "Menunggu semua pemain menekan Siap"}
          </span>
        </div>

        {/* Player roster */}
        <ol className="mt-4 grid gap-2 sm:grid-cols-2" aria-label="Daftar pemain di room">
          {humans.map((p) => {
            const isMe = p.sessionId === mySessionId;
            const vehName = getVehicleById(p.vehicleId).name;
            return (
              <li
                key={p.sessionId}
                data-testid={`lobby-player-${p.sessionId}`}
                className={`flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 ${
                  isMe
                    ? "bg-[#ff8c1a]/15 ring-1 ring-[#ff8c1a]/60"
                    : "bg-slate-900/75 ring-1 ring-slate-800/80"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="h-3 w-3 shrink-0 rounded-full"
                    style={{ backgroundColor: p.accentColor }}
                  />
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 truncate font-display text-sm font-bold italic uppercase text-white">
                      <span>{p.name}</span>
                      {p.isHost && <Crown className="h-3.5 w-3.5 shrink-0 text-[#facc15]" />}
                      {isMe && (
                        <span className="font-mono text-[10px] not-italic text-amber-300">
                          (Kamu)
                        </span>
                      )}
                    </p>
                    <p className="truncate font-mono text-[10px] text-slate-400">{vehName}</p>
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-md px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wider ${
                    p.ready
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {p.ready ? "SIAP" : "BELUM"}
                </span>
              </li>
            );
          })}
        </ol>

        {/* Live vehicle switcher */}
        <div className="mt-5">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-slate-400">
            Pilih Kendaraan
          </p>
          <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Pilih kendaraan lobby">
            {VEHICLE_CATALOG.map((v) => {
              const selected = v.id === selectedVehicleId;
              return (
                <button
                  key={v.id}
                  id={`btn-lobby-vehicle-${v.id}`}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => selectVehicle(v.id)}
                  className={`cursor-pointer rounded-xl px-3 py-2 text-left transition ${
                    selected
                      ? "bg-slate-100 text-[#0c141d]"
                      : "bg-slate-900/80 text-slate-200 hover:bg-slate-800"
                  }`}
                >
                  <p className="truncate font-display text-sm font-bold italic uppercase">
                    {v.name}
                  </p>
                  <p
                    className={`truncate font-mono text-[10px] ${
                      selected ? "text-slate-600" : "text-slate-400"
                    }`}
                  >
                    {v.archetype}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Host-only AI backfill toggle */}
        <label className="mt-4 flex cursor-pointer items-center justify-between rounded-xl bg-slate-900/65 px-4 py-2.5 text-xs text-slate-200">
          <span className="inline-flex items-center gap-2">
            <Bot className="h-4 w-4 text-[#00e5ff]" />
            <span>
              Isi slot kosong dengan lawan AI (hingga {lobby.maxPlayers} mobil)
              {!isHost && <span className="ml-1 text-slate-500">· khusus host</span>}
            </span>
          </span>
          <input
            id="chk-lobby-fill-bots"
            type="checkbox"
            disabled={!isHost}
            checked={lobby.fillBots}
            onChange={(e) => toggleOnlineBots(e.target.checked)}
            className="h-4 w-4 accent-[#00e5ff] disabled:opacity-45"
          />
        </label>

        {/* Actions */}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            id="btn-lobby-ready"
            type="button"
            onClick={toggleOnlineReady}
            className={`inline-flex h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl font-display text-base font-bold italic uppercase tracking-wider transition ${
              me?.ready
                ? "bg-emerald-500 text-[#041f14] hover:bg-emerald-400"
                : "bg-[#ff8c1a] text-[#140d05] hover:bg-[#ffa03d]"
            }`}
          >
            <CheckCircle2 className="h-5 w-5" />
            {me?.ready ? "Siap! (Batalkan)" : "Siap Balapan"}
          </button>
          <button
            id="btn-lobby-leave"
            type="button"
            onClick={() => void leaveOnlineRoom()}
            className="inline-flex h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-slate-800 px-5 font-sans text-sm font-medium text-slate-200 transition hover:bg-slate-700"
          >
            <LogOut className="h-4 w-4" />
            Keluar
          </button>
        </div>
      </section>
    </div>
  );
}
