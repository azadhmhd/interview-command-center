/**
 * Apply-kit builder (pure). Answers come ONLY from the candidate profile, the CV text and the user's explicit standing answers.
 * Nothing is invented: unknown answers are left empty and marked for review. Consents, declarations and
 * demographic questions are answered only from an explicit standing decision. A kit is "complete" (safe to
 * auto-submit) only when every required field has a verified answer.
 */
import { z } from 'zod';
import { parseSalary } from './search';
import type { AtsQuestion } from './sources';

export const standingAnswersSchema = z.object({
  fullName: z.string().max(120).optional(),
  email: z.string().email().max(200).optional(),
  phone: z.string().max(40).optional(),
  linkedinUrl: z.string().url().max(500).optional(),
  githubUrl: z.string().url().max(500).optional(),
  websiteUrl: z.string().url().max(500).optional(),
  currentLocation: z.string().max(120).optional(),
  noticePeriod: z.string().max(80).optional(),
  salaryExpectation: z.string().max(80).optional(),
  workAuthorization: z.string().max(200).optional(),
  requiresSponsorship: z.enum(['yes', 'no']).optional(),
  willingToRelocate: z.enum(['yes', 'no']).optional(),
  /** e.g. "Bachelor's degree" (derived from the CV when empty) */
  educationLevel: z.string().max(120).optional(),
  /** spoken languages, e.g. "English, Malayalam" */
  languages: z.string().max(200).optional(),
  /** e.g. "Employed" (derived from a current role in the CV when empty) */
  employmentStatus: z.string().max(120).optional(),
  /** explicit decision for EEO / demographic questions; never inferred */
  demographics: z.enum(['decline', 'ask_me']).default('ask_me'),
  /** explicit consent to standard data-processing / privacy acknowledgements on application forms */
  consentToPrivacyNotices: z.boolean().default(false),
  /** explicit consent to "I certify the information is accurate" style declarations */
  consentToAccuracyDeclarations: z.boolean().default(false),
  /** user-defined answers: label contains `match` (case-insensitive) → `answer` */
  custom: z.array(z.object({ match: z.string().min(2).max(200), answer: z.string().max(2000) })).max(100).default([]),
});
export type StandingAnswers = z.infer<typeof standingAnswersSchema>;

export type AnswerSource = 'profile' | 'standing' | 'job' | 'ai' | 'user' | 'unknown';

export interface KitAnswer {
  key: string;
  label: string;
  required: boolean;
  type: string;
  answer: string;
  source: AnswerSource;
  needsReview: boolean;
  sensitive: boolean;
  options?: string[];
  note?: string;
}

export interface ApplyKit {
  coverNote: string;
  answers: KitAnswer[];
  missingRequired: string[];
  complete: boolean;
  /** open-ended questions an AI draft may fill (only when allowAiFreeText) */
  aiDraftKeys: string[];
  /** saved facts the runner may use for questions the form asks live (LinkedIn / Bayt Easy Apply screeners) */
  facts: Record<string, string>;
}

/** Standard fields used when the ATS doesn't publish its questions (Lever, Ashby, manual URLs …). */
export const STANDARD_QUESTIONS: AtsQuestion[] = [
  { key: 'first_name', label: 'First Name', required: true, type: 'input_text' },
  { key: 'last_name', label: 'Last Name', required: true, type: 'input_text' },
  { key: 'email', label: 'Email', required: true, type: 'input_text' },
  { key: 'phone', label: 'Phone', required: false, type: 'input_text' },
  { key: 'resume', label: 'Resume/CV', required: true, type: 'input_file' },
  { key: 'linkedin', label: 'LinkedIn Profile', required: false, type: 'input_text' },
  { key: 'website', label: 'Website / Portfolio', required: false, type: 'input_text' },
  { key: 'cover_letter_text', label: 'Cover Letter', required: false, type: 'textarea' },
];

