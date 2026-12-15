import { DurableObject } from "cloudflare:workers";
import { score } from "../js/score.js";
import { LIST_FILES, LIST_LABELS, livePaths, liveLevel } from "../js/overlay.js";
import { tierFiles } from "../js/util.js";

// channel id -> config. `post` limits who can send (by role); omitted = everyone logged in.
const CHANNELS = {
    rules: { post: ["a101"] },
    announcements: { post: ["a101"] },
    updates: { post: ["a101", "admin"] },
    general: {},
    "off-topic": {},
    "list-talk": {},
    records: {},
    "level-requests": {},
    minigames: {},
    casino: {},
    zoo: {},
};

// Roles are assigned by username. Everyone else is a "member".
const ROLES = { cduking: "a101", hxmza7: "admin" };
const MODERATORS = ["a101", "admin"];
// The list website has its own accounts (for sending in records). They are kept apart from the
// chat accounts: other storage keys (su: and ss:), other sessions, no shared passwords.
// The owner's name is reserved: it needs a claim code (stored here as SHA-256), and only it reviews records.
const SITE_OWNER = "cduking";
const SITE_CLAIM_HASHES = {
    cduking: "491b56acd451420ed198e50ff6474dd4f225cd0abbc0394fd68f282582e1297c",
};
const SITE_REGISTER_PER_HOUR = 5;
const siteRole = (username) => (String(username).toLowerCase() === SITE_OWNER ? "owner" : "member");

// Reserved usernames can only be registered with a claim code (stored here as SHA-256).
const CLAIM_HASHES = {
    cduking: "4649514cf8192eb14fe7e5f8df5a2519f802e8eb2ad3595a2ec18642e6893885",
    hxmza7: "fa70739a09ac917a77abb820ab5cb70d2703492fe02045c647c2074e04cae2db",
};

// one-time password reset codes for reserved accounts, stored only as SHA-256
const RESET_HASHES = {
    cduking: "3fc0556726779d2f2d95e3c192bea41013502ef42e31663fba887027d442f066",
};

// Nitro codes: made by the owner, each works once; only their SHA-256 is stored
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const MAX_CODES_AT_ONCE = 20;

const REACTIONS = [
    "\u{1F44D}",
    "❤️",
    "\u{1F602}",
    "\u{1F62E}",
    "\u{1F622}",
    "\u{1F525}",
    "\u{1F389}",
    "\u{1FAC2}",
];
const CUSTOM_REACTION_RE = /^:[a-z0-9_]{2,32}:$/;
const MAX_REACTION_TYPES = 12;

const STATUSES = ["online", "idle", "dnd", "invisible"];
const BANNER_COUNT = 12;
const PRESENCE_MS = 75 * 1000;

const MAX_IMAGE_BYTES = 500 * 1024;
const MAX_AVATAR_BYTES = 100 * 1024;
const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
const VIDEO_CHUNK = 1024 * 1024;
const VIDEO_SLICE = 2 * 1024 * 1024;
const MAX_VIDEOS = 20;
const GIF_RE = /^[A-Za-z0-9_-]{1,50}\.(gif|mp4)$/;
const MAX_MESSAGES = 100;
const MAX_TEXT = 300;
const MAX_BIO = 190;

// suggestions forum: every suggestion is its own post with votes and replies
const FORUM_MAX_POSTS = 200;
// level files one request may read for the name index (Cloudflare allows about 50 reads in all)
const LEVEL_READS = 40;
const FORUM_MAX_REPLIES = 100;
const FORUM_TITLE = 80;
const FORUM_BODY = 1000;
const FORUM_REPLY = 300;
const FORUM_STATUSES = ["open", "planned", "added", "declined"];
// padded so that listing the keys gives the posts oldest first
const forumKey = (id) => `fp:${String(id).padStart(8, "0")}`;

// record submissions: players send them from the site, the list staff accept or reject them
const RECORD_STATUSES = ["pending", "accepted", "rejected"];
// a submission for a level the list does not have yet
const NEW_LEVEL = "__new__";
const MAX_NEW_LEVELS = 300;
// Discord webhooks, saved as Cloudflare secrets: SUBMISSIONS_WEBHOOK (a forum channel) and LIST_UPDATE_WEBHOOK
const DISCORD_HOOK_RE = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;
const RECORD_MIN_AGE_MS = 10 * 60 * 1000;
const MAX_RECORDS_KEPT = 500;
const VIDEO_LINK_RE = /^https:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\/\S+$/i;
const recordKey = (id) => `rs:${String(id).padStart(8, "0")}`;

// live connection
const MAX_SOCKETS = 500;
const MAX_SIGNAL_BYTES = 40 * 1024;
// a group call connects everyone to everyone, so it stays small
const MAX_CALL_PEOPLE = 6;
const CALL_SIGNALS = ["offer", "answer", "ice", "hangup", "reject", "busy"];
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const PBKDF2_ITERATIONS = 100000;
const MAX_FAILS = 5;
const FAIL_WINDOW_MS = 10 * 60 * 1000;
const EMBED_TTL_MS = 60 * 60 * 1000;
const EMBED_PER_MINUTE = 30;

// orbs
const ORB_COOLDOWN_MS = 60 * 1000;
const MIN_ORB_TEXT = 3;

// Nitro: bought with orbs (or gifted by the owner), unlocks extras for 30 days at a time
const NITRO_PRICE = 500;
const NITRO_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_TEXT_NITRO = 500;
const MAX_IMAGE_NITRO = 1536 * 1024;
const MAX_AVATAR_NITRO = 1536 * 1024;
const NITRO_ORBS = 2;
// Nitro Plus: the top tier. Includes everything in Nitro, plus uploadable banners with a custom height
const PLUS_PRICE = 1500;
const PLUS_DAYS = 30;
const PLUS_ORBS = 3;
const MAX_TEXT_PLUS = 1000;
const MAX_IMAGE_PLUS = 1900 * 1024;
const MAX_AVATAR_PLUS = 1900 * 1024;
const MAX_BANNER_PLUS = 1900 * 1024;
const BANNER_H_MIN = 80;
const BANNER_H_MAX = 400;

// Shop: slot -> what it changes. `nitro` items need an active Nitro to buy and to show.
// The look of frames lives in the page's CSS (matched by id); colours and gradients live here.
const SHOP = [
    { id: "nc_crimson", slot: "nameColor", name: "Crimson", price: 10, style: { color: "#ff4d6d" } },
    { id: "nc_ocean", slot: "nameColor", name: "Ocean", price: 10, style: { color: "#3aa3ff" } },
    { id: "nc_mint", slot: "nameColor", name: "Mint", price: 10, style: { color: "#3ddc97" } },
    { id: "nc_gold", slot: "nameColor", name: "Gold", price: 15, style: { color: "#f5c542" } },
    { id: "nc_violet", slot: "nameColor", name: "Violet", price: 15, style: { color: "#b388ff" } },
    { id: "nc_pink", slot: "nameColor", name: "Bubblegum", price: 15, style: { color: "#ff7ac8" } },
    {
        id: "nc_sunset", slot: "nameColor", name: "Sunset", price: 40, nitro: true,
        style: { gradient: "linear-gradient(90deg, #ff512f, #f09819, #ff512f)", animated: true },
    },
    {
        id: "nc_rainbow", slot: "nameColor", name: "Rainbow", price: 60, nitro: true,
        style: { gradient: "linear-gradient(90deg, #ff4d4d, #ffd24d, #4dff88, #4dc3ff, #b84dff, #ff4d4d)", animated: true },
    },
    { id: "fr_gold", slot: "frame", name: "Gold Ring", price: 20 },
    { id: "fr_neon", slot: "frame", name: "Neon Glow", price: 20 },
    { id: "fr_emerald", slot: "frame", name: "Emerald Ring", price: 20 },
    { id: "fr_rose", slot: "frame", name: "Rose Ring", price: 30 },
    { id: "fr_flame", slot: "frame", name: "Flame", price: 50, nitro: true, style: { animated: true } },
    { id: "fr_galaxy", slot: "frame", name: "Galaxy", price: 60, nitro: true, style: { animated: true } },
    { id: "bn_sunset", slot: "banner", name: "Sunset", price: 15, style: { background: "linear-gradient(135deg, #ff7e5f, #feb47b)" } },
    { id: "bn_ocean", slot: "banner", name: "Deep Ocean", price: 15, style: { background: "linear-gradient(135deg, #2193b0, #6dd5ed)" } },
    { id: "bn_forest", slot: "banner", name: "Forest", price: 15, style: { background: "linear-gradient(135deg, #134e5e, #71b280)" } },
    { id: "bn_candy", slot: "banner", name: "Candy", price: 15, style: { background: "linear-gradient(135deg, #ee9ca7, #ffdde1)" } },
    { id: "bn_midnight", slot: "banner", name: "Midnight", price: 25, style: { background: "linear-gradient(135deg, #0f2027, #2c5364)" } },
    {
        id: "bn_aurora", slot: "banner", name: "Aurora", price: 50, nitro: true,
        style: { background: "linear-gradient(120deg, #00c9ff, #92fe9d, #b388ff, #00c9ff)", animated: true },
    },
    {
        id: "bn_lava", slot: "banner", name: "Lava", price: 50, nitro: true,
        style: { background: "linear-gradient(120deg, #f12711, #f5af19, #f12711)", animated: true },
    },
    { id: "bn_void", slot: "banner", name: "Void", price: 60, nitro: true, style: { background: "linear-gradient(120deg, #000000, #1a1a2e, #000000, #2b0a3d, #000000)", animated: true } },
    { id: "bn_neon", slot: "banner", name: "Neon City", price: 60, nitro: true, style: { background: "linear-gradient(120deg, #ff00cc, #3333ff, #00f0ff, #ff00cc)", animated: true } },
    { id: "bn_galaxy", slot: "banner", name: "Galaxy", price: 70, nitro: true, style: { background: "linear-gradient(120deg, #0f0c29, #302b63, #8e2de2, #24243e, #0f0c29)", animated: true } },
    { id: "bn_matrix", slot: "banner", name: "Matrix", price: 60, nitro: true, style: { background: "linear-gradient(120deg, #000000, #003b00, #00ff41, #003b00, #000000)", animated: true } },
    { id: "bn_sakura", slot: "banner", name: "Sakura", price: 60, nitro: true, style: { background: "linear-gradient(120deg, #ffafbd, #ffc3a0, #f8c8ff, #ffafbd)", animated: true } },
    { id: "bn_ice", slot: "banner", name: "Frostbite", price: 60, nitro: true, style: { background: "linear-gradient(120deg, #e0eafc, #74ebd5, #acb6e5, #e0eafc)", animated: true } },
    { id: "bd_fire", slot: "badge", name: "On Fire", price: 20, style: { icon: "\u{1F525}" } },
    { id: "bd_cat", slot: "badge", name: "Cat Lover", price: 20, style: { icon: "\u{1F431}" } },
    { id: "bd_ghost", slot: "badge", name: "Ghost", price: 20, style: { icon: "\u{1F47B}" } },
    { id: "bd_clover", slot: "badge", name: "Lucky", price: 25, style: { icon: "\u{1F340}" } },
    { id: "bd_gamer", slot: "badge", name: "Gamer", price: 25, style: { icon: "\u{1F3AE}" } },
    { id: "bd_rocket", slot: "badge", name: "Speedrunner", price: 30, style: { icon: "\u{1F680}" } },
    { id: "bd_skull", slot: "badge", name: "Demon Slayer", price: 35, style: { icon: "\u{1F480}" } },
    { id: "bd_diamond", slot: "badge", name: "Diamond", price: 50, style: { icon: "\u{1F48E}" } },
    { id: "bd_dragon", slot: "badge", name: "Dragon", price: 80, nitro: true, style: { icon: "\u{1F409}" } },
    { id: "bd_prism", slot: "badge", name: "Prism", price: 80, nitro: true, style: { icon: "\u{1F308}" } },
    { id: "ti_lurker", slot: "title", name: "Professional Lurker", price: 15, style: { text: "Professional Lurker" } },
    { id: "ti_noob", slot: "title", name: "Certified Noob", price: 15, style: { text: "Certified Noob" } },
    { id: "ti_owl", slot: "title", name: "Night Owl", price: 20, style: { text: "Night Owl" } },
    { id: "ti_chaos", slot: "title", name: "Chaos Agent", price: 25, style: { text: "Chaos Agent" } },
    { id: "ti_slayer", slot: "title", name: "Demon Slayer", price: 30, style: { text: "Demon Slayer" } },
    { id: "ti_grinder", slot: "title", name: "Extreme Grinder", price: 30, style: { text: "Extreme Grinder" } },
    { id: "ti_verifier", slot: "title", name: "Verifier", price: 30, style: { text: "Verifier" } },
    { id: "ti_legend", slot: "title", name: "Legend", price: 60, nitro: true, style: { text: "Legend" } },
    { id: "ti_sweat", slot: "title", name: "Tryhard Supreme", price: 60, nitro: true, style: { text: "Tryhard Supreme" } },
    { id: "bu_gold", slot: "bubble", name: "Gold Bar", price: 30, style: { color: "#f5c542" } },
    { id: "bu_neon", slot: "bubble", name: "Neon Bar", price: 30, style: { color: "#00e5ff" } },
    { id: "bu_rose", slot: "bubble", name: "Rose Bar", price: 30, style: { color: "#ff6b9d" } },
    { id: "bu_leaf", slot: "bubble", name: "Leaf Bar", price: 30, style: { color: "#2ecc71" } },
    { id: "bu_rainbow", slot: "bubble", name: "Rainbow Bar", price: 70, nitro: true, style: { color: "#b84dff", animated: true } },
    { id: "bu_fire", slot: "bubble", name: "Flame Bar", price: 70, nitro: true, style: { color: "#ff6a00", animated: true } },
    { id: "ef_sparkle", slot: "effect", name: "Sparkles", price: 40, style: { emoji: "\u2728" } },
    { id: "ef_snow", slot: "effect", name: "Snowfall", price: 40, style: { emoji: "\u2744\uFE0F" } },
    { id: "ef_hearts", slot: "effect", name: "Hearts", price: 40, style: { emoji: "\u{1F496}" } },
    { id: "ef_fire", slot: "effect", name: "Embers", price: 90, nitro: true, style: { emoji: "\u{1F525}" } },
    { id: "ef_stars", slot: "effect", name: "Star Shower", price: 90, nitro: true, style: { emoji: "\u{1F31F}" } },
];
const SLOTS = ["nameColor", "frame", "banner", "badge", "title", "bubble", "effect"];
const BOX_PRICE = 25;

// Orb tasks. Daily ones reset at midnight UTC; achievements are claimed once, ever.
const DAILY_TASKS = [
    { id: "d_chat", name: "Chatterbox", desc: "Send 10 messages", goal: 10, reward: 5, key: "msg" },
    { id: "d_react", name: "Reactor", desc: "React to 3 messages", goal: 3, reward: 3, key: "react" },
    { id: "d_gif", name: "GIF Master", desc: "Send a GIF or sticker", goal: 1, reward: 3, key: "gif" },
    { id: "d_dm", name: "Pen Pal", desc: "Send a direct or group message", goal: 1, reward: 3, key: "dm" },
    { id: "d_explore", name: "Explorer", desc: "Post in 3 different channels", goal: 3, reward: 5, key: "channels" },
    { id: "d_media", name: "Show and Tell", desc: "Share an image or a video", goal: 1, reward: 4, key: "media" },
    { id: "d_liked", name: "Fan Favourite", desc: "Get 3 reactions on your messages", goal: 3, reward: 5, key: "liked" },
];
const ACHIEVEMENTS = [
    { id: "a_first", name: "First Words", desc: "Send your first message", goal: 1, reward: 5, stat: "msgCount" },
    { id: "a_pfp", name: "Say Cheese", desc: "Set a profile picture", goal: 1, reward: 10, stat: "avatar" },
    { id: "a_bio", name: "About Me", desc: "Write something in your bio", goal: 1, reward: 5, stat: "bio" },
    { id: "a_friend", name: "Friend Zone", desc: "Make your first friend", goal: 1, reward: 10, stat: "friends" },
    { id: "a_group", name: "Squad Goals", desc: "Be in a group chat", goal: 1, reward: 10, stat: "groups" },
    { id: "a_shop", name: "Shopper", desc: "Own something from the Orb Shop", goal: 1, reward: 10, stat: "owned" },
    { id: "a_100", name: "Century", desc: "Send 100 messages", goal: 100, reward: 25, stat: "msgCount" },
    { id: "a_social", name: "Popular", desc: "Have 5 friends", goal: 5, reward: 25, stat: "friends" },
    { id: "a_invite", name: "Recruiter", desc: "Invite a friend who starts chatting", goal: 1, reward: 15, stat: "invited" },
];
// bot, moderation, stickers, economy extras
const BOT_NAME = "a101 Bot";
const BOT_TOKEN_HASH = "558cd3b0149c96906bbfc9222f1c74a9f58b6fad7273d190b75a74bf45ebb460";
const MAX_CUSTOM_COMMANDS = 30;
const BUILTIN_COMMANDS = ["help", "rules", "poll", "cf", "roulette", "slots", "dice", "blackjack", "duel", "accept", "decline", "bal", "hunt", "inventory", "gems", "team", "battle", "daily", "sell", "fuse", "zooboard", "boss", "autohunt", "items", "feed", "candy", "guild", "gboss", "ranked", "best", "quests", "zoohelp", "giveaway", "roll", "flip", "8ball", "choose", "rank", "level", "top", "orbs"];
// a101 Casino: classic orb games (coinflip, roulette, slots, dice, blackjack) and duels. Only in #casino.
const CASINO_NAME = "a101 Casino";
// a101 Zoo: /hunt costs 1 orb and catches a random animal. Only in #zoo.
const ZOO_NAME = "a101 Zoo";
// Guilds: up to 20 players; every hour each guild gets a new boss (HP grows with the guild) that all its members fight together
const GUILD_COST = 200;
const GUILD_MAX_MEMBERS = 20;
const GUILD_BOSS_MS = 60 * 60 * 1000;
const GUILD_BOSS_BASE_HP = 500000;
const GUILD_BOSS_HP_PER_MEMBER = 0;
const WORLD_BOSS_HP = 60000;
// /guild reset: once the guild boss is defeated a member can pay for a fresh one (at most a few times an hour)
const GUILD_RESET_COST = 1000;
const GUILD_BOSS_MAX_RESETS = 3;
// guild gifting: what a member can give to guild mates per day
const GUILD_GIFT_LIMITS = { coins: 300, food: 30, candy: 3 };
// ranked PvP: a rating per month (Elo), fought against players near your rating. Gems do not count in ranked.
const RANK_START = 900; // everybody starts in Bronze
const RANK_K = 32;
const RANKED_COOLDOWN_MS = 30 * 1000;
const RANK_TIERS = [
    { name: "Bronze", icon: "\u{1F949}", min: 0, reward: 0 },
    { name: "Silver", icon: "\u{1F948}", min: 1000, reward: 50 },
    { name: "Gold", icon: "\u{1F947}", min: 1200, reward: 150 },
    { name: "Platinum", icon: "\u{1F4A0}", min: 1400, reward: 300 },
    { name: "Diamond", icon: "\u{1F48E}", min: 1600, reward: 600 },
    { name: "Master", icon: "\u{1F451}", min: 1800, reward: 1000 },
];
// Auto delete: in these channels slash commands and the bot answers to them disappear after this many minutes (staff change it with /autodelete)
const AUTO_DELETE_DEFAULTS = { zoo: 10, casino: 10 };
// a101 Giveaways: /giveaway <orbs> <time> [winners]. Hosts put the orbs in up front (staff giveaways are free); winners are drawn when the time is up.
const GIVEAWAY_NAME = "a101 Giveaways";
const GIVEAWAY_MAX_WINNERS = 10;
const HUNT_COST = 1;
const RARITIES = [
    { id: "common", code: "C", label: "Common", weight: 620 },
    { id: "uncommon", code: "U", label: "Uncommon", weight: 240 },
    { id: "rare", code: "R", label: "Rare", weight: 95 },
    { id: "epic", code: "E", label: "Epic", weight: 35 },
    // these tiers stay hidden (shown as ??) until the player catches one for the first time
    { id: "legendary", code: "L", label: "Legendary", weight: 10, secret: true },
    { id: "gem", code: "G", label: "Gem", weight: 3, secret: true },
    { id: "crystal", code: "CY", label: "Crystal", weight: 1, secret: true },
    // Special pets never drop from a normal hunt: boss rewards, a 14 day /daily streak, /fuse crystal, or staff /pet give
    { id: "special", code: "S", label: "Special", weight: 0, secret: true },
    // Boss pets only drop from boss kills (5% top damager, 3% second, 1% third) and are made by staff with /pet add ... | boss
    { id: "boss", code: "B", label: "Boss", weight: 0, secret: true },
    // Huge pets are made by fusing three different Gem, Crystal or Boss pets: a bigger version of one of them with better stats
    { id: "huge", code: "H", label: "Huge", weight: 0, secret: true },
];
const BOSS_PET_CHANCES = [0.05, 0.03, 0.01];
const WILD_MAX_TIER = 6; // wild teams go up to Crystal
const BASE_ANIMALS = [
    ["mouse", "\u{1F42D}", "Mouse", "common"], ["rabbit", "\u{1F430}", "Rabbit", "common"], ["chicken", "\u{1F414}", "Chicken", "common"],
    ["frog", "\u{1F438}", "Frog", "common"], ["squirrel", "\u{1F43F}\uFE0F", "Squirrel", "common"], ["duck", "\u{1F986}", "Duck", "common"],
    ["fox", "\u{1F98A}", "Fox", "uncommon"], ["wolf", "\u{1F43A}", "Wolf", "uncommon"], ["deer", "\u{1F98C}", "Deer", "uncommon"],
    ["boar", "\u{1F417}", "Boar", "uncommon"], ["owl", "\u{1F989}", "Owl", "uncommon"],
    ["bear", "\u{1F43B}", "Bear", "rare"], ["lion", "\u{1F981}", "Lion", "rare"], ["tiger", "\u{1F42F}", "Tiger", "rare"],
    ["elephant", "\u{1F418}", "Elephant", "rare"], ["giraffe", "\u{1F992}", "Giraffe", "rare"],
    ["gorilla", "\u{1F98D}", "Gorilla", "epic"], ["crocodile", "\u{1F40A}", "Crocodile", "epic"], ["shark", "\u{1F988}", "Shark", "epic"], ["eagle", "\u{1F985}", "Eagle", "epic"],
    ["dragon", "\u{1F409}", "Dragon", "legendary"], ["unicorn", "\u{1F984}", "Unicorn", "legendary"], ["trex", "\u{1F996}", "T-Rex", "legendary"],
].map(([id, emoji, name, rarity]) => ({ id, emoji: `:${rarity === "legendary" ? "legend" : rarity}_${id}:`, plain: emoji, name, rarity }));
// Special pets are custom pets that staff add with /pet add (see loadSpecials): they live at the end of ANIMALS
// every animal also exists as a Gem and a Crystal version
const ANIMALS = [
    ...BASE_ANIMALS,
    ...BASE_ANIMALS.map((a) => ({ id: `gem_${a.id}`, emoji: `:gem_${a.id}:`, plain: `\u{1F48E}${a.plain}`, name: `Gem ${a.name}`, rarity: "gem" })),
    ...BASE_ANIMALS.map((a) => ({ id: `crystal_${a.id}`, emoji: `:crystal_${a.id}:`, plain: `\u{1F52E}${a.plain}`, name: `Crystal ${a.name}`, rarity: "crystal" })),
];
const specialPets = () => ANIMALS.filter((a) => a.rarity === "special");
const customPets = () => ANIMALS.filter((a) => a.rarity === "special" || a.rarity === "boss");
// the first Special pets, always there (staff add more with /pet add)
// The bosses ARE the Boss pets: the built-in ones below plus every Boss pet staff add. A boss that is beaten can drop its own pet (5% / 3% / 1% for the top three damagers).
const DEFAULT_BOSS_PETS = [
    ["elder_dragon", "Elder Dragon", "burn", 90, 35, "atk"],
    ["crystal_titan", "Crystal Titan", "stun", 85, 38, "hp"],
    ["emerald_lion_king", "Emerald Lion King", "stun", 95, 32, "atk"],
    ["ancient_trex", "Ancient T-Rex", "crit", 100, 30, "atk"],
    ["abyss_shark", "Abyss Shark", "lifesteal", 90, 34, "atk"],
    ["storm_eagle", "Storm Eagle", "dodge", 80, 40, "def"],
    ["kraken", "Kraken", "lifesteal", 92, 33, "hp"],
    ["void_bat", "Void Bat", "dodge", 88, 36, "def"],
    ["magma_golem", "Magma Golem", "shield", 96, 31, "hp"],
    ["frost_wolf", "Frost Wolf", "crit", 84, 39, "def"],
    ["venom_scorpion", "Venom Scorpion", "thorns", 98, 30, "def"],
    ["hydra_serpent", "Hydra Serpent", "burn", 86, 37, "hp"],
].map(([slug, name, ability, atk, def, stat]) => ({ id: `bp_${slug}`, name, emoji: `:boss_${slug}:`, ability, rarity: "boss", by: "a101", bossAtk: atk, bossDef: def, bonusStat: stat }));
// Boss pets are the only ones with a maxed stat: a flat bonus on top of the level scaling, different for every boss
const BOSS_BONUS = { hp: 300, atk: 50, def: 50 };
// staff-made Boss pets get the stat that fits their ability unless the staff pick one
const BOSS_STAT_BY_ABILITY = { burn: "atk", crit: "atk", dodge: "def", thorns: "def", stun: "hp", lifesteal: "hp", shield: "hp", heal: "hp" };
const HUGE_MULT = 1.6;
const HUGE_SOURCES = ["gem", "crystal", "boss"];
const bossStatOf = (animal) => (animal.rarity === "boss" || (animal.rarity === "huge" && animal.baseRarity === "boss") ? animal.bonusStat || BOSS_STAT_BY_ABILITY[animal.ability] || "hp" : null);
const BOSS_STAT_LABEL = { hp: "HP", atk: "ATK", def: "DEF" };
const DEFAULT_SPECIALS = [
    { id: "sp_dancing_gorilla", name: "Dancing Gorilla", emoji: ":dancing_gorilla:", ability: "stun", by: "a101" },
    { id: "sp_pumpkin_cat", name: "Pumpkin Cat", emoji: ":pumpkin_cat:", ability: "shield", by: "a101" },
];
const ZOO_COMMANDS = ["hunt", "inventory", "inv", "gems", "team", "battle", "daily", "sell", "fuse", "zooboard", "boss", "autohunt", "items", "use", "feed", "candy", "guild", "gboss", "ranked", "best", "quests", "zoohelp"];
// selling an animal gives zoo coins, which buy gems (3x the orb price). Coins never turn back into orbs.
const COIN_VALUE = { common: 1, uncommon: 3, rare: 8, epic: 20, legendary: 60, gem: 150, crystal: 400, special: 1000, boss: 1500, huge: 4000 };
const COIN_PRICE_X = 3;
// fusing: this many spare (duplicate) animals of a tier make one random animal of the next tier
const FUSE_COST = { common: 5, uncommon: 5, rare: 5, epic: 5, legendary: 8, gem: 10, crystal: 12 };
// every hour one of these tiers is 3x more likely
const ZOO_EVENT_TIERS = ["uncommon", "rare", "epic", "legendary", "gem"];
// items that make animals better: Pet Food gives xp, Level-Up Candy gives one level. Bought with orbs (or coins at 3x), also found while hunting and as boss rewards.
const ZOO_ITEMS = {
    food: { name: "Pet Food", icon: ":item_food:", price: 5, xp: 150, desc: "+150 xp for one animal" },
    candy: { name: "Level-Up Candy", icon: ":item_candy:", price: 100, desc: "raises one animal by 1 level", orbsOnly: true },
};
const xpForLevel = (level) => 20 * (level - 1) ** 2;
const ITEM_DROP = { food: 0.1, candy: 0.015 };
// daily quests: every player gets three a day; each pays when it is finished, and all three pay a bonus
const QUEST_POOL = [
    { id: "hunt", text: (g) => `Hunt ${g} times`, goals: [5, 8, 12], reward: (g) => ({ coins: g * 8, food: 1 }) },
    { id: "win", text: (g) => `Win ${g} battle${g > 1 ? "s" : ""}`, goals: [1, 2, 3], reward: (g) => ({ coins: g * 70, food: g * 2 }) },
    { id: "boss", text: (g) => `Attack a boss ${g} time${g > 1 ? "s" : ""}`, goals: [1, 2, 3], reward: (g) => ({ coins: g * 60, food: g * 2 }) },
    { id: "ranked", text: (g) => `Play ${g} ranked fight${g > 1 ? "s" : ""}`, goals: [1, 2], reward: (g) => ({ coins: g * 90 }) },
    { id: "feed", text: (g) => `Feed your pets ${g} time${g > 1 ? "s" : ""}`, goals: [1, 3], reward: (g) => ({ coins: g * 40 }) },
    { id: "sell", text: (g) => `Sell ${g} animals`, goals: [3, 6], reward: (g) => ({ coins: g * 15, food: 2 }) },
    { id: "gift", text: () => "Gift something to a guild mate", goals: [1], reward: () => ({ coins: 80, food: 3 }) },
    { id: "fuse", text: () => "Fuse animals once", goals: [1], reward: () => ({ coins: 100, food: 4 }) },
];
const QUEST_BONUS = { coins: 250, food: 8, gem: { key: "luck_uncommon", uses: 20, label: "Uncommon Luck Gem (20 uses)" } };
// anti-abuse: ranked fights per day, how often you can meet the same opponent, how many fights still give xp and coins
const RANKED_DAILY_LIMIT = 30;
const RANKED_SAME_OPPONENT = 3;
const RANKED_REWARD_FIGHTS = 10;
const PVP_XP_DAILY = 10;
const MAX_PET_XP = xpForLevel(50);
// every hunt has a small chance to turn up a gem (a part of its normal uses); Luck Gems raise the chance
const GEM_DROP_CHANCE = 0.06;
const GEM_DROP_TIERS = [62, 25, 9, 3.5, 0.5];
const GEM_DROP_SHARE = 0.2;
// /autohunt start <n> pays n orbs up front; one hunt then happens every 10 minutes (counted when you next use a zoo command)
const AUTOHUNT_MS = 10 * 60 * 1000;
const AUTOHUNT_MAX = 100;
// a boss appears every 6 hours and everybody fights the same one (/boss attack, once every 2 minutes per player)
const ZOO_BOSS_MS = 6 * 3600 * 1000;
const ZOO_BOSS_COOLDOWN_MS = 2 * 60 * 1000;
const ZOO_BOSSES = [
    { animal: "dragon", title: "Elder Dragon", hp: 60000, atk: 90, def: 35 },
    { animal: "crystal_gorilla", title: "Crystal Titan", hp: 60000, atk: 85, def: 38 },
    { animal: "gem_lion", title: "Emerald Lion King", hp: 60000, atk: 95, def: 32 },
    { animal: "trex", title: "Ancient T-Rex", hp: 60000, atk: 100, def: 30 },
    { animal: "crystal_shark", title: "Abyss Shark", hp: 60000, atk: 90, def: 34 },
    { animal: "crystal_eagle", title: "Storm Eagle", hp: 60000, atk: 80, def: 40 },
];
// battle abilities: rare animals and above have one (Gem and Crystal versions share the animal's ability)
const ABILITIES = {
    crit: { name: "Crit", desc: "30% chance to hit for 2x damage" },
    lifesteal: { name: "Lifesteal", desc: "heals for 25% of the damage it deals" },
    dodge: { name: "Dodge", desc: "25% chance to avoid an attack" },
    thorns: { name: "Thorns", desc: "reflects 20% of the damage it takes" },
    stun: { name: "Stun", desc: "20% chance to make the target skip its next attack" },
    heal: { name: "Heal", desc: "heals the weakest ally for 5% of its max HP every turn" },
    burn: { name: "Burn", desc: "sets the target on fire: 3% of its max HP for 2 turns" },
    shield: { name: "Shield", desc: "starts with 25% extra HP" },
};
const ANIMAL_ABILITY = { bear: "thorns", lion: "stun", tiger: "crit", elephant: "shield", giraffe: "dodge", gorilla: "stun", crocodile: "lifesteal", shark: "crit", eagle: "dodge", dragon: "burn", unicorn: "heal", trex: "crit" };
const abilityOf = (animal) => {
    if (animal.rarity === "special" || animal.rarity === "boss" || animal.rarity === "huge") return animal.ability || null;
    const base = animal.id.replace(/^(gem|crystal)_/, "");
    if (animal.rarity === "gem" || animal.rarity === "crystal") return ANIMAL_ABILITY[base] || (animal.rarity === "gem" ? "crit" : "stun");
    return ANIMAL_ABILITY[base] || null;
};
// gems are items with the same rarity tiers as the animals (C U R E L). They are bought with orbs and use up one charge per hunt / battle.
// You can own several tiers of a gem; the best one that still has charges is used first.
const GEM_TIERS = ["common", "uncommon", "rare", "epic", "legendary"];
const GEMS = {
    hunting: { name: "Hunting Gem", desc: (v) => `+${v} animal${v > 1 ? "s" : ""} on every hunt`, price: [15, 30, 60, 110, 200], uses: [20, 40, 80, 150, 300], power: [1, 1, 2, 3, 4] },
    heart: { name: "Heart Gem", desc: (v) => `${v}x better chance of Gem animals`, price: [25, 40, 80, 150, 300], uses: [20, 40, 80, 150, 300], power: [1.5, 2, 3, 4, 5] },
    power: { name: "Power Gem", desc: (v) => `+${v}% attack in battles`, price: [15, 25, 50, 90, 160], uses: [10, 20, 40, 75, 150], power: [15, 25, 40, 60, 100] },
    luck: { name: "Luck Gem", desc: (v) => `+${v}% chance of Uncommon up to Legendary animals`, price: [20, 35, 70, 130, 250], uses: [20, 40, 80, 150, 300], power: [20, 40, 70, 110, 160] },
    xp: { name: "XP Gem", desc: (v) => `+${v}% xp from battles`, price: [15, 25, 50, 90, 160], uses: [10, 20, 40, 75, 150], power: [25, 50, 75, 100, 150] },
    shield: { name: "Shield Gem", desc: (v) => `+${v}% HP in battles`, price: [15, 25, 50, 90, 160], uses: [10, 20, 40, 75, 150], power: [20, 40, 70, 100, 150] },
};
// durations before rarer gems lasted longer, used once to scale up gems people already own
const OLD_GEM_USES = { hunting: [20, 35, 35, 40, 50], heart: [20, 25, 30, 35, 40], power: [10, 10, 15, 15, 20] };
const gemIcon = (type, tier) => `:item_${type}_${["c", "u", "r", "e", "l"][tier]}:`;
/** The best gem of a type that still has charges: { key, tier, value } or null. */
const activeGem = (gems, type) => {
    for (let t = GEM_TIERS.length - 1; t >= 0; t--) {
        const key = `${type}_${GEM_TIERS[t]}`;
        if ((gems?.[key] || 0) > 0) return { key, tier: t, value: GEMS[type].power[t] };
    }
    return null;
};
const TEAM_SIZE = 3;
const MAX_PET_LEVEL = 50; // no animal goes past level 50
const MAX_TURNS = 30;
// burn takes 6% of the target's max HP each turn, but never more than this (otherwise it would melt 500,000 HP bosses)
const BURN_CAP = 250;
// the share of max HP that Burn takes each turn, and that Heal gives back each turn (tuned so no ability dominates)
const BURN_PCT = 0.03;
const CRIT_CHANCE = 0.3;
const CRIT_MULT = 2;
const HEAL_PCT = 0.05;
// no single attack can take more than this share of a boss's max HP, so bosses always need a team effort
const BOSS_ATTACK_CAP = 0.1;
// [hp, attack, defence] at level 1; every level adds 10%
const TIER_STATS = { common: [60, 10, 4], uncommon: [80, 14, 6], rare: [110, 20, 9], epic: [150, 28, 13], legendary: [210, 40, 20], gem: [260, 48, 26], crystal: [330, 60, 34], special: [300, 55, 30], boss: [340, 62, 36] };
const ENEMY_TIERS = [["common", 40], ["uncommon", 28], ["rare", 16], ["epic", 9], ["legendary", 4], ["gem", 2], ["crystal", 1]];
const GAME_COMMANDS = ["cf", "roulette", "slots", "dice", "blackjack", "duel", "accept", "decline", "bal"];
const GAME_USAGE = { cf: "/cf 10", roulette: "/roulette red 10", slots: "/slots 10", dice: "/dice 10 high", blackjack: "/blackjack 10", duel: "/duel @user 10" };
const MAX_BET = 200;
const MAX_DUEL = 500;
const DUEL_FEE = 0.05;
const DUEL_TTL_MS = 2 * 60 * 1000;
const GAME_COOLDOWN_MS = 4000;
const BJ_TTL_MS = 5 * 60 * 1000;
const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const SLOT_SYMBOLS = [
    { icon: "\u{1F352}", weight: 40, three: 3 },
    { icon: "\u{1F34B}", weight: 25, three: 8 },
    { icon: "\u{1F347}", weight: 18, three: 20 },
    { icon: "\u{1F514}", weight: 10, three: 60 },
    { icon: "\u{1F48E}", weight: 5, three: 200 },
    { icon: "7\uFE0F\u20E3", weight: 2, three: 1000 },
];
const CARD_RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const CARD_SUITS = ["\u2660", "\u2665", "\u2666", "\u2663"];
const drawCard = () => `${CARD_RANKS[Math.floor(Math.random() * 13)]}${CARD_SUITS[Math.floor(Math.random() * 4)]}`;
const handValue = (cards) => {
    let total = 0;
    let aces = 0;
    for (const c of cards) {
        const rank = c.slice(0, -1);
        if (rank === "A") {
            total += 11;
            aces++;
        } else {
            total += ["J", "Q", "K"].includes(rank) ? 10 : Number(rank);
        }
    }
    while (total > 21 && aces > 0) {
        total -= 10;
        aces--;
    }
    return total;
};const RULES = [
    "Be respectful. No harassment, hate speech, slurs or personal attacks.",
    "No spam or flooding, and do not beg for orbs, Nitro or roles.",
    "Use the right channel: records in #records, level ideas in #level-requests.",
    "No NSFW, gore or shock content. Keep GIFs, stickers and videos appropriate.",
    "No advertising or self-promotion without permission from a moderator.",
    "Do not share personal information, yours or anyone else's.",
    "No cheating: hacked, botted or edited records get removed from the list.",
    "No impersonating staff, dodging a mute or ban with another account, or abusing bugs. Report problems instead.",
    "Moderators have the final say. Use the flag button on a message to report a problem.",
];
const rulesText = () => RULES.map((r, i) => `${i + 1}. ${r}`).join("\n");
const STICKER_RE = /^(?:[A-Za-z0-9_-]{1,50}\.(?:png|webp|svg|gif|jpg)|u_[0-9a-f]{12})$/;
const POLL_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_POLL_OPTIONS = 6;
const EDIT_WINDOW_MS = 60 * 60 * 1000;
const MAX_BLOCKED = 100;
const REF_REWARD = 10;
const REF_MIN_MESSAGES = 5;
const REF_MAX = 20;
const MAX_COMMUNITY = 100;
const MAX_PENDING = 50;
const SUBMIT_MIN_AGE_MS = 30 * 60 * 1000;
const STICKER_BYTES = 256 * 1024;
const EMOJI_BYTES = 64 * 1024;
const GIF_SUBMIT_BYTES = 1536 * 1024;
const GIF_ID_RE = /^u_[0-9a-f]{12}$/;
const RANK = { member: 0, admin: 1, a101: 2 };
const MAX_REPORTS = 100;
const MAX_MUTE_MINUTES = 60 * 24 * 30;
const TYPING_MS = 5000;
const GIFT_MIN_AGE_MS = 10 * 60 * 1000;
const GIFT_MAX = 100;
const GIFT_DAILY = 300;
const STREAK_BASE = 2;
const STREAK_MAX = 12;
const weekKey = () => {
    const d = new Date();
    const start = Date.UTC(d.getUTCFullYear(), 0, 1);
    return `${d.getUTCFullYear()}-W${Math.floor((Date.now() - start) / (7 * 86400000))}`;
};
const taskDay = () => new Date().toISOString().slice(0, 10);
const nextMidnight = () => {
    const d = new Date();
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
};

// friends and groups
const MAX_FRIENDS = 200;
const MAX_OUTGOING = 30;
const MAX_INCOMING = 100;
const MAX_GROUP_MEMBERS = 10;
const MAX_GROUPS = 30;

// anti-spam
const COOLDOWN_MS = 2000;
const SPAM_WINDOW_MS = 30 * 1000;
const SPAM_WINDOW_MAX = 8;
const DUP_WINDOW_MS = 30 * 1000;
const MAX_LINKS = 2;
const MAX_MENTIONS = 5;
const NEW_ACCOUNT_MS = 2 * 60 * 1000;
const STRIKE_WINDOW_MS = 10 * 60 * 1000;
const STRIKES_FOR_TIMEOUT = 3;
const TIMEOUT_MS = 5 * 60 * 1000;
const REGISTER_PER_HOUR = 3;
const REACT_PER_10S = 20;
const FRIEND_ACTIONS_PER_MIN = 10;
const GROUPS_PER_HOUR = 3;

const json = (body, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json", "cache-control": "no-store" },
    });

const toHex = (bytes) =>
    [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex) =>
    new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));

const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const roleOf = (name) => {
    const lower = String(name).toLowerCase();
    return has(ROLES, lower) ? ROLES[lower] : "member";
};
const dmKey = (a, b) => `dm:${[a.toLowerCase(), b.toLowerCase()].sort().join("|")}`;
const NAME_RE = /^[a-z0-9_]{3,20}$/;

async function hashPassword(password, salt) {
    const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(password),
        "PBKDF2",
        false,
        ["deriveBits"],
    );
    return toHex(
        await crypto.subtle.deriveBits(
            { name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS },
            key,
            256,
        ),
    );
}

async function sha256(text) {
    return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

async function readLimited(request, max) {
    if (!request.body) return new Uint8Array(0);
    const reader = request.body.getReader();
    const bytes = new Uint8Array(max);
    let length = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return bytes.slice(0, length);
        if (length + value.length > max) {
            await reader.cancel();
            return null;
        }
        bytes.set(value, length);
        length += value.length;
    }
}

function sniffVideo(b) {
    if (b.length < 12) return null;
    if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return "video/mp4";
    if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
    return null;
}

function sniffImage(b) {
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
    if (
        b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
        b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
    ) {
        return "image/webp";
    }
    return null;
}

function sniffGif(b) {
    // "GIF87a" / "GIF89a"
    return b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 ? "image/gif" : null;
}

/** An animated WebP is a VP8X file with the animation flag (bit 1 of the flags byte) set. */
function isAnimatedWebp(b) {
    return (
        b.length > 21 &&
        b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
        b[12] === 0x56 && b[13] === 0x50 && b[14] === 0x38 && b[15] === 0x58 &&
        (b[20] & 0x02) !== 0
    );
}

function safeEqual(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

const IMAGE_HEADERS = (type) => ({
    "content-type": type,
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
});

const recent = (list, windowMs, now = Date.now()) => (list || []).filter((t) => now - t < windowMs);

export class ChatRoom extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        // in-memory only: resets if the object restarts, which is fine for rate limits and presence
        this.lastSent = new Map();
        this.history = new Map();
        this.lastText = new Map();
        this.strikes = new Map();
        this.timeouts = new Map();
        this.fails = new Map();
        this.embeds = new Map();
        this.embedHits = [];
        this.presence = new Map();
        this.registerHits = new Map();
        this.reactHits = new Map();
        this.friendHits = new Map();
        this.groupHits = new Map();
        this.board = {};
        this.typing = new Map();
        this.modMap = new Map();
        this.modLoaded = false;
        this.origin = "";
        this.levelCache = { time: 0, data: null };
        this.reportHits = new Map();
        this.searchHits = new Map();
        this.commandHits = new Map();
        this.botHits = [];
        this.pollHits = new Map();
        this.rankedLast = new Map();
        this.gameLast = new Map();
        this.openDuels = new Map();
        this.openRuns = new Map();
        this.editHits = new Map();
        this.submitHits = new Map();
        this.forumHits = new Map();
        this.signalHits = new Map();
        this.callHits = new Map();
        this.recordHits = new Map();
        this.overlayCache = null;
        this.siteRegisterHits = new Map();
        this.siteLastSent = new Map();
    }

    async fetch(request) {
        const { pathname, searchParams, origin } = new URL(request.url);
        this.origin = origin;
        const get = request.method === "GET";
        const post = request.method === "POST";

        if (get && pathname === "/api/chat/ws" && request.headers.get("upgrade")?.toLowerCase() === "websocket") {
            return this.openSocket();
        }
        if (pathname === "/api/chat") {
            if (get) return this.getMessages(request, searchParams);
            if (post) return this.postMessage(request);
        } else if (post && pathname === "/api/chat/zoo/action") {
            return this.zooAction(request);
        } else if (get && pathname === "/api/chat/bosspets") {
            return this.bossPetEmoji();
        } else if (get && pathname === "/api/chat/zoo") {
            return this.zooPage(request);
        } else if (get && pathname === "/api/chat/records") {
            return this.recordsView(request, searchParams);
        } else if (post && pathname === "/api/chat/records") {
            return this.recordsAction(request);
        } else if (get && pathname === "/api/chat/forum") {
            return this.forumView(request, searchParams);
        } else if (post && pathname === "/api/chat/forum") {
            return this.forumAction(request);
        } else if (get && pathname === "/api/chat/summary") {
            return this.summary(request);
        } else if (get && pathname === "/api/chat/users") {
            return this.searchUsers(request, searchParams);
        } else if (get && pathname === "/api/chat/profiles") {
            return this.profiles(searchParams);
        } else if (get && pathname === "/api/chat/leaderboard") {
            return this.leaderboard(searchParams);
        } else if (get && pathname === "/api/chat/search") {
            return this.search(request, searchParams);
        } else if (post && pathname === "/api/chat/typing") {
            return this.typingPing(request);
        } else if (post && pathname === "/api/chat/report") {
            return this.report(request);
        } else if (post && pathname === "/api/chat/ack") {
            return this.ack(request);
        } else if (get && pathname === "/api/chat/mod") {
            return this.modOverview(request);
        } else if (post && pathname === "/api/chat/mod") {
            return this.modAction(request);
        } else if (get && pathname === "/api/chat/bot") {
            return this.botInfo();
        } else if (post && pathname === "/api/chat/bot/say") {
            return this.botSay(request);
        } else if (post && pathname === "/api/chat/bot") {
            return this.botManage(request);
        } else if (post && pathname === "/api/chat/orbs") {
            return this.orbsAction(request);
        } else if (get && pathname === "/api/chat/friends") {
            return this.friends(request);
        } else if (post && pathname === "/api/chat/friends") {
            return this.friendAction(request);
        } else if (post && pathname === "/api/chat/groups") {
            return this.groupAction(request);
        } else if (get && pathname === "/api/chat/embed") {
            return this.youtubeEmbed(searchParams);
        } else if (post && pathname === "/api/chat/image") {
            return this.postImage(request, searchParams);
        } else if (get && pathname.startsWith("/api/chat/image/")) {
            return this.getImage(pathname.slice("/api/chat/image/".length));
        } else if (post && pathname === "/api/chat/video") {
            return this.postVideo(request, searchParams);
        } else if (get && pathname.startsWith("/api/chat/video/")) {
            return this.getVideo(request, pathname.slice("/api/chat/video/".length));
        } else if (get && pathname === "/api/chat/tasks") {
            return this.tasks(request);
        } else if (post && pathname === "/api/chat/tasks") {
            return this.claimTask(request);
        } else if (get && pathname === "/api/chat/shop") {
            return this.shop(request);
        } else if (post && pathname === "/api/chat/shop") {
            return this.shopAction(request);
        } else if (post && pathname === "/api/chat/duel") {
            return this.duelAction(request);
        } else if (post && pathname === "/api/chat/blackjack") {
            return this.blackjackAction(request);
        } else if (post && pathname === "/api/chat/vote") {
            return this.vote(request);
        } else if (post && pathname === "/api/chat/giveaway") {
            return this.giveawayJoin(request);
        } else if (post && pathname === "/api/chat/edit") {
            return this.editMessage(request);
        } else if (post && pathname === "/api/chat/block") {
            return this.blockAction(request);
        } else if (post && pathname === "/api/chat/submit") {
            return this.submitAsset(request, searchParams);
        } else if (get && pathname === "/api/chat/community") {
            return this.community();
        } else if (get && pathname.startsWith("/api/chat/asset/")) {
            return this.getAsset(pathname.slice("/api/chat/asset/".length));
        } else if (post && pathname === "/api/chat/react") {
            return this.react(request);
        } else if (post && pathname === "/api/chat/delete") {
            return this.deleteMessage(request);
        } else if (post && pathname === "/api/chat/avatar") {
            return this.postAvatar(request, searchParams);
        } else if (post && pathname === "/api/chat/banner") {
            return this.postBanner(request, searchParams);
        } else if (get && pathname.startsWith("/api/chat/banner/")) {
            return this.getBanner(pathname.slice("/api/chat/banner/".length));
        } else if (get && pathname.startsWith("/api/chat/avatar/")) {
            return this.getAvatar(pathname.slice("/api/chat/avatar/".length));
        } else if (post && pathname === "/api/chat/site-edit") {
            return this.siteEdit(request);
        } else if (post && pathname === "/api/site/register") {
            return this.siteRegister(request);
        } else if (post && pathname === "/api/site/login") {
            return this.siteLogin(request);
        } else if (post && pathname === "/api/site/reset") {
            return this.siteReset(request);
        } else if (post && pathname === "/api/site/logout") {
            return this.siteLogout(request);
        } else if (get && pathname === "/api/site/me") {
            const username = await this.siteUser(request);
            return username ? json({ username, role: siteRole(username) }) : json({ error: "Not logged in." }, 401);
        } else if (post && pathname === "/api/auth/register") {
            return this.register(request);
        } else if (post && pathname === "/api/auth/login") {
            return this.login(request);
        } else if (post && pathname === "/api/auth/reset") {
            return this.resetPassword(request);
        } else if (post && pathname === "/api/auth/logout") {
            return this.logout(request);
        } else if (post && pathname === "/api/auth/profile") {
            return this.updateProfile(request);
        } else if (get && pathname === "/api/auth/me") {
            const username = await this.rawSession(request);
            if (!username) return json({ error: "Not logged in." }, 401);
            await this.loadMod();
            const ban = this.modMap.get(username.toLowerCase())?.banned;
            if (ban) return json({ error: `This account is banned.${ban.reason ? " Reason: " + ban.reason : ""}`, banned: true }, 403);
            this.touch(username);
            return json(await this.publicProfile(username));
        }

        return json({ error: "Not found." }, 404);
    }

    // ---------- helpers ----------

    async readBody(request) {
        try {
            return await request.json();
        } catch {
            return null;
        }
    }

    async createSession(username) {
        const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
        await this.ctx.storage.put(`s:${await sha256(token)}`, {
            username,
            expires: Date.now() + SESSION_MS,
        });
        return token;
    }

    /** The logged-in user, or null if logged out or banned. */
    async sessionUser(request) {
        const username = await this.rawSession(request);
        if (!username) return null;
        await this.loadMod();
        return this.modMap.get(username.toLowerCase())?.banned ? null : username;
    }

    async loadMod() {
        if (this.modLoaded) return;
        const list = await this.ctx.storage.list({ prefix: "mod:" });
        this.modMap = new Map([...list].map(([k, v]) => [k.slice(4), v]));
        this.modLoaded = true;
    }

    async rawSession(request) {
        const header = request.headers.get("authorization") || "";
        const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
        if (!token) return null;
        const key = `s:${await sha256(token)}`;
        const session = await this.ctx.storage.get(key);
        if (!session) return null;
        if (session.expires < Date.now()) {
            await this.ctx.storage.delete(key);
            return null;
        }
        return session.username;
    }

    /** storage.get for any number of keys (a single call is limited to 128). */
    async many(keys) {
        const out = new Map();
        for (let i = 0; i < keys.length; i += 100) {
            const part = await this.ctx.storage.get(keys.slice(i, i + 100));
            for (const [k, v] of part) out.set(k, v);
        }
        return out;
    }

    touch(username) {
        this.presence.set(username.toLowerCase(), { time: Date.now(), name: username });
        if (this.presence.size > 2000) {
            const now = Date.now();
            for (const [k, v] of this.presence) if (now - v.time > PRESENCE_MS) this.presence.delete(k);
        }
    }

    /** online / idle / dnd, or "offline" when invisible or not seen recently. */
    effectiveStatus(lower, user) {
        const seen = this.presence.get(lower);
        if (!seen || Date.now() - seen.time > PRESENCE_MS) return "offline";
        const status = user?.status || "online";
        return status === "invisible" ? "offline" : status;
    }

    async textLimit(username) {
        const user = await this.ctx.storage.get(`u:${username.toLowerCase()}`);
        const role = roleOf(username);
        if (this.hasPlus(user, role)) return MAX_TEXT_PLUS;
        return this.hasNitro(user, role) ? MAX_TEXT_NITRO : MAX_TEXT;
    }

    async imageLimit(username) {
        const user = await this.ctx.storage.get(`u:${username.toLowerCase()}`);
        const role = roleOf(username);
        if (this.hasPlus(user, role)) return MAX_IMAGE_PLUS;
        return this.hasNitro(user, role) ? MAX_IMAGE_NITRO : MAX_IMAGE_BYTES;
    }

    /** Add orbs. `earn` ones also count towards the leaderboards (gifts and refunds do not). */
    addOrbs(user, amount, earn = true) {
        const before = user.orbs || 0;
        // accounts from before lifetime totals existed start from what they already had
        if (user.earned === undefined) user.earned = before;
        user.orbs = before + amount;
        if (!earn) return;
        user.earned += amount;
        const wk = weekKey();
        if (user.weekKey !== wk) {
            user.weekKey = wk;
            user.weekEarned = 0;
        }
        user.weekEarned = (user.weekEarned || 0) + amount;
    }

    /** The owner always has Nitro; everyone else while their paid or gifted time lasts. */
    hasNitro(user, role) {
        return role === "a101" || (user?.nitroUntil || 0) > Date.now() || this.hasPlus(user, role);
    }

    /** Nitro Plus (includes Nitro): the owner always, everyone else while it lasts. */
    hasPlus(user, role) {
        return role === "a101" || (user?.plusUntil || 0) > Date.now();
    }

    /** What is really worn: owned, in the right slot, and Nitro items only while Nitro is active. */
    effectiveEquipped(user, nitro) {
        const owned = user.owned || [];
        const out = {};
        for (const slot of SLOTS) {
            const id = user.equipped?.[slot];
            const item = SHOP.find((i) => i.id === id && i.slot === slot);
            if (item && owned.includes(id) && (!item.nitro || nitro)) out[slot] = id;
        }
        return out;
    }

    badgesOf(user, role, friendCount) {
        const badges = [];
        if (role === "a101") badges.push("owner");
        if (role === "admin") badges.push("staff");
        if (this.hasPlus(user, role)) badges.push("plus");
        else if (this.hasNitro(user, role)) badges.push("nitro");
        if (user.seq && user.seq <= 100) badges.push("early");
        if ((user.msgCount || 0) >= 100) badges.push("chatter");
        const orbs = user.orbs || 0;
        if (orbs >= 500) badges.push("orbmaster");
        else if (orbs >= 50) badges.push("orbs");
        if (friendCount >= 5) badges.push("social");
        if (user.created && Date.now() - user.created >= 30 * 24 * 60 * 60 * 1000) badges.push("veteran");
        return badges;
    }

    makeProfile(user, fr, own = false) {
        const lower = user.username.toLowerCase();
        const role = roleOf(user.username);
        const friendCount = (fr?.friends || []).length;
        const nitro = this.hasNitro(user, role);
        return {
            username: user.username,
            role,
            nitro,
            plus: this.hasPlus(user, role),
            nitroUntil: role === "a101" ? 0 : user.nitroUntil || 0,
            plusUntil: role === "a101" ? 0 : user.plusUntil || 0,
            bannerImg: this.hasPlus(user, role) ? user.bannerImg || 0 : 0,
            bannerH: this.hasPlus(user, role) ? user.bannerH || 0 : 0,
            equipped: this.effectiveEquipped(user, nitro),
            avatarAnimated: !!user.avatarAnimated,
            avatar: user.avatar || 0,
            bio: user.bio || "",
            created: user.created || 0,
            pronouns: user.pronouns || "",
            statusText: user.statusText || "",
            banner: Number.isInteger(user.banner) ? user.banner : -1,
            status: this.effectiveStatus(lower, user),
            chosenStatus: user.status || "online",
            orbs: user.orbs || 0,
            msgCount: user.msgCount || 0,
            friends: friendCount,
            badges: this.badgesOf(user, role, friendCount),
            dmFriendsOnly: !!user.dmFriendsOnly,
            ...(own ? { favGifs: user.favGifs || [], blocked: user.blocked || [], invited: user.refCount || 0 } : {}),
        };
    }

    async publicProfile(username) {
        const lower = username.toLowerCase();
        const user = (await this.ctx.storage.get(`u:${lower}`)) || { username };
        const fr = await this.ctx.storage.get(`fr:${lower}`);
        return this.makeProfile(user, fr, true);
    }

    /** Turn { channel } / { dm } / { group } into a storage key, enforcing who may read or post. */
    async resolveTarget(username, source, forPost) {
        const group = source.group ? String(source.group) : "";
        if (group) {
            if (!username) return { error: json({ error: "Log in to use group chats." }, 401) };
            const meta = /^[0-9a-f]{8}$/.test(group) ? await this.ctx.storage.get(`gm:${group}`) : null;
            if (!meta || !meta.members.includes(username.toLowerCase())) {
                return { error: json({ error: "Group not found." }, 404) };
            }
            return { key: `g:${group}`, isDm: true, group: meta };
        }

        const dm = source.dm ? String(source.dm).trim() : "";
        if (dm) {
            if (!username) return { error: json({ error: "Log in to use direct messages." }, 401) };
            const other = await this.ctx.storage.get(`u:${dm.toLowerCase()}`);
            if (!other) return { error: json({ error: "No such user." }, 404) };
            if (other.username.toLowerCase() === username.toLowerCase()) {
                return { error: json({ error: "You can't message yourself." }, 400) };
            }
            if (forPost && (other.blocked || []).includes(username.toLowerCase())) {
                return { error: json({ error: "You can't message this user." }, 403) };
            }
            if (forPost) {
                const mine = await this.ctx.storage.get(`u:${username.toLowerCase()}`);
                if ((mine?.blocked || []).includes(other.username.toLowerCase())) {
                    return { error: json({ error: "You blocked this user. Unblock them to send messages." }, 403) };
                }
            }
            if (forPost && other.dmFriendsOnly) {
                const fr = await this.ctx.storage.get(`fr:${other.username.toLowerCase()}`);
                if (!(fr?.friends || []).includes(username.toLowerCase())) {
                    return { error: json({ error: "This user only accepts messages from friends." }, 403) };
                }
            }
            return { key: dmKey(username, other.username), isDm: true };
        }

        const channel = String(source.channel || "general");
        if (!has(CHANNELS, channel)) return { error: json({ error: "Unknown channel." }, 404) };
        const allowed = CHANNELS[channel].post;
        if (forPost && allowed && !allowed.includes(roleOf(username))) {
            return { error: json({ error: `Only ${allowed.join(", ")} can post in #${channel}.` }, 403) };
        }
        return { key: channel, isDm: false };
    }

    async bumpVersion(key) {
        await this.ctx.storage.put(`ver:${key}`, ((await this.ctx.storage.get(`ver:${key}`)) || 0) + 1);
        await this.announceChange(key);
    }

    // ---------- anti-spam ----------

    addStrike(lower) {
        const now = Date.now();
        const list = recent(this.strikes.get(lower), STRIKE_WINDOW_MS, now);
        list.push(now);
        if (list.length >= STRIKES_FOR_TIMEOUT) {
            this.timeouts.set(lower, now + TIMEOUT_MS);
            this.strikes.delete(lower);
        } else {
            this.strikes.set(lower, list);
        }
    }

    /** Cheap checks done before reading any upload: timeout, cooldown, burst limit. */
    rateCheck(username) {
        const lower = username.toLowerCase();
        const now = Date.now();
        const until = this.timeouts.get(lower) || 0;
        if (until > now) {
            return json(
                { error: `You're timed out for spamming. Try again in ${Math.ceil((until - now) / 1000)}s.` },
                429,
            );
        }
        const muted = this.modMap.get(lower);
        if (muted?.mutedUntil > now) {
            return json(
                { error: `You are muted for ${Math.ceil((muted.mutedUntil - now) / 60000)} more minute(s).${muted.muteReason ? " Reason: " + muted.muteReason : ""}` },
                403,
            );
        }
        if (now - (this.lastSent.get(lower) || 0) < COOLDOWN_MS) {
            return json({ error: "Slow down a little." }, 429);
        }
        if (recent(this.history.get(lower), SPAM_WINDOW_MS, now).length >= SPAM_WINDOW_MAX) {
            this.addStrike(lower);
            return json({ error: "You're sending messages too fast." }, 429);
        }
        return null;
    }

    /** Checks on what the message says: links, mentions, repeats. */
    contentCheck(username, text, user, editing = false) {
        if (!text) return null;
        const lower = username.toLowerCase();
        const now = Date.now();
        const links = (text.match(/https?:\/\//gi) || []).length;
        if (links > MAX_LINKS) return json({ error: `Please keep it to ${MAX_LINKS} links per message.` }, 400);
        if (links && user?.created && now - user.created < NEW_ACCOUNT_MS) {
            return json({ error: "New accounts can't post links for a couple of minutes." }, 403);
        }
        if ((text.match(/@[A-Za-z0-9_]{3,20}/g) || []).length > MAX_MENTIONS) {
            return json({ error: `You can mention at most ${MAX_MENTIONS} people per message.` }, 400);
        }
        const normalized = text.toLowerCase().replace(/\s+/g, " ").trim();
        const last = this.lastText.get(lower);
        // bot commands (/hunt, /cf ...) are meant to be repeated; they have their own cooldowns
        if (!editing && !normalized.startsWith("/") && last && last.text === normalized && now - last.time < DUP_WINDOW_MS) {
            this.addStrike(lower);
            return json({ error: "Don't repeat yourself." }, 429);
        }
        return null;
    }

    recordSent(username, text) {
        const lower = username.toLowerCase();
        const now = Date.now();
        this.lastSent.set(lower, now);
        this.history.set(lower, [...recent(this.history.get(lower), SPAM_WINDOW_MS, now), now]);
        if (text) this.lastText.set(lower, { text: text.toLowerCase().replace(/\s+/g, " ").trim(), time: now });
        if (this.lastSent.size > 2000) {
            this.lastSent.clear();
            this.history.clear();
            this.lastText.clear();
        }
    }

    hitLimit(map, key, windowMs, max) {
        const now = Date.now();
        const list = recent(map.get(key), windowMs, now);
        if (list.length >= max) {
            map.set(key, list);
            return true;
        }
        list.push(now);
        map.set(key, list);
        if (map.size > 2000) map.clear();
        return false;
    }

    // ---------- auth ----------

    tooManyFails(id) {
        const entry = this.fails.get(id);
        if (!entry) return false;
        if (Date.now() - entry.first > FAIL_WINDOW_MS) {
            this.fails.delete(id);
            return false;
        }
        return entry.count >= MAX_FAILS;
    }

    recordFail(id) {
        const entry = this.fails.get(id);
        if (!entry || Date.now() - entry.first > FAIL_WINDOW_MS) {
            this.fails.set(id, { count: 1, first: Date.now() });
        } else {
            entry.count++;
        }
        if (this.fails.size > 500) this.fails.clear();
    }

    async register(request) {
        const body = await this.readBody(request);
        const username = String(body?.username ?? "").trim();
        const password = String(body?.password ?? "");
        const ip = request.headers.get("cf-connecting-ip") || "unknown";

        if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
            return json({ error: "Username must be 3-20 letters, numbers or underscores." }, 400);
        }
        if (password.length < 6 || password.length > 100) {
            return json({ error: "Password must be 6-100 characters." }, 400);
        }

        const lower = username.toLowerCase();
        if (has(CLAIM_HASHES, lower)) {
            const failId = `claim|${ip}`;
            if (this.tooManyFails(failId)) {
                return json({ error: "Too many attempts. Try again in a few minutes." }, 429);
            }
            const claim = String(body?.claim ?? "").trim().toLowerCase();
            if (!claim || !safeEqual(await sha256(claim), CLAIM_HASHES[lower])) {
                if (claim) this.recordFail(failId);
                return json(
                    { error: "That username is reserved. Enter its claim code.", claim: true },
                    403,
                );
            }
        }

        const key = `u:${lower}`;
        if (await this.ctx.storage.get(key)) {
            return json({ error: "That username is taken." }, 409);
        }
        if (this.hitLimit(this.registerHits, ip, 60 * 60 * 1000, REGISTER_PER_HOUR)) {
            return json({ error: "Too many accounts created from your connection. Try again later." }, 429);
        }

        const refName = String(body?.ref ?? "").trim().toLowerCase();
        const inviter = NAME_RE.test(refName) && refName !== lower ? await this.ctx.storage.get(`u:${refName}`) : null;
        const seq = ((await this.ctx.storage.get("useq")) || 0) + 1;
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const user = {
            username,
            salt: toHex(salt),
            hash: await hashPassword(password, salt),
            created: Date.now(),
            seq,
            bio: "",
            avatar: 0,
            orbs: 0,
            msgCount: 0,
            status: "online",
            ...(inviter ? { ref: refName } : {}),
        };
        await this.ctx.storage.put({ [key]: user, useq: seq });
        this.touch(username);
        await this.botMessage("general", { text: `Welcome to the chat, @${username}! Read the rules in #rules and say hi.` }, { mentions: [username] });
        return json({ ...(await this.publicProfile(username)), token: await this.createSession(username) });
    }

    /** Sets a new password with a one-time reset code. Everyone signed in to the account is signed out. */
    async resetPassword(request) {
        const body = await this.readBody(request);
        const lower = String(body?.username ?? "").trim().toLowerCase();
        const password = String(body?.password ?? "");
        const code = String(body?.code ?? "").trim().toLowerCase();
        const failId = `reset|${request.headers.get("cf-connecting-ip") || "unknown"}`;

        if (this.tooManyFails(failId)) {
            return json({ error: "Too many attempts. Try again in a few minutes." }, 429);
        }
        if (password.length < 6 || password.length > 100) {
            return json({ error: "Password must be 6-100 characters." }, 400);
        }
        const key = `u:${lower}`;
        const user = has(RESET_HASHES, lower) ? await this.ctx.storage.get(key) : null;
        const codeHash = await sha256(code);
        if (!user || !safeEqual(codeHash, RESET_HASHES[lower]) || (await this.ctx.storage.get(`resetused:${codeHash}`))) {
            this.recordFail(failId);
            return json({ error: "That reset code doesn't work for this account." }, 401);
        }

        const salt = crypto.getRandomValues(new Uint8Array(16));
        user.salt = toHex(salt);
        user.hash = await hashPassword(password, salt);
        await this.ctx.storage.put({ [key]: user, [`resetused:${codeHash}`]: Date.now() });
        const sessions = await this.ctx.storage.list({ prefix: "s:" });
        const mine = [...sessions].filter(([, s]) => s.username.toLowerCase() === lower).map(([k]) => k);
        for (let i = 0; i < mine.length; i += 100) await this.ctx.storage.delete(mine.slice(i, i + 100));
        return json({ ...(await this.publicProfile(user.username)), token: await this.createSession(user.username) });
    }

    async login(request) {
        const body = await this.readBody(request);
        const username = String(body?.username ?? "").trim();
        const password = String(body?.password ?? "");
        const ip = request.headers.get("cf-connecting-ip") || "unknown";
        const failId = `${ip}|${username.toLowerCase()}`;

        if (this.tooManyFails(failId)) {
            return json({ error: "Too many attempts. Try again in a few minutes." }, 429);
        }

        const user = await this.ctx.storage.get(`u:${username.toLowerCase()}`);
        const salt = user ? fromHex(user.salt) : crypto.getRandomValues(new Uint8Array(16));
        const hash = await hashPassword(password, salt);

        if (!user || !safeEqual(hash, user.hash)) {
            this.recordFail(failId);
            return json({ error: "Wrong username or password." }, 401);
        }

        this.fails.delete(failId);
        await this.loadMod();
        const banned = this.modMap.get(user.username.toLowerCase())?.banned;
        if (banned) {
            return json({ error: `This account is banned.${banned.reason ? " Reason: " + banned.reason : ""}`, banned: true }, 403);
        }
        this.touch(user.username);
        return json({
            ...(await this.publicProfile(user.username)),
            token: await this.createSession(user.username),
        });
    }

    async logout(request) {
        const header = request.headers.get("authorization") || "";
        const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
        if (token) await this.ctx.storage.delete(`s:${await sha256(token)}`);
        return json({ ok: true });
    }

    async updateProfile(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const body = (await this.readBody(request)) || {};
        const key = `u:${username.toLowerCase()}`;
        const user = await this.ctx.storage.get(key);
        const clean = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

        if ("bio" in body) user.bio = clean(body.bio, MAX_BIO);
        if ("pronouns" in body) user.pronouns = clean(body.pronouns, 20);
        if ("statusText" in body) user.statusText = clean(body.statusText, 40);
        if ("banner" in body) {
            const banner = Number(body.banner);
            user.banner = Number.isInteger(banner) && banner >= 0 && banner < BANNER_COUNT ? banner : undefined;
        }
        if ("bannerH" in body && this.hasPlus(user, roleOf(username))) {
            const h = Math.round(Number(body.bannerH));
            user.bannerH = Number.isFinite(h) && h > 0 ? Math.min(Math.max(h, BANNER_H_MIN), BANNER_H_MAX) : undefined;
        }
        if ("status" in body) {
            if (!STATUSES.includes(body.status)) return json({ error: "Unknown status." }, 400);
            user.status = body.status;
        }
        if ("dmFriendsOnly" in body) user.dmFriendsOnly = !!body.dmFriendsOnly;
        if ("favGifs" in body) {
            const list = Array.isArray(body.favGifs) ? body.favGifs : [];
            user.favGifs = [...new Set(list.map(String).filter((g) => GIF_RE.test(g) || GIF_ID_RE.test(g)))].slice(0, 50);
        }

        await this.ctx.storage.put(key, user);
        this.touch(username);
        return json(await this.publicProfile(username));
    }

    // ---------- profiles & avatars ----------

    async profiles(searchParams) {
        const names = [
            ...new Set(
                String(searchParams.get("names") ?? "")
                    .split(",")
                    .map((n) => n.trim().toLowerCase())
                    .filter((n) => NAME_RE.test(n)),
            ),
        ].slice(0, 40);
        if (!names.length) return json({ profiles: [] });
        const users = await this.many(names.map((n) => `u:${n}`));
        const frs = await this.many(names.map((n) => `fr:${n}`));
        return json({
            profiles: names
                .filter((n) => users.has(`u:${n}`))
                .map((n) => this.makeProfile(users.get(`u:${n}`), frs.get(`fr:${n}`))),
        });
    }

    async leaderboard(searchParams) {
        const type = searchParams.get("type") === "week" ? "week" : "all";
        const now = Date.now();
        const cached = this.board[type];
        if (!cached || now - cached.time > 30000) {
            const list = await this.ctx.storage.list({ prefix: "u:", limit: 2000 });
            const wk = weekKey();
            const score = (u) => (type === "week" ? (u.weekKey === wk ? u.weekEarned || 0 : 0) : u.earned ?? u.orbs ?? 0);
            this.board[type] = {
                time: now,
                data: [...list.values()]
                    .filter((u) => score(u) > 0)
                    .sort((a, b) => score(b) - score(a))
                    .slice(0, 10)
                    .map((u) => ({ username: u.username, orbs: score(u), avatar: u.avatar || 0 })),
            };
        }
        return json({ leaders: this.board[type].data, type });
    }
    async postAvatar(request, searchParams) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const lower = username.toLowerCase();
        const key = `u:${lower}`;
        const user = await this.ctx.storage.get(key);

        if (searchParams.get("remove")) {
            await this.ctx.storage.delete(`av:${lower}`);
            await this.ctx.storage.put(key, { ...user, avatar: 0, avatarAnimated: false });
            return json({ avatar: 0 });
        }

        const nitro = this.hasNitro(user, roleOf(username));
        const max = this.hasPlus(user, roleOf(username)) ? MAX_AVATAR_PLUS : nitro ? MAX_AVATAR_NITRO : MAX_AVATAR_BYTES;
        const declared = Number(request.headers.get("content-length")) || 0;
        const bytes = declared > max ? null : await readLimited(request, max);
        if (!bytes) return json({ error: `Profile picture is too large (max ${max / 1024} KB).` }, 413);
        if (bytes.length === 0) return json({ error: "No image received." }, 400);
        const type = sniffImage(bytes) || sniffGif(bytes);
        if (!type) return json({ error: "Only JPEG, PNG, WebP or GIF images are allowed." }, 415);

        const animated = type === "image/gif" || isAnimatedWebp(bytes);
        if (animated && !nitro) {
            return json({ error: "Animated profile pictures need Nitro.", nitro: true }, 403);
        }

        const version = Date.now();
        await this.ctx.storage.put(`av:${lower}`, { type, bytes: bytes.buffer });
        await this.ctx.storage.put(key, { ...user, avatar: version, avatarAnimated: animated });
        return json({ avatar: version, animated });
    }

    async postBanner(request, searchParams) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const lower = username.toLowerCase();
        const key = `u:${lower}`;
        const user = await this.ctx.storage.get(key);

        if (searchParams.get("remove")) {
            await this.ctx.storage.delete(`bn:${lower}`);
            await this.ctx.storage.put(key, { ...user, bannerImg: 0 });
            return json({ bannerImg: 0 });
        }
        if (!this.hasPlus(user, roleOf(username))) {
            return json({ error: "Uploading a banner needs Nitro Plus.", plus: true }, 403);
        }
        const declared = Number(request.headers.get("content-length")) || 0;
        const bytes = declared > MAX_BANNER_PLUS ? null : await readLimited(request, MAX_BANNER_PLUS);
        if (!bytes) return json({ error: `Banner is too large (max ${MAX_BANNER_PLUS / 1024} KB).` }, 413);
        if (bytes.length === 0) return json({ error: "No image received." }, 400);
        const type = sniffImage(bytes) || sniffGif(bytes);
        if (!type) return json({ error: "Only JPEG, PNG, WebP or GIF images are allowed." }, 415);

        const version = Date.now();
        await this.ctx.storage.put(`bn:${lower}`, { type, bytes: bytes.buffer });
        await this.ctx.storage.put(key, { ...user, bannerImg: version });
        return json({ bannerImg: version });
    }

    async getBanner(name) {
        const lower = name.toLowerCase();
        if (!NAME_RE.test(lower)) return json({ error: "Not found." }, 404);
        const banner = await this.ctx.storage.get(`bn:${lower}`);
        if (!banner) return json({ error: "Not found." }, 404);
        return new Response(banner.bytes, {
            headers: { ...IMAGE_HEADERS(banner.type), "cache-control": "public, max-age=31536000, immutable" },
        });
    }

    async getAvatar(name) {
        const lower = name.toLowerCase();
        if (!NAME_RE.test(lower)) return json({ error: "Not found." }, 404);
        const avatar = await this.ctx.storage.get(`av:${lower}`);
        if (!avatar) return json({ error: "Not found." }, 404);
        return new Response(avatar.bytes, {
            headers: { ...IMAGE_HEADERS(avatar.type), "cache-control": "public, max-age=31536000, immutable" },
        });
    }

    // ---------- shop & nitro ----------

    async shop(request) {
        const username = await this.sessionUser(request);
        const out = { items: SHOP, nitro: { price: NITRO_PRICE, days: NITRO_DAYS, orbsPerMessage: NITRO_ORBS }, plus: { price: PLUS_PRICE, days: PLUS_DAYS, orbsPerMessage: PLUS_ORBS }, box: { price: BOX_PRICE } };
        if (username) {
            const user = await this.ctx.storage.get(`u:${username.toLowerCase()}`);
            const role = roleOf(username);
            const nitro = this.hasNitro(user, role);
            Object.assign(out, {
                orbs: user.orbs || 0,
                owned: user.owned || [],
                equipped: user.equipped || {},
                nitroActive: nitro,
                nitroUntil: role === "a101" ? 0 : user.nitroUntil || 0,
                lifetime: role === "a101",
                plusActive: this.hasPlus(user, role),
                plusUntil: role === "a101" ? 0 : user.plusUntil || 0,
            });
        }
        return json(out);
    }

    async shopAction(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const lower = username.toLowerCase();
        const role = roleOf(username);
        const key = `u:${lower}`;
        const user = await this.ctx.storage.get(key);
        const body = (await this.readBody(request)) || {};
        const action = String(body.action ?? "");
        const nitro = this.hasNitro(user, role);
        const item = SHOP.find((i) => i.id === body.item);
        user.owned = user.owned || [];
        user.equipped = user.equipped || {};

        if (action === "buy") {
            if (!item) return json({ error: "That item doesn't exist." }, 404);
            if (user.owned.includes(item.id)) return json({ error: "You already own that." }, 400);
            if (item.nitro && !nitro) return json({ error: "That item needs Nitro.", nitro: true }, 403);
            if ((user.orbs || 0) < item.price) return json({ error: "Not enough orbs." }, 400);
            user.orbs -= item.price;
            user.owned.push(item.id);
            user.equipped[item.slot] = item.id; // wear it straight away
        } else if (action === "equip") {
            if (!item || !user.owned.includes(item.id)) return json({ error: "You don't own that." }, 400);
            if (item.nitro && !nitro) return json({ error: "That item needs Nitro.", nitro: true }, 403);
            user.equipped[item.slot] = item.id;
        } else if (action === "box") {
            if ((user.orbs || 0) < BOX_PRICE) return json({ error: "Not enough orbs." }, 400);
            const pool = SHOP.filter((i) => !user.owned.includes(i.id) && (!i.nitro || nitro));
            if (!pool.length) return json({ error: "You already own everything you can get!" }, 400);
            // cheaper items turn up more often
            const weights = pool.map((i) => 1 / i.price);
            let roll = Math.random() * weights.reduce((a, b) => a + b, 0);
            let won = pool[pool.length - 1];
            for (let n = 0; n < pool.length; n++) {
                roll -= weights[n];
                if (roll <= 0) {
                    won = pool[n];
                    break;
                }
            }
            user.orbs -= BOX_PRICE;
            user.owned.push(won.id);
            if (!user.equipped[won.slot]) user.equipped[won.slot] = won.id;
            await this.ctx.storage.put(key, user);
            return json({ ok: true, won, profile: await this.publicProfile(username) });
        } else if (action === "unequip") {
            if (!SLOTS.includes(body.slot)) return json({ error: "Unknown slot." }, 400);
            delete user.equipped[body.slot];
        } else if (action === "nitro") {
            if (role === "a101") return json({ error: "You already have Nitro forever." }, 400);
            if ((user.orbs || 0) < NITRO_PRICE) return json({ error: "Not enough orbs." }, 400);
            user.orbs -= NITRO_PRICE;
            user.nitroUntil = Math.max(user.nitroUntil || 0, Date.now()) + NITRO_DAYS * DAY_MS;
        } else if (action === "plus") {
            if (role === "a101") return json({ error: "You already have Nitro Plus forever." }, 400);
            if ((user.orbs || 0) < PLUS_PRICE) return json({ error: "Not enough orbs." }, 400);
            user.orbs -= PLUS_PRICE;
            user.plusUntil = Math.max(user.plusUntil || 0, Date.now()) + PLUS_DAYS * DAY_MS;
        } else if (action === "gift") {
            if (role !== "a101") return json({ error: "Only the owner can gift Nitro." }, 403);
            const targetKey = `u:${String(body.user ?? "").trim().toLowerCase()}`;
            const target = await this.ctx.storage.get(targetKey);
            if (!target) return json({ error: "No such user." }, 404);
            const days = Math.min(Math.max(Math.round(Number(body.days) || NITRO_DAYS), 1), 365);
            target.nitroUntil = Math.max(target.nitroUntil || 0, Date.now()) + days * DAY_MS;
            await this.ctx.storage.put(targetKey, target);
            return json({ ok: true, until: target.nitroUntil });
        } else if (action === "redeem") {
            return this.redeemCode(username, body.code);
        } else if (action === "codes" || action === "codelist") {
            if (role !== "a101") return json({ error: "Only the owner can make codes." }, 403);
            return action === "codes" ? this.makeCodes(body) : this.listCodes();
        } else {
            return json({ error: "Unknown action." }, 400);
        }

        await this.ctx.storage.put(key, user);
        return json({ ok: true, profile: await this.publicProfile(username) });
    }

    /** A code is looked up by its hash, so dashes, spaces and small letters don't matter when typing it. */
    async codeKey(typed) {
        return `gc:${await sha256(String(typed ?? "").toUpperCase().replace(/[^A-Z0-9]/g, ""))}`;
    }

    async redeemCode(username, typed) {
        const lower = username.toLowerCase();
        if (roleOf(username) === "a101") return json({ error: "You already have Nitro forever. Keep the code for someone else." }, 400);
        const failId = `code|${lower}`;
        if (this.tooManyFails(failId)) return json({ error: "Too many attempts. Try again in a few minutes." }, 429);
        const codeKey = await this.codeKey(typed);
        const code = await this.ctx.storage.get(codeKey);
        const user = await this.ctx.storage.get(`u:${lower}`);
        if (!code || code.usedBy) {
            this.recordFail(failId);
            return json({ error: "That code doesn't work or was already used." }, 404);
        }
        const field = code.tier === "plus" ? "plusUntil" : "nitroUntil";
        user[field] = Math.max(user[field] || 0, Date.now()) + code.days * DAY_MS;
        await this.ctx.storage.put({ [codeKey]: { ...code, usedBy: username, usedAt: Date.now() }, [`u:${lower}`]: user });
        return json({ ok: true, tier: code.tier, until: user[field], profile: await this.publicProfile(username) });
    }

    async makeCodes(body) {
        const tier = body.tier === "plus" ? "plus" : "nitro";
        const days = Math.min(Math.max(Math.round(Number(body.days) || NITRO_DAYS), 1), 365);
        const count = Math.min(Math.max(Math.round(Number(body.count) || 1), 1), MAX_CODES_AT_ONCE);
        const codes = [];
        for (let i = 0; i < count; i++) {
            const letters = [];
            while (letters.length < 12) {
                const [byte] = crypto.getRandomValues(new Uint8Array(1));
                // 248 is the largest multiple of the alphabet's 31 letters, so every letter is equally likely
                if (byte < 248) letters.push(CODE_ALPHABET[byte % 31]);
            }
            const code = `A101-${letters.slice(0, 4).join("")}-${letters.slice(4, 8).join("")}-${letters.slice(8).join("")}`;
            await this.ctx.storage.put(await this.codeKey(code), { tier, days, made: Date.now(), hint: code.slice(-4) });
            codes.push(code);
        }
        return json({ ok: true, codes });
    }

    async listCodes() {
        const all = [...(await this.ctx.storage.list({ prefix: "gc:" })).values()];
        all.sort((a, b) => b.made - a.made);
        return json({ ok: true, codes: all.slice(0, 50).map((c) => ({ hint: c.hint, tier: c.tier, days: c.days, made: c.made, usedBy: c.usedBy || "" })) });
    }

    // ---------- typing, search, reports ----------

    typingNames(key, me) {
        const map = this.typing.get(key);
        if (!map) return [];
        const now = Date.now();
        const exclude = me ? me.toLowerCase() : "";
        const names = [];
        for (const [lower, entry] of map) {
            if (now - entry.time >= TYPING_MS) map.delete(lower);
            else if (lower !== exclude) names.push(entry.name);
        }
        return names.slice(0, 4);
    }

    async typingPing(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const body = (await this.readBody(request)) || {};
        const target = await this.resolveTarget(username, body, true);
        if (target.error) return target.error;
        const map = this.typing.get(target.key) || new Map();
        map.set(username.toLowerCase(), { name: username, time: Date.now() });
        this.typing.set(target.key, map);
        if (this.typing.size > 500) this.typing.clear();
        return json({ ok: true });
    }

    async search(request, searchParams) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in to search." }, 401);
        if (this.hitLimit(this.searchHits, username.toLowerCase(), 60 * 1000, 12)) {
            return json({ error: "You're searching too fast." }, 429);
        }
        const q = String(searchParams.get("q") ?? "").trim().toLowerCase().slice(0, 50);
        if (q.length < 2) return json({ results: [] });
        const ids = Object.keys(CHANNELS);
        const lists = await this.many(ids.map((c) => `m:${c}`));
        const results = [];
        for (const channel of ids) {
            for (const m of lists.get(`m:${channel}`) || []) {
                if ((m.text || "").toLowerCase().includes(q) || m.name.toLowerCase().includes(q)) {
                    results.push({ channel, id: m.id, name: m.name, text: (m.text || "").slice(0, 200), time: m.time });
                }
            }
        }
        results.sort((a, b) => b.time - a.time);
        return json({ results: results.slice(0, 30) });
    }

    async report(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in to report." }, 401);
        const lower = username.toLowerCase();
        if (this.hitLimit(this.reportHits, lower, 60 * 60 * 1000, 5)) {
            return json({ error: "You have sent a lot of reports. Try again later." }, 429);
        }
        const body = (await this.readBody(request)) || {};
        const target = await this.resolveTarget(username, body, false);
        if (target.error) return target.error;
        const messages = (await this.ctx.storage.get(`m:${target.key}`)) || [];
        const message = messages.find((m) => m.id === Number(body.id));
        if (!message) return json({ error: "Message not found." }, 404);
        if (message.name.toLowerCase() === lower) return json({ error: "You can't report your own message." }, 400);
        if (message.name === BOT_NAME || message.name === CASINO_NAME || message.name === ZOO_NAME || message.name === GIVEAWAY_NAME) return json({ error: "That is a bot." }, 400);

        const reports = (await this.ctx.storage.get("reports")) || [];
        if (reports.some((r) => r.reporter === lower && r.key === target.key && r.msgId === message.id)) {
            return json({ error: "You already reported that message." }, 400);
        }
        reports.push({
            id: `${Date.now().toString(36)}${toHex(crypto.getRandomValues(new Uint8Array(2)))}`,
            reporter: username,
            target: message.name,
            text: (message.text || (message.image ? "[image]" : message.video ? "[video]" : message.gif ? "[GIF]" : "")).slice(0, 300),
            where: target.key.startsWith("dm:") ? "a direct message" : target.key.startsWith("g:") ? "a group chat" : `#${target.key}`,
            msgId: message.id,
            key: target.key,
            reason: String(body.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 100),
            time: Date.now(),
        });
        await this.ctx.storage.put("reports", reports.slice(-MAX_REPORTS));
        return json({ ok: true });
    }

    // ---------- moderation ----------

    async requireMod(request) {
        const username = await this.sessionUser(request);
        if (!username) return { error: json({ error: "Log in first." }, 401) };
        if (!MODERATORS.includes(roleOf(username))) return { error: json({ error: "Moderators only." }, 403) };
        return { username };
    }

    async modOverview(request) {
        const who = await this.requireMod(request);
        if (who.error) return who.error;
        const now = Date.now();
        const entries = [...this.modMap];
        const names = await this.many(entries.map(([lower]) => `u:${lower}`));
        const nameOf = (lower) => names.get(`u:${lower}`)?.username || lower;
        return json({
            reports: ((await this.ctx.storage.get("reports")) || []).slice().reverse(),
            muted: entries
                .filter(([, m]) => m.mutedUntil > now)
                .map(([lower, m]) => ({ user: nameOf(lower), until: m.mutedUntil, reason: m.muteReason || "" })),
            banned: entries
                .filter(([, m]) => m.banned)
                .map(([lower, m]) => ({ user: nameOf(lower), by: m.banned.by, reason: m.banned.reason, time: m.banned.time })),
            log: ((await this.ctx.storage.get("modlog")) || []).slice(-30).reverse(),
            submissions: (await this.ctx.storage.get("pending")) || [],
            community: (await this.ctx.storage.get("community")) || [],
        });
    }

    async modAction(request) {
        const who = await this.requireMod(request);
        if (who.error) return who.error;
        const actor = who.username;
        const body = (await this.readBody(request)) || {};
        const action = String(body.action ?? "");
        const reason = String(body.reason ?? "").replace(/\s+/g, " ").trim().slice(0, 100);

        if (action === "asset-approve" || action === "asset-reject" || action === "asset-remove") {
            const pending = (await this.ctx.storage.get("pending")) || [];
            const community = (await this.ctx.storage.get("community")) || [];
            const id = String(body.id ?? "");
            if (action === "asset-remove") {
                if (!community.some((c) => c.id === id)) return json({ error: "Not found." }, 404);
                await this.ctx.storage.put("community", community.filter((c) => c.id !== id));
                await this.ctx.storage.delete(`ca:${id}`);
            } else {
                const item = pending.find((p) => p.id === id);
                if (!item) return json({ error: "Not found." }, 404);
                await this.ctx.storage.put("pending", pending.filter((p) => p.id !== id));
                if (action === "asset-approve") {
                    await this.ctx.storage.put("community", [...community, { id: item.id, kind: item.kind, name: item.name, by: item.by, video: !!item.video }]);
                } else {
                    await this.ctx.storage.delete(`ca:${id}`);
                }
            }
            const log = (await this.ctx.storage.get("modlog")) || [];
            log.push({ time: Date.now(), by: actor, action, user: String(body.name || id), reason: "" });
            await this.ctx.storage.put("modlog", log.slice(-100));
            return json({ ok: true });
        }

        if (action === "resolve") {
            const reports = ((await this.ctx.storage.get("reports")) || []).filter((r) => r.id !== body.id);
            await this.ctx.storage.put("reports", reports);
            return json({ ok: true });
        }

        const target = await this.ctx.storage.get(`u:${String(body.user ?? "").trim().toLowerCase()}`);
        if (!target) return json({ error: "No such user." }, 404);
        const lower = target.username.toLowerCase();
        if (lower === actor.toLowerCase()) return json({ error: "You can't do that to yourself." }, 400);
        if (RANK[roleOf(target.username)] >= RANK[roleOf(actor)]) {
            return json({ error: "You can only act on people below your rank." }, 403);
        }

        await this.loadMod();
        const rec = { ...(this.modMap.get(lower) || {}) };
        const now = Date.now();
        if (action === "mute") {
            const minutes = Math.min(Math.max(Math.round(Number(body.minutes) || 10), 1), MAX_MUTE_MINUTES);
            rec.mutedUntil = now + minutes * 60000;
            rec.muteReason = reason;
        } else if (action === "unmute") {
            delete rec.mutedUntil;
            delete rec.muteReason;
        } else if (action === "ban") {
            rec.banned = { by: actor, reason, time: now };
        } else if (action === "unban") {
            delete rec.banned;
        } else if (action === "warn") {
            if (!reason) return json({ error: "Add a reason for the warning." }, 400);
            rec.warnings = [...(rec.warnings || []), { id: now, by: actor, reason, time: now, ack: false }].slice(-10);
        } else {
            return json({ error: "Unknown action." }, 400);
        }

        this.modMap.set(lower, rec);
        await this.ctx.storage.put(`mod:${lower}`, rec);
        const log = (await this.ctx.storage.get("modlog")) || [];
        log.push({ time: now, by: actor, action, user: target.username, reason });
        await this.ctx.storage.put("modlog", log.slice(-100));
        return json({ ok: true });
    }

    async ack(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const body = (await this.readBody(request)) || {};
        const lower = username.toLowerCase();
        const rec = this.modMap.get(lower);
        if (rec?.warnings) {
            rec.warnings = rec.warnings.map((w) => (w.id === Number(body.id) ? { ...w, ack: true } : w));
            await this.ctx.storage.put(`mod:${lower}`, rec);
        }
        return json({ ok: true });
    }

    // ---------- polls, edits, blocks, community stickers and emoji ----------

    async vote(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in to vote." }, 401);
        if (this.hitLimit(this.reactHits, username.toLowerCase(), 10 * 1000, REACT_PER_10S)) {
            return json({ error: "You're voting too fast." }, 429);
        }
        const body = (await this.readBody(request)) || {};
        const target = await this.resolveTarget(username, body, false);
        if (target.error) return target.error;
        const messages = (await this.ctx.storage.get(`m:${target.key}`)) || [];
        const message = messages.find((m) => m.id === Number(body.id));
        const poll = message?.poll;
        if (!poll) return json({ error: "That poll doesn't exist." }, 404);
        if (Date.now() > poll.ends) return json({ error: "This poll has ended." }, 400);
        const option = Number(body.option);
        if (!Number.isInteger(option) || option < 0 || option >= poll.options.length) {
            return json({ error: "Pick one of the options." }, 400);
        }
        const had = poll.votes[option].includes(username);
        poll.votes = poll.votes.map((list) => list.filter((n) => n !== username));
        if (!had) poll.votes[option].push(username);
        await this.ctx.storage.put(`m:${target.key}`, messages);
        await this.bumpVersion(target.key);
        return json({ ok: true });
    }

    // ---------- auto delete ----------

    /** Minutes after which commands and bot answers are removed from this channel (0 = never). */
    async autoDeleteMinutes(key) {
        if (!this.autoDelCfg || Date.now() - this.autoDelCfg.time > 60 * 1000) {
            this.autoDelCfg = { time: Date.now(), data: (await this.ctx.storage.get("autodel")) || {} };
        }
        const set = this.autoDelCfg.data[key];
        return set !== undefined ? set : AUTO_DELETE_DEFAULTS[key] || 0;
    }

    /** Removes expired commands and bot answers. Returns true when something was removed. */
    async autoDeleteMessages(key, messages) {
        const minutes = await this.autoDeleteMinutes(key);
        if (!minutes) return false;
        const now = Date.now();
        const cut = now - minutes * 60 * 1000;
        // things people can still act on stay until they are finished
        const live = (m) =>
            m.giveaway?.status === "open" || (m.poll && m.poll.ends > now) || m.duel?.status === "open" || (m.bj && now - m.time < BJ_TTL_MS);
        const keep = messages.filter((m) => !(m.time < cut && (m.bot || String(m.text || "").startsWith("/")) && !live(m)));
        if (keep.length === messages.length) return false;
        await this.ctx.storage.put(`m:${key}`, keep);
        await this.bumpVersion(key);
        return true;
    }

    // ---------- a101 Giveaways ----------
    /** Draws (or cancels) a giveaway: pays the winners, refunds what is left to the host, and announces it. */
    async drawGiveaway(key, id, cancel = false) {
        const messages = (await this.ctx.storage.get(`m:${key}`)) || [];
        const message = messages.find((m) => m.id === id);
        const gw = message?.giveaway;
        if (!gw || gw.status !== "open") return null;
        const pool = [...gw.entries];
        const picked = [];
        const count = cancel ? 0 : Math.min(gw.winners, pool.length);
        while (picked.length < count) picked.push(pool.splice(crypto.getRandomValues(new Uint32Array(1))[0] % pool.length, 1)[0]);
        const each = Math.floor(gw.prize / gw.winners);
        const paid = each * picked.length;
        gw.status = cancel ? "cancelled" : "done";
        gw.picked = picked;
        gw.each = each;
        await this.ctx.storage.put(`m:${key}`, messages);
        for (const name of picked) {
            const winnerKey = `u:${name.toLowerCase()}`;
            const winner = await this.ctx.storage.get(winnerKey);
            if (!winner) continue;
            this.addOrbs(winner, each, false);
            await this.ctx.storage.put(winnerKey, winner);
        }
        // whatever was not paid out goes back to the host (staff giveaways were never paid for)
        if (!gw.staff && gw.prize - paid > 0) {
            const hostKey = `u:${gw.host.toLowerCase()}`;
            const host = await this.ctx.storage.get(hostKey);
            if (host) {
                this.addOrbs(host, gw.prize - paid, false);
                await this.ctx.storage.put(hostKey, host);
            }
        }
        const text = cancel
            ? `\u{1F6D1} ${gw.host}'s giveaway of ${gw.prize} orbs was cancelled.${gw.staff ? "" : " The orbs went back to the host."}`
            : picked.length
              ? `\u{1F389} Giveaway over! ${picked.join(", ")} won ${each} orbs${picked.length > 1 ? " each" : ""} from ${gw.host}. Congratulations!`
              : `\u{1F389} Giveaway over, but nobody entered.${gw.staff ? "" : ` ${gw.host} got the ${gw.prize} orbs back.`}`;
        await this.botMessage(key, { text }, { name: GIVEAWAY_NAME, replyTo: { id: message.id, name: gw.host, text: `${gw.prize} orbs giveaway` }, mentions: picked });
        await this.bumpVersion(key);
        return gw;
    }

    async settleGiveaways(key) {
        const messages = (await this.ctx.storage.get(`m:${key}`)) || [];
        for (const m of messages) {
            if (m.giveaway?.status === "open" && m.giveaway.ends <= Date.now()) await this.drawGiveaway(key, m.id);
        }
    }

    async runGiveaway(username, target, args, say) {
        const lower = username.toLowerCase();
        const staff = MODERATORS.includes(roleOf(username));
        const words = args.split(/\s+/).filter(Boolean);
        const sub = (words[0] || "").toLowerCase();
        const messages = (await this.ctx.storage.get(`m:${target.key}`)) || [];
        const open = messages.filter((m) => m.giveaway?.status === "open");
        if (sub === "end" || sub === "cancel") {
            const found = open.filter((m) => staff || m.giveaway.host.toLowerCase() === lower).pop();
            if (!found) return say("You have no open giveaway here.");
            await this.drawGiveaway(target.key, found.id, sub === "cancel");
            return;
        }
        const usage = `Start a giveaway: /giveaway <orbs> <time> [winners]. Example: /giveaway 100 10m 2\nTime is like 30s, 10m or 2h (30 seconds to 24 hours). The orbs are taken from you now and ${GIVEAWAY_MAX_WINNERS} winners at most share them. /giveaway end draws early, /giveaway cancel refunds.`;
        const prize = Math.round(Number(words[0]));
        const time = /^(\d+)([smh])$/i.exec(words[1] || "");
        const winners = words[2] ? Math.round(Number(words[2])) : 1;
        if (!(prize >= 1) || !time) return say(usage);
        const duration = Number(time[1]) * { s: 1000, m: 60000, h: 3600000 }[time[2].toLowerCase()];
        if (duration < 30 * 1000 || duration > 24 * 3600 * 1000) return say("A giveaway lasts between 30 seconds and 24 hours.");
        if (!(winners >= 1 && winners <= GIVEAWAY_MAX_WINNERS)) return say(`Pick 1 to ${GIVEAWAY_MAX_WINNERS} winners.`);
        if (prize < winners) return say("Every winner needs at least 1 orb.");
        const min = staff ? 1 : 10;
        const max = staff ? 100000 : 1000;
        if (prize < min || prize > max) return say(`A giveaway is ${min} to ${max} orbs.`);
        if (open.some((m) => m.giveaway.host.toLowerCase() === lower)) return say("You already have an open giveaway here. End it with /giveaway end first.");
        const userKey = `u:${lower}`;
        const user = await this.ctx.storage.get(userKey);
        if (!staff) {
            if (Date.now() - (user.created || 0) < GIFT_MIN_AGE_MS) return say("New accounts can host giveaways after 10 minutes.");
            if ((user.orbs || 0) < prize) return say(`You only have ${user.orbs || 0} orbs.`);
            this.addOrbs(user, -prize, false);
            await this.ctx.storage.put(userKey, user);
        }
        return say({
            text: `\u{1F389} ${username} is giving away ${prize} orbs!`,
            giveaway: { prize, host: username, staff, ends: Date.now() + duration, winners, entries: [], status: "open", picked: [] },
        });
    }

    async giveawayJoin(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in to enter." }, 401);
        if (this.hitLimit(this.reactHits, username.toLowerCase(), 10 * 1000, REACT_PER_10S)) return json({ error: "You're going too fast." }, 429);
        const body = (await this.readBody(request)) || {};
        const target = await this.resolveTarget(username, body, false);
        if (target.error) return target.error;
        await this.settleGiveaways(target.key);
        const messages = (await this.ctx.storage.get(`m:${target.key}`)) || [];
        const gw = messages.find((m) => m.id === Number(body.id))?.giveaway;
        if (!gw) return json({ error: "That giveaway doesn't exist." }, 404);
        if (gw.status !== "open") return json({ error: "This giveaway has ended." }, 400);
        if (gw.host.toLowerCase() === username.toLowerCase()) return json({ error: "You can't enter your own giveaway." }, 400);
        const user = await this.ctx.storage.get(`u:${username.toLowerCase()}`);
        if (Date.now() - (user.created || 0) < GIFT_MIN_AGE_MS) return json({ error: "New accounts can enter giveaways after 10 minutes." }, 403);
        gw.entries = gw.entries.includes(username) ? gw.entries.filter((n) => n !== username) : [...gw.entries, username];
        await this.ctx.storage.put(`m:${target.key}`, messages);
        await this.bumpVersion(target.key);
        return json({ ok: true, entered: gw.entries.includes(username) });
    }

    async editMessage(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const lower = username.toLowerCase();
        if (this.hitLimit(this.editHits, lower, 60 * 1000, 10)) return json({ error: "You're editing too fast." }, 429);
        const body = (await this.readBody(request)) || {};
        const target = await this.resolveTarget(username, body, true);
        if (target.error) return target.error;
        const messages = (await this.ctx.storage.get(`m:${target.key}`)) || [];
        const message = messages.find((m) => m.id === Number(body.id));
        if (!message) return json({ error: "Message not found." }, 404);
        if (message.name.toLowerCase() !== lower || message.bot) return json({ error: "You can only edit your own messages." }, 403);
        if (Date.now() - message.time > EDIT_WINDOW_MS) return json({ error: "Messages can be edited for an hour after sending." }, 400);

        const text = String(body.text ?? "").trim().slice(0, await this.textLimit(username));
        const hasMedia = !!(message.image || message.video || message.gif || message.sticker);
        if (!text && !hasMedia) return json({ error: "A message can't be empty." }, 400);
        const user = await this.ctx.storage.get(`u:${lower}`);
        const check = text ? this.contentCheck(username, text, user, true) : null;
        if (check) return check;

        message.text = text;
        message.edited = Date.now();
        if (!target.isDm) {
            const mentions = await this.findMentions(text, username);
            const replied = message.replyTo?.name;
            if (replied && replied !== BOT_NAME && replied !== CASINO_NAME && replied !== ZOO_NAME && replied !== GIVEAWAY_NAME && replied.toLowerCase() !== lower && !mentions.includes(replied)) mentions.push(replied);
            if (mentions.length) message.mentions = mentions;
            else delete message.mentions;
        }
        await this.ctx.storage.put(`m:${target.key}`, messages);
        await this.bumpVersion(target.key);
        return json({ ok: true });
    }

    async blockAction(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const me = username.toLowerCase();
        const body = (await this.readBody(request)) || {};
        const target = await this.ctx.storage.get(`u:${String(body.user ?? "").trim().toLowerCase()}`);
        if (!target) return json({ error: "No such user." }, 404);
        const other = target.username.toLowerCase();
        if (other === me) return json({ error: "You can't block yourself." }, 400);
        const user = await this.ctx.storage.get(`u:${me}`);
        const list = (user.blocked || []).filter((n) => n !== other);
        if (body.action === "block") {
            if (list.length >= MAX_BLOCKED) return json({ error: "Your block list is full." }, 400);
            list.push(other);
            // blocking someone also ends any friendship or pending request
            const mine = await this.loadFriends(me);
            const theirs = await this.loadFriends(other);
            const without = (l, n) => l.filter((x) => x !== n);
            mine.friends = without(mine.friends, other);
            mine.incoming = without(mine.incoming, other);
            mine.outgoing = without(mine.outgoing, other);
            theirs.friends = without(theirs.friends, me);
            theirs.incoming = without(theirs.incoming, me);
            theirs.outgoing = without(theirs.outgoing, me);
            await this.ctx.storage.put({ [`fr:${me}`]: mine, [`fr:${other}`]: theirs });
        } else if (body.action !== "unblock") {
            return json({ error: "Unknown action." }, 400);
        }
        user.blocked = list;
        await this.ctx.storage.put(`u:${me}`, user);
        return json({ ok: true, blocked: list });
    }

    async community() {
        const items = (await this.ctx.storage.get("community")) || [];
        return json({ stickers: items.filter((i) => i.kind === "sticker"), emojis: items.filter((i) => i.kind === "emoji"), gifs: items.filter((i) => i.kind === "gif") });
    }

    async getAsset(id) {
        if (!/^u_[0-9a-f]{12}$/.test(id)) return json({ error: "Not found." }, 404);
        const asset = await this.ctx.storage.get(`ca:${id}`);
        if (!asset) return json({ error: "Not found." }, 404);
        return new Response(asset.bytes, {
            headers: { ...IMAGE_HEADERS(asset.type), "cache-control": "public, max-age=31536000, immutable" },
        });
    }

    async submitAsset(request, searchParams) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const lower = username.toLowerCase();
        const user = await this.ctx.storage.get(`u:${lower}`);
        if (Date.now() - (user.created || 0) < SUBMIT_MIN_AGE_MS) {
            return json({ error: "New accounts can submit stickers and emoji after 30 minutes." }, 403);
        }
        // only successful submissions count towards the daily limit
        const todays = recent(this.submitHits.get(lower), 24 * 60 * 60 * 1000);
        if (todays.length >= 3) return json({ error: "You can submit 3 per day." }, 429);
        const kindParam = searchParams.get("kind");
        const kind = kindParam === "emoji" ? "emoji" : kindParam === "gif" ? "gif" : "sticker";
        const raw = String(searchParams.get("name") ?? "").trim();
        const name = kind === "emoji" ? raw.toLowerCase() : raw.replace(/\s+/g, " ").slice(0, 24);
        if (kind === "emoji" && !/^[a-z0-9_]{2,24}$/.test(name)) {
            return json({ error: "Emoji names are 2-24 letters, numbers or underscores." }, 400);
        }
        if (kind !== "emoji" && name.length < 2) return json({ error: `Give the ${kind} a name.` }, 400);

        const taken = new Set(((await this.fetchAsset("/data/_emojis.json")) || []).map((e) => e.name));
        const community = (await this.ctx.storage.get("community")) || [];
        const pending = (await this.ctx.storage.get("pending")) || [];
        if (kind === "emoji" && (taken.has(name) || [...community, ...pending].some((c) => c.kind === "emoji" && c.name === name))) {
            return json({ error: "That emoji name is already taken." }, 409);
        }
        if (pending.length >= MAX_PENDING) return json({ error: "The review queue is full. Try again later." }, 429);
        if (community.filter((c) => c.kind === kind).length >= MAX_COMMUNITY) {
            return json({ error: "The community library is full." }, 400);
        }

        const max = kind === "emoji" ? EMOJI_BYTES : kind === "gif" ? GIF_SUBMIT_BYTES : STICKER_BYTES;
        const declared = Number(request.headers.get("content-length")) || 0;
        const bytes = declared > max ? null : await readLimited(request, max);
        if (!bytes) return json({ error: `That file is too big (max ${max / 1024} KB).` }, 413);
        const type = kind === "gif" ? sniffGif(bytes) || sniffVideo(bytes) : sniffImage(bytes) || sniffGif(bytes);
        if (!type) return json({ error: kind === "gif" ? "GIFs must be .gif, .mp4 or .webm files." : "Only PNG, JPEG, WebP or GIF images." }, 415);

        const id = `u_${toHex(crypto.getRandomValues(new Uint8Array(6)))}`;
        await this.ctx.storage.put({
            [`ca:${id}`]: { type, bytes: bytes.buffer },
            pending: [...pending, { id, kind, name, by: username, time: Date.now(), video: type.startsWith("video/") }],
        });
        this.submitHits.set(lower, [...todays, Date.now()]);
        return json({ ok: true });
    }

    // ---------- live connection: instant updates and call signalling ----------

    /** One socket per open chat. It says who it is in its first message, never in the address. */
    openSocket() {
        if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return json({ error: "The chat is full, try again shortly." }, 503);
        const [client, server] = Object.values(new WebSocketPair());
        this.ctx.acceptWebSocket(server);
        return new Response(null, { status: 101, webSocket: client });
    }

    socketsOf(name) {
        const lower = String(name).toLowerCase();
        return (this.ctx.getWebSockets?.() || []).filter((ws) => ws.deserializeAttachment()?.user?.toLowerCase() === lower);
    }

    sendTo(ws, data) {
        try {
            ws.send(JSON.stringify(data));
        } catch {}
    }

    /** Tells open chats that something changed, so they fetch it now instead of at the next poll. */
    async announceChange(key) {
        const sockets = this.ctx.getWebSockets?.() || [];
        if (!sockets.length) return;
        // direct messages and groups are only announced to the people in them
        let only = null;
        if (key.startsWith("dm:")) only = new Set(key.slice(3).split("|"));
        else if (key.startsWith("g:")) only = new Set((await this.ctx.storage.get(`gm:${key.slice(2)}`))?.members || []);
        for (const ws of sockets) {
            const user = ws.deserializeAttachment()?.user?.toLowerCase();
            if (user && (!only || only.has(user))) this.sendTo(ws, { type: "changed", key });
        }
    }

    async webSocketMessage(ws, message) {
        if (typeof message !== "string" || message.length > MAX_SIGNAL_BYTES) return ws.close(1009, "Too big");
        if (message === "ping") return ws.send("pong");
        let data;
        try {
            data = JSON.parse(message);
        } catch {
            return;
        }
        if (data?.type === "auth") {
            const user = await this.sessionUser({ headers: new Headers({ authorization: `Bearer ${data.token}` }) });
            if (!user) return ws.close(1008, "Log in first");
            ws.serializeAttachment({ user, app: !!data.app });
            return this.sendTo(ws, { type: "ready" });
        }
        const me = ws.deserializeAttachment()?.user;
        if (me && data?.type === "call") await this.relayCall(ws, me, String(data.to || ""), data.signal);
        else if (me && data?.type === "room") await this.roomAction(ws, me, data);
    }

    async webSocketClose(ws) {
        await this.leaveRoom(ws);
    }

    async webSocketError(ws) {
        await this.leaveRoom(ws);
    }

    /** The sockets in a group's call. Read from the sockets themselves, so it survives restarts. */
    roomSockets(group) {
        return (this.ctx.getWebSockets?.() || []).filter((ws) => ws.deserializeAttachment()?.room === group);
    }

    async roomAction(ws, me, data) {
        if (data.action === "leave") return this.leaveRoom(ws);
        const lower = me.toLowerCase();
        const who = ws.deserializeAttachment();
        const group = String(data.group || "");
        // calling exists only in the app
        if (data.action !== "join" || !who.app) return;
        const deny = (error) => this.sendTo(ws, { type: "room", action: "denied", group, error });
        if (this.hitLimit(this.callHits, lower, 60 * 1000, 6)) return deny("Too many calls. Wait a minute.");
        await this.loadMod();
        const mod = this.modMap.get(lower);
        if (mod?.banned) return ws.close(1008, "Banned");
        if (mod?.mutedUntil > Date.now() || (this.timeouts.get(lower) || 0) > Date.now()) return deny("You can't call while muted.");
        const meta = /^[0-9a-f]{8}$/.test(group) ? await this.ctx.storage.get(`gm:${group}`) : null;
        if (!meta || !meta.members.includes(lower)) return deny("You are not in that group.");
        await this.leaveRoom(ws);
        // one seat per person: joining from a second window takes over from the first
        for (const other of this.roomSockets(group)) {
            if (other.deserializeAttachment().user.toLowerCase() === lower) await this.leaveRoom(other);
        }
        const others = this.roomSockets(group).filter((other) => other !== ws);
        if (others.length >= MAX_CALL_PEOPLE) return deny(`This call is full (${MAX_CALL_PEOPLE} people).`);
        ws.serializeAttachment({ ...ws.deserializeAttachment(), room: group });
        // the newcomer connects to everyone already there
        this.sendTo(ws, { type: "room", action: "joined", group, peers: others.map((other) => other.deserializeAttachment().user) });
        for (const other of others) this.sendTo(other, { type: "room", action: "enter", group, user: me });
        if (!others.length) {
            for (const member of meta.members) {
                if (member === lower) continue;
                for (const other of this.socketsOf(member)) {
                    const it = other.deserializeAttachment();
                    if (it.app && !it.room) this.sendTo(other, { type: "room", action: "ringing", group, from: me, name: meta.name || "" });
                }
            }
        }
        await this.announceChange(`g:${group}`);
    }

    async leaveRoom(ws) {
        const who = ws.deserializeAttachment();
        if (!who?.room) return;
        const group = who.room;
        ws.serializeAttachment({ ...who, room: "" });
        for (const other of this.roomSockets(group)) this.sendTo(other, { type: "room", action: "exit", group, user: who.user });
        await this.announceChange(`g:${group}`);
    }

    /** Passes call set-up messages between two people. The sound and video never come through here. */
    async relayCall(ws, me, to, signal) {
        const lower = me.toLowerCase();
        if (!signal || !CALL_SIGNALS.includes(signal.kind) || typeof signal.callId !== "string" || signal.callId.length > 40) return;
        if (this.hitLimit(this.signalHits, lower, 10 * 1000, 400)) return;
        const fail = (error) => this.sendTo(ws, { type: "call", from: to, signal: { kind: "denied", callId: signal.callId, error } });
        if (signal.group) {
            const room = ws.deserializeAttachment().room;
            if (!room || room !== signal.group) return;
            const theirName = to.toLowerCase();
            const [mine, theirs] = await Promise.all([this.ctx.storage.get(`u:${lower}`), this.ctx.storage.get(`u:${theirName}`)]);
            if ((mine?.blocked || []).includes(theirName) || (theirs?.blocked || []).includes(lower)) return;
            for (const other of this.roomSockets(room)) {
                if (other.deserializeAttachment().user.toLowerCase() === theirName) this.sendTo(other, { type: "call", from: me, signal });
            }
            return;
        }
        await this.loadMod();
        const mod = this.modMap.get(lower);
        if (mod?.banned) return ws.close(1008, "Banned");
        // the same rules as a direct message: blocks and "friends only" apply to calls too
        const target = await this.resolveTarget(me, { dm: to }, true);
        if (target.error) return fail((await target.error.json()).error);
        if (signal.kind === "offer") {
            // a call connects the two devices directly (each can learn the other's IP address), so friends only
            const friends = (await this.ctx.storage.get(`fr:${lower}`))?.friends || [];
            if (!friends.includes(to.toLowerCase())) return fail("You can only call friends. Add them as a friend first.");
            if (mod?.mutedUntil > Date.now() || (this.timeouts.get(lower) || 0) > Date.now()) return fail("You can't call while muted.");
            if (this.hitLimit(this.callHits, lower, 60 * 1000, 6)) return fail("Too many calls. Wait a minute.");
        }
        // calling exists only in the app, so website tabs are never rung
        const theirs = this.socketsOf(to).filter((other) => other.deserializeAttachment().app);
        if (signal.kind === "offer" && !theirs.length) {
            return this.sendTo(ws, { type: "call", from: to, signal: { kind: "unavailable", callId: signal.callId } });
        }
        for (const other of theirs) this.sendTo(other, { type: "call", from: me, signal });
        // answered or declined here: my other tabs stop ringing
        if (signal.kind === "answer" || signal.kind === "reject") {
            for (const other of this.socketsOf(me)) {
                if (other !== ws) this.sendTo(other, { type: "call", from: to, signal: { kind: "elsewhere", callId: signal.callId } });
            }
        }
    }

    // ---------- the owner's live edits of the lists ----------

    async overlay() {
        if (!this.overlayCache) {
            const saved = (await this.ctx.storage.get("ov")) || {};
            this.overlayCache = { v: saved.v || 0, order: saved.order || {}, levels: saved.levels || {}, removed: saved.removed || {}, records: saved.records || {} };
        }
        return this.overlayCache;
    }

    async saveOverlay(ov) {
        ov.v = (ov.v || 0) + 1;
        await this.ctx.storage.put("ov", ov);
        this.overlayCache = ov;
        this.levelCache = { time: 0, data: null };
    }

    /** The paths on a list as the website shows them now. */
    async effectiveList(file) {
        return livePaths((await this.fetchAsset(`/data/${file}.json`)) || [], await this.overlay(), file);
    }

    /** A level as the website shows it now (its file, with the owner's changes). */
    async levelFile(path) {
        const ov = await this.overlay();
        const base = ov.levels[path]?.new ? null : await this.fetchAsset(`/data/${path}.json`);
        return liveLevel(base, ov, path);
    }

    async rememberLevel(path, level) {
        const known = (await this.ctx.storage.get("levelnames")) || {};
        known[path] = { name: level.name, verifier: level.verifier, at: Date.now() };
        await this.ctx.storage.put("levelnames", known);
    }

    /**
     * Sends something to Discord through a webhook that is saved as a Cloudflare secret. It does nothing
     * when the secret is not set and never lets a Discord problem break what a player or the owner is doing.
     */
    async discordSend(secretName, payload, { wait = false, messageId = "", threadId = "" } = {}) {
        const base = this.env?.[secretName];
        if (typeof base !== "string" || !DISCORD_HOOK_RE.test(base)) return null;
        const url = new URL(base);
        if (messageId) url.pathname += `/messages/${messageId}`;
        if (threadId) url.searchParams.set("thread_id", threadId);
        if (wait && !messageId) url.searchParams.set("wait", "true");
        try {
            const res = await fetch(url.toString(), {
                method: messageId ? "PATCH" : "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ allowed_mentions: { parse: [] }, ...payload }),
                signal: AbortSignal.timeout(4000),
            });
            if (!res.ok) return { ok: false, status: res.status };
            return { ok: true, message: wait && !messageId ? await res.json().catch(() => null) : null };
        } catch {
            return { ok: false };
        }
    }

    /** Text from a player, safe in a Discord embed: no formatting and no links, cut to length. */
    md(text, max = 200) {
        return String(text ?? "").slice(0, max).replace(/([\\`*_~|>\[\]()#<@:-])/g, "\\$1");
    }

    /** What a record submission looks like in Discord. It changes colour and title when the owner decides. */
    submissionEmbed(record) {
        const states = {
            pending: ["New record submission", 6799065],
            accepted: ["\u2705 Accepted: record is live on the list", 2278750],
            rejected: ["\u274C Rejected", 14565164],
            withdrawn: ["Taken back by the player", 8421504],
        };
        const [title, color] = states[record.status] || states.pending;
        const level = record.newLevel;
        const fields = [
            { name: "Player", value: this.md(record.user, 40), inline: true },
            { name: "Level", value: level ? `${this.md(level.name, 60)} (not on the list yet)` : `${this.md(record.levelName, 60)}${record.where ? ` (${record.where})` : ""}`, inline: true },
            { name: "Record", value: `${record.percent}% \u00B7 ${record.hz}Hz \u00B7 ${record.device === "mobile" ? "Mobile" : "PC"}`, inline: true },
            { name: "Video", value: record.link },
        ];
        if (level) {
            const lines = [`${LIST_LABELS[level.list]}${level.easy ? " + Easy Main" : ""}`, `GD ID ${level.id}`, `Creators: ${this.md((level.creators || [level.creator]).join(", "), 200)}`];
            if (level.publisher) lines.push(`Publisher: ${this.md(level.publisher, 40)}`);
            if (level.verifier) lines.push(`Verifier: ${this.md(level.verifier, 40)}`);
            fields.push({ name: "New level", value: lines.join("\n") });
        }
        if (record.note) fields.push({ name: "Note", value: this.md(record.note, 300) });
        if (record.reason && record.status === "rejected") fields.push({ name: "Reason", value: this.md(record.reason, 200) });
        return { title, url: `${this.origin}/#/review`, color, fields, footer: { text: "The owner reviews it on the site's Review page" }, timestamp: new Date(record.time).toISOString() };
    }

    /** Opens a post for the submission in the Discord forum (or a message, if the channel is not a forum). */
    async discordSubmission(record) {
        const embed = this.submissionEmbed(record);
        const name = `Record: ${record.user} on ${record.newLevel ? record.newLevel.name : record.levelName} (${record.percent}%)`.slice(0, 100);
        let res = await this.discordSend("SUBMISSIONS_WEBHOOK", { username: "a101 List", thread_name: name, embeds: [embed] }, { wait: true });
        if (res && res.ok && res.message?.id) return { id: res.message.id, thread: res.message.channel_id };
        // a plain text channel does not take thread_name: send it as an ordinary message
        if (res && !res.ok && res.status === 400) {
            res = await this.discordSend("SUBMISSIONS_WEBHOOK", { username: "a101 List", embeds: [embed] }, { wait: true });
            if (res && res.ok && res.message?.id) return { id: res.message.id, thread: "" };
        }
        return null;
    }

    /** Keeps the Discord post of a submission in step with what the owner decided. */
    async discordDecision(record, status) {
        if (!record?.dm?.id) return;
        await this.discordSend("SUBMISSIONS_WEBHOOK", { embeds: [this.submissionEmbed({ ...record, status })] }, { messageId: record.dm.id, threadId: record.dm.thread });
    }

    /** Checks level details from the owner. With partial, only the given fields are checked and kept. */
    cleanLevel(input, partial) {
        const f = input && typeof input === "object" ? input : {};
        const out = {};
        const has = (k) => k in f;
        const str = (v, max) => String(v ?? "").trim().slice(0, max);
        if (!partial || has("name")) {
            out.name = str(f.name, 60);
            if (!out.name) return { error: "Give the level a name." };
        }
        if (!partial || has("id")) {
            const id = Math.round(Number(f.id));
            if (!(id >= 1 && id <= 9999999999)) return { error: "Enter the Geometry Dash level ID." };
            out.id = id;
        }
        if (!partial || has("creators")) {
            const list = (Array.isArray(f.creators) ? f.creators : String(f.creators ?? "").split(",")).map((c) => str(c, 32)).filter(Boolean).slice(0, 10);
            if (!list.length) return { error: "Add at least one creator." };
            out.creators = list;
        }
        if (!partial || has("author")) {
            out.author = str(f.author, 32) || out.creators?.[0] || "";
            if (!out.author) return { error: "Enter the publisher." };
        }
        if (!partial || has("verifier")) {
            out.verifier = str(f.verifier, 32);
            if (!out.verifier) return { error: "Enter the verifier (None if nobody has verified it)." };
        }
        if (!partial || has("verification")) {
            out.verification = str(f.verification, 200);
            if (out.verification && !/^https:\/\/\S{4,190}$/.test(out.verification)) return { error: "The verification video must be a https link." };
        }
        if (!partial || has("percentToQualify")) {
            const percent = Math.round(Number(f.percentToQualify ?? 100));
            if (!(percent >= 1 && percent <= 100)) return { error: "Percent to qualify is 1 to 100." };
            out.percentToQualify = String(percent);
        }
        if (!partial || has("device")) {
            out.device = ["pc", "mobile", "console"].includes(f.device) ? f.device : "pc";
        }
        if (!partial || has("difficulty")) {
            const tier = String(f.difficulty ?? "");
            if (tier && !tierFiles.includes(tier)) return { error: "Pick a difficulty from the list." };
            out.difficulty = tier;
        }
        if (!partial || has("easy")) out.easy = f.easy === true;
        return { fields: out };
    }

    cleanRecord(input) {
        const f = input && typeof input === "object" ? input : {};
        const user = String(f.user ?? "").trim().slice(0, 32);
        const link = String(f.link ?? "").trim().slice(0, 200);
        const percent = Math.round(Number(f.percent));
        const hz = Math.round(Number(f.hz));
        if (!user) return { error: "Enter the player name." };
        if (!/^https:\/\/\S{4,190}$/.test(link)) return { error: "The video must be a https link." };
        if (!(percent >= 1 && percent <= 100)) return { error: "Percent is 1 to 100." };
        if (!(hz >= 1 && hz <= 1000)) return { error: "Refresh rate is 1 to 1000." };
        return { record: { user, link, percent, hz, device: ["pc", "mobile", "console"].includes(f.device) ? f.device : "pc" } };
    }

    /** Everything the owner changes on the lists. Owner only. */
    async siteEdit(request) {
        const username = await this.siteUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        if (siteRole(username) !== "owner") return json({ error: "Only the list owner can edit the list." }, 403);
        const body = (await this.readBody(request)) || {};
        const action = String(body.action ?? "");
        const file = String(body.file ?? "");
        const path = String(body.path ?? "");
        const bad = (message, status = 400) => json({ error: message }, status);
        const ov = await this.overlay();

        if (action === "setOrder" || action === "resetOrder") {
            if (!LIST_FILES.includes(file)) return bad("Pick a list.");
            if (action === "resetOrder") {
                // back to the order in the file; levels added on the website stay, at the end
                const base = (await this.fetchAsset(`/data/${file}.json`)) || [];
                const added = (await this.effectiveList(file)).filter((p) => ov.levels[p]?.new);
                if (added.length) ov.order[file] = [...base, ...added];
                else delete ov.order[file];
            } else {
                const paths = Array.isArray(body.paths) ? body.paths.map(String) : [];
                const current = await this.effectiveList(file);
                if (paths.length !== current.length || new Set(paths).size !== paths.length || !paths.every((p) => current.includes(p))) return bad("The list changed while you were editing it. Reload and try again.", 409);
                ov.order[file] = paths;
            }
            await this.saveOverlay(ov);
            return json({ ok: true });
        }

        if (action === "saveLevel") {
            const current = await this.levelFile(path);
            if (!current) return bad("That level doesn't exist.", 404);
            const clean = this.cleanLevel(body.fields, true);
            if (clean.error) return bad(clean.error);
            ov.levels[path] = { ...(ov.levels[path] || {}), ...clean.fields };
            await this.saveOverlay(ov);
            await this.rememberLevel(path, { ...current, ...clean.fields });
            return json({ ok: true });
        }

        if (action === "removeLevel" || action === "restoreLevel") {
            const current = await this.levelFile(path);
            if (!current) return bad("That level doesn't exist.", 404);
            if (action === "removeLevel") ov.removed[path] = current.name;
            else delete ov.removed[path];
            await this.saveOverlay(ov);
            return json({ ok: true });
        }

        if (action === "addLevel") {
            if (!LIST_FILES.includes(file)) return bad("Pick a list.");
            if (Object.values(ov.levels).filter((l) => l.new).length >= MAX_NEW_LEVELS) return bad("That is a lot of new levels. Add some to the files first.");
            const clean = this.cleanLevel(body.fields, false);
            if (clean.error) return bad(clean.error);
            const fields = clean.fields;
            // Easy Main is a view of the Main list only
            fields.easy = file === "_list" && fields.easy;
            const known = new Set([...(await Promise.all(LIST_FILES.map((f) => this.fetchAsset(`/data/${f}.json`)))).flat().filter(Boolean), ...Object.keys(ov.levels), ...Object.keys(ov.removed)]);
            const slug = fields.name.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 24) || "level";
            let newPath = `new-${slug}`;
            if (known.has(newPath) || (await this.fetchAsset(`/data/${newPath}.json`))) newPath = `new-${slug}-${fields.id}`;
            for (let n = 2; known.has(newPath); n++) newPath = `new-${slug}-${fields.id}-${n}`;
            const current = await this.effectiveList(file);
            const place = Math.min(Math.max(Math.round(Number(body.position)) || current.length + 1, 1), current.length + 1);
            const order = [...current];
            order.splice(place - 1, 0, newPath);
            ov.order[file] = order;
            ov.levels[newPath] = { new: true, ...fields, records: [] };
            // a submission for this level: its record goes live on it
            const submission = body.submission ? await this.ctx.storage.get(recordKey(Number(body.submission))) : null;
            if (submission && submission.level === NEW_LEVEL && submission.status === "pending") {
                const { newLevel: _gone, ...kept } = submission;
                const accepted = { ...kept, level: newPath, levelName: fields.name, where: `${LIST_LABELS[file]} #${place}`, status: "accepted", by: username, at: Date.now(), reason: "" };
                await this.ctx.storage.put(recordKey(submission.id), accepted);
                await this.discordDecision(accepted, "accepted");
            }
            await this.saveOverlay(ov);
            await this.rememberLevel(newPath, fields);
            const info = [
                { name: "Creators", value: this.md(fields.creators.join(", "), 200), inline: true },
                fields.author ? { name: "Publisher", value: this.md(fields.author, 40), inline: true } : null,
                fields.verifier ? { name: "Verifier", value: this.md(fields.verifier, 40), inline: true } : null,
                { name: "Level ID", value: String(fields.id), inline: true },
                { name: "Percent to qualify", value: `${fields.percentToQualify}%`, inline: true },
                fields.verification ? { name: "Verification", value: fields.verification } : null,
            ].filter(Boolean);
            await this.discordSend("LIST_UPDATE_WEBHOOK", {
                username: "a101 List",
                embeds: [{
                    title: `New level on the list: ${this.md(fields.name, 80)}`,
                    url: file === "_list" ? `${this.origin}/#/?level=${newPath}` : `${this.origin}/#/${file === "_aill" ? "aill" : "atpll"}`,
                    description: `${LIST_LABELS[file]} #${place}${fields.easy ? " \u00B7 also on Easy Main" : ""}`,
                    color: 2278750,
                    fields: info,
                    timestamp: new Date().toISOString(),
                }],
            });
            return json({ ok: true, path: newPath, rank: place });
        }

        if (action === "editRecord" || action === "deleteRecord" || action === "restoreRecord") {
            const level = await this.levelFile(path);
            if (!level) return bad("That level doesn't exist.", 404);
            const key = String(body.user ?? "").trim().toLowerCase();
            if (action === "restoreRecord") {
                if (ov.records[path]?.removed) delete ov.records[path].removed[key];
                await this.saveOverlay(ov);
                return json({ ok: true });
            }
            const all = [...(await this.ctx.storage.list({ prefix: "rs:" })).values()];
            const sub = all.find((r) => r.status === "accepted" && r.level === path && r.user.toLowerCase() === key);
            const clean = action === "editRecord" ? this.cleanRecord(body.record) : null;
            if (clean?.error) return bad(clean.error);
            if (sub) {
                // it came from a submission: change that
                const changed = clean ? { ...sub, ...clean.record } : { ...sub, status: "rejected", by: username, at: Date.now(), reason: "Removed by the owner" };
                await this.ctx.storage.put(recordKey(sub.id), changed);
                if (!clean) await this.discordDecision(changed, "rejected");
                return json({ ok: true });
            }
            const record = level.records.find((r) => String(r.user).toLowerCase() === key);
            if (!record) return bad("That record doesn't exist.", 404);
            const mine = (ov.records[path] ||= { removed: {}, changed: {} });
            // a record that was renamed before is still stored under the name it had in the file
            const original = Object.entries(mine.changed).find(([, r]) => r.user.toLowerCase() === key)?.[0] || key;
            if (clean) mine.changed[original] = clean.record;
            else mine.removed[original] = record;
            await this.saveOverlay(ov);
            return json({ ok: true });
        }

        return bad("Unknown action.");
    }

    // ---------- the website's own accounts ----------

    async siteCreateSession(username) {
        const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
        await this.ctx.storage.put(`ss:${await sha256(token)}`, { username, expires: Date.now() + SESSION_MS });
        return token;
    }

    /** Who is logged in on the website. Chat sessions do not count here. */
    async siteUser(request) {
        const header = request.headers.get("authorization") || "";
        const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
        if (!token) return null;
        const key = `ss:${await sha256(token)}`;
        const session = await this.ctx.storage.get(key);
        if (!session) return null;
        if (session.expires < Date.now()) {
            await this.ctx.storage.delete(key);
            return null;
        }
        return session.username;
    }

    async siteRegister(request) {
        const body = await this.readBody(request);
        const username = String(body?.username ?? "").trim();
        const password = String(body?.password ?? "");
        const ip = request.headers.get("cf-connecting-ip") || "unknown";
        if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return json({ error: "Username must be 3-20 letters, numbers or underscores." }, 400);
        if (password.length < 6 || password.length > 100) return json({ error: "Password must be 6-100 characters." }, 400);
        const lower = username.toLowerCase();
        if (has(SITE_CLAIM_HASHES, lower)) {
            const failId = `siteclaim|${ip}`;
            if (this.tooManyFails(failId)) return json({ error: "Too many attempts. Try again in a few minutes." }, 429);
            const claim = String(body?.claim ?? "").trim().toLowerCase();
            if (!claim || !safeEqual(await sha256(claim), SITE_CLAIM_HASHES[lower])) {
                if (claim) this.recordFail(failId);
                return json({ error: "That username is reserved. Enter its claim code.", claim: true }, 403);
            }
        }
        const key = `su:${lower}`;
        if (await this.ctx.storage.get(key)) return json({ error: "That username is taken." }, 409);
        if (this.hitLimit(this.siteRegisterHits, ip, 60 * 60 * 1000, SITE_REGISTER_PER_HOUR)) return json({ error: "Too many accounts created from your connection. Try again later." }, 429);
        const salt = crypto.getRandomValues(new Uint8Array(16));
        await this.ctx.storage.put(key, { username, salt: toHex(salt), hash: await hashPassword(password, salt), created: Date.now() });
        return json({ username, role: siteRole(username), token: await this.siteCreateSession(username) });
    }

    async siteLogin(request) {
        const body = await this.readBody(request);
        const username = String(body?.username ?? "").trim();
        const password = String(body?.password ?? "");
        const ip = request.headers.get("cf-connecting-ip") || "unknown";
        const failId = `site|${ip}|${username.toLowerCase()}`;
        if (this.tooManyFails(failId)) return json({ error: "Too many attempts. Try again in a few minutes." }, 429);
        const user = await this.ctx.storage.get(`su:${username.toLowerCase()}`);
        const salt = user ? fromHex(user.salt) : crypto.getRandomValues(new Uint8Array(16));
        const hash = await hashPassword(password, salt);
        if (!user || !safeEqual(hash, user.hash)) {
            this.recordFail(failId);
            return json({ error: "Wrong username or password." }, 401);
        }
        this.fails.delete(failId);
        return json({ username: user.username, role: siteRole(user.username), token: await this.siteCreateSession(user.username) });
    }

    /** Only the reserved (owner) account can be reset: with its claim code, like registering it. */
    async siteReset(request) {
        const body = await this.readBody(request);
        const lower = String(body?.username ?? "").trim().toLowerCase();
        const password = String(body?.password ?? "");
        const claim = String(body?.claim ?? "").trim().toLowerCase();
        const ip = request.headers.get("cf-connecting-ip") || "unknown";
        const failId = `sitereset|${ip}`;
        if (this.tooManyFails(failId)) return json({ error: "Too many attempts. Try again in a few minutes." }, 429);
        if (password.length < 6 || password.length > 100) return json({ error: "Password must be 6-100 characters." }, 400);
        if (!has(SITE_CLAIM_HASHES, lower)) return json({ error: "Only the owner account can be reset here." }, 400);
        if (!claim || !safeEqual(await sha256(claim), SITE_CLAIM_HASHES[lower])) {
            this.recordFail(failId);
            return json({ error: "That claim code doesn't work for this account." }, 401);
        }
        const key = `su:${lower}`;
        const user = await this.ctx.storage.get(key);
        if (!user) return json({ error: "That account doesn't exist yet. Use Register with the claim code." }, 404);
        const salt = crypto.getRandomValues(new Uint8Array(16));
        user.salt = toHex(salt);
        user.hash = await hashPassword(password, salt);
        await this.ctx.storage.put(key, user);
        const sessions = await this.ctx.storage.list({ prefix: "ss:" });
        const mine = [...sessions].filter(([, s]) => s.username.toLowerCase() === lower).map(([k]) => k);
        for (let i = 0; i < mine.length; i += 100) await this.ctx.storage.delete(mine.slice(i, i + 100));
        return json({ username: user.username, role: siteRole(user.username), token: await this.siteCreateSession(user.username) });
    }

    async siteLogout(request) {
        const header = request.headers.get("authorization") || "";
        const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
        if (token) await this.ctx.storage.delete(`ss:${await sha256(token)}`);
        return json({ ok: true });
    }

    // ---------- record submissions ----------

    async recordsView(request, searchParams) {
        // accepted records are live on the list: anyone can read them (no names of reviewers, notes or ids)
        if (searchParams.get("scope") === "live") {
            const live = [...(await this.ctx.storage.list({ prefix: "rs:" })).values()]
                .filter((r) => r.status === "accepted" && r.level !== NEW_LEVEL)
                .sort((a, b) => a.id - b.id)
                .map((r) => ({ level: r.level, user: r.user, link: r.link, percent: r.percent, hz: r.hz, device: r.device }));
            return new Response(JSON.stringify({ records: live, overlay: await this.overlay() }), { headers: { "content-type": "application/json", "cache-control": "no-store" } });
        }
        const username = await this.siteUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const lower = username.toLowerCase();
        const all = [...(await this.ctx.storage.list({ prefix: "rs:" })).values()].sort((a, b) => b.id - a.id);
        const clean = ({ dm, ...rest }) => rest;
        if (searchParams.get("scope") === "mine") return json({ records: all.filter((r) => r.user.toLowerCase() === lower).slice(0, 50).map(clean) });
        if (siteRole(username) !== "owner") return json({ error: "Only the list owner can see submissions." }, 403);
        const wanted = searchParams.get("status");
        const status = RECORD_STATUSES.includes(wanted) ? wanted : "pending";
        return json({ records: all.filter((r) => r.status === status).slice(0, 200).map(clean), pending: all.filter((r) => r.status === "pending").length });
    }

    async recordsAction(request) {
        const username = await this.siteUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const lower = username.toLowerCase();
        const body = (await this.readBody(request)) || {};
        const action = String(body.action ?? "");

        if (action === "submit") {
            const user = await this.ctx.storage.get(`su:${lower}`);
            if (Date.now() - (user?.created || 0) < RECORD_MIN_AGE_MS) return json({ error: "New accounts can submit records after 10 minutes." }, 403);
            if (Date.now() - (this.siteLastSent.get(lower) || 0) < 2000) return json({ error: "Slow down a little." }, 429);
            this.siteLastSent.set(lower, Date.now());
            if (this.siteLastSent.size > 2000) this.siteLastSent.clear();
            // only real submissions count, so a typo doesn't use one up
            const sentThisHour = recent(this.recordHits.get(lower), 60 * 60 * 1000);
            if (sentThisHour.length >= 5) return json({ error: "You can send 5 records an hour." }, 429);

            // a level that is not on the list yet: the owner reads the details and decides
            let level = String(body.level ?? "").trim();
            let data = null;
            let newLevel = null;
            let need = 100;
            let where = "";
            if (level === NEW_LEVEL) {
                const given = body.newLevel || {};
                const name = String(given.name ?? "").trim();
                const gdId = Math.round(Number(given.id));
                // one or more creators (a list, or names separated by commas), and optionally who published and verified it
                const creators = (Array.isArray(given.creators) ? given.creators : String(given.creators ?? given.creator ?? "").split(",")).map((c) => String(c).trim().slice(0, 32)).filter(Boolean).slice(0, 10);
                const publisher = String(given.publisher ?? "").trim().slice(0, 32);
                const verifier = String(given.verifier ?? "").trim().slice(0, 32);
                if (!name || name.length > 60 || !creators.length || !(gdId >= 1 && gdId <= 9999999999)) return json({ error: "Enter the level's name, its Geometry Dash ID and its creator(s)." }, 400);
                newLevel = { name, id: gdId, creators, creator: creators.join(", "), ...(publisher ? { publisher } : {}), ...(verifier ? { verifier } : {}), list: LIST_FILES.includes(given.list) ? given.list : "_list", easy: given.easy === true && (!LIST_FILES.includes(given.list) || given.list === "_list") };
            } else {
                if (!/^[A-Za-z0-9_ .\-]{1,60}$/.test(level)) return json({ error: "Pick a level." }, 400);
                const [main, aill, atpll, found] = await Promise.all([this.effectiveList("_list"), this.effectiveList("_aill"), this.effectiveList("_atpll"), this.levelFile(level)]);
                const rank = (main || []).indexOf(level) + 1;
                if (!found || (!rank && !(aill || []).includes(level) && !(atpll || []).includes(level))) return json({ error: "That level isn't on the list." }, 404);
                if (rank > 75) return json({ error: "That level is Legacy now, so it takes no new records." }, 400);
                data = found;
                where = rank ? `Main list #${rank}` : (aill || []).includes(level) ? `AILL #${aill.indexOf(level) + 1}` : `ATPLL #${(atpll || []).indexOf(level) + 1}`;
                // levels past #50 need the full 100%
                need = rank > 50 ? 100 : Number(data.percentToQualify) || 100;
            }
            const percent = Math.round(Number(body.percent));
            if (!(percent >= need && percent <= 100)) return json({ error: `This level needs ${need}% or better.` }, 400);
            const hz = Math.round(Number(body.hz));
            if (!(hz >= 30 && hz <= 1000)) return json({ error: "Enter the refresh rate (fps) you played at, 30 to 1000." }, 400);
            const device = body.device === "mobile" ? "mobile" : body.device === "pc" ? "pc" : "";
            if (!device) return json({ error: "Pick PC or mobile." }, 400);
            const link = String(body.link ?? "").trim();
            if (link.length > 200 || !VIDEO_LINK_RE.test(link)) return json({ error: "Add a YouTube link to your video." }, 400);
            const note = String(body.note ?? "").trim().slice(0, 300);

            if (data && (data.records || []).some((r) => String(r.user).toLowerCase() === lower)) return json({ error: "You already have a record on this level." }, 400);
            const all = [...(await this.ctx.storage.list({ prefix: "rs:" })).values()];
            if (all.some((r) => r.user.toLowerCase() === lower && r.level === level && r.status === "pending" && (!newLevel || r.newLevel?.id === newLevel.id))) return json({ error: "You already sent this level. It is waiting for review." }, 400);

            this.recordHits.set(lower, [...sentThisHour, Date.now()]);
            const id = ((await this.ctx.storage.get("rsn")) || 0) + 1;
            const made = { id, user: username, level, levelName: newLevel ? newLevel.name : data.name || level, ...(newLevel ? { newLevel } : { where }), percent, hz, device, link, note, time: Date.now(), status: "pending" };
            const dm = await this.discordSubmission(made);
            await this.ctx.storage.put({ rsn: id, [recordKey(id)]: dm ? { ...made, dm } : made });
            // the list stays bounded: the oldest finished ones go first
            const finished = all.filter((r) => r.status !== "pending").sort((a, b) => a.id - b.id);
            if (all.length + 1 > MAX_RECORDS_KEPT) await this.ctx.storage.delete(finished.slice(0, all.length + 1 - MAX_RECORDS_KEPT).map((r) => recordKey(r.id)));
            return json({ ok: true, id });
        }

        const record = await this.ctx.storage.get(recordKey(Number(body.id)));
        if (!record) return json({ error: "That submission is gone." }, 404);
        if (action === "withdraw") {
            if (record.user.toLowerCase() !== lower || record.status !== "pending") return json({ error: "You can only take back your own waiting submissions." }, 403);
            await this.ctx.storage.delete(recordKey(record.id));
            await this.discordDecision(record, "withdrawn");
            return json({ ok: true });
        }
        if (action === "accept" || action === "reject") {
            if (siteRole(username) !== "owner") return json({ error: "Only the list owner can review." }, 403);
            record.status = action === "accept" ? "accepted" : "rejected";
            record.by = username;
            record.at = Date.now();
            record.reason = String(body.reason ?? "").trim().slice(0, 200);
            await this.ctx.storage.put(recordKey(record.id), record);
            await this.discordDecision(record, record.status);
            return json({ ok: true });
        }
        return json({ error: "Unknown action." }, 400);
    }

    // ---------- suggestions forum ----------

    /** What the post list shows: no replies, a short preview and the vote counts. */
    forumSummary(p, lower) {
        return { id: p.id, title: p.title, body: p.body.slice(0, 160), by: p.by, time: p.time, status: p.status, replies: p.replies.length, up: p.up.length, down: p.down.length, mine: p.up.includes(lower) ? 1 : p.down.includes(lower) ? -1 : 0 };
    }

    async forumView(request, searchParams) {
        const username = await this.sessionUser(request);
        const lower = username ? username.toLowerCase() : "";
        const id = Number(searchParams.get("id"));
        if (id) {
            const p = await this.ctx.storage.get(forumKey(id));
            if (!p) return json({ error: "That suggestion is gone." }, 404);
            return json({ post: { ...this.forumSummary(p, lower), body: p.body, replies: p.replies } });
        }
        const all = await this.ctx.storage.list({ prefix: "fp:" });
        return json({ posts: [...all.values()].map((p) => this.forumSummary(p, lower)) });
    }

    async forumAction(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const body = (await this.readBody(request)) || {};
        const lower = username.toLowerCase();
        const mod = MODERATORS.includes(roleOf(username));
        const action = String(body.action ?? "");
        const creating = action === "create";
        const post = creating ? null : await this.ctx.storage.get(forumKey(Number(body.id)));
        if (!creating && !post) return json({ error: "That suggestion is gone." }, 404);

        if (creating || action === "reply") {
            const title = String(body.title ?? "").trim().replace(/\s+/g, " ").slice(0, FORUM_TITLE);
            const text = String(body.text ?? "").trim().slice(0, creating ? FORUM_BODY : FORUM_REPLY);
            if (creating && title.length < 4) return json({ error: "Give your suggestion a title (at least 4 letters)." }, 400);
            if (!text) return json({ error: "Write something first." }, 400);
            if (!creating && post.replies.length >= FORUM_MAX_REPLIES) return json({ error: "This suggestion has reached its reply limit." }, 400);
            const limited = this.rateCheck(username);
            if (limited) return limited;
            const user = await this.ctx.storage.get(`u:${lower}`);
            const spam = this.contentCheck(username, creating ? `${title}\n${text}` : text, user);
            if (spam) return spam;
            if (creating && this.hitLimit(this.forumHits, lower, 60 * 60 * 1000, 3)) return json({ error: "You can post 3 suggestions an hour." }, 429);
            this.recordSent(username, creating ? `${title}\n${text}` : text);

            if (creating) {
                const id = ((await this.ctx.storage.get("fpn")) || 0) + 1;
                await this.ctx.storage.put({ fpn: id, [forumKey(id)]: { id, title, body: text, by: username, time: Date.now(), status: "open", up: [lower], down: [], replies: [] } });
                // the forum stays bounded: the oldest posts fall off
                const keys = [...(await this.ctx.storage.list({ prefix: "fp:" })).keys()];
                if (keys.length > FORUM_MAX_POSTS) await this.ctx.storage.delete(keys.slice(0, keys.length - FORUM_MAX_POSTS));
                return json({ ok: true, id });
            }
            post.replies.push({ id: (post.replies[post.replies.length - 1]?.id || 0) + 1, by: username, text, time: Date.now() });
        } else if (action === "vote") {
            if (this.hitLimit(this.reactHits, lower, 10 * 1000, REACT_PER_10S)) return json({ error: "You're going too fast." }, 429);
            post.up = post.up.filter((n) => n !== lower);
            post.down = post.down.filter((n) => n !== lower);
            if (body.vote === 1) post.up.push(lower);
            else if (body.vote === -1) post.down.push(lower);
        } else if (action === "status") {
            if (!mod) return json({ error: "Moderators only." }, 403);
            if (!FORUM_STATUSES.includes(body.status)) return json({ error: "Unknown status." }, 400);
            post.status = body.status;
        } else if (action === "delete") {
            if (body.reply) {
                const reply = post.replies.find((r) => r.id === Number(body.reply));
                if (!reply) return json({ error: "Reply not found." }, 404);
                if (!mod && reply.by.toLowerCase() !== lower) return json({ error: "You can't delete that." }, 403);
                post.replies = post.replies.filter((r) => r !== reply);
            } else {
                if (!mod && post.by.toLowerCase() !== lower) return json({ error: "You can't delete that." }, 403);
                await this.ctx.storage.delete(forumKey(post.id));
                return json({ ok: true });
            }
        } else {
            return json({ error: "Unknown action." }, 400);
        }
        await this.ctx.storage.put(forumKey(post.id), post);
        return json({ ok: true });
    }

    // ---------- bot ----------
    async botMessage(key, content, extra = {}) {
        const messages = (await this.ctx.storage.get(`m:${key}`)) || [];
        const nextId = ((await this.ctx.storage.get(`n:${key}`)) || 0) + 1;
        messages.push({ id: nextId, name: BOT_NAME, bot: true, text: content.text || "", time: Date.now(), ...(content.levelCard ? { levelCard: content.levelCard } : {}), ...(content.poll ? { poll: content.poll } : {}), ...(content.giveaway ? { giveaway: content.giveaway } : {}), ...extra });
        const kept = messages.slice(-MAX_MESSAGES);
        const dropped = messages.slice(0, messages.length - kept.length);
        const writes = { [`m:${key}`]: kept, [`n:${key}`]: nextId };
        for (const name of extra.mentions || []) writes[`mn:${key}:${name.toLowerCase()}`] = nextId;
        await this.ctx.storage.put(writes);
        if (dropped.length) await this.purgeMessageAssets(dropped);
        await this.announceChange(key);
        return nextId;
    }

    async fetchAsset(path) {
        const url = this.origin + path;
        try {
            const res = this.env?.ASSETS ? await this.env.ASSETS.fetch(new Request(url)) : await fetch(url);
            return res.ok ? await res.json() : null;
        } catch {
            return null;
        }
    }

    /**
     * Every level on the three lists, in live order. One request may only read about 50 files, so the
     * names are saved in storage and filled in a few dozen at a time (and re-read after a day).
     */
    async levelIndex() {
        if (this.levelCache.data && Date.now() - this.levelCache.time < 5 * 60 * 1000) return this.levelCache.data;
        const lists = [];
        for (const [list, file] of [["main", "_list"], ["aill", "_aill"], ["atpll", "_atpll"]]) {
            lists.push([list, await this.effectiveList(file)]);
        }
        const known = (await this.ctx.storage.get("levelnames")) || {};
        const paths = [...new Set(lists.flatMap(([, p]) => p))];
        const now = Date.now();
        const old = paths.filter((p) => known[p] && now - known[p].at > DAY_MS);
        const read = [...paths.filter((p) => !known[p]), ...old].slice(0, LEVEL_READS);
        const files = await Promise.all(read.map((path) => this.levelFile(path)));
        read.forEach((path, i) => {
            if (files[i]) known[path] = { name: files[i].name, verifier: files[i].verifier, at: now };
        });
        if (read.length) await this.ctx.storage.put("levelnames", known);
        const levels = [];
        for (const [list, entries] of lists) {
            entries.forEach((path, i) => levels.push({ name: known[path]?.name || path, path, verifier: known[path]?.verifier, list, rank: i + 1 }));
        }
        // while names are still missing, the next command carries on filling them in
        if (levels.length && paths.every((p) => known[p])) this.levelCache = { time: now, data: levels };
        return levels;
    }

    /** The extra lines /level shows: ID, makers, points, requirement and records. */
    levelDetails(found, level) {
        const creators = level.creators?.length ? level.creators : [level.author];
        const need = found.list === "main" && found.rank > 50 ? 100 : Number(level.percentToQualify) || 100;
        const records = [...(level.records || [])].sort((a, b) => b.percent - a.percent);
        const lines = [`ID: ${level.id}`, `Publisher: ${level.author}`, `Creators: ${creators.join(", ")}`, `Verifier: ${level.verifier}`];
        if (found.list === "main") lines.push(found.rank > 75 ? "Legacy: worth 0 points" : `Points: ${score(found.rank, 100, level.percentToQualify)}`);
        lines.push(`To qualify: ${need}%`, `Device: ${level.device}`);
        const shown = records.slice(0, 5).map((r) => `${r.user} ${r.percent}%`).join(", ");
        lines.push(records.length ? `Records (${records.length}): ${shown}${records.length > 5 ? ` +${records.length - 5} more` : ""}` : "Records: none yet");
        if (level.verification) lines.push(`Video: ${level.verification}`);
        return `\n${lines.join("\n")}`;
    }

    findLevel(levels, query) {
        const q = query.trim().toLowerCase();
        if (!q) return null;
        return (
            levels.find((l) => l.name.toLowerCase() === q) ||
            levels.find((l) => l.path.toLowerCase().replace(/[^a-z0-9]/g, "") === q.replace(/[^a-z0-9]/g, "")) ||
            levels.find((l) => l.name.toLowerCase().startsWith(q)) ||
            levels.find((l) => l.name.toLowerCase().includes(q)) ||
            null
        );
    }

    async customCommands() {
        return (await this.ctx.storage.get("cmds")) || [];
    }

    async botInfo() {
        return json({
            name: BOT_NAME,
            builtin: BUILTIN_COMMANDS,
            custom: (await this.customCommands()).map((c) => ({ name: c.name, reply: c.reply })),
        });
    }

    async botManage(request) {
        const who = await this.requireMod(request);
        if (who.error) return who.error;
        const body = (await this.readBody(request)) || {};
        const cmds = await this.customCommands();
        const name = String(body.name ?? "").trim().toLowerCase().replace(/^\//, "");
        if (!/^[a-z0-9_]{2,20}$/.test(name)) return json({ error: "Command names are 2-20 letters, numbers or underscores." }, 400);
        if (body.action === "add") {
            const reply = String(body.reply ?? "").trim().slice(0, 300);
            if (!reply) return json({ error: "Write what the bot should reply." }, 400);
            if (BUILTIN_COMMANDS.includes(name)) return json({ error: "That is a built-in command." }, 400);
            if (!cmds.some((c) => c.name === name) && cmds.length >= MAX_CUSTOM_COMMANDS) {
                return json({ error: "Too many custom commands." }, 400);
            }
            await this.ctx.storage.put("cmds", [...cmds.filter((c) => c.name !== name), { name, reply }]);
        } else if (body.action === "remove") {
            await this.ctx.storage.put("cmds", cmds.filter((c) => c.name !== name));
        } else {
            return json({ error: "Unknown action." }, 400);
        }
        return this.botInfo();
    }

    /** Lets the owner's scripts post as the bot, e.g. to announce new levels. */
    async botSay(request) {
        const header = request.headers.get("authorization") || "";
        const token = header.startsWith("Bot ") ? header.slice(4).trim() : "";
        if (!token || !safeEqual(await sha256(token), BOT_TOKEN_HASH)) return json({ error: "Bad bot token." }, 401);
        const now = Date.now();
        this.botHits = this.botHits.filter((t) => now - t < 60000);
        if (this.botHits.length >= 30) return json({ error: "Slow down." }, 429);
        this.botHits.push(now);

        const body = (await this.readBody(request)) || {};
        const channel = String(body.channel ?? "announcements");
        if (!has(CHANNELS, channel)) return json({ error: "Unknown channel." }, 404);
        const text = String(body.text ?? "").trim().slice(0, 500);
        let levelCard = null;
        if (body.level) {
            const found = this.findLevel(await this.levelIndex(), String(body.level));
            if (found) levelCard = { path: found.path, list: found.list, rank: found.rank, name: found.name };
        }
        if (!text && !levelCard) return json({ error: "Nothing to say." }, 400);
        const id = await this.botMessage(channel, { text, levelCard });
        return json({ ok: true, id });
    }

    async runCommand(username, target, text, messageId) {
        const lower = username.toLowerCase();
        const [head, ...rest] = text.slice(1).trim().split(/\s+/);
        const name = (head || "").toLowerCase();
        // game and zoo commands have their own cooldown, so they are not held to the 8-a-minute limit
        if (!GAME_COMMANDS.includes(name) && !ZOO_COMMANDS.includes(name) && this.hitLimit(this.commandHits, lower, 60 * 1000, 8)) return;
        const args = rest.join(" ").trim();
        if (!name) return;
        const replyTo = { id: messageId, name: username, text: text.slice(0, 80) };
        const say = (content) => this.botMessage(target.key, typeof content === "string" ? { text: content } : content, { replyTo });
        const casino = (content, extra = {}) => this.botMessage(target.key, typeof content === "string" ? { text: content } : content, { replyTo, name: CASINO_NAME, ...extra });
        if (GAME_COMMANDS.includes(name)) return this.runGame(username, target, name, args, casino);
        if (name === "giveaway") return this.runGiveaway(username, target, args, (content, extra = {}) => this.botMessage(target.key, typeof content === "string" ? { text: content } : content, { replyTo, name: GIVEAWAY_NAME, ...extra }));
        if (ZOO_COMMANDS.includes(name)) return this.runZoo(username, target, name, args, (content, extra = {}) => this.botMessage(target.key, typeof content === "string" ? { text: content } : content, { replyTo, name: ZOO_NAME, ...extra }));

        if (name === "rules") return say(`Chat rules:\n${rulesText()}`);
        if (name === "poll") {
            const parts = args.split("|").map((p) => p.trim()).filter(Boolean);
            if (parts.length < 3 || parts.length > MAX_POLL_OPTIONS + 1) {
                return say(`Make a poll like /poll Best tier? | Easy | Hard | Extreme (2 to ${MAX_POLL_OPTIONS} options).`);
            }
            if (this.hitLimit(this.pollHits, lower, 60 * 60 * 1000, 3)) return say("You can make 3 polls an hour.");
            const [question, ...options] = parts;
            return say({
                text: "",
                poll: {
                    q: question.slice(0, 150),
                    options: options.map((o) => o.slice(0, 80)),
                    votes: options.map(() => []),
                    by: username,
                    ends: Date.now() + POLL_TTL_MS,
                },
            });
        }
        if (name === "help") {
            const custom = (await this.customCommands()).map((c) => `/${c.name}`);
            return say(`Commands: /rules, /poll q | a | b, games in #casino (/cf /roulette /slots /dice /blackjack /duel /bal), /hunt in #zoo, /roll [2d6], /flip, /8ball <question>, /choose a | b | c, /rank <level>, /level <level>, /top, /orbs [user]${custom.length ? ", " + custom.join(", ") : ""}`);
        }
        if (name === "roll") {
            const m = /^(\d{1,2})?d(\d{1,4})$/i.exec(args || "d6");
            if (!m) return say("Use it like /roll, /roll d20 or /roll 3d6.");
            const count = Number(m[1] || 1);
            const sides = Number(m[2]);
            if (sides < 2 || count < 1) return say("That dice doesn't exist.");
            const rolls = Array.from({ length: count }, () => 1 + Math.floor(Math.random() * sides));
            return say(`${username} rolled ${count}d${sides}: ${rolls.join(" + ")}${count > 1 ? " = " + rolls.reduce((a, b) => a + b, 0) : ""}`);
        }
        if (name === "flip") return say(`${username} flipped a coin: ${Math.random() < 0.5 ? "Heads" : "Tails"}`);
        if (name === "8ball") {
            const answers = ["It is certain.", "Without a doubt.", "Yes, definitely.", "Most likely.", "Ask again later.", "Cannot predict now.", "Don't count on it.", "My sources say no.", "Very doubtful.", "Outlook not so good."];
            return say(`${args ? args + " - " : ""}${answers[Math.floor(Math.random() * answers.length)]}`);
        }
        if (name === "choose") {
            const options = args.split("|").map((o) => o.trim()).filter(Boolean);
            if (options.length < 2) return say("Give me at least two options, like /choose pizza | burgers");
            return say(`I choose: ${options[Math.floor(Math.random() * options.length)]}`);
        }
        if (name === "rank" || name === "level") {
            if (!args) return say(`Tell me a level, like /${name} a101 never beat`);
            const levels = await this.levelIndex();
            const found = this.findLevel(levels, args);
            if (!found) return say(`I couldn't find a level called "${args.slice(0, 40)}".`);
            const file = await this.levelFile(found.path);
            if (file?.name) found.name = file.name;
            const where = { main: "the Main list", aill: "AILL", atpll: "ATPLL" }[found.list];
            return say({
                text: `${found.name} is #${found.rank} on ${where}.${name === "level" && file ? this.levelDetails(found, file) : ""}`,
                levelCard: { path: found.path, list: found.list, rank: found.rank, name: found.name },
            });
        }
        if (name === "top") {
            const top = (await this.levelIndex()).filter((l) => l.list === "main").slice(0, 5);
            return say(top.length ? `Top ${top.length}: ${top.map((l) => `#${l.rank} ${l.name}`).join(" | ")}` : "I can't read the list right now.");
        }
        if (name === "orbs") {
            const who = args ? await this.ctx.storage.get(`u:${args.replace(/^@/, "").toLowerCase()}`) : await this.ctx.storage.get(`u:${lower}`);
            if (!who) return say("I don't know that user.");
            return say(`${who.username} has ${who.orbs || 0} orbs (${who.earned ?? who.orbs ?? 0} earned in total).`);
        }
        if (name === "autodelete") {
            // staff only and not in the command list: /autodelete [minutes|off] for the channel you are in
            if (!MODERATORS.includes(roleOf(username)) || target.isDm) return;
            const word = args.trim().toLowerCase();
            const key = target.key;
            const cfg = (await this.ctx.storage.get("autodel")) || {};
            if (word) {
                const minutes = word === "off" ? 0 : Math.round(Number(word));
                if (!(minutes >= 0 && minutes <= 1440) || (word !== "off" && !Number.isFinite(minutes))) return say("Use /autodelete 10 (minutes, 1 to 1440) or /autodelete off.");
                cfg[key] = minutes;
                await this.ctx.storage.put("autodel", cfg);
                this.autoDelCfg = null;
            }
            const now = await this.autoDeleteMinutes(key);
            return say(now ? `\u{1F9F9} Auto delete is on in #${key}: slash commands and bot answers are removed ${now} minute${now > 1 ? "s" : ""} after they were sent. Change it with /autodelete <minutes|off>.` : `Auto delete is off in #${key}. Turn it on with /autodelete 10.`);
        }
        if (name === "pet") {
            // staff only and not in the command list: /pet add Name | emoji | ability, /pet remove Name, /pet give @user | Name | count, /pet list
            if (!MODERATORS.includes(roleOf(username))) return;
            await this.loadSpecials();
            const usage = `Special pets (custom pets made by staff):\n/pet add Name | :custom_emoji: or a normal emoji | ability (${Object.keys(ABILITIES).join(", ")}) | boss (add "boss" to make it a Boss pet) | hp, atk or def (the stat a Boss pet has maxed)\n/pet remove Name\n/pet give @user | Name | count | level (any pet, level 1 to 50)\n/pet list`;
            const sub = (args.split(/\s+/)[0] || "").toLowerCase();
            const rest = args.slice(sub.length).trim();
            const list = (await this.ctx.storage.get("zpets")) || [];
            const save = async () => {
                await this.ctx.storage.put("zpets", list);
                this.specialsAt = 0;
            };
            if (sub === "list") {
                const all = [...DEFAULT_SPECIALS, ...DEFAULT_BOSS_PETS, ...list];
                return say(`\u{1F49D} Special and Boss pets (${all.length}):\n${all.map((p) => `${p.emoji} ${p.name}${p.ability ? ` [${ABILITIES[p.ability].name}]` : ""}${p.rarity === "boss" ? " (Boss)" : ""} - added by ${p.by}`).join("\n")}`);
            }
            if (sub === "add") {
                const [petName, art, abilityWord, kindWord, statWord] = rest.split("|").map((x) => x.trim());
                const bonusStat = ["hp", "atk", "def"].includes(String(statWord || "").toLowerCase()) ? String(statWord).toLowerCase() : null;
                if (statWord && !bonusStat) return say("The maxed stat is hp, atk or def, like: /pet add Name | :emoji: | dodge | boss | def");
                const tierId = String(kindWord || "").toLowerCase() === "boss" ? "boss" : "special";
                if (!/^[A-Za-z0-9][A-Za-z0-9 '-]{1,19}$/.test(petName || "")) return say("A pet name is 2 to 20 letters, numbers or spaces.\n" + usage);
                if (ANIMALS.some((a) => a.name.toLowerCase() === petName.toLowerCase())) return say(`There is already an animal called ${petName}.`);
                if (list.length >= 39) return say("There can be at most 40 Special pets.");
                if (!art) return say("Give the pet an emoji.\n" + usage);
                if (art.startsWith(":")) {
                    if (!/^:[a-z0-9_]{2,24}:$/.test(art)) return say("A custom emoji looks like :my_emoji:");
                    const emojiName = art.slice(1, -1);
                    const manifest = (await this.fetchAsset("/data/_emojis.json")) || [];
                    const shared = ((await this.ctx.storage.get("community")) || []).filter((c) => c.kind === "emoji");
                    if (![...manifest, ...shared].some((e) => e.name === emojiName)) return say(`There is no custom emoji called ${art}. Add it to the emoji library first.`);
                } else if (art.length > 8 || /[:\s]/.test(art)) {
                    return say("Use one emoji, or a custom emoji like :my_emoji:");
                }
                const ability = (abilityWord || "").toLowerCase();
                if (ability && !ABILITIES[ability]) return say(`Unknown ability. Choose from: ${Object.keys(ABILITIES).join(", ")}`);
                let id = `sp_${petName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")}`;
                while (list.some((p) => p.id === id)) id += "x";
                list.push({ id, name: petName, emoji: art, ability: ability || null, rarity: tierId, bonusStat: tierId === "boss" ? bonusStat || BOSS_STAT_BY_ABILITY[ability] || "hp" : null, by: username, time: Date.now() });
                await save();
                return say(tierId === "boss"
                    ? `\u{1F479} New Boss pet: ${art} ${petName}${ability ? ` [${ABILITIES[ability].name}]` : ""}. It can only drop from boss kills: 5% for the top damager, 3% for second, 1% for third. Its maxed stat: +${BOSS_BONUS[bonusStat || BOSS_STAT_BY_ABILITY[ability] || "hp"]} ${BOSS_STAT_LABEL[bonusStat || BOSS_STAT_BY_ABILITY[ability] || "hp"]}.`
                    : `\u{1F49D} New Special pet: ${art} ${petName}${ability ? ` [${ABILITIES[ability].name}]` : ""}. Boss winners, 14 day streaks and /fuse crystal can now give it out.`);
            }
            if (sub === "remove") {
                if ([...DEFAULT_SPECIALS, ...DEFAULT_BOSS_PETS].some((p) => p.name.toLowerCase() === rest.toLowerCase())) return say(`${rest} is a built-in pet and can't be removed.`);
                const index = list.findIndex((p) => p.name.toLowerCase() === rest.toLowerCase());
                if (index < 0) return say(`There is no Special pet called "${rest.slice(0, 30)}".`);
                const [gone] = list.splice(index, 1);
                await save();
                return say(`Removed the Special pet ${gone.name}. Players who already caught it keep the count, but it is hidden until it is added again.`);
            }
            if (sub === "give") {
                // /pet give @user | Name | count | level   (count and level are optional; any pet, 1 to 100 of them, level 1 to 50)
                const [who, petName, countWord, levelWord] = rest.split("|").map((x) => x.trim());
                const targetKey = `u:${String(who || "").replace(/^@/, "").toLowerCase()}`;
                const receiver = who ? await this.ctx.storage.get(targetKey) : null;
                const pet = ANIMALS.find((a) => a.name.toLowerCase() === String(petName || "").toLowerCase());
                const count = countWord ? Math.round(Number(countWord)) : 1;
                const level = levelWord ? Math.round(Number(levelWord)) : 0;
                if (!receiver || !pet || !(count >= 1 && count <= 100) || (levelWord && !(level >= 1 && level <= MAX_PET_LEVEL))) {
                    return say(`Use it like /pet give @user | Name | 1 | 50 (the pet must exist, count 1 to 100, level 1 to ${MAX_PET_LEVEL}, count and level are optional).`);
                }
                let got;
                for (let n = 0; n < count; n++) got = this.catchAnimal(receiver, pet);
                if (level) {
                    // the pet is raised to this level (it never lowers a pet that is already higher)
                    receiver.zooXp = receiver.zooXp || {};
                    receiver.zooXp[pet.id] = Math.max(receiver.zooXp[pet.id] || 0, xpForLevel(level));
                }
                await this.ctx.storage.put(targetKey, receiver);
                const now = this.petLevel((receiver.zooXp || {})[pet.id]);
                return say(`\u{1F49D} Gave ${count} \u00D7 ${pet.emoji} ${pet.name} to ${receiver.username}${level ? ` at level ${now}` : ""}.${got.notes}`);
            }            return say(usage);
        }
        if (name === "give") {
            // staff only and not in the command list: /give gem <user> <hunting|heart|power|luck|xp|shield> [tier] [uses]
            if (!MODERATORS.includes(roleOf(username))) return;
            const [kind, who, type, tierWord, usesWord] = args.split(/\s+/);
            if (String(kind).toLowerCase() === "gem" && String(type).toLowerCase() === "all") {
                // /give gem @user all [tier]: every gem type (at one tier, or at every tier) with its full uses
                const targetKey = `u:${String(who || "").replace(/^@/, "").toLowerCase()}`;
                const receiver = who ? await this.ctx.storage.get(targetKey) : null;
                const only = tierWord ? GEM_TIERS.findIndex((t) => t === tierWord.toLowerCase() || t[0] === tierWord.toLowerCase()) : -1;
                if (!receiver || (tierWord && only < 0)) return say("Use it like /give gem @user all [tier]. Tiers: " + GEM_TIERS.join(", "));
                await this.upgradeGems(targetKey, receiver);
                receiver.gems = receiver.gems || {};
                let count = 0;
                for (const [gemType, g] of Object.entries(GEMS)) {
                    for (let t = 0; t < GEM_TIERS.length; t++) {
                        if (only >= 0 && t !== only) continue;
                        const key = `${gemType}_${GEM_TIERS[t]}`;
                        receiver.gems[key] = (receiver.gems[key] || 0) + g.uses[t];
                        count += 1;
                    }
                }
                await this.ctx.storage.put(targetKey, receiver);
                return say(`\u{1F48E} Gave ${receiver.username} every gem${only >= 0 ? ` (${GEM_TIERS[only]})` : " in every tier"} with full uses: ${count} stacks.`);
            }
            const gem = GEMS[String(type || "").toLowerCase()];
            const tier = GEM_TIERS.findIndex((t) => t === String(tierWord || "common").toLowerCase() || t[0] === String(tierWord || "").toLowerCase());
            const targetKey = `u:${String(who || "").replace(/^@/, "").toLowerCase()}`;
            const receiver = who ? await this.ctx.storage.get(targetKey) : null;
            if (String(kind).toLowerCase() !== "gem" || !receiver || !gem || tier < 0) {
                return say(`Use it like /give gem @user hunting rare [uses]. Gems: ${Object.keys(GEMS).join(", ")}. Tiers: ${GEM_TIERS.join(", ")}.`);
            }
            const uses = usesWord === undefined ? gem.uses[tier] : Math.round(Number(usesWord));
            if (!(uses >= 1 && uses <= 100000)) return say("Uses must be between 1 and 100000.");
            await this.upgradeGems(targetKey, receiver);
            const key = `${String(type).toLowerCase()}_${GEM_TIERS[tier]}`;
            receiver.gems = receiver.gems || {};
            receiver.gems[key] = (receiver.gems[key] || 0) + uses;
            await this.ctx.storage.put(targetKey, receiver);
            return say(`${gemIcon(String(type).toLowerCase(), tier)} Gave ${uses} uses of a ${RARITIES[tier].label} ${gem.name} to ${receiver.username}. They now have ${receiver.gems[key]}.`);
        }
        if (name === "grant") {
            // owner only and deliberately not in the command list: /grant <user> <orbs>
            if (roleOf(username) !== "a101") return;
            const [who, amountText] = args.split(/\s+/);
            const amount = Math.round(Number(amountText));
            const targetKey = `u:${String(who || "").replace(/^@/, "").toLowerCase()}`;
            const receiver = who ? await this.ctx.storage.get(targetKey) : null;
            if (!receiver || !(amount >= 1 && amount <= 100000)) return say("Use it like /grant cduking 500 (1 to 100000 orbs).");
            this.addOrbs(receiver, amount, false);
            await this.ctx.storage.put(targetKey, receiver);
            return say(`Gave ${amount} orbs to ${receiver.username}. They now have ${receiver.orbs}.`);
        }
        const custom = (await this.customCommands()).find((c) => c.name === name);
        if (custom) return say(custom.reply);
    }

    // ---------- a101 Casino: orb games ----------

    drawSlots() {
        const total = SLOT_SYMBOLS.reduce((n, s) => n + s.weight, 0);
        const pick = () => {
            let roll = Math.random() * total;
            for (const s of SLOT_SYMBOLS) {
                roll -= s.weight;
                if (roll <= 0) return s;
            }
            return SLOT_SYMBOLS[0];
        };
        const reels = [pick(), pick(), pick()];
        let multiplier = 0;
        if (reels[0] === reels[1] && reels[1] === reels[2]) multiplier = reels[0].three;
        else if (reels.filter((r) => r === SLOT_SYMBOLS[0]).length === 2) multiplier = 1.5;
        return { reels, multiplier };
    }

    /** Roulette bets: returns { label, wins(n), pays } where pays is the total multiplier on a win. */
    rouletteBet(word) {
        const w = String(word || "").toLowerCase();
        const colour = (n) => (n === 0 ? "green" : RED_NUMBERS.has(n) ? "red" : "black");
        const table = {
            red: { label: "Red", wins: (n) => colour(n) === "red", pays: 2 },
            black: { label: "Black", wins: (n) => colour(n) === "black", pays: 2 },
            green: { label: "Green (0)", wins: (n) => n === 0, pays: 36 },
            even: { label: "Even", wins: (n) => n > 0 && n % 2 === 0, pays: 2 },
            odd: { label: "Odd", wins: (n) => n % 2 === 1, pays: 2 },
            low: { label: "Low (1-18)", wins: (n) => n >= 1 && n <= 18, pays: 2 },
            high: { label: "High (19-36)", wins: (n) => n >= 19, pays: 2 },
            "1st12": { label: "1st dozen (1-12)", wins: (n) => n >= 1 && n <= 12, pays: 3 },
            "2nd12": { label: "2nd dozen (13-24)", wins: (n) => n >= 13 && n <= 24, pays: 3 },
            "3rd12": { label: "3rd dozen (25-36)", wins: (n) => n >= 25, pays: 3 },
        };
        const alias = { "1-12": "1st12", "13-24": "2nd12", "25-36": "3rd12", "1-18": "low", "19-36": "high", zero: "green", "0": "green" };
        const key = alias[w] || w;
        if (table[key]) return table[key];
        if (/^\d{1,2}$/.test(w) && Number(w) >= 0 && Number(w) <= 36) {
            const pick = Number(w);
            return { label: `Number ${pick}`, wins: (n) => n === pick, pays: 36 };
        }
        return null;
    }

    // ---------- a101 Zoo ----------

    zooEventTier() {
        return ZOO_EVENT_TIERS[Math.floor(Date.now() / 3600000) % ZOO_EVENT_TIERS.length];
    }

    zooTiersLine(user) {
        return RARITIES.map((r) => {
            const found = !r.secret || ANIMALS.some((a) => a.rarity === r.id && user.zoo?.[a.id]);
            return found ? `:rarity_${r.code.toLowerCase()}:` : ":rarity_locked:";
        }).join(" ");
    }

    /** Adds one animal to the collection and says what is new about it. */
    catchAnimal(user, animal) {
        user.zoo = user.zoo || {};
        const rarity = RARITIES.find((r) => r.id === animal.rarity);
        const isNew = !user.zoo[animal.id];
        const newTier = !ANIMALS.some((a) => a.rarity === animal.rarity && user.zoo[a.id]);
        user.zoo[animal.id] = (user.zoo[animal.id] || 0) + 1;
        return {
            id: animal.id,
            text: `${animal.emoji} ${animal.name} :rarity_${rarity.code.toLowerCase()}: ${rarity.label}`,
            notes: `${isNew ? " NEW!" : ""}${newTier && rarity.secret ? ` \u{1F513} ${rarity.label} tier unlocked!` : ""}`,
        };
    }

    /** Spends the hunt cost (unless free), rolls the animals and returns { text } or { error }. */
    rollHunt(username, user, free = false, quiet = false) {
        if (!free && (user.orbs || 0) < HUNT_COST) {
            return { error: `A hunt costs ${HUNT_COST} orb and you have ${user.orbs || 0}. Chat in other channels to earn more.` };
        }
        // gems: Hunting = extra animals, Heart = Gem animals more likely, Luck = every tier above Common more likely
        const gems = (user.gems = user.gems || {});
        const hunt = quiet ? null : activeGem(gems, "hunting");
        const heart = quiet ? null : activeGem(gems, "heart");
        const luck = quiet ? null : activeGem(gems, "luck");
        const event = this.zooEventTier();
        const weights = RARITIES.map(
            (r) => r.weight * (r.id === event ? 3 : 1) * (r.id === "gem" && heart ? heart.value : 1) * (r.id !== "common" && r.id !== "gem" && r.id !== "crystal" && luck ? 1 + luck.value / 100 : 1),
        );
        const total = weights.reduce((n, w) => n + w, 0);
        const rnd = () => crypto.getRandomValues(new Uint32Array(1))[0];
        const draw = () => {
            let roll = (rnd() / 4294967296) * total;
            let pick = 0;
            for (let n = 0; n < weights.length; n++) {
                roll -= weights[n];
                if (roll < 0) {
                    pick = n;
                    break;
                }
            }
            const pool = ANIMALS.filter((a) => a.rarity === RARITIES[pick].id);
            return pool[rnd() % pool.length];
        };

        if (!free) this.addOrbs(user, -HUNT_COST, false);
        // a gem may turn up too
        let found = "";
        if (Math.random() < GEM_DROP_CHANCE * (luck ? 1 + luck.value / 100 : 1)) {
            const types = Object.keys(GEMS);
            const type = types[Math.floor(Math.random() * types.length)];
            let roll = Math.random() * GEM_DROP_TIERS.reduce((n, w) => n + w, 0);
            let tier = 0;
            for (let t = 0; t < GEM_DROP_TIERS.length; t++) {
                roll -= GEM_DROP_TIERS[t];
                if (roll < 0) {
                    tier = t;
                    break;
                }
            }
            const uses = Math.max(3, Math.round(GEMS[type].uses[tier] * GEM_DROP_SHARE));
            const key = `${type}_${GEM_TIERS[tier]}`;
            gems[key] = (gems[key] || 0) + uses;
            found = `${gemIcon(type, tier)} ${RARITIES[tier].label} ${GEMS[type].name} (+${uses} uses)`;
        }
        let foundItem = "";
        for (const key of Object.keys(ZOO_ITEMS)) {
            if (Math.random() < ITEM_DROP[key]) {
                const n = key === "food" ? 1 + Math.floor(Math.random() * 3) : 1;
                user.items = user.items || {};
                user.items[key] = (user.items[key] || 0) + n;
                foundItem += `${foundItem ? ", " : ""}${n} \u00D7 ${ZOO_ITEMS[key].icon} ${ZOO_ITEMS[key].name}`;
            }
        }
        const results = Array.from({ length: 1 + (hunt ? hunt.value : 0) }, () => this.catchAnimal(user, draw()));
        for (const g of [hunt, heart, luck]) if (g) gems[g.key] -= 1;

        const species = ANIMALS.filter((a) => user.zoo[a.id]).length;
        const gemNote = [
            hunt ? `${RARITIES[hunt.tier].label} Hunting Gem: ${gems[hunt.key]} left` : "",
            heart ? `${RARITIES[heart.tier].label} Heart Gem: ${gems[heart.key]} left` : "",
            luck ? `${RARITIES[luck.tier].label} Luck Gem: ${gems[luck.key]} left` : "",
        ].filter(Boolean).join(", ");
        const eventRarity = RARITIES.find((r) => r.id === event);
        const head = results.length === 1
            ? `catches a ${results[0].text}!${results[0].notes}\nYou own ${user.zoo[results[0].id]} of them and `
            : `catches ${results.length} animals!\n${results.map((r) => `› ${r.text}${r.notes}`).join("\n")}\nYou have `;
        return {
            catches: results,
            gemFound: found,
            itemFound: foundItem,
            text: `\u{1F3F9} ${username} goes hunting... ${head}${species}/${ANIMALS.length} species. Tiers: ${this.zooTiersLine(user)}. Balance: ${user.orbs}${gemNote ? ` (${gemNote})` : ""}\n\u{1F389} Event this hour: :rarity_${eventRarity.code.toLowerCase()}: ${eventRarity.label} animals are 3x more likely!${found ? `\n\u{1F48E} You found a ${found}!` : ""}${foundItem ? `\n\u{1F36C} You found ${foundItem}!` : ""}`,
        };
    }

    async runInventory(username, target, say) {
        if (target.key !== "zoo") return say("Your inventory is in #zoo. Head over there!");
        const userKey = `u:${username.toLowerCase()}`;
        const user = await this.ctx.storage.get(userKey);
        await this.syncUser(userKey, user);
        const zoo = user.zoo || {};
        const sup = (n) => String(n).replace(/\d/g, (d) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[d]);
        // one row per tier: the animals with how many you own (0 when none), hidden tiers stay "?" until you catch one
        const rows = RARITIES.map((r) => {
            const tier = ANIMALS.filter((a) => a.rarity === r.id);
            const found = tier.some((a) => zoo[a.id]);
            if (r.secret && !found) return `:rarity_locked: ${Array(4).fill("❓⁰").join(" ")}`;
            return `:rarity_${r.code.toLowerCase()}: ${tier.map((a) => `${a.emoji}${sup(zoo[a.id] || 0)}`).join(" ")}`;
        });
        const owned = ANIMALS.filter((a) => zoo[a.id]);
        const gemLine = Object.entries(user.gems || {}).filter(([, n]) => n > 0).map(([key, n]) => `${gemIcon(key.split("_")[0], GEM_TIERS.indexOf(key.split("_")[1]))}${n}`).join(" ");
        return say(
            `\u{1F33F}\u{1F331}\u{1F333} ${username}'s zoo! \u{1F333}\u{1F331}\u{1F33F}\n${rows.join("\n")}\n${owned.length}/${ANIMALS.length} species, ${owned.reduce((n, a) => n + zoo[a.id], 0)} animals | \u{1FA99} ${user.zooCoins || 0} coins | ⚔️ ${user.zooWins || 0} wins${gemLine ? "\nGems: " + gemLine : ""}`,
        );
    }

    async runHunt(username, target, say) {
        if (target.key !== "zoo") return say("Hunting only works in #zoo. Head over there!");
        const lower = username.toLowerCase();
        const now = Date.now();
        if (now - (this.gameLast.get(lower) || 0) < GAME_COOLDOWN_MS) return;
        this.gameLast.set(lower, now);
        if (this.gameLast.size > 2000) this.gameLast.clear();

        const userKey = `u:${lower}`;
        const user = await this.ctx.storage.get(userKey);
        await this.syncUser(userKey, user);
        const hunt = this.rollHunt(username, user);
        if (hunt.error) return say(hunt.error);
        const quests = this.questTick(user, "hunt", 1);
        const hint = user.zooIntro ? "" : "\n\u{1F4A1} New here? /zoohelp explains the zoo and /quests shows your daily goals.";
        user.zooIntro = true;
        await this.ctx.storage.put(userKey, user);
        return say(hunt.text + quests + hint);
    }

    /** Everything a zoo command must do to a freshly loaded user first. */
    async syncUser(userKey, user) {
        await this.upgradeGems(userKey, user);
        const settled = this.settleAutohunt(user);
        const fresh = this.ensureQuests(user);
        if (settled || fresh) await this.ctx.storage.put(userKey, user);
    }

    /** Runs the autohunts that came due while the player was away (they were paid for up front). */
    settleAutohunt(user) {
        const auto = user.autohunt;
        if (!auto || !(auto.left > 0)) return false;
        const due = Math.min(auto.left, Math.floor((Date.now() - auto.last) / AUTOHUNT_MS));
        if (due < 1) return false;
        user.zoo = user.zoo || {};
        const log = (user.autohuntLog = user.autohuntLog || { hunts: 0, caught: {}, notes: [] });
        for (let n = 0; n < due; n++) {
            const hunt = this.rollHunt("", user, true, true);
            for (const c of hunt.catches) {
                log.caught[c.id] = (log.caught[c.id] || 0) + 1;
                if (c.notes && log.notes.length < 12) log.notes.push(`${c.text}${c.notes}`);
            }
            log.hunts += 1;
            if (hunt.gemFound && log.notes.length < 12) log.notes.push(`\u{1F48E} Found a ${hunt.gemFound}`);
            if (hunt.itemFound && log.notes.length < 12) log.notes.push(`\u{1F36C} Found ${hunt.itemFound}`);
        }
        auto.left -= due;
        auto.last = auto.left > 0 ? auto.last + due * AUTOHUNT_MS : Date.now();
        return true;
    }

    /** One time per user: gems bought before rarer gems lasted longer are scaled up to the new durations. */
    async upgradeGems(userKey, user) {
        if (user.gemsV >= 2) return;
        user.gemsV = 2;
        for (const [key, n] of Object.entries(user.gems || {})) {
            const [type, tier] = key.split("_");
            const t = GEM_TIERS.indexOf(tier);
            if (n > 0 && OLD_GEM_USES[type] && t >= 0) user.gems[key] = Math.round((n * GEMS[type].uses[t]) / OLD_GEM_USES[type][t]);
        }
        await this.ctx.storage.put(userKey, user);
    }

    /** Loads the staff-made Special pets into ANIMALS (they are saved under "zpets"). */
    async loadSpecials() {
        if (this.specialsAt && Date.now() - this.specialsAt < 5000) return;
        const list = [...DEFAULT_SPECIALS, ...DEFAULT_BOSS_PETS, ...((await this.ctx.storage.get("zpets")) || [])];
        for (let i = ANIMALS.length - 1; i >= 0; i--) if (ANIMALS[i].rarity === "special" || ANIMALS[i].rarity === "boss") ANIMALS.splice(i, 1);
        for (const p of list) ANIMALS.push({ id: p.id, emoji: p.emoji, plain: p.emoji, name: p.name, rarity: p.rarity === "boss" ? "boss" : "special", ability: p.ability || null, custom: true, by: p.by, bossAtk: p.bossAtk, bossDef: p.bossDef, bonusStat: p.bonusStat });
        // a Huge version of every Gem, Crystal and Boss pet (the built-in ones have their own art, staff-made ones reuse theirs)
        for (let i = ANIMALS.length - 1; i >= 0; i--) if (ANIMALS[i].rarity === "huge") ANIMALS.splice(i, 1);
        const builtInArt = new Set(DEFAULT_BOSS_PETS.map((p) => p.id));
        for (const a of ANIMALS.slice()) {
            if (!HUGE_SOURCES.includes(a.rarity)) continue;
            const token = a.emoji.startsWith(":");
            const hasArt = token && (!a.custom || builtInArt.has(a.id));
            ANIMALS.push({
                id: `huge_${a.id}`,
                emoji: hasArt ? `:huge_${a.emoji.slice(1, -1)}:` : a.emoji,
                plain: a.emoji,
                name: `Huge ${a.name}`,
                rarity: "huge",
                baseRarity: a.rarity,
                ability: abilityOf(a),
                bonusStat: bossStatOf(a),
                custom: true,
                by: a.by,
            });
        }
        this.specialsAt = Date.now();
    }

    petLevel(xp) {
        return Math.min(MAX_PET_LEVEL, 1 + Math.floor(Math.sqrt((xp || 0) / 20)));
    }

    petStats(animal, level) {
        const huge = animal.rarity === "huge";
        const [hp, atk, def] = TIER_STATS[huge ? animal.baseRarity : animal.rarity].map((v) => (huge ? v * HUGE_MULT : v));
        const k = 1 + 0.1 * (level - 1);
        const stats = { hp: Math.round(hp * k), atk: Math.round(atk * k), def: Math.round(def * k) };
        const bonus = bossStatOf(animal);
        if (bonus) stats[bonus] += BOSS_BONUS[bonus] * (huge ? 2 : 1);
        return stats;
    }

    /** The saved team (or the best three animals you own when none is set). */
    zooTeam(user) {
        const zoo = user.zoo || {};
        const rank = (a) => RARITIES.findIndex((r) => r.id === a.rarity);
        let team = (user.team || []).map((id) => ANIMALS.find((a) => a.id === id)).filter((a) => a && zoo[a.id]);
        if (!team.length) team = ANIMALS.filter((a) => zoo[a.id]).sort((a, b) => rank(b) - rank(a) || zoo[b.id] - zoo[a.id]).slice(0, TEAM_SIZE);
        return team.slice(0, TEAM_SIZE);
    }

    makeUnit(animal, lvl, side, atkBoost = 1, hpBoost = 1) {
        const st = this.petStats(animal, lvl);
        const ab = abilityOf(animal);
        const hp = Math.round(st.hp * hpBoost * (ab === "shield" ? 1.25 : 1));
        return { a: animal, lvl, side, ab, hp, max: hp, atk: Math.round(st.atk * atkBoost), def: st.def, stunned: false, burn: 0 };
    }

    /** A wild team that matches the strength of yours, so a battle is a real fight and not a free win. */
    wildTeam(mine) {
        const tierIndex = (a) => Math.min(RARITIES.findIndex((r) => r.id === a.rarity), WILD_MAX_TIER);
        const avgTier = mine.reduce((n, u) => n + tierIndex(u.a), 0) / mine.length;
        const avgLevel = Math.round(mine.reduce((n, u) => n + u.lvl, 0) / mine.length);
        return mine.map(() => {
            // beginners with only Common animals rarely meet a stronger tier; everyone else sometimes does
            const odds = avgTier < 1 ? [0.45, 0.95, 1] : [0.3, 0.8, 0.98];
            const roll = Math.random();
            const shift = roll < odds[0] ? -1 : roll < odds[1] ? 0 : roll < odds[2] ? 1 : 2;
            const tier = Math.max(0, Math.min(WILD_MAX_TIER, Math.round(avgTier) + shift));
            const pool = ANIMALS.filter((a) => a.rarity === RARITIES[tier].id);
            const lvl = Math.min(MAX_PET_LEVEL, Math.max(1, avgLevel + Math.floor(Math.random() * 4) - 2));
            return this.makeUnit(pool[Math.floor(Math.random() * pool.length)], lvl, 1);
        });
    }

    /** Runs a battle between two teams (units are changed in place). */
    simulate(mine, foes) {
        const order = [];
        for (let i = 0; i < Math.max(mine.length, foes.length); i++) {
            if (mine[i]) order.push(mine[i]);
            if (foes[i]) order.push(foes[i]);
        }
        const side = (n) => (n ? foes : mine);
        const alive = (n) => side(n).filter((u) => u.hp > 0);
        let turns = 0;
        while (turns < MAX_TURNS && alive(0).length && alive(1).length) {
            turns += 1;
            for (const u of order) {
                if (u.hp > 0 && u.ab === "heal") {
                    const ally = alive(u.side).sort((a, b) => a.hp / a.max - b.hp / b.max)[0];
                    ally.hp = Math.min(ally.max, ally.hp + Math.round(ally.max * HEAL_PCT));
                }
            }
            for (const u of order) {
                if (u.hp <= 0) continue;
                if (u.stunned) {
                    u.stunned = false;
                    continue;
                }
                const targets = alive(u.side ? 0 : 1);
                if (!targets.length) break;
                const t = targets[Math.floor(Math.random() * targets.length)];
                if (t.ab === "dodge" && Math.random() < 0.25) continue;
                let dmg = Math.max(1, Math.round(u.atk * (0.85 + Math.random() * 0.3) - t.def * 0.5));
                if (u.ab === "crit" && Math.random() < CRIT_CHANCE) dmg = Math.round(dmg * CRIT_MULT);
                t.hp = Math.max(0, t.hp - dmg);
                if (u.ab === "lifesteal") u.hp = Math.min(u.max, u.hp + Math.round(dmg * 0.25));
                if (t.ab === "thorns" && t.hp > 0) u.hp = Math.max(0, u.hp - Math.round(dmg * 0.2));
                if (u.ab === "stun" && t.hp > 0 && Math.random() < 0.2) t.stunned = true;
                if (u.ab === "burn" && t.hp > 0) t.burn = 2;
            }
            for (const u of order) {
                if (u.hp > 0 && u.burn > 0) {
                    u.hp = Math.max(0, u.hp - Math.min(BURN_CAP, Math.round(u.max * BURN_PCT)));
                    u.burn -= 1;
                }
            }
        }
        const won = alive(1).length === 0 && alive(0).length > 0;
        return { turns, won, draw: alive(0).length > 0 && alive(1).length > 0 };
    }

    async runZoo(username, target, name, args, say) {
        await this.loadSpecials();
        if (name === "zoohelp") return say(this.zooHelp(args));
        if (name === "hunt") return this.runHunt(username, target, say);
        if (name === "inventory" || name === "inv") return this.runInventory(username, target, say);
        if (target.key !== "zoo") return say("The zoo commands only work in #zoo. Head over there!");
        const lower = username.toLowerCase();
        const userKey = `u:${lower}`;

        if (name === "zooboard") {
            const kinds = { species: "Most species", score: "Collection score", wins: "Battle wins" };
            const kind = kinds[args.toLowerCase().trim()] ? args.toLowerCase().trim() : "species";
            const rows = (await this.zooBoard())[kind];
            const unit = { species: (r) => `${r.species}/${ANIMALS.length} species`, score: (r) => `${r.score} points`, wins: (r) => `${r.wins} wins` }[kind];
            return say(`\u{1F3C6} Zoo leaderboard - ${kinds[kind]}\n${rows.length ? rows.map((r, i) => `${i + 1}. ${r.name} - ${unit(r)}`).join("\n") : "Nobody yet."}\nSee others with /zooboard species, /zooboard score or /zooboard wins`);
        }

        const user = await this.ctx.storage.get(userKey);
        await this.syncUser(userKey, user);
        user.gems = user.gems || {};
        user.zoo = user.zoo || {};

        if (name === "gems") {
            const words = args.toLowerCase().split(/\s+/).filter(Boolean);
            if (words[0] === "buy") {
                const type = words[1];
                const gem = GEMS[type];
                if (!gem) return say(`Gems: ${Object.keys(GEMS).join(", ")}. Example: /gems buy hunting rare (add "coins" to pay with zoo coins)`);
                const wanted = words[2] && words[2] !== "coins" ? words[2] : "common";
                const tier = GEM_TIERS.findIndex((t) => t === wanted || t[0] === wanted);
                if (tier < 0) return say("Tiers: common, uncommon, rare, epic or legendary (or c u r e l). Example: /gems buy hunting rare");
                const coins = words.includes("coins");
                const price = gem.price[tier] * (coins ? COIN_PRICE_X : 1);
                const have = coins ? user.zooCoins || 0 : user.orbs || 0;
                if (have < price) return say(`A ${RARITIES[tier].label} ${gem.name} costs ${price} ${coins ? "coins" : "orbs"} and you have ${have}.`);
                if (coins) user.zooCoins -= price;
                else this.addOrbs(user, -price, false);
                const key = `${type}_${GEM_TIERS[tier]}`;
                user.gems[key] = (user.gems[key] || 0) + gem.uses[tier];
                await this.ctx.storage.put(userKey, user);
                return say(`${gemIcon(type, tier)} ${username} bought a ${RARITIES[tier].label} ${gem.name}! ${user.gems[key]} uses left. ${coins ? `Coins: ${user.zooCoins}` : `Balance: ${user.orbs}`}`);
            }
            const lines = Object.entries(GEMS).flatMap(([type, g]) => [
                g.name,
                ...GEM_TIERS.map((t, i) => `${gemIcon(type, i)} ${RARITIES[i].label} - ${g.price[i]} orbs or ${g.price[i] * COIN_PRICE_X} coins, ${g.uses[i]} uses - ${g.desc(g.power[i])}${user.gems[`${type}_${t}`] ? ` (you have ${user.gems[`${type}_${t}`]} left)` : ""}`),
            ]);
            return say(`\u{1F48E} Gem shop (you have ${user.orbs || 0} orbs and ${user.zooCoins || 0} coins)\n${lines.join("\n")}\nBuy with /gems buy <${Object.keys(GEMS).join("|")}> <common|uncommon|rare|epic|legendary> [coins]. The best gem you own is used first.`);
        }

        if (name === "quests") {
            const q = this.questsOf(user);
            await this.ctx.storage.put(userKey, user);
            return say(`\u{1F4DC} ${username}'s daily quests\n${q.list.map((x) => `${x.done ? "\u2705" : "\u2B1C"} ${x.text}: ${x.progress}/${x.goal} - ${x.reward}`).join("\n")}\nAll three: ${q.bonus}${q.bonusPaid ? " (paid)" : ""}. New quests every day.`);
        }

        if (name === "best") {
            // /best shows your strongest pets (name, level, how many you own); /best server shows the strongest pets of everybody
            const power = (animal, level) => {
                const st = this.petStats(animal, level);
                return Math.round(st.hp * 0.5 + st.atk * 4 + st.def * 3);
            };
            const line = (animal, level, extra) => {
                const st = this.petStats(animal, level);
                const ab = abilityOf(animal);
                return `${animal.emoji} ${animal.name} | level ${level}${extra} | HP ${st.hp} ATK ${st.atk} DEF ${st.def}${ab ? ` [${ABILITIES[ab].name}]` : ""} | power ${power(animal, level)}`;
            };
            if (args.trim().toLowerCase() === "server") {
                const rows = [];
                for (const { u } of await this.userScan()) {
                    if (!u.zoo) continue;
                    for (const a of ANIMALS) if (u.zoo[a.id]) rows.push({ owner: u.username, a, level: this.petLevel((u.zooXp || {})[a.id]), power: power(a, this.petLevel((u.zooXp || {})[a.id])) });
                }
                rows.sort((x, y) => y.power - x.power);
                if (!rows.length) return say("Nobody owns a pet yet.");
                return say(`\u{1F3C6} Strongest pets on the server\n${rows.slice(0, 5).map((r, i) => `${i + 1}. ${line(r.a, r.level, "")} | owner ${r.owner}`).join("\n")}`);
            }
            const mine = ANIMALS.filter((a) => user.zoo[a.id])
                .map((a) => ({ a, level: this.petLevel((user.zooXp || {})[a.id]), amount: user.zoo[a.id] }))
                .sort((x, y) => power(y.a, y.level) - power(x.a, x.level));
            if (!mine.length) return say("You don't own any pets yet. Use /hunt first!");
            return say(`\u2B50 ${username}'s best pets (strongest first)\n${mine.slice(0, 5).map((r, i) => `${i + 1}. ${line(r.a, r.level, ` | owned \u00D7${r.amount}`)}`).join("\n")}\nThe strongest in the whole zoo: /best server. Power = HP/2 + 4 \u00D7 ATK + 3 \u00D7 DEF at its level.`);
        }

        if (name === "items") {
            const words = args.toLowerCase().split(/\s+/).filter(Boolean);
            if (words[0] === "buy") {
                const key = words[1] === "pet" ? "food" : words[1];
                const count = words[2] && words[2] !== "coins" ? Number(words[2]) : 1;
                const result = this.buyItem(user, key, count, words.includes("coins"));
                if (result.error) return say(result.error + ` Example: /items buy food 5 (add "coins" to pay with zoo coins)`);
                await this.ctx.storage.put(userKey, user);
                return say(`\u{1F36C} ${username} bought ${result.amount} \u00D7 ${ZOO_ITEMS[key].icon} ${ZOO_ITEMS[key].name} for ${result.price} ${words.includes("coins") ? "coins" : "orbs"}. You have ${user.items[key]}.`);
            }
            const lines = Object.entries(ZOO_ITEMS).map(([key, it]) => `${it.icon} ${it.name} - ${it.orbsOnly ? `${it.price} orbs (orbs only)` : `${it.price} orbs or ${it.price * COIN_PRICE_X} coins`} - ${it.desc} (you have ${user.items?.[key] || 0})`);
            return say(`\u{1F36C} Zoo items (you have ${user.orbs || 0} orbs and ${user.zooCoins || 0} coins)\n${lines.join("\n")}\nBuy: /items buy food 5. Use: /feed Fox 3 or /candy Gem Lion. They are also found while hunting and as boss rewards.`);
        }

        if (name === "use" || name === "feed" || name === "candy") {
            let key = name === "feed" ? "food" : name === "candy" ? "candy" : "";
            let text = args.trim();
            if (name === "use") {
                const first = (text.split(/\s+/)[0] || "").toLowerCase();
                key = first === "food" || first === "feed" || first === "petfood" ? "food" : first === "candy" ? "candy" : "";
                text = text.slice(first.length).trim();
            }
            const usage = "Use items on an animal: /feed Fox 3 (Pet Food, +150 xp each), /candy Gem Lion 2 (Level-Up Candy, +1 level each). See /items.";
            if (!key || !text) return say(usage);
            const parsed = /^(.+?)(?:\s+(all|\d+))?$/i.exec(text);
            const animal = parsed && ANIMALS.find((a) => a.name.toLowerCase() === parsed[1].trim().toLowerCase());
            if (!animal) return say(`I don't know "${text.slice(0, 30)}". Use a name from /inventory.\n${usage}`);
            const have = user.items?.[key] || 0;
            const count = parsed[2] ? (parsed[2].toLowerCase() === "all" ? have : Number(parsed[2])) : 1;
            const result = this.useItem(user, key, animal, count);
            if (result.error) return say(result.error);
            const quests = key === "food" ? this.questTick(user, "feed", 1) : "";
            await this.ctx.storage.put(userKey, user);
            const st = this.petStats(animal, result.after);
            return say(`${ZOO_ITEMS[key].icon} ${username} used ${result.used} \u00D7 ${ZOO_ITEMS[key].name} on ${animal.emoji} ${animal.name}: level ${result.before} \u2192 ${result.after}${result.after >= MAX_PET_LEVEL ? " (max!)" : ""}. Now HP ${st.hp} ATK ${st.atk} DEF ${st.def}. ${ZOO_ITEMS[key].name} left: ${user.items[key]}${quests}`);
        }

        if (name === "guild" || name === "gboss") {
            const words = args.split(/\s+/).filter(Boolean);
            const sub = name === "gboss" ? "boss" : (words[0] || "info").toLowerCase();
            const rest = (name === "gboss" ? words : words.slice(1)).join(" ");
            const done = async (result) => {
                if (result.error) return say(result.error);
                return say(result.text);
            };
            if (sub === "resetall") {
                // staff only: every guild gets a fresh boss with full HP (free)
                if (!MODERATORS.includes(roleOf(username))) return;
                const count = await this.guildResetAll();
                return say(`\u{1F504} ${username} reset every guild boss: ${count} guild${count === 1 ? "" : "s"} now face${count === 1 ? "s" : ""} a fresh boss with full HP.`);
            }
            if (sub === "create") {
                const [guildName, tag] = rest.split("|").map((x) => x.trim());
                return done(await this.guildCreate(username, user, userKey, guildName, tag));
            }
            if (sub === "join") return done(await this.guildJoin(username, user, userKey, rest));
            if (sub === "leave") return done(await this.guildLeave(username, user, userKey));
            if (sub === "kick") return done(await this.guildKick(username, user, rest));
            if (sub === "reset") return done(await this.guildReset(username, user, userKey));
            if (sub === "gift") {
                const [who, kind, amount] = rest.split(/\s+/);
                return done(await this.guildGift(username, user, userKey, who, kind, amount));
            }
            if (sub === "disband") return done(await this.guildDisband(username, user, userKey));
            if (sub === "list" || sub === "top") {
                const rows = await this.guildList();
                return say(rows.length ? `\u{1F6E1}\uFE0F Top guilds\n${rows.map((g, i) => `${i + 1}. [${g.tag}] ${g.name} - ${g.kills} boss kills, ${g.members}/${GUILD_MAX_MEMBERS} members`).join("\n")}\nJoin with /guild join <name>.` : `No guilds yet. Start one for ${GUILD_COST} orbs: /guild create My Guild | TAG`);
            }
            if (sub === "attack" || (sub === "boss" && rest.toLowerCase() === "attack")) return done(await this.guildAttack(username, user, userKey));
            const panel = await this.guildPanel(user);
            if (!panel) return say(`You are not in a guild. /guild list shows the guilds, /guild join <name> joins one, /guild create Name | TAG starts one (${GUILD_COST} orbs). Guilds fight a boss together that resets every hour.`);
            if (sub === "boss") {
                const left = Math.max(0, panel.boss.ends - Date.now());
                const filled = Math.round((10 * panel.boss.hp) / panel.boss.max);
                const top = panel.members.filter((m) => m.damage > 0).sort((a, b) => b.damage - a.damage).slice(0, 5);
                return say(`\u{1F6E1}\uFE0F [${panel.tag}] guild boss: :${panel.boss.emoji}: ${panel.boss.title}\n${panel.boss.dead ? "DEFEATED! The next one arrives in " : `HP ${panel.boss.hp}/${panel.boss.max} ${"\u2588".repeat(filled)}${"\u2591".repeat(10 - filled)} | it leaves in `}${Math.floor(left / 60000)}m ${Math.floor((left % 60000) / 1000)}s${top.length ? "\nTop fighters:\n" + top.map((m, i) => `${i + 1}. ${m.name} - ${m.damage} damage`).join("\n") : ""}\nAttack with /guild attack (every ${ZOO_BOSS_COOLDOWN_MS / 60000} minutes). A new boss arrives every hour; after you beat it, /guild reset pays ${GUILD_RESET_COST} coins for a fresh one.`);
            }
            return say(`\u{1F6E1}\uFE0F [${panel.tag}] ${panel.name} - owner ${panel.owner}, ${panel.members.length}/${panel.max} members, ${panel.kills} boss kills\nMembers: ${panel.members.map((m) => m.name).join(", ")}\n/guild boss shows this hour's guild boss, /guild attack fights it, /guild leave leaves.`);
        }

        if (name === "ranked") {
            const sub = args.toLowerCase().trim();
            if (sub === "fight" || sub === "play" || sub === "battle") {
                const result = await this.rankedFight(username, user, userKey);
                return say(result.error || result.text);
            }
            if (sub === "top") {
                const rows = await this.rankedTop();
                return say(rows.length ? `\u{1F3C5} Ranked top (season ${this.seasonKey()})\n${rows.map((p, i) => `${i + 1}. ${p.name} - ${RANK_TIERS.find((t) => t.name === p.tier).icon} ${p.rating} (${p.wins}W ${p.losses}L)`).join("\n")}` : "Nobody has played ranked this season yet. Start with /ranked fight");
            }
            const { r, reward } = this.rankedOf(user);
            if (reward) await this.ctx.storage.put(userKey, user);
            const tier = this.rankTier(r.rating);
            const next = RANK_TIERS.find((t) => t.min > r.rating);
            return say(`\u{1F3C5} ${username}'s ranked (season ${r.season}): ${tier.icon} ${tier.name}, rating ${r.rating} (best ${r.peak || r.rating}), ${r.wins}W ${r.losses}L${next ? `\nNext tier: ${next.icon} ${next.name} in ${next.min - r.rating} points` : "\nTop tier!"}\n/ranked fight finds a player near your rating (no gems), /ranked top shows the ladder. The month's reward is paid when the season changes.${reward ? `\n\u{1F381} Season ${reward.season} reward: ${reward.tier.icon} ${reward.tier.name} paid ${reward.coins} coins!` : ""}`);
        }

        if (name === "autohunt") {
            const words = args.toLowerCase().split(/\s+/).filter(Boolean);
            user.autohunt = user.autohunt || { left: 0, last: Date.now() };
            const auto = user.autohunt;
            const eta = () => {
                const ms = Math.max(0, auto.last + AUTOHUNT_MS - Date.now());
                return `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`;
            };
            if (words[0] === "start" || words[0] === "buy") {
                const count = Math.round(Number(words[1]));
                if (!(count >= 1)) return say(`Use it like /autohunt start 20. Each autohunt costs ${HUNT_COST} orb, paid now, and one happens every ${AUTOHUNT_MS / 60000} minutes while you are away (max ${AUTOHUNT_MAX} queued).`);
                if (auto.left + count > AUTOHUNT_MAX) return say(`You can have at most ${AUTOHUNT_MAX} autohunts queued (you have ${auto.left}).`);
                if ((user.orbs || 0) < count * HUNT_COST) return say(`${count} autohunts cost ${count * HUNT_COST} orbs and you have ${user.orbs || 0}.`);
                this.addOrbs(user, -count * HUNT_COST, false);
                if (!(auto.left > 0)) auto.last = Date.now();
                auto.left += count;
                await this.ctx.storage.put(userKey, user);
                return say(`\u{1F916}\u{1F3F9} ${username} started autohunt: ${auto.left} hunts queued, the next in ${eta()}. Balance: ${user.orbs}`);
            }
            if (words[0] === "stop") {
                const refund = auto.left;
                if (refund > 0) this.addOrbs(user, refund * HUNT_COST, false);
                auto.left = 0;
                await this.ctx.storage.put(userKey, user);
                return say(`Autohunt stopped.${refund > 0 ? ` ${refund} unused hunts were refunded (${refund * HUNT_COST} orbs). Balance: ${user.orbs}` : ""}`);
            }
            // status, plus what the autohunt caught since you last looked
            const log = user.autohuntLog;
            let report = "";
            if (log && log.hunts > 0) {
                const caught = Object.entries(log.caught)
                    .map(([id, n]) => [ANIMALS.find((a) => a.id === id), n])
                    .filter(([a]) => a)
                    .sort((a, b) => RARITIES.findIndex((r) => r.id === b[0].rarity) - RARITIES.findIndex((r) => r.id === a[0].rarity));
                report = `\nWhile you were away: ${log.hunts} hunt${log.hunts > 1 ? "s" : ""} caught ${caught.reduce((n, [, c]) => n + c, 0)} animals\n${caught.map(([a, c]) => `${a.emoji}\u00D7${c}`).join(" ")}${log.notes.length ? "\n" + log.notes.join("\n") : ""}`;
                user.autohuntLog = null;
                await this.ctx.storage.put(userKey, user);
            }
            return say(`\u{1F916}\u{1F3F9} ${username}'s autohunt: ${auto.left > 0 ? `${auto.left} hunts queued, the next in ${eta()}` : "nothing queued"}.${report}\n/autohunt start <n> queues hunts (${HUNT_COST} orb each, one every ${AUTOHUNT_MS / 60000} min), /autohunt stop refunds the rest.`);
        }

        if (name === "daily") {
            const today = taskDay();
            const d = user.zooDaily || { last: "", streak: 0 };
            if (d.last === today) return say(`You already took today's free hunt (streak: ${d.streak}). Come back tomorrow!`);
            const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
            const streak = d.last === yesterday ? d.streak + 1 : 1;
            const coins = 10 + 5 * Math.min(streak, 10);
            user.zooDaily = { last: today, streak };
            user.zooCoins = (user.zooCoins || 0) + coins;
            let bonus = "";
            if (streak % 7 === 0) {
                user.gems.hunting_rare = (user.gems.hunting_rare || 0) + 20;
                bonus = `\n:item_hunting_r: 7 day streak! You got a Rare Hunting Gem (20 uses).`;
            }
            if (streak % 14 === 0) {
                const pets = specialPets();
                if (pets.length) {
                    const prize = this.catchAnimal(user, pets[Math.floor(Math.random() * pets.length)]);
                    bonus += `\n14 day streak! You got a Special pet: ${prize.text}!${prize.notes}`;
                } else {
                    user.zooCoins += 300;
                    bonus += "\n14 day streak! +300 bonus coins";
                }
            }
            const hunt = this.rollHunt(username, user, true);
            await this.ctx.storage.put(userKey, user);
            return say(`\u{1F381} ${username}'s daily zoo bonus! Streak: ${streak} day${streak > 1 ? "s" : ""}. +${coins} coins${bonus}\n${hunt.text}`);
        }

        if (name === "sell") {
            const zoo = user.zoo;
            const usage = `Sell animals for coins (you keep one of each species): /sell <animal> [count|all], /sell dupes [tier]\nCoins per animal: ${RARITIES.map((r) => `:rarity_${r.code.toLowerCase()}: ${COIN_VALUE[r.id]}`).join(" ")}`;
            const text = args.trim();
            if (!text) return say(usage);
            let sold = 0;
            let coins = 0;
            let what = "";
            const dupes = /^(dupes|duplicates)(?:\s+(\S+))?$/i.exec(text);
            if (dupes) {
                const word = (dupes[2] || "").toLowerCase();
                const tier = RARITIES.find((r) => word && (r.id === word || r.code.toLowerCase() === word));
                if (word && !tier) return say("Tiers: common, uncommon, rare, epic, legendary, gem, crystal.");
                for (const a of ANIMALS) {
                    if (tier && a.rarity !== tier.id) continue;
                    const spare = (zoo[a.id] || 0) - 1;
                    if (spare > 0) {
                        zoo[a.id] -= spare;
                        sold += spare;
                        coins += spare * COIN_VALUE[a.rarity];
                    }
                }
                if (!sold) return say("You have no duplicates to sell.");
                what = `${sold} duplicate${sold > 1 ? "s" : ""}`;
            } else {
                const parsed = /^(.+?)(?:\s+(all|\d+))?$/i.exec(text);
                const animal = parsed && ANIMALS.find((a) => a.name.toLowerCase() === parsed[1].trim().toLowerCase());
                if (!animal) return say(`I don't know "${text.slice(0, 30)}". Use a name from /inventory, like /sell Fox 3\n${usage}`);
                const have = zoo[animal.id] || 0;
                const want = parsed[2] ? (parsed[2].toLowerCase() === "all" ? have - 1 : Number(parsed[2])) : 1;
                const count = Math.min(want, have - 1);
                if (!(count >= 1)) return say(`You have ${have} ${animal.name}. You always keep one of each species, so only extra copies can be sold.`);
                zoo[animal.id] -= count;
                sold = count;
                coins = count * COIN_VALUE[animal.rarity];
                what = `${count} × ${animal.emoji} ${animal.name}`;
            }
            user.zooCoins = (user.zooCoins || 0) + coins;
            const quests = this.questTick(user, "sell", sold);
            await this.ctx.storage.put(userKey, user);
            return say(`\u{1F4B0} ${username} sold ${what} for ${coins} coins. Coins: ${user.zooCoins}${quests}`);
        }

        if (name === "fuse" && /^huge\b/i.test(args.trim())) {
            // /fuse huge Gem Fox | Gem Wolf | Gem Deer: three different Gem, Crystal or Boss pets of the same rarity become a Huge version of the first one
            const names = args.trim().slice(4).split(/[|,]/).map((x) => x.trim()).filter(Boolean);
            const usage = `Fuse three different Gem, Crystal or Boss pets of the same rarity into a Huge version of the first one (the other two are used up, and Huge pets are 1.6x stronger):\n/fuse huge Gem Fox | Gem Wolf | Gem Deer`;
            if (names.length !== 3) return say(usage);
            const picks = names.map((n) => ANIMALS.find((a) => a.name.toLowerCase() === n.toLowerCase()));
            if (picks.some((p) => !p)) return say(`I don't know "${names[picks.findIndex((p) => !p)].slice(0, 30)}".\n${usage}`);
            if (new Set(picks.map((p) => p.id)).size !== 3) return say("The three pets must all be different.");
            if (!picks.every((p) => HUGE_SOURCES.includes(p.rarity) && p.rarity === picks[0].rarity)) return say("All three must be Gem pets, or all Crystal pets, or all Boss pets.");
            const missing = picks.find((p) => !(user.zoo[p.id] > 0));
            if (missing) return say(`You don't own ${missing.name}.`);
            const result = ANIMALS.find((a) => a.id === `huge_${picks[0].id}`);
            if (!result) return say("That pet cannot become Huge.");
            for (const p of picks) user.zoo[p.id] -= 1;
            const got = this.catchAnimal(user, result);
            const quests = this.questTick(user, "fuse", 1);
            await this.ctx.storage.put(userKey, user);
            const st = this.petStats(result, this.petLevel((user.zooXp || {})[result.id]));
            return say(`\u{1F52E} ${username} fuses ${picks.map((p) => p.emoji).join(" ")} into a ${got.text}!${got.notes}\nIt has HP ${st.hp} ATK ${st.atk} DEF ${st.def} at its level${abilityOf(result) ? ` [${ABILITIES[abilityOf(result)].name}]` : ""}. The other two pets were used up.${quests}`);
        }

        if (name === "fuse") {
            const word = args.toLowerCase().trim();
            const idx = RARITIES.findIndex((r) => r.id === word || r.code.toLowerCase() === word);
            const usage = `Fuse spare animals of one tier into a random animal of the next tier: /fuse <tier>\nOr make a HUGE pet from three different Gem, Crystal or Boss pets: /fuse huge Gem Fox | Gem Wolf | Gem Deer\n${RARITIES.map((r, i) => (FUSE_COST[r.id] ? `:rarity_${r.code.toLowerCase()}: ${FUSE_COST[r.id]} spare ${r.label} → :rarity_${RARITIES[i + 1].code.toLowerCase()}:` : "")).filter(Boolean).join("\n")}`;
            if (idx < 0 || !FUSE_COST[RARITIES[idx].id]) return say(usage);
            const tier = RARITIES[idx];
            const need = FUSE_COST[tier.id];
            const owned = ANIMALS.filter((a) => a.rarity === tier.id && (user.zoo[a.id] || 0) > 1);
            const spare = owned.reduce((n, a) => n + user.zoo[a.id] - 1, 0);
            if (spare < need) return say(`You need ${need} spare (duplicate) ${tier.label} animals to fuse, and you have ${spare}. One copy of each species is always kept.`);
            for (let n = 0; n < need; n++) {
                const biggest = owned.filter((a) => user.zoo[a.id] > 1).sort((a, b) => user.zoo[b.id] - user.zoo[a.id])[0];
                user.zoo[biggest.id] -= 1;
            }
            const next = RARITIES[idx + 1];
            const pool = ANIMALS.filter((a) => a.rarity === next.id);
            if (!pool.length) return say("There are no Special pets yet, so there is nothing to fuse into. Your animals were not used.");
            const got = this.catchAnimal(user, pool[crypto.getRandomValues(new Uint32Array(1))[0] % pool.length]);
            const quests = this.questTick(user, "fuse", 1);
            await this.ctx.storage.put(userKey, user);
            return say(`\u{1F52E} ${username} fuses ${need} spare ${tier.label} animals... and gets a ${got.text}!${got.notes}\nTiers: ${this.zooTiersLine(user)}${quests}`);
        }

        const xp = user.zooXp || {};
        const row = (a) => {
            const lvl = this.petLevel(xp[a.id]);
            const st = this.petStats(a, lvl);
            const ab = abilityOf(a);
            const maxed = bossStatOf(a);
            return `L. ${lvl} ${a.emoji} ${a.name} - HP ${st.hp} ATK ${st.atk} DEF ${st.def}${ab ? ` [${ABILITIES[ab].name}]` : ""}${maxed ? ` (+${BOSS_BONUS[maxed] * (a.rarity === "huge" ? 2 : 1)} ${BOSS_STAT_LABEL[maxed]})` : ""}`;
        };

        if (name === "team") {
            const sub = (args.split(/\s+/)[0] || "").toLowerCase();
            if (sub === "add" || sub === "remove" || sub === "swap") {
                const rest = args.slice(sub.length).trim();
                const findOwned = (word) => ANIMALS.find((a) => a.name.toLowerCase() === String(word || "").trim().toLowerCase() && user.zoo[a.id]);
                const ids = this.zooTeam(user).map((a) => a.id);
                if (sub === "add") {
                    const animal = findOwned(rest);
                    if (!animal) return say(`You don't own "${rest.slice(0, 30)}". Use a name from /inventory.`);
                    if (ids.includes(animal.id)) return say(`${animal.name} is already on your team.`);
                    if (ids.length >= TEAM_SIZE) return say(`Your team is full (${TEAM_SIZE}). Swap someone out with /team swap Old | New, or /team remove Name.`);
                    ids.push(animal.id);
                } else if (sub === "remove") {
                    const animal = findOwned(rest);
                    if (!animal || !ids.includes(animal.id)) return say(`"${rest.slice(0, 30)}" is not on your team.`);
                    if (ids.length === 1) return say("A team needs at least one animal. Add another first, or use /team swap.");
                    ids.splice(ids.indexOf(animal.id), 1);
                } else {
                    const [oldWord, newWord] = rest.split(/[|,]/);
                    const out = findOwned(oldWord);
                    const incoming = findOwned(newWord);
                    if (!out || !ids.includes(out.id)) return say("Say who leaves and who joins: /team swap Fox | Gem Lion (the first must be on your team).");
                    if (!incoming) return say(`You don't own "${String(newWord || "").trim().slice(0, 30)}".`);
                    if (ids.includes(incoming.id)) return say(`${incoming.name} is already on your team.`);
                    ids[ids.indexOf(out.id)] = incoming.id;
                }
                user.team = ids;
                await this.ctx.storage.put(userKey, user);
            } else if (args) {
                const picked = [];
                for (const word of args.split(/[,|]/).map((w) => w.trim().toLowerCase()).filter(Boolean)) {
                    const found = ANIMALS.find((a) => a.name.toLowerCase() === word);
                    if (!found || !user.zoo[found.id]) return say(`You don't own "${word.slice(0, 30)}". Use names from /inventory, like /team Fox, Gem Lion, Tiger`);
                    if (!picked.includes(found.id)) picked.push(found.id);
                }
                if (!picked.length) return say("Pick up to 3 animals, like /team Fox, Gem Lion, Tiger");
                user.team = picked.slice(0, TEAM_SIZE);
                await this.ctx.storage.put(userKey, user);
            }
            const team = this.zooTeam(user);
            if (!team.length) return say("You don't have any animals yet. Use /hunt first!");
            return say(`\u{1F43E} ${username}'s team\n${team.map(row).join("\n")}\nChange it with /team Fox, Gem Lion, Tiger. Fight with /battle or /battle @user.`);
        }

        if (name === "battle") {
            const now = Date.now();
            if (now - (this.gameLast.get(lower) || 0) < GAME_COOLDOWN_MS) return;
            this.gameLast.set(lower, now);
            const team = this.zooTeam(user);
            if (!team.length) return say("You need at least one animal to fight. Use /hunt first!");
            user.zooXp = xp;
            const pg = activeGem(user.gems, "power");
            const sg = activeGem(user.gems, "shield");
            const xg = activeGem(user.gems, "xp");
            const mine = team.map((a) => this.makeUnit(a, this.petLevel(xp[a.id]), 0, pg ? 1 + pg.value / 100 : 1, sg ? 1 + sg.value / 100 : 1));

            let foes;
            let foeLabel = "Wild team";
            let intro = `${username} goes into battle!`;
            const who = args.replace(/^@/, "").trim();
            if (who) {
                const oppKey = `u:${who.toLowerCase()}`;
                if (oppKey === userKey) return say("You can't fight yourself.");
                const opp = await this.ctx.storage.get(oppKey);
                if (!opp) return say("I don't know that user.");
                const oppTeam = this.zooTeam(opp);
                if (!oppTeam.length) return say(`${opp.username} has no animals yet.`);
                foes = oppTeam.map((a) => this.makeUnit(a, this.petLevel((opp.zooXp || {})[a.id]), 1));
                foeLabel = `${opp.username}'s team`;
                intro = `${username} goes into battle against ${opp.username}!`;
            } else {
                foes = this.wildTeam(mine);
            }

            const { turns, won, draw } = this.simulate(mine, foes);
            const foeAvg = Math.round(foes.reduce((n, u) => n + u.lvl, 0) / foes.length);
            let gain = won ? (who ? 60 : 50 + 8 * foeAvg) : 15;
            if (xg) gain = Math.round(gain * (1 + xg.value / 100));
            // fighting players pays xp only for the first few fights a day (so two accounts cannot farm each other)
            let pvpNote = "";
            if (who) {
                const day = taskDay();
                const pv = user.pvpDay?.day === day ? user.pvpDay : { day, fights: 0 };
                pv.fights += 1;
                user.pvpDay = pv;
                if (pv.fights > PVP_XP_DAILY) {
                    gain = 0;
                    pvpNote = ` (no more xp from player fights today, the limit is ${PVP_XP_DAILY})`;
                }
            }
            const ups = [];
            for (const u of mine) {
                const before = u.lvl;
                xp[u.a.id] = Math.min(MAX_PET_XP, (xp[u.a.id] || 0) + gain);
                const after = this.petLevel(xp[u.a.id]);
                if (after > before) ups.push(`${u.a.name} is now level ${after}!`);
            }
            if (won) user.zooWins = (user.zooWins || 0) + 1;
            else if (!draw) user.zooLosses = (user.zooLosses || 0) + 1;
            const quests = won ? this.questTick(user, "win", 1) : "";
            const used = [pg, sg, xg].filter(Boolean);
            for (const g of used) user.gems[g.key] -= 1;
            await this.ctx.storage.put(userKey, user);
            const show = (u) => `L. ${u.lvl} ${u.a.emoji} ${u.a.name}${u.ab ? ` [${ABILITIES[u.ab].name}]` : ""} ${u.hp}/${u.max} HP`;
            const result = won ? `You won in ${turns} turns!` : draw ? `Nobody won in ${MAX_TURNS} turns, it's a draw.` : `You lost in ${turns} turns!`;
            const gemNote = used.length ? ` (${used.map((g) => `${RARITIES[g.tier].label} ${GEMS[g.key.split("_")[0]].name}: ${user.gems[g.key]} left`).join(", ")})` : "";
            return say(`⚔️ ${intro}\n${username}'s team\n${mine.map(show).join("\n")}\n${foeLabel}\n${foes.map(show).join("\n")}\n${result} | +${gain} xp${pvpNote}${gemNote}${quests}${ups.length ? "\n⬆️ " + ups.join(" ") : ""}`);
        }

        if (name === "boss") {
            const { key: bossKey, boss, def, animal, ends } = await this.zooBoss();
            const left = Math.max(0, ends - Date.now());
            const timeLeft = `${Math.floor(left / 3600000)}h ${Math.floor((left % 3600000) / 60000)}m`;
            const sub = args.toLowerCase().trim();
            const bar = (hp, max) => {
                const filled = Math.round((10 * hp) / max);
                return `${"█".repeat(filled)}${"░".repeat(10 - filled)} ${Math.ceil((100 * hp) / max)}%`;
            };
            const ranking = Object.entries(boss.damage).sort((a, b) => b[1] - a[1]);
            const ab = abilityOf(animal);
            if (sub !== "attack" && sub !== "fight") {
                const top = ranking.slice(0, 5).map(([who, dmg], i) => `${i + 1}. ${boss.names[who] || who} - ${dmg} damage`);
                return say(
                    `\u{1F479} Boss: ${animal.emoji} ${def.title}${ab ? ` [${ABILITIES[ab].name}]` : ""}\n${boss.dead ? "DEFEATED! The next boss arrives in " + timeLeft : `HP ${boss.hp}/${boss.max} ${bar(boss.hp, boss.max)}\nIt leaves in ${timeLeft}`}\nYour damage: ${boss.damage[lower] || 0} (${boss.hits[lower] || 0} attacks)${top.length ? "\nTop fighters:\n" + top.join("\n") : ""}\nEveryone fights the same boss: use /boss attack every ${ZOO_BOSS_COOLDOWN_MS / 60000} minutes. Beat it for coins and gems.`,
                );
            }
            if (boss.dead) return say(`${def.title} is already defeated! The next boss arrives in ${timeLeft}.`);
            const wait = (boss.last[lower] || 0) + ZOO_BOSS_COOLDOWN_MS - Date.now();
            if (wait > 0) return say(`Your animals are resting. Attack again in ${Math.ceil(wait / 1000)}s.`);
            const team = this.zooTeam(user);
            if (!team.length) return say("You need at least one animal to fight. Use /hunt first!");
            user.zooXp = xp;
            const pg = activeGem(user.gems, "power");
            const sg = activeGem(user.gems, "shield");
            const xg = activeGem(user.gems, "xp");
            const mine = team.map((a) => this.makeUnit(a, this.petLevel(xp[a.id]), 0, pg ? 1 + pg.value / 100 : 1, sg ? 1 + sg.value / 100 : 1));
            const bossUnit = { a: animal, lvl: MAX_PET_LEVEL, side: 1, ab, hp: boss.hp, max: boss.max, atk: def.atk, def: def.def, stunned: false, burn: 0 };
            this.simulate(mine, [bossUnit]);
            const dealt = Math.min(Math.max(0, boss.hp - Math.max(0, bossUnit.hp)), Math.floor(boss.max * BOSS_ATTACK_CAP));
            boss.hp = boss.hp - dealt;
            boss.damage[lower] = (boss.damage[lower] || 0) + dealt;
            boss.hits[lower] = (boss.hits[lower] || 0) + 1;
            boss.last[lower] = Date.now();
            boss.names[lower] = username;

            const gain = Math.round(25 * (xg ? 1 + xg.value / 100 : 1));
            const ups = [];
            for (const u of mine) {
                const before = u.lvl;
                xp[u.a.id] = Math.min(MAX_PET_XP, (xp[u.a.id] || 0) + gain);
                const after = this.petLevel(xp[u.a.id]);
                if (after > before) ups.push(`${u.a.name} is now level ${after}!`);
            }
            const used = [pg, sg, xg].filter(Boolean);
            for (const g of used) user.gems[g.key] -= 1;

            let finale = "";
            if (boss.hp <= 0) {
                boss.dead = true;
                const everyone = Object.entries(boss.damage).sort((a, b) => b[1] - a[1]);
                const total = everyone.reduce((n, [, v]) => n + v, 0) || 1;
                const lines = [];
                for (let i = 0; i < everyone.length; i++) {
                    const [who, dmg] = everyone[i];
                    const receiver = who === lower ? user : await this.ctx.storage.get(`u:${who}`);
                    if (!receiver) continue;
                    const coins = 100 + Math.round((600 * dmg) / total) + (who === lower ? 200 : 0);
                    receiver.zooCoins = (receiver.zooCoins || 0) + coins;
                    receiver.gems = receiver.gems || {};
                    receiver.items = receiver.items || {};
                    let extra = "";
                    const candy = i === 0 ? 3 : i < 3 ? 1 : 0;
                    const food = i === 0 ? 10 : i < 3 ? 5 : 2;
                    receiver.items.candy = (receiver.items.candy || 0) + candy;
                    receiver.items.food = (receiver.items.food || 0) + food;
                    const bossPet = this.bossPetDrop(receiver, i, animal);
                    if (i === 0) {
                        receiver.gems.luck_epic = (receiver.gems.luck_epic || 0) + GEMS.luck.uses[3];
                        const pets = specialPets();
                        extra = ` + ${gemIcon("luck", 3)} Epic Luck Gem`;
                        if (pets.length) {
                            const prize = this.catchAnimal(receiver, pets[Math.floor(Math.random() * pets.length)]);
                            extra += ` + ${prize.text}!${prize.notes}`;
                        } else {
                            receiver.zooCoins += 500;
                            extra += " + 500 bonus coins";
                        }
                    } else if (i < 3) {
                        receiver.gems.hunting_rare = (receiver.gems.hunting_rare || 0) + GEMS.hunting.uses[2];
                        extra = ` + ${gemIcon("hunting", 2)} Rare Hunting Gem`;
                    }
                    if (who !== lower) await this.ctx.storage.put(`u:${who}`, receiver);
                    extra += ` + ${food} \u00D7 ${ZOO_ITEMS.food.icon}${candy ? ` + ${candy} \u00D7 ${ZOO_ITEMS.candy.icon}` : ""}${bossPet}`;
                    if (i < 3) lines.push(`${i + 1}. ${boss.names[who] || who} - ${dmg} damage: +${coins} coins${extra}`);
                }
                finale = `\n\u{1F3C6} ${def.title} is DEFEATED by ${username}'s final blow (+200 coins)! Everyone who fought got coins:\n${lines.join("\n")}`;
            }
            const quests = this.questTick(user, "boss", 1);
            await this.ctx.storage.put(bossKey, boss);
            await this.ctx.storage.put(userKey, user);
            const show = (u) => `L. ${u.lvl} ${u.a.emoji} ${u.a.name}${u.ab ? ` [${ABILITIES[u.ab].name}]` : ""} ${u.hp}/${u.max} HP`;
            const gemNote = used.length ? ` (${used.map((g) => `${RARITIES[g.tier].label} ${GEMS[g.key.split("_")[0]].name}: ${user.gems[g.key]} left`).join(", ")})` : "";
            return say(
                `\u{1F479} ${username} attacks ${animal.emoji} ${def.title}!\n${mine.map(show).join("\n")}\nYou dealt ${dealt} damage! Boss HP ${boss.hp}/${boss.max} ${bar(boss.hp, boss.max)} | +${gain} xp${gemNote}${ups.length ? "\n⬆️ " + ups.join(" ") : ""}${finale}${quests}`,
            );
        }
    }

    /** The boss of the current 6 hour slot (created the first time somebody looks). */
    async zooBoss() {
        const slot = Math.floor(Date.now() / ZOO_BOSS_MS);
        const key = `zb:${slot}`;
        let boss = await this.ctx.storage.get(key);
        if (!boss) {
            const roster = this.bossRoster();
            const pick = roster.length ? roster[slot % roster.length] : null;
            boss = { slot, petId: pick ? pick.id : null, def: slot % ZOO_BOSSES.length, hp: WORLD_BOSS_HP, max: WORLD_BOSS_HP, damage: {}, hits: {}, last: {}, names: {}, dead: false };
            await this.ctx.storage.put(key, boss);
            await this.ctx.storage.delete(`zb:${slot - 2}`);
        }
        return { key, boss, ...this.resolveBoss(boss), ends: (slot + 1) * ZOO_BOSS_MS };
    }

    /** Every Boss pet (the built-in ones and the ones staff added) can be the boss of an hour. */
    bossRoster() {
        return ANIMALS.filter((a) => a.rarity === "boss").map((a) => ({ id: a.id, animal: a, title: a.name, atk: a.bossAtk || 90, def: a.bossDef || 35 }));
    }

    /** Which boss a saved boss is: a Boss pet, or one of the old fixed bosses from before Boss pets existed. */
    resolveBoss(boss) {
        const pet = boss.petId ? this.bossRoster().find((b) => b.id === boss.petId) : null;
        if (pet) return { def: { title: pet.title, atk: pet.atk, def: pet.def }, animal: pet.animal };
        const old = ZOO_BOSSES[boss.def] || ZOO_BOSSES[0];
        return { def: old, animal: ANIMALS.find((a) => a.id === old.animal) };
    }

    /** Leaderboards, cached for 30 seconds. */
    async zooBoard() {
        if (!this.zooBoardCache || Date.now() - this.zooBoardCache.time > 30000) {
            const rows = [];
            for (const { u } of await this.userScan()) {
                const zoo = u.zoo || {};
                const owned = ANIMALS.filter((a) => zoo[a.id]);
                if (!owned.length && !u.zooWins) continue;
                rows.push({ name: u.username, species: owned.length, score: owned.reduce((n, a) => n + COIN_VALUE[a.rarity], 0), wins: u.zooWins || 0 });
            }
            this.zooBoardCache = { time: Date.now(), rows };
        }
        const top = (key) => this.zooBoardCache.rows.slice().filter((r) => r[key] > 0).sort((a, b) => b[key] - a[key] || b.species - a.species).slice(0, 10);
        return { species: top("species"), score: top("score"), wins: top("wins") };
    }

    // ---------- guilds ----------

    guildIdOf(name) {
        return String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    }

    /** The guild a player belongs to (and forgets it if the guild no longer exists). */
    async guildOfUser(user) {
        if (!user.guild) return null;
        const guild = await this.ctx.storage.get(`gd:${user.guild}`);
        if (!guild || !guild.members.some((m) => m.toLowerCase() === String(user.username).toLowerCase())) {
            user.guild = null;
            return null;
        }
        return guild;
    }

    async guildCreate(username, user, userKey, name, tag) {
        if (await this.guildOfUser(user)) return { error: "You are already in a guild. Leave it first with /guild leave." };
        if (Date.now() - (user.created || 0) < GIFT_MIN_AGE_MS) return { error: "New accounts can start a guild after 10 minutes." };
        const clean = String(name || "").replace(/\s+/g, " ").trim();
        if (!/^[A-Za-z0-9][A-Za-z0-9 '-]{2,19}$/.test(clean)) return { error: "A guild name is 3 to 20 letters, numbers or spaces." };
        const id = this.guildIdOf(clean);
        if (!id || (await this.ctx.storage.get(`gd:${id}`))) return { error: "That guild name is taken." };
        const shortTag = String(tag || clean.replace(/[^A-Za-z0-9]/g, "").slice(0, 3)).toUpperCase();
        if (!/^[A-Z0-9]{2,4}$/.test(shortTag)) return { error: "A guild tag is 2 to 4 letters or numbers." };
        if ((user.orbs || 0) < GUILD_COST) return { error: `Starting a guild costs ${GUILD_COST} orbs and you have ${user.orbs || 0}.` };
        this.addOrbs(user, -GUILD_COST, false);
        const guild = { id, name: clean, tag: shortTag, owner: username, members: [username], created: Date.now(), kills: 0 };
        user.guild = id;
        await this.ctx.storage.put(`gd:${id}`, guild);
        await this.ctx.storage.put(userKey, user);
        return { ok: true, guild, text: `\u{1F6E1}️ ${username} founded the guild [${shortTag}] ${clean}! Others can join with /guild join ${clean}. Balance: ${user.orbs}` };
    }

    async guildJoin(username, user, userKey, name) {
        if (await this.guildOfUser(user)) return { error: "You are already in a guild. Leave it first with /guild leave." };
        const guild = await this.ctx.storage.get(`gd:${this.guildIdOf(name)}`);
        if (!guild) return { error: `There is no guild called "${String(name || "").slice(0, 30)}". See /guild list.` };
        if (guild.members.length >= GUILD_MAX_MEMBERS) return { error: `${guild.name} is full (${GUILD_MAX_MEMBERS} members).` };
        guild.members.push(username);
        user.guild = guild.id;
        await this.ctx.storage.put(`gd:${guild.id}`, guild);
        await this.ctx.storage.put(userKey, user);
        return { ok: true, guild, text: `\u{1F6E1}️ ${username} joined [${guild.tag}] ${guild.name}! It now has ${guild.members.length} member${guild.members.length > 1 ? "s" : ""}.` };
    }

    /** Leaves the guild (the owner passes it on, or it closes when nobody is left). */
    async guildLeave(username, user, userKey) {
        const guild = await this.guildOfUser(user);
        if (!guild) return { error: "You are not in a guild." };
        guild.members = guild.members.filter((m) => m.toLowerCase() !== username.toLowerCase());
        user.guild = null;
        let text = `${username} left [${guild.tag}] ${guild.name}.`;
        if (!guild.members.length) {
            await this.ctx.storage.delete(`gd:${guild.id}`);
            text += " Nobody was left, so the guild closed.";
        } else {
            if (guild.owner.toLowerCase() === username.toLowerCase()) {
                guild.owner = guild.members[0];
                text += ` ${guild.owner} is the new owner.`;
            }
            await this.ctx.storage.put(`gd:${guild.id}`, guild);
        }
        await this.ctx.storage.put(userKey, user);
        return { ok: true, text };
    }

    async guildKick(username, user, who) {
        const guild = await this.guildOfUser(user);
        if (!guild) return { error: "You are not in a guild." };
        if (guild.owner.toLowerCase() !== username.toLowerCase()) return { error: "Only the guild owner can kick members." };
        const target = String(who || "").replace(/^@/, "").toLowerCase();
        const member = guild.members.find((m) => m.toLowerCase() === target);
        if (!member || member.toLowerCase() === username.toLowerCase()) return { error: "Name a member of your guild (not yourself): /guild kick @user" };
        guild.members = guild.members.filter((m) => m !== member);
        await this.ctx.storage.put(`gd:${guild.id}`, guild);
        const memberKey = `u:${target}`;
        const kicked = await this.ctx.storage.get(memberKey);
        if (kicked) {
            kicked.guild = null;
            await this.ctx.storage.put(memberKey, kicked);
        }
        return { ok: true, text: `${member} was kicked from [${guild.tag}] ${guild.name}.` };
    }

    async guildDisband(username, user, userKey) {
        const guild = await this.guildOfUser(user);
        if (!guild) return { error: "You are not in a guild." };
        if (guild.owner.toLowerCase() !== username.toLowerCase()) return { error: "Only the guild owner can disband it." };
        for (const member of guild.members) {
            const memberKey = `u:${member.toLowerCase()}`;
            const record = member.toLowerCase() === username.toLowerCase() ? user : await this.ctx.storage.get(memberKey);
            if (record) {
                record.guild = null;
                if (record !== user) await this.ctx.storage.put(memberKey, record);
            }
        }
        await this.ctx.storage.delete(`gd:${guild.id}`);
        await this.ctx.storage.put(userKey, user);
        return { ok: true, text: `[${guild.tag}] ${guild.name} was disbanded.` };
    }

    /** The guild boss of the current hour: a Boss pet with 500,000 HP, and a new one every hour. */
    async guildBossFor(guild) {
        const slot = Math.floor(Date.now() / GUILD_BOSS_MS);
        const key = `gb:${slot}:${guild.id}`;
        let boss = await this.ctx.storage.get(key);
        if (!boss) {
            const roster = this.bossRoster();
            const pick = roster.length ? roster[(slot + 3) % roster.length] : null;
            const max = GUILD_BOSS_BASE_HP + GUILD_BOSS_HP_PER_MEMBER * guild.members.length;
            boss = { slot, petId: pick ? pick.id : null, def: (slot + 3) % ZOO_BOSSES.length, hp: max, max, damage: {}, hits: {}, last: {}, names: {}, dead: false };
            await this.ctx.storage.put(key, boss);
            await this.ctx.storage.delete(`gb:${slot - 2}:${guild.id}`);
        }
        return { key, boss, ...this.resolveBoss(boss), ends: (slot + 1) * GUILD_BOSS_MS };
    }

    /** Pays orbs to bring back the guild boss after it was defeated: a new boss with full HP, even though the hour is not over. */
    async guildReset(username, user, userKey) {
        const guild = await this.guildOfUser(user);
        if (!guild) return { error: "You are not in a guild." };
        const { key, boss, def } = await this.guildBossFor(guild);
        const resets = boss.resets || 0;
        if (!boss.dead) return { error: `${def.title} is still alive. A guild boss can be reset after it has been defeated.` };
        if (resets >= GUILD_BOSS_MAX_RESETS) return { error: `This guild already reset its boss ${GUILD_BOSS_MAX_RESETS} times this hour. A new boss comes with the next hour.` };
        if ((user.zooCoins || 0) < GUILD_RESET_COST) return { error: `Resetting the guild boss costs ${GUILD_RESET_COST} coins and you have ${user.zooCoins || 0}.` };
        const roster = this.bossRoster();
        const next = roster.length ? roster[(boss.slot + 3 + resets + 1) % roster.length] : null;
        user.zooCoins -= GUILD_RESET_COST;
        const fresh = { slot: boss.slot, petId: next ? next.id : boss.petId, def: boss.def, hp: boss.max, max: boss.max, damage: {}, hits: {}, last: {}, names: {}, dead: false, resets: resets + 1 };
        await this.ctx.storage.put(key, fresh);
        await this.ctx.storage.put(userKey, user);
        const title = next ? next.title : def.title;
        return {
            ok: true,
            text: `\u{1F504} ${username} paid ${GUILD_RESET_COST} coins and [${guild.tag}] ${guild.name} faces a new guild boss: ${next ? next.animal.emoji : ""} ${title} with ${fresh.max} HP! (${fresh.resets}/${GUILD_BOSS_MAX_RESETS} resets this hour) Coins left: ${user.zooCoins}`,
        };
    }

    /** Staff: gives every guild a fresh boss with full HP (the next Boss pet in line), whatever state the old one was in. */
    async guildResetAll() {
        const slot = Math.floor(Date.now() / GUILD_BOSS_MS);
        const roster = this.bossRoster();
        let count = 0;
        for (const [, guild] of await this.ctx.storage.list({ prefix: "gd:" })) {
            const key = `gb:${slot}:${guild.id}`;
            const old = await this.ctx.storage.get(key);
            if (!old) continue; // nobody looked at this guild's boss yet, so it is fresh already
            const next = roster.length ? roster[(slot + 3 + (old.resets || 0) + 1) % roster.length] : null;
            await this.ctx.storage.put(key, { slot, petId: next ? next.id : old.petId, def: old.def, hp: old.max, max: old.max, damage: {}, hits: {}, last: {}, names: {}, dead: false, resets: old.resets || 0 });
            count += 1;
        }
        return count;
    }

    /** One fight of your team against a boss that has `hp` of `max` left. */
    fightBoss(user, animal, def, hp, max) {
        const xp = (user.zooXp = user.zooXp || {});
        const team = this.zooTeam(user);
        const pg = activeGem(user.gems, "power");
        const sg = activeGem(user.gems, "shield");
        const xg = activeGem(user.gems, "xp");
        const mine = team.map((a) => this.makeUnit(a, this.petLevel(xp[a.id]), 0, pg ? 1 + pg.value / 100 : 1, sg ? 1 + sg.value / 100 : 1));
        const unit = { a: animal, lvl: MAX_PET_LEVEL, side: 1, ab: abilityOf(animal), hp, max, atk: def.atk, def: def.def, stunned: false, burn: 0 };
        this.simulate(mine, [unit]);
        const gain = Math.round(25 * (xg ? 1 + xg.value / 100 : 1));
        const ups = [];
        for (const u of mine) {
            const before = u.lvl;
            xp[u.a.id] = Math.min(MAX_PET_XP, (xp[u.a.id] || 0) + gain);
            const after = this.petLevel(xp[u.a.id]);
            if (after > before) ups.push(`${u.a.name} is now level ${after}!`);
        }
        const used = [pg, sg, xg].filter(Boolean);
        for (const g of used) user.gems[g.key] -= 1;
        const dealt = Math.min(Math.max(0, hp - Math.max(0, unit.hp)), Math.floor(max * BOSS_ATTACK_CAP));
        return { mine, dealt, hpAfter: hp - dealt, gain, ups, used };
    }

    /** A guild member attacks the boss of their guild. Returns { error } or { text, dealt, hpAfter, defeated }. */
    async guildAttack(username, user, userKey, announce = false) {
        const guild = await this.guildOfUser(user);
        if (!guild) return { error: "You are not in a guild. Join one with /guild join <name> or start one with /guild create <name>." };
        const { key, boss, def, animal, ends } = await this.guildBossFor(guild);
        const left = Math.max(0, ends - Date.now());
        const timeLeft = `${Math.floor(left / 60000)}m ${Math.floor((left % 60000) / 1000)}s`;
        if (boss.dead) return { error: `${def.title} is already defeated! The next guild boss arrives in ${timeLeft}.` };
        const lower = username.toLowerCase();
        const wait = (boss.last[lower] || 0) + ZOO_BOSS_COOLDOWN_MS - Date.now();
        if (wait > 0) return { error: `Your animals are resting. Attack again in ${Math.ceil(wait / 1000)}s.` };
        if (!this.zooTeam(user).length) return { error: "You need at least one animal to fight. Use /hunt first!" };

        const fight = this.fightBoss(user, animal, def, boss.hp, boss.max);
        boss.hp = fight.hpAfter;
        boss.damage[lower] = (boss.damage[lower] || 0) + fight.dealt;
        boss.hits[lower] = (boss.hits[lower] || 0) + 1;
        boss.last[lower] = Date.now();
        boss.names[lower] = username;

        let finale = "";
        let rewards = null;
        const defeated = boss.hp <= 0;
        if (defeated) {
            boss.dead = true;
            guild.kills = (guild.kills || 0) + 1;
            const everyone = Object.entries(boss.damage).sort((a, b) => b[1] - a[1]);
            const total = everyone.reduce((n, [, v]) => n + v, 0) || 1;
            const lines = [];
            rewards = [];
            for (let i = 0; i < everyone.length; i++) {
                const [who, dmg] = everyone[i];
                const receiver = who === lower ? user : await this.ctx.storage.get(`u:${who}`);
                if (!receiver) continue;
                // everybody who fought is paid by their share of the damage; the top two also get Level-Up Candy
                const coins = 300 + Math.round((1500 * dmg) / total);
                const food = 10;
                const candy = i === 0 ? 2 : i === 1 ? 1 : 0;
                receiver.zooCoins = (receiver.zooCoins || 0) + coins;
                receiver.items = receiver.items || {};
                receiver.items.food = (receiver.items.food || 0) + food;
                if (candy) receiver.items.candy = (receiver.items.candy || 0) + candy;
                const bossPet = this.bossPetDrop(receiver, i, animal);
                if (who !== lower) await this.ctx.storage.put(`u:${who}`, receiver);
                rewards.push({ name: boss.names[who] || who, damage: dmg, coins, food, candy, pet: bossPet ? animal.name : "" });
                lines.push(`${i + 1}. ${boss.names[who] || who} - ${dmg} damage: +${coins} coins + ${food} × ${ZOO_ITEMS.food.icon}${candy ? ` + ${candy} × ${ZOO_ITEMS.candy.icon}` : ""}${bossPet}`);
            }
            boss.rewards = rewards;
            finale = `\n\u{1F3C6} [${guild.tag}] ${guild.name} defeated ${def.title}! (guild boss kills: ${guild.kills})\n${lines.slice(0, 8).join("\n")}`;
            await this.ctx.storage.put(`gd:${guild.id}`, guild);
        }
        const quests = this.questTick(user, "boss", 1);
        await this.ctx.storage.put(key, boss);
        await this.ctx.storage.put(userKey, user);
        // a kill from the Zoo page is announced in #zoo too, so everybody sees the rewards
        if (defeated && announce) await this.botMessage("zoo", { text: finale.trim() }, { name: ZOO_NAME });
        const bar = (hp, max) => {
            const filled = Math.round((10 * hp) / max);
            return `${"█".repeat(filled)}${"░".repeat(10 - filled)} ${Math.ceil((100 * hp) / max)}%`;
        };
        const show = (u) => `L. ${u.lvl} ${u.a.emoji} ${u.a.name}${u.ab ? ` [${ABILITIES[u.ab].name}]` : ""} ${u.hp}/${u.max} HP`;
        const gemNote = fight.used.length ? ` (${fight.used.map((g) => `${RARITIES[g.tier].label} ${GEMS[g.key.split("_")[0]].name}: ${user.gems[g.key]} left`).join(", ")})` : "";
        return {
            ok: true,
            dealt: fight.dealt,
            hpAfter: boss.hp,
            defeated,
            rewards,
            mine: rewards ? rewards.find((r) => r.name.toLowerCase() === lower) || null : null,
            text: `\u{1F6E1}️ ${username} attacks the guild boss ${animal.emoji} ${def.title}!\n${fight.mine.map(show).join("\n")}\nYou dealt ${fight.dealt} damage! Boss HP ${boss.hp}/${boss.max} ${bar(boss.hp, boss.max)} | +${fight.gain} xp${gemNote}${fight.ups.length ? "\n⬆️ " + fight.ups.join(" ") : ""}${finale}${quests}`,
        };
    }

    /** Everything the guild tab on the Zoo page shows. */
    async guildPanel(user) {
        const guild = await this.guildOfUser(user);
        if (!guild) return null;
        const { boss, def, animal, ends } = await this.guildBossFor(guild);
        return {
            id: guild.id,
            name: guild.name,
            tag: guild.tag,
            owner: guild.owner,
            kills: guild.kills || 0,
            members: guild.members.map((name) => ({ name, damage: boss.damage[name.toLowerCase()] || 0, hits: boss.hits[name.toLowerCase()] || 0 })),
            max: GUILD_MAX_MEMBERS,
            boss: { title: def.title, emoji: animal.emoji.slice(1, -1), ability: abilityOf(animal), hp: boss.hp, max: boss.max, dead: boss.dead, ends },
            rewards: boss.dead ? boss.rewards || null : null,
            resets: boss.resets || 0,
            reset: { cost: GUILD_RESET_COST, max: GUILD_BOSS_MAX_RESETS },
        };
    }

    /** The guilds with the most boss kills. */
    async guildList(limit = 10) {
        if (!this.guildListCache || Date.now() - this.guildListCache.time > 15 * 1000) {
            const rows = [];
            for (const [, g] of await this.ctx.storage.list({ prefix: "gd:" })) rows.push({ id: g.id, name: g.name, tag: g.tag, members: g.members.length, kills: g.kills || 0, owner: g.owner });
            this.guildListCache = { time: Date.now(), rows: rows.sort((a, b) => b.kills - a.kills || b.members - a.members) };
        }
        return this.guildListCache.rows.slice(0, limit);
    }

    /** The custom emoji names of the Boss pets, so the chat can make them burn. */
    async bossPetEmoji() {
        await this.loadSpecials();
        return json({ emojis: ANIMALS.filter((a) => a.rarity === "boss" && a.emoji.startsWith(":")).map((a) => a.emoji.slice(1, -1)) });
    }

    // ---------- guild gifting ----------

    /** A guild member gives coins, Pet Food or Level-Up Candy to another member (with daily limits). */
    async guildGift(username, user, userKey, to, kind, amount) {
        const guild = await this.guildOfUser(user);
        if (!guild) return { error: "You are not in a guild." };
        const target = String(to || "").replace(/^@/, "").toLowerCase();
        const member = guild.members.find((m) => m.toLowerCase() === target);
        if (!member) return { error: "Name a member of your guild: /guild gift @user coins 50" };
        if (member.toLowerCase() === username.toLowerCase()) return { error: "You can't gift yourself." };
        const word = String(kind || "").toLowerCase();
        const key = word === "pet" || word === "petfood" ? "food" : word;
        if (!GUILD_GIFT_LIMITS[key]) return { error: `You can gift: ${Object.keys(GUILD_GIFT_LIMITS).join(", ")}. Example: /guild gift @user coins 50` };
        const count = Math.round(Number(amount));
        if (!(count >= 1)) return { error: "Say how many, like /guild gift @user food 5" };
        const today = taskDay();
        const log = user.giftLog?.day === today ? user.giftLog : { day: today, coins: 0, food: 0, candy: 0 };
        if (log[key] + count > GUILD_GIFT_LIMITS[key]) {
            return { error: `You can gift ${GUILD_GIFT_LIMITS[key]} ${key} a day to guild mates (${Math.max(0, GUILD_GIFT_LIMITS[key] - log[key])} left today).` };
        }
        const have = key === "coins" ? user.zooCoins || 0 : user.items?.[key] || 0;
        if (have < count) return { error: `You only have ${have} ${key}.` };
        const receiverKey = `u:${target}`;
        const receiver = await this.ctx.storage.get(receiverKey);
        if (!receiver) return { error: "That member could not be found." };
        if (key === "coins") {
            user.zooCoins = have - count;
            receiver.zooCoins = (receiver.zooCoins || 0) + count;
        } else {
            user.items = user.items || {};
            user.items[key] = have - count;
            receiver.items = receiver.items || {};
            receiver.items[key] = (receiver.items[key] || 0) + count;
        }
        log[key] += count;
        user.giftLog = log;
        const quests = this.questTick(user, "gift", 1);
        await this.ctx.storage.put({ [userKey]: user, [receiverKey]: receiver });
        const what = key === "coins" ? "\u{1FA99} coins" : `${ZOO_ITEMS[key].icon} ${ZOO_ITEMS[key].name}`;
        return { ok: true, text: `\u{1F381} ${username} gifted ${count} × ${what} to ${member}!${quests}` };
    }

    // ---------- ranked PvP ----------

    seasonKey() {
        return new Date().toISOString().slice(0, 7);
    }

    rankTier(rating) {
        return [...RANK_TIERS].reverse().find((t) => rating >= t.min) || RANK_TIERS[0];
    }

    /** Your ranked record for this season. A new month soft-resets the rating and pays the old season's reward. */
    rankedOf(user) {
        const season = this.seasonKey();
        let r = user.ranked;
        let reward = null;
        if (!r) r = user.ranked = { season, rating: RANK_START, wins: 0, losses: 0, peak: RANK_START };
        if (r.season !== season) {
            const tier = this.rankTier(r.rating);
            if (r.wins + r.losses > 0 && tier.reward > 0) {
                user.zooCoins = (user.zooCoins || 0) + tier.reward;
                reward = { season: r.season, tier, coins: tier.reward };
            }
            r = user.ranked = { season, rating: Math.round(RANK_START + (r.rating - RANK_START) / 2), wins: 0, losses: 0, peak: RANK_START };
        }
        return { r, reward };
    }

    /** Players who can be fought on the ladder (a team and some animals), cached for a minute. */
    async rankedPool() {
        if (!this.rankedCache || Date.now() - this.rankedCache.time > 60 * 1000) {
            const rows = [];
            for (const { key, u } of await this.userScan()) {
                if (!u.username || !u.zoo || !ANIMALS.some((a) => u.zoo[a.id])) continue;
                rows.push({ key, name: u.username, rating: u.ranked?.season === this.seasonKey() ? u.ranked.rating : RANK_START });
            }
            this.rankedCache = { time: Date.now(), rows };
        }
        return this.rankedCache.rows;
    }

    async rankedTop(limit = 10) {
        const season = this.seasonKey();
        const rows = [];
        for (const { u } of await this.userScan()) {
            if (u.ranked?.season === season && u.ranked.wins + u.ranked.losses > 0) {
                rows.push({ name: u.username, rating: u.ranked.rating, wins: u.ranked.wins, losses: u.ranked.losses, tier: this.rankTier(u.ranked.rating).name });
            }
        }
        return rows.sort((a, b) => b.rating - a.rating).slice(0, limit);
    }

    /** A ranked fight against a player near your rating. Gems do not count in ranked. Returns { error } or { text, ... }. */
    async rankedFight(username, user, userKey) {
        const lower = username.toLowerCase();
        const now = Date.now();
        if (now - (this.rankedLast.get(lower) || 0) < RANKED_COOLDOWN_MS) {
            return { error: `Your animals are resting. Ranked again in ${Math.ceil((RANKED_COOLDOWN_MS - (now - this.rankedLast.get(lower))) / 1000)}s.` };
        }
        const team = this.zooTeam(user);
        if (!team.length) return { error: "You need at least one animal on your team. Use /hunt first!" };
        const { r, reward } = this.rankedOf(user);
        const today = taskDay();
        const rd = user.rankedDay?.day === today ? user.rankedDay : { day: today, fights: 0, opp: {} };
        if (rd.fights >= RANKED_DAILY_LIMIT) return { error: `You already played ${RANKED_DAILY_LIMIT} ranked fights today. Come back tomorrow!` };
        const everyone = (await this.rankedPool()).filter((p) => p.key !== userKey);
        if (!everyone.length) return { error: "Nobody else has a zoo yet, so there is nobody to fight." };
        const pool = everyone.filter((p) => (rd.opp[p.key] || 0) < RANKED_SAME_OPPONENT);
        if (!pool.length) return { error: `You already fought every player ${RANKED_SAME_OPPONENT} times today. Try again tomorrow, or when new players join.` };
        // one of the five players closest to your rating
        const near = pool.slice().sort((a, b) => Math.abs(a.rating - r.rating) - Math.abs(b.rating - r.rating)).slice(0, 5);
        const pick = near[Math.floor(Math.random() * near.length)];
        const opponent = await this.ctx.storage.get(pick.key);
        if (!opponent) return { error: "Your opponent left. Try again." };
        const oppRank = this.rankedOf(opponent);
        const oppTeam = this.zooTeam(opponent);
        if (!oppTeam.length) return { error: "That opponent has no team. Try again." };
        this.rankedLast.set(lower, now);
        if (this.rankedLast.size > 2000) this.rankedLast.clear();

        const xp = (user.zooXp = user.zooXp || {});
        const mine = team.map((a) => this.makeUnit(a, this.petLevel(xp[a.id]), 0));
        const foes = oppTeam.map((a) => this.makeUnit(a, this.petLevel((opponent.zooXp || {})[a.id]), 1));
        const { turns, won, draw } = this.simulate(mine, foes);
        const score = won ? 1 : draw ? 0.5 : 0;
        const expected = 1 / (1 + 10 ** ((oppRank.r.rating - r.rating) / 400));
        const delta = Math.round(RANK_K * (score - expected));
        const before = r.rating;
        r.rating = Math.max(0, r.rating + delta);
        r.peak = Math.max(r.peak || 0, r.rating);
        oppRank.r.rating = Math.max(0, oppRank.r.rating - delta);
        if (won) {
            r.wins += 1;
            oppRank.r.losses += 1;
        } else if (!draw) {
            r.losses += 1;
            oppRank.r.wins += 1;
        }
        rd.fights += 1;
        rd.opp[pick.key] = (rd.opp[pick.key] || 0) + 1;
        user.rankedDay = rd;
        // only the first fights of the day give xp and coins (the rating always counts)
        const rewarded = rd.fights <= RANKED_REWARD_FIGHTS;
        const gain = rewarded ? (won ? 60 : 15) : 0;
        const coins = rewarded ? (won ? 15 : 3) : 0;
        const ups = [];
        for (const u of mine) {
            const level = u.lvl;
            xp[u.a.id] = Math.min(MAX_PET_XP, (xp[u.a.id] || 0) + gain);
            const after = this.petLevel(xp[u.a.id]);
            if (after > level) ups.push(`${u.a.name} is now level ${after}!`);
        }
        user.zooCoins = (user.zooCoins || 0) + coins;
        let quests = this.questTick(user, "ranked", 1);
        if (won) quests += this.questTick(user, "win", 1);
        await this.ctx.storage.put({ [userKey]: user, [pick.key]: opponent });
        const tierNow = this.rankTier(r.rating);
        const tierBefore = this.rankTier(before);
        const show = (u) => `L. ${u.lvl} ${u.a.emoji} ${u.a.name}${u.ab ? ` [${ABILITIES[u.ab].name}]` : ""} ${u.hp}/${u.max} HP`;
        const result = won ? `You won in ${turns} turns!` : draw ? "It's a draw." : `You lost in ${turns} turns!`;
        const moved = tierNow.name !== tierBefore.name ? ` ${tierNow.min > tierBefore.min ? "\u{1F4C8} Promoted to" : "\u{1F4C9} Dropped to"} ${tierNow.icon} ${tierNow.name}!` : "";
        const line = `${result} Rating ${before} → ${r.rating} (${delta >= 0 ? "+" : ""}${delta}) ${tierNow.icon} ${tierNow.name} | +${gain} xp, +${coins} coins${rewarded ? "" : ` (no more ranked xp or coins today, after ${RANKED_REWARD_FIGHTS} fights)`}${quests}`;
        return {
            ok: true,
            won,
            delta,
            rating: r.rating,
            line,
            text: `\u{1F3C5} Ranked: ${username} (${tierBefore.icon} ${before}) vs ${opponent.username} (${this.rankTier(oppRank.r.rating + delta).icon} ${oppRank.r.rating + delta})\n${username}'s team\n${mine.map(show).join("\n")}\n${opponent.username}'s team\n${foes.map(show).join("\n")}\n${line}${moved}${ups.length ? "\n⬆️ " + ups.join(" ") : ""}${reward ? `\n\u{1F381} Season ${reward.season} reward: ${reward.tier.icon} ${reward.tier.name} paid ${reward.coins} coins!` : ""}`,
        };
    }

    /** What the Ranked tab shows. */
    async rankedPanel(user) {
        const { r } = this.rankedOf(user);
        const tier = this.rankTier(r.rating);
        const next = RANK_TIERS.find((t) => t.min > r.rating);
        return {
            season: r.season,
            rating: r.rating,
            peak: r.peak || r.rating,
            wins: r.wins,
            losses: r.losses,
            tier: { name: tier.name, icon: tier.icon, reward: tier.reward },
            next: next ? { name: next.name, icon: next.icon, need: next.min - r.rating } : null,
            tiers: RANK_TIERS,
            top: await this.rankedTop(),
        };
    }

    /** Boss-tier pets only drop from boss kills: 5% for the top damager, 3% for the second, 1% for the third. */
    bossPetDrop(receiver, rank, bossPet) {
        const chance = BOSS_PET_CHANCES[rank];
        const pets = ANIMALS.filter((a) => a.rarity === "boss");
        if (!chance || !pets.length || Math.random() >= chance) return "";
        // the boss you beat drops itself
        const prize = this.catchAnimal(receiver, bossPet && bossPet.rarity === "boss" ? bossPet : pets[Math.floor(Math.random() * pets.length)]);
        return ` + ${prize.text}!${prize.notes}`;
    }

    // ---------- daily quests ----------

    /** Makes sure today's three quests exist (the same ones all day for a player). Returns true when it created them. */
    ensureQuests(user) {
        const day = taskDay();
        if (user.quests?.day === day) return false;
        // a seeded shuffle, so the same player always gets the same quests on the same day
        let seed = 0;
        for (const ch of `${user.username}|${day}`) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
        const rand = () => {
            seed = (seed + 0x6d2b79f5) >>> 0;
            let t = seed;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        const pool = QUEST_POOL.filter((q) => q.id !== "gift" || user.guild);
        const list = [];
        while (list.length < 3 && pool.length) {
            const q = pool.splice(Math.floor(rand() * pool.length), 1)[0];
            list.push({ id: q.id, goal: q.goals[Math.floor(rand() * q.goals.length)], progress: 0, done: false });
        }
        user.quests = { day, list, bonusPaid: false };
        return true;
    }

    /** Counts progress on today's quests and pays the ones that are finished. Returns the chat lines to show (or ""). */
    questTick(user, kind, amount = 1) {
        this.ensureQuests(user);
        const lines = [];
        for (const quest of user.quests.list) {
            if (quest.done || quest.id !== kind) continue;
            quest.progress = Math.min(quest.goal, quest.progress + amount);
            if (quest.progress < quest.goal) continue;
            quest.done = true;
            const def = QUEST_POOL.find((q) => q.id === quest.id);
            const reward = def.reward(quest.goal);
            lines.push(`✅ Quest done: ${def.text(quest.goal)}! ${this.payQuest(user, reward)}`);
        }
        const q = user.quests;
        if (lines.length && q.list.every((x) => x.done) && !q.bonusPaid) {
            q.bonusPaid = true;
            lines.push(`\u{1F31F} All three daily quests done! ${this.payQuest(user, QUEST_BONUS)}`);
        }
        return lines.length ? `\n${lines.join("\n")}` : "";
    }

    payQuest(user, reward) {
        const parts = [];
        if (reward.coins) {
            user.zooCoins = (user.zooCoins || 0) + reward.coins;
            parts.push(`+${reward.coins} coins`);
        }
        if (reward.food) {
            user.items = user.items || {};
            user.items.food = (user.items.food || 0) + reward.food;
            parts.push(`+${reward.food} ${ZOO_ITEMS.food.icon}`);
        }
        if (reward.gem) {
            user.gems = user.gems || {};
            user.gems[reward.gem.key] = (user.gems[reward.gem.key] || 0) + reward.gem.uses;
            parts.push(`+${reward.gem.uses} uses of a ${reward.gem.label}`);
        }
        return parts.join(", ");
    }

    /** The quest list as the Zoo page and /quests show it. */
    questsOf(user) {
        this.ensureQuests(user);
        const describe = (reward) => [reward.coins ? `${reward.coins} coins` : "", reward.food ? `${reward.food} Pet Food` : "", reward.gem ? reward.gem.label : ""].filter(Boolean).join(" + ");
        return {
            list: user.quests.list.map((quest) => {
                const def = QUEST_POOL.find((q) => q.id === quest.id);
                return { id: quest.id, text: def.text(quest.goal), goal: quest.goal, progress: quest.progress, done: quest.done, reward: describe(def.reward(quest.goal)) };
            }),
            bonus: describe(QUEST_BONUS),
            bonusPaid: !!user.quests.bonusPaid,
        };
    }

    // ---------- speed: the player list is read once and reused for a short while ----------

    /** Every player record, cached for 30 seconds (the boards, the ranked pool and /best server all use it). */
    async userScan() {
        if (!this.userScanCache || Date.now() - this.userScanCache.time > 30 * 1000) {
            const rows = [];
            for (const [key, u] of await this.ctx.storage.list({ prefix: "u:" })) rows.push({ key, u });
            this.userScanCache = { time: Date.now(), rows };
        }
        return this.userScanCache.rows;
    }

    // ---------- zoo help ----------

    zooHelp(topic) {
        const t = String(topic || "").toLowerCase().trim();
        const topics = {
            pets: "\u{1F43E} Pets\nTiers from weakest: Common, Uncommon, Rare, Epic, Legendary, Gem, Crystal, then Special, Boss and Huge (hidden until you find one).\n/inventory shows what you own, /best your strongest. Duplicates: /sell (coins) or /fuse. /fuse huge A | B | C turns three different Gem, Crystal or Boss pets into a Huge one. Levels go up to 50.",
            fight: "⚔️ Fighting\n/team picks up to 3 fighters (/team add, remove, swap). /battle fights a wild team, /battle @user fights a player, /ranked has a rating and seasons (no gems there).\nAbilities: Crit, Burn, Dodge, Stun, Heal, Thorns, Shield, Lifesteal on Rare pets and above. Gems (/gems) boost hunts and fights.",
            guild: "\u{1F6E1}️ Guilds and bosses\n/guild create Name | TAG (200 orbs), /guild join Name. Every hour your guild gets a boss with 500,000 HP: /guild attack (every 2 minutes). /guild reset (1000 coins) brings it back after a win, /guild gift @user coins 50 shares with mates.\n/boss is the shared world boss.",
            items: "\u{1F36C} Items\n/items shows Pet Food (+150 xp) and Level-Up Candy (+1 level, 100 orbs). /feed Fox 3 and /candy Fox use them. /gems has hunting, heart, power, luck, xp and shield gems, bought with orbs or coins.",
        };
        if (topics[t]) return `${topics[t]}\nMore: /zoohelp, /quests`;
        return "\u{1F981} Welcome to the zoo!\n1. /hunt (1 orb) catches a random animal. /daily gives a free hunt and /autohunt hunts for you while you are away.\n2. /team picks your fighters. /battle fights, /ranked has seasons.\n3. Level up with /feed (Pet Food) and /candy (Level-Up Candy). The maximum is level 50.\n4. Collect: /inventory, /best, /sell, /fuse.\n5. Together: /guild (an hourly boss), /boss and /quests for daily goals.\nTopics: /zoohelp pets, fight, guild, items. The Zoo page on the site shows everything.";
    }

    /** What the Zoo page (and its buttons) need to know about one player. */
    zooMe(username, user, boss) {
        const xp = user.zooXp || {};
        const owned = ANIMALS.filter((a) => user.zoo?.[a.id]);
        return {
            username,
            orbs: user.orbs || 0,
            coins: user.zooCoins || 0,
            wins: user.zooWins || 0,
            losses: user.zooLosses || 0,
            streak: user.zooDaily?.streak || 0,
            dailyDone: user.zooDaily?.last === taskDay(),
            bossDamage: boss ? boss.damage[username.toLowerCase()] || 0 : 0,
            autohunt: user.autohunt?.left > 0 ? { left: user.autohunt.left, next: user.autohunt.last + AUTOHUNT_MS } : null,
            autohuntCaught: user.autohuntLog?.hunts || 0,
            zoo: user.zoo || {},
            levels: Object.fromEntries(owned.map((a) => [a.id, this.petLevel(xp[a.id])])),
            xp: Object.fromEntries(owned.map((a) => [a.id, xp[a.id] || 0])),
            team: this.zooTeam(user).map((a) => a.id),
            gems: Object.fromEntries(Object.entries(user.gems || {}).filter(([, n]) => n > 0)),
            items: { food: user.items?.food || 0, candy: user.items?.candy || 0 },
            guild: user.guild || null,
            quests: this.questsOf(user),
        };
    }

    /** Sets the team to these animal ids (1 to 3 animals you own). Returns { error } or { ok }. */
    setTeamIds(user, ids) {
        const unique = [...new Set(ids)];
        if (!unique.length || unique.length > TEAM_SIZE) return { error: `A team has 1 to ${TEAM_SIZE} animals.` };
        for (const id of unique) {
            const animal = ANIMALS.find((a) => a.id === id);
            if (!animal || !user.zoo?.[id]) return { error: "You can only pick animals you own." };
        }
        user.team = unique;
        return { ok: true };
    }

    /** Uses Pet Food or Level-Up Candy on one animal. Returns { error } or { ok, used, before, after }. */
    useItem(user, key, animal, count) {
        const item = ZOO_ITEMS[key];
        if (!item) return { error: "Items: food, candy." };
        if (!animal || !user.zoo?.[animal.id]) return { error: "You can only use items on animals you own." };
        user.items = user.items || {};
        const have = user.items[key] || 0;
        if (have < 1) return { error: `You have no ${item.name}. Buy some with /items buy ${key} 5, or find them while hunting.` };
        user.zooXp = user.zooXp || {};
        let xp = user.zooXp[animal.id] || 0;
        const before = this.petLevel(xp);
        if (before >= MAX_PET_LEVEL) return { error: `${animal.name} is already at the maximum level (${MAX_PET_LEVEL}).` };
        let want = Math.max(1, Math.min(Math.round(count) || 1, have, 100));
        if (key === "candy") want = Math.min(want, MAX_PET_LEVEL - before);
        for (let n = 0; n < want; n++) {
            xp = key === "food" ? xp + ZOO_ITEMS.food.xp : Math.max(xp, xpForLevel(this.petLevel(xp) + 1));
        }
        user.zooXp[animal.id] = Math.min(xp, MAX_PET_XP);
        user.items[key] = have - want;
        return { ok: true, used: want, before, after: this.petLevel(xp) };
    }

    /** Buys items with orbs, or with zoo coins at 3x the price. */
    buyItem(user, key, count, coins) {
        const item = ZOO_ITEMS[key];
        if (!item) return { error: "Items: food, candy." };
        if (coins && item.orbsOnly) return { error: `${item.name} can only be bought with orbs.` };
        const amount = Math.round(count);
        if (!(amount >= 1 && amount <= 100)) return { error: "Buy 1 to 100 at a time." };
        const price = item.price * amount * (coins ? COIN_PRICE_X : 1);
        const have = coins ? user.zooCoins || 0 : user.orbs || 0;
        if (have < price) return { error: `That costs ${price} ${coins ? "coins" : "orbs"} and you have ${have}.` };
        if (coins) user.zooCoins -= price;
        else this.addOrbs(user, -price, false);
        user.items = user.items || {};
        user.items[key] = (user.items[key] || 0) + amount;
        return { ok: true, price, amount };
    }

    /** Buttons on the Zoo page: change the team, feed, give candy, buy items. */
    async zooAction(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in on the chat page first." }, 401);
        if (this.hitLimit(this.reactHits, username.toLowerCase(), 10 * 1000, REACT_PER_10S)) return json({ error: "You're going too fast." }, 429);
        await this.loadSpecials();
        const body = (await this.readBody(request)) || {};
        const userKey = `u:${username.toLowerCase()}`;
        const user = await this.ctx.storage.get(userKey);
        await this.syncUser(userKey, user);
        const action = String(body.action ?? "");
        if (action.startsWith("guild")) this.guildListCache = null;
        let result;
        if (action === "team") {
            result = this.setTeamIds(user, Array.isArray(body.team) ? body.team.map(String) : []);
        } else if (action === "feed" || action === "candy") {
            result = this.useItem(user, action === "feed" ? "food" : "candy", ANIMALS.find((a) => a.id === body.id), Number(body.count) || 1);
            if (!result.error && action === "feed") this.questTick(user, "feed", 1);
        } else if (action === "buy") {
            result = this.buyItem(user, String(body.item), Number(body.count) || 1, body.pay === "coins");
        } else if (action === "guildCreate") {
            result = await this.guildCreate(username, user, userKey, String(body.name || ""), String(body.tag || ""));
        } else if (action === "guildJoin") {
            result = await this.guildJoin(username, user, userKey, String(body.name || ""));
        } else if (action === "guildLeave") {
            result = await this.guildLeave(username, user, userKey);
        } else if (action === "guildReset") {
            result = await this.guildReset(username, user, userKey);
        } else if (action === "guildGift") {
            result = await this.guildGift(username, user, userKey, String(body.to || ""), String(body.kind || ""), Number(body.amount));
        } else if (action === "rankedFight") {
            result = await this.rankedFight(username, user, userKey);
        } else if (action === "guildAttack") {
            result = await this.guildAttack(username, user, userKey, true);
        } else {
            return json({ error: "Unknown action." }, 400);
        }
        if (result.error) return json({ error: result.error }, 400);
        await this.ctx.storage.put(userKey, user);
        return json({ ok: true, me: this.zooMe(username, user, (await this.zooBoss()).boss), guild: await this.guildPanel(user), guilds: await this.guildList(), ranked: await this.rankedPanel(user), result });
    }

    /** Everything the zoo page on the site shows. */
    async zooPage(request) {
        await this.loadSpecials();
        const username = await this.sessionUser(request);
        const emojiManifest = (await this.fetchAsset("/data/_emojis.json")) || [];
        const communityEmoji = ((await this.ctx.storage.get("community")) || []).filter((c) => c.kind === "emoji");
        const resolveArt = (token) => {
            const emojiName = token.slice(1, -1);
            const known = emojiManifest.find((e) => e.name === emojiName);
            if (known) return known.src;
            const shared = communityEmoji.find((e) => e.name === emojiName);
            return shared ? `/api/chat/asset/${shared.id}` : "";
        };
        const out = {
            tiers: RARITIES.map((r) => ({ id: r.id, code: r.code, label: r.label, secret: !!r.secret, coins: COIN_VALUE[r.id], fuse: FUSE_COST[r.id] || 0 })),
            animals: ANIMALS.map((a) => {
                const token = a.emoji.startsWith(":");
                const art = a.custom ? { emoji: "", glyph: token ? "" : a.emoji, src: token ? resolveArt(a.emoji) : "" } : { emoji: a.emoji.slice(1, -1), glyph: "", src: "" };
                return { id: a.id, name: a.name, rarity: a.rarity, ...art, by: a.by || "", ability: abilityOf(a), stats: (a.rarity === "huge" ? TIER_STATS[a.baseRarity].map((v) => Math.round(v * HUGE_MULT)) : TIER_STATS[a.rarity]), bonus: bossStatOf(a) ? { stat: bossStatOf(a), amount: BOSS_BONUS[bossStatOf(a)] * (a.rarity === "huge" ? 2 : 1) } : null };
            }),
            abilities: ABILITIES,
            items: ZOO_ITEMS,
            event: this.zooEventTier(),
            board: await this.zooBoard(),
        };
        const { boss, def, animal, ends } = await this.zooBoss();
        out.boss = {
            title: def.title,
            emoji: animal.emoji.slice(1, -1),
            ability: abilityOf(animal),
            hp: boss.hp,
            max: boss.max,
            dead: boss.dead,
            ends,
            top: Object.entries(boss.damage).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([who, damage]) => ({ name: boss.names[who] || who, damage })),
        };
        if (username) {
            const userKey = `u:${username.toLowerCase()}`;
            const user = await this.ctx.storage.get(userKey);
            await this.syncUser(userKey, user);
            out.me = this.zooMe(username, user, boss);
            out.guild = await this.guildPanel(user);
            out.ranked = await this.rankedPanel(user);
        } else {
            out.ranked = { tiers: RANK_TIERS, top: await this.rankedTop() };
        }
        out.guilds = await this.guildList();
        out.guildRules = { cost: GUILD_COST, max: GUILD_MAX_MEMBERS };
        return json(out);
    }

    async runGame(username, target, name, args, say) {
        if (target.key !== "casino") return say("Games only work in #casino. Head over there to play!");
        const lower = username.toLowerCase();
        const now = Date.now();
        if (now - (this.gameLast.get(lower) || 0) < GAME_COOLDOWN_MS) return;
        this.gameLast.set(lower, now);
        if (this.gameLast.size > 2000) this.gameLast.clear();

        const userKey = `u:${lower}`;
        const user = await this.ctx.storage.get(userKey);
        const orbs = user.orbs || 0;
        const words = args.split(/\s+/).filter(Boolean);
        const parseBet = (word, max) => {
            const w = String(word || "").toLowerCase();
            if (w === "all") return Math.min(orbs, max);
            if (w === "half") return Math.floor(Math.min(orbs, max) / 2);
            return /^\d+$/.test(w) ? Number(w) : 0;
        };
        const checkBet = (bet, max) => {
            if (!(bet >= 1)) return `Tell me how many orbs to bet. Example: ${GAME_USAGE[name] || "/" + name + " 10"}`;
            if (bet > max) return `The most you can bet is ${max} orbs.`;
            if (bet > orbs) return `You only have ${orbs} orbs.`;
            return "";
        };
        const settle = async (net) => {
            this.addOrbs(user, net, false);
            await this.ctx.storage.put(userKey, user);
        };

        if (name === "bal") return say(`${username} has ${orbs} orbs.`);

        if (name === "cf") {
            const bet = parseBet(words[0], MAX_BET);
            const problem = checkBet(bet, MAX_BET);
            if (problem) return say(problem);
            const win = Math.random() < 0.5;
            await settle(win ? bet : -bet);
            return say(`\u{1FA99} ${username} flips a coin for ${bet} orbs... ${win ? `it's a WIN! You get ${bet * 2} back (+${bet}).` : "you lost it."} Balance: ${user.orbs}`);
        }

        if (name === "roulette") {
            let [kind, amount] = words;
            // allow "/roulette 50 red" as well
            if (kind && amount && /^(\d+|all|half)$/i.test(kind) && !/^(\d+|all|half)$/i.test(amount)) [kind, amount] = [amount, kind];
            if (!kind) {
                return say("Roulette: /roulette <red|black|green|even|odd|low|high|1st12|2nd12|3rd12|0-36> <bet>\nRed, black, even, odd, low, high pay x2. Dozens pay x3. A single number or green pays x36. Example: /roulette red 20");
            }
            const bet = parseBet(amount, MAX_BET);
            const problem = checkBet(bet, MAX_BET);
            const choice = this.rouletteBet(kind);
            if (!choice) return say("I don't know that bet. Try red, black, green, even, odd, low, high, 1st12, 2nd12, 3rd12 or a number from 0 to 36.");
            if (problem) return say(problem);
            const ball = crypto.getRandomValues(new Uint32Array(1))[0] % 37;
            const dot = ball === 0 ? "\u{1F7E2}" : RED_NUMBERS.has(ball) ? "\u{1F534}" : "\u26AB";
            const win = choice.wins(ball);
            const payout = win ? bet * choice.pays : 0;
            await settle(payout - bet);
            return say(`\u{1F3A1} The ball lands on ${dot} ${ball}!\n${username} bet ${bet} on ${choice.label}. ${win ? `You win ${payout - bet}! (x${choice.pays})` : `You lose ${bet}.`} Balance: ${user.orbs}`);
        }

        if (name === "slots") {
            const bet = parseBet(words[0], MAX_BET);
            const problem = checkBet(bet, MAX_BET);
            if (problem) return say(problem);
            const { reels, multiplier } = this.drawSlots();
            const payout = Math.floor(bet * multiplier);
            await settle(payout - bet);
            const strip = `\u{1F3B0} | ${reels.map((r) => r.icon).join(" ")} |`;
            const result = payout > bet ? `You win ${payout - bet}! (x${multiplier})` : payout === bet ? "You got your bet back." : "No luck this time.";
            return say(`${strip}\n${username} bet ${bet}. ${result} Balance: ${user.orbs}`);
        }

        if (name === "dice") {
            let [first, second] = words;
            if (first && second && !/^(\d+|all|half)$/i.test(first) && /^(\d+|all|half)$/i.test(second)) [first, second] = [second, first];
            const side = String(second || "").toLowerCase();
            const bet = parseBet(first, MAX_BET);
            const problem = checkBet(bet, MAX_BET);
            if (problem) return say(problem);
            const bets = {
                low: { label: "Low (2-6)", wins: (s) => s <= 6, pays: 2.3 },
                high: { label: "High (8-12)", wins: (s) => s >= 8, pays: 2.3 },
                seven: { label: "Lucky Seven", wins: (s) => s === 7, pays: 5.7 },
            };
            const choice = bets[side];
            if (!choice) return say("Pick low, high or seven. Example: /dice 20 high. Low and high pay x2.3, seven pays x5.7.");
            const rolls = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
            const sum = rolls[0] + rolls[1];
            const win = choice.wins(sum);
            const payout = win ? Math.floor(bet * choice.pays) : 0;
            await settle(payout - bet);
            return say(`\u{1F3B2} ${rolls[0]} + ${rolls[1]} = ${sum}\n${username} bet ${bet} on ${choice.label}. ${win ? `You win ${payout - bet}! (x${choice.pays})` : `You lose ${bet}.`} Balance: ${user.orbs}`);
        }

        if (name === "blackjack") {
            const bet = parseBet(words[0], MAX_BET);
            const problem = checkBet(bet, MAX_BET);
            if (problem) return say(problem);
            const open = this.openRuns.get(lower);
            if (open && open.expires > now) return say("You already have a blackjack hand going. Finish it first.");
            const player = [drawCard(), drawCard()];
            const dealer = [drawCard(), drawCard()];
            const playerBJ = handValue(player) === 21;
            const dealerBJ = handValue(dealer) === 21;
            const bj = { owner: username, bet, player, dealer: [dealer[0]], hidden: true, status: "active", expires: now + BJ_TTL_MS };
            let net = -bet;
            if (playerBJ || dealerBJ) {
                bj.dealer = dealer;
                bj.hidden = false;
                bj.status = playerBJ && dealerBJ ? "push" : playerBJ ? "blackjack" : "lost";
                bj.payout = bj.status === "push" ? bet : bj.status === "blackjack" ? Math.floor(bet * 2.5) : 0;
                net = bj.payout - bet;
            } else {
                this.openRuns.set(lower, { expires: bj.expires });
            }
            await settle(net);
            const id = await say({ text: `\u{1F0CF} ${username} sits down at the blackjack table with ${bet} orbs.` }, { bj });
            if (bj.status === "active") await this.ctx.storage.put(`bj:${id}`, { hole: dealer[1] });
            return;
        }

        if (name === "duel") {
            const otherName = String(words[0] || "").replace(/^@/, "").toLowerCase();
            const bet = parseBet(words[1], MAX_DUEL);
            if (!NAME_RE.test(otherName)) return say("Challenge someone like this: /duel @username 50");
            if (otherName === lower) return say("You can't duel yourself.");
            const problem = checkBet(bet, MAX_DUEL);
            if (problem) return say(problem);
            const other = await this.ctx.storage.get(`u:${otherName}`);
            if (!other) return say("I don't know that user.");
            if ((other.blocked || []).includes(lower)) return say("That user can't be challenged.");
            const open = this.openDuels.get(lower);
            if (open && open.expires > now) return say("You already have an open duel. Wait for it to end first.");
            const nextId = ((await this.ctx.storage.get("n:casino")) || 0) + 1;
            const duel = { from: username, to: other.username, amount: bet, expires: now + DUEL_TTL_MS, status: "open" };
            this.openDuels.set(lower, { id: nextId, expires: duel.expires });
            return say({ text: `\u2694\uFE0F ${username} challenges ${other.username} to a duel for ${bet} orbs! ${other.username}, press Accept or type /accept.` }, { duel, mentions: [other.username] });
        }

        // accept / decline the newest open duel aimed at you
        const messages = (await this.ctx.storage.get("m:casino")) || [];
        const found = [...messages].reverse().find((m) => m.duel && m.duel.status === "open" && m.duel.to.toLowerCase() === lower && m.duel.expires > now);
        if (!found) return say("Nobody has challenged you to a duel right now.");
        const result = await this.settleDuel(found.id, lower, name === "accept" ? "accept" : "decline");
        if (result.error) return say(result.error);
    }

    /** Blackjack buttons: hit, stand or double down. Only the player can press them. */
    async blackjackAction(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const body = (await this.readBody(request)) || {};
        const target = await this.resolveTarget(username, { channel: "casino" }, true);
        if (target.error) return target.error;
        const lower = username.toLowerCase();
        const messages = (await this.ctx.storage.get("m:casino")) || [];
        const message = messages.find((m) => m.id === Number(body.id));
        const bj = message?.bj;
        if (!bj) return json({ error: "That hand doesn't exist." }, 404);
        if (bj.owner.toLowerCase() !== lower) return json({ error: "That isn't your hand." }, 403);
        if (bj.status !== "active") return json({ error: "That hand is over." }, 400);
        const holeKey = `bj:${message.id}`;
        const stored = await this.ctx.storage.get(holeKey);
        const userKey = `u:${lower}`;
        const user = await this.ctx.storage.get(userKey);
        const finish = (status) => {
            bj.status = status;
            bj.hidden = false;
            this.openRuns.delete(lower);
        };
        const dealerPlays = async () => {
            const dealer = [bj.dealer[0], stored.hole];
            while (handValue(dealer) < 17) dealer.push(drawCard());
            bj.dealer = dealer;
            const p = handValue(bj.player);
            const d = handValue(dealer);
            if (d > 21 || p > d) {
                finish("won");
                bj.payout = bj.bet * 2;
            } else if (p === d) {
                finish("push");
                bj.payout = bj.bet;
            } else {
                finish("lost");
                bj.payout = 0;
            }
        };

        if (bj.expires < Date.now()) {
            bj.dealer = [bj.dealer[0], stored?.hole || bj.dealer[0]];
            finish("expired");
            bj.payout = 0;
        } else if (body.action === "hit") {
            bj.player.push(drawCard());
            const total = handValue(bj.player);
            if (total > 21) {
                bj.dealer = [bj.dealer[0], stored.hole];
                finish("bust");
                bj.payout = 0;
            } else if (total === 21) {
                await dealerPlays();
            }
        } else if (body.action === "stand") {
            await dealerPlays();
        } else if (body.action === "double") {
            if (bj.player.length !== 2) return json({ error: "You can only double on your first two cards." }, 400);
            if ((user.orbs || 0) < bj.bet) return json({ error: "You don't have enough orbs to double." }, 400);
            this.addOrbs(user, -bj.bet, false);
            bj.bet *= 2;
            bj.doubled = true;
            bj.player.push(drawCard());
            if (handValue(bj.player) > 21) {
                bj.dealer = [bj.dealer[0], stored.hole];
                finish("bust");
                bj.payout = 0;
            } else {
                await dealerPlays();
            }
        } else {
            return json({ error: "Unknown action." }, 400);
        }
        if (bj.status !== "active") {
            if (bj.payout) this.addOrbs(user, bj.payout, false);
            await this.ctx.storage.delete(holeKey);
        }
        await this.ctx.storage.put(userKey, user);
        await this.ctx.storage.put("m:casino", messages);
        await this.bumpVersion("casino");
        return json({ ok: true, status: bj.status });
    }
    /** Settle an open duel. Returns { error } or { ok }. Used by the buttons and the /accept command. */
    async settleDuel(messageId, actorLower, action) {
        const messages = (await this.ctx.storage.get("m:casino")) || [];
        const message = messages.find((m) => m.id === Number(messageId));
        const duel = message?.duel;
        if (!duel) return { error: "That duel doesn't exist." };
        const from = duel.from.toLowerCase();
        const to = duel.to.toLowerCase();
        const now = Date.now();
        if (duel.status !== "open") return { error: "That duel is already over." };
        if (duel.expires < now) {
            duel.status = "expired";
        } else if (action === "decline") {
            if (actorLower !== to && actorLower !== from) return { error: "That isn't your duel." };
            duel.status = actorLower === from ? "cancelled" : "declined";
        } else {
            if (actorLower !== to) return { error: "Only the person who was challenged can accept." };
            const a = await this.ctx.storage.get(`u:${from}`);
            const b = await this.ctx.storage.get(`u:${to}`);
            if ((a.orbs || 0) < duel.amount || (b.orbs || 0) < duel.amount) {
                duel.status = "failed";
            } else {
                const winnerIsFrom = crypto.getRandomValues(new Uint32Array(1))[0] % 2 === 0;
                const [winner, loser] = winnerIsFrom ? [a, b] : [b, a];
                const fee = Math.ceil(duel.amount * DUEL_FEE);
                this.addOrbs(winner, duel.amount - fee, false);
                this.addOrbs(loser, -duel.amount, false);
                await this.ctx.storage.put({ [`u:${from}`]: a, [`u:${to}`]: b });
                duel.status = "done";
                duel.winner = winner.username;
                duel.fee = fee;
            }
        }
        this.openDuels.delete(from);
        await this.ctx.storage.put("m:casino", messages);
        await this.bumpVersion("casino");
        const note =
            duel.status === "done"
                ? `\u{1F3C6} ${duel.winner} won the duel and takes ${duel.amount - duel.fee} orbs! (${duel.fee} orbs fee)`
                : duel.status === "failed"
                  ? "The duel was cancelled because someone doesn't have enough orbs."
                  : duel.status === "expired"
                    ? "That duel ran out of time."
                    : `${duel.status === "cancelled" ? duel.from : duel.to} ${duel.status === "cancelled" ? "cancelled" : "declined"} the duel.`;
        await this.botMessage("casino", { text: note }, { name: CASINO_NAME, replyTo: { id: message.id, name: duel.from, text: `duel for ${duel.amount} orbs` } });
        return { ok: true };
    }

    async duelAction(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const body = (await this.readBody(request)) || {};
        const target = await this.resolveTarget(username, { channel: "casino" }, true);
        if (target.error) return target.error;
        const result = await this.settleDuel(body.id, username.toLowerCase(), body.action === "accept" ? "accept" : "decline");
        return result.error ? json({ error: result.error }, 400) : json({ ok: true });
    }

    // ---------- orb economy ----------
    async orbsAction(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const lower = username.toLowerCase();
        const key = `u:${lower}`;
        const user = await this.ctx.storage.get(key);
        const body = (await this.readBody(request)) || {};
        const today = taskDay();

        if (body.action === "daily") {
            const streak = user.streak || { last: "", count: 0 };
            if (streak.last === today) return json({ error: "You already took today's bonus." }, 400);
            const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
            const count = streak.last === yesterday ? streak.count + 1 : 1;
            const reward = Math.min(STREAK_BASE + count, STREAK_MAX);
            user.streak = { last: today, count };
            this.addOrbs(user, reward);
            await this.ctx.storage.put(key, user);
            return json({ ok: true, reward, streak: count, orbs: user.orbs });
        }

        if (body.action === "gift") {
            if (Date.now() - (user.created || 0) < GIFT_MIN_AGE_MS) {
                return json({ error: "New accounts can gift orbs after 10 minutes." }, 403);
            }
            const amount = Math.round(Number(body.amount));
            if (!(amount >= 1 && amount <= GIFT_MAX)) return json({ error: `Gift between 1 and ${GIFT_MAX} orbs.` }, 400);
            const targetKey = `u:${String(body.user ?? "").trim().toLowerCase()}`;
            const target = await this.ctx.storage.get(targetKey);
            if (!target) return json({ error: "No such user." }, 404);
            if (targetKey === key) return json({ error: "You can't gift orbs to yourself." }, 400);
            if ((user.orbs || 0) < amount) return json({ error: "You don't have that many orbs." }, 400);
            const sentToday = user.giftDay === today ? user.giftSent || 0 : 0;
            if (sentToday + amount > GIFT_DAILY) {
                return json({ error: `You can gift ${GIFT_DAILY} orbs a day. ${GIFT_DAILY - sentToday} left today.` }, 400);
            }
            user.orbs -= amount;
            user.giftDay = today;
            user.giftSent = sentToday + amount;
            this.addOrbs(target, amount, false);
            await this.ctx.storage.put({ [key]: user, [targetKey]: target });
            return json({ ok: true, orbs: user.orbs, to: target.username });
        }
        return json({ error: "Unknown action." }, 400);
    }

    // ---------- orb tasks ----------
    /** Add to today's progress (resets automatically when the day changes). */
    async bumpTasks(lower, events) {
        const key = `tk:${lower}`;
        let rec = (await this.ctx.storage.get(key)) || {};
        if (rec.day !== taskDay()) rec = { day: taskDay(), progress: {}, claimed: {}, ach: rec.ach || {} };
        for (const [k, v] of Object.entries(events)) {
            if (k === "channels") {
                const list = rec.progress.channels || [];
                if (!list.includes(v)) list.push(v);
                rec.progress.channels = list;
            } else {
                rec.progress[k] = (rec.progress[k] || 0) + v;
            }
        }
        await this.ctx.storage.put(key, rec);
    }

    async taskState(username) {
        const lower = username.toLowerCase();
        const user = await this.ctx.storage.get(`u:${lower}`);
        let rec = (await this.ctx.storage.get(`tk:${lower}`)) || {};
        if (rec.day !== taskDay()) rec = { day: taskDay(), progress: {}, claimed: {}, ach: rec.ach || {} };
        const fr = await this.loadFriends(lower);
        const groups = ((await this.ctx.storage.get(`gx:${lower}`)) || []).length;
        const stats = {
            msgCount: user.msgCount || 0,
            avatar: user.avatar ? 1 : 0,
            bio: user.bio ? 1 : 0,
            friends: fr.friends.length,
            groups,
            owned: (user.owned || []).length,
            invited: user.refCount || 0,
        };
        const progressOf = (t) => {
            const raw = rec.progress[t.key];
            return Array.isArray(raw) ? raw.length : raw || 0;
        };
        return {
            user,
            rec,
            lower,
            daily: DAILY_TASKS.map((t) => ({
                ...t,
                progress: Math.min(t.goal, progressOf(t)),
                claimed: !!rec.claimed[t.id],
            })),
            achievements: ACHIEVEMENTS.map((a) => ({
                ...a,
                progress: Math.min(a.goal, stats[a.stat] || 0),
                claimed: !!rec.ach[a.id],
            })),
        };
    }

    async tasks(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const state = await this.taskState(username);
        const today = taskDay();
        const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
        const streak = state.user.streak || { last: "", count: 0 };
        const claimable = streak.last !== today;
        const nextCount = streak.last === yesterday ? streak.count + 1 : claimable ? 1 : streak.count;
        return json({
            daily: state.daily,
            achievements: state.achievements,
            resetsAt: nextMidnight(),
            orbs: state.user.orbs || 0,
            bonus: {
                claimable,
                streak: claimable ? streak.count : streak.count,
                reward: Math.min(STREAK_BASE + nextCount, STREAK_MAX),
            },
        });
    }

    async claimTask(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const body = (await this.readBody(request)) || {};
        const state = await this.taskState(username);
        const daily = state.daily.find((t) => t.id === body.id);
        const achievement = state.achievements.find((t) => t.id === body.id);
        const task = daily || achievement;
        if (!task) return json({ error: "No such task." }, 404);
        if (task.claimed) return json({ error: "You already claimed that." }, 400);
        if (task.progress < task.goal) return json({ error: "That task isn't finished yet." }, 400);

        if (daily) state.rec.claimed[task.id] = true;
        else state.rec.ach[task.id] = true;
        this.addOrbs(state.user, task.reward);
        await this.ctx.storage.put({ [`tk:${state.lower}`]: state.rec, [`u:${state.lower}`]: state.user });
        return json({ ok: true, reward: task.reward, orbs: state.user.orbs });
    }

    // ---------- friends ----------
    async loadFriends(lower) {
        const fr = (await this.ctx.storage.get(`fr:${lower}`)) || {};
        return { friends: fr.friends || [], incoming: fr.incoming || [], outgoing: fr.outgoing || [] };
    }

    async friends(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const fr = await this.loadFriends(username.toLowerCase());
        const all = [...new Set([...fr.friends, ...fr.incoming, ...fr.outgoing])];
        const users = await this.many(all.map((n) => `u:${n}`));
        const info = (n) => {
            const u = users.get(`u:${n}`);
            return u
                ? { user: u.username, status: this.effectiveStatus(n, u), statusText: u.statusText || "" }
                : null;
        };
        return json({
            friends: fr.friends.map(info).filter(Boolean),
            incoming: fr.incoming.map(info).filter(Boolean),
            outgoing: fr.outgoing.map(info).filter(Boolean),
        });
    }

    async friendAction(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const me = username.toLowerCase();
        const body = (await this.readBody(request)) || {};
        const action = String(body.action ?? "");
        const target = await this.ctx.storage.get(`u:${String(body.user ?? "").trim().toLowerCase()}`);
        if (!target) return json({ error: "No such user." }, 404);
        const other = target.username.toLowerCase();
        if (other === me) return json({ error: "You can't do that to yourself." }, 400);
        if (this.hitLimit(this.friendHits, me, 60 * 1000, FRIEND_ACTIONS_PER_MIN)) {
            return json({ error: "You're doing that too fast." }, 429);
        }

        const mine = await this.loadFriends(me);
        const theirs = await this.loadFriends(other);
        const without = (list, n) => list.filter((x) => x !== n);
        const save = () =>
            this.ctx.storage.put({
                [`fr:${me}`]: mine,
                [`fr:${other}`]: theirs,
            });
        const makeFriends = () => {
            mine.friends = [...without(mine.friends, other), other];
            theirs.friends = [...without(theirs.friends, me), me];
            mine.incoming = without(mine.incoming, other);
            mine.outgoing = without(mine.outgoing, other);
            theirs.incoming = without(theirs.incoming, me);
            theirs.outgoing = without(theirs.outgoing, me);
        };

        if (action === "request") {
            if ((target.blocked || []).includes(me)) return json({ error: "That user isn't accepting friend requests." }, 403);
            if (mine.friends.includes(other)) return json({ error: "You're already friends." }, 400);
            if (mine.incoming.includes(other)) {
                makeFriends();
            } else {
                if (mine.outgoing.includes(other)) return json({ error: "Request already sent." }, 400);
                if (mine.outgoing.length >= MAX_OUTGOING) return json({ error: "Too many pending requests." }, 400);
                if (theirs.incoming.length >= MAX_INCOMING) return json({ error: "That user has too many requests." }, 400);
                mine.outgoing.push(other);
                theirs.incoming.push(me);
            }
        } else if (action === "accept") {
            if (!mine.incoming.includes(other)) return json({ error: "No request from that user." }, 404);
            if (mine.friends.length >= MAX_FRIENDS || theirs.friends.length >= MAX_FRIENDS) {
                return json({ error: "Friend list is full." }, 400);
            }
            makeFriends();
        } else if (action === "decline") {
            mine.incoming = without(mine.incoming, other);
            theirs.outgoing = without(theirs.outgoing, me);
        } else if (action === "cancel") {
            mine.outgoing = without(mine.outgoing, other);
            theirs.incoming = without(theirs.incoming, me);
        } else if (action === "remove") {
            mine.friends = without(mine.friends, other);
            theirs.friends = without(theirs.friends, me);
        } else {
            return json({ error: "Unknown action." }, 400);
        }

        await save();
        const relation = mine.friends.includes(other)
            ? "friends"
            : mine.incoming.includes(other)
              ? "incoming"
              : mine.outgoing.includes(other)
                ? "outgoing"
                : "none";
        return json({ ok: true, relation });
    }

    // ---------- group chats ----------

    async groupAction(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const me = username.toLowerCase();
        const body = (await this.readBody(request)) || {};
        const action = String(body.action ?? "");
        const cleanName = (value) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 30);

        const lookup = async (names) => {
            const lowers = [
                ...new Set(
                    (Array.isArray(names) ? names : [])
                        .map((n) => String(n).trim().toLowerCase())
                        .filter((n) => NAME_RE.test(n) && n !== me),
                ),
            ];
            const found = await this.many(lowers.map((n) => `u:${n}`));
            return lowers.filter((n) => found.has(`u:${n}`));
        };
        const addToUser = async (lower, id) => {
            const ids = (await this.ctx.storage.get(`gx:${lower}`)) || [];
            if (!ids.includes(id)) await this.ctx.storage.put(`gx:${lower}`, [...ids, id]);
        };
        const describe = async (meta) => {
            const users = await this.many(meta.members.map((n) => `u:${n}`));
            return {
                id: meta.id,
                name: meta.name,
                owner: users.get(`u:${meta.owner}`)?.username || meta.owner,
                members: meta.members.map((n) => users.get(`u:${n}`)?.username || n),
            };
        };

        if (action === "create") {
            if (this.hitLimit(this.groupHits, me, 60 * 60 * 1000, GROUPS_PER_HOUR)) {
                return json({ error: "You're creating groups too fast." }, 429);
            }
            const members = await lookup(body.members);
            if (members.length < 1 || members.length > MAX_GROUP_MEMBERS - 1) {
                return json({ error: `Pick between 1 and ${MAX_GROUP_MEMBERS - 1} other people.` }, 400);
            }
            const mine = (await this.ctx.storage.get(`gx:${me}`)) || [];
            if (mine.length >= MAX_GROUPS) return json({ error: "You're in too many groups." }, 400);
            const id = toHex(crypto.getRandomValues(new Uint8Array(4)));
            const meta = { id, name: cleanName(body.name), owner: me, members: [me, ...members], created: Date.now() };
            await this.ctx.storage.put(`gm:${id}`, meta);
            for (const n of meta.members) await addToUser(n, id);
            return json({ ok: true, group: await describe(meta) });
        }

        const id = String(body.id ?? "");
        const meta = /^[0-9a-f]{8}$/.test(id) ? await this.ctx.storage.get(`gm:${id}`) : null;
        if (!meta || !meta.members.includes(me)) return json({ error: "Group not found." }, 404);

        if (action === "rename") {
            if (meta.owner !== me) return json({ error: "Only the group owner can rename it." }, 403);
            meta.name = cleanName(body.name);
        } else if (action === "add") {
            if (meta.owner !== me) return json({ error: "Only the group owner can add people." }, 403);
            const added = (await lookup(body.members)).filter((n) => !meta.members.includes(n));
            if (!added.length) return json({ error: "Nobody to add." }, 400);
            if (meta.members.length + added.length > MAX_GROUP_MEMBERS) {
                return json({ error: `Groups can have at most ${MAX_GROUP_MEMBERS} people.` }, 400);
            }
            meta.members.push(...added);
            for (const n of added) await addToUser(n, id);
        } else if (action === "leave") {
            meta.members = meta.members.filter((n) => n !== me);
            const ids = ((await this.ctx.storage.get(`gx:${me}`)) || []).filter((g) => g !== id);
            await this.ctx.storage.put(`gx:${me}`, ids);
            if (!meta.members.length) {
                const messages = (await this.ctx.storage.get(`m:g:${id}`)) || [];
                await this.purgeMessageAssets(messages);
                await this.ctx.storage.delete([`gm:${id}`, `m:g:${id}`, `n:g:${id}`, `ver:g:${id}`]);
                return json({ ok: true });
            }
            if (meta.owner === me) meta.owner = meta.members[0];
        } else {
            return json({ error: "Unknown action." }, 400);
        }

        await this.ctx.storage.put(`gm:${id}`, meta);
        return json({ ok: true, group: await describe(meta) });
    }

    // ---------- messages ----------

    async getMessages(request, searchParams) {
        const source = {
            channel: searchParams.get("channel"),
            dm: searchParams.get("dm"),
            group: searchParams.get("group"),
        };
        const username = source.dm || source.group ? await this.sessionUser(request) : null;
        const target = await this.resolveTarget(username, source, false);
        if (target.error) return target.error;

        const after = Number(searchParams.get("after")) || 0;
        const clientVersion = Number(searchParams.get("v")) || 0;
        const version = (await this.ctx.storage.get(`ver:${target.key}`)) || 0;
        const full = clientVersion !== version;
        let messages = (await this.ctx.storage.get(`m:${target.key}`)) || [];
        if (await this.autoDeleteMessages(target.key, messages)) return this.getMessages(request, searchParams);
        if (messages.some((m) => m.giveaway?.status === "open" && m.giveaway.ends <= Date.now())) {
            await this.settleGiveaways(target.key);
            return this.getMessages(request, searchParams);
        }
        const me = username || (await this.sessionUser(request));
        return json({
            messages: full ? messages : messages.filter((m) => m.id > after),
            version,
            full,
            typing: this.typingNames(target.key, me),
        });
    }

    async postMessage(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in to send messages." }, 401);

        const body = await this.readBody(request);
        const target = await this.resolveTarget(username, body || {}, true);
        if (target.error) return target.error;

        const text = String(body?.text ?? "").trim().slice(0, await this.textLimit(username));
        const gif = body?.gif == null ? "" : String(body.gif);
        if (gif && !GIF_RE.test(gif) && !GIF_ID_RE.test(gif)) return json({ error: "Unknown GIF." }, 400);
        let gifVideo = false;
        if (GIF_ID_RE.test(gif)) {
            const approved = (await this.ctx.storage.get("community")) || [];
            const found = approved.find((a) => a.id === gif && a.kind === "gif");
            if (!found) return json({ error: "Unknown GIF." }, 400);
            gifVideo = !!found.video;
        }
        const sticker = body?.sticker == null ? "" : String(body.sticker);
        if (sticker && !STICKER_RE.test(sticker)) return json({ error: "Unknown sticker." }, 400);
        if (sticker.startsWith("u_")) {
            const approved = (await this.ctx.storage.get("community")) || [];
            if (!approved.some((a) => a.id === sticker && a.kind === "sticker")) return json({ error: "Unknown sticker." }, 400);
        }
        if (!text && !gif && !sticker) return json({ error: "Message is empty." }, 400);

        const extra = {};
        if (gif) extra.gif = gif;
        if (gifVideo) extra.gifVideo = true;
        if (sticker) extra.sticker = sticker;
        const replyTo = await this.buildReply(target.key, body?.reply);
        if (replyTo) extra.replyTo = replyTo;

        const response = await this.storeMessage(username, target, text, extra);
        if (response.status === 200 && !target.isDm && text.startsWith("/")) {
            const stored = await response.clone().json();
            await this.runCommand(username, target, text, stored.id);
        }
        return response;
    }

    async buildReply(key, id) {
        const wanted = Number(id);
        if (!wanted) return null;
        const messages = (await this.ctx.storage.get(`m:${key}`)) || [];
        const found = messages.find((m) => m.id === wanted);
        if (!found) return null;
        const label = found.text || (found.image ? "[image]" : found.video ? "[video]" : found.gif ? "[GIF]" : found.sticker ? "[sticker]" : "");
        return { id: found.id, name: found.name, text: label.replace(/\s+/g, " ").slice(0, 80) };
    }

    sourceFromQuery(searchParams) {
        return {
            channel: searchParams.get("channel"),
            dm: searchParams.get("dm"),
            group: searchParams.get("group"),
        };
    }

    async postImage(request, searchParams) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in to send messages." }, 401);

        const target = await this.resolveTarget(username, this.sourceFromQuery(searchParams), true);
        if (target.error) return target.error;
        const text = String(searchParams.get("text") ?? "").trim().slice(0, await this.textLimit(username));

        const limited = this.rateCheck(username);
        if (limited) return limited;

        const maxImage = await this.imageLimit(username);
        const declared = Number(request.headers.get("content-length")) || 0;
        const bytes = declared > maxImage ? null : await readLimited(request, maxImage);
        if (!bytes) return json({ error: `Image is too large (max ${Math.round(maxImage / 1024)} KB).` }, 413);
        if (bytes.length === 0) return json({ error: "No image received." }, 400);
        const type = sniffImage(bytes);
        if (!type) return json({ error: "Only JPEG, PNG or WebP images are allowed." }, 415);

        const dim = (name) => {
            const n = Math.round(Number(searchParams.get(name)));
            return n >= 1 && n <= 4096 ? n : 0;
        };

        const imageId = toHex(crypto.getRandomValues(new Uint8Array(12)));
        await this.ctx.storage.put(`img:${imageId}`, { type, bytes: bytes.buffer });
        const replyTo = await this.buildReply(target.key, searchParams.get("reply"));
        const response = await this.storeMessage(username, target, text, {
            image: imageId,
            w: dim("w"),
            h: dim("h"),
            ...(replyTo ? { replyTo } : {}),
        });
        if (response.status !== 200) await this.ctx.storage.delete(`img:${imageId}`);
        return response;
    }

    async getImage(id) {
        if (!/^[0-9a-f]{24}$/.test(id)) return json({ error: "Not found." }, 404);
        const image = await this.ctx.storage.get(`img:${id}`);
        if (!image) return json({ error: "Not found." }, 404);
        return new Response(image.bytes, {
            headers: { ...IMAGE_HEADERS(image.type), "cache-control": "public, max-age=31536000, immutable" },
        });
    }

    async postVideo(request, searchParams) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in to send messages." }, 401);

        const target = await this.resolveTarget(username, this.sourceFromQuery(searchParams), true);
        if (target.error) return target.error;
        const text = String(searchParams.get("text") ?? "").trim().slice(0, await this.textLimit(username));

        const tooBig = () => json({ error: "Video is too large (max 25 MB)." }, 413);
        const declared = Number(request.headers.get("content-length")) || 0;
        if (declared > MAX_VIDEO_BYTES) return tooBig();
        const limited = this.rateCheck(username);
        if (limited) return limited;
        if (!request.body) return json({ error: "No video received." }, 400);

        const id = toHex(crypto.getRandomValues(new Uint8Array(12)));
        const reader = request.body.getReader();
        const buf = new Uint8Array(VIDEO_CHUNK);
        let filled = 0;
        let chunks = 0;
        let total = 0;
        let type = null;

        const flush = async (length) => {
            const chunk = buf.slice(0, length);
            if (chunks === 0) {
                type = sniffVideo(chunk);
                if (!type) return false;
            }
            await this.ctx.storage.put(`vc:${id}:${chunks}`, chunk.buffer);
            chunks++;
            filled = 0;
            return true;
        };
        const abort = async (response) => {
            await reader.cancel().catch(() => {});
            await this.deleteVideoData(id, chunks);
            return response;
        };

        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.length;
            if (total > MAX_VIDEO_BYTES) return abort(tooBig());
            let offset = 0;
            while (offset < value.length) {
                const take = Math.min(VIDEO_CHUNK - filled, value.length - offset);
                buf.set(value.subarray(offset, offset + take), filled);
                filled += take;
                offset += take;
                if (filled === VIDEO_CHUNK && !(await flush(VIDEO_CHUNK))) {
                    return abort(json({ error: "Only MP4 or WebM videos are allowed." }, 415));
                }
            }
        }
        if (filled > 0 && !(await flush(filled))) {
            return abort(json({ error: "Only MP4 or WebM videos are allowed." }, 415));
        }
        if (total === 0) return abort(json({ error: "No video received." }, 400));

        await this.ctx.storage.put(`vm:${id}`, { type, size: total, chunks });
        const videoReply = await this.buildReply(target.key, searchParams.get("reply"));
        const response = await this.storeMessage(username, target, text, { video: id, ...(videoReply ? { replyTo: videoReply } : {}) });
        if (response.status !== 200) return abort(response);

        const videos = (await this.ctx.storage.get("videos")) || [];
        videos.push(id);
        while (videos.length > MAX_VIDEOS) await this.purgeVideo(videos.shift());
        await this.ctx.storage.put("videos", videos);
        return response;
    }

    async deleteVideoData(id, chunks) {
        const keys = Array.from({ length: chunks }, (_, i) => `vc:${id}:${i}`);
        keys.push(`vm:${id}`);
        for (let i = 0; i < keys.length; i += 100) {
            await this.ctx.storage.delete(keys.slice(i, i + 100));
        }
    }

    async purgeVideo(id) {
        const meta = await this.ctx.storage.get(`vm:${id}`);
        if (meta) await this.deleteVideoData(id, meta.chunks);
    }

    /** Remove the stored image/video that belonged to messages that no longer exist. */
    async purgeMessageAssets(messages) {
        const images = messages.filter((m) => m.image).map((m) => `img:${m.image}`);
        if (images.length) await this.ctx.storage.delete(images);

        const videoIds = messages.filter((m) => m.video).map((m) => m.video);
        if (videoIds.length) {
            for (const id of videoIds) await this.purgeVideo(id);
            const videos = (await this.ctx.storage.get("videos")) || [];
            await this.ctx.storage.put("videos", videos.filter((id) => !videoIds.includes(id)));
        }
    }

    async getVideo(request, id) {
        if (!/^[0-9a-f]{24}$/.test(id)) return json({ error: "Not found." }, 404);
        const meta = await this.ctx.storage.get(`vm:${id}`);
        if (!meta) return json({ error: "Not found." }, 404);

        const { size, type } = meta;
        const header = request.headers.get("range");
        let start = 0;
        let end = Math.min(size - 1, VIDEO_SLICE - 1);
        let partial = size > VIDEO_SLICE;

        if (header) {
            const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
            if (!match || (match[1] === "" && match[2] === "")) {
                return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
            }
            if (match[1] === "") {
                start = Math.max(0, size - Number(match[2]));
                end = size - 1;
            } else {
                start = Number(match[1]);
                end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
            }
            if (start >= size || start > end) {
                return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
            }
            end = Math.min(end, start + VIDEO_SLICE - 1);
            partial = true;
        }

        const first = Math.floor(start / VIDEO_CHUNK);
        const last = Math.floor(end / VIDEO_CHUNK);
        const keys = [];
        for (let i = first; i <= last; i++) keys.push(`vc:${id}:${i}`);
        const stored = await this.ctx.storage.get(keys);

        const out = new Uint8Array(end - start + 1);
        for (let i = first; i <= last; i++) {
            const chunk = new Uint8Array(stored.get(`vc:${id}:${i}`));
            const chunkStart = i * VIDEO_CHUNK;
            const from = Math.max(start, chunkStart) - chunkStart;
            const to = Math.min(end + 1, chunkStart + chunk.length) - chunkStart;
            out.set(chunk.subarray(from, to), Math.max(start, chunkStart) - start);
        }

        const headers = {
            ...IMAGE_HEADERS(type),
            "accept-ranges": "bytes",
            "cache-control": "public, max-age=31536000, immutable",
        };
        if (partial) headers["content-range"] = `bytes ${start}-${end}/${size}`;
        return new Response(out, { status: partial ? 206 : 200, headers });
    }

    async storeMessage(username, target, text, extra = {}) {
        const lower = username.toLowerCase();
        const limited = this.rateCheck(username);
        if (limited) return limited;
        const userKey = `u:${lower}`;
        const user = await this.ctx.storage.get(userKey);
        const spam = this.contentCheck(username, text, user);
        if (spam) return spam;
        this.recordSent(username, text);

        const now = Date.now();
        const key = target.key;
        const mentions = target.isDm ? [] : await this.findMentions(text, username);
        const repliedTo = extra.replyTo?.name;
        if (repliedTo && !target.isDm && repliedTo !== BOT_NAME && repliedTo !== CASINO_NAME && repliedTo !== ZOO_NAME && repliedTo !== GIVEAWAY_NAME && repliedTo.toLowerCase() !== lower && !mentions.includes(repliedTo)) {
            mentions.push(repliedTo);
        }
        this.typing.get(key)?.delete(lower);
        const messages = (await this.ctx.storage.get(`m:${key}`)) || [];
        const nextId = ((await this.ctx.storage.get(`n:${key}`)) || 0) + 1;
        messages.push({
            id: nextId,
            name: username,
            text,
            time: now,
            ...(mentions.length ? { mentions } : {}),
            ...extra,
        });

        const kept = messages.slice(-MAX_MESSAGES);
        const dropped = messages.slice(0, messages.length - kept.length);
        const writes = { [`m:${key}`]: kept, [`n:${key}`]: nextId };
        for (const name of mentions) writes[`mn:${key}:${name.toLowerCase()}`] = nextId;

        // orbs: one per message, at most one a minute, and only for real messages
        let earned = false;
        if (user) {
            user.msgCount = (user.msgCount || 0) + 1;
            if (user.ref && !user.refPaid && user.msgCount >= REF_MIN_MESSAGES) {
                const inviterKey = `u:${user.ref}`;
                const inviter = await this.ctx.storage.get(inviterKey);
                user.refPaid = true;
                if (inviter && (inviter.refCount || 0) < REF_MAX) {
                    this.addOrbs(inviter, REF_REWARD, false);
                    inviter.refCount = (inviter.refCount || 0) + 1;
                    writes[inviterKey] = inviter;
                }
            }
            const worthy = text.length >= MIN_ORB_TEXT || !!(extra.image || extra.video || extra.gif || extra.sticker);
            if (worthy && now - (user.lastOrb || 0) >= ORB_COOLDOWN_MS) {
                this.addOrbs(user, this.hasPlus(user, roleOf(username)) ? PLUS_ORBS : this.hasNitro(user, roleOf(username)) ? NITRO_ORBS : 1);
                user.lastOrb = now;
                earned = true;
            }
            writes[userKey] = user;
        }
        await this.ctx.storage.put(writes);
        if (dropped.length) await this.purgeMessageAssets(dropped);
        await this.announceChange(key);

        const events = { msg: 1 };
        if (extra.gif || extra.sticker) events.gif = 1;
        if (extra.image || extra.video) events.media = 1;
        if (target.isDm) events.dm = 1;
        else events.channels = key;
        await this.bumpTasks(lower, events);

        if (key.startsWith("dm:")) {
            const [a, b] = key.slice(3).split("|");
            for (const [me, other] of [[a, b], [b, a]]) {
                const list = (await this.ctx.storage.get(`dmx:${me}`)) || [];
                if (!list.includes(other)) await this.ctx.storage.put(`dmx:${me}`, [...list, other]);
            }
        }
        this.touch(username);
        return json({ ok: true, id: nextId, orb: earned, orbs: user?.orbs || 0 });
    }

    async findMentions(text, author) {
        const found = [...new Set((text.match(/@[A-Za-z0-9_]{3,20}/g) || []).map((s) => s.slice(1).toLowerCase()))]
            .filter((n) => n !== author.toLowerCase())
            .slice(0, MAX_MENTIONS);
        if (!found.length) return [];
        const users = await this.ctx.storage.get(found.map((n) => `u:${n}`));
        return found.map((n) => users.get(`u:${n}`)?.username).filter(Boolean);
    }

    async react(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in to react." }, 401);
        if (this.hitLimit(this.reactHits, username.toLowerCase(), 10 * 1000, REACT_PER_10S)) {
            return json({ error: "You're reacting too fast." }, 429);
        }
        const body = (await this.readBody(request)) || {};
        const target = await this.resolveTarget(username, body, false);
        if (target.error) return target.error;

        const emoji = String(body.emoji ?? "");
        if (!REACTIONS.includes(emoji) && !CUSTOM_REACTION_RE.test(emoji)) {
            return json({ error: "That reaction is not allowed." }, 400);
        }

        const messages = (await this.ctx.storage.get(`m:${target.key}`)) || [];
        const message = messages.find((m) => m.id === Number(body.id));
        if (!message) return json({ error: "Message not found." }, 404);

        const reactions = message.reactions || {};
        const users = has(reactions, emoji) ? reactions[emoji] : [];
        const at = users.indexOf(username);
        if (at >= 0) {
            users.splice(at, 1);
        } else {
            if (!has(reactions, emoji) && Object.keys(reactions).length >= MAX_REACTION_TYPES) {
                return json({ error: "Too many different reactions on this message." }, 400);
            }
            users.push(username);
        }
        if (users.length) reactions[emoji] = users;
        else delete reactions[emoji];
        if (Object.keys(reactions).length) message.reactions = reactions;
        else delete message.reactions;

        await this.ctx.storage.put(`m:${target.key}`, messages);
        await this.bumpVersion(target.key);
        if (at < 0) {
            await this.bumpTasks(username.toLowerCase(), { react: 1 });
            if (message.name.toLowerCase() !== username.toLowerCase()) {
                await this.bumpTasks(message.name.toLowerCase(), { liked: 1 });
            }
        }
        return json({ ok: true });
    }

    async deleteMessage(request) {
        const username = await this.sessionUser(request);
        if (!username) return json({ error: "Log in first." }, 401);
        const body = (await this.readBody(request)) || {};
        const target = await this.resolveTarget(username, body, false);
        if (target.error) return target.error;

        const messages = (await this.ctx.storage.get(`m:${target.key}`)) || [];
        const message = messages.find((m) => m.id === Number(body.id));
        if (!message) return json({ error: "Message not found." }, 404);

        const own = message.name.toLowerCase() === username.toLowerCase();
        const moderator = !target.isDm && MODERATORS.includes(roleOf(username));
        if (!own && !moderator) return json({ error: "You can't delete that message." }, 403);

        await this.ctx.storage.put(`m:${target.key}`, messages.filter((m) => m !== message));
        await this.purgeMessageAssets([message]);
        await this.bumpVersion(target.key);
        return json({ ok: true });
    }

    // ---------- summary, search, embeds ----------

    async summary(request) {
        const username = await this.sessionUser(request);
        const ids = Object.keys(CHANNELS);
        const counts = await this.ctx.storage.get(ids.map((c) => `n:${c}`));
        const latest = Object.fromEntries(ids.map((c) => [c, counts.get(`n:${c}`) || 0]));

        let mentions = {};
        let dms = [];
        let groups = [];
        let incoming = [];
        if (username) {
            const lower = username.toLowerCase();
            this.touch(username);
            const found = await this.ctx.storage.get(ids.map((c) => `mn:${c}:${lower}`));
            mentions = Object.fromEntries(ids.map((c) => [c, found.get(`mn:${c}:${lower}`) || 0]));

            const partners = ((await this.ctx.storage.get(`dmx:${lower}`)) || []).slice(0, 50);
            if (partners.length) {
                const keys = partners.map((p) => dmKey(lower, p));
                const dmCounts = await this.many(keys.map((k) => `n:${k}`));
                const users = await this.many(partners.map((p) => `u:${p}`));
                dms = partners.map((p, i) => ({
                    user: users.get(`u:${p}`)?.username || p,
                    latest: dmCounts.get(`n:${keys[i]}`) || 0,
                }));
            }

            const groupIds = ((await this.ctx.storage.get(`gx:${lower}`)) || []).slice(0, MAX_GROUPS);
            if (groupIds.length) {
                const metas = await this.many(groupIds.map((g) => `gm:${g}`));
                const gCounts = await this.many(groupIds.map((g) => `n:g:${g}`));
                const memberNames = new Set();
                for (const meta of metas.values()) meta.members.forEach((n) => memberNames.add(n));
                const users = await this.many([...memberNames].map((n) => `u:${n}`));
                groups = groupIds
                    .filter((g) => metas.has(`gm:${g}`))
                    .map((g) => {
                        const meta = metas.get(`gm:${g}`);
                        return {
                            id: g,
                            name: meta.name,
                            owner: users.get(`u:${meta.owner}`)?.username || meta.owner,
                            members: meta.members.map((n) => users.get(`u:${n}`)?.username || n),
                            latest: gCounts.get(`n:g:${g}`) || 0,
                            call: this.roomSockets(g).map((ws) => ws.deserializeAttachment().user),
                        };
                    });
            }

            const fr = await this.loadFriends(lower);
            if (fr.incoming.length) {
                const users = await this.many(fr.incoming.map((n) => `u:${n}`));
                incoming = fr.incoming.map((n) => users.get(`u:${n}`)?.username || n);
            }
        }

        const now = Date.now();
        const fresh = [...this.presence].filter(([, seen]) => now - seen.time <= PRESENCE_MS).slice(0, 200);
        const presenceUsers = await this.many(fresh.map(([lower]) => `u:${lower}`));
        const online = [];
        for (const [lower, seen] of fresh) {
            const status = this.effectiveStatus(lower, presenceUsers.get(`u:${lower}`));
            if (status !== "offline") online.push({ user: seen.name, status });
        }
        await this.loadMod();
        const warning = username ? (this.modMap.get(username.toLowerCase())?.warnings || []).find((w) => !w.ack) : null;
        const notice = warning ? { id: warning.id, by: warning.by, reason: warning.reason } : null;
        return json({ latest, mentions, dms, groups, incoming, online, notice });
    }

    async searchUsers(request, searchParams) {
        if (!(await this.sessionUser(request))) return json({ users: [] }, 401);
        const q = String(searchParams.get("q") ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20);
        const list = await this.ctx.storage.list({ prefix: `u:${q}`, limit: 8 });
        return json({ users: [...list.values()].map((u) => u.username) });
    }

    /** Title/author for a YouTube link. Only a validated 11-character video id is ever fetched. */
    async youtubeEmbed(searchParams) {
        const id = String(searchParams.get("v") ?? "");
        if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return json({ error: "Invalid video id." }, 400);

        const cached = this.embeds.get(id);
        if (cached && Date.now() - cached.time < EMBED_TTL_MS) return json(cached.data);

        const now = Date.now();
        this.embedHits = this.embedHits.filter((t) => now - t < 60000);
        if (this.embedHits.length >= EMBED_PER_MINUTE) return json({ error: "Try again shortly." }, 429);
        this.embedHits.push(now);

        try {
            const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(
                `https://www.youtube.com/watch?v=${id}`,
            )}`;
            const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
            if (!res.ok) return json({ error: "Video not found." }, 404);
            const info = await res.json();
            const data = {
                id,
                title: String(info.title ?? "").slice(0, 200),
                author: String(info.author_name ?? "").slice(0, 100),
            };
            if (this.embeds.size > 200) this.embeds.clear();
            this.embeds.set(id, { time: now, data });
            return json(data);
        } catch {
            return json({ error: "Could not load video info." }, 502);
        }
    }
}

export default {
    async fetch(request, env) {
        const { pathname } = new URL(request.url);
        if (pathname.startsWith("/api/chat") || pathname.startsWith("/api/auth/") || pathname.startsWith("/api/site/")) {
            const room = env.CHAT.get(env.CHAT.idFromName("main"));
            return room.fetch(request);
        }
        return env.ASSETS.fetch(request);
    },
};
