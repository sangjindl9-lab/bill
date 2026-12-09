import type { Db } from "@/lib/db";
import { createRepositories } from "@/lib/repositories";
import { issueCode } from "@/lib/mail/service";

/**
 * 테스트 전용: 실제 메일을 보내지 않고 인증번호만 발급한다.
 * (운영 코드는 issueCode → sendVerificationEmail 순서로 쓰지만, 테스트에서는 발송을 건너뛴다.)
 */
export function emailVerificationTestKeys(db: Db, email: string): { code: string; expiresAt: number } {
  return issueCode(createRepositories(db), email);
}
