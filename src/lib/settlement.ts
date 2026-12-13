import type { LegStatus, MarketType, ParlayLeg } from "./parlay";

export interface SettlementEvaluation {
  status: LegStatus;
  explanation: string;
}

function normalizeTeamToken(s: string): string {
  return s
    .toLowerCase()
    .replace(/^ht[-\s]*/i, "")
    .replace(/\(no\.?\s*of\s*corners?\)/gi, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function scoreOverlap(a: string, b: string): number {
  const ta = normalizeTeamToken(a);
  const tb = normalizeTeamToken(b);
  if (!ta || !tb) return 0;
  if (ta === tb) return 1;
  if (ta.includes(tb) || tb.includes(ta)) return 0.85;
  const wordsA = new Set(ta.split(" ").filter((w) => w.length > 2));
  const wordsB = new Set(tb.split(" ").filter((w) => w.length > 2));
  if (wordsA.size === 0 || wordsB.size === 0) return 0;
  let shared = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) shared += 1;
  }
  return shared / Math.max(wordsA.size, wordsB.size);
}

function mapAsianDiffToStatus(diff: number): LegStatus {
  // Snap tiny floating-point errors (e.g. 0.2500000001)
  const d = Math.round(diff * 100) / 100;
  if (d >= 0.5) return "win";
  if (d === 0.25) return "win_half";
  if (d === 0) return "draw";
  if (d === -0.25) return "lose_half";
  return "lose";
}

function detectPickSide(
  pick: string,
  homeTeam?: string,
  awayTeam?: string
): "home" | "away" | "draw" | null {
  const p = pick.trim().toLowerCase();
  if (/^(ht\.?|ft\.?)?\s*1$/i.test(p) || p === "home" || p === "tuan rumah") {
    return "home";
  }
  if (/^(ht\.?|ft\.?)?\s*2$/i.test(p) || p === "away" || p === "tamu") {
    return "away";
  }
  if (/^(ht\.?|ft\.?)?\s*x$/i.test(p) || p === "draw" || p === "seri") {
    return "draw";
  }

  const homeScore = homeTeam ? scoreOverlap(pick, homeTeam) : 0;
  const awayScore = awayTeam ? scoreOverlap(pick, awayTeam) : 0;
  if (homeScore > 0.35 && homeScore >= awayScore) return "home";
  if (awayScore > 0.35 && awayScore > homeScore) return "away";
  return null;
}

/**
 * Evaluates a parlay leg given a home & away score (goals or corners)
 * into a concrete Mix Parlay status: win, win_half, draw, lose_half, or lose.
 */
export function evaluateLegFromScore(
  leg: Pick<
    ParlayLeg,
    "marketType" | "marketLabel" | "pick" | "line" | "homeTeam" | "awayTeam"
  >,
  homeScore: number,
  awayScore: number
): SettlementEvaluation | null {
  if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore)) return null;

  const market: MarketType =
    leg.marketType ||
    inferMarketType(leg.marketLabel || "", leg.pick || "");
  const pick = (leg.pick || "").trim();

  if (market === "over_under") {
    if (leg.line === null || leg.line === undefined || !Number.isFinite(leg.line)) {
      return null;
    }
    const lineAbs = Math.abs(leg.line);
    const total = homeScore + awayScore;
    const isUnder = /\b(kecil|under|u)\b/i.test(pick);
    const diff = isUnder ? lineAbs - total : total - lineAbs;
    const status = mapAsianDiffToStatus(diff);
    return {
      status,
      explanation: `Total ${total} vs ${isUnder ? "Kecil" : "Besar"} ${lineAbs} (selisih ${diff >= 0 ? "+" : ""}${diff})`,
    };
  }

  if (market === "handicap") {
    if (leg.line === null || leg.line === undefined || !Number.isFinite(leg.line)) {
      return null;
    }
    const side = detectPickSide(pick, leg.homeTeam, leg.awayTeam) || "home";
    const rawDiff =
      side === "away" ? awayScore - homeScore : homeScore - awayScore;
    const adjusted = rawDiff + leg.line;
    const status = mapAsianDiffToStatus(adjusted);
    const sideLabel =
      side === "away" ? leg.awayTeam || "Away" : leg.homeTeam || "Home";
    return {
      status,
      explanation: `${sideLabel} (${leg.line >= 0 ? "+" : ""}${leg.line}) pada skor ${homeScore}-${awayScore} → net ${adjusted >= 0 ? "+" : ""}${adjusted}`,
    };
  }

  if (market === "1x2") {
    const side = detectPickSide(pick, leg.homeTeam, leg.awayTeam);
    if (!side) return null;
    let won = false;
    if (side === "home") won = homeScore > awayScore;
    else if (side === "away") won = awayScore > homeScore;
    else if (side === "draw") won = homeScore === awayScore;

    return {
      status: won ? "win" : "lose",
      explanation: `1X2 pilih ${pick} pada skor ${homeScore}-${awayScore}`,
    };
  }

  return null;
}

export function inferMarketType(
  marketLabel: string,
  pick: string
): MarketType {
  const combined = `${marketLabel} ${pick}`.toLowerCase();
  if (/besar|kecil|over|under|o\/u/.test(combined)) return "over_under";
  if (/handicap|hdp|asian/.test(combined)) return "handicap";
  if (/1x2|ht\.?1|ht\.?2|ht\.?x|moneyline/.test(combined)) return "1x2";
  return "other";
}
