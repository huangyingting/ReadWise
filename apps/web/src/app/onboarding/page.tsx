import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { getProfile, isOnboarded } from "@/lib/profile/repository";
import { parseTopics } from "@/lib/profile/schema";
import { defaultLandingPath } from "@/lib/auth/learner-landing";
import { WordmarkLink } from "@/components/shell/Wordmark";
import ThemeToggle from "@/components/shell/ThemeToggle";
import OnboardingForm from "./OnboardingForm";
import { onboarding } from "@/lib/copy/pages";

export const metadata = onboarding;

type OnboardingProfile = Awaited<ReturnType<typeof getProfile>>;

function getOnboardingDefaults(profile: OnboardingProfile) {
  return {
    ageRange: profile?.ageRange ?? "",
    gender: profile?.gender ?? "",
    englishLevel: profile?.englishLevel ?? "",
    topics: parseTopics(profile?.topics),
  };
}

export default async function OnboardingPage() {
  const session = await requireSession("/onboarding");
  const profile = await getProfile(session.user.id);

  if (isOnboarded(profile)) {
    redirect(defaultLandingPath(session.user.role));
  }

  return (
    <main className="min-h-[100dvh] flex flex-col bg-bg">
      {/* Minimal top bar — same family as sign-in */}
      <div className="h-16 flex items-center justify-between max-w-[var(--container-listing)] w-full mx-auto px-[var(--space-6)]">
        <WordmarkLink href="/" ariaLabel="ReadWise home" size="marketing" />
        <ThemeToggle />
      </div>

      {/* Centered content column */}
      <div className="max-w-[560px] mx-auto w-full px-[var(--space-4)] py-[var(--space-8)]">
        <h1 className="font-[family-name:var(--font-display)] font-bold text-[length:var(--text-3xl)] text-text leading-[var(--leading-snug)]">
          Welcome to ReadWise
        </h1>
        <p className="mt-[var(--space-2)] text-text-muted text-[length:var(--text-base)]">
          Answer a few quick questions so we can tailor articles to your level
          and interests. You can change these anytime.
        </p>
        <OnboardingForm
          defaults={getOnboardingDefaults(profile)}
        />
      </div>
    </main>
  );
}
