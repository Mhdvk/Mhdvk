#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const loginArg = process.argv.find((arg) => !arg.startsWith("--") && arg !== process.argv[0] && arg !== process.argv[1]);
const login = process.env.GITHUB_LOGIN || process.env.GITHUB_REPOSITORY_OWNER || loginArg || "Mhdvk";
const token = process.env.GH_STATS_TOKEN || process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
const outputPath = process.env.OUTPUT_PATH || "assets/contribution-graph.svg";
const daysToShow = Number.parseInt(process.env.DAYS || "31", 10);
const sampleMode = process.argv.includes("--sample") || process.env.SAMPLE === "1";

function toISODate(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date, days) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function buildDateRange(endDate, count) {
  const start = addDays(endDate, -(count - 1));
  return Array.from({ length: count }, (_, index) => toISODate(addDays(start, index)));
}

function normalizeDays(rawDays, range) {
  const counts = new Map(rawDays.map((day) => [day.date, Number(day.count) || 0]));
  return range.map((date) => ({ date, count: counts.get(date) || 0 }));
}

async function fetchGraphQLDays(range) {
  if (!token) throw new Error("No GitHub token available for GraphQL request");

  const from = `${range[0]}T00:00:00Z`;
  const to = `${range[range.length - 1]}T23:59:59Z`;
  const query = `
    query($login: String!, $from: DateTime!, $to: DateTime!) {
      user(login: $login) {
        contributionsCollection(from: $from, to: $to) {
          contributionCalendar {
            weeks {
              contributionDays {
                date
                contributionCount
              }
            }
          }
        }
      }
    }
  `;

  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "mhdvk-profile-contribution-graph",
    },
    body: JSON.stringify({ query, variables: { login, from, to } }),
  });

  if (!response.ok) {
    throw new Error(`GitHub GraphQL request failed: ${response.status} ${response.statusText}`);
  }

  const payload = await response.json();
  if (payload.errors?.length) {
    throw new Error(`GitHub GraphQL errors: ${payload.errors.map((error) => error.message).join("; ")}`);
  }

  const weeks = payload.data?.user?.contributionsCollection?.contributionCalendar?.weeks || [];
  return weeks.flatMap((week) =>
    (week.contributionDays || []).map((day) => ({ date: day.date, count: day.contributionCount })),
  );
}

async function fetchHtmlDays() {
  const response = await fetch(`https://github.com/users/${encodeURIComponent(login)}/contributions`, {
    headers: { "User-Agent": "mhdvk-profile-contribution-graph" },
  });

  if (!response.ok) {
    throw new Error(`GitHub contributions page request failed: ${response.status} ${response.statusText}`);
  }

  const html = await response.text();
  const days = [];
  const cellPattern = /data-date="(\d{4}-\d{2}-\d{2})"[^>]*data-count="(\d+)"/g;
  let match;
  while ((match = cellPattern.exec(html)) !== null) {
    days.push({ date: match[1], count: Number(match[2]) });
  }

  if (days.length > 0) return days;

  const tooltipPattern = /data-date="(\d{4}-\d{2}-\d{2})"[\s\S]{0,500}?(?:(\d+)\s+contributions?|No contributions)/g;
  while ((match = tooltipPattern.exec(html)) !== null) {
    days.push({ date: match[1], count: match[2] ? Number(match[2]) : 0 });
  }

  return days;
}

