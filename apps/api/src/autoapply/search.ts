/**
 * Role + location search providers. They aggregate LinkedIn, Indeed, Bayt, GulfTalent, Naukrigulf and company career
 * pages through official APIs, so nothing here crawls those sites directly (their terms forbid it):
 *   Google Jobs  via SerpApi   GET  serpapi.com/search.json?engine=google_jobs   (free plan: 250 searches / month)
 *   Jooble                     POST jooble.org/api/{key}  { keywords, location, page }
 */
import { canonicalUrl, classifyUrl, importFromUrl, locationIn, NormalizedJob, onDomain, ROLE, SourceError, withoutCompany } from './sources';
import { htmlToText } from '../applications/job-import';

export const SITES = ['linkedin', 'indeed', 'bayt', 'gulftalent', 'naukrigulf', 'company', 'other'] as const;
export type Site = (typeof SITES)[number];
export const SITE_LABEL: Record<Site, string> = { linkedin: 'LinkedIn', indeed: 'Indeed', bayt: 'Bayt', gulftalent: 'GulfTalent', naukrigulf: 'Naukrigulf', company: 'Company careers page', other: 'Other job sites' };

/** Applicant-tracking systems that host employers' own application pages. */
const ATS_HOSTS = ['greenhouse.io', 'lever.co', 'ashbyhq.com', 'smartrecruiters.com', 'workable.com', 'myworkdayjobs.com', 'myworkdaysite.com', 'bamboohr.com', 'recruitee.com',
  'teamtailor.com', 'breezy.hr', 'jobvite.com', 'icims.com', 'successfactors.com', 'successfactors.eu', 'oraclecloud.com', 'taleo.net', 'personio.de', 'personio.com', 'zohorecruit.com',
  'pinpointhq.com', 'jazzhr.com', 'applytojob.com', 'eightfold.ai', 'join.com', 'manatal.com', 'freshteam.com', 'hrmos.co'];
const CORP = /\b(l\.?l\.?c|ltd|limited|inc|corp|co|pjsc|psc|fz-?llc|fzco|fze|dmcc|group|holdings?|technolog(y|ies)|solutions|services|the|and)\b/g;

/**
 * Is this the employer's own application page? Only an ATS host or a domain carrying the company's name counts:
 * everything else (aggregators, reposting sites) is a job board, even when the listing is labelled as the company's.
 */
export function isEmployerHost(host: string, company: string): boolean {
  if (ATS_HOSTS.some((d) => onDomain(host, d))) return true;
  const slug = company.toLowerCase().replace(CORP, '').replace(/[^a-z0-9]/g, '');
  return slug.length >= 3 && host.toLowerCase().replace(/[^a-z0-9]/g, '').includes(slug);
}

/** Which site a link belongs to (for the site filter). */
export function siteOf(url: string, label = '', company = ''): Site {
  let h = '';
  try { h = new URL(url).hostname.replace(/^www\./, ''); } catch { /* label only */ }
  const by = (d: string, name: RegExp) => (h && onDomain(h, d)) || name.test(label);
  if (by('linkedin.com', /\blinkedin\b/i)) return 'linkedin';
  if (by('indeed.com', /\bindeed\b/i)) return 'indeed';
  if (by('bayt.com', /\bbayt\b/i)) return 'bayt';
  if (by('gulftalent.com', /\bgulf ?talent\b/i)) return 'gulftalent';
  if (by('naukrigulf.com', /\bnaukri ?gulf\b/i)) return 'naukrigulf';
  return h && isEmployerHost(h, company) ? 'company' : 'other';
}

/** Is this link on one of your blocked job boards? Entries are domains ("jobleads.com"); a pasted URL works too. */
export function onBlockedSite(url: string | null | undefined, blocked: readonly string[]): boolean {
  let h = '';
  try { h = new URL(url ?? '').hostname.replace(/^www\./, '').toLowerCase(); } catch { return false; }
  return blocked.some((d) => {
    const dom = d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
    return !!dom && onDomain(h, dom);
  });
}

/** Why a discovered job is not worth keeping: posted longer ago than you allow, or it can only be applied to on a blocked board. */
export function skipReason(job: { publishedAt?: Date | null; applyUrl?: string | null; canonicalUrl?: string | null }, prefs: { maxAgeDays: number; blockedDomains: readonly string[] }, now = new Date()): string | null {
  const age = job.publishedAt ? (now.getTime() - job.publishedAt.getTime()) / 864e5 : 0; // unknown date: keep
  if (age > prefs.maxAgeDays) return `Posted ${Math.round(age)} days ago (older than your ${prefs.maxAgeDays}-day limit)`;
  const url = job.applyUrl ?? job.canonicalUrl;
  if (onBlockedSite(url, prefs.blockedDomains)) return `Apply link is on a blocked job board (${new URL(url!).hostname})`;
  return null;
}

