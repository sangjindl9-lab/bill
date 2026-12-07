import { config } from "@/lib/config";

const PATTERNS: RegExp[] = [
  /sk-ant-[A-Za-z0-9\-_]{8,}/g,
  /sk-[A-Za-z0-9]{20,}/g,
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/g,
];

/** 응답·로그·ZIP 에 키가 남지 않도록 문자열을 정리한다. */
export function redactSecrets(input: string): string {
  let output = input;
  for (const pattern of PATTERNS) output = output.replace(pattern, "[REDACTED]");
  const key = config.anthropicKey.trim();
  if (key.length >= 8) output = output.split(key).join("[REDACTED]");
  return output;
}

export function redactObject<T>(value: T): T {
  if (typeof value === "string") return redactSecrets(value) as T;
  if (Array.isArray(value)) return value.map((item) => redactObject(item)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (/api[_-]?key|secret|token|authorization/i.test(key)) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = redactObject(item);
      }
    }
    return out as T;
  }
  return value;
}

/** 서버 로그. 키가 섞여 들어와도 지우고 남긴다. */
export function logInfo(event: string, detail: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ event, ...redactObject(detail) });
  console.log(redactSecrets(line));
}

export function logError(event: string, error: unknown, detail: Record<string, unknown> = {}): void {
  const message = error instanceof Error ? error.message : String(error);
  const line = JSON.stringify({ event, message, ...redactObject(detail) });
  console.error(redactSecrets(line));
}

/** 테스트·검증용: 문자열 안에 실제 키가 있는지 확인 */
export function containsSecret(value: string): boolean {
  const key = config.anthropicKey.trim();
  if (key.length >= 8 && value.includes(key)) return true;
  return PATTERNS.some((pattern) => {
    pattern.lastIndex = 0;
    return pattern.test(value);
  });
}
