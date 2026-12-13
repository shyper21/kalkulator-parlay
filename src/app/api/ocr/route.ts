import type { LegStatus, MarketType, ParsedTicket } from "@/lib/parlay";

const SYSTEM_PROMPT = `Anda adalah parser tiket Mix Parlay sepak bola / olahraga (termasuk format SBOBET, SABA, CMD368, Nova88, Maxbet, dll).
Ekstrak informasi dari gambar bill atau teks tiket taruhan ke JSON VALID TANPA markdown code fence dengan skema persis seperti ini:
{
  "ticketNo": string | null,
  "stake": number | null,
  "statedOdds": number | null,
  "legs": [
    {
      "homeTeam": string,
      "awayTeam": string,
      "league": string | null,
      "kickoff": string | null,
      "marketLabel": string | null,
      "marketType": "1x2" | "handicap" | "over_under" | "other",
      "period": "FT" | "HT",
      "isCorners": boolean,
      "pick": string | null,
      "line": number | null,
      "betScore": string | null,
      "odds": string,
      "status": "running" | "win" | "win_half" | "draw" | "lose_half" | "lose"
    }
  ]
}
Aturan penting:
- "stake": angka numerik taruhan jika tertulis di tiket (contoh 50.00 -> 50, atau 100.000 -> 100000). Jika tidak ada di tiket, isi null.
- "odds": string desimal dengan titik, contoh "1.45", "2.95". Pastikan setiap partai memakai odds miliknya sendiri (perhatikan posisi @odds bisa di ATAS maupun di BAWAH nama tim).
- "status": "Berjalan"/"Running"/"Live" -> "running", "Menang"/"WON"/"Win" -> "win", "HALF WON"/"Win Half"/"Menang 1/2" -> "win_half", "DRAW"/"Seri"/"Void"/"Refund" -> "draw", "HALF LOST"/"Lose Half"/"Kalah 1/2" -> "lose_half", "LOST"/"Lose"/"Kalah" -> "lose".
- Pada pasaran OverUnder / Besar-Kecil, kode "h" berarti "Over" dan "a"/"u" berarti "Under".
- Angka skor seperti "0:0" atau "2:1" di dalam tiket adalah skor saat taruhan dipasang ("betScore"), BUKAN skor akhir.
- Jika pasaran mengandung "Babak pertama" atau "HT-", set "period": "HT".
- Jika pasaran mengandung "Corner" / "No.of Corners", set "isCorners": true.
- Jawab HANYA JSON valid tanpa penjelasan tambahan.`;

// Strict $0 free OpenRouter models only (never routes to paid models)
const OPENROUTER_FREE_MODELS = [
  "openrouter/free",
  "google/gemma-4-31b-it:free",
  "google/gemma-4-26b-a4b-it:free",
];

