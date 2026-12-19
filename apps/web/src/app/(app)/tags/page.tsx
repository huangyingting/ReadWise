import type { Metadata } from "next";
import { Hash } from "lucide-react";
import Link from "next/link";
import { requireSession } from "@/lib/auth/session";
import { listTagsWithCounts } from "@/lib/article-library";
import { EmptyState, PageHeader, PageShell } from "@/components/ui";
import { tags } from "@/lib/copy/pages";

export const metadata: Metadata = tags;

type TagSummary = Awaited<ReturnType<typeof listTagsWithCounts>>[number];

function TagsEmptyState() {
  return (
    <EmptyState
      icon={Hash}
      title="No tags yet"
      description="Tags are added automatically as articles are processed. Check back after some articles have been published."
      action={{ label: "Browse all articles", href: "/browse" }}
    />
  );
}

function TagsList({ tags }: { tags: TagSummary[] }) {
  return (
    <div className="flex flex-wrap gap-[var(--space-3)]">
      {tags.map((tag) => (
        <Link
          key={tag.id}
          href={`/tags/${tag.slug}`}
          className="tag-chip text-text"
        >
          {tag.name}
          <span className="ml-1 text-text-muted">({tag.articleCount})</span>
        </Link>
      ))}
    </div>
  );
}

export default async function TagsPage() {
  await requireSession("/tags");
  const tags = await listTagsWithCounts();

  return (
    <PageShell variant="listing">
      <PageHeader
        title="Tags"
        description="Browse articles by tag. Each tag links to its collection of published articles."
      />

      {tags.length === 0 ? (
        <TagsEmptyState />
      ) : (
        <TagsList tags={tags} />
      )}
    </PageShell>
  );
}
