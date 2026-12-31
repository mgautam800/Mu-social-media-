import { GoogleGenAI } from '@google/genai';
import type { MuDatabase, UserRecord } from './types.ts';

export type SafetyDecision = {
  isAdultFlagged: boolean;
  moderationStatus: 'safe' | 'blurred' | 'blocked';
  reason: string;
  categories: string[];
  confidence: number;
  engine: 'rules' | 'gemini+rules';
};

// Always-on multilingual (English + Hindi/Hinglish) explicit/adult safety patterns.
// Runs synchronously so adult content is screened immediately even if AI quota/key is unavailable.
const BLOCK_PATTERNS: { label: string; re: RegExp }[] = [
  {
    label: 'explicit_adult',
    re: /\b(porn|porno|pornography|xxx|xnxx|xvideos|pornhub|nude\s*video|sex\s*video|blowjob|handjob|hardcore|hentai|nsfw|onlyfans\s*leak|mms\s*leak|sex\s*tape|nangi|nanga\s*video|chudai|lund|choot|bhabhi\s*hot\s*sex|randi|call\s*girl|escort\s*service|paid\s*sex|cam\s*girl|strip\s*show)\b/i,
  },
  {
    label: 'sexual_solicitation',
    re: /\b(full\s*service\s*available|video\s*call\s*sex|paid\s*fun|real\s*meet\s*paid|dm\s*for\s*nudes|send\s*nudes|nudes\s*available|sex\s*chat\s*paid|whatsapp\s*sex)\b/i,
  },
  {
    label: 'non_consensual_or_minor_risk',
    re: /\b(minor\s*sex|child\s*porn|underage\s*nude|school\s*girl\s*mms|hidden\s*cam\s*bath|bathroom\s*leak)\b/i,
  },
];

const BLUR_PATTERNS: { label: string; re: RegExp }[] = [
  {
    label: 'suggestive_adult',
    re: /\b(18\+|adult\s*only|nudity|topless|semi\s*nude|bikini\s*leak|erotic|hot\s*scene|bold\s*scene|intimate\s*video|sexy\s*dance|lingerie\s*show|sensual\s*video|gandi\s*video|ashleel|vulgar|double\s*meaning\s*18\+|blue\s*film)\b/i,
  },
];

export function calculateAgeYears(dobStr?: string | null): number | null {
  if (!dobStr || typeof dobStr !== 'string') return null;
  const trimmed = dobStr.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dob = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(dob.getTime()) ||
    dob.getUTCFullYear() !== year ||
    dob.getUTCMonth() !== month - 1 ||
    dob.getUTCDate() !== day
  ) {
    return null;
  }
  const now = new Date();
  let age = now.getUTCFullYear() - year;
  const mDiff = now.getUTCMonth() + 1 - month;
  if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < day)) {
    age -= 1;
  }
  if (age < 0 || age > 125) return null;
  return age;
}

export function isAdult18Plus(dobStr?: string | null): boolean {
  const age = calculateAgeYears(dobStr);
  return age !== null && age >= 18;
}

export function runRuleBasedSafetyCheck(combinedText: string): SafetyDecision {
  const text = combinedText.trim();
  if (!text) {
    return {
      isAdultFlagged: false,
      moderationStatus: 'safe',
      reason: 'No text flagged.',
      categories: [],
      confidence: 0.9,
      engine: 'rules',
    };
  }

  const blockHits: string[] = [];
  for (const p of BLOCK_PATTERNS) {
    if (p.re.test(text)) blockHits.push(p.label);
  }
  if (blockHits.length > 0) {
    return {
      isAdultFlagged: true,
      moderationStatus: 'blocked',
      reason: `Explicit/adult content detected (${blockHits.join(', ')}). Content hidden and account temporarily frozen until removed.`,
      categories: blockHits,
      confidence: 0.97,
      engine: 'rules',
    };
  }

  const blurHits: string[] = [];
  for (const p of BLUR_PATTERNS) {
    if (p.re.test(text)) blurHits.push(p.label);
  }
  if (blurHits.length > 0) {
    return {
      isAdultFlagged: true,
      moderationStatus: 'blurred',
      reason: `Potentially adult/suggestive content detected (${blurHits.join(', ')}). Content blurred pending review and account frozen until removed.`,
      categories: blurHits,
      confidence: 0.84,
      engine: 'rules',
    };
  }

  return {
    isAdultFlagged: false,
    moderationStatus: 'safe',
    reason: 'Passed M&U safety check.',
    categories: [],
    confidence: 0.85,
    engine: 'rules',
  };
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export async function screenContentForAdultSafety(input: {
  title?: string;
  description?: string;
  caption?: string;
  text?: string;
  hashtags?: string[];
  filename?: string;
}): Promise<SafetyDecision> {
  const combined = [
    input.title || '',
    input.description || '',
    input.caption || '',
    input.text || '',
    (input.hashtags || []).join(' '),
    input.filename || '',
  ]
    .filter(Boolean)
    .join(' | ');

  const ruleDecision = runRuleBasedSafetyCheck(combined);
  // If deterministic classifier already blocked it, return immediately to minimize latency.
  if (ruleDecision.moderationStatus === 'blocked') {
    return ruleDecision;
  }

  const ai = getGeminiClient();
  if (!ai || !combined.trim()) {
    return ruleDecision;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const interaction = await Promise.race([
      ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are a strict trust-and-safety moderator for M&U (an 18+ creator social platform that prohibits explicit pornography, nudity, sexual solicitation, non-consensual leaks, and vulgar sexual harassment in English, Hindi, or Hinglish). Return ONLY JSON matching the schema.',
        input: `Classify this uploaded content metadata:\n${combined.slice(0, 1200)}`,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              status: { type: 'string', enum: ['safe', 'blurred', 'blocked'] },
              confidence: { type: 'number' },
              reason: { type: 'string' },
              categories: { type: 'array', items: { type: 'string' } },
            },
            required: ['status', 'confidence', 'reason', 'categories'],
          },
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('AI moderation timeout')), 5000)
      ),
    ]);
    clearTimeout(timer);

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
      status?: 'safe' | 'blurred' | 'blocked';
      confidence?: number;
      reason?: string;
      categories?: string[];
    };

    const aiStatus =
      parsed.status === 'blocked' || parsed.status === 'blurred' || parsed.status === 'safe'
        ? parsed.status
        : 'safe';

    // Never downgrade a rule-based blur flag to safe if AI is uncertain
    const rank = { safe: 0, blurred: 1, blocked: 2 };
    const finalStatus = rank[aiStatus] >= rank[ruleDecision.moderationStatus] ? aiStatus : ruleDecision.moderationStatus;
    const isFlagged = finalStatus !== 'safe';
    return {
      isAdultFlagged: isFlagged,
      moderationStatus: finalStatus,
      reason: isFlagged
        ? parsed.reason || ruleDecision.reason
        : 'Passed M&U AI & rule-based safety check.',
      categories: Array.from(new Set([...ruleDecision.categories, ...(parsed.categories || [])])),
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : ruleDecision.confidence,
      engine: 'gemini+rules',
    };
  } catch {
    // Gracefully keep deterministic rule-based protection active if Gemini fails/quota/key invalid
    return ruleDecision;
  }
}

