# Agent Quota

A small sidebar panel that shows how much of each AI plan you have used, so you can see who still has room before handing out work. Each service gets two rings, or a balance. Under them is a seven-day trend for the one you pick. Only services set up on your computer appear.

![Agent Quota](preview.png)

## What you see

- **Header**, 24px: a fold arrow, "Quota", and at the right "Most room: Codex", the service whose fullest limit is lowest. Next to it, a 20px button that switches between circles and bars; its icon and tooltip name the other view ("Show bars", "Show circles"). Hidden while folded.
- **One cell per service**, 92px tall, at least 80px wide, wrapping to more rows. A 50px double ring with the service's icon: outside the longer window (usually the week), inside the 5-hour one. Below it "5h 31%" and "wk 52%", 11px. A pay-as-you-go service has a thin circle and its balance, such as "$12.40".
- **As bars**, one service per row instead: its icon and name (and balance), then a 16px line per limit: "5h", a 4px bar of what is used, "31%". Same colors, click and hover as the cells.
- **Trend**, 74px: "Claude, weekly limit, last 7 days", when it resets, and a 40px line with a light fill from 0 to 100%. It says "The trend starts after 30 minutes" until there is something to draw.
- **Colab GPUs**: with Colab picked, a table above the trend: each GPU, its memory, and about how many hours the balance buys. The rates are user reports kept in `COLAB_GPUS` in `model.js`; Google publishes none.
- **Narrow sidebar** (under 130px): one 28px ring per service, no text, in either view.

Colors come from the theme: `accent`, `working` from 70% used, `blocked` from 90% and for balances under 1.

## How it behaves

- Click a service to see its trend. The choice is remembered, and so is circles or bars.
- Move over the trend to read a past value. Hover a service for the full text.
- Click "Quota" to fold it to its header.
- In a layout, the block takes the height of its content.
- "0%?" is a window that has reset since the last reading. A faded ring is an old reading. "Could not refresh" shows the reason on hover.
- It asks for numbers once a minute while the window is visible. Services are contacted at most every 5 minutes.

## Built from

- `mods/agent-quota/main.js` draws, `model.js` works out what to show (no imports, so Node can test it).
- `collect.py` prints the data and keeps the history. `agent_quota.py` is the agent-quota-statusline component, unchanged; it reads each service.
- From `herdr`: `exec`, `theme`, `layout`, `settings`, `window`, `props`, `readTextFile`, `run("layout.resize")`. Icons and arrows are Herdr's own.
- **It runs programs and uses the network.** It runs `python3`, `agy usage --json`, `grok usage --json` and `colab usage` (the [Colab CLI](https://github.com/googlecolab/google-colab-cli), signed in), and reads Codex's logs in `~/.codex/sessions`. MiniMax, DeepSeek, Kimi and OpenRouter are asked over HTTPS when their API key is in the environment; each key goes only to its own provider. It saves percentages, balances and times in `~/.cache/agent-quota`.
- `AGENT_QUOTA_HIDE=grok,kimi` leaves services out.

Add this block to a sidebar column of a personal layout, best in one with `"resizable": false`:

```json
{ "id": "quota", "type": "block", "content": { "mod": "agent-quota" }, "size": { "px": 198 } }
```

To keep it at the bottom of a right-hand panel, make that panel a `column` that keeps the panel's `id` and `size`, with the panel's own block (a new `id`, `"size": { "weight": 1 }`) and then this block. It hides with the panel.

Or open it as a tab: "Agent Quota" in the command palette.

**Claude** gives its limits only to the status line. Add this to your status line script, after it has read its input into `$input`:

```sh
printf '%s' "$input" | python3 ~/.config/herdr-app/mods/agent-quota/collect.py --claude >/dev/null 2>&1 &
```

## Watch out

- `herdr-app shot` of a window that is not being drawn shows one frame behind. After a size change, take two.
- Herdr may not notice edits when `mods/agent-quota` is a symlink. Recreate the link to reload it.
- The panel paints no background. Give the block a `background` that matches the sidebar.
- One arc cannot be a full circle: draw it in two halves.
- An idle Claude session reports old numbers. Within one window, keep the highest.
- Needs Python 3.8 or later. Tried on macOS only.
- `"props": { "sample": "/path/data.json" }` shows a file instead of real usage, for screenshots.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/agent-quota` passes.
- The numbers match `agy usage`, `grok usage` and Claude Code's `/usage`.
- With the sidebar at 44px, only the small rings show.
