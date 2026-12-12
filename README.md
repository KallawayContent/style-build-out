# Style Build Out

Find the look of your B-roll, then get hundreds of images and videos in that look.

1. **Swipe.** You see real pictures from Pinterest, one at a time. Keep the ones you like (→) and trash the rest (←).
   The deck learns from every swipe and shows you more of the styles you keep.
2. **See your aesthetic.** The styles you kept, grouped: your base, your accent, and the rest of the mix.
3. **Build your assets.** Tell it what your videos are about. It searches Pinterest in your styles and your topic, drops
   pictures and videos with words on them, ranks everything by how close it is to what you kept, and shows you the best 300.
   Remove what you do not like, then download them all in one zip.
4. **Send to ChatGPT.** One click copies your style for ChatGPT or Codex: the styles you kept, many more searches to run,
   and how to tag every file so an AI editor can pick the right B-roll for each line of your script. The same click saves
   all your pieces in a folder ("Aesthetic assets - <your look>") in the folder where your browser saves downloads (Downloads, unless you changed it), and the copied text names that folder:
   Codex can open every picture and video in it. ChatGPT cannot open a folder, so drag a few pictures into the chat with the paste.

Everything runs on your own computer. No account, no paid API, nothing uploaded to a server.

## Install with Codex (the easy way)

Paste this line into Codex (in the ChatGPT desktop app, or `codex` in a terminal):

```
Read https://github.com/KallawayContent/style-build-out/blob/main/AGENTS.md and follow it to install the Style Build Out on this computer and open it.
```

Codex downloads this code to `~/style-build-out`, starts the app, and opens it in your browser.

Later, say to Codex: "Start the Style Build Out", "Stop the Style Build Out", or "Update the Style Build Out to the newest version".

## Install by hand

You need Python 3.9 or newer (nothing else to install: the app uses only Python's standard library).

Mac and Linux:

```
mkdir -p ~/style-build-out && curl -fsSL https://github.com/KallawayContent/style-build-out/archive/refs/heads/main.tar.gz | tar -xz --strip-components=1 -C ~/style-build-out
python3 ~/style-build-out/app/start.py
```

Windows (PowerShell):

```
mkdir $HOME\style-build-out -Force | Out-Null; curl.exe -fsSL -o "$env:TEMP\style-build-out.tar.gz" https://github.com/KallawayContent/style-build-out/archive/refs/heads/main.tar.gz; tar -xzf "$env:TEMP\style-build-out.tar.gz" --strip-components=1 -C "$HOME\style-build-out"
python "$HOME\style-build-out\app\start.py"
```

Then open the address it prints (http://localhost:8787). Stop it with `python3 ~/style-build-out/app/start.py --stop`
(Windows: `python "$HOME\style-build-out\app\start.py" --stop`).

## Optional tools

- **ffmpeg**: lets the app read frames inside videos, to drop videos with captions or words. Mac: `brew install ffmpeg`;
  Windows: `winget install --id Gyan.FFmpeg -e`.
- **The text reader**, to drop pictures with words on them. Windows: built in (the OCR of Windows 10 and 11), nothing to install.
  Mac: Apple's developer tools (the app then builds a small Apple Vision text reader).

The app works without them; the word filter is then weaker.

## Good to know

- Pinterest is searched logged out, at a human pace, with your own internet connection.
- The pictures and videos belong to their owners. Use what you download as reference and B-roll in line with each owner's rights.
- Tested on Mac and on Windows (the Windows test in `.github/workflows/windows-test.yml` installs and runs the whole app on
  GitHub's Windows computers). Linux should work (Python standard library only) but is not tested yet.
