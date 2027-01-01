// When the order will be ready — the day AND the hour are asked for every
// new real order (the owner, 2027-01-01: «zakaz kirgizayotganda srok kuni va
// soati so'ralsin majburiy»); the customer's «qabul qilindi» SMS says both.
// Drafts and orders entered before this keep whatever they have.

// 08:00 … 21:00, every half hour — a plain 24-hour list on every computer.
export const READY_TIMES: string[] = Array.from({ length: 27 }, (_, i) => {
  const m = 8 * 60 + i * 30;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
});

export function deadlineProblem(
  o: { deadline?: string | null; deadline_time?: string | null; order_date?: string | null },
  s: { asDraft: boolean; isNew: boolean; wasDraft: boolean },
): string | null {
  if (s.asDraft || !(s.isNew || s.wasDraft)) return null;
  if (!o.deadline) return "Buyurtma qaysi kuni tayyor bo'lishini tanlang («Mijoz» qadamida).";
  if (!o.deadline_time) return "Buyurtma soat nechada tayyor bo'lishini tanlang («Mijoz» qadamida).";
  if (o.order_date && o.deadline.slice(0, 10) < o.order_date.slice(0, 10)) return "Tayyor bo'lish kuni buyurtma sanasidan oldin bo'lmasin.";
  return null;
}