/** Field sets of ATS forms that don't publish their questions (as rendered on their hosted application pages). */
export function standardQuestionsFor(atsType: string): AtsQuestion[] {
  if (atsType === 'lever') return [
    { key: 'resume', label: 'Resume/CV', required: true, type: 'input_file' },
    { key: 'name', label: 'Full name', required: true, type: 'input_text' },
    { key: 'email', label: 'Email', required: true, type: 'input_text' },
    { key: 'phone', label: 'Phone', required: false, type: 'input_text' },
    { key: 'urls[LinkedIn]', label: 'LinkedIn URL', required: false, type: 'input_text' },
    { key: 'comments', label: 'Additional information', required: false, type: 'textarea' },
  ];
  if (atsType === 'ashby') return [
    { key: '_systemfield_name', label: 'Name', required: true, type: 'input_text' },
    { key: '_systemfield_email', label: 'Email', required: true, type: 'input_text' },
    { key: '_systemfield_resume', label: 'Resume', required: true, type: 'input_file' },
    { key: 'phone', label: 'Phone', required: false, type: 'input_text' },
    { key: 'linkedin', label: 'LinkedIn', required: false, type: 'input_text' },
  ];
  return STANDARD_QUESTIONS;
}

const SENSITIVE = /\b(gender|sex\b|race|ethnic|veteran|disabilit|pronoun|sexual orientation|religio|marital|age\b|date of birth|nationality|hispanic|latino)\b/i;
const CONSENT = /\b(privacy|consent|gdpr|data (protection|processing)|i agree|i acknowledge|terms|policy)\b/i;
const DECLARATION = /\b(certify|declare|attest|true and (complete|accurate)|accurate to the best)\b/i;
const OPEN_ENDED = /\b(why|tell us|describe|explain|what (excites|interests|motivates)|cover letter|additional information|anything else)\b/i;

export interface KitInput {
  title: string;
  company: string;
  sourceLabel: string;
  questions?: AtsQuestion[] | null;
  account: { name: string; email: string };
  profile: { fullName?: string | null; location?: string | null; yearsExperience?: number | null; noticePeriodDays?: number | null; headline?: string | null };
  standing: StandingAnswers;
  matchedSkills: string[];
  resumeLabel?: string;
  /** text of the selected CV, for facts it states (degree, current role, past employers) */
  resumeText?: string;
  allowAiFreeText: boolean;
  /** AI-drafted answers for open-ended keys, already validated */
  aiAnswers?: Record<string, string>;
  aiCoverNote?: string;
}

const ALIAS: Record<string, string> = { uae: 'united arab emirates', ksa: 'saudi arabia', uk: 'united kingdom', usa: 'united states', us: 'united states' };

function matchOne(answer: string, options: string[]) {
  const a = ALIAS[answer.toLowerCase().trim()] ?? answer.toLowerCase().trim();
  // "Bachelor's degree" ↔ "Bachelor's or equivalent", "Employed (UAE visa)" ↔ "Employed full-time"
  const head = a.match(/^[a-z]{4,}/)?.[0];
  return options.find((o) => o.toLowerCase() === a) ?? options.find((o) => o.toLowerCase().startsWith(a) || a.startsWith(o.toLowerCase()))
    ?? options.find((o) => o.toLowerCase().includes(a)) ?? (head ? options.find((o) => o.toLowerCase().startsWith(head)) : undefined);
}

/** Map a saved answer onto a form's options. Multi-selects take every listed item that is offered. */
function pickOption(answer: string, options?: string[], multi = false) {
  if (!options?.length) return { value: answer, ok: true };
  const parts = answer.split(/\s*[,;/]\s*|\s+and\s+/).filter(Boolean);
  if (multi) {
    const hits = [...new Set(parts.map((p) => matchOne(p, options)).filter((x): x is string => !!x))];
    return hits.length ? { value: hits.join(', '), ok: true } : { value: '', ok: false };
  }
  // whole answer first, then its parts from the end ("Dubai, UAE" → "United Arab Emirates")
  const hit = matchOne(answer, options) ?? [...parts].reverse().map((p) => matchOne(p, options)).find(Boolean);
  return hit ? { value: hit, ok: true } : { value: '', ok: false };
}

