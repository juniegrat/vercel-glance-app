import { Tabs } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { usePalette } from '../../src/lib/theme';

/**
 * Tabs draw no header of their own — each tab owns a Stack that does, which is
 * what makes `headerLargeTitle` possible (it is a native-stack option, and a
 * bottom-tabs header can never render one).
 */
export default function TabsLayout() {
  const palette = usePalette();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: { backgroundColor: palette.surface, borderTopColor: palette.rule },
        tabBarActiveTintColor: palette.accent,
        tabBarInactiveTintColor: palette.inkSecondary,
      }}
    >
      <Tabs.Screen
        name="home"
        options={{
          title: 'Overview',
          tabBarIcon: ({ color }) => <SymbolView name="square.stack.3d.up" tintColor={color} size={22} />,
        }}
      />
      <Tabs.Screen
        name="deployments"
        options={{
          title: 'Deployments',
          tabBarIcon: ({ color }) => <SymbolView name="arrow.up.arrow.down.circle" tintColor={color} size={22} />,
        }}
      />
      <Tabs.Screen
        name="projects"
        options={{
          title: 'Projects',
          tabBarIcon: ({ color }) => <SymbolView name="square.grid.2x2" tintColor={color} size={22} />,
        }}
      />
    </Tabs>
  );
}
