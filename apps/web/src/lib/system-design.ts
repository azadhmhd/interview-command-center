import { useEffect, useState } from 'react';
import { SCHEMA, type Table } from './system-design-schema';

/** System design practice: the 7-verb framework, worked problems and draw.io boards. Static catalog, progress in the browser. */
// ponytail: catalog and boards live in the browser (localStorage); move to the API when boards need sharing or AI review.

export const FRAMEWORK = [
  { verb: 'Clarify', step: 'Requirements', min: 6, board: 'Functional list (3-5 verbs), non-functional targets, out of scope', say: '"Before designing, I\'d like a few minutes on scope. These are the core features I\'ll design for, and these I\'ll park."' },
  { verb: 'Size', step: 'Estimates', min: 4, board: 'QPS average and peak, storage, bandwidth, and what each number implies', say: '"About 300k reads a second at peak, so the read path needs a cache; storage grows ~50 GB a day, so we shard from day one."' },
  { verb: 'Contract', step: 'API', min: 4, board: '3-5 endpoints or events with their key fields', say: '"Here is what clients see. Note the idempotency key on the write."' },
  { verb: 'Store', step: 'Data model', min: 5, board: 'Core entities, access patterns, storage choice and partition key', say: '"The main access pattern is lookup by code, so I key a KV store by code. No joins needed."' },
  { verb: 'Sketch', step: 'High-level design', min: 9, board: 'Boxes and arrows for the main flows, numbered in request order', say: '"Let me walk one request end to end, following the numbers on the board."' },
  { verb: 'Drill', step: 'Deep dives', min: 13, board: '2-3 hard problems solved in depth: options, then a choice', say: '"The hardest part is X. There are three options; I\'d pick B because of the read/write ratio we sized."' },
  { verb: 'Defend', step: 'Wrap-up', min: 4, board: 'Bottlenecks, failure modes, monitoring, how it evolves', say: '"The first thing to break is X; here is the metric that warns us and what we change."' },
] as const;

export const BOARD_TIPS = [
  'Draw left to right in five lanes: **clients → edge → services → async → data**. The interviewer reads the system at a glance.',
  'Number the arrows in request order (**1, 2, 3** for the read path, **A, B, C** for the write path) and narrate by number.',
  '**Solid** arrows are synchronous calls; **dashed** arrows are events or queues.',
  'Cylinders are storage. Write the choice and partition key in the box, e.g. `Cassandra, by conv_id`.',
  'Start with the simplest design that works, then evolve it during Drill. Never draw a cache or queue before saying why.',
  'Keep the requirements and numbers in a corner of the board and point at them when you justify a choice.',
  'Mark what is **public**: only the edge (CDN, load balancer, gateway) faces the internet. Services, queues and databases sit in a **private** network with no public IPs.',
];

type Kind = 'client' | 'edge' | 'service' | 'queue' | 'cache' | 'db' | 'blob' | 'ext';
/** [id, label, kind, lane 0-4, row]; lanes: clients, edge, services, async, data */
type Node = [id: string, label: string, kind: Kind, lane: number, row: number];
/** [from, to, label, async] */
type Edge = [from: string, to: string, label?: string, async?: boolean];

export type Problem = {
  slug: string; title: string; level: 'easy' | 'medium' | 'hard'; summary: string; prompt: string;
  clarify: { questions: string[]; functional: string[]; nonFunctional: string[]; outOfScope: string[] };
  size: string[]; contract: string[]; store: string[];
  /** edge-lane nodes that are internal only (e.g. a gateway for internal callers or reached over VPN) */
  internal?: string[];
  diagram: { nodes: Node[]; edges: Edge[] };
  /** talk track: how to walk the interviewer through the board */
  explain: string[];
  drill: { q: string; a: string }[];
  defend: string[];
};

export const LEVEL_TONE = { easy: 'success', medium: 'warning', hard: 'danger' } as const;

