// Which Bosh sahifa a person gets (2026-12-28, the owner: «bosh sahifa
// ma'lumotlari faqat umumiy manga ko'rinsin, ishlab chiqarishdagilarga umuman
// 0, managerlarga faqat o'ziniki»; mockup approved «Boshla»):
//   owner  — an admin who is not a manager account: the company totals;
//   seller — a sales manager: only their own numbers, whatever orders_scope says;
//   work   — everyone else: today's production work, no money.
import type { Staff } from "./permissions";

export type HomeKind = "owner" | "seller" | "work";

export function homeKind(staff: Pick<Staff, "role" | "position" | "report_manager_id"> | null | undefined): HomeKind {
  if (!staff) return "work";
  if (staff.role === "admin" && !staff.report_manager_id) return "owner";
  // A set Lavozim decides; without one, the link to a Managerlar record does.
  if (staff.position) return staff.position === "sales" ? "seller" : "work";
  return staff.report_manager_id ? "seller" : "work";
}
