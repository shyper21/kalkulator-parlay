import type { LegStatus, MarketType, ParsedTicket } from "@/lib/parlay";

const SYSTEM_PROMPT = `Anda adalah parser tiket Mix Parlay sepak bola / olahraga (termasuk format SBOBET, SABA, CMD368, Nova88, dll).
Ekstrak informasi dari gambar bill/screenshot tiket taruhan ke JSON VALID TANPA markdown code fence dengan skema persis seperti ini:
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
      "odds": string,
      "status": "running" | "win" | "win_half" | "draw" | "lose_half" | "lose"
    }
  ]
}
Aturan:
- "stake": angka numerik taruhan persis seperti di bill (contoh 50.00 -> 50, atau 100.000 -> 100000).
- "odds": string desimal dengan titik, contoh "2.95", "2.00".
- "status": "Berjalan"/"Running" -> "running", "Menang"/"Won" -> "win", "Menang 1/2" -> "win_half", "Seri"/"Draw" -> "draw", "Kalah 1/2" -> "lose_half", "Kalah"/"Lost" -> "lose".
- Jika pasaran mengandung "Babak pertama" atau "HT-", set "period": "HT".
- Jika pasaran mengandung "Corner" / "No.of Corners", set "isCorners": true.
- Jawab HANYA JSON valid.`;

function extractBase64(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

function normalizeAiTicket(
  raw: Record<string, unknown>,
  engine: "gemini" | "openai"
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
      item.line !== null && item.line !== undefined && Number.isFinite(Number(item.line))
        ? Number(item.line)
        : null;

    return {
      name,
      homeTeam: homeTeam || undefined,
      awayTeam: awayTeam || undefined,
      league: item.league ? String(item.league) : undefined,
      kickoff: item.kickoff ? String(item.kickoff) : undefined,
      marketLabel: item.marketLabel ? String(item.marketLabel) : undefined,
      marketType,
      period: (item.period === "HT" ? "HT" : "FT") as "FT" | "HT",
      isCorners: Boolean(item.isCorners),
      pick: item.pick ? String(item.pick) : undefined,
      line: lineNum,
      odds: String(item.odds || "1.90").replace(",", "."),
      status,
    };
  });

  const stakeVal = Number(raw.stake);
  const statedOddsVal = Number(raw.statedOdds);

  return {
    ticketNo: raw.ticketNo ? String(raw.ticketNo) : undefined,
    stake: Number.isFinite(stakeVal) && stakeVal > 0 ? stakeVal : undefined,
    statedOdds:
      Number.isFinite(statedOddsVal) && statedOddsVal > 1
        ? statedOddsVal
        : undefined,
    legs,
    engine,
    warnings: [],
  };
}

export async function GET() {
  // Reading Math.random() or env keeps this dynamic; env check is lightweight
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY);
  return Response.json({
    aiAvailable: hasGemini || hasOpenAI,
    provider: hasGemini ? "gemini" : hasOpenAI ? "openai" : null,
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { imageDataUrl?: string };
    const imageDataUrl = body?.imageDataUrl;
    if (!imageDataUrl) {
      return Response.json(
        { error: "Gambar bill tidak ditemukan." },
        { status: 400 }
      );
    }

    const parsedImage = extractBase64(imageDataUrl);
    if (!parsedImage) {
      return Response.json(
        { error: "Format gambar harus berupa base64 data URL (JPG/PNG/WebP)." },
        { status: 400 }
      );
    }

    // 1. Gemini Vision (recommended, generous free tier)
    const geminiKey = process.env.GEMINI_API_KEY;
    if (geminiKey) {
      const geminiRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
          geminiKey
        )}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: SYSTEM_PROMPT },
                  {
                    inline_data: {
                      mime_type: parsedImage.mimeType,
                      data: parsedImage.base64,
                    },
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: "application/json",
            },
          }),
        }
      );

      if (geminiRes.ok) {
        const data = await geminiRes.json();
        const text =
          data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        const cleaned = text.replace(/^```json\s*|\s*```$/g, "").trim();
        const parsed = JSON.parse(cleaned);
        return Response.json({
          fallbackToClientOcr: false,
          ticket: normalizeAiTicket(parsed, "gemini"),
        });
      }
    }

    // 2. OpenAI Vision fallback if configured
    const openaiKey = process.env.OPENAI_API_KEY;
    if (openaiKey) {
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
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: SYSTEM_PROMPT },
                  { type: "image_url", image_url: { url: imageDataUrl } },
                ],
              },
            ],
          }),
        }
      );

      if (openaiRes.ok) {
        const data = await openaiRes.json();
        const text = data?.choices?.[0]?.message?.content || "{}";
        const parsed = JSON.parse(text);
        return Response.json({
          fallbackToClientOcr: false,
          ticket: normalizeAiTicket(parsed, "openai"),
        });
      }
    }

    // 3. No server AI key configured -> tell client to run free local Tesseract OCR
    return Response.json({
      fallbackToClientOcr: true,
      reason: "no_server_ai_key",
    });
  } catch (error) {
    return Response.json(
      {
        fallbackToClientOcr: true,
        error:
          error instanceof Error
            ? error.message
            : "Gagal memproses AI Vision, beralih ke OCR lokal.",
      },
      { status: 200 }
    );
  }
}