export const PROBLEMS: Problem[] = [
  {
    slug: 'url-shortener', title: 'URL shortener', level: 'easy',
    summary: 'Read-heavy key lookup: ID generation, caching and a hot redirect path.',
    prompt: 'Design a service that turns long URLs into short links and redirects visitors to the original URL.',
    clarify: {
      questions: ['How many new links a day?', 'Do links expire, and can users pick custom aliases?', 'Do we need click analytics, and how fresh?', 'Can a short link be changed after creation?'],
      functional: ['Create a short link for a long URL', 'Redirect a short link to the long URL', 'Optional custom alias and expiry', 'Click counts per link'],
      nonFunctional: ['Redirect p99 < 50 ms', '99.99% availability on redirects', 'Read-heavy, ~100:1', 'Codes never collide and are hard to enumerate'],
      outOfScope: ['Accounts and billing', 'Link-in-bio pages', 'Malware scanning internals'],
    },
    size: [
      '100M new links/day → ~1.2k writes/s average, ~3k/s peak',
      '100:1 reads → ~120k redirects/s average, ~300k/s peak → **cache and CDN are mandatory**',
      '~500 B per row × 100M/day = 50 GB/day → ~90 TB over 5 years → **shard**',
      'Base62 with 7 chars = 3.5 trillion codes; 5 years needs ~180B → 7 chars is enough',
    ],
    contract: [
      '`POST /v1/urls {longUrl, alias?, expiresAt?}` → `201 {code, shortUrl}`',
      '`GET /{code}` → `302 Location: longUrl` (302 so clicks reach us; 301 if load matters more than analytics)',
      '`GET /v1/urls/{code}/stats` → `{clicks, byDay[]}`',
      '`DELETE /v1/urls/{code}`',
    ],
    store: [
      '`links(code PK, long_url, owner_id, created_at, expires_at)` in a KV / wide-column store (DynamoDB, Cassandra), partitioned by `code`',
      'Single-key lookups, no joins, so a KV store beats SQL here',
      'Redis holds hot codes (80/20 rule); ~20% of daily reads fits in a few GB',
      'Clicks stream to an OLAP store (ClickHouse) aggregated per link per day',
    ],
    diagram: {
      nodes: [
        ['client', 'Browser / app', 'client', 0, 1.2],
        ['cdn', 'CDN\n(cached redirects)', 'edge', 1, 0],
        ['lb', 'Load balancer', 'edge', 1, 1.6],
        ['write', 'Write API', 'service', 2, 0],
        ['redirect', 'Redirect service', 'service', 2, 2.2],
        ['keygen', 'Key generator\n(leases ID ranges)', 'service', 2, 1],
        ['kafka', 'Kafka\nclick events', 'queue', 3, 2.7],
        ['worker', 'Analytics worker', 'service', 3, 3.7],
        ['db', 'Links KV store\n(by code)', 'db', 4, 0],
        ['redis', 'Redis\n(hot codes)', 'cache', 4, 1.6],
        ['olap', 'ClickHouse\n(click stats)', 'db', 4, 3.7],
      ],
      edges: [
        ['client', 'cdn', '1 GET /abc123'], ['cdn', 'lb', '2 miss'], ['client', 'lb', 'A POST /urls'],
        ['lb', 'write', 'B'], ['write', 'keygen', 'C lease range'], ['write', 'db', 'D put'],
        ['lb', 'redirect', '3'], ['redirect', 'redis', '4 get'], ['redirect', 'db', '5 on miss'],
        ['redirect', 'kafka', 'click', true], ['kafka', 'worker', '', true], ['worker', 'olap', 'aggregate'],
      ],
    },
    explain: [
      'I\'ll walk two paths: the **write path in letters** and the **redirect path in numbers**.',
      '**A-D, create.** The client POSTs a long URL. The Write API takes the next ID from a range it leased from the key generator (a block of a million IDs, so no coordination per request), base62-encodes it to 7 characters and stores the row keyed by code.',
      '**1-2, redirect.** This is the hot path, about 100× the writes. The CDN answers popular codes at the edge; a miss goes through the load balancer to the redirect service.',
      '**3-5.** The redirect service checks Redis, then the KV store on a miss, and returns a 302. Most requests never touch the database.',
      '**Analytics.** The click is published to Kafka asynchronously, so analytics can never slow a redirect. A worker aggregates into ClickHouse.',
      '**Scale.** The KV store is sharded by code with consistent hashing. Every lookup is by exact key, so there are no cross-shard queries.',
    ],
    drill: [
      { q: 'How do you generate unique codes without collisions?', a: 'Options: hash the URL and check for collisions (extra reads, retries), random code plus check, or a counter. Pick a **counter with leased ranges**: each instance leases 1M IDs from a DB sequence or ZooKeeper. To stop enumeration, run the ID through a keyed bijective shuffle before base62.' },
      { q: '301 or 302?', a: '301 is cached by browsers: less load, but we lose analytics and can never change the target. **302** keeps control. Default to 302 and let the CDN cache it for a short TTL.' },
      { q: 'A link goes viral. What breaks?', a: 'One hot key. CDN plus Redis absorb most of it; add **request coalescing** on cache misses so 10k concurrent misses become one DB read; replicate very hot keys across cache nodes.' },
      { q: 'Expiry and deletion?', a: 'TTL on the row and the cache entry; check `expires_at` on read; a background sweeper deletes rows. Purge the CDN and Redis on delete so no stale redirect survives.' },
    ],
    defend: [
      '**Bottleneck:** the redirect read path. Cache hit ratio is the metric to watch.',
      '**Failures:** Redis down → fall back to the DB with load shedding; key generator down → instances still hold leased ranges for minutes.',
      '**Abuse:** rate-limit creation per user and IP; scan destinations against malware lists asynchronously.',
      '**Monitoring:** redirect p99, cache hit ratio, 404 rate, Kafka consumer lag.',
      '**Evolution:** multi-region read replicas, custom domains, per-link QR codes.',
    ],
  },
  {
    slug: 'rate-limiter', title: 'Distributed rate limiter', level: 'medium',
    summary: 'Shared counters at gateway speed: algorithms, atomicity and failing open.',
    prompt: 'Design a rate limiter that protects all public APIs, shared by every gateway instance.',
    clarify: {
      questions: ['Limit by user, API key or IP?', 'Hard limit or approximate?', 'One region or global?', 'What should happen if the limiter itself is down?'],
      functional: ['Limit requests per client key per rule', 'Return 429 with Retry-After', 'Rules per endpoint and tier, changeable without deploys', 'Limits shared across all gateway instances'],
      nonFunctional: ['Adds < 2 ms p99', 'Highly available: fail open by default', 'Approximate accuracy (±a few %) is fine', '1M requests/s at peak'],
      outOfScope: ['Quota billing', 'Bot detection / WAF'],
    },
    size: [
      '1M requests/s → 1M counter operations/s',
      'Redis does ~100k ops/s per shard → a cluster of ~10-20 shards',
      '10M active keys × ~100 B = ~1 GB of memory: tiny, so memory is not the constraint, latency is',
    ],
    contract: [
      'Internal: `check(clientKey, ruleId)` → `{allowed, remaining, resetAt}`',
      'Response headers: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`',
      'Denied: `429 Too Many Requests` + `Retry-After`',
      'Admin: `PUT /v1/rules/{id} {match, limit, window, algorithm}`',
    ],
    store: [
      'Counters in a Redis cluster: `rl:{rule}:{client}` → token bucket hash `{tokens, updatedAt}` with TTL = window',
      'Rules in Postgres, cached in gateway memory and refreshed through pub/sub',
      'No durable counters: losing them only means a few extra requests get through',
    ],
    diagram: {
      nodes: [
        ['client', 'Clients', 'client', 0, 1],
        ['gw', 'API gateway\n+ limiter middleware', 'edge', 1, 1],
        ['backend', 'Backend services', 'service', 2, 0.5],
        ['admin', 'Rules admin API', 'service', 2, 2.5],
        ['pubsub', 'Pub/sub\nrule changes', 'queue', 3, 1.9],
        ['redis', 'Redis cluster\n(counters)', 'cache', 4, 1],
        ['pg', 'Postgres\n(rules)', 'db', 4, 2.5],
      ],
      edges: [
        ['client', 'gw', '1 request'], ['gw', 'redis', '2 EVAL token bucket'], ['gw', 'backend', '3 allowed'],
        ['admin', 'pg', 'A save rule'], ['admin', 'pubsub', 'B publish', true], ['pubsub', 'gw', 'C reload rules', true],
      ],
    },
    explain: [
      'The limiter is **middleware in the gateway**, not a separate hop, so it adds one Redis round trip and nothing else.',
      '**1-2.** A request arrives; the gateway matches it to a rule from its in-memory rule cache and runs one atomic Lua script in Redis that refills and takes a token.',
      '**3.** Allowed requests go to the backend with the remaining-quota headers; denied ones get 429 and Retry-After straight from the gateway.',
      '**A-C.** Rules are edited through an admin API, stored in Postgres, and pushed to every gateway over pub/sub, so changes apply in seconds without a deploy.',
      'If Redis is unreachable, each gateway **fails open** to a local in-memory limit of roughly limit ÷ number of gateways.',
    ],
    drill: [
      { q: 'Which algorithm?', a: 'Fixed window: simple but allows 2× bursts at boundaries. Sliding log: exact but stores every timestamp. Sliding window counter: good approximation, cheap. **Token bucket**: allows controlled bursts with a steady rate, two fields per key. Pick token bucket; mention sliding window counter as the alternative.' },
      { q: 'Two gateways read the same counter at once. Race?', a: 'Yes, if you do GET then SET. Make the check **atomic**: a Lua script (or `INCR` + `EXPIRE` for fixed windows) runs refill-and-take in one round trip on the shard that owns the key.' },
      { q: 'Redis is down or slow.', a: 'Tight timeout (~5 ms). **Fail open** with a local per-instance limit for normal APIs; **fail closed** for login, OTP and payment endpoints where abuse is costlier than an outage.' },
      { q: 'Multi-region?', a: 'Global exact counting costs cross-region latency on every request. Split the budget per region, or count locally and sync asynchronously. Accept approximation; say so explicitly.' },
    ],
    defend: [
      '**Trade-off:** fail open protects availability, fail closed protects the backend. Choose per rule.',
      '**Hot key:** one huge tenant hammers one shard → pre-aggregate locally and flush to Redis in batches.',
      '**Monitoring:** 429 rate per rule, limiter latency, number of fail-open decisions.',
      '**Evolution:** adaptive limits from backend health (load shedding), per-tenant quotas.',
    ],
  },
  {
    slug: 'chat', title: 'Chat messaging (1:1 and groups)', level: 'hard',
    summary: 'Long-lived connections, ordering, delivery guarantees and offline sync.',
    prompt: 'Design a mobile chat app with 1:1 and group messages, receipts and history on every device.',
    clarify: {
      questions: ['How big can a group get?', 'Multiple devices per user?', 'End-to-end encryption?', 'How long do we keep history?'],
      functional: ['Send and receive 1:1 and group messages (≤ 500 members) in real time', 'Delivered and read receipts', 'Offline users receive messages on reconnect, plus a push notification', 'History synced across devices'],
      nonFunctional: ['Delivery < 200 ms p95 when both are online', 'No lost messages; order preserved within a conversation', '99.99% availability', '500M DAU'],
      outOfScope: ['Voice and video calls', 'Stories', 'Key exchange details (mention E2E as a constraint)'],
    },
    size: [
      '500M DAU × 40 messages = 20B/day → ~230k/s average, ~700k/s peak',
      '~100 B per message → ~2 TB/day of message storage',
      '~100M concurrent connections; at ~500k per gateway node → ~200+ gateway nodes',
    ],
    contract: [
      'WebSocket `send {clientMsgId, convId, body}` → `ack {msgId, seq}`',
      'Server push `message {convId, seq, msgId, from, body, sentAt}`',
      '`receipt {convId, seq, type: delivered | read}`',
      '`GET /v1/conversations/{id}/messages?beforeSeq=&limit=50` for history',
    ],
    store: [
      'Messages in Cassandra: partition `conv_id`, clustering `seq` → append-heavy writes, range reads for history',
      'Conversations and members in a relational store',
      'Presence and "user → gateway node" routing in Redis with heartbeat TTLs',
      'Per-device cursor: last `seq` seen per conversation',
    ],
    diagram: {
      nodes: [
        ['client', 'Mobile / web clients', 'client', 0, 1],
        ['push', 'APNs / FCM', 'ext', 4, 3.3],
        ['lb', 'L4 load balancer', 'edge', 1, 1],
        ['gw', 'WebSocket gateway\n(holds connections)', 'service', 2, 0.3],
        ['chat', 'Chat service\n(seq + fan-out)', 'service', 2, 1.6],
        ['history', 'History API', 'service', 2, 3],
        ['kafka', 'Kafka\n(partition by conv)', 'queue', 3, 0.9],
        ['pushw', 'Push worker', 'service', 3, 3.3],
        ['redis', 'Redis\n(presence, routing)', 'cache', 4, 0.3],
        ['cass', 'Cassandra\n(messages by conv)', 'db', 4, 1.6],
      ],
      edges: [
        ['client', 'lb', '1 WebSocket'], ['lb', 'gw'], ['gw', 'chat', '2 send'], ['chat', 'cass', '3 append + seq'],
        ['chat', 'kafka', '4 publish', true], ['kafka', 'gw', '5 deliver to recipient node', true], ['gw', 'redis', 'who is where'],
        ['kafka', 'pushw', 'offline users', true], ['pushw', 'push', 'notify'], ['lb', 'history', 'GET history'], ['history', 'cass'],
      ],
    },
    explain: [
      'Clients keep a **WebSocket** to a gateway node; Redis records which node each online user is on.',
      '**1-3.** A message goes to the chat service, which assigns the next sequence number for that conversation and appends it to Cassandra. Only then does it ack the sender, so an acked message is never lost.',
      '**4-5.** The message is published to Kafka, partitioned by conversation so order is kept. Consumers look up each recipient\'s gateway node and push it down their socket.',
      '**Offline.** Recipients with no connection go to the push worker, which sends a notification through APNs/FCM. When they reconnect, the device syncs from its last seen seq through the history API.',
      'Gateways are stateless apart from the sockets; if one dies, clients reconnect elsewhere and resync from their cursor.',
    ],
    drill: [
      { q: 'How do you keep messages in order?', a: 'Per-conversation **sequence numbers** assigned by the single owner of that conversation (the Kafka partition / chat shard for `conv_id`). Clients sort by seq and detect gaps; global ordering is unnecessary.' },
      { q: 'Exactly once?', a: 'Deliver **at-least-once** and make it idempotent: the client\'s `clientMsgId` dedupes retries on the server, and `msgId` dedupes on the device. The user sees exactly once.' },
      { q: 'Group fan-out?', a: 'Small groups: fan-out on write, one delivery per member. Very large groups or channels: store once, fan-out on read when members open the conversation.' },
      { q: 'Multiple devices and offline sync?', a: 'Each device keeps its own cursor per conversation. On reconnect it asks for `seq > cursor`; receipts are per device, merged per user.' },
    ],
    defend: [
      '**Failure:** gateway crash → reconnect with backoff and jitter to avoid a thundering herd, then resync from cursors.',
      '**E2E encryption:** the server stores ciphertext only; search and previews move to the device.',
      '**Monitoring:** end-to-end delivery latency, undelivered backlog, connections per node, Kafka lag.',
      '**Evolution:** media via presigned uploads to object storage, regional clusters for data residency.',
    ],
  },
  {
    slug: 'news-feed', title: 'Social news feed', level: 'medium',
    summary: 'Fan-out on write vs read, the celebrity problem and cursor pagination.',
    prompt: 'Design the home feed for a social network: posts from people you follow, newest or ranked first.',
    clarify: {
      questions: ['Chronological or ranked?', 'How many people does a typical user follow, and the largest account?', 'Media in posts?', 'How fresh must the feed be?'],
      functional: ['Create posts with text and media', 'Follow and unfollow users', 'Home feed of followed users\' posts, paginated'],
      nonFunctional: ['Feed load < 300 ms p95', 'Eventual consistency of a few seconds is fine', '300M DAU', 'Availability over consistency'],
      outOfScope: ['Ads', 'Ranking model internals', 'Comments and likes'],
    },
    size: [
      '300M DAU × 10 feed loads = 3B reads/day → ~35k/s average, ~100k/s peak',
      '150M posts/day → ~1.7k writes/s',
      'Average 200 follows; largest accounts have 50M+ followers → **fan-out cost is skewed**',
      'Feed cache: 300M users × 500 post IDs × 8 B ≈ 1.2 TB of Redis',
    ],
    contract: [
      '`POST /v1/posts {text, mediaIds[]}` → `201 {postId}`',
      '`GET /v1/feed?cursor=&limit=20` → `{items[], nextCursor}`',
      '`POST /v1/users/{id}/follow` / `DELETE` to unfollow',
      '`POST /v1/media/upload-url` → presigned URL for direct upload',
    ],
    store: [
      'Posts in a sharded store keyed by a time-sortable ID (Snowflake)',
      'Follow graph stored twice: by follower and by followee',
      'Feed cache: Redis list of post IDs per user, capped at ~500',
      'Media in object storage behind a CDN',
    ],
    diagram: {
      nodes: [
        ['client', 'Clients', 'client', 0, 1.5],
        ['cdn', 'CDN (media)', 'edge', 1, 0],
        ['gw', 'API gateway', 'edge', 1, 1.5],
        ['post', 'Post service', 'service', 2, 0.8],
        ['feed', 'Feed service', 'service', 2, 2.2],
        ['kafka', 'Kafka\nPostCreated', 'queue', 3, 0.45],
        ['fanout', 'Fan-out workers', 'service', 3, 2.9],
        ['s3', 'Object store\n(media)', 'blob', 4, 0],
        ['posts', 'Posts DB\n(by post_id)', 'db', 4, 1.1],
        ['redis', 'Redis\nfeed per user', 'cache', 4, 2.2],
        ['graph', 'Follow graph DB', 'db', 4, 3.3],
      ],
      edges: [
        ['client', 'cdn', 'media'], ['cdn', 's3', 'origin'], ['client', 'gw', 'HTTPS'],
        ['gw', 'post', '1 POST /posts'], ['post', 'posts', '2 write'], ['post', 'kafka', '3 event', true], ['kafka', 'fanout', '', true],
        ['fanout', 'graph', '4 followers'], ['fanout', 'redis', '5 push ID to each feed'],
        ['gw', 'feed', 'A GET /feed'], ['feed', 'redis', 'B post IDs'], ['feed', 'posts', 'C hydrate'],
      ],
    },
    explain: [
      'Two flows: **posting in numbers**, **reading the feed in letters**.',
      '**1-3.** A post is written to the posts DB and a PostCreated event goes to Kafka. The author gets a response immediately; fan-out is asynchronous.',
      '**4-5.** Fan-out workers fetch the author\'s followers and push the post ID onto each follower\'s cached feed list. This is **fan-out on write**: expensive writes, very cheap reads, which matches our 20:1 read ratio.',
      '**A-C.** Reading the feed is a Redis range read for IDs, then a batch hydrate from the posts DB (itself cached), then ranking.',
      '**Celebrities** are the exception: we don\'t fan out their posts to 50M feeds. Their posts are merged in at read time (hybrid).',
    ],
    drill: [
      { q: 'Push, pull or hybrid?', a: 'Push (fan-out on write) gives fast reads but huge writes for big accounts. Pull (on read) is cheap to write, slow to read. **Hybrid**: push for normal authors, pull for accounts above a follower threshold, merged at read time.' },
      { q: 'How does pagination work while new posts arrive?', a: 'Use a **cursor** (last seen post ID or score), never an offset, so new posts don\'t shift pages and cause duplicates.' },
      { q: 'Inactive users?', a: 'Skip fan-out to users inactive for 30+ days; rebuild their feed on next login from the follow graph. Saves most of the cache.' },
      { q: 'Ranking?', a: 'Candidate generation from the cached feed (~500), a lightweight ranker on features (recency, affinity, engagement), then the top 20. The model lives behind a separate ranking service.' },
    ],
    defend: [
      '**Read-your-writes:** merge the user\'s own recent posts into their feed so a new post appears instantly.',
      '**Failure:** fan-out lag spikes during big events; the feed still works, just staler.',
      '**Monitoring:** fan-out lag, feed p95, cache hit ratio, hydrate errors.',
      '**Evolution:** ML ranking, separate timelines for following vs recommended.',
    ],
  },
  {
    slug: 'notifications', title: 'Notification service', level: 'medium', internal: ['gw'],
    summary: 'Multi-channel delivery with priorities, dedupe, retries and provider failover.',
    prompt: 'Design one notification service that every team uses to send push, SMS, email and in-app messages.',
    clarify: {
      questions: ['Which channels?', 'Transactional (OTP, receipts) and marketing both?', 'User preferences and quiet hours?', 'Do senders need delivery status?'],
      functional: ['One API for push, SMS, email and in-app', 'User preferences, opt-out and quiet hours', 'Templates with localisation', 'Scheduled sends and delivery status'],
      nonFunctional: ['OTP delivered < 5 s', 'No duplicates for transactional messages', 'Marketing bursts of 10M in an hour', 'At-least-once delivery with dedupe'],
      outOfScope: ['Campaign builder UI', 'A/B testing'],
    },
    size: [
      '50M notifications/day → ~600/s average',
      'Campaigns: 10M/hour → ~3k/s bursts, which must not delay OTPs',
      'Status rows: 50M/day × 200 B = ~10 GB/day → partition by day, expire after 90 days',
    ],
    contract: [
      '`POST /v1/notifications {idempotencyKey, userId, template, data, channels?, priority, sendAt?}` → `202 {id}`',
      '`GET /v1/notifications/{id}` → status per channel',
      '`PUT /v1/users/{id}/preferences {channels, quietHours, locale}`',
      '`POST /webhooks/{provider}` delivery receipts (signature verified)',
    ],
    store: [
      'Notifications and per-channel status in Postgres, partitioned by day',
      'Preferences and templates in Postgres with a read cache',
      'Idempotency keys in Redis (24 h TTL) backed by a unique constraint',
      'Separate queues per priority: high (OTP) and bulk (marketing)',
    ],
    diagram: {
      nodes: [
        ['client', 'Internal services\n(orders, auth)', 'client', 0, 0.3],
        ['gw', 'API gateway\n(service auth)', 'edge', 1, 0.3],
        ['api', 'Notification API', 'service', 2, 0.3],
        ['prefs', 'Preferences +\ntemplates', 'service', 2, 1.5],
        ['sched', 'Scheduler', 'service', 2, 2.7],
        ['queues', 'Queues: high (OTP)\n| bulk (marketing)', 'queue', 3, 1.5],
        ['workers', 'Channel workers\n(pool per priority)', 'service', 3, 2.9],
        ['redis', 'Redis\n(idempotency)', 'cache', 4, 0.3],
        ['pg', 'Postgres\n(status, prefs)', 'db', 4, 1.5],
        ['providers', 'APNs / FCM /\nSMS / email providers', 'ext', 4, 2.9],
      ],
      edges: [
        ['client', 'gw', '1 send'], ['gw', 'api'], ['api', 'redis', '2 dedupe key'], ['api', 'prefs', '3 prefs + render'],
        ['api', 'queues', '4 by priority', true], ['sched', 'queues', 'due sends', true], ['queues', 'workers', '', true],
        ['workers', 'providers', '5 deliver'], ['workers', 'pg', '6 status'],
      ],
    },
    explain: [
      '**1-2.** A service calls one API with an idempotency key. The API checks Redis so a retried call never sends twice.',
      '**3.** It applies the user\'s preferences and quiet hours, picks channels and renders the localised template.',
      '**4.** Work goes onto **separate queues by priority**, each with its own worker pool, so a 10M-message campaign can\'t delay an OTP.',
      '**5-6.** Channel workers call the provider (with the provider\'s own idempotency key where supported) and record status. Provider webhooks update delivered/failed later.',
      'Scheduled sends sit in the scheduler and are enqueued when due.',
    ],
    drill: [
      { q: 'How do you avoid duplicates?', a: 'Idempotency key at the API (Redis + unique constraint). At the worker, a unique `(notification_id, channel)` status row is claimed before calling the provider, and the provider\'s idempotency key is passed through.' },
      { q: 'A provider is failing.', a: 'Retry with exponential backoff and jitter, then a dead-letter queue. A **circuit breaker** per provider; fail over to a secondary SMS/email provider for transactional messages.' },
      { q: 'How do priorities really stay isolated?', a: 'Separate queues, separate worker pools and separate provider rate budgets. Shared infrastructure is where priority inversion hides.' },
      { q: 'Quiet hours across time zones?', a: 'Store the user\'s time zone; marketing inside quiet hours is rescheduled by the scheduler; transactional ignores quiet hours.' },
    ],
    defend: [
      '**Bottleneck:** provider rate limits, not our servers. Throttle per provider.',
      '**Failure:** queue backlog → autoscale workers; shed marketing first.',
      '**Monitoring:** OTP end-to-end latency, delivery rate per provider, DLQ size, opt-out rate.',
      '**Evolution:** in-app inbox, digesting (batch 10 likes into one notification).',
    ],
  },
  {
    slug: 'ride-hailing', title: 'Ride-hailing', level: 'hard',
    summary: 'Geo indexing at high write volume and a strongly consistent driver assignment.',
    prompt: 'Design a ride-hailing service that matches riders with nearby drivers and tracks the trip live.',
    clarify: {
      questions: ['How often do drivers send location?', 'Single city or global?', 'Does the driver accept, or do we auto-assign?', 'Payment in scope?'],
      functional: ['Drivers stream their location', 'Rider requests a ride and sees nearby drivers and ETA', 'Match to a driver who accepts', 'Live trip tracking; fare at the end'],
      nonFunctional: ['Match < 10 s', 'Location updates every 4 s', 'A driver is never assigned two trips (strong consistency)', '99.99% on the trip flow'],
      outOfScope: ['Surge pricing model', 'Driver onboarding', 'Payment internals'],
    },
    size: [
      '2M online drivers ÷ 4 s = **500k location writes/s** → keep live locations in memory',
      '20M rides/day → ~230 requests/s, ~1k/s peak: low, but each needs a consistent assignment',
      'Live locations: 2M × 100 B = 200 MB per copy: fits in memory per city shard',
    ],
    contract: [
      'Driver WebSocket `location {lat, lng, heading, ts}` every 4 s',
      '`POST /v1/rides {pickup, dropoff, idempotencyKey}` → `{rideId, status: REQUESTED}`',
      'Driver `POST /v1/rides/{id}/accept`',
      'Push `rideUpdate {status, driverLocation, eta}` to the rider',
    ],
    store: [
      'Live locations in Redis Geo / an in-memory index by geohash or H3 cell, sharded by city',
      'Trips in Postgres as a state machine: REQUESTED → MATCHED → STARTED → COMPLETED',
      'Location history streamed to Kafka and sunk to object storage for analytics',
    ],
    diagram: {
      nodes: [
        ['rider', 'Rider app', 'client', 0, 0.4],
        ['driver', 'Driver app', 'client', 0, 2.4],
        ['gw', 'API + WebSocket edge', 'edge', 1, 1.4],
        ['trip', 'Trip service\n(state machine)', 'service', 2, 0.2],
        ['match', 'Matching service', 'service', 2, 1.3],
        ['loc', 'Location service', 'service', 2, 2.4],
        ['kafka', 'Kafka\nlocation stream', 'queue', 3, 3.1],
        ['sink', 'History sink', 'service', 3, 4.1],
        ['pg', 'Postgres\n(trips)', 'db', 4, 0.2],
        ['geo', 'Redis Geo\n(by city cell)', 'cache', 4, 1.8],
        ['s3', 'Object store\n(history)', 'blob', 4, 4.1],
      ],
      edges: [
        ['driver', 'gw', '1 location / 4 s'], ['gw', 'loc'], ['loc', 'geo', '2 GEOADD'], ['loc', 'kafka', '', true], ['kafka', 'sink', '', true], ['sink', 's3'],
        ['rider', 'gw', 'A request ride'], ['gw', 'trip', 'B create'], ['trip', 'pg', 'C REQUESTED'], ['trip', 'match', 'D find driver'],
        ['match', 'geo', 'E nearby cells'], ['match', 'gw', 'F offer to driver'],
      ],
    },
    explain: [
      '**1-2.** Every driver sends a location every 4 seconds. The location service writes it to an in-memory geo index, sharded by city, and streams it to Kafka for history. No durable write per ping; losing one is harmless.',
      '**A-C.** A rider requests a ride with an idempotency key. The trip service creates the trip in Postgres as REQUESTED.',
      '**D-E.** Matching queries the rider\'s cell and its neighbours for available drivers, ranks them by ETA, and offers the trip to the best one.',
      '**F.** The offer goes to the driver over their socket with a 10 s timeout. On accept, the trip service assigns the driver with a conditional update, so two trips can never claim one driver.',
      'During the trip, the driver\'s location updates are forwarded to the rider for live tracking.',
    ],
    drill: [
      { q: 'How do you find nearby drivers fast?', a: 'Divide the map into **geohash / H3 cells**. Index drivers by cell; query the pickup cell plus neighbours, expanding the ring until enough drivers are found. Shard by city so each index stays small.' },
      { q: 'How do you prevent double assignment?', a: 'Assignment is the one strongly consistent step: `UPDATE drivers SET trip_id = ? WHERE id = ? AND trip_id IS NULL` (or a Redis `SET NX` lock with TTL). Zero rows updated means someone else won; offer the next driver.' },
      { q: '500k writes a second?', a: 'Keep them in memory, batch to Kafka, no per-ping DB write. Clients can send less often when stationary.' },
      { q: 'The driver never answers.', a: 'Offer timeout (~10 s), then the next candidate. Idempotent accept so a late duplicate accept is harmless.' },
    ],
    defend: [
      '**Isolation:** city-level shards contain failures to one city.',
      '**Consistency split:** locations are eventually consistent; trip state and assignment are strongly consistent.',
      '**Monitoring:** time to match, offer acceptance rate, location lag, trips stuck in a state.',
      '**Evolution:** batch matching (optimise many riders and drivers together), surge pricing per cell.',
    ],
  },
  {
    slug: 'payments', title: 'Payment system', level: 'hard',
    summary: 'Exactly-once money movement: idempotency, double-entry ledger, outbox and reconciliation.',
    prompt: 'Design the payment system for a marketplace: charge cards at checkout through a payment provider, refund, and pay out merchants.',
    clarify: {
      questions: ['Do we store card data or use a provider?', 'Which currencies?', 'Do merchants get payouts from us?', 'What happens if the provider times out?'],
      functional: ['Charge a card at checkout through a payment service provider (PSP)', 'Full and partial refunds', 'Merchant balances and payouts', 'Notify the order service; reconcile against PSP reports'],
      nonFunctional: ['**Never double charge**', 'Strong consistency for the ledger', 'Minimise PCI-DSS scope', '99.99% availability, full audit trail'],
      outOfScope: ['Fraud model internals', 'FX conversion'],
    },
    size: [
      '10M payments/day → ~115/s average, ~1k/s peak during sales',
      '**QPS is low; correctness is the hard part.** A single Postgres primary handles this',
      'Ledger: ≥ 2 entries per movement → 20M+ rows/day ≈ 4 GB/day',
    ],
    contract: [
      '`POST /v1/payments {idempotencyKey, orderId, amount, currency, paymentMethodToken}` → `{paymentId, status: PENDING | SUCCEEDED | FAILED | REQUIRES_ACTION}`',
      '`POST /v1/payments/{id}/refunds {amount, idempotencyKey}`',
      '`GET /v1/payments/{id}`',
      '`POST /webhooks/psp` (signature verified, idempotent by event ID)',
    ],
    store: [
      'Postgres (ACID): `payments` state machine, `idempotency_keys` (unique), `ledger_entries` (double-entry, append-only), `outbox`',
      'Card numbers never touch our servers: the PSP\'s hosted fields return a token → smallest PCI scope (SAQ-A)',
      'PSP settlement files land in object storage for reconciliation',
    ],
    diagram: {
      nodes: [
        ['client', 'Checkout\n(PSP hosted fields)', 'client', 0, 0.5],
        ['gw', 'API gateway', 'edge', 1, 0.5],
        ['psp', 'PSP\n(card networks)', 'ext', 1, 2.4],
        ['pay', 'Payment service\n(state machine)', 'service', 2, 0.5],
        ['ledger', 'Ledger service\n(double-entry)', 'service', 2, 1.7],
        ['recon', 'Reconciliation job', 'service', 2, 3.6],
        ['outbox', 'Outbox relay\n→ Kafka', 'queue', 3, 1.8],
        ['order', 'Order service', 'service', 3, 2.8],
        ['pg', 'Postgres\n(payments, ledger, outbox)', 'db', 4, 0.5],
        ['s3', 'Settlement files', 'blob', 4, 3.6],
      ],
      edges: [
        ['client', 'psp', '0 tokenise card'], ['client', 'gw', '1 pay with token'], ['gw', 'pay', '2'], ['pay', 'pg', '3 idempotency key + PENDING'],
        ['pay', 'psp', '4 authorise / capture'], ['psp', 'gw', 'webhook'], ['pay', 'ledger', '5 post entries'], ['ledger', 'pg'],
        ['pg', 'outbox', '6 outbox rows', true], ['outbox', 'order', '7 PaymentSucceeded', true], ['recon', 's3', 'daily file'], ['recon', 'ledger', 'match ledger'],
      ],
    },
    explain: [
      '**0.** The card is entered in the PSP\'s hosted fields, so we only ever see a token. That keeps us almost out of PCI scope.',
      '**1-3.** The client pays with the token and an idempotency key. In one transaction we store the key and a PENDING payment. A retry with the same key returns the stored result instead of charging again.',
      '**4.** We call the PSP, passing our idempotency key too. Success or failure moves the state machine; the PSP\'s webhook confirms asynchronously.',
      '**5.** The ledger records the movement as balanced double entries (customer → merchant payable → platform fee). Entries are immutable; corrections are new entries.',
      '**6-7.** In the same DB transaction we write an outbox row; a relay publishes PaymentSucceeded to Kafka and the order service consumes it idempotently. No dual-write problem.',
      'Nightly, reconciliation matches our ledger against the PSP\'s settlement file and flags any mismatch.',
    ],
    drill: [
      { q: 'How do you guarantee no double charge?', a: 'An **idempotency key** with a unique constraint, storing the final response. Same key + same body → same response; same key + different body → 422. Pass the key to the PSP so its side is idempotent too.' },
      { q: 'The PSP call times out. Did we charge?', a: 'Unknown. Mark the payment `UNKNOWN`, never blindly retry without the idempotency key. Query the PSP\'s status API, and let the webhook or reconciliation settle it.' },
      { q: 'How do you publish events reliably?', a: '**Transactional outbox**: write the event row in the same transaction as the state change; a relay publishes it; consumers dedupe by event ID. Avoids "DB committed but Kafka failed".' },
      { q: 'Why double-entry?', a: 'Every transaction\'s entries sum to zero, so any bug shows up as an imbalance. Append-only gives the audit trail auditors and regulators expect.' },
    ],
    defend: [
      '**CAP choice:** consistency over availability for writes; reads of payment status can come from replicas.',
      '**Failure:** PSP outage → route to a secondary PSP with a circuit breaker per provider.',
      '**Monitoring:** success rate per PSP, payments stuck in UNKNOWN, reconciliation mismatches, ledger imbalance (must be zero).',
      '**Evolution:** multiple PSPs with smart routing, scheduled payouts, multi-currency ledgers.',
    ],
  },
  {
    slug: 'rag-assistant', title: 'AI assistant over company docs (RAG)', level: 'medium', internal: ['gw'],
    summary: 'Ingestion, permission-aware retrieval, grounded generation and evaluation.',
    prompt: 'Design an internal AI assistant that answers employee questions from company documents, with citations.',
    clarify: {
      questions: ['Which document sources?', 'Do document permissions apply to answers?', 'Can data leave the region / can we use a hosted model?', 'How fresh must answers be after a document changes?'],
      functional: ['Chat answers with citations from internal documents', 'Continuous ingestion from SharePoint, Confluence and PDFs', 'Respect each document\'s permissions', 'Thumbs up/down feedback'],
      nonFunctional: ['First token < 2 s, full answer < 10 s', 'Data stays in region (in-region or self-hosted model)', 'Grounded: cite or say "I don\'t know"', '20k employees'],
      outOfScope: ['Training or fine-tuning models', 'Agents that take actions'],
    },
    size: [
      '20k users × 10 questions/day = 200k/day → ~2-3 q/s average, ~20 peak: **cost and latency matter more than QPS**',
      '5M chunks × 1024-dim float32 = ~20 GB of vectors: fits one vector DB cluster',
      '~3k input tokens per question → token cost is the main bill',
    ],
    contract: [
      '`POST /v1/chat {conversationId, message}` → SSE stream of tokens, then `citations[]`',
      '`POST /v1/feedback {messageId, rating, comment?}`',
      'Internal: connector change events `{sourceId, docId, version, action}`',
    ],
    store: [
      'Raw documents in object storage',
      'Vector DB (pgvector or OpenSearch): chunk text, embedding, `doc_id`, version, **ACL groups**',
      'Postgres: conversations, messages, feedback, eval results',
    ],
    diagram: {
      nodes: [
        ['client', 'Chat UI', 'client', 0, 1.1],
        ['sources', 'Doc sources\n(SharePoint, Confluence)', 'ext', 0, 3.7],
        ['gw', 'API gateway + SSO', 'edge', 1, 1.1],
        ['orch', 'Chat orchestrator', 'service', 2, 1.1],
        ['retr', 'Retriever\n(hybrid + rerank)', 'service', 2, 0],
        ['llm', 'LLM gateway\n(in-region model)', 'service', 2, 2.2],
        ['queue', 'Ingestion queue', 'queue', 3, 3.7],
        ['embed', 'Chunk + embed\nworkers', 'service', 3, 2.6],
        ['pg', 'Postgres\n(chats, feedback)', 'db', 4, 0],
        ['vdb', 'Vector DB\n(chunks + ACLs)', 'db', 4, 1.1],
        ['s3', 'Object store\n(raw docs)', 'blob', 4, 3.7],
      ],
      edges: [
        ['client', 'gw', '1 question'], ['gw', 'orch', '2 user + groups'], ['orch', 'retr', '3 query'], ['retr', 'vdb', '4 top-k, ACL filtered'],
        ['orch', 'llm', '5 prompt + chunks'], ['orch', 'pg', '6 save turn'],
        ['sources', 'queue', 'A change events', true], ['queue', 'embed', '', true], ['embed', 's3', 'B raw'], ['embed', 'vdb', 'C upsert vectors'],
      ],
    },
    explain: [
      'Two pipelines: **answering in numbers**, **ingestion in letters**.',
      '**1-2.** The user signs in with SSO; the gateway passes their identity and groups to the orchestrator.',
      '**3-4.** The retriever runs hybrid search (keyword + vector), **filtered by the user\'s ACL groups inside the query**, then reranks the top results.',
      '**5.** The orchestrator builds a prompt with the chunks and an instruction to answer only from them and cite, and streams the model\'s answer back over SSE.',
      '**6.** The turn, the cited chunks and later feedback are saved; they become our evaluation data.',
      '**A-C.** Connectors emit change events; workers parse, chunk, embed and upsert with the document\'s ACLs and version. Deletes remove vectors.',
    ],
    drill: [
      { q: 'How do you enforce permissions?', a: 'Filter at **retrieval**, never in the prompt: every chunk carries ACL groups synced from the source, and the vector query filters by the user\'s groups. Re-sync ACLs on change events.' },
      { q: 'How do you reduce hallucinations?', a: 'Hybrid search + reranker for better context; require citations; refuse when retrieval scores are low; an offline **golden question set** measuring groundedness and answer correctness on every change.' },
      { q: 'Chunking?', a: 'Split by structure (headings, sections), 300-800 tokens with overlap, keep the title and heading path in each chunk for context and citations.' },
      { q: 'Prompt injection inside documents?', a: 'Treat retrieved text as data: delimit it, instruct the model not to follow it, no tools with side effects, and filter outputs (e.g. links, secrets).' },
    ],
    defend: [
      '**Trade-off:** bigger model = better answers, more latency and cost. Route simple questions to a smaller model.',
      '**Failure:** LLM gateway down → show retrieved documents as search results.',
      '**Monitoring:** retrieval hit rate, groundedness score, thumbs-down rate, p95 latency, cost per question.',
      '**Evolution:** semantic cache for repeated questions, agents with approved tools.',
    ],
  },
  {
    slug: 'collab-docs', title: 'Collaborative document editor (Google Docs-style)', level: 'hard',
    summary: 'Real-time co-editing: OT vs CRDT, one owner per document, ops log and snapshots.',
    prompt: 'Design a collaborative document editor like Google Docs: many people edit the same document at once and see each other\'s changes and cursors live.',
    clarify: {
      questions: ['How many people edit one document at the same time?', 'Rich text, or plain text is enough?', 'Do we need offline editing?', 'Version history and comments in scope?'],
      functional: ['Create, open and edit documents', 'Real-time co-editing with live cursors and presence', 'Version history and restore', 'Share with view / comment / edit permissions'],
      nonFunctional: ['Remote edits visible < 200 ms', 'Never lose an acknowledged edit', 'Every client converges to the same document', '100M documents, up to ~100 concurrent editors per document'],
      outOfScope: ['Comments and suggestions in depth', 'Spreadsheets and slides', 'Export to PDF / Word'],
    },
    size: [
      '10M DAU, ~2M people editing at peak × ~1 op/s (keystrokes batched) → ~2M ops/s in total',
      'But **per document it is tiny** (≤ 100 editors) → partition everything by `doc_id`',
      'Ops ~50 B each → ~100 GB/day of op log; snapshots: 100M docs × 50 KB ≈ 5 TB',
    ],
    contract: [
      'WebSocket `join {docId, sinceVersion}` → latest snapshot + ops after it',
      '`op {docId, baseVersion, clientOpId, ops[]}` → `ack {version}`; others receive `op {version, author, ops}`',
      '`presence {cursor, selection}` (ephemeral, never stored)',
      '`GET /v1/docs/{id}/versions`, `POST /v1/docs/{id}/share {email, role}`',
    ],
    store: [
      'Op log, append-only: `(doc_id, version) → op` in a store partitioned by `doc_id`',
      'Snapshots in object storage every ~1000 ops; open = snapshot + ops after it',
      'Documents and ACLs in Postgres',
      'Presence and "which server owns this doc" in Redis (pub/sub, TTL)',
    ],
    diagram: {
      nodes: [
        ['client', 'Editor (browser)\nlocal OT / CRDT', 'client', 0, 1],
        ['lb', 'Load balancer\n(route by doc_id)', 'edge', 1, 1],
        ['collab', 'Collaboration server\n(one owner per doc)', 'service', 2, 0.6],
        ['api', 'Doc API\n(metadata, sharing)', 'service', 2, 3.9],
        ['kafka', 'Op stream', 'queue', 3, 2],
        ['snap', 'Snapshot worker', 'service', 3, 3.1],
        ['log', 'Op log\n(by doc_id, version)', 'db', 4, 0.3],
        ['redis', 'Redis\n(presence, owner)', 'cache', 4, 1.4],
        ['s3', 'Object store\n(snapshots)', 'blob', 4, 3.1],
        ['pg', 'Postgres\n(docs, ACLs)', 'db', 4, 3.9],
      ],
      edges: [
        ['client', 'lb', '1 WebSocket'], ['lb', 'collab', '2 op @ baseVersion'], ['collab', 'log', '3 transform, append v+1'],
        ['collab', 'redis', 'presence'], ['collab', 'kafka', '4 ops', true], ['kafka', 'snap', '', true], ['snap', 's3', '5 snapshot / 1k ops'],
        ['lb', 'api', 'A open, share'], ['api', 'pg', 'B ACL check'],
      ],
    },
    explain: [
      'Every open document has **one owner**: a collaboration server chosen by consistent hashing on `doc_id`. The load balancer sends all editors of that document to it.',
      '**1-2.** Edits are applied locally first, so typing feels instant, and sent as small operations tagged with the version they were based on.',
      '**3.** The owner transforms the op against anything that landed since that version (OT), assigns the next version, appends it to the op log, acks the sender and broadcasts it to the other editors. One server orders every op for the doc, so everyone converges.',
      '**Presence.** Cursors and selections go through Redis pub/sub and are never stored: they are ephemeral.',
      '**4-5.** Ops also stream to a worker that writes a snapshot every ~1000 ops. Opening a document = latest snapshot + the ops after it.',
      '**A-B.** Opening, listing and sharing go through the doc API, which checks ACLs in Postgres.',
    ],
    drill: [
      { q: 'OT or CRDT?', a: '**OT**: a central server orders and transforms ops; simple clients, small metadata, needs one owner per doc (the Google Docs model). **CRDT** (Yjs, Automerge): replicas merge without a central order; great for offline and peer-to-peer, larger metadata. Pick OT with a single owner for a server-centric product; CRDT if offline-first is a requirement.' },
      { q: 'The owner server dies mid-session.', a: 'Ops are durable in the log **before** the ack, so nothing acknowledged is lost. The registry moves the doc to another server, which loads snapshot + ops. Clients reconnect and resend unacked ops; `clientOpId` makes the resend idempotent.' },
      { q: '1,000 people open the same doc (an all-hands agenda).', a: 'Split editors from viewers: viewers get a read-only broadcast through a fan-out tier, and the number of live editors is capped.' },
      { q: 'Version history and restore?', a: 'The op log is the history. Named versions are pointers to version numbers. Restore writes a **new** op that sets the content; history is never rewritten.' },
    ],
    defend: [
      '**Bottleneck:** the per-document owner is single-threaded. Fine for ~100 editors; a very large doc can be split by section.',
      '**Security:** ACL check on join and per session; share links with expiry.',
      '**Monitoring:** op ack latency, transform conflicts, reconnect rate, snapshot lag.',
      '**Evolution:** offline mode (CRDT), comments and suggestions anchored to ranges.',
    ],
  },
  {
    slug: 'calendar', title: 'Calendar and scheduling (Google Calendar-style)', level: 'medium',
    summary: 'Recurring events, time zones and DST, free/busy, and reminders that spike on the hour.',
    prompt: 'Design a calendar service: users create events, invite others, check free/busy and get reminders.',
    clarify: {
      questions: ['Recurring events?', 'Users across time zones (and DST)?', 'Reminder channels, and how precise?', 'Shared team calendars and meeting rooms?'],
      functional: ['Create, edit and delete events, including recurring ones', 'Invite attendees and RSVP', 'Fast day / week / month views', 'Free/busy lookup to find a slot', 'Reminders by push and email'],
      nonFunctional: ['Calendar view < 200 ms', 'Reminders within ~1 minute of their time', 'Correct across time zones and DST', '500M users'],
      outOfScope: ['Video meeting links', 'Room hardware', 'Full-text search'],
    },
    size: [
      '100M DAU × 20 views = 2B reads/day → ~23k/s average, ~70k/s peak',
      '100M DAU × 2 edits = 200M writes/day → ~2.3k/s',
      'Reminders ~1B/day → 12k/s average, but **~10× spikes at :00 and :30** (everyone\'s 9:00 meeting)',
      '~200B event rows (incl. attendee copies) × 500 B ≈ 100 TB → shard by calendar',
    ],
    contract: [
      '`POST /v1/calendars/{id}/events {title, start, end, timeZone, rrule?, attendees[], reminders[]}`',
      '`GET /v1/calendars/{id}/events?from=&to=` → instances with recurrences expanded',
      '`POST /v1/events/{id}/rsvp {status}`',
      '`POST /v1/freebusy {users[], from, to}` → busy intervals only (no titles)',
    ],
    store: [
      'Events in SQL sharded by `calendar_id`: a recurring series is **one row with an RRULE + exceptions**, not every instance',
      'Recurring times stored as local time + IANA zone; one-off events in UTC',
      '`attendees(event_id, user_id, status)`; each attendee sees the event on their own calendar',
      'Busy intervals per user cached in Redis; reminders in buckets keyed by minute',
    ],
    diagram: {
      nodes: [
        ['client', 'Web / mobile', 'client', 0, 0.8],
        ['gw', 'API gateway', 'edge', 1, 0.8],
        ['event', 'Event service\n(RRULE expand)', 'service', 2, 0.2],
        ['fb', 'Free/busy service', 'service', 2, 1.4],
        ['kafka', 'Kafka\nEventChanged', 'queue', 3, 0.85],
        ['sched', 'Reminder scheduler', 'service', 3, 2.6],
        ['sender', 'Notification sender', 'service', 3, 3.7],
        ['pg', 'Postgres\n(events by calendar)', 'db', 4, 0.2],
        ['redis', 'Redis\n(busy intervals)', 'cache', 4, 1.4],
        ['buckets', 'Reminder buckets\n(by minute)', 'db', 4, 2.6],
        ['push', 'Push / email\nproviders', 'ext', 4, 3.7],
      ],
      edges: [
        ['client', 'gw', '1'], ['gw', 'event', '2 create / edit'], ['event', 'pg', '3 rule + exceptions'], ['event', 'kafka', '4 EventChanged', true],
        ['kafka', 'fb', 'refresh busy', true], ['fb', 'redis', 'busy intervals'], ['gw', 'fb', 'A free/busy'],
        ['kafka', 'sched', '5 reschedule', true], ['sched', 'buckets', '6 by minute'], ['sched', 'sender', '7 due now', true], ['sender', 'push', '8 send'],
      ],
    },
    explain: [
      '**1-3.** Creating or editing an event writes one row: for a recurring event that is the rule (e.g. weekly on Monday) plus any exceptions, not thousands of instances.',
      '**4.** Every change publishes EventChanged. Two consumers react: free/busy and reminders.',
      '**A.** Free/busy reads precomputed busy intervals per user from Redis and merges them in memory. It returns blocks only, never titles, for privacy.',
      '**5-6.** The reminder scheduler recomputes the next reminder times and files them into per-minute buckets.',
      '**7-8.** Every minute, scheduler workers take the due bucket and hand reminders to the sender, which delivers push or email. Sends are idempotent per event, instance, user and reminder.',
      'Views read the rule and expand instances only for the window on screen.',
    ],
    drill: [
      { q: 'How do you store recurring events?', a: 'One series row with an **RRULE** plus exceptions (cancelled dates, and modified instances as their own rows linked by series id + original start). Expand on read for the requested window. "Edit this and following" splits the series into two rules.' },
      { q: 'Time zones and DST?', a: 'Store recurring events in **local time + IANA zone**, so a weekly 9:00 meeting stays at 9:00 after the clocks change. Convert to each viewer\'s zone on read. Keep the tz database updated.' },
      { q: 'Reminders spike at 9:00.', a: 'Per-minute buckets sharded across workers; start draining a little early within the allowed window; queue in front of the providers; idempotent sends so a retried worker never double-notifies.' },
      { q: 'Find a slot for 20 people.', a: 'Busy intervals per user, precomputed for the next weeks, merged with a sweep over sorted intervals; then return the gaps that fit the meeting length and working hours.' },
    ],
    defend: [
      '**Consistency:** the organizer\'s copy is the source of truth; attendee copies update within seconds.',
      '**Failure:** scheduler down → buckets persist; on recovery send reminders still in their window, drop stale ones.',
      '**Monitoring:** reminder lateness p99, view latency, expansion errors.',
      '**Evolution:** room booking with strong consistency (no double booking via a conditional insert), smart time suggestions.',
    ],
  },
  {
    slug: 'auction', title: 'Online auction (cars and number plates)', level: 'hard',
    summary: 'Strictly ordered bids under contention, anti-sniping, live fan-out and deposits.',
    prompt: 'Design an online auction platform for used cars and premium number plates: timed auctions with live bidding.',
    clarify: {
      questions: ['Timed online auctions only, or a live hall too?', 'Do bidders pay a refundable deposit?', 'Anti-sniping: extend when a bid lands at the last second?', 'Auto (proxy) bids?', 'How many people watch a hot plate at the end?'],
      functional: ['Sellers list a car or plate with reserve price, start and end time', 'Verified bidders (KYC + deposit) place bids', 'Live price and countdown for everyone watching', 'Auto-bid up to a maximum', 'Winner pays; deposits refunded or forfeited'],
      nonFunctional: ['Bid accepted or rejected < 200 ms', '**Bids strictly ordered; never two winners, never a lost bid**', 'Price updates < 1 s to 100k watchers of one lot', 'Server time decides; full audit trail'],
      outOfScope: ['Vehicle inspection workflow', 'Financing', 'Registry transfer integration (mention it)'],
    },
    size: [
      '10k active lots, 1M registered bidders; normally ~100 bids/s in total',
      'A premium plate\'s final minutes: **~2k bids/s on one lot** and 100k watchers',
      'Fan-out: 100k watchers × a few updates/s ≈ 500k messages/s from the edge → coalesce updates',
    ],
    contract: [
      '`POST /v1/lots/{id}/bids {amount, idempotencyKey}` → `{accepted, currentPrice, leader, endsAt}` or `409 outbid`',
      '`PUT /v1/lots/{id}/autobid {maxAmount}`',
      'WebSocket `subscribe {lotId}` → `price {amount, leaderAlias, endsAt, seq}`',
      '`POST /v1/deposits {amount}` through the payment gateway',
    ],
    store: [
      'Live state of each open lot in Redis: price, leader, `ends_at`, seq; updated by one atomic script',
      'Postgres: lots, bidders, deposits, and an **append-only bid ledger** `(lot_id, seq)` for audit and disputes',
      'Kafka partitioned by `lot_id` keeps every lot\'s bids in order',
    ],
    diagram: {
      nodes: [
        ['client', 'Bidders and\nwatchers (app / web)', 'client', 0, 1.4],
        ['gw', 'API gateway\n(auth, rate limit)', 'edge', 1, 0.6],
        ['ws', 'WebSocket edge\n(fan-out)', 'edge', 1, 2.2],
        ['bid', 'Bid service\n(single writer per lot)', 'service', 2, 0.3],
        ['clock', 'Auction clock\n(close + extend)', 'service', 2, 2.6],
        ['settle', 'Settlement service', 'service', 2, 3.7],
        ['kafka', 'Kafka\nbids by lot', 'queue', 3, 1.1],
        ['writer', 'Bid ledger writer', 'service', 3, 3],
        ['redis', 'Redis\n(live lot state)', 'cache', 4, 0.3],
        ['pg', 'Postgres\n(lots, bid ledger, deposits)', 'db', 4, 1.6],
        ['psp', 'Payment gateway', 'ext', 4, 3.7],
      ],
      edges: [
        ['client', 'gw', '1 bid'], ['gw', 'bid', '2'], ['bid', 'redis', '3 atomic check + set'], ['bid', 'kafka', '4 BidAccepted', true],
        ['kafka', 'ws', '5 price update', true], ['ws', 'client', 'live price'], ['kafka', 'writer', '', true], ['writer', 'pg', 'append ledger'],
        ['clock', 'pg', 'A close at ends_at'], ['clock', 'settle', 'B winner'], ['settle', 'psp', 'C charge, refund deposits'],
      ],
    },
    explain: [
      'Before bidding, users pass KYC and hold a refundable **deposit**. That filters fake bids and covers a winner who doesn\'t pay.',
      '**1-3.** A bid goes to the bid service that owns the lot (partitioned by `lot_id`). One atomic script in Redis checks the lot is open, server time < `ends_at` and amount ≥ current price + minimum increment, then sets price, leader and seq. One writer per lot means strict order and never two winners.',
      '**4-5.** The accepted bid is published to Kafka by lot, and the WebSocket edge pushes the new price to everyone watching. Watchers never touch the bid path.',
      'A writer appends every bid to the ledger in Postgres: the audit trail for disputes.',
      '**A-C.** The auction clock closes each lot at `ends_at` by server time; a bid in the last 2 minutes extends it (anti-sniping). Settlement charges the winner through the payment gateway and releases everyone else\'s deposit.',
    ],
    drill: [
      { q: 'Two bids of the same amount arrive in the same millisecond.', a: 'The single writer for the lot serialises them: the first applied wins, the second gets `409 outbid` with the new price. Server receive order decides, never client timestamps.' },
      { q: 'Redis fails during the final minute.', a: 'Ack a bid only after it is durably in Kafka (acks=all); on failover rebuild lot state from the log, and pause + extend the lot by the downtime. Alternative: keep state in Postgres with a conditional `UPDATE … WHERE price + increment <= $amount AND now() < ends_at`, which handles a few thousand bids/s per row. State the trade-off.' },
      { q: 'Anti-sniping and auto-bids?', a: 'A bid in the final window extends `ends_at` (soft close), with a cap on extensions. Proxy bids store each user\'s maximum; in the same atomic step the engine raises proxy bidders by one increment up to their max.' },
      { q: '100k people watch one plate.', a: 'WebSocket edge nodes subscribe once per lot and fan out locally; coalesce to the latest price every 100-200 ms; lot pages and photos come from a CDN.' },
      { q: 'The winner doesn\'t pay.', a: 'Payment deadline (e.g. 48 h), then the deposit is forfeited and the lot is offered to the second-highest bidder or re-listed.' },
    ],
    defend: [
      '**Trust:** every bid stored with server timestamps and shown in the lot history; flag shill bidding from accounts linked to the seller.',
      '**Failure:** never close a lot during an outage; pause and extend instead.',
      '**Monitoring:** bid latency p99, rejections by reason, fan-out lag, clock skew between nodes.',
      '**Evolution:** hybrid live-hall + online auctions, registry transfer for plates, financing.',
    ],
  },
];

