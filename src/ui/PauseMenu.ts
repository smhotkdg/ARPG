// v0.9.0 일시정지 메뉴 (ESC): 계속하기 / 조작 안내 / 설정 / 키 설정 / 원정 포기 / 게임 종료
import { BIND_ACTIONS, BIND_NAMES, codeToKey, keyLabel, keymapOf, mouseButtonKey, rebind, resetKeybinds, type BindAction } from '../core/keybinds';
import { applyAudio, persist, profile } from '../game/profile';
import { currentKeymap } from '../game/keys';
import { playSfx } from '../audio/sfx';
import { isDesktop, quitGame } from '../platform';
import { clear, el, uiRoot } from './dom';
import { toast } from './Notify';
import { uiStack } from './UiStack';
import { resetTutorials } from './Tutorial';
import { CURSOR_ICONS, CURSOR_NAMES, type CursorKind } from './cursors';

export interface PauseOpts {
  inRun: boolean;
  onResume: () => void;
  onAbandon?: () => void;
  /** 설정이 바뀌면 (HUD 키 이름 등 갱신) */
  onSettingsChanged: () => void;
}

type Page = 'main' | 'guide' | 'settings' | 'keys' | 'abandon';
const PAGE_TITLES: Record<Page, string> = { main: '일시정지', guide: '조작 안내', settings: '설정', keys: '키 설정', abandon: '원정 포기' };

export class PauseMenu {
  readonly root: HTMLDivElement;
  private box: HTMLDivElement;
  private page: Page = 'main';
  private capturing: BindAction | null = null;
  private onCapture = (e: KeyboardEvent) => this.captured(e, codeToKey(e.code));
  /** v0.18.0 마우스 버튼도 지정 (휠·오른쪽·옆 버튼). 왼쪽 버튼은 무시 */
  private onCaptureMouse = (e: MouseEvent) => { const k = mouseButtonKey(e.button); if (k) this.captured(e, k); };
  private blockMenu = (e: Event) => e.preventDefault();
  private stopCapture(menuDelay = 0) {
    window.removeEventListener('keydown', this.onCapture, true);
    window.removeEventListener('mousedown', this.onCaptureMouse, true);
    // 같은 클릭의 브라우저 메뉴(contextmenu는 버튼을 뗄 때 온다)까지 막고 나서 해제
    if (menuDelay > 0) setTimeout(() => window.removeEventListener('contextmenu', this.blockMenu, true), menuDelay);
    else window.removeEventListener('contextmenu', this.blockMenu, true);
  }
  private captured(e: Event, key: string) {
    if (!this.capturing) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    const action = this.capturing;
    this.capturing = null;
    this.stopCapture(1500);
    if (key === 'ESCAPE') { this.render(); return; }   // 지정 취소
    const mode = profile.settings.controlMode;
    const r = rebind(profile.settings.keybinds, mode, action, key);
    if (!r.ok) toast(r.reason);
    else { persist(); playSfx('ui'); if (r.swappedWith) toast(`${BIND_NAMES[r.swappedWith]}과(와) 키를 맞바꿨습니다`); this.opts.onSettingsChanged(); }
    this.render();
  }

  constructor(private opts: PauseOpts) {
    this.root = el('div', 'overlay pause-menu', uiRoot());
    this.box = el('div', 'pause-box', this.root);
    uiStack.push({ id: 'pause', close: () => this.close() });
    this.render();
  }

  get isCapturing() { return this.capturing !== null; }

  private go(p: Page) {
    this.page = p;
    if (p !== 'main') uiStack.push({ id: 'pause-sub', close: () => this.go('main') });
    else uiStack.remove('pause-sub');
    playSfx('ui');
    this.render();
  }

  close() {
    this.stopCapture();
    uiStack.remove('pause-sub'); uiStack.remove('pause');
    this.root.remove();
    this.opts.onResume();
  }

  private render() {
    const b = this.box; clear(b);
    b.dataset.page = this.page;
    el('h1', '', b, PAGE_TITLES[this.page]);
    if (this.page === 'main') this.renderMain(b);
    else if (this.page === 'guide') this.renderGuide(b);
    else if (this.page === 'settings') this.renderSettings(b);
    else if (this.page === 'keys') this.renderKeys(b);
    else this.renderAbandon(b);
    if (this.page !== 'main') {
      const back = el('button', 'btn small pause-back', b, '← 뒤로 (Esc)');
      back.onclick = () => this.go('main');
    }
  }

