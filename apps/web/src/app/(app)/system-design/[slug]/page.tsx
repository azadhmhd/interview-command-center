'use client';
import { CheckCircle2, Circle, Eye, Pause, Play } from 'lucide-react';
import { useParams } from 'next/navigation';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { DrawIo } from '@/components/drawio';
import { Badge, Button, Card, CardHeader, ErrorBox, Markdown, PageHeader, Tabs } from '@/components/ui';
import { bullets, EXPOSURE, exposure, FRAMEWORK, LEVEL_TONE, type Problem, problem, starterBoard, tables, toDrawio, useDone } from '@/lib/system-design';
import { cn } from '@/lib/utils';

/** One framework step as a card, titled with its verb and what belongs on the board. */
function Step({ n, children, action }: { n: number; children: ReactNode; action?: ReactNode }) {
  const f = FRAMEWORK[n];
  return (
    <Card>
      <CardHeader title={<><span className="mr-1.5 text-accent">{n + 1}.</span>{f.verb} <span className="font-normal text-muted">· {f.step} · ~{f.min} min</span></>} description={f.board} action={action} />
      <div className="p-4 text-sm">{children}</div>
    </Card>
  );
}

/** A 45-minute clock that shows which verb you should be on: rehearse out loud. */
function Rehearse() {
  const [start, setStart] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (start === null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [start]);
  const elapsed = start === null ? 0 : Math.max(0, now - start) / 60000;
  let end = 0;
  const ends = FRAMEWORK.map((f) => (end += f.min));
  const current = start === null ? -1 : ends.findIndex((e) => elapsed < e);
  const clock = `${Math.floor(elapsed)}:${String(Math.floor((elapsed % 1) * 60)).padStart(2, '0')}`;
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant={start === null ? 'primary' : 'outline'} onClick={() => { const t = Date.now(); setNow(t); setStart(start === null ? t : null); }}>
          {start === null ? <><Play className="h-3.5 w-3.5" />Rehearse out loud (45 min)</> : <><Pause className="h-3.5 w-3.5" />Stop</>}
        </Button>
        {start !== null && <span className={cn('font-mono text-sm tabular-nums', current === -1 && 'text-danger')}>{clock}{current === -1 && ' · over time, wrap up'}</span>}
        <ol className="flex flex-wrap gap-1 text-xs">
          {FRAMEWORK.map((f, i) => (
            <li key={f.verb} className={cn('rounded-full px-2 py-0.5', i === current ? 'bg-accent text-accent-fg' : i < current || current === -1 && start !== null ? 'bg-surface-2 text-muted line-through' : 'bg-surface-2 text-muted')}>
              {f.verb} <span className="tabular-nums opacity-70">{ends[i] - f.min}-{ends[i]}</span>
            </li>
          ))}
        </ol>
      </div>
    </Card>
  );
}

