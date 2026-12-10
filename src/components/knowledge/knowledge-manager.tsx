"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  FileText,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Type,
  Video,
  XCircle,
} from "lucide-react";
import { Alert, Badge, Button, Card, Dialog, EmptyState, Field, Input, PageHeader, Segmented, Select, Textarea } from "@/components/ui";
import { cn, readApiError } from "@/lib/utils";
import { LocalTime } from "@/components/local-time";

interface Source {
  id: string;
  kind: "file" | "text" | "video";
  category: string;
  title: string;
  original_filename: string | null;
  url: string | null;
  status: "processing" | "ready" | "failed" | "transcript_unavailable";
  status_message: string | null;
  char_count: number;
  chunk_count: number;
  created_at: string;
}

interface ExpertConfig {
  id: string;
  slug: string;
  name: string;
  department: string;
  professional_role: string;
  specialization: string;
  enabled: boolean;
  system_prompt: string;
  response_instructions: string;
  recommendation_guidelines: string;
  updated_at: string;
}

type Category = { value: string; label: string };

const ACCEPT = ".pdf,.docx,.txt,.md,.csv,.json,.vtt,.srt";

export function KnowledgeManager({
  expert,
  initialSources,
  isAdmin,
  categories,
  workspaceHref,
}: {
  expert: ExpertConfig;
  initialSources: Source[];
  isAdmin: boolean;
  categories: Category[];
  /** Omitted for the shared brand dataset, which has no workspace or instructions. */
  workspaceHref?: string;
}) {
  const isBrand = !workspaceHref;
  const [tab, setTab] = useState<"sources" | "config">("sources");
  const [sources, setSources] = useState<Source[]>(initialSources);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Source | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/knowledge/sources?expertId=${expert.id}`, { cache: "no-store" });
    if (res.ok) setSources(((await res.json()) as { sources: Source[] }).sources);
  }, [expert.id]);

  // Poll while anything is still being processed.
  const processing = sources.some((s) => s.status === "processing");
  useEffect(() => {
    if (!processing) return;
    const id = setInterval(refresh, 2500);
    return () => clearInterval(id);
  }, [processing, refresh]);

  async function remove(s: Source) {
    if (!confirm(`Remove “${s.title}” from ${isBrand ? "the brand dataset (all experts)" : `${expert.name}’s knowledge`}? This cannot be undone.`)) return;
    const res = await fetch(`/api/knowledge/sources/${s.id}`, { method: "DELETE" });
    if (!res.ok) setError(await readApiError(res));
    await refresh();
  }

  const categoryLabel = (v: string) => categories.find((c) => c.value === v)?.label ?? v;

  return (
    <>
      <PageHeader
        title={expert.name}
        description={`${expert.department} · ${expert.professional_role}`}
        actions={
          <>
            {workspaceHref ? (
              <Link href={workspaceHref} className="inline-flex h-8 items-center gap-1 rounded-md px-3 text-[13px] font-medium text-ink-2 hover:bg-hover">
                Open workspace <ArrowUpRight className="size-3.5" />
              </Link>
            ) : null}
            {isAdmin && tab === "sources" ? (
              <Button variant="primary" onClick={() => setAdding(true)}>
                <Plus /> Add knowledge
              </Button>
            ) : null}
          </>
        }
      />

      {isAdmin && !isBrand ? (
        <Segmented
          className="mb-4"
          value={tab}
          onChange={setTab}
          options={[
            { value: "sources", label: `Knowledge sources (${sources.length})` },
            { value: "config", label: "Expert instructions" },
          ]}
        />
      ) : null}

      {error ? <Alert className="mb-4">{error}</Alert> : null}

      {tab === "sources" ? (
        <Card>
          {sources.length ? (
            <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-line text-[11.5px] uppercase tracking-[0.05em] text-faint">
                  <th className="px-4 py-2.5 font-medium">Source</th>
                  <th className="px-3 py-2.5 font-medium">Category</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Added</th>
                  {isAdmin ? <th className="w-20 px-3 py-2.5" /> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {sources.map((s) => (
                  <tr key={s.id} className="align-top">
                    <td className="px-4 py-3">
                      <div className="flex items-start gap-2.5">
                        <span className="mt-0.5 text-muted">
                          {s.kind === "video" ? <Video className="size-4" /> : s.kind === "text" ? <Type className="size-4" /> : <FileText className="size-4" />}
                        </span>
                        <div className="min-w-0">
                          <p className="font-medium text-ink">{s.title}</p>
                          <p className="truncate text-[12px] text-muted">
                            {s.kind === "video" && s.url ? (
                              <a href={s.url} target="_blank" rel="noreferrer noopener" className="hover:underline">{s.url}</a>
                            ) : s.original_filename ?? "Entered manually"}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <Badge>{categoryLabel(s.category)}</Badge>
                    </td>
                    <td className="max-w-[260px] px-3 py-3">
                      <StatusCell s={s} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-[12.5px] text-muted"><LocalTime value={s.created_at} /></td>
                    {isAdmin ? (
                      <td className="px-3 py-3">
                        <div className="flex justify-end gap-0.5">
                          <Button variant="ghost" size="icon-sm" onClick={() => setEditing(s)} aria-label="Edit">
                            <Pencil />
                          </Button>
                          <Button variant="ghost" size="icon-sm" onClick={() => remove(s)} aria-label="Delete" className="hover:text-bad">
                            <Trash2 />
                          </Button>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table></div>
          ) : (
            <EmptyState
              icon={<FileText />}
              title="No knowledge yet"
              description={
                isAdmin
                  ? "Add books, PDFs, SOPs, strategies, guidelines or video transcripts. The expert retrieves the most relevant passages for every recommendation."
                  : "An administrator has not added company knowledge for this expert yet."
              }
              action={isAdmin ? <Button variant="primary" onClick={() => setAdding(true)}><Plus /> Add knowledge</Button> : undefined}
            />
          )}
        </Card>
      ) : (
        <ExpertConfigForm expert={expert} />
      )}

      {isAdmin ? (
        <>
          <AddSourceDialog
            open={adding}
            onClose={() => setAdding(false)}
            expertId={expert.id}
            categories={categories}
            onAdded={async () => {
              setAdding(false);
              await refresh();
            }}
          />
          <EditSourceDialog
            source={editing}
            categories={categories}
            onClose={() => setEditing(null)}
            onSaved={async () => {
              setEditing(null);
              await refresh();
            }}
          />
        </>
      ) : null}
    </>
  );
}

function StatusCell({ s }: { s: Source }) {
  if (s.status === "processing")
    return (
      <span className="inline-flex items-center gap-1.5 text-[12.5px] text-muted">
        <Loader2 className="size-3.5 animate-spin" /> Processing…
      </span>
    );
  if (s.status === "ready")
    return (
      <span className="inline-flex items-center gap-1.5 text-[12.5px] text-good">
        <CheckCircle2 className="size-3.5" /> Ready
        <span className="text-faint">· {s.chunk_count} {s.chunk_count === 1 ? "passage" : "passages"}</span>
      </span>
    );
  if (s.status === "transcript_unavailable")
    return (
      <div className="text-[12.5px]">
        <span className="inline-flex items-center gap-1.5 font-medium text-warn">
          <AlertTriangle className="size-3.5" /> Transcript unavailable
        </span>
        {s.status_message ? <p className="mt-0.5 text-[12px] text-muted">{s.status_message}</p> : null}
      </div>
    );
  return (
    <div className="text-[12.5px]">
      <span className="inline-flex items-center gap-1.5 font-medium text-bad">
        <XCircle className="size-3.5" /> Failed
      </span>
      {s.status_message ? <p className="mt-0.5 text-[12px] text-muted">{s.status_message}</p> : null}
    </div>
  );
}

function AddSourceDialog({ open, onClose, expertId, categories, onAdded }: {
  open: boolean;
  onClose: () => void;
  expertId: string;
  categories: Category[];
  onAdded: () => void;
}) {
  const [kind, setKind] = useState<"file" | "text" | "video">("file");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formKey, setFormKey] = useState(0);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    form.set("expertId", expertId);
    form.set("kind", kind);
    setSaving(true);
    setError(null);
    const res = await fetch("/api/knowledge/sources", { method: "POST", body: form });
    setSaving(false);
    if (!res.ok) {
      setError(await readApiError(res));
      return;
    }
    setFormKey((k) => k + 1);
    onAdded();
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add knowledge"
      description="Content is split into passages and searched for every recommendation. It is reference material — it does not retrain the AI model."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="add-source" loading={saving}>
            Add
          </Button>
        </>
      }
    >
      <Segmented
        className="mb-4"
        value={kind}
        onChange={(k) => {
          setKind(k);
          setError(null);
        }}
        options={[
          { value: "file", label: (<><FileText /> Document</>) },
          { value: "text", label: (<><Type /> Text</>) },
          { value: "video", label: (<><Video /> Video</>) },
        ]}
      />
      <form id="add-source" key={`${kind}-${formKey}`} onSubmit={submit} className="flex flex-col gap-4">
        {error ? <Alert>{error}</Alert> : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_180px]">
          <Field label="Title" htmlFor="title" hint={kind === "file" ? "Defaults to the file name." : undefined}>
            <Input id="title" name="title" maxLength={200} required={kind !== "file"} />
          </Field>
          <Field label="Category" htmlFor="category">
            <Select id="category" name="category" defaultValue={kind === "video" ? "video" : kind === "text" ? "instructions" : "document"}>
              {categories.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </Select>
          </Field>
        </div>
        {kind === "file" ? (
          <Field label="File" htmlFor="file" hint="PDF, Word (.docx), text, Markdown or subtitle files. Scanned PDFs need a text layer.">
            <input id="file" name="file" type="file" accept={ACCEPT} required className="text-[13px] file:mr-3 file:h-8 file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:text-[12.5px] file:font-medium file:text-ink hover:file:bg-subtle" />
          </Field>
        ) : null}
        {kind === "text" ? (
          <Field label="Knowledge" htmlFor="text" hint="Strategies, processes, do’s and don’ts, pricing rules, approved wording…">
            <Textarea id="text" name="text" rows={10} required minLength={20} />
          </Field>
        ) : null}
        {kind === "video" ? (
          <>
            <Field label="Video URL" htmlFor="url" hint="For YouTube, publicly available captions are fetched automatically when they exist.">
              <Input id="url" name="url" type="url" placeholder="https://www.youtube.com/watch?v=…" required />
            </Field>
            <Field label="Transcript file (optional)" htmlFor="transcript" hint="Upload a .vtt, .srt or .txt transcript for non-YouTube videos or videos without accessible captions.">
              <input id="transcript" name="transcript" type="file" accept=".vtt,.srt,.txt" className="text-[13px] file:mr-3 file:h-8 file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:text-[12.5px] file:font-medium file:text-ink hover:file:bg-subtle" />
            </Field>
          </>
        ) : null}
      </form>
    </Dialog>
  );
}

function EditSourceDialog({ source, categories, onClose, onSaved }: {
  source: Source | null;
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [body, setBody] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    setBody(null);
    if (source?.kind === "text") {
      fetch(`/api/knowledge/sources/${source.id}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { source?: { body: string | null } } | null) => setBody(d?.source?.body ?? ""))
        .catch(() => setBody(""));
    }
  }, [source]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await save(new FormData(e.currentTarget));
  }

  async function retryCaptions() {
    if (!source) return;
    const form = new FormData();
    form.set("title", source.title);
    form.set("category", source.category);
    form.set("retry", "true");
    await save(form);
  }

  async function save(form: FormData) {
    if (!source) return;
    setSaving(true);
    setError(null);
    const res = await fetch(`/api/knowledge/sources/${source.id}`, { method: "PATCH", body: form });
    setSaving(false);
    if (!res.ok) {
      setError(await readApiError(res));
      return;
    }
    onSaved();
  }

  return (
    <Dialog
      open={Boolean(source)}
      onClose={onClose}
      title="Edit knowledge source"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="edit-source" loading={saving}>Save</Button>
        </>
      }
    >
      {source ? (
        <form id="edit-source" key={source.id} onSubmit={submit} className="flex flex-col gap-4">
          {error ? <Alert>{error}</Alert> : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_180px]">
            <Field label="Title" htmlFor="edit-title">
              <Input id="edit-title" name="title" defaultValue={source.title} maxLength={200} required />
            </Field>
            <Field label="Category" htmlFor="edit-category">
              <Select id="edit-category" name="category" defaultValue={source.category}>
                {categories.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </Select>
            </Field>
          </div>
          {source.kind === "text" ? (
            body === null ? (
              <p className="text-[12.5px] text-muted">Loading text…</p>
            ) : (
              <Field label="Knowledge" htmlFor="edit-text" hint="Saving re-indexes this source.">
                <Textarea id="edit-text" name="text" rows={12} defaultValue={body} />
              </Field>
            )
          ) : null}
          {source.kind === "video" ? (
            <div className="flex flex-col gap-3">
              <Field label="Upload transcript" htmlFor="edit-transcript" hint="Replaces the current transcript and re-indexes the video.">
                <input id="edit-transcript" name="transcript" type="file" accept=".vtt,.srt,.txt" className="text-[13px] file:mr-3 file:h-8 file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:text-[12.5px] file:font-medium file:text-ink" />
              </Field>
              {source.status !== "ready" ? (
                <Button variant="secondary" size="sm" className="self-start" onClick={retryCaptions} loading={saving}>
                  <RefreshCw /> Retry fetching captions
                </Button>
              ) : null}
            </div>
          ) : null}
          {source.kind === "file" ? (
            <p className="text-[12.5px] text-muted">To replace the document, add the new version and remove this one.</p>
          ) : null}
        </form>
      ) : null}
    </Dialog>
  );
}

