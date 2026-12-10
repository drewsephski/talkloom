<div align="center">

<img src=".github/images/talkloom-hero.jpg" width="900" alt="Talkloom: loose threads of yarn run from felt speech bubbles into a small wooden loom and come out as neatly woven cloth">

# Be in the conversation. Let Talkloom take the notes.

Talkloom sits quietly on your computer while you talk.<br>
It helps when you're stuck for words, then writes everything up when the call ends.

**Mac and Windows** · **No bot joins your call** · **Your notes stay on your computer**

[Get started](#get-started) · [See it in action](#see-it-in-action) · [Questions](#questions)

</div>

## How it works

<table>
  <tr>
    <td width="33%" align="center" valign="top">
      <img src=".github/images/talkloom-listen.jpg" width="280" alt="A small felt laptop with threads running into it from two speech bubbles"><br>
      <strong>1. It listens</strong><br>
      Press Start and join your call as usual. Zoom, Google Meet, Teams and anything else that plays through your computer will work.
    </td>
    <td width="33%" align="center" valign="top">
      <img src=".github/images/talkloom-help.jpg" width="280" alt="A large felt speech bubble with a smaller one tucked beside it"><br>
      <strong>2. It helps you in the moment</strong><br>
      Lost the thread, or put on the spot? Click a button and a suggestion appears in a small window above your call.
    </td>
    <td width="33%" align="center" valign="top">
      <img src=".github/images/talkloom-notes.jpg" width="280" alt="A woven notepad page with stitched check marks beside a ball of yarn"><br>
      <strong>3. It writes the notes</strong><br>
      Hang up and you get a summary, the decisions, and a list of who needs to do what.
    </td>
  </tr>
</table>

## See it in action

<div align="center">

<img src=".github/images/natively-full-demo.gif" width="900" alt="Screen recording: suggestions appear over a live call, then the finished meeting notes open">

<sub>A real recording. Talkloom is based on an app called Natively, and this was recorded before the new name and icon.</sub>

</div>

## What you can do with it

- **"What should I say?"** Get a suggested answer based on what was just said.
- **"What did I miss?"** Catch up in seconds after your mind wanders.
- **"What's this on my screen?"** Take a screenshot of a slide, chart or document and ask about it.
- **"Draw that for me."** Turn a messy explanation into a diagram or chart.
- **"What did we agree last month?"** Search and ask questions across your past meetings.
- **"Write the follow-up email."** Start from a draft instead of a blank page.

It's handy for work calls, interviews, lectures, client meetings, or any conversation you'd like to remember properly.

## Get started

There's no one-click installer yet, so setup takes a few copy-and-paste steps. If you have a techy friend, this is a good time to call them.

**1. Install three free tools**

- [Node.js](https://nodejs.org) (version 22.13 or newer)
- [Git](https://git-scm.com/downloads)
- [Rust](https://rustup.rs) (on Windows, say yes if it offers to install Visual Studio's C++ tools)

**2. Open Terminal (Mac) or PowerShell (Windows) and run these one at a time**

```bash
git clone https://github.com/drewsephski/talkloom.git
cd talkloom
npm install
npm run build:native
npm start
```

The first run downloads a lot, so give it a while. Next time, you only need `cd talkloom` and `npm start`.

**3. Choose the AI that powers it**

| Option | Good for | What to do |
| :-- | :-- | :-- |
| **Just try it** | A quick look | Start a meeting. A free 30-minute trial, run by Natively, begins by itself. |
| **Keep it all on your computer** | Privacy, and no cost | Install [Ollama](https://ollama.com), then pick it in **Settings → AI Providers**. Choose an on-device option for speech in **Settings → Audio**. |
| **Use your own AI account** | The best answers | Paste a key from OpenAI, Google, Anthropic or others in **Settings → AI Providers**. You pay them for what you use. |

**4. Say yes to the permissions**

Your computer will ask about the microphone and, on a Mac, screen recording. Talkloom needs them to hear the call and read screenshots.

## Handy shortcuts

Use <kbd>⌘</kbd> on a Mac and <kbd>Ctrl</kbd> on Windows. You can change any of these in Settings.

| Press | To |
| :-- | :-- |
| <kbd>⌘</kbd> / <kbd>Ctrl</kbd> + <kbd>1</kbd> | Get a suggested answer |
| <kbd>⌘</kbd> / <kbd>Ctrl</kbd> + <kbd>3</kbd> | Recap the conversation so far |
| <kbd>⌘</kbd> / <kbd>Ctrl</kbd> + <kbd>H</kbd> | Take a screenshot to ask about |
| <kbd>⌘</kbd> / <kbd>Ctrl</kbd> + <kbd>B</kbd> | Show or hide the window |

## Your privacy

- **Your meetings live on your computer.** That includes transcripts, notes and screenshots.
- **Online AI only gets what it needs.** If you use an online service, it receives the audio or text it has to work on. If you run everything on your computer, your conversations never leave it.
- **You can switch off usage statistics.** The app reports which features get used, never what you say, see or type. Turn it off under **Advanced** in **Settings → General**.

The full details are in [PRIVACY.md](PRIVACY.md).

## Questions

<details>
<summary><strong>Is it free?</strong></summary>

Yes, if you run the AI on your own computer. If you connect an online AI account, you pay that company for what you use.
</details>

<details>
<summary><strong>Will other people on the call see it?</strong></summary>

Nobody new joins the call, because Talkloom listens from your computer. You can also hide its window from screen sharing by switching it to **Undetectable**. That works in most meeting apps but isn't guaranteed, so do a test share first.

In Zoom, go to **Settings → Share Screen → Advanced** and set the screen capture mode to **Advanced capture with window filtering**.
</details>

<details>
<summary><strong>Should I tell people I'm using it?</strong></summary>

Yes. Many places require everyone's permission to record or transcribe a conversation, and schools, employers and interviewers often have their own rules about AI help.
</details>

<details>
<summary><strong>Does it need the internet?</strong></summary>

Only for setup and for online AI. With on-device speech and Ollama, it works offline.
</details>

<details>
<summary><strong>What kind of computer do I need?</strong></summary>

A Mac with macOS 12 or newer, or a PC with Windows 10 or 11. It needs at least 4 GB of memory, 8 GB is better, and 16 GB is best if you want the AI to run on your computer.
</details>

<details>
<summary><strong>Something isn't working. Where do I get help?</strong></summary>

[Open an issue](https://github.com/drewsephski/talkloom/issues) and describe what you did and what happened. Screenshots help a lot.
</details>

## For developers

<details>
<summary>Build notes</summary>

Talkloom is an Electron app with a React interface and a Rust audio module.

| Command | What it does |
| :-- | :-- |
| `npm start` | Runs the app in development |
| `npm run build:native` | Builds the Rust audio module |
| `npm run build:apple-speech -- --arch arm64` | Builds the optional Apple Speech helper (macOS 26 SDK and Xcode 26 or newer) |
| `npm run dist` | Packages the app |
| `npm run test:ci` | Runs type checks, the build and the tests |

See [CONTRIBUTING.md](CONTRIBUTING.md), the [changelog](CHANGELOG.md) and the [docs folder](docs).
</details>
