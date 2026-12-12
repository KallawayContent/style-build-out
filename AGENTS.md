# Style Build Out: instructions for Codex

The Style Build Out is a small local web app. The user swipes real Pinterest pictures and keeps the ones they like. The app then finds
their B-roll look ("your aesthetic") and builds a set of matching images and videos for them to download.

The app runs ON THE USER'S COMPUTER. It is one Python file (`app/server.py`, standard library only) and a web page (`app/static-2/`).
All Pinterest searches and downloads use the user's own internet connection. Nothing is sent to a server of ours.

## When the user asks you to install, start or open the Style Build Out

Do these steps in order. Tell the user in one short line what each step does.

0. **Get the code**, unless this file is already on the computer and you work in its folder. Download it WITHOUT git (on a Mac
   with no developer tools, `git` opens Apple's install window). Mac and Linux:
   `mkdir -p ~/style-build-out && curl -fsSL https://github.com/KallawayContent/style-build-out/archive/refs/heads/main.tar.gz | tar -xz --strip-components=1 -C ~/style-build-out`
   Windows (PowerShell): `mkdir $HOME\style-build-out -Force; curl.exe -fsSL https://github.com/KallawayContent/style-build-out/archive/refs/heads/main.tar.gz | tar -xz --strip-components=1 -C $HOME\style-build-out`
   Then work in that folder for every step below.
1. **Find Python 3 without opening Apple's install window.** On a Mac, run `xcode-select -p`.
   - If it prints a path, `python3` is ready: use `python3`.
   - If it fails, do NOT run `python3` (on a Mac with no developer tools it opens Apple's install window). Install uv instead:
     `curl -LsSf https://astral.sh/uv/install.sh | sh`, then use `~/.local/bin/uv run --python 3.12 python` in place of `python3`.
   - On Windows or Linux, use `python3` or `python` if it is version 3.9 or newer, else install uv as above.
2. **Start the app with the start script**, from this folder (the folder that holds this file):
   `python3 app/start.py` (or `~/.local/bin/uv run --python 3.12 python app/start.py`).
   It starts the app in its own session, so it keeps running after your command ends. Do NOT start `app/server.py` with
   `nohup ... &`: your command session ends it. Do NOT make a launchd job or another service.
   The script takes port 8787 (or the next free one), waits until the page answers, and prints the address.
   A port of the user's choice: `python3 app/start.py 8795`.
3. **If it prints an error**, read `.cache/server.out` and fix the cause.
4. **Open the printed address in the user's browser:** `open <address>` (Mac), `start <address>` (Windows),
   `xdg-open <address>` (Linux).
5. **Tell the user:** the address, that they swipe (← trash, → keep), then press "Build my aesthetic assets", then
   "Download my assets" (a zip in their Downloads folder). At the end, "Send to ChatGPT" copies their style for ChatGPT or Codex.

To stop the app: `python3 app/start.py --stop`.
To update to the newest version: stop the app, run step 0 again (it replaces the code and keeps `.cache/` and `profiles/`), start it.

## Optional tools (the app works without them)

- **ffmpeg + ffprobe:** the app reads 4 frames inside each video to drop videos with words on them, and it saves videos that exist
  only as a stream. Without ffmpeg these videos count as clean. Mac with Homebrew: `brew install ffmpeg`. Ask the user first.
- **Text check on pictures (Mac only):** the app builds a small Apple Vision OCR tool (`tools/ocrimg/`) with `swiftc` the first time
  it needs it. This needs Apple's developer tools (`xcode-select -p` prints a path). Without it, the text filter is off.
- **The picture model:** `AB_MODEL=0` keeps it off. The ranking then uses colour, light and texture, which is good enough.

## When the user gives you their style file (my-style-build-out.md)

The "Send to ChatGPT" button and the zip ("For ChatGPT/") give the user a file with their styles. When they give it to you, read
all of it and follow its part "How to use this file". It tells you to save it as the skill `~/.codex/skills/my-style-build-out/SKILL.md`,
then how to search Pinterest (logged out, with pauses), how to check and rank what you find, and how to tag every file for an AI editor.

## Rules

- Never sign in to Pinterest and never use the user's browser cookies. Every search is logged out, at a human pace.
- Do not change the app's code unless the user asks for a change.
- Downloads go to the user's Downloads folder (the browser saves the zip). Do not delete anything the user downloaded.
