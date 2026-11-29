'use strict';

/*
 * AI Bot — knowledge storage.
 *  - entries:  approved knowledge + auto-accepted user contributions, stored as
 *              JSON strings in the list ai-bot:entries
 *  - every contribution is validated, accepted automatically, and grants
 *    reputation to its author; the daily job re-validates everything.
 */

const db = require.main.require('./src/database');
const { DEFAULT_GUIDE, DEFAULT_PROMPT } = require('./guide');

const ENTRIES_KEY = 'ai-bot:entries';
const MAX_ENTRIES = 400;
const MAX_TITLE = 120;
const MAX_CONTENT = 4000;
const MIN_CONTENT = 80;
const MIN_WORDS = 12;
const MAX_URLS = 3;
const RELEVANT_ENTRIES = 5;

function newId() {
	return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function parse(raw) {
	try {
		const item = JSON.parse(raw);
		return item && typeof item === 'object' ? item : null;
	} catch (err) {
		return null;
	}
}

async function readList() {
	const raw = await db.getListRange(ENTRIES_KEY, 0, -1);
	return (raw || []).map(parse).filter(Boolean);
}

function text(value, max) {
	return String(value == null ? '' : value).trim().slice(0, max);
}

function norm(value) {
	return String(value || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function words(value) {
	return String(value || '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s]/gu, ' ')
		.split(/\s+/)
		.filter(w => w.length > 1);
}

function urlCount(value) {
	return (String(value || '').match(/https?:\/\//gi) || []).length;
}

function looksSpammy(value) {
	if (urlCount(value) > MAX_URLS) {
		return true;
	}
	if (/(.)\1{9,}/u.test(String(value || ''))) {
		return true;
	}
	const list = words(value);
	if (list.length >= 20) {
		const unique = new Set(list);
		if (unique.size / list.length < 0.35) {
			return true;
		}
	}
	return false;
}

function similarity(a, b) {
	const left = new Set(words(a));
	const right = new Set(words(b));
	if (!left.size || !right.size) {
		return 0;
	}
	let shared = 0;
	left.forEach((word) => {
		if (right.has(word)) {
			shared += 1;
		}
	});
	return shared / Math.min(left.size, right.size);
}

/** Quality gate: short, thin, spammy or duplicate knowledge is rejected. */
function evaluate({ title, content }, others) {
	const cleanTitle = text(title, MAX_TITLE);
	const cleanContent = text(content, MAX_CONTENT);
	if (!cleanTitle || !cleanContent) {
		return { ok: false, reason: '[[ai-bot:reason-empty]]' };
	}
	if (cleanContent.length < MIN_CONTENT) {
		return { ok: false, reason: '[[ai-bot:reason-short]]' };
	}
	if (words(cleanContent).length < MIN_WORDS) {
		return { ok: false, reason: '[[ai-bot:reason-thin]]' };
	}
	if (looksSpammy(cleanContent)) {
		return { ok: false, reason: '[[ai-bot:reason-spam]]' };
	}
	const list = (others || []).filter(item => item && item.id);
	if (list.some(item => norm(item.title) === norm(cleanTitle))) {
		return { ok: false, reason: '[[ai-bot:reason-duplicate]]' };
	}
	if (list.some(item => similarity(item.content, cleanContent) > 0.8)) {
		return { ok: false, reason: '[[ai-bot:reason-duplicate]]' };
	}
	return { ok: true, reason: '' };
}

// ---------------------------------------------------------------- entries
async function getEntries({ validOnly } = {}) {
	const all = await readList();
	return validOnly ? all.filter(item => item.valid !== false) : all;
}

async function summary() {
	const all = await readList();
	const contributions = all.filter(item => item.source === 'user');
	return {
		total: all.length,
		valid: all.filter(item => item.valid !== false).length,
		invalid: all.filter(item => item.valid === false).length,
		contributions: contributions.length,
		contributors: new Set(contributions.map(item => item.uid).filter(Boolean)).size,
	};
}

async function countByUser(uid) {
	const all = await readList();
	return all.filter(item => item.uid === uid).length;
}

async function removeEntry(id) {
	const all = await readList();
	const found = all.find(item => item.id === id);
	if (!found) {
		return null;
	}
	await db.listRemove(ENTRIES_KEY, JSON.stringify(found), 0);
	return found;
}

async function addEntry({ title, content }) {
	const all = await readList();
	if (all.length >= MAX_ENTRIES) {
		throw new Error('[[ai-bot:error-contribute-full]]');
	}
	const entry = {
		id: newId(),
		title: text(title, MAX_TITLE),
		content: text(content, MAX_CONTENT),
		source: 'staff',
		uid: 0,
		username: '',
		ts: Date.now(),
		valid: true,
		reason: '',
		reputation: 0,
		repValue: 0,
	};
	if (!entry.title || !entry.content) {
		throw new Error('[[ai-bot:error-contribute-empty]]');
	}
	await db.listAppend(ENTRIES_KEY, JSON.stringify(entry));
	return entry;
}

/**
 * A member contribution: validated, accepted immediately, and worth `rep`
 * reputation points while it stays valid.
 */
async function addContribution({ title, content, uid, username, rep }) {
	const all = await readList();
	if (all.length >= MAX_ENTRIES) {
		throw new Error('[[ai-bot:error-contribute-full]]');
	}

	const check = evaluate({ title, content }, all);
	const repValue = Math.max(0, parseInt(rep, 10) || 0);
	const entry = {
		id: newId(),
		title: text(title, MAX_TITLE),
		content: text(content, MAX_CONTENT),
		source: 'user',
		uid: parseInt(uid, 10) || 0,
		username: String(username || '').slice(0, 60),
		ts: Date.now(),
		valid: check.ok,
		reason: check.reason,
		reputation: check.ok ? repValue : 0,
		repValue,
	};

	if (!entry.title || !entry.content) {
		throw new Error('[[ai-bot:error-contribute-empty]]');
	}

	await db.listAppend(ENTRIES_KEY, JSON.stringify(entry));
	return { entry, ok: check.ok, reason: check.reason };
}

/**
 * Re-runs the quality gate on every entry. Returns the reputation deltas the
 * caller must apply (staff entries never carry reputation).
 */
async function revalidateAll() {
	const all = await readList();
	const changes = [];

	for (const entry of all) {
		const original = { ...entry };
		const others = all.filter(item => item.id !== entry.id);
		const check = evaluate(entry, others);
		let delta = 0;
		let changed = false;

		if (check.ok && entry.valid === false) {
			entry.valid = true;
			entry.reason = '';
			const want = Math.max(0, parseInt(entry.repValue, 10) || 0);
			const held = Math.max(0, parseInt(entry.reputation, 10) || 0);
			delta = Math.max(0, want - held);
			entry.reputation = held + delta;
			changed = true;
		} else if (!check.ok && entry.valid !== false) {
			entry.valid = false;
			entry.reason = check.reason;
			const held = Math.max(0, parseInt(entry.reputation, 10) || 0);
			delta = -held;
			entry.reputation = 0;
			changed = true;
		}

		if (!changed) {
			continue;
		}
		await db.listRemove(ENTRIES_KEY, JSON.stringify(original), 0);
		await db.listAppend(ENTRIES_KEY, JSON.stringify(entry));
		changes.push({
			id: entry.id,
			uid: entry.uid || 0,
			title: entry.title,
			valid: entry.valid,
			reason: entry.reason,
			delta,
		});
	}

	return changes;
}

// ---------------------------------------------------------------- prompt
function tokens(value) {
	return String(value || '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s]/gu, ' ')
		.split(/\s+/)
		.filter(w => w.length > 2);
}

/** Picks the entries whose words overlap the question most. */
function pickRelevant(entries, message, limit = RELEVANT_ENTRIES) {
	const list = (entries || []).filter(entry => entry && entry.valid !== false);
	const wanted = new Set(tokens(message));
	if (!wanted.size) {
		return list.slice(-limit);
	}
	return list
		.map((entry) => {
			const hay = tokens(`${entry.title} ${entry.content}`);
			let score = 0;
			hay.forEach((word) => {
				if (wanted.has(word)) {
					score += 1;
				}
			});
			if (tokens(entry.title).some(word => wanted.has(word))) {
				score += 2;
			}
			return { entry, score };
		})
		.filter(item => item.score > 0)
		.sort((a, b) => b.score - a.score)
		.slice(0, limit)
		.map(item => item.entry);
}

function buildSystemPrompt({ settings, entries, message, user, forum }) {
	const parts = [];
	parts.push(String((settings && settings.prompt) || DEFAULT_PROMPT).trim());
	parts.push(`שם הפורום: ${(forum && forum.name) || 'הפורום'}.`);

	if (user && user.username) {
		parts.push(`המשתמש ששואל: ${user.username}.`);
	}

	const guide = String((settings && settings.guide) || '').trim() || DEFAULT_GUIDE;
	if (guide) {
		parts.push('--- מדריך השימוש בפורום ---\n' + guide);
	}

	const relevant = pickRelevant(entries || [], message);
	if (relevant.length) {
		const body = relevant
			.map(entry => `### ${entry.title}\n${entry.content}`)
			.join('\n\n');
		parts.push('--- ידע נוסף רלוונטי ---\n' + body);
	}

	if (forum) {
		const lines = [];
		if (forum.categories && forum.categories.length) {
			lines.push('קטגוריות: ' + forum.categories.join(', '));
		}
		if (forum.topics && forum.topics.length) {
			lines.push('נושאים אחרונים: ' + forum.topics.join(' | '));
		}
		if (lines.length) {
			parts.push('--- נתוני הפורום עכשיו ---\n' + lines.join('\n'));
		}
	}

	parts.push('ענה בעברית אלא אם המשתמש כתב בשפה אחרת. אם המידע חסר — אמור שאין לך אותו והפנה לצוות.');
	return parts.join('\n\n');
}

module.exports = {
	getEntries,
	summary,
	countByUser,
	addEntry,
	addContribution,
	removeEntry,
	revalidateAll,
	evaluate,
	buildSystemPrompt,
	MAX_TITLE,
	MAX_CONTENT,
};
