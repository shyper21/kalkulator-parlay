import type { LegStatus, MarketType, ParlayLeg, ParsedTicket } from "./parlay";
import { inferMarketType } from "./settlement";

const STATUS_REGEX =
  /\b(berjalan|running|live|menang\s*(?:1\/2|setengah|half)|win\s*half|kalah\s*(?:1\/2|setengah|half)|lose\s*half|menang|won|win|kalah|lost|lose|seri|draw|void|refund)\b/i;

function mapStatusText(text: string): LegStatus {
  const lower = text.toLowerCase();
  if (/berjalan|running|live/.test(lower)) return "running";
  if (/menang\s*(1\/2|setengah|half)|win\s*half/.test(lower)) return "win_half";
  if (/kalah\s*(1\/2|setengah|half)|lose\s*half/.test(lower)) return "lose_half";
  if (/menang|\bwon\b|\bwin\b/.test(lower)) return "win";
  if (/kalah|\blost\b|\blose\b/.test(lower)) return "lose";
  if (/seri|\bdraw\b|\bvoid\b|refund/.test(lower)) return "draw";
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

    // Join wrapped team line right after a `-vs-` line if next line doesn't look like ALL CAPS league or date
    if (
      merged.length > 0 &&
      /-vs-/i.test(merged[merged.length - 1]) &&
      !/^[A-Z0-9\s\-()./]+$/.test(line) &&
      !/^\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}/.test(line) &&
      !STATUS_REGEX.test(line) &&
      !/@\d/.test(line)
    ) {
      const prev = merged[merged.length - 1];
      // If previous ended mid-word (e.g. "HT-Racin" + "g Santander"), join without space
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
  odds: string;
  line: number | null;
  status?: LegStatus;
}

