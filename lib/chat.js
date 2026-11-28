'use strict';

/*
 * AI Bot — model call (OpenAI-compatible chat completions), rate limiting and forum context.
 */

const db = require.main.require('./src/database');
const categories = require.main.require('./src/categories');
const topics = require.main.require('./src/topics');

const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_MODEL = 'gpt-4o-mini';
const TIMEOUT_MS = 60000;

function num(value, fallback) {
	const n = parseFloat(value);
	return Number.isFinite(n) ? n : fallback;
}

/** Simple per-user hourly limit, stored with a TTL so it cleans itself up. */
async function checkRateLimit(uid, limit) {
	limit = parseInt(limit, 10);
	if (!limit || limit <= 0) {
		return;
	}
	const key = `ai-bot:rate:${uid}:${Math.floor(Date.now() / 3600000)}`;
	const count = await db.incr(key);
	if (count === 1) {
		await db.expire(key, 3700);
	}
	if (count > limit) {
		throw new Error('[[ai-bot:error-rate-limit]]');
	}
}

/** A small, safe snapshot of the forum to ground the answers. */
async function forumData() {
	const out = { name: '', categories: [], topics: [] };
	try {
		const cids = await db.getSortedSetRange('categories:cid', 0, 19);
		const cats = cids.length ? await categories.getCategoriesFields(cids, ['name']) : [];
		out.categories = (cats || []).filter(Boolean).map(c => c.name).filter(Boolean);
	} catch (err) {
		// categories may be unreadable for some setups — ignore
	}
	try {
		const tids = await db.getSortedSetRevRange('topics:recent', 0, 9);
		const list = tids.length ? await topics.getTopicsFields(tids, ['title']) : [];
		out.topics = (list || []).filter(Boolean).map(t => t.title).filter(Boolean);
	} catch (err) {
		// ignore
	}
	return out;
}

async function complete({ settings, messages }) {
	const apiKey = String((settings && settings.apiKey) || '').trim();
	if (!apiKey) {
		throw new Error('[[ai-bot:error-no-key]]');
	}
	if (typeof fetch !== 'function') {
		throw new Error('[[ai-bot:error-upstream]]');
	}

	const baseUrl = String((settings && settings.baseUrl) || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
	const model = String((settings && settings.model) || DEFAULT_MODEL).trim();
	const temperature = num(settings && settings.temperature, 0.4);
	const maxTokens = parseInt((settings && settings.maxTokens), 10) || 700;

	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
	let response;
	try {
		response = await fetch(`${baseUrl}/chat/completions`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${apiKey}`,
			},
			body: JSON.stringify({
				model,
				messages,
				temperature,
				max_tokens: maxTokens,
			}),
			signal: controller.signal,
		});
	} catch (err) {
		throw new Error('[[ai-bot:error-upstream]]');
	} finally {
		clearTimeout(timer);
	}

	if (!response.ok) {
		const text = await response.text().catch(() => '');
		const err = new Error('[[ai-bot:error-upstream]]');
		err.status = response.status;
		err.detail = text.slice(0, 400);
		throw err;
	}

	const data = await response.json().catch(() => null);
	const reply = data && data.choices && data.choices[0] && data.choices[0].message
		? String(data.choices[0].message.content || '').trim()
		: '';
	if (!reply) {
		throw new Error('[[ai-bot:error-empty-reply]]');
	}
	return reply;
}

module.exports = { checkRateLimit, forumData, complete, DEFAULT_BASE_URL, DEFAULT_MODEL };