/** Every table with its fields, types and keys. */
function Tables({ slug }: { slug: string }) {
  return (
    <div className="mt-4 grid gap-3 lg:grid-cols-2">
      {tables(slug).map((t) => (
        <div key={t.name} className="overflow-hidden rounded-lg border border-border">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border bg-surface-2 px-3 py-1.5">
            <span className="font-mono text-sm font-semibold">{t.name}</span>
            <span className="text-[11px] text-muted">{t.store}</span>
          </div>
          <table className="w-full text-xs">
            <tbody className="divide-y divide-border">
              {t.fields.map(([f, type, note]) => (
                <tr key={f} className="align-top">
                  <td className={cn('px-3 py-1 font-mono', /\bPK\b/.test(note ?? '') && 'font-semibold text-accent')}>{f}</td>
                  <td className="whitespace-nowrap px-2 py-1 font-mono text-muted">{type}</td>
                  <td className="px-3 py-1 text-muted">{note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

/** Which boxes are internet-facing, private or third party. */
function Exposures({ p }: { p: Problem }) {
  const groups = (['public', 'private', 'external'] as const).map((e) => ({ e, nodes: p.diagram.nodes.filter((n) => exposure(p, n) === e) }));
  return (
    <div className="mt-4 grid gap-3 md:grid-cols-3">
      {groups.map(({ e, nodes }) => (
        <div key={e} className="rounded-lg border border-border p-3">
          <Badge tone={EXPOSURE[e].tone}>{EXPOSURE[e].label}</Badge>
          <p className="mt-1.5 text-xs text-muted">{EXPOSURE[e].why}</p>
          <ul className="mt-2 space-y-0.5 text-sm">{nodes.length ? nodes.map((n) => <li key={n[0]}>{n[1].replace(/\n/g, ' ')}</li>) : <li className="text-muted">None: internal only, reached from the company network or VPN</li>}</ul>
        </div>
      ))}
    </div>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  return <div><p className="text-xs font-semibold uppercase tracking-wide text-muted">{title}</p><Markdown>{bullets(items)}</Markdown></div>;
}

export default function SystemDesignProblem() {
  const { slug } = useParams<{ slug: string }>();
  const p = problem(slug);
  const { done, toggle } = useDone();
  const [tab, setTab] = useState<'mine' | 'reference'>('mine');
  const [revealed, setRevealed] = useState(false);
  const boards = useMemo(() => p && { mine: starterBoard(p.title), reference: toDrawio(p) }, [p]);
  if (!p || !boards) return <ErrorBox error={new Error('Problem not found')} />;
  const isDone = done.includes(p.slug);

  return (
    <div className="space-y-4">
      <PageHeader back={{ href: '/system-design', label: 'System design' }} title={p.title} description={p.summary}
        actions={<>
          <Badge tone={LEVEL_TONE[p.level]}>{p.level}</Badge>
          <Button size="sm" variant={isDone ? 'secondary' : 'outline'} onClick={() => toggle(p.slug)}>
            {isDone ? <CheckCircle2 className="h-3.5 w-3.5 text-success" /> : <Circle className="h-3.5 w-3.5" />}{isDone ? 'Done' : 'Mark as done'}
          </Button>
        </>} />

      <Card className="p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">The interviewer says</p>
        <p className="mt-1 text-base">&ldquo;{p.prompt}&rdquo;</p>
        <p className="mt-2 text-xs text-muted">Try each step yourself first: draw on your board, say your answer out loud, then open the reference.</p>
      </Card>
      <Rehearse />

      <Step n={0}>
        <div className="grid gap-4 md:grid-cols-2">
          <List title="Ask first" items={p.clarify.questions} />
          <List title="Functional (design for these)" items={p.clarify.functional} />
          <List title="Non-functional targets" items={p.clarify.nonFunctional} />
          <List title="Out of scope (say it out loud)" items={p.clarify.outOfScope} />
        </div>
      </Step>
      <Step n={1}><Markdown>{bullets(p.size)}</Markdown></Step>
      <Step n={2}><Markdown>{bullets(p.contract)}</Markdown></Step>
      <Step n={3}>
        <Markdown>{bullets(p.store)}</Markdown>
        <Tables slug={p.slug} />
      </Step>

      <Step n={4} action={<Tabs value={tab} onChange={setTab} items={[{ value: 'mine', label: 'Your board' }, { value: 'reference', label: 'Reference design' }]} />}>
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
          {tab === 'mine'
            ? <DrawIo key="mine" initial={boards.mine} storageKey={`sd.board.${p.slug}`} name={p.slug} />
            : revealed
              ? <DrawIo key="reference" initial={boards.reference} name={`${p.slug}-reference`} />
              : (
                <div className="grid h-[640px] place-items-center rounded-lg border border-dashed border-border text-center">
                  <div className="space-y-2">
                    <p className="text-sm text-muted">Draw your own version first, then compare.</p>
                    <Button variant="outline" onClick={() => setRevealed(true)}><Eye className="h-4 w-4" />Show the reference design</Button>
                  </div>
                </div>
              )}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">How to explain it</p>
            <p className="mt-1 text-xs text-muted">Point at the board and follow the numbers on the arrows.</p>
            {tab === 'reference' && revealed
              ? <Markdown>{bullets(p.explain, true)}</Markdown>
              : <p className="mt-3 text-sm text-muted">Shown with the reference design. Walk your own board out loud first: one request, end to end.</p>}
          </div>
        </div>
        <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted">Public or private</p>
        {revealed
          ? <Exposures p={p} />
          : <p className="mt-1 text-sm text-muted">Say it out loud for your own board first: which boxes face the internet? Shown with the reference design.</p>}
      </Step>

      <Step n={5}>
        <p className="mb-2 text-xs text-muted">Answer out loud before opening each one: options, then a choice and why.</p>
        <div className="divide-y divide-border rounded-lg border border-border">
          {p.drill.map((d) => (
            <details key={d.q} className="group px-3 py-2">
              <summary className="flex cursor-pointer list-none items-center gap-2 font-medium"><span className="text-muted transition-transform group-open:rotate-90">›</span>{d.q}</summary>
              <Markdown className="pl-5">{d.a}</Markdown>
            </details>
          ))}
        </div>
      </Step>
      <Step n={6}><Markdown>{bullets(p.defend)}</Markdown></Step>
    </div>
  );
}
