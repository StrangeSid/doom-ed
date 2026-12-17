import { useState, type FormEvent } from "react";
import type { User } from "../types.ts";
import { login, register, requestOtp, verifyOtp, type AuthProviders } from "../lib/api.ts";

interface AuthScreenProps {
  providers: AuthProviders;
  onAuthenticated: (user: User) => void;
}

type AuthTab = "signin" | "register" | "otp";

export function AuthScreen({ providers, onAuthenticated }: AuthScreenProps) {
  const [tab, setTab] = useState<AuthTab>("signin");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const authErr = params.get("authError");
    return authErr ? `Google sign-in failed: ${authErr}` : null;
  });
  const [busy, setBusy] = useState(false);

  const switchTab = (next: AuthTab) => {
    setTab(next);
    setError(null);
    setInfo(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      if (tab === "signin") {
        const res = await login({ email: email.trim(), password });
        onAuthenticated(res.user);
      } else if (tab === "register") {
        const res = await register({
          email: email.trim(),
          name: name.trim(),
          password,
        });
        onAuthenticated(res.user);
      } else if (!otpSent) {
        const res = await requestOtp({
          email: email.trim(),
          name: name.trim() || undefined,
        });
        setOtpSent(true);
        setDevCode(res.devCode ?? null);
        setInfo(res.message || "Check your email for a 6-digit sign-in code.");
      } else {
        const res = await verifyOtp({
          email: email.trim(),
          code: otpCode.trim(),
          name: name.trim() || undefined,
        });
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="card auth-card stack-md">
        <div>
          <div className="row" style={{ marginBottom: 6 }}>
            <span className="brand-mark">d</span>
            <span style={{ fontWeight: 600, fontSize: 17 }}>doom-ed</span>
          </div>
          <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>
            Focused IBDP question drill, mistake tracking, and CS Python practice.
          </p>
        </div>

        <div className="tab-bar" role="tablist">
          <button
            type="button"
            className={`tab-btn ${tab === "signin" ? "active" : ""}`}
            onClick={() => switchTab("signin")}
          >
            Sign in
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === "register" ? "active" : ""}`}
            onClick={() => switchTab("register")}
          >
            Create account
          </button>
          {providers.emailOtp && (
            <button
              type="button"
              className={`tab-btn ${tab === "otp" ? "active" : ""}`}
              onClick={() => switchTab("otp")}
            >
              Email code
            </button>
          )}
        </div>

        {error && <div className="banner banner-error">{error}</div>}
        {info && <div className="banner banner-ok">{info}</div>}
        {devCode && (
          <div className="banner banner-warn row-between">
            <span>
              Local dev OTP: <strong className="mono">{devCode}</strong>
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setOtpCode(devCode)}
            >
              Fill
            </button>
          </div>
        )}

        <form className="stack-md" onSubmit={handleSubmit}>
          {(tab === "register" || (tab === "otp" && !otpSent)) && (
            <div>
              <label className="label" htmlFor="auth-name">
                Name {tab === "otp" ? "(for new accounts)" : ""}
              </label>
              <input
                id="auth-name"
                name="name"
                className="input"
                type="text"
                autoComplete="name"
                placeholder="Alex Chen"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required={tab === "register"}
              />
            </div>
          )}

          <div>
            <label className="label" htmlFor="auth-email">
              Email
            </label>
            <input
              id="auth-email"
              name="email"
              className="input"
              type="email"
              autoComplete="email"
              placeholder="student@school.org"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={tab === "otp" && otpSent}
            />
          </div>

          {tab !== "otp" && (
            <div>
              <label className="label" htmlFor="auth-password">
                Password
              </label>
              <input
                id="auth-password"
                name="password"
                className="input"
                type="password"
                autoComplete={tab === "register" ? "new-password" : "current-password"}
                minLength={8}
                placeholder="At least 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
          )}

          {tab === "otp" && otpSent && (
            <div>
              <label className="label" htmlFor="auth-otp">
                6-digit verification code
              </label>
              <input
                id="auth-otp"
                name="otpCode"
                className="input mono"
                type="text"
                inputMode="numeric"
                placeholder="123456"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                required
              />
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy
              ? "Working..."
              : tab === "signin"
                ? "Sign in"
                : tab === "register"
                  ? "Create account"
                  : otpSent
                    ? "Verify code & sign in"
                    : "Send sign-in code"}
          </button>

          {tab === "otp" && otpSent && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setOtpSent(false);
                setOtpCode("");
                setDevCode(null);
              }}
            >
              Use a different email
            </button>
          )}
        </form>

        <div style={{ borderTop: "1px solid var(--border)", paddingTop: 14 }}>
          {providers.google ? (
            <a href="/api/auth/google" className="btn" style={{ width: "100%" }}>
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                aria-hidden="true"
                style={{ flexShrink: 0 }}
              >
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              <span>Continue with Google</span>
            </a>
          ) : (
            <p className="muted" style={{ margin: 0, fontSize: 12.5, textAlign: "center" }}>
              Google sign-in is disabled (set GOOGLE_CLIENT_ID on server to enable).
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
