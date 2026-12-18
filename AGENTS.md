# Style Build Out: instructions for Codex

The Style Build Out is a small local web app. The user swipes real Pinterest pictures and keeps the ones they like. The app then finds
their B-roll look ("your aesthetic") and builds a set of matching images and videos for them to download.

The app runs ON THE USER'S COMPUTER (Mac, Windows or Linux). It is one Python file (`app/server.py`, standard library only) and a
web page (in `app/`).
All Pinterest searches and downloads use the user's own internet connection. Nothing is sent to a server of ours.

## When the user asks you to install, start or open the Style Build Out

Do these steps in order. Tell the user in one short line what each step does.

0. **Get the code**, unless this file is already on the computer and you work in its folder. Download it WITHOUT git (on a Mac
   with no developer tools, `git` opens Apple's install window). Mac and Linux:
   `mkdir -p ~/style-build-out && curl -fsSL https://github.com/KallawayContent/style-build-out/archive/refs/heads/main.tar.gz | tar -xz --strip-components=1 -C ~/style-build-out`
   Windows (PowerShell): save the download to a file first. Do NOT pipe `curl.exe` into `tar`: Windows PowerShell 5.1 breaks
   binary data in a pipe.
   `mkdir $HOME\style-build-out -Force | Out-Null; curl.exe -fsSL -o "$env:TEMP\style-build-out.tar.gz" https://github.com/KallawayContent/style-build-out/archive/refs/heads/main.tar.gz; tar -xzf "$env:TEMP\style-build-out.tar.gz" --strip-components=1 -C "$HOME\style-build-out"`
   Then work in that folder for every step below.
1. **Find Python 3 without opening Apple's install window.** On a Mac, run `xcode-select -p`.
   - If it prints a path, `python3` is ready: use `python3`.
   - If it fails, do NOT run `python3` (on a Mac with no developer tools it opens Apple's install window). Install uv instead:
     `curl -LsSf https://astral.sh/uv/install.sh | sh`, then use `~/.local/bin/uv run --python 3.12 python` in place of `python3`.
   - On Linux, use `python3` if it is version 3.9 or newer, else install uv as above.
   - On Windows, run `python --version` (or `py -3 --version`). Use that command if it prints Python 3.9 or newer. If it prints
     nothing, opens the Microsoft Store or is older, install uv:
     `powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"`, then use
     `& "$HOME\.local\bin\uv.exe" run --python 3.12 python` in place of `python3`.
2. **Start the app with the start script**, from this folder (the folder that holds this file):
   `python3 app/start.py` (Windows: `python app\start.py`; with uv: `~/.local/bin/uv run --python 3.12 python app/start.py`,
   Windows `& "$HOME\.local\bin\uv.exe" run --python 3.12 python app\start.py`).
   It starts the app on its own (a new session on a Mac or Linux, a detached process on Windows), so it keeps running after your
   command ends. Do NOT start `app/server.py` with `nohup ... &` or `Start-Process`: your command session can end it. Do NOT make a
   launchd job, a scheduled task or another service.
   The script takes port 8787 (or the next free one), waits until the page answers, and prints the address.
   A port of the user's choice: `python3 app/start.py 8795`.
3. **If it prints an error**, read `.cache/server.out` and fix the cause.
4. **Open the printed address in the user's browser:** `open <address>` (Mac), `start <address>` (Windows),
   `xdg-open <address>` (Linux).
5. **Tell the user:** the address, that they swipe (← trash, → keep), then press "Build my aesthetic assets", then
   "Download my assets" (a zip in their Downloads folder). At the end, "Send to ChatGPT" copies their style for ChatGPT or Codex.

To stop the app: `python3 app/start.py --stop` (Windows: `python app\start.py --stop`).
To update to the newest version: stop the app, run step 0 again (it replaces the code and keeps `.cache/` and `profiles/`), start it.

## Optional tools (the app works without them)

- **ffmpeg + ffprobe:** the app reads 4 frames inside each video to drop videos with words on them, and it saves videos that exist
  only as a stream. Without ffmpeg these videos count as clean. Mac with Homebrew: `brew install ffmpeg`; Windows:
  `winget install --id Gyan.FFmpeg -e`. Ask the user first.
- **Text check on pictures:** on a Mac the app builds a small Apple Vision OCR tool (`tools/ocrimg/`) with `swiftc` the first time it
  needs it (this needs Apple's developer tools: `xcode-select -p` prints a path). On Windows it uses the OCR built into Windows 10
  and 11 through Windows PowerShell (`tools/ocrimg/ocrwin.ps1`); nothing to install. Without either, the text filter is off.
- **The picture model:** `AB_MODEL=0` keeps it off. The ranking then uses colour, light and texture, which is good enough.

## When the user gives you their style file (b-roll-finder.md)

The "Send to ChatGPT" button and the zip ("For ChatGPT/") give the user their B-roll Finder: a file with their styles. When they give
it to you, read all of it and follow its part "Do this now": save it as the skill `~/.codex/skills/b-roll-finder/SKILL.md`, learn the
look from their picks, send the short message it gives, and wait. Its other parts say how to find B-roll for each kind of line of their
next video, and how to put the B-roll in their video as a rough cut.

## Rules

- Never sign in to Pinterest and never use the user's browser cookies. Every search is logged out, at a human pace.
- Do not change the app's code unless the user asks for a change.
- Downloads go to the user's Downloads folder (the browser saves the zip). Do not delete anything the user downloaded.
