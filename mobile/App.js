import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { NavigationContainer } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, loadToken, saveToken, setSignOutHandler } from './src/api';
import { ChatCallProvider } from './src/chat-call-manager';
import AdminScreen from './src/screens/AdminScreen';
import AuthScreen from './src/screens/AuthScreen';
import ChatScreen from './src/screens/ChatScreen';
import FundsScreen from './src/screens/FundsScreen';
import { ChooseName, Pending } from './src/screens/Gates';
import HomeScreen from './src/screens/HomeScreen';
import { registerPushNotifications } from './src/notifications';
import { colors, darkColors, ThemeContext, useThemeColors } from './src/theme';
import { Body, Button, Card, Muted, Screen, Title, confirm, planName, useAction } from './src/ui';

const Tabs = createBottomTabNavigator();
const tabIcons = {
  Dashboard: ['speedometer', 'speedometer-outline'],
  Jangi: ['shuffle', 'shuffle-outline'],
  Chat: ['chatbubbles', 'chatbubbles-outline'],
  Funds: ['wallet', 'wallet-outline'],
  Profile: ['person-circle', 'person-circle-outline'],
};

function Profile({ user, setUser, signOut, pushToken }) {
  const [busy, run] = useAction();
  const other = user.plan === 'FULL' ? 'HALF' : 'FULL';
  return (
    <Screen>
      <Title>{user.name}</Title>
      <Card>
        <Body>{user.phone}</Body>
        <Muted>{user.role === 'admin' ? 'Administrator' : 'Member'} · {planName(user.plan)}</Muted>
        <Muted>{pushToken ? 'Push notifications enabled' : 'Push notifications require a configured EAS device build'}</Muted>
        <Button outline busy={busy} title={`Change to ${planName(other).toLowerCase()}`} onPress={() => confirm(
          'Change name', 'This applies to cycles you join from now on, and open cycles once you switch there.',
          () => run(async () => setUser(await api('/me/plan', { method: 'PUT', body: { plan: other } }))),
        )} />
        <Button danger outline title="Sign out" onPress={signOut} />
      </Card>
    </Screen>
  );
}

const APPEARANCE_KEY = 'appearance-mode';

const Gate = ({ children }) => {
  const palette = useThemeColors();
  return <SafeAreaView style={{ flex: 1, backgroundColor: palette.background }}>{children}</SafeAreaView>;
};

