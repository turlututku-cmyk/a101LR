import { round, score } from './score.js';
import { HIGH_HZ_LIMIT } from './util.js';
import { livePaths, liveLevel } from './overlay.js';

/**
 * Path to directory containing `_list.json` and all levels
 */
const dir = '/data';

/**
 * What the owner changed live: records accepted on the review page, and edits of the lists
 * (level order, level info, removed levels, changed records). Asked for once per page load; if the
 * server cannot be reached the list just shows what is in the files.
 */
let live;
export function fetchLive() {
    live ??= fetch('/api/chat/records?scope=live', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : {}))
        .then((data) => ({ records: data.records || [], overlay: data.overlay || {} }))
        .catch(() => ({ records: [], overlay: {} }));
    return live;
}

/** Forget the saved answer, so the next list load sees changes made a moment ago. */
export function refreshLive() {
    live = undefined;
}

async function fileJson(url) {
    try {
        const res = await fetch(url);
        return res.ok ? await res.json() : null;
    } catch {
        return null;
    }
}

export async function fetchList(file = '_list') {
    const [base, { records: submitted, overlay }] = await Promise.all([fileJson(`${dir}/${file}.json`), fetchLive()]);
    if (!base) {
        console.error(`Failed to load list.`);
        return null;
    }
    return await Promise.all(
        livePaths(base, overlay, file).map(async (path, rank) => {
            // a level added on the website has no file of its own
            const fromFile = overlay.levels?.[path]?.new ? null : await fileJson(`${dir}/${path}.json`);
            const level = liveLevel(fromFile, overlay, path);
            if (!level) {
                console.error(`Failed to load level #${rank + 1} ${path}.`);
                return [null, path];
            }
            const records = [...level.records];
            // a record written in the level's file wins over an accepted submission of the same player
            for (const { level: levelPath, ...record } of submitted) {
                if (levelPath !== path) continue;
                if (records.some((r) => r.user.toLowerCase() === record.user.toLowerCase())) continue;
                records.push(record);
            }
            return [
                {
                    ...level,
                    path,
                    records: records.sort(
                        (a, b) => b.percent - a.percent,
                    ),
                },
                null,
            ];
        }),
    );
}


export async function fetchPacks() {
    try {
        const packsResult = await fetch(`${dir}/_packs.json`);
        return await packsResult.json();
    } catch {
        console.error("Failed to load packs.");
        return null;
    }
}

export async function fetchEditors() {
    try {
        const editorsResults = await fetch(`${dir}/_editors.json`);
        const editors = await editorsResults.json();
        return editors;
    } catch {
        return null;
    }
}

export async function fetchLeaderboard() {
    const list = await fetchList();

    const scoreMap = {};
    const errs = [];
    list.forEach(([level, err], rank) => {
        if (err) {
            errs.push(err);
            return;
        }

        // Verification
        const verifier = Object.keys(scoreMap).find(
            (u) => u.toLowerCase() === level.verifier.toLowerCase(),
        ) || level.verifier;
        scoreMap[verifier] ??= {
            verified: [],
            completed: [],
            progressed: [],
        };
        const { verified } = scoreMap[verifier];
        verified.push({
            rank: rank + 1,
            level: level.name,
            path: level.path,
            device: level.device,
            score: score(rank + 1, 100, level.percentToQualify),
            link: level.verification,
        });

        // Records
        level.records.forEach((record) => {
            if (Number(record.hz) > HIGH_HZ_LIMIT) return;

            const user = Object.keys(scoreMap).find(
                (u) => u.toLowerCase() === record.user.toLowerCase(),
            ) || record.user;
            scoreMap[user] ??= {
                verified: [],
                completed: [],
                progressed: [],
            };
            const { completed, progressed } = scoreMap[user];
            if (record.percent === 100) {
                completed.push({
                    rank: rank + 1,
                    level: level.name,
                    path: level.path,
                    device: record.device,
                    score: score(rank + 1, 100, level.percentToQualify),
                    link: record.link,
                });
                return;
            }

            progressed.push({
                rank: rank + 1,
                level: level.name,
                path: level.path,
                device: record.device,
                percent: record.percent,
                score: score(rank + 1, record.percent, level.percentToQualify),
                link: record.link,
            });
        });
    });

    // Wrap in extra Object containing the user and total score
    const res = Object.entries(scoreMap).map(([user, scores]) => {
        const { verified, completed, progressed } = scores;
        const total = [verified, completed, progressed]
            .flat()
            .reduce((prev, cur) => prev + cur.score, 0);

        return {
            user,
            total: round(total),
            ...scores,
        };
    });

    // Sort by total score
    return [res.sort((a, b) => b.total - a.total), errs];
}
