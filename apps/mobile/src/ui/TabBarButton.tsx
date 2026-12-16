import { Pressable, StyleSheet } from "react-native";
import type { BottomTabBarButtonProps } from "expo-router/tabs";

/**
 * The tab bar's button: a plain pressable that dims while pressed. The default
 * borderless ripple keeps the tab bar redrawing for about half a second after
 * every tap (55 frames per tab switch on Android, 17 without it).
 */
export function TabBarButton({ style, ...props }: BottomTabBarButtonProps) {
  return <Pressable {...props} android_ripple={undefined} style={({ pressed }) => [style, pressed && styles.pressed]} />;
}

const styles = StyleSheet.create({ pressed: { opacity: 0.6 } });