function NotificationsPanel({ visible, onClose }) {
  const palette = useThemeColors();
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadAnnouncements = async () => {
    setLoading(true);
    try {
      setAnnouncements(await api('/announcements'));
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (visible) loadAnnouncements();
  }, [visible]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close notifications" />
        <View style={[styles.notificationCard, { backgroundColor: palette.surface, borderColor: palette.line }]}>
          <View style={styles.notificationHeader}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={{ color: palette.ink, fontSize: 20, fontWeight: '800' }}>Notifications</Text>
              <Text style={{ color: palette.muted, fontSize: 13 }}>Updates from your Jangi group</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close notifications" onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={23} color={palette.muted} />
            </Pressable>
          </View>
          {loading && <ActivityIndicator color={palette.accent} style={{ marginVertical: 28 }} />}
          {!!error && (
            <View style={{ gap: 12, paddingVertical: 18 }}>
              <Text style={{ color: palette.danger }}>{error}</Text>
              <Pressable accessibilityRole="button" onPress={loadAnnouncements}>
                <Text style={{ color: palette.accent, fontWeight: '700' }}>Try again</Text>
              </Pressable>
            </View>
          )}
          {!loading && !error && announcements.length === 0 && (
            <View style={{ alignItems: 'center', gap: 8, paddingVertical: 32 }}>
              <Ionicons name="notifications-off-outline" size={30} color={palette.muted} />
              <Text style={{ color: palette.ink, fontWeight: '700' }}>You’re all caught up</Text>
              <Text style={{ color: palette.muted, fontSize: 13, textAlign: 'center' }}>
                New group announcements will appear here.
              </Text>
            </View>
          )}
          {!loading && !error && announcements.length > 0 && (
            <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 10 }}>
              {announcements.map((announcement) => (
                <View
                  key={announcement._id}
                  style={[styles.announcement, { backgroundColor: palette.background, borderColor: palette.line }]}
                >
                  <Text style={{ color: palette.ink, fontSize: 15, fontWeight: '700' }}>{announcement.title}</Text>
                  <Text style={{ color: palette.inkSoft, fontSize: 14, lineHeight: 20 }}>{announcement.body}</Text>
                  <Text style={{ color: palette.muted, fontSize: 11 }}>
                    {new Date(announcement.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </Text>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

function MainTabs({ user, setUser, signOut, pushToken, themeMode, toggleTheme }) {
  const palette = useThemeColors();
  const insets = useSafeAreaInsets();
  const [notificationsVisible, setNotificationsVisible] = useState(false);

  return (
    <ChatCallProvider user={user}>
      <>
      <NavigationContainer>
        <Tabs.Navigator
          initialRouteName={user.role === 'admin' ? 'Dashboard' : 'Jangi'}
          screenOptions={({ route }) => ({
            headerStyle: { backgroundColor: palette.surface },
            headerTintColor: palette.ink,
            headerTitleStyle: { fontWeight: '700', fontSize: 17 },
            headerShadowVisible: false,
            headerBackTitle: 'Back',
            headerRightContainerStyle: { paddingRight: 12 },
            headerRight: () => (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open notifications"
                  onPress={() => setNotificationsVisible(true)}
                  style={styles.headerAction}
                  hitSlop={6}
                >
                  <Ionicons name="notifications-outline" size={21} color={palette.ink} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={themeMode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                  onPress={toggleTheme}
                  style={styles.headerAction}
                  hitSlop={6}
                >
                  <Ionicons name={themeMode === 'dark' ? 'sunny-outline' : 'moon-outline'} size={21} color={palette.ink} />
                </Pressable>
              </View>
            ),
            tabBarActiveTintColor: palette.accent,
            tabBarInactiveTintColor: palette.muted,
            tabBarIcon: ({ color, focused, size }) => {
              const [activeIcon, inactiveIcon] = tabIcons[route.name];
              return <Ionicons name={focused ? activeIcon : inactiveIcon} size={size} color={color} />;
            },
            tabBarLabelStyle: { fontSize: 10, fontWeight: '700', marginTop: 2 },
            tabBarLabelPosition: 'below-icon',
            tabBarStyle: {
              backgroundColor: palette.surface,
              borderTopColor: palette.line,
              height: 56 + insets.bottom,
              paddingTop: 6,
              paddingBottom: Math.max(insets.bottom, 6),
            },
            tabBarHideOnKeyboard: true,
          })}
        >
          {user.role === 'admin' && (
            <Tabs.Screen name="Dashboard">
              {() => <AdminScreen user={user} onUserChange={setUser} />}
            </Tabs.Screen>
          )}
          <Tabs.Screen name="Jangi">
            {() => (user.plan ? <HomeScreen user={user} /> : <ChooseName onChosen={setUser} />)}
          </Tabs.Screen>
          <Tabs.Screen name="Chat">{() => <ChatScreen user={user} />}</Tabs.Screen>
          <Tabs.Screen name="Funds">{() => <FundsScreen user={user} />}</Tabs.Screen>
          <Tabs.Screen name="Profile">{() => <Profile user={user} setUser={setUser} signOut={signOut} pushToken={pushToken} />}</Tabs.Screen>
        </Tabs.Navigator>
      </NavigationContainer>
      <NotificationsPanel visible={notificationsVisible} onClose={() => setNotificationsVisible(false)} />
      </>
    </ChatCallProvider>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [pushToken, setPushToken] = useState(null);
  const [themeMode, setThemeMode] = useState('light');
  const palette = themeMode === 'dark' ? darkColors : colors;

  useEffect(() => {
    const restoreAppearance = async () => {
      try {
        const saved = Platform.OS === 'web'
          ? window.localStorage.getItem(APPEARANCE_KEY)
          : await SecureStore.getItemAsync(APPEARANCE_KEY);
        if (saved === 'light' || saved === 'dark') setThemeMode(saved);
      } catch (e) {
        console.error('Could not restore appearance preference:', e.message);
      }
    };
    restoreAppearance();
  }, []);

  const toggleTheme = useCallback(() => {
    const nextMode = themeMode === 'dark' ? 'light' : 'dark';
    setThemeMode(nextMode);
    const saved = Platform.OS === 'web'
      ? Promise.resolve().then(() => window.localStorage.setItem(APPEARANCE_KEY, nextMode))
      : SecureStore.setItemAsync(APPEARANCE_KEY, nextMode);
    saved.catch((e) => console.error('Could not save appearance preference:', e.message));
  }, [themeMode]);

  const signOut = useCallback(async () => {
    if (pushToken) {
      try {
        await api('/notifications/token', { method: 'DELETE', body: { token: pushToken } });
      } catch (e) {
        console.error('Could not unregister push token:', e.message);
      }
    }
    await saveToken(null);
    setPushToken(null);
    setUser(null);
  }, [pushToken]);

  const restore = useCallback(async () => {
    setReady(false);
    setError('');
    try {
      if (await loadToken()) setUser(await api('/me'));
    } catch (e) {
      setError(e.message);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    setSignOutHandler(() => { setUser(null); setError(''); });
    restore();
  }, [restore]);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    registerPushNotifications().then(async (token) => {
      if (!active || !token) return;
      await api('/notifications/token', { method: 'POST', body: { token } });
      if (active) setPushToken(token);
    }).catch((e) => console.error('Could not register push notifications:', e.message));
    return () => { active = false; };
  }, [user?.id]);

  const signedIn = async ({ token, user: next }) => {
    await saveToken(token);
    setError('');
    setUser(next);
  };

  let content;
  if (!ready) content = <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator color={palette.accent} /></View>;
  else if (error && !user) {
    content = <Gate><Screen error={error}><Button title="Try again" onPress={restore} /></Screen></Gate>;
  } else if (!user) content = <Gate><AuthScreen onSignedIn={signedIn} /></Gate>;
  else if (user.status !== 'approved') {
    content = <Gate><Pending user={user} signOut={signOut} refreshUser={async () => setUser(await api('/me'))} /></Gate>;
  } else if (!user.plan && user.role !== 'admin') content = <Gate><ChooseName onChosen={setUser} /></Gate>;
  else {
    content = <MainTabs
      user={user}
      setUser={setUser}
      signOut={signOut}
      pushToken={pushToken}
      themeMode={themeMode}
      toggleTheme={toggleTheme}
    />;
  }

  return (
    <SafeAreaProvider>
      <ThemeContext.Provider value={palette}>
        <StatusBar style={themeMode === 'dark' ? 'light' : 'dark'} />
        <View style={{ flex: 1, backgroundColor: palette.background }}>{content}</View>
      </ThemeContext.Provider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  headerAction: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  modalBackdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: 'rgba(0,0,0,0.52)' },
  notificationCard: { width: '100%', maxWidth: 520, maxHeight: '82%', borderRadius: 22, borderWidth: 1, padding: 20, gap: 16 },
  notificationHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  announcement: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 7 },
});
