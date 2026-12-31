# Agent Quota for Herdr

A sidebar panel for the [Herdr app](https://herdr.dev) that shows how much of each AI plan you have used, so you can see who still has room before handing out work.

![Agent Quota with all nine services, as circles and as bars with the Colab GPU table, sample data](preview.png)

*Sample data. Only services set up on your computer appear.*

- Two rings per service: the week outside, 5 hours inside. Pay-as-you-go services show their balance.
- Prefer bars? The button at the right of the header switches between circles and bars, and your choice is remembered.
- A seven-day trend for the service you click.
- Claude, Codex, Gemini, Grok, MiniMax, DeepSeek, Kimi, OpenRouter and Google Colab (compute units left).

## Install

Ask an agent inside Herdr: "Add the mod from github.com/guscanales/herdr-agent-quota to my sidebar."

Or by hand:

1. Copy `mods/agent-quota` to `~/.config/herdr-app/mods/`.
2. Run `herdr-app check ~/.config/herdr-app/mods/agent-quota`.
3. Open "Agent Quota" from the command palette, or add it to your sidebar with the layout block in [RECIPE.md](RECIPE.md).
4. For Claude's limits, add the status line command from [RECIPE.md](RECIPE.md).

Needs Python 3.8 or later. Tried on macOS only. MiniMax, DeepSeek, Kimi and OpenRouter follow their documentation but have not been tried with a real account.

## What it runs and sends

It runs `python3`, `agy usage --json`, `grok usage --json` and `colab usage`, and reads Codex's local logs. For MiniMax, DeepSeek, Kimi and OpenRouter it uses the API key in your environment, sent only to that provider over HTTPS. It saves percentages, balances and times in `~/.cache/agent-quota`, and nothing else. `AGENT_QUOTA_HIDE=grok,kimi` leaves services out.

## Tests

```sh
python3 tests/test_collect.py
node --test tests/test_model.mjs
```

MIT license.
