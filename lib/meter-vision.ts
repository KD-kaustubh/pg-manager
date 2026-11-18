import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

// Reads the kWh figure from a meter photo. Several AI services can do this; each one that has a
// key is tried in order, and if one fails (bad key, out of credit, down, slow) the next is tried.
// If every service fails, the caller gets an unreadable result and the manager types the number.

const Reading = z.object({
  readable: z.boolean().describe("true only if this is an electricity meter and the kWh reading can be read"),
  reading: z.number().nullable().describe("the cumulative kWh reading shown, or null if it cannot be read"),
  confidence: z.enum(["high", "medium", "low"]),
  note: z.string().describe("one short sentence for the manager, e.g. what made it hard to read"),
});
export type MeterReadingResult = z.infer<typeof Reading> & { readBy?: string };
type ImageType = "image/jpeg" | "image/png" | "image/webp";

const PROMPT = `This is a photo of an electricity meter in a paying-guest hostel in India. A manager will bill tenants from the number you return, so a wrong number costs someone money.

Read the cumulative energy reading in kWh (the main register).
- Digital meters cycle through several values. Use the kWh one, not kVAh, kW (demand), voltage, current, date or time. If the display is clearly showing something other than kWh, set readable to false and say so.
- On mechanical dial or drum meters, the red digit or the digit after the decimal mark is the decimal place. Include it as a decimal.
- Ignore the meter's serial number, the sanctioned load and anything printed on the casing.
- Leading zeros are not significant: 004512.6 is 4512.6.
- If any digit is blurred, hidden by glare or cut off, do not guess it. Set confidence to low and name the digit you were unsure about. If you cannot read the number at all, or this is not an electricity meter, set readable to false and reading to null.

Reply with JSON only: {"readable": boolean, "reading": number or null, "confidence": "high" | "medium" | "low", "note": string}.`;

/** How long to wait for one service before moving on to the next. */
const TIMEOUT_MS = 30_000;

type Provider = {
  name: string;
  available: () => boolean;
  read: (image: Buffer, type: ImageType) => Promise<MeterReadingResult>;
};

const aiPipeToken = () => (process.env.AI_PIPE || process.env.AIPIPE_TOKEN || "").trim();

/** Accept a reply only if it has the exact shape we asked for. */
function parseReply(text: string): MeterReadingResult {
  const json = text.match(/\{[\s\S]*\}/)?.[0];
  if (!json) throw new Error("no JSON in the reply");
  return Reading.parse(JSON.parse(json));
}

// ---------------------------------------------------------------- Claude (Anthropic API)
let anthropic: Anthropic | null = null;
const claude: Provider = {
  name: "Claude",
  available: () => Boolean((process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || "").trim()),
  async read(image, type) {
    // no SDK retries: on failure we move to the next service instead
    anthropic ??= new Anthropic({ maxRetries: 0, timeout: TIMEOUT_MS });
    const response = await anthropic.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 2000,
      // a short, single-image extraction: low effort keeps it quick
      output_config: { effort: "low", format: betaZodOutputFormat(Reading) },
      // if the request is declined, let the API retry it on its recommended fallback model
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: type, data: image.toString("base64") } },
            { type: "text", text: PROMPT },
          ],
        },
      ],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) throw new Error(`no reading (${response.stop_reason})`);
    return response.parsed_output;
  },
};

// ---------------------------------------------------------------- Gemini through AI Pipe
const geminiViaAiPipe: Provider = {
  name: "Gemini (AI Pipe)",
  available: () => Boolean(aiPipeToken()),
  async read(image, type) {
    const res = await fetch("https://aipipe.org/geminiv1beta/models/gemini-2.5-flash:generateContent", {
      method: "POST",
      headers: { Authorization: `Bearer ${aiPipeToken()}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({
        contents: [{ parts: [{ inline_data: { mime_type: type, data: image.toString("base64") } }, { text: PROMPT }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              readable: { type: "BOOLEAN" },
              reading: { type: "NUMBER", nullable: true },
              confidence: { type: "STRING", enum: ["high", "medium", "low"] },
              note: { type: "STRING" },
            },
            required: ["readable", "reading", "confidence", "note"],
          },
          temperature: 0,
        },
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    const text = body?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
    return parseReply(text);
  },
};

// ---------------------------------------------------------------- OpenAI through AI Pipe
const openaiViaAiPipe: Provider = {
  name: "OpenAI (AI Pipe)",
  available: () => Boolean(aiPipeToken()),
  async read(image, type) {
    const res = await fetch("https://aipipe.org/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${aiPipeToken()}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({
        model: "gpt-5-mini",
        response_format: { type: "json_object" },
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: PROMPT },
              { type: "image_url", image_url: { url: `data:${type};base64,${image.toString("base64")}` } },
            ],
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    return parseReply(body?.choices?.[0]?.message?.content ?? "");
  },
};

/** Tried in this order; services without a key are skipped. */
const PROVIDERS: Provider[] = [claude, geminiViaAiPipe, openaiViaAiPipe];

export function meterVisionConfigured() {
  return PROVIDERS.some((p) => p.available());
}

/**
 * Read the kWh figure from a meter photo. Never throws: if every service fails,
 * it returns an unreadable result so the manager simply types the number.
 */
export async function readMeterPhoto(image: Buffer, type: ImageType): Promise<MeterReadingResult> {
  const failures: string[] = [];
  for (const provider of PROVIDERS.filter((p) => p.available())) {
    try {
      const result = await provider.read(image, type);
      if (failures.length) console.warn(`meter photo: read by ${provider.name} after: ${failures.join("; ")}`);
      return { ...result, readBy: provider.name };
    } catch (e) {
      // keys never appear in these messages; only the service name and the reason
      const reason =
        e instanceof Anthropic.APIError ? `HTTP ${e.status ?? "?"}` : e instanceof Error ? e.message.slice(0, 120) : "unknown error";
      failures.push(`${provider.name}: ${reason}`);
    }
  }
  if (failures.length) console.warn(`meter photo: no service could read it: ${failures.join("; ")}`);
  return { readable: false, reading: null, confidence: "low", note: "Couldn't read the photo automatically. Please type the reading." };
}
