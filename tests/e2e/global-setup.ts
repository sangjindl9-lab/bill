import fs from "node:fs";
import path from "node:path";
import { request } from "@playwright/test";

/**
 * E2E 공통 준비.
 *
 * 2026-12-10 정책부터 프로젝트 생성은 로그인한 회원만 할 수 있고,
 * 무료 플랜은 1건만 만들 수 있다. 그래서 모든 스펙이 쓰는 회원 세션을 한 번 만들고
 * 관리자 API 로 요금제(팀·대행)·크레딧을 올려 여러 번의 생성·내보내기를 검증한다.
 */
const PORT = Number(process.env.NDP_E2E_PORT || 3100);
const BASE = `http://127.0.0.1:${PORT}`;
const STATE_PATH = path.join(process.cwd(), "test-results", "e2e-auth.json");

export default async function globalSetup(): Promise<void> {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });

  const member = await request.newContext({ baseURL: BASE });
  const signup = await member.post("/api/auth/signup", {
    data: {
      email: `e2e-${Date.now()}@example.com`,
      name: "E2E 회원",
      password: "e2e-password-1234",
    },
  });
  if (!signup.ok()) {
    throw new Error(`E2E 회원가입 실패: ${signup.status()} ${await signup.text()}`);
  }
  const created = (await signup.json()) as { user: { id: string } };

  const admin = await request.newContext({ baseURL: BASE });
  const adminLogin = await admin.post("/api/admin/login", {
    data: { id: process.env.ADMIN_ID || "admin", password: process.env.ADMIN_PW || "ndp-e2e-admin-pw" },
  });
  if (!adminLogin.ok()) {
    throw new Error(`E2E 관리자 로그인 실패: ${adminLogin.status()} ${await adminLogin.text()}`);
  }
  const patch = await admin.patch(`/api/admin/users/${created.user.id}`, {
    data: { planId: "agency", creditDelta: 1000 },
  });
  if (!patch.ok()) {
    throw new Error(`E2E 요금제 설정 실패: ${patch.status()} ${await patch.text()}`);
  }

  // 기기 토큰(ndp_device)은 저장하지 않는다. 이 회원은 유료 요금제라 영향이 없고,
  // 스펙 안에서 새로 가입하는 회원이 "이미 무료 체험을 쓴 기기"로 판정되지 않게 한다.
  const state = await member.storageState();
  const filtered = { ...state, cookies: state.cookies.filter((cookie) => cookie.name !== "ndp_device") };
  fs.writeFileSync(STATE_PATH, JSON.stringify(filtered, null, 2));

  await member.dispose();
  await admin.dispose();
}
