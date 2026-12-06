/** Data model per system design problem: every table (or key layout) with its fields. [field, type, notes] */
export type Table = { name: string; store: string; fields: [field: string, type: string, note?: string][] };

export const SCHEMA: Record<string, Table[]> = {
  'url-shortener': [
    { name: 'links', store: 'KV / wide-column, partition key code', fields: [
      ['code', 'varchar(7)', 'PK, base62 of the leased ID'], ['long_url', 'text', 'validated, ≤ 2 KB'], ['owner_id', 'bigint', 'FK → users, null if anonymous'],
      ['is_custom_alias', 'bool'], ['created_at', 'timestamptz'], ['expires_at', 'timestamptz', 'nullable, drives TTL'], ['is_active', 'bool', 'false after delete or abuse'],
    ] },
    { name: 'id_ranges', store: 'Postgres (or ZooKeeper)', fields: [
      ['range_start', 'bigint', 'PK'], ['range_end', 'bigint'], ['leased_by', 'varchar', 'instance id'], ['leased_at', 'timestamptz'],
    ] },
    { name: 'users', store: 'Postgres', fields: [
      ['id', 'bigint', 'PK'], ['email', 'varchar', 'unique'], ['api_key_hash', 'varchar', 'never store the raw key'], ['plan', 'enum', 'free | pro, drives rate limits'], ['created_at', 'timestamptz'],
    ] },
    { name: 'click_stats_daily', store: 'ClickHouse, ORDER BY (code, day)', fields: [
      ['code', 'varchar(7)'], ['day', 'date'], ['clicks', 'uint64'], ['unique_visitors', 'uint64', 'HyperLogLog estimate'], ['top_countries', 'map'],
    ] },
    { name: 'click event (Kafka message)', store: 'topic clicks, key = code', fields: [
      ['code', 'varchar(7)'], ['ts', 'timestamp'], ['ip_hash', 'varchar', 'hashed, not raw IP'], ['user_agent', 'text'], ['referrer', 'text'], ['country', 'char(2)'],
    ] },
  ],
  'rate-limiter': [
    { name: 'rules', store: 'Postgres', fields: [
      ['id', 'uuid', 'PK'], ['name', 'varchar'], ['match_route', 'varchar', 'e.g. POST /v1/login'], ['key_type', 'enum', 'user | api_key | ip'], ['tier', 'varchar', 'free | pro | internal'],
      ['limit', 'int', 'requests per window'], ['window_seconds', 'int'], ['burst', 'int', 'bucket size'], ['algorithm', 'enum', 'token_bucket | sliding_window'],
      ['fail_mode', 'enum', 'open | closed'], ['enabled', 'bool'], ['updated_at', 'timestamptz'],
    ] },
    { name: 'counter rl:{rule_id}:{client_key}', store: 'Redis hash, TTL = window', fields: [
      ['tokens', 'float', 'tokens left'], ['updated_at_ms', 'bigint', 'last refill time'],
    ] },
    { name: 'rule_audit', store: 'Postgres', fields: [
      ['id', 'bigint', 'PK'], ['rule_id', 'uuid', 'FK → rules'], ['changed_by', 'varchar'], ['old_value', 'jsonb'], ['new_value', 'jsonb'], ['changed_at', 'timestamptz'],
    ] },
  ],
  chat: [
    { name: 'users', store: 'Postgres', fields: [
      ['id', 'bigint', 'PK'], ['phone', 'varchar', 'unique'], ['display_name', 'varchar'], ['avatar_url', 'text'], ['created_at', 'timestamptz'],
    ] },
    { name: 'devices', store: 'Postgres', fields: [
      ['id', 'uuid', 'PK'], ['user_id', 'bigint', 'FK → users, index'], ['platform', 'enum', 'ios | android | web'], ['push_token', 'text'], ['identity_public_key', 'bytea', 'for E2E encryption'], ['last_seen_at', 'timestamptz'],
    ] },
    { name: 'conversations', store: 'Postgres', fields: [
      ['id', 'bigint', 'PK'], ['type', 'enum', 'direct | group'], ['title', 'varchar', 'groups only'], ['created_by', 'bigint', 'FK → users'], ['last_seq', 'bigint', 'highest message seq'], ['created_at', 'timestamptz'],
    ] },
    { name: 'conversation_members', store: 'Postgres', fields: [
      ['conversation_id', 'bigint', 'PK part, FK'], ['user_id', 'bigint', 'PK part, FK, index (my chats)'], ['role', 'enum', 'admin | member'], ['joined_at', 'timestamptz'], ['muted_until', 'timestamptz', 'nullable'],
    ] },
    { name: 'messages', store: 'Cassandra, partition (conversation_id, month), clustering seq DESC', fields: [
      ['conversation_id', 'bigint', 'partition key'], ['month', 'int', 'bucket keeps partitions small'], ['seq', 'bigint', 'clustering key, per-conversation order'],
      ['msg_id', 'uuid', 'unique'], ['client_msg_id', 'uuid', 'dedupes client retries'], ['sender_id', 'bigint'], ['type', 'enum', 'text | image | video | file'],
      ['ciphertext', 'blob', 'body, E2E encrypted'], ['media_url', 'text', 'nullable'], ['sent_at', 'timestamp'],
    ] },
    { name: 'device_cursors', store: 'Cassandra / Postgres', fields: [
      ['device_id', 'uuid', 'PK part'], ['conversation_id', 'bigint', 'PK part'], ['delivered_seq', 'bigint', 'delivered receipt'], ['read_seq', 'bigint', 'read receipt'], ['updated_at', 'timestamp'],
    ] },
    { name: 'presence:{user_id}', store: 'Redis hash, TTL 60 s (heartbeat)', fields: [
      ['gateway_node', 'varchar', 'where to push'], ['last_seen', 'timestamp'],
    ] },
  ],
  'news-feed': [
    { name: 'users', store: 'Postgres', fields: [
      ['id', 'bigint', 'PK'], ['handle', 'varchar', 'unique'], ['name', 'varchar'], ['follower_count', 'int', 'denormalised'], ['following_count', 'int'],
      ['is_celebrity', 'bool', 'follower_count > threshold → pull, not push'], ['last_active_at', 'timestamptz', 'skip fan-out to inactive users'],
    ] },
    { name: 'posts', store: 'sharded by id (Snowflake, time-sortable)', fields: [
      ['id', 'bigint', 'PK, Snowflake'], ['author_id', 'bigint', 'index (author timeline)'], ['text', 'text'], ['media_ids', 'bigint[]', 'FK → media'],
      ['visibility', 'enum', 'public | followers'], ['like_count', 'int', 'denormalised'], ['created_at', 'timestamptz'],
    ] },
    { name: 'follows / followers', store: 'stored twice, partitioned by each side', fields: [
      ['follower_id', 'bigint', 'PK part (who I follow)'], ['followee_id', 'bigint', 'PK part (my followers, in the reverse table)'], ['created_at', 'timestamptz'],
    ] },
    { name: 'media', store: 'Postgres + object storage', fields: [
      ['id', 'bigint', 'PK'], ['owner_id', 'bigint', 'FK → users'], ['s3_key', 'text'], ['mime_type', 'varchar'], ['width', 'int'], ['height', 'int'], ['status', 'enum', 'uploading | ready'],
    ] },
    { name: 'feed:{user_id}', store: 'Redis sorted set, capped at 500', fields: [
      ['member', 'bigint', 'post_id'], ['score', 'float', 'timestamp or rank score'],
    ] },
  ],
  notifications: [
    { name: 'notifications', store: 'Postgres, partitioned by day', fields: [
      ['id', 'uuid', 'PK'], ['idempotency_key', 'varchar', 'unique per sending service'], ['user_id', 'bigint', 'index'], ['template_id', 'varchar', 'FK → templates'],
      ['data', 'jsonb', 'template variables'], ['priority', 'enum', 'high | bulk'], ['send_at', 'timestamptz', 'nullable for scheduled sends'], ['source_service', 'varchar'], ['created_at', 'timestamptz'],
    ] },
    { name: 'deliveries', store: 'Postgres, partitioned by day', fields: [
      ['notification_id', 'uuid', 'PK part, FK'], ['channel', 'enum', 'PK part: push | sms | email | in_app'], ['status', 'enum', 'queued | sent | delivered | failed | suppressed'],
      ['provider', 'varchar'], ['provider_message_id', 'varchar', 'index, matches webhooks'], ['attempts', 'int'], ['last_error', 'text'], ['updated_at', 'timestamptz'],
    ] },
    { name: 'user_preferences', store: 'Postgres + cache', fields: [
      ['user_id', 'bigint', 'PK'], ['channels', 'jsonb', 'per category: which channels are on'], ['quiet_start', 'time'], ['quiet_end', 'time'], ['time_zone', 'varchar', 'IANA'], ['locale', 'varchar'],
    ] },
    { name: 'device_tokens', store: 'Postgres', fields: [
      ['id', 'uuid', 'PK'], ['user_id', 'bigint', 'index'], ['platform', 'enum', 'ios | android | web'], ['token', 'text', 'unique'], ['active', 'bool', 'false when the provider rejects it'],
    ] },
    { name: 'templates', store: 'Postgres', fields: [
      ['id', 'varchar', 'PK part'], ['locale', 'varchar', 'PK part'], ['channel', 'enum', 'PK part'], ['subject', 'text'], ['body', 'text'], ['version', 'int'],
    ] },
    { name: 'idem:{key}', store: 'Redis, TTL 24 h', fields: [['value', 'uuid', 'notification_id already created']] },
  ],
  'ride-hailing': [
    { name: 'riders', store: 'Postgres', fields: [
      ['id', 'bigint', 'PK'], ['name', 'varchar'], ['phone', 'varchar', 'unique'], ['rating', 'numeric(3,2)'], ['default_payment_method_id', 'varchar', 'PSP token'],
    ] },
    { name: 'drivers', store: 'Postgres', fields: [
      ['id', 'bigint', 'PK'], ['name', 'varchar'], ['phone', 'varchar', 'unique'], ['vehicle_id', 'bigint', 'FK → vehicles'], ['city_id', 'int', 'index'],
      ['status', 'enum', 'offline | available | on_trip'], ['current_trip_id', 'bigint', 'nullable; conditional update prevents double assignment'], ['rating', 'numeric(3,2)'],
    ] },
    { name: 'vehicles', store: 'Postgres', fields: [
      ['id', 'bigint', 'PK'], ['plate', 'varchar', 'unique'], ['make', 'varchar'], ['model', 'varchar'], ['category', 'enum', 'economy | comfort | xl'],
    ] },
    { name: 'trips', store: 'Postgres', fields: [
      ['id', 'bigint', 'PK'], ['idempotency_key', 'varchar', 'unique'], ['rider_id', 'bigint', 'FK, index'], ['driver_id', 'bigint', 'FK, nullable until matched'],
      ['status', 'enum', 'REQUESTED | MATCHED | ARRIVING | STARTED | COMPLETED | CANCELLED'], ['pickup_lat / pickup_lng', 'double'], ['dropoff_lat / dropoff_lng', 'double'],
      ['fare_estimate', 'bigint', 'minor units'], ['fare_final', 'bigint'], ['currency', 'char(3)'], ['requested_at / matched_at / started_at / completed_at', 'timestamptz'], ['version', 'int', 'optimistic lock for state changes'],
    ] },
    { name: 'ride_offers', store: 'Postgres', fields: [
      ['id', 'bigint', 'PK'], ['trip_id', 'bigint', 'FK, index'], ['driver_id', 'bigint', 'FK'], ['offered_at', 'timestamptz'], ['expires_at', 'timestamptz', '~10 s'], ['response', 'enum', 'accepted | declined | expired'],
    ] },
    { name: 'city:{id}:available + driver:{id}', store: 'Redis GEO set + hash, TTL 30 s', fields: [
      ['member', 'bigint', 'driver_id in the GEO set'], ['lat / lng', 'double'], ['heading', 'int'], ['ts', 'timestamp', 'stale drivers expire'],
    ] },
    { name: 'location_history', store: 'object storage (Parquet), partitioned by day + city', fields: [
      ['driver_id', 'bigint'], ['trip_id', 'bigint', 'nullable'], ['ts', 'timestamp'], ['lat / lng', 'double'], ['speed', 'float'],
    ] },
  ],
  payments: [
    { name: 'payments', store: 'Postgres', fields: [
      ['id', 'uuid', 'PK'], ['order_id', 'varchar', 'index'], ['customer_id', 'bigint'], ['merchant_id', 'bigint', 'index'], ['amount', 'bigint', 'minor units, never float'], ['currency', 'char(3)'],
      ['status', 'enum', 'PENDING | REQUIRES_ACTION | SUCCEEDED | FAILED | UNKNOWN | REFUNDED'], ['psp', 'varchar'], ['psp_payment_id', 'varchar', 'unique'],
      ['payment_method_token', 'varchar', 'PSP token, no card data'], ['failure_code', 'varchar'], ['version', 'int', 'optimistic lock'], ['created_at / updated_at', 'timestamptz'],
    ] },
    { name: 'idempotency_keys', store: 'Postgres', fields: [
      ['merchant_id', 'bigint', 'PK part'], ['key', 'varchar', 'PK part'], ['request_hash', 'varchar', 'same key + different body → 422'], ['response', 'jsonb', 'replayed on retry'],
      ['status', 'enum', 'in_progress | done'], ['created_at', 'timestamptz'], ['expires_at', 'timestamptz'],
    ] },
    { name: 'refunds', store: 'Postgres', fields: [
      ['id', 'uuid', 'PK'], ['payment_id', 'uuid', 'FK → payments'], ['amount', 'bigint'], ['status', 'enum'], ['idempotency_key', 'varchar', 'unique'], ['psp_refund_id', 'varchar'], ['created_at', 'timestamptz'],
    ] },
    { name: 'ledger_accounts', store: 'Postgres', fields: [
      ['id', 'bigint', 'PK'], ['owner_type', 'enum', 'customer | merchant | platform'], ['owner_id', 'bigint'], ['currency', 'char(3)'], ['type', 'enum', 'asset | liability | revenue'],
    ] },
    { name: 'ledger_entries', store: 'Postgres, append-only', fields: [
      ['id', 'bigint', 'PK'], ['transaction_id', 'uuid', 'index; entries per transaction sum to 0'], ['account_id', 'bigint', 'FK → ledger_accounts'],
      ['direction', 'enum', 'debit | credit'], ['amount', 'bigint'], ['currency', 'char(3)'], ['created_at', 'timestamptz'],
    ] },
    { name: 'outbox', store: 'Postgres, same transaction as the state change', fields: [
      ['id', 'bigint', 'PK'], ['aggregate_id', 'uuid', 'payment id'], ['event_type', 'varchar', 'PaymentSucceeded …'], ['payload', 'jsonb'], ['created_at', 'timestamptz'], ['published_at', 'timestamptz', 'null until the relay sends it'],
    ] },
    { name: 'psp_events', store: 'Postgres', fields: [
      ['event_id', 'varchar', 'PK, dedupes webhooks'], ['type', 'varchar'], ['payload', 'jsonb'], ['received_at', 'timestamptz'], ['processed_at', 'timestamptz'],
    ] },
    { name: 'reconciliation_results', store: 'Postgres', fields: [
      ['id', 'bigint', 'PK'], ['settlement_date', 'date', 'index'], ['psp_payment_id', 'varchar'], ['our_amount', 'bigint'], ['psp_amount', 'bigint'], ['status', 'enum', 'matched | missing | mismatch'],
    ] },
    { name: 'payouts', store: 'Postgres', fields: [
      ['id', 'uuid', 'PK'], ['merchant_id', 'bigint', 'index'], ['amount', 'bigint'], ['currency', 'char(3)'], ['bank_account_token', 'varchar'], ['status', 'enum', 'scheduled | paid | failed'], ['scheduled_for', 'date'],
    ] },
  ],
  'rag-assistant': [
    { name: 'documents', store: 'Postgres', fields: [
      ['id', 'uuid', 'PK'], ['source', 'enum', 'sharepoint | confluence | upload'], ['source_doc_id', 'varchar', 'unique with source'], ['title', 'text'], ['url', 'text', 'for citations'],
      ['version', 'int'], ['acl_groups', 'text[]', 'synced from the source'], ['updated_at', 'timestamptz'], ['deleted', 'bool', 'delete vectors too'],
    ] },
    { name: 'chunks', store: 'vector DB (pgvector / OpenSearch)', fields: [
      ['id', 'uuid', 'PK'], ['document_id', 'uuid', 'FK, index'], ['version', 'int'], ['chunk_index', 'int'], ['text', 'text'], ['heading_path', 'text', 'context + citation'],
      ['embedding', 'vector(1024)', 'HNSW index'], ['acl_groups', 'text[]', 'filtered in the query'], ['token_count', 'int'],
    ] },
    { name: 'conversations', store: 'Postgres', fields: [
      ['id', 'uuid', 'PK'], ['user_id', 'varchar', 'SSO subject, index'], ['title', 'text'], ['created_at', 'timestamptz'],
    ] },
    { name: 'messages', store: 'Postgres', fields: [
      ['id', 'uuid', 'PK'], ['conversation_id', 'uuid', 'FK, index'], ['role', 'enum', 'user | assistant'], ['content', 'text'], ['citations', 'jsonb', 'chunk ids + scores'],
      ['model', 'varchar'], ['prompt_tokens / completion_tokens', 'int', 'cost tracking'], ['latency_ms', 'int'], ['created_at', 'timestamptz'],
    ] },
    { name: 'feedback', store: 'Postgres', fields: [
      ['message_id', 'uuid', 'PK, FK → messages'], ['user_id', 'varchar'], ['rating', 'enum', 'up | down'], ['comment', 'text'], ['created_at', 'timestamptz'],
    ] },
    { name: 'eval_questions + eval_runs', store: 'Postgres', fields: [
      ['question / expected_answer', 'text', 'golden set'], ['expected_doc_ids', 'uuid[]'], ['run_id', 'uuid', 'one run per model / prompt change'],
      ['groundedness / correctness / retrieval_recall', 'float', 'scores per run'],
    ] },
  ],
  'collab-docs': [
    { name: 'documents', store: 'Postgres', fields: [
      ['id', 'uuid', 'PK'], ['owner_id', 'bigint', 'FK → users'], ['title', 'text'], ['current_version', 'bigint'], ['latest_snapshot_version', 'bigint'],
      ['created_at / updated_at', 'timestamptz'], ['deleted_at', 'timestamptz', 'soft delete, trash'],
    ] },
    { name: 'document_acl', store: 'Postgres', fields: [
      ['document_id', 'uuid', 'PK part, FK'], ['principal_id', 'varchar', 'PK part: user, group or "anyone"'], ['principal_type', 'enum', 'user | group | link'], ['role', 'enum', 'viewer | commenter | editor | owner'],
    ] },
    { name: 'ops (op log)', store: 'partitioned by document_id, append-only', fields: [
      ['document_id', 'uuid', 'PK part'], ['version', 'bigint', 'PK part, assigned by the owner server'], ['client_op_id', 'uuid', 'unique per doc, dedupes resends'],
      ['author_id', 'bigint'], ['ops', 'blob', 'insert / delete / format operations'], ['created_at', 'timestamptz'],
    ] },
    { name: 'snapshots', store: 'Postgres row + object storage', fields: [
      ['document_id', 'uuid', 'PK part'], ['version', 'bigint', 'PK part'], ['s3_key', 'text'], ['size_bytes', 'int'], ['created_at', 'timestamptz'],
    ] },
    { name: 'named_versions', store: 'Postgres', fields: [
      ['id', 'uuid', 'PK'], ['document_id', 'uuid', 'FK, index'], ['version', 'bigint', 'points into the op log'], ['name', 'varchar'], ['created_by', 'bigint'], ['created_at', 'timestamptz'],
    ] },
    { name: 'share_links', store: 'Postgres', fields: [
      ['token', 'varchar', 'PK, random'], ['document_id', 'uuid', 'FK'], ['role', 'enum'], ['expires_at', 'timestamptz', 'nullable'],
    ] },
    { name: 'doc:{id}:presence + doc:{id}:owner', store: 'Redis, TTL', fields: [
      ['user_id → {cursor, selection, color, ts}', 'hash', 'ephemeral, never in the op log'], ['owner', 'varchar', 'collaboration server that owns the doc'],
    ] },
  ],
  calendar: [
    { name: 'calendars', store: 'Postgres', fields: [
      ['id', 'uuid', 'PK'], ['owner_id', 'bigint', 'FK → users, index'], ['name', 'varchar'], ['time_zone', 'varchar', 'IANA default for new events'], ['color', 'varchar'],
    ] },
    { name: 'calendar_acl', store: 'Postgres', fields: [
      ['calendar_id', 'uuid', 'PK part'], ['principal_id', 'bigint', 'PK part'], ['role', 'enum', 'free_busy | read | write | owner'],
    ] },
    { name: 'events', store: 'Postgres, sharded by calendar_id', fields: [
      ['id', 'uuid', 'PK'], ['calendar_id', 'uuid', 'FK, index (calendar_id, start_utc)'], ['organizer_id', 'bigint'], ['title', 'text'], ['description', 'text'], ['location', 'text'],
      ['start_local / end_local', 'timestamp', 'wall-clock time (recurring)'], ['time_zone', 'varchar', 'IANA, e.g. Asia/Dubai'], ['start_utc / end_utc', 'timestamptz', 'first instance, for range queries'],
      ['all_day', 'bool'], ['rrule', 'text', 'nullable, e.g. FREQ=WEEKLY;BYDAY=MO'], ['recurrence_end_utc', 'timestamptz', 'nullable = forever; filters series'],
      ['status', 'enum', 'confirmed | cancelled'], ['version', 'int'], ['updated_at', 'timestamptz'],
    ] },
    { name: 'event_exceptions', store: 'Postgres', fields: [
      ['event_id', 'uuid', 'PK part, FK → events'], ['original_start', 'timestamp', 'PK part, which instance'], ['type', 'enum', 'cancelled | modified'], ['override_event_id', 'uuid', 'nullable, the edited instance'],
    ] },
    { name: 'attendees', store: 'Postgres', fields: [
      ['event_id', 'uuid', 'PK part'], ['user_id', 'bigint', 'PK part, index (my invitations)'], ['email', 'varchar', 'external guests'], ['response', 'enum', 'needs_action | accepted | declined | tentative'],
      ['is_optional', 'bool'], ['responded_at', 'timestamptz'],
    ] },
    { name: 'reminders', store: 'Postgres', fields: [
      ['id', 'uuid', 'PK'], ['event_id', 'uuid', 'FK'], ['user_id', 'bigint'], ['minutes_before', 'int'], ['channel', 'enum', 'push | email'],
    ] },
    { name: 'reminder_buckets', store: 'sharded table / KV, key (minute_utc, shard)', fields: [
      ['minute_utc', 'timestamp', 'PK part'], ['shard', 'int', 'PK part, spreads 9:00 spikes'], ['reminder_id', 'uuid'], ['instance_start', 'timestamptz', 'with reminder_id: unique, no double send'], ['sent_at', 'timestamptz', 'nullable'],
    ] },
    { name: 'busy:{user_id}', store: 'Redis sorted set, next 8 weeks', fields: [
      ['score', 'bigint', 'start_utc'], ['member', 'varchar', '"start-end" interval, no titles'],
    ] },
  ],
  auction: [
    { name: 'lots', store: 'Postgres', fields: [
      ['id', 'bigint', 'PK'], ['type', 'enum', 'car | plate'], ['item_id', 'bigint', 'FK → vehicles or plates'], ['seller_id', 'bigint', 'FK'], ['title', 'text'],
      ['start_price / reserve_price / min_increment', 'bigint', 'minor units'], ['currency', 'char(3)'], ['starts_at', 'timestamptz'], ['ends_at', 'timestamptz', 'moves with anti-sniping'],
      ['original_ends_at', 'timestamptz'], ['extension_count', 'int', 'capped'], ['status', 'enum', 'scheduled | live | closed | sold | unsold | cancelled'],
      ['current_price', 'bigint', 'mirror of Redis'], ['leader_id', 'bigint'], ['last_seq', 'bigint'], ['version', 'int'],
    ] },
    { name: 'vehicles', store: 'Postgres', fields: [
      ['id', 'bigint', 'PK'], ['vin', 'varchar(17)', 'unique'], ['make / model', 'varchar'], ['year', 'int'], ['mileage_km', 'int'], ['inspection_report_url', 'text'], ['photo_keys', 'text[]', 'object storage'],
    ] },
    { name: 'plates', store: 'Postgres', fields: [
      ['id', 'bigint', 'PK'], ['emirate', 'varchar', 'issuing authority'], ['code', 'varchar', 'letter / category code'], ['number', 'varchar', 'unique with emirate + code'], ['digits', 'int', 'fewer = more valuable'], ['category', 'enum', 'classic | premium'],
    ] },
    { name: 'bidders', store: 'Postgres', fields: [
      ['user_id', 'bigint', 'PK'], ['kyc_status', 'enum', 'pending | verified | rejected'], ['kyc_verified_at', 'timestamptz'], ['deposit_balance', 'bigint'], ['blocked', 'bool', 'after default or fraud'],
    ] },
    { name: 'deposits', store: 'Postgres', fields: [
      ['id', 'uuid', 'PK'], ['user_id', 'bigint', 'FK, index'], ['amount', 'bigint'], ['status', 'enum', 'held | applied | refunded | forfeited'], ['psp_payment_id', 'varchar', 'unique'], ['created_at', 'timestamptz'],
    ] },
    { name: 'bids (ledger)', store: 'Postgres, append-only', fields: [
      ['lot_id', 'bigint', 'PK part'], ['seq', 'bigint', 'PK part, order of acceptance'], ['bid_id', 'uuid', 'unique'], ['bidder_id', 'bigint', 'index'], ['amount', 'bigint'],
      ['is_auto', 'bool', 'placed by a proxy bid'], ['idempotency_key', 'varchar', 'unique'], ['server_received_at', 'timestamptz', 'server time decides'], ['accepted', 'bool'], ['reject_reason', 'varchar', 'outbid | closed | too_low'],
    ] },
    { name: 'auto_bids', store: 'Postgres', fields: [
      ['lot_id', 'bigint', 'PK part'], ['bidder_id', 'bigint', 'PK part'], ['max_amount', 'bigint', 'hidden from others'], ['active', 'bool'], ['created_at', 'timestamptz'],
    ] },
    { name: 'settlements', store: 'Postgres', fields: [
      ['lot_id', 'bigint', 'PK, FK'], ['winner_id', 'bigint'], ['hammer_price', 'bigint'], ['buyer_fee', 'bigint'], ['deposit_applied', 'bigint'], ['balance_due', 'bigint'],
      ['due_at', 'timestamptz', 'e.g. 48 h'], ['status', 'enum', 'pending | paid | defaulted'], ['psp_payment_id', 'varchar'],
    ] },
    { name: 'lot:{id}', store: 'Redis hash (live state)', fields: [
      ['price', 'bigint'], ['leader_id', 'bigint'], ['seq', 'bigint'], ['ends_at', 'timestamp'], ['status', 'varchar'],
    ] },
  ],
};
