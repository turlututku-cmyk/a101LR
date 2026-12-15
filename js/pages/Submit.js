import { store } from "../main.js";
import { fetchList } from "../content.js";

const API = "/api/chat/records";
const LEGACY_FROM = 75;

/** Send in a record. The list staff look at it and add it to the list by hand. */
export default {
    template: `
        <main class="page-account">
            <div class="account-card">
                <h1>Submit a record</h1>
                <p>Only the list owner sees submissions. An accepted record goes on the list right away. You can also use <a href="https://discord.gg/KFsZ34NFAY" target="_blank" rel="noopener noreferrer">the Discord form</a>.</p>

                <p v-if="!store.username">Log in to submit records. <router-link to="/login">Log in</router-link></p>
                <form v-else @submit.prevent="send">
                    <label>Level
                        <select v-model="level" :disabled="!levels.length">
                            <option value="" disabled>{{ levels.length ? 'Pick a level' : 'Loading levels...' }}</option>
                            <option v-for="l in levels" :key="l.path" :value="l.path">{{ l.label }}</option>
                            <option value="__new__">Level not on the list</option>
                        </select>
                    </label>
                    <template v-if="level === '__new__'">
                        <p class="account-hint">The level is not on the list yet. Tell us about it; if it fits the list it can be added. Send a full completion (100%).</p>
                        <label>Which list is it for?
                            <select v-model="newList">
                                <option value="_list">Main list</option>
                                <option value="_aill">AILL</option>
                                <option value="_atpll">ATPLL</option>
                            </select>
                        </label>
                        <label v-if="newList === '_list'" class="account-check">
                            <input type="checkbox" v-model="newEasy">
                            Also add it to Easy Main
                        </label>
                        <label>Level name
                            <input type="text" v-model.trim="newName" maxlength="60">
                        </label>
                        <div class="account-row">
                            <label>Geometry Dash level ID
                                <input type="number" v-model.number="newId" min="1">
                            </label>
                        </div>
                        <label>Creators <small>(separate several with commas)</small>
                            <input type="text" v-model.trim="newCreators" maxlength="300" placeholder="Creator one, Creator two">
                        </label>
                        <div class="account-row">
                            <label>Publisher <small>(optional)</small>
                                <input type="text" v-model.trim="newPublisher" maxlength="32">
                            </label>
                            <label>Verifier <small>(optional)</small>
                                <input type="text" v-model.trim="newVerifier" maxlength="32">
                            </label>
                        </div>
                    </template>
                    <div class="account-row">
                        <label>Percent
                            <input type="number" v-model.number="percent" :min="need" max="100">
                        </label>
                        <label>Refresh rate (fps)
                            <input type="number" v-model.number="hz" min="30" max="1000">
                        </label>
                        <label>Played on
                            <select v-model="device"><option value="pc">PC</option><option value="mobile">Mobile</option></select>
                        </label>
                    </div>
                    <label>Video link
                        <input type="url" v-model="link" maxlength="200" placeholder="https://youtu.be/...">
                    </label>
                    <label>Note <small>(optional)</small>
                        <textarea v-model="note" maxlength="300" rows="3"></textarea>
                    </label>
                    <p v-if="need < 100" class="account-hint">This level takes {{ need }}% or better.</p>
                    <p v-if="error" class="account-error">{{ error }}</p>
                    <p v-if="sent" class="account-ok">Sent! You can follow it below.</p>
                    <button type="submit" class="account-btn" :disabled="busy || !ready">Send record</button>
                    <p class="account-hint">New accounts can submit after 10 minutes. You can send 5 records an hour.</p>
                </form>
            </div>

            <div v-if="store.username && mine.length" class="account-card">
                <h2>Your submissions</h2>
                <div v-for="r in mine" :key="r.id" class="account-item">
                    <div>
                        <span><b>{{ r.levelName }}</b><template v-if="r.newLevel"> (new level)</template> &middot; {{ r.percent }}% &middot; {{ r.hz }}hz <span class="account-tag" :class="r.status">{{ r.status }}</span></span>
                        <small v-if="r.reason">{{ r.reason }}</small>
                    </div>
                    <button v-if="r.status === 'pending'" type="button" class="account-link" @click="withdraw(r)">Take back</button>
                </div>
            </div>
        </main>
    `,
    data: () => ({ store, levels: [], level: "", newName: "", newId: "", newCreators: "", newPublisher: "", newVerifier: "", newList: "_list", newEasy: false, percent: 100, hz: 60, device: "pc", link: "", note: "", error: "", sent: false, busy: false, mine: [] }),
    computed: {
        need() {
            return this.levels.find((l) => l.path === this.level)?.need || 100;
        },
        ready() {
            if (!this.level || !this.link.trim()) return false;
            return this.level !== "__new__" || !!(this.newName && this.newId && this.newCreators);
        },
    },
    watch: {
        need(value) {
            if (this.percent < value) this.percent = value;
        },
        "store.username"(name) {
            if (name) this.loadMine();
        },
    },
    async mounted() {
        const [main, aill, atpll] = await Promise.all([fetchList("_list"), fetchList("_aill"), fetchList("_atpll")]);
        const options = [];
        (main || []).forEach(([level], i) => {
            if (level && i < LEGACY_FROM) options.push({ path: level.path, label: `#${i + 1} ${level.name}`, need: i >= 50 ? 100 : Number(level.percentToQualify) || 100 });
        });
        (aill || []).forEach(([level], i) => {
            if (level) options.push({ path: level.path, label: `AILL #${i + 1} ${level.name}`, need: Number(level.percentToQualify) || 100 });
        });
        (atpll || []).forEach(([level], i) => {
            if (level) options.push({ path: level.path, label: `ATPLL #${i + 1} ${level.name}`, need: Number(level.percentToQualify) || 100 });
        });
        this.levels = options;
        if (store.username) this.loadMine();
    },
    methods: {
        headers() {
            return { "content-type": "application/json", authorization: `Bearer ${store.token}` };
        },
        async loadMine() {
            try {
                const res = await fetch(`${API}?scope=mine`, { headers: this.headers(), cache: "no-store" });
                if (res.ok) this.mine = (await res.json()).records;
            } catch {}
        },
        async send() {
            this.busy = true;
            this.error = "";
            this.sent = false;
            try {
                const res = await fetch(API, { method: "POST", headers: this.headers(), body: JSON.stringify({ action: "submit", level: this.level, newLevel: this.level === "__new__" ? { name: this.newName, id: this.newId, creators: this.newCreators, publisher: this.newPublisher, verifier: this.newVerifier, list: this.newList, easy: this.newList === "_list" && this.newEasy } : null, percent: this.percent, hz: this.hz, device: this.device, link: this.link, note: this.note }) });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) this.error = data.error || "That did not work.";
                else {
                    this.sent = true;
                    this.link = "";
                    this.note = "";
                    this.level = "";
                    this.newName = "";
                    this.newId = "";
                    this.newCreators = "";
                    this.newPublisher = "";
                    this.newVerifier = "";
                    this.newList = "_list";
                    this.newEasy = false;
                    await this.loadMine();
                }
            } catch {
                this.error = "Could not reach the site.";
            }
            this.busy = false;
        },
        async withdraw(record) {
            await fetch(API, { method: "POST", headers: this.headers(), body: JSON.stringify({ action: "withdraw", id: record.id }) });
            await this.loadMine();
        },
    },
};
