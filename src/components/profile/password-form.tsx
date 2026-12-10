"use client";

import { useState } from "react";
import { Alert, Button, Field, Input } from "@/components/ui";
import { readApiError } from "@/lib/utils";

export function PasswordForm() {
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const form = new FormData(formEl);
    if (form.get("next") !== form.get("confirm")) {
      setMsg({ tone: "bad", text: "The new passwords do not match." });
      return;
    }
    setSaving(true);
    setMsg(null);
    const res = await fetch("/api/profile/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ current: form.get("current"), next: form.get("next") }),
    });
    setSaving(false);
    if (!res.ok) {
      setMsg({ tone: "bad", text: await readApiError(res) });
      return;
    }
    formEl.reset();
    setMsg({ tone: "good", text: "Password updated." });
  }

  return (
    <form onSubmit={submit} className="flex max-w-sm flex-col gap-4 p-4">
      {msg ? <Alert tone={msg.tone}>{msg.text}</Alert> : null}
      <Field label="Current password" htmlFor="current">
        <Input id="current" name="current" type="password" autoComplete="current-password" required />
      </Field>
      <Field label="New password" htmlFor="next" hint="At least 10 characters, with letters and numbers.">
        <Input id="next" name="next" type="password" autoComplete="new-password" required minLength={10} />
      </Field>
      <Field label="Confirm new password" htmlFor="confirm">
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required minLength={10} />
      </Field>
      <Button type="submit" variant="primary" loading={saving} className="self-start">
        Update password
      </Button>
    </form>
  );
}
