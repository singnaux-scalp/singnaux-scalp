import { GoogleGenAI } from '@google/genai';
import type {
  AIProvidersStatus,
  ChatMessage,
  CustomStrategySpec,
  InstrumentSymbol,
  MarketMeta,
  SignalRecord,
  StrategyAnalysisResult,
  Timeframe,
} from '../src/shared/types.js';

const GEMINI_MODEL = 'gemini-helium';
const OPENAI_MODEL = 'gpt-4o-mini';

let geminiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!geminiClient) {
    geminiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return geminiClient;
}

export function getAIProvidersStatus(): AIProvidersStatus {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  return {
    gemini: {
      configured: Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'),
      model: GEMINI_MODEL,
      label: 'Gemini',
    },
    openai: {
      configured: Boolean(openaiKey && openaiKey !== 'MY_OPENAI_API_KEY'),
      model: OPENAI_MODEL,
      label: 'GPT (OpenAI)',
    },
  };
}

export interface StrategyLabContext {
  symbol: InstrumentSymbol;
  timeframe: Timeframe;
  meta: MarketMeta | null;
  analysis: StrategyAnalysisResult | null;
  recentSignals: SignalRecord[];
}

function buildSystemInstruction(ctx: StrategyLabContext): string {
  const metaText = ctx.meta
    ? `Instrument actif : ${ctx.symbol} (${ctx.meta.yahooSymbol}, ${ctx.meta.exchange}) | Prix : ${ctx.meta.lastPrice} | Mode flux : ${ctx.meta.feedMode} (${ctx.meta.provider}) | Variation : ${ctx.meta.change} (${ctx.meta.changePercent}%) | Dernière cotation : ${ctx.meta.lastMarketTime}`
    : `Instrument actif : ${ctx.symbol} (aucune donnée reçue pour le moment)`;

  const analysisText = ctx.analysis
    ? `Stratégie active : ${ctx.analysis.strategyName} | Timeframe : ${ctx.timeframe} | Tendance : ${ctx.analysis.trend} | Position range : ${ctx.analysis.zonePosition} | Kill Zone : ${ctx.analysis.activeKillZone || 'hors Kill Zone'}
Vérifications de règles : ${ctx.analysis.ruleChecks.map((r) => `${r.label}: ${r.detail}`).join(' ; ')}
Dernières configurations rejetées : ${
        ctx.analysis.rejectedSetups.length
          ? ctx.analysis.rejectedSetups.map((s) => `${s.direction} @ ${s.price} (${s.reason})`).join(' | ')
          : 'aucune'
      }`
    : 'Aucune analyse active.';

  const signalsText = ctx.recentSignals.length
    ? ctx.recentSignals
        .slice(0, 5)
        .map(
          (s) =>
            `${s.direction} ${s.instrument} ${s.timeframe} (${s.strategyName}) Entrée=${s.entryPrice} SL=${s.stopLoss} TP1=${s.tp1} TP2=${s.tp2} Confiance=${s.confidence}% Statut=${s.outcome}`
        )
        .join('\n')
    : 'Aucun signal récent enregistré.';

  return `Tu es un ingénieur quantitatif et analyste professionnel des marchés Futures (NQ, ES, GC, YM) intégré à l'application AI-01 Trading Assistant.
Langue obligatoire : Français clair, concis, structuré et professionnel.

RÈGLES ABSOLUES :
1. N'invente jamais de prix, de signaux ou de statistiques fictives. Appuie-toi uniquement sur le contexte réel ci-dessous.
2. Cette application est uniquement dédiée à l'analyse et aux signaux (aucune exécution automatique d'ordres).
3. Lorsque l'utilisateur explique une nouvelle stratégie de trading :
   - Reformule et décompose en règles précises et programmables.
   - Pose 2 à 3 questions ciblées s'il manque un paramètre essentiel (timeframe, SL, TP, invalidation, filtre horaire).
   - Précise clairement : conditions d'entrée BUY/SELL, Stop Loss, Take Profit, conditions d'invalidation, timeframes recommandés et ratio R:R.
   - Indique si la stratégie est prête à être enregistrée dans le moteur via le bouton « Générer la fiche technique ».
4. Lorsque l'utilisateur interroge un signal détecté ou rejeté, explique rigoureusement les conditions techniques vérifiées et ce qui manquait.

CONTEXTE DE MARCHÉ RÉEL ACTUEL :
${metaText}
${analysisText}
Derniers signaux :
${signalsText}`;
}

