// Draws one metric (src/metrics.ts) as inline SVG or HTML on the server. No library, no JavaScript in the browser.
// Colours come from public/theme.css, so the chart follows the site's look.

import { raw } from 'hono/html';
import type { Child } from 'hono/jsx';
import type { Metric } from './metrics.ts';

/** One colour per series, in this order. */
const COLOURS = ['--accent', '--link', '--note', '--warn', '--key', '--silver', '--bronze'];
const colour = (i: number) => `var(${COLOURS[i % COLOURS.length]})`;
/** The data table under a chart stops here, so a map of thousands of dots stays a small page. */
const MAX_TABLE_ROWS = 200;

/** A number, or text that is one (PostgreSQL's numeric type arrives as text, such as '75.3'). Anything else is undefined. */
function num(v: unknown): number | undefined {
  if (typeof v === 'number') return v;
  return typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : undefined;
}

/** 1234.5 as "1,234.5". A column name ending in % puts a % after the number. */
function show(column: string, v: unknown): string {
  const n = num(v);
  if (n === undefined) return v === null || v === undefined ? '' : String(v);
  return (
    n.toLocaleString('en-US', { maximumFractionDigits: 2 }) + (column.endsWith('%') ? '%' : '')
  );
}

/** The columns after the first that hold only numbers: the series of a line chart. */
const seriesColumns = (m: Metric) =>
  m.columns.slice(1).filter((c) => m.rows.every((r) => r[c] === null || num(r[c]) !== undefined));

/** A step for about `count` ticks that is 1, 2 or 5 times a power of ten. */
function niceStep(span: number, count: number): number {
  const raw = span / count || 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const r1 = (n: number) => Math.round(n * 10) / 10;

function Legend({ names }: { names: string[] }) {
  return (
    <p>
      {names.map((name, i) => (
        <>
          <span style={`color:${colour(i)}`}>■</span> {name}{' '}
        </>
      ))}
    </p>
  );
}

function Line({ m }: { m: Metric }) {
  const series = seriesColumns(m);
  if (series.length === 0)
    throw new Error(
      'A line chart needs a first column of labels and at least one column of numbers.',
    );
  const values = m.rows.flatMap((r) => series.map((c) => num(r[c]))).filter((v) => v !== undefined);
  const step = niceStep(Math.max(...values, 0) - Math.min(...values, 0), 5);
  const lo = Math.floor(Math.min(...values, 0) / step) * step;
  const hi = Math.max(Math.ceil(Math.max(...values, 0) / step) * step, lo + step);
  const [left, right, top, bottom, W, H] = [52, 10, 10, 24, 420, 260];
  const x = (i: number) =>
    m.rows.length === 1
      ? (left + W - right) / 2
      : left + ((W - left - right) * i) / (m.rows.length - 1);
  const y = (v: number) => H - bottom - ((H - top - bottom) * (v - lo)) / (hi - lo);
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  const every = Math.ceil(m.rows.length / 8);
  return (
    <>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={m.title}
        style="width:100%;height:auto;font-size:11px"
      >
        {ticks.map((t) => (
          <>
            <line x1={left} x2={W - right} y1={y(t)} y2={y(t)} style="stroke:var(--line)" />
            <text x={left - 6} y={y(t) + 4} text-anchor="end" style="fill:var(--muted)">
              {show('', t)}
            </text>
          </>
        ))}
        {m.rows.map((r, i) =>
          i % every === 0 ? (
            <text x={x(i)} y={H - 6} text-anchor="middle" style="fill:var(--muted)">
              {String(r[m.columns[0]])}
            </text>
          ) : null,
        )}
        {series.map((c, s) => {
          const points = m.rows.flatMap((r, i) =>
            num(r[c]) === undefined ? [] : [[x(i), y(num(r[c])!)]],
          );
          return (
            <>
              <polyline
                points={points.map((p) => p.map(r1).join(',')).join(' ')}
                style={`fill:none;stroke:${colour(s)};stroke-width:2`}
              />
              {m.rows.map((r, i) =>
                num(r[c]) === undefined ? null : (
                  <circle cx={r1(x(i))} cy={r1(y(num(r[c])!))} r="3" style={`fill:${colour(s)}`}>
                    <title>{`${r[m.columns[0]]}, ${c}: ${show(c, r[c])}`}</title>
                  </circle>
                ),
              )}
            </>
          );
        })}
      </svg>
      <Legend names={series} />
    </>
  );
}

/** A label cut into at most two lines of `width` characters, with … when it still does not fit. */
function wrap(label: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of label.split(' ')) {
    const last = lines.length - 1;
    if (last >= 0 && lines[last].length + 1 + word.length <= width) lines[last] += ' ' + word;
    else lines.push(word);
  }
  if (lines.length <= 2) return lines;
  return [
    lines[0],
    lines
      .slice(1)
      .join(' ')
      .slice(0, width - 1) + '…',
  ];
}

