import { store } from "../main.js";
import { fetchList, fetchLive, refreshLive } from "../content.js";
import { LIST_FILES, LIST_LABELS } from "../overlay.js";
import { tierFiles, difficultyLabel, isEasyLevel } from "../util.js";

const EDIT_API = "/api/chat/site-edit";

/** The list owner edits levels and records here. Changes show on the site as soon as they are saved. */
export default {
    template: `
        <main class="page-account page-review">
            <div class="review-card">
                <h1>Level editor</h1>
                <p v-if="!store.isStaff">Only the list owner can see this page.</p>
                <template v-else>
                    <div class="review-bar">
                        <router-link class="review-btn" to="/review">Back to review</router-link>
                        <button type="button" class="review-btn" :disabled="busy" @click="load">Refresh</button>
                    </div>
                    <p v-if="error" class="account-error">{{ error }}</p>
                    <p v-if="notice" class="review-notice">{{ notice }}</p>

                    <div class="review-bar">
                        <select v-model="file">
                            <option value="">All lists</option>
                            <option v-for="f in files" :key="f" :value="f">{{ labels[f] }}</option>
                        </select>
                        <input v-model="search" type="search" placeholder="Find a level" class="editor-search">
                    </div>
                    <div class="order-list editor-picks">
                        <button v-for="row in matches" :key="row.file + row.path" type="button" class="editor-pick" :class="{ active: row.path === selected }" @click="pick(row)">
                            <span class="editor-rank">{{ labels[row.file] }} #{{ row.rank }}</span>
                            <span class="order-name">{{ row.level.name }}</span>
                        </button>
                        <p v-if="loaded && !matches.length" class="review-empty">No levels found.</p>
                    </div>

                    <div v-if="removedLevels.length" class="review-panel">
                        <h2>Removed levels</h2>
                        <div v-for="removed in removedLevels" :key="removed.path" class="order-row">
                            <span class="order-name">{{ removed.name }}</span>
                            <button type="button" class="review-btn" :disabled="busy" @click="restoreLevel(removed.path)">Restore</button>
                        </div>
                    </div>

                    <div v-if="form && current" class="review-panel">
                        <h2>{{ current.level.name }}</h2>
                        <form class="panel-form" @submit.prevent="saveLevel">
                            <label>Level name <input v-model.trim="form.name" maxlength="60" required></label>
                            <label>Geometry Dash level ID <input v-model.number="form.id" type="number" min="1" required></label>
                            <label>Creators (separate with commas) <input v-model="form.creators" maxlength="400" required></label>
                            <label>Publisher <input v-model.trim="form.author" maxlength="32" required></label>
                            <label>Verifier (None if nobody has verified it) <input v-model.trim="form.verifier" maxlength="32" required></label>
                            <label>Verification video link <input v-model.trim="form.verification" type="url"></label>
                            <div class="panel-row">
                                <label>Percent to qualify <input v-model.number="form.percentToQualify" type="number" min="1" max="100" required></label>
                                <label>Device
                                    <select v-model="form.device"><option value="pc">PC</option><option value="mobile">Mobile</option><option value="console">Console</option></select>
                                </label>
                                <label>Difficulty
                                    <select v-model="form.difficulty">
                                        <option value="">Automatic (by place)</option>
                                        <option v-for="t in tiers" :key="t.id" :value="t.id">{{ t.label }}</option>
                                    </select>
                                </label>
                            </div>
                            <label v-if="current.file === '_list'" class="account-check"><input type="checkbox" v-model="form.easy"> On Easy Main</label>
                            <div class="review-bar">
                                <button type="submit" class="review-btn" :disabled="busy">Save level</button>
                                <button type="button" class="review-btn ghost" :disabled="busy" @click="removeLevel">Delete level</button>
                            </div>
                            <p class="review-hint">Delete takes the level off every list. You can restore it from Removed levels.</p>
                        </form>

                        <h2>Records</h2>
                        <p v-if="!current.level.records.length" class="review-empty">No records yet.</p>
                        <div v-for="record in current.level.records" :key="record.user" class="editor-record">
                            <form v-if="recordForm && recordForm.original === record.user" class="panel-form" @submit.prevent="saveRecord">
                                <label>Player name <input v-model.trim="recordForm.user" maxlength="32" required></label>
                                <label>Video <input v-model.trim="recordForm.link" type="url" required></label>
                                <div class="panel-row">
                                    <label>Percent <input v-model.number="recordForm.percent" type="number" min="1" max="100" required></label>
                                    <label>Refresh rate (Hz) <input v-model.number="recordForm.hz" type="number" min="1" max="1000" required></label>
                                    <label>Device
                                        <select v-model="recordForm.device"><option value="pc">PC</option><option value="mobile">Mobile</option><option value="console">Console</option></select>
                                    </label>
                                </div>
                                <div class="review-bar">
                                    <button type="submit" class="review-btn" :disabled="busy">Save record</button>
                                    <button type="button" class="review-btn ghost" @click="recordForm = null">Cancel</button>
                                </div>
                            </form>
                            <div v-else class="order-row">
                                <span class="order-name"><b>{{ record.user }}</b> {{ record.percent }}% &middot; {{ record.hz }}Hz &middot; {{ record.device }}</span>
                                <button type="button" class="review-btn ghost" @click="editRecord(record)">Edit</button>
                                <button type="button" class="review-btn ghost" :disabled="busy" @click="deleteRecord(record)">Delete</button>
                            </div>
                        </div>
                        <template v-if="deletedRecords.length">
                            <h2>Deleted records</h2>
                            <div v-for="record in deletedRecords" :key="record.key" class="order-row">
                                <span class="order-name"><b>{{ record.user }}</b> {{ record.percent }}%</span>
                                <button type="button" class="review-btn" :disabled="busy" @click="restoreRecord(record.key)">Restore</button>
                            </div>
                        </template>
                    </div>
                </template>
            </div>
        </main>
    `,
    data: () => ({
        store,
        files: LIST_FILES,
        labels: LIST_LABELS,
        tiers: tierFiles.map((id) => ({ id, label: difficultyLabel({ difficulty: id }, 1) })),
        file: "",
        search: "",
        rows: [],
        overlay: {},
        selected: "",
        form: null,
        recordForm: null,
        loaded: false,
        busy: false,
        error: "",
        notice: "",
    }),
    computed: {
        matches() {
            const query = this.search.trim().toLowerCase();
            return this.rows.filter((row) => (!this.file || row.file === this.file) && (!query || row.level.name.toLowerCase().includes(query) || row.path.includes(query)));
        },
        current() {
            return this.rows.find((row) => row.path === this.selected) || null;
        },
        removedLevels() {
            return Object.entries(this.overlay.removed || {}).map(([path, name]) => ({ path, name }));
        },
        deletedRecords() {
            const removed = this.overlay.records?.[this.selected]?.removed || {};
            return Object.entries(removed).map(([key, record]) => ({ ...record, key }));
        },
    },
    mounted() {
        if (store.isStaff) this.load();
    },
    watch: {
        "store.isStaff"(yes) {
            if (yes) this.load();
        },
    },
    methods: {
        headers() {
            return { "content-type": "application/json", authorization: `Bearer ${store.token}` };
        },
        async load() {
            refreshLive();
            const [{ overlay }, ...lists] = await Promise.all([fetchLive(), ...LIST_FILES.map((f) => fetchList(f))]);
            this.overlay = overlay;
            this.rows = lists.flatMap((list, i) => (list || []).map(([level], rank) => (level ? { file: LIST_FILES[i], path: level.path, rank: rank + 1, level } : null)).filter(Boolean));
            this.loaded = true;
            if (this.current) this.fill();
            else {
                this.selected = "";
                this.form = null;
            }
        },
        fill() {
            const level = this.current.level;
            this.form = {
                name: level.name,
                id: level.id,
                creators: (level.creators?.length ? level.creators : [level.author]).join(", "),
                author: level.author || "",
                verifier: level.verifier || "",
                verification: level.verification || "",
                percentToQualify: Number(level.percentToQualify) || 100,
                device: level.device || "pc",
                difficulty: tierFiles.includes(level.difficulty) ? level.difficulty : "",
                easy: isEasyLevel(level),
            };
            this.recordForm = null;
        },
        pick(row) {
            this.selected = row.path;
            this.notice = "";
            this.error = "";
            this.fill();
        },
        async edit(body, message) {
            this.busy = true;
            this.error = "";
            this.notice = "";
            try {
                const res = await fetch(EDIT_API, { method: "POST", headers: this.headers(), body: JSON.stringify(body) });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) this.error = data.error || "That did not work.";
                else {
                    this.notice = message;
                    await this.load();
                }
            } catch {
                this.error = "Could not reach the site.";
            }
            this.busy = false;
        },
        saveLevel() {
            const fields = { ...this.form };
            // Easy Main is a view of the Main list only
            if (this.current.file !== "_list") delete fields.easy;
            return this.edit({ action: "saveLevel", path: this.selected, fields }, "Saved. It is live on the site now.");
        },
        removeLevel() {
            const { path, level } = this.current;
            if (!window.confirm(`Take ${level.name} off the list? You can restore it later.`)) return;
            this.selected = "";
            this.form = null;
            return this.edit({ action: "removeLevel", path }, `${level.name} is off the list.`);
        },
        restoreLevel(path) {
            return this.edit({ action: "restoreLevel", path }, "Restored.");
        },
        editRecord(record) {
            this.recordForm = { original: record.user, user: record.user, link: record.link, percent: record.percent, hz: record.hz, device: record.device || "pc" };
        },
        saveRecord() {
            const { original, ...record } = this.recordForm;
            return this.edit({ action: "editRecord", path: this.selected, user: original, record }, "Record saved.");
        },
        deleteRecord(record) {
            if (!window.confirm(`Delete ${record.user}'s record?`)) return;
            return this.edit({ action: "deleteRecord", path: this.selected, user: record.user }, "Record deleted.");
        },
        restoreRecord(key) {
            return this.edit({ action: "restoreRecord", path: this.selected, user: key }, "Record restored.");
        },
    },
};
