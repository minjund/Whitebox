# Motion

How Whitebox moves, and every place where it does or deliberately does not.
Motion explains a change that already happened. It is calm, short (120-240 ms;
only the sidebar slide takes 360 and light ↔ dark 440), never bounces, and never makes the program wait.

Shared files:

| File | What it gives |
|---|---|
| `renderer/motion.css` | Tokens (`--motion-*`), the `motion-pop` / `motion-fade` classes, reduced motion |
| `renderer/motion.js` | `window.WhiteboxMotion`, for markup that is rebuilt with `innerHTML` |
| `renderer/workspace-motion.js` | `window.WhiteboxWorkspaceMotion`: what counts as the same thing in the main workspace (rows SIDE, WS, DLG, SET, TRASH) |

The tokens are linked before a page's other styles, the helper before the scripts
that use it. How each page gets them:

| Page | `motion.css` | `motion.js` | Notes |
|---|---|---|---|
| `renderer/index.html` | yes | yes | |
| `renderer/detached.html` | yes | yes | Does not load `styles-workspace-clean.css`, so it has no global reduced-motion reset. The tokens do that job |
| `renderer/attention-popup.html` | yes | yes | CSP `'self'` only: no `style=""` in markup, no `<style>`. `element.animate()` is allowed |
| `renderer/tray-popover.html` | yes | yes | Same CSP |
| `renderer/phone/index.html` | `/motion.css` | `/motion.js` | Served through `SHARED` in `src/phoneWeb.js`, kept offline through `SHELL` in `renderer/phone/sw.js`. The service worker asks the computer first, so its cache name does not change |
| `renderer/brand-profile-recovery.html` | no | no | CSP `default-src 'none'`, empty body, never shown (REC-01) |

## Tokens

| Token | Value | Reduced | Use |
|---|---|---|---|
| `--motion-fast` | 120 ms | 0 | Leaving, hover, pressed, small marks |
| `--motion-base` | 180 ms | 0 | Arriving, expanding |
| `--motion-slow` | 240 ms | 0 | Moving to another place, whole screens |
| `--motion-glide` | 360 ms | 0 | Only the sidebar with everything beside it (SIDE-21, WS-07). 230 px for most of the window: in 240 ms on the usual curve 85% of the way is over in 130 ms, up to 18% in one frame, and it looks like a jump. Here no 60 Hz frame takes 10% |
| `--motion-spread` | 440 ms | 0 | Only light ↔ dark: the new look spreads over the window |
| `--motion-ease-out` | `cubic-bezier(.25,.9,.3,1)` | same | Arriving, colours |
| `--motion-ease-in` | `cubic-bezier(.4,0,1,1)` | same | Leaving |
| `--motion-ease-move` | `cubic-bezier(.3,0,.2,1)` | same | From one place to another |
| `--motion-ease-glide` | `cubic-bezier(.35,.1,.4,1)` | same | The same, more even, only with `--motion-glide` |
| `--motion-shift` | 6 px | 0 | How far an arriving item travels |
| `--motion-press` | .97 | 1 | `scale` of a pressed button |
| `--motion-press-wide` | .985 | 1 | The same for something wide: a row, a tab |
| `--motion-spin` | 900 ms | 0 | Spinner |
| `--motion-pulse` | 1200 ms | 0 | Pulse: waiting for something about to finish |
| `--motion-pulse-slow` | 2400 ms | 0 | Pulse: long-running, in the background |
| `--motion-hover-wait` | 350 ms | **350 ms** | Wait before hover-only buttons appear. Not motion |
| `--motion-colors` | background, text and border colour, fast | 0 | The colour part of a button's `transition` |

`scripts/tests/motion-tokens.js` (part of `npm test`) refuses a hand-written
length in a `transition` or `animation`, a repeat without a status token, an
undefined token, and a page that does not link the tokens first.

## Helper

```js
const M = window.WhiteboxMotion;

// Rebuild a list and show only what changed. `write` always runs, synchronously.
M.update(container, {
  items: '[data-project-id], [data-instance-row]', // any depth
  key: node => node.dataset.projectId || node.dataset.instanceRow, // survives a rebuild
  scope: conversationId,     // another scope is another picture: nothing plays
  from: 'above',             // above | below | left | right | none, or node => one of them
  move: true,                // false: items that changed place jump
  leave: true,               // or node => boolean: what is gone leaves a fading picture (rule 5)
  values: '.wb-count',       // counts and status words in the items: a changed one rolls (rule 14)
  quiet: Boolean(query),     // true: do not show this change (typing in a search, a drag)
}, () => { container.innerHTML = html; });

M.enter(node, { from: 'above', duration: 'base' }); // one node just added by a real change
M.play(node, keyframes, { duration: 'fast', easing: 'out' }); // anything else; null when nothing moves
M.leave(node, { to: 'none' });                      // BEFORE it is hidden or removed; also a list from one place; `to`: where it goes
M.stagger(nodes, { from: 'below', delay: 0 });      // a list or screen just opened: [Animation, …]
M.value(node, before);                              // text already changed; `before` is the old text
M.height(node, before);                             // section already opened or closed; `before` in px, 0 = was not there
M.travel(container, { selected: '.is-on', scope: ids.join() }, () => { /* select or write again */ });
M.spread(change, { from: { x, y } });               // the whole page between two looks (theme.js)
const arrived = M.arrivals();                       // for logs: keys that just came in at the end
arrived(conversationId, rowIds).forEach(id => M.enter(nodeOf(id), { from: 'none' }));
M.details(root, { grow: '#wbTrash' }); // <details> opened by the person fades its content in; inside `grow` it also opens and closes its height
M.keepBeat(node);  // spinners in rebuilt markup go on instead of starting over (update does this)
M.reduced();       // for `behavior: M.reduced() ? 'auto' : 'smooth'`
```

Every one returns the `Animation` (`stagger` an array, `update` what `write`
returned), or `null` / `[]` when nothing moves: reduced motion, a hidden page, no
real change. The change itself has always happened by then. To go on after a
rebuild, set `currentTime` of the new Animation.

- **`leave`** draws a still copy in a layer of its own on top of the page, in a
  shadow root, clipped to the scroll areas the node was in. No selector, id, text or
  accessibility tree finds it, no list or `scrollHeight` counts it, clicks go
  through. What lies under an open dialog, is out of view, has more than 300
  elements or holds a terminal (any `<canvas>`) leaves nothing. It costs about 0.1 ms for each element inside.
  Not for something with `motion-pop` / `motion-fade`: those fade out by themselves.