function Bar({ m }: { m: Metric }) {
  const [labelCol, valueCol] = [m.columns[0], seriesColumns(m)[0]];
  if (!valueCol)
    throw new Error('A bar chart needs a first column of labels and a column of numbers.');
  const values = m.rows.map((r) => num(r[valueCol]) ?? 0);
  const [lo, hi] = [Math.min(...values, 0), Math.max(...values, 0)];
  const [W, labelW, rowH] = [420, 150, 30];
  // Room at the left for a negative bar's number, and at the right for a positive one's.
  const [x0, x1] = [labelW + 6 + (lo < 0 ? 46 : 0), W - 56];
  const x = (v: number) => x0 + ((x1 - x0) * (v - lo)) / (hi - lo || 1);
  const H = m.rows.length * rowH + 4;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={m.title}
      style="width:100%;height:auto;font-size:11px"
    >
      {m.rows.map((r, i) => {
        const v = values[i];
        const label = String(r[labelCol]);
        const mid = i * rowH + rowH / 2 + 2;
        const lines = wrap(label, 22);
        return (
          <g>
            <title>{`${label}: ${show(valueCol, v)}`}</title>
            <text x="0" y={mid + 4 - (lines.length - 1) * 6} style="fill:var(--fg)">
              {lines.map((line, k) => (
                <tspan x="0" dy={k ? 12 : 0}>
                  {line}
                </tspan>
              ))}
            </text>
            <rect
              x={r1(Math.min(x(0), x(v)))}
              y={mid - 8}
              width={r1(Math.abs(x(v) - x(0)))}
              height="16"
              style={`fill:${v < 0 ? 'var(--warn)' : 'var(--accent)'}`}
            />
            <text
              x={r1(v < 0 ? x(v) - 4 : x(v) + 4)}
              y={mid + 4}
              text-anchor={v < 0 ? 'end' : 'start'}
              style="fill:var(--fg)"
            >
              {show(valueCol, v)}
            </text>
          </g>
        );
      })}
      <line x1={x(0)} x2={x(0)} y1="0" y2={H} style="stroke:var(--muted)" />
    </svg>
  );
}

function Tiles({ m }: { m: Metric }) {
  const row = m.rows[0] ?? {};
  return (
    <div class="tiles">
      {m.columns.map((c) => (
        <div>
          <strong>{show(c, row[c])}</strong>
          <small>{c}</small>
        </div>
      ))}
    </div>
  );
}

