/**
 * The owner's live edits of the lists (level order, level info, removed levels, record changes).
 * They are saved on the server and laid over the files in /data, so the files stay as they are.
 * The website and the server both use these two functions so they always agree.
 */
export const LIST_FILES = ['_list', '_aill', '_atpll'];
export const LIST_LABELS = { _list: 'Main list', _aill: 'AILL', _atpll: 'ATPLL' };

/** The paths of a list in live order: the owner's saved order first, then anything the file added since. */
export function livePaths(base, overlay, file) {
    const removed = overlay?.removed || {};
    const saved = overlay?.order?.[file];
    const paths = saved ? [...saved, ...(base || []).filter((p) => !saved.includes(p))] : [...(base || [])];
    return paths.filter((p) => !removed[p]);
}

/**
 * One level with the owner's changes laid over it. `base` is the level's file (null for a level that
 * was added on the website). Records the owner removed or changed are applied here.
 */
export function liveLevel(base, overlay, path) {
    const edit = overlay?.levels?.[path];
    if (!base && !edit) return null;
    const level = base ? { ...base, ...(edit || {}) } : { ...edit };
    delete level.new;
    const changes = overlay?.records?.[path];
    let records = [...(base ? base.records || [] : edit.records || [])];
    if (changes) {
        const removed = changes.removed || {};
        const changed = changes.changed || {};
        records = records
            .filter((r) => !(String(r.user).toLowerCase() in removed))
            .map((r) => changed[String(r.user).toLowerCase()] || r);
    }
    level.records = records;
    return level;
}