/** Saved salary in the period the question asks for ("AED 20000 per month" → "AED 240000 per year"); number fields get the bare amount. */
export function salaryFor(saved: string, label: string, type: string): string {
  const s = parseSalary(saved);
  if (s.salaryMin == null || s.salaryMax == null) return saved;
  const asked = /\b(annual(ly)?|yearly|per (year|annum)|a year|p\.a\.)/i.test(label) ? 'year' : /\b(monthly|per month|a month)\b/i.test(label) ? 'month' : undefined;
  const f = asked && (s.salaryPeriod === 'month' || s.salaryPeriod === 'year') && asked !== s.salaryPeriod ? (asked === 'year' ? 12 : 1 / 12) : 1;
  const [lo, hi] = [s.salaryMin, s.salaryMax].map((x) => Math.round(x * f));
  if (type === 'number') return String(lo);
  if (f === 1) return saved;
  return `${s.salaryCurrency ? `${s.salaryCurrency} ` : ''}${lo === hi ? lo : `${lo} - ${hi}`} per ${asked}`;
}

const PLACE_ALIAS: [RegExp, string][] = [[/\bu\.?a\.?e\.?(?![a-z])/g, 'united arab emirates'], [/\bksa\b/g, 'saudi arabia'], [/\bu\.?k\.?(?![a-z])/g, 'united kingdom']];
const placeText = (s: string) => PLACE_ALIAS.reduce((t, [re, to]) => t.replace(re, to), s.toLowerCase());