export const problem = (slug: string) => PROBLEMS.find((p) => p.slug === slug);
export const tables = (slug: string): Table[] => SCHEMA[slug] ?? [];

export type Exposure = 'public' | 'private' | 'external' | 'client';
/** Only edge-lane nodes face the internet; everything behind them is private; third parties are external. */
export const exposure = (p: Problem, [id, , kind, lane]: Node): Exposure =>
  kind === 'client' ? 'client' : kind === 'ext' ? 'external' : lane === 1 && !p.internal?.includes(id) ? 'public' : 'private';
export const EXPOSURE: Record<Exclude<Exposure, 'client'>, { label: string; tone: 'danger' | 'success' | 'neutral'; why: string }> = {
  public: { label: 'Public', tone: 'danger', why: 'Internet-facing: TLS, WAF, authentication and rate limits live here. Keep this list short.' },
  private: { label: 'Private', tone: 'success', why: 'Private subnet, no public IP. Reached only through the edge or from other internal services (mTLS, security groups).' },
  external: { label: 'External', tone: 'neutral', why: 'Third party we call over HTTPS. Their webhooks come back through the public edge and are signature-verified.' },
};
/** strings → a Markdown list (keeps inline `code` and **bold** without a <p> per item) */
export const bullets = (items: readonly string[], ordered = false) => items.map((t, i) => `${ordered ? `${i + 1}.` : '-'} ${t}`).join('\n');