- **`travel`** moves the highlight, not the row. The selected row draws it itself,
  under every text of the list:

  ```css
  .list { isolation: isolate; }
  .row { position: relative; }
  .row.is-on::before { content: ''; position: absolute; inset: 0; z-index: -1; background: …; border-radius: inherit; }
  ```

  It works for rows that stay and for rows written again, goes on from where it is
  when the next arrow key comes, and does nothing when `scope` changed, so put into
  `scope` what the list consists of. It never makes the scroll area longer. Rows
  must not make their own stacking context (`opacity`, `z-index`, `isolation`), or
  the highlight runs over the texts between.
- **`value`** needs `display: inline-block` (or block) to roll; plain inline text only fades.
- **`height`** makes the page lay out again in each frame. See rule 7.
- **Pressed**: `scale: var(--motion-press)` on `:active:not(:disabled)`, and `scale`
  in the button's `transition`. A button without a `transition` of its own can take
  the class `motion-press` instead.

Code that also runs in a test sandbox without the page (`chat-render.js`,
`terminal-chat.js`) calls it as `window.WhiteboxMotion?.…` and never while the
file loads.

## Rules

1. **Decide by how the element lives.**

   | The element | Use |
   |---|---|
   | Stays in the page; a class or attribute changes | CSS `transition` with tokens |
   | Stays in the page and lies over it; `hidden` or `<dialog>` shows it | class `motion-pop` or `motion-fade` |
   | Stays in the page, takes space in the layout; `hidden` shows it | `M.enter(node)` when it goes from hidden to shown, `M.leave(node)` just before it is hidden. Its space is given back at once: holding it would move the page late |
   | Is written again with `innerHTML` / `replaceChildren` | `M.update` or `M.arrivals`, never CSS |

2. **A rebuild is not a change.** A CSS `animation`, `@starting-style` and the
   two classes play each time an element is *created*, and most lists are created
   again whenever anything in them changes, some every second. So none of them may be on rebuilt markup, except a status
   repeat (rule 9). The same happens to anything inside a pane: `renderLayout`
   takes every pane out of the page and puts it back.
3. **Never mark new items in the markup.** Many renders are guarded by comparing
   the new markup with the last one (`#wbSpaces`, `#wbInstances`, `#wbGroups`,
   `#wbTabs`, the chat log). A one-time class makes that comparison differ twice,
   once when it is added and once when it is removed, and plays again when
   anything else in the row changes in between. `M.update` compares keys instead
   and animates the finished nodes with the Web Animations API, which adds no
   class, attribute or inline style. `is-born` in `terminal-groups.js` is the one
   old exception (SIDE-07): it also shows a text label for 2.4 s, so it is state,
   not only motion.
4. **The first picture is not a change.** Startup, opening a conversation, going
   to another project, a filter: draw it finished. That is what `scope`, the
   first call and `quiet` are for. Older messages loaded above are not arrivals.
5. **Actions never wait.** State, `hidden`, `close()`, focus, removal from the DOM
   and messages to the main process happen first and at once. No `animationend`,
   `transitionend`, `animation.finished` or timer may decide what happens next.
   An item removed from a list is gone from the page at once and the rest closes
   up. It may leave visibly, as a picture and never as a node: `M.leave`, or
   `leave: true` in `M.update`. No action, focus, count or test may see that
   picture; do not keep the item itself, or a copy of it in the list. A closed `motion-pop` lets clicks through
   immediately and is no longer drawn after 120 ms. Move focus yourself when you
   close something; do not count on the browser doing it.
6. **Repeats must end right.** CSS transitions turn around by themselves.
   `M.update` goes on from where the eye last saw an item. Do not add a class and
   remove it with a timer.
7. **Never resize a terminal during a motion.** Give the layout its final size
   once, then move or fade with `translate` / `opacity`, which do not change what
   `ResizeObserver` sees. Never animate `width`, `height`, `flex`, `inset` or
   `grid-template-*` of anything that contains or sits beside a terminal, never
   `scale` a pane, and do not animate the terminal canvas or its text. A pane in
   which a Korean/Japanese/Chinese composition is open does not move.
   Elsewhere a section that opens or closes may animate its height (`M.height`),
   if no terminal is inside or beside it and nothing measures it: not in the
   sidebar next to the canvas's own width, not in a window that takes its size from
   its content, and in a chat log only together with the code that keeps the
   reader's place.
8. **Only `opacity` and `translate`, plus colours.** Four exceptions, each with one
   job: `clip-path` where a sliding neighbour uncovers something (SIDE-01, SIDE-14,
   SIDE-21), on a pane that grew, opening from its old place while its terminal already
   has the final size, never with a composition open in it (WS-04, WS-07), and for
   light ↔ dark (SET-15), the `inset` of a travelling highlight, the height of a
   section (rule 7), and `scale` on what is pressed. Use the `translate` property,
   not `transform`: many components already use `transform` for their position.
   Pressed icon buttons, buttons and rows sink with `scale: var(--motion-press)`,
   wide ones with `--motion-press-wide`; a disabled one does not. `M.update` knows
   that this is not another place. Nothing else that is measured with
   `getBoundingClientRect` may be scaled. An
   element travelling *down* past the end of a scroll area makes that area longer
   for a moment, so inside a list held at its bottom use `from: 'none'`. Smooth
   scrolling is not used in the chat log; it fights the code that keeps the
   reader's place.
9. **A repeat means something is running.** Kept: spinners (working, loading,
   creating) and pulses (background work, the tray's live dot while something is
   running). They use only `transform` / `opacity`, stop when the work stops, and
   need their own still look under reduced motion (`animation: none` with a
   visible ring or dot). There are no decorative repeats.
10. **No `will-change` left behind.** The browser promotes a running animation by
    itself. The only `will-change` is on the drag ghost, which exists only during
    a drag.
11. **Reduced motion shows the final state at once.** The tokens become 0, the
    helper returns without moving anything, and in the main window
    `styles-workspace-clean.css` also removes every `transition` and `animation`
    with `!important`. Two things outlive that on purpose and must keep doing so:
    the 350 ms hover wait of the project buttons (it prevents wrong clicks) and
    the still highlight of `is-born`. Use tokens and you need no media query,
    except for repeats (rule 9).
12. **The button trap.** `#terminalWorkspace button` sets `transition` with an id in
    its selector. A plain `.wb-x { transition: … }` loses to it, and one that wins
    *replaces* it, so the colour fade is gone. Write
    `#terminalWorkspace .wb-x { transition: var(--motion-colors), opacity var(--motion-fast) var(--motion-ease-out); }`.
