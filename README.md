# claudestair

**The right Claude model and effort for every prompt, chosen for you.**

**Quota-friendly:** easy prompts stop using up your big-model quota.

*[Türkçe](README-tr.md)*

claudestair is a mod for [Claude Code](https://code.claude.com/docs). It works in the terminal and in the Code tab of Claude Desktop.

"Thanks!" does not need the same model as "find out why the server crashes every two days". Still, most people pick one model and leave it there. Then easy prompts cost too much, or hard ones get too little thought. claudestair reads each prompt first and sends it to the lowest step of the stair that should do the job.

```text
> what does http 409 mean
  haiku 5.5 · low · short factual question

> add pagination to the user list and write tests
  sonnet 5.6 · medium · normal feature with tests

> login crashes at random, I can't reproduce it, fix it
  opus 5.6 · high · unclear bug, needs careful analysis
```

*The lines above are illustrations. The reason is written by the classifier, so yours will differ.*

> This is a community project. It is not made by or affiliated with Anthropic.

## Quota-friendly

Your Claude usage limit goes further when small jobs run on small models. claudestair is built around that:

- **It starts low.** Every prompt goes to the smallest model and lowest effort that should be enough. Opus is kept for work that needs it.
- **It checks cheaply.** The extra call uses Haiku at low effort. In our test 80 of them cost $0.016 at API prices, about $0.0002 per prompt.
- **It stays capped.** Fable is never picked on its own unless you allow it.
- **It measured well.** The chosen steps cost about half of sending everything to Opus at high effort. See [Does it work?](#does-it-work)

How much you save depends on your prompts and on the model you use today. If you already run everything on Haiku, claudestair will use more, not less.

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
2. Claude Haiku reads it, together with the last four messages of the session. In our test this took about one second.
3. Haiku picks a model and an effort level. If it hesitates between two neighbours, it takes the higher one.
4. Your prompt runs there, and one line shows the choice with a short reason in your language.

| Model | Used for |
|---|---|
| Haiku | Chat, short questions, translation, renames, small edits, one well-described function |
| Sonnet | Normal features, bugs with a clear cause, tests, explaining code, routine writing |
| Opus | Unclear bugs, changes across many files, architecture, security, migrations, concurrency |
| Fable | Only the hardest problems. Off by default, see [Options](#options) |

The effort level can be `low`, `medium`, `high`, `xhigh` or `max`.

## Ask for a model by name

Just write its name. claudestair fills in whatever you leave out.

| You write | What runs |
|---|---|
| `ask fable: ...` | The newest Fable, with an effort chosen for the prompt |
| `ask fable 5.2: ...` | Fable 5.2, with an effort chosen for the prompt |
| `use fable max to ...` | The newest Fable at `max` |
| `use fable 5.2 max to ...` | Exactly that |

This holds for that one prompt. It may go above the highest model you set. `don't use opus` does not count as a request for Opus, and `write a haiku` is still a poem.

## Commands

| Command | What it does |
|---|---|
| `/claudestair` | Shows the status and the last choice |
| `/claudestair on` | Turns routing on |
| `/claudestair off` | Turns routing off |
| `/claudestair reset` | Clears the settings for all chats and for this chat |

## Change settings in plain words

Start your prompt with a sentence like these:

| Sentence | Effect |
|---|---|
| `turn off claudestair in this chat` | No routing in this chat |
| `always use opus in this chat` | Every prompt goes to Opus, only the effort is chosen |
| `use sonnet as the lowest model` | Haiku is never chosen |
| `set the highest model to fable` | Fable may be chosen for the hardest prompts |

A setting applies to **all chats** unless you say "in this chat". A line such as `Setting: always opus in this chat` confirms it. A sentence that contains other work, such as `always use sonnet in tests`, is treated as a normal prompt. The same sentences work in Turkish.

## Options

Set these in the plugin's settings:

| Option | Default | Meaning |
|---|---|---|
| `classifier` | `haiku` | The model that reads each prompt and picks a step |
| `top_model` | `opus` | The highest model claudestair may pick: `haiku`, `sonnet`, `opus` or `fable` |

## Privacy: what it runs and sends

- **One extra model call per prompt.** It contains your prompt and the last four messages of the session. Long texts are shortened. The call is skipped when you name both model and effort.
- **Where it goes.** Through Claude Code to Anthropic, on your own account. It counts toward your usage. The plugin contacts no other service.
- **What it stores.** Its settings and the name of the language you write in, on your machine.
- **What it changes in a request.** Only the model and the effort level of the main conversation. It does not touch Claude's reply, and it does not add, change or remove tool calls.
- **What it adds.** A short note to Claude when you name a model, change a setting or ask which model is answering.

## Good to know

- **The model menu no longer decides.** While routing is on, the menu only applies to slash commands and subagents, which are not routed.
- **If the classifier fails** or needs more than 8 seconds, the prompt goes to the session's own model.
- **The version may differ.** Without a version number, a prompt goes to the newest one your Claude Code supports. If another version answers than the line said, a second line says `Answered by: ...`.
- **Switching has a cost.** Each model has its own prompt cache. In a long chat, frequent switches can eat up part of the savings. `always use sonnet in this chat` avoids that.

## Does it work?

We ran a small test with 10 coding tasks that check themselves, each solved twice.

| Where the tasks went | Solved | Cost |
|---|---|---|
| The step claudestair chose | 20 of 20 | $0.48 |
| Everything to Opus, high effort | 20 of 20 | $1.01 |

Read this with care:

- The cost of the classifier calls is not included. 80 of them cost $0.016.
- Haiku at low effort also solved all 8 tasks where claudestair had chosen something bigger. So claudestair was too careful there.
- We then changed its guide to send well-described single functions to Haiku. That helped only partly. One of two attempts on a new Haiku step failed.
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
| `hooks/classify.js` | The guide for the classifier, and finding model names in a prompt |
| `hooks/settings.js` | Settings in plain sentences |
| `hooks/texts.js` | The fixed phrases in English and Turkish |
| `eval/` | The measurements, run with `node eval/run.mjs` |
| `tests/` | The tests |

To change which work goes to which model, edit `MODEL_GUIDE` in `hooks/classify.js`.

## License

[MIT](LICENSE)
