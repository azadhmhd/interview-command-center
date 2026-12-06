'use client';
import { Download, Image as ImageIcon, Maximize2, Minimize2, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './ui';

// draw.io runs entirely in the browser; self-host it (docker image jgraph/drawio) and point this at it to stay offline.
const BASE = process.env.NEXT_PUBLIC_DRAWIO_URL || 'https://embed.diagrams.net';
const ORIGIN = new URL(BASE).origin;
const PARAMS = 'embed=1&proto=json&spin=1&noSaveBtn=1&noExitBtn=1&saveAndExit=0&libraries=1&libs=general;aws4';

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage blocked: the board still works, it just isn't kept */ } };
const download = (file: string, href: string) => { const a = document.createElement('a'); a.href = href; a.download = file; a.click(); };

/**
 * Embedded draw.io editor (https://www.drawio.com/doc/faq/embed-mode).
 * With `storageKey` it autosaves to this browser; without it, edits to `initial` are thrown away (reference designs).
 */
export function DrawIo({ initial, storageKey, name, height = 640 }: { initial: string; storageKey?: string; name: string; height?: number }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const post = (msg: object) => frame.current?.contentWindow?.postMessage(JSON.stringify(msg), ORIGIN);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== ORIGIN || e.source !== frame.current?.contentWindow || typeof e.data !== 'string') return;
      let m: { event?: string; xml?: string; data?: string };
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.event === 'init') post({ action: 'load', xml: (storageKey && read(storageKey)) || initial, autosave: storageKey ? 1 : 0 });
      else if (m.event === 'autosave' && storageKey && m.xml) { write(storageKey, m.xml); setSavedAt(new Date()); }
      else if (m.event === 'export' && m.data) download(`${name}.png`, m.data);
    };
    window.addEventListener('message', onMessage);
    // load draw.io only once we listen, or its one-time 'init' can arrive before hydration and the board never loads
    // the reference opens in the full editor too (zoom, pan, copy shapes), it just isn't saved
    if (frame.current && !frame.current.src) frame.current.src = `${BASE}/?${PARAMS}`;
    return () => window.removeEventListener('message', onMessage);
  }, [initial, storageKey, name]);

  // the overlay fills the window; the Fullscreen API then takes the whole screen where allowed (not on iPhone)
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) setFull(false); };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFull = () => {
    if (full) { if (document.fullscreenElement) void document.exitFullscreen(); setFull(false); return; }
    setFull(true);
    box.current?.requestFullscreen?.().catch(() => { /* not allowed: the overlay still fills the window */ });
  };

  const saveFile = () => {
    const url = URL.createObjectURL(new Blob([(storageKey && read(storageKey)) || initial], { type: 'application/xml' }));
    download(`${name}.drawio`, url);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const reset = () => {
    if (!storageKey || !confirm('Clear your board and start again from the template?')) return;
    write(storageKey, null);
    post({ action: 'load', xml: initial, autosave: 1 });
  };

  return (
    <div ref={box} className={cn(full ? 'fixed inset-0 z-[100] flex flex-col gap-2 bg-bg p-3' : 'space-y-2')}>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={toggleFull}>{full ? <><Minimize2 className="h-3.5 w-3.5" />Exit full screen</> : <><Maximize2 className="h-3.5 w-3.5" />Full screen</>}</Button>
        {/* xmlpng: a PNG that still opens as an editable diagram in draw.io */}
        <Button size="sm" variant="outline" onClick={() => post({ action: 'export', format: 'xmlpng', spinKey: 'export' })}><ImageIcon className="h-3.5 w-3.5" />PNG</Button>
        <Button size="sm" variant="outline" onClick={saveFile}><Download className="h-3.5 w-3.5" />.drawio file</Button>
        {storageKey && <Button size="sm" variant="ghost" onClick={reset}><RotateCcw className="h-3.5 w-3.5" />Start again</Button>}
        <span className="ml-auto text-xs text-muted">{storageKey ? (savedAt ? `Saved in this browser at ${savedAt.toLocaleTimeString()}` : 'Changes save in this browser automatically') : 'Reference: zoom, pan and copy freely; edits are not saved'}</span>
      </div>
      <iframe ref={frame} title={`${name} whiteboard`}
        className={cn('w-full rounded-lg border border-border bg-white', full && 'min-h-0 flex-1')} style={full ? undefined : { height }} />
    </div>
  );
}
