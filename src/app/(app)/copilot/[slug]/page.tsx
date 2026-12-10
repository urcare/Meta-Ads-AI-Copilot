import { ExpertWorkspacePage } from "@/components/copilot/workspace-page";

/** Workspace for experts that do not have a dedicated navigation entry. */
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ExpertWorkspacePage slug={slug} />;
}
