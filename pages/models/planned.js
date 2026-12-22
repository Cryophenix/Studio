import urls from 'virtual:studio-urls/{content}/plan.json';

const ROUTE = '/api/models/plan';
const [url = null] = Object.values(urls);

export async function readPlan() {
  if (!url) return null;
  const answer = await fetch(url, { cache: 'no-store' }).catch(() => null);
  return answer?.ok ? answer.json() : null;
}

export async function decide({ table, row, column }, status) {
  const answer = await fetch(ROUTE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ table, row, column, status }) });
  const said = await answer.json();
  if (!answer.ok) throw new Error(said.error ?? `${ROUTE} answered ${answer.status}`);
  return said;
}
