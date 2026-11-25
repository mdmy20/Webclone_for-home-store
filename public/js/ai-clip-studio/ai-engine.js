'use strict';

/**
 * MDY AI Clip Studio — Auto Hook, Auto Clip Highlight Detection & AI Editing Assistant
 *
 * Uses the user's configured BYOK AI providers via MDY_AI_VAULT.
 * Never fabricates timestamps outside real media bounds; snaps clip boundaries to
 * transcript sentence boundaries; requires user confirmation for AI editing proposals.
 */
(function (root) {
  const HOOK_CATEGORIES = [
    'Curiosity',
    'Emotional',
    'Educational',
    'Storytelling',
    'Controversial',
    'Unexpected Statement',
    'Question-Based',
  ];

  function validateAndSnapClips(rawClips, mediaDuration, segments = []) {
    const maxDur = Math.max(1, Number(mediaDuration) || 60);
    const segs = Array.isArray(segments)
      ? segments
          .filter((s) => s && Number.isFinite(Number(s.start)) && Number.isFinite(Number(s.end)))
          .map((s) => ({
            start: Math.max(0, Math.min(maxDur, Number(s.start))),
            end: Math.max(0, Math.min(maxDur, Number(s.end))),
            text: String(s.text || '').trim(),
            speaker: s.speaker || 'Speaker 1',
          }))
          .sort((a, b) => a.start - b.start)
      : [];

    const out = [];
    for (let i = 0; i < (rawClips || []).length; i++) {
      const item = rawClips[i];
      if (!item || typeof item !== 'object') continue;
      let start = Number(item.startTime ?? item.start ?? item.start_time);
      let end = Number(item.endTime ?? item.end ?? item.end_time);
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
      if (start < -2 || start >= maxDur || end <= 0) continue;

      start = Math.max(0, Math.min(maxDur - 1, start));
      end = Math.max(start + 1, Math.min(maxDur, end));

      if (segs.length > 0) {
        const covering = segs.filter((s) => s.end > start + 0.15 && s.start < end - 0.15);
        if (covering.length > 0) {
          start = Math.max(0, covering[0].start);
          end = Math.min(maxDur, covering[covering.length - 1].end);
        }
      }

      const duration = Number((end - start).toFixed(2));
      if (duration < 2.0) continue;

      const exactTranscript = segs.length > 0
        ? segs.filter((s) => s.end > start + 0.1 && s.start < end - 0.1).map((s) => s.text).join(' ').trim()
        : String(item.transcript || '').trim();

      out.push({
        clipId: String(item.clipId || `clip_${Date.now().toString(36)}_${i + 1}`),
        startTime: Number(start.toFixed(2)),
        endTime: Number(end.toFixed(2)),
        duration,
        transcript: exactTranscript || String(item.transcript || '').trim(),
        suggestedHook: String(item.suggestedHook || item.hook || '').trim(),
        title: String(item.title || `Highlight Clip ${i + 1}`).trim(),
        description: String(item.description || '').trim(),
        rationale: String(item.rationale || item.selectionRationale || 'Strong opening & clear takeaway.').trim(),
        confidenceScore: Math.max(1, Math.min(100, Math.round(Number(item.confidenceScore ?? item.score ?? 82)))),
      });
    }
    return out.sort((a, b) => b.confidenceScore - a.confidenceScore);
  }

  function buildLocalFallbackHooks(transcriptText) {
    const clean = String(transcriptText || '').trim();
    const firstSentence = clean.split(/(?<=[.!?])\s+/)[0] || clean.slice(0, 90) || 'this moment';
    const shortTopic = firstSentence.slice(0, 72).replace(/[.!?]+$/, '');
    return HOOK_CATEGORIES.map((category, idx) => {
      const templates = {
        Curiosity: `Most people miss this detail about "${shortTopic}"...`,
        Emotional: `Here is why "${shortTopic}" actually hits so hard.`,
        Educational: `The practical lesson hidden in "${shortTopic}" (in 30 seconds).`,
        Storytelling: `Watch what happened right after: "${shortTopic}"`,
        Controversial: `Unpopular opinion on "${shortTopic}" — do you agree?`,
        'Unexpected Statement': `Nobody expected this turn: "${shortTopic}"`,
        'Question-Based': `Would you have handled "${shortTopic}" the same way?`,
      };
      return {
        id: `hook_${Date.now().toString(36)}_${idx + 1}`,
        category,
        text: templates[category],
        rationale: 'Local heuristic grounded in your transcript (configure a BYOK API key in /settings/ai for full LLM creativity).',
        applied: false,
        source: 'local-heuristic',
      };
    });
  }

  async function generateAutoHooks({ transcriptText, segments = [], selectedClip = null }) {
    const contextText = selectedClip?.transcript || transcriptText || segments.map((s) => s.text).join(' ');
    if (!contextText.trim()) {
      throw new Error('Add or transcribe video dialogue first so hooks stay faithful to the actual video.');
    }

    const vault = root.MDY_AI_VAULT;
    if (vault && await vault.hasAnyConfiguredKey()) {
      const systemPrompt = [
        'You are an editorial short-form video hook specialist.',
        'Generate 7 distinct opening hooks, one for each category: Curiosity, Emotional, Educational, Storytelling, Controversial, Unexpected Statement, Question-Based.',
        'STRICT RULES: Preserve original context. Never fabricate quotes. Never make misleading clickbait claims.',
        'Return strictly valid JSON: {"hooks":[{"category":"Curiosity","text":"...","rationale":"..."}]}',
      ].join(' ');
      const userPrompt = `Actual video transcript:\n"""\n${contextText.slice(0, 6000)}\n"""\nGenerate 7 concise opening hooks (under 14 words each) faithful to this transcript.`;

      const res = await vault.runTaskCompletion('hookGeneration', {
        systemPrompt,
        userPrompt,
        jsonMode: true,
        temperature: 0.65,
        maxTokens: 1200,
      });

      if (res.ok && res.parsedJson) {
        const arr = Array.isArray(res.parsedJson.hooks) ? res.parsedJson.hooks : (Array.isArray(res.parsedJson) ? res.parsedJson : []);
        if (arr.length > 0) {
          return {
            source: `${res.provider}/${res.model}`,
            usage: res.usage || null,
            hooks: arr.map((h, idx) => ({
              id: `hook_${Date.now().toString(36)}_${idx + 1}`,
              category: HOOK_CATEGORIES.includes(h.category) ? h.category : HOOK_CATEGORIES[idx % HOOK_CATEGORIES.length],
              text: String(h.text || '').trim(),
              rationale: String(h.rationale || 'Grounded in original transcript context.').trim(),
              applied: false,
              source: `${res.provider}/${res.model}`,
            })).filter((h) => h.text),
          };
        }
      }
      if (!res.ok && !res.missingKey) {
        throw new Error(res.error || 'AI hook generation failed.');
      }
    }

    return {
      source: 'local-heuristic',
      usage: null,
      hooks: buildLocalFallbackHooks(contextText),
    };
  }

  function buildLocalFallbackClips(mediaDuration, segments = []) {
    const dur = Math.max(5, Number(mediaDuration) || 30);
    if (segments.length > 0) {
      // Group consecutive complete sentences into 15-35s highlight windows
      const clips = [];
      let bucket = [];
      let bucketStart = segments[0].start;
      for (const seg of segments) {
        if (bucket.length === 0) bucketStart = seg.start;
        bucket.push(seg);
        const span = seg.end - bucketStart;
        if (span >= 15 || seg === segments[segments.length - 1]) {
          const text = bucket.map((b) => b.text).join(' ').trim();
          const hasQuestion = /\?/.test(text);
          const hasEmphasis = /!|\b(important|secret|mistake|never|always|why|how|best|worst)\b/i.test(text);
          const score = Math.min(96, 72 + (hasQuestion ? 8 : 0) + (hasEmphasis ? 10 : 0));
          clips.push({
            startTime: bucketStart,
            endTime: seg.end,
            transcript: text,
            title: text.slice(0, 52).replace(/[,;:\s]+$/, '') || `Clip ${clips.length + 1}`,
            suggestedHook: text.split(/(?<=[.!?])\s+/)[0]?.slice(0, 80) || 'Watch this key moment',
            description: `Self-contained segment (${Math.round(seg.end - bucketStart)}s) aligned to complete sentences.`,
            rationale: hasEmphasis ? 'Contains strong emphasis keywords and complete sentence flow.' : 'Clean conversational unit aligned to transcript boundaries.',
            confidenceScore: score,
          });
          bucket = [];
        }
      }
      return validateAndSnapClips(clips.slice(0, 6), dur, segments);
    }

    // Even if user hasn't transcribed yet, propose bounded non-overlapping highlight windows within actual duration
    const winLen = Math.min(20, Math.max(5, Math.floor(dur / 3)));
    const raw = [];
    for (let s = 0; s + 4 < dur && raw.length < 3; s += winLen) {
      const e = Math.min(dur, s + winLen);
      raw.push({
        startTime: s,
        endTime: e,
        title: `Segment ${raw.length + 1} (${Math.round(s)}s–${Math.round(e)}s)`,
        suggestedHook: 'Add transcript or BYOK AI key for semantic hook detection',
        description: 'Auto-partitioned clip window bounded to real media duration.',
        rationale: 'Local time-window segmentation (transcribe + configure BYOK AI key in /settings/ai for semantic highlight analysis).',
        confidenceScore: 70 - raw.length * 4,
      });
    }
    return validateAndSnapClips(raw, dur, []);
  }

  async function detectAutoClips({ mediaDuration, segments = [], silenceIntervals = [], targetCount = 4 }) {
    const dur = Math.max(2, Number(mediaDuration) || 0);
    if (dur < 2) throw new Error('Load a video with valid duration before running Auto Clip.');

    const vault = root.MDY_AI_VAULT;
    if (vault && segments.length > 0 && await vault.hasAnyConfiguredKey()) {
      const numberedSegs = segments.map((s) => `[${s.start.toFixed(1)}s - ${s.end.toFixed(1)}s] (${s.speaker || 'Speaker'}): ${s.text}`).join('\n');
      const systemPrompt = [
        'You are a senior short-form video editor selecting viral vertical clips for TikTok, Instagram Reels, and YouTube Shorts.',
        `Total video duration is strictly ${dur.toFixed(2)} seconds. NEVER invent timestamps beyond ${dur.toFixed(2)}s or below 0s.`,
        'Select self-contained moments that start and end cleanly on sentence boundaries with full conversational context.',
        'Return strictly valid JSON: {"clips":[{"title":"...","startTime":0.0,"endTime":24.5,"suggestedHook":"...","description":"...","rationale":"...","confidenceScore":92}]}',
      ].join(' ');
      const userPrompt = [
        `Find the top ${targetCount} engaging short-form clips (10–60s each when possible) from this timestamped transcript:`,
        numberedSegs.slice(0, 9000),
        silenceIntervals.length ? `\nDetected silence pauses (seconds): ${JSON.stringify(silenceIntervals.slice(0, 20))}` : '',
      ].join('\n');

      const res = await vault.runTaskCompletion('clipSelection', {
        systemPrompt,
        userPrompt,
        jsonMode: true,
        temperature: 0.3,
        maxTokens: 2048,
        extra: { mediaDuration: dur, transcriptSegments: segments },
      });

      if (res.ok) {
        const rawList = res.validatedClips
          || (Array.isArray(res.parsedJson?.clips) ? res.parsedJson.clips : (Array.isArray(res.parsedJson) ? res.parsedJson : []));
        const validated = validateAndSnapClips(rawList, dur, segments);
        if (validated.length > 0) {
          return {
            source: `${res.provider}/${res.model}`,
            usage: res.usage || null,
            clips: validated,
          };
        }
      } else if (!res.missingKey) {
        throw new Error(res.error || 'AI clip detection failed.');
      }
    }

    return {
      source: 'local-heuristic',
      usage: null,
      clips: buildLocalFallbackClips(dur, segments),
    };
  }

  function parseLocalAssistantCommand(instruction, currentEditorState = {}) {
    const q = String(instruction || '').toLowerCase();
    const operations = [];
    let destructive = false;

    if (/(pause|silence|jeda|diam|remove long)/.test(q)) {
      operations.push({ action: 'setSilenceRemoval', value: true, label: 'Enable automatic silence removal on pauses > 0.65s' });
      destructive = true;
    }
    if (/(zoom|emphas|closer|perbesar)/.test(q)) {
      operations.push({ action: 'setAutoZoom', value: true, zoomFactor: 1.18, label: 'Enable emphasis zoom (1.18x) centered on speaker' });
    }
    if (/(fast|pacing|tempo|cepat|energetic|engaging)/.test(q)) {
      operations.push({ action: 'setSpeed', value: 1.12, label: 'Increase clip pacing speed to 1.12x' });
      operations.push({ action: 'setTransition', value: 'zoom', label: 'Switch clip transitions to dynamic Zoom cut' });
    }
    if (/(hook|opening|pembuka)/.test(q)) {
      operations.push({ action: 'addHookOverlay', value: 'Wait until you hear this...', label: 'Add bold opening hook text overlay (0s–3.5s)' });
    }
    if (/(subtitle|caption|highlight|word|teks)/.test(q)) {
      operations.push({ action: 'setSubtitlePreset', value: 'boldTiktok', highlightActiveWord: true, label: 'Apply dynamic Bold Vertical subtitles with active-word highlight' });
    }
    if (/(vertical|9:16|tiktok|reels|shorts|reframe)/.test(q)) {
      operations.push({ action: 'setAspectRatio', value: '9:16', autoReframe: true, label: 'Set 9:16 vertical aspect ratio with smart face tracking reframe' });
    }
    if (/(color|cinematic|warm|bright|vibrant)/.test(q)) {
      operations.push({ action: 'setColor', value: { brightness: 0.04, contrast: 1.12, saturation: 1.16 }, label: 'Apply crisp editorial color polish (+4% brightness, 1.12x contrast, 1.16x saturation)' });
    }
    if (operations.length === 0) {
      operations.push({ action: 'setAutoZoom', value: true, zoomFactor: 1.12, label: 'Apply subtle engagement zoom (1.12x)' });
      operations.push({ action: 'setSubtitlePreset', value: 'editorial', highlightActiveWord: true, label: 'Highlight active spoken words in subtitles' });
    }

    return {
      source: 'local-planner',
      summary: `Proposed ${operations.length} reversible edit(s) for "${instruction.trim()}".`,
      destructive,
      operations,
      previewState: currentEditorState,
    };
  }

  async function proposeAssistantEdits({ instruction, clip, editorState }) {
    const clean = String(instruction || '').trim();
    if (!clean) throw new Error('Enter an editing instruction first.');

    const vault = root.MDY_AI_VAULT;
    if (vault && await vault.hasAnyConfiguredKey()) {
      const systemPrompt = [
        'You are an AI video editing assistant that outputs structured, reversible editing instructions.',
        'Allowed actions: setSilenceRemoval (boolean), setAutoZoom (boolean + zoomFactor 1.0..1.5), setSpeed (number 0.75..1.5), setTransition ("fade"|"cut"|"zoom"|"slide"), addHookOverlay (string), setSubtitlePreset ("editorial"|"boldTiktok"|"watercolorPill"|"minimalCaption"), setAspectRatio ("9:16"|"1:1"|"16:9"), setColor ({brightness,contrast,saturation}), setAudioVolume (0..2).',
        'Return strictly valid JSON: {"summary":"...","destructive":false,"operations":[{"action":"...","value":...,"label":"Human-readable description"}]}',
      ].join(' ');
      const userPrompt = `User instruction: "${clean}"\nCurrent clip title: "${clip?.title || 'Active Clip'}"\nCurrent aspect ratio: ${editorState?.aspectRatio || '9:16'}\nTranscript excerpt: "${(clip?.transcript || '').slice(0, 800)}"`;

      const res = await vault.runTaskCompletion('assistant', {
        systemPrompt,
        userPrompt,
        jsonMode: true,
        temperature: 0.3,
        maxTokens: 900,
      });

      if (res.ok && res.parsedJson && Array.isArray(res.parsedJson.operations) && res.parsedJson.operations.length > 0) {
        return {
          source: `${res.provider}/${res.model}`,
          usage: res.usage || null,
          summary: String(res.parsedJson.summary || 'AI generated editing proposal'),
          destructive: Boolean(res.parsedJson.destructive),
          operations: res.parsedJson.operations.map((op) => ({
            ...op,
            label: String(op.label || `${op.action}: ${JSON.stringify(op.value)}`),
          })),
        };
      }
    }

    return parseLocalAssistantCommand(clean, editorState);
  }

  const api = {
    HOOK_CATEGORIES,
    validateAndSnapClips,
    generateAutoHooks,
    detectAutoClips,
    proposeAssistantEdits,
    parseLocalAssistantCommand,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.MDY_CLIP_AI_ENGINE = api;
})(typeof window !== 'undefined' ? window : globalThis);