// ---------- draw.io XML ----------

const STYLE: Record<Kind, string> = {
  client: 'rounded=1;fillColor=#dae8fc;strokeColor=#6c8ebf;',
  edge: 'rounded=1;fillColor=#e1d5e7;strokeColor=#9673a6;',
  service: 'rounded=1;fillColor=#d5e8d4;strokeColor=#82b366;',
  queue: 'shape=process;size=0.08;fillColor=#fff2cc;strokeColor=#d6b656;',
  cache: 'rounded=1;fillColor=#ffe6cc;strokeColor=#d79b00;',
  db: 'shape=cylinder3;boundedLbl=1;size=10;fillColor=#f8cecc;strokeColor=#b85450;',
  blob: 'shape=cylinder3;boundedLbl=1;size=10;fillColor=#f5f5f5;strokeColor=#666666;',
  ext: 'rounded=1;dashed=1;fillColor=none;',
};
const PUBLIC = 'strokeColor=#e8590c;strokeWidth=3;';
const PUBLIC_TAG = '<br><font style="font-size:9px" color="#e8590c"><b>PUBLIC</b></font>';
const LEGEND: [Kind, string][] = [['client', 'Client'], ['edge', 'Edge: CDN, LB, gateway'], ['service', 'Service / worker'], ['queue', 'Queue / stream'], ['cache', 'Cache'], ['db', 'Database'], ['blob', 'Object storage'], ['ext', 'External system']];
const LANES = ['Clients', 'Edge', 'Services', 'Async', 'Data'];
const W = 150, H = 56, LANE = 210, ROW = 100;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const label = (s: string) => esc(esc(s).replace(/\n/g, '<br>'));
const box = (id: string, value: string, style: string, x: number, y: number, w = W, h = H) =>
  `<mxCell id="${id}" value="${value}" style="${style}whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`;
