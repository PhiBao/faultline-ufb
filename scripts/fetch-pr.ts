// T06 verify helper: fetch a public PR and print the structured context.
// Usage: pnpm exec tsx scripts/fetch-pr.ts github.com/owner/repo/pull/N

import "dotenv/config";
import { parsePrUrl } from "../src/lib/types";
import { fetchPrContext, GithubError } from "../src/lib/github";

async function main() {
  const url = process.argv[2];
  if (!url) {
    console.error("usage: tsx scripts/fetch-pr.ts github.com/owner/repo/pull/N");
    process.exit(2);
  }
  const parsed = parsePrUrl(url);
  if (!parsed) {
    console.error("invalid PR URL");
    process.exit(2);
  }
  const [owner, repo] = parsed.repo.split("/");
  try {
    const t0 = Date.now();
    const pr = await fetchPrContext(owner, repo, parsed.prNumber);
    console.log(
      JSON.stringify(
        {
          ms: Date.now() - t0,
          repo: pr.repo,
          pr: pr.prNumber,
          title: pr.title,
          author: pr.author,
          head: pr.headSha.slice(0, 10),
          base: pr.baseSha.slice(0, 10),
          files: pr.files.map((f) => ({
            filename: f.filename,
            status: f.status,
            additions: f.additions,
            deletions: f.deletions,
            hasPatch: !!f.patch,
            hasContent: !!f.content,
            contentChars: f.content?.length ?? 0,
          })),
          totalFiles: pr.totalFiles,
          totalDiffLines: pr.totalDiffLines,
          truncated: pr.truncated,
          runner: pr.runner,
          testScript: pr.testScript,
        },
        null,
        2,
      ),
    );
  } catch (e) {
    if (e instanceof GithubError) {
      console.error(`GithubError[${e.code}]: ${e.message}`);
      process.exit(1);
    }
    throw e;
  }
}
main();
