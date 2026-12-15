import { store } from "../main.js";
import { fetchList, refreshLive } from "../content.js";
import { LIST_FILES, LIST_LABELS } from "../overlay.js";
import { tierFiles, difficultyLabel } from "../util.js";

const API = "/api/chat/records";
const EDIT_API = "/api/chat/site-edit";

/** The list owner looks at submitted records here. Accepting one puts it on the list right away. */
export default {
    template: `
        <main class="page-account page-review">
            <div class="review-card">
                <h1>Review submissions</h1>
                <p v-if="!store.isStaff">Only the list owner can see this page.</p>
                <template v-else>
                    <div class="review-bar">
                        <span class="review-count">{{ records.length }} submission(s)</span>
                        <div class="review-tabs">
                            <button v-for="s in statuses" :key="s" type="button" :class="{ active: status === s }" @click="open(s)">
                                {{ s }}<template v-if="s === 'pending' && store.pending"> ({{ store.pending }})</template>
                            </button>
                        </div>
                    </div>
                    <div class="review-bar">
                        <router-link class="review-btn" to="/editor">Level editor</router-link>
                        <button type="button" class="review-btn" :disabled="busy" @click="openOrder(ordering ? ordering.file : '_list')">Level order</button>
                        <button type="button" class="review-btn" @click="open(status)">Refresh</button>
                    </div>
                    <p v-if="error" class="account-error">{{ error }}</p>
                    <p v-if="notice" class="review-notice">{{ notice }}</p>

                    <div v-if="ordering" class="review-panel">
                        <h2>Level order</h2>
                        <p>Move a level up or down, or type the place it should have. Changes show on the site as soon as you save.</p>
                        <div class="review-bar">
                            <select v-model="ordering.file" @change="openOrder(ordering.file)">
                                <option v-for="f in files" :key="f" :value="f">{{ labels[f] }}</option>
                            </select>
                            <button type="button" class="review-btn" :disabled="busy" @click="saveOrder">Save order</button>
                            <button type="button" class="review-btn ghost" :disabled="busy" @click="resetOrder">Reset to file order</button>
                            <button type="button" class="review-btn ghost" @click="ordering = null">Cancel</button>
                        </div>
                        <div class="order-list">
                            <div v-for="(row, i) in ordering.rows" :key="row.path" class="order-row">
                                <input class="order-place" type="number" min="1" :max="ordering.rows.length" :value="i + 1" @change="moveTo(i, $event.target.value)">
                                <span class="order-name">{{ row.name }}</span>
                                <button type="button" class="review-btn ghost" :disabled="i === 0" @click="moveTo(i, i)">Up</button>
                                <button type="button" class="review-btn ghost" :disabled="i === ordering.rows.length - 1" @click="moveTo(i, i + 2)">Down</button>
                            </div>
                        </div>
                    </div>

                    <div v-if="adding" class="review-panel">
                        <h2>Add "{{ adding.name }}" to the list</h2>
                        <p>The record goes live on it as soon as you add it.</p>
                        <form class="panel-form" @submit.prevent="addToList">
                            <label>Level name <input v-model.trim="adding.name" maxlength="60" required></label>
                            <label>Geometry Dash level ID <input v-model.number="adding.id" type="number" min="1" required></label>
                            <label>Creators (separate with commas) <input v-model="adding.creators" maxlength="400" required></label>
                            <label>Publisher <input v-model.trim="adding.author" maxlength="32"></label>
                            <label>Verifier (None if nobody has verified it) <input v-model.trim="adding.verifier" maxlength="32" required></label>
                            <label>Verification video link <input v-model.trim="adding.verification" type="url"></label>
                            <div class="panel-row">
                                <label>List
                                    <select v-model="adding.file">
                                        <option v-for="f in files" :key="f" :value="f">{{ labels[f] }}</option>
                                    </select>
                                </label>
                                <label>Place (empty = last) <input v-model.number="adding.position" type="number" min="1"></label>
                                <label>Percent to qualify <input v-model.number="adding.percentToQualify" type="number" min="1" max="100" required></label>
                            </div>
                            <div class="panel-row">
                                <label>Device
                                    <select v-model="adding.device"><option value="pc">PC</option><option value="mobile">Mobile</option><option value="console">Console</option></select>
                                </label>
                                <label>Difficulty
                                    <select v-model="adding.difficulty">
                                        <option value="">Automatic (by place)</option>
                                        <option v-for="t in tiers" :key="t.id" :value="t.id">{{ t.label }}</option>
                                    </select>
                                </label>
                            </div>
                            <label v-if="adding.file === '_list'" class="account-check"><input type="checkbox" v-model="adding.easy"> Also on Easy Main</label>
                            <div class="review-bar">
                                <button type="submit" class="review-btn" :disabled="busy">Add to the list</button>
                                <button type="button" class="review-btn ghost" @click="adding = null">Cancel</button>
                            </div>
                        </form>
                    </div>

                    <p v-if="loaded && !records.length" class="review-empty">Nothing here.</p>
                    <div v-for="r in records" :key="r.id" class="review-item" :class="r.status">
                        <div class="review-text">
                            <b>{{ r.user }} &middot; {{ r.levelName }} &middot; {{ r.percent }}%</b>
                            <span v-if="r.newLevel">New level, not on the list yet &middot; {{ labels[r.newLevel.list || '_list'] }}{{ r.newLevel.easy && (r.newLevel.list || '_list') === '_list' ? ' + Easy Main' : '' }} &middot; GD ID {{ r.newLevel.id }} &middot; by {{ (r.newLevel.creators || [r.newLevel.creator]).join(', ') }}<template v-if="r.newLevel.publisher"> &middot; published by {{ r.newLevel.publisher }}</template><template v-if="r.newLevel.verifier"> &middot; verified by {{ r.newLevel.verifier }}</template></span>
                            <a :href="r.link" target="_blank" rel="noopener noreferrer">{{ r.link }}</a>
                            <span>{{ r.device }} &middot; {{ r.hz }}Hz &middot; {{ new Date(r.time).toLocaleString() }} &middot; {{ r.status }}</span>
                            <span v-if="r.note">Note: {{ r.note }}</span>
                            <span v-if="r.status === 'accepted' && !r.newLevel">Live on the list now.</span>
                            <span v-if="r.status === 'accepted' && r.newLevel">Accepted. It goes live once the level is added to the list.</span>
                            <span v-if="r.status === 'rejected' && r.reason">Reason: {{ r.reason }}</span>
                        </div>
                        <div class="review-actions">
                            <button v-if="r.status === 'pending' && !r.newLevel" type="button" class="review-btn" :disabled="busy" @click="decide(r, 'accept')">Accept</button>
                            <button v-if="r.status === 'pending' && r.newLevel" type="button" class="review-btn" :disabled="busy" @click="openAdd(r)">Add to list</button>
                            <button v-if="r.status === 'pending'" type="button" class="review-btn ghost" :disabled="busy" @click="decide(r, 'reject')">Reject</button>
                            <button v-if="r.status === 'accepted'" type="button" class="review-btn ghost" :disabled="busy" @click="decide(r, 'reject')">{{ r.newLevel ? 'Undo' : 'Take off the list' }}</button>
                        </div>
                    </div>
                </template>
            </div>
        </main>
    `,
    data: () => ({
        store,
        statuses: ["pending", "accepted", "rejected"],
        status: "pending",
        records: [],
        loaded: false,
        error: "",
        notice: "",
        busy: false,
        files: LIST_FILES,
        labels: LIST_LABELS,
        tiers: tierFiles.map((id) => ({ id, label: difficultyLabel({ difficulty: id }, 1) })),
        ordering: null,
        adding: null,
    }),
    mounted() {
        if (store.isStaff) this.open("pending");
    },
    watch: {
        "store.isStaff"(yes) {
            if (yes) this.open("pending");
        },
    },
    methods: {
        headers() {
            return { "content-type": "application/json", authorization: `Bearer ${store.token}` };
        },
        async open(status) {
            this.status = status;
            this.error = "";
            try {
                const res = await fetch(`${API}?status=${status}`, { headers: this.headers(), cache: "no-store" });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) this.error = data.error || "Could not load.";
                else {
                    this.records = data.records;
                    store.pending = data.pending;
                }
            } catch {
                this.error = "Could not reach the site.";
            }
            this.loaded = true;
        },
        async decide(record, action) {
            const asking = action === "reject" ? (record.status === "accepted" ? "Why is it coming off the list? (you can leave it empty)" : "Why? (the player will see this, you can leave it empty)") : null;
            const reason = asking ? window.prompt(asking, "") : "";
            if (reason === null) return;
            this.busy = true;
            try {
                const res = await fetch(API, { method: "POST", headers: this.headers(), body: JSON.stringify({ action, id: record.id, reason }) });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) this.error = data.error || "That did not work.";
            } catch {
                this.error = "Could not reach the site.";
            }
            this.busy = false;
            await this.open(this.status);
        },

        // ----- level order -----
        async edit(body) {
            this.error = "";
            this.notice = "";
            try {
                const res = await fetch(EDIT_API, { method: "POST", headers: this.headers(), body: JSON.stringify(body) });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) {
                    this.error = data.error || "That did not work.";
                    return null;
                }
                refreshLive();
                return data;
            } catch {
                this.error = "Could not reach the site.";
                return null;
            }
        },
        async openOrder(file) {
            this.adding = null;
            refreshLive();
            const list = (await fetchList(file)) || [];
            this.ordering = { file, rows: list.map(([level, err]) => ({ path: level?.path || err, name: level?.name || err })) };
        },
        moveTo(i, place) {
            const rows = this.ordering.rows;
            const to = Math.min(Math.max(Math.round(Number(place)) || i + 1, 1), rows.length) - 1;
            const [row] = rows.splice(i, 1);
            rows.splice(to, 0, row);
        },
        async saveOrder() {
            this.busy = true;
            const done = await this.edit({ action: "setOrder", file: this.ordering.file, paths: this.ordering.rows.map((r) => r.path) });
            this.busy = false;
            if (done) this.notice = `${this.labels[this.ordering.file]} order saved. It is live on the site now.`;
        },
        async resetOrder() {
            if (!window.confirm("Go back to the order in the files? Your saved order for this list is dropped.")) return;
            this.busy = true;
            const file = this.ordering.file;
            const done = await this.edit({ action: "resetOrder", file });
            this.busy = false;
            if (done) {
                await this.openOrder(file);
                this.notice = `${this.labels[file]} is back to the file order.`;
            }
        },

        // ----- a record for a level that is not on the list yet -----
        openAdd(record) {
            this.ordering = null;
            const given = record.newLevel;
            this.adding = {
                submission: record.id,
                name: given.name,
                id: given.id,
                creators: (given.creators || [given.creator]).join(", "),
                author: given.publisher || (given.creators || [given.creator])[0],
                verifier: given.verifier || "",
                verification: "",
                file: given.list || "_list",
                position: "",
                percentToQualify: 100,
                device: "pc",
                difficulty: "",
                easy: !!given.easy,
            };
        },
        async addToList() {
            const a = this.adding;
            this.busy = true;
            const done = await this.edit({
                action: "addLevel",
                file: a.file,
                position: a.position === "" ? 0 : a.position,
                submission: a.submission,
                fields: { name: a.name, id: a.id, creators: a.creators, author: a.author, verifier: a.verifier, verification: a.verification, percentToQualify: a.percentToQualify, device: a.device, difficulty: a.difficulty, easy: a.file === "_list" && a.easy },
            });
            this.busy = false;
            if (done) {
                this.adding = null;
                this.notice = `${a.name} is on ${this.labels[a.file]} at #${done.rank}, with the record.`;
                await this.open(this.status);
            }
        },
    },
};