const wrap = (cells: string[]) =>
  `<mxfile><diagram name="Board"><mxGraphModel grid="1" gridSize="10" page="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel></diagram></mxfile>`;
const lanes = (rows: number) => LANES.map((l, i) =>
  box(`lane${i}`, l, 'rounded=1;arcSize=3;dashed=1;fillColor=none;strokeColor=#B3B3B3;fontColor=#808080;fontStyle=1;verticalAlign=top;', 20 + i * LANE, 20, LANE - 20, 70 + rows * ROW));

// ---- data model: one draw.io table shape per table, fields as rows ----
const TBL_W = 300, TBL_HEAD = 40, TBL_ROW = 20, TBL_GAP = 30, TBL_COLS = 4;
const tagOf = (note = '') => [
  [/\bPK\b/, 'PK'], [/\bFK\b/, 'FK'], [/unique/i, 'UQ'], [/\bindex\b/i, 'IDX'], [/partition key/i, 'PART'], [/clustering/i, 'CLUST'],
].filter(([re]) => (re as RegExp).test(note)).map(([, t]) => t as string);
const headFill = (store: string) =>
  /redis/i.test(store) ? STYLE.cache : /kafka|topic/i.test(store) ? STYLE.queue.replace('shape=process;size=0.08;', '') : /object storage|parquet/i.test(store) ? STYLE.blob.replace('shape=cylinder3;boundedLbl=1;size=10;', '') : 'fillColor=#f8cecc;strokeColor=#b85450;';