export interface ApplyOption { title: string; link: string; site: Site; atsType: string }

/** Best place to apply among the allowed sites: auto-appliable ATS form > company page > big boards > others. */
export function bestApplyOption(options: { title: string; link: string }[], allowed: readonly string[], company = '', blocked: readonly string[] = []): ApplyOption | null {
  const rank = (o: ApplyOption) => (['greenhouse', 'lever', 'ashby'].includes(o.atsType) ? 4 : o.site === 'company' ? 3 : o.site === 'other' ? 1 : 2);
  const enriched = options.filter((o) => /^https?:\/\//.test(o.link)).map((o) => ({ ...o, site: siteOf(o.link, o.title, company), atsType: classifyUrl(o.link).atsType }));
  const usable = enriched.filter((o) => allowed.includes(o.site) && !onBlockedSite(o.link, blocked));
  return usable.sort((a, b) => rank(b) - rank(a))[0] ?? null;
}

/** "3 days ago", "21 hours ago", "1 month ago", "30+ days ago" → date. */
export function parsePostedAt(s: string | undefined, now = new Date()): Date | undefined {
  const m = s?.match(/(\d+)\+?\s*(minute|hour|day|week|month|year)s?\s+ago/i);
  if (!m) return /just posted|today/i.test(s ?? '') ? now : undefined;
  const ms = { minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2592e6, year: 31536e6 }[m[2].toLowerCase() as 'day'];
  return new Date(now.getTime() - Number(m[1]) * ms);
}

/** "AED 20K–25K a month", "20,000 - 25,000 AED per month", "$150K a year" → structured salary. */
export function parseSalary(s: string | undefined): Pick<NormalizedJob, 'salaryMin' | 'salaryMax' | 'salaryCurrency' | 'salaryPeriod'> {
  if (!s) return {};
  const cur = s.match(/\b(AED|USD|EUR|GBP|SAR|QAR|KWD|BHD|OMR|INR)\b/i)?.[1]?.toUpperCase() ?? (s.includes('$') ? 'USD' : s.includes('£') ? 'GBP' : s.includes('€') ? 'EUR' : undefined);
  const nums = [...s.matchAll(/(\d[\d,.]*)\s*([kK])?/g)].map((m) => Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1)).filter((n) => n >= 100);
  const period = /\b(month|monthly|mo)\b/i.test(s) ? 'month' : /\b(year|annual|yr)\b/i.test(s) ? 'year' : /\bhour\b/i.test(s) ? 'hour' : undefined;
  if (!nums.length) return {};
  return { salaryMin: Math.min(...nums), salaryMax: Math.max(...nums), salaryCurrency: cur, salaryPeriod: period };
}

export interface SearchQuery { q: string; location: string; country: string }
export interface SearchConfig { apiKey: string; baseUrl?: string }
export interface SearchHit extends NormalizedJob { site: Site; viaLabel: string; applyOptions: { title: string; link: string }[] }

