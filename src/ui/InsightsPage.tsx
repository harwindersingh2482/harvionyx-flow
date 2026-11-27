import { computeStats } from './stats';

type Entry = { createdAt: string; text: string; durationSeconds?: number; wordCount?: number; appName?: string; purpose?: 'dictation' | 'command' | 'transform'; originalText?: string; corrections?: number };

function words(entry: Entry) {
  if (typeof entry.wordCount === 'number' && entry.wordCount >= 0) return entry.wordCount;
  return entry.text.trim() ? entry.text.trim().split(/\s+/).length : 0;
}

function dayKey(date: Date) { return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`; }

// Weekly heatmap, top apps and hour-of-day usage from local history only.
export function computeInsights(history: Entry[], now = new Date()) {
  const dictations = history.filter(entry => entry.purpose !== 'transform');
  const byDay = new Map<string, number>();
  const apps = new Map<string, number>();
  const hours = new Array<number>(24).fill(0);
  let aiEdited = 0, corrections = 0, transforms = 0;
  for (const entry of history) {
    if (entry.purpose === 'transform') { transforms++; continue; }
    const created = new Date(entry.createdAt);
    if (!Number.isFinite(created.getTime())) continue;
    const count = words(entry);
    byDay.set(dayKey(created), (byDay.get(dayKey(created)) || 0) + count);
    hours[created.getHours()] += count;
    const app = (entry.appName || '').trim() || 'Unknown app';
    apps.set(app, (apps.get(app) || 0) + count);
    if (entry.originalText) aiEdited++;
    corrections += entry.corrections || 0;
  }
  const days: { key: string; date: Date; words: number }[] = [];
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  start.setDate(start.getDate() - 83);
  for (let i = 0; i < 84; i++) {
    const date = new Date(start); date.setDate(start.getDate() + i);
    days.push({ key: dayKey(date), date, words: byDay.get(dayKey(date)) || 0 });
  }
  const topApps = [...apps.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name, count]) => ({ name, words: count }));
  return { stats: computeStats(dictations, now), days, topApps, hours, aiEdited, corrections, transforms, activeDays: byDay.size };
}

export default function InsightsPage({ history }: { history: Entry[] }) {
  const insights = computeInsights(history);
  const { stats } = insights;
  const maxDay = Math.max(1, ...insights.days.map(day => day.words));
  const maxHour = Math.max(1, ...insights.hours);
  const maxApp = Math.max(1, ...insights.topApps.map(app => app.words));
  const level = (value: number) => (value === 0 ? 0 : Math.min(4, Math.ceil((value / maxDay) * 4)));
  return <div className="insights-page" id="insights">
    <section className="stats-strip" aria-label="Insights summary">
      <div className="stat-tile"><small>Words dictated</small><strong>{stats.words.toLocaleString()}</strong><span>{stats.dictations} dictation{stats.dictations === 1 ? '' : 's'} · {insights.activeDays} active day{insights.activeDays === 1 ? '' : 's'}</span></div>
      <div className="stat-tile"><small>Speaking speed</small><strong>{stats.wordsPerMinute === null ? '—' : stats.wordsPerMinute}<em>{stats.wordsPerMinute === null ? '' : ' WPM'}</em></strong><span>Typing averages about 40 WPM</span></div>
      <div className="stat-tile"><small>Time saved</small><strong>{stats.minutesSaved}<em> min</em></strong><span>Compared with typing</span></div>
      <div className="stat-tile"><small>Streak</small><strong>{stats.streakDays}<em> day{stats.streakDays === 1 ? '' : 's'}</em></strong><span>{insights.aiEdited} AI edited · {insights.corrections} words you fixed · {insights.transforms} transforms</span></div>
    </section>
    <div className="insights-grid">
      <article className="panel"><div className="panel-heading"><div><p className="eyebrow">LAST 12 WEEKS</p><h2>Activity</h2></div></div>
        <div className="heatmap" role="img" aria-label="Words dictated per day over the last 12 weeks">{insights.days.map(day => <i key={day.key} data-level={level(day.words)} aria-hidden="true" />)}</div>
        <div className="heatmap-legend" aria-hidden="true"><span>Less</span>{[0, 1, 2, 3, 4].map(n => <i key={n} data-level={n} />)}<span>More</span></div>
      </article>
      <article className="panel"><div className="panel-heading"><div><p className="eyebrow">WHERE YOU DICTATE</p><h2>Top apps</h2></div></div>
        {insights.topApps.length === 0 ? <p className="empty-state">Dictate into a few apps to see this.</p> : <div className="bar-list">{insights.topApps.map(app => <div className="bar-row" key={app.name}><span>{app.name}</span><div className="bar-track"><b style={{ width: `${Math.max(4, (app.words / maxApp) * 100)}%` }} /></div><small>{app.words.toLocaleString()}</small></div>)}</div>}
      </article>
      <article className="panel"><div className="panel-heading"><div><p className="eyebrow">WHEN YOU DICTATE</p><h2>Hour of day</h2></div></div>
        <div className="hour-chart" role="img" aria-label="Words dictated by hour of day">{insights.hours.map((value, hour) => <div key={hour} className="hour-col"><b style={{ height: `${value ? Math.max(6, (value / maxHour) * 100) : 0}%` }} /><small>{hour % 6 === 0 ? `${hour}:00` : ''}</small></div>)}</div>
      </article>
    </div>
  </div>;
}
