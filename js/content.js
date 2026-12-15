import { round, score } from './score.js';
import { HIGH_HZ_LIMIT } from './util.js';

/**
 * Path to directory containing `_list.json` and all levels
 */
const dir = '/data';

/**
 * Records the owner accepted on the review page. They are live on the list at once.
 * Asked for once per page load; if the server cannot be reached the list just shows the file records.
 */
let liveRecords;
function fetchLiveRecords() {
    liveRecords ??= fetch('/api/chat/records?scope=live', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : { records: [] }))
        .then((data) => data.records || [])
        .catch(() => []);
    return liveRecords;
}

export async function fetchList(file = '_list') {
    const listResult = await fetch(`${dir}/${file}.json`);
    const live = await fetchLiveRecords();
    try {
        const list = await listResult.json();
        return await Promise.all(
            list.map(async (path, rank) => {
                const levelResult = await fetch(`${dir}/${path}.json`);
                try {
                    const level = await levelResult.json();
                    const records = [...level.records];
                    // a record written in the level's file wins over an accepted submission of the same player
                    for (const { level: levelPath, ...record } of live) {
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
                } catch {
                    console.error(`Failed to load level #${rank + 1} ${path}.`);
                    return [null, path];
                }
            }),
        );
    } catch {
        console.error(`Failed to load list.`);
        return null;
    }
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
