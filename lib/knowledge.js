'use strict';

/*
 * AI Bot — knowledge storage.
 *  - entries:  approved knowledge, stored as JSON strings in the list ai-bot:entries
 *  - pending:  user contributions waiting for staff approval, in ai-bot:pending
 */

const db = require.main.require('./src/database');
const { DEFAULT_GUIDE, DEFAULT_PROMPT } = require('./guide');

const ENTRIES_KEY = 'ai-bot:entries';
const PENDING_KEY = 'ai-bot:pending';
const MAX_ENTRIES = 300;
const MAX_PENDING = 200;
const MAX_TITLE = 120;
const MAX_CONTENT = 4000;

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

async function readList(key) {
	const raw = await db.getListRange(key, 0, -1);
	return (raw || []).map(parse).filter(Boolean);
}

// ---------------------------------------------------------------- entries
async function getEntries() {
	return readList(ENTRIES_KEY);
}

async function addEntry({ title, content }) {
	title = String(title || '').trim().slice(0, MAX_TITLE);
	content = String(content || '').trim().slice(0, MAX_CONTENT);
	if (!title || !content) {
		throw new Error('[[ai-bot:error-contribute-empty]]');
	}
	const entries = await getEntries();
	if (entries.length >= MAX_ENTRIES) {
		throw new Error('[[ai-bot:error-contribute-full]]');
	}
	const entry = { id: newId(), title, content };
	await db.listAppend(ENTRIES_KEY, JSON.stringify(entry));
	return entry;
}

async function removeEntry(id) {
	const entries = await getEntries();
	const found = entries.find(e => e.id === id);
	if (found) {
		await db.listRemove(ENTRIES_KEY, JSON.stringify(found), 0);
	}
	return !!found;
}

// ---------------------------------------------------------------- pending
async function listPending() {
	return readList(PENDING_KEY);
}

async function addPending({ title, content, uid, username }) {
	title = String(title || '').trim().slice(0, MAX_TITLE);
	content = String(content || '').trim().slice(0, MAX_CONTENT);
	if (!title || !content) {
		throw new Error('[[ai-bot:error-contribute-empty]]');
	}
	const pending = await listPending();
	if (pending.length >= MAX_PENDING) {
		throw new Error('[[ai-bot:error-contribute-full]]');
	}
	const item = { id: newId(), title, content, uid, username, ts: Date.now() };
	await db.listAppend(PENDING_KEY, JSON.stringify(item));
	return item;
}

async function removePending(id) {
	const pending = await listPending();
	const found = pending.find(e => e.id === id);
	if (found) {
		await db.listRemove(PENDING_KEY, JSON.stringify(found), 0);
	}
	return !!found;
}

async function approvePending(id) {
	const pending = await listPending();
	const found = pending.find(e => e.id === id);
	if (!found) {
		return null;
	}
	const entry = await addEntry({ title: found.title, content: found.content });
	await removePending(id);
	return entry;
}

// ---------------------------------------------------------------- prompt
function tokens(text) {
	return String(text || '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s]/gu, ' ')
		.split(/\s+/)
		.filter(w => w.length > 2);
}

/** Picks the entries whose words overlap the question most. */
function pickRelevant(entries, message, limit = 4) {
	const words = new Set(tokens(message));
	if (!words.size) {
		return entries.slice(-limit);
	}
	return entries
		.map((entry) => {
			const hay = tokens(`${entry.title} ${entry.content}`);
			let score = 0;
			hay.forEach((w) => { if (words.has(w)) { score += 1; } });
			if (tokens(entry.title).some(w => words.has(w))) {
				score += 2;
			}
			return { entry, score };
		})
		.filter(x => x.score > 0)
		.sort((a, b) => b.score - a.score)
		.slice(0, limit)
		.map(x => x.entry);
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

	const relevant = pickRelevant(entries || [], message, 4);
	if (relevant.length) {
		const body = relevant
			.map(e => `### ${e.title}\n${e.content}`)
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
	addEntry,
	removeEntry,
	listPending,
	addPending,
	removePending,
	approvePending,
	buildSystemPrompt,
	MAX_TITLE,
	MAX_CONTENT,
};
