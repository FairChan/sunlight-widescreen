import { mountGame } from "./local-game.js";

const screen = document.querySelector("#screen");
const mount = document.querySelector("#movie");
const setup = document.querySelector("#setup");
const folder = document.querySelector("#game-folder");
const start = document.querySelector("#start");
const fullscreen = document.querySelector("#fullscreen");
const status = document.querySelector("#status");
const canvas = document.querySelector("#extension");
const context = canvas.getContext("2d");
const backgrounds = new Map([
  ["day-1", "day1-entry.png"],
  ["day-1-2", "day1-closeup.png"],
].map(([scene, file]) => {
  const image = new Image();
  image.addEventListener("load", drawExtension);
  image.src = `backgrounds/${file}`;
  return [scene, image];
}));

let current = { name: "launcher", width: 640, height: 480 };

function drawExtension() {
  const { name, width, height, frame } = current;
  const { width: wide, height: tall } = canvas;
  const opening = name === "day-1" && frame === 1;
  context.fillStyle = opening ? "#181b26" : name === "top" ? "#a3b6dc" : "#100f0e";
  context.fillRect(0, 0, wide, tall);

  if (name === "top") {
    context.fillStyle = "#c3d0e9";
    context.fillRect(0, 15, wide, 56);
  }
  const background = opening ? undefined : backgrounds.get(name);
  if (background?.complete && background.naturalWidth) {
    context.drawImage(background, 0, 0, wide, tall);
  }

  mount.style.width = `${Math.min(100, 100 * width / height / (16 / 9))}%`;
  screen.dataset.scene = name;
  screen.dataset.frame = frame ?? "";
  screen.dataset.extended = String(name === "top" || Boolean(background));
}

function sceneChanged(message) {
  const parts = /^wide-stage:([a-z0-9_-]+),(\d+),(\d+),(\d+)$/.exec(message);
  if (!parts) return;
  const [, name, width, height, frame] = parts;
  current = { name, width: Number(width), height: Number(height), frame: Number(frame) };
  drawExtension();
}

start.addEventListener("click", () => {
  folder.value = "";
  folder.click();
});

folder.addEventListener("change", async () => {
  if (!folder.files.length) return;
  start.disabled = true;
  status.textContent = "正在读取原版文件…";
  status.hidden = false;
  let player;
  try {
    const url = await mountGame(folder.files);
    const ruffle = window.RufflePlayer.newest();
    player = ruffle.createPlayer();
    const api = player.ruffle();
    mount.append(player);
    await api.load({
      url,
      autoplay: "off",
      unmuteOverlay: "hidden",
      allowNetworking: "internal",
      openUrlMode: "deny",
      contextMenu: "off",
      scale: "showAll",
      forceScale: true,
      forceAlign: true,
      salign: "",
      letterbox: "off",
      wmode: "transparent"
    });
    api.traceObserver = sceneChanged;
    setup.hidden = true;
    fullscreen.hidden = false;
    api.resume();
    status.hidden = true;
  } catch (error) {
    player?.remove();
    setup.hidden = false;
    fullscreen.hidden = true;
    start.disabled = false;
    status.hidden = false;
    status.textContent = error instanceof Error ? error.message : "无法启动原作，请检查所选文件夹。";
  }
});

fullscreen.addEventListener("click", async () => {
  if (document.fullscreenElement) {
    await document.exitFullscreen();
  } else {
    await document.querySelector("#viewport").requestFullscreen();
  }
});

drawExtension();