const rowH = (text: string) => (text.length > 44 ? TBL_ROW * 2 : TBL_ROW);

function tableCells(t: Table, id: string, x: number, y: number) {
  const rows = t.fields.map(([f, type, note]) => {
    const tags = tagOf(note);
    const text = `${f} ${type} ${tags.join(' ')}`;
    const html = `<b>${esc(f)}</b> <font color="#808080">${esc(type)}</font>${tags.length ? ` <font color="#e8590c"><b>${tags.join(' ')}</b></font>` : ''}`;
    return { html, note: note ?? '', h: rowH(text) };
  });
  const height = TBL_HEAD + rows.reduce((a, r) => a + r.h, 0);
  let ry = TBL_HEAD;
  return {
    height,
    cells: [
      `<mxCell id="${id}" value="${esc(`<b>${esc(t.name)}</b><br><font style="font-size:10px">${esc(t.store)}</font>`)}" style="swimlane;childLayout=stackLayout;horizontal=1;startSize=${TBL_HEAD};horizontalStack=0;resizeParent=1;resizeParentMax=0;resizeLast=0;collapsible=1;marginBottom=0;rounded=1;arcSize=4;whiteSpace=wrap;html=1;fontSize=12;${headFill(t.store)}swimlaneFillColor=default;" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${TBL_W}" height="${height}" as="geometry"/></mxCell>`,
      ...rows.map((r, i) => {
        const cell = `<UserObject label="${esc(r.html)}" tooltip="${esc(r.note)}" id="${id}_${i}"><mxCell style="text;strokeColor=none;fillColor=none;align=left;verticalAlign=middle;spacingLeft=6;spacingRight=4;overflow=hidden;rotatable=0;points=[[0,0.5],[1,0.5]];portConstraint=eastwest;whiteSpace=wrap;html=1;fontSize=11;" vertex="1" parent="${id}"><mxGeometry y="${ry}" width="${TBL_W}" height="${r.h}" as="geometry"/></mxCell></UserObject>`;
        ry += r.h;
        return cell;
      }),
    ],
  };
}

