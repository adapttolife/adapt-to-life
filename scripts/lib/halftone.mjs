// scripts/lib/halftone.mjs: a photo printed on newsprint, for the blog.
//
// The blog is a newspaper (Alec, Dec 18 2026: "push the blog into a full
// newspaper look"), so its photos are printed the way a paper prints them: a
// single ink, a 45 degree dot screen, light dot gain, and the paper showing
// through. A CSS filter cannot draw a dot screen, so it is made here, once,
// at build time. Night ink (#171513) on white: the page sets the image to
// multiply, so the white takes on the newsprint fiber under it.
//
// The screen is given in lines across the image, not pixels, so every width
// in a srcset prints the same dot at the same displayed size.
import sharp from "sharp";

export const PRINT_V = 1; // bump to reprint every photo

export async function halftone(input, width, lines) {
  const height = Math.round((width * 2) / 3);
  const { data } = await sharp(input)
    .resize(width, height)
    .grayscale()
    .clahe({ width: Math.round(width / 8), height: Math.round(height / 8), maxSlope: 3 })
    .normalise({ lower: 1, upper: 99 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const P = width / lines;
  const ca = Math.SQRT1_2;
  const sa = Math.SQRT1_2;
  const aa = (0.9 * Math.PI) / P; // about one pixel of antialiasing on the dot edge
  const ink = [23, 21, 19];
  const out = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let g = data[y * width + x] / 255;
      g = Math.min(1, Math.max(0, (g - 0.04) / 0.9)); // highlights go to paper
      const d = Math.pow(1 - g, 1.5); // ink cover, with the shadows held open
      const u = (x * ca + y * sa) / P;
      const v = (-x * sa + y * ca) / P;
      const s = 0.5 * (Math.cos(2 * Math.PI * u) + Math.cos(2 * Math.PI * v));
      let k = (s - (1 - 2 * d) + aa) / (2 * aa);
      k = k < 0 ? 0 : k > 1 ? 1 : k;
      k = k * k * (3 - 2 * k);
      // A little continuous tone under the dots keeps a face readable small.
      const c = 0.74 * k + 0.26 * d;
      const o = (y * width + x) * 3;
      for (let ch = 0; ch < 3; ch++) out[o + ch] = Math.round(255 * (1 - c) + ink[ch] * c);
    }
  return sharp(out, { raw: { width, height, channels: 3 } });
}