export async function sendAIChat(params: {
  provider: 'gemini' | 'openai';
  message: string;
  history: ChatMessage[];
  context: StrategyLabContext;
}): Promise<{ content: string; model: string }> {
  const systemInstruction = buildSystemInstruction(params.context);
  const recentHistory = params.history.slice(-10);

  if (params.provider === 'gemini') {
    const ai = getGeminiClient();
    if (!ai) {
      throw new Error(
        'La clé GEMINI_API_KEY n’est pas configurée côté serveur. Vérifiez Settings > Secrets.'
      );
    }

    const inputTranscript = [
      ...recentHistory.map((m) => `${m.role === 'user' ? 'Utilisateur' : 'Assistant'}: ${m.content}`),
      `Utilisateur: ${params.message}`,
    ].join('\n\n');

    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction: systemInstruction,
      input: inputTranscript,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      throw new Error('Réponse vide reçue de Gemini.');
    }
    return { content: text, model: GEMINI_MODEL };
  }

  // OpenAI GPT provider (strictly optional — only checked when user selects GPT)
  const openAiKey = process.env.OPENAI_API_KEY;
  if (!openAiKey || openAiKey === 'MY_OPENAI_API_KEY') {
    throw new Error(
      "GPT (OpenAI) est facultatif et n'est pas encore configuré côté serveur. Ajoutez OPENAI_API_KEY ultérieurement dans Settings > Secrets pour l'activer, ou sélectionnez Gemini pour continuer immédiatement."
    );
  }

  const messages = [
    { role: 'system', content: systemInstruction },
    ...recentHistory.map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: m.content,
    })),
    { role: 'user', content: params.message },
  ];

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${openAiKey}`,
    },
    body: JSON.stringify({
      model: OPENAI_MODEL,
      messages,
      temperature: 0.4,
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Erreur OpenAI HTTP ${response.status} : ${errText.slice(0, 200)}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error('Réponse vide reçue de GPT (OpenAI).');
  }
  return { content, model: OPENAI_MODEL };
}

export async function extractStrategySpec(params: {
  history: ChatMessage[];
  customDescription?: string;
}): Promise<{ name: string; description: string; spec: CustomStrategySpec }> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY requise côté serveur pour extraire une fiche technique structurée.');
  }

  const transcript = [
    ...params.history.slice(-14).map((m) => `${m.role === 'user' ? 'Trader' : 'Analyste'}: ${m.content}`),
    params.customDescription ? `Précision supplémentaire : ${params.customDescription}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const prompt = `Analyse la conversation suivante entre un trader Futures et un assistant IA, puis génère la spécification technique JSON complète d'une stratégie de trading programmable en français.
Évalue honnêtement "completenessScore" (0-100), "readyToImplement" (true uniquement si entrée, SL, TP et invalidation sont clairs) et liste "missingDetails" s'il manque des précisions.
Choisis "baseEngine" parmi "ict", "smc" ou "second_entry" selon le moteur quantitatif le plus proche.

Conversation :
${transcript}`;

  const interaction = await ai.interactions.create({
    model: GEMINI_MODEL,
    input: prompt,
    system_instruction:
      'Tu es un architecte de systèmes de trading quantitatifs. Retourne uniquement un JSON strict conforme au schéma demandé, en français.',
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          description: { type: 'string' },
          spec: {
            type: 'object',
            properties: {
              objective: { type: 'string' },
              instruments: { type: 'array', items: { type: 'string' } },
              timeframes: { type: 'array', items: { type: 'string' } },
              entryLongRules: { type: 'array', items: { type: 'string' } },
              entryShortRules: { type: 'array', items: { type: 'string' } },
              stopLossRule: { type: 'string' },
              takeProfitRule: { type: 'string' },
              invalidationRule: { type: 'string' },
              indicators: { type: 'array', items: { type: 'string' } },
              riskRewardTarget: { type: 'number' },
              completenessScore: { type: 'number' },
              readyToImplement: { type: 'boolean' },
              missingDetails: { type: 'array', items: { type: 'string' } },
              baseEngine: { type: 'string' },
            },
            required: [
              'objective',
              'instruments',
              'timeframes',
              'entryLongRules',
              'entryShortRules',
              'stopLossRule',
              'takeProfitRule',
              'invalidationRule',
              'indicators',
              'riskRewardTarget',
              'completenessScore',
              'readyToImplement',
              'missingDetails',
              'baseEngine',
            ],
          },
        },
        required: ['name', 'description', 'spec'],
      },
    },
  });

  const raw = interaction.output_text?.trim();
  if (!raw) throw new Error('Extraction impossible : réponse vide.');
  const parsed = JSON.parse(raw) as {
    name: string;
    description: string;
    spec: CustomStrategySpec;
  };

  // Sanitize arrays against allowed enums
  const validInstruments = (['NQ', 'ES', 'GC', 'YM'] as InstrumentSymbol[]).filter((s) =>
    parsed.spec.instruments?.includes(s)
  );
  const validTfs = (['1m', '2m', '5m', '15m', '30m', '1h', '4h'] as Timeframe[]).filter((t) =>
    parsed.spec.timeframes?.includes(t)
  );
  const baseEngine =
    parsed.spec.baseEngine === 'smc' || parsed.spec.baseEngine === 'second_entry'
      ? parsed.spec.baseEngine
      : 'ict';

  return {
    name: parsed.name?.slice(0, 60) || 'Stratégie personnalisée',
    description: parsed.description?.slice(0, 300) || '',
    spec: {
      ...parsed.spec,
      instruments: validInstruments.length ? validInstruments : ['NQ', 'ES'],
      timeframes: validTfs.length ? validTfs : ['5m', '15m'],
      baseEngine,
      riskRewardTarget: Math.max(1, Math.min(10, Number(parsed.spec.riskRewardTarget) || 2)),
      completenessScore: Math.max(0, Math.min(100, Math.round(Number(parsed.spec.completenessScore) || 0))),
    },
  };
}