13. **One View Transition: light ↔ dark** (`M.spread`, called by `theme.js` only).
    Normally clicks land on its picture of the page while one runs, the focus is
    lost and typing goes nowhere. `M.spread` turns it round: only the *old* look is a
    picture, a circle opens in it, and the page below is the real one. It copies the
    whole window once, terminals included (one frame of about 60-90 ms with six full
    terminals on a large Retina window), so it is not for anything that happens often.
    What the change means (choice, storage, controls, native window) is set before;
    only the look waits for the next frame. Anything that draws with theme colours of
    its own changes in `whitebox:theme-changed`, in the same step as the page;
    controls that show the choice follow `whitebox:theme-chosen`, which comes at once.
14. **What may move although nothing arrives or leaves:**
    - *Selection* counts at once: class, `aria-*`, focus and content are changed in
      the step of the click or key. Only the highlight may travel to the new row, tab
      or section (`M.travel`, 180 ms), and an arrow key held down never waits for it.
    - *Counts and short status words* may fade or roll when the value really changed
      (`M.value`). Never a text that ticks every second (elapsed time, percent while it
      runs) or that streams, and never a sentence.
    - *A list or screen the person has just opened* may arrive one part after the other
      (`M.stagger`: 30 ms apart, 120 ms in all). Not on refresh, startup, a filter, or
      for one more item in a list that is already open.

    Still without any motion: typing and composition, longer texts, terminal output,
    and the keyboard focus ring.

### Who moves the phone chat

The phone draws its conversation with the desktop's `chat-render.js` and
`styles-terminal-chat.css` (as `/chat.css`), but not with `terminal-chat.js`, and
it replaces the whole log on each change.

| File | Owner | May contain |
|---|---|---|
| `styles-terminal-chat.css` | chat-motion | Hover, pressed, colour and status repeats, all with tokens. **No arrival motion**: it would play on every phone redraw. Rules that only make sense on the desktop are scoped to `.is-rich` |
| `chat-render.js` | chat-motion | No motion calls. Its markup is compared exactly by tests, so no new ids or classes on turns and bubbles |
| `terminal-chat.js` | chat-motion | Arrival and expansion on the desktop and in pulled-out windows |
| `phone/phone.js`, `phone/phone.css`, `phone/index.html` | companion-motion | Arrival and expansion on the phone, screens, sheets, its own boxes |

So a status repeat or button colour is written once by chat-motion and reaches
the phone; every arrival is written separately by the owner of the page's script,
and neither script is loaded on the other's page.

## Inventory

Status: **done** works as described. **todo** to be built in phase B. **still**
deliberately without motion, with the reason. Owners: WS = workspace-motion,
CHAT = chat-motion, COMP = companion-motion. "Rebuilt" = written again with
`innerHTML` / `replaceChildren`; "stays" = the node stays in the page.

### Sidebar

| ID | Surface and change | Today | Motion, or why not | Owner | Status |
|---|---|---|---|---|---|
| SIDE-01 | Project opened / closed | Rebuilt; the chevron's `transition` never plays | Panels arrive, uncovered as the projects below slide down; chevron turns. Closing is the same way back: the rows are gone at once, their picture is covered as the rest slides up. The headings and buttons below move along. Closing, the edge that covers the rows runs one frame ahead: what slides is drawn that much earlier than a `clip-path` | WS | done |
| SIDE-02 | Project added | Rebuilt, none | Arrives, later ones and the headings below slide | WS | done |
| SIDE-03 | Project removed | Rebuilt, none | Gone at once, its picture fades, the rest closes up | WS | done |
| SIDE-04 | Projects reordered (drag, Alt+↑/↓) | Rebuilt, none | Slide to the new place; focus stays on the moved one | WS | done |
| SIDE-05 | Search filter, no match | Rebuilt per key | Still: results must follow typing (`quiet`) | WS | still |
| SIDE-06 | Selected project, panel, terminal | Rebuilt, none | The class, `aria-current` and the terminal change in the step of the click. The light behind the terminal's row travels from the old row (180 ms), those of its project and panel come up in place: they are of different sizes and mostly stay | WS | done |
| SIDE-07 | Group made by a split ("그룹이 생겼어요") | `is-born` 1.1 s, label 2.4 s; starts over when the row changes meanwhile | Keep the longer highlight, it announces something the app did. Go on after a rebuild instead of starting over. Reduced: still highlight | WS | done |
| SIDE-08 | Group removed, dissolved, member colours change | Rebuilt, none | Gone at once, its picture fades, the rest closes up; the numbers roll. Member colours just change | WS | done |
| SIDE-09 | Group section appears / goes (first / last group) | `hidden`, in the layout | Arrives with its first group, leaves as a picture; the projects below slide | WS | done |
| SIDE-10 | Group name field opens / closes | Rebuilt, focus moves in | Still: the field is in the place of the name, and typing starts at once | WS | still |
| SIDE-11 | Group "⋯" menu | Rebuilt, none | Arrives; gone at once on closing, its picture fades | WS | done |
| SIDE-12 | "⋯" and trash buttons appear on hover / focus | `opacity`, no transition | Fade, fast | WS | done |
| SIDE-13 | Panel added: "터미널 연결 중…", then its rows; creation failed | Rebuilt, none | Placeholder arrives, uncovered as what is below moves down (SIDE-14); its rows replace it in the same place; failure: gone at once, its picture fades | WS | done |
| SIDE-14 | Terminal row added, removed, moved to another panel, back from its own window | Rebuilt, none | Added arrives; the panel, its project and the list show the new room only as far as what is below has moved down. Moved slides, removed is gone at once and its picture fades | WS | done |
| SIDE-15 | Terminal state mark: working, waiting, to check, failed, none | Rebuilt; spinner starts over each time | Spinner keeps its beat; a new mark fades in | WS | done |
| SIDE-16 | Project's end mark: spinner, dot, count | Rebuilt | Same as SIDE-15; the number rolls when it really changed | WS | done |
| SIDE-17 | Background-work and monitor badges appear / go / count | Rebuilt, none | Badge fades in and leaves as a picture; its number rolls | WS | done |
| SIDE-18 | "확인할 답" row: empty ↔ some | Stays, class; none | Colour, fast; the number rolls | WS | done |
| SIDE-19 | "3일간 안 쓴 세션 정리" row: empty, some, disabled | Stays, class; none | Colour, fast; the number rolls, as does the one of the trash | WS | done |
| SIDE-20 | Project's "새 패널" / trash on hover | `visibility` after 350 ms | Keep the wait, also with reduced motion. No fade: a half-visible button is still a target | WS | done |
| SIDE-21 | Sidebar hidden / shown (button in its header, button in the top row, ⌘K) | Class, grid changes at once | The sidebar and everything beside it slide as one piece, edge to edge (360 ms, glide; judge it at its real speed); showing is the same way back, and a second press turns where it is. The grid settles first, so a terminal gets its final size once. Each pane goes with its left side; its right side is drawn under it on a way of its own, so nothing opens at the end of the window or between two panes, and the buttons there are a picture meanwhile. The browser may draw a clip a frame or two late, so 60 px of the right side lie under the pane. What stands in the middle (new chat) goes half as far. Where a small window gives its message box another width, the box goes with its left side and the rest with its middle. Hidden counts at once: `interactivity: inert`, focus and the button that brings it back, which stands still. The sidebar itself is drawn until it is outside (`display` in the animation), however long it is, and over everything beside it (`z-index`), so no background covers it inside its edge. Not while composing text | WS | done |
| SIDE-22 | "업데이트 있음" badge | `hidden` | Fades in once when it appears, its picture fades when it goes | WS | done |
| SIDE-23 | "새 그룹" and "새 패널" rows while dragging | Class on the root | Still: they are drop targets and must not move under the pointer; their colour as the target fades (DRAG-04) | WS | still |
| SIDE-24 | Counts, names, "↗" own-window mark, tooltips | Text | Still: a name is read, not watched, and changes only when the person renames it. Numbers: SIDE-08, 16-19. The browser draws the tooltips | WS | still |
| SIDE-25 | Search field: focus, typing, the ⌘K hint | At once | Still: typing starts at once and results follow each key (SIDE-05); the browser draws the focus | WS | still |

