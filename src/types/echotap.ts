export type Language = 'bm' | 'zh';
export type CardMode = 'learn' | 'express';
export type CardTint = 'c1' | 'c2' | 'c3' | 'c4';
export type ScreenName = 'home' | 'learn' | 'express' | 'pin' | 'teacher';

export interface Card {
  id: string;
  mode: CardMode;
  labelBM: string;
  labelZH: string;
  image: string;      
  audioBM: string;   
  audioZH: string;   
  order: number;
  visible: boolean;
  tint: CardTint;
}

export interface AppSettings {
  lang: Language;
  volume: number;       // 0 ~ 1
  visibleCount: number; // 1 ~ 20
}