function parseOddsLine(line: string): ExtractedOddsLine | null {
  // Primary pattern: optional handicap/OU line followed by @odds (or garbled ©odds)
  // Examples: "@2.95 Berjalan", "-3 @2.21 Berjalan", "0 @2.04 Berjalan", "-0.75 @2.00 Berjalan", "-1@1.93 Berjalan"
  const m = line.match(
    /(?:([+\-−–—~“”"]?\s*\d+(?:[.,]\d{1,2})?)\s*)?[@©®]\s*(\d+[.,]\d{2,3})/
  );
  if (m) {
    const lineNum = m[1] ? cleanLineNumber(m[1].replace(/\s+/g, "")) : null;
    const odds = m[2].replace(",", ".");
    const stMatch = line.match(STATUS_REGEX);
    return {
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

function cleanTeamDisplay(team: string): string {
  return team.replace(/\s+/g, " ").trim();
}

/**
 * Parses Indonesian / Asian sportsbook Mix Parlay tickets (e.g. SBOBET, SABA, CMD368, Nova88)
 * as well as generic parlay slips into structured calculator legs.
 */
export function parseParlaySlipText(
  rawText: string,
  engine: ParsedTicket["engine"] = "tesseract"
): ParsedTicket {
  const warnings: string[] = [];
  const lines = preprocessLines(rawText);

  let ticketNo: string | undefined;
  let stake: number | undefined;
  let statedOdds: number | undefined;

  for (const line of lines.slice(0, 12)) {
    const noMatch = line.match(/(?:NO|ID|REF)\s*[:#]?\s*([A-Z0-9-]{6,})/i);
    if (noMatch && !ticketNo) ticketNo = noMatch[1].trim();

    const stakeMatch = line.match(
      /(?:Taruhan|Stake|Bet|Jumlah\s*Bet|Nominal)\s*[:.]?\s*(?:Rp\.?\s*)?([\d.,]+)/i
    );
    if (stakeMatch && stake === undefined) {
      const rawNum = stakeMatch[1];
      // Distinguish "50.00" (decimal) vs "50.000" (thousands separator)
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

  // Split into leg blocks using `-vs-` or ` vs ` match lines as anchors
  const vsIndices: number[] = [];
  lines.forEach((line, idx) => {
    if (/\s(?:-vs-|vs\.?)\s/i.test(line)) {
      vsIndices.push(idx);
    }
  });

  const legs: Omit<ParlayLeg, "id">[] = [];

  if (vsIndices.length > 0) {
    for (let b = 0; b < vsIndices.length; b++) {
      const vsIdx = vsIndices[b];
      const prevEnd = b > 0 ? vsIndices[b - 1] + 1 : 0;
      const nextStart =
        b + 1 < vsIndices.length ? vsIndices[b + 1] - 1 : lines.length;

      const matchLine = lines[vsIdx];
      const parts = matchLine.split(/\s*(?:-vs-|\bvs\.?\b)\s*/i);
      const homeTeam = cleanTeamDisplay(parts[0] || "");
      const awayTeam = cleanTeamDisplay(parts[1] || "");

      // Look 1-2 lines above for market label (e.g., "Sepak Bola / Babak pertama 1X2")
      let marketLabel = "";
      for (let k = vsIdx - 1; k >= Math.max(prevEnd, vsIdx - 2); k--) {
        if (/sepak\s*bola|football|soccer|basket|handicap|besar|kecil|1x2|over|under|babak/i.test(lines[k])) {
          marketLabel = lines[k]
            .replace(/^sepak\s*bola\s*\/?\s*/i, "")
            .replace(/^football\s*\/?\s*/i, "")
            .trim();
          break;
        }
      }

      // Scan lines below matchLine until next block
      let league = "";
      let kickoff = "";
      let pick = "";
      let lineVal: number | null = null;
      let odds = "";
      let status: LegStatus = "running";

      for (let k = vsIdx + 1; k < nextStart; k++) {
        const cur = lines[k];
        // Stop if we hit the timestamp of the NEXT bet item (e.g. "11/27 20:38:17")
        if (/\d{1,2}\/\d{1,2}\s+\d{2}:\d{2}:\d{2}/.test(cur)) break;
        // Stop if next line is the next sport header
        if (/^sepak\s*bola\b/i.test(cur)) break;

        // Check odds line first
        const parsedOdds = parseOddsLine(cur);
        if (parsedOdds) {
          odds = parsedOdds.odds;
          if (parsedOdds.line !== null) lineVal = parsedOdds.line;
          if (parsedOdds.status) status = parsedOdds.status;
          continue;
        }

        // Kickoff time (MM/DD HH:MM)
        const timeMatch = cur.match(/^(\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2})$/);
        if (timeMatch) {
          kickoff = timeMatch[1];
          continue;
        }

        // League line (mostly uppercase letters & spaces, e.g. ENGLISH PREMIER LEAGUE)
        if (
          !league &&
          cur.length >= 5 &&
          cur === cur.toUpperCase() &&
          /[A-Z]{3,}/.test(cur) &&
          !/^HT\.?\d?$/i.test(cur)
        ) {
          league = cur;
          continue;
        }

        // Pick line (e.g. "HT.1", "HT.", "Besar", "Kecil", "Inter Miami CF", "HT-Levante UD (No.of Corners)")
        if (!pick && cur.length >= 2) {
          // If OCR cut off "HT.1" as "HT.", default to "HT.1" if 1X2 market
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

      if (odds) {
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
          odds,
          status,
        });
      } else {
        warnings.push(
          `Partai "${homeTeam} vs ${awayTeam}" terdeteksi, namun nilai odds perlu dicek manual.`
        );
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
          odds: "1.90",
          status,
        });
      }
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

  // Cross-check calculated product against header `Odds: 94.973`
  if (statedOdds && legs.length >= 2) {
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
      "Tidak ada odds parlay yang terbaca otomatis. Coba potong (crop) gambar fokus pada area tiket atau aktifkan AI Vision."
    );
  }

  return {
    ticketNo,
    stake,
    statedOdds,
    legs,
    rawText,
    engine,
    warnings,
  };
}
