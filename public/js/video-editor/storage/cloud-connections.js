'use strict';

/**
 * MDY Video Editor Pro — Centralized Cloud Storage & Remote Media Connections
 * Supports:
 *  1. Google Drive (Official OAuth 2.0 PKCE/Token + Drive API v3)
 *  2. Microsoft OneDrive (Official Microsoft Identity OAuth 2.0 PKCE + Graph API)
 *  3. FTP / SFTP (User-controlled Companion Bridge / Ephemeral TLS Gateway; prefers SFTP)
 *  4. Compatible MCP Servers (JSON-RPC 2.0 capability discovery + user-authorized resource reads)
 *
 * Security Rules:
 *  - Uses strictly the user's own accounts and configurations.
 *  - OAuth tokens and FTP/SFTP/MCP secrets live ONLY in volatile session memory (never in .mdes, URLs, or logs).
 *  - Treats all remote server/MCP responses as untrusted data (no dynamic code execution).
 */
const _ccScope = typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : {});

_ccScope.MDY_CLOUD_CONNECTIONS = (function () {
  const SAFE_META_KEY = 'mdy_ve_connection_profiles_v1'; // Stores ONLY non-secret metadata (never tokens/passwords!)

  // Volatile in-memory session state (tokens & passwords cleared on page close or disconnect)
  const sessions = {
    gdrive: {
      connected: false,
      status: 'disconnected', // 'disconnected' | 'connected' | 'expired' | 'error'
      clientId: '',
      accountEmail: '',
      accountName: '',
      scopes: [],
      accessToken: null,
      expiresAt: 0,
      capabilities: ['browse', 'search', 'download', 'save_project'],
    },
    onedrive: {
      connected: false,
      status: 'disconnected',
      clientId: '',
      accountEmail: '',
      accountName: '',
      scopes: [],
      accessToken: null,
      expiresAt: 0,
      capabilities: ['browse', 'search', 'download', 'save_project'],
    },
    ftp: {
      connected: false,
      status: 'disconnected',
      protocol: 'sftp', // 'sftp' (preferred) | 'ftps' | 'ftp'
      host: '',
      port: 22,
      username: '',
      password: '',     // volatile memory only
      remoteDir: '/',
      gatewayUrl: '',   // e.g. user local companion bridge or '/api/v1/editor/ftp'
      capabilities: [],
    },
    mcp: {
      // Map of serverId -> config & discovered state
      servers: new Map(),
    },
  };

  let oauthServerConfigCache = null;

  async function loadPublicOAuthConfig() {
    if (oauthServerConfigCache) return oauthServerConfigCache;
    if (typeof fetch === 'function') {
      try {
        const res = await fetch('/api/v1/editor/oauth/config');
        if (res.ok) {
          oauthServerConfigCache = await res.json();
          if (oauthServerConfigCache.googleClientId && !sessions.gdrive.clientId) {
            sessions.gdrive.clientId = oauthServerConfigCache.googleClientId;
          }
          if (oauthServerConfigCache.onedriveClientId && !sessions.onedrive.clientId) {
            sessions.onedrive.clientId = oauthServerConfigCache.onedriveClientId;
          }
          return oauthServerConfigCache;
        }
      } catch (_) {}
    }
    return { googleClientId: '', onedriveClientId: '' };
  }

  function saveNonSecretProfiles() {
    if (typeof localStorage === 'undefined') return;
    try {
      const safe = {
        gdriveClientId: sessions.gdrive.clientId || '',
        onedriveClientId: sessions.onedrive.clientId || '',
        ftp: {
          protocol: sessions.ftp.protocol,
          host: sessions.ftp.host,
          port: sessions.ftp.port,
          username: sessions.ftp.username,
          remoteDir: sessions.ftp.remoteDir,
          gatewayUrl: sessions.ftp.gatewayUrl,
        },
        mcpServers: Array.from(sessions.mcp.servers.values()).map(s => ({
          id: s.id,
          name: s.name,
          endpoint: s.endpoint,
          transport: s.transport,
          authMethod: s.authMethod,
        })),
      };
      localStorage.setItem(SAFE_META_KEY, JSON.stringify(safe));
    } catch (_) {}
  }

  function restoreNonSecretProfiles() {
    if (typeof localStorage === 'undefined') return;
    try {
      const raw = JSON.parse(localStorage.getItem(SAFE_META_KEY) || '{}');
      if (raw.gdriveClientId) sessions.gdrive.clientId = raw.gdriveClientId;
      if (raw.onedriveClientId) sessions.onedrive.clientId = raw.onedriveClientId;
      if (raw.ftp) {
        Object.assign(sessions.ftp, {
          protocol: raw.ftp.protocol || 'sftp',
          host: raw.ftp.host || '',
          port: raw.ftp.port || 22,
          username: raw.ftp.username || '',
          remoteDir: raw.ftp.remoteDir || '/',
          gatewayUrl: raw.ftp.gatewayUrl || '',
        });
      }
      if (Array.isArray(raw.mcpServers)) {
        raw.mcpServers.forEach((srv) => {
          if (srv && srv.id && srv.endpoint) {
            sessions.mcp.servers.set(srv.id, {
              ...srv,
              connected: false,
              status: 'disconnected',
              authToken: '', // Never restored from storage
              capabilities: {},
              grantedPermissions: [],
              resources: [],
              tools: [],
            });
          }
        });
      }
    } catch (_) {}
  }

  // PKCE Utilities
  function generateRandomString(len = 64) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
    const arr = new Uint8Array(len);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(arr);
    } else {
      for (let i = 0; i < len; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(arr, b => chars[b % chars.length]).join('');
  }

  async function sha256Base64Url(plain) {
    const encoder = new TextEncoder();
    const data = encoder.encode(plain);
    const hash = await crypto.subtle.digest('SHA-256', data);
    const bytes = new Uint8Array(hash);
    let str = '';
    for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
    return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function openOAuthPopup(authUrl, stateToken, timeoutMs = 120000) {
    return new Promise((resolve, reject) => {
      if (typeof window === 'undefined') {
        return reject(new Error('OAuth popup requires a browser window.'));
      }
      const w = 520, h = 640;
      const left = Math.round(window.screenX + (window.outerWidth - w) / 2);
      const top = Math.round(window.screenY + (window.outerHeight - h) / 2);
      const popup = window.open(authUrl, 'mdy_oauth_popup', `width=${w},height=${h},left=${left},top=${top}`);
      if (!popup) {
        return reject(new Error('Popup blocked by browser. Please allow popups to sign in with your account.'));
      }

      const timer = setTimeout(() => {
        cleanup();
        try { popup.close(); } catch (_) {}
        reject(new Error('Authorization timed out.'));
      }, timeoutMs);

      const pollClosed = setInterval(() => {
        try {
          if (popup.closed) {
            cleanup();
            reject(new Error('Sign-in window was closed before completing authorization.'));
            return;
          }
          // Check same-origin redirect hash or search params
          if (popup.location && popup.location.origin === window.location.origin) {
            const hash = new URLSearchParams((popup.location.hash || '').replace(/^#/, ''));
            const query = new URLSearchParams(popup.location.search || '');
            const respState = hash.get('state') || query.get('state');
            if (respState && respState === stateToken) {
              const err = hash.get('error') || query.get('error');
              if (err) {
                cleanup();
                popup.close();
                reject(new Error(`OAuth denied: ${err}`));
                return;
              }
              const accessToken = hash.get('access_token');
              const code = query.get('code');
              const expiresIn = Number(hash.get('expires_in') || 3600);
              const scope = hash.get('scope') || query.get('scope') || '';
              cleanup();
              popup.close();
              resolve({ accessToken, code, expiresIn, scope });
            }
          }
        } catch (_) {
          // Cross-origin while user is still on accounts.google.com or login.microsoftonline.com
        }
      }, 350);

      function cleanup() {
        clearTimeout(timer);
        clearInterval(pollClosed);
      }
    });
  }

  // ========================================================================
  // 1. GOOGLE DRIVE (Official Google OAuth 2.0 + Drive API v3)
  // ========================================================================
  async function connectGoogleDrive(options = {}) {
    await loadPublicOAuthConfig();
    const clientId = (options.clientId || sessions.gdrive.clientId || '').trim();
    if (!clientId) {
      throw new Error('Google OAuth Client ID is required. Enter your Google Cloud Web OAuth Client ID or configure GOOGLE_OAUTH_CLIENT_ID on the server.');
    }
    sessions.gdrive.clientId = clientId;
    saveNonSecretProfiles();

    const allowWrite = Boolean(options.allowWrite);
    const scope = allowWrite
      ? 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file openid email profile'
      : 'https://www.googleapis.com/auth/drive.readonly openid email profile';

    const state = generateRandomString(24);
    const redirectUri = `${window.location.origin}/oauth-callback.html`;
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'token',
      scope,
      state,
      include_granted_scopes: 'true',
      prompt: 'consent',
    });

    const res = await openOAuthPopup(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`, state);
    if (!res.accessToken) {
      throw new Error('No access token returned by Google OAuth.');
    }

    sessions.gdrive.accessToken = res.accessToken;
    sessions.gdrive.expiresAt = Date.now() + (res.expiresIn || 3600) * 1000;
    sessions.gdrive.scopes = (res.scope || scope).split(/\s+/).filter(Boolean);
    sessions.gdrive.connected = true;
    sessions.gdrive.status = 'connected';

    // Fetch user identity
    try {
      const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${sessions.gdrive.accessToken}` },
      });
      if (userRes.ok) {
        const u = await userRes.json();
        sessions.gdrive.accountEmail = u.email || '';
        sessions.gdrive.accountName = u.name || u.email || 'Google Account';
      }
    } catch (_) {}

    return getConnectionSummary('gdrive');
  }

  async function listGoogleDriveFiles({ folderId = 'root', query = '' } = {}) {
    if (!sessions.gdrive.connected || !sessions.gdrive.accessToken) {
      throw new Error('Google Drive is not connected.');
    }
    if (Date.now() > sessions.gdrive.expiresAt) {
      sessions.gdrive.status = 'expired';
      sessions.gdrive.connected = false;
      throw new Error('Google Drive session expired. Please reconnect.');
    }

    const qParts = ['trashed = false'];
    if (query) {
      const safeQ = query.replace(/'/g, "\\'");
      qParts.push(`name contains '${safeQ}'`);
    } else {
      qParts.push(`'${folderId.replace(/'/g, '')}' in parents`);
    }

    const params = new URLSearchParams({
      q: qParts.join(' and '),
      pageSize: '40',
      fields: 'files(id,name,mimeType,size,modifiedTime,thumbnailLink,iconLink)',
      orderBy: 'folder,modifiedTime desc',
    });

    const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
      headers: { Authorization: `Bearer ${sessions.gdrive.accessToken}` },
    });

    if (res.status === 401) {
      sessions.gdrive.status = 'expired';
      sessions.gdrive.connected = false;
      throw new Error('Google Drive authorization expired (HTTP 401). Please reconnect.');
    }
    if (!res.ok) {
      throw new Error(`Google Drive API error (HTTP ${res.status})`);
    }
    const data = await res.json();
    return (data.files || []).map(f => ({
      id: f.id,
      name: f.name,
      mimeType: f.mimeType,
      isFolder: f.mimeType === 'application/vnd.google-apps.folder',
      size: Number(f.size || 0),
      modifiedTime: f.modifiedTime,
      thumbnailUrl: f.thumbnailLink || '',
      provider: 'gdrive',
    }));
  }

  async function downloadGoogleDriveFile(fileId) {
    if (!sessions.gdrive.connected || !sessions.gdrive.accessToken) {
      throw new Error('Google Drive is not connected.');
    }
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
      headers: { Authorization: `Bearer ${sessions.gdrive.accessToken}` },
    });
    if (res.status === 401) {
      sessions.gdrive.status = 'expired';
      sessions.gdrive.connected = false;
      throw new Error('Google Drive session expired. Please reconnect.');
    }
    if (res.status === 404) throw new Error('File not found in Google Drive (may have been deleted or moved).');
    if (res.status === 403) throw new Error('Permission denied for this Google Drive file.');
    if (!res.ok) throw new Error(`Failed to download from Google Drive (HTTP ${res.status}).`);
    return await res.blob();
  }

  async function uploadToGoogleDrive(filename, blob, mimeType = 'application/octet-stream') {
    if (!sessions.gdrive.connected || !sessions.gdrive.accessToken) {
      throw new Error('Google Drive is not connected.');
    }
    const meta = { name: filename, mimeType };
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
    form.append('file', blob);

    const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST',
      headers: { Authorization: `Bearer ${sessions.gdrive.accessToken}` },
      body: form,
    });
    if (!res.ok) throw new Error(`Google Drive upload failed (HTTP ${res.status}). Enable write permission when connecting.`);
    return await res.json();
  }

  async function disconnectGoogleDrive() {
    if (sessions.gdrive.accessToken && typeof fetch === 'function') {
      try {
        await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(sessions.gdrive.accessToken)}`, { method: 'POST' });
      } catch (_) {}
    }
    sessions.gdrive.accessToken = null;
    sessions.gdrive.connected = false;
    sessions.gdrive.status = 'disconnected';
    sessions.gdrive.accountEmail = '';
    sessions.gdrive.accountName = '';
    sessions.gdrive.scopes = [];
    return getConnectionSummary('gdrive');
  }

  // ========================================================================
  // 2. MICROSOFT ONEDRIVE (Official Microsoft Identity OAuth 2.0 PKCE + Graph)
  // ========================================================================
  async function connectOneDrive(options = {}) {
    await loadPublicOAuthConfig();
    const clientId = (options.clientId || sessions.onedrive.clientId || '').trim();
    if (!clientId) {
      throw new Error('Microsoft Entra / Azure App Client ID is required. Enter your App Client ID or configure ONEDRIVE_OAUTH_CLIENT_ID on the server.');
    }
    sessions.onedrive.clientId = clientId;
    saveNonSecretProfiles();

    const allowWrite = Boolean(options.allowWrite);
    const scope = allowWrite ? 'User.Read Files.ReadWrite' : 'User.Read Files.Read';
    const state = generateRandomString(24);
    const verifier = generateRandomString(64);
    const challenge = await sha256Base64Url(verifier);
    const redirectUri = `${window.location.origin}/oauth-callback.html`;

    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      response_mode: 'query',
      scope,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    });

    const authRes = await openOAuthPopup(`https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${params.toString()}`, state);
    if (!authRes.code) {
      throw new Error('Authorization code not received from Microsoft Identity.');
    }

    // Exchange authorization code with PKCE code_verifier (no client secret needed for SPA PKCE)
    const tokenBody = new URLSearchParams({
      client_id: clientId,
      scope,
      code: authRes.code,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: verifier,
    });

    const tokenRes = await fetch('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenBody.toString(),
    });
    if (!tokenRes.ok) {
      throw new Error(`OneDrive token exchange failed (HTTP ${tokenRes.status}). Ensure your Azure App registration enables SPA redirect URIs.`);
    }
    const tokenJson = await tokenRes.json();

    sessions.onedrive.accessToken = tokenJson.access_token;
    sessions.onedrive.expiresAt = Date.now() + (Number(tokenJson.expires_in) || 3600) * 1000;
    sessions.onedrive.scopes = (tokenJson.scope || scope).split(/\s+/).filter(Boolean);
    sessions.onedrive.connected = true;
    sessions.onedrive.status = 'connected';

    try {
      const meRes = await fetch('https://graph.microsoft.com/v1.0/me', {
        headers: { Authorization: `Bearer ${sessions.onedrive.accessToken}` },
      });
      if (meRes.ok) {
        const me = await meRes.json();
        sessions.onedrive.accountName = me.displayName || 'OneDrive User';
        sessions.onedrive.accountEmail = me.mail || me.userPrincipalName || '';
      }
    } catch (_) {}

    return getConnectionSummary('onedrive');
  }

  async function listOneDriveFiles({ folderId = 'root', query = '' } = {}) {
    if (!sessions.onedrive.connected || !sessions.onedrive.accessToken) {
      throw new Error('Microsoft OneDrive is not connected.');
    }
    if (Date.now() > sessions.onedrive.expiresAt) {
      sessions.onedrive.status = 'expired';
      sessions.onedrive.connected = false;
      throw new Error('OneDrive session expired. Please reconnect.');
    }

    let endpoint;
    if (query) {
      endpoint = `https://graph.microsoft.com/v1.0/me/drive/root/search(q='${encodeURIComponent(query)}')?$top=40`;
    } else if (folderId === 'root') {
      endpoint = 'https://graph.microsoft.com/v1.0/me/drive/root/children?$top=40';
    } else {
      endpoint = `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(folderId)}/children?$top=40`;
    }

    const res = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${sessions.onedrive.accessToken}` },
    });
    if (res.status === 401) {
      sessions.onedrive.status = 'expired';
      sessions.onedrive.connected = false;
      throw new Error('OneDrive token expired. Please reconnect.');
    }
    if (!res.ok) throw new Error(`OneDrive Graph API error (HTTP ${res.status})`);
    const data = await res.json();
    return (data.value || []).map(item => ({
      id: item.id,
      name: item.name,
      mimeType: item.file?.mimeType || (item.folder ? 'folder' : 'application/octet-stream'),
      isFolder: Boolean(item.folder),
      size: Number(item.size || 0),
      modifiedTime: item.lastModifiedDateTime,
      downloadUrl: item['@microsoft.graph.downloadUrl'] || '',
      provider: 'onedrive',
    }));
  }

  async function downloadOneDriveFile(itemId) {
    if (!sessions.onedrive.connected || !sessions.onedrive.accessToken) {
      throw new Error('OneDrive is not connected.');
    }
    const res = await fetch(`https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(itemId)}/content`, {
      headers: { Authorization: `Bearer ${sessions.onedrive.accessToken}` },
    });
    if (res.status === 401) {
      sessions.onedrive.status = 'expired';
      sessions.onedrive.connected = false;
      throw new Error('OneDrive session expired. Please reconnect.');
    }
    if (res.status === 404) throw new Error('File not found in OneDrive.');
    if (!res.ok) throw new Error(`Failed to download OneDrive file (HTTP ${res.status}).`);
    return await res.blob();
  }

  async function uploadToOneDrive(filename, blob) {
    if (!sessions.onedrive.connected || !sessions.onedrive.accessToken) {
      throw new Error('OneDrive is not connected.');
    }
    const safeName = encodeURIComponent(filename.replace(/[/\\]/g, '_'));
    const res = await fetch(`https://graph.microsoft.com/v1.0/me/drive/root:/${safeName}:/content`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${sessions.onedrive.accessToken}` },
      body: blob,
    });
    if (!res.ok) throw new Error(`OneDrive upload failed (HTTP ${res.status}).`);
    return await res.json();
  }

  function disconnectOneDrive() {
    sessions.onedrive.accessToken = null;
    sessions.onedrive.connected = false;
    sessions.onedrive.status = 'disconnected';
    sessions.onedrive.accountEmail = '';
    sessions.onedrive.accountName = '';
    sessions.onedrive.scopes = [];
    return getConnectionSummary('onedrive');
  }

  // ========================================================================
  // 3. FTP / SFTP (User-Controlled Companion Bridge or Ephemeral TLS Gateway)
  // ========================================================================
  async function connectFtpSftp(config) {
    const protocol = (config.protocol || 'sftp').toLowerCase();
    const host = (config.host || '').trim();
    const port = Number(config.port || (protocol === 'sftp' ? 22 : 21));
    const username = (config.username || '').trim();
    const password = config.password || '';
    const remoteDir = (config.remoteDir || '/').trim() || '/';
    const gatewayUrl = (config.gatewayUrl || '/api/v1/editor/ftp').trim();

    if (!host || !username) {
      throw new Error('Hostname and username are required.');
    }

    sessions.ftp = {
      connected: false,
      status: 'connecting',
      protocol,
      host,
      port,
      username,
      password, // volatile session memory only
      remoteDir,
      gatewayUrl,
      capabilities: [],
    };
    saveNonSecretProfiles();

    const res = await fetch(gatewayUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'list',
        protocol,
        host,
        port,
        username,
        password,
        remoteDir,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      sessions.ftp.status = 'error';
      throw new Error(data.message || `Connection failed (HTTP ${res.status}). Note: Browsers cannot open raw TCP SFTP/FTP sockets directly; use SFTP via your local companion bridge or FTPS/FTP gateway.`);
    }

    sessions.ftp.connected = true;
    sessions.ftp.status = 'connected';
    sessions.ftp.capabilities = data.capabilities || ['browse', 'download'];
    return {
      summary: getConnectionSummary('ftp'),
      files: data.files || [],
    };
  }

  async function listFtpFiles(dir = null) {
    if (!sessions.ftp.connected) throw new Error('FTP/SFTP is not connected.');
    const targetDir = dir || sessions.ftp.remoteDir || '/';
    const res = await fetch(sessions.ftp.gatewayUrl || '/api/v1/editor/ftp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'list',
        protocol: sessions.ftp.protocol,
        host: sessions.ftp.host,
        port: sessions.ftp.port,
        username: sessions.ftp.username,
        password: sessions.ftp.password,
        remoteDir: targetDir,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.message || `Failed to list directory ${targetDir}`);
    }
    sessions.ftp.remoteDir = targetDir;
    return data.files || [];
  }

  async function downloadFtpFile(remotePath) {
    if (!sessions.ftp.connected) throw new Error('FTP/SFTP is not connected.');
    const res = await fetch(sessions.ftp.gatewayUrl || '/api/v1/editor/ftp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'download',
        protocol: sessions.ftp.protocol,
        host: sessions.ftp.host,
        port: sessions.ftp.port,
        username: sessions.ftp.username,
        password: sessions.ftp.password,
        remotePath,
      }),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.message || `Download failed (HTTP ${res.status})`);
    }
    return await res.blob();
  }

  function disconnectFtpSftp() {
    sessions.ftp.password = '';
    sessions.ftp.connected = false;
    sessions.ftp.status = 'disconnected';
    sessions.ftp.capabilities = [];
    return getConnectionSummary('ftp');
  }

  // ========================================================================
  // 4. COMPATIBLE MCP SERVERS (JSON-RPC 2.0 Capability Discovery)
  // ========================================================================
  function validateSafeHttpUrl(urlStr) {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch (_) {
      throw new Error('Invalid MCP endpoint URL.');
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('MCP endpoint must use HTTP or HTTPS.');
    }
    return parsed.toString();
  }

  async function mcpJsonRpcCall(endpoint, authConfig, method, params = {}) {
    const safeUrl = validateSafeHttpUrl(endpoint);
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (authConfig && authConfig.authMethod === 'bearer' && authConfig.authToken) {
      headers.Authorization = `Bearer ${authConfig.authToken}`;
    } else if (authConfig && authConfig.authMethod === 'header' && authConfig.authHeaderName && authConfig.authToken) {
      headers[authConfig.authHeaderName] = authConfig.authToken;
    }

    const body = JSON.stringify({
      jsonrpc: '2.0',
      id: 'mdy_' + Date.now().toString(36),
      method,
      params,
    });

    const res = await fetch(safeUrl, { method: 'POST', headers, body });
    if (res.status === 401 || res.status === 403) {
      throw new Error(`MCP authentication rejected (HTTP ${res.status}). Check your token/permissions.`);
    }
    if (!res.ok) {
      throw new Error(`MCP server HTTP ${res.status}`);
    }
    const data = await res.json();
    if (!data || typeof data !== 'object') {
      throw new Error('Malformed JSON-RPC response from MCP server.');
    }
    if (data.error) {
      throw new Error(String(data.error.message || 'MCP server returned an error.'));
    }
    return data.result;
  }

  async function connectMcpServer(config) {
    const id = config.id || ('mcp_' + Date.now().toString(36));
    const name = String(config.name || 'MCP Server').trim().slice(0, 50);
    const endpoint = validateSafeHttpUrl(config.endpoint);
    const transport = config.transport === 'sse' ? 'sse' : 'streamable-http';
    const authMethod = config.authMethod || 'none';
    const authToken = config.authToken || '';
    const authHeaderName = config.authHeaderName || 'X-API-Key';

    const authConfig = { authMethod, authToken, authHeaderName };

    // Step 1: Official MCP initialize handshake to discover real capabilities
    const initResult = await mcpJsonRpcCall(endpoint, authConfig, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'MDY Video Editor Pro', version: '2.0.0' },
    });

    const caps = (initResult && typeof initResult.capabilities === 'object') ? initResult.capabilities : {};
    let resources = [];
    let tools = [];

    // Only list resources/tools if the server explicitly advertises support
    if (caps.resources) {
      try {
        const resList = await mcpJsonRpcCall(endpoint, authConfig, 'resources/list', {});
        if (resList && Array.isArray(resList.resources)) {
          resources = resList.resources.map(r => ({
            uri: String(r.uri || ''),
            name: String(r.name || r.uri || 'Resource'),
            mimeType: String(r.mimeType || 'application/octet-stream'),
            description: String(r.description || ''),
          }));
        }
      } catch (_) {}
    }

    if (caps.tools) {
      try {
        const toolList = await mcpJsonRpcCall(endpoint, authConfig, 'tools/list', {});
        if (toolList && Array.isArray(toolList.tools)) {
          tools = toolList.tools.map(t => ({
            name: String(t.name || ''),
            description: String(t.description || ''),
          }));
        }
      } catch (_) {}
    }

    const srvState = {
      id,
      name,
      endpoint,
      transport,
      authMethod,
      authHeaderName,
      authToken, // volatile memory only
      connected: true,
      status: 'connected',
      serverInfo: initResult?.serverInfo || { name },
      capabilities: {
        resources: Boolean(caps.resources),
        tools: Boolean(caps.tools),
        prompts: Boolean(caps.prompts),
      },
      resources,
      tools,
      grantedPermissions: Array.isArray(config.grantedPermissions) ? config.grantedPermissions : ['discover'],
    };

    sessions.mcp.servers.set(id, srvState);
    saveNonSecretProfiles();
    return {
      ...srvState,
      authToken: undefined, // never return token in summaries
    };
  }

  /**
   * Reads a single MCP resource ONLY after explicit user authorization.
   */
  async function readMcpResource(serverId, resourceUri, userAuthorized = false) {
    const confirmed = (typeof userAuthorized === 'object' && userAuthorized !== null)
      ? Boolean(userAuthorized.userAuthorized || userAuthorized.userConfirmed)
      : Boolean(userAuthorized);
    if (!confirmed) {
      throw new Error('Explicit user authorization is required before reading an MCP resource.');
    }
    const srv = sessions.mcp.servers.get(serverId);
    if (!srv || !srv.connected) throw new Error('MCP server is not connected.');
    if (!srv.capabilities.resources) throw new Error('This MCP server does not support reading resources.');

    const result = await mcpJsonRpcCall(srv.endpoint, srv, 'resources/read', { uri: resourceUri });
    const contents = Array.isArray(result?.contents) ? result.contents : [];
    if (contents.length === 0) throw new Error('MCP resource returned empty contents.');

    const first = contents[0];
    if (first.blob) {
      const binStr = atob(first.blob);
      const u8 = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) u8[i] = binStr.charCodeAt(i);
      return new Blob([u8], { type: first.mimeType || 'application/octet-stream' });
    }
    if (typeof first.text === 'string') {
      return new Blob([first.text], { type: first.mimeType || 'text/plain' });
    }
    throw new Error('Unsupported MCP resource content payload.');
  }

  function disconnectMcpServer(serverId) {
    const srv = sessions.mcp.servers.get(serverId);
    if (srv) {
      srv.authToken = '';
      srv.connected = false;
      srv.status = 'disconnected';
      srv.resources = [];
      srv.tools = [];
    }
    saveNonSecretProfiles();
  }

  function removeMcpServer(serverId) {
    sessions.mcp.servers.delete(serverId);
    saveNonSecretProfiles();
  }

  // ========================================================================
  // CENTRALIZED STATUS SUMMARIES (Token-Free)
  // ========================================================================
  function getConnectionSummary(provider) {
    if (provider === 'gdrive') {
      const g = sessions.gdrive;
      return {
        provider: 'gdrive',
        label: 'Google Drive',
        connected: g.connected,
        status: g.status,
        identity: g.accountEmail || g.accountName || 'Not signed in',
        scopes: [...g.scopes],
        capabilities: g.capabilities,
        clientId: g.clientId,
      };
    }
    if (provider === 'onedrive') {
      const o = sessions.onedrive;
      return {
        provider: 'onedrive',
        label: 'Microsoft OneDrive',
        connected: o.connected,
        status: o.status,
        identity: o.accountEmail || o.accountName || 'Not signed in',
        scopes: [...o.scopes],
        capabilities: o.capabilities,
        clientId: o.clientId,
      };
    }
    if (provider === 'ftp') {
      const f = sessions.ftp;
      return {
        provider: 'ftp',
        label: `${(f.protocol || 'sftp').toUpperCase()} Remote Storage`,
        connected: f.connected,
        status: f.status,
        identity: f.host ? `${f.username}@${f.host}:${f.port}` : 'Not configured',
        protocol: f.protocol,
        host: f.host,
        port: f.port,
        username: f.username,
        remoteDir: f.remoteDir,
        gatewayUrl: f.gatewayUrl,
        capabilities: f.capabilities,
      };
    }
    return null;
  }

  function getAllConnectionSummaries() {
    return {
      gdrive: getConnectionSummary('gdrive'),
      onedrive: getConnectionSummary('onedrive'),
      ftp: getConnectionSummary('ftp'),
      mcp: Array.from(sessions.mcp.servers.values()).map(s => ({
        id: s.id,
        name: s.name,
        endpoint: s.endpoint,
        transport: s.transport,
        authMethod: s.authMethod,
        connected: s.connected,
        status: s.status,
        serverInfo: s.serverInfo,
        capabilities: s.capabilities,
        resourcesCount: (s.resources || []).length,
        toolsCount: (s.tools || []).length,
        resources: s.resources || [],
        tools: s.tools || [],
      })),
    };
  }

  // Initialize persisted non-secret connection profiles
  restoreNonSecretProfiles();

  return {
    loadPublicOAuthConfig,
    connectGoogleDrive,
    listGoogleDriveFiles,
    downloadGoogleDriveFile,
    uploadToGoogleDrive,
    disconnectGoogleDrive,
    connectOneDrive,
    listOneDriveFiles,
    downloadOneDriveFile,
    uploadToOneDrive,
    disconnectOneDrive,
    connectFtpSftp,
    listFtpFiles,
    downloadFtpFile,
    disconnectFtpSftp,
    connectMcpServer,
    readMcpResource,
    disconnectMcpServer,
    removeMcpServer,
    getConnectionSummary,
    getAllConnectionSummaries,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = _ccScope.MDY_CLOUD_CONNECTIONS;
}
