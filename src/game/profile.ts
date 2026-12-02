// 계정 프로필 싱글톤 (석판 보관함 · 도감 · 힌트)
import { loadProfile, saveProfile, type Profile } from '../core/save';

export let profile: Profile = loadProfile();
export function persist() { saveProfile(profile); }
export function reloadProfile() { profile = loadProfile(); return profile; }