  private renderMain(b: HTMLElement) {
    const col = el('div', 'pause-col', b);
    const btn = (label: string, fn: () => void, cls = '') => { const x = el('button', `btn ${cls}`, col, label); x.onclick = fn; return x; };
    btn('계속하기', () => this.close(), 'go');
    btn('조작 안내', () => this.go('guide'));
    btn('설정', () => this.go('settings'));
    btn('키 설정', () => this.go('keys'));
    if (this.opts.inRun && this.opts.onAbandon) btn('원정 포기 (사망 처리)', () => this.go('abandon'), 'danger');
    if (isDesktop) btn('게임 종료', () => quitGame());
    el('div', 'hint', col, this.opts.inRun ? '일시정지 중 — 월드가 멈춰 있다' : '베이스캠프');
  }

  private renderGuide(b: HTMLElement) {
    const km = currentKeymap();
    const action = profile.settings.controlMode === 'action';
    const rows: [string, string][] = action
      ? [['WASD', '이동'], ['좌클릭 (유지)', '커서 방향 공격 · 아이템/출구 위에서는 줍기·이동']]
      : [['좌클릭', '이동 · 공격 · 줍기'], ['Shift+좌클릭', '제자리 공격']];
    for (const a of BIND_ACTIONS) rows.push([keyLabel(km[a]), BIND_NAMES[a]]);
    rows.push(['Alt (누르고 있기)', '바닥 아이템 이름 모두 보기'], ['Esc', '맨 위 창 닫기 · 일시정지']);
    const t = el('div', 'guide-table', b);
    for (const [k, v] of rows) el('div', 'guide-row', t, `<kbd>${k}</kbd><span>${v}</span>`);
    el('div', 'town-sec', b, '커서');
    const cur = el('div', 'cursor-legend', b);
    for (const k of Object.keys(CURSOR_ICONS) as CursorKind[]) el('div', 'cursor-item', cur, `<img src="${CURSOR_ICONS[k]}" alt=""><span>${CURSOR_NAMES[k]}</span>`);
    el('div', 'hint', b, '클릭 우선순위: 바닥 아이템 라벨 → 출구·무너진 갱 → 몬스터·파괴 오브젝트 → 빈 바닥. 누른 순간 정해지고 뗄 때까지 바뀌지 않는다.');
  }