/** "Are you currently based in the UAE?" → Yes when your saved location is there; anything else is left to you. */
export function basedIn(label: string, current?: string | null): string | undefined {
  const m = label.match(/\b(?:based|located|living|residing|reside|live)\s+in\s+(?:the\s+)?([a-z][a-z .,'()-]{1,40}?)\s*\??\s*$/i);
  if (!m || !current) return undefined;
  return placeText(current).includes(placeText(m[1]).replace(/[().]/g, '').trim()) ? 'Yes' : undefined;
}

export function educationFrom(cv = ''): string | undefined {
  // only the Education section ("Scrum Master" elsewhere is not a degree); abbreviations as written on degrees, so the
  // words "be" and "ms" never count
  const edu = cv.match(/\beducation\b[\s\S]{0,800}/i)?.[0];
  if (!edu) return undefined;
  if (/\b(ph\.?d|doctorate)\b/i.test(edu)) return 'Doctorate (PhD)';
  if (/\bmaster'?s?\b/i.test(edu) || /\b(?:M\.?Sc|M\.?Tech|MBA|M\.Eng|MEng|M\.S|MCA)(?![A-Za-z])/.test(edu)) return "Master's degree";
  if (/\bbachelor'?s?\b/i.test(edu) || /\b(?:B\.?Sc|B\.?Tech|B\.E|B\.Eng|BEng|B\.S|BCA|BBA)(?![A-Za-z])/.test(edu)) return "Bachelor's degree";
  if (/\bdiploma\b/i.test(edu)) return 'Diploma';
  return undefined;
}
/** A role dated "… – Present" means currently employed. */
export const employedFrom = (cv = '') => (/\b(19|20)\d{2}\s*[–—-]\s*(present|current|now)\b/i.test(cv) ? 'Employed' : undefined);

export function buildKit(input: KitInput): ApplyKit {
  const s = input.standing;
  const fullName = s.fullName ?? input.profile.fullName ?? input.account.name;
  const [first, ...rest] = fullName.trim().split(/\s+/);
  const answers: KitAnswer[] = [];
  const aiDraftKeys: string[] = [];

  for (const q of input.questions?.length ? input.questions : STANDARD_QUESTIONS) {
    const label = q.label ?? q.key;
    const L = `${label} ${q.key}`.toLowerCase();
    const sensitive = !!q.sensitive || SENSITIVE.test(label) || CONSENT.test(label) || DECLARATION.test(label);
    let answer = '';
    let source: AnswerSource = 'unknown';
    let note: string | undefined;
    const set = (v: string | undefined | null, src: AnswerSource) => { if (v) { answer = v; source = src; } };

    if (q.type === 'input_file' && /resume|cv/.test(L)) set(input.resumeLabel ? `Attach CV: ${input.resumeLabel}` : '', 'profile');
    else if (q.type === 'input_file' && /cover/.test(L)) set('', 'unknown');
    else if (/first.?name|given name/.test(L)) set(first, s.fullName ? 'standing' : 'profile');
    else if (/last.?name|surname|family name/.test(L)) set(rest.join(' '), s.fullName ? 'standing' : 'profile');
    else if ((/\b(full name|your name)\b/.test(L) || /^name$/i.test(label.trim())) && !/prefer/.test(L)) set(fullName, 'profile');
    else if (/prefer.*name/.test(L)) set(first, 'profile');
    else if (/e-?mail/.test(L)) set(s.email ?? input.account.email, s.email ? 'standing' : 'profile');
    else if (/phone|mobile/.test(L)) set(s.phone, 'standing');
    else if (/linkedin/.test(L)) set(s.linkedinUrl, 'standing');
    else if (/^headline\b/.test(L)) set(input.profile.headline, 'profile');
    else if (/github/.test(L)) set(s.githubUrl, 'standing');
    else if (/website|portfolio|personal site/.test(L)) set(s.websiteUrl ?? s.githubUrl, 'standing');
    else if (/notice period|start date|available to start|earliest start/.test(L)) set(s.noticePeriod ?? (input.profile.noticePeriodDays != null ? `${input.profile.noticePeriodDays} days` : undefined), s.noticePeriod ? 'standing' : 'profile');
    else if (/salary|compensation|pay expectation|expected (ctc|package)/.test(L)) {
      const v = s.salaryExpectation && salaryFor(s.salaryExpectation, label, q.type);
      set(v, 'standing');
      if (v && v !== s.salaryExpectation) note = `From your saved salary "${s.salaryExpectation}"`;
    }
    else if (/sponsor/.test(L)) set(s.requiresSponsorship === undefined ? undefined : s.requiresSponsorship === 'yes' ? 'Yes' : 'No', 'standing');
    else if (/authori[sz]ed|right to work|work permit|visa status|eligible to work/.test(L)) set(s.workAuthorization, 'standing');
    else if (basedIn(label, s.currentLocation ?? input.profile.location)) set('Yes', s.currentLocation ? 'standing' : 'profile');
    else if (/relocat/.test(L)) set(s.willingToRelocate === undefined ? undefined : s.willingToRelocate === 'yes' ? 'Yes' : 'No', 'standing');
    else if (/(current )?(city|location)|where are you based|where do you (currently )?(live|reside)|country of residence|place of residence|^address\b/.test(L) && !SENSITIVE.test(label)) set(s.currentLocation ?? input.profile.location, s.currentLocation ? 'standing' : 'profile');
    else if (/(employed|worked) (at|for|with)\b.*\b(before|previously)|previously (been )?(employed|worked)/.test(L)) {
      // "Have you ever been employed at Binance before?": No, unless the company appears in your CV (then you decide)
      if (input.resumeText && !new RegExp(`\\b${input.company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(input.resumeText)) { set('No', 'profile'); note = `${input.company} is not in your CV`; }
    }
    else if (/employment status|currently employed|current(ly)? (working|employ)/.test(L)) set(s.employmentStatus ?? employedFrom(input.resumeText), s.employmentStatus ? 'standing' : 'profile');
    else if (/education|degree|qualification/.test(L) && !/field of study|major|university|school|institution|gpa|grade/.test(L)) set(s.educationLevel ?? educationFrom(input.resumeText), s.educationLevel ? 'standing' : 'profile');
    else if (/language(s|\(s\))? (do |can )?you speak|spoken languages?|language proficiency|fluent in/.test(L)) set(s.languages, 'standing');
    else if (/how did you hear|where did you (find|hear)|source/.test(L)) {
      const via = /linkedin/i.test(input.sourceLabel) ? /linkedin/i : /indeed/i.test(input.sourceLabel) ? /indeed/i : /company|career|website|site/i;
      set(q.options?.length ? (q.options.find((o) => via.test(o)) ?? q.options.find((o) => /job board|online|internet|other/i.test(o))) : input.sourceLabel, 'job');
    }
    else if (/^total years|years of (professional |relevant )?experience/.test(L) && !/\bwith\b|\bin\b/.test(L)) set(input.profile.yearsExperience != null ? String(input.profile.yearsExperience) : undefined, 'profile');

    const custom = s.custom.find((c) => label.toLowerCase().includes(c.match.toLowerCase()));
    if (custom) { answer = custom.answer; source = 'standing'; }

    if (sensitive && !custom) {
      answer = ''; source = 'unknown';
      if (CONSENT.test(label) && s.consentToPrivacyNotices) { answer = 'Yes'; source = 'standing'; note = 'Your saved consent to privacy notices'; }
      else if (DECLARATION.test(label) && s.consentToAccuracyDeclarations) { answer = 'Yes'; source = 'standing'; note = 'Your saved accuracy declaration'; }
      else if ((SENSITIVE.test(label) || q.sensitive) && s.demographics === 'decline') {
        const opt = (q.options ?? []).find((o) => /decline|prefer not|do not wish|don't wish|not to (say|answer|disclose)/i.test(o));
        if (opt || !q.options?.length) { answer = opt ?? 'I prefer not to answer'; source = 'standing'; note = 'Your saved decision: decline demographic questions'; }
      }
      if (!answer) note = 'Sensitive question: answer it yourself or save a standing decision';
    }

    if (!answer && (OPEN_ENDED.test(label) || /cover_letter_text/.test(q.key)) && (q.type === 'textarea' || /cover/.test(L))) {
      const ai = input.aiAnswers?.[q.key];
      if (ai) { answer = ai; source = 'ai'; note = 'AI draft grounded in your profile; review recommended'; }
      else if (/cover/.test(L)) { answer = coverNote(input); source = 'profile'; note = 'Template cover note from your profile'; }
      else if (input.allowAiFreeText) { aiDraftKeys.push(q.key); note = 'Waiting for an AI draft'; }
    }

    let needsReview = false;
    if (answer && q.options?.length) {
      const p = pickOption(answer, q.options, /multi_select/.test(q.type));
      if (!p.ok) { needsReview = true; note = `"${answer}" is not one of the options: ${q.options.slice(0, 6).join(' / ')}`; answer = ''; source = 'unknown'; }
      else answer = p.value;
    }
    if (source === 'ai' && !input.allowAiFreeText) needsReview = true;
    answers.push({ key: q.key, label, required: q.required, type: q.type, answer, source, needsReview: needsReview || (!answer && q.required), sensitive, options: q.options, note });
  }

  const missingRequired = answers.filter((a) => a.required && (!a.answer || a.needsReview)).map((a) => a.label);
  const facts = Object.fromEntries(Object.entries({
    'Current location': s.currentLocation ?? input.profile.location, 'Total years of experience': input.profile.yearsExperience?.toString(),
    'Notice period': s.noticePeriod ?? (input.profile.noticePeriodDays != null ? `${input.profile.noticePeriodDays} days` : undefined), 'Salary expectation': s.salaryExpectation,
    'Work authorization': s.workAuthorization, 'Needs visa sponsorship': s.requiresSponsorship, 'Willing to relocate': s.willingToRelocate, Languages: s.languages,
    'Highest education': s.educationLevel ?? educationFrom(input.resumeText), 'Employment status': s.employmentStatus ?? employedFrom(input.resumeText),
  }).filter((e): e is [string, string] => !!e[1]));
  return { coverNote: input.aiCoverNote ?? coverNote(input), answers, missingRequired, complete: missingRequired.length === 0 && aiDraftKeys.every((k) => !answers.find((a) => a.key === k)?.required), aiDraftKeys, facts };
}

/** Template cover note using only profile facts (no invented claims). */
export function coverNote(i: Pick<KitInput, 'title' | 'company' | 'profile' | 'matchedSkills' | 'account' | 'standing'>): string {
  const name = i.standing.fullName ?? i.profile.fullName ?? i.account.name;
  const exp = i.profile.yearsExperience ? `${i.profile.yearsExperience}+ years of experience` : 'my experience';
  const skills = i.matchedSkills.length ? ` working with ${i.matchedSkills.slice(0, 5).join(', ')}` : '';
  return `Dear ${i.company} hiring team,\n\nI'm applying for the ${i.title} role. I bring ${exp}${skills}${i.profile.headline ? ` as a ${i.profile.headline}` : ''}, and I'd welcome the chance to discuss how I can contribute.\n\nKind regards,\n${name}`;
}