### Dragging

| ID | Surface and change | Today | Motion, or why not | Owner | Status |
|---|---|---|---|---|---|
| DRAG-01 | Project being dragged dims; insertion line | Class / attribute, none | Source dims, fast. The line jumps: it must be where the drop will land | WS | done |
| DRAG-02 | Small copy of the pane follows the pointer; goes at the window edge; comes back | `transform` per pointer move | Fades in when it appears; follows without easing; gone at once on drop | WS | done |
| DRAG-03 | Half of a pane marked as the drop place; whole screen "원래 자리로" | Attribute removed and set again on **every** pointer move | Fades in, fast. Needs the attribute to be written only when the target changes, or it would start over per move | WS | done |
| DRAG-04 | Sidebar drop places: panel (join), group, new group, new panel | Same | Colour, fast, with the same condition | WS | done |
| DRAG-05 | Dropped: the terminal is in its new place | Rebuilt | Covered by SIDE-04, SIDE-14, WS-05 | WS | done |
| DRAG-06 | Cancelled: Escape, window loses focus | At once | Still: the small copy may hold a picture of the terminal, and cancelling must look cancelled | WS | still |
| DRAG-07 | Divider dragged, moved by keyboard, grid turned | Follows the pointer; the terminal is fitted 80 ms after the last change | Still: direct manipulation, and rule 7 | WS | still |

### Main area

| ID | Surface and change | Today | Motion, or why not | Owner | Status |
|---|---|---|---|---|---|
| WS-01 | Empty screens: no terminal, none shown | Rebuilt by `renderLayout` | When the screen becomes empty its picture, words and button come one after the other, not on later renders | WS | done |
| WS-02 | "패널 생성 중…" | Pulse | The parts come once, one after the other; pulse stays (status) | WS | done |
| WS-03 | Terminal added beside another (split) | None | New pane fades in from the side it was added; the others take their final size once | WS | done |
| WS-04 | Pane hidden, trashed, pulled out | None | Gone at once, without a picture: a terminal is never pictured. The rest takes its final size in the same step, once; a pane that grew opens from its old place to the new one (`clip-path`, slow). A pane that keeps its size slides (WS-05) | WS | done |
| WS-05 | Panes change place (drag, arrange, back from a window) | None | Slide to the new place at the final size; one that grew around its old place opens (WS-04), any other size is simply there. Places count from the corner of `#wbCanvas`, so the canvas may move as a whole. Not while composing text or holding a divider | WS | done |
| WS-06 | Another terminal, group or project shown | None | Panes that were not on screen fade in, fast; ready for typing at once | WS | done |
| WS-07 | "넓게 보기" and back | None | The wide pane opens from its old place (WS-04) while the canvas goes with the sidebar (SIDE-21, the same length and curve), and its buttons go as a picture from their old place to the new one; its terminal takes its final size once (rule 7). Back: the panes are arranged first, then all of them slide with the sidebar, touching it and the end of the window, and the others fade in on the way | WS | done |
| WS-08 | Selected pane: ring and header colour | Stays, class; none | Colour, fast | WS | done |
| WS-09 | Pane title, tokens, project name, header buttons shown / hidden | Text, `hidden` | Still: titles and tokens change by themselves while a program works, and buttons must not move under the pointer | WS | still |
| WS-10 | Pane state mark | Written again when any header value changes, so the spinner starts over | Spinner keeps its beat; a new mark fades in | WS | done |
| WS-11 | "시작 중…" over a pane | Removed when connected | The terminal is there at once, the words over it fade out as a picture | WS | done |
| WS-12 | Connection failed + "다시 연결" | Rebuilt, none | Fades in | WS | done |
| WS-13 | Shell connection lost / back | Footer text; panes are mounted again | The words in the footer roll when they change; the panes keep their place | WS | done |
| WS-14 | Footer: selected terminal and state | Rebuilt when changed | Spinner keeps its beat; a new state mark of the same terminal fades in; the title just changes | WS | done |
| WS-15 | Error banner: appears, other message, dismissed, resolved | `hidden`, in the layout above the terminals; the same failure is reported again every second | Fades in for a new message only. Its space is given back at once, so the terminals resize once; its picture fades out over them | WS | done |
| WS-16 | "협업 연결 확인 필요" line | `hidden`, mostly gone again in the same refresh | Still: the next successful refresh, mostly within a second, removes it; it would only flicker | WS | still |
| WS-17 | Terminal tab strip (`#wbTabs`) | Always `hidden` | Still: never shown | WS | still |
| WS-18 | Path in the top row: panel colour, names | Stays | Colour, fast; the names come up when another terminal, group or project is shown, not when a title changes | WS | done |
| WS-19 | Light ↔ dark | The page and the terminals change at once, but every button fades its colours: for a moment button text is unreadable on the new background | See SET-15: page, terminals and buttons change in one step, under the spreading circle | WS | done |
| WS-20 | Divider hover / focus | None | Colour, fast | WS | done |
| WS-21 | "휴대폰에서 보는 중" label on a terminal | `::after` on the terminal's own element | Still: the element is taken out and put back with each render, so any CSS arrival would play again (rule 2) | WS | still |
| WS-22 | Terminal text, cursor, IME text, scrollbar | Engine; the cursor blinks | Still: rule 7, no motion inside the canvas. Scrollbar colour is the engine's own | WS | still |
| WS-23 | Startup, reload, window resize, narrow layouts | At once | Still: rule 4 | WS | still |
| WS-24 | New chat: the first message is sent and its terminal opens | The start screen was hidden at once and the canvas was empty for up to 0.3 s | The box stays where it is, out of use, and the message comes out of it. When the chat is there, both go on to their places in it (`translate`, slow) and its header and border fade in. Starting the app's first terminal keeps the page busy, so this picture waits for frames to come again, 0.6 s at most; sending, state and focus wait for nothing. The box takes its new width at once. Not started: the box is usable again with the words in it | WS | done |
| WS-25 | First-run choice between chat and terminal | Rebuilt | The app's first picture stands still (rule 4). Chosen: it is gone at once, its picture fades, and the parts of the next screen come one after the other | WS | done |
| WS-26 | New-chat start screen opens | Stays, put into the canvas | Its parts come one after the other, once; asked for again it stays as it is | WS | done |
| WS-27 | Start screen: Claude ↔ Codex | Stays | The light behind the chosen one slides, base; a control that only the other one has fades in, one it lacks is gone at once | WS | done |

