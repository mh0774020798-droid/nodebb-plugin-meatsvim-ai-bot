'use strict';

/*
 * AI Bot for NodeBB — forum bot for logged-in members: side navigation icon,
 * floating chat panel, Gemini / OpenAI-compatible models, knowledge guide,
 * user contributions with reputation and a daily validity check.
 * Built by מעצבים טופ — https://meatsvim.top
 */

const nconf = require.main.require('nconf');
const winston = require.main.require('winston');

const db = require.main.require('./src/database');
const meta = require.main.require('./src/meta');
const user = require.main.require('./src/user');
const groups = require.main.require('./src/groups');
const routeHelpers = require.main.require('./src/routes/helpers');

const knowledge = require('./lib/knowledge');
const chat = require('./lib/chat');
const { DEFAULT_GUIDE, DEFAULT_PROMPT } = require('./lib/guide');

const SETTINGS_KEY = 'ai-bot';
const STATS_KEY = 'ai-bot:stats';
const CHECK_KEY = 'ai-bot:lastcheck';
const DAY = 24 * 60 * 60 * 1000;

const DEFAULTS = {
	enabled: '1',
	title: 'פורום בוט',
	subtitle: 'עוזר חכם לכל השימוש בפורום',
	welcome: 'שלום! אני פורום בוט — העוזר של הפורום. אפשר לשאול אותי איך לפתוח נושא, איך לחפש, איך לערוך הודעה, מה ההרשאות שלך, איך עובד המוניטין ועוד.',
	placeholder: 'כתוב שאלה…',
	provider: 'gemini',
	model: chat.PROVIDERS.gemini.model,
	baseUrl: chat.PROVIDERS.openai.baseUrl,
	apiKey: '',
	temperature: '0.4',
	maxTokens: '800',
	rateLimit: '40',
	includeForum: '1',
	prompt: DEFAULT_PROMPT,
	guide: DEFAULT_GUIDE,
	contributeGroups: 'registered-users',
	contributeRep: '1',
};

const plugin = {};

// ---------------------------------------------------------------- settings
async function getSettings() {
	const saved = (await meta.settings.get(SETTINGS_KEY)) || {};
	return { ...DEFAULTS, ...saved };
}

function isOn(value, fallback = true) {
	if (value === undefined || value === null || value === '') {
		return fallback;
	}
	return value === true || value === '1' || value === 1 || value === 'true';
}

function parseGroups(value) {
	if (Array.isArray(value)) {
		return value.map(String).map(s => s.trim()).filter(Boolean);
	}
	return String(value || '').split(',').map(s => s.trim()).filter(Boolean);
}

function clean(value, max) {
	return String(value == null ? '' : value).trim().slice(0, max);
}

function repPerToken(settings) {
	const value = parseInt(settings && settings.contributeRep, 10);
	return Number.isFinite(value) && value > 0 ? value : 0;
}

async function canContribute(uid, settings) {
	if (await user.isAdministrator(uid)) {
		return true;
	}
	const chosen = parseGroups(settings.contributeGroups);
	if (!chosen.length) {
		return false;
	}
	const membership = await groups.isMemberOfGroups(uid, chosen);
	return Array.isArray(membership) && membership.some(Boolean);
}

async function requireAdmin(req) {
	if (!(await user.isAdministrator(req.uid))) {
		const err = new Error('[[error:no-privileges]]');
		err.status = 403;
		throw err;
	}
}

// ---------------------------------------------------------------- reputation
/** Adds (or removes) reputation points, never dropping below zero. */
async function grantReputation(uid, delta) {
	uid = parseInt(uid, 10);
	delta = parseInt(delta, 10);
	if (!uid || !delta) {
		return null;
	}
	try {
		const score = parseInt(await db.sortedSetScore('users:reputation', uid), 10) || 0;
		const next = Math.max(0, score + delta);
		await db.sortedSetAdd('users:reputation', next, uid);
		return next;
	} catch (err) {
		winston.warn(`[ai-bot] reputation update failed for ${uid}: ${err.message}`);
		return null;
	}
}

async function getStats() {
	const [entryStats, keys, lastCheck] = await Promise.all([
		knowledge.summary(),
		chat.listKeys(),
		db.get(CHECK_KEY),
	]);
	return {
		...entryStats,
		lastCheck: parseInt(lastCheck, 10) || 0,
		keys: {
			total: keys.length,
			ok: keys.filter(k => k.status === 'ok').length,
			invalid: keys.filter(k => k.status === 'invalid').length,
		},
	};
}

/**
 * Daily validation: re-checks every knowledge entry (raising or lowering the
 * author's reputation) and every stored API key.
 */
