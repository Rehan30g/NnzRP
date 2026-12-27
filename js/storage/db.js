/* js/storage/db.js - Native IndexedDB Storage (Zero External Dependencies) */
import { APP_CONFIG } from '../config.js';
import { normalizeAvatarUrl, isInferwayEndpoint } from '../utils/sanitize.js';

class NativeDB {
  constructor(dbName = 'AetheriaRoleplayDB_v2', version = 1) {
    this.dbName = dbName;
    this.version = version;
    this.db = null;
  }

  async open() {
    if (this.db) return this.db;
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, this.version);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        
        if (!db.objectStoreNames.contains('characters')) {
          const charStore = db.createObjectStore('characters', { keyPath: 'id' });
          charStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('chats')) {
          const chatStore = db.createObjectStore('chats', { keyPath: 'id' });
          chatStore.createIndex('characterId', 'characterId', { unique: false });
          chatStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('messages')) {
          const msgStore = db.createObjectStore('messages', { keyPath: 'id' });
          msgStore.createIndex('chatId', 'chatId', { unique: false });
          msgStore.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('personas')) {
          const personaStore = db.createObjectStore('personas', { keyPath: 'id' });
          personaStore.createIndex('isDefault', 'isDefault', { unique: false });
        }
        if (!db.objectStoreNames.contains('proxies')) {
          const proxyStore = db.createObjectStore('proxies', { keyPath: 'id' });
          proxyStore.createIndex('isDefault', 'isDefault', { unique: false });
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
      };

      request.onsuccess = (event) => {
        this.db = event.target.result;
        resolve(this.db);
      };

      request.onerror = (event) => {
        reject(new Error('IndexedDB Open Failed: ' + event.target.error));
      };
    });
  }

  async getStore(storeName, mode = 'readonly') {
    const db = await this.open();
    const tx = db.transaction(storeName, mode);
    return tx.objectStore(storeName);
  }

  async getAll(storeName) {
    const store = await this.getStore(storeName, 'readonly');
    return new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async get(storeName, key) {
    const store = await this.getStore(storeName, 'readonly');
    return new Promise((resolve, reject) => {
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async put(storeName, value) {
    const store = await this.getStore(storeName, 'readwrite');
    return new Promise((resolve, reject) => {
      const req = store.put(value);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async delete(storeName, key) {
    const store = await this.getStore(storeName, 'readwrite');
    return new Promise((resolve, reject) => {
      const req = store.delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async count(storeName) {
    const store = await this.getStore(storeName, 'readonly');
    return new Promise((resolve, reject) => {
      const req = store.count();
      req.onsuccess = () => resolve(req.result || 0);
      req.onerror = () => reject(req.error);
    });
  }

  async getByIndex(storeName, indexName, value) {
    const store = await this.getStore(storeName, 'readonly');
    const index = store.index(indexName);
    return new Promise((resolve, reject) => {
      const req = index.getAll(value);
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }
}

export const db = new NativeDB();

export async function initDatabase() {
  await db.open();

  // One-time repair of already-stored GitHub /blob/ avatar URLs: records
  // saved before avatar normalization existed still hold the HTML-preview
  // URL, which fails to load as an image. Rewrite them in place once.
  for (const storeName of ['characters', 'personas']) {
    const rows = await db.getAll(storeName);
    for (const row of rows) {
      if (row && typeof row.avatar === 'string' && normalizeAvatarUrl(row.avatar) !== row.avatar) {
        row.avatar = normalizeAvatarUrl(row.avatar);
        await db.put(storeName, row);
      }
    }
  }

  const charCount = await db.count('characters');
  if (charCount === 0) {
    console.log('Seeding initial sample characters...');
    for (const char of APP_CONFIG.SAMPLE_CHARACTERS) {
      await db.put('characters', {
        ...char,
        createdAt: Date.now(),
        updatedAt: Date.now()
      });
    }
  }

  const personaCount = await db.count('personas');
  if (personaCount === 0) {
    await db.put('personas', {
      id: 'persona-default',
      ...APP_CONFIG.DEFAULT_PERSONA,
      isDefault: true,
      createdAt: Date.now()
    });
  }

  const proxyCount = await db.count('proxies');
  if (proxyCount === 0) {
    for (const proxy of APP_CONFIG.DEFAULT_PROXIES) {
      await db.put('proxies', {
        ...proxy,
        createdAt: Date.now()
      });
    }
  } else {
    // One-time promotion: Inferway is the app default. Existing installs
    // seeded with OpenRouter as the default keep their API keys/models -
    // only the default flag moves. An Inferway proxy that already exists
    // under a different id (or with a key/model the user edited) is promoted
    // in place, never duplicated; only when none exists at all is the seed
    // inserted.
    const proxies = await db.getAll('proxies');
    const inferwaySeed = APP_CONFIG.DEFAULT_PROXIES.find((p) => p.id === 'inferway-default');
    const existingInferway = proxies.find(
      (p) => p.id === inferwaySeed.id || isInferwayEndpoint(p.baseUrl)
    );
    const currentDefault = proxies.find((p) => p.isDefault);
    if (!existingInferway) {
      // No Inferway proxy yet: demote whatever was flagged before (e.g.
      // the old OpenRouter / Claude 3.5 Sonnet seed) and insert the
      // Inferway seed as the new default.
      if (currentDefault) {
        currentDefault.isDefault = false;
        await db.put('proxies', currentDefault);
      }
      await db.put('proxies', {
        ...inferwaySeed,
        isDefault: true,
        createdAt: Date.now()
      });
    }
    // An Inferway proxy already exists (possibly under a custom id, or
    // with a key/model the user edited). Promote it in place.
    if (existingInferway) {
      if (currentDefault && currentDefault.id !== existingInferway.id) {
        currentDefault.isDefault = false;
        await db.put('proxies', currentDefault);
      }
      if (!existingInferway.isDefault) {
        existingInferway.isDefault = true;
        await db.put('proxies', existingInferway);
      }
    }
  }

  const genSettings = await db.get('settings', 'generationSettings');
  if (!genSettings) {
    await db.put('settings', {
      key: 'generationSettings',
      value: APP_CONFIG.DEFAULT_GENERATION_SETTINGS
    });
  }

  const globalPrompt = await db.get('settings', 'globalSystemPrompt');
  if (!globalPrompt) {
    await db.put('settings', {
      key: 'globalSystemPrompt',
      value: APP_CONFIG.DEFAULT_GLOBAL_SYSTEM_PROMPT
    });
  }

  const presets = await db.get('settings', 'systemPromptPresets');
  if (!presets) {
    await db.put('settings', {
      key: 'systemPromptPresets',
      value: APP_CONFIG.DEFAULT_SYSTEM_PROMPT_PRESETS
    });
  }
}
