/**
 * Cheap visual change detection on a downscaled greyscale copy of the screen.
 *
 * The screen is sampled at 960×540 with high-quality (averaging) downscaling so
 * small interface text survives, and changes are measured as an absolute count
 * of changed pixels. Measured on a 1080p screen with 14px interface text:
 *   blinking text caret ≈ 9 px · hover row tint ≈ 0 px · checkbox toggle ≈ 80 px ·
 *   editing a budget value ≈ 30–120 px · moving the mouse cursor ≈ 60 px
 *   (the cursor is excluded from capture where the browser supports it; tab
 *   sharing never includes it).
 */
export const SAMPLE_W = 960;
export const SAMPLE_H = 540;
const PIXEL_DELTA = 20; // luma difference (0-255) that counts as a changed pixel
const STABLE_MAX_PIXELS = 12; // below this, consecutive samples count as "unchanged"

export type Signature = Uint8Array;

export function lumaSignature(rgba: Uint8ClampedArray): Signature {
  const out = new Uint8Array(SAMPLE_W * SAMPLE_H);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    out[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  }
  return out;
}

export interface FrameChange {
  /** Number of changed pixels in the 960×540 sample. */
  pixels: number;
}

export function compareFrames(a: Signature, b: Signature): FrameChange {
  let pixels = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    if (d > PIXEL_DELTA || d < -PIXEL_DELTA) pixels++;
  }
  return { pixels };
}

export type Sensitivity = "focused" | "balanced" | "responsive";

export interface SensitivityConfig {
  label: string;
  description: string;
  /** Changed pixels (vs. the last analysed frame) that count as a meaningful change. */
  minPixels: number;
  /** Consecutive stable samples (1/s) required before analysing. */
  settle: number;
  /** Minimum ms between the end of one analysis and the start of the next. */
  cooldownMs: number;
}

export const SENSITIVITY: Record<Sensitivity, SensitivityConfig> = {
  focused: {
    label: "Focused",
    description: "Only larger changes such as a new page or panel; fewest interruptions",
    minPixels: 1500,
    settle: 2,
    cooldownMs: 20_000,
  },
  balanced: {
    label: "Balanced",
    description: "Catches edits to fields and settings; recommended",
    minPixels: 24,
    settle: 2,
    cooldownMs: 8_000,
  },
  responsive: {
    label: "Responsive",
    description: "Reacts to the smallest edits quickly",
    minPixels: 16,
    settle: 1,
    cooldownMs: 4_000,
  },
};

/** A frame is "stable" when almost nothing changed since the previous sample. */
export function isStable(change: FrameChange): boolean {
  return change.pixels < STABLE_MAX_PIXELS;
}

export function isMeaningful(change: FrameChange, cfg: SensitivityConfig): boolean {
  return change.pixels >= cfg.minPixels;
}