async function dailyCheck(force) {
	const last = parseInt(await db.get(CHECK_KEY), 10) || 0;
	if (!force && Date.now() - last < DAY) {
		return { skipped: true, at: last };
	}

	const changes = await knowledge.revalidateAll();
	let up = 0;
	let down = 0;
	for (const change of changes) {
		if (!change.uid || !change.delta) {
			continue;
		}
		await grantReputation(change.uid, change.delta);
		if (change.delta > 0) {
			up += 1;
		} else {
			down += 1;
		}
	}

	const keys = await chat.healthCheck().catch((err) => {
		winston.warn(`[ai-bot] key check failed: ${err.message}`);
		return { total: 0, ok: 0, invalid: 0, error: err.message };
	});

	await db.set(CHECK_KEY, Date.now());
	await db.setObject(STATS_KEY, { lastCheck: Date.now(), lastUp: up, lastDown: down });
	return { at: Date.now(), changed: changes.length, up, down, keys };
}

// ---------------------------------------------------------------- hooks
plugin.init = async function ({ router, middleware }) {
	if (plugin._inited) {
		return;
	}
	plugin._inited = true;

	routeHelpers.setupAdminPageRoute(router, '/admin/plugins/ai-bot', async (req, res) => {
		const settings = await getSettings();
		const names = await db.getSortedSetRange('groups:createtime', 0, -1);
		const hidden = ['guests', 'spiders', 'banned-users', 'unverified-users', 'registered-users'];
		const visible = (names || [])
			.filter(name => name && !groups.isPrivilegeGroup(name) && !name.startsWith('cid:') && !hidden.includes(name))
			.sort();

		const safe = { ...settings };
		delete safe.apiKey; // never send the key to the browser

		res.render('admin/plugins/ai-bot', {
			title: 'פורום בוט',
			settingsJSON: JSON.stringify(safe),
			hasKey: !!String(settings.apiKey || '').trim(),
			groupsJSON: JSON.stringify(visible),
			entriesJSON: JSON.stringify(await knowledge.getEntries()),
			keysJSON: JSON.stringify(await chat.listKeys()),
			statsJSON: JSON.stringify(await getStats()),
		});
	});

	// Sidebar/navigation entries may point here; send members back to the forum
	// with a flag that opens the panel.
	router.get('/ai-bot', middleware.ensureLoggedIn, (req, res) => {
		res.redirect(`${nconf.get('relative_path') || ''}/?ai-bot=open`);
	});

	setTimeout(() => {
		dailyCheck(false).catch(err => winston.warn(`[ai-bot] daily check: ${err.message}`));
	}, 90 * 1000);
	const timer = setInterval(() => {
		dailyCheck(false).catch(err => winston.warn(`[ai-bot] daily check: ${err.message}`));
	}, 60 * 60 * 1000);
	if (timer && timer.unref) {
		timer.unref();
	}

	winston.info('[ai-bot] ready');
};

