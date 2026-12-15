import { ruleParse } from "@/bot/ruleParser";
import { AiUnavailableError, type AiProvider, type Intent, type InterpretInput, type VisionInput, type VisionResult } from "./ai";

export const PASS: VisionResult = { area: "match", quality: "usable", cleanliness: "clear", observations: [], suggested_action: "" };

/** Deterministic AI double for tests and offline development. */
export class MockAi implements AiProvider {
  /** Marks the offline stand-in (no language understanding beyond the keyword parser). */
  readonly offline = true;
  /** Exact-text overrides for interpretation (e.g. Marathi voice samples). */
  intents = new Map<string, Intent>();
  /** Queue of vision outcomes consumed per call; "outage" throws. Empty queue = pass. */
  vision: (VisionResult | "outage" | "invalid")[] = [];
  visionCalls = 0;
  interpretFails = false;
  narrative: string | null = null;

  async interpret(input: InterpretInput): Promise<Intent> {
    if (this.interpretFails) throw new AiUnavailableError("mock interpret outage");
    return this.intents.get(input.text.trim()) ?? ruleParse(input);
  }

  async reviewImage(_input: VisionInput) {
    this.visionCalls++;
    const next = this.vision.shift() ?? PASS;
    if (next === "outage") throw new AiUnavailableError("mock vision outage");
    if (next === "invalid") throw new AiUnavailableError("vision output failed schema validation");
    return { ...next, model: "mock-vision" };
  }

  async narrate(): Promise<string | null> {
    return this.narrative;
  }
}
