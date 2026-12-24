# render.sh NAME HEIGHT : draws NAME.html (1600 wide) into out/NAME.png with headless Chrome and an empty profile of its own
D="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)"
"C:/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 --allow-file-access-from-files \
  --user-data-dir="${TEMP:-/tmp}/boosthub-readme-render" --window-size=1600,$2 --screenshot="$D/out/$1.png" "file:///$D/$1.html" 2>/dev/null
ls -la "$D/out/$1.png" | awk '{print $5, $9}'
