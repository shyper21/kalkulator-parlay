import type { LiveMatchInfo, MarketType } from "@/lib/parlay";
import { evaluateLegFromScore } from "@/lib/settlement";

interface CheckLegRequest {
  id: string;
  homeTeam?: string;
  awayTeam?: string;
  name?: string;
  league?: string;
  kickoff?: string;
  marketLabel?: string;
  marketType?: MarketType;
  period?: "FT" | "HT";
  isCorners?: boolean;
  pick?: string;
  line?: number | null;
}

const LEAGUE_SLUG_MAP: Array<{ pattern: RegExp; slug: string }> = [
  { pattern: /premier\s*league|epl/i, slug: "eng.1" },
  { pattern: /championship/i, slug: "eng.2" },
  { pattern: /laliga|la\s*liga|primera/i, slug: "esp.1" },
  { pattern: /segunda/i, slug: "esp.2" },
  { pattern: /serie\s*a/i, slug: "ita.1" },
  { pattern: /bundesliga/i, slug: "ger.1" },
  { pattern: /ligue\s*1/i, slug: "fra.1" },
  { pattern: /turkish|super\s*lig/i, slug: "tur.1" },
  { pattern: /major\s*league\s*soccer|\bmls\b/i, slug: "usa.1" },
  { pattern: /eredivisie/i, slug: "ned.1" },
  { pattern: /primeira|portugal/i, slug: "por.1" },
  { pattern: /champions\s*league|\bucl\b/i, slug: "uefa.champions" },
  { pattern: /europa\s*league/i, slug: "uefa.europa" },
  { pattern: /conference\s*league/i, slug: "uefa.europa.conf" },
  { pattern: /ekstraklasa|poland/i, slug: "pol.1" },
  { pattern: /liga\s*1\s*indonesia|bri\s*liga/i, slug: "idn.1" },
  { pattern: /scottish|premiership/i, slug: "sco.1" },
  { pattern: /belgium|pro\s*league/i, slug: "bel.1" },
  { pattern: /saudi/i, slug: "ksa.1" },
  { pattern: /j1|j-?league/i, slug: "jpn.1" },
  { pattern: /k-?league/i, slug: "kor.1" },
  { pattern: /brasileir|brazil/i, slug: "bra.1" },
  { pattern: /argentina/i, slug: "arg.1" },
];

const FALLBACK_POPULAR_SLUGS = [
  "eng.1",
  "esp.1",
  "ita.1",
  "ger.1",
  "fra.1",
  "tur.1",
  "usa.1",
  "uefa.champions",
  "uefa.europa",
];