export function computeFakeAccountRisk(user: UserRecord, db: MuDatabase): {
  score: number;
  level: 'low' | 'medium' | 'high';
  flags: string[];
} {
  let score = 0;
  const flags: string[] = [];

  if (!user.emailVerified && !user.mobileVerified) {
    score += 20;
    flags.push('Unverified contact');
  }
  if (!user.ageVerified18Plus) {
    score += 15;
    flags.push('18+ DOB not verified');
  }
  if (!user.avatarUrl && (!user.bio || user.bio.length < 10 || user.bio === 'Creating and exploring on M&U.')) {
    score += 15;
    flags.push('Default / empty profile');
  }
  if (/(bot|fake|spam|test|free|xxx|porn|escort|\d{5,})/i.test(user.username)) {
    score += 35;
    flags.push('Suspicious username pattern');
  }

  const ownedVideos = db.videos.filter((v) => v.authorId === user.id);
  const ownedReels = db.reels.filter((r) => r.authorId === user.id);
  const ownedPosts = db.posts.filter((p) => p.authorId === user.id);
  const flaggedCount =
    ownedVideos.filter((v) => v.isAdultFlagged).length +
    ownedReels.filter((r) => r.isAdultFlagged).length +
    ownedPosts.filter((p) => p.isAdultFlagged).length;

  if (flaggedCount > 0) {
    score += Math.min(50, flaggedCount * 35);
    flags.push(`${flaggedCount} adult-flagged upload(s)`);
  }

  const openReportsAgainst = db.reports.filter(
    (r) => r.targetType === 'user' && r.targetId === user.id && r.status === 'open'
  ).length;
  if (openReportsAgainst > 0) {
    score += Math.min(40, openReportsAgainst * 20);
    flags.push(`${openReportsAgainst} open report(s)`);
  }

  // Check duplicate spam comments
  const allComments = [
    ...db.videos.flatMap((v) => v.comments),
    ...db.reels.flatMap((r) => r.comments),
    ...db.posts.flatMap((p) => p.comments),
  ].filter((c) => c.authorId === user.id);
  const uniqueTexts = new Set(allComments.map((c) => c.text.toLowerCase().trim()));
  if (allComments.length >= 4 && uniqueTexts.size <= allComments.length / 2) {
    score += 25;
    flags.push('Repeated/spam comments');
  }

  if (user.frozen) {
    score += 20;
    flags.push('Account frozen');
  }
  if (user.suspended) {
    score = Math.max(score, 85);
    flags.push('Suspended');
  }
  if (user.idVerification?.status === 'verified') {
    score = Math.max(0, score - 25);
  }

  const capped = Math.min(100, Math.max(0, score));
  const level: 'low' | 'medium' | 'high' = capped >= 60 ? 'high' : capped >= 30 ? 'medium' : 'low';
  return { score: capped, level, flags };
}

export async function analyzeUsersWithAi(
  summaries: {
    username: string;
    riskScore: number;
    flags: string[];
    followersCount: number;
    commentsCount: number;
    flaggedUploads: number;
    idVerified: boolean;
  }[]
): Promise<{ summary: string; recommendedActions: string[] }> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('Gemini API key is not configured on the server.');
  }
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    store: false,
    system_instruction:
      'You are M&U Admin Trust & Safety AI Analyst. Review anonymized user risk metrics and give a concise summary and concrete moderation actions in clear English/Hinglish. Return JSON matching schema.',
    input: JSON.stringify(summaries.slice(0, 30)),
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          recommendedActions: { type: 'array', items: { type: 'string' } },
        },
        required: ['summary', 'recommendedActions'],
      },
    },
  });
  return JSON.parse(interaction.output_text?.trim() || '{}') as {
    summary: string;
    recommendedActions: string[];
  };
}
