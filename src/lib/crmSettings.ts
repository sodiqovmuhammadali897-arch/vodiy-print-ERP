// Sotuv bo'limi → Sozlamalar (2026-11-26; the owner: «etablarni almashtira
// olishim kerak, nomlarini; qo'ng'iroqlar, zadachalar nomini ham; kontaktlardagi
// turlarni ham nomini o'zgartirish, qo'shish»). Saved in crm_settings/main
// (staff read, admin write) and applied to the lists everybody uses.
import { applyStages, applyTaskTypes } from "./crm";
import { applyContactTypes } from "./contacts";

export type StageSetting = { key: string; label: string; color: string };
export type TypeSetting = { key: string; label: string; icon: string };
export type SectionKey = "lidlar" | "zadachalar" | "qongiroqlar" | "tahlil" | "airop" | "qayta" | "kontaktlar" | "baza" | "sozlamalar";
export type CrmSettingsDoc = {
  stages?: StageSetting[];
  sections?: Partial<Record<SectionKey, string>>;
  task_types?: TypeSetting[];
  contact_types?: TypeSetting[];
  open_to_managers?: boolean;
  task_source?: string;
  amo_sync?: boolean;
  talk_target_min?: number;
  /** Mois Zvonki lines (last 4 digits) whose calls reach the ERP; missing = DEFAULT_CALL_LINES, [] = all (meta-webhook/callLines.js). */
  call_lines?: string[];
  /** «Qayta buyurtma»: days for one-time buyers (meta-webhook/reorder.js), default 45. */
  reorder_days?: number;
};

// 2026-12-11 (owner: «myzvonkidan faqat 3377 8855 yozuvlari yetarlik»; 1302 is
// a manager's personal number — «ERGA emas»). Same rule as the server's callLines.js.
export const DEFAULT_CALL_LINES = ["3377", "8855"];
export function cleanCallLines(list: unknown): string[] {
  const out: string[] = [];
  for (const v of Array.isArray(list) ? list : []) {
    const d = String(v ?? "").replace(/\D/g, "").slice(-4);
    if (d.length === 4 && !out.includes(d)) out.push(d);
  }
  return out;
}
let callLines: string[] = [...DEFAULT_CALL_LINES];
export const currentCallLines = () => [...callLines];

export const DEFAULT_SECTIONS: Record<SectionKey, string> = {
  lidlar: "Lidlar",
  zadachalar: "Zadachalar",
  qongiroqlar: "Qo'ng'iroqlar",
  tahlil: "Tahlil",
  airop: "AI ROP",
  qayta: "Qayta buyurtma",
  kontaktlar: "Kontaktlar",
  baza: "Mijozlar bazasi",
  sozlamalar: "Sozlamalar",
};
const sections: Record<SectionKey, string> = { ...DEFAULT_SECTIONS };
export const sectionLabel = (k: SectionKey) => sections[k] || DEFAULT_SECTIONS[k];

export function applyCrmSettings(doc: CrmSettingsDoc | null | undefined) {
  applyStages(doc?.stages);
  applyTaskTypes(doc?.task_types);
  applyContactTypes(doc?.contact_types);
  callLines = Array.isArray(doc?.call_lines) ? cleanCallLines(doc?.call_lines) : [...DEFAULT_CALL_LINES];
  for (const k of Object.keys(DEFAULT_SECTIONS) as SectionKey[]) {
    const v = doc?.sections?.[k];
    sections[k] = v && String(v).trim() ? String(v).trim() : DEFAULT_SECTIONS[k];
  }
}

// A new key for an added stage or type.
export const newKey = (prefix: string) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
