const eachFrame = new Set(["day-1", "day-1-2", "day2-p", "day-2"]);
const overlays = new Set(["menu", "menu-s", "menu-s2"]);
const encoder = new TextEncoder();
let gameFiles = new Map();

function projector(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 8;
  if (end < 0 || view.getUint32(end, true) !== 0xfa123456) {
    throw new Error("game_start.exe 不是支持的 Flash 启动文件。");
  }
  const length = view.getUint32(end + 4, true);
  if (length > end) throw new Error("game_start.exe 的内容不完整。");
  return bytes.subarray(end - length, end);
}

function cue(name, width, height, frame) {
  const data = encoder.encode(`\0wide-stage:${name},${width},${height},${frame}\0`);
  const length = data.length + 5;
  const result = new Uint8Array(length + 2);
  const view = new DataView(result.buffer);
  view.setUint16(0, (12 << 6) + length, true);
  result[2] = 0x96;
  view.setUint16(3, data.length, true);
  result.set(data, 5);
  result[5 + data.length] = 0x26;
  return result;
}

async function withCues(bytes, name) {
  const signature = String.fromCharCode(...bytes.subarray(0, 3));
  const compressed = signature === "CWS";
  if (!compressed && signature !== "FWS") throw new Error("无法读取 SWF 格式。");
  const payload = bytes.subarray(8);
  const body = compressed
    ? new Uint8Array(await new Response(new Blob([payload]).stream()
      .pipeThrough(new DecompressionStream("deflate"))).arrayBuffer())
    : payload;
  const bits = body[0] >> 3;
  let bit = 5;
  function coordinate() {
    let value = 0;
    for (let i = 0; i < bits; i++, bit++) {
      value = value * 2 + ((body[bit >> 3] >> (7 - (bit & 7))) & 1);
    }
    return value >= 2 ** (bits - 1) ? value - 2 ** bits : value;
  }
  const left = coordinate();
  const width = (coordinate() - left) / 20;
  const top = coordinate();
  const height = (coordinate() - top) / 20;
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const parts = [];
  let frame = 1;
  let end = 0;
  for (let cursor = Math.ceil(bit / 8) + 4; cursor + 2 <= body.length;) {
    const start = cursor;
    const tag = view.getUint16(cursor, true);
    cursor += 2;
    let size = tag & 63;
    if (size === 63) {
      size = view.getUint32(cursor, true);
      cursor += 4;
    }
    cursor += size;
    if (tag >> 6 !== 1) continue;
    parts.push(body.subarray(end, start), cue(name, Math.floor(width), Math.floor(height), frame++));
    end = start;
    if (!eachFrame.has(name)) break;
  }
  if (frame === 1) throw new Error("SWF 缺少时间轴。");
  parts.push(body.subarray(end));
  const header = bytes.slice(0, 8);
  header[0] = 0x46; // Emit an uncompressed FWS for Ruffle.
  new DataView(header.buffer).setUint32(4, 8 + parts.reduce((sum, part) => sum + part.length, 0), true);
  return new Blob([header, ...parts], { type: "application/x-shockwave-flash" });
}

async function readMovie(path) {
  const file = gameFiles.get(path);
  if (!file) return null;
  if (path === "game_start.swf") {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return withCues(file.name.toLowerCase().endsWith(".exe") ? projector(bytes) : bytes, "launcher");
  }
  const name = /^data\/([a-z0-9_-]+)\.swf$/.exec(path)?.[1];
  if (!name || overlays.has(name)) return file;
  return withCues(new Uint8Array(await file.arrayBuffer()), name);
}

navigator.serviceWorker?.addEventListener("message", async event => {
  if (event.data?.type !== "local-game-read" || !event.ports.length) return;
  const [port] = event.ports;
  try {
    port.postMessage(await readMovie(event.data.path));
  } catch (error) {
    port.postMessage({ error: error.message });
  } finally {
    port.close();
  }
});

export async function mountGame(files) {
  if (!navigator.serviceWorker) throw new Error("请用 HTTPS 和支持文件夹选择的桌面浏览器打开。");
  const entries = Array.from(files, file => [file.webkitRelativePath.split("/").slice(1).join("/").toLowerCase(), file]);
  const candidates = new Map(entries);
  const launcher = candidates.get("game_start.exe") ?? candidates.get("game_start.swf");
  if (!launcher || !candidates.has("data/top.swf") || !candidates.has("data/day-1.swf")) {
    throw new Error("请选择同时包含 game_start.exe 和 data 文件夹的原版目录。");
  }
  gameFiles = new Map(entries.filter(([path]) => /^data\/[a-z0-9_/-]+\.swf$/.test(path)));
  gameFiles.set("game_start.swf", launcher);

  // Check the selected launcher before starting Ruffle.
  await readMovie("game_start.swf");
  await navigator.serviceWorker.register("local-game-sw.js");
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        navigator.serviceWorker.removeEventListener("controllerchange", controlled);
        reject(new Error("播放器加载超时，请刷新网页后再试。"));
      }, 6000);
      function controlled() {
        clearTimeout(timeout);
        resolve();
      }
      navigator.serviceWorker.addEventListener("controllerchange", controlled, { once: true });
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.removeEventListener("controllerchange", controlled);
        controlled();
      }
    });
  }
  return "./__game/game_start.swf";
}