function extractBase64(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

function parseJsonFromModelText(text: string): Record<string, unknown> {
  const stripped = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const firstBrace = stripped.indexOf("{");
  const lastBrace = stripped.lastIndexOf("}");
  const slice =
    firstBrace !== -1 && lastBrace > firstBrace
      ? stripped.slice(firstBrace, lastBrace + 1)
      : stripped;
  return JSON.parse(slice) as Record<string, unknown>;
}

function normalizeAiTicket(
  raw: Record<string, unknown>,
  engine: "openrouter" | "gemini" | "openai",
  modelUsed?: string
): ParsedTicket {
  const rawLegs = Array.isArray(raw.legs) ? raw.legs : [];
  const validStatuses: LegStatus[] = [
    "running",
    "win",
    "win_half",
    "draw",
    "lose_half",
    "lose",
  ];
  const validMarkets: MarketType[] = ["1x2", "handicap", "over_under", "other"];

  const legs = rawLegs.map((item: Record<string, unknown>) => {
    const homeTeam = String(item.homeTeam || "").trim();
    const awayTeam = String(item.awayTeam || "").trim();
    const name =
      homeTeam && awayTeam
        ? `${homeTeam} vs ${awayTeam}`
        : String(item.name || homeTeam || awayTeam || "");
    const status = validStatuses.includes(item.status as LegStatus)
      ? (item.status as LegStatus)
      : "running";
    const marketType = validMarkets.includes(item.marketType as MarketType)
      ? (item.marketType as MarketType)
      : "other";
    const lineNum =
      item.line !== null &&
      item.line !== undefined &&
      item.line !== "" &&
      Number.isFinite(Number(item.line))
        ? Number(item.line)
        : null;

    return {
      name,
      homeTeam: homeTeam || undefined,
      awayTeam: awayTeam || undefined,
      league: item.league ? String(item.league).replace(/^\*+/, "").trim() : undefined,
      kickoff: item.kickoff ? String(item.kickoff).trim() : undefined,
      marketLabel: item.marketLabel ? String(item.marketLabel).trim() : undefined,
      marketType,
      period: (item.period === "HT" ? "HT" : "FT") as "FT" | "HT",
      isCorners: Boolean(item.isCorners),
      pick: item.pick ? String(item.pick).trim() : undefined,
      line: lineNum,
      betScore: item.betScore ? String(item.betScore).trim() : undefined,
      odds: String(item.odds || "1.90").replace(",", "."),
      status,
    };
  });

  const stakeVal = Number(raw.stake);
  const statedOddsVal = Number(raw.statedOdds);

  return {
    ticketNo: raw.ticketNo ? String(raw.ticketNo).trim() : undefined,
    stake: Number.isFinite(stakeVal) && stakeVal > 0 ? stakeVal : undefined,
    statedOdds:
      Number.isFinite(statedOddsVal) && statedOddsVal > 1
        ? statedOddsVal
        : undefined,
    legs,
    engine,
    modelUsed,
    warnings: [],
    confident: legs.length > 0,
  };
}

function getSafeOpenRouterModels(): string[] {
  const custom = (process.env.OPENROUTER_MODEL || "").trim();
  // Only allow explicit free models or openrouter/free router to prevent accidental billing
  if (custom && (custom === "openrouter/free" || custom.endsWith(":free"))) {
    return [custom, ...OPENROUTER_FREE_MODELS.filter((m) => m !== custom)];
  }
  return OPENROUTER_FREE_MODELS;
}

async function callOpenRouterFree(
  apiKey: string,
  payload: { imageDataUrl?: string; rawText?: string }
): Promise<ParsedTicket | null> {
  const models = getSafeOpenRouterModels();

  const userContent = payload.imageDataUrl
    ? [
        { type: "text", text: SYSTEM_PROMPT },
        { type: "image_url", image_url: { url: payload.imageDataUrl } },
      ]
    : `${SYSTEM_PROMPT}\n\nBerikut teks tiket parlay yang harus diekstrak:\n${payload.rawText}`;

  for (const model of models) {
    try {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          "HTTP-Referer":
            process.env.NEXT_PUBLIC_SITE_URL || "https://kalkulator-parlay.vercel.app",
          "X-Title": "Kalkulator Mix Parlay",
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          messages: [{ role: "user", content: userContent }],
        }),
        signal: AbortSignal.timeout(22000),
      });

      if (!res.ok) continue;
      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      if (!content || typeof content !== "string") continue;

      const parsed = parseJsonFromModelText(content);
      const actualModel =
        typeof data?.model === "string" ? data.model : model;
      const ticket = normalizeAiTicket(parsed, "openrouter", actualModel);
      if (ticket.legs.length > 0) {
        return ticket;
      }
    } catch {
      // Try next free model
    }
  }
  return null;
}

