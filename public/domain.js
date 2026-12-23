export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
export function addDays(date, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Number(days));
  return d.toISOString().slice(0,10);
}
export function daysLeft(end, today = todayISO()) {
  return end ? Math.round((Date.parse(`${end}T00:00:00Z`)-Date.parse(`${today}T00:00:00Z`))/86400000) : null;
}
export function laneLabel(address) {
  const m = /^G\/(\d+)$/i.exec(address.trim());
  return m ? `Gali no. ${m[1]}` : address || 'Address not set';
}
export function dueRecords(records, today = todayISO()) {
  return records.filter(r => r.status !== 'Deactive' && r.end && daysLeft(r.end,today) <= 1)
    .sort((a,b) => a.end.localeCompare(b.end));
}