/** Tables laid out in columns (shortest column first) below the architecture, starting at y. */
function dataModel(ts: Table[], y: number) {
  if (!ts.length) return [];
  const colY = Array(TBL_COLS).fill(y + 50);
  const cells = [box('dm_title', esc('<b>Data model</b>: tables, fields and keys. <font color="#e8590c"><b>PK</b></font> primary key, <b>FK</b> foreign key, <b>UQ</b> unique, <b>IDX</b> index, <b>PART</b>/<b>CLUST</b> partition / clustering key. Hover a field for its note.'), 'text;align=left;verticalAlign=top;fontSize=13;', 20, y, TBL_COLS * (TBL_W + TBL_GAP), 40)];
  ts.forEach((t, i) => {
    const c = colY.indexOf(Math.min(...colY));
    const { cells: tc, height } = tableCells(t, `t${i}`, 20 + c * (TBL_W + TBL_GAP), colY[c]);
    cells.push(...tc);
    colY[c] += height + TBL_GAP;
  });
  return cells;
}

/** A diagram spec → uncompressed draw.io file. Throws on an edge to an unknown node so a typo fails loudly. */
export function toDrawio(p: Problem) {
  const { nodes, edges } = p.diagram;
  const ids = new Set(nodes.map((n) => n[0]));
  const rows = Math.max(...nodes.map((n) => n[4])) + 1;
  const cells = [
    ...lanes(rows),
    ...nodes.map((n) => {
      const [id, l, kind, lane, row] = n;
      const pub = exposure(p, n) === 'public';
      return box(`n_${id}`, pub ? esc(esc(l).replace(/\n/g, '<br>') + PUBLIC_TAG) : label(l), STYLE[kind] + (pub ? PUBLIC : ''), 40 + lane * LANE, 60 + row * ROW);
    }),
    ...edges.map(([a, b, l = '', async], i) => {
      if (!ids.has(a) || !ids.has(b)) throw new Error(`Diagram edge ${a} → ${b} points to an unknown node`);
      return `<mxCell id="e${i}" value="${label(l)}" style="html=1;endArrow=block;endFill=1;fontSize=10;labelBackgroundColor=default;${async ? 'dashed=1;' : ''}" edge="1" parent="1" source="n_${a}" target="n_${b}"><mxGeometry relative="1" as="geometry"/></mxCell>`;
    }),
    ...dataModel(tables(p.slug), 20 + 70 + rows * ROW + 60),
  ];
  return wrap(cells);
}

