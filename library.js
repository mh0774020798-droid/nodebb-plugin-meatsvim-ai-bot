'use strict';

/*
 * AI Bot for NodeBB — floating assistant for logged-in members.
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
const DEFAULTS = {
	enabled: '1',
	title: 'עוזר הפורום',
	subtitle: 'שאל אותי כל דבר על השימוש בפורום',
	welcome: 'היי! אני העוזר של הפורום. אפשר לשאול אותי איך לפתוח נושא, איך לחפש, מה ההרשאות שלך וכל דבר אחר שקשור לשימוש בפורום.',
	placeholder: 'כתוב שאלה…',
	baseUrl: chat.DEFAULT_BASE_URL,
	model: chat.DEFAULT_MODEL,
	apiKey: '',
	temperature: '0.4',
	maxTokens: '700',
	rateLimit: '30',
	includeForum: '1',
	prompt: DEFAULT_PROMPT,
	guide: DEFAULT_GUIDE,
	contributeGroups: '',
};
const PAGE_SIZE = 200;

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

async function isAdmin(uid) {
	return user.isAdministrator(uid);
}

async function requireAdmin(req) {
	if (!(await isAdmin(req.uid))) {
		const err = new Error('[[error:no-privileges]]');
		err.status = 403;
		throw err;
	}
}

async function canContribute(uid, settings) {
	if (await isAdmin(uid)) {
		return true;
	}
	const chosen = parseGroups(settings.contributeGroups);
	if (!chosen.length) {
		return false;
	}
	const membership = await groups.isMemberOfGroups(uid, chosen);
	return Array.isArray(membership) && membership.some(Boolean);
}

function clean(value, max) {
	return String(value == null ? '' : value).trim().slice(0, max);
}

// ---------------------------------------------------------------- hooks
plugin.init = async function ({ router }) {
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
			title: 'AI Bot',
			settingsJSON: JSON.stringify(safe),
			hasKey: !!String(settings.apiKey || '').trim(),
			groupsJSON: JSON.stringify(visible),
			entriesJSON: JSON.stringify(await knowledge.getEntries()),
			pendingJSON: JSON.stringify(await knowledge.listPending()),
		});
	});

	winston.info('[ai-bot] ready');
};

plugin.addRoutes = async function ({ router, middleware, helpers }) {
	const guard = [middleware.ensureLoggedIn];
	const wrap = fn => async (req, res) => {
		try {
			helpers.formatApiResponse(200, res, await fn(req));
		} catch (err) {
			winston.warn(`[ai-bot] ${err.message}`);
			const status = err.status || /invalid|empty/.test(String(err.message)) ? 400 : 500;
			helpers.formatApiResponse(status, res, err);
		}
	};

	// ---- forum side ----
	routeHelpers.setupApiRoute(router, 'get', '/ai-bot/state', guard, wrap(async (req) => {
		const settings = await getSettings();
		return {
			enabled: isOn(settings.enabled, true),
			title: settings.title,
			subtitle: settings.subtitle,
			welcome: settings.welcome,
			placeholder: settings.placeholder,
			canContribute: await canContribute(req.uid, settings),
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
			knowledge.getEntries(),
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

		const reply = await chat.complete({
			settings,
			messages: [{ role: 'system', content: system }, ...messages, { role: 'user', content: message }],
		});
		return { reply };
	}));

	routeHelpers.setupApiRoute(router, 'post', '/ai-bot/contribute', guard, wrap(async (req) => {
		const settings = await getSettings();
		if (!(await canContribute(req.uid, settings))) {
			throw new Error('[[ai-bot:error-no-privileges]]');
		}
		const fields = await user.getUserFields(req.uid, ['username']).catch(() => ({}));
		const item = await knowledge.addPending({
			title: clean(req.body && req.body.title, knowledge.MAX_TITLE),
			content: clean(req.body && req.body.content, knowledge.MAX_CONTENT),
			uid: req.uid,
			username: fields.username || '',
		});
		return { ok: true, id: item.id };
	}));

	// ---- admin side ----
	routeHelpers.setupApiRoute(router, 'get', '/ai-bot/admin/data', guard, wrap(async (req) => {
		await requireAdmin(req);
		return {
			entries: await knowledge.getEntries(),
			pending: await knowledge.listPending(),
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
		return { removed: await knowledge.removeEntry(String(req.params.id)) };
	}));

	routeHelpers.setupApiRoute(router, 'post', '/ai-bot/pending/:id/approve', guard, wrap(async (req) => {
		await requireAdmin(req);
		const entry = await knowledge.approvePending(String(req.params.id));
		return { entry };
	}));

	routeHelpers.setupApiRoute(router, 'delete', '/ai-bot/pending/:id', guard, wrap(async (req) => {
		await requireAdmin(req);
		return { removed: await knowledge.removePending(String(req.params.id)) };
	}));
};

plugin.addAdminNavigation = async function (header) {
	header.plugins.push({
		route: '/plugins/ai-bot',
		icon: 'fa-robot',
		name: 'AI Bot',
	});
	return header;
};

module.exports = plugin;
