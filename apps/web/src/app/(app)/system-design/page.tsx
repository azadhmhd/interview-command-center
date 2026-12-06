'use client';
import { CheckCircle2, Circle, PenTool } from 'lucide-react';
import Link from 'next/link';
import { Badge, Card, CardHeader, LinkButton, Markdown, PageHeader, Progress } from '@/components/ui';
import { BOARD_TIPS, bullets, FRAMEWORK, LEVEL_TONE, PROBLEMS, useDone } from '@/lib/system-design';

export default function SystemDesign() {
  const { done } = useDone();
  return (
    <div className="space-y-4">
      <PageHeader title="System design" description="Run the round with seven verbs, draw the architecture end to end on a draw.io board, and rehearse how you explain it out loud."
        actions={<LinkButton href="/system-design/board" variant="outline"><PenTool className="h-4 w-4" />Blank whiteboard</LinkButton>} />
      <Card>
        <CardHeader title="The framework: 7 verbs, 45 minutes" description="For a 60-minute round, give the extra time to Drill. Say the verb out loud as you move on, so the interviewer can follow your plan." />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted"><tr><th className="px-4 py-2">#</th><th className="px-2 py-2">Verb</th><th className="px-2 py-2">On the board</th><th className="px-2 py-2">Say something like</th><th className="px-4 py-2 text-right">Time</th></tr></thead>
            <tbody className="divide-y divide-border">
              {FRAMEWORK.map((f, i) => (
                <tr key={f.verb} className="align-top">
                  <td className="px-4 py-2 text-accent">{i + 1}</td>
                  <td className="px-2 py-2"><span className="font-semibold">{f.verb}</span><span className="block text-xs text-muted">{f.step}</span></td>
                  <td className="px-2 py-2">{f.board}</td>
                  <td className="px-2 py-2 italic text-muted">{f.say}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">~{f.min} min</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card>
        <CardHeader title="Drawing the board" description="Every reference diagram here follows these rules, and the blank board starts with the lanes and a legend." />
        <Markdown className="px-4 py-2">{bullets(BOARD_TIPS)}</Markdown>
      </Card>
      <Card>
        <div className="border-b border-border p-4">
          <div className="flex justify-between text-sm"><span className="font-semibold">Practice problems</span><span className="tabular-nums text-muted">{done.length}/{PROBLEMS.length} done</span></div>
          <Progress value={(done.length / PROBLEMS.length) * 100} className="mt-2" />
        </div>
        <ul className="divide-y divide-border">
          {PROBLEMS.map((p) => (
            <li key={p.slug}>
              <Link href={`/system-design/${p.slug}`} className="flex items-start gap-3 px-4 py-3 hover:bg-surface-2">
                {done.includes(p.slug) ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-label="Done" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-label="Not done" />}
                <span className="flex-1"><span className="text-sm font-medium">{p.title}</span><span className="block text-xs text-muted">{p.summary}</span></span>
                <Badge tone={LEVEL_TONE[p.level]}>{p.level}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