function Table({ m, limit = Infinity }: { m: Metric; limit?: number }) {
  return (
    <table>
      <thead>
        <tr>
          {m.columns.map((c) => (
            <th
              style={m.rows.some((r) => typeof r[c] === 'number') ? 'text-align:right' : undefined}
            >
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {m.rows.slice(0, limit).map((r) => (
          <tr>
            {m.columns.map((c) => (
              <td style={typeof r[c] === 'number' ? 'text-align:right' : undefined}>
                {typeof r[c] === 'number' ? show(c, r[c]) : String(r[c] ?? '')}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Dots({ m }: { m: Metric }) {
  if (!m.columns.includes('latitude') || !m.columns.includes('longitude')) {
    throw new Error('A dots chart needs columns named latitude and longitude.');
  }
  const dots = m.rows.flatMap((r) => {
    const [lat, lon] = [num(r.latitude), num(r.longitude)];
    return lat === undefined || lon === undefined
      ? []
      : [{ lat, lon, value: num(r.value) ?? 1, kind: String(r.kind ?? '') }];
  });
  if (dots.length === 0) return <p>No points.</p>;
  const kinds = [...new Set(dots.map((d) => d.kind))];
  const [minLat, maxLat] = [
    Math.min(...dots.map((d) => d.lat)),
    Math.max(...dots.map((d) => d.lat)),
  ];
  const [minLon, maxLon] = [
    Math.min(...dots.map((d) => d.lon)),
    Math.max(...dots.map((d) => d.lon)),
  ];
  // A degree of longitude is shorter than a degree of latitude by cos(latitude); fit the box with that squeeze.
  const squeeze = Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const [W, pad] = [420, 8];
  const scale = Math.min(
    (W - 2 * pad) / ((maxLon - minLon) * squeeze || 1),
    520 / (maxLat - minLat || 1),
  );
  const H = (maxLat - minLat) * scale + 2 * pad;
  const left = (W - (maxLon - minLon) * squeeze * scale) / 2;
  const maxValue = Math.max(...dots.map((d) => d.value));
  return (
    <>
      <svg
        viewBox={`0 0 ${W} ${r1(H)}`}
        role="img"
        aria-label={m.title}
        style="width:100%;height:auto"
      >
        {kinds.map((kind, k) => (
          <g style={`fill:${colour(k)};fill-opacity:.7`}>
            {/* Built as one string: thousands of JSX nodes would make the page slow. Only numbers and the escaped kind go in. */}
            {raw(
              dots
                .filter((d) => d.kind === kind)
                .map((d) => {
                  const [cx, cy] = [
                    left + (d.lon - minLon) * squeeze * scale,
                    pad + (maxLat - d.lat) * scale,
                  ];
                  const r = 0.8 + 3.2 * Math.sqrt(d.value / maxValue);
                  return `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r)}"><title>${escapeHtml(kind ? kind + ': ' : '')}${show('', d.value)}</title></circle>`;
                })
                .join(''),
            )}
          </g>
        ))}
      </svg>
      {kinds.length > 1 && <Legend names={kinds} />}
    </>
  );
}

const drawing: Record<Metric['chart'], (props: { m: Metric }) => Child> = {
  line: Line,
  bar: Bar,
  tiles: Tiles,
  table: (props) => <Table {...props} />,
  dots: Dots,
};

/** The whole box for one metric: title, notes, the picture and its data. A broken metric shows its error here and nothing else. */
export function Chart({ m }: { m: Metric }) {
  let picture: Child;
  try {
    if (m.error) throw new Error(m.error);
    picture = m.rows.length === 0 ? <p>No rows.</p> : drawing[m.chart]({ m });
  } catch (err) {
    picture = <p class="error">{`${m.file}: ${(err as Error).message}`}</p>;
  }
  const showData = !m.error && m.rows.length > 0 && m.chart !== 'table';
  return (
    <figure data-chart={m.chart}>
      <figcaption>{m.title}</figcaption>
      {m.notes.map((note) => (
        <p>
          <small>{note}</small>
        </p>
      ))}
      {picture}
      {showData && (
        <details>
          <summary>Data</summary>
          <Table m={m} limit={MAX_TABLE_ROWS} />
          {m.rows.length > MAX_TABLE_ROWS && (
            <p>
              <small>
                The first {MAX_TABLE_ROWS} of {m.rows.length} rows.
              </small>
            </p>
          )}
        </details>
      )}
    </figure>
  );
}
