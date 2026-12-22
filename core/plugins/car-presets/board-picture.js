// @ts-check
"use strict";

/**
 * The user's career picture as a file Rocket League can load, in our BakkesMod plugin's board folder.
 *
 * The hub keeps profile pictures as WebP, often. Electron's nativeImage cannot read WebP and BakkesMod's images
 * cannot either: the bytes used to land unchanged in a .png, and your row on the scoreboard kept the grey head
 * (found 2026-12-22). The hub's window can read it, so it turns it into a PNG: once per picture, a few
 * milliseconds; file() gives "" until then and calls `ready`.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const MAX = 6000000;
const SIDE = 128;

/** what the bytes really are, whatever the name says. @param {Buffer} b */
function kindOf(b) {
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47) return "png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

/** the bytes of a data URL, a file URL or a path; null when there is no picture. @param {any} img */
function bytesOf(img) {
  if (typeof img !== "string" || !img) return null;
  const m = /^data:image\/(?:png|jpe?g|webp);base64,/i.exec(img);
  if (m) return img.length < MAX ? Buffer.from(img.slice(m[0].length), "base64") : null;
  if (img.startsWith("data:")) return null;
  const file = img.startsWith("file://") ? require("url").fileURLToPath(img.split("?")[0]) : img;
  try {
    const st = fs.statSync(file);
    return st.isFile() && st.size < MAX ? fs.readFileSync(file) : null;
  } catch (e) {
    return null;
  }
}

/** the page's part: the picture cut to a square, as a PNG data URL. @param {Buffer} bytes */
function pageCode(bytes) {
  return `(async () => {
    const i = new Image();
    i.src = "data:image/webp;base64,${bytes.toString("base64")}";
    await i.decode();
    const c = document.createElement("canvas");
    c.width = c.height = ${SIDE};
    const s = Math.min(i.naturalWidth, i.naturalHeight);
    c.getContext("2d").drawImage(i, (i.naturalWidth - s) / 2, (i.naturalHeight - s) / 2, s, s, 0, 0, ${SIDE}, ${SIDE});
    return c.toDataURL("image/png");
  })()`;
}

/**
 * @param {{ win: () => any, warn?: (msg: string, e?: any) => void }} o  win: the hub's window (BrowserWindow) or null
 */
function boardPictures({ win, warn = () => {} }) {
  /** source hash -> the PNG's bytes, or null when it could not be read (not tried again in this run) */
  const made = new Map();
  /** source hash -> who waits for it */
  const waiting = new Map();

  /** @param {string} dir @param {Buffer} bytes @param {string} ext */
  const write = (dir, bytes, ext) => {
    const name = `bh-user-${crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 16)}${ext}`;
    fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(path.join(dir, name))) fs.writeFileSync(path.join(dir, name), bytes);
    return name;
  };

  /** @param {string} key @param {Buffer} bytes */
  async function convert(key, bytes) {
    let png = null;
    try {
      const w = win();
      if (!w || (typeof w.isDestroyed === "function" && w.isDestroyed())) return; // no window yet: the next call tries again
      const url = await w.webContents.executeJavaScript(pageCode(bytes), true);
      png = bytesOf(url);
      if (!png || kindOf(png) !== "png") png = null;
      made.set(key, png);
    } catch (e) {
      made.set(key, null);
      warn("your picture could not be made ready for Rocket League:", e);
    } finally {
      const list = waiting.get(key) || [];
      waiting.delete(key);
      if (png) for (const f of list) f();
    }
  }

  return {
    /**
     * The picture's file name in `dir` ("" for none, or not ready yet: then `ready` is called once it is).
     * @param {string} dir @param {any} img @param {() => void} [ready]
     */
    file(dir, img, ready) {
      const bytes = bytesOf(img);
      const kind = bytes && kindOf(bytes);
      if (!bytes || !kind) return "";
      if (kind !== "webp") {
        try {
          const { nativeImage } = require("electron");
          const ni = nativeImage && nativeImage.createFromBuffer(bytes);
          if (ni && !ni.isEmpty()) return write(dir, ni.resize({ width: SIDE, height: SIDE }).toPNG(), ".png");
        } catch (e) {
          /* outside Electron (tests): the bytes as they are */
        }
        return write(dir, bytes, kind === "png" ? ".png" : ".jpg");
      }
      const key = crypto.createHash("sha256").update(bytes).digest("hex");
      const png = made.get(key);
      if (png) return write(dir, png, ".png");
      if (png === null) return "";
      const list = waiting.get(key);
      if (list) {
        if (ready) list.push(ready);
      } else {
        waiting.set(key, ready ? [ready] : []);
        convert(key, bytes);
      }
      return "";
    },
  };
}

module.exports = { boardPictures, kindOf, bytesOf };