function cleanTeamName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^ht[-\s]*/i, "")
    .replace(/\(no\.?\s*of\s*corners?\)/gi, "")
    .replace(/\b(fc|cf|ud|sc|ac|as|fk|sk|sv|cd|ca|rc)\b/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function teamSimilarity(a: string, b: string): number {
  const ca = cleanTeamName(a);
  const cb = cleanTeamName(b);
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;
  if (ca.includes(cb) || cb.includes(ca)) return 0.85;
  const wa = new Set(ca.split(" ").filter((w) => w.length > 2));
  const wb = new Set(cb.split(" ").filter((w) => w.length > 2));
  if (wa.size === 0 || wb.size === 0) return 0;
  let shared = 0;
  for (const w of wa) {
    if (wb.has(w)) shared += 1;
  }
  return shared / Math.max(wa.size, wb.size);
}

function inferDatesParam(kickoff?: string): string {
  // If kickoff is MM/DD HH:MM, query +/- 1 day around that date in the current year (or adjacent year)
  const now = new Date();
  if (kickoff) {
    const m = kickoff.match(/^(\d{1,2})\/(\d{1,2})/);
    if (m) {
      const month = parseInt(m[1], 10);
      const day = parseInt(m[2], 10);
      let year = now.getUTCFullYear();
      // If ticket month is much further in the future (> 2 months), assume previous year
      if (month - (now.getUTCMonth() + 1) > 2) year -= 1;
      const base = new Date(Date.UTC(year, month - 1, day));
      const start = new Date(base.getTime() - 86400000);
      const end = new Date(base.getTime() + 86400000);
      const fmt = (d: Date) =>
        `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(
          2,
          "0"
        )}${String(d.getUTCDate()).padStart(2, "0")}`;
      return `${fmt(start)}-${fmt(end)}`;
    }
  }
  const start = new Date(now.getTime() - 86400000);
  const end = new Date(now.getTime() + 86400000);
  const fmt = (d: Date) =>
    `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(
      2,
      "0"
    )}${String(d.getUTCDate()).padStart(2, "0")}`;
  return `${fmt(start)}-${fmt(end)}`;
}

function guessLeagueSlugs(league?: string): string[] {
  if (league) {
    for (const entry of LEAGUE_SLUG_MAP) {
      if (entry.pattern.test(league)) {
        return [entry.slug];
      }
    }
  }
  return FALLBACK_POPULAR_SLUGS;
}

interface EspnEvent {
  name?: string;
  competitions?: Array<{
    competitors?: Array<{
      homeAway?: string;
      score?: string;
      team?: { displayName?: string; shortDisplayName?: string };
    }>;
    status?: {
      displayClock?: string;
      type?: {
        state?: "pre" | "in" | "post";
        shortDetail?: string;
        description?: string;
      };
    };
  }>;
}

async function fetchEspnScoreboard(
  slug: string,
  dates: string
): Promise<EspnEvent[]> {
  try {
    const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(
      slug
    )}/scoreboard?dates=${encodeURIComponent(dates)}`;
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { events?: EspnEvent[] };
    return Array.isArray(json.events) ? json.events : [];
  } catch {
    return [];
  }
}

async function checkLegViaApiFootball(
  leg: CheckLegRequest,
  apiKey: string
): Promise<LiveMatchInfo | null> {
  const searchQuery = cleanTeamName(leg.homeTeam || leg.name || "").split(" ")[0];
  if (!searchQuery || searchQuery.length < 3) return null;

  try {
    const today = new Date().toISOString().slice(0, 10);
    const res = await fetch(
      `https://v3.football.api-sports.io/fixtures?date=${today}`,
      {
        headers: { "x-apisports-key": apiKey },
        signal: AbortSignal.timeout(6000),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      response?: Array<{
        fixture?: {
          id?: number;
          status?: { short?: string; elapsed?: number | null };
        };
        league?: { name?: string };
        teams?: { home?: { name?: string }; away?: { name?: string } };
        goals?: { home?: number | null; away?: number | null };
        score?: {
          halftime?: { home?: number | null; away?: number | null };
        };
      }>;
    };

    const fixtures = data.response || [];
    for (const fx of fixtures) {
      const hName = fx.teams?.home?.name || "";
      const aName = fx.teams?.away?.name || "";
      const simH = teamSimilarity(leg.homeTeam || "", hName);
      const simA = teamSimilarity(leg.awayTeam || "", aName);
      if (simH >= 0.45 && simA >= 0.45) {
        const short = fx.fixture?.status?.short || "NS";
        const state: LiveMatchInfo["state"] = ["FT", "AET", "PEN"].includes(short)
          ? "post"
          : ["1H", "HT", "2H", "ET", "LIVE"].includes(short)
          ? "in"
          : "pre";

        const homeScore = fx.goals?.home ?? null;
        const awayScore = fx.goals?.away ?? null;
        const htHomeScore = fx.score?.halftime?.home ?? null;
        const htAwayScore = fx.score?.halftime?.away ?? null;

        let suggestedStatus: LiveMatchInfo["suggestedStatus"];
        let note = `${short}${fx.fixture?.status?.elapsed ? ` ${fx.fixture.status.elapsed}'` : ""}`;

        if (!leg.isCorners && state !== "pre") {
          const useH = leg.period === "HT" ? htHomeScore ?? homeScore : homeScore;
          const useA = leg.period === "HT" ? htAwayScore ?? awayScore : awayScore;
          if (useH !== null && useA !== null) {
            const evalRes = evaluateLegFromScore(leg, useH, useA);
            if (evalRes) {
              suggestedStatus = evalRes.status;
              note = `${note} • ${evalRes.explanation}`;
            }
          }
        }

        return {
          matched: true,
          provider: "API-Football",
          fixtureName: `${hName} vs ${aName}`,
          league: fx.league?.name,
          state,
          clock: fx.fixture?.status?.elapsed
            ? `${fx.fixture.status.elapsed}'`
            : short,
          homeScore,
          awayScore,
          htHomeScore,
          htAwayScore,
          suggestedStatus,
          note,
          checkedAt: new Date().toISOString(),
        };
      }
    }
  } catch {
    return null;
  }
  return null;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { legs?: CheckLegRequest[] };
    const legs = Array.isArray(body?.legs) ? body.legs : [];
    const apiFootballKey = process.env.API_FOOTBALL_KEY;

    // Cache ESPN scoreboard fetches per (slug, dates) within this request
    const espnCache = new Map<string, EspnEvent[]>();
    const results: Record<string, LiveMatchInfo> = {};

    for (const leg of legs) {
      let home = leg.homeTeam || "";
      let away = leg.awayTeam || "";
      if ((!home || !away) && leg.name && /\bvs\.?\b|-vs-/i.test(leg.name)) {
        const parts = leg.name.split(/\s*(?:-vs-|\bvs\.?\b)\s*/i);
        home = parts[0] || "";
        away = parts[1] || "";
      }

      if (!home || !away) {
        results[leg.id] = {
          matched: false,
          state: "not_found",
          note: "Nama tim Home vs Away belum diisi untuk pengecekan skor otomatis.",
          checkedAt: new Date().toISOString(),
        };
        continue;
      }

      if (leg.isCorners && !apiFootballKey) {
        results[leg.id] = {
          matched: false,
          state: "unsupported",
          note: "Pasaran Corner (Tendangan Sudut) tidak tersedia di feed skor gratis. Gunakan kotak Skor Manual di bawah untuk evaluasi otomatis, atau tambahkan API_FOOTBALL_KEY di Vercel.",
          checkedAt: new Date().toISOString(),
        };
        continue;
      }

      // 1. Try API-Football if key is configured
      if (apiFootballKey) {
        const apiRes = await checkLegViaApiFootball(
          { ...leg, homeTeam: home, awayTeam: away },
          apiFootballKey
        );
        if (apiRes) {
          results[leg.id] = apiRes;
          continue;
        }
      }

      // 2. Free ESPN Soccer Scoreboard lookup
      const slugs = guessLeagueSlugs(leg.league);
      const dates = inferDatesParam(leg.kickoff);
      let matchedInfo: LiveMatchInfo | null = null;

      for (const slug of slugs) {
        const cacheKey = `${slug}:${dates}`;
        let events = espnCache.get(cacheKey);
        if (!events) {
          events = await fetchEspnScoreboard(slug, dates);
          espnCache.set(cacheKey, events);
        }

        for (const ev of events) {
          const comp = ev.competitions?.[0];
          const competitors = comp?.competitors || [];
          const homeComp = competitors.find((c) => c.homeAway === "home");
          const awayComp = competitors.find((c) => c.homeAway === "away");
          if (!homeComp || !awayComp) continue;

          const hName = homeComp.team?.displayName || "";
          const aName = awayComp.team?.displayName || "";
          const hSim = Math.max(
            teamSimilarity(home, hName),
            teamSimilarity(home, homeComp.team?.shortDisplayName || "")
          );
          const aSim = Math.max(
            teamSimilarity(away, aName),
            teamSimilarity(away, awayComp.team?.shortDisplayName || "")
          );

          if (hSim >= 0.45 && aSim >= 0.45) {
            const state = comp?.status?.type?.state || "pre";
            const clock =
              comp?.status?.type?.shortDetail ||
              comp?.status?.displayClock ||
              "";
            const homeScore =
              homeComp.score !== undefined ? parseInt(homeComp.score, 10) : null;
            const awayScore =
              awayComp.score !== undefined ? parseInt(awayComp.score, 10) : null;

            let suggestedStatus: LiveMatchInfo["suggestedStatus"];
            let note = clock || (state === "post" ? "Selesai (FT)" : "Belum mulai");

            if (
              state !== "pre" &&
              homeScore !== null &&
              awayScore !== null &&
              !Number.isNaN(homeScore) &&
              !Number.isNaN(awayScore)
            ) {
              if (leg.period === "HT" && state === "post") {
                note = `${clock} • Skor FT ${homeScore}-${awayScore} (pasaran HT: cek skor babak 1 atau masukkan di Skor Manual)`;
              } else {
                const evalRes = evaluateLegFromScore(
                  { ...leg, homeTeam: home, awayTeam: away },
                  homeScore,
                  awayScore
                );
                if (evalRes) {
                  suggestedStatus = evalRes.status;
                  note = `${clock} • ${evalRes.explanation}`;
                }
              }
            }

            matchedInfo = {
              matched: true,
              provider: "ESPN Live Score",
              fixtureName: `${hName} vs ${aName}`,
              league: leg.league || slug.toUpperCase(),
              state,
              clock,
              homeScore,
              awayScore,
              suggestedStatus,
              note,
              checkedAt: new Date().toISOString(),
            };
            break;
          }
        }
        if (matchedInfo) break;
      }

      results[leg.id] = matchedInfo || {
        matched: false,
        state: "not_found",
        note: "Pertandingan tidak ditemukan di jadwal feed gratis saat ini (bisa karena liga kecil/jadwal berbeda). Anda tetap bisa input skor manual untuk evaluasi otomatis.",
        checkedAt: new Date().toISOString(),
      };
    }

    return Response.json({
      results,
      hasProApi: Boolean(apiFootballKey),
      checkedAt: new Date().toISOString(),
    });
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Gagal memeriksa skor real-time.",
      },
      { status: 500 }
    );
  }
}
