// 실행 환경 추상화: Electron(PC/Steam) 이면 preload가 노출한 window.desktop 사용, 아니면 브라우저 API
interface DesktopApi {
  isDesktop: true;
  toggleFullscreen(): Promise<boolean>;
  isFullscreen(): Promise<boolean>;
  quit(): void;
  steam: { status(): Promise<{ active: boolean; reason: string }>; unlockAchievement(id: string): void };
}
const desktop = (window as unknown as { desktop?: DesktopApi }).desktop;

export const isDesktop = !!desktop;

export async function toggleFullscreen(): Promise<boolean> {
  if (desktop) return desktop.toggleFullscreen();
  if (document.fullscreenElement) { await document.exitFullscreen(); return false; }
  await document.documentElement.requestFullscreen().catch(() => {});
  return !!document.fullscreenElement;
}

export function quitGame() { desktop?.quit(); }

/** Steam 업적 (Steam 비활성 환경에서는 아무 일도 하지 않음) */
export function unlockAchievement(id: string) { desktop?.steam.unlockAchievement(id); }
