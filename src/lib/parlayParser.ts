import type { LegStatus, MarketType, ParlayLeg, ParsedTicket } from "./parlay";
import { inferMarketType } from "./settlement";

const STATUS_REGEX =
  /\b(half\s*(?:won|win)|(?:won|win)\s*half|menang\s*(?:1\/2|setengah|half)|half\s*(?:lost|lose)|(?:lost|lose)\s*half|kalah\s*(?:1\/2|setengah|half)|berjalan|running|live|pending|waiting|menang|won|win|kalah|lost|lose|seri|draw|void|refund|push|cancelled)\b/i;

function mapStatusText(text: string): LegStatus {
  const lower = text.toLowerCase();
  if (/half\s*(won|win)|(won|win)\s*half|menang\s*(1\/2|setengah|half)/.test(lower)) {
    return "win_half";
  }
  if (/half\s*(lost|lose)|(lost|lose)\s*half|kalah\s*(1\/2|setengah|half)/.test(lower)) {
    return "lose_half";
  }
  if (/berjalan|running|live|pending|waiting/.test(lower)) return "running";
  if (/menang|\bwon\b|\bwin\b/.test(lower)) return "win";
  if (/kalah|\blost\b|\blose\b/.test(lower)) return "lose";
  if (/seri|\bdraw\b|\bvoid\b|refund|push|cancelled/.test(lower)) return "draw";
  return "running";
}

