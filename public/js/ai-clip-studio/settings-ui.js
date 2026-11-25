'use strict';

/**
 * MDY.WEB.ID — Dedicated AI Provider & Model Settings Page (/settings/ai)
 *
 * Bring Your Own API Key (BYOK):
 *  - Add, update, test, and securely remove API keys for Google Gemini, OpenAI,
 *    Anthropic Claude, DeepSeek, and Custom OpenAI-Compatible endpoints.
 *  - Configure default model and independent per-task provider/model routing.
 *  - Text-based provider identification + generic Lucide-style icons (zero AI logos).
 */
window.MDY_AI_SETTINGS_UI = (function () {
  const TASKS = [
    { key: 'videoAnalysis', label: 'Video & Content Analysis', desc: 'Scene context, topic structure, and spoken summary.' },
    { key: 'hookGeneration', label: 'Auto Hook Generation', desc: '7-category opening hooks grounded in your transcript.' },
    { key: 'clipSelection', label: 'Auto Clip & Highlight Detection', desc: 'Semantic highlight boundaries & confidence scoring.' },
    { key: 'captionGeneration', label: 'Caption & Title Copywriting', desc: 'Short-form titles, descriptions, and subtitle polish.' },
    { key: 'transcription', label: 'Speech-to-Text Transcription', desc: 'Audio transcription (OpenAI Whisper, Gemini, or Custom Whisper).' },
    { key: 'assistant', label: 'AI Editing Assistant', desc: 'Natural-language timeline instructions & pacing proposals.' },
  ];

  let initialized = false;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(msg, type = 'info') {
    if (window.MDY_STUDIO && typeof window.MDY_STUDIO.showToast === 'function') {
      window.MDY_STUDIO.showToast(msg, type);
    }
  }

  function icon(pathD, size = 16) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${pathD}</svg>`;
  }

  const ICONS = {
    key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="2" y1="14" x2="6" y2="14"/><line x1="10" y1="8" x2="14" y2="8"/><line x1="18" y1="16" x2="22" y2="16"/>',
    cpu: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/><line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/><line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
    arrowLeft: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
  };

  function render() {
    const container = document.getElementById('aiSettingsRoot');
    const vault = window.MDY_AI_VAULT;
    if (!container || !vault) return;

    const catalog = vault.getCatalog();
    const meta = vault.loadMeta();
    const configuredList = Object.values(meta.providers || {}).filter((p) => p && p.hasKey);

    container.innerHTML = `
      <div class="wc-page-header">
        <div>
          <div class="wc-eyebrow">${icon(ICONS.key, 13)}<span>Bring Your Own API Key (BYOK)</span></div>
          <h1 class="wc-page-title">AI Provider Configuration</h1>
          <p class="wc-page-subtitle">Connect your own AI provider credentials, verify connectivity, and assign independent models for analysis, hooks, clip selection, and subtitles.</p>
        </div>
        <div class="wc-header-actions">
          <a href="/ai-clip-studio" data-route="/ai-clip-studio" class="wc-btn-watercolor">${icon(ICONS.arrowLeft, 15)}<span>Back to AI Clip Studio</span></a>
        </div>
      </div>

      <div class="wc-byok-banner" role="note">
        <div style="flex-shrink:0;margin-top:2px;">${icon(ICONS.shield, 18)}</div>
        <div>
          <strong>Zero MDY AI Billing &amp; Local AES-GCM Encryption:</strong>
          You connect and pay your own AI provider account directly. MDY never charges AI API fees, never persists keys on our servers, and never logs credentials. Keys are encrypted locally in your browser using Web Crypto AES-GCM 256-bit.
        </div>
      </div>

      <div class="wc-grid-2">
        <!-- ADD / UPDATE PROVIDER CARD -->
        <section class="wc-card">
          <h2 class="wc-card-title">${icon(ICONS.key, 17)}<span>Add or Update Provider Credential</span></h2>

          <div class="wc-field">
            <label for="aiCfgProvider">AI Provider</label>
            <select id="aiCfgProvider" class="wc-select">
              ${catalog.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}
            </select>
            <div id="aiCfgProviderNote" style="font-size:0.76rem;color:var(--wc-text-secondary);margin-top:2px;"></div>
          </div>

          <div class="wc-field" id="aiCfgBaseUrlWrap" style="display:none;">
            <label for="aiCfgBaseUrl">Custom HTTPS Base URL (OpenAI-Compatible)</label>
            <input type="url" id="aiCfgBaseUrl" class="wc-input" placeholder="https://api.example.com/v1" autocomplete="off" />
            <div style="font-size:0.73rem;color:var(--wc-text-secondary);">Must use HTTPS. Localhost and private network IPs are blocked for SSRF protection.</div>
          </div>

          <div class="wc-field">
            <label for="aiCfgModelSelect">Model</label>
            <select id="aiCfgModelSelect" class="wc-select"></select>
            <input type="text" id="aiCfgCustomModel" class="wc-input" style="margin-top:6px;" placeholder="Or type a specific model ID (e.g. gpt-4o-mini, gemini-2.5-flash)" />
          </div>

          <div class="wc-field">
            <label for="aiCfgApiKey">API Key (Encrypted locally before saving)</label>
            <input type="password" id="aiCfgApiKey" class="wc-input" placeholder="Paste your provider API key..." autocomplete="new-password" />
          </div>

          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px;">
            <button type="button" class="wc-btn-primary" id="aiCfgSaveBtn" style="padding:9px 16px;font-size:0.86rem;">Save Encrypted Key</button>
            <button type="button" class="wc-btn-secondary" id="aiCfgSaveTestBtn" style="padding:9px 14px;font-size:0.86rem;">Save &amp; Test Connection</button>
          </div>
          <div id="aiCfgFormFeedback" style="margin-top:10px;font-size:0.8rem;color:var(--wc-text-secondary);"></div>
        </section>

        <!-- CONNECTED PROVIDERS LIST -->
        <section class="wc-card">
          <h2 class="wc-card-title">${icon(ICONS.cpu, 17)}<span>Configured Providers (${configuredList.length})</span></h2>
          <div class="ai-provider-list" id="aiConfiguredProvidersList">
            ${configuredList.length === 0 ? `
              <div style="padding:20px;border-radius:12px;border:1px dashed var(--wc-border-strong);text-align:center;color:var(--wc-text-secondary);font-size:0.84rem;">
                No API keys configured yet. Add Google Gemini, OpenAI, Anthropic Claude, DeepSeek, or a Custom OpenAI-compatible provider on the left.
              </div>
            ` : configuredList.map((p) => {
              const statusClass = p.status === 'connected' ? 'connected' : p.status === 'error' ? 'error' : 'pending';
              const statusLabel = p.status === 'connected' ? 'Connected' : p.status === 'error' ? 'Error' : 'Saved';
              const usageStr = p.lastUsage
                ? `Last usage: ${p.lastUsage.totalTokens || 0} tokens (${p.lastUsage.promptTokens || 0} in / ${p.lastUsage.completionTokens || 0} out)`
                : '';
              return `
                <div class="ai-provider-row" data-provider-row="${esc(p.id)}">
                  <div class="ai-provider-meta">
                    <div class="ai-provider-name">
                      <span>${esc(p.name)}</span>
                      <span class="wc-status-badge ${statusClass}">${statusLabel}</span>
                    </div>
                    <div class="ai-provider-detail">Key: ${esc(p.maskedKey || '••••••••')} • Model: ${esc(p.model || '-')}</div>
                    ${p.baseUrl ? `<div class="ai-provider-detail">Endpoint: ${esc(p.baseUrl)}</div>` : ''}
                    <div style="font-size:0.75rem;color:var(--wc-text-secondary);margin-top:2px;">${esc(p.lastMessage || '')}</div>
                    ${usageStr ? `<div style="font-size:0.73rem;color:var(--wc-text-secondary);">${esc(usageStr)}</div>` : ''}
                  </div>
                  <div class="ai-provider-actions">
                    <button type="button" class="wc-btn-secondary ai-btn-test" data-pid="${esc(p.id)}" style="padding:6px 11px;font-size:0.78rem;">Test</button>
                    <button type="button" class="wc-btn-secondary ai-btn-edit" data-pid="${esc(p.id)}" style="padding:6px 11px;font-size:0.78rem;">Edit</button>
                    <button type="button" class="wc-btn-danger ai-btn-remove" data-pid="${esc(p.id)}" style="padding:6px 10px;font-size:0.78rem;">Remove</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>
      </div>

      <!-- DEFAULT MODEL & PER-TASK MODEL ROUTING -->
      <section class="wc-card" style="margin-top:16px;">
        <h2 class="wc-card-title">${icon(ICONS.sliders, 17)}<span>Default Model &amp; Independent Per-Task Model Assignment</span></h2>
        <p style="font-size:0.83rem;color:var(--wc-text-secondary);margin-bottom:14px;">
          Assign different AI providers and models for each creative workflow step (for example: Gemini for video analysis, Claude for hooks, DeepSeek for clip selection, OpenAI for captions/Whisper).
        </p>

        <div class="wc-grid-2" style="padding:12px 14px;border-radius:12px;background:var(--wc-surface-soft);border:1px solid var(--wc-border);margin-bottom:14px;">
          <div class="wc-field" style="margin-bottom:0;">
            <label for="aiDefaultProvider">Default Fallback Provider</label>
            <select id="aiDefaultProvider" class="wc-select">
              ${catalog.map((p) => `<option value="${esc(p.id)}" ${meta.defaultProvider === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
            </select>
          </div>
          <div class="wc-field" style="margin-bottom:0;">
            <label for="aiDefaultModel">Default Fallback Model</label>
            <input type="text" id="aiDefaultModel" class="wc-input" value="${esc(meta.defaultModel || 'gpt-4o-mini')}" />
          </div>
        </div>

        <div class="wc-grid-2" id="aiTaskRoutesGrid">
          ${TASKS.map((t) => {
            const cur = (meta.taskRoutes && meta.taskRoutes[t.key]) || { provider: meta.defaultProvider, model: meta.defaultModel };
            return `
              <div style="padding:12px 14px;border-radius:12px;border:1px solid var(--wc-border);background:var(--wc-surface-soft);">
                <div style="font-size:0.88rem;font-weight:700;color:var(--wc-text-primary);">${esc(t.label)}</div>
                <div style="font-size:0.76rem;color:var(--wc-text-secondary);margin-bottom:8px;">${esc(t.desc)}</div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                  <select class="wc-select ai-task-provider" data-task="${esc(t.key)}">
                    ${catalog.map((p) => `<option value="${esc(p.id)}" ${cur.provider === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
                  </select>
                  <input type="text" class="wc-input ai-task-model" data-task="${esc(t.key)}" value="${esc(cur.model || '')}" placeholder="Model ID" />
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <div style="margin-top:14px;display:flex;justify-content:flex-end;">
          <button type="button" class="wc-btn-primary" id="aiSaveRoutingBtn" style="padding:9px 18px;font-size:0.86rem;">Save Task Model Assignments</button>
        </div>
      </section>
    `;

    bindEvents(catalog, meta);
  }

  function bindEvents(catalog, meta) {
    const vault = window.MDY_AI_VAULT;
    const provSel = document.getElementById('aiCfgProvider');
    const modelSel = document.getElementById('aiCfgModelSelect');
    const customModelInp = document.getElementById('aiCfgCustomModel');
    const baseUrlWrap = document.getElementById('aiCfgBaseUrlWrap');
    const baseUrlInp = document.getElementById('aiCfgBaseUrl');
    const apiKeyInp = document.getElementById('aiCfgApiKey');
    const noteEl = document.getElementById('aiCfgProviderNote');
    const feedback = document.getElementById('aiCfgFormFeedback');

    const syncProviderForm = () => {
      const pid = provSel?.value || 'gemini';
      const entry = catalog.find((c) => c.id === pid) || catalog[0];
      const saved = (meta.providers || {})[pid] || {};
      if (noteEl) noteEl.textContent = entry.docsNote || '';
      if (baseUrlWrap) baseUrlWrap.style.display = pid === 'custom' ? 'flex' : 'none';
      if (baseUrlInp) baseUrlInp.value = saved.baseUrl || '';

      if (modelSel) {
        if (entry.models.length > 0) {
          modelSel.style.display = 'block';
          modelSel.innerHTML = entry.models.map((m) => `<option value="${esc(m)}" ${(saved.model || entry.defaultModel) === m ? 'selected' : ''}>${esc(m)}</option>`).join('');
        } else {
          modelSel.style.display = 'none';
          modelSel.innerHTML = '';
        }
      }
      if (customModelInp) {
        customModelInp.value = saved.model || entry.defaultModel || '';
      }
      if (apiKeyInp) apiKeyInp.value = '';
    };

    provSel?.addEventListener('change', syncProviderForm);
    modelSel?.addEventListener('change', () => {
      if (customModelInp && modelSel.value) customModelInp.value = modelSel.value;
    });
    syncProviderForm();

    const handleSave = async (runTest) => {
      const providerId = provSel.value;
      const model = (customModelInp.value || modelSel.value || '').trim();
      const baseUrl = (baseUrlInp?.value || '').trim();
      const apiKey = (apiKeyInp.value || '').trim();
      const existing = (meta.providers || {})[providerId];

      if (!apiKey && !existing?.hasKey) {
        if (feedback) feedback.textContent = 'Please enter an API key.';
        return;
      }
      if (providerId === 'custom' && !baseUrl) {
        if (feedback) feedback.textContent = 'Custom provider requires an HTTPS Base URL.';
        return;
      }

      try {
        if (feedback) feedback.textContent = 'Encrypting key locally with AES-GCM...';
        await vault.saveProviderCredential({ providerId, apiKey, model, baseUrl });
        if (runTest) {
          if (feedback) feedback.textContent = 'Testing provider connection...';
          const res = await vault.testConnection(providerId);
          toast(res.message || 'Connection verified', 'success');
        } else {
          toast('Provider credential saved securely (AES-GCM encrypted).', 'success');
        }
        render();
      } catch (err) {
        if (feedback) feedback.textContent = `Error: ${err.message}`;
        toast(err.message, 'error');
        render();
      }
    };

    document.getElementById('aiCfgSaveBtn')?.addEventListener('click', () => handleSave(false));
    document.getElementById('aiCfgSaveTestBtn')?.addEventListener('click', () => handleSave(true));

    document.querySelectorAll('.ai-btn-test').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pid = btn.dataset.pid;
        btn.disabled = true;
        btn.textContent = 'Testing...';
        try {
          const res = await vault.testConnection(pid);
          toast(res.message || 'Connected!', 'success');
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          render();
        }
      });
    });

    document.querySelectorAll('.ai-btn-edit').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.pid;
        if (provSel) {
          provSel.value = pid;
          syncProviderForm();
          apiKeyInp?.focus();
        }
      });
    });

    document.querySelectorAll('.ai-btn-remove').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pid = btn.dataset.pid;
        await vault.removeProviderCredential(pid);
        toast(`Removed encrypted key for ${pid}.`, 'info');
        render();
      });
    });

    document.querySelectorAll('.ai-task-provider').forEach((sel) => {
      sel.addEventListener('change', () => {
        const taskKey = sel.dataset.task;
        const entry = catalog.find((c) => c.id === sel.value);
        const modelInput = document.querySelector(`.ai-task-model[data-task="${taskKey}"]`);
        if (modelInput && entry) {
          modelInput.value = taskKey === 'transcription' && sel.value === 'openai' ? 'whisper-1' : entry.defaultModel;
        }
      });
    });

    document.getElementById('aiSaveRoutingBtn')?.addEventListener('click', () => {
      const defProv = document.getElementById('aiDefaultProvider')?.value || 'openai';
      const defModel = (document.getElementById('aiDefaultModel')?.value || 'gpt-4o-mini').trim();
      vault.setDefaultModelConfig(defProv, defModel);
      TASKS.forEach((t) => {
        const p = document.querySelector(`.ai-task-provider[data-task="${t.key}"]`)?.value || defProv;
        const m = (document.querySelector(`.ai-task-model[data-task="${t.key}"]`)?.value || defModel).trim();
        vault.setTaskRoute(t.key, p, m);
      });
      toast('Saved default model and per-task AI routing.', 'success');
    });
  }

  function init() {
    if (!initialized) initialized = true;
    render();
  }

  return { init, render };
})();
