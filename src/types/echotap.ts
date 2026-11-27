export type Language = 'bm' | 'zh';
export type CardMode = 'learn' | 'express';
export type ExpressCategory = 'needs' | 'feelings';
export type ScreenName = 'home' | 'learn' | 'express' | 'pin' | 'teacher';

export interface Card {
  id: string;
  mode: CardMode;
  category?: ExpressCategory;
  labelBM: string;            
  labelZH: string;            
  sentenceBM: string;        
  sentenceZH: string;         
  image: string;              
  audioBM: string;
  audioZH: string;
  order: number;
  visible: boolean;
}

export interface AppSettings {
  lang: Language;
  volume: number;       // 0 ~ 1
  visibleCount: number; // 1 ~ 20
}