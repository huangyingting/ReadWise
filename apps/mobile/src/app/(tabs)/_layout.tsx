import type { ColorValue } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Redirect } from "expo-router";
import { Tabs } from "expo-router/tabs";
import { useMe } from "@/api/queries";
import { useLocalReminders } from "@/reminders/useLocalReminders";
import { TabBarButton } from "@/ui/TabBarButton";
import { useTheme } from "@/ui/theme";

type IconName = keyof typeof Ionicons.glyphMap;

function icon(name: IconName) {
  return function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    // Tab tint colours are always plain strings from the theme palette.
    return <Ionicons name={name} color={typeof color === "string" ? color : undefined} size={size} />;
  };
}

export default function TabsLayout() {
  const { palette } = useTheme();
  const me = useMe();
  useLocalReminders();
  // New learners pick a level and topics before their first feed.
  if (me.data && !me.data.profile?.onboarded) return <Redirect href="/onboarding" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarButton: TabBarButton,
        // The root stack already paints the background under every screen.
        sceneStyle: { backgroundColor: "transparent" },
        tabBarActiveTintColor: palette.primaryText,
        tabBarInactiveTintColor: palette.textSubtle,
        // A border, not the default elevation shadow, which is redrawn with every frame.
        tabBarStyle: { backgroundColor: palette.surface, borderTopColor: palette.border, elevation: 0 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Today", tabBarIcon: icon("sunny-outline") }} />
      <Tabs.Screen name="library" options={{ title: "Library", tabBarIcon: icon("library-outline") }} />
      <Tabs.Screen name="study" options={{ title: "Study", tabBarIcon: icon("school-outline") }} />
      <Tabs.Screen name="words" options={{ title: "Words", tabBarIcon: icon("bookmarks-outline") }} />
      <Tabs.Screen name="account" options={{ title: "Account", tabBarIcon: icon("person-circle-outline") }} />
    </Tabs>
  );
}
