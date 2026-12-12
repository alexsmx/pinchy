# Pinchy, a desktop screenmate

A tiny pixel crab-bot that lives on your Mac desktop, in the spirit of 90s "screenmates" (Neko, eSheep, Shimeji).
It notices when you leave, nags you to stand up, dances to music, reacts to claps and waves, keeps a pomodoro,
follows your Claude Code sessions, and can look at a piece of your screen and suggest a reply.

**[Try the live demo →](https://alexsmx.github.io/pinchy/)** (a simulation in your browser; nothing to install)

Everything it senses is processed **on your Mac**. Camera frames and audio are never stored or sent anywhere.

## Requirements
- An Apple Silicon Mac (M1 or newer), macOS 13 or newer.
- [Node.js](https://nodejs.org) 20 or newer.
- Optional: [Ollama](https://ollama.com/download) for the "brain" (improvised captions, chat, screenshot answers).
  Without it Pinchy still works and uses built-in lines.

## Install
```
git clone https://github.com/alexsmx/pinchy.git && cd pinchy
npm install            # also downloads the camera models (14 MB) and prints a checklist
npm run setup          # checks everything; offers to download the Ollama models
npm start              # try it
npm run install-app    # build and install /Applications/Pinchy.app
```
Once installed, start it like any app: Spotlight → "Pinchy", or `open -a Pinchy`. It has no Dock icon;
look for the 🦀 in the menu bar. "Start at login" is in that menu.

### What gets downloaded, and when
| What | Size | When | From |
|---|---|---|---|
| MediaPipe face, pose and gesture models | 14 MB | `npm install` | storage.googleapis.com |
| Whisper tiny (voice commands) | ~40 MB | first run, automatically | huggingface.co |
| `qwen2.5:1.5b` (captions, chat) | 1 GB | `npm run setup`, or Pinchy's menu | Ollama |
| `qwen2.5vl:3b` (screenshot answers) | 3.2 GB | `npm run setup`, or Pinchy's menu | Ollama |

If Ollama is missing or has no models, Pinchy says so once and shows a "⚠ Brain offline" or
"⚠ Download brain models" item at the top of its menu. If you already have other Ollama models, Pinchy uses
those instead of downloading; pick specific ones with `ollamaModel` and `visionModel` in the settings file.

### Permissions macOS will ask for
- **Camera** and **Microphone**: presence, gestures, claps, music, voice commands.
- **Screen Recording**: only for the `[ ]` screenshot button. Without it captures show just the wallpaper.
  Grant it in System Settings → Privacy & Security, then quit and reopen Pinchy.

The installer signs the app with a code-signing certificate from your keychain if you have one, otherwise
ad-hoc. With an ad-hoc signature macOS asks for these permissions again after every rebuild.

### Claude Code (optional)
`npm run hooks:install` adds hooks and a status line forwarder to `~/.claude/settings.json` (a backup is made)
so Pinchy knows when Claude is working, waiting or done, and how much of your usage limit is left.
`npm run hooks:uninstall` removes them.

## What it does
| Sense | Behaviour |
|---|---|
| Camera (presence) | Notices when you leave: panics and searches the screen, eventually gives up and naps; overjoyed when you return. Teases you if you keep looking away. |
| Camera (hands) | Open palm = wave → jump-spin. Thumbs up/down, ✌️ = dance, 🤟 = hearts, fist = bump, pointing up. |
| Microphone | Loud room → anxious. Steady beat → dances in tempo. Clap → startled jump, double clap → spin + dance. |
| Voice (Whisper tiny, local) | "Pinchy, dance / spin / come here / go away / cookie / what time is it / token usage / quiet / good night". Anything else goes to the local LLM. Waving or clicking opens a 20 s listening window where the name is optional. |
| Keyboard/mouse + frontmost app | Stays out of your way, notices app-hopping, and after 50 min of sitting flies to your cursor to demand a stretch (click to snooze). |
| Clock | Morning greeting; sleepy and yawning after 23:00. |
| Claude Code hooks | Knows when Claude starts, works, needs permission, finishes or fails. Status line forwarder gives real 5-hour / weekly subscription usage. |
| Walls and ceiling | Every so often it crawls around the screen edge and hangs out on a wall or the ceiling ("Go for a climb" in the menu). When you vanish it runs laps around the whole screen. |
| Typing | Notices sustained typing (timing only, never which keys) and peeks down at the keyboard. Only when no external keyboard is plugged in, unless `watchExternalKeyboards` is true. |
| Scroll | Scrolling up tosses it into the air; it falls and bounces. `scrollInvert` flips the direction. |
| Timers | "Pinchy, count to 10", "timer 5 minutes", "sleep for 10 seconds", "cancel". Also typed in chat or from the menu. Click it to silence the alarm. |
| Low power | Menu → Power: Automatic (low on battery), Always full, Always low. Low power draws at 12 fps, checks the camera once a second, and turns off hand gestures and voice commands. Setting: `powerMode`. |
| Vision | Click the small `[ ]` above Pinchy (or menu → "Look at something on screen…", or say "Pinchy, look at this"), drag a box over part of the screen. A popup offers: suggest a reply, explain, remember, or a free question. Answers have Copy buttons. Uses a local Ollama vision model (`visionModel`, default `qwen2.5vl:3b`). Needs macOS Screen Recording permission. |
| Memory | "Remember this" stores a note plus the picture locally; browse/search/copy/forget under "Pinchy's memories…". Recent notes are also given to the chat brain. |
| Pomodoro | The small clock above Pinchy's left shoulder starts a pomodoro (`pomodoroMin`, default 25). It shows the time left, click again to cancel, and it blinks when none has been started for that long. Also "Pinchy, start a pomodoro". |
| Tamagotchi | Tummy and joy decay over time. Feed cookies (right-click menu or voice), pet it by rubbing the mouse over it, play with gestures. |
| Ollama | Optional. Improvises captions and answers chat (double-click the pet). Falls back to canned lines when Ollama is off. |

Mouse: click = status report · double-click = chat · drag = move its home · right-click or 🦀 in the menu bar = menu.

## Commands
```
npm start                   # run in dev
npm run setup               # check requirements, download Ollama models
npm run install-app         # build + install /Applications/Pinchy.app
npm run hooks:install       # connect Claude Code
npm run hooks:uninstall
npm run build:native        # rebuild bin/winlist from native/winlist.swift (needs Xcode command line tools)
node scripts/sim-brain.js   # simulate the brain without sensors
```
Settings: `~/Library/Application Support/Pinchy/config.json` (thresholds, language, models, sit timer), or
"Open settings file" in the menu.

## Uninstall
Quit Pinchy, run `npm run hooks:uninstall`, then delete `/Applications/Pinchy.app` and
`~/Library/Application Support/Pinchy`. Remove the models with `ollama rm qwen2.5:1.5b qwen2.5vl:3b`.

## Credits
Built with Electron, MediaPipe Tasks, transformers.js (Whisper) and Ollama (Qwen models).
Pinchy is a fan project. It is not affiliated with or endorsed by Anthropic.

License: MIT.