/** Blank board: the five lanes, a legend to copy shapes from, and the arrow conventions. */
export function starterBoard(title = 'Your design') {
  const x = 20 + LANES.length * LANE + 10;
  return wrap([
    box('title', esc(`<b>${esc(title)}</b>`), 'text;align=left;fontSize=16;', 20, -30, 600, 30),
    ...lanes(4),
    box('lg', 'Legend: copy a shape (Ctrl/Cmd+D) and drag it into a lane', 'text;align=left;fontStyle=2;fontColor=#808080;', x, 20, 220, 40),
    ...LEGEND.map(([k, l], i) => box(`lg${i}`, esc(l), STYLE[k], x, 70 + i * 62, 180, 48)),
    box('lgp', esc(`Public (internet-facing)${PUBLIC_TAG}`), STYLE.edge + PUBLIC, x, 70 + LEGEND.length * 62, 180, 48),
    `<mxCell id="lgs" value="sync call" style="html=1;endArrow=block;endFill=1;fontSize=10;" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="${x}" y="652" as="sourcePoint"/><mxPoint x="${x + 180}" y="652" as="targetPoint"/></mxGeometry></mxCell>`,
    `<mxCell id="lga" value="async event" style="html=1;endArrow=block;endFill=1;fontSize=10;dashed=1;" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="${x}" y="692" as="sourcePoint"/><mxPoint x="${x + 180}" y="692" as="targetPoint"/></mxGeometry></mxCell>`,
    box('tip', esc('Number arrows in request order: 1, 2, 3 (read) and A, B, C (write). Narrate by number. Only the edge is public.'), 'text;align=left;fontColor=#808080;', x, 720, 220, 60),
    box('tbltip', esc('Data model: copy this table under your design, one per table. Mark PK, FK, UQ, IDX.'), 'text;align=left;fontColor=#808080;', x, 790, 220, 40),
    ...tableCells({ name: 'table_name', store: 'Postgres', fields: [['id', 'uuid', 'PK'], ['other_id', 'bigint', 'FK → other, index'], ['field', 'type']] }, 'tsample', x, 840).cells,
  ]);
}

// ---------- progress (browser only) ----------

const DONE_KEY = 'sd.done';
export function useDone() {
  const [done, setDone] = useState<string[]>([]);
  useEffect(() => { try { setDone(JSON.parse(localStorage.getItem(DONE_KEY) ?? '[]')); } catch { /* storage blocked */ } }, []);
  const toggle = (slug: string) => setDone((d) => {
    const next = d.includes(slug) ? d.filter((s) => s !== slug) : [...d, slug];
    try { localStorage.setItem(DONE_KEY, JSON.stringify(next)); } catch { /* not remembered */ }
    return next;
  });
  return { done, toggle };
}
