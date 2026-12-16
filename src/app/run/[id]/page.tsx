import { notFound } from "next/navigation";
import type { Metadata } from "next";
import * as store from "@/lib/store";
import { RunView } from "@/components/run-view";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const run = store.getRun(id);
  return {
    title: run ? `Faultline · ${run.repo}#${run.prNumber}` : "Faultline run",
    description: run
      ? `${run.status} · ${run.stats.findings} findings · ${run.stats.survivors} survived`
      : undefined,
  };
}

export default async function RunPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const run = store.getRun(id);
  if (!run) notFound();
  const initial = {
    run,
    attacks: store.getAttacks(id),
    findings: store.getFindings(id),
    logs: store.getLogs(id),
  };
  return <RunView initial={initial} />;
}
