// 화면 설정 (PC 타깃). 게임 로직·UI 좌표는 1280×720 기준이고, 실제 렌더는 1920×1080으로 해서 선명하게 그린다.
export const VIEW = {
  logicalW: 1280,
  logicalH: 720,
  renderW: 1920,
  renderH: 1080,
  /** 월드 카메라 기본 줌 = renderW / logicalW */
  zoom: 1.5,
  /** 커서 방향으로 카메라를 살짝 끌어당기는 양 (논리 px) */
  lookAhead: { x: 90, y: 55, lerp: 5 },
};
