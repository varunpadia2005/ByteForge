import { execFileSync } from "node:child_process";
execFileSync(
  process.platform === "win32"
    ? ".venv/Scripts/python.exe"
    : ".venv/bin/python",
  [
    "-m",
    "pip",
    "install",
    "-r",
    "requirements.txt",
    "yt-dlp[default]",
    "imageio-ffmpeg==0.8.2",
  ],
  { stdio: "inherit" },
);
