import { store } from "../main.js";

const AUTH = "/api/site";

/** The website's own accounts, for sending in records. They are separate from the chat accounts. */
export default {
    template: `
        <main class="page-account">
            <form v-if="store.username" class="account-card" @submit.prevent>
                <h1>Signed in</h1>
                <p>You are signed in as <b>{{ store.username }}</b>. This login is only for the list website.</p>
                <div class="account-actions">
                    <router-link class="account-btn" to="/submit">Submit a record</router-link>
                    <button type="button" class="account-btn ghost" @click="logOut">Log out</button>
                </div>
            </form>

            <form v-else class="account-card" @submit.prevent="send">
                <h1>{{ mode === 'reset' ? 'Reset password' : mode === 'register' ? 'Create an account' : 'Log in' }}</h1>
                <p>{{ mode === 'reset' ? 'Only the owner account can be reset: enter its username, its claim code and a new password.' : 'Records you submit are recorded under your username. This account is only for the list website, it is not your chat account.' }}</p>
                <label>Username
                    <input type="text" v-model="form.username" maxlength="20" autocomplete="username">
                </label>
                <label v-if="mode === 'reset'">Claim code
                    <input type="text" v-model="form.claim" maxlength="40" autocomplete="off" spellcheck="false">
                </label>
                <label>{{ mode === 'reset' ? 'New password' : 'Password' }}
                    <input type="password" v-model="form.password" maxlength="100" :autocomplete="mode === 'login' ? 'current-password' : 'new-password'">
                </label>
                <label v-if="mode === 'register' && needClaim">Claim code <small>(this username is reserved)</small>
                    <input type="text" v-model="form.claim" maxlength="40" autocomplete="off">
                </label>
                <p v-if="error" class="account-error">{{ error }}</p>
                <button type="submit" class="account-btn" :disabled="busy || !form.username.trim() || !form.password || (mode === 'reset' && !form.claim)">
                    {{ mode === 'reset' ? 'Set new password' : mode === 'register' ? 'Create account' : 'Log in' }}
                </button>
                <button v-if="mode !== 'register'" type="button" class="account-link" @click="go(mode === 'reset' ? 'login' : 'register')">No account? Create one</button>
                <button v-else type="button" class="account-link" @click="go('login')">Already have an account? Log in</button>
                <button v-if="mode === 'login'" type="button" class="account-link" @click="go('reset')">Forgot password?</button>
                <button v-if="mode === 'reset'" type="button" class="account-link" @click="go('login')">Back to log in</button>
            </form>
        </main>
    `,
    data: () => ({ store, mode: "login", form: { username: "", password: "", claim: "" }, needClaim: false, error: "", busy: false }),
    methods: {
        go(mode) {
            this.mode = mode;
            this.error = "";
        },
        async send() {
            this.busy = true;
            this.error = "";
            try {
                const path = this.mode === "reset" ? "reset" : this.mode === "register" ? "register" : "login";
                const res = await fetch(`${AUTH}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(this.form) });
                const data = await res.json().catch(() => null);
                if (!data) {
                    // a plain file server (like the local preview) has no accounts behind it
                    this.error = "The account server did not answer. Accounts only work on the live site, not in a local preview.";
                } else if (!res.ok) {
                    this.error = data.error || "That did not work.";
                    if (data.claim) this.needClaim = true;
                } else {
                    await store.signIn(data.token);
                    this.$router.push("/submit");
                }
            } catch {
                this.error = "Could not reach the site.";
            }
            this.busy = false;
        },
        logOut() {
            store.signOut();
        },
    },
};