  private renderSettings(b: HTMLElement) {
    const s = profile.settings;
    const box = el('div', 'settings', b);
    const row = (label: string, opts: [string, () => boolean, () => void][], hint = '') => {
      const r = el('div', 'set-row', box);
      el('div', 'set-label', r, `${label}${hint ? `<span class="hint">${hint}</span>` : ''}`);
      const g = el('div', 'set-opts', r);
      for (const [name, on, fn] of opts) {
        const x = el('button', `btn small ${on() ? 'on' : ''}`, g, name);
        x.onclick = () => { fn(); persist(); applyAudio(); playSfx('ui'); this.opts.onSettingsChanged(); this.render(); };
      }
    };
    row('조작 모드', [['액션', () => s.controlMode === 'action', () => { s.controlMode = 'action'; }], ['클래식', () => s.controlMode === 'classic', () => { s.controlMode = 'classic'; }]],
      '액션: WASD 이동 + 좌클릭 유지 공격 / 클래식: 클릭 이동·공격');
    row('자동 줍기', [['켬', () => s.autoPickup, () => { s.autoPickup = true; }], ['끔', () => !s.autoPickup, () => { s.autoPickup = false; }]], '석판·해독 노트를 밟으면 줍는다 (골드·구급 상자·심연 파편은 항상)');
    row('바닥 라벨 항상 표시', [['켬', () => s.alwaysLabels, () => { s.alwaysLabels = true; }], ['끔 (Alt)', () => !s.alwaysLabels, () => { s.alwaysLabels = false; }]]);
    row('화면 흔들림', [['끔', () => s.shake === 0, () => { s.shake = 0; }], ['약하게', () => s.shake === 1, () => { s.shake = 1; }], ['보통', () => s.shake === 2, () => { s.shake = 2; }], ['강하게', () => s.shake === 3, () => { s.shake = 3; }]], '기본: 약하게');
    row('줌 효과', [['켬', () => s.zoomFx, () => { s.zoomFx = true; }], ['끔', () => !s.zoomFx, () => { s.zoomFx = false; }]], '강한 타격 때 화면이 살짝 당겨짐');
    row('스킬 시전', [['즉시', () => s.castMode === 'instant', () => { s.castMode = 'instant'; }], ['누르고 떼서', () => s.castMode === 'release', () => { s.castMode = 'release'; }]], '누르고 떼서: 누르는 동안 바닥에 범위 표시');
    row('허공 공격 방지', [['켬', () => s.whiffGuard, () => { s.whiffGuard = true; }], ['끔', () => !s.whiffGuard, () => { s.whiffGuard = false; }]], '액션 모드: 적이 없는 바닥을 누르면 휘두르지 않고 걷는다 · Shift+클릭 = 제자리 공격');
    row('사거리 표시', [['항상', () => s.rangeDisplay === 'always', () => { s.rangeDisplay = 'always'; }], ['공격할 때만', () => s.rangeDisplay === 'attack', () => { s.rangeDisplay = 'attack'; }], ['끄기', () => s.rangeDisplay === 'off', () => { s.rangeDisplay = 'off'; }]], '발밑에 주력 스킬 사거리 · 사거리 밖 적 위에서는 붉게');
    row('발굴 타이밍 보조', [['켬', () => s.digAssist, () => { s.digAssist = true; }], ['끔', () => !s.digAssist, () => { s.digAssist = false; }]], '발굴 미니게임의 좋은 구간을 넓힌다');
    row('구역 이동 확인', [['항상 묻기', () => s.exitConfirm === 'always', () => { s.exitConfirm = 'always'; }], ['희귀 이상 남았을 때만', () => s.exitConfirm === 'rare', () => { s.exitConfirm = 'rare'; }], ['묻지 않기', () => s.exitConfirm === 'never', () => { s.exitConfirm = 'never'; }]], '다음 구역 계단을 누르면 바닥에 남은 아이템·정예·탐험률을 보여 준다');
    row('도트 선명 모드', [['켬', () => s.pixelCrisp, () => { s.pixelCrisp = true; }], ['끔', () => !s.pixelCrisp, () => { s.pixelCrisp = false; }]], '캐릭터 도트를 정수 배율(화면 2배)로 — 끄면 2.25배로 조금 더 크지만 도트 크기가 고르지 않음');
    row('플레이어 그림', [['손 분리형', () => (s.playerArt ?? 'hand') === 'hand', () => { s.playerArt = 'hand'; }], ['기존', () => s.playerArt === 'legacy', () => { s.playerArt = 'legacy'; }]], '손 분리형: 팔 없는 몸 + 떠 있는 두 손이 무기를 쥐고 휘두름 (v0.19.0) · 기존: 무기별 몸체 그림');
    row('이동 중 바라보는 방향', [['이동 방향', () => (s.moveFacing ?? 'move') === 'move', () => { s.moveFacing = 'move'; }], ['항상 커서 (트윈스틱)', () => s.moveFacing === 'cursor', () => { s.moveFacing = 'cursor'; }]], '이동 방향: 걸어가는 쪽을 보고, 공격·우클릭 행동·시전 중(과 멈춘 뒤 0.25초)에만 커서 쪽 · 항상 커서: WASD로 움직여도 커서를 겨눈 채 (뒷걸음질 가능)');
    row('각인 홈 표시', [['항상', () => s.socketDisplay === 'always', () => { s.socketDisplay = 'always'; }], ['마우스 올렸을 때', () => s.socketDisplay === 'hover', () => { s.socketDisplay = 'hover'; }]], '아이템 그림 위에 홈·박힌 석판');
    const lv = (get: () => number, set: (v: number) => void): [string, () => boolean, () => void][] =>
      [0, 0.25, 0.5, 0.75, 1].map((v) => [`${v * 100}%`, () => Math.abs(get() - v) < 0.13, () => set(v)]);
    row('전체 볼륨', lv(() => s.masterVolume, (v) => { s.masterVolume = v; }));
    row('효과음', lv(() => s.sfxVolume, (v) => { s.sfxVolume = v; }));
    row('환경음', lv(() => s.ambientVolume, (v) => { s.ambientVolume = v; }), '층별 바람·물방울·벌레·심연의 웅웅거림');
    row('음소거', [['켬', () => s.muted, () => { s.muted = true; }], ['끔', () => !s.muted, () => { s.muted = false; }]]);
    row('피해 숫자', [['전부', () => s.damageNumbers === 'all', () => { s.damageNumbers = 'all'; }], ['합산', () => s.damageNumbers === 'merged', () => { s.damageNumbers = 'merged'; }], ['치명타만', () => s.damageNumbers === 'crit', () => { s.damageNumbers = 'crit'; }], ['끄기', () => s.damageNumbers === 'off', () => { s.damageNumbers = 'off'; }]], '합산: 같은 적에게 0.3초 안에 들어간 피해를 한 숫자로');
    row('저체력 경고', [['켬', () => s.lowHpFx, () => { s.lowHpFx = true; }], ['끔', () => !s.lowHpFx, () => { s.lowHpFx = false; }]], '체력 30% 이하: 화면 가장자리 붉은 빛 + 심장 박동');
    row('미니맵', [['켬', () => s.minimap, () => { s.minimap = true; }], ['끔', () => !s.minimap, () => { s.minimap = false; }]]);
    row('미니맵 크기', [['작게', () => s.minimapSize === 's', () => { s.minimapSize = 's'; }], ['보통', () => s.minimapSize === 'm', () => { s.minimapSize = 'm'; }], ['크게', () => s.minimapSize === 'l', () => { s.minimapSize = 'l'; }]]);
    const tr = el('button', 'btn small', box, '튜토리얼 전체 다시 보기 (초기화)');
    tr.onclick = () => { resetTutorials(); playSfx('ui'); toast('튜토리얼을 초기화했습니다 — 각 화면에 처음 들어갈 때 다시 나온다'); };
    const k = el('button', 'btn', box, '키 설정 ▶');
    k.onclick = () => this.go('keys');
  }

