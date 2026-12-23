import { readFile, writeFile, mkdir, link, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { P2_VERSION, p2Defaults, p2Timeline } from '../src/pendulum-v2.mjs';
import { pendulumTarget } from '../src/pendulum-strategy.mjs';

// Publish each set of official results once. The input files retain the underlying observations.
export async function archivePendulum(directory, features, original, now = new Date().toISOString()) {
  if (!features || !original || features.errors?.length || original.errors?.length) return;
  if (features.strategyVersion !== P2_VERSION) throw new Error('钟摆数据版本不匹配');
  const end = pendulumTarget(now);
  const results = [];
  for (const mode of ['review', 'vintage']) {
    const timeline = p2Timeline(features.observations, original.observations, now, { ...p2Defaults(end), mode });
    for (const r of timeline.values()) {
      const details = r.details.map((d) => ({
        indicatorId: d.id,
        rawValue: d.rawValue,
        referenceYears: d.referenceYears,
        L: d.L,
        K: d.K,
        rule: d.rule,
        weight: d.weight,
        pointsX3: d.pointsX3,
        contribution: d.contribution,
        source: d.row?.source,
        availableAt: d.availableAt,
        revision: d.row?.revision,
        reason: d.reason,
      }));
      results.push({ ...r, details });
    }
  }
  const last = results.find((r) => r.mode === 'review' && r.year === end);
  const dir = join(directory, '钟摆V2结果');
  const path = join(dir, last.inputSnapshotId + '-' + last.configVersion + '.json');
  await mkdir(dir, { recursive: true });
  const temp = path + '.' + process.pid + '.tmp';
  await writeFile(temp, JSON.stringify(results) + '\n', { flag: 'wx' });
  try {
    await link(temp, path);
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
  } finally {
    await unlink(temp);
  }
  return path;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = fileURLToPath(new URL('../data/市场总览/', import.meta.url));
  const load = async (k) => JSON.parse(await readFile(join(dir, 'market-pendulum' + k + '.json'), 'utf8'));
  await archivePendulum(dir, await load('-v2'), await load(''));
}