function sampleDays(range) {
  return range.map((date, index) => ({
    date,
    count: [0, 1, 0, 2, 3, 1, 0, 0, 4, 2, 1, 5, 3, 0, 1, 2, 6, 4, 2, 0, 1, 3, 2, 0, 5, 7, 3, 1, 0, 2, 4][index % 31],
  }));
}

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatShortDate(isoDate) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function renderSvg(days) {
  const width = 1000;
  const height = 320;
  const margin = { top: 58, right: 36, bottom: 48, left: 54 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const maxCount = Math.max(5, ...days.map((day) => day.count));
  const total = days.reduce((sum, day) => sum + day.count, 0);
  const generated = toISODate(new Date());

  const xFor = (index) => margin.left + (days.length === 1 ? plotWidth / 2 : (index / (days.length - 1)) * plotWidth);
  const yFor = (count) => margin.top + plotHeight - (count / maxCount) * plotHeight;
  const points = days.map((day, index) => `${xFor(index).toFixed(1)},${yFor(day.count).toFixed(1)}`).join(" ");
  const areaPath = `M ${xFor(0).toFixed(1)},${(margin.top + plotHeight).toFixed(1)} L ${points.replaceAll(" ", " L ")} L ${xFor(days.length - 1).toFixed(1)},${(margin.top + plotHeight).toFixed(1)} Z`;
  const yTicks = [0, Math.ceil(maxCount / 2), maxCount];
  const xTickIndexes = [0, Math.floor((days.length - 1) / 2), days.length - 1];

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title desc">
  <title id="title">${escapeXml(login)} contribution graph</title>
  <desc id="desc">Daily GitHub contributions for the last ${days.length} days. Total: ${total}.</desc>
  <defs>
    <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#f778ba" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="#f778ba" stop-opacity="0.04"/>
    </linearGradient>
  </defs>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="14" fill="#161b22" stroke="#30363d"/>
  <text x="${width / 2}" y="34" text-anchor="middle" font-family="Segoe UI, Ubuntu, sans-serif" font-size="22" font-weight="600" fill="#e6edf3">${escapeXml(login)}'s Contribution Graph</text>
  <text x="${width - margin.right}" y="34" text-anchor="end" font-family="Segoe UI, Ubuntu, sans-serif" font-size="13" fill="#8b949e">Last ${days.length} days · ${total} contributions</text>
  ${yTicks
    .map(
      (tick) => `
  <line x1="${margin.left}" y1="${yFor(tick).toFixed(1)}" x2="${width - margin.right}" y2="${yFor(tick).toFixed(1)}" stroke="#30363d" stroke-width="1" stroke-dasharray="4 5"/>
  <text x="${margin.left - 12}" y="${(yFor(tick) + 4).toFixed(1)}" text-anchor="end" font-family="Segoe UI, Ubuntu, sans-serif" font-size="12" fill="#8b949e">${tick}</text>`,
    )
    .join("")}
  <path d="${areaPath}" fill="url(#area)"/>
  <polyline points="${points}" fill="none" stroke="#f778ba" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
  ${days
    .map(
      (day, index) =>
        `<circle cx="${xFor(index).toFixed(1)}" cy="${yFor(day.count).toFixed(1)}" r="3.2" fill="#f778ba"><title>${day.date}: ${day.count} contributions</title></circle>`,
    )
    .join("\n  ")}
  ${xTickIndexes
    .map(
      (index) =>
        `<text x="${xFor(index).toFixed(1)}" y="${height - 18}" text-anchor="middle" font-family="Segoe UI, Ubuntu, sans-serif" font-size="12" fill="#8b949e">${formatShortDate(days[index].date)}</text>`,
    )
    .join("\n  ")}
  <text x="${margin.left}" y="${height - 18}" font-family="Segoe UI, Ubuntu, sans-serif" font-size="11" fill="#6e7681">Generated ${generated}</text>
</svg>
`;
}

async function main() {
  const range = buildDateRange(new Date(), daysToShow);
  let rawDays;

  if (sampleMode) {
    rawDays = sampleDays(range);
  } else {
    try {
      rawDays = await fetchGraphQLDays(range);
    } catch (graphqlError) {
      console.warn(`GraphQL fetch failed, trying public contributions page: ${graphqlError.message}`);
      rawDays = await fetchHtmlDays();
    }
  }

  const days = normalizeDays(rawDays, range);
  const svg = renderSvg(days);
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, svg, "utf8");
  console.log(`Wrote ${outputPath} for ${login} (${days.length} days)`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
