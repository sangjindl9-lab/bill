"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, apiFetch } from "@/lib/client/api";
import type { PublicUser } from "@/lib/domain/users";
import BrandMark from "@/components/BrandMark";

type Mode = "login" | "signup";

const OAUTH_ERROR: Record<string, string> = {
  google_not_configured: "Google 로그인이 아직 설정되지 않았습니다. 이메일로 로그인해 주세요.",
  google_cancelled: "Google 로그인을 취소했습니다.",
  google_state_mismatch: "로그인 요청이 만료되었습니다. 다시 시도해 주세요.",
  google_token_failed: "Google 인증을 확인하지 못했습니다. 다시 시도해 주세요.",
  google_token_invalid: "Google 인증 정보가 올바르지 않습니다. 다시 시도해 주세요.",
  google_email_unverified: "인증되지 않은 Google 이메일입니다. 다른 계정으로 시도해 주세요.",
  google_email_variant:
    "이미 같은 메일함으로 가입한 계정이 있습니다. 점·플러스로 변형한 주소는 새 계정을 만들 수 없습니다. 원래 주소로 로그인해 주세요.",
  google_login_failed: "Google 계정으로 로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.",
};

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [next, setNext] = useState("/workspace");
  // 이메일 인증(Resend) — 발송 설정이 있으면 가입 시 6자리 코드를 확인한다.
  const [mail, setMail] = useState<{ required: boolean; from: string | null } | null>(null);
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const target = params.get("next");
    if (target && target.startsWith("/")) setNext(target);
    // 모바일 메뉴의 "회원가입"은 /login?mode=signup 으로 들어온다.
    if (params.get("mode") === "signup") setMode("signup");
    const code = params.get("error");
    if (code) setError(OAUTH_ERROR[code] ?? "Google 로그인을 끝내지 못했습니다. 다시 시도해 주세요.");
    apiFetch<{ required: boolean; from: string | null }>("/api/auth/send-code")
      .then(setMail)
      .catch(() => setMail({ required: false, from: null }));
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function sendCode() {
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      const response = await apiFetch<{ sent: boolean; from: string; cooldownSec: number; expiresInSec: number }>(
        "/api/auth/send-code",
        { method: "POST", body: JSON.stringify({ email }) },
      );
      setCodeSent(true);
      setCooldown(response.cooldownSec);
      setNotice(
        `${response.from} 주소로 인증번호를 보냈습니다. ${Math.round(response.expiresInSec / 60)}분 안에 입력해 주세요.`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "인증번호를 보내지 못했습니다.");
    } finally {
      setSending(false);
    }
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      // 메일 발송이 설정된 환경에서는 인증번호를 먼저 확인한다(서버도 같은 기준으로 막는다).
      if (mode === "signup" && mail?.required) {
        if (!/^\d{6}$/.test(code.trim())) {
          setError("이메일로 받은 인증번호 6자리를 입력해 주세요.");
          return;
        }
      }
      await apiFetch<{ user: PublicUser }>(mode === "login" ? "/api/auth/login" : "/api/auth/signup", {
        method: "POST",
        body: JSON.stringify(
          mode === "login" ? { email, password } : { email, name, password, ...(mail?.required ? { code } : {}) },
        ),
      });
      router.push(next);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "처리하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-shell" data-testid="login-page">
      <div className="auth-card">
        <div className="auth-brand">
          <BrandMark />
          <div>
            <strong>누구나 상세 페이지</strong>
            <p className="small muted">내 상품·크레딧·결제 내역을 계정에 모아 둡니다.</p>
          </div>
        </div>

        <div className="auth-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            className={mode === "login" ? "is-active" : ""}
            onClick={() => setMode("login")}
            data-testid="login-tab-login"
          >
            로그인
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signup"}
            className={mode === "signup" ? "is-active" : ""}
            onClick={() => setMode("signup")}
            data-testid="login-tab-signup"
          >
            회원가입
          </button>
        </div>

        {error && (
          <div className="notice notice-danger" role="alert" data-testid="login-error">
            {error}
          </div>
        )}

        <div className="stack">
          {mode === "signup" && (
            <label className="field">
              <span>이름</span>
              <input type="text" value={name} onChange={(event) => setName(event.target.value)} placeholder="홍길동" data-testid="login-name" />
            </label>
          )}
          <label className="field">
            <span>이메일</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="seller@example.com"
              autoComplete="email"
              data-testid="login-email"
            />
          </label>
          {mode === "signup" && mail?.required && (
            <div className="stack" style={{ gap: 8 }} data-testid="signup-verification">
              <div className="row" style={{ gap: 8, alignItems: "center" }}>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => void sendCode()}
                  disabled={sending || cooldown > 0 || !email.includes("@")}
                  data-testid="send-code"
                >
                  {sending ? "보내는 중…" : cooldown > 0 ? `${cooldown}초 후 다시 받기` : codeSent ? "인증번호 다시 받기" : "인증번호 받기"}
                </button>
                <span className="small muted">6자리 · 10분 유효</span>
              </div>
              {notice && (
                <div className="notice notice-info small" data-testid="code-notice">
                  {notice}
                </div>
              )}
              <label className="field">
                <span>인증번호 6자리</span>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                  placeholder="123456"
                  data-testid="signup-code"
                />
              </label>
            </div>
          )}
          {mode === "signup" && mail?.required === false && (
            <p className="small muted" style={{ margin: 0 }}>
              이메일 인증 발송 설정을 준비 중입니다. 지금은 인증번호 없이 가입됩니다.
            </p>
          )}
          <label className="field">
            <span>비밀번호 {mode === "signup" && <span className="muted">(8자 이상)</span>}</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              data-testid="login-password"
            />
          </label>
          <button type="button" className="btn btn-primary btn-lg" onClick={submit} disabled={busy} data-testid="login-submit">
            {busy ? "처리 중…" : mode === "login" ? "로그인" : "가입하고 시작하기"}
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "4px 0" }}>
            <span style={{ flex: 1, height: 1, background: "#e2e8f0" }} />
            <span className="small muted">또는</span>
            <span style={{ flex: 1, height: 1, background: "#e2e8f0" }} />
          </div>
          <a className="btn btn-lg google-login" href="/api/auth/google" data-testid="google-login">
            <span aria-hidden="true" className="google-mark">
              G
            </span>
            Google로 계속하기
          </a>
          <p className="small muted" style={{ textAlign: "center", margin: 0 }}>
            Google 계정으로 처음 오셨다면 그대로 회원가입됩니다. 이메일이 같으면 기존 계정으로 로그인합니다.
          </p>
          <p className="small muted" style={{ textAlign: "center" }}>
            무료 체험 1건은 로그인(이메일 인증 또는 Google) 후 시작하며, 미리보기·편집 전용입니다. 내보내기·다운로드는 유료
            요금제에서 열립니다.
          </p>
        </div>
      </div>
    </div>
  );
}
