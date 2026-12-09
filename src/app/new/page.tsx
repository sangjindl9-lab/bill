import UploadForm from "@/components/UploadForm";
import { getDb } from "@/lib/db";
import { createRepositories } from "@/lib/repositories";
import { cookies } from "next/headers";
import { parseCookies } from "@/lib/security/session";
import { readToken } from "@/lib/auth/tokens";

export const dynamic = "force-dynamic";

const USER_COOKIE = "ndp_user";

export default async function NewProjectPage() {
  const cookieStore = await cookies();
  const jar = parseCookies(cookieStore.toString());
  const store = createRepositories(getDb());

  const subject = readToken(jar[USER_COOKIE], Date.now(), "user");
  const user = subject ? store.users.get(subject) : null;

  // 비로그인 생성은 서버가 401 로 막는다. 화면에서도 업로드 폼 대신 로그인 안내를 먼저 보여 준다.
  if (!user || user.status === "suspended") {
    return (
      <div className="auth-shell" data-testid="new-login-required">
        <div className="auth-card stack">
          <div>
            <h1 style={{ marginBottom: 6 }}>로그인하고 무료 1건 체험</h1>
            <p className="muted" style={{ margin: 0 }}>
              이메일 인증 또는 Google 로그인 후 무료 1건 체험을 시작할 수 있습니다. 무료 체험은 미리보기·편집 전용이고,
              내보내기·다운로드는 유료 요금제에서 열립니다.
            </p>
          </div>
          <a className="btn btn-primary btn-lg" href="/login?next=/new" data-testid="new-login-link">
            이메일 인증 · Google 로그인
          </a>
          <a className="btn btn-lg" href="/plans">
            요금제 보기
          </a>
          <p className="small muted" style={{ margin: 0 }}>
            같은 기기·IP에서는 무료 체험 1건이 한 번만 제공됩니다.
          </p>
        </div>
      </div>
    );
  }

  const brandKits = store.brandKits
    .listByOwner(user.ownerKey)
    .map((kit) => ({ id: kit.id, name: kit.name }));

  return <UploadForm brandKits={brandKits} />;
}
