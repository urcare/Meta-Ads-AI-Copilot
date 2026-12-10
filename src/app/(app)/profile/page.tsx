import { requireUser } from "@/lib/auth";
import { Card, CardHeader, PageHeader } from "@/components/ui";
import { PasswordForm } from "@/components/profile/password-form";

export const metadata = { title: "Profile" };

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-1 gap-0.5 px-4 py-3 sm:grid-cols-[160px_1fr] sm:gap-4 text-[13px]">
      <dt className="text-muted">{label}</dt>
      <dd className="text-ink">{value}</dd>
    </div>
  );
}

export default async function ProfilePage() {
  const user = await requireUser();
  return (
    <div className="mx-auto max-w-3xl px-4 py-5 sm:px-6 md:px-8 md:py-8">
      <PageHeader title="Profile" description="Your account details are managed by your administrator." />
      <Card className="mb-6">
        <CardHeader title="Account" />
        <dl className="divide-y divide-line">
          <Row label="Name" value={user.name} />
          <Row label="Email" value={user.email} />
          <Row label="Job title" value={user.jobTitle || "—"} />
          <Row label="Department" value={user.departmentName ?? "—"} />
          <Row label="Access" value={user.role === "admin" ? "Administrator" : "Employee"} />
        </dl>
      </Card>
      <Card>
        <CardHeader title="Change password" description="You will stay signed in on this device; other sessions are signed out." />
        <PasswordForm />
      </Card>
    </div>
  );
}
