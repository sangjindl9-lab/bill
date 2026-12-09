import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { createRepositories } from "@/lib/repositories";
import { getDb } from "@/lib/db";
import { signup } from "@/lib/services/authService";
import {
  DISPOSABLE_EMAIL_MESSAGE,
  canonicalEmail,
  isDisposableEmail,
} from "@/lib/security/emailGuard";
import { verifyCode } from "@/lib/mail/service";
import { emailVerificationTestKeys } from "./mail-verify-helpers";
import * as signupRoute from "@/app/api/auth/signup/route";
import { config } from "@/lib/config";

function uniqueEmail(domain = "example.com"): string {
  return `guard-${randomUUID().slice(0, 8)}@${domain}`;
}

async function postSignup(body: Record<string, unknown>) {
  const request = new NextRequest("http://localhost/api/auth/signup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const response = await signupRoute.POST(request);
  return { response, payload: (await response.json()) as { code?: string; error?: string; user?: { email: string } } };
}

describe("일회용 메일·변형 주소 차단", () => {
  it("대표 일회용 도메인을 알아본다", () => {
    for (const email of [
      "a@mailinator.com",
      "a@10minutemail.com",
      "a@guerrillamail.com",
      "a@sharklasers.com",
      "a@tempmail.com",
      "a@temp-mail.org",
      "a@yopmail.com",
      "a@dispostable.com",
      "a@trashmail.com",
      "a@getnada.com",
      "a@mohmal.com",
      "a@maildrop.cc",
      "a@inbox.mailinator.com",
    ]) {
      expect(isDisposableEmail(email), email).toBe(true);
    }
    expect(isDisposableEmail("seller@gmail.com")).toBe(false);
    expect(isDisposableEmail("seller@naver.com")).toBe(false);
  });

  it("점·플러스 별칭을 같은 메일함으로 본다", () => {
    expect(canonicalEmail("Seller.Name+promo@gmail.com")).toBe("sellername@gmail.com");
    expect(canonicalEmail("seller+1@naver.com")).toBe("seller@naver.com");
    expect(canonicalEmail("seller.name@googlemail.com")).toBe("sellername@gmail.com");
  });

  it("가입 단계에서 일회용 도메인을 정해진 안내 문구로 거부한다", async () => {
    const repos = createRepositories(getDb());
    try {
      signup(repos, { email: uniqueEmail("mailinator.com"), name: "임시", password: "password123" });
      throw new Error("통과되었습니다");
    } catch (error) {
      expect((error as Error).message).toBe(DISPOSABLE_EMAIL_MESSAGE);
    }
  });

  it("같은 메일함의 점·플러스 변형으로 두 번 가입할 수 없다", async () => {
    const repos = createRepositories(getDb());
    const base = `dup-${randomUUID().slice(0, 8)}`;
    signup(repos, { email: `${base}@gmail.com`, name: "원본", password: "password123" });
    expect(() =>
      signup(repos, { email: `${base}+1@gmail.com`, name: "변형", password: "password123" }),
    ).toThrow(DISPOSABLE_EMAIL_MESSAGE);
    // 점(.) 변형도 같은 메일함이다.
    expect(() =>
      signup(repos, {
        email: `${base.slice(0, 2)}.${base.slice(2)}@gmail.com`,
        name: "점변형",
        password: "password123",
      }),
    ).toThrow(DISPOSABLE_EMAIL_MESSAGE);
  });
});

describe("가입 이메일 인증", () => {
  it("메일 발송이 설정되면 인증번호 없이 가입할 수 없고, 맞는 번호로만 통과한다", async () => {
    const previous = config.resendApiKey;
    config.resendApiKey = "re_test_dummy_key";
    try {
      const email = uniqueEmail();
      const missing = await postSignup({ email, name: "인증", password: "password123" });
      expect(missing.response.status).toBe(400);
      expect(missing.payload.code).toBe("email_code_required");

      const { code } = emailVerificationTestKeys(getDb(), email);
      const wrongCode = code === "000000" ? "111111" : "000000";
      const wrong = await postSignup({ email, name: "인증", password: "password123", code: wrongCode });
      expect(wrong.response.status).toBe(400);
      expect(wrong.payload.code).toBe("email_code_invalid");

      const good = await postSignup({ email, name: "인증", password: "password123", code });
      expect(good.response.status).toBe(201);
      expect(good.payload.user?.email).toBe(email);

      // 같은 번호를 다시 쓸 수 없다(가입 즉시 폐기).
      const repos = createRepositories(getDb());
      expect(verifyCode(repos, email, code)).toBe(false);
    } finally {
      config.resendApiKey = previous;
    }
  });

  it("메일 설정이 없으면(로컬·검증) 기존처럼 인증번호 없이 가입한다", async () => {
    const email = uniqueEmail();
    const result = await postSignup({ email, name: "무설정", password: "password123" });
    expect(result.response.status).toBe(201);
  });
});