plugin.addRoutes = async function ({ router, middleware, helpers }) {
	const guard = [middleware.ensureLoggedIn];
	const wrap = fn => async (req, res) => {
		try {
			helpers.formatApiResponse(200, res, await fn(req));
		} catch (err) {
			winston.warn(`[ai-bot] ${err.message}`);
			const known = /invalid|empty|disabled|no-key|no-privileges|contribute|rate-limit|key|blocked/.test(String(err.message));
			const status = err.status || (known ? 400 : 500);
			helpers.formatApiResponse(status, res, err);
		}
	};

	// ---- forum side ----
	routeHelpers.setupApiRoute(router, 'get', '/ai-bot/state', guard, wrap(async (req) => {
		const settings = await getSettings();
		const [reputation, contributions] = await Promise.all([
			db.sortedSetScore('users:reputation', req.uid).catch(() => 0),
			knowledge.countByUser(req.uid).catch(() => 0),
		]);
		return {
			enabled: isOn(settings.enabled, true),
			title: settings.title,
			subtitle: settings.subtitle,
			welcome: settings.welcome,
			placeholder: settings.placeholder,
			canContribute: await canContribute(req.uid, settings),
			repPerToken: repPerToken(settings),
			contributions,
			reputation: parseInt(reputation, 10) || 0,
		};
	}));

	routeHelpers.setupApiRoute(router, 'post', '/ai-bot/chat', guard, wrap(async (req) => {
		const settings = await getSettings();
		if (!isOn(settings.enabled, true)) {
			throw new Error('[[ai-bot:error-disabled]]');
		}

		const message = clean(req.body && req.body.message, 2000);
		if (!message) {
			throw new Error('[[ai-bot:error-empty]]');
		}
		await chat.checkRateLimit(req.uid, settings.rateLimit);

		const history = Array.isArray(req.body && req.body.history) ? req.body.history : [];
		const messages = history
			.filter(m => m && ['user', 'assistant'].includes(m.role))
			.slice(-8)
			.map(m => ({ role: m.role, content: clean(m.content, 2000) }))
			.filter(m => m.content);

		const [fields, entries, forum] = await Promise.all([
			user.getUserFields(req.uid, ['username']).catch(() => ({})),
			knowledge.getEntries({ validOnly: true }),
			isOn(settings.includeForum, true) ? chat.forumData() : Promise.resolve(null),
		]);
		if (forum) {
			forum.name = meta.config.title || meta.config.browserTitle || '';
		}

		const system = knowledge.buildSystemPrompt({
			settings,
			entries,
			message,
			user: fields,
			forum,
		});

		const result = await chat.complete({
			settings,
			system,
			messages: [...messages, { role: 'user', content: message }],
		});
		return { reply: result.reply, model: result.model, provider: result.provider };
	}));

	routeHelpers.setupApiRoute(router, 'post', '/ai-bot/contribute', guard, wrap(async (req) => {
		const settings = await getSettings();
		if (!(await canContribute(req.uid, settings))) {
			throw new Error('[[ai-bot:error-no-privileges]]');
		}
		const fields = await user.getUserFields(req.uid, ['username']).catch(() => ({}));
		const rep = repPerToken(settings);
		const result = await knowledge.addContribution({
			title: clean(req.body && req.body.title, knowledge.MAX_TITLE),
			content: clean(req.body && req.body.content, knowledge.MAX_CONTENT),
			uid: req.uid,
			username: fields.username || '',
			rep,
		});

		let reputation = null;
		if (result.ok && rep > 0) {
			reputation = await grantReputation(req.uid, rep);
		}

		return {
			ok: result.ok,
			accepted: result.ok,
			reason: result.reason,
			reputation,
			points: result.ok ? rep : 0,
			id: result.entry.id,
		};
	}));

	// ---- admin side ----
	routeHelpers.setupApiRoute(router, 'get', '/ai-bot/admin/data', guard, wrap(async (req) => {
		await requireAdmin(req);
		return {
			entries: await knowledge.getEntries(),
			keys: await chat.listKeys(),
			stats: await getStats(),
		};
	}));

	routeHelpers.setupApiRoute(router, 'post', '/ai-bot/entries', guard, wrap(async (req) => {
		await requireAdmin(req);
		return knowledge.addEntry({
			title: clean(req.body && req.body.title, knowledge.MAX_TITLE),
			content: clean(req.body && req.body.content, knowledge.MAX_CONTENT),
		});
	}));

	routeHelpers.setupApiRoute(router, 'delete', '/ai-bot/entries/:id', guard, wrap(async (req) => {
		await requireAdmin(req);
		const removed = await knowledge.removeEntry(String(req.params.id));
		let reputation = null;
		if (removed && removed.reputation) {
			reputation = await grantReputation(removed.uid, -Math.abs(removed.reputation));
		}
		return { removed: !!removed, reputation };
	}));

	routeHelpers.setupApiRoute(router, 'post', '/ai-bot/admin/keys', guard, wrap(async (req) => {
		await requireAdmin(req);
		const key = await chat.addKey({
			label: clean(req.body && req.body.label, 60),
			key: clean(req.body && req.body.key, 400),
			provider: clean(req.body && req.body.provider, 20),
		});
		return { key };
	}));

	routeHelpers.setupApiRoute(router, 'delete', '/ai-bot/admin/keys/:id', guard, wrap(async (req) => {
		await requireAdmin(req);
		return { removed: await chat.removeKey(String(req.params.id)) };
	}));

	routeHelpers.setupApiRoute(router, 'post', '/ai-bot/admin/keys/:id/test', guard, wrap(async (req) => {
		await requireAdmin(req);
		return { key: await chat.testKey(String(req.params.id)) };
	}));

	routeHelpers.setupApiRoute(router, 'post', '/ai-bot/admin/model/test', guard, wrap(async (req) => {
		await requireAdmin(req);
		const settings = await getSettings();
		return chat.testModel({
			settings,
			provider: clean(req.body && req.body.provider, 20) || settings.provider,
			model: clean(req.body && req.body.model, 120) || settings.model,
		});
	}));

	routeHelpers.setupApiRoute(router, 'post', '/ai-bot/admin/check', guard, wrap(async (req) => {
		await requireAdmin(req);
		return dailyCheck(true);
	}));
};

plugin.addAdminNavigation = async function (header) {
	header.plugins.push({
		route: '/plugins/ai-bot',
		icon: 'fa-robot',
		name: 'פורום בוט',
	});
	return header;
};

/** Offered in ACP → Appearance → Navigation as an optional item. */
plugin.addNavigation = async function (navigation) {
	navigation.push({
		id: 'ai-bot',
		route: '/ai-bot',
		title: 'פורום בוט',
		text: 'פורום בוט',
		iconClass: 'fa fa-comments-o',
		enabled: true,
		groups: [],
	});
	return navigation;
};

module.exports = plugin;
