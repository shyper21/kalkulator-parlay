export type LegStatus =
  | "running"
  | "win"
  | "win_half"
  | "draw"
  | "lose_half"
  | "lose";

export type StakeMode = "credit" | "idr";

export type MarketType = "1x2" | "handicap" | "over_under" | "other";

export interface LiveMatchInfo {
  matched: boolean;
  provider?: string;
  fixtureName?: string;
  league?: string;
  state: "pre" | "in" | "post" | "unsupported" | "not_found";
  clock?: string;
  homeScore?: number | null;
  awayScore?: number | null;
  htHomeScore?: number | null;
  htAwayScore?: number | null;
  suggestedStatus?: LegStatus;
  note?: string;
  checkedAt?: string;
}

export interface ParlayLeg {
  id: string;
  name: string;
  homeTeam?: string;
  awayTeam?: string;
  league?: string;
  kickoff?: string;
  marketLabel?: string;
  marketType?: MarketType;
  period?: "FT" | "HT";
  isCorners?: boolean;
  pick?: string;
  line?: number | null;
  betScore?: string;
  odds: string;
  status: LegStatus;
  liveInfo?: LiveMatchInfo | null;
}

export interface ParsedTicket {
  ticketNo?: string;
  stake?: number;
  statedOdds?: number;
  legs: Omit<ParlayLeg, "id">[];
  rawText?: string;
  engine: "tesseract" | "local" | "openrouter" | "gemini" | "openai";
  modelUsed?: string;
  warnings: string[];
  confident?: boolean;
}

export interface StatusMeta {
  id: LegStatus;
  label: string;
  shortLabel: string;
  description: string;
}

export const STATUS_OPTIONS: StatusMeta[] = [
  {
    id: "running",
    label: "Berjalan",
    shortLabel: "Berjalan",
    description: "Belum selesai (dihitung pakai odds penuh sebagai proyeksi)",
  },
  {
    id: "win",
    label: "Menang Full",
    shortLabel: "Menang",
    description: "Dihitung penuh sesuai nilai odds",
  },
  {
    id: "win_half",
    label: "Menang ½",
    shortLabel: "Mng ½",
    description: "Rumus (Odds − 1) ÷ 2 + 1",
  },
  {
    id: "draw",
    label: "Seri",
    shortLabel: "Seri",
    description: "Tetap 1 (tidak memengaruhi perkalian)",
  },
  {
    id: "lose_half",
    label: "Kalah ½",
    shortLabel: "Klh ½",
    description: "Tetap 0.5 (total hasil dibagi 2)",
  },
  {
    id: "lose",
    label: "Kalah Full",
    shortLabel: "Kalah",
    description: "Menjadi 0 (seluruh tiket parlay hangus)",
  },
];

export function parseOdds(raw: string | number): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? raw : NaN;
  }
  const cleaned = String(raw || "")
    .replace(",", ".")
    .replace(/[^0-9.]/g, "")
    .trim();
  if (!cleaned) return NaN;
  const val = parseFloat(cleaned);
  return Number.isFinite(val) && val > 0 ? val : NaN;
}

export function getEffectiveOdds(leg: Pick<ParlayLeg, "odds" | "status">): number {
  const o = parseOdds(leg.odds);
  switch (leg.status) {
    case "running":
    case "win":
      return Number.isFinite(o) ? o : 1;
    case "win_half":
      return Number.isFinite(o) ? (o - 1) / 2 + 1 : 1;
    case "draw":
      return 1;
    case "lose_half":
      return 0.5;
    case "lose":
      return 0;
  }
}

export function getLegFormulaHint(leg: Pick<ParlayLeg, "odds" | "status">): string {
  const o = parseOdds(leg.odds);
  const oStr = Number.isFinite(o) ? formatOdds(o) : "?";
  const eff = formatOdds(getEffectiveOdds(leg));
  switch (leg.status) {
    case "running":
      return `Berjalan (Live) → proyeksi penuh × ${eff}`;
    case "win":
      return `Menang Full → dihitung penuh (${eff})`;
    case "win_half":
      return `Menang ½ → (${oStr} − 1) ÷ 2 + 1 = ${eff}`;
    case "draw":
      return `Seri / Draw → tetap 1 (tidak dihitung)`;
    case "lose_half":
      return `Kalah ½ → tetap 0.5 (total odds dibagi 2)`;
    case "lose":
      return `Kalah Full → 0 (seluruh parlay hangus)`;
  }
}

export interface ParlayCalculation {
  totalOdds: number;
  totalPayout: number;
  netProfit: number;
  hasLoseFull: boolean;
  runningCount: number;
  settledCount: number;
  effectiveOddsList: number[];
}

export function calculateParlay(
  legs: ParlayLeg[],
  stake: number
): ParlayCalculation {
  const safeStake = Number.isFinite(stake) && stake > 0 ? stake : 0;
  let hasLoseFull = false;
  let runningCount = 0;
  let settledCount = 0;

  const effectiveOddsList = legs.map((leg) => {
    if (leg.status === "lose") hasLoseFull = true;
    if (leg.status === "running") runningCount += 1;
    else settledCount += 1;
    return getEffectiveOdds(leg);
  });

  const totalOdds =
    legs.length === 0
      ? 0
      : hasLoseFull
      ? 0
      : effectiveOddsList.reduce((acc, v) => acc * v, 1);

  const totalPayout = totalOdds * safeStake;
  const netProfit = totalPayout - safeStake;

  return {
    totalOdds,
    totalPayout,
    netProfit,
    hasLoseFull,
    runningCount,
    settledCount,
    effectiveOddsList,
  };
}

export function formatOdds(num: number): string {
  if (!Number.isFinite(num)) return "0";
  const rounded = Math.round(num * 1000) / 1000;
  if (Number.isInteger(rounded)) return String(rounded);
  const s = rounded.toFixed(3).replace(/0+$/, "");
  const parts = s.split(".");
  if (parts[1] && parts[1].length < 2) return rounded.toFixed(2);
  return s;
}

export function formatAmount(num: number, mode: StakeMode): string {
  if (!Number.isFinite(num)) return mode === "idr" ? "Rp 0" : "0.00";
  const abs = Math.abs(num);
  if (mode === "idr") {
    const rounded = Math.round(abs);
    const formatted = rounded
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return `Rp ${formatted}`;
  }
  // Credit mode (e.g. 50.00 -> 4,748.63, matches sportsbook slip)
  const parts = abs.toFixed(2).split(".");
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${parts[0]}.${parts[1]}`;
}

export function formatPlainNumber(num: number, mode: StakeMode): string {
  if (!Number.isFinite(num)) return "0";
  const abs = Math.abs(num);
  if (mode === "idr") {
    return Math.round(abs)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }
  const parts = abs.toFixed(2).split(".");
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${parts[0]}.${parts[1]}`;
}