function cleanLineNumber(raw: string): number | null {
  const cleaned = raw
    .replace(/[−–—~“”"'`]/g, "-")
    .replace(",", ".")
    .trim();
  const val = parseFloat(cleaned);
  return Number.isFinite(val) ? val : null;
}

/**
 * Joins wrapped team name lines (e.g. `HT-Levante UD ... -vs- HT-Racin` + `g Santander ...`)
 * and strips chrome/noise lines from mobile screenshots.
 */
function preprocessLines(rawText: string): string[] {
  const rawLines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const merged: string[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    // Skip obvious mobile browser header/footer noise
    if (/^(about:blank|\[a|19\.\d{2}|=\s*oo)/i.test(line)) continue;

    // Join wrapped team line right after a `-vs-` line (specific to Indonesian mobile bill wrap)
    if (
      merged.length > 0 &&
      /-vs-/i.test(merged[merged.length - 1]) &&
      !/^(soccer|football|basket|tennis)\b/i.test(line) &&
      !/^[A-Z0-9\s\-*()./]+$/.test(line) &&
      !/^\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}/.test(line) &&
      !/^\d{1,2}\s*:\s*\d{1,2}$/.test(line) &&
      !STATUS_REGEX.test(line) &&
      !/@\s*\d/.test(line)
    ) {
      const prev = merged[merged.length - 1];
      const needsNoSpace = /[a-z]$/i.test(prev) && /^[a-z]\s/i.test(line);
      merged[merged.length - 1] = needsNoSpace
        ? `${prev}${line}`
        : `${prev} ${line}`;
      continue;
    }

    merged.push(line);
  }
  return merged;
}

interface ExtractedOddsLine {
  prefix?: string;
  odds: string;
  line: number | null;
  status?: LegStatus;
}

function parseOddsLine(line: string): ExtractedOddsLine | null {
  // Primary pattern: optional prefix (`h`, `a`, `o`, `u`, `Over`, `Under`),
  // optional handicap/OU line, followed by `@` (or garbled `©`/`®`) and decimal odds.
  // Examples:
  //   "h 2.25 @ 1.45"
  //   "@2.95 Berjalan"
  //   "-3 @2.21 Berjalan"
  //   "0 @2.04 Berjalan"
  //   "-0.75 @2.00 Berjalan"
  //   "-1@1.93 Berjalan"
  const m = line.match(
    /^(?:([a-zA-Z]+)\s+)?(?:([+\-−–—~“”"]?\s*\d+(?:[.,]\d{1,2})?)\s*)?[@©®]\s*(\d+[.,]\d{2,3})/
  );
  if (m) {
    const prefix = m[1] ? m[1].trim() : undefined;
    const lineNum = m[2] ? cleanLineNumber(m[2].replace(/\s+/g, "")) : null;
    const odds = m[3].replace(",", ".");
    const stMatch = line.match(STATUS_REGEX);
    return {
      prefix,
      odds,
      line: lineNum,
      status: stMatch ? mapStatusText(stMatch[1]) : undefined,
    };
  }

  // Fallback for `@odds` occurring later in a line (e.g. "Besar -2.5 @1.85 Berjalan")
  const mAny = line.match(
    /(?:([+\-−–—~“”"]?\s*\d+(?:[.,]\d{1,2})?)\s*)?[@©®]\s*(\d+[.,]\d{2,3})/
  );
  if (mAny) {
    const lineNum = mAny[1] ? cleanLineNumber(mAny[1].replace(/\s+/g, "")) : null;
    const odds = mAny[2].replace(",", ".");
    const stMatch = line.match(STATUS_REGEX);
    const before = line.slice(0, mAny.index || 0).trim();
    return {
      prefix: before || undefined,
      odds,
      line: lineNum,
      status: stMatch ? mapStatusText(stMatch[1]) : undefined,
    };
  }

  // Fallback for slightly garbled OCR without `@` when status word is on the same line
  const stMatch = line.match(STATUS_REGEX);
  if (stMatch) {
    const numMatches = line.match(/\d+[.,]\d{2,3}/g);
    if (numMatches && numMatches.length > 0) {
      const candidate = numMatches[numMatches.length - 1].replace(",", ".");
      const val = parseFloat(candidate);
      if (val >= 1.01 && val <= 50) {
        return {
          odds: candidate,
          line:
            numMatches.length >= 2
              ? cleanLineNumber(numMatches[0])
              : null,
          status: mapStatusText(stMatch[1]),
        };
      }
    }
  }

  return null;
}

function isStandaloneStatusLine(line: string): { status: LegStatus; kickoff?: string } | null {
  // Matches lines starting with status keyword, e.g.:
  // "WON 13-Dec-2026 00:00:00", "HALF WON 13-Dec-2026 00:00:00", "DRAW 13-Dec-2026 00:00:00", "RUNNING", "LOSE"
  const m = line.match(
    /^(half\s*(?:won|win)|(?:won|win)\s*half|menang\s*(?:1\/2|setengah|half)|half\s*(?:lost|lose)|(?:lost|lose)\s*half|kalah\s*(?:1\/2|setengah|half)|berjalan|running|live|pending|waiting|menang|won|win|kalah|lost|lose|seri|draw|void|refund|push|cancelled)(?:\s+(.*))?$/i
  );
  if (!m) return null;
  const status = mapStatusText(m[1]);
  const rest = (m[2] || "").trim();
  const kickoff =
    /\d{1,2}[-/][A-Za-z0-9]{2,3}[-/]\d{2,4}|\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}/.test(rest)
      ? rest
      : undefined;
  return { status, kickoff };
}

function isMarketHeaderLine(line: string): boolean {
  return /^(?:sepak\s*bola|football|soccer|basket|over\s*\/?\s*under|overunder|handicap|asian\s*handicap|1x2|besar\s*\/?\s*kecil|babak\s*pertama|first\s*half|odd\s*\/?\s*even|moneyline|mix\s*parlay)\b/i.test(
    line
  );
}

function extractLeagueName(line: string): string | null {
  // Format 2: "Soccer *ENGLISH PREMIER LEAGUE", "Soccer FRANCE LIGUE 1", "Soccer *GERMANY-BUNDESLIGA I"
  const sportPrefix = line.match(/^(?:soccer|football|basketball)\s+\*?\s*(.+)$/i);
  if (sportPrefix && !/\bvs\b|-vs-|\/|\@/i.test(sportPrefix[1])) {
    return sportPrefix[1].replace(/^\*+/, "").trim();
  }

  // Format 1: ALL CAPS league line e.g. "ENGLISH PREMIER LEAGUE", "SPAIN PRIMERA LALIGA - CORNERS"
  if (
    line.length >= 5 &&
    line === line.toUpperCase() &&
    /[A-Z]{3,}/.test(line) &&
    !/^HT\.?\d?$/i.test(line) &&
    !STATUS_REGEX.test(line)
  ) {
    return line.replace(/^\*+/, "").trim();
  }

  return null;
}

function resolvePrefixPick(
  prefix: string | undefined,
  marketType: MarketType,
  homeTeam: string,
  awayTeam: string
): string | undefined {
  if (!prefix) return undefined;
  const p = prefix.toLowerCase();
  if (marketType === "over_under") {
    if (p === "h" || p === "o" || p === "over" || p === "besar") return "Over";
    if (p === "a" || p === "u" || p === "under" || p === "kecil") return "Under";
  }
  if (marketType === "handicap" || marketType === "1x2") {
    if (p === "h" || p === "home" || p === "1") return homeTeam || "Home";
    if (p === "a" || p === "away" || p === "2") return awayTeam || "Away";
    if (p === "d" || p === "x" || p === "draw") return "Draw";
  }
  return prefix;
}

function cleanTeamDisplay(team: string): string {
  return team.replace(/\s+/g, " ").trim();
}

/**
 * Parses multi-format Mix Parlay tickets:
 * - Format A (Indonesian sportsbook screenshot/text): Market -> Home -vs- Away -> League -> Pick -> Line @Odds Status
 * - Format B (English copy-paste / SABA / SBOBET): `h 2.25 @ 1.45` -> `OverUnder` -> `Home vs Away` -> `Soccer *LEAGUE` -> `0:0` -> `WON 13-Dec-2026 ...`
 * - Generic fallback for arbitrary `@odds` slips.
 */
export function parseParlaySlipText(
  rawText: string,
  engine: ParsedTicket["engine"] = "local"
): ParsedTicket {
  const warnings: string[] = [];
  const lines = preprocessLines(rawText);

  let ticketNo: string | undefined;
  let stake: number | undefined;
  let statedOdds: number | undefined;

  for (const line of lines.slice(0, 12)) {
    const noMatch = line.match(
      /(?:Parlay\s*Ref\s*No|Ref\s*No|Ticket\s*No|NO|ID|REF)\s*[:#]?\s*([A-Z0-9-]{6,})/i
    );
    if (noMatch && !ticketNo) ticketNo = noMatch[1].trim();

    const stakeMatch = line.match(
      /(?:Taruhan|Stake|Bet\s*Amount|Jumlah\s*Bet|Nominal|Bet)\s*[:.]?\s*(?:Rp\.?\s*)?([\d.,]+)/i
    );
    if (stakeMatch && stake === undefined) {
      const rawNum = stakeMatch[1];
      let parsedStake: number;
      if (/^\d{1,3}(?:\.\d{3})+$/.test(rawNum)) {
        parsedStake = parseFloat(rawNum.replace(/\./g, ""));
      } else {
        parsedStake = parseFloat(rawNum.replace(/,/g, ""));
      }
      if (Number.isFinite(parsedStake) && parsedStake > 0) {
        stake = parsedStake;
      }
    }

    const oddsMatch = line.match(
      /(?:Total\s*)?Odds\s*[:.]?\s*(\d+[.,]\d{2,4})/i
    );
    if (oddsMatch && statedOdds === undefined) {
      const val = parseFloat(oddsMatch[1].replace(",", "."));
      if (Number.isFinite(val) && val > 1) statedOdds = val;
    }
  }

  // Find every match line (`Team A -vs- Team B` or `Team A vs Team B`)
  const vsIndices: number[] = [];
  lines.forEach((line, idx) => {
    if (/\s(?:-vs-|vs\.?)\s/i.test(line)) {
      vsIndices.push(idx);
    }
  });

  const legs: Omit<ParlayLeg, "id">[] = [];
  let missingOddsCount = 0;

  if (vsIndices.length > 0) {
    for (let b = 0; b < vsIndices.length; b++) {
      const vsIdx = vsIndices[b];
      const prevVsIdx = b > 0 ? vsIndices[b - 1] : -1;
      const nextVsIdx = b + 1 < vsIndices.length ? vsIndices[b + 1] : lines.length;

      const matchLine = lines[vsIdx];
      const parts = matchLine.split(/\s*(?:-vs-|\bvs\.?\b)\s*/i);
      const homeTeam = cleanTeamDisplay(parts[0] || "");
      const awayTeam = cleanTeamDisplay(parts[1] || "");

      let marketLabel = "";
      let league = "";
      let kickoff = "";
      let pick = "";
      let betScore: string | undefined;
      let lineVal: number | null = null;
      let odds = "";
      let status: LegStatus = "running";
      let statusExplicit = false;
      let oddsFromAbove = false;
      let abovePrefix: string | undefined;

      // 1. Inspect up to 3 lines ABOVE vsIdx (stopping if we hit prev leg's status/score/league)
      for (let k = vsIdx - 1; k >= Math.max(prevVsIdx + 1, vsIdx - 3); k--) {
        const cur = lines[k];
        if (isStandaloneStatusLine(cur)) break;
        if (/^\d{1,2}\s*:\s*\d{1,2}$/.test(cur)) break;
        if (/^\d{1,2}\/\d{1,2}\s+\d{2}:\d{2}:\d{2}/.test(cur)) break;
        if (/(?:Parlay\s*Ref\s*No|Mode:|Taruhan:|Odds:|NO:)/i.test(cur)) break;

        if (!odds) {
          const parsedAbove = parseOddsLine(cur);
          if (parsedAbove) {
            odds = parsedAbove.odds;
            if (parsedAbove.line !== null) lineVal = parsedAbove.line;
            if (parsedAbove.status) {
              status = parsedAbove.status;
              statusExplicit = true;
            }
            abovePrefix = parsedAbove.prefix;
            oddsFromAbove = true;
            continue;
          }
        }

        if (!marketLabel && isMarketHeaderLine(cur)) {
          marketLabel = cur
            .replace(/^sepak\s*bola\s*\/?\s*/i, "")
            .replace(/^football\s*\/?\s*/i, "")
            .trim();
          continue;
        }
      }

      // 2. Inspect lines BELOW vsIdx until next leg starts
      for (let k = vsIdx + 1; k < nextVsIdx; k++) {
        const cur = lines[k];

        // Stop if we hit the timestamp header of the next bet item (e.g. "11/27 20:38:17")
        if (/\d{1,2}\/\d{1,2}\s+\d{2}:\d{2}:\d{2}/.test(cur)) break;
        // Stop if we hit next sport header ("Sepak Bola / ...")
        if (/^sepak\s*bola\b/i.test(cur)) break;

        // If we ALREADY parsed odds from ABOVE, hitting a new `@odds` or market header means NEXT leg started!
        if (oddsFromAbove) {
          if (/@\s*\d/.test(cur)) break;
          if (isMarketHeaderLine(cur) && !/^(soccer|football)\s+/i.test(cur)) break;
        }

        // Standalone status line (e.g. "WON 13-Dec-2026 00:00:00", "HALF WON ...", "DRAW ...")
        const standaloneStatus = isStandaloneStatusLine(cur);
        if (standaloneStatus) {
          status = standaloneStatus.status;
          statusExplicit = true;
          if (standaloneStatus.kickoff && !kickoff) {
            kickoff = standaloneStatus.kickoff;
          }
          // In Format B, status line is always the last line of this leg
          if (oddsFromAbove) break;
          continue;
        }

        // Odds line below match (Format A)
        if (!odds) {
          const parsedBelow = parseOddsLine(cur);
          if (parsedBelow) {
            odds = parsedBelow.odds;
            if (parsedBelow.line !== null) lineVal = parsedBelow.line;
            if (parsedBelow.status) {
              status = parsedBelow.status;
              statusExplicit = true;
            }
            if (parsedBelow.prefix && !pick) {
              pick = parsedBelow.prefix;
            }
            continue;
          }
        }

        // Score at bet placement (e.g. "0:0", "2:1")
        if (/^\d{1,2}\s*:\s*\d{1,2}$/.test(cur)) {
          betScore = cur.replace(/\s+/g, "");
          continue;
        }

        // Kickoff time (MM/DD HH:MM)
        const timeMatch = cur.match(/^(\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2})$/);
        if (timeMatch) {
          kickoff = timeMatch[1];
          continue;
        }

        // League line ("Soccer *ENGLISH PREMIER LEAGUE" or "ENGLISH PREMIER LEAGUE")
        if (!league) {
          const extractedLeague = extractLeagueName(cur);
          if (extractedLeague) {
            league = extractedLeague;
            continue;
          }
        }

        // Pick line (Format A: "HT.1", "Besar", "Inter Miami CF", etc.)
        if (!pick && !oddsFromAbove && cur.length >= 2) {
          if (/^ht\.?$/i.test(cur) && /1x2/i.test(marketLabel)) {
            pick = "HT.1";
          } else {
            pick = cur;
          }
        }
      }

      const combinedContext = `${marketLabel} ${matchLine} ${league} ${pick}`;
      const isCorners = /corner/i.test(combinedContext);
      const period: "FT" | "HT" =
        /babak\s*pertama|\bht[-\s.]|first\s*half|1st\s*half/i.test(
          combinedContext
        )
          ? "HT"
          : "FT";
      const marketType: MarketType = inferMarketType(marketLabel, pick);

      if (!pick && abovePrefix) {
        pick =
          resolvePrefixPick(abovePrefix, marketType, homeTeam, awayTeam) ||
          abovePrefix;
      }

      if (!odds) {
        missingOddsCount += 1;
        warnings.push(
          `Partai "${homeTeam} vs ${awayTeam}" terdeteksi, namun nilai odds perlu dicek manual.`
        );
      }

      legs.push({
        name: `${homeTeam} vs ${awayTeam}`,
        homeTeam,
        awayTeam,
        league: league || undefined,
        kickoff: kickoff || undefined,
        marketLabel: marketLabel || undefined,
        marketType,
        period,
        isCorners,
        pick: pick || undefined,
        line: lineVal,
        betScore,
        odds: odds || "1.90",
        status: statusExplicit ? status : "running",
      });
    }
  } else {
    // Fallback generic parser: extract every `@X.XX` odds token
    for (const line of lines) {
      const parsedOdds = parseOddsLine(line);
      if (parsedOdds) {
        legs.push({
          name: "",
          odds: parsedOdds.odds,
          line: parsedOdds.line,
          status: parsedOdds.status || "running",
        });
      }
    }
  }

  // Cross-check calculated product against header `Odds: 94.973` when all legs are running/win
  if (statedOdds && legs.length >= 2 && legs.every((l) => l.status === "running" || l.status === "win")) {
    const product = legs.reduce((acc, l) => acc * (parseFloat(l.odds) || 1), 1);
    const diffRatio = Math.abs(product - statedOdds) / statedOdds;
    if (diffRatio > 0.015) {
      warnings.push(
        `Total odds hasil baca (${product.toFixed(3)}) sedikit berbeda dengan header tiket (${statedOdds}). Mohon cek kembali angka odds tiap partai.`
      );
    }
  }

  if (legs.length === 0) {
    warnings.push(
      "Tidak ada partai parlay yang terbaca oleh parser lokal."
    );
  }

  const confident =
    vsIndices.length >= 2 &&
    legs.length === vsIndices.length &&
    missingOddsCount === 0;

  return {
    ticketNo,
    stake,
    statedOdds,
    legs,
    rawText,
    engine,
    warnings,
    confident,
  };
}
