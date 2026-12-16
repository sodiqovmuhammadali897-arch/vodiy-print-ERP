import { FormEvent, useState } from "react";
import { Navigate } from "react-router-dom";
import { TriangleAlert as AlertTriangle, LogIn } from "lucide-react";
import { useAuth } from "../../lib/AuthContext";

const errorMessage = (code: string): string => {
  switch (code) {
    case "auth/invalid-email":
      return "Email manzili noto'g'ri kiritilgan.";
    case "auth/user-disabled":
      return "Foydalanuvchi bloklangan.";
    case "auth/user-not-found":
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "Email yoki parol noto'g'ri.";
    case "auth/too-many-requests":
      return "Juda ko'p urinish. Biroz kuting va qayta urinib ko'ring.";
    case "auth/network-request-failed":
      return "Internet aloqasi bilan bog'liq muammo.";
    case "auth/password-does-not-meet-requirements":
      return "Parol Firebase'dagi yangi parol talablariga mos emas (Authentication → Settings → Password policy). Rahbar parolni yangilashi yoki talabni «Notify» qilishi kerak.";
    case "auth/firebase-app-check-token-is-invalid":
    case "auth/missing-app-check-token":
      return "Firebase App Check kirishni to'sdi (konsolda «Enforce» yoqilgan). Rahbar App Check → Authentication → «Unenforce» qilsin.";
    case "auth/operation-not-allowed":
      return "Firebase'da Email/Parol bilan kirish o'chirilgan (Authentication → Sign-in method).";
    default:
      return `Kirishda xatolik yuz berdi (${code || "noma'lum"}). Qayta urinib ko'ring.`;
  }
};

export default function Login() {
  const { user, initializing, signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!initializing && user) {
    return <Navigate to="/dashboard" replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await signIn(email, password);
    } catch (err) {
      const code =
        err && typeof err === "object" && "code" in err
          ? String((err as { code: unknown }).code)
          : "";
      // Firebase's own words for an unexpected error (e.g. «auth/internal-error»):
      // the server answer is in customData._serverResponse.
      const detail = (() => {
        const e = err as { message?: string; customData?: { _serverResponse?: string; message?: string } };
        const raw = String(e?.customData?._serverResponse || e?.customData?.message || "");
        const m = raw.match(/"message"\s*:\s*"([^"]{1,200})"/);
        return (m ? m[1] : raw || String(e?.message || "")).slice(0, 200);
      })();
      const known = errorMessage(code);
      setError(code === "auth/internal-error" || known.startsWith("Kirishda xatolik") ? `${known} ${detail ? "Firebase: " + detail : ""}`.trim() : known);
      // Tell the owner someone failed to sign in (meta-webhook/loginAlert.js).
      if (code && code !== "auth/network-request-failed") {
        void fetch("/webhooks/login-fail", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email.trim(), code }),
          keepalive: true,
        }).catch(() => undefined);
      }
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-ink-50 px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-ink-200 bg-surface p-8 shadow-lg">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-600 text-white">
            <LogIn className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-ink-900">
              Poligrafiya ERP
            </h1>
            <p className="text-xs text-ink-500">Tizimga kirish</p>
          </div>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-ink-700">
              Email
            </label>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-ink-200 bg-surface px-3 py-2 text-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
              placeholder="you@example.com"
              disabled={submitting}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-ink-700">
              Parol
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-ink-200 bg-surface px-3 py-2 text-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
              placeholder="********"
              disabled={submitting}
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="btn-primary w-full justify-center disabled:opacity-60"
          >
            {submitting ? "Kirilmoqda..." : "Kirish"}
          </button>
        </form>
        <p className="mt-4 text-center text-[11px] leading-snug text-ink-400">
          Sayt reCAPTCHA bilan himoyalangan: Google{" "}
          <a className="underline" href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">maxfiylik siyosati</a> va{" "}
          <a className="underline" href="https://policies.google.com/terms" target="_blank" rel="noreferrer">shartlari</a> amal qiladi.
        </p>

        <p className="mt-6 text-center text-xs text-ink-500">
          Kirish ma'lumotlari yo'q bo'lsa administrator bilan bog'laning.
        </p>
      </div>
    </div>
  );
}
