// 계정 프로필 싱글톤 (석판 보관함 · 도감 · 힌트)
import { loadProfile, saveProfile, type Profile } from '../core/save';
import { setAudioSettings } from '../audio/sfx';

export let profile: Profile = loadProfile();
export function persist() { saveProfile(profile); }
/** v0.15.0 소리 설정을 오디오 엔진에 반영 */
export function applyAudio() {
  const st = profile.settings;
  setAudioSettings({ master: st.masterVolume, sfx: st.sfxVolume, ambient: st.ambientVolume, muted: st.muted });
}
export function reloadProfile() { profile = loadProfile(); return profile; }
