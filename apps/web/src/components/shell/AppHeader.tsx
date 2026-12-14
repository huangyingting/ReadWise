import HeaderShell from "./HeaderShell";
import ThemeToggle from "./ThemeToggle";
import UserMenu from "./UserMenu";
import HeaderSearch from "./HeaderSearch";
import { WordmarkLink } from "@/components/shell/Wordmark";
import type { ShellUser } from "./types";

interface AppHeaderProps {
  user: ShellUser | null;
}

/**
 * Top app bar — chrome only (US #150): wordmark on the left, the search / theme
 * / user action cluster on the right, nothing in the center. Primary navigation
 * lives in the left sidebar on md+ (AppSidebar); below md it lives in the
 * BottomTabBar + More sheet (#151). The header carries no primary nav links on
 * any breakpoint.
 */
export default function AppHeader({ user }: AppHeaderProps) {
  return (
    <HeaderShell>
      <div className="flex min-w-0 items-center gap-[var(--space-4)]">
        <WordmarkLink />
      </div>

      <div className="flex shrink-0 items-center gap-[var(--space-2)]">
        <HeaderSearch />
        <ThemeToggle className="h-9 w-9" />
        {user ? <UserMenu user={user} /> : null}
      </div>
    </HeaderShell>
  );
}
