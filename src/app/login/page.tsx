import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { LoginForm } from "./login-form";
import { Logo } from "@/components/logo";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/dashboard");
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <div className="w-full max-w-[360px]">
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo className="mb-5" />
          <h1 className="text-[18px] font-semibold tracking-[-0.01em]">Sign in to Copilot</h1>
          <p className="mt-1 text-[13px] text-muted">Your company’s AI experts, alongside your work.</p>
        </div>
        <LoginForm />
        <p className="mt-6 text-center text-[12px] text-faint">Accounts are created by your administrator.</p>
      </div>
    </main>
  );
}
