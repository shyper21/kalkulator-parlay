"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Calculator,
  Check,
  ChevronDown,
  Copy,
  Loader2,
  Moon,
  Plus,
  Radio,
  RotateCcw,
  Sun,
  X,
} from "lucide-react";
import type {
  LiveMatchInfo,
  ParlayLeg,
  ParsedTicket,
  StakeMode,
} from "@/lib/parlay";
import {
  calculateParlay,
  formatAmount,
  formatOdds,
  formatPlainNumber,
  STATUS_OPTIONS,
} from "@/lib/parlay";
import { BillScanner } from "./BillScanner";
import { LegCard } from "./LegCard";

let legCounter = 100;
function makeId(): string {
  legCounter += 1;
  return `leg-${legCounter}`;
}

const DEFAULT_LEGS: ParlayLeg[] = [
  { id: "leg-1", name: "", odds: "1.50", status: "win" },
  { id: "leg-2", name: "", odds: "1.50", status: "win" },
  { id: "leg-3", name: "", odds: "1.50", status: "win" },
];

const IDR_CHIPS = [
  { label: "10rb", value: 10000 },
  { label: "25rb", value: 25000 },
  { label: "50rb", value: 50000 },
  { label: "100rb", value: 100000 },
  { label: "500rb", value: 500000 },
  { label: "1jt", value: 1000000 },
];

const CREDIT_CHIPS = [
  { label: "10", value: 10 },
  { label: "25", value: 25 },
  { label: "50", value: 50 },
  { label: "100", value: 100 },
  { label: "250", value: 250 },
  { label: "500", value: 500 },
];

