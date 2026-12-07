import { describe, expect, it } from "vitest";
import { getProjectOrThrow } from "@/lib/services/projectService";
import { containsSecret, redactSecrets, redactObject } from "@/lib/security/redact";
import { HttpError } from "@/lib/security/errors";
import { makeProject } from "./helpers";

describe("프로젝트 접근 권한", () => {
  it("소유자가 다르면 403 으로 막는다", async () => {
    const { project, repos } = await makeProject({ photos: 1 });
    expect(() => getProjectOrThrow(repos, project.id, "other-owner-key")).toThrowError(HttpError);

    try {
      getProjectOrThrow(repos, project.id, "other-owner-key");
    } catch (error) {
      expect((error as HttpError).status).toBe(403);
    }
  });

  it("쿠키가 없으면 401 로 막는다", async () => {
    const { project, repos } = await makeProject({ photos: 1 });
    try {
      getProjectOrThrow(repos, project.id, null);
    } catch (error) {
      expect((error as HttpError).status).toBe(401);
    }
  });
});

describe("키 노출 방지", () => {
  const key = process.env.ANTHROPIC_API_KEY as string;

  it("문자열에서 API 키를 지운다", () => {
    const redacted = redactSecrets(`key=${key} 그리고 sk-ant-abcdefghijklmnop`);
    expect(redacted).not.toContain(key);
    expect(redacted).not.toContain("sk-ant-abcdefghijklmnop");
    expect(redacted).toContain("[REDACTED]");
  });

  it("객체의 민감 필드를 가린다", () => {
    const result = redactObject({ apiKey: key, nested: { authorization: "Bearer abc" }, ok: "값" });
    expect(result.apiKey).toBe("[REDACTED]");
    expect(result.nested.authorization).toBe("[REDACTED]");
    expect(result.ok).toBe("값");
  });

  it("실제 키가 문자열에 들어 있는지 검사한다", () => {
    expect(containsSecret(`앞 ${key} 뒤`)).toBe(true);
    expect(containsSecret("일반 텍스트")).toBe(false);
  });
});
