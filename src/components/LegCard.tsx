"use client";

import React, { useState } from "react";
import { Calculator, Radio, Trash2 } from "lucide-react";
import type { LegStatus, ParlayLeg } from "@/lib/parlay";
import {
  formatOdds,
  getEffectiveOdds,
  getLegFormulaHint,
  STATUS_OPTIONS,
} from "@/lib/parlay";
import { evaluateLegFromScore } from "@/lib/settlement";

interface LegCardProps {
  leg: ParlayLeg;
  index: number;
  canDelete: boolean;
  onChange: (id: string, patch: Partial<ParlayLeg>) => void;
  onDelete: (id: string) => void;
}

export function LegCard({
  leg,
  index,
  canDelete,
  onChange,
  onDelete,
}: LegCardProps) {
  const [showScoreEval, setShowScoreEval] = useState(false);
  const [homeScoreInput, setHomeScoreInput] = useState("");
  const [awayScoreInput, setAwayScoreInput] = useState("");

  const effectiveOdds = getEffectiveOdds(leg);
  const hasMarketData = Boolean(
    leg.marketLabel || leg.pick || (leg.line !== null && leg.line !== undefined)
  );

  const handleApplyManualScore = () => {
    const h = parseInt(homeScoreInput, 10);
    const a = parseInt(awayScoreInput, 10);
    if (Number.isNaN(h) || Number.isNaN(a)) return;
    const res = evaluateLegFromScore(leg, h, a);
    if (res) {
      onChange(leg.id, {
        status: res.status,
        liveInfo: {
          matched: true,
          provider: "Skor Manual",
          state: "post",
          homeScore: h,
          awayScore: a,
          suggestedStatus: res.status,
          note: res.explanation,
          checkedAt: new Date().toISOString(),
        },
      });
    }
  };

  const getEffColor = (status: LegStatus): string => {
    switch (status) {
      case "running":
        return "var(--info)";
      case "win":
        return "var(--success)";
      case "win_half":
        return "var(--primary)";
      case "draw":
        return "var(--text-muted)";
      case "lose_half":
        return "var(--warning)";
      case "lose":
        return "var(--danger)";
    }
  };

  const live = leg.liveInfo;

  return (
    <article className="leg-card" aria-label={`Partai ${index + 1}`}>
      {/* Header Row */}
      <div className="leg-top">
        <div className="leg-id-wrap">
          <span className="leg-badge">Partai {index + 1}</span>
          <input
            type="text"
            className="leg-name-input"
            value={leg.name}
            placeholder="Nama pertandingan / tim (opsional)"
            onChange={(e) => {
              const val = e.target.value;
              const parts = val.split(/\s*(?:-vs-|\bvs\.?\b)\s*/i);
              onChange(leg.id, {
                name: val,
                homeTeam: parts.length === 2 ? parts[0].trim() : leg.homeTeam,
                awayTeam: parts.length === 2 ? parts[1].trim() : leg.awayTeam,
              });
            }}
          />
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <div style={{ textAlign: "right", fontSize: "0.78rem" }}>
            <span style={{ color: "var(--text-muted)" }}>Efektif: </span>
            <strong
              className="mono"
              style={{ color: getEffColor(leg.status), fontSize: "0.86rem" }}
            >
              {formatOdds(effectiveOdds)}
            </strong>
          </div>

          <button
            type="button"
            className="btn btn-ghost btn-icon"
            style={{ width: 30, height: 30 }}
            onClick={() => onDelete(leg.id)}
            disabled={!canDelete}
            title={
              canDelete
                ? "Hapus partai ini"
                : "Minimal 2 partai untuk Mix Parlay"
            }
            aria-label={`Hapus Partai ${index + 1}`}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {/* Metadata Badges from Scanned Ticket */}
      {(hasMarketData || leg.league || leg.kickoff || leg.betScore) && (
        <div className="leg-meta-pills">
          {leg.period === "HT" && <span className="meta-pill accent">Babak 1 (HT)</span>}
          {leg.isCorners && <span className="meta-pill warn">Corners</span>}
          {leg.marketLabel && <span className="meta-pill">{leg.marketLabel}</span>}
          {leg.pick && (
            <span className="meta-pill">
              Pilih: <strong>{leg.pick}</strong>
              {leg.line !== null && leg.line !== undefined ? ` (${leg.line})` : ""}
            </span>
          )}
          {leg.betScore && (
            <span className="meta-pill mono" title="Skor saat taruhan dipasang">
              Skor bet: {leg.betScore}
            </span>
          )}
          {leg.league && <span className="meta-pill">{leg.league}</span>}
          {leg.kickoff && <span className="meta-pill mono">{leg.kickoff}</span>}
        </div>
      )}

      {/* Main Controls: Odds Input + Status Pills */}
      <div className="leg-controls">
        <div>
          <label className="field-label" htmlFor={`odds-${leg.id}`}>
            Nilai Odds
          </label>
          <input
            id={`odds-${leg.id}`}
            type="text"
            inputMode="decimal"
            className="text-input mono"
            value={leg.odds}
            placeholder="1.95"
            onChange={(e) => onChange(leg.id, { odds: e.target.value })}
          />
        </div>

        <div>
          <span className="field-label">Status Hasil Partai</span>
          <div className="status-grid" role="group" aria-label={`Status Partai ${index + 1}`}>
            {STATUS_OPTIONS.map((opt) => {
              const isActive = leg.status === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.description}
                  className={`status-pill ${isActive ? `active-${opt.id}` : ""}`}
                  onClick={() => onChange(leg.id, { status: opt.id })}
                >
                  {opt.shortLabel}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Score Strip (when checked via API or manual score) */}
      {live && (
        <div
          className={`live-strip ${
            live.state === "unsupported" || live.state === "not_found" ? "warn" : ""
          }`}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
            {live.state === "in" ? (
              <span className="pulse-dot" />
            ) : (
              <Radio size={14} style={{ flexShrink: 0 }} />
            )}
            <div style={{ minWidth: 0 }}>
              {live.matched &&
              live.homeScore !== null &&
              live.homeScore !== undefined &&
              live.awayScore !== null &&
              live.awayScore !== undefined ? (
                <span>
                  <strong>
                    Skor {live.homeScore} - {live.awayScore}
                  </strong>{" "}
                  ({live.clock || live.provider}) — {live.note}
                </span>
              ) : (
                <span>{live.note}</span>
              )}
            </div>
          </div>

          {live.suggestedStatus && live.suggestedStatus !== leg.status && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() =>
                onChange(leg.id, { status: live.suggestedStatus })
              }
            >
              Terapkan:{" "}
              {STATUS_OPTIONS.find((s) => s.id === live.suggestedStatus)?.label}
            </button>
          )}
        </div>
      )}

      {/* Optional Inline Manual Score Evaluator (especially handy for Corners / HT / niche leagues) */}
      {showScoreEval && (
        <div className="manual-score-box">
          <span style={{ fontWeight: 600, color: "var(--text)" }}>
            Evaluasi Skor {leg.isCorners ? "Corner " : ""}
            {leg.period === "HT" ? "(Babak 1)" : "(Full Time)"}:
          </span>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <input
              type="number"
              min={0}
              className="score-input"
              placeholder="H"
              aria-label="Skor Home"
              value={homeScoreInput}
              onChange={(e) => setHomeScoreInput(e.target.value)}
            />
            <span>-</span>
            <input
              type="number"
              min={0}
              className="score-input"
              placeholder="A"
              aria-label="Skor Away"
              value={awayScoreInput}
              onChange={(e) => setAwayScoreInput(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleApplyManualScore}
            disabled={homeScoreInput === "" || awayScoreInput === ""}
          >
            Hitung Status Otomatis
          </button>
          {!hasMarketData && (
            <span style={{ color: "var(--text-soft)", fontSize: "0.72rem" }}>
              (Scan bill dulu agar pasaran &amp; voor terisi otomatis)
            </span>
          )}
        </div>
      )}

      {/* Bottom Formula Hint & Manual Score Toggle */}
      <div className="leg-footer">
        <span>{getLegFormulaHint(leg)}</span>
        {hasMarketData && (
          <button
            type="button"
            onClick={() => setShowScoreEval((v) => !v)}
            style={{
              background: "none",
              border: "none",
              color: "var(--primary)",
              fontSize: "0.74rem",
              fontWeight: 600,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: 0,
              fontFamily: "inherit",
            }}
          >
            <Calculator size={13} />
            {showScoreEval ? "Tutup Skor Manual" : "Hitung dari Skor"}
          </button>
        )}
      </div>
    </article>
  );
}