export async function GET() {
  const hasOpenRouter = Boolean(process.env.OPENROUTER_API_KEY);
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);
  const provider = hasOpenRouter
    ? "openrouter"
    : hasGemini
    ? "gemini"
    : hasOpenAI
    ? "openai"
    : null;
  const model = hasOpenRouter
    ? getSafeOpenRouterModels()[0]
    : hasGemini
    ? "gemini-2.5-flash"
    : hasOpenAI
    ? "gpt-4o-mini"
    : null;

  return Response.json({
    aiAvailable: Boolean(provider),
    provider,
    model,
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      imageDataUrl?: string;
      rawText?: string;
    };
    const imageDataUrl = body?.imageDataUrl;
    const rawText = body?.rawText?.trim();

    if (!imageDataUrl && !rawText) {
      return Response.json(
        { error: "Gambar bill atau teks tiket tidak ditemukan." },
        { status: 400 }
      );
    }

    if (imageDataUrl && !extractBase64(imageDataUrl)) {
      return Response.json(
        { error: "Format gambar harus berupa base64 data URL (JPG/PNG/WebP)." },
        { status: 400 }
      );
    }

    // 1. OpenRouter Free Models Router ($0 free vision & text parsing)
    const openRouterKey = process.env.OPENROUTER_API_KEY;
    if (openRouterKey) {
      const ticket = await callOpenRouterFree(openRouterKey, {
        imageDataUrl,
        rawText,
      });
      if (ticket) {
        return Response.json({
          fallbackToClientOcr: false,
          ticket,
        });
      }
    }

    // 2. Gemini Vision / Text if configured
    const geminiKey = process.env.GEMINI_API_KEY;
    if (geminiKey) {
      const parts: Array<Record<string, unknown>> = [{ text: SYSTEM_PROMPT }];
      if (imageDataUrl) {
        const img = extractBase64(imageDataUrl)!;
        parts.push({
          inline_data: { mime_type: img.mimeType, data: img.base64 },
        });
      } else if (rawText) {
        parts.push({ text: `Teks tiket parlay:\n${rawText}` });
      }

      const geminiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
          geminiKey
        )}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: "application/json",
            },
          }),
          signal: AbortSignal.timeout(20000),
        }
      );

      if (geminiRes.ok) {
        const data = await geminiRes.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        const parsed = parseJsonFromModelText(text);
        return Response.json({
          fallbackToClientOcr: false,
          ticket: normalizeAiTicket(parsed, "gemini", "gemini-2.5-flash"),
        });
      }
    }

    // 3. OpenAI Vision / Text fallback if configured
    const openaiKey = process.env.OPENAI_API_KEY;
    if (openaiKey) {
      const content = imageDataUrl
        ? [
            { type: "text", text: SYSTEM_PROMPT },
            { type: "image_url", image_url: { url: imageDataUrl } },
          ]
        : `${SYSTEM_PROMPT}\n\nTeks tiket parlay:\n${rawText}`;

      const openaiRes = await fetch(
        "https://api.openai.com/v1/chat/completions",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${openaiKey}`,
          },
          body: JSON.stringify({
            model: "gpt-4o-mini",
            temperature: 0.1,
            response_format: { type: "json_object" },
            messages: [{ role: "user", content }],
          }),
          signal: AbortSignal.timeout(20000),
        }
      );

      if (openaiRes.ok) {
        const data = await openaiRes.json();
        const text = data?.choices?.[0]?.message?.content || "{}";
        const parsed = parseJsonFromModelText(text);
        return Response.json({
          fallbackToClientOcr: false,
          ticket: normalizeAiTicket(parsed, "openai", "gpt-4o-mini"),
        });
      }
    }

    // 4. No AI provider succeeded / configured -> seamless fallback to local client OCR/parser
    return Response.json({
      fallbackToClientOcr: true,
      reason: "no_server_ai_available",
    });
  } catch (error) {
    return Response.json(
      {
        fallbackToClientOcr: true,
        error:
          error instanceof Error
            ? error.message
            : "Gagal memproses AI, beralih ke parser lokal.",
      },
      { status: 200 }
    );
  }
}
