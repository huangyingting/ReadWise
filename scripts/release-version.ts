import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export type Version = { major: number; minor: number; patch: number };
export type Git = (args: string[]) => string;

const SEMVER = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function parseVersion(tag: string): Version | null {
  const match = SEMVER.exec(tag);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

export function latestVersion(tags: string[]): Version | null {
  return tags
    .map(parseVersion)
    .filter((version): version is Version => version !== null)
    .sort((left, right) => right.major - left.major || right.minor - left.minor || right.patch - left.patch)[0] ?? null;
}

export function bump(version: Version | null, commits: string[]): string {
  if (!version) return "v0.1.0";
  const breaking = commits.some((commit) => /(?:^|\n)BREAKING[ -]CHANGE:|^[a-z]+(?:\([^)]+\))?!:/im.test(commit));
  const feature = commits.some((commit) => /^feat(?:\([^)]+\))?:/im.test(commit));
  if (breaking) return `v${version.major + 1}.0.0`;
  if (feature) return `v${version.major}.${version.minor + 1}.0`;
  return `v${version.major}.${version.minor}.${version.patch + 1}`;
}

export function formatVersion(version: Version): string {
  return `v${version.major}.${version.minor}.${version.patch}`;
}

export function nextRelease(sha: string, git: Git): string {
  const tags = git(["tag", "--list", "v[0-9]*"]).split("\n").filter(Boolean);
  const version = latestVersion(tags);
  const atSha = git(["tag", "--points-at", sha]).split("\n").filter(Boolean);
  const existing = latestVersion(atSha);
  if (existing) return formatVersion(existing);
  if (!version) return bump(null, []);
  const tag = formatVersion(version);
  let commits: string[];
  try {
    git(["merge-base", "--is-ancestor", tag, sha]);
    commits = git(["log", "--format=%s%n%b", `${tag}..${sha}`]).split("\n\n").filter(Boolean);
  } catch {
    commits = [git(["show", "-s", "--format=%s%n%b", sha])];
  }
  return bump(version, commits);
}

export function main(argv = process.argv.slice(2)): number {
  const sha = argv[0] || "HEAD";
  const git: Git = (args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  console.log(nextRelease(sha, git));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
