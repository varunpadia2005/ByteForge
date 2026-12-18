import { execFileSync } from "node:child_process";
execFileSync(
  process.platform === "win32"
    ? ".venv/Scripts/python.exe"
    : ".venv/bin/python",
  ["-m", "pip", "install", "-r", "requirements.txt", "yt-dlp[default]"],
  { stdio: "inherit" },
);
