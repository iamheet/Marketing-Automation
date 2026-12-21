import { useState } from "react";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { CalendarCheck, Eye, EyeOff, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { canSignUpFn, logInFn, signUpFn } from "@/lib/auth.functions";

export const Route = createFileRoute("/")({
  beforeLoad: ({ context }) => {
    if (context.session) throw redirect({ to: "/dashboard" });
  },
  loader: () => canSignUpFn(),
  head: () => ({
    meta: [
      { title: "Millet Mama Autopilot — sign in" },
      {
        name: "description",
        content: "Sign in to plan, approve and auto-publish Millet Mama's marketing posts.",
      },
      { property: "og:title", content: "Millet Mama Autopilot" },
      {
        property: "og:description",
        content:
          "Marketing operations for Millet Mama: topics, AI drafts, brand checks, approvals and scheduled publishing.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Landing,
});

const POINTS = [
  {
    icon: Sparkles,
    title: "Drafts in your voice",
    text: "Pick a topic, get a draft per channel, using only your real products and prices.",
  },
  {
    icon: ShieldCheck,
    title: "Brand rules enforced",
    text: "Health claims, banned words and wrong product facts are blocked before anything goes out.",
  },
  {
    icon: CalendarCheck,
    title: "Approve once, it posts itself",
    text: "Approved posts go to Telegram and Discord on time, even with your laptop closed.",
  },
];

function Landing() {
  const router = useRouter();
  const canSignUp = Route.useLoaderData();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const settle = async (pending: Promise<{ ok: boolean; error?: string }>) => {
    const result = await pending;
    if (!result.ok) throw new Error(result.error ?? "Something went wrong.");
    await router.invalidate();
    await router.navigate({ to: "/dashboard" });
  };
  const login = useMutation({ mutationFn: () => settle(logInFn({ data: { email, password } })) });
  const signup = useMutation({
    mutationFn: () => settle(signUpFn({ data: { email, name, password } })),
  });
  const active = mode === "login" ? login : signup;

  return (
    <main className="flex min-h-screen items-center bg-background px-5 py-12">
      <div className="mx-auto grid w-full max-w-5xl gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center">
        <div>
          <p className="font-display text-xl font-semibold text-primary">Millet Mama</p>
          <h1 className="mt-3 text-4xl leading-tight font-semibold text-foreground sm:text-5xl">
            Marketing on autopilot, in a few minutes a day.
          </h1>
          <p className="mt-4 max-w-md text-base text-muted-foreground">
            Plan topics, review drafts, approve, and let the posts go out on schedule.
          </p>
          <div className="mt-8 rounded-3xl border border-border bg-card p-5 shadow-soft">
            {/* Only ever offered for the genuine first-run case (no account exists yet) — once
                a founder is signed up, this disappears, so a public deployment doesn't leave
                open self-service signup indefinitely. */}
            {canSignUp && (
              <div className="mb-4 flex gap-1 rounded-full bg-secondary p-1 text-sm font-medium">
                <button
                  type="button"
                  onClick={() => setMode("login")}
                  className={`flex-1 rounded-full px-3 py-1.5 transition-colors ${mode === "login" ? "bg-primary text-primary-foreground" : "text-secondary-foreground hover:bg-accent"}`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => setMode("signup")}
                  className={`flex-1 rounded-full px-3 py-1.5 transition-colors ${mode === "signup" ? "bg-primary text-primary-foreground" : "text-secondary-foreground hover:bg-accent"}`}
                >
                  Create account
                </button>
              </div>
            )}
            <form
              className="grid gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                active.mutate();
              }}
            >
              <div className="grid gap-1.5">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="rounded-xl bg-background"
                />
              </div>
              {mode === "signup" && (
                <div className="grid gap-1.5">
                  <Label htmlFor="name">Name</Label>
                  <Input
                    id="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="rounded-xl bg-background"
                  />
                </div>
              )}
              <div className="grid gap-1.5">
                <Label htmlFor="password">Password</Label>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={mode === "signup" ? 10 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="rounded-xl bg-background pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                {mode === "signup" && (
                  <p className="text-xs text-muted-foreground">At least 10 characters.</p>
                )}
              </div>
              {active.isError && (
                <p
                  role="alert"
                  className="rounded-2xl bg-destructive/10 px-3 py-2 text-sm text-destructive"
                >
                  {active.error instanceof Error ? active.error.message : "Something went wrong."}
                </p>
              )}
              <Button type="submit" className="mt-1 rounded-full" disabled={active.isPending}>
                {mode === "login" ? "Sign in" : "Create account"}
              </Button>
            </form>
            <p className="mt-3 text-xs text-muted-foreground">
              {mode === "signup"
                ? "The very first account becomes the founder; every account after that is an editor."
                : "Ask the founder for an account if you don't have one yet."}
            </p>
          </div>
        </div>
        <ul className="grid gap-4">
          {POINTS.map((point) => (
            <li
              key={point.title}
              className="flex gap-4 rounded-3xl border border-border bg-card p-5 shadow-soft"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent text-accent-foreground">
                <point.icon className="size-5" />
              </span>
              <div>
                <h2 className="text-lg font-semibold">{point.title}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{point.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
