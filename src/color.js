import sharp from "sharp";

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s, l, spread: d };
}

export async function classifyImage(url, lightnessMax = 0.14, saturationMax = 0.12) {
  if (!url) return { color: "unknown", confidence: 0 };
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) return { color: "unknown", confidence: 0 };
    const buffer = Buffer.from(await response.arrayBuffer());
    const { data, info } = await sharp(buffer).resize(96, 96).removeAlpha()
      .raw().toBuffer({ resolveWithObject: true });

    const samples = [];
    for (let y = 5; y < info.height - 5; y++) {
      for (let x = 5; x < info.width - 5; x++) {
        if (x < 15 || x >= info.width - 15 || y < 15 || y >= info.height - 15) {
          const i = (y * info.width + x) * info.channels;
          samples.push(rgbToHsl(data[i], data[i + 1], data[i + 2]));
        }
      }
    }
    const median = a => {
      a.sort((x, y) => x - y);
      return a[Math.floor(a.length / 2)];
    };
    const l = median(samples.map(x => x.l));
    const s = median(samples.map(x => x.s));
    const h = median(samples.map(x => x.h));
    const spread = median(samples.map(x => x.spread));

    // "Black" must be very dark AND nearly neutral. Dark navy/teal is not black.
    let color = "other";
    if (l <= lightnessMax && s <= saturationMax && spread <= 0.055) color = "black";
    else if (h >= 165 && h <= 205 && s > 0.25) color = "tiffany";
    else if (h >= 85 && h <= 160 && s > 0.20) color = "green";

    const confidence = color === "black"
      ? Math.min(1, Math.max(0, (lightnessMax - l + 0.04) / lightnessMax))
      : 0;
    return { color, confidence: Number(confidence.toFixed(2)), h: Math.round(h), s, l, spread };
  } catch (e) {
    return { color: "unknown", confidence: 0, error: e.message };
  }
}
