import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { NavigationContainer } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { api, loadToken, saveToken, setSignOutHandler } from './src/api';
import AdminScreen from './src/screens/AdminScreen';
import AuthScreen from './src/screens/AuthScreen';
import ChatScreen from './src/screens/ChatScreen';
import FundsScreen from './src/screens/FundsScreen';
import { ChooseName, Pending } from './src/screens/Gates';
import HomeScreen from './src/screens/HomeScreen';
import { registerPushNotifications } from './src/notifications';
import { colors } from './src/theme';
import { Body, Button, Card, Muted, Screen, Title, confirm, planName, useAction } from './src/ui';

const Tabs = createBottomTabNavigator();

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

const Gate = ({ children }) => <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>{children}</SafeAreaView>;

export default function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [pushToken, setPushToken] = useState(null);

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
  if (!ready) content = <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator color={colors.accent} /></View>;
  else if (error && !user) {
    content = <Gate><Screen error={error}><Button title="Try again" onPress={restore} /></Screen></Gate>;
  } else if (!user) content = <Gate><AuthScreen onSignedIn={signedIn} /></Gate>;
  else if (user.status !== 'approved') {
    content = <Gate><Pending user={user} signOut={signOut} refreshUser={async () => setUser(await api('/me'))} /></Gate>;
  } else if (!user.plan && user.role !== 'admin') content = <Gate><ChooseName onChosen={setUser} /></Gate>;
  else {
    content = (
      <NavigationContainer>
        <Tabs.Navigator
          initialRouteName={user.role === 'admin' ? 'Dashboard' : 'Jangi'}
          screenOptions={{
            headerStyle: { backgroundColor: colors.ink },
            headerTintColor: '#fff',
            tabBarActiveTintColor: colors.accent,
            tabBarIcon: () => null,
            tabBarIconStyle: { display: 'none' },
            tabBarLabelStyle: { fontSize: 13, fontWeight: '700' },
            tabBarLabelPosition: 'beside-icon',
          }}
        >
          {user.role === 'admin' && <Tabs.Screen name="Dashboard" component={AdminScreen} />}
          <Tabs.Screen name="Jangi">
            {() => (user.plan ? <HomeScreen user={user} /> : <ChooseName onChosen={setUser} />)}
          </Tabs.Screen>
          <Tabs.Screen name="Chat">{() => <ChatScreen user={user} />}</Tabs.Screen>
          <Tabs.Screen name="Funds">{() => <FundsScreen user={user} />}</Tabs.Screen>
          <Tabs.Screen name="Profile">{() => <Profile user={user} setUser={setUser} signOut={signOut} pushToken={pushToken} />}</Tabs.Screen>
        </Tabs.Navigator>
      </NavigationContainer>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style={user?.status === 'approved' ? 'light' : 'dark'} />
      {content}
    </SafeAreaProvider>
  );
}
