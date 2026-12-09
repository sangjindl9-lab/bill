import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { config } from "@/lib/config";
import { ADMIN_COOKIE, USER_COOKIE, adminLoginOk, currentUser, isAdmin } from "@/lib/auth/cookies";
import { createToken, readToken } from "@/lib/auth/tokens";
import { adminSubject } from "@/lib/services/authService";
import { testContext } from "./helpers";

function requestWithCookies(cookies: Record<string, string>): NextRequest {
  const header = Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
  return new NextRequest(new URL("http://127.0.0.1:3100/admin"), { headers: { cookie: header } });
}

describe("관리자 인증 분리", () => {
  it("관리자 쿠키가 없으면 관리자가 아니다", () => {
    expect(isAdmin(requestWithCookies({}))).toBe(false);
  });

  it("회원 쿠키는 관리자로 통과하지 못한다", () => {
    const { repos } = testContext();
    const subject = adminSubject();
    // 회원 토큰의 대상이 우연히 관리자 subject 와 같아도 user 용도 토큰은 관리자로 인정되지 않는다.
    const userToken = createToken(subject, 600, Date.now(), "user");
    expect(isAdmin(requestWithCookies({ [USER_COOKIE]: userToken }))).toBe(false);
    // 진짜 관리자 용도 토큰이어도 회원 쿠키 자리에서는 회원으로 읽히지 않는다.
    const adminToken = createToken(subject, 600, Date.now(), "admin");
    expect(currentUser(repos, requestWithCookies({ [USER_COOKIE]: adminToken }))).toBeNull();
  });

  it("관리자 전용 쿠키의 관리자 토큰만 통과한다", () => {
    const adminToken = createToken(adminSubject(), 600, Date.now(), "admin");
    expect(isAdmin(requestWithCookies({ [ADMIN_COOKIE]: adminToken }))).toBe(true);

    const userToken = createToken(adminSubject(), 600, Date.now(), "user");
    expect(isAdmin(requestWithCookies({ [ADMIN_COOKIE]: userToken }))).toBe(false);

    const otherSubject = createToken("admin:someone-else", 600, Date.now(), "admin");
    expect(isAdmin(requestWithCookies({ [ADMIN_COOKIE]: otherSubject }))).toBe(false);
  });

  it("만료·위조·용도 없는 토큰은 거부한다", () => {
    const expired = createToken(adminSubject(), -10, Date.now(), "admin");
    expect(isAdmin(requestWithCookies({ [ADMIN_COOKIE]: expired }))).toBe(false);
    expect(isAdmin(requestWithCookies({ [ADMIN_COOKIE]: "admin:admin.9999999999.forged" }))).toBe(false);

    // 기존 형식(용도 없음)은 회원 토큰으로만 읽고 관리자 세션으로는 받지 않는다.
    const legacyToken = createToken(adminSubject(), 600);
    expect(readToken(legacyToken, Date.now(), "user")).toBe(adminSubject());
    expect(isAdmin(requestWithCookies({ [ADMIN_COOKIE]: legacyToken }))).toBe(false);
  });

  it("관리자 아이디·비밀번호가 정확히 맞을 때만 로그인된다", () => {
    const { repos } = testContext();
    expect(adminLoginOk(config.adminId, config.adminPw, repos)).toBe(true);
    expect(adminLoginOk(config.adminId, "wrong-password", repos)).toBe(false);
    expect(adminLoginOk("someone", config.adminPw, repos)).toBe(false);
    expect(adminLoginOk(config.adminId, "", repos)).toBe(false);
  });
});
