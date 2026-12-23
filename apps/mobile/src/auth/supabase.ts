import { AppState, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { secureStoreKey } from './secureKey';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AUTH_TIMEOUT_MS, timedFetch } from '../net/timedFetch';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const CHUNK_SIZE = 1800;

interface StoredMeta {
  count: number;
}

const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    const rawMeta = await SecureStore.getItemAsync(secureStoreKey(key, 'meta'));
    if (!rawMeta) return null;

    const meta = JSON.parse(rawMeta) as StoredMeta;
    const chunks = await Promise.all(
      Array.from({ length: meta.count }, (_, index) => SecureStore.getItemAsync(secureStoreKey(key, index))),
    );

    if (chunks.some((chunk) => chunk == null)) {
      await secureStorage.removeItem(key);
      return null;
    }

    return chunks.join('');
  },

  async setItem(key: string, value: string): Promise<void> {
    const previousMetaRaw = await SecureStore.getItemAsync(secureStoreKey(key, 'meta'));
    const previousMeta = previousMetaRaw ? (JSON.parse(previousMetaRaw) as StoredMeta) : null;
    const chunks = value.match(new RegExp(`.{1,${CHUNK_SIZE}}`, 'gs')) ?? [''];

    await Promise.all(
      chunks.map((chunk, index) =>
        SecureStore.setItemAsync(secureStoreKey(key, index), chunk, {
          keychainAccessible: SecureStore.WHEN_UNLOCKED,
        }),
      ),
    );

    await SecureStore.setItemAsync(secureStoreKey(key, 'meta'), JSON.stringify({ count: chunks.length }), {
      keychainAccessible: SecureStore.WHEN_UNLOCKED,
    });

    if (previousMeta && previousMeta.count > chunks.length) {
      await Promise.all(
        Array.from({ length: previousMeta.count - chunks.length }, (_, index) =>
          SecureStore.deleteItemAsync(secureStoreKey(key, chunks.length + index)),
        ),
      );
    }
  },

  async removeItem(key: string): Promise<void> {
    const rawMeta = await SecureStore.getItemAsync(secureStoreKey(key, 'meta'));
    const meta = rawMeta ? (JSON.parse(rawMeta) as StoredMeta) : null;

    if (meta) {
      await Promise.all(
        Array.from({ length: meta.count }, (_, index) => SecureStore.deleteItemAsync(secureStoreKey(key, index))),
      );
    }

    await SecureStore.deleteItemAsync(secureStoreKey(key, 'meta'));
  },
};

export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseUrl && supabasePublishableKey);
}

let client: SupabaseClient | null = null;
let autoRefreshRegistered = false;

export function getSupabaseClient(): SupabaseClient {
  if (!supabaseUrl || !supabasePublishableKey) {
    throw new Error('Account configuration is not configured on this build');
  }

  if (!client) {
    client = createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        ...(Platform.OS !== 'web' ? { storage: secureStorage } : {}),
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        // PKCE: Google sign-in returns a code the app exchanges itself (docs/34 §5).
        flowType: 'pkce',
      },
      // No account call (send code, verify, save name, refresh) can hang forever on a dead network.
      global: { fetch: (input, init) => timedFetch(input, init, AUTH_TIMEOUT_MS) },
    });
  }

  if (!autoRefreshRegistered && Platform.OS !== 'web') {
    autoRefreshRegistered = true;
    AppState.addEventListener('change', (state) => {
      if (!client) return;
      if (state === 'active') {
        void client.auth.startAutoRefresh();
      } else {
        void client.auth.stopAutoRefresh();
      }
    });
  }

  return client;
}

/**
 * For "Try again" on the offline screen. After a refresh fails, auth-js answers from memory for
 * 60 s without calling the server, so a second try needs a new client. The stored sign-in is kept.
 */
export async function resetSupabaseClient(): Promise<void> {
  const old = client;
  client = null;
  await old?.auth.dispose();
}
