import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mocks = vi.hoisted(() => ({ checkBotId: vi.fn() }));
vi.mock('botid/server', () => ({ checkBotId: mocks.checkBotId }));

import { LIMIT, MAX_MESSAGE, POST, allow, feedbackText, parseFeedback, sentryEnvelope } from './feedback';

const DSN = 'https://abc123@o1.ingest.de.sentry.io/42';
const human = { isHuman: true, isBot: false, isVerifiedBot: false, bypassed: false };

let address = 0;
/** A request as the page sends it, from its own address so the per-address limit never leaks between tests. */
const post = (body: unknown, headers: Record<string, string> = {}): Promise<Response> =>
  POST(new Request('https://poe2htc.com/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-real-ip': `10.0.0.${++address}`, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }));

let sentry: ReturnType<typeof vi.fn>;
beforeEach(() => {
  mocks.checkBotId.mockReset().mockResolvedValue(human);
  sentry = vi.fn(() => Promise.resolve(new Response('{}', { status: 200 })));
  vi.stubGlobal('fetch', sentry);
  vi.stubEnv('FEEDBACK_SENTRY_DSN', DSN);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('what a rating may hold', () => {
  it('keeps stars, words, or both — trimmed', () => {
    expect(parseFeedback({ rating: 4, message: '  love it  ', version: '1.0.0' })).toEqual({ rating: 4, message: 'love it', version: '1.0.0' });
    expect(parseFeedback({ rating: 2 })).toEqual({ rating: 2, message: '', version: '' });
    expect(parseFeedback({ rating: null, message: 'the true cost is slow' })).toEqual({ rating: null, message: 'the true cost is slow', version: '' });
  });

  it('refuses anything that is not a rating', () => {
    for (const raw of [null, 'x', 5, [], {}, { rating: 0 }, { rating: 6 }, { rating: 3.5 }, { rating: '4' },
      { rating: 4, message: 7 }, { message: '   ' }, { rating: null, message: '' }]) {
      expect(parseFeedback(raw)).toBeNull();
    }
  });

  // What reaches the maintainer is plain text: nothing invisible, nothing that flips its direction.
  it('drops control and direction-flipping characters, keeping line breaks', () => {
    expect(parseFeedback({ rating: 5, message: 'good\u0000 ‮evil‬\nline two' })!.message).toBe('good evil\nline two');
  });

  it('keeps at most the limit, and never cuts an emoji in half', () => {
    expect([...parseFeedback({ rating: 5, message: '😀'.repeat(MAX_MESSAGE + 50) })!.message]).toHaveLength(MAX_MESSAGE);
  });
});

describe('what a "what next" message may hold', () => {
  it('keeps the words, and says it is not a rating', () => {
    expect(parseFeedback({ topic: 'next', message: '  plan jewels  ', version: '1.0.0' }))
      .toEqual({ rating: null, message: 'plan jewels', version: '1.0.0', topic: 'next' });
  });

  it('refuses one with stars, one without words, and any other topic', () => {
    for (const raw of [{ topic: 'next', rating: 4, message: 'x' }, { topic: 'next', message: '  ' }, { topic: 'next' },
      { topic: 'bug', message: 'x' }, { topic: 7, rating: 3 }]) {
      expect(parseFeedback(raw)).toBeNull();
    }
  });

  it('reaches the inbox headed and tagged apart from ratings', () => {
    const fb = parseFeedback({ topic: 'next', message: 'plan jewels', version: '1.0.0' })!;
    expect(feedbackText(fb)).toBe('What next?\n\nplan jewels');
    const event = JSON.parse(sentryEnvelope(DSN, fb, new Date(0), 'e'.repeat(32))!.body.split('\n')[2]!) as {
      tags: Record<string, string>; contexts: { feedback: { source: string } };
    };
    expect(event.tags).toEqual({ topic: 'next', rating: 'none' });
    expect(event.contexts.feedback.source).toBe('what-next');
    const rated = JSON.parse(sentryEnvelope(DSN, parseFeedback({ rating: 5 })!, new Date(0), 'e'.repeat(32))!.body.split('\n')[2]!) as {
      tags: Record<string, string>; contexts: { feedback: { source: string } };
    };
    expect(rated.tags.topic).toBe('rating');
    expect(rated.contexts.feedback.source).toBe('rate-the-app');
  });
});

describe('what the maintainer reads', () => {
  it('leads with the stars', () => {
    expect(feedbackText({ rating: 4, message: 'nice', version: '' })).toBe('★★★★☆ 4/5\n\nnice');
    expect(feedbackText({ rating: 2, message: '', version: '' })).toBe('★★☆☆☆ 2/5');
    expect(feedbackText({ rating: null, message: 'nice', version: '' })).toBe('No stars given\n\nnice');
  });

  /** The same request Sentry's SDK sends for `captureFeedback`: one envelope, one `feedback` item. */
  it('builds the envelope Sentry expects, addressed from the DSN', () => {
    const env = sentryEnvelope(DSN, { rating: 5, message: 'great', version: '1.0.0' }, new Date('2026-09-14T10:00:00Z'), 'e'.repeat(32))!;
    expect(env.url).toBe('https://o1.ingest.de.sentry.io/api/42/envelope/?sentry_key=abc123&sentry_version=7');
    const [head, item, event, extra] = env.body.split('\n');
    expect(extra).toBeUndefined();
    expect(JSON.parse(head!)).toEqual({ event_id: 'e'.repeat(32), sent_at: '2026-09-14T10:00:00.000Z' });
    expect(JSON.parse(item!)).toEqual({ type: 'feedback' });
    const e = JSON.parse(event!);
    expect(e).toMatchObject({ type: 'feedback', level: 'info', release: 'poe2htc@1.0.0', tags: { rating: '5' } });
    expect(e.contexts.feedback).toEqual({ message: '★★★★★ 5/5\n\ngreat', source: 'rate-the-app' });
    // Nothing that identifies the player: no address, no user, no browser.
    expect(event).not.toMatch(/ip_address|"user"|user_agent|contact_email/);
  });

  it('declines a DSN that is not one', () => {
    const fb = { rating: 5, message: '', version: '' };
    for (const bad of ['', 'not a url', 'https://o1.ingest.sentry.io/42', 'https://key@o1.ingest.sentry.io/']) {
      expect(sentryEnvelope(bad, fb, new Date(), 'e')).toBeNull();
    }
  });
});

describe('a few per address', () => {
  it('lets the limit through, refuses the next, and forgets once the window passes', () => {
    const store = new Map<string, number[]>();
    for (let i = 0; i < LIMIT.count; i++) expect(allow('a', 1000 + i, store)).toBe(true);
    expect(allow('a', 2000, store)).toBe(false);
    expect(allow('b', 2000, store)).toBe(true);
    expect(allow('a', 1000 + LIMIT.windowMs + LIMIT.count, store)).toBe(true);
  });
});

describe('POST /api/feedback', () => {
  it('forwards a rating to Sentry, and nothing else', async () => {
    const res = await post({ rating: 5, message: 'great tool', version: '1.0.0', website: '' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(sentry).toHaveBeenCalledTimes(1);
    const [url, init] = sentry.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://o1.ingest.de.sentry.io/api/42/envelope/?sentry_key=abc123&sentry_version=7');
    expect(init.body as string).toContain('great tool');
  });

  // Checked FIRST: a script is refused before its body is even read.
  it('refuses a request that failed the bot check, and sends nothing on', async () => {
    mocks.checkBotId.mockResolvedValue({ ...human, isHuman: false, isBot: true });
    const res = await post({ rating: 5, message: 'buy cheap gold' });
    expect(res.status).toBe(403);
    expect(sentry).not.toHaveBeenCalled();
  });

  // What checkBotId does when the project cannot ask Vercel (the OIDC option off): the site's fault.
  it('says the check is unavailable, rather than crashing, when BotID cannot run', async () => {
    mocks.checkBotId.mockRejectedValue(new Error("The 'x-vercel-oidc-token' header is missing"));
    const res = await post({ rating: 5 });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'check-unavailable' });
    expect(sentry).not.toHaveBeenCalled();
  });

  it('says so when there is no inbox yet', async () => {
    vi.stubEnv('FEEDBACK_SENTRY_DSN', '');
    const res = await post({ rating: 5 });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'not-configured' });
    expect(sentry).not.toHaveBeenCalled();
  });

  it('tells a form-filling bot it worked, and keeps nothing', async () => {
    const res = await post({ rating: 5, message: 'hello', website: 'https://spam.example' });
    expect(res.status).toBe(200);
    expect(sentry).not.toHaveBeenCalled();
  });

  it('refuses a body that is not a rating', async () => {
    expect((await post('not json')).status).toBe(400);
    expect((await post({ rating: 9 })).status).toBe(400);
    expect((await post({})).status).toBe(400);
    expect(sentry).not.toHaveBeenCalled();
  });

  it('refuses an oversized body without reading it', async () => {
    const res = await post({ rating: 5 }, { 'content-length': '100000' });
    expect(res.status).toBe(413);
    expect(sentry).not.toHaveBeenCalled();
  });

  it('slows one address down after a few', async () => {
    const send = () => post({ rating: 3 }, { 'x-real-ip': '192.0.2.77' });
    for (let i = 0; i < LIMIT.count; i++) expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(429);
    expect(sentry).toHaveBeenCalledTimes(LIMIT.count);
  });

  it('reports a refusal from Sentry as its own failure', async () => {
    sentry.mockResolvedValue(new Response('', { status: 500 }));
    expect((await post({ rating: 5 })).status).toBe(502);
  });
});