function ExpertConfigForm({ expert }: { expert: ExpertConfig }) {
  const router = useRouter();
  const [v, setV] = useState(expert);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
  const FIELDS = ["name", "professional_role", "specialization", "system_prompt", "response_instructions", "recommendation_guidelines", "enabled"] as const;
  const dirty = FIELDS.some((k) => v[k] !== expert[k]);
  const set = (k: keyof ExpertConfig) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });

  async function save() {
    setSaving(true);
    setMsg(null);
    const res = await fetch(`/api/admin/experts/${expert.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: v.name,
        professional_role: v.professional_role,
        specialization: v.specialization,
        system_prompt: v.system_prompt,
        response_instructions: v.response_instructions,
        recommendation_guidelines: v.recommendation_guidelines,
        enabled: v.enabled,
      }),
    });
    setSaving(false);
    if (!res.ok) {
      setMsg({ tone: "bad", text: await readApiError(res) });
      return;
    }
    setMsg({ tone: "good", text: "Saved. New instructions apply to the next request." });
    router.refresh();
  }

  return (
    <Card className="p-5">
      <div className="flex flex-col gap-5">
        <Alert tone="accent">
          These instructions define how {expert.name} thinks and responds. For every request they are combined with the most relevant company knowledge,
          the employee’s current screen and the conversation so far.
        </Alert>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Name" htmlFor="cfg-name">
            <Input id="cfg-name" value={v.name} onChange={set("name")} maxLength={80} />
          </Field>
          <Field label="Professional role" htmlFor="cfg-role">
            <Input id="cfg-role" value={v.professional_role} onChange={set("professional_role")} maxLength={120} />
          </Field>
          <Field label="Specialization" htmlFor="cfg-spec">
            <Input id="cfg-spec" value={v.specialization} onChange={set("specialization")} maxLength={200} />
          </Field>
        </div>
        <Field label="System prompt" htmlFor="cfg-system" hint="Who the expert is, their expertise and how they work with employees.">
          <Textarea id="cfg-system" value={v.system_prompt} onChange={set("system_prompt")} rows={12} className="font-mono text-[12.5px]" />
        </Field>
        <Field label="Response instructions" htmlFor="cfg-response" hint="Tone, format and rules for answers.">
          <Textarea id="cfg-response" value={v.response_instructions} onChange={set("response_instructions")} rows={6} className="font-mono text-[12.5px]" />
        </Field>
        <Field
          label="Recommendation guidelines"
          htmlFor="cfg-recs"
          hint="When the expert should proactively speak up during screen sharing — and when it should stay quiet."
        >
          <Textarea id="cfg-recs" value={v.recommendation_guidelines} onChange={set("recommendation_guidelines")} rows={6} className="font-mono text-[12.5px]" />
        </Field>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={v.enabled} onChange={(e) => setV({ ...v, enabled: e.target.checked })} className="size-4 accent-[var(--color-accent)]" />
          Expert enabled for employees
        </label>
        <div className="flex items-center justify-between border-t border-line pt-4">
          <span className={cn("text-[12.5px]", msg?.tone === "bad" ? "text-bad" : msg ? "text-good" : "text-faint")}>
            {msg?.text ?? <>Last updated <LocalTime value={expert.updated_at} /></>}
          </span>
          <div className="flex gap-2">
            <Button onClick={() => setV(expert)} disabled={!dirty || saving}>Discard</Button>
            <Button variant="primary" onClick={save} loading={saving} disabled={!dirty}>Save changes</Button>
          </div>
        </div>
      </div>
    </Card>
  );
}
