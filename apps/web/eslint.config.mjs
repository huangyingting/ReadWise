import { dirname, resolve } from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const require = createRequire(import.meta.url);

// ── Custom local plugin: import-boundary enforcement (REF-076) ────────────────
// Enforces client/server module boundaries. See eslint-rules/ for rule source
// and ADR-0010 for the boundary taxonomy.
const importBoundaryPlugin = {
  rules: {
    "no-server-imports-in-client": require(
      resolve(__dirname, "eslint-rules/no-server-imports-in-client.js")
    ),
    "ui-design-system": require(
      resolve(__dirname, "eslint-rules/ui-design-system.js")
    ),
  },
};

const eslintConfig = [
  { ignores: ["node_modules/", ".next/", ".next-e2e/", ".next-user-guide/"] },
  ...nextCoreWebVitals,

  // Next 16's React Hooks plugin enables React Compiler-style checks that the
  // current codebase has not migrated to yet. Keep the existing lint baseline
  // stable and re-enable these rules incrementally during that migration.
  {
    rules: {
      "react-hooks/immutability": "off",
      "react-hooks/preserve-manual-memoization": "off",
      "react-hooks/purity": "off",
      "react-hooks/refs": "off",
      "react-hooks/set-state-in-effect": "off",
    },
  },

  // ── Client/server import boundary rule (REF-076) ──────────────────────────
  // Applied to all TypeScript/TSX source files.
  //
  // Legitimate exemptions:
  //   • Next.js server components (page.tsx, layout.tsx, route.ts, loading.tsx,
  //     error.tsx, not-found.tsx, template.tsx) — server by default; no "use
  //     client" directive is present, so the rule does not fire on them.
  //   • Files with an intentional, reviewed cross-boundary import may suppress
  //     a single line:
  //       // eslint-disable-next-line readwise/no-server-imports-in-client -- reason
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { readwise: importBoundaryPlugin },
    rules: {
      "readwise/no-server-imports-in-client": "error",
    },
  },

  // ── Design-system drift guard (incremental rollout) ──────────────────────
  // Start with primitives + migrated surfaces. Broaden these globs as each
  // migration wave completes so legacy screens can be converted intentionally.
  {
    files: ["src/components/ui/**/*.{ts,tsx}"],
    plugins: { readwise: importBoundaryPlugin },
    rules: {
      "readwise/ui-design-system": [
        "error",
        {
          allowInteractiveElements: true,
          allowCustomFocus: true,
          allowInlineFontSize: true,
          allowLocalStateComponents: true,
        },
      ],
    },
  },
  {
    files: [
      "src/app/signin/**/*.{ts,tsx}",
      "src/app/onboarding/**/*.{ts,tsx}",
      "src/app/(app)/import/**/*.{ts,tsx}",
      "src/app/(app)/welcome/**/*.{ts,tsx}",
      "src/app/global-error.tsx",
      "src/app/(app)/settings/**/*.{ts,tsx}",
      "src/app/(app)/study/**/*.{ts,tsx}",
      "src/app/(app)/teacher/**/*.{ts,tsx}",
      "src/app/(app)/offline/**/*.{ts,tsx}",
      "src/app/privacy/page.tsx",
      "src/app/terms/page.tsx",
      "src/app/admin/page.tsx",
      "src/app/admin/reports/page.tsx",
      "src/app/admin/sources/page.tsx",
      "src/components/settings/AccountDangerZone.tsx",
      "src/components/reader/OfflineDownloadButton.tsx",
      "src/components/settings/PushReminderToggle.tsx",
      "src/components/settings/ReminderPreferencesForm.tsx",
      "src/components/shell/OfflineSyncIndicator.tsx",
      "src/components/settings/SettingsThemeRow.tsx",
      "src/components/teacher/**/*.{ts,tsx}",
      "src/components/study/StudyList.tsx",
      "src/components/library/RailScroller.tsx",
      "src/components/study/StudyPageShell.tsx",
      "src/components/vocabulary/VocabularyJournal.tsx",
      "src/components/flashcard/FlashcardReview.tsx",
      "src/components/library/CardBookmarkButton.tsx",
      "src/components/library/CardThumbnail.tsx",
      "src/components/dashboard/DashboardLevelFilter.tsx",
      "src/components/dashboard/DashboardWelcomeBanner.tsx",
      "src/components/flashcard/ReviewComplete.tsx",
      "src/components/flashcard/ClozeCard.tsx",
      "src/components/flashcard/FlashcardFace.tsx",
      "src/components/flashcard/FlashcardPrimitives.tsx",
      "src/components/flashcard/GradeButtons.tsx",
      "src/components/flashcard/ReviewProgress.tsx",
      "src/components/flashcard/ReviewStartCard.tsx",
      "src/components/admin/AdminTableWrap.tsx",
      "src/components/legal/LegalPageShell.tsx",
      "src/components/reader/ReaderBookmarkCluster.tsx",
      "src/components/reader/ArticleDictation.tsx",
      "src/components/reader/ArticleDifficultyFeedback.tsx",
      "src/components/reader/ArticleStudySection.tsx",
      "src/components/reader/ArticleTutor.tsx",
      "src/components/reader/ArticleVocabulary.tsx",
      "src/components/reader/BilingualBody.tsx",
      "src/components/progress/ActivityHeatmap.tsx",
      "src/components/admin/AdminTagActions.tsx",
      "src/components/reader/GrammarPopover.tsx",
      "src/components/reader/wordLookup/HighlightEditPopover.tsx",
      "src/components/reader/InlineNoteEditor.tsx",
      "src/components/shell/KeyboardShortcutsModal.tsx",
      "src/components/lists/ListPickerPopover.tsx",
      "src/components/lists/ListSwitcher.tsx",
      "src/components/dashboard/LevelRecommendationBanner.tsx",
      "src/components/marketing/MarketingHeader.tsx",
      "src/components/command/CommandPalette.tsx",
      "src/components/pronunciation/SentenceStepper.tsx",
      "src/components/reader/ReaderDisplayPanel.tsx",
      "src/components/reader/ReaderNotesPanel.tsx",
      "src/components/reader/wordLookup/DictionaryPopover.tsx",
      "src/components/reader/wordLookup/SelectionToolbar.tsx",
      "src/components/reader/wordLookup/WordLookupHint.tsx",
      "src/components/reader/ReaderListenButton.tsx",
      "src/components/reader/ReaderMiniPlayer.tsx",
      "src/components/reader/ReaderPanelErrorBoundary.tsx",
      "src/components/reader/ReaderTools.tsx",
      "src/components/reader/ReaderToolsSurface.tsx",
      "src/components/reader/SentenceTranslatePopover.tsx",
      "src/components/shell/AppSidebar.tsx",
      "src/components/shell/BottomTabBar.tsx",
      "src/components/shell/HeaderSearch.tsx",
      "src/components/shell/MoreSheet.tsx",
      "src/components/shell/ThemeToggle.tsx",
      "src/components/shell/UserMenu.tsx",
    ],
    plugins: { readwise: importBoundaryPlugin },
    rules: {
      "readwise/ui-design-system": "error",
    },
  },
];

export default eslintConfig;
