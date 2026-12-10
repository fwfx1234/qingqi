// 设计图标：path 数据来自 docs/design/icons/*.svg，编码成 data URI 交给 Image 渲染。
// 设计稿图标用 currentColor；这里统一替换为青瓷主色，深色由主题 primary token 提供。
import { Image, colorScheme } from "nsh";

export type IconName =
  | "launcher" | "capture" | "api" | "remote" | "clipboard" | "json"
  | "download" | "image" | "qr" | "settings" | "display" | "shield"
  | "tray" | "about" | "zap" | "terminal";

const PATHS: Record<IconName, string> = {
  launcher: '<circle cx="10" cy="10" r="6.5" fill="none" stroke="#3E7C74" stroke-width="1.6"/><path d="M15 15L20 20" stroke="#3E7C74" stroke-width="1.6" stroke-linecap="round"/>',
  capture: '<path d="M2 12h4l2-5 3 10 2-7 2 4h7" fill="none" stroke="#3E7C74" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  api: '<path d="M9 7L4 12l5 5M15 7l5 5-5 5" fill="none" stroke="#3E7C74" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  remote: '<rect x="3" y="5" width="18" height="12" rx="2" fill="none" stroke="#3E7C74" stroke-width="1.6"/><path d="M3 9h18M6 20h12" stroke="#3E7C74" stroke-width="1.6" stroke-linecap="round"/>',
  clipboard: '<rect x="5" y="4.5" width="14" height="16.5" rx="2.5" fill="none" stroke="#3E7C74" stroke-width="1.6"/><rect x="9" y="2" width="6" height="3.5" rx="1.6" fill="#3E7C74"/><path d="M9 10h6M9 13h4" stroke="#3E7C74" stroke-width="1.6" stroke-linecap="round"/>',
  json: '<path d="M6 2.5H4.6A2.6 2.6 0 002 5.1v2.6a2.6 2.6 0 00-1.8 2.6 2.6 2.6 0 001.8 2.6v2.6a2.6 2.6 0 002.6 2.6H6M18 2.5h1.4A2.6 2.6 0 0122 5.1v2.6a2.6 2.6 0 011.8 2.6 2.6 2.6 0 01-1.8 2.6v2.6a2.6 2.6 0 01-2.6 2.6H18" fill="none" stroke="#3E7C74" stroke-width="1.6" stroke-linecap="round"/><circle cx="12" cy="6" r="1" fill="#3E7C74"/><circle cx="12" cy="12" r="1" fill="#3E7C74"/><circle cx="12" cy="18" r="1" fill="#3E7C74"/>',
  download: '<path d="M12 3v12m0 0l-4-4m4 4l4-4M4 19h16" fill="none" stroke="#3E7C74" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2.5" fill="none" stroke="#3E7C74" stroke-width="1.6"/><circle cx="8.5" cy="9" r="1.5" fill="#3E7C74"/><path d="M4 17l5-5 3 3 3-4 5 6" fill="none" stroke="#3E7C74" stroke-width="1.6" stroke-linejoin="round"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1" fill="none" stroke="#3E7C74" stroke-width="1.6"/><rect x="14" y="3" width="7" height="7" rx="1" fill="none" stroke="#3E7C74" stroke-width="1.6"/><rect x="3" y="14" width="7" height="7" rx="1" fill="none" stroke="#3E7C74" stroke-width="1.6"/><path d="M14 14h3v3h-3zM19 19h2v2h-2zM14 20h3M20 14v3" fill="#3E7C74"/>',
  settings: '<circle cx="12" cy="12" r="3" fill="none" stroke="#3E7C74" stroke-width="1.6"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" stroke="#3E7C74" stroke-width="1.6" stroke-linecap="round"/>',
  display: '<rect x="2.5" y="4" width="19" height="13" rx="2" fill="none" stroke="#3E7C74" stroke-width="1.6"/><path d="M9 20h6M12 17v3" stroke="#3E7C74" stroke-width="1.6" stroke-linecap="round"/>',
  shield: '<path d="M12 2.5l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6z" fill="none" stroke="#3E7C74" stroke-width="1.6" stroke-linejoin="round"/>',
  tray: '<path d="M3 14h5l1.5 2h5L16 14h5v5a2 2 0 01-2 2H5a2 2 0 01-2-2z" fill="none" stroke="#3E7C74" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 9l4-4 4 4M12 5v7" fill="none" stroke="#3E7C74" stroke-width="1.6" stroke-linecap="round"/>',
  about: '<circle cx="12" cy="12" r="9" fill="none" stroke="#3E7C74" stroke-width="1.6"/><path d="M12 11v6M12 7.5v.5" stroke="#3E7C74" stroke-width="1.8" stroke-linecap="round"/>',
  zap: '<path d="M13 2L5 13h6l-1 9 8-11h-6z" fill="none" stroke="#3E7C74" stroke-width="1.6" stroke-linejoin="round"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="#3E7C74" stroke-width="1.6"/><path d="M7 9l3 3-3 3M13 15h4" fill="none" stroke="#3E7C74" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
};

function dataUri(name: IconName): string {
  // 设计稿的图标是单色模板：跟随主题的 primary，深色下用更亮的青瓷。
  const color = colorScheme() === "dark" ? "#8BBDB4" : "#3E7C74";
  const body = PATHS[name].split("#3E7C74").join(color);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${body}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function Icon(props: { name: IconName; size?: number }) {
  const size = props.size ?? 20;
  return <Image src={dataUri(props.name)} style={{ width: size, height: size }} />;
}
