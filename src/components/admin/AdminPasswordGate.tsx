import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ShieldCheck, Lock } from "lucide-react";

// SHA-256 of the admin gate password. Plaintext is NEVER in the bundle.
// To rotate: run `echo -n 'NEW_PASS' | sha256sum` and replace this hash.
const PASSWORD_HASH =
  "1c9f2da10d3c43d4034fd9adbe50af4960b1b3182b87880a08d13f443ca525e1";

const STORAGE_KEY = "admin_gate_unlocked";
const LOCKOUT_KEY = "admin_gate_lockout";
const MAX_ATTEMPTS = 3;
const LOCKOUT_MS = 30_000;

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

interface Props {
  children: React.ReactNode;
}

const AdminPasswordGate = ({ children }: Props) => {
  const [unlocked, setUnlocked] = useState<boolean>(
    () => sessionStorage.getItem(STORAGE_KEY) === "1"
  );
  const [pw, setPw] = useState("");
  const [attempts, setAttempts] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [lockoutUntil, setLockoutUntil] = useState<number>(() => {
    const v = Number(sessionStorage.getItem(LOCKOUT_KEY) ?? 0);
    return v > Date.now() ? v : 0;
  });
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!lockoutUntil) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [lockoutUntil]);

  const remaining = Math.max(0, Math.ceil((lockoutUntil - now) / 1000));
  const locked = remaining > 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locked) return;
    const hash = await sha256(pw);
    if (hash === PASSWORD_HASH) {
      sessionStorage.setItem(STORAGE_KEY, "1");
      sessionStorage.removeItem(LOCKOUT_KEY);
      setUnlocked(true);
      setError(null);
      setAttempts(0);
    } else {
      const next = attempts + 1;
      setAttempts(next);
      setPw("");
      if (next >= MAX_ATTEMPTS) {
        const until = Date.now() + LOCKOUT_MS;
        sessionStorage.setItem(LOCKOUT_KEY, String(until));
        setLockoutUntil(until);
        setNow(Date.now());
        setError(`Too many attempts. Locked for ${LOCKOUT_MS / 1000}s.`);
        setAttempts(0);
      } else {
        setError(`Wrong password (${MAX_ATTEMPTS - next} ${MAX_ATTEMPTS - next === 1 ? "try" : "tries"} left)`);
      }
    }
  };

  if (unlocked) return <>{children}</>;

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-4">
      <Card className="w-full max-w-sm bg-card border-border">
        <CardHeader className="text-center pb-3">
          <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-primary/15">
            <ShieldCheck className="h-6 w-6 text-primary" />
          </div>
          <CardTitle className="font-display">Admin Verification</CardTitle>
          <p className="text-xs text-muted-foreground mt-1">Enter the admin password to continue.</p>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-3">
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="password"
                value={pw}
                onChange={(e) => setPw(e.target.value)}
                placeholder="Password"
                disabled={locked}
                autoFocus
                className="pl-9 bg-secondary/50"
              />
            </div>
            {error && (
              <p className="text-xs text-destructive">
                {locked ? `Locked. Try again in ${remaining}s.` : error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={locked || pw.length === 0}>
              {locked ? `Locked (${remaining}s)` : "Unlock"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
};

export default AdminPasswordGate;