  private renderKeys(b: HTMLElement) {
    const mode = profile.settings.controlMode;
    const km = keymapOf(mode, profile.settings.keybinds);
    el('div', 'hint', b, `${mode === 'action' ? '액션' : '클래식'} 모드 키 — 버튼을 누른 뒤 새 키(또는 마우스 오른쪽·휠·옆 버튼)를 누르세요. 다른 행동이 쓰던 키면 서로 맞바꿉니다.${mode === 'action' ? ' (WASD는 이동 전용)' : ''}`);
    const t = el('div', 'keys-table', b);
    for (const a of BIND_ACTIONS) {
      const r = el('div', 'key-row', t);
      el('span', '', r, BIND_NAMES[a]);
      const x = el('button', `btn small keycap ${this.capturing === a ? 'capturing' : ''}`, r, this.capturing === a ? '키를 누르세요…' : keyLabel(km[a]));
      x.dataset.action = a;
      x.onclick = () => {
        this.capturing = a;
        window.addEventListener('keydown', this.onCapture, true);
        window.addEventListener('mousedown', this.onCaptureMouse, true);
        window.addEventListener('contextmenu', this.blockMenu, true);
        this.render();
      };
    }
    const reset = el('button', 'btn small', b, '기본값으로');
    reset.onclick = () => { resetKeybinds(profile.settings.keybinds, mode); persist(); playSfx('ui'); this.opts.onSettingsChanged(); toast('키 설정을 기본값으로 되돌렸습니다'); this.render(); };
  }

  private renderAbandon(b: HTMLElement) {
    el('div', 'desc', b, '원정을 포기하면 <b style="color:#ff6a6a">사망과 똑같이 처리</b>됩니다 — 가방·반입 장비를 잃고 안전 주머니만 남습니다.');
    const row = el('div', 'pause-col', b);
    const yes = el('button', 'btn danger', row, '포기한다');
    yes.onclick = () => { const f = this.opts.onAbandon; this.close(); f?.(); };
    const no = el('button', 'btn', row, '취소');
    no.onclick = () => this.go('main');
  }
}
