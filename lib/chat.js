'use strict';

/*
 * AI Bot — model providers (Google Gemini / OpenAI-compatible), API-key storage,
 * model discovery, health checks, rate limiting and forum context.
 */

const db = require.main.require('./src/database');
const categories = require.main.require('./src/categories');
const topics = require.main.require('./src/topics');
const winston = require.main.require('winston');

const KEYS_LIST = 'ai-bot:keys';
const TIMEOUT_MS = 60000;

const PROVIDERS = {
	gemini: {
		label: 'Google Gemini',
		baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
		model: 'gemini-2.0-flash',
	},
	openai: {
		label: 'OpenAI-compatible',
		baseUrl: 'https://api.openai.com/v1',
		model: 'gpt-4o-mini',
	},
};

function normalizeProvider(value) {
	return String(value || '').toLowerCase() === 'openai' ? 'openai' : 'gemini';
}

function num(value, fallback) {
	const n = parseFloat(value);
	return Number.isFinite(n) ? n : fallback;
}

function newId() {
	return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function maskKey(key) {
	const value = String(key || '');
	if (value.length <= 10) {
		return value ? '••••' : '';
	}
	return `${value.slice(0, 4)}…${value.slice(-4)}`;
}

function parse(raw) {
	try {
		const item = JSON.parse(raw);
		return item && typeof item === 'object' ? item : null;
	} catch (err) {
		return null;
	}
}

// ---------------------------------------------------------------- keys
async function readKeys() {
	const raw = await db.getListRange(KEYS_LIST, 0, -1);
	return (raw || []).map(parse).filter(item => item && item.key);
}

function publicKey(item) {
	return {
		id: item.id,
		label: item.label || '',
		provider: normalizeProvider(item.provider),
		status: item.status || 'unknown',
		models: Array.isArray(item.models) ? item.models : [],
		checkedAt: item.checkedAt || 0,
		error: item.error || '',
		masked: maskKey(item.key),
	};
}

async function listKeys() {
	const keys = await readKeys();
	return keys.map(publicKey);
}

async function saveKey(item) {
	const keys = await readKeys();
	const index = keys.findIndex(k => k.id === item.id);
	if (index === -1) {
		await db.listAppend(KEYS_LIST, JSON.stringify(item));
	} else {
		await db.listRemove(KEYS_LIST, JSON.stringify(keys[index]));
		await db.listAppend(KEYS_LIST, JSON.stringify(item));
	}
	return publicKey(item);
}

async function removeKey(id) {
	const keys = await readKeys();
	const found = keys.find(k => k.id === id);
	if (!found) {
		return false;
	}
	await db.listRemove(KEYS_LIST, JSON.stringify(found));
	return true;
}

async function markKey(id, status, error) {
	if (!id) {
		return;
	}
	const keys = await readKeys();
	const found = keys.find(k => k.id === id);
	if (!found) {
		return;
	}
	found.status = status;
	found.error = String(error || '').slice(0, 300);
	found.checkedAt = Date.now();
	await saveKey(found);
}

// ---------------------------------------------------------------- http
async function request(url, options) {
	if (typeof fetch !== 'function') {
		throw new Error('[[ai-bot:error-upstream]]');
	}
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
	try {
		return await fetch(url, { ...(options || {}), signal: controller.signal });
	} catch (err) {
		const error = new Error('[[ai-bot:error-upstream]]');
		error.detail = err.message;
		throw error;
	} finally {
		clearTimeout(timer);
	}
}

async function httpError(response) {
	const text = await response.text().catch(() => '');
	let detail = text.slice(0, 400);
	try {
		const parsed = JSON.parse(text);
		detail = (parsed && parsed.error && (parsed.error.message || parsed.error.status)) || detail;
	} catch (err) {
		// keep raw text
	}
	const error = new Error('[[ai-bot:error-upstream]]');
	error.status = response.status;
	error.detail = String(detail || '').slice(0, 400);
	return error;
}

// ---------------------------------------------------------------- models
/** Lists the models a key can actually use with generateContent / chat. */
async function probe({ key, provider, baseUrl }) {
	provider = normalizeProvider(provider);
	if (!String(key || '').trim()) {
		throw new Error('[[ai-bot:error-key-invalid]]');
	}

	if (provider === 'gemini') {
		const response = await request(`${PROVIDERS.gemini.baseUrl}/models?pageSize=200`, {
			headers: { 'x-goog-api-key': String(key).trim() },
		});
		if (!response.ok) {
			throw await httpError(response);
		}
		const data = await response.json().catch(() => ({}));
		return (data.models || [])
			.filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
			.map(m => String(m.name || '').replace(/^models\//, ''))
			.filter(Boolean)
			.sort();
	}

	const base = String(baseUrl || PROVIDERS.openai.baseUrl).trim().replace(/\/+$/, '');
	const response = await request(`${base}/models`, {
		headers: { Authorization: `Bearer ${String(key).trim()}` },
	});
	if (!response.ok) {
		throw await httpError(response);
	}
	const data = await response.json().catch(() => ({}));
	return (data.data || [])
		.map(m => String(m.id || ''))
		.filter(Boolean)
		.sort();
}

async function addKey({ label, key, provider, baseUrl }) {
	key = String(key || '').trim();
	if (!key) {
		throw new Error('[[ai-bot:error-key-invalid]]');
	}
	provider = normalizeProvider(provider);

	let models = [];
	try {
		models = await probe({ key, provider, baseUrl });
	} catch (err) {
		const error = new Error('[[ai-bot:error-key-invalid]]');
		error.detail = err.detail || err.message;
		throw error;
	}

	const keys = await readKeys();
	const existing = keys.find(k => k.key === key);
	const item = existing || { id: newId() };
	item.label = String(label || '').trim().slice(0, 60) || (existing && existing.label) || PROVIDERS[provider].label;
	item.provider = provider;
	item.key = key;
	item.baseUrl = baseUrl ? String(baseUrl).trim() : '';
	item.status = 'ok';
	item.error = '';
	item.models = models;
	item.checkedAt = Date.now();
	return saveKey(item);
}

async function testKey(id) {
	const keys = await readKeys();
	const found = keys.find(k => k.id === id);
	if (!found) {
		throw new Error('[[ai-bot:error-key-invalid]]');
	}
	try {
		found.models = await probe(found);
		found.status = 'ok';
		found.error = '';
	} catch (err) {
		found.status = 'invalid';
		found.error = String(err.detail || err.message || '').slice(0, 300);
	}
	found.checkedAt = Date.now();
	return saveKey(found);
}

/** Re-checks every stored key; used by the daily job and the ACP button. */
async function healthCheck() {
	const keys = await readKeys();
	let ok = 0;
	let invalid = 0;
	for (const item of keys) {
		try {
			item.models = await probe(item);
			item.status = 'ok';
			item.error = '';
			ok += 1;
		} catch (err) {
			item.status = 'invalid';
			item.error = String(err.detail || err.message || '').slice(0, 300);
			invalid += 1;
		}
		item.checkedAt = Date.now();
		await saveKey(item);
	}
	return { total: keys.length, ok, invalid, at: Date.now() };
}

/** Keys that may serve a request, healthy ones first. */
async function pickKeys({ settings, provider }) {
	provider = normalizeProvider(provider);
	const keys = (await readKeys()).filter(k => normalizeProvider(k.provider) === provider);
	const healthy = keys.filter(k => k.status !== 'invalid');
	const ordered = healthy.concat(keys.filter(k => k.status === 'invalid'));
	const candidates = ordered.map(k => ({
		id: k.id,
		key: k.key,
		provider,
		baseUrl: k.baseUrl,
	}));

	if (!candidates.length && String((settings && settings.apiKey) || '').trim()) {
		candidates.push({
			id: null,
			key: String(settings.apiKey).trim(),
			provider: 'openai',
			baseUrl: settings.baseUrl,
		});
	}
	return candidates.slice(0, 4);
}

// ---------------------------------------------------------------- completion
function geminiContents(messages) {
	return (messages || [])
		.filter(m => m && m.role !== 'system' && String(m.content || '').trim())
		.map(m => ({
			role: m.role === 'assistant' ? 'model' : 'user',
			parts: [{ text: String(m.content) }],
		}));
}

async function geminiComplete({ key, model, system, messages, temperature, maxTokens }) {
	const url = `${PROVIDERS.gemini.baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
	const body = {
		contents: geminiContents(messages),
		generationConfig: {
			temperature: num(temperature, 0.4),
			maxOutputTokens: parseInt(maxTokens, 10) || 800,
		},
	};
	if (system) {
		body.systemInstruction = { parts: [{ text: String(system) }] };
	}

	const response = await request(url, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			'x-goog-api-key': key,
		},
		body: JSON.stringify(body),
	});
	if (!response.ok) {
		throw await httpError(response);
	}

	const data = await response.json().catch(() => ({}));
	const candidate = data.candidates && data.candidates[0];
	const parts = candidate && candidate.content && candidate.content.parts;
	const reply = (parts || []).map(p => p.text || '').join('').trim();
	if (!reply) {
		const blocked = data.promptFeedback && data.promptFeedback.blockReason;
		throw new Error(blocked ? '[[ai-bot:error-blocked]]' : '[[ai-bot:error-empty-reply]]');
	}
	return reply;
}

async function openaiComplete({ key, baseUrl, model, system, messages, temperature, maxTokens }) {
	const base = String(baseUrl || PROVIDERS.openai.baseUrl).trim().replace(/\/+$/, '');
	const payload = {
		model,
		messages: system ? [{ role: 'system', content: String(system) }, ...messages] : messages,
		temperature: num(temperature, 0.4),
		max_tokens: parseInt(maxTokens, 10) || 800,
	};
	const response = await request(`${base}/chat/completions`, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${key}`,
		},
		body: JSON.stringify(payload),
	});
	if (!response.ok) {
		throw await httpError(response);
	}

	const data = await response.json().catch(() => ({}));
	const reply = data && data.choices && data.choices[0] && data.choices[0].message
		? String(data.choices[0].message.content || '').trim()
		: '';
	if (!reply) {
		throw new Error('[[ai-bot:error-empty-reply]]');
	}
	return reply;
}