const UA = 'InterviewCommandCenter/0.1 (self-hosted job search)';
function host(cfg: SearchConfig, official: string) {
  if (!cfg.baseUrl) return official;
  if (process.env.AUTOAPPLY_ALLOW_CUSTOM_BASE_URL !== 'true') throw new SourceError('Custom API hosts are disabled', false);
  return cfg.baseUrl.replace(/\/$/, '');
}
async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { 'user-agent': UA, accept: 'application/json', ...(init.headers ?? {}) }, signal: AbortSignal.timeout(30_000) });
  } catch (e) {
    throw new SourceError(`Network error: ${(e as Error).message}`, true);
  }
  if (res.status === 401 || res.status === 403) throw new SourceError('The provider rejected the API key', false);
  if (res.status === 429) throw new SourceError('Provider rate limit or monthly quota reached', true);
  if (!res.ok) throw new SourceError(`HTTP ${res.status}`, res.status >= 500);
  try { return (await res.json()) as T; } catch { throw new SourceError('Response was not valid JSON', true); }
}

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const SEARCH = {
  async GOOGLE_JOBS(cfg: SearchConfig, query: SearchQuery, allowed: readonly string[], blocked: readonly string[] = []): Promise<SearchHit[]> {
    const p = new URLSearchParams({ engine: 'google_jobs', q: `${query.q} ${query.location}`.trim(), gl: query.country, hl: 'en', api_key: cfg.apiKey });
    const j = await call<Obj>(`${host(cfg, 'https://serpapi.com')}/search.json?${p}`);
    if (j.error && !/hasn't returned any results/i.test(j.error)) throw new SourceError(`SerpApi: ${String(j.error).slice(0, 200)}`, /limit|quota/i.test(j.error));
    const out: SearchHit[] = [];
    for (const x of (j.jobs_results ?? []) as Obj[]) {
      const options: { title: string; link: string }[] = (x.apply_options ?? []).map((o: Obj) => ({ title: String(o.title ?? ''), link: String(o.link ?? '') }));
      if (!options.length && x.share_link) options.push({ title: x.via ?? 'Google', link: x.share_link });
      const best = bestApplyOption(options, allowed, String(x.company_name ?? ''), blocked);
      if (!best) continue; // none of the places to apply are on your allowed sites
      const ext = x.detected_extensions ?? {};
      const { atsMeta } = classifyUrl(best.link);
      out.push({
        externalId: x.job_id, title: x.title, company: x.company_name, location: x.location, description: String(x.description ?? '').slice(0, 30000),
        remote: ext.work_from_home === true || /\bremote\b/i.test(x.location ?? '') || undefined, employmentType: ext.schedule_type,
        publishedAt: parsePostedAt(ext.posted_at), ...parseSalary(ext.salary), canonicalUrl: canonicalUrl(best.link), applyUrl: best.link,
        atsType: best.atsType, atsMeta, site: best.site, viaLabel: `Google Jobs · ${SITE_LABEL[best.site]}`, applyOptions: options,
      });
    }
    return out;
  },

  // ponytail: request/response shape follows Jooble's published client examples; their docs are behind the key form.
  async JOOBLE(cfg: SearchConfig, query: SearchQuery, allowed: readonly string[], blocked: readonly string[] = []): Promise<SearchHit[]> {
    const j = await call<Obj>(`${host(cfg, 'https://jooble.org')}/api/${encodeURIComponent(cfg.apiKey)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ keywords: query.q, location: query.location, page: '1' }),
    });
    const out: SearchHit[] = [];
    for (const x of (j.jobs ?? []) as Obj[]) {
      if (!x.link || !x.title) continue;
      const site = siteOf(x.source ? `https://${String(x.source).replace(/^https?:\/\//, '')}` : '', x.source ?? '', x.company ?? '');
      if (!allowed.includes(site) || onBlockedSite(x.link, blocked) || onBlockedSite(`https://${String(x.source ?? '').replace(/^https?:\/\//, '')}`, blocked)) continue;
      out.push({
        externalId: String(x.id ?? ''), title: x.title, company: x.company || 'Unknown company', location: x.location, description: htmlToText(String(x.snippet ?? '')).slice(0, 5000),
        employmentType: x.type, publishedAt: x.updated ? new Date(x.updated) : undefined, ...parseSalary(x.salary), canonicalUrl: canonicalUrl(x.link), applyUrl: x.link,
        atsType: classifyUrl(x.link).atsType, site, viaLabel: `Jooble · ${SITE_LABEL[site]}`, applyOptions: [{ title: x.source ?? 'Jooble', link: x.link }],
      });
    }
    return out;
  },
};

/** Sites that list other companies' jobs (or are not job pages at all): never a company's own posting. */
const NOT_EMPLOYER = ['linkedin.com', 'indeed.com', 'bayt.com', 'gulftalent.com', 'naukrigulf.com', 'glassdoor.com', 'jooble.org', 'jobleads.com', 'zerotaxjobs.com', 'mncjobsgulf.com',
  'whatjobs.com', 'revijobs.ae', 'qureos.com', 'expertini.com', 'trabajo.org', 'founditgulf.com', 'foundit.in', 'dubizzle.com', 'monster.com', 'simplyhired.com', 'ziprecruiter.com',
  'wellfound.com', 'efinancialcareers.com', 'efinancialcareers-gulf.com', 'builtin.com', 'adzuna.ae', 'drjobpro.com', 'jobrapido.com', 'facebook.com', 'instagram.com', 'x.com',
  'twitter.com', 'youtube.com', 'reddit.com', 'medium.com', 'wikipedia.org', 'google.com'];
// ponytail: a site whose own name says jobs/careers/talent/hiring is treated as a job board; a company really named that is missed
const BOARD_NAME = /job|career|hiring|vacanc|recruit|talent|hire|resume|employ/;
const ATS_TYPES = ['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters'];
const siteName = (h: string) => { const p = h.split('.'); return (p.length > 2 && p[p.length - 2].length <= 3 ? p[p.length - 3] : p[p.length - 2]) ?? h; };

/** Pure: web results that may be an employer's own job page (or its ATS), in result order. */
export function companySiteLinks(results: { link?: string }[], blocked: readonly string[] = []): string[] {
  const out = new Set<string>();
  for (const r of results) {
    let u: URL;
    try { u = new URL(String(r.link ?? '')); } catch { continue; }
    const h = u.hostname.replace(/^www\./, '').toLowerCase();
    if (!/^https?:$/.test(u.protocol) || onBlockedSite(u.href, blocked) || NOT_EMPLOYER.some((d) => onDomain(h, d))) continue;
    if (ATS_TYPES.includes(classifyUrl(u.href).atsType) || !BOARD_NAME.test(siteName(h))) out.add(u.href);
  }
  return [...out];
}

/**
 * Jobs posted only on company websites (no job board, no Google Jobs listing): a Google web search for the role in the
 * place, limited to pages Google saw within your age limit; each page is opened and kept only when it is the employer's
 * own (company name in the host, or its ATS) and reads as a posting for a role in one of your locations.
 */
export async function searchCompanySites(cfg: SearchConfig, query: SearchQuery, prefs: { locations: string[]; searchLocations: string[]; maxAgeDays: number; blockedDomains: string[] }): Promise<SearchHit[]> {
  const exclude = ['linkedin.com', 'indeed.com', 'bayt.com', 'gulftalent.com', 'naukrigulf.com', 'glassdoor.com', ...prefs.blockedDomains.slice(0, 6)].map((d) => `-site:${d}`).join(' ');
  const q = `"${query.q}" ${query.location} (careers OR "apply now" OR "join our team") ${exclude}`;
  const p = new URLSearchParams({ engine: 'google', q, gl: query.country, hl: 'en', num: '20', tbs: `qdr:d${prefs.maxAgeDays}`, api_key: cfg.apiKey });
  const j = await call<Obj>(`${host(cfg, 'https://serpapi.com')}/search.json?${p}`);
  if (j.error && !/hasn't returned any results/i.test(j.error)) throw new SourceError(`SerpApi: ${String(j.error).slice(0, 200)}`, /limit|quota/i.test(j.error));
  const results = (j.organic_results ?? []) as Obj[];
  const places = [...prefs.locations, ...prefs.searchLocations].map((l) => l.trim()).filter(Boolean);
  const inPlace = (t: string) => !places.length || places.some((l) => new RegExp(`\\b${l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(t));
  const out: SearchHit[] = [];
  for (const link of companySiteLinks(results, prefs.blockedDomains).slice(0, 10)) {
    try {
      const job = await importFromUrl(link);
      const title = withoutCompany(job.title, job.company);
      const location = job.location ?? locationIn(job.description);
      if (!ROLE.test(title) || !inPlace(`${location ?? ''}\n${job.description}`)) continue; // a listing / blog page, or a role elsewhere
      if (!isEmployerHost(new URL(link).hostname, job.company)) continue; // a board reposting another company's job
      const r = results.find((x) => x.link === link);
      out.push({ ...job, title, location, publishedAt: parsePostedAt(r?.date), site: 'company', viaLabel: 'Web search · Company site', applyOptions: [{ title: job.company, link }] });
    } catch { /* unreadable or blocked page: skip it */ }
  }
  return out;
}

/** Role × location queries from your preferences, capped to protect the monthly search budget. */
export function buildQueries(prefs: { titles: string[]; searchLocations: string[]; locations: string[]; searchCountry: string; maxSearchQueries: number }, targetRoles: string[]): SearchQuery[] {
  const roles = [...new Set([...prefs.titles, ...targetRoles].map((t) => t.trim()).filter(Boolean))];
  const locs = prefs.searchLocations.length ? prefs.searchLocations : prefs.locations.slice(0, 1);
  const out: SearchQuery[] = [];
  for (const q of roles) for (const location of locs.length ? locs : ['']) out.push({ q, location, country: prefs.searchCountry });
  return out.slice(0, prefs.maxSearchQueries);
}
