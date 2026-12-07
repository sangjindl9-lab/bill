import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

/**
 * 권리 문제가 없는 샘플 상품 이미지를 만든다.
 * 실제 촬영 사진 대신 도형으로 그린 텀블러 일러스트를 쓴다.
 */
const OUT_DIR = path.join(process.cwd(), "samples");

const frontSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#f4f1ea"/>
      <stop offset="100%" stop-color="#e7e2d6"/>
    </linearGradient>
    <linearGradient id="body" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#b9bcc0"/>
      <stop offset="28%" stop-color="#eceef0"/>
      <stop offset="55%" stop-color="#c7cace"/>
      <stop offset="100%" stop-color="#8f9398"/>
    </linearGradient>
    <linearGradient id="lid" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#3d4348"/>
      <stop offset="100%" stop-color="#1e2226"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="1200" fill="url(#bg)"/>
  <ellipse cx="600" cy="1030" rx="230" ry="34" fill="#000" opacity="0.10"/>
  <rect x="410" y="300" width="380" height="710" rx="46" fill="url(#body)"/>
  <rect x="430" y="232" width="340" height="96" rx="26" fill="url(#lid)"/>
  <rect x="455" y="214" width="290" height="26" rx="13" fill="#4a5157"/>
  <rect x="452" y="360" width="26" height="580" rx="13" fill="#ffffff" opacity="0.55"/>
  <rect x="470" y="560" width="260" height="240" rx="14" fill="#f7f4ec" opacity="0.92"/>
  <rect x="500" y="600" width="200" height="14" rx="7" fill="#c9c2b4"/>
  <rect x="500" y="636" width="160" height="14" rx="7" fill="#c9c2b4"/>
  <rect x="500" y="672" width="190" height="14" rx="7" fill="#c9c2b4"/>
  <rect x="500" y="716" width="120" height="10" rx="5" fill="#d8d2c6"/>
  <rect x="500" y="740" width="150" height="10" rx="5" fill="#d8d2c6"/>
</svg>`;

const detailSvg = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200">
  <defs>
    <linearGradient id="bg2" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#efece4"/>
      <stop offset="100%" stop-color="#ded9cd"/>
    </linearGradient>
    <linearGradient id="metal" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#9ea3a8"/>
      <stop offset="40%" stop-color="#eef0f2"/>
      <stop offset="100%" stop-color="#9ea3a8"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="1200" fill="url(#bg2)"/>
  <rect x="120" y="120" width="960" height="960" rx="40" fill="url(#metal)"/>
  <rect x="120" y="120" width="960" height="140" rx="40" fill="#23282c"/>
  <rect x="150" y="150" width="900" height="20" rx="10" fill="#4c535a"/>
  <rect x="220" y="380" width="760" height="520" rx="24" fill="#f8f5ee"/>
  <rect x="270" y="440" width="480" height="22" rx="11" fill="#b8b0a1"/>
  <rect x="270" y="492" width="620" height="18" rx="9" fill="#c9c2b4"/>
  <rect x="270" y="534" width="560" height="18" rx="9" fill="#c9c2b4"/>
  <rect x="270" y="606" width="300" height="18" rx="9" fill="#c9c2b4"/>
  <rect x="270" y="648" width="360" height="18" rx="9" fill="#c9c2b4"/>
  <rect x="270" y="720" width="420" height="14" rx="7" fill="#d8d2c6"/>
  <rect x="270" y="754" width="380" height="14" rx="7" fill="#d8d2c6"/>
  <rect x="700" y="700" width="220" height="220" rx="12" fill="#efeadf" opacity="0.7"/>
</svg>`;

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const front = path.join(OUT_DIR, "tumbler-front.png");
  const detail = path.join(OUT_DIR, "tumbler-detail.png");
  await sharp(Buffer.from(frontSvg)).png().toFile(front);
  await sharp(Buffer.from(detailSvg)).png().toFile(detail);
  console.log(`샘플 이미지 생성: ${path.relative(process.cwd(), front)}, ${path.relative(process.cwd(), detail)}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