### Dialogs, menus, popovers

| ID | Surface and change | Today | Motion, or why not | Owner | Status |
|---|---|---|---|---|---|
| DLG-01 | "패널 분리 · 화면 배치" | Stays, `showModal` | `motion-pop`, backdrop fades | WS | done |
| DLG-02 | "프로젝트를 목록에서 삭제할까요?" | Same | Same | WS | done |
| DLG-03 | "3일 넘게 안 쓴 터미널…" | Same | `motion-pop`, its rows come one after the other | WS | done |
| DLG-04 | "휴지통을 비울까요?" and "인스턴스를 영구 삭제할까요?" (over the trash) | Same | Same | WS | done |
| DLG-05 | "확인할 답" list opens / closes | Stays, `dialog.show()` | `motion-pop`, no backdrop; its rows come one after the other | WS | done |
| DLG-06 | Its items: loading → text, one answered, empty | Rebuilt about every second, no comparison | Write only when it differs; removed is gone at once, its picture fades, the rest closes up. The text of an answer just appears: it is there to be read | WS | done |
| DLG-07 | Background-work popover opens / closes | Stays, `hidden` | `motion-pop` | WS | done |
| DLG-08 | Its rows: work added, ended, elapsed time | Rebuilt every second | Added arrives, ended leaves a picture; the number in the heading rolls; time just changes | WS | done |
| DLG-09 | Panel colour picker | Stays, `hidden`; measured before it is placed | `motion-pop` | WS | done |
| DLG-10 | Panel colour changed | Pane stays, sidebar rebuilt | Pane border and header: colour, fast. Sidebar: at once: each row draws its line in that colour with its own `::before` and `::after`, and the rows are written again | WS | done |
| DLG-11 | Native menus, select lists, colour well, folder dialog, tooltips | System | Still: drawn by the system | WS | still |
| DLG-12 | Fields in "화면 배치" and the chosen colour in the picker | System lists; the picker closes with the choice | Still: the lists are the system's, and the picker is gone before a mark could move. Its buttons sink (BTN-02) | WS | still |

### Settings and trash

| ID | Surface and change | Today | Motion, or why not | Owner | Status |
|---|---|---|---|---|---|
| SET-01 | Settings open / close | Stays, `showModal` | `motion-pop`, backdrop fades. The words and icons of its buttons come with it: the button component's own entrance is off here, it left them empty for a moment each time | WS | done |
| SET-02 | Another section | `hidden`, in the layout | The parts of the new section come one after the other. The old one is gone at once: two texts in one place could not be read | WS | done |
| SET-03 | Current section, hovered section | Stays | The light travels to the pressed section (180 ms); hover is colour | WS | done |
| SET-04 | Theme choice | affectUI sliding pill, 160-220 ms | Keep the component's own motion: the pill slides, also while the new look spreads (SET-15) | CHAT | done |
| SET-05 | Switches: request notifications, open on the phone | Knob jumps | Knob slides, fast. The phone switch is rebuilt, so it plays from the change | WS | done |
| SET-06 | Font size and font preview; step buttons disabled | At once | Still: the size is what is being judged, and sizes in between cannot be chosen. The step buttons sink and fade when disabled | WS | still |
| SET-07 | "설정이 적용되었습니다." | Text | Fades in per change | WS | done |
| SET-08 | Update: status text, last check | Text | The status word rolls when it changes; versions and the time of the last check just change | WS | done |
| SET-09 | Update: buttons, error, notes appear | `hidden` | Fade in once when they appear, leave as a picture | WS | done |
| SET-10 | Update download progress | Native bar | The bar fades in and leaves as a picture. Its value: still, it shows the real progress | WS | done |
| SET-11 | Phone page: state, address and QR, connected phones, notices | Rebuilt every 5 s, no comparison; an opened "SSH" part closes by itself | Write only when it differs (this also keeps "SSH" open). Its parts (address and QR, phones, notices) arrive, leave as pictures and make room for each other | WS | done |
| SET-12 | "복사" → "복사됨" / "복사 못 함"; "알림 끄기" disabled | Text 1.5 s | The word rolls, both ways; disabled is colour | WS | done |
| SET-13 | "SSH로 연결하기", "이번 버전의 변경 사항" opened | Native `<details>` | Opens and closes its height; content fades in, and out as a picture (`M.details` with `grow`) | WS | done |
| SET-14 | Notification status and hook problems | Text | Still: whole sentences to be read (rule 14) | WS | still |
| SET-15 | Light ↔ dark: pressed here, or changed by the system or another window | Every colour at once | The new look spreads as a circle from the press (keyboard: from the control; otherwise from the middle of the window), over open dialogs and terminals. The choice counts at once and the page goes on working; pressed again midway the circle turns round (`M.spread`, rule 13) | WS | done |
| SET-16 | Language or screen font changed | All texts at once | Still: every text is written again and takes another width; a fade of the whole window would only delay reading | WS | still |
| SET-17 | Fixed parts: AI connection card, shortcuts, versions | Nothing changes | Come with their section (SET-02) | WS | done |
| TRASH-01 | Trash opens / closes | Stays, `showModal` | `motion-pop`, backdrop fades; its rows come one after the other | WS | done |
| TRASH-02 | One removed or restored, all removed | Rebuilt, no comparison | Gone at once, its picture fades, the rest closes up | WS | done |
| TRASH-03 | "복원 중…", not restorable, buttons disabled | Rebuilt | The word on the button rolls ("복원 중…" and back); disabled look at once, because the list is written again | WS | done |
| TRASH-04 | Notice: progress, result, failure | Text | Fades in when it appears; "삭제 중 3/9" just changes | WS | done |
| TRASH-05 | "휴지통이 비어 있습니다." | Rebuilt | Fades in when the last one goes | WS | done |
| TRASH-06 | "보관된 글과 분석 보기" and the parts inside opened | Native `<details>` | As SET-13 | WS | done |
| BTN-01 | Every workspace button: hover | Colour, fast | Keep | WS | done |
| BTN-02 | Pressed | None | Every workspace button sinks (`--motion-press`), rows and other wide ones less (`--motion-press-wide`); a disabled one does not. The chat has its own | WS | done |
| BTN-03 | Disabled ↔ enabled | At once | Fade, fast, on buttons that stay in the page | WS | done |
| BTN-04 | Keyboard focus ring | At once | Still: the focus must be where the key put it, without delay (rule 14) | WS | still |