export function ParlayCalculator() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [stakeMode, setStakeMode] = useState<StakeMode>("idr");
  const [stakeRaw, setStakeRaw] = useState<string>("100.000");
  const [stakeNum, setStakeNum] = useState<number>(100000);
  const [legs, setLegs] = useState<ParlayLeg[]>(DEFAULT_LEGS);
  const [ticketMeta, setTicketMeta] = useState<{
    ticketNo?: string;
    statedOdds?: number;
  } | null>(null);

  const [checkingLive, setCheckingLive] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [lastLiveCheck, setLastLiveCheck] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [missingStakeNotice, setMissingStakeNotice] = useState(false);
  const [copied, setCopied] = useState(false);

  const legsRef = useRef(legs);
  useEffect(() => {
    legsRef.current = legs;
  }, [legs]);

  // Apply theme attribute
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const calc = useMemo(() => calculateParlay(legs, stakeNum), [legs, stakeNum]);

  const handleStakeModeSwitch = (nextMode: StakeMode) => {
    if (nextMode === stakeMode) return;
    setStakeMode(nextMode);
    if (nextMode === "credit") {
      // Convert Rp 50.000 -> 50.00 if >= 1000
      const converted = stakeNum >= 1000 ? stakeNum / 1000 : stakeNum;
      setStakeNum(converted);
      setStakeRaw(converted > 0 ? converted.toFixed(2) : "");
    } else {
      // Convert credit 50.00 -> Rp 50.000 if < 1000
      const converted =
        stakeNum > 0 && stakeNum < 1000 ? Math.round(stakeNum * 1000) : Math.round(stakeNum);
      setStakeNum(converted);
      setStakeRaw(converted > 0 ? formatPlainNumber(converted, "idr") : "");
    }
  };

  const handleStakeInputChange = (val: string) => {
    setMissingStakeNotice(false);
    if (stakeMode === "idr") {
      const digits = val.replace(/[^\d]/g, "");
      const num = digits ? parseInt(digits, 10) : 0;
      setStakeNum(num);
      setStakeRaw(num > 0 ? formatPlainNumber(num, "idr") : "");
    } else {
      const cleaned = val.replace(",", ".").replace(/[^0-9.]/g, "");
      const num = parseFloat(cleaned);
      setStakeRaw(cleaned);
      setStakeNum(Number.isFinite(num) && num >= 0 ? num : 0);
    }
  };

  const handleSelectChip = (value: number) => {
    setMissingStakeNotice(false);
    setStakeNum(value);
    setStakeRaw(
      stakeMode === "idr" ? formatPlainNumber(value, "idr") : value.toFixed(2)
    );
  };

  const handleLegChange = useCallback(
    (id: string, patch: Partial<ParlayLeg>) => {
      setLegs((prev) =>
        prev.map((l) => (l.id === id ? { ...l, ...patch } : l))
      );
    },
    []
  );

  const handleDeleteLeg = useCallback((id: string) => {
    setLegs((prev) => (prev.length <= 2 ? prev : prev.filter((l) => l.id !== id)));
  }, []);

  const handleAddLeg = () => {
    setLegs((prev) => [
      ...prev,
      { id: makeId(), name: "", odds: "1.85", status: "win" },
    ]);
  };

  const handleReset = () => {
    setStakeMode("idr");
    setStakeNum(100000);
    setStakeRaw("100.000");
    setLegs([
      { id: makeId(), name: "", odds: "1.50", status: "win" },
      { id: makeId(), name: "", odds: "1.50", status: "win" },
      { id: makeId(), name: "", odds: "1.50", status: "win" },
    ]);
    setTicketMeta(null);
    setAutoRefresh(false);
    setLastLiveCheck(null);
    setLiveError(null);
    setMissingStakeNotice(false);
  };

  const handleApplyTicket = (ticket: ParsedTicket) => {
    const newLegs: ParlayLeg[] = ticket.legs.map((l) => ({
      ...l,
      id: makeId(),
      liveInfo: null,
    }));
    if (newLegs.length > 0) {
      setLegs(newLegs);
    }
    if (ticket.stake !== undefined && ticket.stake > 0) {
      setMissingStakeNotice(false);
      // If stake < 1000 (like 50.00 from sportsbook bill), auto-switch to Credit mode so it matches bill!
      if (ticket.stake < 1000) {
        setStakeMode("credit");
        setStakeNum(ticket.stake);
        setStakeRaw(ticket.stake.toFixed(2));
      } else {
        setStakeMode("idr");
        setStakeNum(ticket.stake);
        setStakeRaw(formatPlainNumber(ticket.stake, "idr"));
      }
    } else {
      setMissingStakeNotice(true);
    }
    setTicketMeta({
      ticketNo: ticket.ticketNo,
      statedOdds: ticket.statedOdds,
    });
    setLiveError(null);
  };

  const runLiveCheck = useCallback(async () => {
    const currentLegs = legsRef.current;
    if (currentLegs.length === 0) return;

    setCheckingLive(true);
    setLiveError(null);
    try {
      const res = await fetch("/api/live-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          legs: currentLegs.map((l) => ({
            id: l.id,
            name: l.name,
            homeTeam: l.homeTeam,
            awayTeam: l.awayTeam,
            league: l.league,
            kickoff: l.kickoff,
            marketLabel: l.marketLabel,
            marketType: l.marketType,
            period: l.period,
            isCorners: l.isCorners,
            pick: l.pick,
            line: l.line,
          })),
        }),
      });
      if (!res.ok) throw new Error("Gagal menghubungi server cek skor live.");
      const data = (await res.json()) as {
        results?: Record<string, LiveMatchInfo>;
        error?: string;
      };
      if (data.error) throw new Error(data.error);

      const map = data.results || {};
      setLegs((prev) =>
        prev.map((l) => {
          const info = map[l.id];
          if (!info) return l;
          // Auto-update status only when match is finished (FT/post) and we got a clean settlement
          const nextStatus =
            info.state === "post" && info.suggestedStatus
              ? info.suggestedStatus
              : l.status;
          return { ...l, status: nextStatus, liveInfo: info };
        })
      );
      setLastLiveCheck(
        new Date().toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      );
    } catch (err) {
      setLiveError(
        err instanceof Error ? err.message : "Gagal memeriksa skor live."
      );
    } finally {
      setCheckingLive(false);
    }
  }, []);

  // Optional 60s auto-refresh while running matches exist
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      runLiveCheck();
    }, 60000);
    return () => clearInterval(timer);
  }, [autoRefresh, runLiveCheck]);

  const handleCopySummary = () => {
    const netSign = calc.netProfit > 0 ? "+" : calc.netProfit < 0 ? "-" : "";
    const lines = [
      `Kalkulator Mix Parlay (${legs.length} Partai)${
        ticketMeta?.ticketNo ? ` • ${ticketMeta.ticketNo}` : ""
      }`,
      `Nilai Bet: ${formatAmount(stakeNum, stakeMode)}`,
      ...legs.map((l, i) => {
        const st =
          STATUS_OPTIONS.find((s) => s.id === l.status)?.label || l.status;
        const label = l.name || `Partai ${i + 1}`;
        return `${i + 1}. ${label} | @${l.odds} (${st}) → ${formatOdds(
          calc.effectiveOddsList[i] ?? 1
        )}`;
      }),
      `Total Odds: ${formatOdds(calc.totalOdds)}`,
      `Total Terima: ${formatAmount(calc.totalPayout, stakeMode)}`,
      `Hasil Akhir: ${netSign}${formatAmount(calc.netProfit, stakeMode)}`,
    ].join("\n");

    navigator.clipboard?.writeText(lines).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  // Outcome visual tone
  const roundedNet =
    stakeMode === "idr"
      ? Math.round(calc.netProfit)
      : Math.round(calc.netProfit * 100);
  const outcomeTone = calc.hasLoseFull
    ? "lose"
    : roundedNet < 0
    ? "lose"
    : calc.runningCount > 0 && roundedNet > 0
    ? "running"
    : roundedNet > 0
    ? "win"
    : "neutral";

  const outcomeBadgeText = calc.hasLoseFull
    ? "Hangus / Kalah"
    : roundedNet < 0
    ? "Kalah Sebagian"
    : calc.runningCount > 0
    ? `Estimasi (${calc.runningCount} Berjalan)`
    : roundedNet > 0
    ? "Menang Bersih"
    : "Impas (Seri)";

  const outcomeDesc = calc.hasLoseFull
    ? "Minimal 1 partai kalah full menyebabkan seluruh tiket parlay hangus."
    : roundedNet < 0
    ? "Total odds di bawah 1.00 sehingga sebagian modal taruhan terpotong."
    : calc.runningCount > 0
    ? "Potensi keuntungan bersih jika seluruh partai yang masih berjalan tembus penuh."
    : roundedNet > 0
    ? "Keuntungan bersih di luar modal taruhan awal Anda."
    : "Modal taruhan kembali utuh tanpa untung ataupun rugi.";

  const netPrefix = roundedNet > 0 ? "+" : roundedNet < 0 ? "-" : "";
  const oddsChainText =
    calc.effectiveOddsList.map((v) => formatOdds(v)).join(" × ") +
    " = " +
    formatOdds(calc.totalOdds);

  return (
    <main className="app-container">
      {/* Header */}
      <header className="app-header">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <Calculator size={22} />
          </div>
          <div>
            <h1 className="brand-title">Kalkulator Mix Parlay</h1>
            <p className="brand-sub">
              Hitung parlay real-time, scan foto bill otomatis (OCR), dan cek skor berjalan.
            </p>
          </div>
        </div>

        <div className="header-actions">
          <div className="segmented" role="group" aria-label="Format Nilai Bet">
            <button
              type="button"
              className={`segmented-btn ${stakeMode === "idr" ? "active" : ""}`}
              onClick={() => handleStakeModeSwitch("idr")}
            >
              Rupiah (Rp)
            </button>
            <button
              type="button"
              className={`segmented-btn ${stakeMode === "credit" ? "active" : ""}`}
              onClick={() => handleStakeModeSwitch("credit")}
              title="Format kredit situs parlay seperti 50.00 (= Rp 50.000)"
            >
              Kredit (50.00)
            </button>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
            title={theme === "light" ? "Mode Gelap" : "Mode Terang"}
            aria-label="Ubah tema warna"
          >
            {theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
          </button>

          <button
            type="button"
            className="btn btn-ghost"
            onClick={handleReset}
          >
            <RotateCcw size={14} />
            Reset
          </button>
        </div>
      </header>

      {/* Main 2-Column Content */}
      <div className="main-grid">
        {/* LEFT: OCR Scanner & Legs List */}
        <div className="column-stack">
          <BillScanner onApplyTicket={handleApplyTicket} />

          {/* Legs Section Toolbar */}
          <div className="section-toolbar">
            <div>
              <h2 className="card-title" style={{ fontSize: "1.02rem" }}>
                Daftar Partai ({legs.length})
                {ticketMeta?.ticketNo ? (
                  <span
                    className="meta-pill mono"
                    style={{ marginLeft: 8, verticalAlign: "middle" }}
                  >
                    {ticketMeta.ticketNo}
                  </span>
                ) : null}
              </h2>
              <p className="card-subtitle">
                {calc.runningCount > 0
                  ? `${calc.runningCount} partai masih berjalan • ${calc.settledCount} selesai`
                  : "Ubah odds atau pilih hasil di tiap partai untuk hitungan langsung."}
              </p>
            </div>

            <div className="toolbar-actions">
              <button
                type="button"
                id="btn-live-check"
                className="btn btn-secondary btn-sm"
                onClick={runLiveCheck}
                disabled={checkingLive}
                title="Cek skor live / hasil akhir berdasarkan nama tim di tiap partai"
              >
                {checkingLive ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <Radio size={14} />
                )}
                {checkingLive ? "Mengecek..." : "Cek Skor Real-Time"}
              </button>

              {calc.runningCount > 0 && (
                <button
                  type="button"
                  className={`btn btn-sm ${
                    autoRefresh ? "btn-primary" : "btn-ghost"
                  }`}
                  onClick={() => setAutoRefresh((v) => !v)}
                  title="Otomatis cek ulang skor setiap 60 detik"
                >
                  {autoRefresh ? "Auto 60d: ON" : "Auto 60d: OFF"}
                </button>
              )}

              <button
                type="button"
                id="btn-add-leg"
                className="btn btn-primary btn-sm"
                onClick={handleAddLeg}
              >
                <Plus size={15} />
                Tambah Partai
              </button>
            </div>
          </div>

          {lastLiveCheck && (
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: -8 }}>
              Terakhir cek skor real-time pukul <strong className="mono">{lastLiveCheck}</strong>
              {autoRefresh ? " • Auto-refresh aktif tiap 60 detik" : ""}
            </div>
          )}

          {liveError && <div className="warning-box">{liveError}</div>}

          {/* Leg Cards */}
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {legs.map((leg, index) => (
              <LegCard
                key={leg.id}
                leg={leg}
                index={index}
                canDelete={legs.length > 2}
                onChange={handleLegChange}
                onDelete={handleDeleteLeg}
              />
            ))}
          </div>

          <button
            type="button"
            className="btn btn-ghost"
            style={{ width: "100%", borderStyle: "dashed", padding: "11px" }}
            onClick={handleAddLeg}
          >
            <Plus size={15} />
            Tambah Partai Baru
          </button>
        </div>

        {/* RIGHT: Sticky Stake + Results Summary + Guide */}
        <aside className="column-stack sticky-summary">
          <section className="card" aria-label="Ringkasan Hasil Mix Parlay">
            {/* Stake Input */}
            <div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 6,
                }}
              >
                <label htmlFor="stake-input" className="field-label" style={{ margin: 0 }}>
                  NILAI BET (TARUHAN)
                </label>
                <span style={{ fontSize: "0.74rem", color: "var(--text-soft)" }}>
                  {stakeMode === "idr"
                    ? "Format Rupiah penuh"
                    : "Format Kredit (cth 50.00 = Rp 50rb)"}
                </span>
              </div>

              <div className="stake-input-wrap">
                {stakeMode === "idr" && <span className="stake-prefix">Rp</span>}
                <input
                  id="stake-input"
                  type="text"
                  inputMode={stakeMode === "idr" ? "numeric" : "decimal"}
                  className={`stake-input mono ${
                    stakeMode === "credit" ? "no-prefix" : ""
                  }`}
                  value={stakeRaw}
                  placeholder={stakeMode === "idr" ? "100.000" : "50.00"}
                  onChange={(e) => handleStakeInputChange(e.target.value)}
                />
              </div>

              <div className="chip-row">
                {(stakeMode === "idr" ? IDR_CHIPS : CREDIT_CHIPS).map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    className="chip"
                    onClick={() => handleSelectChip(c.value)}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              {missingStakeNotice && (
                <div
                  id="missing-stake-notice"
                  className="warning-box"
                  style={{
                    marginTop: 10,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <AlertCircle size={15} style={{ flexShrink: 0 }} />
                    Nilai bet belum ada di tiket — silakan isi manual di kolom di atas.
                  </span>
                  <button
                    type="button"
                    onClick={() => setMissingStakeNotice(false)}
                    aria-label="Tutup notifikasi nilai bet"
                    style={{
                      background: "none",
                      border: "none",
                      color: "inherit",
                      cursor: "pointer",
                      padding: 2,
                      display: "inline-flex",
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              )}
            </div>

            {/* Hero Net Result */}
            <div className={`result-hero ${outcomeTone}`}>
              <div className="result-hero-head">
                <span className="result-label">Hasil Akhir (Bersih)</span>
                <span className={`outcome-pill ${outcomeTone}`}>
                  {outcomeBadgeText}
                </span>
              </div>

              <div id="net-profit-value" className={`result-value mono ${outcomeTone}`}>
                {netPrefix}
                {formatAmount(calc.netProfit, stakeMode)}
              </div>

              <p className="result-sub">{outcomeDesc}</p>
            </div>

            {/* Secondary Metrics */}
            <div className="metrics-grid">
              <div className="metric-tile">
                <div className="metric-title">Total Odds</div>
                <div id="total-odds-value" className="metric-num mono">
                  {formatOdds(calc.totalOdds)}
                </div>
                <div className="metric-sub">
                  {ticketMeta?.statedOdds
                    ? `Bill header: ${ticketMeta.statedOdds}`
                    : `${legs.length} partai dihitung`}
                </div>
              </div>

              <div className="metric-tile">
                <div className="metric-title">Total Terima (Payout)</div>
                <div id="total-payout-value" className="metric-num mono">
                  {formatAmount(calc.totalPayout, stakeMode)}
                </div>
                <div className="metric-sub">Modal + Untung</div>
              </div>
            </div>

            {/* Live Math Formula Breakdown */}
            <div className="formula-card">
              <div style={{ fontWeight: 700, color: "var(--text-muted)" }}>
                Rincian Perhitungan Langsung
              </div>
              <div className="formula-chain mono">{oddsChainText}</div>
              <div className="formula-eq mono">
                ({formatOdds(calc.totalOdds)} × {formatPlainNumber(stakeNum, stakeMode)}) −{" "}
                {formatPlainNumber(stakeNum, stakeMode)} = {netPrefix}
                {formatPlainNumber(calc.netProfit, stakeMode)}
              </div>
            </div>

            {/* Copy Action */}
            <button
              type="button"
              className="btn btn-secondary"
              style={{ width: "100%", marginTop: 12 }}
              onClick={handleCopySummary}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? "Ringkasan Disalin ke Clipboard!" : "Salin Ringkasan Hasil"}
            </button>
          </section>

          {/* Guide & Formula Accordion */}
          <details className="guide-details" open>
            <summary className="guide-summary">
              <span>Panduan Rumus &amp; Cek Real-Time</span>
              <ChevronDown size={16} />
            </summary>
            <div className="guide-body">
              <div className="guide-row">
                <strong>Menang Full</strong>
                <span className="mono">× Odds penuh</span>
              </div>
              <div className="guide-row">
                <strong>Menang Setengah (½)</strong>
                <span className="mono">(Odds − 1) ÷ 2 + 1</span>
              </div>
              <div className="guide-row">
                <strong>Seri / Draw</strong>
                <span className="mono">Tetap 1 (tidak dihitung)</span>
              </div>
              <div className="guide-row">
                <strong>Kalah Setengah (½)</strong>
                <span className="mono">Tetap 0.5 (dibagi 2)</span>
              </div>
              <div className="guide-row">
                <strong>Kalah Full</strong>
                <span className="mono">0 (parlay hangus)</span>
              </div>
              <div
                style={{
                  marginTop: 10,
                  padding: "10px 12px",
                  borderRadius: 10,
                  background: "var(--surface-subtle)",
                  border: "1px solid var(--border)",
                  color: "var(--text-muted)",
                  fontSize: "0.75rem",
                  lineHeight: 1.55,
                }}
              >
                <strong style={{ color: "var(--text)" }}>Rumus Mix Parlay:</strong>{" "}
                <span className="mono">(Total Odds × Nilai Bet) − Nilai Bet</span>.
                <br />
                <strong style={{ color: "var(--text)" }}>Tentang Cek Real-Time:</strong>{" "}
                Skor gol liga utama (EPL, LaLiga, Serie A, MLS, Turki, dll.) dicek langsung
                lewat feed skor publik. Khusus pasaran <em>Corner (Tendangan Sudut)</em>{" "}
                atau liga kecil, Anda dapat memakai tombol <strong>Hitung dari Skor</strong>{" "}
                di kartu partai (atau tambahkan <code>API_FOOTBALL_KEY</code> di Vercel).
              </div>
            </div>
          </details>
        </aside>
      </div>
    </main>
  );
}
