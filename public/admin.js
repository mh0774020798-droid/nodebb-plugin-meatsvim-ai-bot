'use strict';

/*
 * AI Bot — admin control panel page (full width).
 * Built by מעצבים טופ — https://meatsvim.top
 */

(function () {
	function parse(raw) {
		try {
			var value = JSON.parse(raw || 'null');
			return value === null ? null : value;
		} catch (err) {
			return null;
		}
	}

	function on(value, fallback) {
		if (value === undefined || value === null || value === '') {
			return fallback;
		}
		return value === true || value === 1 || value === '1' || value === 'true';
	}

	function esc(value) {
		return String(value == null ? '' : value)
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;')
			.replace(/'/g, '&#39;');
	}

	function init() {
		var data = document.getElementById('ab-data');
		if (!data || data.dataset.bound === '1') {
			return;
		}
		data.dataset.bound = '1';

		require(['api', 'alerts', 'translator'], function (api, alerts, translator) {
			var t = function (key) {
				return translator.translate('[[ai-bot:' + key + ']]');
			};
			var field = function (id) {
				return document.getElementById(id);
			};

			var settings = parse(data.dataset.settings) || {};
			var groups = parse(data.dataset.groups) || [];
			var entries = parse(data.dataset.entries) || [];
			var keys = parse(data.dataset.keys) || [];
			var stats = parse(data.dataset.stats) || {};
			var hasKey = String(data.dataset.haskey) === 'true';

			function fail(err) {
				var message = String((err && err.message) || '');
				if (message.indexOf('[[') === 0) {
					message = translator.translate(message);
				}
				alerts.error(message || t('error-upstream'));
			}

			function reasonText(reason) {
				var message = String(reason || '');
				if (message.indexOf('[[') === 0) {
					return translator.translate(message);
				}
				return message;
			}

			// ---------------------------------------------------------- values
			field('ab-enabled').checked = on(settings.enabled, true);
			field('ab-title').value = settings.title || '';
			field('ab-subtitle').value = settings.subtitle || '';
			field('ab-welcome').value = settings.welcome || '';
			field('ab-placeholder').value = settings.placeholder || '';
			field('ab-provider').value = settings.provider || 'gemini';
			field('ab-model').value = settings.model || '';
			field('ab-baseurl').value = settings.baseUrl || '';
			field('ab-temperature').value = settings.temperature || '';
			field('ab-maxtokens').value = settings.maxTokens || '';
			field('ab-rate').value = settings.rateLimit || '';
			field('ab-contribrep').value = settings.contributeRep || '1';
			field('ab-include').checked = on(settings.includeForum, true);
			field('ab-prompt').value = settings.prompt || '';
			field('ab-guide').value = settings.guide || '';

			var keyInput = field('ab-apikey');
			if (hasKey) {
				keyInput.placeholder = '••••••••';
			}

			function provider() {
				return field('ab-provider').value || 'gemini';
			}

			function renderModels() {
				var list = field('ab-models');
				var seen = {};
				var names = [];
				(keys || []).forEach(function (key) {
					if ((key.provider || 'gemini') !== provider()) {
						return;
					}
					(key.models || []).forEach(function (name) {
						if (!seen[name]) {
							seen[name] = 1;
							names.push(name);
						}
					});
				});
				list.innerHTML = '';
				names.sort().forEach(function (name) {
					var option = document.createElement('option');
					option.value = name;
					list.appendChild(option);
				});
			}

			field('ab-provider').addEventListener('change', renderModels);

			// ---------------------------------------------------------- groups
			var groupsBox = field('ab-groups');
			var chosen = String(settings.contributeGroups || '')
				.split(',')
				.map(function (name) { return String(name).trim(); })
				.filter(Boolean);

			if (!groups.length) {
				var none = document.createElement('span');
				none.className = 'text-muted small';
				none.textContent = '—';
				groupsBox.appendChild(none);
			}

			groups.forEach(function (name, index) {
				var wrap = document.createElement('div');
				wrap.className = 'form-check';

				var input = document.createElement('input');
				input.type = 'checkbox';
				input.className = 'form-check-input';
				input.id = 'ab-group-' + index;
				input.value = name;
				input.checked = chosen.indexOf(name) !== -1;

				var label = document.createElement('label');
				label.className = 'form-check-label';
				label.htmlFor = input.id;
				label.textContent = name;

				wrap.appendChild(input);
				wrap.appendChild(label);
				groupsBox.appendChild(wrap);
			});

			// ---------------------------------------------------------- helpers
			function button(label, className, handler) {
				var btn = document.createElement('button');
				btn.type = 'button';
				btn.className = 'btn btn-sm flex-shrink-0 ' + className;
				btn.textContent = label;
				btn.addEventListener('click', function () {
					btn.disabled = true;
					handler(function () { btn.disabled = false; });
				});
				return btn;
			}

			function badge(label, className) {
				var span = document.createElement('span');
				span.className = 'badge ' + className;
				span.textContent = label;
				return span;
			}

			function statusBadge(status) {
				var label = status === 'ok' ? t('key-status-ok')
					: (status === 'invalid' ? t('key-status-invalid') : t('key-status-unknown'));
				var className = status === 'ok' ? 'bg-success'
					: (status === 'invalid' ? 'bg-danger' : 'bg-secondary');
				return badge(label, className);
			}

			function statBlock(label, value) {
				var wrap = document.createElement('div');
				wrap.className = 'ab-stat';
				wrap.innerHTML = '<div class="ab-stat-value">' + esc(value) + '</div>'
					+ '<div class="ab-stat-label">' + esc(label) + '</div>';
				return wrap;
			}

			// ---------------------------------------------------------- keys
			function renderKeys() {
				var box = field('ab-keys');
				box.innerHTML = '';

				if (!keys.length) {
					var empty = document.createElement('p');
					empty.className = 'text-muted small mb-0';
					empty.textContent = t('empty-keys');
					box.appendChild(empty);
					return;
				}

				var list = document.createElement('div');
				list.className = 'list-group ab-key-list';

				keys.forEach(function (key) {
					var row = document.createElement('div');
					row.className = 'list-group-item d-flex flex-wrap align-items-center gap-2';

					var info = document.createElement('div');
					info.className = 'flex-grow-1 min-w-0';
					info.innerHTML = '<div class="fw-semibold">' + esc(key.label || key.provider) + '</div>'
						+ '<div class="text-muted small font-monospace">' + esc(key.masked || '') + '</div>'
						+ '<div class="text-muted small">' + esc(t('provider-' + (key.provider || 'gemini'))) + ' · '
						+ (key.models || []).length + ' ' + esc(t('keys-models')) + '</div>'
						+ (key.error ? '<div class="text-danger small">' + esc(key.error) + '</div>' : '');
					row.appendChild(info);
					row.appendChild(statusBadge(key.status));

					row.appendChild(button(t('btn-key-test'), 'btn-outline-secondary', function (done) {
						api.post('/plugins/ai-bot/admin/keys/' + encodeURIComponent(key.id) + '/test')
							.then(function (response) {
								replaceKey(response && response.key);
								alerts.success(t('key-tested'));
							})
							.catch(fail)
							.then(done);
					}));

					row.appendChild(button(t('btn-key-remove'), 'btn-outline-danger', function (done) {
						api.delete('/plugins/ai-bot/admin/keys/' + encodeURIComponent(key.id))
							.then(function () {
								keys = keys.filter(function (item) { return item.id !== key.id; });
								renderKeys();
								renderModels();
								alerts.success(t('saved'));
							})
							.catch(fail)
							.then(done);
					}));

					list.appendChild(row);
				});

				box.appendChild(list);
			}

			function replaceKey(updated) {
				if (!updated) {
					return;
				}
				var found = false;
				keys = keys.map(function (item) {
					if (item.id === updated.id) {
						found = true;
						return updated;
					}
					return item;
				});
				if (!found) {
					keys.push(updated);
				}
				renderKeys();
				renderModels();
			}

			// ---------------------------------------------------------- entries
			function renderStats() {
				var box = field('ab-stats');
				box.innerHTML = '';
				box.appendChild(statBlock(t('stats-total'), stats.total || 0));
				box.appendChild(statBlock(t('stats-valid'), stats.valid || 0));
				box.appendChild(statBlock(t('stats-invalid'), stats.invalid || 0));
				box.appendChild(statBlock(t('stats-contributions'), stats.contributions || 0));
				box.appendChild(statBlock(t('stats-contributors'), stats.contributors || 0));
				box.appendChild(statBlock(t('stats-keys'), (stats.keys && stats.keys.ok) || 0));
			}

			function renderEntries() {
				var box = field('ab-entries');
				box.innerHTML = '';

				if (!entries.length) {
					var empty = document.createElement('p');
					empty.className = 'text-muted small mb-0';
					empty.textContent = t('empty-entries');
					box.appendChild(empty);
					return;
				}

				var list = document.createElement('div');
				list.className = 'list-group ab-entry-list';

				entries.slice().reverse().forEach(function (entry) {
					var row = document.createElement('div');
					row.className = 'list-group-item';

					var head = document.createElement('div');
					head.className = 'd-flex flex-wrap align-items-center gap-2 mb-1';
					var title = document.createElement('span');
					title.className = 'fw-semibold';
					title.textContent = entry.title;
					head.appendChild(title);
					head.appendChild(badge(
						entry.valid === false ? t('entry-invalid') : t('entry-valid'),
						entry.valid === false ? 'bg-danger' : 'bg-success'
					));
					head.appendChild(badge(
						entry.source === 'user' ? t('entry-user') : t('entry-staff'),
						entry.source === 'user' ? 'bg-primary' : 'bg-secondary'
					));
					if (entry.source === 'user' && entry.username) {
						head.appendChild(badge(entry.username, 'bg-light text-dark'));
					}
					if (entry.reputation) {
						head.appendChild(badge('+' + entry.reputation, 'bg-warning text-dark'));
					}

					var remove = button('×', 'btn-outline-danger', function (done) {
						api.delete('/plugins/ai-bot/entries/' + encodeURIComponent(entry.id))
							.then(refresh)
							.catch(fail)
							.then(done);
					});
					head.appendChild(remove);

					var content = document.createElement('div');
					content.className = 'text-muted small';
					content.textContent = entry.content;

					row.appendChild(head);
					row.appendChild(content);
					if (entry.reason) {
						var reason = document.createElement('div');
						reason.className = 'text-danger small mt-1';
						reason.textContent = reasonText(entry.reason);
						row.appendChild(reason);
					}
					list.appendChild(row);
				});

				box.appendChild(list);
			}

			function refresh() {
				return api.get('/plugins/ai-bot/admin/data').then(function (response) {
					entries = (response && response.entries) || [];
					keys = (response && response.keys) || [];
					stats = (response && response.stats) || {};
					renderEntries();
					renderKeys();
					renderModels();
					renderStats();
				}).catch(fail);
			}

			renderModels();
			renderKeys();
			renderEntries();
			renderStats();

			// ---------------------------------------------------------- actions
			field('ab-entry-add').addEventListener('click', function () {
				var title = field('ab-entry-title');
				var content = field('ab-entry-content');
				if (!title.value.trim() || !content.value.trim()) {
					alerts.error(t('error-contribute-empty'));
					return;
				}

				api.post('/plugins/ai-bot/entries', {
					title: title.value.trim(),
					content: content.value.trim(),
				}).then(function () {
					title.value = '';
					content.value = '';
					return refresh();
				}).catch(fail);
			});

			field('ab-key-add').addEventListener('click', function () {
				var keyValue = field('ab-key-value');
				if (!keyValue.value.trim()) {
					alerts.error(t('error-key-invalid'));
					return;
				}

				var btn = field('ab-key-add');
				btn.disabled = true;
				api.post('/plugins/ai-bot/admin/keys', {
					label: field('ab-key-label').value.trim(),
					key: keyValue.value.trim(),
					provider: field('ab-key-provider').value,
				}).then(function (response) {
					replaceKey(response && response.key);
					keyValue.value = '';
					field('ab-key-label').value = '';
					alerts.success(t('key-added'));
				}).catch(fail).then(function () {
					btn.disabled = false;
				});
			});

			field('ab-check-all').addEventListener('click', function () {
				var btn = field('ab-check-all');
				btn.disabled = true;
				alerts.info(t('checking'));
				api.post('/plugins/ai-bot/admin/check').then(function (summary) {
					var keysInfo = (summary && summary.keys) || {};
					alerts.success(t('check-done')
						.replace('%1', summary && summary.changed || 0)
						.replace('%2', summary && summary.up || 0)
						.replace('%3', summary && summary.down || 0)
						.replace('%4', keysInfo.ok || 0)
						.replace('%5', keysInfo.invalid || 0));
					return refresh();
				}).catch(fail).then(function () {
					btn.disabled = false;
				});
			});

			field('ab-model-test').addEventListener('click', function () {
				var btn = field('ab-model-test');
				btn.disabled = true;
				api.post('/plugins/ai-bot/admin/model/test', {
					provider: provider(),
					model: field('ab-model').value.trim(),
				}).then(function (response) {
					alerts.success(t('model-ok') + ' ' + ((response && response.reply) || ''));
				}).catch(fail).then(function () {
					btn.disabled = false;
				});
			});

			field('ab-save').addEventListener('click', function () {
				var selectedGroups = Array.prototype.map.call(
					document.querySelectorAll('#ab-groups input:checked'),
					function (input) { return input.value; }
				);

				var values = {
					enabled: field('ab-enabled').checked ? '1' : '0',
					title: field('ab-title').value.trim(),
					subtitle: field('ab-subtitle').value.trim(),
					welcome: field('ab-welcome').value,
					placeholder: field('ab-placeholder').value.trim(),
					provider: provider(),
					model: field('ab-model').value.trim(),
					baseUrl: field('ab-baseurl').value.trim(),
					temperature: field('ab-temperature').value,
					maxTokens: field('ab-maxtokens').value,
					rateLimit: field('ab-rate').value,
					contributeRep: field('ab-contribrep').value,
					includeForum: field('ab-include').checked ? '1' : '0',
					prompt: field('ab-prompt').value,
					guide: field('ab-guide').value,
					contributeGroups: selectedGroups.join(','),
				};

				var apiKey = keyInput.value.trim();
				if (apiKey) {
					values.apiKey = apiKey;
				}

				if (!window.socket) {
					fail(new Error(t('error-upstream')));
					return;
				}

				window.socket.emit('admin.settings.set', { hash: 'ai-bot', values: values }, function (err) {
					if (err) {
						return fail(err);
					}
					if (apiKey) {
						hasKey = true;
						keyInput.value = '';
						keyInput.placeholder = '••••••••';
					}
					alerts.success(t('saved'));
				});
			});
		});
	}

	$(window).on('action:ajaxify.end', init);
	$(init);
}());
