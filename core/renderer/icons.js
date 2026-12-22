"use strict";

/**
 * Line icons for the core UI (24x24, stroke = currentColor). Drawn for this project.
 * icon("home") -> <svg> element. Plugins: RLC.icon(name).
 */
const PATHS = {
  home: "M3 11.5 12 4l9 7.5M5.5 9.8V20h4.8v-5.2h3.4V20h4.8V9.8",
  trophy: "M8 4h8v5.5a4 4 0 0 1-8 0V4ZM8 6H4.5v1.5A3.5 3.5 0 0 0 8 11M16 6h3.5v1.5A3.5 3.5 0 0 1 16 11M12 13.5V17M8.5 20h7M9.5 17h5v3h-5z",
  users: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c.4-3.6 3-5.5 6.5-5.5s6.1 1.9 6.5 5.5M16 4.3a3.4 3.4 0 0 1 0 6.4M18 14.8c2 .6 3.3 2.4 3.5 5.2",
  search: "M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13ZM15.4 15.4 20.5 20.5",
  close: "M6 6 18 18M18 6 6 18",
  medal: "M7 3h10l-3 6h-4L7 3ZM12 21a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11ZM12 13.2l1 2 2.2.3-1.6 1.5.4 2.2-2-1.1-2 1.1.4-2.2-1.6-1.5 2.2-.3 1-2Z",
  chart: "M4 20h16M6.5 17v-5M10.5 17V7M14.5 17v-7M18.5 17V4.5",
  gear: "M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4ZM19.4 13.5l1.6 1.2-1.8 3.1-1.9-.7a7.6 7.6 0 0 1-2 1.1l-.3 2H11l-.3-2a7.6 7.6 0 0 1-2-1.1l-1.9.7L5 14.7l1.6-1.2a7.4 7.4 0 0 1 0-3L5 9.3l1.8-3.1 1.9.7a7.6 7.6 0 0 1 2-1.1L11 3.8h3.6l.3 2a7.6 7.6 0 0 1 2 1.1l1.9-.7 1.8 3.1-1.6 1.2a7.4 7.4 0 0 1 0 3Z",
  calendar: "M4.5 6.5h15v13h-15zM4.5 10.5h15M8.5 4v4M15.5 4v4M8 14h2M11 14h2M14 14h2M8 17h2M11 17h2",
  coin: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM14.6 9.2c-.4-.9-1.4-1.5-2.6-1.5-1.5 0-2.6.8-2.6 2s1.1 1.7 2.6 2c1.6.3 2.7.9 2.7 2.2s-1.2 2.2-2.7 2.2c-1.3 0-2.4-.6-2.8-1.6M12 6v1.7M12 16.1V18",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5c.6-4 3.6-6 7.5-6s6.9 2 7.5 6",
  car: "M3.5 15.5v-2.8l2.2-4.4a2 2 0 0 1 1.8-1.1h7.3a2 2 0 0 1 1.6.8l2.6 3.4 1.8.7a1 1 0 0 1 .7 1v2.4h-2M3.5 15.5h1.8M9.5 15.5h5M6.3 9.8h11.2M7.5 17.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM16.5 17.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  play: "M8 5.5v13l10.5-6.5L8 5.5Z",
  forward: "M4.5 6.5v11L12 12 4.5 6.5ZM12 6.5v11l7.5-5.5L12 6.5Z",
  pause: "M7 5.5h3.5v13H7zM13.5 5.5H17v13h-3.5z",
  bracket: "M3.5 5h5v4h-5zM3.5 15h5v4h-5zM8.5 7h3v10h-3M11.5 12h3M14.5 10h6v4h-6z",
  chevron: "M9.5 5.5 16 12l-6.5 6.5",
  back: "M14.5 5.5 8 12l6.5 6.5",
  check: "m5 12.5 4.5 4.5L19 7.5",
  star: "m12 3.8 2.5 5.2 5.6.8-4.1 3.9 1 5.6-5-2.7-5 2.7 1-5.6-4.1-3.9 5.6-.8L12 3.8Z",
  news: "M4.5 5.5h12v14h-10a2 2 0 0 1-2-2v-12ZM16.5 9.5h3v8a2 2 0 0 1-2 2h-1M7.5 9h6M7.5 12.5h6M7.5 16h4",
  inbox: "M4 13.5 6.5 5.5h11l2.5 8M4 13.5V19h16v-5.5h-5l-1 2h-4l-1-2H4Z",
  menu: "M4.5 7h15M4.5 12h15M4.5 17h15",
  plug: "M9 3.5v4M15 3.5v4M7 7.5h10v3.5a5 5 0 0 1-10 0V7.5ZM12 16v4.5",
  pulse: "M3.5 12.5h4l2-5 4 10 2-5h5",
  exit: "M14 4.5h4.5v15H14M10 8l-4 4 4 4M6 12h9",
  save: "M5 4.5h11l3 3v12H5zM8 4.5v5h7v-5M8 19.5v-6h8v6",
  edit: "M4 20l1-4.6L15.6 4.8a2 2 0 0 1 2.8 0l.8.8a2 2 0 0 1 0 2.8L8.6 19 4 20ZM13.8 6.6l3.6 3.6",
  trash: "M5 7h14M9.5 7V4.5h5V7M7 7l1 12.5h8L17 7",
  target: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 12.5a.5.5 0 1 0 0-1",
  chat: "M4.5 5.5h15v10h-9l-4 3.5v-3.5h-2z",
  briefcase: "M4 8h16v11H4zM9 8V5.5h6V8M4 12.5h16",
  dumbbell: "M3.5 12h17M6.5 8v8M17.5 8v8M4 9.5v5M20 9.5v5",
  swap: "M7 4 3.5 7.5 7 11M3.5 7.5h15M17 13l3.5 3.5L17 20M20.5 16.5h-15",
  shuffle: "M3.5 7h3.2c1.6 0 2.8.8 3.7 2.1l3.2 5.8c.9 1.3 2.1 2.1 3.7 2.1h3.2M17.5 4l3 3-3 3M3.5 17h3.2c1.6 0 2.8-.8 3.7-2.1M13.6 9.1c.9-1.3 2.1-2.1 3.7-2.1h3.2M17.5 14l3 3-3 3",
  refresh: "M20 12a8 8 0 1 1-2.4-5.7M20 4v4.5h-4.5",
  shirt: "M8.5 4 3.5 6.8l1.8 4 2.2-.9V20h9v-10.1l2.2.9 1.8-4-5-2.8a3.6 3.6 0 0 1-7 0Z",
  eye: "M2.8 12S6 5.8 12 5.8 21.2 12 21.2 12 18 18.2 12 18.2 2.8 12 2.8 12ZM12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6Z",
  flag: "M5.5 21V4M5.5 4.6c4-2 7.5 2 13 0v9c-5.5 2-9-2-13 0",
  shield: "M12 3.5 5 6v5.5c0 4.3 2.8 7.3 7 9 4.2-1.7 7-4.7 7-9V6Z",
  alert: "M12 4 2.8 19.5h18.4ZM12 10v4.5M12 17v.3",
  plus: "M12 5v14M5 12h14",
  info: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM12 11v5.5M12 7.6v.4",
  globe: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17ZM3.5 12h17M12 3.5c2.3 2.4 3.4 5.2 3.4 8.5s-1.1 6.1-3.4 8.5c-2.3-2.4-3.4-5.2-3.4-8.5S9.7 5.9 12 3.5Z",
};

const NS = "http://www.w3.org/2000/svg";

function icon(name, size) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size || 20));
  svg.setAttribute("height", String(size || 20));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("rlc-icon");
  const p = document.createElementNS(NS, "path");
  p.setAttribute("d", PATHS[name] || PATHS.info);
  if (name === "play" || name === "forward" || name === "pause" || name === "star") p.setAttribute("fill", "currentColor");
  svg.appendChild(p);
  return svg;
}

module.exports = { icon, names: Object.keys(PATHS) };
