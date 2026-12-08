# 누구나 상세 페이지 — Railway 배포용 이미지
# - Next.js 15 (App Router) + better-sqlite3 + sharp
# - 출력물 렌더링용 Chromium(Playwright headless shell) 포함
FROM node:22-bookworm-slim

ENV NEXT_TELEMETRY_DISABLED=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    NDP_APP_NAME=nuguna-detail-page \
    NDP_SERVICE_NAME=nuguna-detail-page \
    NDP_DATA_DIR=/data \
    NDP_DB_PATH=/data/nuguna-detail-page.db \
    NDP_STORAGE_DIR=/data/nuguna-detail-page-storage \
    NDP_AI_MODE=disabled \
    NDP_AI_MONTHLY_BUDGET_KRW=0 \
    NDP_IMAGE_PROVIDER=local \
    NDP_TRANSLATE_PROVIDER=local \
    NDP_MAX_UPLOAD_MB=15

WORKDIR /app

# 의존성 설치 (빌드에 devDependencies 필요)
COPY package.json package-lock.json ./
RUN npm ci

# 소스 복사 후 프로덕션 빌드
COPY . .
RUN npm run build

# 렌더링용 Chromium + 실행에 필요한 시스템 라이브러리·한글 폰트 설치
# (한글 폰트가 없으면 출력 JPG 의 한글이 네모로 깨진다)
RUN npx playwright install --with-deps chromium \
    && apt-get update \
    && apt-get install -y --no-install-recommends fonts-noto-cjk fonts-noto-cjk-extra \
    && rm -rf /var/lib/apt/lists/*

# Railway 볼륨 마운트 지점 (없어도 기동 가능하도록 미리 생성)
RUN mkdir -p /data

ENV PORT=8080
EXPOSE 8080

# DB 스키마 준비 후 Next 서버 기동
CMD ["sh", "-c", "npm run db:init && npx next start -p ${PORT:-8080}"]
