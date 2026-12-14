import type { Metadata } from "next";
import Link from "next/link";
import { privacy } from "@/lib/copy/pages";
import { LegalPageShell } from "@/components/legal/LegalPageShell";

export const metadata: Metadata = privacy;

const SECTION_HEADING_CLASS =
  "font-[family-name:var(--font-display)] font-semibold text-[length:var(--text-xl)] text-text";

export default function PrivacyPage() {
  return (
    <LegalPageShell heading="Privacy Policy" lastUpdated="Last updated: December 2026">
      <section>
        <h2 className={SECTION_HEADING_CLASS}>1. What we collect</h2>
        <p className="text-text-muted">
          Your account holds your name, email address, and a password stored
          only as a salted hash. If you choose to connect a Google or Microsoft
          account, we keep only the link to that account, not its access
          tokens. As you use ReadWise we store your profile and preferences
          (English level, topics, reading goal, and, if you provide them, age
          range and gender), reading progress, saved words and review history,
          highlights and notes, quiz and placement results, written responses,
          AI tutor conversations, and pronunciation scores (never the
          recordings). If you join a class, we store your membership and your
          work on its assignments. If you turn on reminders, we store your
          browser&apos;s push-notification subscription and reminder times.
        </p>
      </section>

      <section>
        <h2 className={SECTION_HEADING_CLASS}>2. How we use your data</h2>
        <p className="text-text-muted">
          Your data is used solely to provide and improve the ReadWise service —
          personalising your article feed, tracking reading progress, powering
          vocabulary, quiz, and study features, and sending the reminders you ask
          for. We do not sell or share your personal information with third
          parties for advertising. We record product usage events and service
          logs that identify your account but contain no article text, notes, or
          other content you write.
        </p>
      </section>

      <section>
        <h2 className={SECTION_HEADING_CLASS}>3. Teachers and classes</h2>
        <p className="text-text-muted">
          When you join a class, its teachers can see your progress, quiz
          results, and assignment status for the readings they assign, the
          written responses you submit for those assignments, your replies to
          their prompts, and any highlights you choose to share as evidence.
          Your private highlights, notes, and writing marked &ldquo;Just me&rdquo;
          are never shown to teachers.
        </p>
      </section>

      <section>
        <h2 className={SECTION_HEADING_CLASS}>4. Third-party services</h2>
        <p className="text-text-muted">
          We use Azure OpenAI to generate translations, vocabulary, quizzes,
          tutor answers, and other learning aids, and Azure AI Speech for stored
          narration and pronunciation practice; article text, your questions to
          the tutor, and (during pronunciation practice) your voice are sent to
          these services for processing. Narration you play &ldquo;On-device&rdquo;
          is generated in your browser. Sign-in with Google or Microsoft is
          handled by those providers, and reminder notifications are delivered
          through your browser&apos;s push service — please review their privacy
          policies. Account emails (verification and password reset) are sent
          through our email delivery service.
        </p>
      </section>

      <section>
        <h2 className={SECTION_HEADING_CLASS}>5. Your choices, export &amp; deletion</h2>
        <p className="text-text-muted">
          You can download a copy of your data or permanently delete your account
          at any time from{" "}
          <Link href="/settings" className="text-primary-text hover:underline">
            Settings → Privacy &amp; account
          </Link>
          . Deleting your account immediately and permanently removes your
          profile, reading progress, saved words, highlights, notes, written
          work, and the articles you imported. Usage events, audit records, and
          AI usage records that reference your account id (but none of your
          content) are kept for up to two years for security and service
          operations; you can ask us to erase them sooner.
        </p>
      </section>

      <section>
        <h2 className={SECTION_HEADING_CLASS}>6. Cookies, device storage &amp; the mobile app</h2>
        <p className="text-text-muted">
          ReadWise uses a session cookie (<code>next-auth.session-token</code>)
          to keep you signed in, and <code>localStorage</code> for your reading
          preferences (font size, reading mode, theme). Articles you save for
          offline reading, and changes you make while offline, are kept in your
          browser&apos;s storage until they sync. The iOS and Android app keeps
          its sign-in token in the device&apos;s secure keychain and does not
          request microphone access. No third-party tracking cookies are used.
        </p>
      </section>

      <section>
        <h2 className={SECTION_HEADING_CLASS}>7. Contact</h2>
        <p className="text-text-muted">
          For privacy questions or data requests, please contact the ReadWise
          team via GitHub Issues.
        </p>
      </section>
    </LegalPageShell>
  );
}
