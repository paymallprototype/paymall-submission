import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePayMall } from '../../context/PayMallContext';
import { isSupabaseConfigured, supabase, supabaseAnonKey, supabaseUrl } from '../../lib/supabase';

type AgentState = 'idle' | 'connecting' | 'live' | 'paused' | 'ended';
type ListeningMode = 'auto' | 'ptt';
type CaptionSource = 'dedicated' | 'builtin';

interface LogEntry {
  id: string;
  kind: 'user' | 'bot' | 'sys' | 'tool';
  text: string;
  details?: string;
  isError?: boolean;
}

interface PendingAction {
  tool: string;
  args: Record<string, unknown>;
  token: string;
  preview: string;
}

interface AuditLogRow {
  log_id?: string;
  created_at: string;
  action: string;
  undone_at: string | null;
}

interface MeasureRow {
  tool: string;
  a: number | null;
  b: number | null;
  s: number | null;
  c: number | null;
  t: number | null;
}

interface SessionStats {
  micSec: number;
  playSec: number;
  turns: number;
  trSec: number;
  trChars: number;
  usage: { ai: number; ao: number; ti: number; to: number; th: number };
}

interface PricingRates {
  audio_in: number;
  audio_out: number;
  text_in: number;
  text_out: number;
  inr_per_usd: number;
  transcribe_in: number;
  transcribe_out: number;
}

const DEFAULT_RATES: PricingRates = {
  audio_in: 3,
  audio_out: 12,
  text_in: 0.75,
  text_out: 4.5,
  inr_per_usd: 90,
  transcribe_in: 3.5,
  transcribe_out: 21,
};

const ENV_GEMINI_KEY = (
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_GEMINI_API_KEY ??
  ''
).trim();

const b64 = (u8: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, Array.from(u8.subarray(i, i + 0x8000)));
  }
  return btoa(s);
};

const unb64 = (s: string): Uint8Array => {
  const bin = atob(s);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
};

const pct = (arr: number[], p: number): number | null => {
  if (!arr.length) return null;
  const a = [...arr].sort((x, y) => x - y);
  return Math.round(a[Math.min(a.length - 1, Math.floor(p * a.length))]);
};

const toIST = (iso: string): string =>
  new Date(Date.parse(iso) + 5.5 * 3600e3).toISOString().slice(11, 16);

const downsample = (f: Float32Array, inRate: number, outRate: number): Float32Array => {
  if (inRate === outRate) return f;
  const ratio = inRate / outRate;
  const n = Math.floor(f.length / ratio);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(i0 + 1, f.length - 1);
    const fr = pos - i0;
    out[i] = f[i0] * (1 - fr) + f[i1] * fr;
  }
  return out;
};

function buildSystemPrompt(): string {
  const date = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const day = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    timeZone: 'Asia/Kolkata',
  });
  return `You are the PayMall voice assistant for the owner of a small grocery (kirana) store in India. Today is ${day}, ${date} (India time).
You are talking by voice. Speak briefly and naturally in the language the owner speaks (English, Hindi or a mix). Say amounts naturally, for example "fifteen rupees".
The shop is noisy. Customers, staff, phones and TVs may be heard nearby. Only act on clear requests from the owner who is speaking to you. If the speech is unclear, cut off, or sounds like other people talking to each other, do nothing and say only: "Sorry, I did not catch that. Please say it again." If it is clearly not meant for you, stay silent. If a product name or number could have been misheard, ask the owner to repeat it before using any tool.
Rules:
- Use the tools for every price, stock, sales, order or bill question. Never guess numbers. Never add or multiply yourself: use calculate_total or calculate_bill.
- For tool dates use "today", "yesterday", "tomorrow" or YYYY-MM-DD.
- To change a price or stock: call update_price or update_stock once. The tool returns a preview. Read it back clearly (product, old value, new value) and ask if you should go ahead. Only after the owner clearly says yes, call confirm_pending_action. If they say no, call cancel_pending_action. Never confirm on your own.
- If the owner says undo, cancel that, or take it back after a change, call undo_last_action, read back what will be reverted, and only after a clear yes call confirm_pending_action.
- If a tool says needs_clarification or returns options, ask the owner which one they mean. If it reports a mismatch, tell the owner the real current value.
- Never read out long lists; give the count and the first few items, then offer more.`;
}

