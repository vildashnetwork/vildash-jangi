import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export const BASE_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:4000';

let token = null;
let onSignedOut = () => {};
export const getToken = () => token;
export const setSignOutHandler = (fn) => { onSignedOut = fn; };

export async function loadToken() {
  if (Platform.OS === 'web') {
    token = window.localStorage.getItem('token');
  } else {
    token = await SecureStore.getItemAsync('token');
  }
  return token;
}

export async function saveToken(value) {
  token = value;
  if (Platform.OS === 'web') {
    if (value) window.localStorage.setItem('token', value);
    else window.localStorage.removeItem('token');
  } else if (value) {
    await SecureStore.setItemAsync('token', value);
  } else {
    await SecureStore.deleteItemAsync('token');
  }
}

export async function api(path, { method = 'GET', body, authToken } = {}) {
  const requestToken = authToken ?? token;
  let response;
  try {
    response = await fetch(`${BASE_URL}/api${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(requestToken && { Authorization: `Bearer ${requestToken}` }),
      },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('No connection to the server');
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && requestToken && requestToken === token) {
    await saveToken(null);
    onSignedOut();
  }
  if (!response.ok) throw new Error(data.message || 'Request failed');
  return data;
}

export async function apiDownload(path) {
  let response;
  try {
    response = await fetch(`${BASE_URL}/api${path}`, {
      headers: token && { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new Error('No connection to the server');
  }
  if (response.status === 401 && token) {
    await saveToken(null);
    onSignedOut();
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.message || 'Download failed');
  }
  return response.blob();
}
