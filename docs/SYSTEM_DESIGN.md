# System design

**Prepare → System design** trains the whole round: what to say, in what order, and how to draw the architecture end to
end on a whiteboard.

## The framework

Seven verbs for a 45-minute round (give the extra time to Drill in a 60-minute round):

| # | Verb | On the board | Time |
|---|---|---|---|
| 1 | Clarify | Functional list, non-functional targets, out of scope | ~6 min |
| 2 | Size | QPS average and peak, storage, bandwidth | ~4 min |
| 3 | Contract | 3-5 endpoints or events | ~4 min |
| 4 | Store | Entities, access patterns, storage choice | ~5 min |
| 5 | Sketch | Boxes and arrows, numbered in request order | ~9 min |
| 6 | Drill | 2-3 hard problems in depth | ~13 min |
| 7 | Defend | Bottlenecks, failures, monitoring, evolution | ~4 min |

Each problem page follows these steps. **Rehearse out loud** starts a 45-minute clock that highlights the verb you should
be on.

## Problems

URL shortener, distributed rate limiter, chat messaging, news feed, notification service, ride-hailing, payment system,
an AI assistant over company documents (RAG), a collaborative document editor (Google Docs-style), a calendar (Google
Calendar-style) and an online auction for cars and number plates. Each has the questions to ask, requirements, estimates, API, data
model, deep dives (answer before you open them), wrap-up points and a **talk track**: how to walk the interviewer
through the diagram, following the numbered arrows.

The **Store** step lists every table with its fields, types and keys (`apps/web/src/lib/system-design-schema.ts`).
The same tables are drawn inside the reference diagram, under the architecture, as draw.io table shapes tagged PK, FK,
UQ, IDX and PART/CLUST (hover a field for its note). The reference opens in the full editor so you can zoom and copy
shapes, but edits to it are not saved. The blank board has a sample table to copy.
With the reference design shown, **Public or private** lists which services face the internet, which sit in the
private network and which are third parties; public boxes are also outlined in orange and tagged PUBLIC on the diagram.

## Whiteboard

The board is [draw.io](https://www.drawio.com) in embed mode. It starts with five lanes (clients, edge, services,
async, data) and a legend of shapes to copy: solid arrows are sync calls, dashed arrows are events. **Full screen** gives the
board the whole screen (Esc or **Exit full screen** to return). Your board autosaves **in this browser only**; use **.drawio file** or **PNG** (the PNG still opens as an editable diagram in draw.io) to keep
a copy. The reference design is read-only and hidden until you choose to show it. **Blank whiteboard** on the index is a
free board for any prompt.

draw.io runs entirely in your browser. By default it loads from `https://embed.diagrams.net`; to stay offline, run
`docker run -p 8080:8080 jgraph/drawio` and set `NEXT_PUBLIC_DRAWIO_URL=http://localhost:8080` before building the web
app.

## Adding a problem

Add an entry to `PROBLEMS` in `apps/web/src/lib/system-design.ts`. The diagram is a list of nodes
`[id, label, kind, lane, row]` and edges `[from, to, label, async]`; `toDrawio` turns it into a draw.io file and throws
on an edge to an unknown node.
