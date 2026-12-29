# claudestair

**The right Claude model and effort for every prompt, chosen for you.**

**Quota-friendly:** easy prompts stop using up your big-model quota.

*[Türkçe](README-tr.md)*

claudestair is a mod for [Claude Code](https://code.claude.com/docs). It works in the terminal and in the Code tab of Claude Desktop.

"Thanks!" does not need the same model as "compare these three database designs for our growth plan". Still, most people pick one model and leave it there. Then easy prompts cost too much, or hard ones get too little thought. claudestair reads each prompt first and sends it to the lowest step of the stair that should do the job.

```text
> what does http 409 mean
  middle model · low · short factual question

> explain how login works in this project
  middle model · medium · explaining existing code

> weigh the risks of splitting our database per region
  strong model · high · careful analysis with trade-offs

> add pagination to the user list and write tests
  Coding work, your own model from the menu does it
```

*The lines above are illustrations. The reason is written by the classifier, so yours will differ. The real line shows the name and version of the model.*

> This is a community project. It is not made by or affiliated with Anthropic.

## Coding work stays yours

Prompts that write, change, fix or review code are **not** routed. The model and effort from the menu do them. claudestair routes everything else: chat, questions, explanations, research, writing, translation and commands.

If you want coding work routed too, type `/claudestair code on`. We tested that only on small tasks, see [Does it work?](#does-it-work) A model you ask for by name or pin also does coding work.

## Quota-friendly

Your Claude usage limit goes further when small jobs run on small models. claudestair is built around that:

- **It starts low.** Every prompt goes to the lowest step and lowest effort that should be enough. The smallest model is left out, see [below](#how-it-works). The big models are kept for work that needs them.
- **It checks cheaply.** The extra call uses the cheapest model at low effort. In our test 80 of them cost $0.016 at API prices, about $0.0002 per prompt.
- **It measured well.** The chosen steps cost about half of sending everything to one strong model at high effort. See [Does it work?](#does-it-work)

How much you save depends on your prompts and on the model you use today. If you already run everything on a small model, claudestair will use more, not less.

## Install

You need Claude Code 2.1.309 or later. `claude --version` shows yours.

```bash
claude plugin install claudestair --marketplace YZ-LLM/claudestair
```

Then start a **new** session. In Claude Desktop, use a local session in the Code tab. Mods do not run in WSL or SSH sessions there, and not in the Chat tab.

To update or remove it:

```bash
claude plugin update claudestair@claudestair
claude plugin uninstall claudestair@claudestair
```

## How it works

1. You send a prompt.
2. The cheapest model reads it, together with the last four messages of the session. In our test this took about one second.
3. It rates how hard the work is and picks an effort level. If it hesitates between two neighbours, it takes the higher one.
4. Coding work goes to the model from the menu. Any other prompt runs on the matching model, and one line shows the choice with a short reason in your language.

| Difficulty of the work | Where it goes |
|---|---|
| Chat, short questions, translation, running a known command | The second smallest model |
| Explaining or summarizing code, routine writing | A middle model, often the same one |
| Careful analysis, architecture and security questions | A strong model |
| Only the hardest problems | The strongest model you can use |

**The smallest model never answers by itself.** It only does the short check of each prompt. It answers when you ask for it by name, pin it, or write `<model> may answer`.

The effort level can be `low`, `medium`, `high`, `xhigh` or `max`.

## What counts is your limit

On a subscription, the usage limit matters and not the API price. Anthropic does not publish how much of the limit each model takes. claudestair uses this instead:

- **The order comes from the price list.** Two independent measurements on subscriptions, [one from September](https://zenn.dev/tksfjt1024/articles/25c0ab111c277c?locale=en) and [one from November 2026](https://www.ironin.it/blog/claude-usage-limit-token-costs.html), found the same order of model kinds, although the distances differ. They covered only some versions.
- **Switching is not free.** A model that has not seen the chat must first read all of it, which can use more of the limit than the smaller model saves. In a long chat claudestair estimates both. It keeps a stronger model that already knows the chat if that uses less, and the line says so. The estimate is rough.
- **The strongest model waits for your permission.** Some plans bill it to paid credits instead of the limit, and a plugin cannot see that. On a subscription claudestair picks it only if you have chosen it in the menu before, or if you write `<model> may answer`. When claudestair learns the models, it does send one word to it, which can take a tiny amount of those credits.

## No update needed for new models

No model name is written in this plugin. It learns them on its own:

- Once a day it reads the list of current Claude models and their prices.
- When something changed, it asks each kind of model for one word. That shows what your account can use.
- It sorts them by price and spreads the four difficulty levels over them.
- It uses the newest version of each kind. An older version runs only if you ask for it by name.

So a new model gets its place by itself, and a retired one disappears. If the lists cannot be read, claudestair keeps using what it learned last.

## Ask for a model by name

Just write its name. claudestair fills in whatever you leave out.

| You write | What runs |
|---|---|
| `ask <model>: ...` | The newest version of that model, with an effort chosen for the prompt |
| `ask <model> <version>: ...` | That version, with an effort chosen for the prompt |
| `use <model> max to ...` | The newest version at `max` |
| `use <model> <version> max to ...` | Exactly that |

This holds for that one prompt. It may go above the highest model you set. `don't use <model>` does not count as a request, and neither does a name that is only the topic of your prompt.

## Commands

| Command | What it does |
|---|---|
| `/claudestair` | Shows the status and the last choice |
| `/claudestair on` | Turns routing on in all chats |
| `/claudestair off` | Turns routing off in all chats |
| `/claudestair chat on` | Turns routing on in this chat only |
| `/claudestair chat off` | Turns routing off in this chat only |
| `/claudestair code on` | Routes coding work too |
| `/claudestair code off` | Leaves coding work to the model from the menu (default) |
| `/claudestair reset` | Clears the settings for all chats and for this chat |

## Change settings in plain words

Start your prompt with a sentence like these:

| Sentence | Effect |
|---|---|
| `turn off claudestair in this chat` | No routing in this chat |
| `always use <model> in this chat` | Every prompt goes to that model, only the effort is chosen |
| `use <model> as the lowest model` | Smaller models are never chosen |
| `set the highest model to <model>` | Stronger models are never chosen |
| `only use <model> and <model>` | The other models of today are not chosen. A new kind of model may still join |
| `never use <model>` | That model is never chosen |
| `never use <model>, unless a newer one comes out` | Its current version is never chosen, a newer one may be |
| `<model> may answer again` | Lifts the rule for that model |
| `you may use all models again` | Lifts all rules, also for the smallest model |

A setting applies to **all chats** unless you say "in this chat". A line such as `Setting: always <model> in this chat` confirms it. A sentence that contains other work, such as `always use <model> in tests`, is treated as a normal prompt. 

You do not have to use these exact words. The classifier understands other wordings and other languages too. Write such a rule as a message of its own, without coding work in it. It can misread one, so check the `Setting:` line. A model you ruled out still answers when you ask it by name. The cheapest model still does the short check of each prompt, whatever you rule out.

## Privacy: what it runs and sends

- **One extra model call per prompt.** It contains your prompt and the last four messages of the session. Long texts are shortened. The call is skipped when you name both model and effort.
- **Where it goes.** Through Claude Code to Anthropic, on your own account. It counts toward your usage. The plugin also reads two lists from Anthropic, the models and their prices. Nothing about you or your work is in those requests.
- **What it stores.** Its settings, the list of models and the name of the language you write in, on your machine.
- **What it changes in a request.** Only the model and the effort level of the main conversation. It does not touch Claude's reply, and it does not add, change or remove tool calls.
- **What it adds.** A short note to Claude when you name a model, change a setting or ask which model is answering.

## Good to know

- **The model menu no longer decides.** While routing is on, the menu only applies to slash commands and subagents, which are not routed.
- **If the classifier fails** or is too slow, claudestair tries once more. Then the prompt goes to the session's own model, and the line says why.
- **The version may differ.** Without a version number, a prompt goes to the newest one your Claude Code supports. If another version answers than the line said, a second line says `Answered by: ...`.
- **The first prompt takes longer.** Right after the install claudestair has to learn the models, which takes some seconds.
- **Ultracode stays as you set it.** claudestair only picks the model and effort of the main conversation. The agents of a workflow use the model from the menu.
- **Switching has a cost.** Each model has its own prompt cache. claudestair takes that into account, but only roughly. `always use <model> in this chat` avoids that.

## Does it work?

We ran a small test with coding work turned on: 10 tasks that check themselves, each solved twice.

| Where the tasks went | Solved | Cost |
|---|---|---|
| The step claudestair chose | 20 of 20 | $0.48 |
| Everything to one strong model, high effort | 20 of 20 | $1.01 |

Read this with care:

- We ran it before the smallest model was left out. The saving is likely smaller now, and we have not measured it again.
- The cost of the classifier calls is not included. 80 of them cost $0.016.
- The smallest model at low effort also solved all 8 tasks where claudestair had chosen something bigger. So claudestair was too careful there.
- We then changed its guide to send well-described single functions to the smallest model. That helped only partly. One of two attempts on such a step failed.
- All tasks were single functions with exact descriptions. The test says nothing about large projects.

## Development

```bash
git clone https://github.com/YZ-LLM/claudestair
cd claudestair
claude plugin validate .
claude plugin test
```

| File | Content |
|---|---|
| `hooks/register.js` | Connects to Claude Code and routes each request |
| `hooks/catalog.js` | Learns which models exist and sorts them |
| `hooks/classify.js` | The guide for the classifier |
| `hooks/names.js` | Finds model names in a prompt |
| `hooks/settings.js` | Settings in plain sentences |
| `hooks/texts.js` | The fixed phrases in English and Turkish |
| `eval/` | The measurements, run with `node eval/run.mjs` |
| `hooks/stair.js` | Picks the step for a difficulty, within your rules |
| `tests/` | The tests |

To change which work goes where, edit `LEVELS` in `hooks/classify.js`.

## License

[MIT](LICENSE)