async function complete({ settings, system, messages }) {
	const provider = normalizeProvider(settings && settings.provider);
	const model = String((settings && settings.model) || PROVIDERS[provider].model).trim();
	const candidates = await pickKeys({ settings, provider });
	if (!candidates.length) {
		throw new Error('[[ai-bot:error-no-key]]');
	}

	let lastError = null;
	for (const candidate of candidates) {
		try {
			const reply = provider === 'gemini'
				? await geminiComplete({
					key: candidate.key,
					model,
					system,
					messages,
					temperature: settings.temperature,
					maxTokens: settings.maxTokens,
				})
				: await openaiComplete({
					key: candidate.key,
					baseUrl: candidate.baseUrl || settings.baseUrl,
					model,
					system,
					messages,
					temperature: settings.temperature,
					maxTokens: settings.maxTokens,
				});
			if (candidate.id) {
				await markKey(candidate.id, 'ok', '');
			}
			return { reply, model, provider };
		} catch (err) {
			lastError = err;
			winston.warn(`[ai-bot] ${provider} request failed: ${err.detail || err.message}`);
			if (candidate.id && (err.status === 401 || err.status === 403 || err.status === 404)) {
				await markKey(candidate.id, 'invalid', err.detail || err.message);
			}
		}
	}
	throw lastError || new Error('[[ai-bot:error-upstream]]');
}

/** Sends a tiny prompt so the admin can verify a model works right now. */
async function testModel({ settings, provider, model }) {
	provider = normalizeProvider(provider || (settings && settings.provider));
	model = String(model || (settings && settings.model) || PROVIDERS[provider].model).trim();
	const candidates = await pickKeys({ settings, provider });
	if (!candidates.length) {
		throw new Error('[[ai-bot:error-no-key]]');
	}

	const candidate = candidates[0];
	const messages = [{ role: 'user', content: 'ping' }];
	const reply = provider === 'gemini'
		? await geminiComplete({ key: candidate.key, model, system: '', messages, temperature: 0, maxTokens: 24 })
		: await openaiComplete({
			key: candidate.key,
			baseUrl: candidate.baseUrl || (settings && settings.baseUrl),
			model,
			system: '',
			messages,
			temperature: 0,
			maxTokens: 24,
		});
	return { ok: true, provider, model, reply: String(reply).slice(0, 160) };
}

// ---------------------------------------------------------------- misc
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

module.exports = {
	PROVIDERS,
	normalizeProvider,
	listKeys,
	addKey,
	removeKey,
	testKey,
	healthCheck,
	complete,
	testModel,
	checkRateLimit,
	forumData,
};
