'use strict';

/*
 * AI Bot — admin control panel page.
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
			var pending = parse(data.dataset.pending) || [];
			var hasKey = String(data.dataset.haskey) === 'true';

			function fail(err) {
				var message = String((err && err.message) || '');
				if (message.indexOf('[[') === 0) {
					message = translator.translate(message);
				}
				alerts.error(message || t('error-upstream'));
			}

			// ---------------------------------------------------------- values
			field('ab-enabled').checked = on(settings.enabled, true);
			field('ab-title').value = settings.title || '';
			field('ab-subtitle').value = settings.subtitle || '';
			field('ab-welcome').value = settings.welcome || '';
			field('ab-placeholder').value = settings.placeholder || '';
			field('ab-baseurl').value = settings.baseUrl || '';
			field('ab-model').value = settings.model || '';
			field('ab-temperature').value = settings.temperature || '';
			field('ab-maxtokens').value = settings.maxTokens || '';
			field('ab-rate').value = settings.rateLimit || '';
			field('ab-include').checked = on(settings.includeForum, true);
			field('ab-prompt').value = settings.prompt || '';
			field('ab-guide').value = settings.guide || '';

			var keyInput = field('ab-apikey');
			if (hasKey) {
				keyInput.placeholder = '••••••••';
			}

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

			// ---------------------------------------------------------- lists
			function removeButton(label, handler) {
				var button = document.createElement('button');
				button.type = 'button';
				button.className = 'btn btn-outline-danger btn-sm flex-shrink-0';
				button.textContent = label;
				button.addEventListener('click', function () {
					button.disabled = true;
					handler();
				});
				return button;
			}

			function approveButton(handler) {
				var button = document.createElement('button');
				button.type = 'button';
				button.className = 'btn btn-outline-success btn-sm flex-shrink-0';
				button.textContent = '✓';
				button.addEventListener('click', function () {
					button.disabled = true;
					handler();
				});
				return button;
			}

			function textBlock(title, content, meta) {
				var wrap = document.createElement('div');
				wrap.className = 'flex-grow-1';

				var heading = document.createElement('div');
				heading.className = 'fw-semibold';
				heading.textContent = title;
				wrap.appendChild(heading);

				var body = document.createElement('div');
				body.className = 'text-muted small';
				body.textContent = content;
				wrap.appendChild(body);

				if (meta) {
					var info = document.createElement('div');
					info.className = 'text-muted small fst-italic';
					info.textContent = meta;
					wrap.appendChild(info);
				}

				return wrap;
			}

			function reload() {
				return api.get('/plugins/ai-bot/admin/data').then(function (response) {
					entries = (response && response.entries) || [];
					pending = (response && response.pending) || [];
					renderEntries();
					renderPending();
				}).catch(fail);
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
				list.className = 'list-group';

				entries.forEach(function (entry) {
					var row = document.createElement('div');
					row.className = 'list-group-item d-flex align-items-start gap-2';
					row.appendChild(textBlock(entry.title, entry.content));
					row.appendChild(removeButton('×', function () {
						api.delete('/plugins/ai-bot/entries/' + encodeURIComponent(entry.id))
							.then(reload)
							.catch(fail);
					}));
					list.appendChild(row);
				});

				box.appendChild(list);
			}

			function renderPending() {
				var box = field('ab-pending');
				box.innerHTML = '';

				if (!pending.length) {
					var empty = document.createElement('p');
					empty.className = 'text-muted small mb-0';
					empty.textContent = t('empty-pending');
					box.appendChild(empty);
					return;
				}

				var list = document.createElement('div');
				list.className = 'list-group';

				pending.forEach(function (item) {
					var row = document.createElement('div');
					row.className = 'list-group-item d-flex align-items-start gap-2';
					row.appendChild(textBlock(item.title, item.content, item.username ? '— ' + item.username : ''));
					row.appendChild(approveButton(function () {
						api.post('/plugins/ai-bot/pending/' + encodeURIComponent(item.id) + '/approve')
							.then(reload)
							.catch(fail);
					}));
					row.appendChild(removeButton('×', function () {
						api.delete('/plugins/ai-bot/pending/' + encodeURIComponent(item.id))
							.then(reload)
							.catch(fail);
					}));
					list.appendChild(row);
				});

				box.appendChild(list);
			}

			renderEntries();
			renderPending();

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
					return reload();
				}).catch(fail);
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
					baseUrl: field('ab-baseurl').value.trim(),
					model: field('ab-model').value.trim(),
					temperature: field('ab-temperature').value,
					maxTokens: field('ab-maxtokens').value,
					rateLimit: field('ab-rate').value,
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
