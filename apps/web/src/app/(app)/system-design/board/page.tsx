'use client';
import { DrawIo } from '@/components/drawio';
import { PageHeader } from '@/components/ui';
import { starterBoard } from '@/lib/system-design';

const START = starterBoard('Design: ');

/** A free board for any prompt, e.g. one you were actually asked. */
export default function Board() {
  return (
    <div className="space-y-4">
      <PageHeader back={{ href: '/system-design', label: 'System design' }} title="Whiteboard" description="Lanes and a legend to start from. Download the .drawio file to keep a design; the board itself is kept in this browser." />
      <DrawIo initial={START} storageKey="sd.board.free" name="system-design" height={760} />
    </div>
  );
}
