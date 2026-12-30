import sharp from "sharp";

export async function classifyImage(url) {
  if (!url) return { color: "unknown", confidence: 0 };
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) return { color: "unknown", confidence: 0 };
    const buffer = Buffer.from(await response.arrayBuffer());
    const { data, info } = await sharp(buffer).resize(120, 120, { fit: "fill" })
      .removeAlpha().raw().toBuffer({ resolveWithObject: true });

    // Fragment collectible username cards place the username plate in the
    // lower-middle area. Inspect that plate, not the dark/colored outer artwork.
    let total = 0, neutralDark = 0, nearBlack = 0;
    for (let y = 73; y < 101; y++) {
      for (let x = 22; x < 98; x++) {
        const i = (y * info.width + x) * info.channels;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        total++;
        if (max <= 65 && max - min <= 22) neutralDark++;
        if (max <= 38 && max - min <= 15) nearBlack++;
      }
    }
    const ratio = neutralDark / total;
    const deepRatio = nearBlack / total;
    // Black username plate occupies a substantial part of this region.
    // Teal/blue plates (e.g. @androids) are deliberately rejected.
    const isBlack = ratio >= 0.34 && deepRatio >= 0.25;
    return {
      color: isBlack ? "black" : "other",
      confidence: Number(Math.min(1, ratio / 0.55).toFixed(2)),
      blackPlateRatio: Number(ratio.toFixed(3)),
      nearBlackRatio: Number(deepRatio.toFixed(3))
    };
  } catch (e) {
    return { color: "unknown", confidence: 0, error: e.message };
  }
}
