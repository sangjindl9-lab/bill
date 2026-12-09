import fs from "node:fs";
import sharp from "sharp";

(async () => {
  const src = "/workspace/downloads/bill-v9-verify/tire-1.jpg";
  const meta = await sharp(src).metadata();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  await sharp(src)
    .extract({ left: Math.round(w * 0.15), top: Math.round(h * 0.2), width: Math.round(w * 0.55), height: Math.round(h * 0.55) })
    .resize({ width: 1400 })
    .jpeg({ quality: 92 })
    .toFile("/workspace/downloads/bill-v9-verify/tire-1-crop.jpg");
  await sharp("/workspace/downloads/bill-v9-verify/tire-2.jpg")
    .resize({ width: 1400, withoutEnlargement: true })
    .jpeg({ quality: 92 })
    .toFile("/workspace/downloads/bill-v9-verify/tire-2-small.jpg");
  console.log(
    fs.statSync("/workspace/downloads/bill-v9-verify/tire-1-crop.jpg").size,
    fs.statSync("/workspace/downloads/bill-v9-verify/tire-2-small.jpg").size,
  );
})();