### Chat and results

| ID | Surface and change | Today | Motion, or why not | Owner | Status |
|---|---|---|---|---|---|
| CHAT-01 | Terminal ↔ chat in a pane | Stays, `hidden` | Chat fades in over the terminal when the person switches; back, its picture fades over the terminal, which takes keys and clicks at once. A chat shown for another reason (a start, a panel switch) is just there. The terminal is not resized | CHAT | done |
| CHAT-02 | Top "터미널 / 채팅" switch: chosen, mixed, disabled | affectUI sliding pill, 160-220 ms | Keep the component's own motion | CHAT | done |
| CHAT-03 | Pane's chat button appears, pressed | `hidden`, colour | Colour; appears at once (WS-09) | CHAT | done |
| CHAT-04 | Conversation opened: loading, then the log | First paint | Still: rule 4 | CHAT | still |
| CHAT-05 | Empty, no log found, read failed | Row replaces the log | Text fades in once when it replaces another picture, and leaves as a picture. The log in place of "loading" fades in as one, not row by row | CHAT | done |
| CHAT-06 | New message, note, answer, event line, divider | The whole live turn is replaced on each change | `showChanges` in `terminal-chat.js`: `M.arrivals` with row ids. At the bottom of a full log the conversation glides up and the new row fades in with it; in a short log the row rises a little. No glide while the reader is higher up, holds, scrolls or selects in the log. The first row of an answer brings the whole AI bubble. Nothing counts as new before the first read after the log is shown (again), nor a row dated more than a minute before the last picture (a resumed conversation). A row replaced while it moves goes on from there | CHAT | done |
| CHAT-07 | Streamed text grows; note becomes answer | Replaced | Still: text | CHAT | still |
| CHAT-08 | Tool row appears, joins a group, count grows | Replaced | New row as CHAT-06, also inside an opened group; a merge is not an arrival. The group's count changes with a small fade (`M.value`) | CHAT | done |
| CHAT-09 | Tool / thinking / summary row opened, closed | Replaced; the chevron's `transition` never plays | On the person's press only: the row's height opens and closes (`room`, not `M.height`: the row is held in place while the log is redrawn), the content fades in, a group's rows 30 ms apart, the closed content leaves as a picture, the chevron turns (helper, not CSS: the row is a new element). Something closed out of sight or too big for a picture gives its space back at once | CHAT | done |
| CHAT-10 | Tool detail loading, loaded, failed | Replaced | The row grows to the result and the result fades in; the input is the same text made whole, so it is still. When it comes while the row is opening, it is part of that. The failed text is not seen today: a failed read starts again at once | CHAT | done |
| CHAT-11 | Older rows: button, loading, failed, start of conversation | All rows replaced | The older rows fade in above; the reader's place does not move, so no glide and no height. The button's words just change | CHAT | done |
| CHAT-12 | Working line: appears, seconds, goes | Spinner; starts over each second | Arrives once as CHAT-06; `M.keepBeat`; another kind of work changes with a small fade, the seconds just change; leaves as a picture | CHAT | done |
| CHAT-13 | Background-work card | Slow pulse; starts over | Arrives once as CHAT-06, a further job's line fades in; `M.keepBeat`; leaves as a picture | CHAT | done |
| CHAT-14 | Sent message: queued, sending, sent, cancelling, failed, held elsewhere | Bubble replaced | Bubble arrives once on send, also one typed elsewhere that the AI holds. The status word changes with a small fade; a failed bubble becomes solid; a cancelled one leaves as a picture. The failed bubble has no visible border (its width is 0), so there is no colour to fade | CHAT | done |
| CHAT-15 | Sent bubble becomes the logged message | Replaced, no shared id | Stays where it is and becomes solid (opacity only): it is the same message, so it must not arrive twice | CHAT | done |
| CHAT-16 | Question / approval card: appears, another question, answered | Stays, `hidden`; content rebuilt | Card arrives when it opens and the log glides to make room; another question: the old contents leave as a picture, the new ones fade in; a pick, a tick or a moving screen is the same question; answered, it leaves as a picture. The buttons are never those of an earlier question | CHAT | done |
| CHAT-17 | Choice picked, multi-select, buttons disabled | Rebuilt | Buttons sink when pressed. The choice itself is still: it counts at once, and the card is rebuilt with it | CHAT | done |
| CHAT-18 | Slash menu opens, closes | Stays, `hidden`; rebuilt per key | `motion-pop` on the box; the arrow keys move the choice at once and the highlight travels to it (`M.travel`); a list changed by typing is still. The rows stay in the closed box, so it does not shrink while it fades | CHAT | done |
| CHAT-19 | Model, reasoning and speed buttons: words, hidden, waiting, switch | Stays, colour | Colour, fast; another model name changes with a small fade; a switch slides, fast; a change on the way spins (status). Their menus, and the folder menu of the start screen, come in from the side of the button; closed, they are gone at once for keys, clicks and focus and leave a picture | CHAT | done |
| CHAT-20 | Attachment added, thumbnail ready, removed | Rebuilt each time | Added fades in, removed leaves as a picture, the rest closes up (`M.update`, `data-chat-unattach`) | CHAT | done |
| CHAT-21 | File dragged over the chat | Stays, `hidden` | `motion-fade` | CHAT | done |
| CHAT-22 | Composer: focus ring | Shadow, fast | Keep | CHAT | done |
| CHAT-23 | Composer grows, suggestion, draft moves between views | At once | Still: it follows typing | CHAT | still |
| CHAT-24 | Send, stop, "멈추고 보내기" buttons: shown, saving, disabled | Colour | Colour, pressed; saving and disabled dim, fast; the stop button fades in when work starts and leaves as a picture | CHAT | done |
| CHAT-25 | Copied | Colour | Keep; the mark fades with the button's colours, pressed sinks, on the phone and in a pulled-out window too | CHAT | done |
| CHAT-26 | Time and copy row on hover | Opacity, fast | Keep | CHAT | done |
| CHAT-27 | Usage gauges | Bars rebuilt | The bars stay in the page and go to the new width and colour, slow; the percent changes with a small fade. Only when the value is another one | CHAT | done |
| CHAT-28 | Errors: too long, attachment limit, queue full | Shown in the banner | WS-15 in the main window. In a pulled-out window they reach only the console today | CHAT | done |
| CHAT-29 | Jump to the latest message | There is no such button | Still: adding one would be a new feature | CHAT | still |
| CHAT-30 | Copy button and time come under a finished answer | Replaced | Fade in once, only under an answer that was already there | CHAT | done |
| CHAT-31 | Messages arrive below a reader who is higher up | The log jumped by their height | Still: the first row in sight stays where it is. A fix of the scroll place, not a motion | CHAT | still |
| RES-01 | Archived answers and analysis (inside the trash) | Drawn once | Still: static. Its `<details>`: TRASH-06 | CHAT | still |