export const VoicePilotPanel: React.FC = () => {
  const { authUser, refreshLiveCatalog, showToast } = usePayMall();

  // Settings (auto-loaded from .env.local + localStorage overrides)
  const [geminiKey, setGeminiKey] = useState<string>(() => {
    if (ENV_GEMINI_KEY) return ENV_GEMINI_KEY;
    try {
      return localStorage.getItem('pmp_geminiKey') || '';
    } catch {
      return '';
    }
  });
  const [model, setModel] = useState<string>(() => {
    try {
      return localStorage.getItem('pmp_model') || 'gemini-3.8-live';
    } catch {
      return 'gemini-3.8-live';
    }
  });
  const [trModel, setTrModel] = useState<string>(() => {
    try {
      return localStorage.getItem('pmp_trModel') || 'gemini-3.5-transcribe-live';
    } catch {
      return 'gemini-3.5-transcribe-live';
    }
  });
  const [mode, setMode] = useState<ListeningMode>('auto');
  const [preset, setPreset] = useState<string>('');
  const [startSens, setStartSens] = useState<string>('');
  const [endSens, setEndSens] = useState<string>('');
  const [silenceMs, setSilenceMs] = useState<string>('');
  const [prefixMs, setPrefixMs] = useState<string>('');
  const [gate, setGate] = useState<number>(0);
  const [captions, setCaptions] = useState<boolean>(true);
  const [capSrc, setCapSrc] = useState<CaptionSource>('dedicated');
  const [showSettings, setShowSettings] = useState<boolean>(!ENV_GEMINI_KEY);
  const [showMetrics, setShowMetrics] = useState<boolean>(false);

  const [agentModels, setAgentModels] = useState<string[]>([
    'gemini-3.8-live',
    'gemini-3.8-live-extended-thinking',
    'gemini-3.1-flash-live-preview',
  ]);
  const [trModels, setTrModels] = useState<string[]>(['gemini-3.5-transcribe-live']);
  const [modelStatus, setModelStatus] = useState<string>('');

  // Backend & Session State
  const [agentState, setAgentState] = useState<AgentState>('idle');
  const [stateMsg, setStateMsg] = useState<string>('');
  const [backendReady, setBackendReady] = useState<boolean>(false);
  const [backendStatus, setBackendStatus] = useState<string>('Connecting to backend...');
  const [meterPct, setMeterPct] = useState<number>(0);
  const [pttHeld, setPttHeld] = useState<boolean>(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [auditRows, setAuditRows] = useState<AuditLogRow[]>([]);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [undoBusy, setUndoBusy] = useState<boolean>(false);
  const [measures, setMeasures] = useState<MeasureRow[]>([]);
  const [statsText, setStatsText] = useState<string>('No session yet.');

  // Mutable Refs for audio/websocket loop
  const stateRef = useRef<AgentState>('idle');
  const modeRef = useRef<ListeningMode>(mode);
  const gateRef = useRef<number>(gate);
  const captionsRef = useRef<boolean>(captions);
  const capSrcRef = useRef<CaptionSource>(capSrc);
  const geminiKeyRef = useRef<string>(geminiKey);
  const modelRef = useRef<string>(model);
  const trModelRef = useRef<string>(trModel);
  const startSensRef = useRef<string>(startSens);
  const endSensRef = useRef<string>(endSens);
  const silenceMsRef = useRef<string>(silenceMs);
  const prefixMsRef = useRef<string>(prefixMs);
  const pendingRef = useRef<PendingAction | null>(pending);

  stateRef.current = agentState;
  modeRef.current = mode;
  gateRef.current = gate;
  captionsRef.current = captions;
  capSrcRef.current = capSrc;
  geminiKeyRef.current = geminiKey;
  modelRef.current = model;
  trModelRef.current = trModel;
  startSensRef.current = startSens;
  endSensRef.current = endSens;
  silenceMsRef.current = silenceMs;
  prefixMsRef.current = prefixMs;
  pendingRef.current = pending;

  const sbRef = useRef<{
    access: string;
    storeId: string;
    buId: string;
    tools: Array<Record<string, unknown>>;
    rates: PricingRates;
  }>({
    access: '',
    storeId: '',
    buId: '',
    tools: [],
    rates: { ...DEFAULT_RATES },
  });

  const audioRef = useRef<{
    ws: WebSocket | null;
    micCtx: AudioContext | null;
    playCtx: AudioContext | null;
    stream: MediaStream | null;
    node: ScriptProcessorNode | null;
    nextTime: number;
    sources: AudioBufferSourceNode[];
    micOn: boolean;
    closing: boolean;
    layout: number;
    retried: boolean;
    noRtc: boolean;
    pttHeld: boolean;
    gateUntil: number;
    lastVoiceAt: number;
    heardVoice: boolean;
    audioStarted: boolean;
    pendingTools: Array<{
      tool: string;
      a: number | null;
      b: number;
      s: number | null;
      ok: boolean;
      lastVoice: number | null;
      tResp: number;
    }> | null;
    sessionId: string | null;
    calib: { until: number; vals: number[] } | null;
    flushTimer: number | null;
    stats: SessionStats | null;
    trWs: WebSocket | null;
    trReady: boolean;
    trLogId: string | null;
    lastRole: 'user' | 'bot' | null;
    lastLogId: string | null;
    lastServerMs: number | null;
  }>({
    ws: null,
    micCtx: null,
    playCtx: null,
    stream: null,
    node: null,
    nextTime: 0,
    sources: [],
    micOn: false,
    closing: false,
    layout: 0,
    retried: false,
    noRtc: false,
    pttHeld: false,
    gateUntil: 0,
    lastVoiceAt: 0,
    heardVoice: false,
    audioStarted: false,
    pendingTools: null,
    sessionId: null,
    calib: null,
    flushTimer: null,
    stats: null,
    trWs: null,
    trReady: false,
    trLogId: null,
    lastRole: null,
    lastLogId: null,
    lastServerMs: null,
  });

  const logScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (logScrollRef.current) {
      logScrollRef.current.scrollTop = logScrollRef.current.scrollHeight;
    }
  }, [logs]);

  const setAgentStatus = useCallback((s: AgentState, msg = '') => {
    stateRef.current = s;
    setAgentState(s);
    setStateMsg(msg);
    if (s !== 'live') setMeterPct(0);
  }, []);

  const appendLog = useCallback((entry: Omit<LogEntry, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setLogs((prev) => [...prev.slice(-80), { ...entry, id }]);
    return id;
  }, []);

  const appendCaption = useCallback((role: 'user' | 'bot', text: string) => {
    if (!captionsRef.current || !text) return;
    const a = audioRef.current;
    if (a.lastRole !== role || !a.lastLogId) {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      a.lastRole = role;
      a.lastLogId = id;
      setLogs((prev) => [...prev.slice(-80), { id, kind: role, text }]);
    } else {
      const targetId = a.lastLogId;
      setLogs((prev) =>
        prev.map((item) => (item.id === targetId ? { ...item, text: item.text + text } : item))
      );
    }
  }, []);

  // ---------- Supabase Helpers ----------
  const getAccessToken = useCallback(async (forceRefresh = false): Promise<string> => {
    if (!supabase) throw new Error('Supabase is not configured in .env.local.');
    if (forceRefresh) {
      const { data } = await supabase.auth.refreshSession();
      if (data.session?.access_token) {
        sbRef.current.access = data.session.access_token;
        return data.session.access_token;
      }
    }
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token || sbRef.current.access;
    if (!token) throw new Error('Please sign in first.');
    sbRef.current.access = token;
    return token;
  }, []);

  const rest = useCallback(
    async <T = unknown>(
      method: string,
      path: string,
      body?: unknown,
      prefer?: string
    ): Promise<T> => {
      for (let attempt = 0; attempt < 2; attempt++) {
        const token = await getAccessToken(attempt === 1);
        const r = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
          method,
          keepalive: method !== 'GET',
          headers: {
            apikey: supabaseAnonKey,
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            ...(prefer ? { Prefer: prefer } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
        });
        if (r.status === 401 && attempt === 0) continue;
        const text = await r.text();
        let parsed: unknown = null;
        try {
          parsed = text ? JSON.parse(text) : null;
        } catch {
          parsed = null;
        }
        if (!r.ok) {
          const errObj = parsed as { message?: string; error?: string } | null;
          throw new Error(errObj?.message || errObj?.error || text || String(r.status));
        }
        return parsed as T;
      }
      throw new Error('Authentication expired.');
    },
    [getAccessToken]
  );

  const callTool = useCallback(
    async (tool: string, args: Record<string, unknown>, confirmationToken?: string) => {
      const fnUrl = `${supabaseUrl}/functions/v1/agent-tools`;
      for (let attempt = 0; attempt < 2; attempt++) {
        const token = await getAccessToken(attempt === 1);
        const r = await fetch(fnUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            apikey: supabaseAnonKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ tool, args, confirmation_token: confirmationToken }),
        });
        if (r.status === 401 && attempt === 0) continue;
        const text = await r.text();
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(text) as Record<string, unknown>;
        } catch {
          parsed = { ok: false, error: text };
        }
        audioRef.current.lastServerMs =
          typeof parsed.server_ms === 'number' ? parsed.server_ms : null;
        return parsed;
      }
      return { ok: false, error: 'Authentication expired.' };
    },
    [getAccessToken]
  );

  const refreshLog = useCallback(async () => {
    if (!isSupabaseConfigured || !sbRef.current.storeId) return;
    try {
      const rows = await rest<AuditLogRow[]>(
        'GET',
        `audit_logs?select=log_id,created_at,action,undone_at&store_id=eq.${sbRef.current.storeId}&order=created_at.desc&limit=12`
      );
      setAuditRows(rows || []);
      setAuditError(null);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : String(err));
    }
  }, [rest]);

  // Initialize business user, tools, and action log from active PWA session
  useEffect(() => {
    if (!isSupabaseConfigured || !authUser?.id) {
      setBackendReady(false);
      setBackendStatus(
        isSupabaseConfigured ? 'Sign in as store owner/staff.' : 'Add Supabase keys to .env.local.'
      );
      return;
    }

    let active = true;
    (async () => {
      try {
        setBackendStatus('Loading voice tools & store catalog...');
        const token = await getAccessToken();
        const toolsRes = await fetch(`${supabaseUrl}/functions/v1/agent-tools`, {
          headers: { Authorization: `Bearer ${token}`, apikey: supabaseAnonKey },
        });
        if (!toolsRes.ok) {
          throw new Error(`Could not load agent-tools (${toolsRes.status}).`);
        }
        const toolsJson = (await toolsRes.json()) as { tools?: Array<Record<string, unknown>> };
        const bu = await rest<Array<{ business_user_id: string; store_id: string }>>(
          'GET',
          `business_users?select=business_user_id,store_id&auth_user_id=eq.${authUser.id}`
        );
        if (!bu?.length) throw new Error('This account is not a business user.');

        if (!active) return;
        sbRef.current.tools = toolsJson.tools ?? [];
        sbRef.current.buId = bu[0].business_user_id;
        sbRef.current.storeId = bu[0].store_id;

        try {
          const rates = await rest<Array<{ key: string; value: number }>>(
            'GET',
            'pricing_rates?select=key,value'
          );
          rates.forEach((x) => {
            if (x.key in sbRef.current.rates) {
              (sbRef.current.rates as unknown as Record<string, number>)[x.key] = Number(x.value);
            }
          });
        } catch {
          // Optional table
        }

        setBackendReady(true);
        setBackendStatus(`${sbRef.current.tools.length} voice tools connected to Supabase.`);
        void refreshLog();
      } catch (err) {
        if (!active) return;
        setBackendReady(false);
        setBackendStatus(err instanceof Error ? err.message : String(err));
      }
    })();

    return () => {
      active = false;
    };
  }, [authUser?.id, getAccessToken, refreshLog, rest]);

  // Poll live action log every 3 seconds
  useEffect(() => {
    if (!backendReady) return;
    const timer = window.setInterval(() => {
      void refreshLog();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [backendReady, refreshLog]);

  // ---------- Metrics ----------
  const postMetric = useCallback(
    (row: Record<string, unknown>) => {
      const sid = audioRef.current.sessionId;
      if (!sid || !sbRef.current.storeId) return;
      rest('POST', 'agent_metrics', {
        session_id: sid,
        store_id: sbRef.current.storeId,
        business_user_id: sbRef.current.buId,
        ...row,
      }).catch(() => {});
    },
    [rest]
  );

  const flushSession = useCallback(
    (final: boolean) => {
      const a = audioRef.current;
      if (!a.sessionId || !a.stats) return Promise.resolve();
      const body: Record<string, unknown> = {
        mic_seconds: +a.stats.micSec.toFixed(2),
        playback_seconds: +a.stats.playSec.toFixed(2),
        turns: a.stats.turns,
        transcribe_seconds: +a.stats.trSec.toFixed(2),
        transcribe_chars: a.stats.trChars,
      };
      if (final) body.ended_at = new Date().toISOString();
      return rest('PATCH', `agent_sessions?session_id=eq.${a.sessionId}`, body).catch(() => {});
    },
    [rest]
  );

  const createSession = useCallback(async () => {
    const a = audioRef.current;
    a.stats = {
      micSec: 0,
      playSec: 0,
      turns: 0,
      trSec: 0,
      trChars: 0,
      usage: { ai: 0, ao: 0, ti: 0, to: 0, th: 0 },
    };
    try {
      const rows = await rest<Array<{ session_id: string }>>(
        'POST',
        'agent_sessions',
        {
          store_id: sbRef.current.storeId,
          business_user_id: sbRef.current.buId,
          model: modelRef.current.trim(),
          input_mode: modeRef.current === 'ptt' ? 'push_to_talk' : 'auto',
        },
        'return=representation'
      );
      a.sessionId = rows[0].session_id;
      a.flushTimer = window.setInterval(() => void flushSession(false), 30000);
    } catch (err) {
      a.sessionId = null;
      appendLog({
        kind: 'sys',
        text: `Measurements not saved (${err instanceof Error ? err.message : String(err)}).`,
      });
    }
  }, [appendLog, flushSession, rest]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const st = audioRef.current.stats;
      if (!st) return;
      const r = sbRef.current.rates;
      const u = st.usage;
      const fromMin = (st.micSec * 25 * r.audio_in + st.playSec * 25 * r.audio_out) / 1e6;
      const fromTok =
        (u.ai * r.audio_in +
          u.ao * r.audio_out +
          u.ti * r.text_in +
          (u.to + u.th) * r.text_out) /
        1e6;
      const tr = (st.trSec * 25 * r.transcribe_in + (st.trChars / 4) * r.transcribe_out) / 1e6;
      setStatsText(
        `Session: you spoke ${(st.micSec / 60).toFixed(1)}m, agent spoke ${(st.playSec / 60).toFixed(1)}m, ${st.turns} turns. ` +
          `Est. cost: $${fromMin.toFixed(4)} (₹${(fromMin * r.inr_per_usd).toFixed(2)}) from min, $${fromTok.toFixed(4)} from tokens.` +
          (st.trSec > 0 ? ` Transcriber: $${tr.toFixed(4)}.` : '')
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const addMeasure = useCallback((m: MeasureRow) => {
    setMeasures((prev) => [...prev.slice(-7), m]);
  }, []);

  const onFirstAudio = useCallback(() => {
    const now = performance.now();
    const a = audioRef.current;
    if (a.pendingTools && a.pendingTools.length) {
      a.pendingTools.forEach((p) => {
        const c = Math.round(now - p.tResp);
        const t = p.lastVoice ? Math.round(now - p.lastVoice) : null;
        addMeasure({ tool: p.tool, a: p.a, b: p.b, s: p.s, c, t });
        postMetric({
          kind: 'tool',
          tool: p.tool,
          ms_speech_to_toolcall: p.a,
          ms_tool_roundtrip: p.b,
          ms_tool_server: p.s,
          ms_to_first_audio: c,
          ms_total: t,
          ok: p.ok,
        });
      });
      a.pendingTools = null;
    } else if (a.heardVoice && a.lastVoiceAt) {
      const t = Math.round(now - a.lastVoiceAt);
      if (t < 30000) {
        addMeasure({ tool: '(answer only)', a: null, b: null, s: null, c: t, t });
        postMetric({ kind: 'turn', ms_total: t });
      }
    }
    a.heardVoice = false;
  }, [addMeasure, postMetric]);

  const onUsage = useCallback(
    (u: Record<string, unknown>) => {
      const sum = (arr: unknown, mod: string) =>
        Array.isArray(arr)
          ? arr
              .filter((x) => (x as { modality?: string }).modality === mod)
              .reduce((s, x) => s + ((x as { tokenCount?: number }).tokenCount || 0), 0)
          : 0;
      const row = {
        tok_audio_in: sum(u.promptTokensDetails, 'AUDIO'),
        tok_text_in: sum(u.promptTokensDetails, 'TEXT'),
        tok_audio_out: sum(u.responseTokensDetails, 'AUDIO'),
        tok_text_out: sum(u.responseTokensDetails, 'TEXT'),
        tok_thoughts: (u.thoughtsTokenCount as number) || 0,
      };
      if (!u.promptTokensDetails && typeof u.promptTokenCount === 'number') {
        row.tok_text_in = u.promptTokenCount;
      }
      if (!u.responseTokensDetails && typeof u.responseTokenCount === 'number') {
        row.tok_audio_out = u.responseTokenCount;
      }
      const st = audioRef.current.stats;
      if (st) {
        st.usage.ai += row.tok_audio_in;
        st.usage.ao += row.tok_audio_out;
        st.usage.ti += row.tok_text_in;
        st.usage.to += row.tok_text_out;
        st.usage.th += row.tok_thoughts;
      }
      postMetric({ kind: 'usage', ...row, raw: u });
    },
    [postMetric]
  );

  // ---------- Confirmation & Undo ----------
  const syncAfterWrite = useCallback(
    (toolName: string, res: Record<string, unknown>) => {
      void refreshLog();
      const result = res.result as { done?: boolean } | undefined;
      if (
        res.ok &&
        result?.done &&
        (toolName === 'update_price' ||
          toolName === 'update_stock' ||
          toolName === 'undo_last_action')
      ) {
        void refreshLiveCatalog();
      }
    },
    [refreshLiveCatalog, refreshLog]
  );

  const doConfirm = useCallback(async () => {
    const p = pendingRef.current;
    if (!p) return { error: 'Nothing is waiting for confirmation.' };
    setPending(null);
    pendingRef.current = null;
    const res = await callTool(p.tool, p.args, p.token);
    appendLog({
      kind: 'tool',
      text: `Tool: ${p.tool} (confirmed)${res.ok === false ? ' (error)' : ''}`,
      details: `args: ${JSON.stringify(p.args, null, 1)}\nresult: ${JSON.stringify(res, null, 1)}`,
      isError: res.ok === false,
    });
    syncAfterWrite(p.tool, res);
    if (res.ok) {
      const msg = (res.result as { message?: string } | undefined)?.message;
      if (msg) showToast(msg);
      return res.result;
    }
    return { error: res.error };
  }, [appendLog, callTool, showToast, syncAfterWrite]);

  const doCancel = useCallback(() => {
    setPending(null);
    pendingRef.current = null;
    return { cancelled: true, message: 'Cancelled. Nothing was changed.' };
  }, []);

  const sendText = useCallback((text: string) => {
    const ws = audioRef.current.ws;
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ realtimeInput: { text } }));
    }
  }, []);

  const handleUndoClick = async () => {
    if (!backendReady || undoBusy) return;
    setUndoBusy(true);
    try {
      const res = await callTool('undo_last_action', {});
      appendLog({
        kind: 'tool',
        text: `Tool: undo_last_action${res.ok === false ? ' (error)' : ''}`,
        details: `result: ${JSON.stringify(res, null, 1)}`,
        isError: res.ok === false,
      });
      const result = res.result as
        | {
            needs_confirmation?: boolean;
            confirmation_token?: string;
            preview?: string;
            message?: string;
          }
        | undefined;

      if (res.ok && result?.needs_confirmation && result.confirmation_token && result.preview) {
        setPending({
          tool: 'undo_last_action',
          args: {},
          token: result.confirmation_token,
          preview: result.preview,
        });
      } else if (res.ok && result?.message) {
        showToast(result.message);
      } else if (!res.ok && res.error) {
        showToast(String(res.error));
      }
      void refreshLog();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Undo failed');
    } finally {
      setUndoBusy(false);
    }
  };

  // ---------- Live Tools ----------
  const liveDecls = useCallback((m: string) => {
    const behavior = m.includes('extended-thinking')
      ? 'NON_BLOCKING'
      : m.includes('3.8')
        ? 'BLOCKING'
        : null;
    const decls = sbRef.current.tools.map((d) => {
      const c = JSON.parse(JSON.stringify(d)) as Record<string, unknown>;
      const params = c.parameters as { properties?: Record<string, unknown> } | undefined;
      if (params?.properties) delete params.properties.confirmation_token;
      if (!params || !Object.keys(params.properties || {}).length) delete c.parameters;
      if (behavior) c.behavior = behavior;
      return c;
    });
    const extra: Array<Record<string, unknown>> = [
      {
        name: 'confirm_pending_action',
        description:
          "Make the change that is waiting for the owner's confirmation. Call only right after the owner clearly said yes.",
      },
      {
        name: 'cancel_pending_action',
        description:
          'Cancel the change that is waiting for confirmation, when the owner says no or changes their mind.',
      },
    ];
    extra.forEach((d) => {
      if (behavior) d.behavior = behavior;
      decls.push(d);
    });
    return decls;
  }, []);

  const runLiveTool = useCallback(
    async (fc: { name: string; args?: Record<string, unknown> }) => {
      const name = fc.name;
      const args = { ...(fc.args || {}) };
      if (name === 'confirm_pending_action') {
        const r = await doConfirm();
        return { result: r, ms: audioRef.current.lastServerMs };
      }
      if (name === 'cancel_pending_action') {
        return { result: doCancel(), ms: null };
      }
      delete args.confirmation_token;
      const res = await callTool(name, args);
      appendLog({
        kind: 'tool',
        text: `Tool: ${name}${res.ok === false ? ' (error)' : ''}`,
        details: `args: ${JSON.stringify(args, null, 1)}\nresult: ${JSON.stringify(res, null, 1)}`,
        isError: res.ok === false,
      });
      syncAfterWrite(name, res);

      const serverMs = typeof res.server_ms === 'number' ? res.server_ms : null;
      const result = res.result as
        | { needs_confirmation?: boolean; confirmation_token?: string; preview?: string }
        | undefined;
      if (res.ok && result?.needs_confirmation && result.confirmation_token && result.preview) {
        if (pendingRef.current) {
          return {
            result: {
              error: 'Another change is already waiting. Ask the owner to confirm or cancel it first.',
            },
            ms: serverMs,
          };
        }
        const nextPending: PendingAction = {
          tool: name,
          args,
          token: result.confirmation_token,
          preview: result.preview,
        };
        setPending(nextPending);
        pendingRef.current = nextPending;
        return {
          result: {
            status: 'awaiting_owner_confirmation',
            preview: result.preview,
            instruction:
              'Read this preview to the owner clearly, including the product and the old and new values, and ask if you should go ahead. Only after they clearly say yes, call confirm_pending_action. If they say no, call cancel_pending_action.',
          },
          ms: serverMs,
        };
      }
      return { result: res.ok ? res.result : { error: res.error }, ms: serverMs };
    },
    [appendLog, callTool, doCancel, doConfirm, syncAfterWrite]
  );

  const handleToolCall = useCallback(
    async (tc: { functionCalls?: Array<{ id: string; name: string; args?: Record<string, unknown> }> }) => {
      const a = audioRef.current;
      const tCall = performance.now();
      const lastVoice = a.lastVoiceAt || null;
      a.audioStarted = false;
      const out: Array<{ id: string; name: string; response: { result: unknown } }> = [];
      const rows: Array<{
        tool: string;
        a: number | null;
        b: number;
        s: number | null;
        ok: boolean;
        lastVoice: number | null;
      }> = [];

      for (const fc of tc.functionCalls || []) {
        const t1 = performance.now();
        let result: unknown;
        let ms: number | null = null;
        let ok = true;
        try {
          const r = await runLiveTool(fc);
          result = r.result;
          ms = r.ms;
        } catch (err) {
          result = { error: err instanceof Error ? err.message : String(err) };
          ok = false;
        }
        const t2 = performance.now();
        out.push({ id: fc.id, name: fc.name, response: { result } });
        rows.push({
          tool: fc.name,
          a: lastVoice ? Math.round(tCall - lastVoice) : null,
          b: Math.round(t2 - t1),
          s: ms,
          ok,
          lastVoice,
        });
      }

      if (a.ws && a.ws.readyState === 1) {
        a.ws.send(JSON.stringify({ toolResponse: { functionResponses: out } }));
      }
      const tResp = performance.now();
      a.pendingTools = rows.map((r) => ({ ...r, tResp }));
    },
    [runLiveTool]
  );

  // ---------- Audio ----------
  const clearPlayback = useCallback(() => {
    const a = audioRef.current;
    a.sources.forEach((s) => {
      try {
        s.stop();
      } catch {
        // ignore
      }
    });
    a.sources = [];
    a.nextTime = 0;
  }, []);

  const stopAudio = useCallback(() => {
    const a = audioRef.current;
    a.micOn = false;
    a.pttHeld = false;
    setPttHeld(false);
    clearPlayback();
    try {
      if (a.node) {
        a.node.onaudioprocess = null;
        a.node.disconnect();
      }
    } catch {
      // ignore
    }
    try {
      if (a.stream) a.stream.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
    try {
      if (a.micCtx) void a.micCtx.close();
    } catch {
      // ignore
    }
    try {
      if (a.playCtx) void a.playCtx.close();
    } catch {
      // ignore
    }
    a.node = null;
    a.stream = null;
    a.micCtx = null;
    a.playCtx = null;
  }, [clearPlayback]);

  const closeTranscriber = useCallback(() => {
    const a = audioRef.current;
    const w = a.trWs;
    a.trWs = null;
    a.trReady = false;
    a.trLogId = null;
    try {
      if (w) w.close(1000);
    } catch {
      // ignore
    }
  }, []);

  const playPcm = useCallback(
    (data: string) => {
      const a = audioRef.current;
      if (!a.playCtx) return;
      if (!a.audioStarted) {
        a.audioStarted = true;
        try {
          onFirstAudio();
        } catch (err) {
          console.error('measurement error', err);
        }
      }
      const u = unb64(data);
      const i16 = new Int16Array(u.buffer, u.byteOffset, u.length >> 1);
      const buf = a.playCtx.createBuffer(1, i16.length, 24000);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < i16.length; i++) ch[i] = i16[i] / 32768;
      if (a.stats) a.stats.playSec += buf.duration;
      const s = a.playCtx.createBufferSource();
      s.buffer = buf;
      s.connect(a.playCtx.destination);
      const t = Math.max(a.playCtx.currentTime + 0.02, a.nextTime);
      s.start(t);
      a.nextTime = t + buf.duration;
      a.sources.push(s);
      s.onended = () => {
        a.sources = a.sources.filter((x) => x !== s);
      };
    },
    [onFirstAudio]
  );

  const onMicFrame = useCallback(
    (rawF32: Float32Array) => {
      const a = audioRef.current;
      if (!a.ws || a.ws.readyState !== 1 || (stateRef.current !== 'live' && stateRef.current !== 'paused')) {
        return;
      }
      let f32 = rawF32;
      const now = performance.now();
      let sum = 0;
      for (let i = 0; i < f32.length; i += 4) sum += f32[i] * f32[i];
      const rms = Math.sqrt(sum / (f32.length / 4));
      if (stateRef.current === 'live') setMeterPct(Math.min(100, rms * 400));

      if (a.calib) {
        a.calib.vals.push(rms);
        if (now > a.calib.until) {
          const v = [...a.calib.vals].sort((x, y) => x - y);
          const p90 = v[Math.floor(v.length * 0.9)] || 0;
          const nextGate = Math.min(0.2, +(p90 * 1.6).toFixed(3));
          setGate(nextGate);
          gateRef.current = nextGate;
          a.calib = null;
          appendLog({
            kind: 'sys',
            text: `Shop noise measured. Sounds quieter than ${nextGate} are now ignored.`,
          });
        }
      }

      if (stateRef.current !== 'live' || !a.micCtx) return;
      const auto = modeRef.current === 'auto';
      if (auto && !a.micOn) return;
      if (!auto && !a.pttHeld) return;

      if (auto) {
        const g = Number(gateRef.current) || 0;
        if (rms >= g) a.gateUntil = now + 300;
        if (g > 0 && now > a.gateUntil) f32 = new Float32Array(f32.length);
        if (rms > Math.max(0.02, g * 1.2)) {
          a.lastVoiceAt = now;
          a.heardVoice = true;
        }
      }

      const pcm = downsample(f32, a.micCtx.sampleRate, 16000);
      const i16 = new Int16Array(pcm.length);
      for (let i = 0; i < pcm.length; i++) i16[i] = Math.max(-1, Math.min(1, pcm[i])) * 32767;
      if (a.stats) a.stats.micSec += pcm.length / 16000;

      const frame = JSON.stringify({
        realtimeInput: {
          audio: { data: b64(new Uint8Array(i16.buffer)), mimeType: 'audio/pcm;rate=16000' },
        },
      });
      a.ws.send(frame);
      if (a.trReady && a.trWs && a.trWs.readyState === 1) {
        a.trWs.send(frame);
        if (a.stats) a.stats.trSec += pcm.length / 16000;
      }
    },
    [appendLog]
  );

  const initMic = useCallback(async () => {
    const a = audioRef.current;
    if (!a.micCtx || !a.playCtx) return;
    a.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    await a.micCtx.resume();
    await a.playCtx.resume();
    const src = a.micCtx.createMediaStreamSource(a.stream);
    a.node = a.micCtx.createScriptProcessor(2048, 1, 1);
    a.node.onaudioprocess = (e) => onMicFrame(new Float32Array(e.inputBuffer.getChannelData(0)));
    const mute = a.micCtx.createGain();
    mute.gain.value = 0;
    src.connect(a.node);
    a.node.connect(mute);
    mute.connect(a.micCtx.destination);
  }, [onMicFrame]);

  // ---------- Gemini Live Sockets ----------
  const realtimeCfg = useCallback(() => {
    if (modeRef.current === 'ptt') return { automaticActivityDetection: { disabled: true } };
    const d: Record<string, unknown> = {};
    if (startSensRef.current) d.startOfSpeechSensitivity = startSensRef.current;
    if (endSensRef.current) d.endOfSpeechSensitivity = endSensRef.current;
    const sil = Number(silenceMsRef.current);
    if (sil) d.silenceDurationMs = Math.min(2000, sil);
    const pre = Number(prefixMsRef.current);
    if (pre) d.prefixPaddingMs = pre;
    return Object.keys(d).length ? { automaticActivityDetection: d } : null;
  }, []);

  const openTranscriber = useCallback(() => {
    if (!captionsRef.current || capSrcRef.current !== 'dedicated') return;
    const m = trModelRef.current.trim();
    const key = geminiKeyRef.current.trim();
    const ws = new WebSocket(
      `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(key)}`
    );
    const a = audioRef.current;
    a.trWs = ws;
    a.trReady = false;
    let ready = false;

    ws.onopen = () => {
      const setup: Record<string, unknown> = {
        model: `models/${m}`,
        generationConfig: { responseModalities: ['TEXT'] },
        inputAudioTranscription: { languageCodes: [] },
      };
      if (modeRef.current === 'ptt') {
        setup.realtimeInputConfig = { automaticActivityDetection: { disabled: true } };
      }
      ws.send(JSON.stringify({ setup }));
    };

    ws.onmessage = async (ev) => {
      let msg: Record<string, unknown>;
      try {
        const raw = typeof ev.data === 'string' ? ev.data : await (ev.data as Blob).text();
        msg = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        return;
      }
      if (msg.setupComplete) {
        ready = true;
        a.trReady = true;
        return;
      }
      const sc = msg.serverContent as
        | { interimInputTranscription?: { text?: string }; inputTranscription?: { text?: string } }
        | undefined;
      if (!sc || !captionsRef.current) return;
      if (sc.interimInputTranscription?.text) {
        const t = sc.interimInputTranscription.text;
        if (!a.trLogId) {
          a.trLogId = appendLog({ kind: 'user', text: t });
          a.lastRole = null;
        } else {
          const target = a.trLogId;
          setLogs((prev) => prev.map((x) => (x.id === target ? { ...x, text: t } : x)));
        }
      }
      if (sc.inputTranscription?.text && sc.inputTranscription.text.trim()) {
        const t = sc.inputTranscription.text.trim();
        if (!a.trLogId) {
          appendLog({ kind: 'user', text: t });
        } else {
          const target = a.trLogId;
          setLogs((prev) => prev.map((x) => (x.id === target ? { ...x, text: t } : x)));
        }
        if (a.stats) a.stats.trChars += t.length;
        a.trLogId = null;
        a.lastRole = null;
      }
    };

    ws.onclose = (ev) => {
      if (a.trWs !== ws) return;
      a.trWs = null;
      a.trReady = false;
      if (a.closing || (stateRef.current !== 'live' && stateRef.current !== 'paused')) return;
      if (ready) {
        window.setTimeout(() => {
          if (stateRef.current === 'live' || stateRef.current === 'paused') openTranscriber();
        }, 300);
      } else {
        appendLog({
          kind: 'sys',
          text: `Transcriber ${m} closed (${ev.code}). Switch to "Built-in captions" and Restart if needed.`,
        });
      }
    };
  }, [appendLog]);

  const openSocket = useCallback(() => {
    const m = modelRef.current.trim();
    const key = geminiKeyRef.current.trim();
    const ws = new WebSocket(
      `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(key)}`
    );
    const a = audioRef.current;
    a.ws = ws;
    a.closing = false;

    ws.onopen = () => {
      const setup: Record<string, unknown> = {
        model: `models/${m}`,
        systemInstruction: { parts: [{ text: buildSystemPrompt() }] },
        tools: [{ functionDeclarations: liveDecls(m) }],
      };
      if (a.layout === 0) setup.generationConfig = { responseModalities: ['AUDIO'] };
      else setup.responseModalities = ['AUDIO'];

      if (captionsRef.current) {
        if (capSrcRef.current === 'builtin') setup.inputAudioTranscription = {};
        setup.outputAudioTranscription = {};
      }
      const rc = a.noRtc ? null : realtimeCfg();
      if (rc) setup.realtimeInputConfig = rc;
      ws.send(JSON.stringify({ setup }));
    };

    ws.onmessage = async (ev) => {
      let msg: Record<string, unknown>;
      try {
        const raw = typeof ev.data === 'string' ? ev.data : await (ev.data as Blob).text();
        msg = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        return;
      }
      if (msg.setupComplete) {
        a.micOn = true;
        setAgentStatus(
          'live',
          modeRef.current === 'ptt' ? 'Hold the button and speak.' : 'Speak now.'
        );
        openTranscriber();
        await createSession();
        return;
      }
      const sc = msg.serverContent as
        | {
            interrupted?: boolean;
            modelTurn?: { parts?: Array<{ inlineData?: { data?: string } }> };
            inputTranscription?: { text?: string };
            outputTranscription?: { text?: string };
            turnComplete?: boolean;
          }
        | undefined;
      if (sc) {
        if (sc.interrupted) {
          clearPlayback();
          a.lastRole = null;
          a.lastLogId = null;
          a.audioStarted = false;
        }
        for (const p of sc.modelTurn?.parts || []) {
          if (p.inlineData?.data) playPcm(p.inlineData.data);
        }
        if (sc.inputTranscription?.text && capSrcRef.current === 'builtin') {
          appendCaption('user', sc.inputTranscription.text);
        }
        if (sc.outputTranscription?.text) {
          appendCaption('bot', sc.outputTranscription.text);
        }
        if (sc.turnComplete) {
          a.lastRole = null;
          a.lastLogId = null;
          a.audioStarted = false;
          if (a.stats) a.stats.turns++;
        }
      }
      if (msg.usageMetadata && a.stats) {
        onUsage(msg.usageMetadata as Record<string, unknown>);
      }
      if (msg.toolCall) {
        void handleToolCall(
          msg.toolCall as {
            functionCalls?: Array<{ id: string; name: string; args?: Record<string, unknown> }>;
          }
        );
      }
      if (msg.goAway) {
        appendLog({
          kind: 'sys',
          text: 'Google will end this session soon. Press Restart to continue.',
        });
      }
    };

    ws.onclose = (ev) => {
      if (a.closing || a.ws !== ws) return;
      if (stateRef.current === 'connecting' && ev.code === 1007 && a.layout === 0 && !a.retried) {
        a.layout = 1;
        a.retried = true;
        openSocket();
        return;
      }
      if (stateRef.current === 'connecting' && ev.code === 1007 && !a.noRtc && realtimeCfg()) {
        a.noRtc = true;
        appendLog({
          kind: 'sys',
          text: 'Gemini did not accept noise settings; running with default listening.',
        });
        openSocket();
        return;
      }
      if (a.flushTimer) window.clearInterval(a.flushTimer);
      void flushSession(true);
      a.sessionId = null;
      closeTranscriber();
      stopAudio();
      setAgentStatus('ended', `Connection closed (${ev.code}) ${ev.reason || ''}`.trim());
    };
  }, [
    appendCaption,
    appendLog,
    clearPlayback,
    closeTranscriber,
    createSession,
    flushSession,
    handleToolCall,
    liveDecls,
    onUsage,
    openTranscriber,
    playPcm,
    realtimeCfg,
    setAgentStatus,
    stopAudio,
  ]);

  // ---------- Session Controls ----------
  const startSession = async () => {
    if (!backendReady) {
      setAgentStatus('idle', backendStatus || 'Waiting for backend connection.');
      return;
    }
    if (!geminiKey.trim()) {
      setShowSettings(true);
      setAgentStatus('idle', 'Add VITE_GEMINI_API_KEY in .env.local or enter it below.');
      return;
    }
    setAgentStatus('connecting', 'Connecting to Gemini Live...');
    const a = audioRef.current;
    a.layout = 0;
    a.retried = false;
    a.noRtc = false;
    a.lastRole = null;
    a.lastLogId = null;
    a.heardVoice = false;
    a.lastVoiceAt = 0;
    a.pendingTools = null;
    a.audioStarted = false;
    a.micCtx = new AudioContext();
    a.playCtx = new AudioContext({ sampleRate: 24000 });
    try {
      await initMic();
      openSocket();
    } catch (err) {
      stopAudio();
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Error: microphone permission was blocked.'
          : `Error: ${err instanceof Error ? err.message : String(err)}`;
      setAgentStatus('ended', msg);
    }
  };

  const pauseResume = () => {
    const a = audioRef.current;
    if (agentState === 'live') {
      a.micOn = false;
      clearPlayback();
      if (mode === 'auto' && a.ws && a.ws.readyState === 1) {
        a.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
      }
      if (mode === 'auto' && a.trReady && a.trWs && a.trWs.readyState === 1) {
        a.trWs.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
      }
      setAgentStatus('paused', 'Microphone is off.');
    } else if (agentState === 'paused') {
      a.micOn = true;
      setAgentStatus('live', mode === 'ptt' ? 'Hold the button and speak.' : 'Speak now.');
    }
  };

  const endSession = useCallback(
    (msg = 'Session ended.') => {
      const a = audioRef.current;
      a.closing = true;
      if (a.flushTimer) window.clearInterval(a.flushTimer);
      try {
        if (a.ws) a.ws.close(1000);
      } catch {
        // ignore
      }
      a.ws = null;
      void flushSession(true);
      a.sessionId = null;
      closeTranscriber();
      stopAudio();
      setPending(null);
      pendingRef.current = null;
      setAgentStatus('ended', msg);
    },
    [closeTranscriber, flushSession, setAgentStatus, stopAudio]
  );

  const restartSession = async () => {
    endSession('Restarting...');
    await startSession();
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      const a = audioRef.current;
      a.closing = true;
      if (a.flushTimer) window.clearInterval(a.flushTimer);
      try {
        if (a.ws) a.ws.close(1000);
      } catch {
        // ignore
      }
      closeTranscriber();
      stopAudio();
    };
  }, [closeTranscriber, stopAudio]);

  // ---------- Push-to-Talk & Spacebar ----------
  const pttDown = useCallback(() => {
    const a = audioRef.current;
    if (
      stateRef.current !== 'live' ||
      modeRef.current !== 'ptt' ||
      a.pttHeld ||
      !a.ws ||
      a.ws.readyState !== 1
    ) {
      return;
    }
    clearPlayback();
    a.audioStarted = false;
    a.pttHeld = true;
    setPttHeld(true);
    a.ws.send(JSON.stringify({ realtimeInput: { activityStart: {} } }));
    if (a.trReady && a.trWs && a.trWs.readyState === 1) {
      a.trWs.send(JSON.stringify({ realtimeInput: { activityStart: {} } }));
    }
  }, [clearPlayback]);

  const pttUp = useCallback(() => {
    const a = audioRef.current;
    if (!a.pttHeld) return;
    const tRelease = performance.now();
    setPttHeld(false);
    window.setTimeout(() => {
      a.pttHeld = false;
      if (a.ws && a.ws.readyState === 1) {
        a.ws.send(JSON.stringify({ realtimeInput: { activityEnd: {} } }));
      }
      if (a.trReady && a.trWs && a.trWs.readyState === 1) {
        a.trWs.send(JSON.stringify({ realtimeInput: { activityEnd: {} } }));
      }
      a.lastVoiceAt = tRelease;
      a.heardVoice = true;
    }, 150);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName || '';
      if (
        e.code === 'Space' &&
        !e.repeat &&
        modeRef.current === 'ptt' &&
        stateRef.current === 'live' &&
        !/INPUT|SELECT|TEXTAREA/.test(tag)
      ) {
        e.preventDefault();
        pttDown();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' && modeRef.current === 'ptt') pttUp();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
    };
  }, [pttDown, pttUp]);

  const applyPreset = (p: string) => {
    setPreset(p);
    if (p === 'quiet') {
      setStartSens('');
      setEndSens('');
      setSilenceMs('');
      setPrefixMs('');
      setMode('auto');
      setGate(0);
    } else if (p === 'busy') {
      setStartSens('START_SENSITIVITY_LOW');
      setEndSens('END_SENSITIVITY_LOW');
      setSilenceMs('1000');
      setPrefixMs('300');
      setMode('auto');
    } else if (p === 'loud') {
      setStartSens('START_SENSITIVITY_LOW');
      setEndSens('END_SENSITIVITY_LOW');
      setSilenceMs('1000');
      setPrefixMs('300');
      setMode('ptt');
      setGate(0);
    }
  };

  const listModels = async () => {
    try {
      setModelStatus('Loading models...');
      let all: Array<{ name: string; supportedGenerationMethods?: string[] }> = [];
      let tok = '';
      do {
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100${
            tok ? `&pageToken=${encodeURIComponent(tok)}` : ''
          }`,
          { headers: { 'x-goog-api-key': geminiKey.trim() } }
        );
        const j = (await r.json()) as {
          models?: Array<{ name: string; supportedGenerationMethods?: string[] }>;
          nextPageToken?: string;
          error?: { message?: string };
        };
        if (!r.ok) throw new Error(j.error?.message || 'Could not list models');
        all = all.concat(j.models || []);
        tok = j.nextPageToken || '';
      } while (tok);

      const live = all
        .filter((m) => (m.supportedGenerationMethods || []).includes('bidiGenerateContent'))
        .map((m) => m.name.replace('models/', ''))
        .sort();
      const trs = live.filter((n) => /transcribe/i.test(n));
      const agents = live.filter((n) => !/transcribe/i.test(n));
      if (agents.length) setAgentModels(agents);
      if (trs.length) setTrModels(trs);
      setModelStatus(`${agents.length} voice models & ${trs.length} transcription models found.`);
    } catch (err) {
      setModelStatus(err instanceof Error ? err.message : 'Failed to list models');
    }
  };

  const voiceDbValues = measures
    .filter((x) => x.a != null && x.b != null)
    .map((x) => (x.a as number) + (x.b as number));

  const pillLabel: Record<AgentState, string> = {
    idle: 'Idle',
    connecting: 'Connecting...',
    live: 'Listening',
    paused: 'Paused',
    ended: 'Ended',
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Connection Status Banner */}
      <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-3.5 shadow-sm flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                backendReady ? 'bg-success' : 'bg-discount-gold'
              }`}
            />
            <span className="font-title text-title-sm text-light-secondary font-bold">
              Voice Pilot Console
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {ENV_GEMINI_KEY && isSupabaseConfigured ? (
              <span className="rounded-full bg-light-surface-container-low border border-light-outline-variant px-2.5 py-0.5 font-label text-label-sm text-success font-semibold">
                .env.local loaded
              </span>
            ) : (
              <span className="rounded-full bg-light-error-container text-light-on-error-container px-2.5 py-0.5 font-label text-label-sm font-semibold">
                Keys needed in .env.local
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              className="rounded-full border border-light-outline-variant px-2.5 py-1 font-label text-label-sm text-light-secondary"
            >
              {showSettings ? 'Hide Settings' : 'Settings'}
            </button>
          </div>
        </div>
        <p className="font-body text-body-sm text-light-on-surface-variant">{backendStatus}</p>
      </section>

      {/* Collapsible Gemini & Noise Settings */}
      {showSettings ? (
        <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3">
          <h2 className="font-title text-title-sm text-light-secondary font-bold">
            Gemini & Noise Settings
          </h2>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-sm text-light-on-surface-variant">
              Gemini API Key {ENV_GEMINI_KEY ? '(pre-loaded from .env.local)' : ''}
            </span>
            <input
              type="password"
              value={geminiKey}
              onChange={(e) => {
                setGeminiKey(e.target.value);
                try {
                  localStorage.setItem('pmp_geminiKey', e.target.value);
                } catch {
                  // ignore
                }
              }}
              placeholder="AIza..."
              className="w-full rounded-lg border border-light-outline-variant bg-light-surface-container-low px-3 py-2 font-body text-body-sm"
            />
          </label>

          <div className="flex gap-2 items-end">
            <label className="flex-1 flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Live Voice Model
              </span>
              <input
                list="vp-models"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full rounded-lg border border-light-outline-variant bg-light-surface-container-low px-3 py-2 font-body text-body-sm"
              />
              <datalist id="vp-models">
                {agentModels.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>
            <button
              type="button"
              onClick={() => void listModels()}
              className="rounded-lg border border-light-outline-variant px-3 py-2 font-label text-label-sm font-semibold text-light-secondary shrink-0"
            >
              List models
            </button>
          </div>
          {modelStatus ? (
            <p className="font-body text-body-sm text-light-on-surface-variant">{modelStatus}</p>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Setting preset
              </span>
              <select
                value={preset}
                onChange={(e) => applyPreset(e.target.value)}
                className="rounded-lg border border-light-outline-variant bg-light-surface-container-low px-2.5 py-2 font-body text-body-sm"
              >
                <option value="">Choose a preset...</option>
                <option value="quiet">Quiet room</option>
                <option value="busy">Busy counter</option>
                <option value="loud">Very noisy (PTT)</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Listening mode
              </span>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as ListeningMode)}
                className="rounded-lg border border-light-outline-variant bg-light-surface-container-low px-2.5 py-2 font-body text-body-sm"
              >
                <option value="auto">Hands-free</option>
                <option value="ptt">Push-to-talk</option>
              </select>
            </label>
          </div>

          <div className="flex gap-2 items-end">
            <label className="flex-1 flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant">
                Noise gate (0 = off)
              </span>
              <input
                type="number"
                min={0}
                max={0.2}
                step={0.005}
                value={gate}
                onChange={(e) => setGate(Number(e.target.value) || 0)}
                className="rounded-lg border border-light-outline-variant bg-light-surface-container-low px-3 py-2 font-body text-body-sm"
              />
            </label>
            <button
              type="button"
              disabled={agentState !== 'live' && agentState !== 'paused'}
              onClick={() => {
                audioRef.current.calib = { until: performance.now() + 3000, vals: [] };
                appendLog({
                  kind: 'sys',
                  text: 'Measuring background noise for 3 seconds. Stay quiet.',
                });
              }}
              className="rounded-lg border border-light-outline-variant px-3 py-2 font-label text-label-sm text-light-secondary disabled:opacity-40"
            >
              Measure noise (3s)
            </button>
          </div>

          <label className="flex items-center gap-2 font-body text-body-sm text-light-on-surface">
            <input
              type="checkbox"
              checked={captions}
              onChange={(e) => setCaptions(e.target.checked)}
            />
            Show live captions
          </label>

          {captions ? (
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  Caption source
                </span>
                <select
                  value={capSrc}
                  onChange={(e) => setCapSrc(e.target.value as CaptionSource)}
                  className="rounded-lg border border-light-outline-variant bg-light-surface-container-low px-2.5 py-2 font-body text-body-sm"
                >
                  <option value="dedicated">Separate transcriber</option>
                  <option value="builtin">Built-in captions</option>
                </select>
              </label>
              {capSrc === 'dedicated' ? (
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant">
                    Transcriber model
                  </span>
                  <input
                    list="vp-tr-models"
                    value={trModel}
                    onChange={(e) => setTrModel(e.target.value)}
                    className="rounded-lg border border-light-outline-variant bg-light-surface-container-low px-2.5 py-2 font-body text-body-sm"
                  />
                  <datalist id="vp-tr-models">
                    {trModels.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                </label>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Talk to the Agent */}
      <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-title text-title-md text-light-secondary font-bold">
            Talk to the Voice Agent
          </h2>
          <span
            className={`rounded-full px-3 py-0.5 font-label text-label-sm font-bold ${
              agentState === 'live'
                ? 'bg-success text-on-success'
                : 'bg-light-surface-container-low text-light-secondary border border-light-outline-variant'
            }`}
          >
            {pillLabel[agentState]}
          </span>
        </div>

        <p className="font-body text-body-sm text-light-on-surface-variant">
          Try saying: <strong>"Change Maggi price to 15"</strong>, then <strong>"yes"</strong>,
          then <strong>"undo that"</strong>.
        </p>

        <div className="grid grid-cols-4 gap-2">
          <button
            type="button"
            disabled={!(agentState === 'idle' || agentState === 'ended') || !backendReady}
            onClick={() => void startSession()}
            className="rounded-lg bg-light-secondary text-light-on-secondary py-3 font-label text-label-md font-bold disabled:opacity-40"
          >
            Start
          </button>
          <button
            type="button"
            disabled={!(agentState === 'live' || agentState === 'paused')}
            onClick={pauseResume}
            className="rounded-lg border border-light-outline-variant bg-light-surface-container-low py-3 font-label text-label-md font-semibold text-light-secondary disabled:opacity-40"
          >
            {agentState === 'paused' ? 'Resume' : 'Pause'}
          </button>
          <button
            type="button"
            disabled={
              !(agentState === 'connecting' || agentState === 'live' || agentState === 'paused')
            }
            onClick={() => endSession()}
            className="rounded-lg border border-light-error text-light-error py-3 font-label text-label-md font-semibold disabled:opacity-40"
          >
            End
          </button>
          <button
            type="button"
            disabled={!(agentState === 'live' || agentState === 'paused' || agentState === 'ended')}
            onClick={() => void restartSession()}
            className="rounded-lg border border-light-outline-variant bg-light-surface-container-low py-3 font-label text-label-md font-semibold text-light-secondary disabled:opacity-40"
          >
            Restart
          </button>
        </div>

        {mode === 'ptt' ? (
          <button
            type="button"
            disabled={agentState !== 'live'}
            onPointerDown={(e) => {
              e.preventDefault();
              pttDown();
            }}
            onPointerUp={pttUp}
            onPointerLeave={pttUp}
            onPointerCancel={pttUp}
            className={`w-full rounded-xl py-5 font-title text-title-sm font-bold border transition-colors select-none touch-none disabled:opacity-40 ${
              pttHeld
                ? 'bg-light-secondary text-light-on-secondary border-light-secondary'
                : 'bg-light-surface-container-low text-light-secondary border-light-outline-variant'
            }`}
          >
            Hold to talk (or hold Space bar)
          </button>
        ) : null}

        {stateMsg ? (
          <p className="font-body text-body-sm text-light-on-surface-variant">{stateMsg}</p>
        ) : null}

        {/* Audio Meter */}
        <div className="h-2 rounded-full bg-light-surface-container-low overflow-hidden">
          <div
            className="h-full bg-success transition-all duration-75"
            style={{ width: `${meterPct}%` }}
          />
        </div>

        {/* Pending Confirmation Box */}
        {pending ? (
          <div className="rounded-xl border-2 border-success bg-light-surface-container-low p-3 flex flex-col gap-2">
            <p className="font-body text-body-md text-light-secondary font-semibold">
              {pending.preview}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  const r = await doConfirm();
                  sendText(
                    `[App note] The owner pressed the Confirm button. Result: ${JSON.stringify(r)}. Tell the owner briefly.`
                  );
                }}
                className="flex-1 rounded-lg bg-light-secondary text-light-on-secondary py-2 font-label text-label-md font-bold"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => {
                  const r = doCancel();
                  sendText(
                    `[App note] The owner pressed the Cancel button. Result: ${JSON.stringify(r)}. Tell the owner briefly.`
                  );
                }}
                className="flex-1 rounded-lg border border-light-outline-variant bg-light-surface-container-lowest py-2 font-label text-label-md font-semibold text-light-secondary"
              >
                Cancel
              </button>
            </div>
            <p className="font-body text-[11px] text-light-on-surface-variant">
              You can also say "yes" or "no" by voice.
            </p>
          </div>
        ) : null}

        {/* Transcript & Tool Log */}
        {logs.length > 0 ? (
          <div
            ref={logScrollRef}
            className="max-h-60 overflow-y-auto flex flex-col gap-1.5 pt-1 border-t border-light-outline-variant"
          >
            {logs.map((entry) => {
              if (entry.kind === 'tool') {
                return (
                  <details
                    key={entry.id}
                    className={`text-xs rounded-lg px-2.5 py-1.5 bg-light-surface-container-low ${
                      entry.isError ? 'text-light-error' : 'text-light-on-surface-variant'
                    }`}
                  >
                    <summary className="cursor-pointer font-semibold">{entry.text}</summary>
                    <pre className="mt-1 whitespace-pre-wrap break-words text-[11px]">
                      {entry.details}
                    </pre>
                  </details>
                );
              }
              if (entry.kind === 'sys') {
                return (
                  <div
                    key={entry.id}
                    className="text-center text-xs text-light-on-surface-variant py-0.5"
                  >
                    {entry.text}
                  </div>
                );
              }
              return (
                <div
                  key={entry.id}
                  className={`max-w-[90%] rounded-xl px-3 py-1.5 text-sm whitespace-pre-wrap break-words ${
                    entry.kind === 'user'
                      ? 'self-end bg-light-secondary text-light-on-secondary'
                      : 'self-start bg-light-surface-container-low text-light-secondary'
                  }`}
                >
                  {entry.text}
                </div>
              );
            })}
          </div>
        ) : null}
      </section>

      {/* Live Action Log + One-Click Undo */}
      <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-title text-title-md text-light-secondary font-bold">
            Live Action Log (this store)
          </h2>
          <button
            type="button"
            disabled={!backendReady || undoBusy}
            onClick={() => void handleUndoClick()}
            className="rounded-full border border-light-outline-variant bg-light-surface-container-low px-3 py-1 font-label text-label-sm font-bold text-light-secondary hover:bg-light-secondary hover:text-light-on-secondary transition-colors disabled:opacity-40"
          >
            {undoBusy ? 'Checking...' : 'Undo Last Change'}
          </button>
        </div>

        {auditError ? (
          <p className="font-body text-body-sm text-light-error">
            Could not load action log: {auditError}
          </p>
        ) : auditRows.length === 0 ? (
          <p className="font-body text-body-sm text-light-on-surface-variant">
            No actions yet. Price and stock updates will appear here automatically.
          </p>
        ) : (
          <div className="flex flex-col divide-y divide-light-outline-variant">
            {auditRows.map((row, idx) => (
              <div
                key={row.log_id || `${row.created_at}-${idx}`}
                className="py-2 flex items-center gap-2 text-sm"
              >
                <time className="text-xs text-light-on-surface-variant shrink-0 font-mono">
                  {toIST(row.created_at)}
                </time>
                <span
                  className={`flex-1 ${
                    row.undone_at ? 'line-through text-light-on-surface-variant' : 'text-light-secondary'
                  }`}
                >
                  {row.action}
                </span>
                {row.undone_at ? (
                  <span className="rounded-full border border-light-outline-variant px-2 py-0.5 text-[11px] text-light-on-surface-variant">
                    undone
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Collapsible Measurements */}
      <section className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant p-4 shadow-sm flex flex-col gap-2">
        <button
          type="button"
          onClick={() => setShowMetrics((v) => !v)}
          className="flex items-center justify-between text-left"
        >
          <span className="font-title text-title-sm text-light-secondary font-bold">
            Latency & Cost Measurements
          </span>
          <span className="font-label text-label-sm text-light-on-surface-variant">
            {showMetrics ? 'Hide' : 'Show'}
          </span>
        </button>

        {showMetrics ? (
          <div className="flex flex-col gap-2 pt-1">
            <p className="font-body text-xs text-light-on-surface-variant">{statsText}</p>
            {measures.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-light-outline-variant text-light-on-surface-variant">
                      <th className="text-left py-1 pr-2">Tool</th>
                      <th className="text-right py-1 px-1">Heard→ask</th>
                      <th className="text-right py-1 px-1">DB RT</th>
                      <th className="text-right py-1 px-1">Fn</th>
                      <th className="text-right py-1 px-1">→Sound</th>
                      <th className="text-right py-1 px-1">Total</th>
                      <th className="text-right py-1 pl-1">Voice→DB</th>
                    </tr>
                  </thead>
                  <tbody>
                    {measures.map((m, i) => (
                      <tr key={i} className="border-b border-light-outline-variant/50">
                        <td className="text-left py-1 pr-2">{m.tool}</td>
                        <td className="text-right py-1 px-1">{m.a ?? '-'}</td>
                        <td className="text-right py-1 px-1">{m.b ?? '-'}</td>
                        <td className="text-right py-1 px-1">{m.s ?? '-'}</td>
                        <td className="text-right py-1 px-1">{m.c ?? '-'}</td>
                        <td className="text-right py-1 px-1">{m.t ?? '-'}</td>
                        <td className="text-right py-1 pl-1">
                          {m.a != null && m.b != null ? m.a + m.b : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {voiceDbValues.length > 0 ? (
              <p className="font-body text-xs text-light-on-surface-variant">
                Voice → DB over last {voiceDbValues.length} calls: median{' '}
                {pct(voiceDbValues, 0.5)} ms, p95 {pct(voiceDbValues, 0.95)} ms
              </p>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
};
