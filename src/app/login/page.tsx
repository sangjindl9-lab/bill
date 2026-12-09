"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, apiFetch } from "@/lib/client/api";
import type { PublicUser } from "@/lib/domain/users";

type Mode = "login" | "signup";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [next, setNext] = useState("/workspace");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const target = params.get("next");
    if (target && target.startsWith("/")) setNext(target);
    // 모바일 메뉴의 "회원가입"은 /login?mode=signup 으로 들어온다.
    if (params.get("mode") === "signup") setMode("signup");
  }, []);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await apiFetch<{ user: PublicUser }>(mode === "login" ? "/api/auth/login" : "/api/auth/signup", {
        method: "POST",
        body: JSON.stringify(mode === "login" ? { email, password } : { email, name, password }),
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
          <span className="brand-mark" aria-hidden="true">
            누
          </span>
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
          <p className="small muted" style={{ textAlign: "center" }}>
            로그인하지 않아도 상세페이지를 만들 수 있습니다. 로그인하면 내 프로젝트와 크레딧이 계정에 묶입니다.
          </p>
        </div>
      </div>
    </div>
  );
}