### Notification popup

The window is as large as the card and is closed by the main process at once,
without telling the page. The card's height is measured with `scrollHeight` and
`getBoundingClientRect`, and each new height moves the whole stack of popups.
So: no `scale` above 1, nothing travelling down, no animated height.

| ID | Surface and change | Today | Motion, or why not | Owner | Status |
|---|---|---|---|---|---|
| POP-01 | Card appears | 180 ms, once per window, on the loading state | Kept, once per window: fade and a 6 px rise (`translate`; the old `scale` made the measured height short while it played). Running when the window shows | COMP | done |
| POP-02 | Loading → request | Rebuilt | Content fades in, fast | COMP | done |
| POP-03 | Same request, new content | Rebuilt | New words fade in; a new revision that reads the same does not | COMP | done |
| POP-04 | Next / previous question | `hidden`, in the layout | New page comes from its side (next from the right, previous from the left), its number and a newly shown send button fade; old one goes at once | COMP | done |
| POP-05 | Option picked, "기타" field | Native, `hidden` | Colour, fast; field fades in and leaves a fading picture. In a single-choice question the picked highlight travels from the choice before (`M.travel`); picking several just colours | COMP | done |
| POP-06 | Sending | Disabled, dimmed | Buttons dim and come back, fast (native inputs dim at once) | COMP | done |
| POP-07 | Failed, already answered, required answer missing | Text, written twice per failure | Fades in when the text is new | COMP | done |
| POP-08 | Answered, dismissed, expired, answered elsewhere: the card goes | Window closed at once | Still: the main process closes the window before the page is told, so there is no page left to draw on | COMP | still |
| POP-09 | Other popups move up or down | Native windows jump | Still: the main process moves the windows; the page cannot see it | COMP | still |
| POP-10 | Buttons: hover, pressed, focus | None | Colour, fast; pressed sinks slightly (`--motion-press`, wide ones `--motion-press-wide`) | COMP | done |
| POP-11 | Page could not load, bridge missing | Text | Still: the page is broken then; one line of text that must simply be readable | COMP | still |
| POP-12 | Light ↔ dark | At once | Still: the popup follows the computer's appearance only (CSS media query). No control is pressed, and by the time the page hears of it the new colours are already drawn, so there is nothing to spread from | COMP | still |
| POP-13 | Choices and buttons of a request that arrives | With the content | Still: no stagger, the person did not open it and an answer may be waiting | COMP | still |

### Tray popover

One window is reused. The main process hides it first and tells the page after.

| ID | Surface and change | Today | Motion, or why not | Owner | Status |
|---|---|---|---|---|---|
| TRAY-01 | Opens | Opacity 180 ms, position 240 ms | Keep opacity and position (now `translate` only, no `scale`); the height reported is `offsetHeight`. The very first opening after start is drawn while still hidden, as before | COMP | done |
| TRAY-02 | Closes | Hidden at once | Still: the main process hides the window before the page knows | COMP | still |
| TRAY-03 | Recent rows: new, gone, reordered, "외 N개" | Rebuilt on every refresh | `M.update` with `item.id`, scope per opening: new rows fade, moved rows slide, gone ones go at once. "외 N개" just changes. In the first frames a new row and the one it pushes down lie over each other a little; left so on purpose: the timing is in `M.update`, shared with the phone and the sidebar, and it is over in about 60 ms | COMP | done |
| TRAY-04 | Counts, summary, times, notes | Text | The counts and the summary roll when they really change while the popover is open (`M.value`). Notes and relative times (time passing) are still | COMP | done |
| TRAY-05 | Recent section empty ↔ filled | `hidden`, in the layout | Fades in while the popover is open | COMP | done |
| TRAY-06 | Quit confirmation opens / closes | `hidden`, in the layout; the window follows its height | Rises into its final height; closes at once: the window shrinks at once, so a leaving picture would be cut off | COMP | done |
| TRAY-07 | Live dot | Slow pulse, also with nothing running | Only while something runs (rule 9) | COMP | done |
| TRAY-08 | Rows and buttons: hover, pressed | Colour, `scale(.97)`, fast | Keep on the buttons; rows and "외 N개" also sink when pressed | COMP | done |
| TRAY-09 | Language, theme | At once | Still: the main process sends them with the state before the popover is shown. A change while it is open reaches it only with the next state, and it has no pressed control | COMP | still |
| TRAY-10 | Sections and rows as the popover opens | With the card | Small stagger once for each opening (`M.stagger`); a refresh plays nothing | COMP | done |
| TRAY-11 | A recent row leaves | Gone at once | Leaving picture while the rest closes up (`leave: true`); the last row takes its section along | COMP | done |
| TRAY-12 | Recent section empties, "quit" hint and tags change words | At once | Still: the window shrinks with the section; the words change with their rows | COMP | still |

### Pulled-out terminal window

