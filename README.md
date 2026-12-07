# 누구나 상세 페이지

상품 사진 1~2장으로 상세페이지 초안을 만들고, 사실을 검수·편집한 뒤 쇼핑몰 등록용 파일로 내려받는 한국어 웹앱입니다.

- 1차(Phase 1) 구현 진행 브랜치: `feat/pickle-nuguna-detail-v1`
- 전체 안내는 1차 구현이 끝난 뒤 이 문서에 정리됩니다.

## Railway 배포 시 이름 분리 안내

이 프로젝트는 다른 유사 프로젝트(예: Claude 세션이 만드는 상세페이지 생성기)와 **서비스명·도메인·DB·저장소를 분리**해서 배포합니다.

- Railway 서비스명: `nuguna-detail-page`
- 환경변수 접두사: `NDP_` (예: `NDP_DATA_DIR`, `NDP_DB_PATH`, `NDP_STORAGE_DIR`)
- 로컬 DB: `./data/nuguna-detail-page.db`
- Railway 볼륨: `/data` 마운트 후 `NDP_DATA_DIR=/data`
