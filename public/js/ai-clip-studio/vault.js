'use strict';

/**
 * MDY AI Clip Studio — Encrypted BYOK Credential Vault & Provider Client
 *
 * Security design:
 *  - Encrypts user API keys in-browser using Web Crypto API (AES-GCM 256-bit).
 *  - Encryption key is non-extractable and stored in IndexedDB (never exposed to localStorage).
 *  - Keys are sent only in ephemeral X-AI-Api-Key request headers when invoking /api/v1/ai/*.
 *  - Never logs keys to console or stores plaintext keys.
 */
window.MDY_AI_VAULT = (function () {
  const DB_NAME = 'mdy_ai_vault_v1';
  const STORE_KEYS = 'crypto_keys';
  const STORE_VAULT = 'encrypted_providers';
  const META_STORAGE_KEY = 'mdy_ai_config_meta_v1';

  const DEFAULT_PROVIDERS = [
    {
      id: 'gemini',
      name: 'Google Gemini',
      defaultModel: 'gemini-2.5-flash',
      models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
      capabilities: { text: true, json: true, audioTranscription: true, videoUnderstanding: true, wordTimestamps: false },
      docsNote: 'Native audio/video understanding and fast JSON structured output.',
    },
    {
      id: 'openai',
      name: 'OpenAI',
      defaultModel: 'gpt-4o-mini',
      models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'whisper-1'],
      capabilities: { text: true, json: true, audioTranscription: true, videoUnderstanding: false, wordTimestamps: true },
      docsNote: 'GPT structured output and Whisper word-level audio transcription.',
    },
    {
      id: 'anthropic',
      name: 'Anthropic Claude',
      defaultModel: 'claude-sonnet-4-20250514',
      models: ['claude-sonnet-4-20250514', 'claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest'],
      capabilities: { text: true, json: true, audioTranscription: false, videoUnderstanding: false, wordTimestamps: false },
      docsNote: 'Strong editorial hook writing, storytelling, and pacing rationale.',
    },
    {
      id: 'deepseek',
      name: 'DeepSeek',
      defaultModel: 'deepseek-chat',
      models: ['deepseek-chat', 'deepseek-reasoner'],
      capabilities: { text: true, json: true, audioTranscription: false, videoUnderstanding: false, wordTimestamps: false },
      docsNote: 'High-value reasoning models for transcript & highlight selection.',
    },
    {
      id: 'custom',
      name: 'Custom OpenAI-Compatible',
      defaultModel: 'gpt-4o-mini',
      models: [],
      capabilities: { text: true, json: true, audioTranscription: true, videoUnderstanding: false, wordTimestamps: true },
      docsNote: 'Any HTTPS OpenAI-compatible provider (OpenRouter, Groq, Together, vLLM).',
    },
  ];

  const DEFAULT_TASK_ROUTES = {
    videoAnalysis: { provider: 'gemini', model: 'gemini-2.5-flash' },
    hookGeneration: { provider: 'anthropic', model: 'claude-sonnet-4-20250514' },
    clipSelection: { provider: 'deepseek', model: 'deepseek-chat' },
    captionGeneration: { provider: 'openai', model: 'gpt-4o-mini' },
    transcription: { provider: 'openai', model: 'whisper-1' },
    assistant: { provider: 'openai', model: 'gpt-4o-mini' },
  };

  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_KEYS)) db.createObjectStore(STORE_KEYS);
        if (!db.objectStoreNames.contains(STORE_VAULT)) db.createObjectStore(STORE_VAULT);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open vault DB'));
    });
    return dbPromise;
  }

  async function idbGet(storeName, key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbPut(storeName, key, val) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).put(val, key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbDelete(storeName, key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).delete(key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }

  async function getOrCreateAesKey() {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error('Web Crypto API is required for encrypted key storage (use HTTPS or localhost).');
    }
    let key = await idbGet(STORE_KEYS, 'master_aes_gcm');
    if (!key) {
      key = await window.crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false, // non-extractable
        ['encrypt', 'decrypt']
      );
      await idbPut(STORE_KEYS, 'master_aes_gcm', key);
    }
    return key;
  }

  async function encryptString(plaintext) {
    const key = await getOrCreateAesKey();
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(String(plaintext));
    const cipherBuf = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
    return {
      iv: Array.from(iv),
      data: Array.from(new Uint8Array(cipherBuf)),
    };
  }

  async function decryptString(record) {
    if (!record || !Array.isArray(record.iv) || !Array.isArray(record.data)) return '';
    const key = await getOrCreateAesKey();
    const iv = new Uint8Array(record.iv);
    const data = new Uint8Array(record.data);
    const plainBuf = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
    return new TextDecoder().decode(plainBuf);
  }

  function maskKey(k) {
    const s = String(k || '').trim();
    if (!s) return '';
    if (s.length <= 8) return '••••••••';
    return `${s.slice(0, 4)}••••${s.slice(-4)}`;
  }

  function loadMeta() {
    try {
      const parsed = JSON.parse(localStorage.getItem(META_STORAGE_KEY) || '{}');
      return {
        defaultProvider: parsed.defaultProvider || 'openai',
        defaultModel: parsed.defaultModel || 'gpt-4o-mini',
        providers: parsed.providers || {},
        taskRoutes: { ...DEFAULT_TASK_ROUTES, ...(parsed.taskRoutes || {}) },
      };
    } catch (_) {
      return {
        defaultProvider: 'openai',
        defaultModel: 'gpt-4o-mini',
        providers: {},
        taskRoutes: { ...DEFAULT_TASK_ROUTES },
      };
    }
  }

  function saveMeta(meta) {
    localStorage.setItem(META_STORAGE_KEY, JSON.stringify(meta));
  }

  function getCatalog() {
    return DEFAULT_PROVIDERS.map((p) => ({ ...p, models: p.models.slice(), capabilities: { ...p.capabilities } }));
  }

  async function saveProviderCredential({ providerId, apiKey, model, baseUrl }) {
    const id = String(providerId || '').toLowerCase().trim();
    const catalog = DEFAULT_PROVIDERS.find((p) => p.id === id);
    if (!catalog) throw new Error(`Unsupported provider: ${providerId}`);

    const cleanKey = String(apiKey || '').trim();
    if (cleanKey) {
      const encrypted = await encryptString(cleanKey);
      await idbPut(STORE_VAULT, `cred_${id}`, encrypted);
    }

    const meta = loadMeta();
    const prev = meta.providers[id] || {};
    meta.providers[id] = {
      id,
      name: catalog.name,
      hasKey: Boolean(cleanKey || prev.hasKey),
      maskedKey: cleanKey ? maskKey(cleanKey) : (prev.maskedKey || ''),
      model: String(model || prev.model || catalog.defaultModel).trim(),
      baseUrl: id === 'custom' ? String(baseUrl || prev.baseUrl || '').trim() : '',
      status: prev.status || 'saved',
      lastCheckedAt: prev.lastCheckedAt || null,
      lastMessage: prev.lastMessage || 'Key encrypted locally. Click Test Connection to verify.',
      lastUsage: prev.lastUsage || null,
      updatedAt: Date.now(),
    };
    saveMeta(meta);
    return meta.providers[id];
  }

  async function getDecryptedApiKey(providerId) {
    const id = String(providerId || '').toLowerCase().trim();
    try {
      const enc = await idbGet(STORE_VAULT, `cred_${id}`);
      if (!enc) return '';
      return await decryptString(enc);
    } catch (_) {
      return '';
    }
  }

  async function removeProviderCredential(providerId) {
    const id = String(providerId || '').toLowerCase().trim();
    try { await idbDelete(STORE_VAULT, `cred_${id}`); } catch (_) {}
    const meta = loadMeta();
    delete meta.providers[id];
    saveMeta(meta);
    return true;
  }

  function setDefaultModelConfig(providerId, model) {
    const meta = loadMeta();
    meta.defaultProvider = String(providerId || 'openai');
    meta.defaultModel = String(model || 'gpt-4o-mini');
    saveMeta(meta);
    return meta;
  }

  function setTaskRoute(taskKey, providerId, model) {
    const meta = loadMeta();
    meta.taskRoutes[taskKey] = {
      provider: String(providerId || meta.defaultProvider),
      model: String(model || meta.defaultModel),
    };
    saveMeta(meta);
    return meta.taskRoutes[taskKey];
  }

  async function resolveTaskCredentials(taskKey) {
    const meta = loadMeta();
    const route = meta.taskRoutes[taskKey] || { provider: meta.defaultProvider, model: meta.defaultModel };
    let providerId = route.provider;
    let model = route.model;
    let apiKey = await getDecryptedApiKey(providerId);

    // Fallback to default provider or any configured provider if chosen task provider has no key yet
    if (!apiKey) {
      const defKey = await getDecryptedApiKey(meta.defaultProvider);
      if (defKey) {
        providerId = meta.defaultProvider;
        model = meta.defaultModel;
        apiKey = defKey;
      } else {
        for (const p of Object.values(meta.providers)) {
          if (p && p.hasKey) {
            const candidate = await getDecryptedApiKey(p.id);
            if (candidate) {
              providerId = p.id;
              model = p.model || DEFAULT_PROVIDERS.find((c) => c.id === p.id)?.defaultModel || '';
              apiKey = candidate;
              break;
            }
          }
        }
      }
    }

    const providerMeta = meta.providers[providerId] || {};
    return {
      provider: providerId,
      model: model || providerMeta.model || DEFAULT_PROVIDERS.find((c) => c.id === providerId)?.defaultModel || '',
      baseUrl: providerMeta.baseUrl || '',
      apiKey,
      hasKey: Boolean(apiKey),
    };
  }

  async function testConnection(providerId) {
    const meta = loadMeta();
    const p = meta.providers[providerId];
    const apiKey = await getDecryptedApiKey(providerId);
    if (!apiKey) throw new Error('No API key saved for this provider.');

    const resp = await fetch('/api/v1/ai/test', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AI-Api-Key': apiKey,
      },
      body: JSON.stringify({
        provider: providerId,
        model: p?.model || DEFAULT_PROVIDERS.find((c) => c.id === providerId)?.defaultModel,
        baseUrl: p?.baseUrl || '',
      }),
    });
    const data = await resp.json().catch(() => ({ ok: false, error: `HTTP ${resp.status}` }));

    meta.providers[providerId] = {
      ...(meta.providers[providerId] || { id: providerId, hasKey: true }),
      status: data.ok ? 'connected' : 'error',
      lastCheckedAt: Date.now(),
      lastMessage: data.ok ? data.message : (data.error || 'Connection test failed'),
      lastUsage: data.usage || meta.providers[providerId]?.lastUsage || null,
    };
    saveMeta(meta);

    if (!data.ok) throw new Error(data.error || 'Connection test failed');
    return data;
  }

  async function runTaskCompletion(taskKey, { systemPrompt, userPrompt, jsonMode = true, temperature = 0.4, maxTokens = 2048, extra = {} }) {
    const creds = await resolveTaskCredentials(taskKey);
    if (!creds.hasKey) {
      return { ok: false, missingKey: true, error: 'No BYOK AI API key configured. Add one in /settings/ai.' };
    }
    const resp = await fetch('/api/v1/ai/complete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AI-Api-Key': creds.apiKey,
      },
      body: JSON.stringify({
        provider: creds.provider,
        model: creds.model,
        baseUrl: creds.baseUrl,
        task: taskKey,
        systemPrompt,
        userPrompt,
        jsonMode,
        temperature,
        maxTokens,
        ...extra,
      }),
    });
    const data = await resp.json().catch(() => ({ ok: false, error: `HTTP ${resp.status}` }));
    if (data.ok && data.usage) {
      const meta = loadMeta();
      if (meta.providers[creds.provider]) {
        meta.providers[creds.provider].lastUsage = data.usage;
        meta.providers[creds.provider].status = 'connected';
        saveMeta(meta);
      }
    }
    return data;
  }

  async function transcribeAudioBlob(blob, { filename = 'audio.m4a', language = '' } = {}) {
    const creds = await resolveTaskCredentials('transcription');
    if (!creds.hasKey) {
      return { ok: false, missingKey: true, error: 'Configure an OpenAI, Gemini, or Custom Whisper key in /settings/ai to run AI transcription.' };
    }
    const headers = {
      'Content-Type': blob.type || 'audio/mp4',
      'X-AI-Api-Key': creds.apiKey,
      'X-AI-Provider': creds.provider,
      'X-AI-Model': creds.model || (creds.provider === 'gemini' ? 'gemini-2.5-flash' : 'whisper-1'),
      'X-File-Name': filename,
    };
    if (creds.baseUrl) headers['X-AI-Base-Url'] = creds.baseUrl;
    if (language) headers['X-AI-Language'] = language;

    const resp = await fetch('/api/v1/ai/transcribe', {
      method: 'POST',
      headers,
      body: blob,
    });
    return await resp.json().catch(() => ({ ok: false, error: `HTTP ${resp.status}` }));
  }

  async function hasAnyConfiguredKey() {
    const meta = loadMeta();
    return Object.values(meta.providers).some((p) => p && p.hasKey);
  }

  return {
    getCatalog,
    loadMeta,
    saveProviderCredential,
    removeProviderCredential,
    setDefaultModelConfig,
    setTaskRoute,
    resolveTaskCredentials,
    testConnection,
    runTaskCompletion,
    transcribeAudioBlob,
    hasAnyConfiguredKey,
    maskKey,
  };
})();