| ID | Surface and change | Today | Motion, or why not | Owner | Status |
|---|---|---|---|---|---|
| DET-01 | Window opens, is raised, closes, goes back | Native window | Still: the system draws the window's own opening and closing | COMP | still |
| DET-02 | Picture of the terminal while tearing off, then the live terminal | Picture hidden after two frames | Still: a cross-fade would show two different texts | COMP | still |
| DET-03 | Terminal gone, not running | Note, `hidden` | Fades in once | COMP | done |
| DET-04 | Title and panel colour | Text, colour | Panel colour: colour, fast. A changed title fades in | COMP | done |
| DET-05 | Pin on / off, chat button, hover | None | Colour, fast; pressed sinks; the pin turns into place at the press; the chat switch fades in when it appears | COMP | done |
| DET-06 | Header being dragged | Class | Still: the window follows the pointer itself | COMP | still |
| DET-07 | Terminal ↔ chat, and the chat itself | Desktop chat code | As CHAT-01 to CHAT-31: the same `terminal-chat.js` | CHAT | done |
| DET-08 | Reconnecting, chat errors | Screen reader / console only | Still: nothing is drawn (screen reader and console only) | COMP | still |
| DET-09 | Light ↔ dark, changed in the main window or by the computer | At once | The shared spread (theme.js) from the middle of the window, terminal colours in the same step; a hidden window has the new look at once. Checked in a real pulled-out window | COMP | done |

### Phone

Every change replaces whole lists, every 1.5 s (chat) or 3 s (list).

| ID | Surface and change | Today | Motion, or why not | Owner | Status |
|---|---|---|---|---|---|
| PHONE-01 | List → chat, chat → list, opened from a notification | `hidden` swap | New screen fades in from the side it belongs to; old one goes at once; typing and Back work at once. Safari's own back swipe adds its own motion | COMP | done |
| PHONE-02 | First load of the list | Empty, then filled | Small stagger once, when the page is opened | COMP | done |
| PHONE-03 | Terminals, panels, projects: new, gone, other order | Rebuilt every 3 s | `M.update` with `data-surface`, `data-panel`, `data-project`; a new scope for each visit, so what changed while away is not played | COMP | done |
| PHONE-04 | Terminal state chip and mark | Rebuilt | A new state fades in | COMP | done |
| PHONE-05 | Summary bar | Stays, class | Colour, fast; its counts roll when they change while the list is shown | COMP | done |
| PHONE-06 | Computer not ready, offline, back | Notice, `hidden` | Fades in for a new message | COMP | done |
| PHONE-07 | "+ 새 세션" choice opens, creating, failed | Rebuilt | The choice arrives and the rest slides; creating dims at once; a failure is the notice (PHONE-06) | COMP | done |
| PHONE-08 | Computers bar: online, offline, unknown | Rebuilt every 30 s | A computer that appears fades in, and one whose state changes fades its new words in; a rebuild that says the same plays nothing | COMP | done |
| PHONE-09 | Install button and hint, notification button and refusals | `hidden`, text | Fade in once | COMP | done |
| PHONE-10 | Conversation opened: loading, session starting, empty, error | Rebuilt | Loading takes its place at once; what was read fades in over it, once per showing; an error fades in | COMP | done |
| PHONE-11 | New message, tool row, working line, background card | Whole log replaced | Turn rows come from their side (yours from the right, the AI's from the left) by message id and place; `M.keepBeat`; the working line and background card fade in once. More than six at once (the phone slept) are drawn finished. A redraw in the middle of a fade goes on with the new element, never over (also PHONE-12, PHONE-14) | COMP | done |
| PHONE-12 | Tool row opened / closed | Whole log replaced | Content fades in on the person's tap and the chevron turns. What is read after the tap joins the same fade. The rows of an opened group come one after the other. No height: the log measures itself to keep the reader's place | COMP | done |
| PHONE-13 | Older rows | Whole log replaced, place kept | Still: they are added above, outside the screen, while the person scrolls; a fade would flicker under the finger | COMP | still |
| PHONE-14 | Sent message: queued, sending, sent, failed, becomes logged | Rebuilt | The sent bubble fades in once, not again when it becomes the logged message; a failed border colour fades in | COMP | done |
| PHONE-15 | Question box, stop confirmation | Stays, `hidden`; content rebuilt | Arrive when they open, the question box also for another question; leave at once. Screen text changing is not another question | COMP | done |
| PHONE-16 | Answer picked, keys disabled | Rebuilt | With several questions the picked answer's highlight travels inside its question (`M.travel`); a single answer is sent and coloured at once; buttons sink when pressed | COMP | done |
| PHONE-17 | AI off, upload progress, short messages (`#off`) | Text, `hidden` | Fades in when it appears | COMP | done |
| PHONE-18 | Attachments | Rebuilt per file and per thumbnail | Added arrives, the rest closes up (`M.update`, `data-unattach`) | COMP | done |
| PHONE-19 | Slash menu | Stays, `hidden` | `motion-pop` on the box; it fades out with its rows still in it, as on the desktop. A closing box lets taps through and takes no keys | COMP | done |
| PHONE-20 | Buttons, rows: pressed | Colour swap | Pressed shows at once and fades back, fast, also on the buttons `/chat.css` styles; no hover-only motion | COMP | done |
| PHONE-21 | Text box grows, on-screen keyboard, scrolling | At once | Still: it follows typing, the finger and the keyboard | COMP | still |
| PHONE-22 | Model chip, header dot, stop button | Class, `hidden` | Colour, fast; the chip, stop and "stop and send" buttons fade in when they appear, a changed model name fades; the header dot beats while the AI works | COMP | done |
| PHONE-23 | Light ↔ dark | None | Still: the phone page is dark only (`color-scheme: dark`), it never changes | COMP | still |
| PHONE-24 | Removed rows, files, notices, question box and stop confirmation | Gone at once | Leaving picture while the real node is gone at once (`M.leave`, `leave: true`); a browser that cannot make one just drops it | COMP | done |
| PHONE-25 | Counts: "n개 일하는 중", summary | Text | Roll on a real change. Minutes passing: still | COMP | done |
| PHONE-26 | "+ 새 세션" choice buttons | With the row | Small stagger; closed, a leaving picture | COMP | done |
| PHONE-27 | Composer off ↔ on, "Copied" mark, computer chips pressed, notify button words | At once | Fade, fast | COMP | done |
| PHONE-28 | Composer changing to two rows while the AI works | At once | Still: the text box is under the finger; it must not move while being aimed at | COMP | still |

### Not a surface

| ID | What | Why | Owner | Status |
|---|---|---|---|---|
| REC-01 | `brand-profile-recovery.html` | Empty page in a window that is never shown; its CSP allows no style | COMP | still |
| OLD-01 | Styles without markup: `.wb-review*` column, `#wbReviewAuto`, `.wb-tabbar`, `.wb-panel-actions`, `.wb-panel-toggle`, `.wb-panel-frame`, `[data-placement="above"]` in the tray | Nothing creates them. Their lengths use the tokens, nothing else is done | WS | still |
